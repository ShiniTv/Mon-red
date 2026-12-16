//! Endpoints operativos: salud del sistema, handoff de turno, plantillas, tendencias y export forense.

use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::devices::DailyStatRow;
use crate::error::{AppError, AppResult};
use crate::shifts::OnDutyOperator;
use crate::state::AppState;
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderValue, StatusCode},
    response::Response,
    Json,
};
use chrono::{Duration as ChronoDuration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{Cursor, Write};
use std::path::PathBuf;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

#[derive(Debug, Serialize)]
pub struct SystemHealth {
    pub ok: bool,
    pub server_time_utc: String,
    pub monitor: MonitorHealth,
    pub alerts: AlertsHealth,
    pub database: DatabaseHealth,
    pub backup: BackupHealth,
}

#[derive(Debug, Serialize)]
pub struct MonitorHealth {
    pub cycle_sec: i64,
    pub last_cycle_at: Option<String>,
    pub checks_in_flight: i64,
    pub stale_agents: i64,
}

#[derive(Debug, Serialize)]
pub struct AlertsHealth {
    pub queue_pending: i64,
    pub queue_failed: i64,
}

#[derive(Debug, Serialize)]
pub struct DatabaseHealth {
    pub size_bytes: u64,
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct BackupHealth {
    pub auto_enabled: bool,
    pub last_success_at: Option<String>,
    pub last_error: Option<String>,
}

pub async fn system_preflight(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<crate::db::PreflightReport>> {
    user.require_permission("settings.manage")?;
    let report = crate::db::run_preflight(&state.pool, &state.config.database.path).await;
    let _ = crate::db::write_preflight_report(&report, &state.config.database.path);
    Ok(Json(report))
}

pub async fn system_health(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<SystemHealth>> {
    user.require_permission("app.staff")?;
    let now = Utc::now().to_rfc3339();
    let last_cycle: Option<String> =
        sqlx::query_scalar("SELECT value FROM app_settings WHERE key = 'monitor_last_cycle_at'")
            .fetch_optional(&state.pool)
            .await?
            .filter(|s: &String| !s.trim().is_empty());

    let queue_pending: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM alert_deliveries WHERE status = 'pending'",
    )
    .fetch_one(&state.pool)
    .await
    .unwrap_or(0);
    let queue_failed: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM alert_deliveries WHERE status = 'failed'")
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);

    let stale_minutes: i64 = sqlx::query_scalar(
        "SELECT value FROM app_settings WHERE key = 'agent_stale_minutes'",
    )
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten()
    .and_then(|s: String| s.parse().ok())
    .unwrap_or(5)
    .max(2);
    let stale_cutoff = (Utc::now() - ChronoDuration::minutes(stale_minutes)).to_rfc3339();
    let stale_agents: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*) FROM devices
        WHERE is_enabled = 1
          AND agent_token_hash IS NOT NULL
          AND (agent_last_seen_at IS NULL OR agent_last_seen_at < $1)
        "#,
    )
    .bind(&stale_cutoff)
    .fetch_one(&state.pool)
    .await
    .unwrap_or(0);

    let db_path = PathBuf::from(&state.config.database.path);
    let size_bytes = std::fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);

    let (last_success_at, last_error) = latest_backup_info(&state);

    let cycle_age_ok = last_cycle
        .as_deref()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| (Utc::now() - dt.with_timezone(&Utc)).num_seconds() < 120)
        .unwrap_or(false);

    let ok = cycle_age_ok && queue_pending < 200;

    Ok(Json(SystemHealth {
        ok,
        server_time_utc: now,
        monitor: MonitorHealth {
            cycle_sec: 5,
            last_cycle_at: last_cycle,
            checks_in_flight: 0,
            stale_agents,
        },
        alerts: AlertsHealth {
            queue_pending,
            queue_failed,
        },
        database: DatabaseHealth {
            size_bytes,
            path: state.config.database.path.clone(),
        },
        backup: BackupHealth {
            auto_enabled: state.config.backup.auto_enabled,
            last_success_at,
            last_error,
        },
    }))
}

fn latest_backup_info(state: &AppState) -> (Option<String>, Option<String>) {
    let dir = PathBuf::from(&state.config.backup.directory);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return (
            None,
            if state.config.backup.auto_enabled {
                Some("No se pudo leer el directorio de respaldos".into())
            } else {
                None
            },
        );
    };
    let mut newest: Option<(std::time::SystemTime, String)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e == "enc" || path.to_string_lossy().ends_with(".db.enc"))
            || path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.contains(".db.enc") || n.ends_with(".enc"))
        {
            if let Ok(meta) = entry.metadata() {
                if let Ok(modified) = meta.modified() {
                    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
                    match &newest {
                        Some((t, _)) if *t >= modified => {}
                        _ => newest = Some((modified, name)),
                    }
                }
            }
        }
    }
    match newest {
        Some((t, _)) => {
            let dt: chrono::DateTime<Utc> = t.into();
            (Some(dt.to_rfc3339()), None)
        }
        None => (None, None),
    }
}

#[derive(Debug, Serialize)]
pub struct HandoffSummary {
    pub generated_at: String,
    pub on_duty: Vec<OnDutyOperator>,
    pub open_incidents: i64,
    pub critical_open: i64,
    pub high_open: i64,
    pub unassigned_open: i64,
    pub sla_at_risk: i64,
    pub notes: Option<String>,
}

pub async fn get_handoff(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<HandoffSummary>> {
    user.require_permission("handoff.view")?;
    let on_duty = crate::shifts::current_on_duty(&state.pool)
        .await
        .unwrap_or_default();
    let sla = crate::sla::load_targets(&state.pool).await;

    let open_rows: Vec<(String, Option<String>, String, String)> = sqlx::query_as(
        r#"
        SELECT severity, assigned_to, started_at, status
        FROM incidents
        WHERE status IN ('open', 'acknowledged')
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let open_incidents = open_rows.len() as i64;
    let critical_open = open_rows.iter().filter(|r| r.0 == "critical").count() as i64;
    let high_open = open_rows.iter().filter(|r| r.0 == "high").count() as i64;
    let unassigned_open = open_rows.iter().filter(|r| r.1.is_none()).count() as i64;

    let mut sla_at_risk = 0i64;
    for (severity, _assigned, started_at, _status) in &open_rows {
        let target = crate::sla::minutes_for(severity, &sla);
        if target <= 0 {
            continue;
        }
        if let Ok(started) = chrono::DateTime::parse_from_rfc3339(started_at) {
            let elapsed = (Utc::now() - started.with_timezone(&Utc)).num_minutes();
            if elapsed >= (target as i64 * 80 / 100) {
                sla_at_risk += 1;
            }
        }
    }

    let notes = if critical_open > 0 {
        Some(format!(
            "Hay {critical_open} críticos abiertos. Prioriza causa raíz y handoff con dueño claro."
        ))
    } else if unassigned_open > 0 {
        Some(format!(
            "{unassigned_open} incidentes sin dueño: asígnalos antes de cerrar el turno."
        ))
    } else {
        None
    };

    Ok(Json(HandoffSummary {
        generated_at: Utc::now().to_rfc3339(),
        on_duty,
        open_incidents,
        critical_open,
        high_open,
        unassigned_open,
        sla_at_risk,
        notes,
    }))
}

#[derive(Debug, Serialize)]
pub struct DeviceTemplate {
    pub id: String,
    pub name: String,
    pub device_type: String,
    pub check_method: String,
    pub tcp_ports: Vec<u16>,
    pub expected_ports: Option<Vec<u16>>,
    pub criticality: String,
    pub tags: Vec<String>,
    pub notes: Option<String>,
}

pub async fn list_device_templates(
    _state: State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<DeviceTemplate>>> {
    user.require_permission("devices.view")?;
    Ok(Json(vec![
        DeviceTemplate {
            id: "tpl-mikrotik-router".into(),
            name: "Router MikroTik".into(),
            device_type: "router".into(),
            check_method: "icmp".into(),
            tcp_ports: vec![22, 80, 443, 8291],
            expected_ports: Some(vec![22, 8291]),
            criticality: "critical".into(),
            tags: vec!["mikrotik".into(), "core".into()],
            notes: Some("Habilita SNMP v2c/v3 y syslog UDP hacia MON-RED.".into()),
        },
        DeviceTemplate {
            id: "tpl-switch".into(),
            name: "Switch de acceso".into(),
            device_type: "switch".into(),
            check_method: "icmp".into(),
            tcp_ports: vec![22, 80, 443],
            expected_ports: Some(vec![22]),
            criticality: "high".into(),
            tags: vec!["switch".into()],
            notes: Some("Declara parent_device_id al router de la sede.".into()),
        },
        DeviceTemplate {
            id: "tpl-windows-server".into(),
            name: "Servidor Windows".into(),
            device_type: "server".into(),
            check_method: "tcp".into(),
            tcp_ports: vec![3389, 445, 80, 443],
            expected_ports: Some(vec![3389, 445]),
            criticality: "critical".into(),
            tags: vec!["windows".into(), "server".into()],
            notes: Some("Instala mon-red-agent para CPU/RAM/disco y comandos auditados.".into()),
        },
        DeviceTemplate {
            id: "tpl-workstation".into(),
            name: "PC / Workstation".into(),
            device_type: "workstation".into(),
            check_method: "tcp".into(),
            tcp_ports: vec![3389, 445],
            expected_ports: Some(vec![3389]),
            criticality: "normal".into(),
            tags: vec!["pc".into()],
            notes: None,
        },
        DeviceTemplate {
            id: "tpl-printer".into(),
            name: "Impresora de red".into(),
            device_type: "printer".into(),
            check_method: "icmp".into(),
            tcp_ports: vec![9100, 80, 443],
            expected_ports: Some(vec![9100]),
            criticality: "warning".into(),
            tags: vec!["printer".into()],
            notes: Some("SNMP para nivel de tóner si el modelo lo expone.".into()),
        },
        DeviceTemplate {
            id: "tpl-camera".into(),
            name: "Cámara IP".into(),
            device_type: "camera".into(),
            check_method: "icmp".into(),
            tcp_ports: vec![80, 443, 554],
            expected_ports: Some(vec![554]),
            criticality: "warning".into(),
            tags: vec!["camera".into(), "rtsp".into()],
            notes: Some("Servicio RTSP en 554; declara el NVR/DVR como padre.".into()),
        },
        DeviceTemplate {
            id: "tpl-pos".into(),
            name: "Caja / POS".into(),
            device_type: "pos".into(),
            check_method: "tcp".into(),
            tcp_ports: vec![3389, 445],
            expected_ports: Some(vec![3389]),
            criticality: "high".into(),
            tags: vec!["pos".into(), "tienda".into()],
            notes: Some("Criticidad alta en horario comercial.".into()),
        },
        DeviceTemplate {
            id: "tpl-ups".into(),
            name: "UPS SNMP".into(),
            device_type: "other".into(),
            check_method: "snmp".into(),
            tcp_ports: vec![161],
            expected_ports: None,
            criticality: "critical".into(),
            tags: vec!["ups".into(), "power".into()],
            notes: Some("Perfil SNMP UPS para batería y power_status.".into()),
        },
    ]))
}

#[derive(Debug, Deserialize)]
pub struct TrendsQuery {
    pub days: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct DeviceTrends {
    pub device_id: String,
    pub days: i64,
    pub uptime_pct: Option<f64>,
    pub avg_latency_ms: Option<f64>,
    pub daily_stats: Vec<DailyStatRow>,
    pub open_incident_count: i64,
}

pub async fn get_device_trends(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Query(q): Query<TrendsQuery>,
) -> AppResult<Json<DeviceTrends>> {
    user.require_permission("devices.view")?;
    let days = q.days.unwrap_or(7).clamp(1, 90);
    let exists: Option<String> = sqlx::query_scalar("SELECT id FROM devices WHERE id = $1")
        .bind(&id)
        .fetch_optional(&state.pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("Equipo no encontrado".into()));
    }

    let cutoff = (Utc::now() - ChronoDuration::days(days)).format("%Y-%m-%d").to_string();
    let daily_stats = sqlx::query_as::<_, DailyStatRow>(
        r#"
        SELECT stat_date, checks_total, checks_ok, checks_degraded, checks_offline,
               avg_latency_ms, max_latency_ms
        FROM daily_uptime_stats
        WHERE device_id = $1 AND stat_date >= $2
        ORDER BY stat_date ASC
        "#,
    )
    .bind(&id)
    .bind(&cutoff)
    .fetch_all(&state.pool)
    .await?;

    let mut total = 0i64;
    let mut ok = 0i64;
    let mut lat_sum = 0.0;
    let mut lat_n = 0i64;
    for s in &daily_stats {
        total += s.checks_total;
        ok += s.checks_ok;
        if let Some(avg) = s.avg_latency_ms {
            lat_sum += avg * s.checks_total as f64;
            lat_n += s.checks_total;
        }
    }
    let uptime_pct = if total > 0 {
        Some((ok as f64 / total as f64) * 100.0)
    } else {
        None
    };
    let avg_latency_ms = if lat_n > 0 {
        Some(lat_sum / lat_n as f64)
    } else {
        None
    };
    let open_incident_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM incidents WHERE device_id = $1 AND status != 'resolved'",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await
    .unwrap_or(0);

    Ok(Json(DeviceTrends {
        device_id: id,
        days,
        uptime_pct,
        avg_latency_ms,
        daily_stats,
        open_incident_count,
    }))
}

pub async fn export_incident(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Response> {
    actor.require_permission("incidents.operate")?;

    let ctx = crate::runbooks::get_incident_context_inner(&state, &id).await?;

    let audit_rows: Vec<Value> = sqlx::query_as::<_, (String, String, String, Option<String>, String)>(
        r#"
        SELECT created_at, actor_username, action, entity_type, summary
        FROM audit_logs
        WHERE (entity_type = 'incident' AND entity_id = $1)
           OR (entity_type = 'device' AND entity_id = $2 AND created_at >= $3)
        ORDER BY created_at ASC
        LIMIT 500
        "#,
    )
    .bind(&id)
    .bind(&ctx.incident.device_id)
    .bind(&ctx.incident.started_at)
    .fetch_all(&state.pool)
    .await?
    .into_iter()
    .map(|(at, user, action, etype, summary)| {
        json!({ "at": at, "user": user, "action": action, "entity_type": etype, "summary": summary })
    })
    .collect();

    let bundle = json!({
        "exported_at": Utc::now().to_rfc3339(),
        "exported_by": actor.username,
        "incident": ctx.incident,
        "root_cause_hints": ctx.root_cause_hints,
        "timeline": ctx.timeline,
        "details": ctx.details,
        "device_status": ctx.device_status,
        "checks": ctx.checks,
        "services": ctx.services,
        "syslog": ctx.syslog,
        "metrics": ctx.metrics,
        "unreachable_children": ctx.unreachable_children,
        "runbook": ctx.runbook,
        "sla": ctx.sla,
        "audit": audit_rows,
    });

    let mut buffer = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut buffer);
        let opts = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        zip.start_file("incident.json", opts)
            .map_err(|e| AppError::Internal(e.to_string()))?;
        zip.write_all(
            serde_json::to_string_pretty(&bundle)
                .map_err(|e| AppError::Internal(e.to_string()))?
                .as_bytes(),
        )
        .map_err(|e| AppError::Internal(e.to_string()))?;
        zip.start_file("timeline.json", opts)
            .map_err(|e| AppError::Internal(e.to_string()))?;
        zip.write_all(
            serde_json::to_string_pretty(&ctx.timeline)
                .map_err(|e| AppError::Internal(e.to_string()))?
                .as_bytes(),
        )
        .map_err(|e| AppError::Internal(e.to_string()))?;
        zip.start_file("readme.txt", opts)
            .map_err(|e| AppError::Internal(e.to_string()))?;
        zip.write_all(
            format!(
                "Export forense {}\nEmpresa: {}\nIncidente: {}\nEquipo: {} ({})\nExportado: {}\n",
                crate::company::effective_product_name(&state.pool).await,
                crate::company::effective_organization_name(
                    &state.pool,
                    &state.config.server.organization_name,
                )
                .await,
                ctx.incident.title,
                ctx.incident.device_name,
                ctx.incident.device_ip,
                Utc::now().to_rfc3339()
            )
            .as_bytes(),
        )
        .map_err(|e| AppError::Internal(e.to_string()))?;
        zip.finish()
            .map_err(|e| AppError::Internal(e.to_string()))?;
    }

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "incident.export",
        "incident",
        Some(&id),
        &format!("Exportó paquete forense del incidente '{}'", ctx.incident.title),
        None,
        ip.as_deref(),
    )
    .await?;

    let bytes = buffer.into_inner();
    let mut res = Response::new(Body::from(bytes));
    *res.status_mut() = StatusCode::OK;
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/zip"),
    );
    res.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!(
            "attachment; filename=\"incidente-{}.zip\"",
            &id[..id.len().min(8)]
        ))
        .unwrap_or_else(|_| HeaderValue::from_static("attachment; filename=\"incidente.zip\"")),
    );
    Ok(res)
}

/// Construye cuerpos de reportes programados según tipo.
pub async fn build_scheduled_report_body(
    state: &AppState,
    report_type: &str,
    days: i64,
) -> AppResult<(String, String)> {
    match report_type {
        "security" => {
            let open_findings: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM network_findings WHERE status IN ('open', 'acknowledged')",
            )
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
            let rogues: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM network_findings WHERE finding_type = 'rogue_host' AND status = 'open'",
            )
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
            let mac_changes: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM network_findings WHERE finding_type = 'mac_change' AND status = 'open'",
            )
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
            let port_drift: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM network_findings WHERE finding_type = 'port_drift' AND status = 'open'",
            )
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
            let org = crate::company::effective_organization_name(
                &state.pool,
                &state.config.server.organization_name,
            )
            .await;
            let product = crate::company::effective_product_name(&state.pool).await;
            let subject = format!("[{product}] Seguridad — {org}");
            let body = format!(
                "Informe de seguridad ({days} días):\n• Hallazgos abiertos: {open_findings}\n• Hosts no inventariados (rogue): {rogues}\n• Cambios de MAC: {mac_changes}\n• Drift de puertos: {port_drift}\n\nRevisa Auditoría de Red → Hallazgos en {product}."
            );
            Ok((subject, body))
        }
        "remote" => {
            let remotes: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM audit_logs WHERE action LIKE 'remote.%' AND created_at >= $1",
            )
            .bind((Utc::now() - ChronoDuration::days(days)).to_rfc3339())
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
            let diagnoses: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM audit_logs WHERE action = 'device.diagnose' AND created_at >= $1",
            )
            .bind((Utc::now() - ChronoDuration::days(days)).to_rfc3339())
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
            let org = crate::company::effective_organization_name(
                &state.pool,
                &state.config.server.organization_name,
            )
            .await;
            let product = crate::company::effective_product_name(&state.pool).await;
            let subject = format!("[{product}] Accesos remotos — {org}");
            let body = format!(
                "Informe de accesos remotos y diagnósticos ({days} días):\n• Sesiones remotas auditadas: {remotes}\n• Diagnósticos ejecutados: {diagnoses}\n\nDetalle en Reportes → Bitácora."
            );
            Ok((subject, body))
        }
        _ => {
            let product = crate::company::effective_product_name(&state.pool).await;
            let summary = crate::audit::build_executive_report(
                state,
                &format!("{product} Automático"),
                days,
                None,
                None,
            )
            .await?;
            let subject = format!(
                "[{product}] Ejecutivo — {}",
                summary.organization_name
            );
            let body = format!(
                "Resumen automático ({} días):\n• Total equipos: {} (Online: {}, Degradados: {}, Offline: {}, Inalcanzables: {})\n• SLA promedio flota: {}\n• MTTR promedio: {}\n• Incidentes abiertos: {}\n• Hallazgos de seguridad abiertos: {}\n• Certificados SSL por vencer: {}",
                days,
                summary.totals.total_devices,
                summary.totals.online,
                summary.totals.degraded,
                summary.totals.offline,
                summary.totals.unreachable,
                summary.sla_metrics.fleet_sla_pct.map(|v| format!("{:.2}%", v)).unwrap_or_else(|| "N/D".into()),
                summary.sla_metrics.mttr_minutes.map(|v| format!("{:.1} min", v)).unwrap_or_else(|| "N/D".into()),
                summary.totals.open_incidents,
                summary.totals.open_findings,
                summary.expiring_certs.len()
            );
            Ok((subject, body))
        }
    }
}

fn dir_size_bytes(path: &std::path::Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    let mut total = 0u64;
    let walker = walkdir_or_manual(path);
    for p in walker {
        if let Ok(meta) = std::fs::metadata(&p) {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

fn walkdir_or_manual(root: &std::path::Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir() {
                stack.push(p);
            } else {
                out.push(p);
            }
        }
    }
    out
}

fn data_parent(db_path: &str) -> PathBuf {
    std::path::Path::new(db_path)
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(std::path::Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn prune_dir_keep_newest(dir: &std::path::Path, keep: usize) -> (usize, u64) {
    if !dir.is_dir() {
        return (0, 0);
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return (0, 0);
    };
    let mut files: Vec<_> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    files.sort_by_key(|p| {
        std::fs::metadata(p)
            .and_then(|m| m.modified())
            .ok()
            .unwrap_or(std::time::SystemTime::UNIX_EPOCH)
    });
    files.reverse();
    let keep = keep.max(1);
    if files.len() <= keep {
        return (0, 0);
    }
    let mut removed = 0usize;
    let mut bytes = 0u64;
    for old in &files[keep..] {
        let sz = std::fs::metadata(old).map(|m| m.len()).unwrap_or(0);
        if std::fs::remove_file(old).is_ok() {
            removed += 1;
            bytes = bytes.saturating_add(sz);
        }
    }
    (removed, bytes)
}

#[derive(Debug, Serialize)]
pub struct DiskUsage {
    pub db_bytes: u64,
    pub backups_bytes: u64,
    pub backups_manual_bytes: u64,
    pub media_bytes: u64,
    pub db_path: String,
    pub backups_dir: String,
    pub media_dir: String,
}

pub async fn system_disk_usage(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<DiskUsage>> {
    user.require_permission("settings.manage")?;
    let db_bytes = std::fs::metadata(&state.config.database.path)
        .map(|m| m.len())
        .unwrap_or(0);
    let backups_dir = PathBuf::from(&state.config.backup.directory);
    let media_dir = PathBuf::from(&state.config.media.directory);
    let data = data_parent(&state.config.database.path);
    let manual = data.join("backups-manual");
    Ok(Json(DiskUsage {
        db_bytes,
        backups_bytes: dir_size_bytes(&backups_dir),
        backups_manual_bytes: dir_size_bytes(&manual),
        media_bytes: dir_size_bytes(&media_dir),
        db_path: state.config.database.path.clone(),
        backups_dir: backups_dir.display().to_string(),
        media_dir: media_dir.display().to_string(),
    }))
}

#[derive(Debug, Deserialize)]
pub struct PruneRequest {
    #[serde(default)]
    pub backups_manual_keep: Option<usize>,
    #[serde(default)]
    pub run_retention: Option<bool>,
    #[serde(default)]
    pub prune_auto_backups: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct PruneResult {
    pub ok: bool,
    pub manual_removed: usize,
    pub manual_bytes: u64,
    pub auto_removed: usize,
    pub auto_bytes: u64,
    pub retention_ran: bool,
}

pub async fn system_prune(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(body): Json<PruneRequest>,
) -> AppResult<Json<PruneResult>> {
    user.require_permission("settings.manage")?;
    let data = data_parent(&state.config.database.path);
    let manual_keep = body.backups_manual_keep.unwrap_or(3);
    let (manual_removed, manual_bytes) =
        prune_dir_keep_newest(&data.join("backups-manual"), manual_keep);

    let mut auto_removed = 0usize;
    let mut auto_bytes = 0u64;
    if body.prune_auto_backups.unwrap_or(true) {
        let keep = state.config.backup.keep_count.max(1);
        let (r, b) = prune_dir_keep_newest(std::path::Path::new(&state.config.backup.directory), keep);
        auto_removed = r;
        auto_bytes = b;
    }

    let mut retention_ran = false;
    if body.run_retention.unwrap_or(true) {
        let cutoff: chrono::DateTime<Utc> =
            Utc::now() - ChronoDuration::days(state.config.monitoring.raw_retention_days.max(1));
        let cutoff_str = cutoff.to_rfc3339();
        let _ = sqlx::query("DELETE FROM check_results WHERE checked_at < $1")
            .bind(&cutoff_str)
            .execute(&state.pool)
            .await;
        let _ = sqlx::query("DELETE FROM device_metrics WHERE collected_at < $1")
            .bind(&cutoff_str)
            .execute(&state.pool)
            .await;
        let syslog_cutoff =
            (Utc::now() - ChronoDuration::days(state.config.syslog.retention_days.max(1)))
                .to_rfc3339();
        let _ = sqlx::query("DELETE FROM syslog_events WHERE received_at < $1")
            .bind(&syslog_cutoff)
            .execute(&state.pool)
            .await;
        let _ = sqlx::query("DELETE FROM sessions WHERE expires_at < $1")
            .bind(Utc::now().to_rfc3339())
            .execute(&state.pool)
            .await;
        if let Err(e) = crate::audit::purge_old_audit_logs(
            &state.pool,
            state.config.audit.retention_days,
        )
        .await
        {
            tracing::warn!("Retención audit_logs (prune): {e}");
        }
        retention_ran = true;
    }

    record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "system.prune",
        "system",
        None,
        &format!(
            "Poda disco: manual={manual_removed}, auto={auto_removed}, retention={retention_ran}"
        ),
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(PruneResult {
        ok: true,
        manual_removed,
        manual_bytes,
        auto_removed,
        auto_bytes,
        retention_ran,
    }))
}
