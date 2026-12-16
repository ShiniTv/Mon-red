use crate::alerts::{dispatch_incident_notifications, render_alert_message};
use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::monitor::{probe_icmp, probe_tcp_ports};
use crate::state::{AppState, RealtimeEvent};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{DateTime, Utc};
use ipnet::Ipv4Net;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::sync::Semaphore;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
pub struct ScanRequest {
    pub cidr: String,
    pub ports: Option<Vec<u16>>,
    pub audit_changes: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredHost {
    pub ip_address: String,
    pub hostname: Option<String>,
    pub mac_address: Option<String>,
    pub vendor: Option<String>,
    pub latency_ms: Option<f64>,
    pub open_ports: Vec<u16>,
    pub banner: Option<String>,
    pub guessed_type: String,
    pub already_registered: bool,
    pub registered_device_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ScanResponse {
    pub cidr: String,
    pub scanned_hosts: usize,
    pub active_hosts: Vec<DiscoveredHost>,
    pub rogue_count: usize,
    pub changes_detected: usize,
    pub duration_ms: u128,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ScanScheduleRow {
    pub id: String,
    pub name: String,
    pub cidr: String,
    pub ports_json: String,
    pub interval_min: i64,
    pub alert_on_rogue: i64,
    pub alert_on_mac_change: i64,
    pub alert_on_port_drift: i64,
    pub is_enabled: i64,
    pub last_run_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ScanSnapshotRow {
    pub id: String,
    pub cidr: String,
    pub scanned_hosts: i64,
    pub active_hosts_count: i64,
    pub rogue_count: i64,
    pub changes_count: i64,
    pub duration_ms: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct NetworkFindingRow {
    pub id: String,
    pub finding_type: String,
    pub severity: String,
    pub ip_address: String,
    pub mac_address: Option<String>,
    pub hostname: Option<String>,
    pub device_id: Option<String>,
    pub summary: String,
    pub details_json: Option<String>,
    pub status: String,
    pub detected_at: String,
    pub resolved_at: Option<String>,
}

/// Expande un destino de escaneo: IP única, CIDR (máx. /22 ≈ 1022 hosts) o rango
/// `IP_INICIO-IP_FIN`. Tope duro: **1024** direcciones por destino (protege LAN/CPU).
pub fn expand_scan_target(spec: &str) -> AppResult<Vec<String>> {
    const MAX_HOSTS: u32 = 1024;
    let trimmed = spec.trim();

    if let Some((start_s, end_s)) = trimmed.split_once('-') {
        let start_ip: std::net::Ipv4Addr = start_s.trim().parse().map_err(|_| {
            AppError::BadRequest(
                "IP inicial inválida en rango (ejemplo: 10.10.1.0-10.10.4.255)".into(),
            )
        })?;
        let end_ip: std::net::Ipv4Addr = end_s.trim().parse().map_err(|_| {
            AppError::BadRequest(
                "IP final inválida en rango (ejemplo: 10.10.1.0-10.10.4.255)".into(),
            )
        })?;
        let s = u32::from(start_ip);
        let e = u32::from(end_ip);
        if e < s {
            return Err(AppError::BadRequest(
                "La IP final debe ser mayor o igual a la IP inicial".into(),
            ));
        }
        let count = e - s + 1;
        if count > MAX_HOSTS {
            return Err(AppError::BadRequest(format!(
                "El rango supera el máximo de {} IPs por destino (medida anti-saturación). Parte la LAN en varios rangos ≤{} (ej. 10.10.1.0-10.10.4.255, luego 10.10.5.0-10.10.8.255).",
                MAX_HOSTS, MAX_HOSTS
            )));
        }
        return Ok((s..=e).map(|n| std::net::Ipv4Addr::from(n).to_string()).collect());
    }

    // IP única (sin máscara ni rango), p. ej. `192.168.1.50`
    if !trimmed.contains('/') {
        if let Ok(ip) = trimmed.parse::<std::net::Ipv4Addr>() {
            return Ok(vec![ip.to_string()]);
        }
    }

    let net: Ipv4Net = trimmed.parse().map_err(|_| {
        AppError::BadRequest(
            "Destino inválido (ejemplos: 192.168.1.50, 192.168.1.0/24, 10.10.0.0/22 o 10.10.1.0-10.10.4.255)".into(),
        )
    })?;

    // /22 ≈ 1022 hosts; prefijos más anchos (/21…) exceden el tope de 1024.
    if net.prefix_len() < 22 {
        return Err(AppError::BadRequest(
            "CIDR máximo por destino: /22 (~1022 hosts). Para redes más grandes agrega varios /22 o rangos ≤1024 IPs.".into(),
        ));
    }

    let hosts: Vec<String> = net.hosts().map(|ip| ip.to_string()).collect();
    if hosts.len() as u32 > MAX_HOSTS {
        return Err(AppError::BadRequest(format!(
            "El destino supera el máximo de {} IPs por escaneo",
            MAX_HOSTS
        )));
    }
    Ok(hosts)
}

pub async fn run_subnet_scan(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<ScanRequest>,
) -> AppResult<Json<ScanResponse>> {
    actor.require_permission("scanner.operate")?;

    let ports = payload
        .ports
        .unwrap_or_else(|| vec![22, 80, 443, 445, 554, 1433, 3306, 3389, 5432, 8080, 8291, 9100]);

    let resp = execute_scan(
        &state,
        payload.cidr.trim(),
        &ports,
        payload.audit_changes.unwrap_or(true),
        true,
        true,
    )
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "scanner.run",
        "network",
        Some(payload.cidr.trim()),
        &format!(
            "Escaneó subred {} ({} activos, {} no registrados, {} cambios en {} ms)",
            resp.cidr, resp.active_hosts.len(), resp.rogue_count, resp.changes_detected, resp.duration_ms
        ),
        Some(json!({
            "cidr": resp.cidr,
            "active": resp.active_hosts.len(),
            "rogue": resp.rogue_count,
            "changes": resp.changes_detected
        })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(resp))
}

pub async fn execute_scan(
    state: &AppState,
    cidr: &str,
    ports: &[u16],
    alert_on_rogue: bool,
    alert_on_mac_change: bool,
    alert_on_port_drift: bool,
) -> AppResult<ScanResponse> {
    let hosts = expand_scan_target(cidr)?;
    let total_hosts = hosts.len();
    let started = std::time::Instant::now();
    let sem = Arc::new(Semaphore::new(state.config.scanner.max_concurrent_hosts));

    let mut handles = Vec::with_capacity(total_hosts);
    for ip in hosts {
        let sem = sem.clone();
        let ports = ports.to_vec();
        handles.push(tokio::spawn(async move {
            let Ok(_permit) = sem.acquire().await else {
                return None;
            };
            let icmp = probe_icmp(&ip, 650).await;
            let mut open_ports = Vec::new();
            let mut best_latency = icmp.latency_ms;

            let check_ports = if icmp.reachable {
                ports
            } else {
                vec![3389, 445, 22, 80, 443, 8291, 9100]
            };

            for p in check_ports {
                let res = probe_tcp_ports(&ip, &[p], 400).await;
                if res.reachable {
                    open_ports.push(p);
                    if best_latency.is_none() {
                        best_latency = res.latency_ms;
                    }
                }
            }

            if icmp.reachable || !open_ports.is_empty() {
                let banner = grab_light_banner(&ip, &open_ports).await;
                Some((ip, best_latency, open_ports, banner))
            } else {
                None
            }
        }));
    }

    let mut alive = Vec::new();
    for h in handles {
        if let Ok(Some(item)) = h.await {
            alive.push(item);
        }
    }

    let arp_map = read_arp_table().await;

    #[derive(sqlx::FromRow)]
    struct RegDev {
        id: String,
        display_name: String,
        ip_address: String,
        mac_address: Option<String>,
        tcp_ports_json: String,
        expected_ports_json: Option<String>,
    }

    let existing_rows = sqlx::query_as::<_, RegDev>(
        "SELECT id, display_name, ip_address, mac_address, tcp_ports_json, expected_ports_json FROM devices",
    )
    .fetch_all(&state.pool)
    .await?;
    let existing_map: HashMap<String, RegDev> = existing_rows
        .into_iter()
        .map(|r| (r.ip_address.clone(), r))
        .collect();

    let mut active_hosts = Vec::with_capacity(alive.len());
    let mut rogue_count = 0usize;
    let mut changes_detected = 0usize;

    for (ip, latency_ms, open_ports, banner) in alive {
        let mac = arp_map.get(&ip).cloned();
        let vendor = mac.as_deref().and_then(lookup_oui_vendor);
        let hostname = reverse_lookup_hostname(&ip).await;
        let guessed_type = guess_device_type(&open_ports, vendor.as_deref(), banner.as_deref());
        let reg = existing_map.get(&ip);

        if let Some(dev) = reg {
            // 1. Auditoría de cambio de MAC (posible ARP spoofing o cambio físico sin documentar)
            if alert_on_mac_change {
                if let (Some(known_mac), Some(seen_mac)) = (dev.mac_address.as_deref(), mac.as_deref()) {
                    let k_norm = known_mac.replace('-', ":").to_uppercase();
                    if !k_norm.is_empty() && k_norm != seen_mac {
                        changes_detected += 1;
                        record_finding(
                            state,
                            "mac_change",
                            "high",
                            &ip,
                            Some(seen_mac),
                            hostname.as_deref(),
                            Some(&dev.id),
                            &format!(
                                "Cambio de MAC en '{}' ({}): registrada {} vs detectada {}",
                                dev.display_name, ip, k_norm, seen_mac
                            ),
                            json!({ "expected_mac": k_norm, "detected_mac": seen_mac }),
                        )
                        .await;
                    }
                }
            }

            // 2. Auditoría de deriva de puertos (Port Drift)
            if alert_on_port_drift && !open_ports.is_empty() {
                let baseline_str = dev
                    .expected_ports_json
                    .as_deref()
                    .unwrap_or(&dev.tcp_ports_json);
                let baseline: HashSet<u16> = serde_json::from_str::<Vec<u16>>(baseline_str)
                    .unwrap_or_default()
                    .into_iter()
                    .collect();
                if !baseline.is_empty() {
                    let unexpected: Vec<u16> = open_ports
                        .iter()
                        .copied()
                        .filter(|p| !baseline.contains(p))
                        .collect();
                    if !unexpected.is_empty() {
                        changes_detected += 1;
                        record_finding(
                            state,
                            "port_drift",
                            "warning",
                            &ip,
                            mac.as_deref(),
                            hostname.as_deref(),
                            Some(&dev.id),
                            &format!(
                                "Puertos no autorizados/nuevos abiertos en '{}' ({}): {:?}",
                                dev.display_name, ip, unexpected
                            ),
                            json!({ "unexpected_ports": unexpected, "open_ports": open_ports }),
                        )
                        .await;
                    }
                }
            }
        } else {
            rogue_count += 1;
            if alert_on_rogue {
                record_finding(
                    state,
                    "rogue_host",
                    "warning",
                    &ip,
                    mac.as_deref(),
                    hostname.as_deref(),
                    None,
                    &format!(
                        "Equipo no registrado detectado en {}: {} ({}) puertos {:?}",
                        cidr,
                        ip,
                        vendor.as_deref().unwrap_or("Fabricante desconocido"),
                        open_ports
                    ),
                    json!({
                        "cidr": cidr,
                        "vendor": vendor,
                        "open_ports": open_ports,
                        "banner": banner
                    }),
                )
                .await;
            }
        }

        active_hosts.push(DiscoveredHost {
            ip_address: ip,
            hostname,
            mac_address: mac,
            vendor,
            latency_ms,
            open_ports,
            banner,
            guessed_type,
            already_registered: reg.is_some(),
            registered_device_id: reg.map(|r| r.id.clone()),
        });
    }

    active_hosts.sort_by_key(|h| {
        h.ip_address
            .parse::<std::net::Ipv4Addr>()
            .map(u32::from)
            .unwrap_or(0)
    });

    let duration_ms = started.elapsed().as_millis();

    // Guardar instantánea histórica
    let snap_id = Uuid::new_v4().to_string();
    let _ = sqlx::query(
        r#"
        INSERT INTO scan_snapshots (id, cidr, scanned_hosts, active_hosts_count, rogue_count, changes_count, duration_ms, hosts_json, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        "#,
    )
    .bind(&snap_id)
    .bind(cidr)
    .bind(total_hosts as i64)
    .bind(active_hosts.len() as i64)
    .bind(rogue_count as i64)
    .bind(changes_detected as i64)
    .bind(duration_ms as i64)
    .bind(serde_json::to_string(&active_hosts).unwrap_or_else(|_| "[]".into()))
    .bind(Utc::now().to_rfc3339())
    .execute(&state.pool)
    .await;

    Ok(ScanResponse {
        cidr: cidr.to_string(),
        scanned_hosts: total_hosts,
        active_hosts,
        rogue_count,
        changes_detected,
        duration_ms,
    })
}

#[allow(clippy::too_many_arguments)]
async fn record_finding(
    state: &AppState,
    finding_type: &str,
    severity: &str,
    ip: &str,
    mac: Option<&str>,
    hostname: Option<&str>,
    device_id: Option<&str>,
    summary: &str,
    details: Value,
) {
    // Evitar duplicados si ya hay un hallazgo abierto igual para esa IP y tipo
    let existing: Option<(String,)> = sqlx::query_as(
        "SELECT id FROM network_findings WHERE finding_type = $1 AND ip_address = $2 AND status IN ('open', 'acknowledged', 'ignored') LIMIT 1",
    )
    .bind(finding_type)
    .bind(ip)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    if existing.is_some() {
        return;
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let _ = sqlx::query(
        r#"
        INSERT INTO network_findings (id, finding_type, severity, ip_address, mac_address, hostname, device_id, summary, details_json, status, detected_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10)
        "#,
    )
    .bind(&id)
    .bind(finding_type)
    .bind(severity)
    .bind(ip)
    .bind(mac)
    .bind(hostname)
    .bind(device_id)
    .bind(summary)
    .bind(details.to_string())
    .bind(&now)
    .execute(&state.pool)
    .await;

    state.emit(RealtimeEvent::FindingCreated {
        finding_id: id.clone(),
        finding_type: finding_type.to_string(),
        severity: severity.to_string(),
        ip_address: ip.to_string(),
        summary: summary.to_string(),
    });

    let mut vars: HashMap<&str, String> = HashMap::new();
    vars.insert("ip", ip.to_string());
    vars.insert("mac", mac.unwrap_or("").to_string());
    vars.insert("device", hostname.unwrap_or("").to_string());
    vars.insert("detail", summary.to_string());
    vars.insert("finding", finding_type.to_string());
    let (subject, body) =
        render_alert_message(&state.pool, finding_type, None, &vars).await;
    dispatch_incident_notifications(
        state,
        Some(&id),
        finding_type,
        None,
        None,
        severity,
        &subject,
        &body,
    )
    .await;
}

/// Worker programado que ejecuta los `scan_schedules` automáticamente.
pub fn spawn_scheduled_scanner(state: AppState) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        loop {
            tick.tick().await;
            let schedules = sqlx::query_as::<_, ScanScheduleRow>(
                "SELECT id, name, cidr, ports_json, interval_min, alert_on_rogue, alert_on_mac_change, alert_on_port_drift, is_enabled, last_run_at, created_at FROM scan_schedules WHERE is_enabled = 1",
            )
            .fetch_all(&state.pool)
            .await
            .unwrap_or_default();

            let now = Utc::now();
            for sched in schedules {
                let due = match sched.last_run_at.as_deref() {
                    Some(ts) => DateTime::parse_from_rfc3339(ts)
                        .map(|dt| (now - dt.with_timezone(&Utc)).num_minutes() >= sched.interval_min.max(5))
                        .unwrap_or(true),
                    None => true,
                };
                if !due {
                    continue;
                }
                let _ = sqlx::query("UPDATE scan_schedules SET last_run_at = $1 WHERE id = $2")
                    .bind(now.to_rfc3339())
                    .bind(&sched.id)
                    .execute(&state.pool)
                    .await;

                let ports: Vec<u16> = serde_json::from_str(&sched.ports_json)
                    .unwrap_or_else(|_| vec![22, 80, 443, 445, 3389, 8291, 9100]);
                let st = state.clone();
                tokio::spawn(async move {
                    if let Err(e) = execute_scan(
                        &st,
                        &sched.cidr,
                        &ports,
                        sched.alert_on_rogue != 0,
                        sched.alert_on_mac_change != 0,
                        sched.alert_on_port_drift != 0,
                    )
                    .await
                    {
                        tracing::warn!("Error en escaneo programado '{}': {:?}", sched.name, e);
                    }
                });
            }
        }
    });
}

// --- Endpoints CRUD para escaneos programados, historial y hallazgos ---

#[derive(Debug, Deserialize)]
pub struct CreateScheduleRequest {
    pub name: String,
    pub cidr: String,
    pub interval_min: Option<i64>,
    pub alert_on_rogue: Option<bool>,
    pub alert_on_mac_change: Option<bool>,
    pub alert_on_port_drift: Option<bool>,
}

pub async fn list_scan_schedules(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<ScanScheduleRow>>> {
    user.require_permission("scanner.view")?;
    let rows = sqlx::query_as::<_, ScanScheduleRow>(
        "SELECT id, name, cidr, ports_json, interval_min, alert_on_rogue, alert_on_mac_change, alert_on_port_drift, is_enabled, last_run_at, created_at FROM scan_schedules ORDER BY created_at DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

pub async fn create_scan_schedule(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateScheduleRequest>,
) -> AppResult<Json<ScanScheduleRow>> {
    actor.require_permission("scanner.operate")?;
    let _ = expand_scan_target(payload.cidr.trim())?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO scan_schedules (id, name, cidr, interval_min, alert_on_rogue, alert_on_mac_change, alert_on_port_drift, is_enabled, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8)
        "#,
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(payload.cidr.trim())
    .bind(payload.interval_min.unwrap_or(30).clamp(5, 1440))
    .bind(if payload.alert_on_rogue.unwrap_or(true) { 1 } else { 0 })
    .bind(if payload.alert_on_mac_change.unwrap_or(true) { 1 } else { 0 })
    .bind(if payload.alert_on_port_drift.unwrap_or(true) { 1 } else { 0 })
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "scanner.schedule_create",
        "network",
        Some(payload.cidr.trim()),
        &format!("Programó auditoría periódica '{}' en {}", payload.name.trim(), payload.cidr.trim()),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, ScanScheduleRow>(
        "SELECT id, name, cidr, ports_json, interval_min, alert_on_rogue, alert_on_mac_change, alert_on_port_drift, is_enabled, last_run_at, created_at FROM scan_schedules WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

pub async fn delete_scan_schedule(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("scanner.operate")?;
    sqlx::query("DELETE FROM scan_schedules WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn list_scan_snapshots(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<ScanSnapshotRow>>> {
    user.require_permission("scanner.view")?;
    let rows = sqlx::query_as::<_, ScanSnapshotRow>(
        "SELECT id, cidr, scanned_hosts, active_hosts_count, rogue_count, changes_count, duration_ms, created_at FROM scan_snapshots ORDER BY created_at DESC LIMIT 30",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct SnapshotDiffQuery {
    pub other_id: String,
}

#[derive(Debug, Serialize)]
pub struct SnapshotDiffHostChange {
    pub ip_address: String,
    pub field: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SnapshotDiff {
    pub snapshot_id: String,
    pub other_id: String,
    pub added_ips: Vec<String>,
    pub removed_ips: Vec<String>,
    pub changed: Vec<SnapshotDiffHostChange>,
}

fn hosts_map_from_json(raw: &str) -> HashMap<String, Value> {
    let arr: Vec<Value> = serde_json::from_str(raw).unwrap_or_default();
    let mut map = HashMap::new();
    for item in arr {
        if let Some(ip) = item.get("ip_address").and_then(|v| v.as_str()) {
            map.insert(ip.to_string(), item);
        }
    }
    map
}

fn ports_label(v: &Value) -> String {
    v.get("open_ports")
        .and_then(|p| p.as_array())
        .map(|arr| {
            let mut ports: Vec<String> = arr
                .iter()
                .filter_map(|x| x.as_u64().map(|n| n.to_string()))
                .collect();
            ports.sort();
            ports.join(",")
        })
        .unwrap_or_default()
}

pub async fn diff_scan_snapshots(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Query(q): Query<SnapshotDiffQuery>,
) -> AppResult<Json<SnapshotDiff>> {
    user.require_permission("scanner.view")?;
    let other_id = q.other_id.trim().to_string();
    if other_id.is_empty() {
        return Err(AppError::BadRequest("Falta other_id".into()));
    }

    let left_json: Option<String> =
        sqlx::query_scalar("SELECT hosts_json FROM scan_snapshots WHERE id = $1")
            .bind(&id)
            .fetch_optional(&state.pool)
            .await?;
    let right_json: Option<String> =
        sqlx::query_scalar("SELECT hosts_json FROM scan_snapshots WHERE id = $1")
            .bind(&other_id)
            .fetch_optional(&state.pool)
            .await?;

    let left_json = left_json.ok_or_else(|| AppError::NotFound("Snapshot A no encontrado".into()))?;
    let right_json =
        right_json.ok_or_else(|| AppError::NotFound("Snapshot B no encontrado".into()))?;

    let left = hosts_map_from_json(&left_json);
    let right = hosts_map_from_json(&right_json);

    let mut added_ips = Vec::new();
    let mut removed_ips = Vec::new();
    let mut changed = Vec::new();

    for ip in right.keys() {
        if !left.contains_key(ip) {
            added_ips.push(ip.clone());
        }
    }
    for ip in left.keys() {
        if !right.contains_key(ip) {
            removed_ips.push(ip.clone());
        }
    }
    for (ip, a) in &left {
        if let Some(b) = right.get(ip) {
            let mac_a = a.get("mac_address").and_then(|v| v.as_str()).unwrap_or("");
            let mac_b = b.get("mac_address").and_then(|v| v.as_str()).unwrap_or("");
            if mac_a != mac_b {
                changed.push(SnapshotDiffHostChange {
                    ip_address: ip.clone(),
                    field: "mac_address".into(),
                    before: Some(mac_a.to_string()),
                    after: Some(mac_b.to_string()),
                });
            }
            let ports_a = ports_label(a);
            let ports_b = ports_label(b);
            if ports_a != ports_b {
                changed.push(SnapshotDiffHostChange {
                    ip_address: ip.clone(),
                    field: "open_ports".into(),
                    before: Some(ports_a),
                    after: Some(ports_b),
                });
            }
            let host_a = a.get("hostname").and_then(|v| v.as_str()).unwrap_or("");
            let host_b = b.get("hostname").and_then(|v| v.as_str()).unwrap_or("");
            if host_a != host_b {
                changed.push(SnapshotDiffHostChange {
                    ip_address: ip.clone(),
                    field: "hostname".into(),
                    before: Some(host_a.to_string()),
                    after: Some(host_b.to_string()),
                });
            }
        }
    }

    added_ips.sort();
    removed_ips.sort();
    changed.sort_by(|a, b| a.ip_address.cmp(&b.ip_address).then(a.field.cmp(&b.field)));

    Ok(Json(SnapshotDiff {
        snapshot_id: id,
        other_id,
        added_ips,
        removed_ips,
        changed,
    }))
}

#[derive(Debug, Deserialize)]
pub struct FindingsQuery {
    pub status: Option<String>,
}

pub async fn list_network_findings(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<FindingsQuery>,
) -> AppResult<Json<Vec<NetworkFindingRow>>> {
    user.require_permission("scanner.view")?;
    let rows = sqlx::query_as::<_, NetworkFindingRow>(
        r#"
        SELECT id, finding_type, severity, ip_address, mac_address, hostname, device_id,
               summary, details_json, status, detected_at, resolved_at
        FROM network_findings
        WHERE ($1 IS NULL OR status = $1)
        ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
                 detected_at DESC
        LIMIT 150
        "#,
    )
    .bind(q.status.as_deref())
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct UpdateFindingRequest {
    pub status: String, // "acknowledged" | "resolved" | "ignored"
}

pub async fn update_network_finding(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpdateFindingRequest>,
) -> AppResult<Json<Value>> {
    actor.require_permission("scanner.operate")?;
    if !matches!(
        payload.status.as_str(),
        "open" | "acknowledged" | "resolved" | "ignored"
    ) {
        return Err(AppError::BadRequest("Estado inválido".into()));
    }
    let resolved_at = if matches!(payload.status.as_str(), "resolved" | "ignored") {
        Some(Utc::now().to_rfc3339())
    } else {
        None
    };

    sqlx::query("UPDATE network_findings SET status = $1, resolved_at = COALESCE($2, resolved_at) WHERE id = $3")
        .bind(&payload.status)
        .bind(&resolved_at)
        .bind(&id)
        .execute(&state.pool)
        .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "finding.update",
        "network_finding",
        Some(&id),
        &format!("Marcó hallazgo de red como '{}'", payload.status),
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(json!({ "ok": true })))
}

async fn grab_light_banner(ip: &str, open_ports: &[u16]) -> Option<String> {
    if open_ports.contains(&22) {
        if let Ok(Ok(mut stream)) =
            tokio::time::timeout(Duration::from_millis(450), TcpStream::connect((ip, 22))).await
        {
            let mut buf = [0u8; 96];
            if let Ok(Ok(n)) =
                tokio::time::timeout(Duration::from_millis(450), stream.read(&mut buf)).await
            {
                let s = String::from_utf8_lossy(&buf[..n]).trim().to_string();
                if !s.is_empty() {
                    return Some(s.lines().next().unwrap_or("").chars().take(64).collect());
                }
            }
        }
    }
    if open_ports.contains(&80) {
        if let Ok(Ok(mut stream)) =
            tokio::time::timeout(Duration::from_millis(450), TcpStream::connect((ip, 80))).await
        {
            let _ = stream
                .write_all(b"HEAD / HTTP/1.0\r\nHost: localhost\r\n\r\n")
                .await;
            let mut buf = [0u8; 512];
            if let Ok(Ok(n)) =
                tokio::time::timeout(Duration::from_millis(450), stream.read(&mut buf)).await
            {
                let txt = String::from_utf8_lossy(&buf[..n]);
                for line in txt.lines() {
                    if line.to_lowercase().starts_with("server:") {
                        return Some(line.trim().chars().take(64).collect());
                    }
                }
            }
        }
    }
    None
}

fn guess_device_type(ports: &[u16], vendor: Option<&str>, banner: Option<&str>) -> String {
    let set: HashSet<u16> = ports.iter().copied().collect();
    if let Some(b) = banner {
        let bl = b.to_lowercase();
        if bl.contains("mikrotik") || bl.contains("routeros") {
            return "router".into();
        }
        if bl.contains("hikvision") || bl.contains("dahua") {
            return "camera".into();
        }
    }
    if set.contains(&8291) {
        return "router".into();
    }
    if let Some(v) = vendor {
        let vl = v.to_lowercase();
        if vl.contains("mikrotik") || vl.contains("fortinet") || vl.contains("sophos") || vl.contains("pfsense") {
            return "router".into();
        }
        if vl.contains("ubiquiti") || vl.contains("aruba") || vl.contains("ruckus") || vl.contains("cambium") {
            return "ap".into();
        }
        if vl.contains("cisco") || vl.contains("juniper") || vl.contains("tp-link") || vl.contains("netgear") || vl.contains("d-link") {
            return "switch".into();
        }
        if vl.contains("hikvision") || vl.contains("dahua") || vl.contains("axis") || vl.contains("uniview") {
            return "camera".into();
        }
        if vl.contains("epson") || vl.contains("zebra") || vl.contains("brother") || vl.contains("kyocera") || vl.contains("ricoh") || vl.contains("xerox") || vl.contains("canon") {
            return "printer".into();
        }
        if vl.contains("synology") || vl.contains("qnap") {
            return "nas".into();
        }
        if vl.contains("apc") || vl.contains("eaton") || vl.contains("tripp") {
            return "ups".into();
        }
        if vl.contains("grandstream") || vl.contains("yealink") || vl.contains("polycom") {
            return "phone_ip".into();
        }
    }
    if set.contains(&9100) {
        return "printer".into();
    }
    if set.contains(&554) && !set.contains(&3389) {
        return "camera".into();
    }
    if set.contains(&1433) || set.contains(&3306) || set.contains(&5432) || set.contains(&22) {
        return "server".into();
    }
    if set.contains(&443) && set.contains(&3389) {
        return "server".into();
    }
    if set.contains(&3389) || set.contains(&445) {
        return "workstation".into();
    }
    "workstation".into()
}

async fn read_arp_table() -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut cmd = Command::new("arp");
    cmd.arg("-a");
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let Ok(output) = cmd.output().await else {
        return map;
    };
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        let tokens: Vec<&str> = line.split_whitespace().collect();
        if tokens.len() >= 2 {
            let ip_candidate = tokens[0].trim_matches(|c| c == '(' || c == ')');
            if ip_candidate.parse::<std::net::Ipv4Addr>().is_ok() {
                for tok in &tokens[1..] {
                    if is_mac_token(tok) {
                        let norm = tok.replace('-', ":").to_uppercase();
                        if norm != "FF:FF:FF:FF:FF:FF" {
                            map.insert(ip_candidate.to_string(), norm);
                        }
                        break;
                    }
                }
            }
        }
    }
    map
}

fn is_mac_token(s: &str) -> bool {
    let parts: Vec<&str> = if s.contains('-') {
        s.split('-').collect()
    } else if s.contains(':') {
        s.split(':').collect()
    } else {
        return false;
    };
    parts.len() == 6 && parts.iter().all(|p| p.len() == 2 && p.chars().all(|c| c.is_ascii_hexdigit()))
}

async fn reverse_lookup_hostname(ip: &str) -> Option<String> {
    if cfg!(target_os = "windows") {
        let mut cmd = Command::new("ping");
        cmd.args(["-a", "-n", "1", "-w", "250", ip]);
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        if let Ok(Ok(out)) = tokio::time::timeout(Duration::from_millis(600), cmd.output()).await {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                if let Some(bracket) = line.find(&format!("[{}]", ip)) {
                    let before = line[..bracket].trim();
                    if let Some(last) = before.split_whitespace().last() {
                        if last != ip && !last.is_empty() && !last.eq_ignore_ascii_case("a") {
                            return Some(last.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

/// Base IEEE OUI ampliada para identificación de infraestructura de red, servidores, cámaras, impresoras, VoIP y UPS.
pub fn lookup_oui_vendor(mac: &str) -> Option<String> {
    let prefix = mac.get(0..8)?.to_uppercase();
    let vendor = match prefix.as_str() {
        // MikroTik
        "00:0C:42" | "4C:5E:0C" | "64:D1:54" | "6C:3B:6B" | "74:4D:28" | "B8:69:F4" | "C4:AD:34"
        | "CC:2D:E0" | "D4:01:C3" | "D4:CA:6D" | "DC:2C:6E" | "E4:8D:8C" | "08:55:31" | "18:FD:74"
        | "2C:C8:1B" | "48:8F:5A" | "48:A9:8A" | "78:9A:18" => "MikroTik",
        // Ubiquiti
        "00:15:6D" | "00:27:22" | "04:18:D6" | "18:E8:29" | "24:5A:4C" | "24:A4:3C" | "44:D9:E7"
        | "68:72:51" | "68:D7:9A" | "74:83:C2" | "78:8A:20" | "80:2A:A8" | "B4:FB:E4" | "DC:9F:DB"
        | "E0:63:DA" | "F0:9F:C2" | "FC:EC:DA" => "Ubiquiti",
        // Cisco / Meraki
        "00:00:0C" | "00:01:42" | "00:1A:A1" | "00:23:04" | "00:50:0F" | "0C:85:25" | "18:8B:9D"
        | "34:6F:90" | "58:AC:78" | "70:EA:1A" | "88:5A:92" | "B4:A4:E3" | "E0:5F:B9" | "F4:CF:E2" => "Cisco",
        // Fortinet / Sophos
        "00:09:0F" | "08:5B:0E" | "70:4C:A5" | "90:6C:AC" | "E8:ED:F3" => "Fortinet",
        "00:1A:8C" | "7C:5A:1C" | "C8:4F:86" => "Sophos",
        // TP-Link / D-Link / Netgear / Aruba / Juniper
        "14:CC:20" | "18:D6:C7" | "30:B5:C2" | "50:C7:BF" | "54:AF:97" | "60:32:B1" | "74:DA:88"
        | "98:DA:C4" | "B0:BE:76" | "C0:25:E9" | "D8:07:B6" | "E8:94:F6" | "F4:F2:6D" => "TP-Link",
        "00:1B:11" | "1C:7E:E5" | "28:10:7B" | "90:94:E4" | "C8:BE:19" => "D-Link",
        "00:14:6C" | "20:4E:7F" | "28:C6:8E" | "A0:40:A0" | "C4:04:15" => "Netgear",
        "00:0B:86" | "20:4C:03" | "24:DE:C6" | "94:B4:0F" | "9C:1C:12" => "Aruba / HPE",
        "00:05:85" | "00:10:DB" | "2C:6B:F5" | "50:C5:8D" => "Juniper",
        // Virtualization
        "00:50:56" | "00:0C:29" | "00:1C:14" | "00:05:69" => "VMware",
        "00:15:5D" => "Microsoft Hyper-V",
        "08:00:27" => "Oracle VirtualBox",
        "52:54:00" | "BC:24:11" => "QEMU / Proxmox KVM",
        // Servers & PCs
        "00:14:22" | "18:03:73" | "24:6E:96" | "34:17:EB" | "54:BF:64" | "B0:83:FE" | "D4:BE:D9"
        | "E4:43:4B" | "F8:B1:56" => "Dell",
        "10:60:4B" | "3C:D9:2B" | "5C:B9:01" | "9C:8E:99" | "A0:1D:48" | "D8:9D:67" | "EC:B1:D7" => "HP / HPE",
        "28:D2:44" | "54:EE:75" | "70:5A:0F" | "98:FA:9B" | "C8:5B:76" | "F0:DE:F1" => "Lenovo",
        "3C:22:FB" | "A4:83:E7" | "AC:DE:48" | "BC:D0:74" | "F0:18:98" => "Apple",
        "00:1B:21" | "3C:F0:11" | "68:05:CA" | "8C:8D:28" | "A0:36:9F" | "B4:96:91" | "D8:BB:C1" => "Intel",
        "00:E0:4C" | "52:54:99" | "74:D4:35" => "Realtek",
        "04:D4:C4" | "1C:87:2C" | "38:D5:47" | "AC:9E:17" => "ASUS",
        "B8:27:EB" | "DC:A6:32" | "E4:5F:01" | "28:CD:C1" | "D8:3A:DD" => "Raspberry Pi",
        // NAS & Storage
        "00:11:32" | "90:09:D0" => "Synology",
        "00:08:9B" | "24:5E:BE" => "QNAP",
        // Cameras & DVR/NVR
        "00:40:8C" | "AC:CC:8E" | "B8:A4:4F" => "Axis",
        "28:57:BE" | "44:19:B6" | "54:C4:15" | "80:7C:62" | "A4:14:37" | "BC:AD:28" | "C0:56:E3"
        | "D4:E8:53" | "E0:CA:3C" => "Hikvision",
        "3C:EF:8C" | "4C:11:BF" | "90:02:A9" | "A0:BD:1D" | "B4:4C:3B" | "E0:50:8B" => "Dahua",
        "48:EA:63" | "6C:F1:7E" => "Uniview",
        // Printers
        "00:00:48" | "00:26:AB" | "64:EB:8C" | "AC:18:26" | "E0:BB:9E" => "Epson",
        "00:07:4D" | "00:A0:F8" | "AC:3F:A4" => "Zebra",
        "00:1B:A9" | "30:05:5C" | "B4:22:00" => "Brother",
        "00:17:C8" | "00:C0:EE" => "Kyocera",
        "00:00:74" | "00:26:73" => "Ricoh",
        "00:00:AA" | "9C:93:4E" => "Xerox",
        "00:1E:8F" | "18:0C:AC" | "D8:49:2F" => "Canon",
        // UPS & Power
        "00:C0:B7" | "28:29:86" => "APC / Schneider",
        "00:20:85" => "Eaton",
        // IP Phones (VoIP)
        "00:0B:82" | "C0:74:AD" => "Grandstream",
        "00:15:65" | "80:5E:C0" => "Yealink",
        "00:04:F2" | "64:16:7F" => "Polycom",
        _ => return None,
    };
    Some(vendor.to_string())
}

#[cfg(test)]
mod expand_scan_target_tests {
    use super::expand_scan_target;

    #[test]
    fn accepts_bare_ipv4() {
        let hosts = expand_scan_target("192.168.1.50").expect("bare IP");
        assert_eq!(hosts, vec!["192.168.1.50".to_string()]);
    }

    #[test]
    fn accepts_slash32() {
        let hosts = expand_scan_target("10.0.0.5/32").expect("/32");
        assert_eq!(hosts, vec!["10.0.0.5".to_string()]);
    }

    #[test]
    fn accepts_single_ip_range() {
        let hosts = expand_scan_target("10.0.0.5-10.0.0.5").expect("range");
        assert_eq!(hosts, vec!["10.0.0.5".to_string()]);
    }

    #[test]
    fn rejects_garbage() {
        assert!(expand_scan_target("not-an-ip").is_err());
        assert!(expand_scan_target("999.1.1.1").is_err());
    }
}
