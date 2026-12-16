use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct KnowledgeArticle {
    pub id: String,
    pub title: String,
    pub body: String,
    pub device_id: Option<String>,
    pub device_type: String,
    pub vendor: String,
    pub tags_json: String,
    pub is_enabled: i64,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct KnowledgeQuery {
    pub device_id: Option<String>,
    pub device_type: Option<String>,
    pub search: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpsertKnowledgeRequest {
    pub title: String,
    pub body: String,
    pub device_id: Option<String>,
    pub device_type: Option<String>,
    pub vendor: Option<String>,
    pub tags: Option<Vec<String>>,
    pub is_enabled: Option<bool>,
}

pub async fn list_articles(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<KnowledgeQuery>,
) -> AppResult<Json<Vec<KnowledgeArticle>>> {
    user.require_permission("knowledge.view")?;
    let search = q.search.as_deref().map(|s| format!("%{}%", s.trim()));
    let mut rows = sqlx::query_as::<_, KnowledgeArticle>(
        r#"
        SELECT id, title, body, device_id, device_type, vendor, tags_json, is_enabled,
               created_by, created_at, updated_at
        FROM knowledge_articles
        WHERE is_enabled = 1
          AND ($1 IS NULL OR title LIKE $1 OR body LIKE $1 OR vendor LIKE $1 OR tags_json LIKE $1)
        ORDER BY updated_at DESC
        LIMIT 300
        "#,
    )
    .bind(search.as_deref())
    .fetch_all(&state.pool)
    .await?;

    if let Some(device_id) = q.device_id.as_deref() {
        let dtype: Option<String> = sqlx::query_scalar("SELECT device_type FROM devices WHERE id = $1")
            .bind(device_id)
            .fetch_optional(&state.pool)
            .await?;
        rows.retain(|a| {
            a.device_id.as_deref() == Some(device_id)
                || (a.device_id.is_none()
                    && (a.device_type.is_empty()
                        || dtype.as_deref() == Some(a.device_type.as_str())))
        });
    } else if let Some(dt) = q.device_type.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        rows.retain(|a| a.device_type.is_empty() || a.device_type == dt);
    }
    rows.truncate(200);
    Ok(Json(rows))
}

pub async fn create_article(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<UpsertKnowledgeRequest>,
) -> AppResult<Json<KnowledgeArticle>> {
    actor.require_permission("knowledge.operate")?;
    let title = payload.title.trim().to_string();
    let body = payload.body.trim().to_string();
    if title.is_empty() || body.is_empty() {
        return Err(AppError::BadRequest("Título y contenido son obligatorios".into()));
    }
    if title.len() > 200 || body.len() > 20_000 {
        return Err(AppError::BadRequest("El artículo es demasiado largo".into()));
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let tags = serde_json::to_string(&payload.tags.unwrap_or_default()).unwrap_or_else(|_| "[]".into());
    sqlx::query(
        r#"
        INSERT INTO knowledge_articles (
            id, title, body, device_id, device_type, vendor, tags_json, is_enabled,
            created_by, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        "#,
    )
    .bind(&id)
    .bind(&title)
    .bind(&body)
    .bind(payload.device_id.as_deref().filter(|s| !s.is_empty()))
    .bind(payload.device_type.as_deref().unwrap_or("").trim())
    .bind(payload.vendor.as_deref().unwrap_or("").trim())
    .bind(&tags)
    .bind(if payload.is_enabled.unwrap_or(true) { 1 } else { 0 })
    .bind(&actor.id)
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "knowledge.create",
        "knowledge",
        Some(&id),
        &format!("Creó artículo '{title}'"),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, KnowledgeArticle>(
        "SELECT id, title, body, device_id, device_type, vendor, tags_json, is_enabled, created_by, created_at, updated_at FROM knowledge_articles WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

pub async fn update_article(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpsertKnowledgeRequest>,
) -> AppResult<Json<KnowledgeArticle>> {
    actor.require_permission("knowledge.operate")?;
    let title = payload.title.trim().to_string();
    let body = payload.body.trim().to_string();
    if title.is_empty() || body.is_empty() {
        return Err(AppError::BadRequest("Título y contenido son obligatorios".into()));
    }
    let now = Utc::now().to_rfc3339();
    let tags = serde_json::to_string(&payload.tags.unwrap_or_default()).unwrap_or_else(|_| "[]".into());
    let res = sqlx::query(
        r#"
        UPDATE knowledge_articles
        SET title = $1, body = $2, device_id = $3, device_type = $4, vendor = $5, tags_json = $6,
            is_enabled = $7, updated_at = $8
        WHERE id = $9
        "#,
    )
    .bind(&title)
    .bind(&body)
    .bind(payload.device_id.as_deref().filter(|s| !s.is_empty()))
    .bind(payload.device_type.as_deref().unwrap_or("").trim())
    .bind(payload.vendor.as_deref().unwrap_or("").trim())
    .bind(&tags)
    .bind(if payload.is_enabled.unwrap_or(true) { 1 } else { 0 })
    .bind(&now)
    .bind(&id)
    .execute(&state.pool)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Artículo no encontrado".into()));
    }
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "knowledge.update",
        "knowledge",
        Some(&id),
        &format!("Actualizó artículo '{title}'"),
        None,
        ip.as_deref(),
    )
    .await?;
    let row = sqlx::query_as::<_, KnowledgeArticle>(
        "SELECT id, title, body, device_id, device_type, vendor, tags_json, is_enabled, created_by, created_at, updated_at FROM knowledge_articles WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

pub async fn delete_article(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("knowledge.manage")?;
    let title: Option<String> = sqlx::query_scalar("SELECT title FROM knowledge_articles WHERE id = $1")
        .bind(&id)
        .fetch_optional(&state.pool)
        .await?;
    let Some(title) = title else {
        return Err(AppError::NotFound("Artículo no encontrado".into()));
    };
    sqlx::query("DELETE FROM knowledge_articles WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "knowledge.delete",
        "knowledge",
        Some(&id),
        &format!("Eliminó artículo '{title}'"),
        None,
        ip.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}
