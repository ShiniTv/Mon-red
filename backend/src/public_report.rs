//! Portal público de reportes con PIN (sin cuenta de usuario).

use crate::auth::{hash_password, verify_password, AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::service_records::{self, notify_ticket};
use crate::sla;
use crate::state::AppState;
use axum::{
    body::Bytes,
    extract::{Multipart, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

const KEY_ENABLED: &str = "public_report_enabled";
const KEY_PIN_HASH: &str = "public_report_pin_hash";
const KEY_IP_LIMIT: &str = "public_report_critical_ip_limit";
const KEY_MAC_LIMIT: &str = "public_report_critical_mac_limit";
const KEY_WINDOW_HOURS: &str = "public_report_critical_window_hours";

async fn setting_i64(pool: &sqlx::PgPool, key: &str, default: i64) -> i64 {
    setting_get(pool, key)
        .await
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(default)
}

/// Rate limit persistente (`login_rate_limits`, clave `pubreport:{ip}`).
/// Máx. 20 envíos / hora; no se pierde al reiniciar el proceso.
async fn check_rate(pool: &sqlx::PgPool, ip: &str) -> AppResult<()> {
    let rate_key = format!("pubreport:{}", ip);
    let now = Utc::now();
    let row: Option<(i64, String, Option<String>)> = sqlx::query_as(
        "SELECT failures, window_start, locked_until FROM login_rate_limits WHERE rate_key = $1",
    )
    .bind(&rate_key)
    .fetch_optional(pool)
    .await?;

    if let Some((_, _, Some(locked))) = &row {
        if let Ok(until) = chrono::DateTime::parse_from_rfc3339(locked) {
            if until.with_timezone(&Utc) > now {
                return Err(AppError::TooManyRequests(
                    "Demasiados reportes desde esta IP. Intenta más tarde.".into(),
                ));
            }
        }
    }

    let (count, window_start) = if let Some((f, w, _)) = row {
        let start = chrono::DateTime::parse_from_rfc3339(&w)
            .map(|t| t.with_timezone(&Utc))
            .unwrap_or(now);
        if now - start > chrono::Duration::hours(1) {
            (1i64, now)
        } else if f >= 20 {
            let locked = (now + chrono::Duration::hours(1)).to_rfc3339();
            sqlx::query(
                r#"
                INSERT INTO login_rate_limits (rate_key, failures, window_start, locked_until)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT(rate_key) DO UPDATE SET
                    failures = excluded.failures,
                    window_start = excluded.window_start,
                    locked_until = excluded.locked_until
                "#,
            )
            .bind(&rate_key)
            .bind(f)
            .bind(start.to_rfc3339())
            .bind(&locked)
            .execute(pool)
            .await?;
            return Err(AppError::TooManyRequests(
                "Demasiados reportes desde esta IP. Intenta más tarde.".into(),
            ));
        } else {
            (f + 1, start)
        }
    } else {
        (1i64, now)
    };

    sqlx::query(
        r#"
        INSERT INTO login_rate_limits (rate_key, failures, window_start, locked_until)
        VALUES ($1, $2, $3, NULL)
        ON CONFLICT(rate_key) DO UPDATE SET
            failures = excluded.failures,
            window_start = excluded.window_start,
            locked_until = NULL
        "#,
    )
    .bind(&rate_key)
    .bind(count)
    .bind(window_start.to_rfc3339())
    .execute(pool)
    .await?;
    Ok(())
}

async fn setting_get(pool: &sqlx::PgPool, key: &str) -> Option<String> {
    sqlx::query_scalar::<_, String>("SELECT value FROM app_settings WHERE key = $1")
        .bind(key)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
}

async fn setting_set(pool: &sqlx::PgPool, key: &str, value: &str) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        "#,
    )
    .bind(key)
    .bind(value)
    .bind(&now)
    .execute(pool)
    .await?;
    Ok(())
}

#[derive(Serialize)]
pub struct PublicReportConfig {
    pub enabled: bool,
    pub org_name: String,
}

#[derive(Serialize)]
pub struct PublicReportAdminConfig {
    pub enabled: bool,
    pub pin_configured: bool,
    pub report_path: String,
    pub critical_ip_limit: i64,
    pub critical_mac_limit: i64,
    pub critical_window_hours: i64,
}

#[derive(Deserialize)]
pub struct SetPublicReportAdmin {
    pub enabled: bool,
    pub pin: Option<String>,
    pub critical_ip_limit: Option<i64>,
    pub critical_mac_limit: Option<i64>,
    pub critical_window_hours: Option<i64>,
}

async fn admin_config(pool: &sqlx::PgPool, enabled: bool) -> PublicReportAdminConfig {
    let pin_configured = setting_get(pool, KEY_PIN_HASH)
        .await
        .map(|h| !h.is_empty())
        .unwrap_or(false);
    PublicReportAdminConfig {
        enabled,
        pin_configured,
        report_path: "/report".into(),
        critical_ip_limit: setting_i64(pool, KEY_IP_LIMIT, 3).await,
        critical_mac_limit: setting_i64(pool, KEY_MAC_LIMIT, 3).await,
        critical_window_hours: setting_i64(pool, KEY_WINDOW_HOURS, 24).await,
    }
}

fn validate_limit(value: i64, label: &str, min: i64, max: i64) -> AppResult<i64> {
    if value < min || value > max {
        return Err(AppError::BadRequest(format!(
            "{label} debe estar entre {min} y {max}"
        )));
    }
    Ok(value)
}

#[derive(Serialize)]
pub struct PublicTicketResponse {
    pub id: String,
    pub title: String,
    pub matched_device_name: Option<String>,
    pub matched_mac: Option<String>,
    pub client_ip: Option<String>,
}

pub async fn public_report_config(
    State(state): State<AppState>,
) -> AppResult<Json<PublicReportConfig>> {
    let enabled = setting_get(&state.pool, KEY_ENABLED)
        .await
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let org_name = crate::company::effective_organization_name(
        &state.pool,
        &state.config.server.organization_name,
    )
    .await;
    Ok(Json(PublicReportConfig {
        enabled,
        org_name,
    }))
}

pub async fn get_public_report_admin(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<PublicReportAdminConfig>> {
    user.require_permission("settings.manage")?;
    let enabled = setting_get(&state.pool, KEY_ENABLED)
        .await
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    Ok(Json(admin_config(&state.pool, enabled).await))
}

pub async fn set_public_report_admin(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(body): Json<SetPublicReportAdmin>,
) -> AppResult<Json<PublicReportAdminConfig>> {
    user.require_permission("settings.manage")?;
    setting_set(
        &state.pool,
        KEY_ENABLED,
        if body.enabled { "1" } else { "0" },
    )
    .await?;
    if let Some(limit) = body.critical_ip_limit {
        let limit = validate_limit(limit, "El límite por IP", 0, 1000)?;
        setting_set(&state.pool, KEY_IP_LIMIT, &limit.to_string()).await?;
    }
    if let Some(limit) = body.critical_mac_limit {
        let limit = validate_limit(limit, "El límite por MAC", 0, 1000)?;
        setting_set(&state.pool, KEY_MAC_LIMIT, &limit.to_string()).await?;
    }
    if let Some(hours) = body.critical_window_hours {
        let hours = validate_limit(hours, "La ventana", 1, 720)?;
        setting_set(&state.pool, KEY_WINDOW_HOURS, &hours.to_string()).await?;
    }
    if let Some(pin) = body.pin.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if pin.len() < 4 {
            return Err(AppError::BadRequest(
                "El PIN debe tener al menos 4 caracteres".into(),
            ));
        }
        let hash = hash_password(pin)?;
        setting_set(&state.pool, KEY_PIN_HASH, &hash).await?;
    } else if body.enabled {
        let has = setting_get(&state.pool, KEY_PIN_HASH)
            .await
            .map(|h| !h.is_empty())
            .unwrap_or(false);
        if !has {
            return Err(AppError::BadRequest(
                "Define un PIN antes de activar el portal público".into(),
            ));
        }
    }

    crate::audit::record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "system.public_report_config",
        "system",
        None,
        &format!(
            "Reportes públicos: enabled={}, pin_updated={}",
            body.enabled,
            body.pin.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)
        ),
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(admin_config(&state.pool, body.enabled).await))
}

fn normalize_category(raw: Option<&str>) -> String {
    match raw.unwrap_or("otro").trim().to_ascii_lowercase().as_str() {
        "hardware" | "red" | "impresora" | "camara" | "facturacion" | "caja" | "software"
        | "otro" => raw.unwrap_or("otro").trim().to_ascii_lowercase(),
        _ => "otro".into(),
    }
}

fn normalize_priority(raw: Option<&str>) -> String {
    let v = raw.unwrap_or("medium").trim().to_ascii_lowercase();
    match v.as_str() {
        "low" | "medium" | "high" | "critical" => v,
        "normal" | "baja" => "medium".into(),
        "alta" => "high".into(),
        "critica" | "crítica" | "urgente" => "critical".into(),
        _ => "medium".into(),
    }
}

fn normalize_category_input(raw: Option<&str>) -> String {
    let v = raw.unwrap_or("otro").trim().to_ascii_lowercase();
    match v.as_str() {
        "impresoras" => "impresora".into(),
        "telefonia" | "telefonía" => "otro".into(),
        other => normalize_category(Some(other)),
    }
}

struct ParsedPublicTicket {
    pin: String,
    requester_name: String,
    title: String,
    description: Option<String>,
    category: Option<String>,
    priority: Option<String>,
    department: Option<String>,
    location_text: Option<String>,
    reported_hostname: Option<String>,
    issue_key: Option<String>,
    file_bytes: Option<Bytes>,
    file_name: Option<String>,
}

async fn parse_public_ticket_multipart(mut multipart: Multipart) -> AppResult<ParsedPublicTicket> {
    let mut parsed = ParsedPublicTicket {
        pin: String::new(),
        requester_name: String::new(),
        title: String::new(),
        description: None,
        category: None,
        priority: None,
        department: None,
        location_text: None,
        reported_hostname: None,
        issue_key: None,
        file_bytes: None,
        file_name: None,
    };

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart inválido: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "file" | "image" => {
                let fname = field
                    .file_name()
                    .unwrap_or("captura.jpg")
                    .chars()
                    .take(200)
                    .collect::<String>();
                let data = field
                    .bytes()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("Error leyendo archivo: {e}")))?;
                if !data.is_empty() {
                    parsed.file_name = Some(fname);
                    parsed.file_bytes = Some(data);
                }
            }
            other => {
                let text = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(e.to_string()))?;
                match other {
                    "pin" => parsed.pin = text,
                    "requester_name" => parsed.requester_name = text,
                    "title" => parsed.title = text,
                    "description" => parsed.description = Some(text),
                    "category" => parsed.category = Some(text),
                    "priority" => parsed.priority = Some(text),
                    "department" => parsed.department = Some(text),
                    "location_text" => parsed.location_text = Some(text),
                    "reported_hostname" => parsed.reported_hostname = Some(text),
                    "issue_key" => parsed.issue_key = Some(text),
                    _ => {}
                }
            }
        }
    }
    Ok(parsed)
}

pub async fn create_public_ticket(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    multipart: Multipart,
) -> AppResult<(StatusCode, Json<PublicTicketResponse>)> {
    let payload = parse_public_ticket_multipart(multipart).await?;

    let enabled = setting_get(&state.pool, KEY_ENABLED)
        .await
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    if !enabled {
        return Err(AppError::BadRequest(
            "El portal de reportes públicos está desactivado. Contacta a TI.".into(),
        ));
    }
    let pin_hash = setting_get(&state.pool, KEY_PIN_HASH)
        .await
        .filter(|h| !h.is_empty())
        .ok_or_else(|| AppError::BadRequest("Portal mal configurado (sin PIN)".into()))?;
    if !verify_password(payload.pin.trim(), &pin_hash) {
        return Err(AppError::BadRequest(
            "PIN incorrecto. Verifica el PIN con TI e inténtalo de nuevo.".into(),
        ));
    }

    let peer = ip.as_deref().unwrap_or("unknown");
    check_rate(&state.pool, peer).await?;

    if let Some(ref bytes) = payload.file_bytes {
        if bytes.len() as u64 > state.config.media.max_upload_bytes {
            return Err(AppError::BadRequest(format!(
                "La imagen supera el límite de {} MB",
                state.config.media.max_upload_bytes / (1024 * 1024)
            )));
        }
    }

    let requester_name = payload.requester_name.trim().chars().take(120).collect::<String>();
    if requester_name.is_empty() {
        return Err(AppError::BadRequest("Indica tu nombre".into()));
    }
    let title = payload.title.trim().chars().take(200).collect::<String>();
    if title.is_empty() {
        return Err(AppError::BadRequest("El título es obligatorio".into()));
    }
    let mut description = payload
        .description
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .take(18_000)
        .collect::<String>();
    let department = payload
        .department
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .take(120)
        .collect::<String>();
    let location_text = payload
        .location_text
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .take(200)
        .collect::<String>();
    let reported_hostname = payload
        .reported_hostname
        .as_deref()
        .unwrap_or("")
        .trim()
        .chars()
        .take(120)
        .collect::<String>();
    let ua = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .chars()
        .take(400)
        .collect::<String>();

    let category = normalize_category_input(payload.category.as_deref());
    let priority = normalize_priority(payload.priority.as_deref());

    let matched: Option<(String, String, Option<String>)> = if peer != "unknown"
        && peer != "127.0.0.1"
        && peer != "::1"
    {
        sqlx::query_as::<_, (String, String, Option<String>)>(
            r#"
            SELECT id, display_name, mac_address
            FROM devices
            WHERE ip_address = $1 AND is_enabled = 1
            LIMIT 1
            "#,
        )
        .bind(peer)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten()
    } else {
        None
    };

    let matched_device_id = matched.as_ref().map(|(id, _, _)| id.clone());
    let matched_device_name = matched.as_ref().map(|(_, n, _)| n.clone());
    let matched_mac = matched.as_ref().and_then(|(_, _, m)| m.clone());

    if priority == "critical" {
        let window_hours = setting_i64(&state.pool, KEY_WINDOW_HOURS, 24).await.max(1);
        let since = (Utc::now() - chrono::Duration::hours(window_hours)).to_rfc3339();
        let ip_limit = setting_i64(&state.pool, KEY_IP_LIMIT, 3).await;
        if ip_limit > 0 {
            let used: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM service_records WHERE priority = 'critical' AND client_ip = $1 AND created_at >= $2",
            )
            .bind(peer)
            .bind(&since)
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
            if used >= ip_limit {
                return Err(AppError::TooManyRequests(
                    "Se alcanzó el límite de tickets críticos desde esta IP. Baja la urgencia o contacta a TI.".into(),
                ));
            }
        }
        let mac_limit = setting_i64(&state.pool, KEY_MAC_LIMIT, 3).await;
        if mac_limit > 0 {
            if let Some(mac) = matched_mac.as_deref().map(str::trim).filter(|m| !m.is_empty()) {
                let used: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM service_records WHERE priority = 'critical' AND client_mac = $1 AND created_at >= $2",
                )
                .bind(mac)
                .bind(&since)
                .fetch_one(&state.pool)
                .await
                .unwrap_or(0);
                if used >= mac_limit {
                    return Err(AppError::TooManyRequests(
                        "Se alcanzó el límite de tickets críticos desde este equipo. Baja la urgencia o contacta a TI.".into(),
                    ));
                }
            }
        }
    }

    let issue_key = service_records::infer_issue_key(&title, payload.issue_key.as_deref());

    let meta = format!(
        "\n\n---\n[Portal público]\nIP: {}\nUser-Agent: {}\nEquipo indicado: {}\nMatch inventario: {}{}\n",
        peer,
        if ua.is_empty() { "—" } else { &ua },
        if reported_hostname.is_empty() {
            "—"
        } else {
            &reported_hostname
        },
        matched_device_name.as_deref().unwrap_or("ninguno"),
        matched_mac
            .as_ref()
            .map(|m| format!(" · MAC {m}"))
            .unwrap_or_default()
    );
    description.push_str(&meta);

    let now = Utc::now().to_rfc3339();
    let sla_targets = sla::load_service_targets(&state.pool).await;
    let minutes = sla::service_minutes_for(&priority, &sla_targets);
    let sla_due_at = Some(sla::due_at(&now, minutes));
    let id = Uuid::new_v4().to_string();

    sqlx::query(
        r#"
        INSERT INTO service_records (
            id, device_id, title, description, service_type, status,
            category, priority, department, location_text,
            requester_name, requester_user_id, assigned_to_user_id,
            performed_at, scheduled_at, performed_by_user_id, performed_by_name,
            created_by, created_at, updated_at, closed_at, sla_due_at,
            issue_key, client_ip, client_mac
        ) VALUES ($1, $2, $3, $4, 'other', 'open', $5, $6, $7, $8, $9, NULL, NULL, $10, NULL, NULL, $11, NULL, $12, $13, NULL, $14, $15, $16, $17)
        "#,
    )
    .bind(&id)
    .bind(matched_device_id.as_deref())
    .bind(&title)
    .bind(&description)
    .bind(&category)
    .bind(&priority)
    .bind(&department)
    .bind(&location_text)
    .bind(&requester_name)
    .bind(&now)
    .bind(&requester_name)
    .bind(&now)
    .bind(&now)
    .bind(sla_due_at.as_deref())
    .bind(&issue_key)
    .bind(peer)
    .bind(matched_mac.as_deref())
    .execute(&state.pool)
    .await?;

    let mut has_media = false;
    if let Some(bytes) = payload.file_bytes.as_ref() {
        let fname = payload
            .file_name
            .as_deref()
            .unwrap_or("captura.jpg");
        match service_records::attach_ticket_image(
            &state,
            &id,
            bytes,
            fname,
            "public-report",
            "other",
            "Captura portal público",
        )
        .await
        {
            Ok(_) => has_media = true,
            Err(e) => {
                tracing::warn!(error = %e, ticket_id = %id, "No se pudo adjuntar captura del portal público");
            }
        }
    }

    crate::audit::record_audit(
        &state.pool,
        None,
        "public-report",
        "service_record.create_public",
        "service_record",
        Some(&id),
        &format!("Ticket público '{title}' desde {peer}"),
        Some(json!({
            "client_ip": peer,
            "reported_hostname": reported_hostname,
            "matched_device_id": matched_device_id,
            "matched_mac": matched_mac,
            "has_media": has_media,
        })),
        Some(peer),
    )
    .await
    .ok();

    if let Ok(record) = service_records::fetch_record(&state.pool, &id).await {
        notify_ticket(&state, &record, "created").await;
    }

    Ok((
        StatusCode::CREATED,
        Json(PublicTicketResponse {
            id,
            title,
            matched_device_name,
            matched_mac,
            client_ip: Some(peer.to_string()),
        }),
    ))
}
