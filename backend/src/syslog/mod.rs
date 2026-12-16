use crate::alerts::{dispatch_incident_notifications, render_alert_message};
use std::collections::HashMap;
use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::AppResult;
use crate::state::{AppState, RealtimeEvent};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::net::UdpSocket;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct SyslogEventRow {
    pub id: i64,
    pub received_at: String,
    pub source_ip: String,
    pub device_id: Option<String>,
    pub facility: i64,
    pub severity: i64,
    pub severity_label: String,
    pub hostname: Option<String>,
    pub app_name: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct SyslogRuleRow {
    pub id: String,
    pub name: String,
    pub pattern: String,
    pub max_severity: i64,
    pub alert_criticality: String,
    pub is_enabled: i64,
    pub created_at: String,
}

pub fn severity_to_label(sev: u8) -> &'static str {
    match sev {
        0 => "emerg",
        1 => "alert",
        2 => "crit",
        3 => "err",
        4 => "warning",
        5 => "notice",
        6 => "info",
        _ => "debug",
    }
}

pub fn parse_syslog_packet(raw: &str) -> (u8, u8, Option<String>, Option<String>, String) {
    let trimmed = raw.trim();
    let (facility, severity, body) = if let Some(rest) = trimmed.strip_prefix('<') {
        if let Some(close) = rest.find('>') {
            if let Ok(pri) = rest[..close].parse::<u16>() {
                let fac = (pri / 8) as u8;
                let sev = (pri % 8) as u8;
                (fac, sev, rest[close + 1..].trim())
            } else {
                (1u8, 6u8, trimmed)
            }
        } else {
            (1u8, 6u8, trimmed)
        }
    } else {
        (1u8, 6u8, trimmed)
    };

    // Extraer app_name: message si existe prefijo clásico "app: msg"
    let mut app_name: Option<String> = None;
    let mut message = body.to_string();
    if let Some((prefix, msg)) = body.split_once(": ") {
        let last_tok = prefix.split_whitespace().last().unwrap_or("");
        if !last_tok.is_empty() && last_tok.len() <= 40 {
            app_name = Some(last_tok.to_string());
            message = msg.to_string();
        }
    }

    (facility, severity, None, app_name, message)
}

pub fn spawn_syslog_receiver(state: AppState) {
    if !state.config.syslog.enabled {
        return;
    }
    let port = state.config.syslog.udp_port;
    tokio::spawn(async move {
        let addr = format!("0.0.0.0:{}", port);
        let sock = match UdpSocket::bind(&addr).await {
            Ok(s) => s,
            Err(e) => {
                tracing::warn!(
                    "No se pudo iniciar receptor Syslog UDP en {}: {} (puedes cambiar syslog.udp_port en mon-red.toml)",
                    addr,
                    e
                );
                return;
            }
        };
        if state.config.syslog.allowed_sources.is_empty() {
            tracing::warn!(
                "Syslog UDP en {} sin allowlist (allowed_sources=[]): cualquier host puede inundar el receptor",
                addr
            );
        } else {
            tracing::info!(
                "Receptor Syslog UDP activo en {} ({} orígenes permitidos)",
                addr,
                state.config.syslog.allowed_sources.len()
            );
        }

        let mut buf = vec![0u8; 4096];
        loop {
            let Ok((n, peer)) = sock.recv_from(&mut buf).await else {
                continue;
            };
            let source_ip = peer.ip().to_string();
            if !syslog_source_allowed(&state.config.syslog.allowed_sources, peer.ip()) {
                tracing::debug!("Syslog ignorado desde {} (fuera de allowlist)", source_ip);
                continue;
            }
            let raw = String::from_utf8_lossy(&buf[..n]).to_string();
            let st = state.clone();
            tokio::spawn(async move {
                handle_syslog_message(&st, &source_ip, &raw).await;
            });
        }
    });
}

fn syslog_source_allowed(allow: &[String], ip: std::net::IpAddr) -> bool {
    if allow.is_empty() {
        return true;
    }
    allow.iter().any(|entry| {
        let e = entry.trim();
        if e.is_empty() {
            return false;
        }
        if let Ok(net) = e.parse::<ipnet::IpNet>() {
            return net.contains(&ip);
        }
        e.parse::<std::net::IpAddr>()
            .map(|a| a == ip)
            .unwrap_or(false)
    })
}

async fn handle_syslog_message(state: &AppState, source_ip: &str, raw: &str) {
    let (facility, severity, hostname, app_name, message) = parse_syslog_packet(raw);
    let sev_label = severity_to_label(severity);
    let now = Utc::now().to_rfc3339();

    let dev_match: Option<(String, String, String, Option<String>)> = sqlx::query_as(
        "SELECT id, display_name, device_type, department FROM devices WHERE ip_address = $1 LIMIT 1",
    )
    .bind(source_ip)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    let device_id = dev_match.as_ref().map(|d| d.0.clone());

    let insert = sqlx::query_scalar::<_, i64>(
        r#"
        INSERT INTO syslog_events (received_at, source_ip, device_id, facility, severity, severity_label, hostname, app_name, message)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id
        "#,
    )
    .bind(&now)
    .bind(source_ip)
    .bind(&device_id)
    .bind(facility as i64)
    .bind(severity as i64)
    .bind(sev_label)
    .bind(hostname.as_deref().or(dev_match.as_ref().map(|d| d.1.as_str())))
    .bind(&app_name)
    .bind(&message)
    .fetch_optional(&state.pool)
    .await;

    if let Ok(Some(event_id)) = insert {
        state.emit(RealtimeEvent::SyslogEvent {
            id: event_id,
            received_at: now.clone(),
            source_ip: source_ip.to_string(),
            device_id: device_id.clone(),
            facility: facility as i64,
            severity: severity as i64,
            severity_label: sev_label.to_string(),
            hostname: hostname
                .clone()
                .or_else(|| dev_match.as_ref().map(|d| d.1.clone())),
            app_name: app_name.clone(),
            message: message.clone(),
        });
    }

    // Evaluar reglas de alerta Syslog
    let rules = sqlx::query_as::<_, SyslogRuleRow>(
        "SELECT id, name, pattern, max_severity, alert_criticality, is_enabled, created_at FROM syslog_rules WHERE is_enabled = 1",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    let msg_lower = message.to_lowercase();
    for rule in rules {
        let sev_ok = (severity as i64) <= rule.max_severity;
        let pat_ok = rule.pattern.trim().is_empty()
            || msg_lower.contains(&rule.pattern.trim().to_lowercase());
        if sev_ok && pat_ok {
            let label_host = dev_match
                .as_ref()
                .map(|d| format!("{} ({})", d.1, source_ip))
                .unwrap_or_else(|| source_ip.to_string());

            state.emit(RealtimeEvent::SyslogAlert {
                source_ip: source_ip.to_string(),
                severity: rule.alert_criticality.clone(),
                message: format!("[{}] {}: {}", rule.name, label_host, message),
            });

            let incident_id = if let Some((dev_id, dev_name, _, _)) = &dev_match {
                match upsert_syslog_incident(
                    state,
                    dev_id,
                    dev_name,
                    source_ip,
                    &rule.name,
                    &rule.alert_criticality,
                    sev_label,
                    &message,
                    &app_name,
                )
                .await
                {
                    Ok(id) => Some(id),
                    Err(err) => {
                        tracing::warn!("No se pudo abrir el incidente de syslog: {err}");
                        None
                    }
                }
            } else {
                None
            };

            let mut vars: HashMap<&str, String> = HashMap::new();
            vars.insert("device", label_host.clone());
            vars.insert("ip", source_ip.to_string());
            vars.insert("rule", rule.name.clone());
            vars.insert(
                "detail",
                format!("Severidad {sev_label} ({severity}): {message}"),
            );
            let (subject, body) =
                render_alert_message(&state.pool, "syslog_alert", None, &vars).await;
            dispatch_incident_notifications(
                state,
                incident_id.as_deref(),
                "syslog_alert",
                dev_match.as_ref().map(|d| d.2.as_str()),
                dev_match.as_ref().and_then(|d| d.3.as_deref()),
                &rule.alert_criticality,
                &subject,
                &body,
            )
            .await;
            break;
        }
    }
}

async fn upsert_syslog_incident(
    state: &AppState,
    device_id: &str,
    device_name: &str,
    source_ip: &str,
    rule_name: &str,
    criticality: &str,
    sev_label: &str,
    message: &str,
    app_name: &Option<String>,
) -> Result<String, sqlx::Error> {
    let existing: Option<(String, String)> = sqlx::query_as(
        "SELECT id, status FROM incidents WHERE device_id = $1 AND incident_type = 'syslog_alert' AND status != 'resolved' LIMIT 1",
    )
    .bind(device_id)
    .fetch_optional(&state.pool)
    .await?;

    let details = json!({
        "rule": rule_name,
        "message": message,
        "severity_label": sev_label,
        "source_ip": source_ip,
        "app_name": app_name,
    })
    .to_string();

    let mut title = format!("Syslog {rule_name} en {device_name} ({source_ip})");
    if title.chars().count() > 180 {
        title = title.chars().take(180).collect();
    }
    let now = Utc::now().to_rfc3339();

    if let Some((id, status)) = existing {
        sqlx::query("UPDATE incidents SET title = $1, details_json = $2 WHERE id = $3")
            .bind(&title)
            .bind(&details)
            .bind(&id)
            .execute(&state.pool)
            .await?;
        state.emit(RealtimeEvent::IncidentUpdated {
            incident_id: id.clone(),
            device_id: device_id.to_string(),
            status,
        });
        return Ok(id);
    }

    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"
        INSERT INTO incidents (id, device_id, incident_type, severity, status, title, details_json, escalation_level, last_notified_at, started_at)
        VALUES ($1, $2, 'syslog_alert', $3, 'open', $4, $5, 1, $6, $7)
        "#,
    )
    .bind(&id)
    .bind(device_id)
    .bind(criticality)
    .bind(&title)
    .bind(&details)
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    state.emit(RealtimeEvent::IncidentUpdated {
        incident_id: id.clone(),
        device_id: device_id.to_string(),
        status: "open".into(),
    });
    Ok(id)
}

#[derive(Debug, Deserialize)]
pub struct SyslogQuery {
    pub search: Option<String>,
    pub max_severity: Option<i64>,
    pub source_ip: Option<String>,
    pub limit: Option<i64>,
}

pub async fn list_syslog_events(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<SyslogQuery>,
) -> AppResult<Json<Vec<SyslogEventRow>>> {
    user.require_permission("syslog.view")?;
    let limit = q.limit.unwrap_or(150).clamp(1, 500);
    let pat = q.search.as_deref().map(|s| format!("%{}%", s.trim()));

    let rows = sqlx::query_as::<_, SyslogEventRow>(
        r#"
        SELECT id, received_at, source_ip, device_id, facility, severity, severity_label,
               hostname, app_name, message
        FROM syslog_events
        WHERE ($1 IS NULL OR severity <= $1)
          AND ($2 IS NULL OR source_ip = $2)
          AND ($3 IS NULL OR message LIKE $3 OR source_ip LIKE $3 OR app_name LIKE $3 OR hostname LIKE $3)
        ORDER BY id DESC
        LIMIT $4
        "#,
    )
    .bind(q.max_severity)
    .bind(q.source_ip.as_deref())
    .bind(pat.as_deref())
    .bind(limit)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct CreateSyslogRuleRequest {
    pub name: String,
    pub pattern: String,
    pub max_severity: Option<i64>,
    pub alert_criticality: Option<String>,
}

pub async fn list_syslog_rules(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<SyslogRuleRow>>> {
    user.require_permission("syslog.view")?;
    let rows = sqlx::query_as::<_, SyslogRuleRow>(
        "SELECT id, name, pattern, max_severity, alert_criticality, is_enabled, created_at FROM syslog_rules ORDER BY created_at DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

pub async fn create_syslog_rule(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateSyslogRuleRequest>,
) -> AppResult<Json<SyslogRuleRow>> {
    actor.require_permission("syslog.manage")?;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let max_sev = payload.max_severity.unwrap_or(3).clamp(0, 7);
    let crit = payload.alert_criticality.unwrap_or_else(|| "high".into());

    sqlx::query(
        "INSERT INTO syslog_rules (id, name, pattern, max_severity, alert_criticality, is_enabled, created_at) VALUES ($1, $2, $3, $4, $5, 1, $6)",
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(payload.pattern.trim())
    .bind(max_sev)
    .bind(&crit)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "syslog_rule.create",
        "syslog_rule",
        Some(&id),
        &format!("Creó regla Syslog '{}' (patrón: '{}')", payload.name.trim(), payload.pattern.trim()),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, SyslogRuleRow>(
        "SELECT id, name, pattern, max_severity, alert_criticality, is_enabled, created_at FROM syslog_rules WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

pub async fn delete_syslog_rule(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("syslog.manage")?;
    sqlx::query("DELETE FROM syslog_rules WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_rfc3164_priority_and_app() {
        let (fac, sev, _, app, msg) = parse_syslog_packet("<131>mikrotik-core system,error: link ether1 down");
        assert_eq!(fac, 16);
        assert_eq!(sev, 3);
        assert_eq!(app.as_deref(), Some("system,error"));
        assert_eq!(msg, "link ether1 down");
    }
}
