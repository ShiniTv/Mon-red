pub mod ber;
pub mod v3;

use crate::agent::evaluate_metric_thresholds;
use crate::snmp::v3::{AuthProto, PrivProto, SnmpV3Creds};
use crate::alerts::{dispatch_incident_notifications, render_alert_message};
use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::state::{AppState, RealtimeEvent};
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use uuid::Uuid;

// OIDs estándar MIB-II, HOST-RESOURCES, IF-MIB, Printer-MIB, UPS-MIB y MikroTik
const OID_SYS_DESCR: &str = "1.3.6.1.2.1.1.1.0";
const OID_SYS_UPTIME: &str = "1.3.6.1.2.1.1.3.0";
const OID_SYS_NAME: &str = "1.3.6.1.2.1.1.5.0";
const OID_HR_PROCESSOR_LOAD: &str = "1.3.6.1.2.1.25.3.3.1.2";
const OID_HR_STORAGE_TYPE: &str = "1.3.6.1.2.1.25.2.3.1.2";
const OID_HR_STORAGE_ALLOC: &str = "1.3.6.1.2.1.25.2.3.1.4";
const OID_HR_STORAGE_SIZE: &str = "1.3.6.1.2.1.25.2.3.1.5";
const OID_HR_STORAGE_USED: &str = "1.3.6.1.2.1.25.2.3.1.6";
const HR_STORAGE_RAM: &str = "1.3.6.1.2.1.25.2.1.2";
const HR_STORAGE_FIXED_DISK: &str = "1.3.6.1.2.1.25.2.1.4";
const OID_IF_DESCR: &str = "1.3.6.1.2.1.2.2.1.2";
const OID_IF_SPEED: &str = "1.3.6.1.2.1.2.2.1.5";
const OID_IF_ADMIN: &str = "1.3.6.1.2.1.2.2.1.7";
const OID_IF_OPER: &str = "1.3.6.1.2.1.2.2.1.8";
const OID_IF_IN_OCTETS: &str = "1.3.6.1.2.1.2.2.1.10";
const OID_IF_OUT_OCTETS: &str = "1.3.6.1.2.1.2.2.1.16";
const OID_IF_IN_ERRORS: &str = "1.3.6.1.2.1.2.2.1.14";
const OID_IF_OUT_ERRORS: &str = "1.3.6.1.2.1.2.2.1.20";
// Printer-MIB (RFC 3805)
const OID_PRT_MARKER_MAX: &str = "1.3.6.1.2.1.43.11.1.1.8.1.1";
const OID_PRT_MARKER_LEVEL: &str = "1.3.6.1.2.1.43.11.1.1.9.1.1";
// UPS-MIB (RFC 1628)
const OID_UPS_BATTERY_STATUS: &str = "1.3.6.1.2.1.33.1.2.1.0";
const OID_UPS_EST_CHARGE_REM: &str = "1.3.6.1.2.1.33.1.2.4.0";
const OID_UPS_OUTPUT_SOURCE: &str = "1.3.6.1.2.1.33.1.4.1.0";
// MikroTik Health (temperatura / voltaje)
const OID_MIKROTIK_TEMP: &str = "1.3.6.1.4.1.14988.1.1.3.10.0";

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct SnmpProfileRow {
    pub id: String,
    pub name: String,
    pub version: String,
    pub community: Option<String>,
    pub v3_username: Option<String>,
    pub v3_auth_protocol: Option<String>,
    pub v3_priv_protocol: Option<String>,
    pub port: i64,
    pub timeout_ms: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateSnmpProfileRequest {
    pub name: String,
    pub version: Option<String>,
    pub community: Option<String>,
    pub v3_username: Option<String>,
    pub v3_auth_protocol: Option<String>,
    pub v3_auth_password: Option<String>,
    pub v3_priv_protocol: Option<String>,
    pub v3_priv_password: Option<String>,
    pub port: Option<i64>,
    pub timeout_ms: Option<i64>,
}

pub async fn list_snmp_profiles(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<SnmpProfileRow>>> {
    user.require_permission("settings.view")?;
    let mut rows = sqlx::query_as::<_, SnmpProfileRow>(
        "SELECT id, name, version, community, v3_username, v3_auth_protocol, v3_priv_protocol, port, timeout_ms, created_at, updated_at FROM snmp_profiles ORDER BY name ASC",
    )
    .fetch_all(&state.pool)
    .await?;
    for r in &mut rows {
        if r.community.as_deref().map(|s| !s.is_empty()).unwrap_or(false) {
            r.community = Some("••••••••".into());
        }
    }
    Ok(Json(rows))
}

pub async fn create_snmp_profile(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateSnmpProfileRequest>,
) -> AppResult<Json<SnmpProfileRow>> {
    actor.require_permission("settings.manage")?;
    let version = payload.version.unwrap_or_else(|| "v2c".into());
    if !matches!(version.as_str(), "v2c" | "v3") {
        return Err(AppError::BadRequest("Versión SNMP inválida (v2c o v3)".into()));
    }
    if version == "v2c" {
        let community = payload
            .community
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::BadRequest("Community SNMP requerida para v2c".into()))?;
        if community.eq_ignore_ascii_case("public") {
            return Err(AppError::BadRequest(
                "No se permite community 'public'; usa un valor propio".into(),
            ));
        }
    } else {
        let user = payload
            .v3_username
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::BadRequest("Usuario SNMPv3 requerido".into()))?;
        let _ = user;
        let proto = payload
            .v3_auth_protocol
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                AppError::BadRequest("Protocolo auth SNMPv3 requerido (md5, sha1, sha256)".into())
            })?;
        if !matches!(proto.to_ascii_lowercase().as_str(), "md5" | "sha1" | "sha" | "sha256") {
            return Err(AppError::BadRequest(
                "Protocolo auth SNMPv3 inválido (md5, sha1, sha256)".into(),
            ));
        }
        let pass = payload
            .v3_auth_password
            .as_deref()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::BadRequest("Contraseña auth SNMPv3 requerida".into()))?;
        if pass.len() < 8 {
            return Err(AppError::BadRequest(
                "Contraseña auth SNMPv3 debe tener al menos 8 caracteres".into(),
            ));
        }
        let priv_proto = payload
            .v3_priv_protocol
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(pp) = priv_proto {
            if PrivProto::parse(pp).is_none() {
                return Err(AppError::BadRequest(
                    "Protocolo priv SNMPv3 inválido (aes128 o des)".into(),
                ));
            }
            let priv_pass = payload
                .v3_priv_password
                .as_deref()
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::BadRequest("Contraseña priv SNMPv3 requerida".into()))?;
            if priv_pass.len() < 8 {
                return Err(AppError::BadRequest(
                    "Contraseña priv SNMPv3 debe tener al menos 8 caracteres".into(),
                ));
            }
        }
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let enc_comm = if version == "v2c" {
        let c = payload.community.as_deref().map(str::trim).unwrap_or("");
        Some(
            state
                .secret_box
                .encrypt_str(c)
                .map_err(|e| AppError::Internal(e.to_string()))?,
        )
    } else {
        None
    };
    let enc_v3_pass = if version == "v3" {
        let p = payload.v3_auth_password.as_deref().unwrap_or("");
        Some(
            state
                .secret_box
                .encrypt_str(p)
                .map_err(|e| AppError::Internal(e.to_string()))?,
        )
    } else {
        None
    };
    let enc_v3_priv = if version == "v3"
        && payload
            .v3_priv_protocol
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .is_some()
    {
        let p = payload.v3_priv_password.as_deref().unwrap_or("");
        Some(
            state
                .secret_box
                .encrypt_str(p)
                .map_err(|e| AppError::Internal(e.to_string()))?,
        )
    } else {
        None
    };
    let priv_proto_store = if version == "v3" {
        payload
            .v3_priv_protocol
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_ascii_lowercase())
    } else {
        None
    };

    sqlx::query(
        r#"
        INSERT INTO snmp_profiles (
            id, name, version, community, v3_username, v3_auth_protocol, v3_auth_password,
            v3_priv_protocol, v3_priv_password,
            port, timeout_ms, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        "#,
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(&version)
    .bind(&enc_comm)
    .bind(payload.v3_username.as_deref())
    .bind(payload.v3_auth_protocol.as_deref())
    .bind(&enc_v3_pass)
    .bind(priv_proto_store.as_deref())
    .bind(&enc_v3_priv)
    .bind(payload.port.unwrap_or(161).clamp(1, 65535))
    .bind(payload.timeout_ms.unwrap_or(2500).clamp(500, 15000))
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "snmp_profile.create",
        "snmp_profile",
        Some(&id),
        &format!("Creó perfil SNMP '{}' ({})", payload.name.trim(), version),
        None,
        ip.as_deref(),
    )
    .await?;

    let mut row = sqlx::query_as::<_, SnmpProfileRow>(
        "SELECT id, name, version, community, v3_username, v3_auth_protocol, v3_priv_protocol, port, timeout_ms, created_at, updated_at FROM snmp_profiles WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    if row.community.is_some() {
        row.community = Some("••••••••".into());
    }
    Ok(Json(row))
}

pub async fn delete_snmp_profile(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("settings.manage")?;
    sqlx::query("DELETE FROM snmp_profiles WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(sqlx::FromRow)]
struct TargetRow {
    id: String,
    display_name: String,
    device_type: String,
    department: Option<String>,
    ip_address: String,
    criticality: String,
    version: String,
    community: Option<String>,
    v3_username: Option<String>,
    v3_auth_protocol: Option<String>,
    v3_auth_password: Option<String>,
    v3_priv_protocol: Option<String>,
    v3_priv_password: Option<String>,
    port: i64,
    timeout_ms: i64,
}

enum SnmpSession {
    V2c(String),
    V3(SnmpV3Creds),
}

impl SnmpSession {
    async fn get(
        &self,
        ip: &str,
        port: u16,
        oids: &[&str],
        timeout: u64,
    ) -> anyhow::Result<Vec<(String, ber::SnmpValue)>> {
        match self {
            Self::V2c(community) => ber::snmp_get(ip, port, community, oids, timeout).await,
            Self::V3(creds) => v3::snmp_v3_get(ip, port, creds, oids, timeout).await,
        }
    }

    async fn walk(
        &self,
        ip: &str,
        port: u16,
        root: &str,
        max: usize,
        timeout: u64,
    ) -> anyhow::Result<Vec<(String, ber::SnmpValue)>> {
        match self {
            Self::V2c(community) => ber::snmp_walk(ip, port, community, root, max, timeout).await,
            Self::V3(creds) => v3::snmp_v3_walk(ip, port, creds, root, max, timeout).await,
        }
    }
}

/// Ejecuta un sondeo SNMP completo sobre un equipo y actualiza `device_metrics`, `device_interfaces` y umbrales.
pub async fn poll_device_snmp(state: &AppState, device_id: &str) {
    let row = sqlx::query_as::<_, TargetRow>(
        r#"
        SELECT d.id, d.display_name, d.device_type, d.department, d.ip_address, d.criticality,
               p.version, p.community, p.v3_username, p.v3_auth_protocol, p.v3_auth_password,
               p.v3_priv_protocol, p.v3_priv_password,
               p.port, p.timeout_ms
        FROM devices d
        JOIN snmp_profiles p ON p.id = d.snmp_profile_id
        WHERE d.id = $1 AND d.snmp_enabled = 1
        "#,
    )
    .bind(device_id)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    let Some(target) = row else {
        return;
    };

    let session = match build_snmp_session(state, &target) {
        Ok(s) => s,
        Err(err) => {
            tracing::warn!(
                "SNMP omitido en '{}': {}",
                target.display_name,
                err
            );
            return;
        }
    };
    let port = target.port as u16;
    let timeout = target.timeout_ms as u64;

    // 1. Datos base MIB-II
    let Ok(base_vbs) = session
        .get(
            &target.ip_address,
            port,
            &[OID_SYS_DESCR, OID_SYS_UPTIME, OID_SYS_NAME],
            timeout,
        )
        .await
    else {
        return;
    };

    let mut sys_descr: Option<String> = None;
    let mut uptime_sec: Option<i64> = None;
    let mut sys_name: Option<String> = None;
    for (oid, val) in base_vbs {
        if oid == OID_SYS_DESCR {
            sys_descr = val.as_string();
        } else if oid == OID_SYS_UPTIME {
            uptime_sec = val.as_i64().map(|ticks| ticks / 100);
        } else if oid == OID_SYS_NAME {
            sys_name = val.as_string();
        }
    }

    // 2. CPU promedio (HOST-RESOURCES-MIB)
    let cpu_pct = match session
        .walk(
            &target.ip_address,
            port,
            OID_HR_PROCESSOR_LOAD,
            16,
            timeout,
        )
        .await
    {
        Ok(list) if !list.is_empty() => {
            let vals: Vec<f64> = list
                .iter()
                .filter_map(|(_, v)| v.as_i64().map(|n| n as f64))
                .collect();
            if vals.is_empty() {
                None
            } else {
                Some((vals.iter().sum::<f64>() / vals.len() as f64 * 10.0).round() / 10.0)
            }
        }
        _ => None,
    };

    // 3. RAM / disco (HOST-RESOURCES-MIB hrStorage)
    let (mem_pct, disk_max_pct) =
        poll_hr_storage(&session, &target.ip_address, port, timeout).await;

    // 4. Temperatura (MikroTik)
    let temp_c = session
        .get(&target.ip_address, port, &[OID_MIKROTIK_TEMP], timeout)
        .await
        .ok()
        .and_then(|v| v.into_iter().next())
        .and_then(|(_, val)| val.as_i64())
        .filter(|&t| t > 0 && t < 1500)
        .map(|t| if t > 150 { (t as f64) / 10.0 } else { t as f64 });

    // 5. Tóner de impresora (Printer-MIB)
    let mut toner_pct: Option<f64> = None;
    if matches!(target.device_type.as_str(), "printer" | "fiscal_printer") {
        if let Ok(vbs) = session
            .get(
                &target.ip_address,
                port,
                &[OID_PRT_MARKER_MAX, OID_PRT_MARKER_LEVEL],
                timeout,
            )
            .await
        {
            let max_v = vbs.get(0).and_then(|(_, v)| v.as_i64()).unwrap_or(0);
            let cur_v = vbs.get(1).and_then(|(_, v)| v.as_i64()).unwrap_or(-1);
            if max_v > 0 && cur_v >= 0 {
                toner_pct = Some(((cur_v as f64 / max_v as f64) * 100.0 * 10.0).round() / 10.0);
            }
        }
    }

    // 6. UPS (UPS-MIB)
    let mut battery_pct: Option<f64> = None;
    let mut power_status: Option<String> = None;
    if target.device_type == "ups" {
        if let Ok(vbs) = session
            .get(
                &target.ip_address,
                port,
                &[OID_UPS_BATTERY_STATUS, OID_UPS_EST_CHARGE_REM, OID_UPS_OUTPUT_SOURCE],
                timeout,
            )
            .await
        {
            if let Some(chg) = vbs.get(1).and_then(|(_, v)| v.as_i64()) {
                if (0..=100).contains(&chg) {
                    battery_pct = Some(chg as f64);
                }
            }
            if let Some(src) = vbs.get(2).and_then(|(_, v)| v.as_i64()) {
                power_status = Some(
                    match src {
                        3 => "normal_ac",
                        5 => "on_battery",
                        4 => "bypass",
                        _ => "other",
                    }
                    .to_string(),
                );
            }
        }
    }

    // 7. Interfaces de red (IF-MIB) para routers, switches, firewalls, APs y servidores
    if matches!(
        target.device_type.as_str(),
        "router" | "switch" | "firewall" | "ap" | "server" | "nas"
    ) {
        poll_interfaces_snmp(state, &target, port, &session, timeout).await;
    }

    let now_str = Utc::now().to_rfc3339();
    let payload = json!({
        "sys_descr": sys_descr,
        "sys_name": sys_name,
    });

    let _ = sqlx::query(
        r#"
        INSERT INTO device_metrics (
            device_id, source, collected_at, cpu_pct, mem_pct, disk_max_pct, uptime_sec, temp_c,
            toner_pct, battery_pct, power_status, payload_json
        ) VALUES ($1, 'snmp', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        "#,
    )
    .bind(&target.id)
    .bind(&now_str)
    .bind(cpu_pct)
    .bind(mem_pct)
    .bind(disk_max_pct)
    .bind(uptime_sec)
    .bind(temp_c)
    .bind(toner_pct)
    .bind(battery_pct)
    .bind(&power_status)
    .bind(payload.to_string())
    .execute(&state.pool)
    .await;

    // Actualizar os_info con sysDescr si estaba vacío
    if let Some(ref descr) = sys_descr {
        let short_descr: String = descr.chars().take(120).collect();
        let _ = sqlx::query(
            "UPDATE devices SET os_info = COALESCE(os_info, $1) WHERE id = $2",
        )
        .bind(&short_descr)
        .bind(&target.id)
        .execute(&state.pool)
        .await;
    }

    // Evaluar umbrales SNMP y UPS en batería
    evaluate_metric_thresholds(
        state,
        &target.id,
        &target.display_name,
        &target.ip_address,
        &target.device_type,
        target.department.as_deref(),
        &target.criticality,
        cpu_pct,
        mem_pct,
        disk_max_pct,
        temp_c,
        toner_pct,
        battery_pct,
        power_status.as_deref(),
    )
    .await;

    state.emit(RealtimeEvent::MetricsUpdated {
        device_id: target.id,
        source: "snmp".into(),
        cpu_pct,
        mem_pct,
        disk_max_pct,
    });
}

async fn poll_hr_storage(
    session: &SnmpSession,
    ip: &str,
    port: u16,
    timeout: u64,
) -> (Option<f64>, Option<f64>) {
    let types = walk_index_oid_map(session, ip, port, OID_HR_STORAGE_TYPE, 64, timeout).await;
    if types.is_empty() {
        return (None, None);
    }
    let alloc = walk_index_map(session, ip, port, OID_HR_STORAGE_ALLOC, 64, timeout).await;
    let size = walk_index_map(session, ip, port, OID_HR_STORAGE_SIZE, 64, timeout).await;
    let used = walk_index_map(session, ip, port, OID_HR_STORAGE_USED, 64, timeout).await;

    let mut best_ram: Option<(f64, f64)> = None; // (bytes, pct)
    let mut disk_max_pct: Option<f64> = None;

    for (idx, type_oid) in &types {
        let normalized = type_oid.trim_start_matches('.');
        let is_ram = normalized == HR_STORAGE_RAM || normalized.ends_with(".2.1.2");
        let is_disk = normalized == HR_STORAGE_FIXED_DISK || normalized.ends_with(".2.1.4");
        if !is_ram && !is_disk {
            continue;
        }

        let units = (*alloc.get(idx).unwrap_or(&1)).max(1) as f64;
        let sz = *size.get(idx).unwrap_or(&0) as f64;
        let us = *used.get(idx).unwrap_or(&0) as f64;
        if sz <= 0.0 {
            continue;
        }
        let pct = ((us / sz) * 100.0 * 10.0).round() / 10.0;
        if !(0.0..=100.0).contains(&pct) {
            continue;
        }

        if is_ram {
            let bytes = sz * units;
            best_ram = Some(match best_ram {
                Some((b, p)) if b >= bytes => (b, p),
                _ => (bytes, pct),
            });
        }
        if is_disk {
            disk_max_pct = Some(match disk_max_pct {
                Some(prev) => prev.max(pct),
                None => pct,
            });
        }
    }

    (best_ram.map(|(_, p)| p), disk_max_pct)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkChange {
    Down,
    Recovered,
}

/// Solo un puerto que estaba operativo y pasa a caído abre incidente.
/// La primera lectura no alerta: un puerto que ya estaba abajo no es un corte nuevo.
pub fn link_change(name: &str, prev_oper: Option<&str>, admin: &str, oper: &str) -> Option<LinkChange> {
    if ignored_interface(name) {
        return None;
    }
    let prev = prev_oper?;
    if admin == "up" && oper == "down" && prev == "up" {
        Some(LinkChange::Down)
    } else if prev != "up" && (oper == "up" || admin != "up") {
        Some(LinkChange::Recovered)
    } else {
        None
    }
}

fn ignored_interface(name: &str) -> bool {
    let n = name.trim().to_ascii_lowercase();
    n.is_empty()
        || n == "lo"
        || n == "lo0"
        || n == "null"
        || n == "null0"
        || n == "nu0"
        || n.contains("loopback")
}

fn build_snmp_session(state: &AppState, target: &TargetRow) -> anyhow::Result<SnmpSession> {
    if target.version == "v3" {
        let user = target
            .v3_username
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| anyhow::anyhow!("Falta usuario SNMPv3"))?;
        let proto = target
            .v3_auth_protocol
            .as_deref()
            .and_then(AuthProto::parse)
            .ok_or_else(|| anyhow::anyhow!("Protocolo de auth SNMPv3 inválido (md5, sha1, sha256)"))?;
        let pass_enc = target
            .v3_auth_password
            .as_deref()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| anyhow::anyhow!("Falta contraseña de auth SNMPv3"))?;
        let pass = state.secret_box.decrypt_secret(pass_enc)?;
        let privacy = target
            .v3_priv_protocol
            .as_deref()
            .and_then(PrivProto::parse);
        let priv_password = if privacy.is_some() {
            let enc = target
                .v3_priv_password
                .as_deref()
                .filter(|s| !s.is_empty())
                .ok_or_else(|| anyhow::anyhow!("Falta contraseña priv SNMPv3"))?;
            Some(state.secret_box.decrypt_secret(enc)?)
        } else {
            None
        };
        Ok(SnmpSession::V3(SnmpV3Creds {
            username: user.to_string(),
            auth: proto,
            auth_password: pass,
            privacy,
            priv_password,
        }))
    } else {
        let community = target
            .community
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                anyhow::anyhow!("Falta la comunidad SNMP v2c (ya no se usa 'public' por defecto)")
            })?;
        let plain = state.secret_box.decrypt_secret(community)?;
        Ok(SnmpSession::V2c(plain))
    }
}

async fn poll_interfaces_snmp(
    state: &AppState,
    target: &TargetRow,
    port: u16,
    session: &SnmpSession,
    timeout: u64,
) {
    let ip = target.ip_address.as_str();
    let device_id = target.id.as_str();
    let Ok(descrs) = session.walk(ip, port, OID_IF_DESCR, 48, timeout).await else {
        return;
    };
    if descrs.is_empty() {
        return;
    }

    let speeds = walk_index_map(session, ip, port, OID_IF_SPEED, 48, timeout).await;
    let admins = walk_index_map(session, ip, port, OID_IF_ADMIN, 48, timeout).await;
    let opers = walk_index_map(session, ip, port, OID_IF_OPER, 48, timeout).await;
    let in_octs = walk_index_map(session, ip, port, OID_IF_IN_OCTETS, 48, timeout).await;
    let out_octs = walk_index_map(session, ip, port, OID_IF_OUT_OCTETS, 48, timeout).await;
    let in_errs = walk_index_map(session, ip, port, OID_IF_IN_ERRORS, 48, timeout).await;
    let out_errs = walk_index_map(session, ip, port, OID_IF_OUT_ERRORS, 48, timeout).await;

    let now = Utc::now();
    let now_str = now.to_rfc3339();

    for (oid, val) in descrs {
        let Some(if_index) = oid.rsplit('.').next().and_then(|s| s.parse::<i64>().ok()) else {
            continue;
        };
        let name = val.as_string().unwrap_or_else(|| format!("if{}", if_index));
        let speed = speeds.get(&if_index).copied();
        let admin = match admins.get(&if_index).copied().unwrap_or(1) {
            1 => "up",
            2 => "down",
            _ => "testing",
        };
        let oper = match opers.get(&if_index).copied().unwrap_or(2) {
            1 => "up",
            2 => "down",
            _ => "other",
        };
        let cur_in = in_octs.get(&if_index).copied();
        let cur_out = out_octs.get(&if_index).copied();
        let err_in = in_errs.get(&if_index).copied().unwrap_or(0);
        let err_out = out_errs.get(&if_index).copied().unwrap_or(0);

        // Calcular bps respecto a la muestra previa
        #[derive(sqlx::FromRow)]
        struct PrevIf {
            last_in_octets: Option<i64>,
            last_out_octets: Option<i64>,
            oper_status: String,
            updated_at: String,
        }
        let prev = sqlx::query_as::<_, PrevIf>(
            "SELECT last_in_octets, last_out_octets, oper_status, updated_at FROM device_interfaces WHERE device_id = $1 AND if_index = $2",
        )
        .bind(device_id)
        .bind(if_index)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();

        let prev_oper = prev.as_ref().map(|p| p.oper_status.clone());
        let (in_bps, out_bps) = if let Some(p) = prev {
            let dt_sec = DateTime::parse_from_rfc3339(&p.updated_at)
                .ok()
                .map(|t| (now - t.with_timezone(&Utc)).num_seconds().max(1) as f64)
                .unwrap_or(60.0);
            let calc = |cur: Option<i64>, old: Option<i64>| -> Option<f64> {
                let (c, o) = (cur?, old?);
                if c >= o {
                    Some((((c - o) as f64 * 8.0) / dt_sec).round())
                } else {
                    None
                }
            };
            (calc(cur_in, p.last_in_octets), calc(cur_out, p.last_out_octets))
        } else {
            (None, None)
        };

        let saved = sqlx::query(
            r#"
            INSERT INTO device_interfaces (
                device_id, if_index, name, descr, admin_status, oper_status, speed_bps,
                in_bps, out_bps, in_errors, out_errors, last_in_octets, last_out_octets, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            ON CONFLICT(device_id, if_index) DO UPDATE SET
                name = excluded.name,
                admin_status = excluded.admin_status,
                oper_status = excluded.oper_status,
                speed_bps = excluded.speed_bps,
                in_bps = COALESCE(excluded.in_bps, device_interfaces.in_bps),
                out_bps = COALESCE(excluded.out_bps, device_interfaces.out_bps),
                in_errors = excluded.in_errors,
                out_errors = excluded.out_errors,
                last_in_octets = excluded.last_in_octets,
                last_out_octets = excluded.last_out_octets,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(device_id)
        .bind(if_index)
        .bind(&name)
        .bind(&name)
        .bind(admin)
        .bind(oper)
        .bind(speed)
        .bind(in_bps)
        .bind(out_bps)
        .bind(err_in)
        .bind(err_out)
        .bind(cur_in)
        .bind(cur_out)
        .bind(&now_str)
        .execute(&state.pool)
        .await;
        if saved.is_ok() {
            sync_interface_incident(state, target, if_index, &name, admin, oper, speed, prev_oper.as_deref(), &now_str).await;
        }
    }
}

async fn sync_interface_incident(
    state: &AppState,
    target: &TargetRow,
    if_index: i64,
    name: &str,
    admin: &str,
    oper: &str,
    speed: Option<i64>,
    prev_oper: Option<&str>,
    now_str: &str,
) {
    let Some(change) = link_change(name, prev_oper, admin, oper) else {
        return;
    };
    let marker = format!("[if {if_index}]");
    let like = format!("%{marker}");
    match change {
        LinkChange::Down => {
            let existing: Option<(String,)> = sqlx::query_as(
                "SELECT id FROM incidents WHERE device_id = $1 AND incident_type = 'interface_down' AND status != 'resolved' AND title LIKE $2 LIMIT 1",
            )
            .bind(&target.id)
            .bind(&like)
            .fetch_optional(&state.pool)
            .await
            .ok()
            .flatten();
            if existing.is_some() {
                return;
            }
            let short_name: String = name.chars().take(80).collect();
            let title = format!(
                "Enlace caído: {short_name} en {} {marker}",
                target.display_name
            );
            let severity = if matches!(target.criticality.as_str(), "critical" | "high" | "normal") {
                target.criticality.as_str()
            } else {
                "warning"
            };
            let inc_id = Uuid::new_v4().to_string();
            let details = json!({
                "if_index": if_index,
                "name": name,
                "admin_status": admin,
                "oper_status": oper,
                "speed_bps": speed,
            });
            let inserted = sqlx::query(
                r#"
                INSERT INTO incidents (id, device_id, incident_type, severity, status, title, details_json, escalation_level, last_notified_at, started_at)
                VALUES ($1, $2, 'interface_down', $3, 'open', $4, $5, 1, $6, $7)
                "#,
            )
            .bind(&inc_id)
            .bind(&target.id)
            .bind(severity)
            .bind(&title)
            .bind(details.to_string())
            .bind(now_str)
            .bind(now_str)
            .execute(&state.pool)
            .await;
            if inserted.is_err() {
                return;
            }
            state.emit(RealtimeEvent::IncidentCreated {
                incident_id: inc_id.clone(),
                device_id: target.id.clone(),
                device_name: target.display_name.clone(),
                incident_type: "interface_down".into(),
                severity: severity.into(),
                title: title.clone(),
                started_at: now_str.to_string(),
            });
            let mut vars: HashMap<&str, String> = HashMap::new();
            vars.insert("device", target.display_name.clone());
            vars.insert("ip", target.ip_address.clone());
            vars.insert("interface", short_name.to_string());
            vars.insert("detail", format!("Puerto {short_name} oper=down"));
            let (subject, body) =
                render_alert_message(&state.pool, "interface_down", None, &vars).await;
            dispatch_incident_notifications(
                state,
                Some(&inc_id),
                "interface_down",
                Some(target.device_type.as_str()),
                target.department.as_deref(),
                severity,
                &subject,
                &body,
            )
            .await;
            if let Err(err) = record_audit(
                &state.pool,
                None,
                "sistema",
                "incident.interface_down",
                "incident",
                Some(&inc_id),
                &title,
                Some(details),
                None,
            )
            .await
            {
                tracing::error!("No se pudo escribir la bitácora del enlace caído: {err}");
            }
        }
        LinkChange::Recovered => {
            let open: Vec<(String,)> = sqlx::query_as(
                "SELECT id FROM incidents WHERE device_id = $1 AND incident_type = 'interface_down' AND status != 'resolved' AND title LIKE $2",
            )
            .bind(&target.id)
            .bind(&like)
            .fetch_all(&state.pool)
            .await
            .unwrap_or_default();
            for (inc_id,) in open {
                let _ = sqlx::query(
                    "UPDATE incidents SET status = 'resolved', resolved_at = $1, resolution_note = 'El enlace volvió a estar operativo' WHERE id = $2",
                )
                .bind(now_str)
                .bind(&inc_id)
                .execute(&state.pool)
                .await;
                state.emit(RealtimeEvent::IncidentUpdated {
                    incident_id: inc_id,
                    device_id: target.id.clone(),
                    status: "resolved".into(),
                });
            }
        }
    }
}

async fn walk_index_map(
    session: &SnmpSession,
    ip: &str,
    port: u16,
    root: &str,
    max: usize,
    timeout: u64,
) -> HashMap<i64, i64> {
    let mut map = HashMap::new();
    if let Ok(list) = session.walk(ip, port, root, max, timeout).await {
        for (oid, val) in list {
            if let (Some(idx), Some(n)) = (
                oid.rsplit('.').next().and_then(|s| s.parse::<i64>().ok()),
                val.as_i64(),
            ) {
                map.insert(idx, n);
            }
        }
    }
    map
}

async fn walk_index_oid_map(
    session: &SnmpSession,
    ip: &str,
    port: u16,
    root: &str,
    max: usize,
    timeout: u64,
) -> HashMap<i64, String> {
    let mut map = HashMap::new();
    if let Ok(list) = session.walk(ip, port, root, max, timeout).await {
        for (oid, val) in list {
            if let (Some(idx), Some(type_oid)) = (
                oid.rsplit('.').next().and_then(|s| s.parse::<i64>().ok()),
                val.as_oid_string(),
            ) {
                map.insert(idx, type_oid);
            }
        }
    }
    map
}

#[cfg(test)]
mod tests {
    use super::{link_change, LinkChange};

    #[test]
    fn first_sight_and_loopback_stay_quiet() {
        assert_eq!(link_change("ether1", None, "up", "down"), None);
        assert_eq!(link_change("lo", Some("up"), "up", "down"), None);
        assert_eq!(link_change("Loopback0", Some("up"), "up", "down"), None);
    }

    #[test]
    fn up_to_down_opens_and_return_closes() {
        assert_eq!(
            link_change("ether1", Some("up"), "up", "down"),
            Some(LinkChange::Down)
        );
        assert_eq!(
            link_change("ether1", Some("down"), "up", "up"),
            Some(LinkChange::Recovered)
        );
        assert_eq!(
            link_change("ether1", Some("down"), "down", "down"),
            Some(LinkChange::Recovered)
        );
        assert_eq!(link_change("ether1", Some("up"), "down", "down"), None);
        assert_eq!(link_change("ether1", Some("down"), "up", "down"), None);
    }
}
