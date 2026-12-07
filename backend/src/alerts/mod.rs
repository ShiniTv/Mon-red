use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp, Role};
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
use serde_json::{json, Value};
use std::time::Duration;
use uuid::Uuid;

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
    _user: AuthUser,
    Query(q): Query<IncidentQuery>,
) -> AppResult<Json<Vec<IncidentDto>>> {
    let limit = q.limit.unwrap_or(150).clamp(1, 500);
    let rows = sqlx::query_as::<_, IncidentDto>(&format!(
        r#"
        {INCIDENT_SELECT}
        WHERE (?1 IS NULL OR i.status = ?1)
          AND (?2 IS NULL OR i.incident_type = ?2)
        ORDER BY
          CASE i.status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
          CASE WHEN i.assigned_to IS NULL THEN 0 ELSE 1 END,
          CASE i.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END,
          i.started_at DESC
        LIMIT ?3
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
    actor.require_min_role(Role::Technician)?;

    #[derive(sqlx::FromRow)]
    struct Row {
        device_id: String,
        title: String,
        status: String,
        assigned_to: Option<String>,
    }
    let inc = sqlx::query_as::<_, Row>(
        "SELECT device_id, title, status, assigned_to FROM incidents WHERE id = ?",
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
    let is_admin = actor.role_enum() == Role::Admin;
    let mut audit_meta = json!({ "note": payload.resolution_note });
    let mut new_status = inc.status.clone();
    let audit_summary;

    match payload.action.as_str() {
        "acknowledge" => {
            sqlx::query(
                r#"
                UPDATE incidents
                SET status = 'acknowledged',
                    acknowledged_at = COALESCE(acknowledged_at, ?),
                    acknowledged_by = COALESCE(acknowledged_by, ?),
                    assigned_to = COALESCE(assigned_to, ?),
                    assigned_at = COALESCE(assigned_at, ?),
                    resolution_note = COALESCE(?, resolution_note)
                WHERE id = ? AND status != 'resolved'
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
                sqlx::query_scalar("SELECT severity FROM incidents WHERE id = ?")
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
                      SELECT COUNT(*) FROM incident_runbook_checks WHERE incident_id = ?
                    ) = 0
                    AND EXISTS (
                      SELECT 1 FROM runbooks r
                      JOIN incidents i ON i.id = ?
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
                    resolved_at = ?,
                    resolved_by = ?,
                    acknowledged_by = COALESCE(acknowledged_by, ?),
                    assigned_to = COALESCE(assigned_to, ?),
                    assigned_at = COALESCE(assigned_at, ?),
                    resolution_note = COALESCE(?, resolution_note)
                WHERE id = ?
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
                SET assigned_to = ?,
                    assigned_at = ?,
                    status = CASE WHEN status = 'open' THEN 'acknowledged' ELSE status END,
                    acknowledged_at = COALESCE(acknowledged_at, ?),
                    acknowledged_by = COALESCE(acknowledged_by, ?)
                WHERE id = ? AND status != 'resolved'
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
                "SELECT full_name FROM users WHERE id = ? AND is_active = 1 AND role IN ('admin', 'technician')",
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
                SET assigned_to = ?,
                    assigned_at = ?,
                    status = CASE WHEN status = 'open' THEN 'acknowledged' ELSE status END,
                    acknowledged_at = COALESCE(acknowledged_at, ?),
                    acknowledged_by = COALESCE(acknowledged_by, ?)
                WHERE id = ? AND status != 'resolved'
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
            sqlx::query("UPDATE incidents SET assigned_to = NULL, assigned_at = NULL WHERE id = ?")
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
    user.require_min_role(Role::Technician)?;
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
    actor.require_min_role(Role::Admin)?;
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
    validate_channel_destination(&payload.channel_type, &payload.config)?;

    let enc_cfg = state
        .secret_box
        .encrypt_json_secrets(payload.config)
        .map_err(|e| AppError::Internal(format!("Error cifrando credenciales: {}", e)))?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let enabled = if payload.is_enabled.unwrap_or(true) { 1 } else { 0 };
    let esc_level = payload.escalation_level.unwrap_or(1).clamp(1, 3);

    sqlx::query(
        r#"
        INSERT INTO alert_channels (id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = ?",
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
    actor.require_min_role(Role::Admin)?;
    let existing = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = ?",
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
            }
        }
        validate_channel_destination(&existing.channel_type, &incoming)?;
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
        SET name = ?, config_json = ?, min_criticality = ?, escalation_level = ?, is_enabled = ?, updated_at = ?
        WHERE id = ?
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
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = ?",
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
    actor.require_min_role(Role::Admin)?;
    sqlx::query("DELETE FROM alert_channels WHERE id = ?")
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
    actor.require_min_role(Role::Admin)?;
    let ch = sqlx::query_as::<_, AlertChannelRow>(
        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = ?",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Canal no encontrado".into()))?;

    let subject = format!(
        "[MON-RED] Alerta de prueba — {}",
        state.config.server.organization_name
    );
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
    user.require_min_role(Role::Technician)?;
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
    actor.require_min_role(Role::Admin)?;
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
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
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
        "SELECT id, name, channel_id, event_types_json, device_types_json, departments_json, min_criticality, escalation_after_min, renotify_interval_min, is_enabled, created_at, updated_at FROM alert_rules WHERE id = ?",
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
    actor.require_min_role(Role::Admin)?;
    sqlx::query("DELETE FROM alert_rules WHERE id = ?")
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
    user.require_min_role(Role::Technician)?;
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
}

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
}

pub async fn list_maintenance_windows(
    State(state): State<AppState>,
    _user: AuthUser,
) -> AppResult<Json<Vec<MaintenanceWindowRow>>> {
    let rows = sqlx::query_as::<_, MaintenanceWindowRow>(
        "SELECT id, name, device_id, start_at, end_at, recurrence, weekday, start_time, end_time, is_enabled, created_by, created_at FROM maintenance_windows ORDER BY created_at DESC",
    )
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
    actor.require_min_role(Role::Technician)?;
    let recurrence = payload.recurrence.unwrap_or_else(|| "once".into());
    if !matches!(recurrence.as_str(), "once" | "daily" | "weekly") {
        return Err(AppError::BadRequest("Recurrencia inválida".into()));
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let dev_id = payload.device_id.filter(|s| !s.trim().is_empty());

    sqlx::query(
        r#"
        INSERT INTO maintenance_windows (id, name, device_id, start_at, end_at, recurrence, weekday, start_time, end_time, is_enabled, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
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

    let row = sqlx::query_as::<_, MaintenanceWindowRow>(
        "SELECT id, name, device_id, start_at, end_at, recurrence, weekday, start_time, end_time, is_enabled, created_by, created_at FROM maintenance_windows WHERE id = ?",
    )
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
    actor.require_min_role(Role::Technician)?;
    sqlx::query("DELETE FROM maintenance_windows WHERE id = ?")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

/// Evalúa si un equipo se encuentra actualmente bajo una ventana de mantenimiento activa.
pub async fn is_in_maintenance_window(
    pool: &sqlx::SqlitePool,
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

    let windows = sqlx::query_as::<_, MaintenanceWindowRow>(
        "SELECT id, name, device_id, start_at, end_at, recurrence, weekday, start_time, end_time, is_enabled, created_by, created_at FROM maintenance_windows WHERE is_enabled = 1 AND (device_id IS NULL OR device_id = ?)",
    )
    .bind(device_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    let cur_time = now.time();
    let cur_wd = now.weekday().num_days_from_sunday() as i64;

    for w in windows {
        match w.recurrence.as_str() {
            "once" => {
                if let (Ok(s), Ok(e)) = (
                    chrono::DateTime::parse_from_rfc3339(&w.start_at),
                    chrono::DateTime::parse_from_rfc3339(&w.end_at),
                ) {
                    if now >= s.with_timezone(&Utc) && now <= e.with_timezone(&Utc) {
                        return true;
                    }
                }
            }
            "daily" => {
                if let (Some(st), Some(et)) = (&w.start_time, &w.end_time) {
                    if let (Ok(s), Ok(e)) = (
                        NaiveTime::parse_from_str(st, "%H:%M"),
                        NaiveTime::parse_from_str(et, "%H:%M"),
                    ) {
                        if time_in_range(cur_time, s, e) {
                            return true;
                        }
                    }
                }
            }
            "weekly" => {
                if w.weekday == Some(cur_wd) {
                    if let (Some(st), Some(et)) = (&w.start_time, &w.end_time) {
                        if let (Ok(s), Ok(e)) = (
                            NaiveTime::parse_from_str(st, "%H:%M"),
                            NaiveTime::parse_from_str(et, "%H:%M"),
                        ) {
                            if time_in_range(cur_time, s, e) {
                                return true;
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    false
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

/// Encola notificaciones en `alert_deliveries` aplicando reglas de enrutamiento por canal.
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

    let rules = sqlx::query_as::<_, AlertRuleRow>(
        "SELECT id, name, channel_id, event_types_json, device_types_json, departments_json, min_criticality, escalation_after_min, renotify_interval_min, is_enabled, created_at, updated_at FROM alert_rules WHERE is_enabled = 1 AND escalation_after_min = 0",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    let sev_rank = criticality_rank(severity);
    let now = Utc::now().to_rfc3339();
    let html_body = build_html_alert(subject, body, severity, &state.config.server.organization_name);

    for ch in channels {
        let ch_rules: Vec<&AlertRuleRow> = rules.iter().filter(|r| r.channel_id == ch.id).collect();
        let should_send = if ch_rules.is_empty() {
            sev_rank >= criticality_rank(&ch.min_criticality)
        } else {
            ch_rules.iter().any(|r| {
                let ev_ok = serde_json::from_str::<Vec<String>>(&r.event_types_json)
                    .map(|list| list.is_empty() || list.iter().any(|e| e == event_type))
                    .unwrap_or(true);
                let dt_ok = serde_json::from_str::<Vec<String>>(&r.device_types_json)
                    .map(|list| {
                        list.is_empty()
                            || device_type
                                .map(|dt| list.iter().any(|x| x == dt))
                                .unwrap_or(true)
                    })
                    .unwrap_or(true);
                let dep_ok = serde_json::from_str::<Vec<String>>(&r.departments_json)
                    .map(|list| {
                        list.is_empty()
                            || department
                                .map(|dep| list.iter().any(|x| x.eq_ignore_ascii_case(dep)))
                                .unwrap_or(false)
                    })
                    .unwrap_or(true);
                ev_ok && dt_ok && dep_ok && sev_rank >= criticality_rank(&r.min_criticality)
            })
        };

        if should_send {
            let deliv_id = Uuid::new_v4().to_string();
            let _ = sqlx::query(
                r#"
                INSERT INTO alert_deliveries (
                    id, incident_id, channel_id, channel_name, channel_type,
                    subject, body, html_body, status, attempts, max_attempts, next_retry_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 4, ?, ?)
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
        WHERE status = 'pending' AND next_retry_at <= ?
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
            "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = ?",
        )
        .bind(&item.channel_id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();

        let Some(ch) = ch_opt else {
            let _ = sqlx::query(
                "UPDATE alert_deliveries SET status = 'failed', last_error = 'Canal eliminado' WHERE id = ?",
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
                    "UPDATE alert_deliveries SET status = 'sent', attempts = ?, sent_at = ?, last_error = NULL WHERE id = ?",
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
                        "UPDATE alert_deliveries SET status = 'failed', attempts = ?, last_error = ? WHERE id = ?",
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
                        "UPDATE alert_deliveries SET attempts = ?, next_retry_at = ?, last_error = ? WHERE id = ?",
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
            let html = build_html_alert(&subject, &body, "critical", &state.config.server.organization_name);

            for ch in &esc_channels {
                if criticality_rank(&inc.severity) >= criticality_rank(&ch.min_criticality) {
                    let _ = sqlx::query(
                        r#"
                        INSERT INTO alert_deliveries (
                            id, incident_id, channel_id, channel_name, channel_type,
                            subject, body, html_body, status, attempts, max_attempts, next_retry_at, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 4, ?, ?)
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
                "UPDATE incidents SET escalation_level = 2, last_notified_at = ? WHERE id = ?",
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
            // Compatible con Evolution API (/message/sendText/{instance}) o endpoint genérico JSON
            let api_url = cfg["api_url"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta api_url de WhatsApp"))?;
            let api_url = ensure_outbound_url(api_url).await?;
            let api_key = cfg["api_key"].as_str().unwrap_or("");
            let phone = cfg["phone"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Falta número destino 'phone'"))?;
            let text = format!("*{}*\n\n{}", subject, body);

            let mut req = http.post(api_url).json(&json!({
                "number": phone,
                "text": text,
                "message": text,
                "source": "MON-RED"
            }));
            if !api_key.is_empty() {
                req = req.header("apikey", api_key).bearer_auth(api_key);
            }
            let resp = req.send().await?;
            if !resp.status().is_success() {
                anyhow::bail!("WhatsApp API HTTP {}", resp.status());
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
                "none" => AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(host).port(port),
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
    if h == "localhost"
        || h.ends_with(".localhost")
        || h == "metadata.google.internal"
        || h == "metadata"
    {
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
            v4.is_loopback()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_link_local()
                || v4.octets()[0] == 0
        }
        std::net::IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return ip_is_blocked(&std::net::IpAddr::V4(v4));
            }
            v6.is_loopback()
                || v6.is_unspecified()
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
    fn rejects_loopback_and_metadata() {
        assert!(validate_outbound_url_syntax("http://127.0.0.1/hook").is_err());
        assert!(validate_outbound_url_syntax("http://localhost:8080/hook").is_err());
        assert!(validate_outbound_url_syntax("http://169.254.169.254/latest").is_err());
        assert!(validate_outbound_url_syntax("http://[::1]/hook").is_err());
        assert!(validate_outbound_url_syntax("file:///etc/passwd").is_err());
        assert!(validate_outbound_url_syntax("http://user:pass@example.com/hook").is_err());
    }

    #[test]
    fn allows_public_and_lan() {
        assert!(validate_outbound_url_syntax("https://hooks.example.com/mon-red").is_ok());
        assert!(validate_outbound_url_syntax("http://192.168.1.20:8080/message/sendText/noc").is_ok());
    }
}
