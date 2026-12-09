//! Marca de la empresa cliente (nombre + logo adaptativo), independiente del producto MON-RED.

use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp, Role};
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
use image::imageops::{overlay, FilterType};
use image::{DynamicImage, GenericImageView, ImageBuffer, ImageFormat, Rgba};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::io::Cursor;
use std::path::{Path as FsPath, PathBuf};

const KEY_DISPLAY_NAME: &str = "organization_display_name";
const KEY_LOGO_RELPATH: &str = "organization_logo_relpath";

const LOGO_REL: &str = "branding/logo.webp";
const MARK_REL: &str = "branding/logo_mark.webp";
const FAVICON_32_REL: &str = "branding/favicon-32.png";
const FAVICON_16_REL: &str = "branding/favicon-16.png";
const APPLE_TOUCH_REL: &str = "branding/apple-touch-180.png";

const PUBLIC_LOGO_URL: &str = "/api/public/branding/logo";
const PUBLIC_MARK_URL: &str = "/api/public/branding/mark";
const PUBLIC_FAVICON_URL: &str = "/api/public/branding/favicon";
const PUBLIC_APPLE_URL: &str = "/api/public/branding/apple-touch";

#[derive(Debug, Clone, Serialize)]
pub struct OrgBranding {
    pub display_name: String,
    pub has_logo: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mark_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub favicon_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub apple_touch_url: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct BrandingAdminResponse {
    pub display_name: String,
    pub has_logo: bool,
    pub logo_url: Option<String>,
    pub mark_url: Option<String>,
    pub favicon_url: Option<String>,
    pub apple_touch_url: Option<String>,
    pub product_name: String,
}

#[derive(Debug, Deserialize)]
pub struct SetBrandingRequest {
    pub display_name: String,
}

async fn setting_get(pool: &sqlx::SqlitePool, key: &str) -> Option<String> {
    sqlx::query_scalar::<_, String>("SELECT value FROM app_settings WHERE key = ?")
        .bind(key)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
}

async fn setting_set(pool: &sqlx::SqlitePool, key: &str, value: &str) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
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

async fn setting_delete(pool: &sqlx::SqlitePool, key: &str) -> AppResult<()> {
    sqlx::query("DELETE FROM app_settings WHERE key = ?")
        .bind(key)
        .execute(pool)
        .await?;
    Ok(())
}

fn media_root(state: &AppState) -> PathBuf {
    PathBuf::from(&state.config.media.directory)
}

fn resolve_under(root: &FsPath, relative: &str) -> AppResult<PathBuf> {
    let joined = root.join(relative);
    let canon_root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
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
        return Err(AppError::BadRequest("Ruta de branding inválida".into()));
    }
    Ok(normalized)
}

fn logo_exists(state: &AppState, rel: &str) -> bool {
    resolve_under(&media_root(state), rel)
        .ok()
        .map(|p| p.is_file())
        .unwrap_or(false)
}

/// Nombre visible de la empresa: app_settings > config TOML/env.
pub async fn resolve_org_name(pool: &sqlx::SqlitePool, fallback: &str) -> String {
    let from_db = setting_get(pool, KEY_DISPLAY_NAME)
        .await
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    from_db.unwrap_or_else(|| {
        let f = fallback.trim();
        if f.is_empty() {
            "MON-RED Enterprise".into()
        } else {
            f.to_string()
        }
    })
}

pub async fn resolve_branding(state: &AppState) -> OrgBranding {
    let display_name =
        resolve_org_name(&state.pool, &state.config.server.organization_name).await;
    let has_logo = logo_exists(state, LOGO_REL) || logo_exists(state, MARK_REL);
    OrgBranding {
        display_name,
        has_logo,
        logo_url: if has_logo {
            Some(PUBLIC_LOGO_URL.into())
        } else {
            None
        },
        mark_url: if logo_exists(state, MARK_REL) || has_logo {
            Some(PUBLIC_MARK_URL.into())
        } else {
            None
        },
        favicon_url: if logo_exists(state, FAVICON_32_REL) || has_logo {
            Some(PUBLIC_FAVICON_URL.into())
        } else {
            None
        },
        apple_touch_url: if logo_exists(state, APPLE_TOUCH_REL) || has_logo {
            Some(PUBLIC_APPLE_URL.into())
        } else {
            None
        },
    }
}

fn to_admin(b: OrgBranding) -> BrandingAdminResponse {
    BrandingAdminResponse {
        display_name: b.display_name,
        has_logo: b.has_logo,
        logo_url: b.logo_url,
        mark_url: b.mark_url,
        favicon_url: b.favicon_url,
        apple_touch_url: b.apple_touch_url,
        product_name: "MON-RED".into(),
    }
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
    if w == 0 || h == 0 {
        return img;
    }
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
    Ok(encoder.encode(q).to_vec())
}

fn encode_png(img: &DynamicImage) -> AppResult<Vec<u8>> {
    let mut buf = Cursor::new(Vec::new());
    img.write_to(&mut buf, ImageFormat::Png)
        .map_err(|e| AppError::Internal(format!("No se pudo codificar PNG: {e}")))?;
    Ok(buf.into_inner())
}

/// Cuadrado transparente con el logo centrado y padding (~12%).
fn make_padded_square(img: &DynamicImage, size: u32, pad_frac: f32) -> DynamicImage {
    let pad = pad_frac.clamp(0.08, 0.22);
    let inner = ((size as f32) * (1.0 - 2.0 * pad)).round().max(8.0) as u32;
    let fitted = resize_longest(img.clone(), inner);
    let (fw, fh) = fitted.dimensions();
    let mut canvas: ImageBuffer<Rgba<u8>, Vec<u8>> =
        ImageBuffer::from_pixel(size, size, Rgba([0, 0, 0, 0]));
    let x = ((size.saturating_sub(fw)) / 2) as i64;
    let y = ((size.saturating_sub(fh)) / 2) as i64;
    overlay(&mut canvas, &fitted.to_rgba8(), x, y);
    DynamicImage::ImageRgba8(canvas)
}

struct LogoVariants {
    display_webp: Vec<u8>,
    mark_webp: Vec<u8>,
    favicon_32: Vec<u8>,
    favicon_16: Vec<u8>,
    apple_touch: Vec<u8>,
}

fn process_logo_variants(bytes: &[u8], quality: f32) -> AppResult<LogoVariants> {
    if !sniff_image(bytes) {
        return Err(AppError::BadRequest(
            "Solo se permiten imágenes JPEG, PNG, WebP o GIF".into(),
        ));
    }
    let img = image::load_from_memory(bytes)
        .map_err(|e| AppError::BadRequest(format!("Imagen inválida: {e}")))?;

    let display = resize_longest(img.clone(), 512);
    let mark_512 = make_padded_square(&img, 512, 0.12);
    let mark_180 = make_padded_square(&img, 180, 0.12);
    let mark_32 = make_padded_square(&img, 32, 0.10);
    let mark_16 = make_padded_square(&img, 16, 0.08);

    Ok(LogoVariants {
        display_webp: encode_webp(&display, quality)?,
        mark_webp: encode_webp(&mark_512, quality)?,
        favicon_32: encode_png(&mark_32)?,
        favicon_16: encode_png(&mark_16)?,
        apple_touch: encode_png(&mark_180)?,
    })
}

fn all_branding_rels() -> [&'static str; 5] {
    [
        LOGO_REL,
        MARK_REL,
        FAVICON_32_REL,
        FAVICON_16_REL,
        APPLE_TOUCH_REL,
    ]
}

pub async fn get_branding_admin(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<BrandingAdminResponse>> {
    user.require_min_role(Role::Auditor)?;
    Ok(Json(to_admin(resolve_branding(&state).await)))
}

pub async fn set_branding_admin(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    Json(body): Json<SetBrandingRequest>,
) -> AppResult<Json<BrandingAdminResponse>> {
    user.require_min_role(Role::Admin)?;
    let name = body.display_name.trim().chars().take(160).collect::<String>();
    if name.is_empty() {
        return Err(AppError::BadRequest(
            "El nombre de la empresa no puede estar vacío".into(),
        ));
    }
    setting_set(&state.pool, KEY_DISPLAY_NAME, &name).await?;
    record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "system.branding_update",
        "system",
        None,
        &format!("Marca de empresa actualizada: {name}"),
        Some(json!({ "display_name": name })),
        ip.as_deref(),
    )
    .await?;
    Ok(Json(to_admin(resolve_branding(&state).await)))
}

pub async fn upload_branding_logo(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
    mut multipart: Multipart,
) -> AppResult<Json<BrandingAdminResponse>> {
    user.require_min_role(Role::Admin)?;

    let mut file_bytes: Option<Bytes> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Multipart inválido: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        if matches!(name.as_str(), "file" | "image" | "logo") {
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
    }
    let Some(bytes) = file_bytes else {
        return Err(AppError::BadRequest(
            "Falta el archivo (campo 'file')".into(),
        ));
    };

    let variants = process_logo_variants(&bytes, state.config.media.webp_quality)?;
    let root = media_root(&state);
    let files: [(&str, &[u8]); 5] = [
        (LOGO_REL, &variants.display_webp),
        (MARK_REL, &variants.mark_webp),
        (FAVICON_32_REL, &variants.favicon_32),
        (FAVICON_16_REL, &variants.favicon_16),
        (APPLE_TOUCH_REL, &variants.apple_touch),
    ];
    for (rel, data) in files {
        let path = resolve_under(&root, rel)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| {
                AppError::Internal(format!("No se pudo crear carpeta branding: {e}"))
            })?;
        }
        std::fs::write(&path, data)
            .map_err(|e| AppError::Internal(format!("No se pudo guardar {rel}: {e}")))?;
    }

    setting_set(&state.pool, KEY_LOGO_RELPATH, LOGO_REL).await?;

    record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "system.branding_logo_upload",
        "system",
        None,
        "Subió logo de empresa (variantes mark/favicon)",
        Some(json!({ "bytes": variants.display_webp.len() })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(to_admin(resolve_branding(&state).await)))
}

pub async fn delete_branding_logo(
    State(state): State<AppState>,
    user: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<BrandingAdminResponse>> {
    user.require_min_role(Role::Admin)?;
    let root = media_root(&state);
    for rel in all_branding_rels() {
        if let Ok(path) = resolve_under(&root, rel) {
            let _ = std::fs::remove_file(path);
        }
    }
    // Legacy thumb from first version
    if let Ok(path) = resolve_under(&root, "branding/logo_thumb.webp") {
        let _ = std::fs::remove_file(path);
    }
    setting_delete(&state.pool, KEY_LOGO_RELPATH).await?;
    record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "system.branding_logo_delete",
        "system",
        None,
        "Eliminó logo de empresa",
        None,
        ip.as_deref(),
    )
    .await?;
    Ok(Json(to_admin(resolve_branding(&state).await)))
}

fn serve_bytes(data: Vec<u8>, content_type: &str, filename: &str) -> impl IntoResponse {
    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, content_type.parse().unwrap());
    headers.insert(
        header::CACHE_CONTROL,
        "public, max-age=3600".parse().unwrap(),
    );
    headers.insert(
        header::CONTENT_DISPOSITION,
        format!("inline; filename=\"{filename}\"")
            .parse()
            .unwrap_or_else(|_| "inline".parse().unwrap()),
    );
    (StatusCode::OK, headers, data)
}

async fn read_branding_file(state: &AppState, rel: &str) -> AppResult<Vec<u8>> {
    let path = resolve_under(&media_root(state), rel)?;
    if !path.is_file() {
        return Err(AppError::NotFound("Asset de marca no configurado".into()));
    }
    std::fs::read(&path).map_err(|_| AppError::NotFound("Asset de marca no encontrado".into()))
}

pub async fn get_public_logo(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    let data = read_branding_file(&state, LOGO_REL).await?;
    Ok(serve_bytes(data, "image/webp", "logo.webp"))
}

pub async fn get_public_mark(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    let data = match read_branding_file(&state, MARK_REL).await {
        Ok(d) => d,
        Err(_) => read_branding_file(&state, LOGO_REL).await?,
    };
    Ok(serve_bytes(data, "image/webp", "logo_mark.webp"))
}

pub async fn get_public_favicon(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    if let Ok(data) = read_branding_file(&state, FAVICON_32_REL).await {
        return Ok(serve_bytes(data, "image/png", "favicon-32.png"));
    }
    if let Ok(data) = read_branding_file(&state, FAVICON_16_REL).await {
        return Ok(serve_bytes(data, "image/png", "favicon-16.png"));
    }
    let data = read_branding_file(&state, MARK_REL)
        .await
        .or(read_branding_file(&state, LOGO_REL).await)?;
    Ok(serve_bytes(data, "image/webp", "favicon.webp"))
}

pub async fn get_public_apple_touch(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    if let Ok(data) = read_branding_file(&state, APPLE_TOUCH_REL).await {
        return Ok(serve_bytes(data, "image/png", "apple-touch-180.png"));
    }
    let data = read_branding_file(&state, MARK_REL)
        .await
        .or(read_branding_file(&state, LOGO_REL).await)?;
    Ok(serve_bytes(data, "image/webp", "apple-touch.webp"))
}

