use crate::alerts::{dispatch_incident_notifications, render_alert_message};
use std::collections::HashMap;
use crate::audit::record_audit;
use crate::auth::{hash_token, AuthUser, ClientIp, Role};
use crate::error::{AppError, AppResult};
use crate::state::{AppState, RealtimeEvent};
use axum::{
    extract::{Path, State},
    http::HeaderMap,
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Debug, Deserialize, Serialize)]
pub struct DiskSample {
    pub mount: String,
    pub total_gb: f64,
    pub used_gb: f64,
    pub used_pct: f64,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct AgentServiceSample {
    pub name: String,
    pub running: bool,
}

#[derive(Debug, Deserialize)]
pub struct AgentTelemetryPayload {
    pub agent_version: Option<String>,
    pub os_info: Option<String>,
    #[allow(dead_code)]
    pub hostname: Option<String>,
    pub uptime_sec: Option<i64>,
    pub cpu_pct: Option<f64>,
    pub mem_pct: Option<f64>,
    pub mem_total_mb: Option<u64>,
    pub mem_used_mb: Option<u64>,
    pub temp_c: Option<f64>,
    pub disks: Option<Vec<DiskSample>>,
    pub services: Option<Vec<AgentServiceSample>>,
}

/// Endpoint push autenticado por token (`Authorization: Bearer mra_...`) para `mon-red-agent`.
pub async fn ingest_agent_telemetry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<AgentTelemetryPayload>,
) -> AppResult<Json<Value>> {
    let auth_header = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .ok_or(AppError::Unauthorized)?;
    let raw_token = auth_header
        .strip_prefix("Bearer ")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .ok_or(AppError::Unauthorized)?;

    let token_hash = hash_token(raw_token);

    #[derive(sqlx::FromRow)]
    struct DevRow {
        id: String,
        display_name: String,
        device_type: String,
        department: Option<String>,
        ip_address: String,
        criticality: String,
    }

    let dev = sqlx::query_as::<_, DevRow>(
        "SELECT id, display_name, device_type, department, ip_address, criticality FROM devices WHERE agent_token_hash = ? AND is_enabled = 1",
    )
    .bind(&token_hash)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::Unauthorized)?;

    let now_str = Utc::now().to_rfc3339();
    let disk_max_pct = payload
        .disks
        .as_ref()
        .and_then(|list| {
            list.iter()
                .map(|d| d.used_pct)
                .fold(None, |acc: Option<f64>, v| Some(acc.map_or(v, |a| a.max(v))))
        });

    let details = json!({
        "mem_total_mb": payload.mem_total_mb,
        "mem_used_mb": payload.mem_used_mb,
        "disks": payload.disks,
        "services": payload.services,
    });

    sqlx::query(
        r#"
        INSERT INTO device_metrics (
            device_id, source, collected_at, cpu_pct, mem_pct, disk_max_pct,
            uptime_sec, temp_c, payload_json
        ) VALUES (?, 'agent', ?, ?, ?, ?, ?, ?, ?)
        "#,
    )
    .bind(&dev.id)
    .bind(&now_str)
    .bind(payload.cpu_pct)
    .bind(payload.mem_pct)
    .bind(disk_max_pct)
    .bind(payload.uptime_sec)
    .bind(payload.temp_c)
    .bind(details.to_string())
    .execute(&state.pool)
    .await?;

    let _ = sqlx::query(
        r#"
        UPDATE devices
        SET agent_last_seen_at = ?,
            agent_version = COALESCE(?, agent_version),
            os_info = COALESCE(?, os_info),
            updated_at = ?
        WHERE id = ?
        "#,
    )
    .bind(&now_str)
    .bind(payload.agent_version.as_deref())
    .bind(payload.os_info.as_deref())
    .bind(&now_str)
    .bind(&dev.id)
    .execute(&state.pool)
    .await;

    // Evaluar umbrales de CPU, RAM, Disco y Temperatura
    evaluate_metric_thresholds(
        &state,
        &dev.id,
        &dev.display_name,
        &dev.ip_address,
        &dev.device_type,
        dev.department.as_deref(),
        &dev.criticality,
        payload.cpu_pct,
        payload.mem_pct,
        disk_max_pct,
        payload.temp_c,
        None,
        None,
        None,
    )
    .await;

    // Evaluar servicios del SO reportados por el agente
    if let Some(svcs) = &payload.services {
        for s in svcs {
            let title_prefix = format!("Servicio SO '{}' en {}", s.name, dev.display_name);
            if !s.running {
                let existing: Option<(String,)> = sqlx::query_as(
                    "SELECT id FROM incidents WHERE device_id = ? AND incident_type = 'agent_service_down' AND title LIKE ? AND status != 'resolved' LIMIT 1",
                )
                .bind(&dev.id)
                .bind(format!("{}%", title_prefix))
                .fetch_optional(&state.pool)
                .await
                .unwrap_or(None);

                if existing.is_none() {
                    let inc_id = Uuid::new_v4().to_string();
                    let title = format!("{} detenido", title_prefix);
                    let _ = sqlx::query(
                        r#"
                        INSERT INTO incidents (id, device_id, incident_type, severity, status, title, escalation_level, last_notified_at, started_at)
                        VALUES (?, ?, 'agent_service_down', ?, 'open', ?, 1, ?, ?)
                        "#,
                    )
                    .bind(&inc_id)
                    .bind(&dev.id)
                    .bind(&dev.criticality)
                    .bind(&title)
                    .bind(&now_str)
                    .bind(&now_str)
                    .execute(&state.pool)
                    .await;

                    state.emit(RealtimeEvent::IncidentCreated {
                        incident_id: inc_id.clone(),
                        device_id: dev.id.clone(),
                        device_name: dev.display_name.clone(),
                        incident_type: "agent_service_down".into(),
                        severity: dev.criticality.clone(),
                        title: title.clone(),
                        started_at: now_str.clone(),
                    });

                    let mut vars: HashMap<&str, String> = HashMap::new();
                    vars.insert("device", dev.display_name.clone());
                    vars.insert("ip", dev.ip_address.clone());
                    vars.insert("service", s.name.clone());
                    vars.insert("svc_type", "WINDOWS".into());
                    vars.insert("target", s.name.clone());
                    vars.insert("detail", "Servicio detenido (agente)".into());
                    let (subject, body) =
                        render_alert_message(&state.pool, "service_down", None, &vars).await;
                    dispatch_incident_notifications(
                        &state,
                        Some(&inc_id),
                        "service_down",
                        Some(&dev.device_type),
                        dev.department.as_deref(),
                        &dev.criticality,
                        &subject,
                        &body,
                    )
                    .await;
                }
            } else {
                let open_inc: Vec<(String,)> = sqlx::query_as(
                    "SELECT id FROM incidents WHERE device_id = ? AND incident_type = 'agent_service_down' AND title LIKE ? AND status != 'resolved'",
                )
                .bind(&dev.id)
                .bind(format!("{}%", title_prefix))
                .fetch_all(&state.pool)
                .await
                .unwrap_or_default();

                for (inc_id,) in open_inc {
                    let _ = sqlx::query(
                        "UPDATE incidents SET status = 'resolved', resolved_at = ?, resolution_note = 'Servicio reiniciado (reportado por agente)' WHERE id = ?",
                    )
                    .bind(&now_str)
                    .bind(&inc_id)
                    .execute(&state.pool)
                    .await;
                    state.emit(RealtimeEvent::IncidentUpdated {
                        incident_id: inc_id,
                        device_id: dev.id.clone(),
                        status: "resolved".into(),
                    });
                }
            }
        }
    }

    state.emit(RealtimeEvent::MetricsUpdated {
        device_id: dev.id.clone(),
        source: "agent".into(),
        cpu_pct: payload.cpu_pct,
        mem_pct: payload.mem_pct,
        disk_max_pct,
    });

    let jobs = pending_jobs_for_device(&state.pool, &dev.id).await.unwrap_or_default();
    Ok(Json(json!({
        "ok": true,
        "server_time": now_str,
        "jobs": jobs
    })))
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct RemoteCommandJobRow {
    pub id: String,
    pub device_id: String,
    pub requested_by: Option<String>,
    pub requested_by_name: String,
    pub command_key: String,
    pub args_json: String,
    pub reason: String,
    pub status: String,
    pub stdout_text: Option<String>,
    pub exit_code: Option<i64>,
    pub created_at: String,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
struct AgentJobPayload {
    id: String,
    command_key: String,
    args_json: String,
}

async fn pending_jobs_for_device(
    pool: &sqlx::SqlitePool,
    device_id: &str,
) -> AppResult<Vec<AgentJobPayload>> {
    let jobs = sqlx::query_as::<_, AgentJobPayload>(
        r#"
        SELECT id, command_key, args_json
        FROM remote_command_jobs
        WHERE device_id = ? AND status = 'pending'
        ORDER BY created_at ASC
        LIMIT 5
        "#,
    )
    .bind(device_id)
    .fetch_all(pool)
    .await?;
    if !jobs.is_empty() {
        let ids: Vec<&str> = jobs.iter().map(|j| j.id.as_str()).collect();
        let now = Utc::now().to_rfc3339();
        for id in ids {
            let _ = sqlx::query(
                "UPDATE remote_command_jobs SET status = 'running', started_at = ? WHERE id = ? AND status = 'pending'",
            )
            .bind(&now)
            .bind(id)
            .execute(pool)
            .await;
        }
    }
    Ok(jobs)
}

pub fn allowed_command_keys() -> &'static [&'static str] {
    &["service_restart", "flush_dns", "system_info"]
}

fn sanitize_service_name(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() || s.len() > 64 {
        return None;
    }
    if s.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
    {
        Some(s.to_string())
    } else {
        None
    }
}

#[derive(Debug, Deserialize)]
pub struct CreateRemoteCommandRequest {
    pub command_key: String,
    pub args: Option<Value>,
    pub reason: String,
}

pub async fn create_remote_command(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(device_id): Path<String>,
    Json(payload): Json<CreateRemoteCommandRequest>,
) -> AppResult<Json<RemoteCommandJobRow>> {
    actor.require_permission("devices.operate")?;
    let key = payload.command_key.trim().to_ascii_lowercase();
    if !allowed_command_keys().contains(&key.as_str()) {
        return Err(AppError::BadRequest(format!(
            "Comando no permitido. Permitidos: {}",
            allowed_command_keys().join(", ")
        )));
    }
    let reason = payload.reason.trim().to_string();
    if reason.len() < 3 {
        return Err(AppError::BadRequest(
            "Indica un motivo (mín. 3 caracteres) para auditoría".into(),
        ));
    }
    let mut args = payload.args.unwrap_or_else(|| json!({}));
    if key == "service_restart" {
        let name = args
            .get("name")
            .and_then(|v| v.as_str())
            .and_then(sanitize_service_name)
            .ok_or_else(|| {
                AppError::BadRequest(
                    "service_restart requiere args.name (solo letras, números, ._- )".into(),
                )
            })?;
        args = json!({ "name": name });
    }

    let has_agent: Option<(String,)> = sqlx::query_as(
        "SELECT id FROM devices WHERE id = ? AND agent_token_hash IS NOT NULL AND is_enabled = 1",
    )
    .bind(&device_id)
    .fetch_optional(&state.pool)
    .await?;
    if has_agent.is_none() {
        return Err(AppError::BadRequest(
            "El equipo no tiene agente MON-RED instalado".into(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let args_json = args.to_string();
    sqlx::query(
        r#"
        INSERT INTO remote_command_jobs (
            id, device_id, requested_by, requested_by_name, command_key, args_json,
            reason, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
        "#,
    )
    .bind(&id)
    .bind(&device_id)
    .bind(&actor.id)
    .bind(&actor.username)
    .bind(&key)
    .bind(&args_json)
    .bind(&reason)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "remote.command.request",
        "device",
        Some(&device_id),
        &format!("Solicitó comando remoto '{}' ({})", key, reason),
        Some(json!({ "job_id": id, "command_key": key, "args": args })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, RemoteCommandJobRow>(
        r#"
        SELECT id, device_id, requested_by, requested_by_name, command_key, args_json, reason,
               status, stdout_text, exit_code, created_at, started_at, completed_at
        FROM remote_command_jobs WHERE id = ?
        "#,
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

pub async fn list_remote_commands(
    State(state): State<AppState>,
    user: AuthUser,
    Path(device_id): Path<String>,
) -> AppResult<Json<Vec<RemoteCommandJobRow>>> {
    user.require_permission("devices.operate")?;
    let rows = sqlx::query_as::<_, RemoteCommandJobRow>(
        r#"
        SELECT id, device_id, requested_by, requested_by_name, command_key, args_json, reason,
               status, stdout_text, exit_code, created_at, started_at, completed_at
        FROM remote_command_jobs
        WHERE device_id = ?
        ORDER BY created_at DESC
        LIMIT 40
        "#,
    )
    .bind(&device_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct CompleteRemoteCommandRequest {
    pub exit_code: i32,
    pub stdout: Option<String>,
}

pub async fn complete_remote_command(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<String>,
    Json(payload): Json<CompleteRemoteCommandRequest>,
) -> AppResult<Json<Value>> {
    let auth_header = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .ok_or(AppError::Unauthorized)?;
    let raw_token = auth_header
        .strip_prefix("Bearer ")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .ok_or(AppError::Unauthorized)?;
    let token_hash = hash_token(raw_token);

    #[derive(sqlx::FromRow)]
    struct JobDev {
        device_id: String,
        command_key: String,
        agent_device_id: Option<String>,
    }

    let job = sqlx::query_as::<_, JobDev>(
        r#"
        SELECT j.device_id, j.command_key, d.id AS agent_device_id
        FROM remote_command_jobs j
        LEFT JOIN devices d ON d.id = j.device_id AND d.agent_token_hash = ?
        WHERE j.id = ?
        "#,
    )
    .bind(&token_hash)
    .bind(&job_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound("Trabajo no encontrado".into()))?;

    if job.agent_device_id.is_none() {
        return Err(AppError::Forbidden);
    }

    let now = Utc::now().to_rfc3339();
    let stdout = payload
        .stdout
        .unwrap_or_default()
        .chars()
        .take(4000)
        .collect::<String>();
    let status = if payload.exit_code == 0 {
        "done"
    } else {
        "failed"
    };
    sqlx::query(
        r#"
        UPDATE remote_command_jobs
        SET status = ?, exit_code = ?, stdout_text = ?, completed_at = ?
        WHERE id = ?
        "#,
    )
    .bind(status)
    .bind(payload.exit_code)
    .bind(&stdout)
    .bind(&now)
    .bind(&job_id)
    .execute(&state.pool)
    .await?;

    let _ = record_audit(
        &state.pool,
        None,
        "agent",
        "remote.command.complete",
        "device",
        Some(&job.device_id),
        &format!(
            "Agente completó '{}' con código {}",
            job.command_key, payload.exit_code
        ),
        Some(json!({
            "job_id": job_id,
            "exit_code": payload.exit_code,
            "stdout_len": stdout.len()
        })),
        None,
    )
    .await;

    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct MetricThresholdRow {
    pub id: String,
    pub device_id: Option<String>,
    pub metric_key: String,
    pub warn_value: f64,
    pub crit_value: f64,
    pub comparison: String,
    pub is_enabled: i64,
}

pub async fn list_metric_thresholds(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<MetricThresholdRow>>> {
    user.require_permission("devices.view")?;
    let rows = sqlx::query_as::<_, MetricThresholdRow>(
        "SELECT id, device_id, metric_key, warn_value, crit_value, comparison, is_enabled FROM metric_thresholds ORDER BY device_id NULLS FIRST, metric_key ASC",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct UpdateThresholdRequest {
    pub warn_value: f64,
    pub crit_value: f64,
    pub is_enabled: bool,
}

pub async fn update_metric_threshold(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpdateThresholdRequest>,
) -> AppResult<Json<MetricThresholdRow>> {
    actor.require_permission("settings.manage")?;
    let existing = sqlx::query_as::<_, MetricThresholdRow>(
        "SELECT id, device_id, metric_key, warn_value, crit_value, comparison, is_enabled FROM metric_thresholds WHERE id = ?",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Umbral no encontrado".into()))?;

    if !payload.warn_value.is_finite() || !payload.crit_value.is_finite() {
        return Err(AppError::BadRequest("Los valores del umbral no son válidos".into()));
    }
    let (min, max) = if existing.metric_key == "temp_c" {
        (0.0, 150.0)
    } else {
        (0.0, 100.0)
    };
    if payload.warn_value < min
        || payload.warn_value > max
        || payload.crit_value < min
        || payload.crit_value > max
    {
        return Err(AppError::BadRequest(format!(
            "Los valores deben estar entre {min} y {max}"
        )));
    }
    if existing.comparison == "lt" {
        if payload.crit_value >= payload.warn_value {
            return Err(AppError::BadRequest(
                "En un umbral de mínimo, el valor crítico tiene que ser menor que el de aviso".into(),
            ));
        }
    } else if payload.crit_value <= payload.warn_value {
        return Err(AppError::BadRequest(
            "En un umbral de máximo, el valor crítico tiene que ser mayor que el de aviso".into(),
        ));
    }

    let enabled = if payload.is_enabled { 1 } else { 0 };
    sqlx::query(
        "UPDATE metric_thresholds SET warn_value = ?, crit_value = ?, is_enabled = ? WHERE id = ?",
    )
    .bind(payload.warn_value)
    .bind(payload.crit_value)
    .bind(enabled)
    .bind(&id)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "threshold.update",
        "metric_threshold",
        Some(&id),
        &format!(
            "Actualizó umbral {}: aviso {:.1}, crítico {:.1}, activo {}",
            existing.metric_key, payload.warn_value, payload.crit_value, payload.is_enabled
        ),
        Some(json!({
            "before": { "warn": existing.warn_value, "crit": existing.crit_value, "enabled": existing.is_enabled == 1 },
            "after": { "warn": payload.warn_value, "crit": payload.crit_value, "enabled": payload.is_enabled }
        })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, MetricThresholdRow>(
        "SELECT id, device_id, metric_key, warn_value, crit_value, comparison, is_enabled FROM metric_thresholds WHERE id = ?",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

#[allow(clippy::too_many_arguments)]
pub async fn evaluate_metric_thresholds(
    state: &AppState,
    device_id: &str,
    device_name: &str,
    device_ip: &str,
    device_type: &str,
    department: Option<&str>,
    _criticality: &str,
    cpu_pct: Option<f64>,
    mem_pct: Option<f64>,
    disk_max_pct: Option<f64>,
    temp_c: Option<f64>,
    toner_pct: Option<f64>,
    battery_pct: Option<f64>,
    power_status: Option<&str>,
) {
    let thresholds = sqlx::query_as::<_, MetricThresholdRow>(
        "SELECT id, device_id, metric_key, warn_value, crit_value, comparison, is_enabled FROM metric_thresholds WHERE is_enabled = 1 AND (device_id IS NULL OR device_id = ?)",
    )
    .bind(device_id)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    let metrics: [(&str, &str, Option<f64>, &str); 6] = [
        ("cpu_pct", "CPU", cpu_pct, "%"),
        ("mem_pct", "Memoria RAM", mem_pct, "%"),
        ("disk_max_pct", "Uso de Disco", disk_max_pct, "%"),
        ("temp_c", "Temperatura", temp_c, "°C"),
        ("toner_pct", "Nivel de Tóner", toner_pct, "%"),
        ("battery_pct", "Batería UPS", battery_pct, "%"),
    ];

    let now_str = Utc::now().to_rfc3339();

    for (key, label, val_opt, unit) in metrics {
        let Some(val) = val_opt else { continue };
        // Preferir umbral específico del equipo; si no, el global
        let thr = thresholds
            .iter()
            .find(|t| t.metric_key == key && t.device_id.as_deref() == Some(device_id))
            .or_else(|| thresholds.iter().find(|t| t.metric_key == key && t.device_id.is_none()));
        let Some(thr) = thr else { continue };

        let (breached, sev) = if thr.comparison == "lt" {
            if val <= thr.crit_value {
                (true, "critical")
            } else if val <= thr.warn_value {
                (true, "warning")
            } else {
                (false, "normal")
            }
        } else if val >= thr.crit_value {
            (true, "critical")
        } else if val >= thr.warn_value {
            (true, "warning")
        } else {
            (false, "normal")
        };

        let title_prefix = format!("Umbral {} en {}", label, device_name);
        if breached {
            let existing: Option<(String,)> = sqlx::query_as(
                "SELECT id FROM incidents WHERE device_id = ? AND incident_type = 'metric_threshold' AND title LIKE ? AND status != 'resolved' LIMIT 1",
            )
            .bind(device_id)
            .bind(format!("{}%", title_prefix))
            .fetch_optional(&state.pool)
            .await
            .unwrap_or(None);

            if existing.is_none() {
                let inc_id = Uuid::new_v4().to_string();
                let title = format!("{}: {:.1}{}", title_prefix, val, unit);
                let _ = sqlx::query(
                    r#"
                    INSERT INTO incidents (id, device_id, incident_type, severity, status, title, details_json, escalation_level, last_notified_at, started_at)
                    VALUES (?, ?, 'metric_threshold', ?, 'open', ?, ?, 1, ?, ?)
                    "#,
                )
                .bind(&inc_id)
                .bind(device_id)
                .bind(sev)
                .bind(&title)
                .bind(json!({ "metric": key, "value": val, "warn": thr.warn_value, "crit": thr.crit_value }).to_string())
                .bind(&now_str)
                .bind(&now_str)
                .execute(&state.pool)
                .await;

                state.emit(RealtimeEvent::IncidentCreated {
                    incident_id: inc_id.clone(),
                    device_id: device_id.to_string(),
                    device_name: device_name.to_string(),
                    incident_type: "metric_threshold".into(),
                    severity: sev.into(),
                    title: title.clone(),
                    started_at: now_str.clone(),
                });

                let mut vars: HashMap<&str, String> = HashMap::new();
                vars.insert("device", device_name.to_string());
                vars.insert("ip", device_ip.to_string());
                vars.insert("metric", label.to_string());
                vars.insert("value", format!("{:.1}{}", val, unit));
                vars.insert("warn", format!("{:.0}{}", thr.warn_value, unit));
                vars.insert("crit", format!("{:.0}{}", thr.crit_value, unit));
                let (subject, body) =
                    render_alert_message(&state.pool, "metric_threshold", None, &vars).await;
                dispatch_incident_notifications(
                    state,
                    Some(&inc_id),
                    "metric_threshold",
                    Some(device_type),
                    department,
                    sev,
                    &subject,
                    &body,
                )
                .await;
            }
        } else {
            let open_inc: Vec<(String,)> = sqlx::query_as(
                "SELECT id FROM incidents WHERE device_id = ? AND incident_type = 'metric_threshold' AND title LIKE ? AND status != 'resolved'",
            )
            .bind(device_id)
            .bind(format!("{}%", title_prefix))
            .fetch_all(&state.pool)
            .await
            .unwrap_or_default();

            for (inc_id,) in open_inc {
                let _ = sqlx::query(
                    "UPDATE incidents SET status = 'resolved', resolved_at = ?, resolution_note = 'Métrica volvió a rango normal' WHERE id = ?",
                )
                .bind(&now_str)
                .bind(&inc_id)
                .execute(&state.pool)
                .await;
                state.emit(RealtimeEvent::IncidentUpdated {
                    incident_id: inc_id,
                    device_id: device_id.to_string(),
                    status: "resolved".into(),
                });
            }
        }
    }

    // Alerta crítica inmediata si una UPS pasa a modo batería (corte eléctrico)
    if power_status == Some("on_battery") {
        let title = format!("UPS en modo BATERÍA (corte eléctrico): {}", device_name);
        let existing: Option<(String,)> = sqlx::query_as(
            "SELECT id FROM incidents WHERE device_id = ? AND incident_type = 'snmp_alert' AND status != 'resolved' LIMIT 1",
        )
        .bind(device_id)
        .fetch_optional(&state.pool)
        .await
        .unwrap_or(None);

        if existing.is_none() {
            let inc_id = Uuid::new_v4().to_string();
            let _ = sqlx::query(
                r#"
                INSERT INTO incidents (id, device_id, incident_type, severity, status, title, escalation_level, last_notified_at, started_at)
                VALUES (?, ?, 'snmp_alert', 'critical', 'open', ?, 1, ?, ?)
                "#,
            )
            .bind(&inc_id)
            .bind(device_id)
            .bind(&title)
            .bind(&now_str)
            .bind(&now_str)
            .execute(&state.pool)
            .await;

            state.emit(RealtimeEvent::IncidentCreated {
                incident_id: inc_id.clone(),
                device_id: device_id.to_string(),
                device_name: device_name.to_string(),
                incident_type: "snmp_alert".into(),
                severity: "critical".into(),
                title: title.clone(),
                started_at: now_str.clone(),
            });

            let mut vars: HashMap<&str, String> = HashMap::new();
            vars.insert("device", device_name.to_string());
            vars.insert("ip", device_ip.to_string());
            vars.insert(
                "detail",
                format!(
                    "UPS en batería ({:.0}% restante)",
                    battery_pct.unwrap_or(0.0)
                ),
            );
            let (subject, body) =
                render_alert_message(&state.pool, "snmp_alert", None, &vars).await;
            dispatch_incident_notifications(
                state,
                Some(&inc_id),
                "snmp_alert",
                Some(device_type),
                department,
                "critical",
                &subject,
                &body,
            )
            .await;
        }
    }
}
