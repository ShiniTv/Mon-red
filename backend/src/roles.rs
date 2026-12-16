//! Roles editables y excepciones de permisos por usuario.

use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::permissions::{self, PermissionDef};
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct RoleRow {
    pub id: String,
    pub key: String,
    pub name: String,
    pub description: String,
    pub is_system: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct RoleDto {
    pub id: String,
    pub key: String,
    pub name: String,
    pub description: String,
    pub is_system: bool,
    pub user_count: i64,
    pub permissions: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct RolePayload {
    pub name: String,
    pub description: Option<String>,
    pub permissions: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct UserPermissionState {
    pub user_id: String,
    pub role: String,
    pub role_permissions: Vec<String>,
    pub overrides: Vec<PermissionOverride>,
    pub effective: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct PermissionOverride {
    pub permission: String,
    pub effect: String,
}

#[derive(Debug, Deserialize)]
pub struct SetOverridesPayload {
    pub overrides: Vec<PermissionOverride>,
}

pub async fn role_exists(pool: &sqlx::PgPool, key: &str) -> bool {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM roles WHERE key = $1")
        .bind(key)
        .fetch_one(pool)
        .await
        .unwrap_or(0)
        > 0
}

async fn to_dto(pool: &sqlx::PgPool, row: RoleRow) -> AppResult<RoleDto> {
    let user_count = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users WHERE role = $1")
        .bind(&row.key)
        .fetch_one(pool)
        .await?;
    let perms = permissions::role_permissions(pool, &row.key).await?;
    Ok(RoleDto {
        id: row.id,
        key: row.key,
        name: row.name,
        description: row.description,
        is_system: row.is_system != 0,
        user_count,
        permissions: perms,
    })
}

fn clean_permissions(input: &[String]) -> AppResult<Vec<String>> {
    let mut out = Vec::new();
    for item in input {
        let key = item.trim();
        if key.is_empty() {
            continue;
        }
        if !permissions::is_known(key) {
            return Err(AppError::BadRequest(format!("Permiso desconocido: {key}")));
        }
        if !out.iter().any(|existing| existing == key) {
            out.push(key.to_string());
        }
    }
    Ok(out)
}

fn ensure_can_grant(actor: &AuthUser, permissions: &[String]) -> AppResult<()> {
    for permission in permissions {
        if !actor.has_permission(permission) {
            return Err(AppError::Forbidden);
        }
    }
    Ok(())
}

fn slug_key(name: &str) -> String {
    let mut key = String::new();
    for ch in name.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            key.push(ch);
        } else if !key.ends_with('_') {
            key.push('_');
        }
    }
    let key = key.trim_matches('_').chars().take(40).collect::<String>();
    if key.is_empty() {
        format!("rol_{}", &Uuid::new_v4().to_string()[..8])
    } else {
        key
    }
}

pub async fn list_permissions(
    _state: State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<PermissionDef>>> {
    if !user.has_permission("roles.manage") && !user.has_permission("users.manage") {
        return Err(AppError::Forbidden);
    }
    Ok(Json(permissions::CATALOG.to_vec()))
}

pub async fn list_roles(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<RoleDto>>> {
    if !user.has_permission("roles.manage") && !user.has_permission("users.manage") {
        return Err(AppError::Forbidden);
    }
    let rows = sqlx::query_as::<_, RoleRow>(
        "SELECT id, key, name, description, is_system, created_at, updated_at FROM roles ORDER BY is_system DESC, name ASC",
    )
    .fetch_all(&state.pool)
    .await?;
    let mut out = Vec::new();
    for row in rows {
        out.push(to_dto(&state.pool, row).await?);
    }
    Ok(Json(out))
}

pub async fn create_role(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<RolePayload>,
) -> AppResult<Json<RoleDto>> {
    actor.require_permission("roles.manage")?;
    let name = payload.name.trim().to_string();
    if name.len() < 2 || name.len() > 60 {
        return Err(AppError::BadRequest(
            "El nombre del rol debe tener entre 2 y 60 caracteres".into(),
        ));
    }
    let perms = clean_permissions(&payload.permissions)?;
    ensure_can_grant(&actor, &perms)?;

    let mut key = slug_key(&name);
    if role_exists(&state.pool, &key).await {
        key = format!("{key}_{}", &Uuid::new_v4().to_string()[..6]);
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let description = payload
        .description
        .unwrap_or_default()
        .trim()
        .chars()
        .take(200)
        .collect::<String>();

    sqlx::query(
        "INSERT INTO roles (id, key, name, description, is_system, created_at, updated_at) VALUES ($1, $2, $3, $4, 0, $5, $6)",
    )
    .bind(&id)
    .bind(&key)
    .bind(&name)
    .bind(&description)
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    for permission in &perms {
        sqlx::query("INSERT INTO role_permissions (role_key, permission) VALUES ($1, $2)")
            .bind(&key)
            .bind(permission)
            .execute(&state.pool)
            .await?;
    }

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "role.create",
        "role",
        Some(&id),
        &format!("Creó el rol '{name}'"),
        Some(json!({ "key": key, "permissions": perms })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, RoleRow>(
        "SELECT id, key, name, description, is_system, created_at, updated_at FROM roles WHERE key = $1",
    )
    .bind(&key)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(to_dto(&state.pool, row).await?))
}

async fn count_active_with_roles_manage(pool: &sqlx::PgPool) -> AppResult<i64> {
    let users: Vec<(String, String)> =
        sqlx::query_as("SELECT id, role FROM users WHERE is_active = 1")
            .fetch_all(pool)
            .await?;
    let mut count = 0;
    for (id, role) in users {
        let perms = permissions::effective_permissions(pool, &id, &role).await?;
        if perms.iter().any(|p| p == "roles.manage") {
            count += 1;
        }
    }
    Ok(count)
}

pub async fn update_role(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(key): Path<String>,
    Json(payload): Json<RolePayload>,
) -> AppResult<Json<RoleDto>> {
    actor.require_permission("roles.manage")?;
    let existing = sqlx::query_as::<_, RoleRow>(
        "SELECT id, key, name, description, is_system, created_at, updated_at FROM roles WHERE key = $1",
    )
    .bind(&key)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Rol no encontrado".into()))?;

    let name = payload.name.trim().to_string();
    if name.len() < 2 || name.len() > 60 {
        return Err(AppError::BadRequest(
            "El nombre del rol debe tener entre 2 y 60 caracteres".into(),
        ));
    }
    let perms = clean_permissions(&payload.permissions)?;
    ensure_can_grant(&actor, &perms)?;

    if existing.key == "admin" && !perms.iter().any(|p| p == "roles.manage") {
        return Err(AppError::BadRequest(
            "El rol Administrador debe conservar la gestión de roles".into(),
        ));
    }
    if actor.role == existing.key && !perms.iter().any(|p| p == "roles.manage") {
        return Err(AppError::BadRequest(
            "No puedes quitarte la gestión de roles".into(),
        ));
    }

    let previous = permissions::role_permissions(&state.pool, &key).await?;
    let now = Utc::now().to_rfc3339();
    let description = payload
        .description
        .unwrap_or(existing.description.clone())
        .trim()
        .chars()
        .take(200)
        .collect::<String>();

    sqlx::query("UPDATE roles SET name = $1, description = $2, updated_at = $3 WHERE key = $4")
        .bind(&name)
        .bind(&description)
        .bind(&now)
        .bind(&key)
        .execute(&state.pool)
        .await?;
    sqlx::query("DELETE FROM role_permissions WHERE role_key = $1")
        .bind(&key)
        .execute(&state.pool)
        .await?;
    for permission in &perms {
        sqlx::query("INSERT INTO role_permissions (role_key, permission) VALUES ($1, $2)")
            .bind(&key)
            .bind(permission)
            .execute(&state.pool)
            .await?;
    }

    if count_active_with_roles_manage(&state.pool).await? == 0 {
        sqlx::query("DELETE FROM role_permissions WHERE role_key = $1")
            .bind(&key)
            .execute(&state.pool)
            .await?;
        for permission in &previous {
            sqlx::query("INSERT INTO role_permissions (role_key, permission) VALUES ($1, $2)")
                .bind(&key)
                .bind(permission)
                .execute(&state.pool)
                .await?;
        }
        return Err(AppError::BadRequest(
            "Debe quedar al menos un usuario activo que pueda gestionar roles".into(),
        ));
    }

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "role.update",
        "role",
        Some(&existing.id),
        &format!("Actualizó el rol '{name}'"),
        Some(json!({ "key": key, "permissions": perms })),
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, RoleRow>(
        "SELECT id, key, name, description, is_system, created_at, updated_at FROM roles WHERE key = $1",
    )
    .bind(&key)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(to_dto(&state.pool, row).await?))
}

pub async fn delete_role(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(key): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("roles.manage")?;
    let existing = sqlx::query_as::<_, RoleRow>(
        "SELECT id, key, name, description, is_system, created_at, updated_at FROM roles WHERE key = $1",
    )
    .bind(&key)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Rol no encontrado".into()))?;
    if existing.is_system != 0 {
        return Err(AppError::BadRequest(
            "Los roles de sistema no se pueden eliminar".into(),
        ));
    }
    let used = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users WHERE role = $1")
        .bind(&key)
        .fetch_one(&state.pool)
        .await?;
    if used > 0 {
        return Err(AppError::BadRequest(
            "No se puede eliminar un rol que todavía tiene usuarios".into(),
        ));
    }
    sqlx::query("DELETE FROM role_permissions WHERE role_key = $1")
        .bind(&key)
        .execute(&state.pool)
        .await?;
    sqlx::query("DELETE FROM roles WHERE key = $1")
        .bind(&key)
        .execute(&state.pool)
        .await?;
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "role.delete",
        "role",
        Some(&existing.id),
        &format!("Eliminó el rol '{}'", existing.name),
        Some(json!({ "key": key })),
        ip.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn get_user_permissions(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<UserPermissionState>> {
    actor.require_permission("users.manage")?;
    let role: String = sqlx::query_scalar("SELECT role FROM users WHERE id = $1")
        .bind(&id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Usuario no encontrado".into()))?;
    let role_permissions = permissions::role_permissions(&state.pool, &role).await?;
    let overrides = sqlx::query_as::<_, PermissionOverride>(
        "SELECT permission, effect FROM user_permission_overrides WHERE user_id = $1 ORDER BY permission",
    )
    .bind(&id)
    .fetch_all(&state.pool)
    .await?;
    let effective = permissions::effective_permissions(&state.pool, &id, &role).await?;
    Ok(Json(UserPermissionState {
        user_id: id,
        role,
        role_permissions,
        overrides,
        effective,
    }))
}

pub async fn set_user_permissions(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<SetOverridesPayload>,
) -> AppResult<Json<UserPermissionState>> {
    actor.require_permission("users.manage")?;
    actor.require_permission("roles.manage")?;
    let _role: String = sqlx::query_scalar("SELECT role FROM users WHERE id = $1")
        .bind(&id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Usuario no encontrado".into()))?;

    let mut cleaned = Vec::new();
    for item in payload.overrides {
        let permission = item.permission.trim().to_string();
        let effect = item.effect.trim().to_string();
        if !permissions::is_known(&permission) {
            return Err(AppError::BadRequest(format!(
                "Permiso desconocido: {permission}"
            )));
        }
        if effect != "grant" && effect != "deny" {
            return Err(AppError::BadRequest(
                "La excepción debe ser grant o deny".into(),
            ));
        }
        if effect == "grant" && !actor.has_permission(&permission) {
            return Err(AppError::Forbidden);
        }
        if !cleaned
            .iter()
            .any(|existing: &PermissionOverride| existing.permission == permission)
        {
            cleaned.push(PermissionOverride { permission, effect });
        }
    }

    if actor.id == id
        && cleaned
            .iter()
            .any(|item| item.permission == "roles.manage" && item.effect == "deny")
    {
        return Err(AppError::BadRequest(
            "No puedes quitarte la gestión de roles".into(),
        ));
    }

    sqlx::query("DELETE FROM user_permission_overrides WHERE user_id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    for item in &cleaned {
        sqlx::query(
            "INSERT INTO user_permission_overrides (user_id, permission, effect) VALUES ($1, $2, $3)",
        )
        .bind(&id)
        .bind(&item.permission)
        .bind(&item.effect)
        .execute(&state.pool)
        .await?;
    }

    if count_active_with_roles_manage(&state.pool).await? == 0 {
        sqlx::query("DELETE FROM user_permission_overrides WHERE user_id = $1")
            .bind(&id)
            .execute(&state.pool)
            .await?;
        return Err(AppError::BadRequest(
            "Debe quedar al menos un usuario activo que pueda gestionar roles".into(),
        ));
    }

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "user.permissions",
        "user",
        Some(&id),
        "Actualizó excepciones de permisos",
        Some(json!({ "overrides": cleaned })),
        ip.as_deref(),
    )
    .await?;

    get_user_permissions(State(state), actor, Path(id)).await
}
