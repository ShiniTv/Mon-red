//! Licencias offline firmadas (Ed25519). DRM comercial best-effort, no anti-tamper.
//! El producto operativo ya no aplica bloqueos; APIs/middleware quedan como no-op o legacy.

#![allow(dead_code)]

use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::company;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    body::Bytes,
    extract::{Multipart, State},
    http::Request,
    middleware::Next,
    response::Response,
    Json,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::{Duration, Utc};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::RwLock;

pub const ALL_FEATURES: &[&str] = &[
    "network_core",
    "noc",
    "scanner",
    "syslog",
    "tickets",
    "audit",
    "remote",
    "knowledge",
];

const LAST_SEEN_KEY: &str = "license_last_seen_utc";
const GRACE_DAYS: i64 = 7;
const CLOCK_SKEW_TOLERANCE_SECS: i64 = 3600;

/// Claves públicas embebidas (`key_id` → 32 bytes hex).
/// Generar/rotar con `cargo run --bin issue-license -- --gen-keys`.
fn embedded_public_keys() -> HashMap<&'static str, [u8; 32]> {
    let mut m = HashMap::new();
    // key_id 2026-01 — ver tools docs; sustituir en releases vendor.
    if let Ok(bytes) = hex::decode(include_str!("../license-keys/2026-01.pub").trim()) {
        if bytes.len() == 32 {
            let mut arr = [0u8; 32];
            arr.copy_from_slice(&bytes);
            m.insert("2026-01", arr);
        }
    }
    m
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LicensePayload {
    pub key_id: String,
    pub license_id: String,
    pub customer_id: String,
    pub org_name: String,
    pub edition: String,
    pub issued_at: String,
    pub expires_at: String,
    pub max_users: i64,
    pub features: Vec<String>,
    #[serde(default)]
    pub hw_fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LicenseFile {
    pub payload: LicensePayload,
    pub signature: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LicenseStatus {
    Valid,
    Grace,
    Expired,
    Missing,
    Invalid,
    ClockSkew,
}

#[derive(Debug, Clone, Serialize)]
pub struct LicensePublicView {
    pub status: LicenseStatus,
    pub licensed_to: Option<String>,
    pub customer_id: Option<String>,
    pub edition: Option<String>,
    pub expires_at: Option<String>,
    pub grace_ends_at: Option<String>,
    pub max_users: Option<i64>,
    pub users_active: Option<i64>,
    pub features: Vec<String>,
    pub license_id_suffix: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct LicenseRuntime {
    pub status: LicenseStatus,
    pub payload: Option<LicensePayload>,
    pub message: String,
}

impl Default for LicenseRuntime {
    fn default() -> Self {
        Self {
            status: LicenseStatus::Missing,
            payload: None,
            message: "No hay licencia instalada".into(),
        }
    }
}

pub type LicenseHandle = Arc<RwLock<LicenseRuntime>>;

pub fn new_handle() -> LicenseHandle {
    Arc::new(RwLock::new(LicenseRuntime::default()))
}

pub fn resolve_license_path(config_hint: Option<&str>) -> PathBuf {
    if let Ok(p) = std::env::var("MON_RED_LICENSE") {
        return PathBuf::from(p);
    }
    if let Some(h) = config_hint.filter(|s| !s.is_empty()) {
        return PathBuf::from(h);
    }
    PathBuf::from("license.lic")
}

fn verify_file(raw: &str) -> Result<LicensePayload, String> {
    let file: LicenseFile =
        serde_json::from_str(raw).map_err(|e| format!("JSON de licencia inválido: {e}"))?;
    let keys = embedded_public_keys();
    let pk_bytes = keys
        .get(file.payload.key_id.as_str())
        .ok_or_else(|| format!("key_id desconocido: {}", file.payload.key_id))?;
    let vk = VerifyingKey::from_bytes(pk_bytes).map_err(|e| format!("Clave pública inválida: {e}"))?;
    let sig_bytes = B64
        .decode(file.signature.trim())
        .map_err(|e| format!("Firma base64 inválida: {e}"))?;
    let sig = Signature::from_slice(&sig_bytes).map_err(|e| format!("Firma inválida: {e}"))?;
    let msg = serde_json::to_vec(&file.payload).map_err(|e| e.to_string())?;
    vk.verify(&msg, &sig)
        .map_err(|_| "Firma de licencia no válida".to_string())?;

    if file.payload.max_users < 1 {
        return Err("max_users debe ser >= 1".into());
    }
    for f in &file.payload.features {
        if !ALL_FEATURES.contains(&f.as_str()) {
            return Err(format!("Feature desconocida en licencia: {f}"));
        }
    }
    Ok(file.payload)
}

fn evaluate_status(payload: &LicensePayload, last_seen: Option<&str>) -> (LicenseStatus, String) {
    let now = Utc::now();
    if let Some(ls) = last_seen {
        if let Ok(seen) = chrono::DateTime::parse_from_rfc3339(ls) {
            let seen = seen.with_timezone(&Utc);
            if now + Duration::seconds(CLOCK_SKEW_TOLERANCE_SECS) < seen {
                return (
                    LicenseStatus::ClockSkew,
                    "El reloj del sistema parece atrasado respecto a la última validación de licencia"
                        .into(),
                );
            }
        }
    }

    let expires = match chrono::DateTime::parse_from_rfc3339(&payload.expires_at) {
        Ok(dt) => dt.with_timezone(&Utc),
        Err(_) => {
            return (
                LicenseStatus::Invalid,
                "expires_at de la licencia no es RFC3339".into(),
            );
        }
    };

    if now <= expires {
        return (LicenseStatus::Valid, "Licencia válida".into());
    }
    let grace_end = expires + Duration::days(GRACE_DAYS);
    if now <= grace_end {
        return (
            LicenseStatus::Grace,
            format!(
                "Licencia vencida; gracia hasta {}",
                grace_end.to_rfc3339()
            ),
        );
    }
    (
        LicenseStatus::Expired,
        "Licencia vencida; solo lectura limitada. Renueva e importa un .lic nuevo.".into(),
    )
}

async fn load_last_seen(pool: &sqlx::SqlitePool) -> Option<String> {
    sqlx::query_scalar::<_, String>("SELECT value FROM app_settings WHERE key = ?")
        .bind(LAST_SEEN_KEY)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
}

async fn store_last_seen(pool: &sqlx::SqlitePool) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        "#,
    )
    .bind(LAST_SEEN_KEY)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn load_into(
    handle: &LicenseHandle,
    pool: &sqlx::SqlitePool,
    path: &Path,
) -> LicenseRuntime {
    let runtime = if !path.is_file() {
        LicenseRuntime {
            status: LicenseStatus::Missing,
            payload: None,
            message: format!("No se encontró licencia en {}", path.display()),
        }
    } else {
        match std::fs::read_to_string(path) {
            Ok(raw) => match verify_file(&raw) {
                Ok(payload) => {
                    let last_seen = load_last_seen(pool).await;
                    let (status, message) = evaluate_status(&payload, last_seen.as_deref());
                    if matches!(status, LicenseStatus::Valid | LicenseStatus::Grace) {
                        let _ = store_last_seen(pool).await;
                    }
                    LicenseRuntime {
                        status,
                        payload: Some(payload),
                        message,
                    }
                }
                Err(msg) => LicenseRuntime {
                    status: LicenseStatus::Invalid,
                    payload: None,
                    message: msg,
                },
            },
            Err(e) => LicenseRuntime {
                status: LicenseStatus::Invalid,
                payload: None,
                message: format!("No se pudo leer la licencia: {e}"),
            },
        }
    };

    *handle.write().await = runtime.clone();
    runtime
}

pub async fn public_view(state: &AppState) -> LicensePublicView {
    let rt = state.license.read().await.clone();
    let users_active = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users WHERE is_active = 1")
        .fetch_one(&state.pool)
        .await
        .unwrap_or(0);

    let license_id_suffix = rt.payload.as_ref().map(|p| {
        let id = p.license_id.as_str();
        if id.len() <= 8 {
            id.to_string()
        } else {
            format!("…{}", &id[id.len() - 8..])
        }
    });

    let grace_ends_at = rt.payload.as_ref().and_then(|p| {
        chrono::DateTime::parse_from_rfc3339(&p.expires_at)
            .ok()
            .map(|dt| (dt.with_timezone(&Utc) + Duration::days(GRACE_DAYS)).to_rfc3339())
    });

    LicensePublicView {
        status: rt.status,
        licensed_to: rt.payload.as_ref().map(|p| p.org_name.clone()),
        customer_id: rt.payload.as_ref().map(|p| p.customer_id.clone()),
        edition: rt.payload.as_ref().map(|p| p.edition.clone()),
        expires_at: rt.payload.as_ref().map(|p| p.expires_at.clone()),
        grace_ends_at,
        max_users: rt.payload.as_ref().map(|p| p.max_users),
        users_active: Some(users_active),
        features: rt
            .payload
            .as_ref()
            .map(|p| p.features.clone())
            .unwrap_or_default(),
        license_id_suffix,
        message: rt.message,
    }
}

pub async fn has_feature(_state: &AppState, _feature: &str) -> bool {
    // Licensing retired — all modules available.
    true
}

pub async fn require_feature(_state: &AppState, _feature: &str) -> AppResult<()> {
    // Licensing retired.
    Ok(())
}

pub async fn require_business_access(_state: &AppState) -> AppResult<()> {
    // Licensing retired.
    Ok(())
}

pub async fn require_mutation_allowed(_state: &AppState) -> AppResult<()> {
    // Licensing retired.
    Ok(())
}

pub async fn ensure_seat_available(_state: &AppState) -> AppResult<()> {
    // Licensing / seat caps retired.
    Ok(())
}

pub async fn maybe_seed_company_from_license(state: &AppState) -> AppResult<()> {
    let org = {
        let rt = state.license.read().await;
        match (&rt.status, &rt.payload) {
            (LicenseStatus::Valid | LicenseStatus::Grace, Some(p)) => p.org_name.clone(),
            _ => return Ok(()),
        }
    };
    let mut profile = company::load_profile(state).await?;
    if company::is_placeholder_org(&profile.name) {
        profile.name = org;
        profile.updated_at = Some(Utc::now().to_rfc3339());
        let json = serde_json::to_string(&profile)
            .map_err(|e| AppError::Internal(e.to_string()))?;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            INSERT INTO app_settings (key, value, updated_at) VALUES ('company_profile', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            "#,
        )
        .bind(&json)
        .bind(&now)
        .execute(&state.pool)
        .await?;
    }
    Ok(())
}

fn path_allowed_without_license(path: &str, method: &str) -> bool {
    let p = path.trim_end_matches('/');
    if p.starts_with("/api/local") {
        return true;
    }
    if p.starts_with("/api/auth") {
        return true;
    }
    if p == "/api/license" || p.starts_with("/api/license/") {
        return true;
    }
    if p == "/api/system/health" || p == "/api/system/preflight" {
        return true;
    }
    // Branding en login / cabecera sin licencia cargada aún.
    if matches!(method, "GET" | "HEAD")
        && (p == "/api/company/logo" || p == "/api/company/system-logo")
    {
        return true;
    }
    let _ = method;
    false
}

fn path_readonly_when_expired(path: &str, method: &str) -> bool {
    if !matches!(method, "GET" | "HEAD") {
        return false;
    }
    let p = path.trim_end_matches('/');
    p == "/api/overview"
        || p == "/api/topology"
        || p.starts_with("/api/devices")
        || p == "/api/events"
        || p == "/api/handoff"
        || p == "/api/company"
        || p == "/api/system/info"
        || p == "/api/license"
}

pub async fn license_middleware(
    State(_state): State<AppState>,
    req: Request<axum::body::Body>,
    next: Next,
) -> Response {
    // Licensing retired — always allow.
    let _ = _state;
    next.run(req).await
}

pub fn feature_for_path(path: &str) -> Option<&'static str> {
    let p = path.trim_end_matches('/');
    if p.starts_with("/api/scanner") || p.starts_with("/api/findings") {
        return Some("scanner");
    }
    if p.starts_with("/api/syslog") {
        return Some("syslog");
    }
    if p.starts_with("/api/service-records")
        || p.starts_with("/api/services")
        || p.starts_with("/api/public-report")
        || p.starts_with("/api/system/public-report")
        || p.starts_with("/api/issue-summary")
    {
        return Some("tickets");
    }
    if p.starts_with("/api/audit")
        || p.starts_with("/api/reports")
        || p.starts_with("/api/scheduled-reports")
    {
        return Some("audit");
    }
    if p.starts_with("/api/knowledge") {
        return Some("knowledge");
    }
    if p.contains("/remote") || p.ends_with("/rdp") || p.starts_with("/api/remote") {
        return Some("remote");
    }
    // network_core / noc cover general device/incident/monitor — always checked as network_core for devices
    if p.starts_with("/api/devices")
        || p.starts_with("/api/overview")
        || p.starts_with("/api/topology")
        || p.starts_with("/api/incidents")
        || p.starts_with("/api/alert")
        || p.starts_with("/api/runbooks")
        || p.starts_with("/api/maintenance")
        || p.starts_with("/api/snmp")
        || p.starts_with("/api/agent")
        || p.starts_with("/api/handoff")
        || p.starts_with("/api/duty")
        || p.starts_with("/api/shifts")
    {
        return Some("network_core");
    }
    None
}

pub async fn feature_middleware(
    State(_state): State<AppState>,
    req: Request<axum::body::Body>,
    next: Next,
) -> Response {
    // Feature gating by license retired — always allow.
    let _ = _state;
    next.run(req).await
}

pub async fn get_license(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<LicensePublicView>> {
    // Lectura para cualquier usuario autenticado (banner / seats).
    let _ = user;
    Ok(Json(public_view(&state).await))
}

/// Importación autenticada (settings.manage).
pub async fn import_license(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    mut multipart: Multipart,
) -> AppResult<Json<LicensePublicView>> {
    actor.require_permission("settings.manage")?;
    let mut raw: Option<String> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart inválido: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        if matches!(name.as_str(), "file" | "license" | "lic") {
            let bytes = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("Error leyendo archivo: {e}")))?;
            raw = Some(String::from_utf8_lossy(&bytes).to_string());
        }
    }
    let Some(raw) = raw else {
        return Err(AppError::BadRequest(
            "Falta el archivo de licencia (campo 'file')".into(),
        ));
    };
    install_license_bytes(&state, &raw, Some(&actor), ip.as_deref()).await
}

/// Importación loopback sin sesión (bootstrap / panel control).
pub async fn import_license_local(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
    body: Bytes,
) -> AppResult<Json<LicensePublicView>> {
    crate::local_control::require_loopback_ip(ip.as_deref())?;
    let raw = String::from_utf8_lossy(&body).to_string();
    // Accept raw JSON body or multipart-ish plain text
    install_license_bytes(&state, &raw, None, ip.as_deref()).await
}

async fn install_license_bytes(
    state: &AppState,
    raw: &str,
    actor: Option<&AuthUser>,
    ip: Option<&str>,
) -> AppResult<Json<LicensePublicView>> {
    let payload = verify_file(raw).map_err(AppError::BadRequest)?;
    let path = resolve_license_path(state.config.license.path.as_deref());
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    // Re-serialize canonical file
    let file = LicenseFile {
        payload: payload.clone(),
        signature: {
            // keep original signature from parsed file
            let parsed: LicenseFile = serde_json::from_str(raw)
                .map_err(|e| AppError::BadRequest(e.to_string()))?;
            parsed.signature
        },
    };
    let out = serde_json::to_string_pretty(&file)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    std::fs::write(&path, out).map_err(|e| {
        AppError::Internal(format!("No se pudo guardar license.lic: {e}"))
    })?;

    load_into(&state.license, &state.pool, &path).await;
    let _ = maybe_seed_company_from_license(state).await;

    record_audit(
        &state.pool,
        actor.map(|a| a.id.as_str()),
        actor.map(|a| a.username.as_str()).unwrap_or("local"),
        "license.import",
        "license",
        Some(&payload.license_id),
        &format!(
            "Importó licencia para {} ({})",
            payload.org_name, payload.customer_id
        ),
        Some(json!({
            "customer_id": payload.customer_id,
            "edition": payload.edition,
            "expires_at": payload.expires_at,
            "max_users": payload.max_users,
        })),
        ip,
    )
    .await?;

    Ok(Json(public_view(state).await))
}

pub async fn get_license_local(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<LicensePublicView>> {
    crate::local_control::require_loopback_ip(ip.as_deref())?;
    Ok(Json(public_view(&state).await))
}
