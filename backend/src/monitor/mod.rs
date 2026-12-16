pub mod probes;

pub use probes::{probe_device, probe_icmp, probe_service, probe_tcp_ports};

use crate::alerts::{dispatch_incident_notifications, is_in_maintenance_window, render_alert_message};
use crate::state::{AppState, MonitorCommand, RealtimeEvent};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, Semaphore};
use uuid::Uuid;

#[derive(sqlx::FromRow, Clone)]
struct DeviceMonitorRow {
    id: String,
    display_name: String,
    device_type: String,
    department: Option<String>,
    ip_address: String,
    criticality: String,
    status: String,
    check_method: String,
    tcp_ports_json: String,
    check_interval_sec: i64,
    fail_threshold: i64,
    degraded_latency_ms: Option<f64>,
    packet_loss_threshold_pct: f64,
    consecutive_failures: i64,
    flapping_count: i64,
    last_state_change_at: Option<String>,
    parent_device_id: Option<String>,
    maintenance_until: Option<String>,
    snmp_enabled: i64,
    snmp_profile_id: Option<String>,
}

#[derive(sqlx::FromRow)]
struct DeviceServiceCheckRow {
    id: String,
    name: String,
    service_type: String,
    target: String,
    expected_status: Option<i64>,
    expected_keyword: Option<String>,
    ssl_warn_days: i64,
    is_critical: i64,
}

pub fn spawn_monitor_engine(state: AppState, mut cmd_rx: mpsc::Receiver<MonitorCommand>) {
    tokio::spawn(async move {
        let semaphore = Arc::new(Semaphore::new(state.config.monitoring.max_concurrent_checks));
        let mut last_scheduled: HashMap<String, Instant> = HashMap::new();
        let mut last_snmp: HashMap<String, Instant> = HashMap::new();
        let mut last_backup: Option<Instant> = None;

        let mut tick = tokio::time::interval(Duration::from_secs(5));
        let mut cleanup_tick = tokio::time::interval(Duration::from_secs(3600));

        tracing::info!(
            "Motor de monitoreo MON-RED 2.0 iniciado (concurrencia: {}, timeout: {}ms, ráfaga ICMP: {})",
            state.config.monitoring.max_concurrent_checks,
            state.config.monitoring.probe_timeout_ms,
            state.config.monitoring.ping_count
        );

        loop {
            tokio::select! {
                _ = tick.tick() => {
                    let devices = match fetch_active_devices(&state).await {
                        Ok(list) => list,
                        Err(e) => {
                            tracing::error!("Error leyendo equipos para monitoreo: {:?}", e);
                            continue;
                        }
                    };

                    let now = Instant::now();
                    let snmp_interval = Duration::from_secs(state.config.monitoring.snmp_interval_sec.max(30));

                    let _ = sqlx::query(
                        "INSERT INTO app_settings (key, value, updated_at) VALUES ('monitor_last_cycle_at', $1, $2)
                         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                    )
                    .bind(Utc::now().to_rfc3339())
                    .bind(Utc::now().to_rfc3339())
                    .execute(&state.pool)
                    .await;

                    // Agentes que dejaron de reportar
                    check_stale_agents(&state).await;

                    for dev in devices {
                        if dev.status == "maintenance" {
                            continue;
                        }
                        // 1. Sondeo principal + servicios
                        let interval = Duration::from_secs(dev.check_interval_sec.max(10) as u64);
                        let due = match last_scheduled.get(&dev.id) {
                            Some(prev) => now.duration_since(*prev) >= interval,
                            None => true,
                        };
                        if due {
                            last_scheduled.insert(dev.id.clone(), now);
                            let st = state.clone();
                            let sem = semaphore.clone();
                            let dev_clone = dev.clone();
                            tokio::spawn(async move {
                                let Ok(_permit) = sem.acquire().await else { return; };
                                run_single_device_check(&st, dev_clone).await;
                            });
                        }

                        // 2. Sondeo SNMP periódico si está habilitado
                        if dev.snmp_enabled != 0 && dev.snmp_profile_id.is_some() {
                            let snmp_due = match last_snmp.get(&dev.id) {
                                Some(prev) => now.duration_since(*prev) >= snmp_interval,
                                None => true,
                            };
                            if snmp_due {
                                last_snmp.insert(dev.id.clone(), now);
                                let st = state.clone();
                                let dev_id = dev.id.clone();
                                tokio::spawn(async move {
                                    crate::snmp::poll_device_snmp(&st, &dev_id).await;
                                });
                            }
                        }
                    }

                    // 3. Respaldo automático PostgreSQL (pg_dump) en caliente
                    if state.config.backup.auto_enabled {
                        let backup_iv = Duration::from_secs(state.config.backup.interval_hours.max(1) * 3600);
                        let should_backup = match last_backup {
                            Some(prev) => now.duration_since(prev) >= backup_iv,
                            None => true,
                        };
                        if should_backup {
                            last_backup = Some(now);
                            let st = state.clone();
                            tokio::spawn(async move {
                                run_scheduled_backup(&st).await;
                            });
                        }
                    }
                }
                Some(cmd) = cmd_rx.recv() => {
                    match cmd {
                        MonitorCommand::CheckDeviceNow(device_id) => {
                            if let Ok(Some(dev)) = fetch_single_device(&state, &device_id).await {
                                last_scheduled.insert(dev.id.clone(), Instant::now());
                                let st = state.clone();
                                let sem = semaphore.clone();
                                tokio::spawn(async move {
                                    let Ok(_permit) = sem.acquire().await else { return; };
                                    run_single_device_check(&st, dev).await;
                                });
                            }
                        }
                        MonitorCommand::CheckAllNow => {
                            if let Ok(devices) = fetch_active_devices(&state).await {
                                let now = Instant::now();
                                for dev in devices {
                                    if dev.status == "maintenance" { continue; }
                                    last_scheduled.insert(dev.id.clone(), now);
                                    let st = state.clone();
                                    let sem = semaphore.clone();
                                    tokio::spawn(async move {
                                        let Ok(_permit) = sem.acquire().await else { return; };
                                        run_single_device_check(&st, dev).await;
                                    });
                                }
                            }
                        }
                        MonitorCommand::PollSnmpNow(device_id) => {
                            last_snmp.insert(device_id.clone(), Instant::now());
                            let st = state.clone();
                            tokio::spawn(async move {
                                crate::snmp::poll_device_snmp(&st, &device_id).await;
                            });
                        }
                    }
                }
                _ = cleanup_tick.tick() => {
                    let cutoff: DateTime<Utc> = Utc::now() - ChronoDuration::days(state.config.monitoring.raw_retention_days.max(1));
                    let cutoff_str = cutoff.to_rfc3339();
                    let _ = sqlx::query("DELETE FROM check_results WHERE checked_at < $1")
                        .bind(&cutoff_str)
                        .execute(&state.pool)
                        .await;
                    let _ = sqlx::query("DELETE FROM device_metrics WHERE collected_at < $1")
                        .bind(&cutoff_str)
                        .execute(&state.pool)
                        .await;
                    let syslog_cutoff = (Utc::now() - ChronoDuration::days(state.config.syslog.retention_days.max(1))).to_rfc3339();
                    let _ = sqlx::query("DELETE FROM syslog_events WHERE received_at < $1")
                        .bind(&syslog_cutoff)
                        .execute(&state.pool)
                        .await;
                    let _ = sqlx::query("DELETE FROM sessions WHERE expires_at < $1")
                        .bind(Utc::now().to_rfc3339())
                        .execute(&state.pool)
                        .await;
                    match crate::audit::purge_old_audit_logs(
                        &state.pool,
                        state.config.audit.retention_days,
                    )
                    .await
                    {
                        Ok(n) if n > 0 => {
                            tracing::info!("Retención audit_logs: {n} filas purgadas")
                        }
                        Ok(_) => {}
                        Err(e) => tracing::warn!("Retención audit_logs falló: {e}"),
                    }
                }
            }
        }
    });
}

async fn run_scheduled_backup(state: &AppState) {
    let dir = PathBuf::from(&state.config.backup.directory);
    let fname = format!(
        "mon-red-auto-{}.pg.dump.enc",
        Utc::now().format("%Y%m%d-%H%M%S")
    );
    let dest = dir.join(&fname);
    match crate::db::create_encrypted_hot_backup(&state.database_url, &dest, &state.secret_box)
        .await
    {
        Ok(()) => {
            tracing::info!("Respaldo PostgreSQL cifrado completado: {}", dest.display());
            if let Ok(entries) = std::fs::read_dir(&dir) {
                let mut files: Vec<PathBuf> = entries
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| {
                        p.file_name()
                            .and_then(|n| n.to_str())
                            .map(|s| {
                                s.starts_with("mon-red-auto-")
                                    && (s.ends_with(".db")
                                        || s.ends_with(".db.enc")
                                        || s.ends_with(".pg.dump.enc"))
                            })
                            .unwrap_or(false)
                    })
                    .collect();
                files.sort();
                let keep = state.config.backup.keep_count.max(1);
                if files.len() > keep {
                    for old in &files[..files.len() - keep] {
                        let _ = std::fs::remove_file(old);
                    }
                }
            }
        }
        Err(e) => {
            tracing::error!("Error creando respaldo PostgreSQL automático: {:?}", e);
        }
    }
}

async fn fetch_active_devices(state: &AppState) -> Result<Vec<DeviceMonitorRow>, sqlx::Error> {
    sqlx::query_as::<_, DeviceMonitorRow>(
        r#"
        SELECT id, display_name, device_type, department, ip_address, criticality, status,
               check_method, tcp_ports_json, check_interval_sec, fail_threshold,
               degraded_latency_ms, packet_loss_threshold_pct, consecutive_failures,
               flapping_count, last_state_change_at, parent_device_id, maintenance_until,
               snmp_enabled, snmp_profile_id
        FROM devices
        WHERE is_enabled = 1
        "#,
    )
    .fetch_all(&state.pool)
    .await
}

async fn fetch_single_device(
    state: &AppState,
    id: &str,
) -> Result<Option<DeviceMonitorRow>, sqlx::Error> {
    sqlx::query_as::<_, DeviceMonitorRow>(
        r#"
        SELECT id, display_name, device_type, department, ip_address, criticality, status,
               check_method, tcp_ports_json, check_interval_sec, fail_threshold,
               degraded_latency_ms, packet_loss_threshold_pct, consecutive_failures,
               flapping_count, last_state_change_at, parent_device_id, maintenance_until,
               snmp_enabled, snmp_profile_id
        FROM devices
        WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
}

/// Busca si algún ancestro (padre/abuelo router o switch) está offline/unreachable.
/// Devuelve `Some((ancestor_id, ancestor_name, root_incident_id))` para correlacionar y evitar tormenta de alertas.
async fn find_down_ancestor(
    state: &AppState,
    start_parent_id: Option<&str>,
) -> Option<(String, String, Option<String>)> {
    let mut current = start_parent_id.map(|s| s.to_string());
    let mut visited = HashSet::new();

    for _ in 0..8 {
        let Some(pid) = current else {
            break;
        };
        if !visited.insert(pid.clone()) {
            break;
        }
        #[derive(sqlx::FromRow)]
        struct AncRow {
            id: String,
            display_name: String,
            status: String,
            parent_device_id: Option<String>,
        }
        let row = sqlx::query_as::<_, AncRow>(
            "SELECT id, display_name, status, parent_device_id FROM devices WHERE id = $1",
        )
        .bind(&pid)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten()?;

        if row.status == "offline" || row.status == "unreachable" {
            let root_inc: Option<(String,)> = sqlx::query_as(
                "SELECT id FROM incidents WHERE device_id = $1 AND incident_type = 'device_down' AND status != 'resolved' ORDER BY started_at DESC LIMIT 1",
            )
            .bind(&row.id)
            .fetch_optional(&state.pool)
            .await
            .ok()
            .flatten();
            return Some((row.id, row.display_name, root_inc.map(|r| r.0)));
        }
        current = row.parent_device_id;
    }
    None
}

async fn run_single_device_check(state: &AppState, dev: DeviceMonitorRow) {
    let in_maint = is_in_maintenance_window(&state.pool, &dev.id, dev.maintenance_until.as_deref()).await;
    if in_maint {
        return;
    }

    let ports: Vec<u16> = serde_json::from_str(&dev.tcp_ports_json).unwrap_or_default();
    let outcome = probe_device(
        &dev.ip_address,
        &dev.check_method,
        &ports,
        state.config.monitoring.ping_count,
        state.config.monitoring.probe_timeout_ms,
    )
    .await;

    let now = Utc::now();
    let now_str = now.to_rfc3339();
    let today = now.format("%Y-%m-%d").to_string();

    let latency_threshold = dev
        .degraded_latency_ms
        .unwrap_or(state.config.monitoring.degraded_latency_ms);
    let loss_threshold = dev.packet_loss_threshold_pct.max(5.0);

    // Evaluar servicios adicionales configurados para el equipo (si el equipo responde)
    let mut critical_service_failed = false;
    if outcome.reachable {
        critical_service_failed = run_device_services_checks(state, &dev).await;
    }

    let (sample_status, mut new_status, new_failures, degrade_reason) = if outcome.reachable {
        let high_latency = outcome
            .latency_ms
            .map(|ms| ms >= latency_threshold)
            .unwrap_or(false);
        let high_loss = outcome
            .packet_loss_pct
            .map(|p| p >= loss_threshold)
            .unwrap_or(false);
        let tcp_all_down = !outcome.failed_ports.is_empty();

        if high_loss || high_latency || tcp_all_down || critical_service_failed {
            let reason = if critical_service_failed {
                Some("Uno o más servicios críticos fallando".to_string())
            } else if tcp_all_down {
                outcome.error_detail.clone()
            } else if high_loss {
                Some(format!(
                    "Pérdida de paquetes {:.0}% (umbral {:.0}%)",
                    outcome.packet_loss_pct.unwrap_or(0.0),
                    loss_threshold
                ))
            } else {
                Some(format!(
                    "Latencia elevada {:.1} ms (umbral {:.0} ms)",
                    outcome.latency_ms.unwrap_or(0.0),
                    latency_threshold
                ))
            };
            ("degraded", "degraded".to_string(), 0i64, reason)
        } else {
            ("online", "online".to_string(), 0i64, None)
        }
    } else {
        let fails = dev.consecutive_failures + 1;
        let effective = if fails >= dev.fail_threshold || dev.status == "unknown" {
            "offline".to_string()
        } else {
            dev.status.clone()
        };
        ("offline", effective, fails, None)
    };

    // Correlación Padre-Hijo: si está offline pero su padre (router/switch) está caído -> `unreachable`
    let mut down_ancestor: Option<(String, String, Option<String>)> = None;
    if new_status == "offline" {
        if let Some(anc) = find_down_ancestor(state, dev.parent_device_id.as_deref()).await {
            new_status = "unreachable".to_string();
            down_ancestor = Some(anc);
        }
    }

    // Anti-flapping: detectar cambios rápidos de estado en ventana de 15 min
    let (new_flapping, new_state_change_at) = if new_status != dev.status && dev.status != "unknown" {
        let recent = dev
            .last_state_change_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| (now - dt.with_timezone(&Utc)).num_minutes() <= 15)
            .unwrap_or(false);
        let next_cnt = if recent { dev.flapping_count + 1 } else { 1 };
        (next_cnt, Some(now_str.clone()))
    } else {
        let decay = dev
            .last_state_change_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| (now - dt.with_timezone(&Utc)).num_minutes() > 20)
            .unwrap_or(false);
        (if decay { 0 } else { dev.flapping_count }, dev.last_state_change_at.clone())
    };
    let is_flapping = new_flapping >= 4;

    // 1. Guardar muestra puntual
    let _ = sqlx::query(
        r#"
        INSERT INTO check_results (device_id, checked_at, status, latency_ms, packet_loss_pct, jitter_ms, method_used, error_detail)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        "#,
    )
    .bind(&dev.id)
    .bind(&now_str)
    .bind(sample_status)
    .bind(outcome.latency_ms)
    .bind(outcome.packet_loss_pct)
    .bind(outcome.jitter_ms)
    .bind(&outcome.method_used)
    .bind(degrade_reason.as_deref().or(outcome.error_detail.as_deref()))
    .execute(&state.pool)
    .await;

    // 2. Actualizar rollup diario
    let ok_inc = if sample_status == "online" { 1 } else { 0 };
    let deg_inc = if sample_status == "degraded" { 1 } else { 0 };
    let off_inc = if sample_status == "offline" { 1 } else { 0 };
    let _ = sqlx::query(
        r#"
        INSERT INTO daily_uptime_stats (
            device_id, stat_date, checks_total, checks_ok, checks_degraded, checks_offline,
            avg_latency_ms, max_latency_ms
        ) VALUES ($1, $2, 1, $3, $4, $5, $6, $6)
        ON CONFLICT(device_id, stat_date) DO UPDATE SET
            checks_total = checks_total + 1,
            checks_ok = checks_ok + $3,
            checks_degraded = checks_degraded + $4,
            checks_offline = checks_offline + $5,
            avg_latency_ms = CASE
                WHEN $6 IS NULL THEN avg_latency_ms
                WHEN avg_latency_ms IS NULL THEN $6
                ELSE ROUND((avg_latency_ms * (checks_ok + checks_degraded) + $6) / (checks_ok + checks_degraded + 1), 2)
            END,
            max_latency_ms = CASE
                WHEN $6 IS NULL THEN max_latency_ms
                WHEN max_latency_ms IS NULL THEN $6
                WHEN $6 > max_latency_ms THEN $6
                ELSE max_latency_ms
            END
        "#,
    )
    .bind(&dev.id)
    .bind(&today)
    .bind(ok_inc)
    .bind(deg_inc)
    .bind(off_inc)
    .bind(outcome.latency_ms)
    .execute(&state.pool)
    .await;

    // 3. Actualizar tabla devices
    let _ = sqlx::query(
        r#"
        UPDATE devices
        SET status = $1,
            consecutive_failures = $2,
            flapping_count = $3,
            last_state_change_at = $4,
            last_checked_at = $5,
            last_seen_at = CASE WHEN $6 THEN $7 ELSE last_seen_at END,
            last_latency_ms = $8,
            last_jitter_ms = $9,
            last_packet_loss_pct = $10,
            last_method_used = $11,
            updated_at = $12
        WHERE id = $13 AND status != 'maintenance'
        "#,
    )
    .bind(&new_status)
    .bind(new_failures)
    .bind(new_flapping)
    .bind(&new_state_change_at)
    .bind(&now_str)
    .bind(outcome.reachable)
    .bind(&now_str)
    .bind(outcome.latency_ms)
    .bind(outcome.jitter_ms)
    .bind(outcome.packet_loss_pct)
    .bind(&outcome.method_used)
    .bind(&now_str)
    .bind(&dev.id)
    .execute(&state.pool)
    .await;

    // 4. Ciclo de vida de incidentes (Caída, Inalcanzable correlacionado, Degradado y Recuperación)
    if new_status == "unreachable" {
        // Suprimir tormenta de alertas y anotar impacto en el incidente raíz del padre
        if let Some((_, _, Some(root_inc_id))) = down_ancestor {
            let _ = sqlx::query(
                "UPDATE incidents SET suppressed_children_count = (SELECT COUNT(*) FROM devices WHERE parent_device_id = (SELECT device_id FROM incidents WHERE id = $1) AND status IN ('unreachable', 'offline')) WHERE id = $2",
            )
            .bind(&root_inc_id)
            .bind(&root_inc_id)
            .execute(&state.pool)
            .await;
        }
    } else if new_status == "offline" && new_failures >= dev.fail_threshold {
        let existing_open: Option<(String,)> = sqlx::query_as(
            "SELECT id FROM incidents WHERE device_id = $1 AND incident_type = 'device_down' AND status != 'resolved' LIMIT 1",
        )
        .bind(&dev.id)
        .fetch_optional(&state.pool)
        .await
        .unwrap_or(None);

        if existing_open.is_none() {
            let inc_id = Uuid::new_v4().to_string();
            let title = if is_flapping {
                format!(
                    "Equipo inestable (flapping) sin respuesta: {} ({})",
                    dev.display_name, dev.ip_address
                )
            } else {
                format!("Equipo sin respuesta: {} ({})", dev.display_name, dev.ip_address)
            };

            let _ = sqlx::query(
                r#"
                INSERT INTO incidents (id, device_id, incident_type, severity, status, title, details_json, escalation_level, last_notified_at, started_at)
                VALUES ($1, $2, 'device_down', $3, 'open', $4, $5, 1, $6, $7)
                "#,
            )
            .bind(&inc_id)
            .bind(&dev.id)
            .bind(&dev.criticality)
            .bind(&title)
            .bind(json!({
                "failures": new_failures,
                "flapping": is_flapping,
                "error": outcome.error_detail,
            }).to_string())
            .bind(&now_str)
            .bind(&now_str)
            .execute(&state.pool)
            .await;

            state.emit(RealtimeEvent::IncidentCreated {
                incident_id: inc_id.clone(),
                device_id: dev.id.clone(),
                device_name: dev.display_name.clone(),
                incident_type: "device_down".into(),
                severity: dev.criticality.clone(),
                title: title.clone(),
                started_at: now_str.clone(),
            });

            if !is_flapping {
                let mut vars: HashMap<&str, String> = HashMap::new();
                vars.insert("device", dev.display_name.clone());
                vars.insert("ip", dev.ip_address.clone());
                vars.insert("type", dev.device_type.clone());
                vars.insert("criticality", dev.criticality.clone());
                vars.insert("failures", new_failures.to_string());
                vars.insert(
                    "detail",
                    outcome
                        .error_detail
                        .clone()
                        .unwrap_or_else(|| "Sin respuesta".into()),
                );
                let (subject, body) =
                    render_alert_message(&state.pool, "device_down", None, &vars).await;
                dispatch_incident_notifications(
                    state,
                    Some(&inc_id),
                    "device_down",
                    Some(&dev.device_type),
                    dev.department.as_deref(),
                    &dev.criticality,
                    &subject,
                    &body,
                )
                .await;
            }
        }
    } else if new_status == "degraded" && !critical_service_failed {
        // Abrir incidente de degradación (latencia / pérdida de paquetes / puertos cerrados) si no existe
        let existing_deg: Option<(String,)> = sqlx::query_as(
            "SELECT id FROM incidents WHERE device_id = $1 AND incident_type = 'device_degraded' AND status != 'resolved' LIMIT 1",
        )
        .bind(&dev.id)
        .fetch_optional(&state.pool)
        .await
        .unwrap_or(None);

        if existing_deg.is_none() {
            let inc_id = Uuid::new_v4().to_string();
            let sev = if dev.criticality == "critical" {
                "high"
            } else {
                "warning"
            };
            let reason_txt = degrade_reason
                .as_deref()
                .unwrap_or("Rendimiento degradado en red");
            let title = format!(
                "Degradación en {} ({}): {}",
                dev.display_name, dev.ip_address, reason_txt
            );
            let _ = sqlx::query(
                r#"
                INSERT INTO incidents (id, device_id, incident_type, severity, status, title, details_json, escalation_level, last_notified_at, started_at)
                VALUES ($1, $2, 'device_degraded', $3, 'open', $4, $5, 1, $6, $7)
                "#,
            )
            .bind(&inc_id)
            .bind(&dev.id)
            .bind(sev)
            .bind(&title)
            .bind(json!({
                "latency_ms": outcome.latency_ms,
                "packet_loss_pct": outcome.packet_loss_pct,
                "failed_ports": outcome.failed_ports,
            }).to_string())
            .bind(&now_str)
            .bind(&now_str)
            .execute(&state.pool)
            .await;

            state.emit(RealtimeEvent::IncidentCreated {
                incident_id: inc_id.clone(),
                device_id: dev.id.clone(),
                device_name: dev.display_name.clone(),
                incident_type: "device_degraded".into(),
                severity: sev.into(),
                title: title.clone(),
                started_at: now_str.clone(),
            });

            let mut vars: HashMap<&str, String> = HashMap::new();
            vars.insert("device", dev.display_name.clone());
            vars.insert("ip", dev.ip_address.clone());
            vars.insert("type", dev.device_type.clone());
            vars.insert("criticality", sev.to_string());
            vars.insert("detail", reason_txt.to_string());
            vars.insert(
                "latency",
                format!("{:.1}", outcome.latency_ms.unwrap_or(0.0)),
            );
            vars.insert(
                "loss",
                format!("{:.0}", outcome.packet_loss_pct.unwrap_or(0.0)),
            );
            let (subject, body) =
                render_alert_message(&state.pool, "device_degraded", None, &vars).await;
            dispatch_incident_notifications(
                state,
                Some(&inc_id),
                "device_degraded",
                Some(&dev.device_type),
                dev.department.as_deref(),
                sev,
                &subject,
                &body,
            )
            .await;
        }
    }

    // Auto-resolución al recuperar conectividad / salud normal
    if outcome.reachable {
        let types_to_resolve: Vec<&str> = if new_status == "online" {
            vec!["device_down", "device_degraded"]
        } else {
            vec!["device_down"]
        };

        for inc_type in types_to_resolve {
            let open_incidents: Vec<(String, String)> = sqlx::query_as(
                "SELECT id, title FROM incidents WHERE device_id = $1 AND incident_type = $2 AND status != 'resolved'",
            )
            .bind(&dev.id)
            .bind(inc_type)
            .fetch_all(&state.pool)
            .await
            .unwrap_or_default();

            for (inc_id, _title) in open_incidents {
                let _ = sqlx::query(
                    "UPDATE incidents SET status = 'resolved', resolved_at = $1, resolution_note = COALESCE(resolution_note, 'Recuperación automática detectada por MON-RED') WHERE id = $2",
                )
                .bind(&now_str)
                .bind(&inc_id)
                .execute(&state.pool)
                .await;

                state.emit(RealtimeEvent::IncidentUpdated {
                    incident_id: inc_id.clone(),
                    device_id: dev.id.clone(),
                    status: "resolved".into(),
                });

                let mut vars: HashMap<&str, String> = HashMap::new();
                vars.insert("device", dev.display_name.clone());
                vars.insert("ip", dev.ip_address.clone());
                vars.insert("type", dev.device_type.clone());
                vars.insert("criticality", dev.criticality.clone());
                vars.insert("method", outcome.method_used.clone());
                vars.insert(
                    "latency",
                    format!("{:.1}", outcome.latency_ms.unwrap_or(0.0)),
                );
                vars.insert(
                    "loss",
                    format!("{:.0}", outcome.packet_loss_pct.unwrap_or(0.0)),
                );
                let (subject, body) =
                    render_alert_message(&state.pool, "recovery", None, &vars).await;
                dispatch_incident_notifications(
                    state,
                    Some(&inc_id),
                    "recovery",
                    Some(&dev.device_type),
                    dev.department.as_deref(),
                    &dev.criticality,
                    &subject,
                    &body,
                )
                .await;
            }
        }
    }

    // 5. Emitir evento SSE al frontend
    state.emit(RealtimeEvent::DeviceCheck {
        device_id: dev.id,
        status: new_status,
        latency_ms: outcome.latency_ms,
        packet_loss_pct: outcome.packet_loss_pct,
        jitter_ms: outcome.jitter_ms,
        method_used: outcome.method_used,
        checked_at: now_str,
    });
}

/// Verifica todos los `device_services` configurados para un equipo (TCP, HTTP, HTTPS, TLS, DNS).
/// Retorna `true` si al menos un servicio crítico está caído o degradado.
async fn run_device_services_checks(state: &AppState, dev: &DeviceMonitorRow) -> bool {
    let services = sqlx::query_as::<_, DeviceServiceCheckRow>(
        r#"
        SELECT id, name, service_type, target, expected_status, expected_keyword,
               ssl_warn_days, is_critical
        FROM device_services
        WHERE device_id = $1 AND is_enabled = 1
        "#,
    )
    .bind(&dev.id)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    if services.is_empty() {
        return false;
    }

    let now_str = Utc::now().to_rfc3339();
    let mut any_crit_failed = false;

    for svc in services {
        let res = probe_service(
            &dev.ip_address,
            &svc.service_type,
            &svc.target,
            svc.expected_status,
            svc.expected_keyword.as_deref(),
            svc.ssl_warn_days,
            state.config.monitoring.probe_timeout_ms,
        )
        .await;

        let _ = sqlx::query(
            r#"
            UPDATE device_services
            SET status = $1, last_latency_ms = $2, last_error = $3,
                ssl_days_remaining = COALESCE($4, ssl_days_remaining),
                ssl_expires_at = COALESCE($5, ssl_expires_at),
                ssl_subject = COALESCE($6, ssl_subject),
                last_checked_at = $7, updated_at = $8
            WHERE id = $9
            "#,
        )
        .bind(&res.status)
        .bind(res.latency_ms)
        .bind(&res.error_detail)
        .bind(res.ssl_days_remaining)
        .bind(&res.ssl_expires_at)
        .bind(&res.ssl_subject)
        .bind(&now_str)
        .bind(&now_str)
        .bind(&svc.id)
        .execute(&state.pool)
        .await;

        let inc_type = if res.ssl_days_remaining.map(|d| d <= svc.ssl_warn_days).unwrap_or(false)
            && res.status == "degraded"
        {
            "ssl_expiring"
        } else {
            "service_down"
        };

        let title_prefix = format!("Servicio '{}' en {}", svc.name, dev.display_name);

        if res.status == "offline" || res.status == "degraded" {
            if svc.is_critical != 0 {
                any_crit_failed = true;
            }
            let existing: Option<(String,)> = sqlx::query_as(
                "SELECT id FROM incidents WHERE device_id = $1 AND incident_type = $2 AND title LIKE $3 AND status != 'resolved' LIMIT 1",
            )
            .bind(&dev.id)
            .bind(inc_type)
            .bind(format!("{}%", title_prefix))
            .fetch_optional(&state.pool)
            .await
            .unwrap_or(None);

            if existing.is_none() {
                let inc_id = Uuid::new_v4().to_string();
                let sev = if res.status == "offline" && svc.is_critical != 0 {
                    dev.criticality.as_str()
                } else {
                    "warning"
                };
                let full_title = format!(
                    "{}: {}",
                    title_prefix,
                    res.error_detail.as_deref().unwrap_or("Fallo detectado")
                );
                let _ = sqlx::query(
                    r#"
                    INSERT INTO incidents (id, device_id, incident_type, severity, status, title, details_json, escalation_level, last_notified_at, started_at)
                    VALUES ($1, $2, $3, $4, 'open', $5, $6, 1, $7, $8)
                    "#,
                )
                .bind(&inc_id)
                .bind(&dev.id)
                .bind(inc_type)
                .bind(sev)
                .bind(&full_title)
                .bind(json!({
                    "service_id": svc.id,
                    "service_name": svc.name,
                    "service_type": svc.service_type,
                    "target": svc.target,
                    "error": res.error_detail,
                    "ssl_days_remaining": res.ssl_days_remaining,
                }).to_string())
                .bind(&now_str)
                .bind(&now_str)
                .execute(&state.pool)
                .await;

                state.emit(RealtimeEvent::IncidentCreated {
                    incident_id: inc_id.clone(),
                    device_id: dev.id.clone(),
                    device_name: dev.display_name.clone(),
                    incident_type: inc_type.into(),
                    severity: sev.into(),
                    title: full_title.clone(),
                    started_at: now_str.clone(),
                });

                let mut vars: HashMap<&str, String> = HashMap::new();
                vars.insert("device", dev.display_name.clone());
                vars.insert("ip", dev.ip_address.clone());
                vars.insert("service", svc.name.clone());
                vars.insert("svc_type", svc.service_type.to_uppercase());
                vars.insert("target", svc.target.clone());
                vars.insert(
                    "detail",
                    res.error_detail
                        .clone()
                        .unwrap_or_else(|| "Sin respuesta".into()),
                );
                vars.insert(
                    "days",
                    res.ssl_days_remaining
                        .map(|d| d.to_string())
                        .unwrap_or_else(|| "n/d".into()),
                );
                let (subject, body) =
                    render_alert_message(&state.pool, inc_type, None, &vars).await;
                dispatch_incident_notifications(
                    state,
                    Some(&inc_id),
                    inc_type,
                    Some(&dev.device_type),
                    dev.department.as_deref(),
                    sev,
                    &subject,
                    &body,
                )
                .await;
            }
        } else {
            // Auto-resolver incidentes previos de este servicio
            let open_svc: Vec<(String,)> = sqlx::query_as(
                "SELECT id FROM incidents WHERE device_id = $1 AND incident_type IN ('service_down', 'ssl_expiring') AND title LIKE $2 AND status != 'resolved'",
            )
            .bind(&dev.id)
            .bind(format!("{}%", title_prefix))
            .fetch_all(&state.pool)
            .await
            .unwrap_or_default();

            for (inc_id,) in open_svc {
                let _ = sqlx::query(
                    "UPDATE incidents SET status = 'resolved', resolved_at = $1, resolution_note = COALESCE(resolution_note, 'Servicio recuperado automáticamente') WHERE id = $2",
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

    any_crit_failed
}

async fn check_stale_agents(state: &AppState) {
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
    let cutoff = (Utc::now() - ChronoDuration::minutes(stale_minutes)).to_rfc3339();
    let now_str = Utc::now().to_rfc3339();

    #[derive(sqlx::FromRow)]
    struct StaleDev {
        id: String,
        display_name: String,
        ip_address: String,
        criticality: String,
        agent_last_seen_at: Option<String>,
    }

    let stale = sqlx::query_as::<_, StaleDev>(
        r#"
        SELECT id, display_name, ip_address, criticality, agent_last_seen_at
        FROM devices
        WHERE is_enabled = 1
          AND agent_token_hash IS NOT NULL
          AND status != 'maintenance'
          AND (agent_last_seen_at IS NULL OR agent_last_seen_at < $1)
        "#,
    )
    .bind(&cutoff)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    for dev in stale {
        let existing: Option<String> = sqlx::query_scalar(
            "SELECT id FROM incidents WHERE device_id = $1 AND incident_type = 'agent_stale' AND status != 'resolved' LIMIT 1",
        )
        .bind(&dev.id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();
        if existing.is_some() {
            continue;
        }
        let inc_id = Uuid::new_v4().to_string();
        let title = format!(
            "Agente sin reportar: {} ({})",
            dev.display_name, dev.ip_address
        );
        let _ = sqlx::query(
            r#"
            INSERT INTO incidents (id, device_id, incident_type, severity, status, title, details_json, escalation_level, last_notified_at, started_at)
            VALUES ($1, $2, 'agent_stale', $3, 'open', $4, $5, 1, $6, $7)
            "#,
        )
        .bind(&inc_id)
        .bind(&dev.id)
        .bind(&dev.criticality)
        .bind(&title)
        .bind(
            json!({
                "agent_last_seen_at": dev.agent_last_seen_at,
                "stale_minutes": stale_minutes,
            })
            .to_string(),
        )
        .bind(&now_str)
        .bind(&now_str)
        .execute(&state.pool)
        .await;

        state.emit(RealtimeEvent::IncidentCreated {
            incident_id: inc_id.clone(),
            device_id: dev.id.clone(),
            device_name: dev.display_name.clone(),
            incident_type: "agent_stale".into(),
            severity: dev.criticality.clone(),
            title: title.clone(),
            started_at: now_str.clone(),
        });
        let mut vars: HashMap<&str, String> = HashMap::new();
        vars.insert("device", dev.display_name.clone());
        vars.insert("ip", dev.ip_address.clone());
        vars.insert("minutes", stale_minutes.to_string());
        vars.insert("criticality", dev.criticality.clone());
        let (subject, body) =
            render_alert_message(&state.pool, "agent_stale", None, &vars).await;
        dispatch_incident_notifications(
            state,
            Some(&inc_id),
            "agent_stale",
            None,
            None,
            &dev.criticality,
            &subject,
            &body,
        )
        .await;
    }

    // Auto-resolver si el agente volvió
    let recovered: Vec<(String, String)> = sqlx::query_as(
        r#"
        SELECT i.id, i.device_id
        FROM incidents i
        JOIN devices d ON d.id = i.device_id
        WHERE i.incident_type = 'agent_stale' AND i.status != 'resolved'
          AND d.agent_last_seen_at IS NOT NULL AND d.agent_last_seen_at >= $1
        "#,
    )
    .bind(&cutoff)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    for (inc_id, device_id) in recovered {
        let _ = sqlx::query(
            "UPDATE incidents SET status = 'resolved', resolved_at = $1, resolution_note = COALESCE(resolution_note, 'Agente volvió a reportar') WHERE id = $2",
        )
        .bind(&now_str)
        .bind(&inc_id)
        .execute(&state.pool)
        .await;
        state.emit(RealtimeEvent::IncidentUpdated {
            incident_id: inc_id,
            device_id,
            status: "resolved".into(),
        });
    }
}
