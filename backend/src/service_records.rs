use crate::alerts::dispatch_incident_notifications;
use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::sla::{self, service_minutes_for};
use crate::state::AppState;
use axum::{
    body::Bytes,
    extract::{Multipart, Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use chrono::Utc;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::path::{Path as FsPath, PathBuf};
use uuid::Uuid;

const SERVICE_TYPES: &[&str] = &["repair", "maintenance", "inspection", "upgrade", "other"];
const SERVICE_STATUSES: &[&str] = &["scheduled", "open", "in_progress", "closed", "cancelled"];
const MEDIA_KINDS: &[&str] = &["before", "during", "after", "other"];
const CATEGORIES: &[&str] = &[
    "hardware",
    "red",
    "impresora",
    "camara",
    "facturacion",
    "caja",
    "software",
    "otro",
];
const PRIORITIES: &[&str] = &["low", "medium", "high", "critical"];

pub fn infer_issue_key(title: &str, explicit: Option<&str>) -> String {
    if let Some(key) = explicit.map(str::trim).filter(|s| !s.is_empty()) {
        if matches!(
            key,
            "facturadora" | "red" | "pc" | "sistema" | "impresora" | "facturacion" | "otros"
        ) {
            return key.to_string();
        }
    }
    match title.trim() {
        "No imprime la facturadora" | "No imprime facturadora" => "facturadora".into(),
        "Sin conexión a red / Wi-Fi" | "Sin red / Wi-Fi" => "red".into(),
        "PC lenta o no enciende" | "PC lenta/no enciende" => "pc".into(),
        "Error en sistema de ventas" | "Error de sistema" => "sistema".into(),
        "Error de impresora" => "impresora".into(),
        "Error de facturación" => "facturacion".into(),
        _ => "otros".into(),
    }
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ServiceRecordRow {
    pub id: String,
    pub device_id: Option<String>,
    pub device_name: String,
    pub device_hostname: String,
    pub title: String,
    pub description: String,
    pub service_type: String,
    pub status: String,
    pub category: String,
    pub priority: String,
    pub department: String,
    pub location_text: String,
    pub requester_name: String,
    pub requester_user_id: Option<String>,
    pub assigned_to_user_id: Option<String>,
    pub assigned_to_name: String,
    pub performed_at: String,
    pub scheduled_at: Option<String>,
    pub performed_by_user_id: Option<String>,
    pub performed_by_name: String,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub closed_at: Option<String>,
    pub sla_due_at: Option<String>,
    pub issue_key: String,
    pub media_count: i64,
    pub comment_count: i64,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ServiceMediaRow {
    pub id: String,
    pub service_record_id: String,
    pub device_id: Option<String>,
    pub kind: String,
    pub caption: String,
    pub original_filename: String,
    pub content_type: String,
    pub storage_path: String,
    pub thumb_path: String,
    pub byte_size: i64,
    pub width: i64,
    pub height: i64,
    pub sha256: String,
    pub uploaded_by: Option<String>,
    pub captured_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ServiceCommentRow {
    pub id: String,
    pub service_record_id: String,
    pub author_user_id: Option<String>,
    pub author_name: String,
    pub body: String,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
pub struct ServiceRecordDetail {
    #[serde(flatten)]
    pub record: ServiceRecordRow,
    pub media: Vec<ServiceMediaRow>,
    pub comments: Vec<ServiceCommentRow>,
}

#[derive(Debug, Deserialize)]
pub struct ServiceRecordQuery {
    pub device_id: Option<String>,
    pub status: Option<String>,
    pub service_type: Option<String>,
    pub category: Option<String>,
    pub priority: Option<String>,
    pub assigned_to: Option<String>,
    pub department: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    /// due | upcoming | scheduled — filtra citas programadas
    pub agenda: Option<String>,
    pub search: Option<String>,
    pub mine: Option<bool>,
    pub limit: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct CreateServiceRecordRequest {
    pub device_id: Option<String>,
    pub title: String,
    pub description: Option<String>,
    pub service_type: Option<String>,
    pub status: Option<String>,
    pub category: Option<String>,
    pub priority: Option<String>,
    pub department: Option<String>,
    pub location_text: Option<String>,
    pub requester_name: Option<String>,
    pub assigned_to_user_id: Option<String>,
    pub performed_at: Option<String>,
    pub scheduled_at: Option<String>,
    pub performed_by_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateServiceRecordRequest {
    pub device_id: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub service_type: Option<String>,
    pub status: Option<String>,
    pub category: Option<String>,
    pub priority: Option<String>,
    pub department: Option<String>,
    pub location_text: Option<String>,
    pub requester_name: Option<String>,
    pub assigned_to_user_id: Option<String>,
    pub clear_assignee: Option<bool>,
    pub clear_device: Option<bool>,
    pub performed_at: Option<String>,
    pub scheduled_at: Option<String>,
    pub performed_by_name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateCommentRequest {
    pub body: String,
}

fn normalize_type(raw: Option<&str>, fallback: &str) -> AppResult<String> {
    let v = raw.unwrap_or(fallback).trim().to_lowercase();
    if SERVICE_TYPES.contains(&v.as_str()) {
        Ok(v)
    } else {
        Err(AppError::BadRequest(format!(
            "Tipo de servicio inválido. Use: {}",
            SERVICE_TYPES.join(", ")
        )))
    }
}

fn normalize_status(raw: Option<&str>, fallback: &str) -> AppResult<String> {
    let v = raw.unwrap_or(fallback).trim().to_lowercase();
    if SERVICE_STATUSES.contains(&v.as_str()) {
        Ok(v)
    } else {
        Err(AppError::BadRequest(format!(
            "Estado inválido. Use: {}",
            SERVICE_STATUSES.join(", ")
        )))
    }
}

fn normalize_kind(raw: Option<&str>) -> AppResult<String> {
    let v = raw.unwrap_or("other").trim().to_lowercase();
    if MEDIA_KINDS.contains(&v.as_str()) {
        Ok(v)
    } else {
        Err(AppError::BadRequest(format!(
            "Tipo de evidencia inválido. Use: {}",
            MEDIA_KINDS.join(", ")
        )))
    }
}

fn normalize_category(raw: Option<&str>, fallback: &str) -> AppResult<String> {
    let v = raw.unwrap_or(fallback).trim().to_lowercase();
    if CATEGORIES.contains(&v.as_str()) {
        Ok(v)
    } else {
        Err(AppError::BadRequest(format!(
            "Categoría inválida. Use: {}",
            CATEGORIES.join(", ")
        )))
    }
}

fn normalize_priority(raw: Option<&str>, fallback: &str) -> AppResult<String> {
    let v = raw.unwrap_or(fallback).trim().to_lowercase();
    if PRIORITIES.contains(&v.as_str()) {
        Ok(v)
    } else {
        Err(AppError::BadRequest(format!(
            "Prioridad inválida. Use: {}",
            PRIORITIES.join(", ")
        )))
    }
}

fn media_root(state: &AppState) -> PathBuf {
    PathBuf::from(&state.config.media.directory)
}

fn resolve_under_media(root: &FsPath, relative: &str) -> AppResult<PathBuf> {
    let joined = root.join(relative);
    let canon_root = root
        .canonicalize()
        .unwrap_or_else(|_| root.to_path_buf());
    let normalized = joined.components().fold(PathBuf::new(), |mut acc, c| {
        match c {
            std::path::Component::ParentDir => {
                acc.pop();
            }
            std::path::Component::CurDir => {}
            other => acc.push(other.as_os_str()),
        }
        acc
    });
    if !normalized.starts_with(root) && !normalized.starts_with(&canon_root) {
        return Err(AppError::BadRequest("Ruta de media inválida".into()));
    }
    Ok(normalized)
}

fn is_reporter_only(user: &AuthUser) -> bool {
    !user.has_permission("tickets.view")
        && (user.has_permission("tickets.view_own") || user.has_permission("portal.use"))
}

fn can_operate_desk(user: &AuthUser) -> bool {
    user.has_permission("tickets.operate")
}

fn owns_record(user: &AuthUser, record: &ServiceRecordRow) -> bool {
    record
        .requester_user_id
        .as_deref()
        .is_some_and(|id| id == user.id)
        || record.created_by.as_deref().is_some_and(|id| id == user.id)
}

fn ensure_can_view(user: &AuthUser, record: &ServiceRecordRow) -> AppResult<()> {
    if is_reporter_only(user) {
        if owns_record(user, record) {
            Ok(())
        } else {
            Err(AppError::Forbidden)
        }
    } else {
        user.require_permission("tickets.view")
    }
}

fn ensure_can_comment(user: &AuthUser, record: &ServiceRecordRow) -> AppResult<()> {
    if can_operate_desk(user) {
        return Ok(());
    }
    if is_reporter_only(user) && owns_record(user, record) {
        return Ok(());
    }
    Err(AppError::Forbidden)
}

fn ensure_can_upload_media(user: &AuthUser, record: &ServiceRecordRow) -> AppResult<()> {
    ensure_can_comment(user, record)
}

fn storage_bucket(device_id: Option<&str>) -> &str {
    match device_id {
        Some(id) if !id.is_empty() => id,
        _ => "_tickets",
    }
}

const LIST_SELECT: &str = r#"
    SELECT sr.id, sr.device_id,
           COALESCE(d.display_name, d.hostname, '') AS device_name,
           COALESCE(d.hostname, '') AS device_hostname,
           sr.title, sr.description, sr.service_type, sr.status,
           sr.category, sr.priority, sr.department, sr.location_text,
           sr.requester_name, sr.requester_user_id, sr.assigned_to_user_id,
           COALESCE(au.full_name, '') AS assigned_to_name,
           sr.performed_at, sr.scheduled_at, sr.performed_by_user_id, sr.performed_by_name,
           sr.created_by, sr.created_at, sr.updated_at, sr.closed_at, sr.sla_due_at,
           COALESCE(sr.issue_key, '') AS issue_key,
           (SELECT COUNT(*) FROM service_media sm WHERE sm.service_record_id = sr.id) AS media_count,
           (SELECT COUNT(*) FROM service_comments sc WHERE sc.service_record_id = sr.id) AS comment_count
    FROM service_records sr
    LEFT JOIN devices d ON d.id = sr.device_id
    LEFT JOIN users au ON au.id = sr.assigned_to_user_id
"#;

pub(crate) async fn fetch_record(pool: &sqlx::PgPool, id: &str) -> AppResult<ServiceRecordRow> {
    sqlx::query_as::<_, ServiceRecordRow>(&format!("{LIST_SELECT} WHERE sr.id = $1"))
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Servicio no encontrado".into()))
}

async fn fetch_media_for_service(
    pool: &sqlx::PgPool,
    service_id: &str,
) -> AppResult<Vec<ServiceMediaRow>> {
    let rows = sqlx::query_as::<_, ServiceMediaRow>(
        r#"
        SELECT id, service_record_id, device_id, kind, caption, original_filename, content_type,
               storage_path, thumb_path, byte_size, width, height, sha256,
               uploaded_by, captured_at, created_at
        FROM service_media
        WHERE service_record_id = $1
        ORDER BY created_at ASC
        "#,
    )
    .bind(service_id)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

async fn fetch_comments_for_service(
    pool: &sqlx::PgPool,
    service_id: &str,
) -> AppResult<Vec<ServiceCommentRow>> {
    let rows = sqlx::query_as::<_, ServiceCommentRow>(
        r#"
        SELECT id, service_record_id, author_user_id, author_name, body, created_at
        FROM service_comments
        WHERE service_record_id = $1
        ORDER BY created_at ASC
        "#,
    )
    .bind(service_id)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

async fn optional_device_id(pool: &sqlx::PgPool, raw: Option<&str>) -> AppResult<Option<String>> {
    let Some(id) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let exists: Option<String> = sqlx::query_scalar("SELECT id FROM devices WHERE id = $1")
        .bind(id)
        .fetch_optional(pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("Equipo no encontrado".into()));
    }
    Ok(Some(id.to_string()))
}

async fn optional_user_id(pool: &sqlx::PgPool, raw: Option<&str>) -> AppResult<Option<String>> {
    let Some(id) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let exists: Option<String> = sqlx::query_scalar(
        "SELECT id FROM users WHERE id = $1 AND is_active = 1 AND (role IN ('admin', 'technician') OR role IN (SELECT role_key FROM role_permissions WHERE permission = 'tickets.operate'))",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    if exists.is_none() {
        return Err(AppError::BadRequest(
            "Asignado inválido: use un técnico o administrador activo".into(),
        ));
    }
    Ok(Some(id.to_string()))
}

fn priority_to_severity(priority: &str) -> &'static str {
    match priority {
        "critical" => "critical",
        "high" => "high",
        "medium" => "warning",
        _ => "info",
    }
}

pub(crate) async fn notify_ticket(state: &AppState, record: &ServiceRecordRow, event: &str) {
    use crate::alerts::render_alert_message;
    use std::collections::HashMap;

    // Anti-abuso WhatsApp: created siempre (según reglas); updates solo high/critical.
    let allow = match event {
        "created" => true,
        "assigned" | "status_changed" | "priority_changed" => {
            matches!(record.priority.as_str(), "high" | "critical")
        }
        _ => false,
    };
    if !allow {
        return;
    }

    let mut vars: HashMap<&str, String> = HashMap::new();
    vars.insert("title", record.title.clone());
    vars.insert("priority", record.priority.to_uppercase());
    vars.insert("status", record.status.clone());
    vars.insert("requester", record.requester_name.clone());
    vars.insert("department", record.department.clone());
    vars.insert("location", record.location_text.clone());
    vars.insert("category", record.category.clone());
    vars.insert("event", event.to_string());
    vars.insert("description", record.description.clone());
    let (subject, body) =
        render_alert_message(&state.pool, "service_ticket", Some(&record.category), &vars).await;
    dispatch_incident_notifications(
        state,
        Some(&record.id),
        "service_ticket",
        Some(&record.category),
        if record.department.is_empty() {
            None
        } else {
            Some(record.department.as_str())
        },
        priority_to_severity(&record.priority),
        &subject,
        &body,
    )
    .await;
}

#[derive(Debug, Serialize)]
pub struct IssueSummaryRow {
    pub key: String,
    pub label: String,
    pub total: i64,
    pub active: i64,
    pub critical_active: i64,
}

fn issue_label(key: &str) -> &'static str {
    match key {
        "facturadora" => "No imprime facturadora",
        "red" => "Sin red / Wi-Fi",
        "pc" => "PC lenta/no enciende",
        "sistema" => "Error de sistema",
        "impresora" => "Error de impresora",
        "facturacion" => "Error de facturación",
        _ => "Otros",
    }
}

pub async fn issue_summary(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<IssueSummaryRow>>> {
    user.require_permission("tickets.view")?;
    let rows: Vec<(String, String, String, String)> = sqlx::query_as(
        "SELECT COALESCE(issue_key, ''), title, status, priority FROM service_records",
    )
    .fetch_all(&state.pool)
    .await?;

    let keys = [
        "facturadora",
        "red",
        "pc",
        "sistema",
        "impresora",
        "facturacion",
        "otros",
    ];
    let mut totals = std::collections::BTreeMap::<String, (i64, i64, i64)>::new();
    for key in keys {
        totals.insert(key.to_string(), (0, 0, 0));
    }
    for (stored, title, status, priority) in rows {
        let key = if stored.trim().is_empty() {
            infer_issue_key(&title, None)
        } else {
            infer_issue_key(&title, Some(&stored))
        };
        let entry = totals.entry(key).or_insert((0, 0, 0));
        entry.0 += 1;
        let active = matches!(status.as_str(), "open" | "in_progress" | "scheduled");
        if active {
            entry.1 += 1;
            if priority == "critical" {
                entry.2 += 1;
            }
        }
    }
    Ok(Json(
        keys.iter()
            .map(|key| {
                let (total, active, critical_active) = totals.get(*key).copied().unwrap_or((0, 0, 0));
                IssueSummaryRow {
                    key: (*key).to_string(),
                    label: issue_label(key).to_string(),
                    total,
                    active,
                    critical_active,
                }
            })
            .collect(),
    ))
}

pub async fn list_service_records(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ServiceRecordQuery>,
) -> AppResult<Json<Vec<ServiceRecordRow>>> {
    if !is_reporter_only(&user) {
        user.require_permission("tickets.view")?;
    } else if !user.has_permission("tickets.view_own") && !user.has_permission("portal.use") {
        return Err(AppError::Forbidden);
    }

    let limit = q.limit.unwrap_or(200).clamp(1, 500);
    let search = q
        .search
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));
    let agenda = q
        .agenda
        .as_deref()
        .map(str::trim)
        .map(str::to_lowercase)
        .filter(|s| !s.is_empty());
    if let Some(ref a) = agenda {
        if !matches!(a.as_str(), "due" | "upcoming" | "scheduled") {
            return Err(AppError::BadRequest(
                "agenda inválida. Use: due, upcoming, scheduled".into(),
            ));
        }
    }
    let now = Utc::now().to_rfc3339();
    let upcoming_to = (Utc::now() + chrono::Duration::days(7)).to_rfc3339();
    let mine_only = is_reporter_only(&user) || q.mine.unwrap_or(false);

    let rows = sqlx::query_as::<_, ServiceRecordRow>(&format!(
        r#"
        {LIST_SELECT}
        WHERE ($1 IS NULL OR sr.device_id = $1)
          AND ($2 IS NULL OR sr.status = $2)
          AND ($3 IS NULL OR sr.service_type = $3)
          AND ($11 IS NULL OR sr.category = $11)
          AND ($12 IS NULL OR sr.priority = $12)
          AND ($13 IS NULL OR sr.assigned_to_user_id = $13)
          AND ($14 IS NULL OR LOWER(sr.department) = LOWER($14))
          AND (
            $8 IS NOT NULL
            OR (
              ($4 IS NULL OR sr.performed_at >= $4)
              AND ($5 IS NULL OR sr.performed_at <= $5)
            )
          )
          AND (
            $6 IS NULL
            OR sr.title LIKE $6
            OR sr.description LIKE $6
            OR sr.performed_by_name LIKE $6
            OR sr.requester_name LIKE $6
            OR sr.department LIKE $6
            OR sr.location_text LIKE $6
            OR d.display_name LIKE $6
            OR d.hostname LIKE $6
          )
          AND (
            $8 IS NULL
            OR (
              sr.status = 'scheduled'
              AND sr.scheduled_at IS NOT NULL
              AND (
                ($8 = 'scheduled')
                OR ($8 = 'due' AND sr.scheduled_at < $9)
                OR ($8 = 'upcoming' AND sr.scheduled_at >= $9 AND sr.scheduled_at <= $10)
              )
            )
          )
          AND (
            $15 = 0
            OR sr.requester_user_id = $16
            OR sr.created_by = $16
          )
        ORDER BY
          CASE sr.priority
            WHEN 'critical' THEN 0
            WHEN 'high' THEN 1
            WHEN 'medium' THEN 2
            ELSE 3
          END,
          CASE WHEN $8 IS NOT NULL THEN sr.scheduled_at ELSE NULL END ASC,
          sr.updated_at DESC
        LIMIT $7
        "#
    ))
    .bind(q.device_id.as_deref().filter(|s| !s.is_empty()))
    .bind(q.status.as_deref().filter(|s| !s.is_empty()))
    .bind(q.service_type.as_deref().filter(|s| !s.is_empty()))
    .bind(q.from.as_deref().filter(|s| !s.is_empty()))
    .bind(q.to.as_deref().filter(|s| !s.is_empty()))
    .bind(search.as_deref())
    .bind(limit)
    .bind(agenda.as_deref())
    .bind(&now)
    .bind(&upcoming_to)
    .bind(q.category.as_deref().filter(|s| !s.is_empty()))
    .bind(q.priority.as_deref().filter(|s| !s.is_empty()))
    .bind(q.assigned_to.as_deref().filter(|s| !s.is_empty()))
    .bind(q.department.as_deref().filter(|s| !s.is_empty()))
    .bind(if mine_only { 1_i64 } else { 0_i64 })
    .bind(&user.id)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(rows))
}

pub async fn get_service_record(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<ServiceRecordDetail>> {
    let record = fetch_record(&state.pool, &id).await?;
    ensure_can_view(&user, &record)?;
    let media = fetch_media_for_service(&state.pool, &id).await?;
    let comments = fetch_comments_for_service(&state.pool, &id).await?;
    Ok(Json(ServiceRecordDetail {
        record,
        media,
        comments,
    }))
}

pub async fn create_service_record(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateServiceRecordRequest>,
) -> AppResult<(StatusCode, Json<ServiceRecordRow>)> {
    actor.require_permission("tickets.create")?;

    let reporter = is_reporter_only(&actor);
    if !reporter {
        actor.require_permission("tickets.operate")?;
    }

    let device_id = if reporter {
        None
    } else {
        optional_device_id(&state.pool, payload.device_id.as_deref()).await?
    };

    let title = payload.title.trim().to_string();
    if title.is_empty() {
        return Err(AppError::BadRequest("El título es obligatorio".into()));
    }
    if title.len() > 200 {
        return Err(AppError::BadRequest("El título es demasiado largo".into()));
    }
    let description = payload
        .description
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_string();
    if description.len() > 20_000 {
        return Err(AppError::BadRequest(
            "La descripción es demasiado larga".into(),
        ));
    }

    let service_type = normalize_type(
        payload.service_type.as_deref(),
        if reporter { "other" } else { "maintenance" },
    )?;
    let status = if reporter {
        "open".to_string()
    } else {
        normalize_status(payload.status.as_deref(), "open")?
    };
    let category = normalize_category(payload.category.as_deref(), "otro")?;
    let priority = if reporter {
        normalize_priority(payload.priority.as_deref(), "medium")?
    } else {
        normalize_priority(payload.priority.as_deref(), "medium")?
    };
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
    let requester_name = payload
        .requester_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(actor.full_name.as_str())
        .chars()
        .take(120)
        .collect::<String>();
    let assigned_to_user_id = if reporter {
        None
    } else {
        optional_user_id(&state.pool, payload.assigned_to_user_id.as_deref()).await?
    };

    let now = Utc::now().to_rfc3339();
    let scheduled_at = if reporter {
        None
    } else {
        payload
            .scheduled_at
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
    };
    if status == "scheduled" && scheduled_at.is_none() {
        return Err(AppError::BadRequest(
            "Para programar un servicio indica scheduled_at (fecha/hora)".into(),
        ));
    }
    let performed_at = if status == "scheduled" {
        scheduled_at.clone().unwrap_or_else(|| now.clone())
    } else {
        payload
            .performed_at
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(now.as_str())
            .to_string()
    };
    let performed_by_name = payload
        .performed_by_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(actor.full_name.as_str())
        .to_string();
    let closed_at = if status == "closed" {
        Some(now.clone())
    } else {
        None
    };

    let sla_targets = sla::load_service_targets(&state.pool).await;
    let sla_due_at = if matches!(status.as_str(), "closed" | "cancelled") {
        None
    } else {
        Some(sla::due_at(
            &now,
            service_minutes_for(&priority, &sla_targets),
        ))
    };

    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"
        INSERT INTO service_records (
            id, device_id, title, description, service_type, status,
            category, priority, department, location_text,
            requester_name, requester_user_id, assigned_to_user_id,
            performed_at, scheduled_at, performed_by_user_id, performed_by_name,
            created_by, created_at, updated_at, closed_at, sla_due_at, issue_key
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
        "#,
    )
    .bind(&id)
    .bind(device_id.as_deref())
    .bind(&title)
    .bind(&description)
    .bind(&service_type)
    .bind(&status)
    .bind(&category)
    .bind(&priority)
    .bind(&department)
    .bind(&location_text)
    .bind(&requester_name)
    .bind(&actor.id)
    .bind(assigned_to_user_id.as_deref())
    .bind(&performed_at)
    .bind(scheduled_at.as_deref())
    .bind(&actor.id)
    .bind(&performed_by_name)
    .bind(&actor.id)
    .bind(&now)
    .bind(&now)
    .bind(closed_at.as_deref())
    .bind(sla_due_at.as_deref())
    .bind(infer_issue_key(&title, None))
    .execute(&state.pool)
    .await?;

    let record = fetch_record(&state.pool, &id).await?;

    let summary = if status == "scheduled" {
        format!(
            "Programó ticket '{title}' ({category}/{priority}) para {}",
            scheduled_at.as_deref().unwrap_or("?")
        )
    } else if reporter {
        format!("Reportó ticket '{title}' ({category}/{priority})")
    } else {
        format!("Creó ticket '{title}' ({category}/{priority})")
    };
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service_record.create",
        "service_record",
        Some(&id),
        &summary,
        Some(json!({
            "device_id": device_id,
            "status": status,
            "category": category,
            "priority": priority,
            "scheduled_at": scheduled_at
        })),
        ip.as_deref(),
    )
    .await?;

    notify_ticket(&state, &record, "created").await;

    Ok((StatusCode::CREATED, Json(record)))
}

pub async fn update_service_record(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpdateServiceRecordRequest>,
) -> AppResult<Json<ServiceRecordRow>> {
    actor.require_permission("tickets.operate")?;
    let existing = fetch_record(&state.pool, &id).await?;

    let title = payload
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.title.as_str())
        .to_string();
    if title.len() > 200 {
        return Err(AppError::BadRequest("El título es demasiado largo".into()));
    }
    let description = payload
        .description
        .as_deref()
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| existing.description.clone());
    if description.len() > 20_000 {
        return Err(AppError::BadRequest(
            "La descripción es demasiado larga".into(),
        ));
    }
    let service_type = if let Some(ref t) = payload.service_type {
        normalize_type(Some(t), "maintenance")?
    } else {
        existing.service_type.clone()
    };
    let status = if let Some(ref s) = payload.status {
        normalize_status(Some(s), "open")?
    } else {
        existing.status.clone()
    };
    let category = if let Some(ref c) = payload.category {
        normalize_category(Some(c), "otro")?
    } else {
        existing.category.clone()
    };
    let priority = if let Some(ref p) = payload.priority {
        normalize_priority(Some(p), "medium")?
    } else {
        existing.priority.clone()
    };
    let department = payload
        .department
        .as_deref()
        .map(|s| s.trim().chars().take(120).collect::<String>())
        .unwrap_or_else(|| existing.department.clone());
    let location_text = payload
        .location_text
        .as_deref()
        .map(|s| s.trim().chars().take(200).collect::<String>())
        .unwrap_or_else(|| existing.location_text.clone());
    let requester_name = payload
        .requester_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(120).collect::<String>())
        .unwrap_or_else(|| existing.requester_name.clone());

    let device_id = if payload.clear_device.unwrap_or(false) {
        None
    } else if payload.device_id.is_some() {
        optional_device_id(&state.pool, payload.device_id.as_deref()).await?
    } else {
        existing.device_id.clone()
    };

    let assigned_to_user_id = if payload.clear_assignee.unwrap_or(false) {
        None
    } else if payload.assigned_to_user_id.is_some() {
        optional_user_id(&state.pool, payload.assigned_to_user_id.as_deref()).await?
    } else {
        existing.assigned_to_user_id.clone()
    };

    let scheduled_at = if payload.scheduled_at.is_some() {
        payload
            .scheduled_at
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
    } else {
        existing.scheduled_at.clone()
    };
    if status == "scheduled" && scheduled_at.is_none() {
        return Err(AppError::BadRequest(
            "Para dejar el servicio programado indica scheduled_at".into(),
        ));
    }

    let now = Utc::now().to_rfc3339();
    let leaving_scheduled =
        existing.status == "scheduled" && status != "scheduled" && status != "cancelled";
    let performed_at = if let Some(ref p) = payload.performed_at {
        let t = p.trim();
        if t.is_empty() {
            existing.performed_at.clone()
        } else {
            t.to_string()
        }
    } else if leaving_scheduled {
        now.clone()
    } else if status == "scheduled" {
        scheduled_at
            .clone()
            .unwrap_or_else(|| existing.performed_at.clone())
    } else {
        existing.performed_at.clone()
    };
    let performed_by_name = payload
        .performed_by_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.performed_by_name.as_str())
        .to_string();

    let closed_at = if status == "closed" {
        existing.closed_at.clone().or_else(|| Some(now.clone()))
    } else {
        None
    };

    let assignee_changed = assigned_to_user_id != existing.assigned_to_user_id;
    let status_changed = status != existing.status;
    let priority_changed = priority != existing.priority;

    let sla_due_at = if matches!(status.as_str(), "closed" | "cancelled") {
        None
    } else if priority_changed || existing.sla_due_at.is_none() {
        let sla_targets = sla::load_service_targets(&state.pool).await;
        let start = existing.created_at.as_str();
        Some(sla::due_at(
            start,
            service_minutes_for(&priority, &sla_targets),
        ))
    } else {
        existing.sla_due_at.clone()
    };

    sqlx::query(
        r#"
        UPDATE service_records
        SET device_id = $1, title = $2, description = $3, service_type = $4, status = $5,
            category = $6, priority = $7, department = $8, location_text = $9,
            requester_name = $10, assigned_to_user_id = $11,
            performed_at = $12, scheduled_at = $13, performed_by_name = $14, updated_at = $15, closed_at = $16,
            sla_due_at = $17
        WHERE id = $18
        "#,
    )
    .bind(device_id.as_deref())
    .bind(&title)
    .bind(&description)
    .bind(&service_type)
    .bind(&status)
    .bind(&category)
    .bind(&priority)
    .bind(&department)
    .bind(&location_text)
    .bind(&requester_name)
    .bind(assigned_to_user_id.as_deref())
    .bind(&performed_at)
    .bind(scheduled_at.as_deref())
    .bind(&performed_by_name)
    .bind(&now)
    .bind(closed_at.as_deref())
    .bind(sla_due_at.as_deref())
    .bind(&id)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service_record.update",
        "service_record",
        Some(&id),
        &format!("Actualizó ticket '{title}'"),
        Some(json!({
            "status": status,
            "category": category,
            "priority": priority,
            "assigned_to_user_id": assigned_to_user_id,
            "scheduled_at": scheduled_at
        })),
        ip.as_deref(),
    )
    .await?;

    let record = fetch_record(&state.pool, &id).await?;
    if assignee_changed || status_changed || priority_changed {
        let event = if assignee_changed {
            "assigned"
        } else if status_changed {
            "status_changed"
        } else {
            "priority_changed"
        };
        notify_ticket(&state, &record, event).await;
    }

    Ok(Json(record))
}

pub async fn delete_service_record(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("tickets.operate")?;
    let existing = fetch_record(&state.pool, &id).await?;
    let media = fetch_media_for_service(&state.pool, &id).await?;
    let root = media_root(&state);

    sqlx::query("DELETE FROM service_records WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;

    for m in &media {
        let _ = std::fs::remove_file(root.join(&m.storage_path));
        let _ = std::fs::remove_file(root.join(&m.thumb_path));
    }
    let bucket = storage_bucket(existing.device_id.as_deref());
    let dir = root.join(bucket).join(&id);
    let _ = std::fs::remove_dir_all(&dir);

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service_record.delete",
        "service_record",
        Some(&id),
        &format!("Eliminó ticket '{}'", existing.title),
        Some(json!({ "device_id": existing.device_id, "media_removed": media.len() })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(json!({ "ok": true })))
}

pub async fn list_service_comments(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Vec<ServiceCommentRow>>> {
    let record = fetch_record(&state.pool, &id).await?;
    ensure_can_view(&user, &record)?;
    Ok(Json(fetch_comments_for_service(&state.pool, &id).await?))
}

pub async fn create_service_comment(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<CreateCommentRequest>,
) -> AppResult<(StatusCode, Json<ServiceCommentRow>)> {
    let record = fetch_record(&state.pool, &id).await?;
    ensure_can_comment(&actor, &record)?;

    let body = payload.body.trim().to_string();
    if body.is_empty() {
        return Err(AppError::BadRequest("El comentario no puede estar vacío".into()));
    }
    if body.len() > 10_000 {
        return Err(AppError::BadRequest("Comentario demasiado largo".into()));
    }

    let comment_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO service_comments (id, service_record_id, author_user_id, author_name, body, created_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        "#,
    )
    .bind(&comment_id)
    .bind(&id)
    .bind(&actor.id)
    .bind(&actor.full_name)
    .bind(&body)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    sqlx::query("UPDATE service_records SET updated_at = $1 WHERE id = $2")
        .bind(&now)
        .bind(&id)
        .execute(&state.pool)
        .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service_comment.create",
        "service_record",
        Some(&id),
        &format!("Comentó en ticket '{}'", record.title),
        Some(json!({ "comment_id": comment_id })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, ServiceCommentRow>(
        r#"
        SELECT id, service_record_id, author_user_id, author_name, body, created_at
        FROM service_comments WHERE id = $1
        "#,
    )
    .bind(&comment_id)
    .fetch_one(&state.pool)
    .await?;

    Ok((StatusCode::CREATED, Json(row)))
}

struct ProcessedImage {
    full_bytes: Vec<u8>,
    thumb_bytes: Vec<u8>,
    width: u32,
    height: u32,
    sha256: String,
}

fn sniff_image(bytes: &[u8]) -> bool {
    image::guess_format(bytes).is_ok_and(|f| {
        matches!(
            f,
            ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP | ImageFormat::Gif
        )
    })
}

fn resize_longest(img: DynamicImage, max_edge: u32) -> DynamicImage {
    let (w, h) = img.dimensions();
    if w <= max_edge && h <= max_edge {
        return img;
    }
    if w >= h {
        img.resize(max_edge, u32::MAX, FilterType::Lanczos3)
    } else {
        img.resize(u32::MAX, max_edge, FilterType::Lanczos3)
    }
}

fn encode_webp(img: &DynamicImage, quality: f32) -> AppResult<Vec<u8>> {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let encoder = webp::Encoder::from_rgba(rgba.as_raw(), w, h);
    let q = quality.clamp(40.0, 95.0);
    let encoded = encoder.encode(q);
    Ok(encoded.to_vec())
}

fn process_image(
    bytes: &[u8],
    max_edge: u32,
    thumb_edge: u32,
    quality: f32,
) -> AppResult<ProcessedImage> {
    if !sniff_image(bytes) {
        return Err(AppError::BadRequest(
            "Solo se permiten imágenes JPEG, PNG, WebP o GIF".into(),
        ));
    }
    let img = image::load_from_memory(bytes)
        .map_err(|e| AppError::BadRequest(format!("Imagen inválida: {e}")))?;
    let full = resize_longest(img, max_edge);
    let (width, height) = full.dimensions();
    let thumb = resize_longest(full.clone(), thumb_edge);
    let full_bytes = encode_webp(&full, quality)?;
    let thumb_bytes = encode_webp(&thumb, (quality - 10.0).clamp(40.0, 90.0))?;
    let mut hasher = Sha256::new();
    hasher.update(&full_bytes);
    let sha256 = hex::encode(hasher.finalize());
    Ok(ProcessedImage {
        full_bytes,
        thumb_bytes,
        width,
        height,
        sha256,
    })
}

/// Adjunta una imagen a un ticket sin sesión (portal público / internos).
pub async fn attach_ticket_image(
    state: &AppState,
    service_id: &str,
    bytes: &[u8],
    original_filename: &str,
    uploaded_by: &str,
    kind: &str,
    caption: &str,
) -> AppResult<ServiceMediaRow> {
    let record = fetch_record(&state.pool, service_id).await?;
    if bytes.len() as u64 > state.config.media.max_upload_bytes {
        return Err(AppError::BadRequest(format!(
            "La imagen supera el límite de {} MB",
            state.config.media.max_upload_bytes / (1024 * 1024)
        )));
    }
    let kind = normalize_kind(Some(kind))?;
    let caption: String = caption.chars().take(500).collect();
    let original_filename: String = original_filename.chars().take(200).collect();

    let processed = process_image(
        bytes,
        state.config.media.max_edge_px,
        state.config.media.thumb_edge_px,
        state.config.media.webp_quality,
    )?;

    // uploaded_by referencia users(id). El portal público no tiene sesión,
    // así que un identificador que no es usuario se guarda como NULL.
    let uploaded_by_id: Option<String> = if uploaded_by.trim().is_empty() {
        None
    } else {
        sqlx::query_scalar::<_, String>("SELECT id FROM users WHERE id = $1")
            .bind(uploaded_by)
            .fetch_optional(&state.pool)
            .await?
    };

    let media_id = Uuid::new_v4().to_string();
    let bucket = storage_bucket(record.device_id.as_deref());
    let rel_full = format!("{bucket}/{service_id}/{media_id}.webp");
    let rel_thumb = format!("{bucket}/{service_id}/{media_id}_thumb.webp");

    let root = media_root(state);
    let full_path = resolve_under_media(&root, &rel_full)?;
    let thumb_path = resolve_under_media(&root, &rel_thumb)?;
    if let Some(parent) = full_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| AppError::Internal(format!("No se pudo crear carpeta media: {e}")))?;
    }
    std::fs::write(&full_path, &processed.full_bytes)
        .map_err(|e| AppError::Internal(format!("No se pudo guardar imagen: {e}")))?;
    std::fs::write(&thumb_path, &processed.thumb_bytes)
        .map_err(|e| AppError::Internal(format!("No se pudo guardar miniatura: {e}")))?;

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO service_media (
            id, service_record_id, device_id, kind, caption, original_filename, content_type,
            storage_path, thumb_path, byte_size, width, height, sha256,
            uploaded_by, captured_at, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        "#,
    )
    .bind(&media_id)
    .bind(service_id)
    .bind(record.device_id.as_deref())
    .bind(&kind)
    .bind(&caption)
    .bind(&original_filename)
    .bind("image/webp")
    .bind(&rel_full)
    .bind(&rel_thumb)
    .bind(processed.full_bytes.len() as i64)
    .bind(processed.width as i64)
    .bind(processed.height as i64)
    .bind(&processed.sha256)
    .bind(uploaded_by_id.as_deref())
    .bind(Option::<String>::None)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    sqlx::query("UPDATE service_records SET updated_at = $1 WHERE id = $2")
        .bind(&now)
        .bind(service_id)
        .execute(&state.pool)
        .await?;

    sqlx::query_as::<_, ServiceMediaRow>(
        r#"
        SELECT id, service_record_id, device_id, kind, caption, original_filename, content_type,
               storage_path, thumb_path, byte_size, width, height, sha256,
               uploaded_by, captured_at, created_at
        FROM service_media WHERE id = $1
        "#,
    )
    .bind(&media_id)
    .fetch_one(&state.pool)
    .await
    .map_err(Into::into)
}

pub async fn upload_service_media(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(service_id): Path<String>,
    mut multipart: Multipart,
) -> AppResult<Json<ServiceMediaRow>> {
    let record = fetch_record(&state.pool, &service_id).await?;
    ensure_can_upload_media(&actor, &record)?;

    let mut file_bytes: Option<Bytes> = None;
    let mut original_filename = String::new();
    let mut kind = String::from("other");
    let mut caption = String::new();

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart inválido: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "file" | "image" => {
                original_filename = field
                    .file_name()
                    .unwrap_or("evidencia.jpg")
                    .chars()
                    .take(200)
                    .collect();
                let data = field
                    .bytes()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("Error leyendo archivo: {e}")))?;
                if data.len() as u64 > state.config.media.max_upload_bytes {
                    return Err(AppError::BadRequest(format!(
                        "La imagen supera el límite de {} MB",
                        state.config.media.max_upload_bytes / (1024 * 1024)
                    )));
                }
                file_bytes = Some(data);
            }
            "kind" => {
                let text = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(e.to_string()))?;
                kind = normalize_kind(Some(&text))?;
            }
            "caption" => {
                caption = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(e.to_string()))?
                    .chars()
                    .take(500)
                    .collect();
            }
            _ => {}
        }
    }

    let Some(bytes) = file_bytes else {
        return Err(AppError::BadRequest(
            "Falta el archivo (campo 'file')".into(),
        ));
    };

    let row = attach_ticket_image(
        &state,
        &service_id,
        &bytes,
        &original_filename,
        &actor.id,
        &kind,
        &caption,
    )
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service_media.upload",
        "service_media",
        Some(&row.id),
        &format!(
            "Subió evidencia '{original_filename}' al ticket '{}'",
            record.title
        ),
        Some(json!({
            "service_record_id": service_id,
            "kind": kind,
            "bytes": row.byte_size,
            "sha256": row.sha256,
        })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(row))
}

async fn load_media_row(pool: &sqlx::PgPool, id: &str) -> AppResult<ServiceMediaRow> {
    sqlx::query_as::<_, ServiceMediaRow>(
        r#"
        SELECT id, service_record_id, device_id, kind, caption, original_filename, content_type,
               storage_path, thumb_path, byte_size, width, height, sha256,
               uploaded_by, captured_at, created_at
        FROM service_media WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Evidencia no encontrada".into()))
}

fn serve_file(path: &FsPath, filename: &str) -> AppResult<impl IntoResponse> {
    let data = std::fs::read(path)
        .map_err(|_| AppError::NotFound("Archivo de evidencia no encontrado".into()))?;
    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, "image/webp".parse().unwrap());
    headers.insert(
        header::CACHE_CONTROL,
        "private, max-age=86400".parse().unwrap(),
    );
    headers.insert(
        header::CONTENT_DISPOSITION,
        format!("inline; filename=\"{filename}\"")
            .parse()
            .unwrap_or_else(|_| "inline".parse().unwrap()),
    );
    Ok((StatusCode::OK, headers, data))
}

async fn ensure_media_access(state: &AppState, user: &AuthUser, row: &ServiceMediaRow) -> AppResult<()> {
    let record = fetch_record(&state.pool, &row.service_record_id).await?;
    ensure_can_view(user, &record)
}

pub async fn get_media_file(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let row = load_media_row(&state.pool, &id).await?;
    ensure_media_access(&state, &user, &row).await?;
    let root = media_root(&state);
    let path = resolve_under_media(&root, &row.storage_path)?;
    let name = format!("{}.webp", row.id);
    serve_file(&path, &name)
}

pub async fn get_media_thumb(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let row = load_media_row(&state.pool, &id).await?;
    ensure_media_access(&state, &user, &row).await?;
    let root = media_root(&state);
    let path = resolve_under_media(&root, &row.thumb_path)?;
    let name = format!("{}_thumb.webp", row.id);
    serve_file(&path, &name)
}

pub async fn delete_media(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("tickets.operate")?;
    let row = load_media_row(&state.pool, &id).await?;
    let root = media_root(&state);

    sqlx::query("DELETE FROM service_media WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;

    let _ = std::fs::remove_file(root.join(&row.storage_path));
    let _ = std::fs::remove_file(root.join(&row.thumb_path));

    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE service_records SET updated_at = $1 WHERE id = $2")
        .bind(&now)
        .bind(&row.service_record_id)
        .execute(&state.pool)
        .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "service_media.delete",
        "service_media",
        Some(&id),
        &format!("Eliminó evidencia '{}'", row.original_filename),
        Some(json!({ "service_record_id": row.service_record_id })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(json!({ "ok": true })))
}
