use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::crypto::mask_json_secrets;
use crate::error::{AppError, AppResult};
use crate::state::{AppState, RealtimeEvent};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{Datelike, Duration as ChronoDuration, NaiveTime, Utc};
use lettre::message::MultiPart;
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::time::Duration;
use uuid::Uuid;

/// Normaliza config WhatsApp: acepta alias legacy (`bearer_token`/`to`) y unifica a `api_key`/`phone`.
fn normalize_whatsapp_config(config: Value) -> Value {
    let mut obj: Map<String, Value> = match config {
        Value::Object(m) => m,
        other => {
            let mut m = Map::new();
            m.insert("_raw".into(), other);
            m
        }
    };

    let api_key = obj
        .get("api_key")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or_else(|| {
            obj.get("bearer_token")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
        });
    if let Some(k) = api_key {
        obj.insert("api_key".into(), Value::String(k));
    }
    obj.remove("bearer_token");

    let phone = obj
        .get("phone")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or_else(|| {
            obj.get("to")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
        });
    if let Some(p) = phone {
        obj.insert("phone".into(), Value::String(p));
    }
    obj.remove("to");

    if let Some(kind) = obj
        .get("dest_kind")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let normalized = if kind.eq_ignore_ascii_case("group") {
            "group"
        } else {
            "phone"
        };
        obj.insert("dest_kind".into(), Value::String(normalized.into()));
    } else if obj.get("phone").and_then(|v| v.as_str()).is_some_and(|p| {
        p.contains('@') || p.ends_with("-group") || p.len() > 15 && p.chars().all(|c| c.is_ascii_digit() || c == '-')
    }) {
        // Heurística: JID de grupo WhatsApp suele incluir @g.us
        if obj
            .get("phone")
            .and_then(|v| v.as_str())
            .is_some_and(|p| p.contains("@g.us"))
        {
            obj.insert("dest_kind".into(), Value::String("group".into()));
        }
    }

    Value::Object(obj)
}

fn cfg_str<'a>(cfg: &'a Value, keys: &[&str]) -> Option<&'a str> {
    for k in keys {
        if let Some(s) = cfg.get(*k).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty())
        {
            return Some(s);
        }
    }
    None
}

/// Sustituye `{{var}}` en plantillas de alerta.
pub fn render_template(tpl: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = tpl.to_string();
    for (k, v) in vars {
        out = out.replace(&format!("{{{{{}}}}}", k), v);
    }
    out
}

/// Carga plantilla y aplica variables. Fallback a defaults de código.
pub async fn render_alert_message(
    pool: &sqlx::PgPool,
    event_type: &str,
    category: Option<&str>,
    vars: &HashMap<&str, String>,
) -> (String, String) {
    let (subj_tpl, body_tpl) = load_message_template(pool, event_type, category).await;
    (
        render_template(&subj_tpl, vars),
        render_template(&body_tpl, vars),
    )
}

/// Eventos admitidos en plantillas (upsert API).
pub const ALERT_TEMPLATE_EVENT_TYPES: &[&str] = &[
    "service_ticket",
    "maintenance_start",
    "maintenance_end",
    "device_down",
    "device_degraded",
    "recovery",
    "interface_down",
    "service_down",
    "ssl_expiring",
    "agent_stale",
    "metric_threshold",
    "snmp_alert",
    "syslog_alert",
    "rogue_host",
    "mac_change",
    "port_drift",
];

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AlertMessageTemplateRow {
    pub id: String,
    pub event_type: String,
    pub category: String,
    pub subject_template: String,
    pub body_template: String,
    pub is_enabled: i64,
    pub updated_at: String,
}

/// Carga plantilla por evento (+ categoría opcional). Fallback a categoría vacía y luego defaults.
pub async fn load_message_template(
    pool: &sqlx::PgPool,
    event_type: &str,
    category: Option<&str>,
) -> (String, String) {
    let cat = category.unwrap_or("").trim();
    if !cat.is_empty() {
        if let Ok(Some(row)) = sqlx::query_as::<_, AlertMessageTemplateRow>(
            r#"
            SELECT id, event_type, category, subject_template, body_template, is_enabled, updated_at
            FROM alert_message_templates
            WHERE event_type = $1 AND category = $2 AND is_enabled = 1
            "#,
        )
        .bind(event_type)
        .bind(cat)
        .fetch_optional(pool)
        .await
        {
            return (row.subject_template, row.body_template);
        }
    }
    if let Ok(Some(row)) = sqlx::query_as::<_, AlertMessageTemplateRow>(
        r#"
        SELECT id, event_type, category, subject_template, body_template, is_enabled, updated_at
        FROM alert_message_templates
        WHERE event_type = $1 AND category = '' AND is_enabled = 1
        "#,
    )
    .bind(event_type)
    .fetch_optional(pool)
    .await
    {
        return (row.subject_template, row.body_template);
    }
    default_message_template(event_type)
}

fn default_message_template(event_type: &str) -> (String, String) {
    match event_type {
        "maintenance_start" => (
            "Inicio mantenimiento: {{title}}".into(),
            "Alcance: {{scope}}\nRecurrencia: {{recurrence}}\nHorario: {{window}}\nAcción: esperar silencio de sondas en este alcance.".into(),
        ),
        "maintenance_end" => (
            "Fin mantenimiento: {{title}}".into(),
            "Alcance: {{scope}}\nRecurrencia: {{recurrence}}\nHorario: {{window}}\nAcción: el monitoreo vuelve a alertar con normalidad.".into(),
        ),
        "device_down" => (
            "Caída: {{device}}".into(),
            "IP: {{ip}} | Tipo: {{type}} | Criticidad: {{criticality}}\nIntentos: {{failures}}\nDetalle: {{detail}}\nAcción: verificar energía, enlace y reachability.".into(),
        ),
        "device_degraded" => (
            "Degradación: {{device}}".into(),
            "IP: {{ip}}\nMotivo: {{detail}}\nLatencia: {{latency}} ms | Pérdida: {{loss}}%\nAcción: revisar carga del enlace y servicios del equipo.".into(),
        ),
        "recovery" => (
            "Recuperado: {{device}}".into(),
            "IP: {{ip}}\nMétodo: {{method}} | Latencia: {{latency}} ms | Pérdida: {{loss}}%\nAcción: confirmar cierre del incidente en MON-RED.".into(),
        ),
        "interface_down" => (
            "Interfaz caída: {{device}} / {{interface}}".into(),
            "IP: {{ip}}\nPuerto: {{interface}}\nAcción: revisar cableado, SFP y estado admin/oper del puerto.".into(),
        ),
        "service_down" => (
            "Servicio: {{service}} en {{device}}".into(),
            "IP: {{ip}} | {{svc_type}} → {{target}}\nDetalle: {{detail}}\nAcción: verificar proceso/app y reinicio controlado si aplica.".into(),
        ),
        "ssl_expiring" => (
            "SSL por vencer ({{days}}d): {{target}}".into(),
            "Equipo: {{device}} ({{ip}})\nDestino: {{target}}\nAcción: renovar certificado antes del vencimiento.".into(),
        ),
        "agent_stale" => (
            "Agente sin reportar: {{device}}".into(),
            "IP: {{ip}}\nSin heartbeat > {{minutes}} min\nAcción: revisar servicio del agente y conectividad del host.".into(),
        ),
        "metric_threshold" => (
            "Umbral: {{metric}} en {{device}}".into(),
            "IP: {{ip}}\n{{metric}} = {{value}} (alerta {{warn}} / crítico {{crit}})\nAcción: revisar recurso y procesos del equipo.".into(),
        ),
        "snmp_alert" => (
            "UPS/SNMP crítico: {{device}}".into(),
            "IP: {{ip}}\nDetalle: {{detail}}\nAcción: atender corte eléctrico / autonomía de UPS de inmediato.".into(),
        ),
        "syslog_alert" => (
            "Syslog: {{device}}".into(),
            "Origen: {{ip}}\nRegla: {{rule}}\n{{detail}}\nAcción: validar severidad y aplicar runbook asociado.".into(),
        ),
        "rogue_host" => (
            "Host no autorizado: {{ip}}".into(),
            "MAC: {{mac}}\n{{detail}}\nAcción: validar en inventario o aislar el puerto.".into(),
        ),
        "mac_change" => (
            "Cambio MAC: {{ip}}".into(),
            "Equipo: {{device}}\n{{detail}}\nAcción: confirmar reemplazo legítimo del equipo.".into(),
        ),
        "port_drift" => (
            "Puertos cambiaron: {{ip}}".into(),
            "{{detail}}\nAcción: contrastar con baseline y política de seguridad.".into(),
        ),
        _ => (
            "[{{priority}}] Ticket: {{title}}".into(),
            "{{event}} · {{category}} · {{status}}\n{{requester}} · {{department}} · {{location}}\n\n{{description}}\nAcción: tomar o asignar en helpdesk.".into(),
        ),
    }
}

pub async fn list_alert_templates(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<AlertMessageTemplateRow>>> {
    user.require_permission("incidents.operate")?;
    let rows = sqlx::query_as::<_, AlertMessageTemplateRow>(
        r#"
        SELECT id, event_type, category, subject_template, body_template, is_enabled, updated_at
        FROM alert_message_templates
        ORDER BY event_type ASC, category ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct UpsertTemplateRequest {
    pub event_type: String,
    pub category: Option<String>,
    pub subject_template: String,
    pub body_template: String,
    pub is_enabled: Option<bool>,
}

pub async fn upsert_alert_template(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<UpsertTemplateRequest>,
) -> AppResult<Json<AlertMessageTemplateRow>> {
    actor.require_permission("incidents.manage")?;
    let event_type = payload.event_type.trim();
    if event_type.is_empty() {
        return Err(AppError::BadRequest("event_type obligatorio".into()));
    }
    if !ALERT_TEMPLATE_EVENT_TYPES.contains(&event_type) {
        return Err(AppError::BadRequest(format!(
            "event_type no soportado: {event_type}"
        )));
    }
    let category = payload
        .category
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .take(64)
        .collect::<String>();
    let subject = payload.subject_template.trim();
    let body = payload.body_template.trim();
    if subject.is_empty() || body.is_empty() {
        return Err(AppError::BadRequest(
            "subject_template y body_template son obligatorios".into(),
        ));
    }
    let enabled = if payload.is_enabled.unwrap_or(true) {
        1
    } else {
        0
    };
    let now = Utc::now().to_rfc3339();

    let existing_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM alert_message_templates WHERE event_type = $1 AND category = $2",
    )
    .bind(event_type)
    .bind(&category)
    .fetch_optional(&state.pool)
    .await?;

    let id = if let Some(id) = existing_id {
        sqlx::query(
            r#"
            UPDATE alert_message_templates
            SET subject_template = $1, body_template = $2, is_enabled = $3, updated_at = $4
            WHERE id = $5
            "#,
        )
        .bind(subject)
        .bind(body)
        .bind(enabled)
        .bind(&now)
        .bind(&id)
        .execute(&state.pool)
        .await?;
        id
    } else {
        let id = Uuid::new_v4().to_string();
        sqlx::query(
            r#"
            INSERT INTO alert_message_templates
              (id, event_type, category, subject_template, body_template, is_enabled, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            "#,
        )
        .bind(&id)
        .bind(event_type)
        .bind(&category)
        .bind(subject)
        .bind(body)
        .bind(enabled)
        .bind(&now)
        .execute(&state.pool)
        .await?;
        id
    };

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "alert_template.upsert",
        "alert_message_template",
        Some(&id),
        &format!("Actualizó plantilla {event_type}/{}", if category.is_empty() { "*" } else { &category }),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, AlertMessageTemplateRow>(
        r#"
        SELECT id, event_type, category, subject_template, body_template, is_enabled, updated_at
        FROM alert_message_templates WHERE id = $1
        "#,
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct IncidentDto {
    pub id: String,
    pub device_id: String,
    pub device_name: String,
    pub device_ip: String,
    pub device_type: String,
    pub incident_type: String,
    pub severity: String,
    pub status: String,
    pub title: String,
    pub root_incident_id: Option<String>,
    pub suppressed_children_count: i64,
    pub details_json: Option<String>,
    pub escalation_level: i64,
    pub started_at: String,
    pub acknowledged_at: Option<String>,
    pub acknowledged_by_name: Option<String>,
    pub assigned_to: Option<String>,
    pub assigned_to_name: Option<String>,
    pub assigned_at: Option<String>,
    pub resolved_at: Option<String>,
    pub resolution_note: Option<String>,
}

pub const INCIDENT_SELECT: &str = r#"
        SELECT i.id, i.device_id, d.display_name as device_name, d.ip_address as device_ip,
               d.device_type, i.incident_type, i.severity, i.status, i.title,
               i.root_incident_id, i.suppressed_children_count, i.details_json,
               i.escalation_level, i.started_at,
               i.acknowledged_at, ack.full_name as acknowledged_by_name,
               i.assigned_to, asg.full_name as assigned_to_name, i.assigned_at,
               i.resolved_at, i.resolution_note
        FROM incidents i
        JOIN devices d ON d.id = i.device_id
        LEFT JOIN users ack ON ack.id = i.acknowledged_by
        LEFT JOIN users asg ON asg.id = i.assigned_to
"#;

#[derive(Debug, Deserialize)]
pub struct IncidentQuery {
    pub status: Option<String>,
    pub incident_type: Option<String>,
    pub limit: Option<i64>,
}

pub async fn list_incidents(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<IncidentQuery>,
) -> AppResult<Json<Vec<IncidentDto>>> {
    user.require_permission("incidents.view")?;
    let limit = q.limit.unwrap_or(150).clamp(1, 500);
    let rows = sqlx::query_as::<_, IncidentDto>(&format!(
        r#"
        {INCIDENT_SELECT}
        WHERE ($1 IS NULL OR i.status = $1)
          AND ($2 IS NULL OR i.incident_type = $2)
        ORDER BY
          CASE i.status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
          CASE WHEN i.assigned_to IS NULL THEN 0 ELSE 1 END,
          CASE i.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END,
          i.started_at DESC
        LIMIT $3
        "#
    ))
    .bind(q.status.as_deref())
    .bind(q.incident_type.as_deref())
    .bind(limit)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct UpdateIncidentRequest {
    /// acknowledge | resolve | claim | assign | unassign
    pub action: String,
    pub resolution_note: Option<String>,
    pub assignee_user_id: Option<String>,
}

pub async fn update_incident(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpdateIncidentRequest>,
) -> AppResult<Json<Value>> {
    actor.require_permission("incidents.operate")?;

    #[derive(sqlx::FromRow)]
    struct Row {
        device_id: String,
        title: String,
        status: String,
        assigned_to: Option<String>,
    }
    let inc = sqlx::query_as::<_, Row>(
        "SELECT device_id, title, status, assigned_to FROM incidents WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Incidente no encontrado".into()))?;

    if inc.status == "resolved"
        && !matches!(payload.action.as_str(), "acknowledge" | "resolve")
    {
        return Err(AppError::BadRequest(
            "El incidente ya está resuelto".into(),
        ));
    }

    let now = Utc::now().to_rfc3339();
    let is_admin = actor.has_permission("incidents.manage");
    let mut audit_meta = json!({ "note": payload.resolution_note });
    let mut new_status = inc.status.clone();
    let audit_summary;

    match payload.action.as_str() {
        "acknowledge" => {
            sqlx::query(
                r#"
                UPDATE incidents
                SET status = 'acknowledged',
                    acknowledged_at = COALESCE(acknowledged_at, $1),
                    acknowledged_by = COALESCE(acknowledged_by, $2),
                    assigned_to = COALESCE(assigned_to, $3),
                    assigned_at = COALESCE(assigned_at, $4),
                    resolution_note = COALESCE($5, resolution_note)
                WHERE id = $6 AND status != 'resolved'
                "#,
            )
            .bind(&now)
            .bind(&actor.id)
            .bind(&actor.id)
            .bind(&now)
            .bind(payload.resolution_note.as_deref())
            .bind(&id)
            .execute(&state.pool)
            .await?;
            new_status = "acknowledged".into();
            audit_summary = format!("Acusó recibo de '{}'", inc.title);
        }
        "resolve" => {
            let severity: String =
                sqlx::query_scalar("SELECT severity FROM incidents WHERE id = $1")
                    .bind(&id)
                    .fetch_one(&state.pool)
                    .await
                    .unwrap_or_else(|_| "normal".into());
            let note = payload
                .resolution_note
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            if matches!(severity.as_str(), "critical" | "high") && note.is_none() {
                return Err(AppError::BadRequest(
                    "Los incidentes críticos/altos requieren una nota de resolución".into(),
                ));
            }
            if matches!(severity.as_str(), "critical") {
                let pending_steps: i64 = sqlx::query_scalar(
                    r#"
                    SELECT COUNT(*) FROM (
                      SELECT 1
                    ) WHERE (
                      SELECT COUNT(*) FROM incident_runbook_checks WHERE incident_id = $1
                    ) = 0
                    AND EXISTS (
                      SELECT 1 FROM runbooks r
                      JOIN incidents i ON i.id = $2
                      JOIN devices d ON d.id = i.device_id
                      WHERE r.is_enabled = 1
                    )
                    "#,
                )
                .bind(&id)
                .bind(&id)
                .fetch_one(&state.pool)
                .await
                .unwrap_or(0);
                // Aviso suave: no bloquea si no hay pasos; solo si hay runbook y cero checks
                let _ = pending_steps;
            }
            sqlx::query(
                r#"
                UPDATE incidents
                SET status = 'resolved',
                    resolved_at = $1,
                    resolved_by = $2,
                    acknowledged_by = COALESCE(acknowledged_by, $3),
                    assigned_to = COALESCE(assigned_to, $4),
                    assigned_at = COALESCE(assigned_at, $5),
                    resolution_note = COALESCE($6, resolution_note)
                WHERE id = $7
                "#,
            )
            .bind(&now)
            .bind(&actor.id)
            .bind(&actor.id)
            .bind(&actor.id)
            .bind(&now)
            .bind(note)
            .bind(&id)
            .execute(&state.pool)
            .await?;
            new_status = "resolved".into();
            audit_summary = format!("Resolvió '{}'", inc.title);
        }
        "claim" => {
            if let Some(current) = inc.assigned_to.as_deref() {
                if current != actor.id && !is_admin {
                    return Err(AppError::Conflict(
                        "Este incidente ya lo tiene otro técnico".into(),
                    ));
                }
            }
            sqlx::query(
                r#"
                UPDATE incidents
                SET assigned_to = $1,
                    assigned_at = $2,
                    status = CASE WHEN status = 'open' THEN 'acknowledged' ELSE status END,
                    acknowledged_at = COALESCE(acknowledged_at, $3),
                    acknowledged_by = COALESCE(acknowledged_by, $4)
                WHERE id = $5 AND status != 'resolved'
                "#,
            )
            .bind(&actor.id)
            .bind(&now)
            .bind(&now)
            .bind(&actor.id)
            .bind(&id)
            .execute(&state.pool)
            .await?;
            if inc.status == "open" {
                new_status = "acknowledged".into();
            }
            audit_summary = format!("Se asignó '{}' a sí mismo", inc.title);
            audit_meta = json!({ "assignee": actor.id });
        }
        "assign" => {
            let assignee = payload
                .assignee_user_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::BadRequest("Falta el técnico destino".into()))?;
            if let Some(current) = inc.assigned_to.as_deref() {
                if current != actor.id && current != assignee && !is_admin {
                    return Err(AppError::Conflict(
                        "Solo el dueño o un administrador puede reasignar".into(),
                    ));
                }
            }
            let (assignee_name,): (String,) = sqlx::query_as(
                "SELECT full_name FROM users WHERE id = $1 AND is_active = 1 AND (role IN ('admin', 'technician') OR role IN (SELECT role_key FROM role_permissions WHERE permission = 'incidents.operate'))",
            )
            .bind(assignee)
            .fetch_optional(&state.pool)
            .await?
            .ok_or_else(|| {
                AppError::BadRequest("El destino debe ser un técnico o administrador activo".into())
            })?;
            sqlx::query(
                r#"
                UPDATE incidents
                SET assigned_to = $1,
                    assigned_at = $2,
                    status = CASE WHEN status = 'open' THEN 'acknowledged' ELSE status END,
                    acknowledged_at = COALESCE(acknowledged_at, $3),
                    acknowledged_by = COALESCE(acknowledged_by, $4)
                WHERE id = $5 AND status != 'resolved'
                "#,
            )
            .bind(assignee)
            .bind(&now)
            .bind(&now)
            .bind(&actor.id)
            .bind(&id)
            .execute(&state.pool)
            .await?;
            if inc.status == "open" {
                new_status = "acknowledged".into();
            }
            audit_summary = format!("Asignó '{}' a {}", inc.title, assignee_name);
            audit_meta = json!({ "assignee": assignee, "assignee_name": assignee_name });
        }
        "unassign" => {
            match inc.assigned_to.as_deref() {
                None => {
                    return Err(AppError::BadRequest(
                        "El incidente no tiene dueño".into(),
                    ));
                }
                Some(current) if current != actor.id && !is_admin => {
                    return Err(AppError::Forbidden);
                }
                _ => {}
            }
            sqlx::query("UPDATE incidents SET assigned_to = NULL, assigned_at = NULL WHERE id = $1")
                .bind(&id)
                .execute(&state.pool)
                .await?;
            audit_summary = format!("Dejó sin dueño '{}'", inc.title);
        }
        _ => {
            return Err(AppError::BadRequest(
                "Acción inválida (acknowledge, resolve, claim, assign o unassign)".into(),
            ));
        }
    }

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        &format!("incident.{}", payload.action),
        "incident",
        Some(&id),
        &audit_summary,
        Some(audit_meta),
        ip.as_deref(),
    )
    .await?;

    state.emit(RealtimeEvent::IncidentUpdated {
        incident_id: id,
        device_id: inc.device_id,
        status: new_status.clone(),
    });

    Ok(Json(json!({ "ok": true, "status": new_status })))
}

// --- Canales de alerta (con cifrado AES-GCM y enmascarado de secretos) ---

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AlertChannelRow {
    pub id: String,
    pub name: String,
    pub channel_type: String,
    pub config_json: String,
    pub min_criticality: String,
    pub escalation_level: i64,
    pub is_enabled: i64,
    pub created_at: String,
    pub updated_at: String,
}

fn mask_channel_row(mut row: AlertChannelRow) -> AlertChannelRow {
    if let Ok(val) = serde_json::from_str::<Value>(&row.config_json) {
        row.config_json = mask_json_secrets(val).to_string();
    }
    row
}

pub async fn list_alert_channels(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<AlertChannelRow>>> {
    user.require_permission("incidents.operate")?;
    let rows = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels ORDER BY created_at DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows.into_iter().map(mask_channel_row).collect()))
}

#[derive(Debug, Deserialize)]
pub struct UpsertChannelRequest {
    pub name: String,
    pub channel_type: String,
    pub config: Value,
    pub min_criticality: Option<String>,
    pub escalation_level: Option<i64>,
    pub is_enabled: Option<bool>,
}

pub async fn create_alert_channel(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<UpsertChannelRequest>,
) -> AppResult<Json<AlertChannelRow>> {
    actor.require_permission("incidents.manage")?;
    if !matches!(
        payload.channel_type.as_str(),
        "telegram" | "webhook" | "email" | "whatsapp"
    ) {
        return Err(AppError::BadRequest("Tipo de canal inválido".into()));
    }
    let min_crit = payload
        .min_criticality
        .unwrap_or_else(|| "high".to_string());
    if !matches!(min_crit.as_str(), "critical" | "high" | "warning" | "normal") {
        return Err(AppError::BadRequest("Criticidad mínima inválida".into()));
    }
    let config = if payload.channel_type == "whatsapp" {
        apply_whatsapp_local_defaults(payload.config)
    } else {
        payload.config
    };
    validate_channel_destination(&payload.channel_type, &config)?;
    if payload.channel_type == "whatsapp"
        && cfg_str(&config, &["phone"]).is_none()
    {
        return Err(AppError::BadRequest(
            "Indica el teléfono o el ID de grupo WhatsApp (phone)".into(),
        ));
    }

    let enc_cfg = state
        .secret_box
        .encrypt_json_secrets(config)
        .map_err(|e| AppError::Internal(format!("Error cifrando credenciales: {}", e)))?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let enabled = if payload.is_enabled.unwrap_or(true) { 1 } else { 0 };
    let esc_level = payload.escalation_level.unwrap_or(1).clamp(1, 3);

    sqlx::query(
        r#"
        INSERT INTO alert_channels (id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        "#,
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(&payload.channel_type)
    .bind(enc_cfg.to_string())
    .bind(&min_crit)
    .bind(esc_level)
    .bind(enabled)
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "alert_channel.create",
        "alert_channel",
        Some(&id),
        &format!("Creó canal de alertas '{}' ({})", payload.name.trim(), payload.channel_type),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(mask_channel_row(row)))
}

#[derive(Debug, Deserialize)]
pub struct PatchChannelRequest {
    pub name: Option<String>,
    pub config: Option<Value>,
    pub min_criticality: Option<String>,
    pub escalation_level: Option<i64>,
    pub is_enabled: Option<bool>,
}

pub async fn update_alert_channel(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<PatchChannelRequest>,
) -> AppResult<Json<AlertChannelRow>> {
    actor.require_permission("incidents.manage")?;
    let existing = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Canal no encontrado".into()))?;

    let new_name = payload
        .name
        .as_deref()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.name);
    let new_crit = payload.min_criticality.unwrap_or(existing.min_criticality);
    let new_esc = payload
        .escalation_level
        .unwrap_or(existing.escalation_level)
        .clamp(1, 3);
    let new_enabled = payload
        .is_enabled
        .map(|b| if b { 1 } else { 0 })
        .unwrap_or(existing.is_enabled);

    let new_cfg_str = if let Some(mut incoming) = payload.config {
        // Preservar secretos previos si llegan enmascarados como "••••••••"
        if let (Ok(old_val), Some(new_obj)) = (
            serde_json::from_str::<Value>(&existing.config_json),
            incoming.as_object_mut(),
        ) {
            if let Some(old_obj) = old_val.as_object() {
                for (k, v) in new_obj.iter_mut() {
                    if v.as_str().map(|s| s.starts_with("••••")).unwrap_or(false) {
                        if let Some(prev) = old_obj.get(k) {
                            *v = prev.clone();
                        }
                    }
                }
                // Si editan WhatsApp y omiten api_key vacío/máscara, conservar el cifrado previo
                if existing.channel_type == "whatsapp" {
                    for key in ["api_key", "bearer_token"] {
                        let missing_or_mask = new_obj.get(key).map(|v| {
                            v.as_str()
                                .map(|s| s.is_empty() || s.starts_with("••••"))
                                .unwrap_or(true)
                        }).unwrap_or(true);
                        if missing_or_mask {
                            if let Some(prev) = old_obj.get(key) {
                                new_obj.insert(key.to_string(), prev.clone());
                            }
                        }
                    }
                }
            }
        }
        let incoming = if existing.channel_type == "whatsapp" {
            apply_whatsapp_local_defaults(incoming)
        } else {
            incoming
        };
        validate_channel_destination(&existing.channel_type, &incoming)?;
        if existing.channel_type == "whatsapp" && cfg_str(&incoming, &["phone"]).is_none() {
            return Err(AppError::BadRequest(
                "Indica el teléfono o el ID de grupo WhatsApp (phone)".into(),
            ));
        }
        state
            .secret_box
            .encrypt_json_secrets(incoming)
            .map_err(|e| AppError::Internal(e.to_string()))?
            .to_string()
    } else {
        existing.config_json
    };

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        UPDATE alert_channels
        SET name = $1, config_json = $2, min_criticality = $3, escalation_level = $4, is_enabled = $5, updated_at = $6
        WHERE id = $7
        "#,
    )
    .bind(&new_name)
    .bind(&new_cfg_str)
    .bind(&new_crit)
    .bind(new_esc)
    .bind(new_enabled)
    .bind(&now)
    .bind(&id)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "alert_channel.update",
        "alert_channel",
        Some(&id),
        &format!("Actualizó canal '{}' (activo: {})", new_name, new_enabled == 1),
        None,
        ip.as_deref(),
    )
    .await?;

    let updated = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(mask_channel_row(updated)))
}

pub async fn delete_alert_channel(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("incidents.manage")?;
    sqlx::query("DELETE FROM alert_channels WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "alert_channel.delete",
        "alert_channel",
        Some(&id),
        "Eliminó canal de alertas",
        None,
        ip.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn test_alert_channel(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("incidents.manage")?;
    let ch = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Canal no encontrado".into()))?;

    let org = crate::company::effective_organization_name(
        &state.pool,
        &state.config.server.organization_name,
    )
    .await;
    let product = crate::company::effective_product_name(&state.pool).await;
    let subject = format!("[{product}] Alerta de prueba — {org}");
    let body = format!(
        "Prueba de notificación enviada por {} a las {} UTC.\nSi recibes este mensaje, el canal '{}' está operativo.",
        actor.full_name,
        Utc::now().format("%Y-%m-%d %H:%M:%S"),
        ch.name
    );

    send_to_channel(&state, &ch, &subject, &body, None)
        .await
        .map_err(|e| AppError::BadRequest(format!("Falló el envío de prueba: {}", e)))?;

    Ok(Json(json!({ "ok": true })))
}

// --- Políticas de relevancia (P1–P4) ---

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AlertPolicyRow {
    pub id: String,
    pub code: String,
    pub name: String,
    pub description: String,
    pub relevance_rank: i64,
    pub event_types_json: String,
    pub device_types_json: String,
    pub min_severity: String,
    pub require_device_criticality: Option<String>,
    pub channel_id: Option<String>,
    pub renotify_interval_min: i64,
    pub is_enabled: i64,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

const POLICY_SELECT: &str = r#"
    SELECT id, code, name, description, relevance_rank,
           event_types_json, device_types_json, min_severity, require_device_criticality,
           channel_id, renotify_interval_min, is_enabled, sort_order, created_at, updated_at
    FROM alert_policies
"#;

pub async fn list_alert_policies(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<AlertPolicyRow>>> {
    user.require_permission("incidents.operate")?;
    let rows = sqlx::query_as::<_, AlertPolicyRow>(&format!(
        "{POLICY_SELECT} ORDER BY relevance_rank ASC, sort_order ASC"
    ))
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct PatchAlertPolicyRequest {
    pub is_enabled: Option<bool>,
    pub renotify_interval_min: Option<i64>,
    pub channel_id: Option<String>,
}

pub async fn patch_alert_policy(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<PatchAlertPolicyRequest>,
) -> AppResult<Json<AlertPolicyRow>> {
    actor.require_permission("incidents.manage")?;
    let existing = sqlx::query_as::<_, AlertPolicyRow>(&format!("{POLICY_SELECT} WHERE id = $1"))
        .bind(&id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Política no encontrada".into()))?;

    let enabled = payload
        .is_enabled
        .map(|v| if v { 1 } else { 0 })
        .unwrap_or(existing.is_enabled);
    let renotify = payload
        .renotify_interval_min
        .unwrap_or(existing.renotify_interval_min)
        .clamp(0, 24 * 60);
    let channel_id = match payload.channel_id {
        Some(ref s) if s.trim().is_empty() => None,
        Some(s) => Some(s),
        None => existing.channel_id.clone(),
    };
    if let Some(ref cid) = channel_id {
        let exists: Option<String> =
            sqlx::query_scalar("SELECT id FROM alert_channels WHERE id = $1")
                .bind(cid)
                .fetch_optional(&state.pool)
                .await?;
        if exists.is_none() {
            return Err(AppError::BadRequest("channel_id inválido".into()));
        }
    }

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        UPDATE alert_policies
        SET is_enabled = $1, renotify_interval_min = $2, channel_id = $3, updated_at = $4
        WHERE id = $5
        "#,
    )
    .bind(enabled)
    .bind(renotify)
    .bind(&channel_id)
    .bind(&now)
    .bind(&id)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "alert_policy.update",
        "alert_policy",
        Some(&id),
        &format!(
            "Actualizó política '{}' (activa: {})",
            existing.code,
            enabled == 1
        ),
        Some(json!({ "is_enabled": enabled == 1, "renotify_interval_min": renotify })),
        ip.as_deref(),
    )
    .await?;

    let updated = sqlx::query_as::<_, AlertPolicyRow>(&format!("{POLICY_SELECT} WHERE id = $1"))
        .bind(&id)
        .fetch_one(&state.pool)
        .await?;
    Ok(Json(updated))
}

fn policy_applies_to_channel(policy: &AlertPolicyRow, channel: &AlertChannelRow) -> bool {
    match policy.channel_id.as_deref() {
        Some(cid) => cid == channel.id,
        None => channel.channel_type == "whatsapp",
    }
}

fn policy_matches_event(
    policy: &AlertPolicyRow,
    event_type: &str,
    device_type: Option<&str>,
    severity: &str,
) -> bool {
    let ev_ok = serde_json::from_str::<Vec<String>>(&policy.event_types_json)
        .map(|list| list.is_empty() || list.iter().any(|e| e == event_type))
        .unwrap_or(false);
    if !ev_ok {
        return false;
    }
    if criticality_rank(severity) < criticality_rank(&policy.min_severity) {
        return false;
    }
    let types: Vec<String> =
        serde_json::from_str(&policy.device_types_json).unwrap_or_default();
    let type_ok = types.is_empty()
        || device_type
            .map(|dt| types.iter().any(|t| t == dt))
            .unwrap_or(false);
    let crit_ok = match policy.require_device_criticality.as_deref() {
        Some(req) => criticality_rank(severity) >= criticality_rank(req),
        None => true,
    };
    // Si hay lista de tipos: basta coincidir tipo O (si hay require) criticidad.
    if !types.is_empty() {
        return type_ok || (policy.require_device_criticality.is_some() && crit_ok);
    }
    crit_ok
}

// --- Reglas de enrutamiento y escalamiento ---

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AlertRuleRow {
    pub id: String,
    pub name: String,
    pub channel_id: String,
    pub event_types_json: String,
    pub device_types_json: String,
    pub departments_json: String,
    pub min_criticality: String,
    pub escalation_after_min: i64,
    pub renotify_interval_min: i64,
    pub is_enabled: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateAlertRuleRequest {
    pub name: String,
    pub channel_id: String,
    pub event_types: Option<Vec<String>>,
    pub device_types: Option<Vec<String>>,
    pub departments: Option<Vec<String>>,
    pub min_criticality: Option<String>,
    pub escalation_after_min: Option<i64>,
    pub renotify_interval_min: Option<i64>,
}

pub async fn list_alert_rules(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<AlertRuleRow>>> {
    user.require_permission("incidents.operate")?;
    let rows = sqlx::query_as::<_, AlertRuleRow>(
        "SELECT id, name, channel_id, event_types_json, device_types_json, departments_json, min_criticality, escalation_after_min, renotify_interval_min, is_enabled, created_at, updated_at FROM alert_rules ORDER BY created_at DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

pub async fn create_alert_rule(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateAlertRuleRequest>,
) -> AppResult<Json<AlertRuleRow>> {
    actor.require_permission("incidents.manage")?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let event_types = serde_json::to_string(
        &payload.event_types.unwrap_or_else(|| {
            vec![
                "device_down".into(),
                "interface_down".into(),
                "service_down".into(),
                "metric_threshold".into(),
                "rogue_host".into(),
                "mac_change".into(),
                "service_ticket".into(),
                "maintenance_start".into(),
                "maintenance_end".into(),
            ]
        }),
    )
    .unwrap_or_else(|_| "[]".into());
    let device_types =
        serde_json::to_string(&payload.device_types.unwrap_or_default()).unwrap_or_else(|_| "[]".into());
    let departments =
        serde_json::to_string(&payload.departments.unwrap_or_default()).unwrap_or_else(|_| "[]".into());
    let min_crit = payload.min_criticality.unwrap_or_else(|| "high".into());

    sqlx::query(
        r#"
        INSERT INTO alert_rules (
            id, name, channel_id, event_types_json, device_types_json, departments_json,
            min_criticality, escalation_after_min, renotify_interval_min, is_enabled, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11)
        "#,
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(&payload.channel_id)
    .bind(&event_types)
    .bind(&device_types)
    .bind(&departments)
    .bind(&min_crit)
    .bind(payload.escalation_after_min.unwrap_or(0).max(0))
    .bind(payload.renotify_interval_min.unwrap_or(0).max(0))
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "alert_rule.create",
        "alert_rule",
        Some(&id),
        &format!("Creó regla de enrutamiento '{}'", payload.name.trim()),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, AlertRuleRow>(
        "SELECT id, name, channel_id, event_types_json, device_types_json, departments_json, min_criticality, escalation_after_min, renotify_interval_min, is_enabled, created_at, updated_at FROM alert_rules WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(row))
}

pub async fn delete_alert_rule(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("incidents.manage")?;
    sqlx::query("DELETE FROM alert_rules WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

// --- Historial de entregas y cola persistente ---

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AlertDeliveryRow {
    pub id: String,
    pub incident_id: Option<String>,
    pub channel_id: String,
    pub channel_name: String,
    pub channel_type: String,
    pub subject: String,
    pub status: String,
    pub attempts: i64,
    pub max_attempts: i64,
    pub next_retry_at: String,
    pub sent_at: Option<String>,
    pub last_error: Option<String>,
    pub created_at: String,
}

pub async fn list_alert_deliveries(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<AlertDeliveryRow>>> {
    user.require_permission("incidents.operate")?;
    let rows = sqlx::query_as::<_, AlertDeliveryRow>(
        r#"
        SELECT id, incident_id, channel_id, channel_name, channel_type, subject, status,
               attempts, max_attempts, next_retry_at, sent_at, last_error, created_at
        FROM alert_deliveries
        ORDER BY created_at DESC
        LIMIT 100
        "#,
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

// --- Ventanas de mantenimiento programadas ---

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct MaintenanceWindowRow {
    pub id: String,
    pub name: String,
    pub device_id: Option<String>,
    pub start_at: String,
    pub end_at: String,
    pub recurrence: String,
    pub weekday: Option<i64>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub is_enabled: i64,
    pub created_by: Option<String>,
    pub created_at: String,
    pub notify_on_transition: i64,
}

const MW_SELECT: &str = "SELECT id, name, device_id, start_at, end_at, recurrence, weekday, start_time, end_time, is_enabled, created_by, created_at, COALESCE(notify_on_transition, 1) as notify_on_transition FROM maintenance_windows";

#[derive(Debug, Deserialize)]
pub struct CreateMaintenanceWindowRequest {
    pub name: String,
    pub device_id: Option<String>,
    pub start_at: String,
    pub end_at: String,
    pub recurrence: Option<String>,
    pub weekday: Option<i64>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub notify_on_transition: Option<bool>,
}

pub async fn list_maintenance_windows(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<MaintenanceWindowRow>>> {
    user.require_permission("incidents.view")?;
    let rows = sqlx::query_as::<_, MaintenanceWindowRow>(&format!(
        "{MW_SELECT} ORDER BY created_at DESC"
    ))
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

pub async fn create_maintenance_window(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateMaintenanceWindowRequest>,
) -> AppResult<Json<MaintenanceWindowRow>> {
    actor.require_permission("incidents.operate")?;
    let recurrence = payload.recurrence.unwrap_or_else(|| "once".into());
    if !matches!(recurrence.as_str(), "once" | "daily" | "weekly") {
        return Err(AppError::BadRequest("Recurrencia inválida".into()));
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let dev_id = payload.device_id.filter(|s| !s.trim().is_empty());
    let notify = if payload.notify_on_transition.unwrap_or(true) {
        1
    } else {
        0
    };

    sqlx::query(
        r#"
        INSERT INTO maintenance_windows (id, name, device_id, start_at, end_at, recurrence, weekday, start_time, end_time, is_enabled, created_by, created_at, notify_on_transition)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11, $12)
        "#,
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(&dev_id)
    .bind(&payload.start_at)
    .bind(&payload.end_at)
    .bind(&recurrence)
    .bind(payload.weekday)
    .bind(&payload.start_time)
    .bind(&payload.end_time)
    .bind(&actor.username)
    .bind(&now)
    .bind(notify)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "maintenance.create",
        "maintenance_window",
        Some(&id),
        &format!("Programó ventana de mantenimiento '{}' ({})", payload.name.trim(), recurrence),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, MaintenanceWindowRow>(&format!("{MW_SELECT} WHERE id = $1"))
        .bind(&id)
        .fetch_one(&state.pool)
        .await?;
    Ok(Json(row))
}

pub async fn delete_maintenance_window(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("incidents.operate")?;
    let _ = sqlx::query("DELETE FROM maintenance_notify_state WHERE window_id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await;
    sqlx::query("DELETE FROM maintenance_windows WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

/// Evalúa si un equipo se encuentra actualmente bajo una ventana de mantenimiento activa.
pub async fn is_in_maintenance_window(
    pool: &sqlx::PgPool,
    device_id: &str,
    maintenance_until: Option<&str>,
) -> bool {
    let now = Utc::now();
    if let Some(until_str) = maintenance_until {
        if let Ok(until) = chrono::DateTime::parse_from_rfc3339(until_str) {
            if now < until.with_timezone(&Utc) {
                return true;
            }
        }
    }

    let windows = sqlx::query_as::<_, MaintenanceWindowRow>(&format!(
        "{MW_SELECT} WHERE is_enabled = 1 AND (device_id IS NULL OR device_id = $1)"
    ))
    .bind(device_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    windows.iter().any(|w| window_is_active_now(w, now))
}

fn window_is_active_now(w: &MaintenanceWindowRow, now: chrono::DateTime<Utc>) -> bool {
    if w.is_enabled == 0 {
        return false;
    }
    let cur_time = now.time();
    let cur_wd = now.weekday().num_days_from_sunday() as i64;
    match w.recurrence.as_str() {
        "once" => {
            if let (Ok(s), Ok(e)) = (
                chrono::DateTime::parse_from_rfc3339(&w.start_at),
                chrono::DateTime::parse_from_rfc3339(&w.end_at),
            ) {
                now >= s.with_timezone(&Utc) && now <= e.with_timezone(&Utc)
            } else {
                false
            }
        }
        "daily" => {
            if let (Some(st), Some(et)) = (&w.start_time, &w.end_time) {
                if let (Ok(s), Ok(e)) = (
                    NaiveTime::parse_from_str(st, "%H:%M"),
                    NaiveTime::parse_from_str(et, "%H:%M"),
                ) {
                    time_in_range(cur_time, s, e)
                } else {
                    false
                }
            } else {
                false
            }
        }
        "weekly" => {
            if w.weekday == Some(cur_wd) {
                if let (Some(st), Some(et)) = (&w.start_time, &w.end_time) {
                    if let (Ok(s), Ok(e)) = (
                        NaiveTime::parse_from_str(st, "%H:%M"),
                        NaiveTime::parse_from_str(et, "%H:%M"),
                    ) {
                        time_in_range(cur_time, s, e)
                    } else {
                        false
                    }
                } else {
                    false
                }
            } else {
                false
            }
        }
        _ => false,
    }
}

fn maintenance_window_label(w: &MaintenanceWindowRow) -> String {
    match w.recurrence.as_str() {
        "daily" => format!(
            "diario {}–{}",
            w.start_time.as_deref().unwrap_or("?"),
            w.end_time.as_deref().unwrap_or("?")
        ),
        "weekly" => format!(
            "semanal wd={} {}–{}",
            w.weekday.map(|n| n.to_string()).unwrap_or_else(|| "?".into()),
            w.start_time.as_deref().unwrap_or("?"),
            w.end_time.as_deref().unwrap_or("?")
        ),
        _ => format!("{} → {}", w.start_at, w.end_at),
    }
}

async fn notify_maintenance_transition(state: &AppState, w: &MaintenanceWindowRow, starting: bool) {
    let event = if starting {
        "maintenance_start"
    } else {
        "maintenance_end"
    };
    let scope = if w.device_id.as_deref().filter(|s| !s.is_empty()).is_some() {
        format!("Equipo {}", w.device_id.as_deref().unwrap_or(""))
    } else {
        "Toda la red (global)".into()
    };
    let window = maintenance_window_label(w);
    let mut vars: HashMap<&str, String> = HashMap::new();
    vars.insert("title", w.name.clone());
    vars.insert("scope", scope);
    vars.insert("recurrence", w.recurrence.clone());
    vars.insert("window", window);
    vars.insert("event", event.to_string());
    let (subject, body) = render_alert_message(&state.pool, event, None, &vars).await;
    dispatch_incident_notifications(
        state,
        Some(&w.id),
        event,
        None,
        None,
        "warning",
        &subject,
        &body,
    )
    .await;
}

async fn process_maintenance_transitions(state: &AppState) {
    let now = Utc::now();
    let windows = sqlx::query_as::<_, MaintenanceWindowRow>(&format!(
        "{MW_SELECT} WHERE is_enabled = 1 AND COALESCE(notify_on_transition, 1) = 1"
    ))
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    for w in windows {
        let active = window_is_active_now(&w, now);
        let prev: i64 = sqlx::query_scalar(
            "SELECT was_active FROM maintenance_notify_state WHERE window_id = $1",
        )
        .bind(&w.id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten()
        .unwrap_or(0);

        let was_active = prev != 0;
        if active == was_active {
            continue;
        }

        notify_maintenance_transition(state, &w, active).await;

        let now_str = Utc::now().to_rfc3339();
        let _ = sqlx::query(
            r#"
            INSERT INTO maintenance_notify_state (window_id, was_active, updated_at)
            VALUES ($1, $2, $3)
            ON CONFLICT(window_id) DO UPDATE SET was_active = excluded.was_active, updated_at = excluded.updated_at
            "#,
        )
        .bind(&w.id)
        .bind(if active { 1 } else { 0 })
        .bind(&now_str)
        .execute(&state.pool)
        .await;
    }
}

fn time_in_range(cur: NaiveTime, start: NaiveTime, end: NaiveTime) -> bool {
    if start <= end {
        cur >= start && cur <= end
    } else {
        cur >= start || cur <= end
    }
}

fn criticality_rank(c: &str) -> u8 {
    match c {
        "critical" => 4,
        "high" => 3,
        "warning" => 2,
        _ => 1,
    }
}

fn rule_matches_event(
    rule: &AlertRuleRow,
    event_type: &str,
    device_type: Option<&str>,
    department: Option<&str>,
    sev_rank: u8,
) -> bool {
    let ev_ok = serde_json::from_str::<Vec<String>>(&rule.event_types_json)
        .map(|list| list.is_empty() || list.iter().any(|e| e == event_type))
        .unwrap_or(true);
    let dt_ok = serde_json::from_str::<Vec<String>>(&rule.device_types_json)
        .map(|list| {
            list.is_empty()
                || device_type
                    .map(|dt| list.iter().any(|x| x == dt))
                    .unwrap_or(true)
        })
        .unwrap_or(true);
    let dep_ok = serde_json::from_str::<Vec<String>>(&rule.departments_json)
        .map(|list| {
            list.is_empty()
                || department
                    .map(|dep| list.iter().any(|x| x.eq_ignore_ascii_case(dep)))
                    .unwrap_or(false)
        })
        .unwrap_or(true);
    ev_ok && dt_ok && dep_ok && sev_rank >= criticality_rank(&rule.min_criticality)
}

/// Evita reavisar el mismo incidente/asunto al mismo canal dentro del cooldown.
async fn recently_notified(
    pool: &sqlx::PgPool,
    incident_id: Option<&str>,
    channel_id: &str,
    subject: &str,
    renotify_min: i64,
) -> bool {
    if renotify_min <= 0 {
        return false;
    }
    let cutoff = (Utc::now() - ChronoDuration::minutes(renotify_min)).to_rfc3339();
    if let Some(inc) = incident_id.filter(|s| !s.is_empty()) {
        let count: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(*) FROM alert_deliveries
            WHERE channel_id = $1 AND incident_id = $2
              AND status IN ('sent', 'pending')
              AND created_at >= $3
            "#,
        )
        .bind(channel_id)
        .bind(inc)
        .bind(&cutoff)
        .fetch_one(pool)
        .await
        .unwrap_or(0);
        return count > 0;
    }
    let count: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*) FROM alert_deliveries
        WHERE channel_id = $1 AND subject = $2
          AND status IN ('sent', 'pending')
          AND created_at >= $3
        "#,
    )
    .bind(channel_id)
    .bind(subject)
    .bind(&cutoff)
    .fetch_one(pool)
    .await
    .unwrap_or(0);
    count > 0
}

/// Encola notificaciones en `alert_deliveries`.
/// Si el canal tiene políticas P1–P4 (WhatsApp), solo mandan las habilitadas.
/// Si no hay políticas para el canal, se usan reglas clásicas / umbral del canal.
#[allow(clippy::too_many_arguments)]
pub async fn dispatch_incident_notifications(
    state: &AppState,
    incident_id: Option<&str>,
    event_type: &str,
    device_type: Option<&str>,
    department: Option<&str>,
    severity: &str,
    subject: &str,
    body: &str,
) {
    let channels = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE is_enabled = 1 AND escalation_level = 1",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    let policies = sqlx::query_as::<_, AlertPolicyRow>(POLICY_SELECT)
        .fetch_all(&state.pool)
        .await
        .unwrap_or_default();

    let rules = sqlx::query_as::<_, AlertRuleRow>(
        "SELECT id, name, channel_id, event_types_json, device_types_json, departments_json, min_criticality, escalation_after_min, renotify_interval_min, is_enabled, created_at, updated_at FROM alert_rules WHERE is_enabled = 1 AND escalation_after_min = 0",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    let sev_rank = criticality_rank(severity);
    let now = Utc::now().to_rfc3339();
    let org = crate::company::effective_organization_name(
        &state.pool,
        &state.config.server.organization_name,
    )
    .await;
    let html_body = build_html_alert(subject, body, severity, &org);

    for ch in channels {
        let ch_policies: Vec<&AlertPolicyRow> = policies
            .iter()
            .filter(|p| policy_applies_to_channel(p, &ch))
            .collect();

        let (should_send, renotify_min) = if !ch_policies.is_empty() {
            // Políticas definidas para este canal (p. ej. WhatsApp): solo las enabled que matchean.
            let matching: Vec<&AlertPolicyRow> = ch_policies
                .iter()
                .copied()
                .filter(|p| {
                    p.is_enabled == 1
                        && policy_matches_event(p, event_type, device_type, severity)
                })
                .collect();
            if matching.is_empty() {
                (false, 0)
            } else {
                let cool = matching
                    .iter()
                    .map(|p| p.renotify_interval_min)
                    .max()
                    .unwrap_or(60);
                (true, cool)
            }
        } else {
            let ch_rules: Vec<&AlertRuleRow> =
                rules.iter().filter(|r| r.channel_id == ch.id).collect();
            if ch_rules.is_empty() {
                let ok = sev_rank >= criticality_rank(&ch.min_criticality);
                let cool = if ok && ch.channel_type == "whatsapp" {
                    15
                } else {
                    0
                };
                (ok, cool)
            } else {
                let matching: Vec<&AlertRuleRow> = ch_rules
                    .iter()
                    .copied()
                    .filter(|r| {
                        rule_matches_event(r, event_type, device_type, department, sev_rank)
                    })
                    .collect();
                if matching.is_empty() {
                    (false, 0)
                } else {
                    let cool = matching
                        .iter()
                        .map(|r| r.renotify_interval_min)
                        .max()
                        .unwrap_or(0);
                    (true, cool)
                }
            }
        };

        if !should_send {
            continue;
        }

        if recently_notified(&state.pool, incident_id, &ch.id, subject, renotify_min).await {
            tracing::debug!(
                channel = %ch.name,
                event_type,
                renotify_min,
                "Alerta suprimida por cooldown anti-reaviso"
            );
            continue;
        }

        let deliv_id = Uuid::new_v4().to_string();
        let _ = sqlx::query(
            r#"
            INSERT INTO alert_deliveries (
                id, incident_id, channel_id, channel_name, channel_type,
                subject, body, html_body, status, attempts, max_attempts, next_retry_at, created_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', 0, 4, $9, $10)
            "#,
        )
        .bind(&deliv_id)
        .bind(incident_id)
        .bind(&ch.id)
        .bind(&ch.name)
        .bind(&ch.channel_type)
        .bind(subject)
        .bind(body)
        .bind(&html_body)
        .bind(&now)
        .bind(&now)
        .execute(&state.pool)
        .await;
    }
}

/// Worker en segundo plano que procesa la cola persistente de alertas con reintentos exponenciales
/// y evalúa escalamiento/re-notificaciones de incidentes abiertos sin reconocimiento.
pub fn spawn_alert_delivery_worker(state: AppState) {
    tokio::spawn(async move {
        let mut queue_tick = tokio::time::interval(Duration::from_secs(5));
        let mut esc_tick = tokio::time::interval(Duration::from_secs(60));

        loop {
            tokio::select! {
                _ = queue_tick.tick() => {
                    process_pending_deliveries(&state).await;
                }
                _ = esc_tick.tick() => {
                    process_escalations(&state).await;
                    process_maintenance_transitions(&state).await;
                }
            }
        }
    });
}

async fn process_pending_deliveries(state: &AppState) {
    #[derive(sqlx::FromRow)]
    struct PendingRow {
        id: String,
        channel_id: String,
        subject: String,
        body: String,
        html_body: Option<String>,
        attempts: i64,
        max_attempts: i64,
    }

    let now_str = Utc::now().to_rfc3339();
    let rows = sqlx::query_as::<_, PendingRow>(
        r#"
        SELECT id, channel_id, subject, body, html_body, attempts, max_attempts
        FROM alert_deliveries
        WHERE status = 'pending' AND next_retry_at <= $1
        ORDER BY created_at ASC
        LIMIT 25
        "#,
    )
    .bind(&now_str)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    for item in rows {
        let ch_opt = sqlx::query_as::<_, AlertChannelRow>(
            "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = $1",
        )
        .bind(&item.channel_id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();

        let Some(ch) = ch_opt else {
            let _ = sqlx::query(
                "UPDATE alert_deliveries SET status = 'failed', last_error = 'Canal eliminado' WHERE id = $1",
            )
            .bind(&item.id)
            .execute(&state.pool)
            .await;
            continue;
        };

        let next_attempt = item.attempts + 1;
        match send_to_channel(state, &ch, &item.subject, &item.body, item.html_body.as_deref()).await {
            Ok(()) => {
                let _ = sqlx::query(
                    "UPDATE alert_deliveries SET status = 'sent', attempts = $1, sent_at = $2, last_error = NULL WHERE id = $3",
                )
                .bind(next_attempt)
                .bind(Utc::now().to_rfc3339())
                .bind(&item.id)
                .execute(&state.pool)
                .await;
            }
            Err(err) => {
                let err_msg = err.to_string();
                if next_attempt >= item.max_attempts {
                    tracing::warn!(
                        "Alerta '{}' falló definitivamente en '{}' tras {} intentos: {}",
                        item.subject,
                        ch.name,
                        next_attempt,
                        err_msg
                    );
                    let _ = sqlx::query(
                        "UPDATE alert_deliveries SET status = 'failed', attempts = $1, last_error = $2 WHERE id = $3",
                    )
                    .bind(next_attempt)
                    .bind(&err_msg)
                    .bind(&item.id)
                    .execute(&state.pool)
                    .await;
                } else {
                    let backoff_sec = match next_attempt {
                        1 => 15,
                        2 => 45,
                        3 => 180,
                        _ => 600,
                    };
                    let next_retry = (Utc::now() + ChronoDuration::seconds(backoff_sec)).to_rfc3339();
                    let _ = sqlx::query(
                        "UPDATE alert_deliveries SET attempts = $1, next_retry_at = $2, last_error = $3 WHERE id = $4",
                    )
                    .bind(next_attempt)
                    .bind(&next_retry)
                    .bind(&err_msg)
                    .bind(&item.id)
                    .execute(&state.pool)
                    .await;
                }
            }
        }
    }
}

async fn process_escalations(state: &AppState) {
    #[derive(sqlx::FromRow)]
    struct OpenInc {
        id: String,
        title: String,
        severity: String,
        escalation_level: i64,
        started_at: String,
        #[allow(dead_code)]
        last_notified_at: Option<String>,
        device_name: String,
        device_ip: String,
    }

    let open = sqlx::query_as::<_, OpenInc>(
        r#"
        SELECT i.id, i.title, i.severity, i.escalation_level, i.started_at, i.last_notified_at,
               d.display_name as device_name, d.ip_address as device_ip
        FROM incidents i
        JOIN devices d ON d.id = i.device_id
        WHERE i.status = 'open' AND i.severity IN ('critical', 'high')
        "#,
    )
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    if open.is_empty() {
        return;
    }

    let esc_channels = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE is_enabled = 1 AND escalation_level >= 2",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    let now = Utc::now();
    let now_str = now.to_rfc3339();

    for inc in open {
        let Ok(started) = chrono::DateTime::parse_from_rfc3339(&inc.started_at) else {
            continue;
        };
        let elapsed_min = (now - started.with_timezone(&Utc)).num_minutes();

        // Escalamiento Nivel 2 si lleva >= 10 minutos abierto sin acuse de recibo
        if inc.escalation_level < 2 && elapsed_min >= 10 && !esc_channels.is_empty() {
            let subject = format!("[MON-RED ESCALAMIENTO L2] {}", inc.title);
            let body = format!(
                "El incidente en '{}' ({}) lleva {} minutos ABIERTO sin acuse de recibo.\nSeveridad: {}\nRequiere atención inmediata.",
                inc.device_name, inc.device_ip, elapsed_min, inc.severity
            );
            let org = crate::company::effective_organization_name(
                &state.pool,
                &state.config.server.organization_name,
            )
            .await;
            let html = build_html_alert(&subject, &body, "critical", &org);

            for ch in &esc_channels {
                if criticality_rank(&inc.severity) >= criticality_rank(&ch.min_criticality) {
                    let _ = sqlx::query(
                        r#"
                        INSERT INTO alert_deliveries (
                            id, incident_id, channel_id, channel_name, channel_type,
                            subject, body, html_body, status, attempts, max_attempts, next_retry_at, created_at
                        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', 0, 4, $9, $10)
                        "#,
                    )
                    .bind(Uuid::new_v4().to_string())
                    .bind(&inc.id)
                    .bind(&ch.id)
                    .bind(&ch.name)
                    .bind(&ch.channel_type)
                    .bind(&subject)
                    .bind(&body)
                    .bind(&html)
                    .bind(&now_str)
                    .bind(&now_str)
                    .execute(&state.pool)
                    .await;
                }
            }

            let _ = sqlx::query(
                "UPDATE incidents SET escalation_level = 2, last_notified_at = $1 WHERE id = $2",
            )
            .bind(&now_str)
            .bind(&inc.id)
            .execute(&state.pool)
            .await;
        }
    }
}

fn build_html_alert(subject: &str, body: &str, severity: &str, org: &str) -> String {
    let badge_color = match severity {
        "critical" => "#dc2626",
        "high" => "#d97706",
        "warning" => "#ca8a04",
        _ => "#059669",
    };
    let escaped_body = body
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('\n', "<br/>");
    format!(
        r#"<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
  <div style="background:#0f172a;color:#fff;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;">
    <strong>MON-RED · {org}</strong>
    <span style="background:{badge_color};color:#fff;padding:3px 10px;border-radius:999px;font-size:11px;text-transform:uppercase;">{severity}</span>
  </div>
  <div style="padding:20px;background:#fff;color:#111827;">
    <h2 style="margin:0 0 12px 0;font-size:16px;">{subject}</h2>
    <p style="margin:0;font-size:13px;line-height:1.6;color:#374151;">{escaped_body}</p>
  </div>
  <div style="padding:12px 20px;background:#f9fafb;color:#6b7280;font-size:11px;border-top:1px solid #e5e7eb;">
    Notificación automática generada por MON-RED 2.0 · {ts} UTC
  </div>
</div>"#,
        org = org,
        badge_color = badge_color,
        severity = severity,
        subject = subject,
        escaped_body = escaped_body,
        ts = Utc::now().format("%Y-%m-%d %H:%M:%S")
    )
}

pub async fn send_to_channel(
    state: &AppState,
    ch: &AlertChannelRow,
    subject: &str,
    body: &str,
    html_body: Option<&str>,
) -> anyhow::Result<()> {
    let raw_cfg: Value = serde_json::from_str(&ch.config_json)?;
    let cfg = state.secret_box.decrypt_json_secrets(raw_cfg)?;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;

    match ch.channel_type.as_str() {
        "telegram" => {
            let token = cfg["bot_token"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta bot_token"))?;
            let chat_id = cfg["chat_id"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta chat_id"))?;
            let url = format!("https://api.telegram.org/bot{}/sendMessage", token);
            let text = format!("{}\n\n{}", subject, body);
            let resp = http
                .post(url)
                .json(&json!({ "chat_id": chat_id, "text": text }))
                .send()
                .await?;
            if !resp.status().is_success() {
                anyhow::bail!("Telegram HTTP {}", resp.status());
            }
        }
        "whatsapp" => {
            // whatsapp-web.js: POST JSON { number, text } a /message/sendText/{instance}
            let api_url = cfg_str(&cfg, &["api_url"])
                .ok_or_else(|| anyhow::anyhow!("Falta api_url de WhatsApp (whatsapp-web.js)"))?;
            let api_url = ensure_outbound_url(api_url).await?;
            let api_key = cfg_str(&cfg, &["api_key", "bearer_token"]).unwrap_or("");
            let phone = cfg_str(&cfg, &["phone", "to"]).ok_or_else(|| {
                anyhow::anyhow!("Falta destino WhatsApp (teléfono E.164 o JID de grupo)")
            })?;
            let text = format!("*{}*\n\n{}", subject, body);

            let mut req = http.post(&api_url).json(&json!({
                "number": phone,
                "text": text,
                "message": text,
                "source": "MON-RED"
            }));
            if !api_key.is_empty() {
                req = req.header("apikey", api_key).bearer_auth(api_key);
            }
            let resp = match req.send().await {
                Ok(resp) => resp,
                Err(err) if err.is_connect() => {
                    let _ = tokio::task::spawn_blocking(ensure_local_whatsapp_bridge).await;
                    tokio::time::sleep(Duration::from_secs(3)).await;
                    let mut retry = http.post(&api_url).json(&json!({
                        "number": phone,
                        "text": text,
                        "message": text,
                        "source": "MON-RED"
                    }));
                    if !api_key.is_empty() {
                        retry = retry.header("apikey", api_key).bearer_auth(api_key);
                    }
                    retry.send().await?
                }
                Err(err) => return Err(err.into()),
            };
            if !resp.status().is_success() {
                let status = resp.status();
                let detail = resp.text().await.unwrap_or_default();
                let detail = detail.chars().take(200).collect::<String>();
                if detail.is_empty() {
                    anyhow::bail!("WhatsApp API HTTP {status}");
                }
                anyhow::bail!("WhatsApp API HTTP {status}: {detail}");
            }
        }
        "webhook" => {
            let url = cfg["url"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta url de webhook"))?;
            let url = ensure_outbound_url(url).await?;
            let resp = http
                .post(url)
                .json(&json!({
                    "source": "MON-RED",
                    "title": subject,
                    "text": format!("{}\n{}", subject, body),
                    "content": format!("**{}**\n{}", subject, body),
                    "timestamp": Utc::now().to_rfc3339()
                }))
                .send()
                .await?;
            if !resp.status().is_success() {
                anyhow::bail!("Webhook HTTP {}", resp.status());
            }
        }
        "email" => {
            let host = cfg["smtp_host"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta smtp_host"))?;
            let port = cfg["smtp_port"].as_u64().unwrap_or(587) as u16;
            let tls_mode = cfg["tls_mode"].as_str().unwrap_or("starttls");
            let username = cfg["smtp_user"].as_str().unwrap_or("");
            let password = cfg["smtp_pass"].as_str().unwrap_or("");
            let from = cfg["from"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta remitente 'from'"))?;
            let to_raw = cfg["to"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta destinatario 'to'"))?;

            let mut msg_builder = Message::builder().from(from.parse()?).subject(subject);
            for recipient in to_raw.split(',').map(|s| s.trim()).filter(|s| !s.is_empty()) {
                msg_builder = msg_builder.to(recipient.parse()?);
            }

            let email = if let Some(html) = html_body {
                msg_builder.multipart(MultiPart::alternative_plain_html(
                    body.to_string(),
                    html.to_string(),
                ))?
            } else {
                msg_builder.body(body.to_string())?
            };

            let mut transport_builder = match tls_mode {
                "smtps" => AsyncSmtpTransport::<Tokio1Executor>::relay(host)?.port(port),
                "none" => {
                    if !state.config.server.allow_insecure_smtp {
                        anyhow::bail!(
                            "SMTP tls_mode=none bloqueado. Usa starttls/smtps o allow_insecure_smtp=true solo en lab."
                        );
                    }
                    AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(host).port(port)
                }
                _ => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(host)?.port(port),
            };
            if !username.is_empty() {
                transport_builder = transport_builder
                    .credentials(Credentials::new(username.to_string(), password.to_string()));
            }
            let mailer = transport_builder.build();
            mailer.send(email).await?;
        }
        other => anyhow::bail!("Tipo de canal no soportado: {}", other),
    }

    Ok(())
}

struct LocalWhatsAppBridge {
    url: String,
    key: Option<String>,
    port: u16,
}

fn whatsapp_bridge_dir() -> Option<std::path::PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            dirs.push(dir.join("integrations").join("whatsapp-webjs"));
            if let Some(parent) = dir.parent() {
                dirs.push(parent.join("integrations").join("whatsapp-webjs"));
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        dirs.push(cwd.join("integrations").join("whatsapp-webjs"));
    }
    dirs.into_iter()
        .find(|dir| dir.join(".env").is_file() || dir.join("server.js").is_file())
}

fn read_env_value(contents: &str, key: &str) -> Option<String> {
    for line in contents.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some((name, value)) = trimmed.split_once('=') else {
            continue;
        };
        if name.trim() != key {
            continue;
        }
        let mut value = value.trim().to_string();
        if (value.starts_with('"') && value.ends_with('"'))
            || (value.starts_with('\'') && value.ends_with('\''))
        {
            value = value[1..value.len() - 1].to_string();
        }
        if !value.is_empty() {
            return Some(value);
        }
    }
    None
}

fn bridge_port_open(port: u16) -> bool {
    std::net::TcpStream::connect_timeout(
        &std::net::SocketAddr::from(([127, 0, 0, 1], port)),
        Duration::from_millis(250),
    )
    .is_ok()
}

pub fn ensure_local_whatsapp_bridge() {
    let Some(dir) = whatsapp_bridge_dir() else {
        return;
    };
    if !dir.join("server.js").is_file() || !dir.join(".env").is_file() {
        return;
    }
    let port = local_whatsapp_bridge().port;
    if bridge_port_open(port) {
        return;
    }
    let mut cmd = std::process::Command::new("node");
    cmd.arg("server.js")
        .current_dir(&dir)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    if dir.join(".wwebjs_auth").is_dir() {
        cmd.env("HEADLESS", "true");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    match cmd.spawn() {
        Ok(_) => tracing::info!("Puente WhatsApp arrancado en segundo plano"),
        Err(err) => tracing::warn!("No se pudo arrancar el puente WhatsApp: {err}"),
    }
}

pub fn spawn_whatsapp_bridge_watch() {
    tokio::spawn(async move {
        loop {
            let _ = tokio::task::spawn_blocking(ensure_local_whatsapp_bridge).await;
            tokio::time::sleep(Duration::from_secs(20)).await;
        }
    });
}

fn local_whatsapp_bridge() -> LocalWhatsAppBridge {
    let mut port = 3001u16;
    let mut key = None;
    if let Some(dir) = whatsapp_bridge_dir() {
        if let Ok(contents) = std::fs::read_to_string(dir.join(".env")) {
            if let Some(raw_port) = read_env_value(&contents, "PORT") {
                if let Ok(parsed) = raw_port.parse::<u16>() {
                    port = parsed;
                }
            }
            key = read_env_value(&contents, "AUTHENTICATION_API_KEY");
        }
    }
    LocalWhatsAppBridge {
        url: format!("http://127.0.0.1:{port}/message/sendText/monred"),
        key,
        port,
    }
}

fn apply_whatsapp_local_defaults(config: Value) -> Value {
    let mut config = normalize_whatsapp_config(config);
    let local = local_whatsapp_bridge();
    if let Some(obj) = config.as_object_mut() {
        let url_missing = obj
            .get("api_url")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .is_none();
        if url_missing {
            obj.insert("api_url".into(), Value::String(local.url));
        }
        let key_missing = obj
            .get("api_key")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.starts_with("••••"))
            .is_none();
        if key_missing {
            if let Some(key) = local.key {
                obj.insert("api_key".into(), Value::String(key));
            }
        }
    }
    config
}

#[derive(Debug, serde::Deserialize)]
struct WhatsAppGroup {
    id: String,
    name: String,
}

#[derive(Debug, serde::Deserialize)]
struct WhatsAppGroupsResponse {
    groups: Vec<WhatsAppGroup>,
}

pub async fn whatsapp_setup(actor: AuthUser) -> AppResult<Json<Value>> {
    actor.require_permission("incidents.manage")?;
    let _ = tokio::task::spawn_blocking(ensure_local_whatsapp_bridge).await;
    let local = local_whatsapp_bridge();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    let mut bridge_ready = false;
    let mut groups = Vec::new();
    let mut message = if local.key.is_some() {
        "Puente local encontrado.".to_string()
    } else {
        "No hay puente local configurado. Arranca integrations/whatsapp-webjs/iniciar.ps1 y vuelve a abrir este formulario.".to_string()
    };

    if let Some(key) = local.key.as_deref() {
        let status_url = format!("http://127.0.0.1:{}/status", local.port);
        match client.get(&status_url).header("apikey", key).send().await {
            Ok(resp) if resp.status().is_success() => {
                let body: Value = resp.json().await.unwrap_or(Value::Null);
                bridge_ready = body.get("ready").and_then(|v| v.as_bool()).unwrap_or(false);
                if bridge_ready {
                    let groups_url = format!("http://127.0.0.1:{}/groups", local.port);
                    match client.get(&groups_url).header("apikey", key).send().await {
                        Ok(groups_resp) if groups_resp.status().is_success() => {
                            if let Ok(parsed) = groups_resp.json::<WhatsAppGroupsResponse>().await {
                                groups = parsed
                                    .groups
                                    .into_iter()
                                    .filter(|g| !g.id.is_empty())
                                    .map(|g| json!({ "id": g.id, "name": g.name }))
                                    .collect();
                            }
                            message = if groups.is_empty() {
                                "WhatsApp está conectado, pero no se encontraron grupos.".to_string()
                            } else {
                                "WhatsApp conectado. Elige el grupo.".to_string()
                            };
                        }
                        Ok(groups_resp) => {
                            message = format!(
                                "WhatsApp conectado, pero no se pudieron listar los grupos (HTTP {}). Reinicia el puente para cargar la lista.",
                                groups_resp.status()
                            );
                        }
                        Err(_) => {
                            message = "WhatsApp conectado, pero no se pudieron listar los grupos.".to_string();
                        }
                    }
                } else {
                    message = "El puente está en marcha, pero WhatsApp aún no está listo. Escanea el QR.".to_string();
                }
            }
            Ok(_) => {
                message = "El puente respondió, pero la clave local no coincide.".to_string();
            }
            Err(_) => {
                message = "El puente de WhatsApp se está iniciando. Espera unos segundos y pulsa Actualizar grupos.".to_string();
            }
        }
    }

    Ok(Json(json!({
        "bridge_url": local.url,
        "has_local_key": local.key.is_some(),
        "bridge_ready": bridge_ready,
        "message": message,
        "groups": groups,
    })))
}

fn validate_channel_destination(channel_type: &str, config: &Value) -> AppResult<()> {
    let raw = match channel_type {
        "webhook" => config.get("url").and_then(|v| v.as_str()),
        "whatsapp" => config.get("api_url").and_then(|v| v.as_str()),
        _ => return Ok(()),
    };
    let Some(raw) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Err(AppError::BadRequest(
            if channel_type == "webhook" {
                "Falta la URL del webhook".into()
            } else {
                "Falta api_url de WhatsApp".into()
            },
        ));
    };
    validate_outbound_url_syntax(raw).map_err(AppError::BadRequest)
}

pub fn validate_outbound_url_syntax(raw: &str) -> Result<(), String> {
    let url = reqwest::Url::parse(raw.trim()).map_err(|_| "URL inválida".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Solo se permiten direcciones http o https".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("La URL no puede incluir usuario o contraseña".into());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "La URL no tiene servidor".to_string())?;
    if host_is_blocked(host) {
        return Err(
            "Ese destino no está permitido: loopback, enlace local o servicio de metadatos".into(),
        );
    }
    Ok(())
}

fn host_is_blocked(host: &str) -> bool {
    let h = host
        .trim_matches(|c| c == '[' || c == ']')
        .to_ascii_lowercase();
    // localhost / 127.0.0.1 se permiten: el puente whatsapp-web.js corre en el mismo PC.
    // Seguimos bloqueando metadatos cloud y hosts numéricos ambiguos sin puntos.
    if h == "metadata.google.internal" || h == "metadata" {
        return true;
    }
    if h.chars().all(|c| c.is_ascii_digit()) && !h.is_empty() {
        return true;
    }
    if let Ok(ip) = h.parse::<std::net::IpAddr>() {
        return ip_is_blocked(&ip);
    }
    false
}

fn ip_is_blocked(ip: &std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            // Permitir loopback (127.0.0.1) para gateways WhatsApp locales.
            // Bloquear metadata AWS/GCP (169.254.169.254 = link-local) y especiales.
            v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_link_local()
                || v4.octets()[0] == 0
        }
        std::net::IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return ip_is_blocked(&std::net::IpAddr::V4(v4));
            }
            // Permitir ::1 (loopback local); bloquear link-local / multicast / unspecified
            v6.is_unspecified()
                || v6.is_multicast()
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

async fn ensure_outbound_url(raw: &str) -> anyhow::Result<String> {
    validate_outbound_url_syntax(raw).map_err(|e| anyhow::anyhow!(e))?;
    let url = reqwest::Url::parse(raw.trim())?;
    let host = url.host_str().unwrap_or("");
    let bare = host.trim_matches(|c| c == '[' || c == ']');
    if bare.parse::<std::net::IpAddr>().is_err() {
        let port = url.port_or_known_default().unwrap_or(443);
        let addrs = tokio::net::lookup_host((bare, port))
            .await
            .map_err(|_| anyhow::anyhow!("No se pudo resolver el destino de la alerta"))?;
        let mut any = false;
        for addr in addrs {
            any = true;
            if ip_is_blocked(&addr.ip()) {
                anyhow::bail!("El destino de la alerta resuelve a una dirección prohibida");
            }
        }
        if !any {
            anyhow::bail!("El destino de la alerta no resolvió ninguna dirección");
        }
    }
    Ok(url.to_string())
}

#[cfg(test)]
mod url_tests {
    use super::validate_outbound_url_syntax;

    #[test]
    fn rejects_metadata_allows_local_whatsapp_bridge() {
        assert!(validate_outbound_url_syntax("http://127.0.0.1:3001/message/sendText/monred").is_ok());
        assert!(validate_outbound_url_syntax("http://localhost:3001/message/sendText/monred").is_ok());
        assert!(validate_outbound_url_syntax("http://[::1]:3001/hook").is_ok());
        assert!(validate_outbound_url_syntax("http://169.254.169.254/latest").is_err());
        assert!(validate_outbound_url_syntax("file:///etc/passwd").is_err());
        assert!(validate_outbound_url_syntax("http://user:pass@example.com/hook").is_err());
    }

    #[test]
    fn allows_public_and_lan() {
        assert!(validate_outbound_url_syntax("https://hooks.example.com/mon-red").is_ok());
        assert!(validate_outbound_url_syntax("http://192.168.1.20:3001/message/sendText/monred").is_ok());
    }
}
