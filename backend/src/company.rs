//! Perfil de empresa (datos para informes, branding y nombre visible).

use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    body::Bytes,
    extract::{Multipart, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use chrono::Utc;
use image::{ImageFormat, ImageReader, Limits};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::io::Cursor;
use std::path::{Path, PathBuf};

const SETTING_KEY: &str = "company_profile";
/// Default neutro del binario comercial (sin marca de un cliente concreto).
pub const DEFAULT_ORG_NAME: &str = "Organización";
/// Nombre visible del sistema si la instancia no define uno propio.
/// El motor/vendor siempre es MON-RED; `product_name` es la cara de la instalación
/// (nombre comercial de la instalación; vacío → MON-RED).
pub const DEFAULT_PRODUCT_NAME: &str = "MON-RED";
/// Logo de la empresa (cliente) — cabecera de informes.
const LOGO_REL: &str = "company/logo.png";
/// Logo del sistema / departamento — reemplaza el mark MON-RED en la UI.
const SYSTEM_LOGO_REL: &str = "company/system-logo.png";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompanyProfile {
    pub name: String,
    /// Nombre visible del sistema en esta instalación (no el motor).
    /// Nombre comercial de la instalación. Vacío → MON-RED.
    #[serde(default)]
    pub product_name: String,
    #[serde(default)]
    pub legal_name: String,
    #[serde(default)]
    pub tax_id: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub city: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub website: String,
    #[serde(default)]
    pub report_footer: String,
    /// Logo de la empresa (cliente) para informes.
    #[serde(default)]
    pub has_logo: bool,
    /// Logo del sistema/departamento (reemplaza MON-RED en chrome).
    #[serde(default)]
    pub has_system_logo: bool,
    #[serde(default)]
    pub updated_at: Option<String>,
}

impl Default for CompanyProfile {
    fn default() -> Self {
        Self {
            name: DEFAULT_ORG_NAME.to_string(),
            product_name: String::new(),
            legal_name: String::new(),
            tax_id: String::new(),
            address: String::new(),
            city: String::new(),
            phone: String::new(),
            email: String::new(),
            website: String::new(),
            report_footer: String::new(),
            has_logo: false,
            has_system_logo: false,
            updated_at: None,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct UpdateCompanyProfile {
    pub name: String,
    #[serde(default)]
    pub product_name: Option<String>,
    #[serde(default)]
    pub legal_name: Option<String>,
    #[serde(default)]
    pub tax_id: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub website: Option<String>,
    #[serde(default)]
    pub report_footer: Option<String>,
}

pub fn is_placeholder_org(name: &str) -> bool {
    let n = name.trim();
    n.is_empty()
        || n.eq_ignore_ascii_case("Organización")
        || n.eq_ignore_ascii_case("Organizacion")
        || n.eq_ignore_ascii_case("Mi Empresa")
        || n.eq_ignore_ascii_case("MON-RED Enterprise")
        || n.eq_ignore_ascii_case("MON-RED")
}

fn logo_path(media_dir: &str) -> PathBuf {
    Path::new(media_dir).join(LOGO_REL)
}

fn system_logo_path(media_dir: &str) -> PathBuf {
    Path::new(media_dir).join(SYSTEM_LOGO_REL)
}

/// Crea `media/company` al arrancar para evitar fallos de primera subida.
pub fn ensure_media_layout(media_dir: &str) {
    let company = Path::new(media_dir).join("company");
    if let Err(e) = std::fs::create_dir_all(&company) {
        tracing::warn!("No se pudo crear {}: {e}", company.display());
    }
}

fn decode_logo_image(bytes: &[u8]) -> AppResult<image::DynamicImage> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| AppError::BadRequest("No se pudo detectar el formato de la imagen".into()))?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    // Evita bombas de descompresión que matan el proceso (el navegador ve "Failed to fetch").
    limits.max_alloc = Some(64 * 1024 * 1024);
    let mut reader = reader;
    reader.limits(limits);
    reader
        .decode()
        .map_err(|_| AppError::BadRequest(
            "El archivo no es una imagen válida (usa PNG, JPG, WebP o GIF; máx. ~10 MB)".into(),
        ))
}

fn logo_exists(media_dir: &str) -> bool {
    logo_path(media_dir).is_file()
}

fn system_logo_exists(media_dir: &str) -> bool {
    system_logo_path(media_dir).is_file()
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

fn normalize_profile(mut profile: CompanyProfile, media_dir: &str) -> CompanyProfile {
    profile.has_logo = logo_exists(media_dir);
    profile.has_system_logo = system_logo_exists(media_dir);
    if profile.name.trim().is_empty() {
        profile.name = DEFAULT_ORG_NAME.to_string();
    }
    profile.product_name = profile.product_name.trim().to_string();
    profile
}

async fn read_multipart_image(
    multipart: &mut Multipart,
    max_bytes: u64,
) -> AppResult<Bytes> {
    let mut file_bytes: Option<Bytes> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart inválido: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        if matches!(name.as_str(), "file" | "logo" | "image") {
            let data = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("Error leyendo archivo: {e}")))?;
            if data.len() as u64 > max_bytes {
                return Err(AppError::BadRequest(format!(
                    "La imagen supera el límite de {} MB",
                    max_bytes / (1024 * 1024)
                )));
            }
            file_bytes = Some(data);
        }
    }
    file_bytes.ok_or_else(|| AppError::BadRequest("Falta el archivo (campo 'file')".into()))
}

fn save_logo_png(bytes: &[u8], dest: &Path) -> AppResult<()> {
    let img = decode_logo_image(bytes)?;
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            AppError::Internal(format!("No se pudo crear carpeta de logo: {e}"))
        })?;
    }
    let resized = if img.width() > 800 {
        img.resize(800, 800, image::imageops::FilterType::Lanczos3)
    } else {
        img
    };
    resized
        .save_with_format(dest, ImageFormat::Png)
        .map_err(|e| AppError::Internal(format!("No se pudo guardar el logo: {e}")))?;
    Ok(())
}

fn serve_png(dest: &Path, missing_msg: &str) -> AppResult<impl IntoResponse> {
    if !dest.is_file() {
        return Err(AppError::NotFound(missing_msg.into()));
    }
    let bytes = std::fs::read(dest)
        .map_err(|e| AppError::Internal(format!("No se pudo leer el logo: {e}")))?;
    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, "image/png".parse().unwrap());
    headers.insert(
        header::CACHE_CONTROL,
        "private, max-age=300".parse().unwrap(),
    );
    Ok((StatusCode::OK, headers, bytes))
}

/// HTML del logo de empresa embebido (data URI) para reportes offline / air-gap.
/// Si no hay logo, texto escapado del nombre de organización.
pub fn embedded_company_logo_html(media_dir: &str, org_fallback: &str) -> String {
    let path = logo_path(media_dir);
    if path.is_file() {
        if let Ok(bytes) = std::fs::read(&path) {
            use base64::Engine;
            let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
            return format!(
                r#"<img src="data:image/png;base64,{b64}" alt="" style="max-width:100%;max-height:72px;object-fit:contain" />"#
            );
        }
    }
    let safe: String = org_fallback
        .chars()
        .map(|c| match c {
            '&' => "&amp;".into(),
            '<' => "&lt;".into(),
            '>' => "&gt;".into(),
            '"' => "&quot;".into(),
            _ => c.to_string(),
        })
        .collect();
    format!(r#"{safe}<br/><span style="font-size:11px;opacity:.7">sin logo</span>"#)
}

/// Nombre visible del sistema en la UI (perfil → default MON-RED).
pub fn resolve_product_name(product_name: &str) -> String {
    let n = product_name.trim();
    if n.is_empty() {
        DEFAULT_PRODUCT_NAME.to_string()
    } else {
        n.chars().take(64).collect()
    }
}

pub async fn effective_product_name(pool: &sqlx::PgPool) -> String {
    if let Some(profile) = load_raw(pool).await {
        return resolve_product_name(&profile.product_name);
    }
    DEFAULT_PRODUCT_NAME.to_string()
}

async fn load_raw(pool: &sqlx::PgPool) -> Option<CompanyProfile> {
    let raw = setting_get(pool, SETTING_KEY).await?;
    serde_json::from_str(&raw).ok()
}

async fn persist(pool: &sqlx::PgPool, profile: &CompanyProfile) -> AppResult<()> {
    let json = serde_json::to_string(profile)
        .map_err(|e| AppError::Internal(format!("No se pudo serializar perfil de empresa: {e}")))?;
    setting_set(pool, SETTING_KEY, &json).await
}

/// Nombre efectivo de organización (perfil de empresa → config → default).
pub async fn effective_organization_name(pool: &sqlx::PgPool, config_fallback: &str) -> String {
    if let Some(profile) = load_raw(pool).await {
        let name = profile.name.trim();
        if !name.is_empty() {
            return name.to_string();
        }
    }
    if is_placeholder_org(config_fallback) {
        DEFAULT_ORG_NAME.to_string()
    } else {
        config_fallback.trim().to_string()
    }
}

pub async fn load_profile(state: &AppState) -> AppResult<CompanyProfile> {
    let media_dir = &state.config.media.directory;
    if let Some(profile) = load_raw(&state.pool).await {
        return Ok(normalize_profile(profile, media_dir));
    }

    let mut seeded = CompanyProfile::default();
    let cfg = state.config.server.organization_name.trim();
    if !is_placeholder_org(cfg) {
        seeded.name = cfg.to_string();
    }
    seeded.updated_at = Some(Utc::now().to_rfc3339());
    seeded = normalize_profile(seeded, media_dir);
    let _ = persist(&state.pool, &seeded).await;
    Ok(seeded)
}

pub async fn get_company_profile(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<CompanyProfile>> {
    user.require_permission("settings.view")?;
    Ok(Json(load_profile(&state).await?))
}

pub async fn update_company_profile(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(body): Json<UpdateCompanyProfile>,
) -> AppResult<Json<CompanyProfile>> {
    actor.require_permission("settings.manage")?;

    let name = body.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::BadRequest(
            "El nombre de la empresa es obligatorio".into(),
        ));
    }
    if name.chars().count() > 120 {
        return Err(AppError::BadRequest(
            "El nombre de la empresa es demasiado largo".into(),
        ));
    }

    let mut profile = load_profile(&state).await?;
    profile.name = name;
    if let Some(pn) = body.product_name {
        let trimmed = pn.trim().chars().take(64).collect::<String>();
        // Vacío o el nombre del motor → fallback visible MON-RED.
        if trimmed.is_empty()
            || trimmed.eq_ignore_ascii_case("MON-RED")
            || trimmed.eq_ignore_ascii_case("MONRED")
        {
            profile.product_name = String::new();
        } else {
            profile.product_name = trimmed;
        }
    }
    profile.legal_name = body.legal_name.unwrap_or_default().trim().chars().take(160).collect();
    profile.tax_id = body.tax_id.unwrap_or_default().trim().chars().take(64).collect();
    profile.address = body.address.unwrap_or_default().trim().chars().take(240).collect();
    profile.city = body.city.unwrap_or_default().trim().chars().take(120).collect();
    profile.phone = body.phone.unwrap_or_default().trim().chars().take(64).collect();
    profile.email = body.email.unwrap_or_default().trim().chars().take(160).collect();
    profile.website = body.website.unwrap_or_default().trim().chars().take(200).collect();
    profile.report_footer = body
        .report_footer
        .unwrap_or_default()
        .trim()
        .chars()
        .take(500)
        .collect();
    profile.updated_at = Some(Utc::now().to_rfc3339());
    profile = normalize_profile(profile, &state.config.media.directory);

    persist(&state.pool, &profile).await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "company.update",
        "company",
        None,
        &format!(
            "Actualizó perfil de empresa: {} (sistema: {})",
            profile.name,
            resolve_product_name(&profile.product_name)
        ),
        Some(json!({
            "name": profile.name,
            "product_name": resolve_product_name(&profile.product_name),
            "legal_name": profile.legal_name,
            "has_logo": profile.has_logo,
            "has_system_logo": profile.has_system_logo,
        })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(profile))
}

pub async fn upload_company_logo(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    mut multipart: Multipart,
) -> AppResult<Json<CompanyProfile>> {
    actor.require_permission("settings.manage")?;
    let bytes = read_multipart_image(&mut multipart, state.config.media.max_upload_bytes).await?;
    save_logo_png(&bytes, &logo_path(&state.config.media.directory))?;

    let mut profile = load_profile(&state).await?;
    profile.has_logo = true;
    profile.updated_at = Some(Utc::now().to_rfc3339());
    persist(&state.pool, &profile).await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "company.logo_upload",
        "company",
        None,
        "Subió logo de empresa para informes",
        Some(json!({ "bytes": bytes.len() })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(profile))
}

pub async fn delete_company_logo(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<CompanyProfile>> {
    actor.require_permission("settings.manage")?;

    let dest = logo_path(&state.config.media.directory);
    if dest.is_file() {
        let _ = std::fs::remove_file(&dest);
    }

    let mut profile = load_profile(&state).await?;
    profile.has_logo = false;
    profile.updated_at = Some(Utc::now().to_rfc3339());
    persist(&state.pool, &profile).await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "company.logo_delete",
        "company",
        None,
        "Eliminó logo de empresa",
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(profile))
}

/// GET público de branding (login / informes). Sin auth.
pub async fn get_company_logo(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    serve_png(
        &logo_path(&state.config.media.directory),
        "Logo de empresa no configurado",
    )
}

pub async fn upload_system_logo(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    mut multipart: Multipart,
) -> AppResult<Json<CompanyProfile>> {
    actor.require_permission("settings.manage")?;
    let bytes = read_multipart_image(&mut multipart, state.config.media.max_upload_bytes).await?;
    save_logo_png(&bytes, &system_logo_path(&state.config.media.directory))?;

    let mut profile = load_profile(&state).await?;
    profile.has_system_logo = true;
    profile.updated_at = Some(Utc::now().to_rfc3339());
    persist(&state.pool, &profile).await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "company.system_logo_upload",
        "company",
        None,
        "Subió logo del sistema / departamento",
        Some(json!({ "bytes": bytes.len() })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(profile))
}

pub async fn delete_system_logo(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<CompanyProfile>> {
    actor.require_permission("settings.manage")?;

    let dest = system_logo_path(&state.config.media.directory);
    if dest.is_file() {
        let _ = std::fs::remove_file(&dest);
    }

    let mut profile = load_profile(&state).await?;
    profile.has_system_logo = false;
    profile.updated_at = Some(Utc::now().to_rfc3339());
    persist(&state.pool, &profile).await?;

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "company.system_logo_delete",
        "company",
        None,
        "Eliminó logo del sistema (vuelve mark MON-RED)",
        None,
        ip.as_deref(),
    )
    .await?;

    Ok(Json(profile))
}

/// GET público de branding del sistema. Sin auth.
pub async fn get_system_logo(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    serve_png(
        &system_logo_path(&state.config.media.directory),
        "Logo del sistema no configurado",
    )
}
