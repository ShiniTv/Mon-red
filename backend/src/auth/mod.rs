mod ldap;

use crate::audit::{record_audit, record_audit_with_diff};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use totp_rs::{Algorithm, Builder, Secret};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{ConnectInfo, FromRequestParts, Path, State},
    http::{header, request::Parts},
    Json,
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use chrono::{DateTime, Duration, Utc};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::net::SocketAddr;
use std::time::Instant;
use uuid::Uuid;

pub const SESSION_COOKIE: &str = "mon_red_session";

/// Extrae la IP del cliente (X-Forwarded-For / X-Real-IP si `trust_proxy`, si no ConnectInfo).
/// **No** usar para gates loopback (`/api/local/*`, setup): usar [`PeerIp`].
#[derive(Debug, Clone)]
pub struct ClientIp(pub Option<String>);

impl FromRequestParts<AppState> for ClientIp {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        if state.config.server.trust_proxy {
            if let Some(xff) = parts
                .headers
                .get("x-forwarded-for")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.split(',').next())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                return Ok(ClientIp(Some(xff)));
            }
            if let Some(xri) = parts
                .headers
                .get("x-real-ip")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                return Ok(ClientIp(Some(xri)));
            }
        }
        if let Some(ConnectInfo(addr)) = parts.extensions.get::<ConnectInfo<SocketAddr>>() {
            return Ok(ClientIp(Some(addr.ip().to_string())));
        }
        Ok(ClientIp(None))
    }
}

/// IP del peer TCP real (`ConnectInfo`). Ignora X-Forwarded-For / X-Real-IP aunque `trust_proxy`.
/// Obligatorio para rutas loopback-only (control local, setup, license local).
#[derive(Debug, Clone)]
pub struct PeerIp(pub Option<String>);

impl FromRequestParts<AppState> for PeerIp {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(
        parts: &mut Parts,
        _state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        if let Some(ConnectInfo(addr)) = parts.extensions.get::<ConnectInfo<SocketAddr>>() {
            return Ok(PeerIp(Some(addr.ip().to_string())));
        }
        Ok(PeerIp(None))
    }
}

#[derive(Debug, Clone)]
pub struct UserAgentHeader(pub Option<String>);

impl<S: Send + Sync> FromRequestParts<S> for UserAgentHeader {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let ua = parts
            .headers
            .get(header::USER_AGENT)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.chars().take(180).collect::<String>());
        Ok(UserAgentHeader(ua))
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthUser {
    pub id: String,
    pub username: String,
    pub full_name: String,
    pub email: Option<String>,
    pub role: String,
    pub totp_enabled: bool,
    #[serde(default)]
    pub permissions: Vec<String>,
}

impl AuthUser {
    pub fn has_permission(&self, permission: &str) -> bool {
        self.permissions.iter().any(|item| item == permission)
    }

    pub fn require_permission(&self, permission: &str) -> AppResult<()> {
        if self.has_permission(permission) {
            Ok(())
        } else {
            Err(AppError::Forbidden)
        }
    }

    pub fn require_any_permission(&self, permissions: &[&str]) -> AppResult<()> {
        if permissions.iter().any(|permission| self.has_permission(permission)) {
            Ok(())
        } else {
            Err(AppError::Forbidden)
        }
    }
}

pub async fn with_permissions(
    pool: &sqlx::PgPool,
    mut user: AuthUser,
) -> AuthUser {
    user.permissions = crate::permissions::effective_permissions(pool, &user.id, &user.role)
        .await
        .unwrap_or_default();
    user
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let token = jar
            .get(SESSION_COOKIE)
            .map(|c| c.value().to_string())
            .ok_or(AppError::Unauthorized)?;

        let token_hash = hash_token(&token);
        let now = Utc::now().to_rfc3339();

        #[derive(sqlx::FromRow)]
        struct UserSessionRow {
            id: String,
            username: String,
            full_name: String,
            email: Option<String>,
            role: String,
            is_active: i64,
            totp_enabled: i64,
        }

        let row = sqlx::query_as::<_, UserSessionRow>(
            r#"
            SELECT u.id, u.username, u.full_name, u.email, u.role, u.is_active, u.totp_enabled
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = $1 AND s.expires_at > $2
            "#,
        )
        .bind(&token_hash)
        .bind(&now)
        .fetch_optional(&state.pool)
        .await?
        .ok_or(AppError::Unauthorized)?;

        if row.is_active == 0 {
            return Err(AppError::Unauthorized);
        }

        let totp_enabled = row.totp_enabled != 0;
        let mfa_required = state
            .config
            .server
            .require_mfa_roles
            .iter()
            .any(|r| r.eq_ignore_ascii_case(row.role.trim()));
        if mfa_required && !totp_enabled {
            let path = parts.uri.path();
            let allowed = path.starts_with("/api/auth/mfa/")
                || path == "/api/auth/logout"
                || path == "/api/auth/status"
                || path == "/api/auth/change-password";
            if !allowed {
                return Err(AppError::BadRequest(
                    "MFA obligatoria para este rol. Configura TOTP en Sistema → Seguridad.".into(),
                ));
            }
        }

        Ok(with_permissions(
            &state.pool,
            AuthUser {
                id: row.id,
                username: row.username,
                full_name: row.full_name,
                email: row.email,
                role: row.role,
                totp_enabled,
                permissions: Vec::new(),
            },
        )
        .await)
    }
}

pub fn hash_password(password: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| AppError::Internal(format!("Error hash password: {}", e)))
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn generate_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

pub fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

async fn create_session_cookie(
    state: &AppState,
    user_id: &str,
    client_ip: Option<&str>,
    user_agent: Option<&str>,
    jar: CookieJar,
) -> AppResult<CookieJar> {
    let token = generate_token();
    let token_hash = hash_token(&token);
    let session_id = Uuid::new_v4().to_string();
    let now = Utc::now();
    let expires = now + Duration::days(7);

    sqlx::query(
        r#"
        INSERT INTO sessions (id, user_id, token_hash, client_ip, user_agent, created_at, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        "#,
    )
    .bind(session_id)
    .bind(user_id)
    .bind(token_hash)
    .bind(client_ip)
    .bind(user_agent)
    .bind(now.to_rfc3339())
    .bind(expires.to_rfc3339())
    .execute(&state.pool)
    .await?;

    let mut cookie = Cookie::new(SESSION_COOKIE, token);
    cookie.set_path("/");
    cookie.set_http_only(true);
    cookie.set_same_site(SameSite::Lax);
    cookie.set_secure(state.config.effective_secure_cookies());
    cookie.set_max_age(time::Duration::days(7));

    Ok(jar.add(cookie))
}

/// Si está activo: al iniciar sesión se cierran las demás sesiones del mismo usuario.
const KEY_SINGLE_SESSION_ON_LOGIN: &str = "auth_single_session_on_login";

async fn single_session_on_login_enabled(pool: &sqlx::PgPool) -> bool {
    let raw: Option<String> =
        sqlx::query_scalar("SELECT value FROM app_settings WHERE key = $1")
            .bind(KEY_SINGLE_SESSION_ON_LOGIN)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten();
    matches!(
        raw.as_deref().map(str::trim),
        Some("1") | Some("true") | Some("TRUE") | Some("yes")
    )
}

async fn revoke_other_sessions_if_policy(pool: &sqlx::PgPool, user_id: &str) -> AppResult<()> {
    if !single_session_on_login_enabled(pool).await {
        return Ok(());
    }
    sqlx::query("DELETE FROM sessions WHERE user_id = $1")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct SessionPolicyDto {
    /// true = al login se invalidan las otras sesiones del usuario.
    pub single_session_on_login: bool,
}

#[derive(Debug, Deserialize)]
pub struct UpdateSessionPolicy {
    pub single_session_on_login: bool,
}

pub async fn get_session_policy(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<SessionPolicyDto>> {
    let _ = user.require_permission("settings.view")?;
    Ok(Json(SessionPolicyDto {
        single_session_on_login: single_session_on_login_enabled(&state.pool).await,
    }))
}

pub async fn set_session_policy(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(body): Json<UpdateSessionPolicy>,
) -> AppResult<Json<SessionPolicyDto>> {
    let _ = actor.require_permission("settings.manage")?;
    let value = if body.single_session_on_login {
        "1"
    } else {
        "0"
    };
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
        "#,
    )
    .bind(KEY_SINGLE_SESSION_ON_LOGIN)
    .bind(value)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "auth.session_policy",
        "app_settings",
        Some(KEY_SINGLE_SESSION_ON_LOGIN),
        if body.single_session_on_login {
            "Activó: una sesión por usuario al iniciar sesión"
        } else {
            "Desactivó: permite varias sesiones concurrentes"
        },
        Some(json!({ "single_session_on_login": body.single_session_on_login })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(SessionPolicyDto {
        single_session_on_login: body.single_session_on_login,
    }))
}

#[derive(Debug, Serialize)]
pub struct AuthStatusResponse {
    pub needs_setup: bool,
    pub organization_name: String,
    /// Nombre visible del sistema en esta instalación. Motor: MON-RED.
    pub product_name: String,
    pub has_system_logo: bool,
    pub user: Option<AuthUser>,
    pub license: crate::license::LicensePublicView,
}

pub async fn auth_status(
    State(state): State<AppState>,
    jar: CookieJar,
) -> AppResult<Json<AuthStatusResponse>> {
    let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
        .fetch_one(&state.pool)
        .await?;

    let user = if let Some(c) = jar.get(SESSION_COOKIE) {
        let token_hash = hash_token(c.value());
        let now = Utc::now().to_rfc3339();
        #[derive(sqlx::FromRow)]
        struct Row {
            id: String,
            username: String,
            full_name: String,
            email: Option<String>,
            role: String,
            totp_enabled: i64,
        }
        sqlx::query_as::<_, Row>(
            r#"
            SELECT u.id, u.username, u.full_name, u.email, u.role, u.totp_enabled
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = $1 AND s.expires_at > $2 AND u.is_active = 1
            "#,
        )
        .bind(token_hash)
        .bind(now)
        .fetch_optional(&state.pool)
        .await?
        .map(|r| AuthUser {
            id: r.id,
            username: r.username,
            full_name: r.full_name,
            email: r.email,
            role: r.role,
            totp_enabled: r.totp_enabled != 0,
            permissions: Vec::new(),
        })
    } else {
        None
    };
    let user = if let Some(user) = user {
        Some(with_permissions(&state.pool, user).await)
    } else {
        None
    };

    let organization_name = crate::company::effective_organization_name(
        &state.pool,
        &state.config.server.organization_name,
    )
    .await;
    let product_name = crate::company::effective_product_name(&state.pool).await;
    let has_system_logo = crate::company::load_profile(&state)
        .await
        .map(|p| p.has_system_logo)
        .unwrap_or(false);
    let license = crate::license::public_view(&state).await;

    Ok(Json(AuthStatusResponse {
        needs_setup: count == 0,
        organization_name,
        product_name,
        has_system_logo,
        user,
        license,
    }))
}

#[derive(Debug, Deserialize)]
pub struct SetupRequest {
    pub username: String,
    pub full_name: String,
    pub email: Option<String>,
    pub password: String,
}

pub async fn setup_initial_admin(
    State(state): State<AppState>,
    PeerIp(ip): PeerIp,
    UserAgentHeader(ua): UserAgentHeader,
    jar: CookieJar,
    Json(payload): Json<SetupRequest>,
) -> AppResult<(CookieJar, Json<AuthUser>)> {
    // Solo peer TCP real (nunca X-Forwarded-For): evita bypass con trust_proxy.
    crate::local_control::require_loopback_ip(ip.as_deref())?;

    let mut tx = state.pool.begin().await?;
    let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
        .fetch_one(&mut *tx)
        .await?;
    if count > 0 {
        return Err(AppError::Conflict(
            "El sistema ya fue inicializado".to_string(),
        ));
    }

    let username = payload.username.trim().to_string();
    let full_name = payload.full_name.trim().to_string();
    if username.len() < 3 || payload.password.len() < 8 || full_name.is_empty() {
        return Err(AppError::BadRequest(
            "Usuario (mín 3 caracteres), nombre completo y contraseña (mín 8 caracteres) requeridos"
                .to_string(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let password_hash = hash_password(&payload.password)?;

    sqlx::query(
        r#"
        INSERT INTO users (id, username, full_name, email, password_hash, role, is_active, created_at, updated_at, last_login_at)
        VALUES ($1, $2, $3, $4, $5, 'admin', 1, $6, $7, $8)
        "#,
    )
    .bind(&id)
    .bind(&username)
    .bind(&full_name)
    .bind(&payload.email)
    .bind(password_hash)
    .bind(&now)
    .bind(&now)
    .bind(&now)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    record_audit(
        &state.pool,
        Some(&id),
        &username,
        "system.setup",
        "user",
        Some(&id),
        &format!("Inicializó MON-RED y creó administrador principal '{}'", username),
        None,
        ip.as_deref(),
    )
    .await?;

    let jar = create_session_cookie(&state, &id, ip.as_deref(), ua.as_deref(), jar).await?;
    Ok((
        jar,
        Json(with_permissions(
            &state.pool,
            AuthUser {
                id,
                username,
                full_name,
                email: payload.email,
                role: "admin".to_string(),
                totp_enabled: false,
                permissions: Vec::new(),
            },
        )
        .await),
    ))
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
    pub totp_code: Option<String>,
}

pub async fn login(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    UserAgentHeader(ua): UserAgentHeader,
    jar: CookieJar,
    Json(payload): Json<LoginRequest>,
) -> AppResult<(CookieJar, Json<AuthUser>)> {
    let rate_key = format!(
        "{}:{}",
        ip.as_deref().unwrap_or("local"),
        payload.username.trim().to_lowercase()
    );

    if let Some(until) = db_rate_locked_until(&state, &rate_key).await? {
        let secs = (until - Utc::now()).num_seconds().max(1);
        return Err(AppError::TooManyRequests(format!(
            "Cuenta bloqueada temporalmente por intentos fallidos. Reintenta en {} s.",
            secs
        )));
    }

    #[derive(sqlx::FromRow)]
    struct Row {
        id: String,
        username: String,
        full_name: String,
        email: Option<String>,
        password_hash: String,
        role: String,
        is_active: i64,
        totp_secret: Option<String>,
        totp_enabled: i64,
    }

    let mut user = sqlx::query_as::<_, Row>(
        r#"
        SELECT id, username, full_name, email, password_hash, role, is_active,
               totp_secret, totp_enabled
        FROM users
        WHERE username = $1
        "#,
    )
    .bind(payload.username.trim())
    .fetch_optional(&state.pool)
    .await?;

    let mut valid = match &user {
        Some(u) if u.is_active != 0 => verify_password(&payload.password, &u.password_hash),
        _ => false,
    };

    // Si no hay usuario local y LDAP está activo, intenta bind y aprovisiona.
    if !valid && state.config.ldap.enabled {
        if ldap::ldap_simple_bind(
            &state.config.ldap,
            payload.username.trim(),
            &payload.password,
        )
        .await
        .is_ok()
        {
            provision_ldap_user(&state, payload.username.trim()).await?;
            user = sqlx::query_as::<_, Row>(
                r#"
                SELECT id, username, full_name, email, password_hash, role, is_active,
                       totp_secret, totp_enabled
                FROM users WHERE username = $1
                "#,
            )
            .bind(payload.username.trim())
            .fetch_optional(&state.pool)
            .await?;
            valid = user.is_some();
        }
    }

    if !valid {
        register_login_failure(&state, &rate_key).await?;
        record_audit(
            &state.pool,
            None,
            payload.username.trim(),
            "auth.login_failed",
            "session",
            None,
            &format!("Intento fallido de inicio de sesión para '{}'", payload.username.trim()),
            None,
            ip.as_deref(),
        )
        .await?;
        return Err(AppError::Unauthorized);
    }

    clear_login_failures(&state, &rate_key).await?;
    let user = user.unwrap();

    if user.totp_enabled != 0 {
        let Some(secret) = user.totp_secret.as_deref().filter(|s| !s.is_empty()) else {
            return Err(AppError::Internal("MFA activo sin secreto".into()));
        };
        let code = payload.totp_code.as_deref().unwrap_or("").trim();
        if code.is_empty() {
            return Err(AppError::BadRequest(
                "Introduce el código MFA de 6 dígitos".into(),
            ));
        }
        if !verify_totp(secret, code) {
            register_login_failure(&state, &rate_key).await?;
            return Err(AppError::Unauthorized);
        }
    }

    let now = Utc::now().to_rfc3339();
    let _ = sqlx::query("UPDATE users SET last_login_at = $1 WHERE id = $2")
        .bind(&now)
        .bind(&user.id)
        .execute(&state.pool)
        .await;

    record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "auth.login",
        "session",
        None,
        &format!("Inicio de sesión de '{}'", user.username),
        Some(json!({ "user_agent": ua })),
        ip.as_deref(),
    )
    .await?;

    // Política opcional: una sola sesión activa por usuario (cierra PC/móvil previos).
    revoke_other_sessions_if_policy(&state.pool, &user.id).await?;

    let jar = create_session_cookie(&state, &user.id, ip.as_deref(), ua.as_deref(), jar).await?;
    Ok((
        jar,
        Json(
            with_permissions(
                &state.pool,
                AuthUser {
                    id: user.id,
                    username: user.username,
                    full_name: user.full_name,
                    email: user.email,
                    role: user.role,
                    totp_enabled: user.totp_enabled != 0,
                    permissions: Vec::new(),
                },
            )
            .await,
        ),
    ))
}

pub async fn logout(
    State(state): State<AppState>,
    jar: CookieJar,
) -> AppResult<(CookieJar, Json<serde_json::Value>)> {
    if let Some(c) = jar.get(SESSION_COOKIE) {
        let token_hash = hash_token(c.value());
        let _ = sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
            .bind(token_hash)
            .execute(&state.pool)
            .await;
    }

    let mut cookie = Cookie::from(SESSION_COOKIE);
    cookie.set_path("/");
    Ok((jar.remove(cookie), Json(json!({ "ok": true }))))
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordRequest {
    pub current_password: String,
    pub new_password: String,
}

pub async fn change_my_password(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    jar: CookieJar,
    Json(payload): Json<ChangePasswordRequest>,
) -> AppResult<(CookieJar, Json<serde_json::Value>)> {
    if payload.new_password.len() < 8 {
        return Err(AppError::BadRequest(
            "La nueva contraseña debe tener al menos 8 caracteres".into(),
        ));
    }
    let (hash,): (String,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = $1")
        .bind(&actor.id)
        .fetch_one(&state.pool)
        .await?;
    if !verify_password(&payload.current_password, &hash) {
        return Err(AppError::BadRequest("La contraseña actual es incorrecta".into()));
    }
    let new_hash = hash_password(&payload.new_password)?;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3")
        .bind(&new_hash)
        .bind(&now)
        .bind(&actor.id)
        .execute(&state.pool)
        .await?;

    sqlx::query("DELETE FROM sessions WHERE user_id = $1")
        .bind(&actor.id)
        .execute(&state.pool)
        .await?;

    if let Err(err) = record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "auth.password_change",
        "user",
        Some(&actor.id),
        "Cambió su propia contraseña y cerró las sesiones abiertas",
        None,
        ip.as_deref(),
    )
    .await
    {
        let _ = sqlx::query("UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3")
            .bind(hash)
            .bind(&now)
            .bind(&actor.id)
            .execute(&state.pool)
            .await;
        return Err(err.into());
    }

    let mut cookie = Cookie::from(SESSION_COOKIE);
    cookie.set_path("/");
    cookie.set_http_only(true);
    cookie.set_same_site(SameSite::Lax);
    cookie.set_secure(state.config.effective_secure_cookies());
    Ok((jar.remove(cookie), Json(json!({ "ok": true, "relogin": true }))))
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct SessionRow {
    pub id: String,
    pub client_ip: Option<String>,
    pub user_agent: Option<String>,
    pub created_at: String,
    pub expires_at: String,
}

pub async fn list_my_sessions(
    State(state): State<AppState>,
    actor: AuthUser,
) -> AppResult<Json<Vec<SessionRow>>> {
    let rows = sqlx::query_as::<_, SessionRow>(
        r#"
        SELECT id, client_ip, user_agent, created_at, expires_at
        FROM sessions
        WHERE user_id = $1 AND expires_at > $2
        ORDER BY created_at DESC
        "#,
    )
    .bind(&actor.id)
    .bind(Utc::now().to_rfc3339())
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

pub async fn revoke_my_session(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(session_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    sqlx::query("DELETE FROM sessions WHERE id = $1 AND user_id = $2")
        .bind(&session_id)
        .bind(&actor.id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct UserRow {
    pub id: String,
    pub username: String,
    pub full_name: String,
    pub email: Option<String>,
    pub role: String,
    pub is_active: i64,
    pub created_at: String,
    pub last_login_at: Option<String>,
}

pub async fn list_users(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<UserRow>>> {
    user.require_permission("users.manage")?;
    let rows = sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, username, full_name, email, role, is_active, created_at, last_login_at
        FROM users
        ORDER BY created_at ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct OperatorRow {
    pub id: String,
    pub full_name: String,
    pub role: String,
}

/// Técnicos y administradores activos, para asignar incidentes.
pub async fn list_operators(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<OperatorRow>>> {
    user.require_any_permission(&["tickets.operate", "incidents.operate"])?;
    let rows = sqlx::query_as::<_, OperatorRow>(
        r#"
        SELECT id, full_name, role
        FROM users
        WHERE is_active = 1 AND (
            role IN ('admin', 'technician')
            OR role IN (SELECT role_key FROM role_permissions WHERE permission IN ('tickets.operate', 'incidents.operate'))
        )
        ORDER BY full_name ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

#[derive(Debug, Deserialize)]
pub struct CreateUserRequest {
    pub username: String,
    pub full_name: String,
    pub email: Option<String>,
    pub password: String,
    pub role: String,
}

pub async fn create_user(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateUserRequest>,
) -> AppResult<Json<UserRow>> {
    actor.require_permission("users.manage")?;
    crate::license::ensure_seat_available(&state).await?;

    if !crate::roles::role_exists(&state.pool, payload.role.as_str()).await {
        return Err(AppError::BadRequest("Rol inválido".to_string()));
    }
    let granted = crate::permissions::role_permissions(&state.pool, payload.role.as_str()).await?;
    for permission in &granted {
        if !actor.has_permission(permission) {
            return Err(AppError::Forbidden);
        }
    }
    let username = payload.username.trim().to_string();
    if username.len() < 3 || payload.password.len() < 8 {
        return Err(AppError::BadRequest(
            "Usuario (mín 3) y contraseña (mín 8) requeridos".to_string(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let pw_hash = hash_password(&payload.password)?;

    let res = sqlx::query(
        r#"
        INSERT INTO users (id, username, full_name, email, password_hash, role, is_active, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
        "#,
    )
    .bind(&id)
    .bind(&username)
    .bind(payload.full_name.trim())
    .bind(&payload.email)
    .bind(pw_hash)
    .bind(&payload.role)
    .bind(&now)
    .bind(&now)
    .execute(&state.pool)
    .await;

    if let Err(sqlx::Error::Database(db_err)) = res {
        if db_err.is_unique_violation()
            || db_err.code().as_deref() == Some("23505")
            || db_err.message().to_ascii_uppercase().contains("UNIQUE")
        {
            return Err(AppError::Conflict("El nombre de usuario ya existe".to_string()));
        }
        return Err(AppError::Database(sqlx::Error::Database(db_err)));
    } else if let Err(e) = res {
        return Err(AppError::Database(e));
    }

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "user.create",
        "user",
        Some(&id),
        &format!("Creó usuario '{}' con rol '{}'", username, payload.role),
        Some(json!({ "role": payload.role })),
        ip.as_deref(),
    )
    .await?;

    let created = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, full_name, email, role, is_active, created_at, last_login_at FROM users WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(created))
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserRequest {
    pub full_name: Option<String>,
    pub email: Option<String>,
    pub role: Option<String>,
    pub is_active: Option<bool>,
    pub password: Option<String>,
}

pub async fn update_user(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<UpdateUserRequest>,
) -> AppResult<Json<UserRow>> {
    actor.require_permission("users.manage")?;

    let existing = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, full_name, email, role, is_active, created_at, last_login_at FROM users WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Usuario no encontrado".to_string()))?;

    let new_role = payload.role.clone().unwrap_or(existing.role.clone());
    if !crate::roles::role_exists(&state.pool, new_role.as_str()).await {
        return Err(AppError::BadRequest("Rol inválido".to_string()));
    }
    if payload.role.is_some() {
        let granted = crate::permissions::role_permissions(&state.pool, new_role.as_str()).await?;
        for permission in &granted {
            if !actor.has_permission(permission) {
                return Err(AppError::Forbidden);
            }
        }
    }
    let new_active = payload
        .is_active
        .map(|b| if b { 1 } else { 0 })
        .unwrap_or(existing.is_active);

    if existing.is_active == 0 && new_active == 1 {
        crate::license::ensure_seat_available(&state).await?;
    }

    if actor.id == id && new_active == 0 {
        return Err(AppError::BadRequest(
            "No puedes desactivar tu propia cuenta".to_string(),
        ));
    }
    if actor.id == id && new_role != existing.role {
        let next = crate::permissions::effective_permissions(&state.pool, &id, &new_role).await?;
        if actor.has_permission("roles.manage") && !next.iter().any(|p| p == "roles.manage") {
            return Err(AppError::BadRequest(
                "No puedes quitarte la gestión de roles".to_string(),
            ));
        }
    }
    let currently_manages_roles = crate::permissions::effective_permissions(&state.pool, &id, &existing.role)
        .await?
        .iter()
        .any(|p| p == "roles.manage");
    if currently_manages_roles && existing.is_active == 1 {
        let next_perms = crate::permissions::effective_permissions(&state.pool, &id, &new_role).await?;
        let keeps_manage = new_active == 1 && next_perms.iter().any(|p| p == "roles.manage");
        if !keeps_manage {
            let others = sqlx::query_as::<_, (String, String)>(
                "SELECT id, role FROM users WHERE is_active = 1 AND id != $1",
            )
            .bind(&id)
            .fetch_all(&state.pool)
            .await?;
            let mut remaining = 0;
            for (other_id, other_role) in others {
                let perms = crate::permissions::effective_permissions(&state.pool, &other_id, &other_role).await?;
                if perms.iter().any(|p| p == "roles.manage") {
                    remaining += 1;
                }
            }
            if remaining == 0 {
                return Err(AppError::BadRequest(
                    "Debe quedar al menos un usuario activo que pueda gestionar roles".to_string(),
                ));
            }
        }
    }

    if existing.role == "admin" && (new_role != "admin" || new_active == 0) {
        let admins = sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1 AND id != $1",
        )
        .bind(&id)
        .fetch_one(&state.pool)
        .await?;
        if admins == 0 {
            return Err(AppError::BadRequest(
                "Debe quedar al menos un administrador activo".to_string(),
            ));
        }
    }

    let now = Utc::now().to_rfc3339();
    if let Some(pw) = payload.password.as_deref().filter(|s| !s.is_empty()) {
        if pw.len() < 8 {
            return Err(AppError::BadRequest(
                "La nueva contraseña debe tener al menos 8 caracteres".to_string(),
            ));
        }
        let hash = hash_password(pw)?;
        sqlx::query("UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3")
            .bind(hash)
            .bind(&now)
            .bind(&id)
            .execute(&state.pool)
            .await?;
        sqlx::query("DELETE FROM sessions WHERE user_id = $1")
            .bind(&id)
            .execute(&state.pool)
            .await?;
    }

    let new_full_name = payload.full_name.unwrap_or(existing.full_name.clone());
    let new_email = payload.email.or(existing.email.clone());

    sqlx::query(
        r#"
        UPDATE users
        SET full_name = $1, email = $2, role = $3, is_active = $4, updated_at = $5
        WHERE id = $6
        "#,
    )
    .bind(&new_full_name)
    .bind(&new_email)
    .bind(&new_role)
    .bind(new_active)
    .bind(&now)
    .bind(&id)
    .execute(&state.pool)
    .await?;

    if new_active == 0 {
        sqlx::query("DELETE FROM sessions WHERE user_id = $1")
            .bind(&id)
            .execute(&state.pool)
            .await?;
    }

    record_audit_with_diff(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "user.update",
        "user",
        Some(&id),
        &format!(
            "Actualizó usuario '{}' (rol: {}, activo: {})",
            existing.username,
            new_role,
            new_active == 1
        ),
        None,
        Some(json!({ "role": existing.role, "is_active": existing.is_active, "full_name": existing.full_name })),
        Some(json!({ "role": new_role, "is_active": new_active, "full_name": new_full_name })),
        ip.as_deref(),
    )
    .await?;

    let updated = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, full_name, email, role, is_active, created_at, last_login_at FROM users WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(updated))
}

pub async fn delete_user(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("users.manage")?;
    if actor.id == id {
        return Err(AppError::BadRequest(
            "No puedes eliminar tu propio usuario".to_string(),
        ));
    }

    let existing = sqlx::query_as::<_, UserRow>(
        "SELECT id, username, full_name, email, role, is_active, created_at, last_login_at FROM users WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Usuario no encontrado".to_string()))?;

    let manages_roles = crate::permissions::effective_permissions(&state.pool, &id, &existing.role)
        .await?
        .iter()
        .any(|p| p == "roles.manage");
    if manages_roles && existing.is_active == 1 {
        let others = sqlx::query_as::<_, (String, String)>(
            "SELECT id, role FROM users WHERE is_active = 1 AND id != $1",
        )
        .bind(&id)
        .fetch_all(&state.pool)
        .await?;
        let mut remaining = 0;
        for (other_id, other_role) in others {
            let perms = crate::permissions::effective_permissions(&state.pool, &other_id, &other_role).await?;
            if perms.iter().any(|p| p == "roles.manage") {
                remaining += 1;
            }
        }
        if remaining == 0 {
            return Err(AppError::BadRequest(
                "Debe quedar al menos un usuario activo que pueda gestionar roles".to_string(),
            ));
        }
    }

    if existing.role == "admin" && existing.is_active == 1 {
        let admins = sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1 AND id != $1",
        )
        .bind(&id)
        .fetch_one(&state.pool)
        .await?;
        if admins == 0 {
            return Err(AppError::BadRequest(
                "Debe quedar al menos un administrador activo".to_string(),
            ));
        }
    }

    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "user.delete",
        "user",
        Some(&id),
        &format!("Eliminó usuario '{}'", existing.username),
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(json!({ "ok": true })))
}

async fn db_rate_locked_until(
    state: &AppState,
    rate_key: &str,
) -> AppResult<Option<chrono::DateTime<Utc>>> {
    let row: Option<(i64, String, Option<String>)> = sqlx::query_as(
        "SELECT failures, window_start, locked_until FROM login_rate_limits WHERE rate_key = $1",
    )
    .bind(rate_key)
    .fetch_optional(&state.pool)
    .await?;
    let Some((_failures, _window, locked)) = row else {
        return Ok(None);
    };
    let Some(locked) = locked else {
        return Ok(None);
    };
    let until = DateTime::parse_from_rfc3339(&locked)
        .map(|t| t.with_timezone(&Utc))
        .ok();
    Ok(until.filter(|t| *t > Utc::now()))
}

async fn register_login_failure(state: &AppState, rate_key: &str) -> AppResult<()> {
    let now = Utc::now();
    let existing: Option<(i64, String)> =
        sqlx::query_as("SELECT failures, window_start FROM login_rate_limits WHERE rate_key = $1")
            .bind(rate_key)
            .fetch_optional(&state.pool)
            .await?;
    let (failures, window_start) = if let Some((f, w)) = existing {
        let start = DateTime::parse_from_rfc3339(&w)
            .map(|t| t.with_timezone(&Utc))
            .unwrap_or(now);
        if now - start > Duration::seconds(600) {
            (1, now)
        } else {
            (f + 1, start)
        }
    } else {
        (1, now)
    };
    let locked = if failures >= 5 {
        Some((now + Duration::seconds(300)).to_rfc3339())
    } else {
        None
    };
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
    .bind(rate_key)
    .bind(failures)
    .bind(window_start.to_rfc3339())
    .bind(&locked)
    .execute(&state.pool)
    .await?;

    state
        .login_limiter
        .lock()
        .await
        .insert(rate_key.to_string(), Instant::now());
    Ok(())
}

async fn clear_login_failures(state: &AppState, rate_key: &str) -> AppResult<()> {
    sqlx::query("DELETE FROM login_rate_limits WHERE rate_key = $1")
        .bind(rate_key)
        .execute(&state.pool)
        .await?;
    state.login_limiter.lock().await.remove(rate_key);
    Ok(())
}

async fn provision_ldap_user(state: &AppState, username: &str) -> AppResult<()> {
    let role = match state.config.ldap.default_role.as_str() {
        "admin" | "technician" | "auditor" | "reporter" => state.config.ldap.default_role.clone(),
        _ => "technician".into(),
    };
    let existing: Option<String> = sqlx::query_scalar("SELECT id FROM users WHERE username = $1")
        .bind(username)
        .fetch_optional(&state.pool)
        .await?;
    if existing.is_none() {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let random_pw = format!("ldap-{}", generate_token());
        let hash = hash_password(&random_pw)?;
        sqlx::query(
            r#"
            INSERT INTO users (id, username, full_name, email, password_hash, role, is_active, created_at, updated_at)
            VALUES ($1, $2, $3, NULL, $4, $5, 1, $6, $7)
            "#,
        )
        .bind(&id)
        .bind(username)
        .bind(username)
        .bind(hash)
        .bind(&role)
        .bind(&now)
        .bind(&now)
        .execute(&state.pool)
        .await?;
    }
    Ok(())
}

fn verify_totp(secret_b32: &str, code: &str) -> bool {
    let Ok(secret) = Secret::try_from_base32(secret_b32) else {
        return false;
    };
    let Ok(totp) = Builder::new()
        .with_algorithm(Algorithm::SHA1)
        .with_digits(6)
        .with_skew(1)
        .with_step_duration(30)
        .with_secret(secret)
        .with_issuer(Some("MON-RED"))
        .build()
    else {
        return false;
    };
    totp.check_current(code).is_some()
}

#[derive(Debug, Serialize)]
pub struct TotpSetupResponse {
    pub secret: String,
    pub otpauth_url: String,
}

pub async fn begin_totp_setup(
    State(state): State<AppState>,
    actor: AuthUser,
) -> AppResult<Json<TotpSetupResponse>> {
    let secret = Secret::generate();
    let encoded = secret.to_base32();
    let issuer = crate::company::effective_organization_name(
        &state.pool,
        &state.config.server.organization_name,
    )
    .await;
    let totp = Builder::new()
        .with_algorithm(Algorithm::SHA1)
        .with_digits(6)
        .with_skew(1)
        .with_step_duration(30)
        .with_secret(secret)
        .with_account_name(actor.username.clone())
        .with_issuer(Some(issuer))
        .build()
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let url = totp
        .to_url()
        .map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query("UPDATE users SET totp_secret = $1, totp_enabled = 0, updated_at = $2 WHERE id = $3")
        .bind(&encoded)
        .bind(Utc::now().to_rfc3339())
        .bind(&actor.id)
        .execute(&state.pool)
        .await?;
    Ok(Json(TotpSetupResponse {
        secret: encoded,
        otpauth_url: url,
    }))
}

#[derive(Debug, Deserialize)]
pub struct ConfirmTotpRequest {
    pub code: String,
}

pub async fn confirm_totp_setup(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<ConfirmTotpRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let secret: Option<String> = sqlx::query_scalar("SELECT totp_secret FROM users WHERE id = $1")
        .bind(&actor.id)
        .fetch_optional(&state.pool)
        .await?
        .flatten();
    let Some(secret) = secret else {
        return Err(AppError::BadRequest("Primero genera el secreto MFA".into()));
    };
    if !verify_totp(&secret, payload.code.trim()) {
        return Err(AppError::BadRequest("Código MFA incorrecto".into()));
    }
    sqlx::query("UPDATE users SET totp_enabled = 1, updated_at = $1 WHERE id = $2")
        .bind(Utc::now().to_rfc3339())
        .bind(&actor.id)
        .execute(&state.pool)
        .await?;
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "auth.mfa_enable",
        "user",
        Some(&actor.id),
        "Activó autenticación MFA (TOTP)",
        None,
        ip.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

pub async fn disable_totp(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<ConfirmTotpRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let row: Option<(Option<String>, i64)> =
        sqlx::query_as("SELECT totp_secret, totp_enabled FROM users WHERE id = $1")
            .bind(&actor.id)
            .fetch_optional(&state.pool)
            .await?;
    let Some((secret, enabled)) = row else {
        return Err(AppError::NotFound("Usuario no encontrado".into()));
    };
    if enabled == 0 {
        return Ok(Json(json!({ "ok": true })));
    }
    let secret = secret.ok_or_else(|| AppError::BadRequest("MFA sin secreto".into()))?;
    if !verify_totp(&secret, payload.code.trim()) {
        return Err(AppError::BadRequest("Código MFA incorrecto".into()));
    }
    sqlx::query("UPDATE users SET totp_enabled = 0, totp_secret = NULL, updated_at = $1 WHERE id = $2")
        .bind(Utc::now().to_rfc3339())
        .bind(&actor.id)
        .execute(&state.pool)
        .await?;
    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "auth.mfa_disable",
        "user",
        Some(&actor.id),
        "Desactivó autenticación MFA",
        None,
        ip.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "ok": true })))
}

