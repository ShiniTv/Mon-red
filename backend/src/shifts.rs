use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{Datelike, NaiveTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct DutyShiftRow {
    pub id: String,
    pub label: String,
    pub user_id: String,
    pub user_name: String,
    pub start_at: String,
    pub end_at: String,
    pub recurrence: String,
    pub weekday: Option<i64>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub site_scope: Option<String>,
    pub is_enabled: i64,
    pub created_by: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct OnDutyOperator {
    pub user_id: String,
    pub full_name: String,
    pub shift_id: String,
    pub shift_label: String,
    pub site_scope: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateDutyShiftRequest {
    pub label: String,
    pub user_id: String,
    pub start_at: String,
    pub end_at: String,
    pub recurrence: Option<String>,
    pub weekday: Option<i64>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub site_scope: Option<String>,
}

const SHIFT_SELECT: &str = r#"
SELECT s.id, s.label, s.user_id, u.full_name AS user_name,
       s.start_at, s.end_at, s.recurrence, s.weekday, s.start_time, s.end_time,
       s.site_scope, s.is_enabled, s.created_by, s.created_at
FROM duty_shifts s
JOIN users u ON u.id = s.user_id
"#;

pub async fn list_duty_shifts(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<DutyShiftRow>>> {
    user.require_any_permission(&["settings.view", "handoff.view"])?;
    let rows = sqlx::query_as::<_, DutyShiftRow>(&format!(
        "{SHIFT_SELECT} ORDER BY s.created_at DESC"
    ))
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

pub async fn list_on_duty(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<OnDutyOperator>>> {
    user.require_any_permission(&["settings.view", "handoff.view"])?;
    Ok(Json(current_on_duty(&state.pool).await?))
}

pub async fn create_duty_shift(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateDutyShiftRequest>,
) -> AppResult<Json<DutyShiftRow>> {
    actor.require_permission("settings.manage")?;
    let label = payload.label.trim().to_string();
    if label.is_empty() {
        return Err(AppError::BadRequest("Etiqueta de turno requerida".into()));
    }
    let recurrence = payload.recurrence.unwrap_or_else(|| "once".into());
    if !matches!(recurrence.as_str(), "once" | "daily" | "weekly") {
        return Err(AppError::BadRequest("Recurrencia inválida".into()));
    }
    let user_ok: Option<(String,)> = sqlx::query_as(
        "SELECT id FROM users WHERE id = $1 AND is_active = 1 AND role IN ('admin','technician')",
    )
    .bind(payload.user_id.trim())
    .fetch_optional(&state.pool)
    .await?;
    if user_ok.is_none() {
        return Err(AppError::BadRequest(
            "El operador debe ser admin o técnico activo".into(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let site = payload
        .site_scope
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    sqlx::query(
        r#"
        INSERT INTO duty_shifts (
            id, label, user_id, start_at, end_at, recurrence, weekday,
            start_time, end_time, site_scope, is_enabled, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $12)
        "#,
    )
    .bind(&id)
    .bind(&label)
    .bind(payload.user_id.trim())
    .bind(&payload.start_at)
    .bind(&payload.end_at)
    .bind(&recurrence)
    .bind(payload.weekday)
    .bind(&payload.start_time)
    .bind(&payload.end_time)
    .bind(&site)
    .bind(&actor.id)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "shift.create",
        "duty_shift",
        Some(&id),
        &format!("Programó turno '{}' ({})", label, recurrence),
        Some(json!({ "user_id": payload.user_id.trim() })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, DutyShiftRow>(&format!("{SHIFT_SELECT} WHERE s.id = $1"))
        .bind(&id)
        .fetch_one(&state.pool)
        .await?;
    Ok(Json(row))
}

pub async fn delete_duty_shift(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("settings.manage")?;
    let label: Option<String> = sqlx::query_scalar("SELECT label FROM duty_shifts WHERE id = $1")
        .bind(&id)
        .fetch_optional(&state.pool)
        .await?;
    let Some(label) = label else {
        return Err(AppError::NotFound("Turno no encontrado".into()));
    };
    sqlx::query("DELETE FROM duty_shifts WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "shift.delete",
        "duty_shift",
        Some(&id),
        &format!("Eliminó turno '{}'", label),
        None,
        ip.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn current_on_duty(pool: &sqlx::PgPool) -> AppResult<Vec<OnDutyOperator>> {
    let rows = sqlx::query_as::<_, DutyShiftRow>(&format!(
        "{SHIFT_SELECT} WHERE s.is_enabled = 1 AND u.is_active = 1"
    ))
    .fetch_all(pool)
    .await?;

    let now = Utc::now();
    let cur_time = now.time();
    let cur_wd = now.weekday().num_days_from_sunday() as i64;
    let mut out = Vec::new();

    for s in rows {
        let active = match s.recurrence.as_str() {
            "once" => {
                if let (Ok(start), Ok(end)) = (
                    chrono::DateTime::parse_from_rfc3339(&s.start_at),
                    chrono::DateTime::parse_from_rfc3339(&s.end_at),
                ) {
                    now >= start.with_timezone(&Utc) && now <= end.with_timezone(&Utc)
                } else {
                    false
                }
            }
            "daily" => match (&s.start_time, &s.end_time) {
                (Some(st), Some(et)) => match (
                    NaiveTime::parse_from_str(st, "%H:%M"),
                    NaiveTime::parse_from_str(et, "%H:%M"),
                ) {
                    (Ok(a), Ok(b)) => time_in_range(cur_time, a, b),
                    _ => false,
                },
                _ => false,
            },
            "weekly" => {
                if s.weekday != Some(cur_wd) {
                    false
                } else {
                    match (&s.start_time, &s.end_time) {
                        (Some(st), Some(et)) => match (
                            NaiveTime::parse_from_str(st, "%H:%M"),
                            NaiveTime::parse_from_str(et, "%H:%M"),
                        ) {
                            (Ok(a), Ok(b)) => time_in_range(cur_time, a, b),
                            _ => false,
                        },
                        _ => false,
                    }
                }
            }
            _ => false,
        };
        if active {
            out.push(OnDutyOperator {
                user_id: s.user_id,
                full_name: s.user_name,
                shift_id: s.id,
                shift_label: s.label,
                site_scope: s.site_scope,
            });
        }
    }
    Ok(out)
}

fn time_in_range(cur: chrono::NaiveTime, start: NaiveTime, end: NaiveTime) -> bool {
    if start <= end {
        cur >= start && cur <= end
    } else {
        // cruza medianoche
        cur >= start || cur <= end
    }
}
