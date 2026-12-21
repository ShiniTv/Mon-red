use crate::audit::{record_audit, record_audit_with_diff};
use crate::auth::{generate_token, hash_token, AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::state::{AppState, MonitorCommand, RealtimeEvent};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::net::IpAddr;
use uuid::Uuid;

pub const VALID_DEVICE_TYPES: &[&str] = &[
    "server",
    "workstation",
    "router",
    "switch",
    "firewall",
    "ap",
    "ups",
    "nas",
    "pos",
    "printer",
    "fiscal_printer",
    "dvr",
    "camera",
    "phone_ip",
    "other",
];

#[derive(Debug, Clone, Serialize)]
pub struct DeviceRemoteAccess {
    pub teamviewer_id: Option<String>,
    pub anydesk_id: Option<String>,
    pub rustdesk_id: Option<String>,
    pub rdp_enabled: bool,
    pub rdp_port: i64,
    pub rdp_username: Option<String>,
    pub ssh_enabled: bool,
    pub ssh_port: i64,
    pub ssh_username: Option<String>,
    /// Indica si hay contraseña guardada (nunca se expone el secreto en listados).
    pub has_teamviewer_password: bool,
    pub has_anydesk_password: bool,
    pub has_rustdesk_password: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DeviceDto {
    pub id: String,
    pub asset_tag: Option<String>,
    pub hostname: String,
    pub display_name: String,
    pub device_type: String,
    pub ip_address: String,
    pub mac_address: Option<String>,
    pub vendor: Option<String>,
    pub os_info: Option<String>,
    pub department: Option<String>,
    pub location: Option<String>,
    pub site_name: Option<String>,
    pub assigned_user: Option<String>,
    pub criticality: String,
    pub status: String,
    pub check_method: String,
    pub tcp_ports: Vec<u16>,
    pub expected_ports: Option<Vec<u16>>,
    pub check_interval_sec: i64,
    /// Segundos entre telemetrías del mon-red-agent (10–600).
    pub agent_interval_sec: i64,
    pub fail_threshold: i64,
    pub degraded_latency_ms: Option<f64>,
    pub packet_loss_threshold_pct: f64,
    pub consecutive_failures: i64,
    pub flapping_count: i64,
    pub last_seen_at: Option<String>,
    pub last_checked_at: Option<String>,
    pub last_latency_ms: Option<f64>,
    pub last_jitter_ms: Option<f64>,
    pub last_packet_loss_pct: Option<f64>,
    pub last_method_used: Option<String>,
    pub parent_device_id: Option<String>,
    pub tags: Vec<String>,
    pub maintenance_until: Option<String>,
    pub snmp_enabled: bool,
    pub snmp_profile_id: Option<String>,
    pub has_agent_token: bool,
    pub agent_last_seen_at: Option<String>,
    pub agent_version: Option<String>,
    pub notes: Option<String>,
    pub is_enabled: bool,
    pub created_at: String,
    pub updated_at: String,
    pub remote_access: DeviceRemoteAccess,
    pub uptime_24h_pct: Option<f64>,
}

#[derive(sqlx::FromRow)]
struct DeviceJoinRow {
    id: String,
    asset_tag: Option<String>,
    hostname: String,
    display_name: String,
    device_type: String,
    ip_address: String,
    mac_address: Option<String>,
    vendor: Option<String>,
    os_info: Option<String>,
    department: Option<String>,
    location: Option<String>,
    site_name: Option<String>,
    assigned_user: Option<String>,
    criticality: String,
    status: String,
    check_method: String,
    tcp_ports_json: String,
    expected_ports_json: Option<String>,
    check_interval_sec: i64,
    agent_interval_sec: i64,
    fail_threshold: i64,
    degraded_latency_ms: Option<f64>,
    packet_loss_threshold_pct: f64,
    consecutive_failures: i64,
    flapping_count: i64,
    last_seen_at: Option<String>,
    last_checked_at: Option<String>,
    last_latency_ms: Option<f64>,
    last_jitter_ms: Option<f64>,
    last_packet_loss_pct: Option<f64>,
    last_method_used: Option<String>,
    parent_device_id: Option<String>,
    tags_json: String,
    maintenance_until: Option<String>,
    snmp_enabled: i64,
    snmp_profile_id: Option<String>,
    agent_token_hash: Option<String>,
    agent_last_seen_at: Option<String>,
    agent_version: Option<String>,
    notes: Option<String>,
    is_enabled: i64,
    created_at: String,
    updated_at: String,
    teamviewer_id: Option<String>,
    anydesk_id: Option<String>,
    rustdesk_id: Option<String>,
    rdp_enabled: Option<i64>,
    rdp_port: Option<i64>,
    rdp_username: Option<String>,
    ssh_enabled: Option<i64>,
    ssh_port: Option<i64>,
    ssh_username: Option<String>,
    teamviewer_password: Option<String>,
    anydesk_password: Option<String>,
    rustdesk_password: Option<String>,
    uptime_24h_pct: Option<f64>,
}

impl From<DeviceJoinRow> for DeviceDto {
    fn from(r: DeviceJoinRow) -> Self {
        let tcp_ports: Vec<u16> =
            serde_json::from_str(&r.tcp_ports_json).unwrap_or_else(|_| vec![3389, 445, 22]);
        let expected_ports: Option<Vec<u16>> = r
            .expected_ports_json
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok());
        let tags: Vec<String> = serde_json::from_str(&r.tags_json).unwrap_or_default();

        DeviceDto {
            id: r.id,
            asset_tag: r.asset_tag,
            hostname: r.hostname,
            display_name: r.display_name,
            device_type: r.device_type,
            ip_address: r.ip_address,
            mac_address: r.mac_address,
            vendor: r.vendor,
            os_info: r.os_info,
            department: r.department,
            location: r.location,
            site_name: r.site_name,
            assigned_user: r.assigned_user,
            criticality: r.criticality,
            status: r.status,
            check_method: r.check_method,
            tcp_ports,
            expected_ports,
            check_interval_sec: r.check_interval_sec,
            agent_interval_sec: r.agent_interval_sec.clamp(10, 600),
            fail_threshold: r.fail_threshold,
            degraded_latency_ms: r.degraded_latency_ms,
            packet_loss_threshold_pct: r.packet_loss_threshold_pct,
            consecutive_failures: r.consecutive_failures,
            flapping_count: r.flapping_count,
            last_seen_at: r.last_seen_at,
            last_checked_at: r.last_checked_at,
            last_latency_ms: r.last_latency_ms,
            last_jitter_ms: r.last_jitter_ms,
            last_packet_loss_pct: r.last_packet_loss_pct,
            last_method_used: r.last_method_used,
            parent_device_id: r.parent_device_id,
            tags,
            maintenance_until: r.maintenance_until,
            snmp_enabled: r.snmp_enabled != 0,
            snmp_profile_id: r.snmp_profile_id,
            has_agent_token: r.agent_token_hash.is_some(),
            agent_last_seen_at: r.agent_last_seen_at,
            agent_version: r.agent_version,
            notes: r.notes,
            is_enabled: r.is_enabled != 0,
            created_at: r.created_at,
            updated_at: r.updated_at,
            remote_access: DeviceRemoteAccess {
                teamviewer_id: r.teamviewer_id,
                anydesk_id: r.anydesk_id,
                rustdesk_id: r.rustdesk_id,
                rdp_enabled: r.rdp_enabled.unwrap_or(0) != 0,
                rdp_port: r.rdp_port.unwrap_or(3389),
                rdp_username: r.rdp_username,
                ssh_enabled: r.ssh_enabled.unwrap_or(0) != 0,
                ssh_port: r.ssh_port.unwrap_or(22),
                ssh_username: r.ssh_username,
                has_teamviewer_password: r
                    .teamviewer_password
                    .as_deref()
                    .map(|s| !s.is_empty())
                    .unwrap_or(false),
                has_anydesk_password: r
                    .anydesk_password
                    .as_deref()
                    .map(|s| !s.is_empty())
                    .unwrap_or(false),
                has_rustdesk_password: r
                    .rustdesk_password
                    .as_deref()
                    .map(|s| !s.is_empty())
                    .unwrap_or(false),
            },
            uptime_24h_pct: r.uptime_24h_pct,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct DeviceFilterQuery {
    pub device_type: Option<String>,
    pub status: Option<String>,
    pub criticality: Option<String>,
    pub site_name: Option<String>,
    pub search: Option<String>,
    /// Default 500; hard cap 2000 (Fase 4 — listados acotados).
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

const DEVICES_LIST_DEFAULT_LIMIT: i64 = 500;
const DEVICES_LIST_MAX_LIMIT: i64 = 2000;

/// Usa daily_uptime_stats (hoy + ayer) en lugar de escanear check_results por cada fila.
const DEVICE_SELECT_SQL: &str = r#"
SELECT
    d.id, d.asset_tag, d.hostname, d.display_name, d.device_type, d.ip_address,
    d.mac_address, d.vendor, d.os_info, d.department, d.location, d.site_name, d.assigned_user,
    d.criticality, d.status, d.check_method, d.tcp_ports_json, d.expected_ports_json,
    d.check_interval_sec, COALESCE(d.agent_interval_sec, 30)::bigint AS agent_interval_sec,
    d.fail_threshold, d.degraded_latency_ms, d.packet_loss_threshold_pct,
    d.consecutive_failures, d.flapping_count, d.last_seen_at, d.last_checked_at,
    d.last_latency_ms, d.last_jitter_ms, d.last_packet_loss_pct, d.last_method_used,
    d.parent_device_id, d.tags_json, d.maintenance_until, d.snmp_enabled, d.snmp_profile_id,
    d.agent_token_hash, d.agent_last_seen_at, d.agent_version, d.notes, d.is_enabled,
    d.created_at, d.updated_at,
    r.teamviewer_id, r.anydesk_id, r.rustdesk_id, r.rdp_enabled, r.rdp_port, r.rdp_username,
    r.ssh_enabled, r.ssh_port, r.ssh_username,
    r.teamviewer_password, r.anydesk_password, r.rustdesk_password,
    (
        SELECT CASE WHEN SUM(s.checks_total) > 0
               THEN ROUND(100.0 * SUM(s.checks_ok + s.checks_degraded) / SUM(s.checks_total), 2)::float8
               ELSE NULL END
        FROM daily_uptime_stats s
        WHERE s.device_id = d.id
          AND s.stat_date::date >= (CURRENT_DATE - INTERVAL '1 day')
    ) as uptime_24h_pct
FROM devices d
LEFT JOIN device_remote_access r ON r.device_id = d.id
"#;

pub async fn list_devices(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<DeviceFilterQuery>,
) -> AppResult<Json<Vec<DeviceDto>>> {
    user.require_permission("devices.view")?;
    let search_pattern = q.search.as_deref().map(|s| format!("%{}%", s.trim()));
    let limit = q
        .limit
        .unwrap_or(DEVICES_LIST_DEFAULT_LIMIT)
        .clamp(1, DEVICES_LIST_MAX_LIMIT);
    let offset = q.offset.unwrap_or(0).max(0);
    let sql = format!(
        r#"
        {}
        WHERE ($1 IS NULL OR d.device_type = $1)
          AND ($2 IS NULL OR d.status = $2)
          AND ($3 IS NULL OR d.criticality = $3)
          AND ($4 IS NULL OR d.site_name = $4)
          AND ($5 IS NULL OR d.display_name LIKE $5 OR d.hostname LIKE $5
               OR d.ip_address LIKE $5 OR d.asset_tag LIKE $5
               OR d.department LIKE $5 OR d.assigned_user LIKE $5 OR d.tags_json LIKE $5)
        ORDER BY
          CASE d.status
            WHEN 'offline' THEN 0
            WHEN 'unreachable' THEN 1
            WHEN 'degraded' THEN 2
            WHEN 'online' THEN 3
            WHEN 'maintenance' THEN 4
            ELSE 5
          END,
          CASE d.criticality WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
          d.display_name ASC
        LIMIT $6 OFFSET $7
        "#,
        DEVICE_SELECT_SQL
    );

    let rows = sqlx::query_as::<_, DeviceJoinRow>(&sql)
        .bind(q.device_type.as_deref())
        .bind(q.status.as_deref())
        .bind(q.criticality.as_deref())
        .bind(q.site_name.as_deref())
        .bind(search_pattern.as_deref())
        .bind(limit)
        .bind(offset)
        .fetch_all(&state.pool)
        .await?;

    Ok(Json(rows.into_iter().map(DeviceDto::from).collect()))
}

pub async fn get_device_by_id(state: &AppState, id: &str) -> AppResult<DeviceDto> {
    let sql = format!("{} WHERE d.id = $1", DEVICE_SELECT_SQL);
    let row = sqlx::query_as::<_, DeviceJoinRow>(&sql)
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Equipo no encontrado".to_string()))?;
    Ok(DeviceDto::from(row))
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct CheckSample {
    pub id: i64,
    pub checked_at: String,
    pub status: String,
    pub latency_ms: Option<f64>,
    pub packet_loss_pct: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub method_used: String,
    pub error_detail: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct DailyStatRow {
    pub stat_date: String,
    pub checks_total: i64,
    pub checks_ok: i64,
    pub checks_degraded: i64,
    pub checks_offline: i64,
    pub avg_latency_ms: Option<f64>,
    pub max_latency_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct DeviceServiceRow {
    pub id: String,
    pub device_id: String,
    pub name: String,
    pub service_type: String,
    pub target: String,
    pub expected_status: Option<i64>,
    pub expected_keyword: Option<String>,
    pub ssl_warn_days: i64,
    pub is_critical: i64,
    pub is_enabled: i64,
    pub status: String,
    pub last_latency_ms: Option<f64>,
    pub last_error: Option<String>,
    pub ssl_days_remaining: Option<i64>,
    pub ssl_expires_at: Option<String>,
    pub ssl_subject: Option<String>,
    pub last_checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct DeviceMetricRow {
    pub id: i64,
    pub device_id: String,
    pub source: String,
    pub collected_at: String,
    pub cpu_pct: Option<f64>,
    pub mem_pct: Option<f64>,
    pub disk_max_pct: Option<f64>,
    pub uptime_sec: Option<i64>,
    pub temp_c: Option<f64>,
    pub toner_pct: Option<f64>,
    pub battery_pct: Option<f64>,
    pub power_status: Option<String>,
    pub payload_json: Option<String>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct DeviceInterfaceRow {
    pub device_id: String,
    pub if_index: i64,
    pub name: String,
    pub descr: Option<String>,
    pub admin_status: String,
    pub oper_status: String,
    pub speed_bps: Option<i64>,
    pub in_bps: Option<f64>,
    pub out_bps: Option<f64>,
    pub in_errors: i64,
    pub out_errors: i64,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct DeviceDetailResponse {
    pub device: DeviceDto,
    pub recent_checks: Vec<CheckSample>,
    pub daily_stats: Vec<DailyStatRow>,
    pub services: Vec<DeviceServiceRow>,
    pub latest_metric: Option<DeviceMetricRow>,
    pub metrics_history: Vec<DeviceMetricRow>,
    pub interfaces: Vec<DeviceInterfaceRow>,
}

pub async fn get_device_detail(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<DeviceDetailResponse>> {
    user.require_permission("devices.view")?;
    let device = get_device_by_id(&state, &id).await?;

    let mut recent_checks = sqlx::query_as::<_, CheckSample>(
        r#"
        SELECT id, checked_at, status, latency_ms, packet_loss_pct, jitter_ms, method_used, error_detail
        FROM check_results
        WHERE device_id = $1
        ORDER BY id DESC
        LIMIT 60
        "#,
    )
    .bind(&id)
    .fetch_all(&state.pool)
    .await?;
    recent_checks.reverse();

    let daily_stats = sqlx::query_as::<_, DailyStatRow>(
        r#"
        SELECT stat_date, checks_total, checks_ok, checks_degraded, checks_offline,
               avg_latency_ms, max_latency_ms
        FROM daily_uptime_stats
        WHERE device_id = $1
        ORDER BY stat_date DESC
        LIMIT 30
        "#,
    )
    .bind(&id)
    .fetch_all(&state.pool)
    .await?;

    let services = sqlx::query_as::<_, DeviceServiceRow>(
        r#"
        SELECT id, device_id, name, service_type, target, expected_status, expected_keyword,
               ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
               ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at
        FROM device_services
        WHERE device_id = $1
        ORDER BY created_at ASC
        "#,
    )
    .bind(&id)
    .fetch_all(&state.pool)
    .await?;

    let mut metrics_history = sqlx::query_as::<_, DeviceMetricRow>(
        r#"
        SELECT id, device_id, source, collected_at, cpu_pct, mem_pct, disk_max_pct,
               uptime_sec, temp_c, toner_pct, battery_pct, power_status, payload_json
        FROM device_metrics
        WHERE device_id = $1
        ORDER BY id DESC
        LIMIT 40
        "#,
    )
    .bind(&id)
    .fetch_all(&state.pool)
    .await?;
    let latest_metric = metrics_history.first().cloned();
    metrics_history.reverse();

    let interfaces = sqlx::query_as::<_, DeviceInterfaceRow>(
        r#"
        SELECT device_id, if_index, name, descr, admin_status, oper_status, speed_bps,
               in_bps, out_bps, in_errors, out_errors, updated_at
        FROM device_interfaces
        WHERE device_id = $1
        ORDER BY if_index ASC
        "#,
    )
    .bind(&id)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(DeviceDetailResponse {
        device,
        recent_checks,
        daily_stats,
        services,
        latest_metric,
        metrics_history,
        interfaces,
    }))
}

#[derive(Debug, Deserialize)]
pub struct RemoteAccessPayload {
    pub teamviewer_id: Option<String>,
    pub anydesk_id: Option<String>,
    pub rustdesk_id: Option<String>,
    /// Nueva contraseña en claro (se cifra al guardar). Vacío/omitido = no cambiar.
    pub teamviewer_password: Option<String>,
    pub anydesk_password: Option<String>,
    pub rustdesk_password: Option<String>,
    #[serde(default)]
    pub clear_teamviewer_password: bool,
    #[serde(default)]
    pub clear_anydesk_password: bool,
    #[serde(default)]
    pub clear_rustdesk_password: bool,
    #[serde(default)]
    pub rdp_enabled: bool,
    pub rdp_port: Option<i64>,
    pub rdp_username: Option<String>,
    #[serde(default)]
    pub ssh_enabled: bool,
    pub ssh_port: Option<i64>,
    pub ssh_username: Option<String>,
}

fn resolve_remote_secret(
    incoming: Option<String>,
    clear: bool,
    existing: Option<String>,
    secret_box: &crate::crypto::SecretBox,
) -> AppResult<Option<String>> {
    if clear {
        return Ok(None);
    }
    if let Some(raw) = incoming {
        let t = raw.trim();
        if t.is_empty() || t.starts_with('•') {
            return Ok(existing);
        }
        return Ok(Some(
            secret_box
                .encrypt_str(t)
                .map_err(|e| AppError::Internal(format!("Error cifrando secreto remoto: {e}")))?,
        ));
    }
    Ok(existing)
}

#[derive(Debug, Deserialize)]
pub struct UpsertDeviceRequest {
    pub asset_tag: Option<String>,
    pub hostname: String,
    pub display_name: String,
    pub device_type: String,
    pub ip_address: String,
    pub mac_address: Option<String>,
    pub vendor: Option<String>,
    pub os_info: Option<String>,
    pub department: Option<String>,
    pub location: Option<String>,
    pub site_name: Option<String>,
    pub assigned_user: Option<String>,
    pub criticality: Option<String>,
    pub check_method: Option<String>,
    pub tcp_ports: Option<Vec<u16>>,
    pub expected_ports: Option<Vec<u16>>,
    pub check_interval_sec: Option<i64>,
    /// Intervalo telemetría agente (s). Servidores críticos: 10–15.
    pub agent_interval_sec: Option<i64>,
    pub fail_threshold: Option<i64>,
    pub degraded_latency_ms: Option<f64>,
    pub packet_loss_threshold_pct: Option<f64>,
    pub parent_device_id: Option<String>,
    pub tags: Option<Vec<String>>,
    pub maintenance_until: Option<String>,
    pub snmp_enabled: Option<bool>,
    pub snmp_profile_id: Option<String>,
    pub notes: Option<String>,
    pub is_enabled: Option<bool>,
    pub maintenance_mode: Option<bool>,
    pub remote_access: Option<RemoteAccessPayload>,
}

fn clean_opt(v: Option<String>) -> Option<String> {
    v.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    })
}

fn validate_device_payload(p: &UpsertDeviceRequest) -> AppResult<()> {
    if p.display_name.trim().is_empty() || p.hostname.trim().is_empty() {
        return Err(AppError::BadRequest(
            "Nombre visible y hostname son obligatorios".to_string(),
        ));
    }
    if p.ip_address.trim().parse::<IpAddr>().is_err() {
        return Err(AppError::BadRequest(format!(
            "Dirección IP inválida: {}",
            p.ip_address
        )));
    }
    if !VALID_DEVICE_TYPES.contains(&p.device_type.as_str()) {
        return Err(AppError::BadRequest("Tipo de equipo inválido".to_string()));
    }
    if let Some(c) = p.criticality.as_deref() {
        if !matches!(c, "critical" | "high" | "normal") {
            return Err(AppError::BadRequest("Criticidad inválida".to_string()));
        }
    }
    if let Some(m) = p.check_method.as_deref() {
        if !matches!(m, "icmp_and_tcp" | "icmp" | "tcp" | "http" | "snmp" | "agent") {
            return Err(AppError::BadRequest("Método de monitoreo inválido".to_string()));
        }
    }
    Ok(())
}

pub async fn create_device(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<UpsertDeviceRequest>,
) -> AppResult<Json<DeviceDto>> {
    actor.require_permission("devices.operate")?;
    validate_device_payload(&payload)?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let is_infra = matches!(
        payload.device_type.as_str(),
        "server" | "router" | "switch" | "firewall" | "ups" | "nas"
    );
    let criticality = payload
        .criticality
        .clone()
        .unwrap_or_else(|| if is_infra { "critical".into() } else { "normal".into() });
    let check_method = payload
        .check_method
        .clone()
        .unwrap_or_else(|| "icmp_and_tcp".to_string());
    let tcp_ports = payload.tcp_ports.clone().unwrap_or_else(|| {
        if payload.device_type == "server" {
            vec![3389, 22, 445, 443, 80]
        } else if matches!(payload.device_type.as_str(), "router" | "switch" | "firewall") {
            vec![22, 80, 443, 8291]
        } else {
            vec![3389, 445]
        }
    });
    let tcp_ports_json = serde_json::to_string(&tcp_ports).unwrap_or_else(|_| "[3389,445,22]".into());
    let expected_ports_json = payload
        .expected_ports
        .as_ref()
        .map(|v| serde_json::to_string(v).unwrap_or_else(|_| "[]".into()));
    let tags_json = serde_json::to_string(&payload.tags.clone().unwrap_or_default())
        .unwrap_or_else(|_| "[]".into());
    let interval = payload
        .check_interval_sec
        .unwrap_or(if is_infra { 20 } else { 45 })
        .clamp(10, 3600);
    let agent_interval = payload
        .agent_interval_sec
        .unwrap_or(if payload.device_type == "server" { 15 } else { 30 })
        .clamp(10, 600);
    let fail_threshold = payload.fail_threshold.unwrap_or(3).clamp(1, 10);
    let pkt_loss_thr = payload.packet_loss_threshold_pct.unwrap_or(25.0).clamp(5.0, 100.0);
    let status = if payload.maintenance_mode.unwrap_or(false) {
        "maintenance"
    } else {
        "unknown"
    };
    let is_enabled = if payload.is_enabled.unwrap_or(true) { 1 } else { 0 };
    let snmp_enabled = if payload.snmp_enabled.unwrap_or(false) { 1 } else { 0 };

    let mut tx = state.pool.begin().await?;

    let res = sqlx::query(
        r#"
        INSERT INTO devices (
            id, asset_tag, hostname, display_name, device_type, ip_address,
            mac_address, vendor, os_info, department, location, site_name, assigned_user,
            criticality, status, check_method, tcp_ports_json, expected_ports_json,
            check_interval_sec, agent_interval_sec, fail_threshold, degraded_latency_ms, packet_loss_threshold_pct,
            parent_device_id, tags_json, maintenance_until, snmp_enabled, snmp_profile_id,
            notes, is_enabled, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32)
        "#,
    )
    .bind(&id)
    .bind(clean_opt(payload.asset_tag.clone()))
    .bind(payload.hostname.trim())
    .bind(payload.display_name.trim())
    .bind(&payload.device_type)
    .bind(payload.ip_address.trim())
    .bind(clean_opt(payload.mac_address.clone()))
    .bind(clean_opt(payload.vendor.clone()))
    .bind(clean_opt(payload.os_info.clone()))
    .bind(clean_opt(payload.department.clone()))
    .bind(clean_opt(payload.location.clone()))
    .bind(clean_opt(payload.site_name.clone()))
    .bind(clean_opt(payload.assigned_user.clone()))
    .bind(&criticality)
    .bind(status)
    .bind(&check_method)
    .bind(&tcp_ports_json)
    .bind(&expected_ports_json)
    .bind(interval)
    .bind(agent_interval)
    .bind(fail_threshold)
    .bind(payload.degraded_latency_ms)
    .bind(pkt_loss_thr)
    .bind(clean_opt(payload.parent_device_id.clone()))
    .bind(&tags_json)
    .bind(clean_opt(payload.maintenance_until.clone()))
    .bind(snmp_enabled)
    .bind(clean_opt(payload.snmp_profile_id.clone()))
    .bind(clean_opt(payload.notes.clone()))
    .bind(is_enabled)
    .bind(&now)
    .bind(&now)
    .execute(&mut *tx)
    .await;

    if let Err(sqlx::Error::Database(db_err)) = res {
        if db_err.is_unique_violation()
            || db_err.code().as_deref() == Some("23505")
            || db_err.message().to_ascii_uppercase().contains("UNIQUE")
        {
            return Err(AppError::Conflict(
                "Ya existe un equipo con esa dirección IP o código de activo".to_string(),
            ));
        }
        return Err(AppError::Database(sqlx::Error::Database(db_err)));
    } else if let Err(e) = res {
        return Err(AppError::Database(e));
    }

    let remote = payload.remote_access.unwrap_or(RemoteAccessPayload {
        teamviewer_id: None,
        anydesk_id: None,
        rustdesk_id: None,
        teamviewer_password: None,
        anydesk_password: None,
        rustdesk_password: None,
        clear_teamviewer_password: false,
        clear_anydesk_password: false,
        clear_rustdesk_password: false,
        rdp_enabled: payload.device_type == "workstation" || payload.device_type == "server",
        rdp_port: Some(3389),
        rdp_username: None,
        ssh_enabled: is_infra,
        ssh_port: Some(22),
        ssh_username: None,
    });

    let tv_pass = resolve_remote_secret(
        remote.teamviewer_password,
        remote.clear_teamviewer_password,
        None,
        &state.secret_box,
    )?;
    let ad_pass = resolve_remote_secret(
        remote.anydesk_password,
        remote.clear_anydesk_password,
        None,
        &state.secret_box,
    )?;
    let rd_pass = resolve_remote_secret(
        remote.rustdesk_password,
        remote.clear_rustdesk_password,
        None,
        &state.secret_box,
    )?;

    sqlx::query(
        r#"
        INSERT INTO device_remote_access (
            device_id, teamviewer_id, anydesk_id, rustdesk_id,
            rdp_enabled, rdp_port, rdp_username, ssh_enabled, ssh_port, ssh_username,
            teamviewer_password, anydesk_password, rustdesk_password, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        "#,
    )
    .bind(&id)
    .bind(clean_opt(remote.teamviewer_id))
    .bind(clean_opt(remote.anydesk_id))
    .bind(clean_opt(remote.rustdesk_id))
    .bind(if remote.rdp_enabled { 1 } else { 0 })
    .bind(remote.rdp_port.unwrap_or(3389))
    .bind(clean_opt(remote.rdp_username))
    .bind(if remote.ssh_enabled { 1 } else { 0 })
    .bind(remote.ssh_port.unwrap_or(22))
    .bind(clean_opt(remote.ssh_username))
    .bind(tv_pass)
    .bind(ad_pass)
    .bind(rd_pass)
    .bind(&now)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let created = get_device_by_id(&state, &id).await?;
    record_audit_with_diff(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "device.create",
        "device",
        Some(&id),
        &format!(
            "Registró equipo '{}' ({}) [{}]",
            created.display_name, created.ip_address, created.device_type
        ),
        Some(json!({ "ip": created.ip_address, "type": created.device_type })),
        None,
        Some(serde_json::to_value(&created).unwrap_or(Value::Null)),
        ip.as_deref(),
    )
    .await?;

    state.emit(RealtimeEvent::InventoryUpdated {
        action: "created".into(),
        device_id: id.clone(),
    });
    let _ = state.monitor_tx.try_send(MonitorCommand::CheckDeviceNow(id.clone()));

    Ok(Json(created))
}

use serde_json::Value;

pub async fn update_device(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpsertDeviceRequest>,
) -> AppResult<Json<DeviceDto>> {
    actor.require_permission("devices.operate")?;
    validate_device_payload(&payload)?;

    let existing = get_device_by_id(&state, &id).await?;
    if payload.parent_device_id.as_deref() == Some(id.as_str()) {
        return Err(AppError::BadRequest(
            "Un equipo no puede ser su propio nodo padre".into(),
        ));
    }

    let now = Utc::now().to_rfc3339();
    let criticality = payload.criticality.unwrap_or(existing.criticality.clone());
    let check_method = payload.check_method.unwrap_or(existing.check_method.clone());
    let tcp_ports = payload.tcp_ports.unwrap_or(existing.tcp_ports.clone());
    let tcp_ports_json = serde_json::to_string(&tcp_ports).unwrap_or_else(|_| "[3389,445,22]".into());
    let expected_ports_json = match payload.expected_ports {
        Some(v) => Some(serde_json::to_string(&v).unwrap_or_else(|_| "[]".into())),
        None => existing
            .expected_ports
            .as_ref()
            .map(|v| serde_json::to_string(v).unwrap_or_else(|_| "[]".into())),
    };
    let tags_json = match payload.tags {
        Some(v) => serde_json::to_string(&v).unwrap_or_else(|_| "[]".into()),
        None => serde_json::to_string(&existing.tags).unwrap_or_else(|_| "[]".into()),
    };
    let interval = payload
        .check_interval_sec
        .unwrap_or(existing.check_interval_sec)
        .clamp(10, 3600);
    let agent_interval = payload
        .agent_interval_sec
        .unwrap_or(existing.agent_interval_sec)
        .clamp(10, 600);
    let fail_threshold = payload
        .fail_threshold
        .unwrap_or(existing.fail_threshold)
        .clamp(1, 10);
    let degraded_lat = payload.degraded_latency_ms.or(existing.degraded_latency_ms);
    let pkt_loss_thr = payload
        .packet_loss_threshold_pct
        .unwrap_or(existing.packet_loss_threshold_pct)
        .clamp(5.0, 100.0);
    let parent_id = match payload.parent_device_id {
        Some(ref s) if s.trim().is_empty() => None,
        Some(s) => Some(s),
        None => existing.parent_device_id.clone(),
    };
    let snmp_enabled = payload.snmp_enabled.unwrap_or(existing.snmp_enabled);
    let snmp_profile_id = match payload.snmp_profile_id {
        Some(ref s) if s.trim().is_empty() => None,
        Some(s) => Some(s),
        None => existing.snmp_profile_id.clone(),
    };
    let is_enabled = payload.is_enabled.unwrap_or(existing.is_enabled);
    let new_status = match payload.maintenance_mode {
        Some(true) => "maintenance".to_string(),
        Some(false) if existing.status == "maintenance" => "unknown".to_string(),
        _ => existing.status.clone(),
    };

    let res = sqlx::query(
        r#"
        UPDATE devices
        SET asset_tag = $1, hostname = $2, display_name = $3, device_type = $4, ip_address = $5,
            mac_address = $6, vendor = $7, os_info = $8, department = $9, location = $10, site_name = $11,
            assigned_user = $12, criticality = $13, status = $14, check_method = $15, tcp_ports_json = $16,
            expected_ports_json = $17, check_interval_sec = $18, agent_interval_sec = $19, fail_threshold = $20,
            degraded_latency_ms = $21, packet_loss_threshold_pct = $22, parent_device_id = $23,
            tags_json = $24, maintenance_until = $25, snmp_enabled = $26, snmp_profile_id = $27,
            notes = $28, is_enabled = $29, updated_at = $30
        WHERE id = $31
        "#,
    )
    .bind(clean_opt(payload.asset_tag))
    .bind(payload.hostname.trim())
    .bind(payload.display_name.trim())
    .bind(&payload.device_type)
    .bind(payload.ip_address.trim())
    .bind(clean_opt(payload.mac_address))
    .bind(clean_opt(payload.vendor))
    .bind(clean_opt(payload.os_info))
    .bind(clean_opt(payload.department))
    .bind(clean_opt(payload.location))
    .bind(clean_opt(payload.site_name))
    .bind(clean_opt(payload.assigned_user))
    .bind(&criticality)
    .bind(&new_status)
    .bind(&check_method)
    .bind(&tcp_ports_json)
    .bind(&expected_ports_json)
    .bind(interval)
    .bind(agent_interval)
    .bind(fail_threshold)
    .bind(degraded_lat)
    .bind(pkt_loss_thr)
    .bind(&parent_id)
    .bind(&tags_json)
    .bind(clean_opt(payload.maintenance_until))
    .bind(if snmp_enabled { 1 } else { 0 })
    .bind(&snmp_profile_id)
    .bind(clean_opt(payload.notes))
    .bind(if is_enabled { 1 } else { 0 })
    .bind(&now)
    .bind(&id)
    .execute(&state.pool)
    .await;

    if let Err(sqlx::Error::Database(db_err)) = res {
        if db_err.is_unique_violation()
            || db_err.code().as_deref() == Some("23505")
            || db_err.message().to_ascii_uppercase().contains("UNIQUE")
        {
            return Err(AppError::Conflict(
                "Ya existe otro equipo con esa IP o código de activo".to_string(),
            ));
        }
        return Err(AppError::Database(sqlx::Error::Database(db_err)));
    } else if let Err(e) = res {
        return Err(AppError::Database(e));
    }

    if let Some(remote) = payload.remote_access {
        let existing: (Option<String>, Option<String>, Option<String>) = sqlx::query_as(
            r#"
            SELECT teamviewer_password, anydesk_password, rustdesk_password
            FROM device_remote_access WHERE device_id = $1
            "#,
        )
        .bind(&id)
        .fetch_optional(&state.pool)
        .await?
        .unwrap_or((None, None, None));

        let tv_pass = resolve_remote_secret(
            remote.teamviewer_password,
            remote.clear_teamviewer_password,
            existing.0,
            &state.secret_box,
        )?;
        let ad_pass = resolve_remote_secret(
            remote.anydesk_password,
            remote.clear_anydesk_password,
            existing.1,
            &state.secret_box,
        )?;
        let rd_pass = resolve_remote_secret(
            remote.rustdesk_password,
            remote.clear_rustdesk_password,
            existing.2,
            &state.secret_box,
        )?;

        sqlx::query(
            r#"
            INSERT INTO device_remote_access (
                device_id, teamviewer_id, anydesk_id, rustdesk_id,
                rdp_enabled, rdp_port, rdp_username, ssh_enabled, ssh_port, ssh_username,
                teamviewer_password, anydesk_password, rustdesk_password, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            ON CONFLICT(device_id) DO UPDATE SET
                teamviewer_id = excluded.teamviewer_id,
                anydesk_id = excluded.anydesk_id,
                rustdesk_id = excluded.rustdesk_id,
                rdp_enabled = excluded.rdp_enabled,
                rdp_port = excluded.rdp_port,
                rdp_username = excluded.rdp_username,
                ssh_enabled = excluded.ssh_enabled,
                ssh_port = excluded.ssh_port,
                ssh_username = excluded.ssh_username,
                teamviewer_password = excluded.teamviewer_password,
                anydesk_password = excluded.anydesk_password,
                rustdesk_password = excluded.rustdesk_password,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&id)
        .bind(clean_opt(remote.teamviewer_id))
        .bind(clean_opt(remote.anydesk_id))
        .bind(clean_opt(remote.rustdesk_id))
        .bind(if remote.rdp_enabled { 1 } else { 0 })
        .bind(remote.rdp_port.unwrap_or(3389))
        .bind(clean_opt(remote.rdp_username))
        .bind(if remote.ssh_enabled { 1 } else { 0 })
        .bind(remote.ssh_port.unwrap_or(22))
        .bind(clean_opt(remote.ssh_username))
        .bind(tv_pass)
        .bind(ad_pass)
        .bind(rd_pass)
        .bind(&now)
        .execute(&state.pool)
        .await?;
    }

    let updated = get_device_by_id(&state, &id).await?;
    record_audit_with_diff(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "device.update",
        "device",
        Some(&id),
        &format!(
            "Actualizó ficha de '{}' ({})",
            updated.display_name, updated.ip_address
        ),
        Some(json!({ "ip": updated.ip_address, "status": new_status })),
        Some(json!({
            "display_name": existing.display_name,
            "ip_address": existing.ip_address,
            "criticality": existing.criticality,
            "status": existing.status,
            "parent_device_id": existing.parent_device_id,
            "snmp_enabled": existing.snmp_enabled,
        })),
        Some(json!({
            "display_name": updated.display_name,
            "ip_address": updated.ip_address,
            "criticality": updated.criticality,
            "status": updated.status,
            "parent_device_id": updated.parent_device_id,
            "snmp_enabled": updated.snmp_enabled,
        })),
        ip.as_deref(),
    )
    .await?;

    state.emit(RealtimeEvent::InventoryUpdated {
        action: "updated".into(),
        device_id: id.clone(),
    });

    Ok(Json(updated))
}

pub async fn delete_device(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("devices.operate")?;
    let existing = get_device_by_id(&state, &id).await?;

    sqlx::query("DELETE FROM devices WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;

    record_audit_with_diff(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "device.delete",
        "device",
        Some(&id),
        &format!("Eliminó equipo '{}' ({})", existing.display_name, existing.ip_address),
        None,
        Some(serde_json::to_value(&existing).unwrap_or(Value::Null)),
        None,
        ip.as_deref(),
    )
    .await?;

    state.emit(RealtimeEvent::InventoryUpdated {
        action: "deleted".into(),
        device_id: id,
    });

    Ok(Json(json!({ "ok": true })))
}

// --- Servicios por equipo (TCP, HTTP, HTTPS, TLS, DNS) ---

#[derive(Debug, Deserialize)]
pub struct CreateServiceRequest {
    pub name: String,
    pub service_type: String,
    pub target: String,
    pub expected_status: Option<i64>,
    pub expected_keyword: Option<String>,
    pub ssl_warn_days: Option<i64>,
    pub is_critical: Option<bool>,
}

pub async fn list_device_services(
    State(state): State<AppState>,
    user: AuthUser,
    Path(device_id): Path<String>,
) -> AppResult<Json<Vec<DeviceServiceRow>>> {
    user.require_permission("devices.view")?;
    let rows = sqlx::query_as::<_, DeviceServiceRow>(
        r#"
        SELECT id, device_id, name, service_type, target, expected_status, expected_keyword,
               ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
               ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at
        FROM device_services
        WHERE device_id = $1
        ORDER BY created_at ASC
        "#,
    )
    .bind(&device_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

pub async fn create_device_service(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(device_id): Path<String>,
    Json(payload): Json<CreateServiceRequest>,
) -> AppResult<Json<DeviceServiceRow>> {
    actor.require_permission("devices.operate")?;
    let dev = get_device_by_id(&state, &device_id).await?;
    if !matches!(
        payload.service_type.as_str(),
        "tcp" | "http" | "https" | "dns" | "tls" | "rtsp"
    ) {
        return Err(AppError::BadRequest(
            "Tipo de servicio inválido (tcp, http, https, dns, tls, rtsp)".into(),
        ));
    }
    if payload.name.trim().is_empty() || payload.target.trim().is_empty() {
        return Err(AppError::BadRequest("Nombre y objetivo del servicio requeridos".into()));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let ssl_warn = payload.ssl_warn_days.unwrap_or(15).clamp(1, 180);
    let is_critical = if payload.is_critical.unwrap_or(true) { 1 } else { 0 };

    sqlx::query(
        r#"
        INSERT INTO device_services (
            id, device_id, name, service_type, target, expected_status, expected_keyword,
            ssl_warn_days, is_critical, is_enabled, status, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, 'unknown', $10, $11)
        "#,
    )
    .bind(&id)
    .bind(&device_id)
    .bind(payload.name.trim())
    .bind(&payload.service_type)
    .bind(payload.target.trim())
    .bind(payload.expected_status)
    .bind(clean_opt(payload.expected_keyword))
    .bind(ssl_warn)
    .bind(is_critical)
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service.create",
        "device",
        Some(&device_id),
        &format!(
            "Añadió sonda {} '{}' ({}) en '{}'",
            payload.service_type.to_uppercase(),
            payload.name.trim(),
            payload.target.trim(),
            dev.display_name
        ),
        None,
        ip.as_deref(),
    )
    .await?;

    let _ = state
        .monitor_tx
        .try_send(MonitorCommand::CheckDeviceNow(device_id.clone()));

    let row = sqlx::query_as::<_, DeviceServiceRow>(
        r#"
        SELECT id, device_id, name, service_type, target, expected_status, expected_keyword,
               ssl_warn_days, is_critical, is_enabled, status, last_latency_ms, last_error,
               ssl_days_remaining, ssl_expires_at, ssl_subject, last_checked_at
        FROM device_services WHERE id = $1
        "#,
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(row))
}

pub async fn delete_device_service(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path((device_id, service_id)): Path<(String, String)>,
) -> AppResult<Json<Value>> {
    actor.require_permission("devices.operate")?;
    sqlx::query("DELETE FROM device_services WHERE id = $1 AND device_id = $2")
        .bind(&service_id)
        .bind(&device_id)
        .execute(&state.pool)
        .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service.delete",
        "device",
        Some(&device_id),
        "Eliminó sonda de servicio del equipo",
        Some(json!({ "service_id": service_id })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(json!({ "ok": true })))
}

// --- Generación de token para mon-red-agent ---

pub async fn generate_agent_token(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("devices.operate")?;
    let dev = get_device_by_id(&state, &id).await?;
    let raw_token = format!("mra_{}", generate_token());
    let token_hash = hash_token(&raw_token);
    let now = Utc::now();
    let now_str = now.to_rfc3339();
    let ttl_days = state.config.agent.token_ttl_days.max(1);
    let expires_at = (now + chrono::Duration::days(ttl_days)).to_rfc3339();

    sqlx::query(
        r#"
        UPDATE devices
        SET agent_token_hash = $1,
            agent_token_expires_at = $2,
            agent_token_bound_ip = NULL,
            updated_at = $3
        WHERE id = $4
        "#,
    )
    .bind(&token_hash)
    .bind(&expires_at)
    .bind(&now_str)
    .bind(&id)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "agent.token_generate",
        "device",
        Some(&id),
        &format!(
            "Generó/rotó token de agente para '{}' (vence {})",
            dev.display_name, expires_at
        ),
        None,
        ip.as_deref(),
    )
    .await?;

    let runtime = crate::runtime_info::agent_runtime(state.config.server.port);
    Ok(Json(json!({
        "device_id": id,
        "agent_token": raw_token,
        "expires_at": expires_at,
        "token_ttl_days": ttl_days,
        "bind_client_ip": state.config.agent.bind_client_ip,
        "install_cmd_windows": crate::runtime_info::windows_agent_command(
            state.config.server.port,
            &raw_token,
            dev.agent_interval_sec
        ),
        "server_url": runtime.server_url,
        "lan_ip": runtime.lan_ip,
        "agent_dir": runtime.agent_dir,
        "agent_exe": runtime.agent_exe
    })))
}

// --- Importación masiva CSV ---

#[derive(Debug, Deserialize)]
pub struct BulkImportRequest {
    pub csv_content: String,
}

pub async fn import_devices_csv(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<BulkImportRequest>,
) -> AppResult<Json<Value>> {
    actor.require_permission("devices.operate")?;
    let mut rdr = csv::ReaderBuilder::new()
        .flexible(true)
        .trim(csv::Trim::All)
        .from_reader(payload.csv_content.as_bytes());

    let mut created = 0usize;
    let mut skipped = 0usize;
    let mut errors: Vec<String> = Vec::new();
    let now = Utc::now().to_rfc3339();

    for (idx, rec_res) in rdr.records().enumerate() {
        let row_num = idx + 2;
        let Ok(rec) = rec_res else {
            errors.push(format!("Fila {}: formato CSV inválido", row_num));
            continue;
        };
        let display_name = rec.get(0).unwrap_or("").trim();
        let hostname = rec.get(1).unwrap_or(display_name).trim();
        let ip_addr = rec.get(2).unwrap_or("").trim();
        let device_type = rec.get(3).unwrap_or("workstation").trim().to_lowercase();
        let criticality = rec.get(4).unwrap_or("normal").trim().to_lowercase();
        let department = rec.get(5).map(|s| s.trim()).filter(|s| !s.is_empty());
        let site_name = rec.get(6).map(|s| s.trim()).filter(|s| !s.is_empty());
        let asset_tag = rec.get(7).map(|s| s.trim()).filter(|s| !s.is_empty());

        if display_name.is_empty() || ip_addr.parse::<IpAddr>().is_err() {
            errors.push(format!("Fila {}: nombre o IP inválida ('{}')", row_num, ip_addr));
            continue;
        }
        let dtype = if VALID_DEVICE_TYPES.contains(&device_type.as_str()) {
            device_type
        } else {
            "other".to_string()
        };
        let crit = if matches!(criticality.as_str(), "critical" | "high" | "normal") {
            criticality
        } else {
            "normal".to_string()
        };

        let id = Uuid::new_v4().to_string();
        let res = sqlx::query(
            r#"
            INSERT OR IGNORE INTO devices (
                id, asset_tag, hostname, display_name, device_type, ip_address,
                department, site_name, criticality, status, check_method, tcp_ports_json,
                check_interval_sec, fail_threshold, is_enabled, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'unknown', 'icmp_and_tcp', '[3389,445,22]', 30, 3, 1, $10, $11)
            "#,
        )
        .bind(&id)
        .bind(asset_tag)
        .bind(if hostname.is_empty() { display_name } else { hostname })
        .bind(display_name)
        .bind(&dtype)
        .bind(ip_addr)
        .bind(department)
        .bind(site_name)
        .bind(&crit)
        .bind(&now)
        .bind(&now)
        .execute(&state.pool)
        .await;

        match res {
            Ok(r) if r.rows_affected() > 0 => {
                let _ = sqlx::query(
                    "INSERT OR IGNORE INTO device_remote_access (device_id, rdp_enabled, rdp_port, ssh_enabled, ssh_port, updated_at) VALUES ($1, 1, 3389, 0, 22, $2)",
                )
                .bind(&id)
                .bind(&now)
                .execute(&state.pool)
                .await;
                created += 1;
            }
            Ok(_) => skipped += 1,
            Err(e) => errors.push(format!("Fila {}: {}", row_num, e)),
        }
    }

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "device.bulk_import",
        "device",
        None,
        &format!("Importación CSV masiva: {} creados, {} omitidos", created, skipped),
        Some(json!({ "created": created, "skipped": skipped, "errors": errors.len() })),
        ip.as_deref(),
    )
    .await?;

    state.emit(RealtimeEvent::InventoryUpdated {
        action: "bulk_import".into(),
        device_id: "".into(),
    });
    let _ = state.monitor_tx.try_send(MonitorCommand::CheckAllNow);

    Ok(Json(json!({
        "created": created,
        "skipped": skipped,
        "errors": errors
    })))
}

// --- Topología de Red ---

#[derive(Debug, Serialize)]
pub struct TopologyNode {
    pub id: String,
    pub display_name: String,
    pub ip_address: String,
    pub device_type: String,
    pub status: String,
    pub criticality: String,
    pub site_name: Option<String>,
    pub department: Option<String>,
    pub parent_device_id: Option<String>,
    pub last_latency_ms: Option<f64>,
    pub last_packet_loss_pct: Option<f64>,
    pub open_incidents: i64,
    pub open_incident_id: Option<String>,
    pub is_root_cause: bool,
}

#[derive(Debug, Serialize)]
pub struct TopologyEdge {
    pub source: String,
    pub target: String,
    pub status: String,
}

pub async fn get_topology(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Value>> {
    user.require_permission("topology.view")?;
    #[derive(sqlx::FromRow)]
    struct Row {
        id: String,
        display_name: String,
        ip_address: String,
        device_type: String,
        status: String,
        criticality: String,
        site_name: Option<String>,
        department: Option<String>,
        parent_device_id: Option<String>,
        last_latency_ms: Option<f64>,
        last_packet_loss_pct: Option<f64>,
        open_incidents: i64,
        open_incident_id: Option<String>,
        is_root_cause: bool,
    }

    // Cap de nodos para flotas grandes (multi-sede); el UI debe filtrar por sede si hace falta.
    const TOPOLOGY_MAX_NODES: i64 = 2000;
    let rows = sqlx::query_as::<_, Row>(
        r#"
        SELECT d.id, d.display_name, d.ip_address, d.device_type, d.status, d.criticality,
               d.site_name, d.department, d.parent_device_id, d.last_latency_ms,
               d.last_packet_loss_pct,
               (SELECT COUNT(*) FROM incidents i WHERE i.device_id = d.id AND i.status != 'resolved') as open_incidents,
               (SELECT i.id FROM incidents i WHERE i.device_id = d.id AND i.status != 'resolved'
                 ORDER BY CASE i.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, i.started_at DESC
                 LIMIT 1) as open_incident_id,
               EXISTS(
                    SELECT 1 FROM incidents i
                    WHERE i.device_id = d.id AND i.status != 'resolved'
                      AND (i.suppressed_children_count > 0 OR i.root_incident_id IS NULL)
                      AND i.incident_type IN ('device_down', 'device_degraded', 'interface_down')
               ) as is_root_cause
        FROM devices d
        WHERE d.is_enabled = 1
        ORDER BY d.device_type, d.display_name
        LIMIT $1
        "#,
    )
    .bind(TOPOLOGY_MAX_NODES)
    .fetch_all(&state.pool)
    .await?;

    let mut nodes = Vec::with_capacity(rows.len());
    let mut edges = Vec::new();

    for r in rows {
        if let Some(ref parent) = r.parent_device_id {
            edges.push(TopologyEdge {
                source: parent.clone(),
                target: r.id.clone(),
                status: r.status.clone(),
            });
        }
        nodes.push(TopologyNode {
            id: r.id,
            display_name: r.display_name,
            ip_address: r.ip_address,
            device_type: r.device_type,
            status: r.status,
            criticality: r.criticality,
            site_name: r.site_name,
            department: r.department,
            parent_device_id: r.parent_device_id,
            last_latency_ms: r.last_latency_ms,
            last_packet_loss_pct: r.last_packet_loss_pct,
            open_incidents: r.open_incidents,
            open_incident_id: r.open_incident_id,
            is_root_cause: r.is_root_cause,
        });
    }

    Ok(Json(json!({ "nodes": nodes, "edges": edges })))
}

pub async fn trigger_check_now(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("devices.operate")?;
    let _ = get_device_by_id(&state, &id).await?;
    let _ = state.monitor_tx.try_send(MonitorCommand::CheckDeviceNow(id.clone()));
    let _ = state.monitor_tx.try_send(MonitorCommand::PollSnmpNow(id));
    Ok(Json(json!({ "queued": true })))
}

pub async fn trigger_check_all(
    State(state): State<AppState>,
    actor: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("devices.operate")?;
    let _ = state.monitor_tx.try_send(MonitorCommand::CheckAllNow);
    Ok(Json(json!({ "queued": true })))
}

#[derive(Debug, Serialize)]
pub struct FleetOverview {
    pub total: i64,
    pub online: i64,
    pub degraded: i64,
    pub offline: i64,
    pub unreachable: i64,
    pub maintenance: i64,
    pub unknown: i64,
    pub avg_latency_ms: Option<f64>,
    pub open_incidents: i64,
    pub open_findings: i64,
    pub servers_total: i64,
    pub servers_online: i64,
    pub network_total: i64,
    pub network_online: i64,
    pub workstations_total: i64,
    pub workstations_online: i64,
}

pub async fn get_overview(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<FleetOverview>> {
    user.require_any_permission(&["overview.view", "noc.view"])?;
    #[derive(sqlx::FromRow)]
    struct AggRow {
        total: i64,
        online: i64,
        degraded: i64,
        offline: i64,
        unreachable: i64,
        maintenance: i64,
        unknown: i64,
        avg_latency_ms: Option<f64>,
        servers_total: i64,
        servers_online: i64,
        network_total: i64,
        network_online: i64,
        workstations_total: i64,
        workstations_online: i64,
    }

    let agg = sqlx::query_as::<_, AggRow>(
        r#"
        SELECT
          COUNT(*)::bigint AS total,
          COUNT(*) FILTER (WHERE status = 'online')::bigint AS online,
          COUNT(*) FILTER (WHERE status = 'degraded')::bigint AS degraded,
          COUNT(*) FILTER (WHERE status = 'offline')::bigint AS offline,
          COUNT(*) FILTER (WHERE status = 'unreachable')::bigint AS unreachable,
          COUNT(*) FILTER (WHERE status = 'maintenance')::bigint AS maintenance,
          COUNT(*) FILTER (WHERE status NOT IN ('online','degraded','offline','unreachable','maintenance'))::bigint AS unknown,
          AVG(last_latency_ms) FILTER (WHERE status IN ('online','degraded') AND last_latency_ms IS NOT NULL) AS avg_latency_ms,
          COUNT(*) FILTER (WHERE device_type = 'server')::bigint AS servers_total,
          COUNT(*) FILTER (WHERE device_type = 'server' AND status IN ('online','degraded'))::bigint AS servers_online,
          COUNT(*) FILTER (WHERE device_type IN ('router','switch','firewall','ap','ups','nas'))::bigint AS network_total,
          COUNT(*) FILTER (WHERE device_type IN ('router','switch','firewall','ap','ups','nas') AND status IN ('online','degraded'))::bigint AS network_online,
          COUNT(*) FILTER (WHERE device_type = 'workstation')::bigint AS workstations_total,
          COUNT(*) FILTER (WHERE device_type = 'workstation' AND status IN ('online','degraded'))::bigint AS workstations_online
        FROM devices
        WHERE is_enabled = 1
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    let mut ov = FleetOverview {
        total: agg.total,
        online: agg.online,
        degraded: agg.degraded,
        offline: agg.offline,
        unreachable: agg.unreachable,
        maintenance: agg.maintenance,
        unknown: agg.unknown,
        avg_latency_ms: agg.avg_latency_ms,
        open_incidents: 0,
        open_findings: 0,
        servers_total: agg.servers_total,
        servers_online: agg.servers_online,
        network_total: agg.network_total,
        network_online: agg.network_online,
        workstations_total: agg.workstations_total,
        workstations_online: agg.workstations_online,
    };

    let (open_inc,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM incidents WHERE status != 'resolved'")
            .fetch_one(&state.pool)
            .await?;
    ov.open_incidents = open_inc;

    let (open_find,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM network_findings WHERE status = 'open'")
            .fetch_one(&state.pool)
            .await?;
    ov.open_findings = open_find;

    Ok(Json(ov))
}
