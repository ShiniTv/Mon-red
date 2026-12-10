use crate::auth::{AuthUser, ClientIp, Role};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{extract::State, Json};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

pub const SLA_SETTING_KEY: &str = "sla_minutes";
pub const SERVICE_SLA_SETTING_KEY: &str = "service_sla_minutes";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlaTargets {
    pub critical: i64,
    pub high: i64,
    pub warning: i64,
    pub normal: i64,
}

/// Plazos de mesa de servicio / helpdesk por prioridad de ticket.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServiceSlaTargets {
    pub critical: i64,
    pub high: i64,
    pub medium: i64,
    pub low: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SlaView {
    pub target_minutes: i64,
    pub due_at: String,
}

impl Default for SlaTargets {
    fn default() -> Self {
        Self {
            critical: 15,
            high: 60,
            warning: 240,
            normal: 480,
        }
    }
}

impl Default for ServiceSlaTargets {
    fn default() -> Self {
        Self {
            critical: 60,
            high: 240,
            medium: 480,
            low: 1440,
        }
    }
}

pub fn minutes_for(severity: &str, targets: &SlaTargets) -> i64 {
    match severity {
        "critical" => targets.critical,
        "high" => targets.high,
        "warning" => targets.warning,
        _ => targets.normal,
    }
}

pub fn service_minutes_for(priority: &str, targets: &ServiceSlaTargets) -> i64 {
    match priority {
        "critical" => targets.critical,
        "high" => targets.high,
        "medium" => targets.medium,
        _ => targets.low,
    }
}

pub fn due_at(started_at: &str, minutes: i64) -> String {
    DateTime::parse_from_rfc3339(started_at)
        .map(|t| (t.with_timezone(&Utc) + Duration::minutes(minutes)).to_rfc3339())
        .unwrap_or_else(|_| started_at.to_string())
}

fn validate(targets: &SlaTargets) -> AppResult<()> {
    for (label, minutes) in [
        ("crítico", targets.critical),
        ("alto", targets.high),
        ("aviso", targets.warning),
        ("normal", targets.normal),
    ] {
        if !(1..=10_080).contains(&minutes) {
            return Err(AppError::BadRequest(format!(
                "El plazo {label} debe estar entre 1 minuto y 7 días"
            )));
        }
    }
    Ok(())
}

pub async fn load_targets(pool: &sqlx::SqlitePool) -> SlaTargets {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM app_settings WHERE key = ?")
        .bind(SLA_SETTING_KEY)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
    raw.and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub async fn get_sla(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<SlaTargets>> {
    user.require_any_permission(&["settings.view", "audit.view"])?;
    Ok(Json(load_targets(&state.pool).await))
}

pub async fn update_sla(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<SlaTargets>,
) -> AppResult<Json<SlaTargets>> {
    actor.require_permission("settings.manage")?;
    validate(&payload)?;
    let now = Utc::now().to_rfc3339();
    let value = serde_json::to_string(&payload).map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        "#,
    )
    .bind(SLA_SETTING_KEY)
    .bind(&value)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    crate::audit::record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "system.sla_updated",
        "system",
        None,
        &format!(
            "Actualizó plazos: crítico {} min, alto {} min, aviso {} min, normal {} min",
            payload.critical, payload.high, payload.warning, payload.normal
        ),
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(payload))
}

fn validate_service(targets: &ServiceSlaTargets) -> AppResult<()> {
    for (label, minutes) in [
        ("crítica", targets.critical),
        ("alta", targets.high),
        ("media", targets.medium),
        ("baja", targets.low),
    ] {
        if !(1..=10_080).contains(&minutes) {
            return Err(AppError::BadRequest(format!(
                "El plazo de ticket {label} debe estar entre 1 minuto y 7 días"
            )));
        }
    }
    Ok(())
}

pub async fn load_service_targets(pool: &sqlx::SqlitePool) -> ServiceSlaTargets {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM app_settings WHERE key = ?")
        .bind(SERVICE_SLA_SETTING_KEY)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
    raw.and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub async fn get_service_sla(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<ServiceSlaTargets>> {
    user.require_any_permission(&["settings.view", "tickets.view"])?;
    Ok(Json(load_service_targets(&state.pool).await))
}

pub async fn update_service_sla(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<ServiceSlaTargets>,
) -> AppResult<Json<ServiceSlaTargets>> {
    actor.require_permission("settings.manage")?;
    validate_service(&payload)?;
    let now = Utc::now().to_rfc3339();
    let value = serde_json::to_string(&payload).map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        "#,
    )
    .bind(SERVICE_SLA_SETTING_KEY)
    .bind(&value)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    crate::audit::record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "system.service_sla_updated",
        "system",
        None,
        &format!(
            "Actualizó SLA tickets: critica {} min, alta {} min, media {} min, baja {} min",
            payload.critical, payload.high, payload.medium, payload.low
        ),
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(payload))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn severity_picks_its_deadline() {
        let t = SlaTargets::default();
        assert_eq!(minutes_for("critical", &t), 15);
        assert_eq!(minutes_for("high", &t), 60);
        assert_eq!(minutes_for("warning", &t), 240);
        assert_eq!(minutes_for("normal", &t), 480);
        assert_eq!(minutes_for("otro", &t), 480);
    }

    #[test]
    fn due_adds_the_target() {
        let due = due_at("2026-01-01T00:00:00Z", 15);
        assert!(due.starts_with("2026-01-01T00:15:00"));
    }

    #[test]
    fn ticket_priority_picks_deadline() {
        let t = ServiceSlaTargets::default();
        assert_eq!(service_minutes_for("critical", &t), 60);
        assert_eq!(service_minutes_for("high", &t), 240);
        assert_eq!(service_minutes_for("medium", &t), 480);
        assert_eq!(service_minutes_for("low", &t), 1440);
    }
}
