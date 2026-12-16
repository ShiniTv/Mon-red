use crate::alerts::IncidentDto;
use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::devices::{CheckSample, DeviceMetricRow, DeviceServiceRow};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use crate::syslog::SyslogEventRow;
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct RunbookCandidate {
    pub incident_type: String,
    pub device_type: String,
    pub is_enabled: bool,
}

/// El procedimiento más específico gana: tipo de incidente y de equipo, luego solo incidente,
/// luego solo equipo, luego la guía general. Un campo vacío significa "cualquiera".
pub fn runbook_score(rb: &RunbookCandidate, incident_type: &str, device_type: &str) -> Option<u8> {
    if !rb.is_enabled {
        return None;
    }
    let inc = rb.incident_type.trim();
    let dev = rb.device_type.trim();
    if !inc.is_empty() && inc != incident_type {
        return None;
    }
    if !dev.is_empty() && dev != device_type {
        return None;
    }
    Some(match (!inc.is_empty(), !dev.is_empty()) {
        (true, true) => 3,
        (true, false) => 2,
        (false, true) => 1,
        (false, false) => 0,
    })
}

pub fn pick_runbook_index(items: &[RunbookCandidate], incident_type: &str, device_type: &str) -> Option<usize> {
    let mut best: Option<(usize, u8)> = None;
    for (idx, item) in items.iter().enumerate() {
        if let Some(score) = runbook_score(item, incident_type, device_type) {
            match best {
                Some((_, prev)) if prev >= score => {}
                _ => best = Some((idx, score)),
            }
        }
    }
    best.map(|(idx, _)| idx)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunbookStep {
    pub title: String,
    pub detail: String,
    /// Acción ejecutable opcional: diagnose:ping|traceroute|dns|tcp|http|compare-neighbors,
    /// check-now, remote:teamviewer|anydesk|rustdesk|rdp|ssh, open-syslog, agent:flush_dns|service_restart|system_info
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RootCauseHint {
    pub code: String,
    pub confidence: u8,
    pub title: String,
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suggested_action: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TimelineEvent {
    pub at: String,
    pub kind: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct RunbookDb {
    id: String,
    name: String,
    incident_type: String,
    device_type: String,
    steps_json: String,
    is_builtin: i64,
    is_enabled: i64,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct RunbookDto {
    pub id: String,
    pub name: String,
    pub incident_type: String,
    pub device_type: String,
    pub steps: Vec<RunbookStep>,
    pub is_builtin: bool,
    pub is_enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct StepCheck {
    pub step_index: i64,
    pub checked_by_name: Option<String>,
    pub checked_at: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ChildDevice {
    id: String,
    display_name: String,
    ip_address: String,
    status: String,
}

#[derive(Debug, Serialize)]
pub struct RemoteFlags {
    teamviewer: bool,
    anydesk: bool,
    rustdesk: bool,
    rdp: bool,
    ssh: bool,
}

#[derive(Debug, Serialize)]
pub struct ChosenRunbook {
    id: String,
    name: String,
    steps: Vec<RunbookStep>,
    checks: Vec<StepCheck>,
}

#[derive(Debug, Serialize)]
pub struct IncidentContext {
    pub incident: IncidentDto,
    pub details: Value,
    pub device_status: String,
    pub checks: Vec<CheckSample>,
    pub services: Vec<DeviceServiceRow>,
    pub syslog: Vec<SyslogEventRow>,
    pub metrics: Vec<DeviceMetricRow>,
    pub unreachable_children: Vec<ChildDevice>,
    pub remote: RemoteFlags,
    pub runbook: Option<ChosenRunbook>,
    pub sla: crate::sla::SlaView,
    pub root_cause_hints: Vec<RootCauseHint>,
    pub timeline: Vec<TimelineEvent>,
    pub auto_checked_steps: Vec<i64>,
}

fn parse_steps(raw: &str) -> Result<Vec<RunbookStep>, String> {
    let value: Value = serde_json::from_str(raw).map_err(|_| "Los pasos no son JSON válido".to_string())?;
    let arr = value
        .as_array()
        .ok_or_else(|| "Los pasos deben ser una lista".to_string())?;
    if arr.is_empty() || arr.len() > 30 {
        return Err("Un procedimiento necesita entre 1 y 30 pasos".into());
    }
    let mut steps = Vec::with_capacity(arr.len());
    for item in arr {
        let title = item
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let detail = item
            .get("detail")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let action = item
            .get("action")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());
        if title.is_empty() || title.chars().count() > 140 {
            return Err("Cada paso necesita un título de hasta 140 caracteres".into());
        }
        if detail.chars().count() > 800 {
            return Err("El detalle de un paso no puede pasar de 800 caracteres".into());
        }
        if let Some(ref a) = action {
            if a.chars().count() > 80
                || !a
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == ':' || c == '_' || c == '-')
            {
                return Err("Acción de paso inválida".into());
            }
        }
        steps.push(RunbookStep {
            title,
            detail,
            action,
        });
    }
    Ok(steps)
}

fn steps_from_request(steps: &[RunbookStep]) -> AppResult<String> {
    if steps.is_empty() || steps.len() > 30 {
        return Err(AppError::BadRequest(
            "Un procedimiento necesita entre 1 y 30 pasos".into(),
        ));
    }
    let cleaned: Vec<RunbookStep> = steps
        .iter()
        .map(|s| RunbookStep {
            title: s.title.trim().to_string(),
            detail: s.detail.trim().to_string(),
            action: s
                .action
                .as_ref()
                .map(|a| a.trim().to_string())
                .filter(|a| !a.is_empty()),
        })
        .collect();
    let raw = serde_json::to_string(&cleaned).map_err(|e| AppError::BadRequest(e.to_string()))?;
    parse_steps(&raw).map_err(AppError::BadRequest)?;
    Ok(raw)
}

fn validate_match_key(value: &str, label: &str) -> AppResult<String> {
    let trimmed = value.trim().to_string();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() > 40 || !trimmed.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(AppError::BadRequest(format!(
            "{label} solo admite letras, números y guion bajo (o vacío para cualquiera)"
        )));
    }
    Ok(trimmed)
}

fn to_dto(row: RunbookDb) -> AppResult<RunbookDto> {
    let steps = parse_steps(&row.steps_json).map_err(AppError::BadRequest)?;
    Ok(RunbookDto {
        id: row.id,
        name: row.name,
        incident_type: row.incident_type,
        device_type: row.device_type,
        steps,
        is_builtin: row.is_builtin != 0,
        is_enabled: row.is_enabled != 0,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

fn syslog_since(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at)
        .map(|dt| (dt.with_timezone(&Utc) - ChronoDuration::minutes(15)).to_rfc3339())
        .unwrap_or_else(|_| started_at.to_string())
}

async fn load_checks(state: &AppState, incident_id: &str) -> AppResult<Vec<StepCheck>> {
    let rows = sqlx::query_as::<_, StepCheck>(
        r#"
        SELECT c.step_index, u.full_name AS checked_by_name, c.checked_at
        FROM incident_runbook_checks c
        LEFT JOIN users u ON u.id = c.checked_by
        WHERE c.incident_id = $1
        ORDER BY c.step_index ASC
        "#,
    )
    .bind(incident_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(rows)
}

async fn choose_runbook(
    state: &AppState,
    incident_type: &str,
    device_type: &str,
    incident_id: &str,
) -> AppResult<Option<ChosenRunbook>> {
    let rows = sqlx::query_as::<_, RunbookDb>(
        r#"
        SELECT id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at
        FROM runbooks
        WHERE is_enabled = 1
        ORDER BY name ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let mut parsed: Vec<(RunbookDto, RunbookCandidate)> = Vec::new();
    for row in rows {
        let candidate = RunbookCandidate {
            incident_type: row.incident_type.clone(),
            device_type: row.device_type.clone(),
            is_enabled: row.is_enabled != 0,
        };
        if let Ok(dto) = to_dto(row) {
            parsed.push((dto, candidate));
        }
    }
    let candidates: Vec<RunbookCandidate> = parsed.iter().map(|(_, c)| c.clone()).collect();
    let Some(idx) = pick_runbook_index(&candidates, incident_type, device_type) else {
        return Ok(None);
    };
    let chosen = parsed.into_iter().nth(idx).map(|(dto, _)| dto);
    let Some(dto) = chosen else {
        return Ok(None);
    };
    let checks = load_checks(state, incident_id).await?;
    Ok(Some(ChosenRunbook {
        id: dto.id,
        name: dto.name,
        steps: dto.steps,
        checks,
    }))
}

pub async fn get_incident_context(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<IncidentContext>> {
    user.require_permission("incidents.view")?;
    Ok(Json(get_incident_context_inner(&state, &id).await?))
}

pub async fn get_incident_context_inner(
    state: &AppState,
    id: &str,
) -> AppResult<IncidentContext> {
    let incident = sqlx::query_as::<_, IncidentDto>(&format!(
        "{} WHERE i.id = $1",
        crate::alerts::INCIDENT_SELECT
    ))
    .bind(id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Incidente no encontrado".into()))?;

    let device_status: String = sqlx::query_scalar("SELECT status FROM devices WHERE id = $1")
        .bind(&incident.device_id)
        .fetch_optional(&state.pool)
        .await?
        .unwrap_or_else(|| "unknown".into());

    let details = incident
        .details_json
        .as_deref()
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
        .unwrap_or(Value::Null);

    let mut checks = sqlx::query_as::<_, CheckSample>(
        r#"
        SELECT id, checked_at, status, latency_ms, packet_loss_pct, jitter_ms, method_used, error_detail
        FROM check_results
        WHERE device_id = $1 AND checked_at >= $2
        ORDER BY id DESC
        LIMIT 60
        "#,
    )
    .bind(&incident.device_id)
    .bind(&incident.started_at)
    .fetch_all(&state.pool)
    .await?;
    checks.reverse();

    let services = sqlx::query_as::<_, DeviceServiceRow>(
        r#"
        SELECT id, device_id, name, service_type, target, expected_status, expected_keyword,
               ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
               ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at
        FROM device_services
        WHERE device_id = $1
        ORDER BY name ASC
        "#,
    )
    .bind(&incident.device_id)
    .fetch_all(&state.pool)
    .await?;

    let syslog_from = syslog_since(&incident.started_at);
    let syslog = sqlx::query_as::<_, SyslogEventRow>(
        r#"
        SELECT id, received_at, source_ip, device_id, facility, severity, severity_label,
               hostname, app_name, message
        FROM syslog_events
        WHERE device_id = $1 AND received_at >= $2
        ORDER BY id DESC
        LIMIT 40
        "#,
    )
    .bind(&incident.device_id)
    .bind(&syslog_from)
    .fetch_all(&state.pool)
    .await?;

    let mut metrics = sqlx::query_as::<_, DeviceMetricRow>(
        r#"
        SELECT id, device_id, source, collected_at, cpu_pct, mem_pct, disk_max_pct,
               uptime_sec, temp_c, toner_pct, battery_pct, power_status, payload_json
        FROM device_metrics
        WHERE device_id = $1
        ORDER BY id DESC
        LIMIT 40
        "#,
    )
    .bind(&incident.device_id)
    .fetch_all(&state.pool)
    .await?;
    metrics.reverse();

    let unreachable_children = sqlx::query_as::<_, ChildDevice>(
        r#"
        SELECT id, display_name, ip_address, status
        FROM devices
        WHERE parent_device_id = $1 AND status = 'unreachable'
        ORDER BY display_name ASC
        "#,
    )
    .bind(&incident.device_id)
    .fetch_all(&state.pool)
    .await?;

    #[derive(sqlx::FromRow)]
    struct RemoteRow {
        teamviewer_id: Option<String>,
        anydesk_id: Option<String>,
        rustdesk_id: Option<String>,
        rdp_enabled: i64,
        ssh_enabled: i64,
    }
    let remote_row = sqlx::query_as::<_, RemoteRow>(
        r#"
        SELECT teamviewer_id, anydesk_id, rustdesk_id, rdp_enabled, ssh_enabled
        FROM device_remote_access
        WHERE device_id = $1
        "#,
    )
    .bind(&incident.device_id)
    .fetch_optional(&state.pool)
    .await?;
    let remote = match remote_row {
        Some(r) => RemoteFlags {
            teamviewer: r.teamviewer_id.as_deref().is_some_and(|s| !s.trim().is_empty()),
            anydesk: r.anydesk_id.as_deref().is_some_and(|s| !s.trim().is_empty()),
            rustdesk: r.rustdesk_id.as_deref().is_some_and(|s| !s.trim().is_empty()),
            rdp: r.rdp_enabled != 0,
            ssh: r.ssh_enabled != 0,
        },
        None => RemoteFlags {
            teamviewer: false,
            anydesk: false,
            rustdesk: false,
            rdp: false,
            ssh: false,
        },
    };

    let runbook = choose_runbook(state, &incident.incident_type, &incident.device_type, &incident.id).await?;
    let sla_targets = crate::sla::load_targets(&state.pool).await;
    let target_minutes = crate::sla::minutes_for(&incident.severity, &sla_targets);
    let sla = crate::sla::SlaView {
        due_at: crate::sla::due_at(&incident.started_at, target_minutes),
        target_minutes,
    };

    let root_cause_hints = build_root_cause_hints(
        state,
        &incident,
        &details,
        &device_status,
        &checks,
        &services,
        &syslog,
        &metrics,
        &unreachable_children,
    )
    .await;

    let timeline = build_incident_timeline(
        state,
        &incident,
        &checks,
        &syslog,
        &metrics,
        &services,
    )
    .await;

    let auto_checked_steps = suggest_auto_checked_steps(runbook.as_ref(), &checks, &syslog);

    Ok(IncidentContext {
        incident,
        details,
        device_status,
        checks,
        services,
        syslog,
        metrics,
        unreachable_children,
        remote,
        runbook,
        sla,
        root_cause_hints,
        timeline,
        auto_checked_steps,
    })
}

fn detail_bool(details: &Value, key: &str) -> bool {
    details
        .get(key)
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

fn detail_f64(details: &Value, key: &str) -> Option<f64> {
    details.get(key).and_then(|v| {
        v.as_f64()
            .or_else(|| v.as_i64().map(|i| i as f64))
            .or_else(|| v.as_str()?.parse().ok())
    })
}

async fn build_root_cause_hints(
    state: &AppState,
    incident: &IncidentDto,
    details: &Value,
    device_status: &str,
    checks: &[CheckSample],
    services: &[DeviceServiceRow],
    syslog: &[SyslogEventRow],
    metrics: &[DeviceMetricRow],
    unreachable_children: &[ChildDevice],
) -> Vec<RootCauseHint> {
    let mut hints: Vec<RootCauseHint> = Vec::new();

    if let Some(root_id) = incident.root_incident_id.as_deref() {
        #[derive(sqlx::FromRow)]
        struct RootRow {
            title: String,
            device_id: String,
            device_name: String,
        }
        if let Ok(Some(root)) = sqlx::query_as::<_, RootRow>(
            r#"
            SELECT i.title, i.device_id, d.display_name as device_name
            FROM incidents i
            JOIN devices d ON d.id = i.device_id
            WHERE i.id = $1
            "#,
        )
        .bind(root_id)
        .fetch_optional(&state.pool)
        .await
        {
            hints.push(RootCauseHint {
                code: "parent_down".into(),
                confidence: 95,
                title: format!("Causa raíz: {}", root.device_name),
                detail: format!(
                    "Este equipo figura como inalcanzable porque el padre/ancestro está caído. Atiende primero: {}",
                    root.title
                ),
                target_device_id: Some(root.device_id),
                suggested_action: Some("open-root".into()),
            });
        }
    }

    if incident.suppressed_children_count > 0 || !unreachable_children.is_empty() {
        let n = incident
            .suppressed_children_count
            .max(unreachable_children.len() as i64);
        hints.push(RootCauseHint {
            code: "blast_radius".into(),
            confidence: 90,
            title: format!("Impacto en {n} equipos dependientes"),
            detail: "Este incidente es causa raíz: los hijos no generan alerta propia para evitar tormenta de avisos."
                .into(),
            target_device_id: Some(incident.device_id.clone()),
            suggested_action: Some("check-now".into()),
        });
    }

    if detail_bool(details, "flapping") || incident.title.to_lowercase().contains("flapping") {
        hints.push(RootCauseHint {
            code: "flapping".into(),
            confidence: 85,
            title: "Equipo inestable (flapping)".into(),
            detail: "El estado oscila rápido. Revisa cable, PoE, duplex o saturación antes de tratarlo como caída limpia."
                .into(),
            target_device_id: Some(incident.device_id.clone()),
            suggested_action: Some("diagnose:ping".into()),
        });
    }

    if let Some(loss) = detail_f64(details, "packet_loss_pct").or_else(|| {
        checks
            .iter()
            .rev()
            .find_map(|c| c.packet_loss_pct.filter(|v| *v > 0.0))
    }) {
        if loss >= 5.0 {
            hints.push(RootCauseHint {
                code: "packet_loss".into(),
                confidence: 80,
                title: format!("Pérdida de paquetes {loss:.0}%"),
                detail: "Hay pérdida sostenida. Compara con un vecino del mismo padre para ver si es local o del enlace."
                    .into(),
                target_device_id: Some(incident.device_id.clone()),
                suggested_action: Some("compare-neighbors".into()),
            });
        }
    }

    if let Some(lat) = detail_f64(details, "latency_ms") {
        if lat > 120.0 {
            hints.push(RootCauseHint {
                code: "high_latency".into(),
                confidence: 70,
                title: format!("Latencia elevada ({lat:.0} ms)"),
                detail: "La latencia supera el umbral degradado. Usa traceroute para localizar el salto lento."
                    .into(),
                target_device_id: Some(incident.device_id.clone()),
                suggested_action: Some("diagnose:traceroute".into()),
            });
        }
    }

    if incident.incident_type == "interface_down"
        || details.get("if_index").is_some()
        || details.get("name").and_then(|v| v.as_str()).is_some_and(|n| {
            incident.incident_type.contains("interface") || n.to_lowercase().contains("ether")
        })
    {
        let if_name = details
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("interfaz");
        hints.push(RootCauseHint {
            code: "interface_down".into(),
            confidence: 88,
            title: format!("Interfaz SNMP: {if_name}"),
            detail: "Una interfaz de red reportó estado operativo down. Revisa cable, SFP y el equipo del otro extremo."
                .into(),
            target_device_id: Some(incident.device_id.clone()),
            suggested_action: Some("check-now".into()),
        });
    }

    if !syslog.is_empty() {
        let sample = &syslog[0];
        hints.push(RootCauseHint {
            code: "syslog_correlated".into(),
            confidence: 75,
            title: format!("Syslog correlacionado ({})", sample.severity_label),
            detail: truncate_str(&sample.message, 180),
            target_device_id: Some(incident.device_id.clone()),
            suggested_action: Some("open-syslog".into()),
        });
    }

    if let Ok(Some((finding_type, summary))) = sqlx::query_as::<_, (String, String)>(
        r#"
        SELECT finding_type, summary
        FROM network_findings
        WHERE (device_id = $1 OR ip_address = $2)
          AND status IN ('open', 'acknowledged')
        ORDER BY detected_at DESC
        LIMIT 1
        "#,
    )
    .bind(&incident.device_id)
    .bind(&incident.device_ip)
    .fetch_optional(&state.pool)
    .await
    {
        hints.push(RootCauseHint {
            code: format!("finding_{finding_type}"),
            confidence: 72,
            title: format!("Hallazgo de red: {finding_type}"),
            detail: summary,
            target_device_id: Some(incident.device_id.clone()),
            suggested_action: None,
        });
    }

    let failing_svc = services.iter().find(|s| s.status == "offline" || s.status == "degraded");
    if let Some(svc) = failing_svc {
        hints.push(RootCauseHint {
            code: "service_failed".into(),
            confidence: 86,
            title: format!("Servicio fallido: {}", svc.name),
            detail: format!(
                "{} {}{}",
                svc.service_type,
                svc.target,
                svc.last_error
                    .as_deref()
                    .map(|e| format!(" — {e}"))
                    .unwrap_or_default()
            ),
            target_device_id: Some(incident.device_id.clone()),
            suggested_action: Some("diagnose:tcp".into()),
        });
    }

    if incident.incident_type == "ssl_expiring"
        || services.iter().any(|s| {
            s.ssl_days_remaining
                .is_some_and(|d| d <= s.ssl_warn_days)
        })
    {
        if let Some(svc) = services.iter().find(|s| {
            s.ssl_days_remaining
                .is_some_and(|d| d <= s.ssl_warn_days)
        }) {
            hints.push(RootCauseHint {
                code: "ssl_expiring".into(),
                confidence: 92,
                title: format!(
                    "Certificado SSL por vencer ({} días)",
                    svc.ssl_days_remaining.unwrap_or(0)
                ),
                detail: format!(
                    "{} — {}",
                    svc.name,
                    svc.ssl_subject.as_deref().unwrap_or("sin subject")
                ),
                target_device_id: Some(incident.device_id.clone()),
                suggested_action: Some("diagnose:http".into()),
            });
        }
    }

    if let Some(m) = metrics.last() {
        if m.disk_max_pct.is_some_and(|v| v >= 90.0) {
            hints.push(RootCauseHint {
                code: "disk_high".into(),
                confidence: 84,
                title: format!("Disco al {:.0}%", m.disk_max_pct.unwrap_or(0.0)),
                detail: "El volumen más lleno está crítico. Libera espacio antes de reiniciar servicios."
                    .into(),
                target_device_id: Some(incident.device_id.clone()),
                suggested_action: Some("remote:rdp".into()),
            });
        } else if m.cpu_pct.is_some_and(|v| v >= 90.0) || m.mem_pct.is_some_and(|v| v >= 90.0) {
            hints.push(RootCauseHint {
                code: "resource_pressure".into(),
                confidence: 78,
                title: "Presión de CPU/memoria".into(),
                detail: format!(
                    "CPU {:?} · Mem {:?}",
                    m.cpu_pct.map(|v| format!("{v:.0}%")),
                    m.mem_pct.map(|v| format!("{v:.0}%"))
                ),
                target_device_id: Some(incident.device_id.clone()),
                suggested_action: Some("remote:rdp".into()),
            });
        }
    }

    if device_status == "offline" && hints.iter().all(|h| h.code != "parent_down") {
        hints.push(RootCauseHint {
            code: "host_unreachable".into(),
            confidence: 65,
            title: "Host sin respuesta".into(),
            detail: "No hay evidencia de padre caído. Prueba ping/traceroute y compara con vecinos."
                .into(),
            target_device_id: Some(incident.device_id.clone()),
            suggested_action: Some("diagnose:ping".into()),
        });
    }

    hints.sort_by(|a, b| b.confidence.cmp(&a.confidence));
    hints.truncate(5);
    hints
}

fn truncate_str(s: &str, max: usize) -> String {
    let count = s.chars().count();
    if count <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

async fn build_incident_timeline(
    state: &AppState,
    incident: &IncidentDto,
    checks: &[CheckSample],
    syslog: &[SyslogEventRow],
    metrics: &[DeviceMetricRow],
    services: &[DeviceServiceRow],
) -> Vec<TimelineEvent> {
    let mut events: Vec<TimelineEvent> = Vec::new();

    events.push(TimelineEvent {
        at: incident.started_at.clone(),
        kind: "incident_opened".into(),
        title: format!("Incidente abierto · {}", incident.incident_type),
        detail: Some(incident.title.clone()),
    });

    if let Some(at) = incident.acknowledged_at.as_ref() {
        events.push(TimelineEvent {
            at: at.clone(),
            kind: "acknowledged".into(),
            title: "Recibo acusado".into(),
            detail: incident.acknowledged_by_name.clone(),
        });
    }
    if let Some(at) = incident.assigned_at.as_ref() {
        events.push(TimelineEvent {
            at: at.clone(),
            kind: "assigned".into(),
            title: "Asignado".into(),
            detail: incident.assigned_to_name.clone(),
        });
    }
    if let Some(at) = incident.resolved_at.as_ref() {
        events.push(TimelineEvent {
            at: at.clone(),
            kind: "resolved".into(),
            title: "Resuelto".into(),
            detail: incident.resolution_note.clone(),
        });
    }

    for c in checks.iter().rev().take(12) {
        events.push(TimelineEvent {
            at: c.checked_at.clone(),
            kind: "check".into(),
            title: format!("Chequeo {} · {}", c.method_used, c.status),
            detail: match (c.latency_ms, c.packet_loss_pct) {
                (Some(lat), Some(loss)) => Some(format!("{lat:.0} ms · pérdida {loss:.0}%")),
                (Some(lat), None) => Some(format!("{lat:.0} ms")),
                _ => c.error_detail.clone(),
            },
        });
    }

    for s in syslog.iter().take(10) {
        events.push(TimelineEvent {
            at: s.received_at.clone(),
            kind: "syslog".into(),
            title: format!("Syslog {}", s.severity_label),
            detail: Some(truncate_str(&s.message, 160)),
        });
    }

    for m in metrics.iter().rev().take(6) {
        events.push(TimelineEvent {
            at: m.collected_at.clone(),
            kind: "metric".into(),
            title: format!("Métrica {}", m.source),
            detail: Some(format!(
                "CPU {:?} · Mem {:?} · Disco {:?}",
                m.cpu_pct.map(|v| format!("{v:.0}%")),
                m.mem_pct.map(|v| format!("{v:.0}%")),
                m.disk_max_pct.map(|v| format!("{v:.0}%"))
            )),
        });
    }

    for svc in services.iter().filter(|s| s.status == "offline" || s.status == "degraded") {
        if let Some(at) = svc.last_checked_at.as_ref() {
            events.push(TimelineEvent {
                at: at.clone(),
                kind: "service".into(),
                title: format!("Servicio {} · {}", svc.name, svc.status),
                detail: svc.last_error.clone(),
            });
        }
    }

    if let Ok(rows) = sqlx::query_as::<_, (String, String, Option<String>)>(
        r#"
        SELECT created_at, action, summary
        FROM audit_logs
        WHERE (entity_type = 'incident' AND entity_id = $1)
           OR (entity_type = 'device' AND entity_id = $2 AND created_at >= $3 AND (
                action LIKE 'device.diagnose%'
             OR action LIKE 'remote.%'
             OR action LIKE 'device.check%'
           ))
        ORDER BY created_at ASC
        LIMIT 40
        "#,
    )
    .bind(&incident.id)
    .bind(&incident.device_id)
    .bind(&incident.started_at)
    .fetch_all(&state.pool)
    .await
    {
        for (at, action, summary) in rows {
            events.push(TimelineEvent {
                at,
                kind: "audit".into(),
                title: action,
                detail: summary,
            });
        }
    }

    if let Ok(findings) = sqlx::query_as::<_, (String, String, String)>(
        r#"
        SELECT detected_at, finding_type, summary
        FROM network_findings
        WHERE (device_id = $1 OR ip_address = $2) AND detected_at >= $3
        ORDER BY detected_at ASC
        LIMIT 10
        "#,
    )
    .bind(&incident.device_id)
    .bind(&incident.device_ip)
    .bind(&incident.started_at)
    .fetch_all(&state.pool)
    .await
    {
        for (at, ftype, summary) in findings {
            events.push(TimelineEvent {
                at,
                kind: "finding".into(),
                title: format!("Hallazgo {ftype}"),
                detail: Some(summary),
            });
        }
    }

    events.sort_by(|a, b| a.at.cmp(&b.at));
    if events.len() > 80 {
        let skip = events.len() - 80;
        events = events.split_off(skip);
    }
    events
}

fn suggest_auto_checked_steps(
    runbook: Option<&ChosenRunbook>,
    checks: &[CheckSample],
    syslog: &[SyslogEventRow],
) -> Vec<i64> {
    let Some(rb) = runbook else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let recent_online = checks.iter().rev().take(3).any(|c| c.status == "online");
    let has_ping_check = checks
        .iter()
        .any(|c| c.method_used.to_lowercase().contains("icmp") || c.method_used.to_lowercase().contains("ping"));
    for (idx, step) in rb.steps.iter().enumerate() {
        let action = step.action.as_deref().unwrap_or("");
        let already = rb.checks.iter().any(|c| c.step_index == idx as i64);
        if already {
            continue;
        }
        if action.starts_with("diagnose:ping") && has_ping_check {
            out.push(idx as i64);
        } else if action == "open-syslog" && !syslog.is_empty() {
            out.push(idx as i64);
        } else if action == "check-now" && recent_online {
            out.push(idx as i64);
        }
    }
    out
}

pub async fn list_runbooks(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<RunbookDto>>> {
    user.require_permission("incidents.view")?;
    let rows = sqlx::query_as::<_, RunbookDb>(
        r#"
        SELECT id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at
        FROM runbooks
        ORDER BY is_builtin DESC, name ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        out.push(to_dto(row)?);
    }
    Ok(Json(out))
}

#[derive(Debug, Deserialize)]
pub struct UpsertRunbookRequest {
    pub name: String,
    pub incident_type: Option<String>,
    pub device_type: Option<String>,
    pub steps: Vec<RunbookStep>,
    pub is_enabled: Option<bool>,
}

pub async fn create_runbook(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<UpsertRunbookRequest>,
) -> AppResult<Json<RunbookDto>> {
    actor.require_permission("incidents.manage")?;
    let name = payload.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(AppError::BadRequest(
            "El nombre del procedimiento es obligatorio (máximo 80 caracteres)".into(),
        ));
    }
    let incident_type = validate_match_key(payload.incident_type.as_deref().unwrap_or(""), "El tipo de incidente")?;
    let device_type = validate_match_key(payload.device_type.as_deref().unwrap_or(""), "El tipo de equipo")?;
    let steps_json = steps_from_request(&payload.steps)?;
    let now = Utc::now().to_rfc3339();
    let id = Uuid::new_v4().to_string();
    let enabled: i64 = if payload.is_enabled.unwrap_or(true) { 1 } else { 0 };

    sqlx::query(
        r#"
        INSERT INTO runbooks (id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8)
        "#,
    )
    .bind(&id)
    .bind(&name)
    .bind(&incident_type)
    .bind(&device_type)
    .bind(&steps_json)
    .bind(enabled)
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "runbook.create",
        "runbook",
        Some(&id),
        &format!("Creó el procedimiento '{name}'"),
        Some(json!({ "incident_type": incident_type, "device_type": device_type })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, RunbookDb>(
        "SELECT id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at FROM runbooks WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(to_dto(row)?))
}

pub async fn update_runbook(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpsertRunbookRequest>,
) -> AppResult<Json<RunbookDto>> {
    actor.require_permission("incidents.manage")?;
    let existing = sqlx::query_as::<_, RunbookDb>(
        "SELECT id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at FROM runbooks WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Procedimiento no encontrado".into()))?;

    let name = payload.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(AppError::BadRequest(
            "El nombre del procedimiento es obligatorio (máximo 80 caracteres)".into(),
        ));
    }
    let incident_type = validate_match_key(payload.incident_type.as_deref().unwrap_or(""), "El tipo de incidente")?;
    let device_type = validate_match_key(payload.device_type.as_deref().unwrap_or(""), "El tipo de equipo")?;
    let steps_json = steps_from_request(&payload.steps)?;
    let enabled: i64 = if payload.is_enabled.unwrap_or(existing.is_enabled != 0) {
        1
    } else {
        0
    };
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        r#"
        UPDATE runbooks
        SET name = $1, incident_type = $2, device_type = $3, steps_json = $4, is_enabled = $5, updated_at = $6
        WHERE id = $7
        "#,
    )
    .bind(&name)
    .bind(&incident_type)
    .bind(&device_type)
    .bind(&steps_json)
    .bind(enabled)
    .bind(&now)
    .bind(&id)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "runbook.update",
        "runbook",
        Some(&id),
        &format!("Actualizó el procedimiento '{name}'"),
        Some(json!({ "incident_type": incident_type, "device_type": device_type, "is_enabled": enabled == 1 })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, RunbookDb>(
        "SELECT id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at FROM runbooks WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(to_dto(row)?))
}

pub async fn delete_runbook(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("incidents.manage")?;
    let existing = sqlx::query_as::<_, RunbookDb>(
        "SELECT id, name, incident_type, device_type, steps_json, is_builtin, is_enabled, created_at, updated_at FROM runbooks WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Procedimiento no encontrado".into()))?;
    if existing.is_builtin != 0 {
        return Err(AppError::BadRequest(
            "Los procedimientos de fábrica se editan o se desactivan, no se borran".into(),
        ));
    }
    sqlx::query("DELETE FROM runbooks WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "runbook.delete",
        "runbook",
        Some(&id),
        &format!("Eliminó el procedimiento '{}'", existing.name),
        None,
        ip.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
pub struct StepToggleRequest {
    pub step_index: i64,
    pub checked: bool,
}

#[derive(Debug, Serialize)]
pub struct StepToggleResponse {
    ok: bool,
    checks: Vec<StepCheck>,
}

pub async fn toggle_incident_step(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<StepToggleRequest>,
) -> AppResult<Json<StepToggleResponse>> {
    actor.require_permission("incidents.operate")?;
    if payload.step_index < 0 {
        return Err(AppError::BadRequest("Paso inválido".into()));
    }

    #[derive(sqlx::FromRow)]
    struct IncRow {
        title: String,
        incident_type: String,
        device_type: String,
    }
    let inc = sqlx::query_as::<_, IncRow>(
        r#"
        SELECT i.title, i.incident_type, d.device_type
        FROM incidents i
        JOIN devices d ON d.id = i.device_id
        WHERE i.id = $1
        "#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Incidente no encontrado".into()))?;

    let chosen = choose_runbook(&state, &inc.incident_type, &inc.device_type, &id)
        .await?
        .ok_or_else(|| AppError::BadRequest("No hay un procedimiento para este incidente".into()))?;
    if payload.step_index as usize >= chosen.steps.len() {
        return Err(AppError::BadRequest("Ese paso no existe en el procedimiento".into()));
    }

    let now = Utc::now().to_rfc3339();
    if payload.checked {
        sqlx::query(
            r#"
            INSERT INTO incident_runbook_checks (incident_id, step_index, runbook_id, checked_by, checked_at)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT(incident_id, step_index) DO UPDATE SET
                runbook_id = excluded.runbook_id,
                checked_by = excluded.checked_by,
                checked_at = excluded.checked_at
            "#,
        )
        .bind(&id)
        .bind(payload.step_index)
        .bind(&chosen.id)
        .bind(&actor.id)
        .bind(&now)
        .execute(&state.pool)
        .await?;
    } else {
        sqlx::query("DELETE FROM incident_runbook_checks WHERE incident_id = $1 AND step_index = $2")
            .bind(&id)
            .bind(payload.step_index)
            .execute(&state.pool)
            .await?;
    }

    let step_title = chosen
        .steps
        .get(payload.step_index as usize)
        .map(|s| s.title.as_str())
        .unwrap_or("paso");
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        if payload.checked {
            "incident.step_check"
        } else {
            "incident.step_uncheck"
        },
        "incident",
        Some(&id),
        &format!(
            "{} el paso '{}' en '{}'",
            if payload.checked { "Marcó" } else { "Desmarcó" },
            step_title,
            inc.title
        ),
        Some(json!({ "step_index": payload.step_index, "runbook_id": chosen.id })),
        ip.as_deref(),
    )
    .await?;

    let checks = load_checks(&state, &id).await?;
    Ok(Json(StepToggleResponse { ok: true, checks }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rb(inc: &str, dev: &str) -> RunbookCandidate {
        RunbookCandidate {
            incident_type: inc.into(),
            device_type: dev.into(),
            is_enabled: true,
        }
    }

    #[test]
    fn specific_runbook_beats_generic() {
        let items = vec![
            rb("", ""),
            rb("device_down", ""),
            rb("device_down", "server"),
            rb("", "server"),
        ];
        let idx = pick_runbook_index(&items, "device_down", "server").unwrap();
        assert_eq!(items[idx].incident_type, "device_down");
        assert_eq!(items[idx].device_type, "server");
    }

    #[test]
    fn incident_type_beats_device_only() {
        let items = vec![rb("device_down", ""), rb("", "printer")];
        let idx = pick_runbook_index(&items, "device_down", "printer").unwrap();
        assert_eq!(items[idx].device_type, "");
        assert_eq!(items[idx].incident_type, "device_down");
    }

    #[test]
    fn disabled_runbook_is_skipped() {
        let mut specific = rb("device_down", "server");
        specific.is_enabled = false;
        let items = vec![specific, rb("device_down", "")];
        let idx = pick_runbook_index(&items, "device_down", "server").unwrap();
        assert_eq!(items[idx].device_type, "");
    }
}
