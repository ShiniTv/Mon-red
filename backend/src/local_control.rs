//! Endpoints y helpers locales (solo loopback) para el panel de control del tray.
//! Autostart, preflight y apagado sin requerir sesión admin en el navegador.

use crate::auth::ClientIp;
use crate::db::{self, PreflightReport};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{extract::State, Json};
use serde::{Deserialize, Serialize};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn require_loopback(ip: &Option<String>) -> AppResult<()> {
    let peer = ip.as_deref().unwrap_or("");
    if peer == "127.0.0.1" || peer == "::1" || peer == "localhost" {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

pub fn is_autostart_enabled() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "MON-RED",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn set_autostart(enabled: bool) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        if !enabled {
            return Command::new("reg")
                .args([
                    "delete",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "MON-RED",
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false);
        }
        let Ok(exe) = std::env::current_exe() else {
            return false;
        };
        let val = format!("\"{}\"", exe.display());
        Command::new("reg")
            .args([
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "MON-RED",
                "/t",
                "REG_SZ",
                "/d",
                &val,
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        false
    }
}

pub fn toggle_autostart() -> bool {
    let next = !is_autostart_enabled();
    set_autostart(next);
    is_autostart_enabled()
}

#[derive(Serialize)]
pub struct LocalStatus {
    pub ok: bool,
    pub version: String,
    pub port: u16,
    pub autostart: bool,
    pub preflight_ok: Option<bool>,
    pub migration_version: Option<i64>,
    pub expected_migration_version: i64,
    pub panel_url: String,
    pub widget_url: String,
    pub noc_url: String,
    pub control_url: String,
}

#[derive(Serialize)]
pub struct AutostartStatus {
    pub enabled: bool,
}

#[derive(Deserialize)]
pub struct AutostartBody {
    pub enabled: bool,
}

pub async fn local_status(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<LocalStatus>> {
    require_loopback(&ip)?;
    let port = state.config.server.port;
    let last = db::read_preflight_report(&state.config.database.path);
    Ok(Json(LocalStatus {
        ok: true,
        version: env!("CARGO_PKG_VERSION").into(),
        port,
        autostart: is_autostart_enabled(),
        preflight_ok: last.as_ref().map(|r| r.ok),
        migration_version: last.as_ref().and_then(|r| r.migration_version),
        expected_migration_version: db::EXPECTED_MIGRATION_VERSION,
        panel_url: format!("http://localhost:{port}/"),
        widget_url: format!("http://localhost:{port}/?mode=widget"),
        noc_url: format!("http://localhost:{port}/#section=noc"),
        control_url: format!("http://localhost:{port}/?mode=control"),
    }))
}

pub async fn get_autostart(
    State(_state): State<AppState>,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<AutostartStatus>> {
    require_loopback(&ip)?;
    Ok(Json(AutostartStatus {
        enabled: is_autostart_enabled(),
    }))
}

pub async fn set_autostart_handler(
    State(_state): State<AppState>,
    ClientIp(ip): ClientIp,
    Json(body): Json<AutostartBody>,
) -> AppResult<Json<AutostartStatus>> {
    require_loopback(&ip)?;
    set_autostart(body.enabled);
    Ok(Json(AutostartStatus {
        enabled: is_autostart_enabled(),
    }))
}

pub async fn get_preflight(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<PreflightReport>> {
    require_loopback(&ip)?;
    if let Some(report) = db::read_preflight_report(&state.config.database.path) {
        return Ok(Json(report));
    }
    let report = db::run_preflight(&state.pool, &state.config.database.path).await;
    let _ = db::write_preflight_report(&report, &state.config.database.path);
    Ok(Json(report))
}

pub async fn run_preflight(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<PreflightReport>> {
    require_loopback(&ip)?;
    let report = db::run_preflight(&state.pool, &state.config.database.path).await;
    let _ = db::write_preflight_report(&report, &state.config.database.path);
    Ok(Json(report))
}

pub async fn shutdown(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<serde_json::Value>> {
    require_loopback(&ip)?;
    let _ = state.shutdown_tx.send(true);
    Ok(Json(serde_json::json!({ "ok": true, "stopping": true })))
}

fn data_dir(db_path: &str) -> std::path::PathBuf {
    std::path::Path::new(db_path)
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(std::path::Path::to_path_buf)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
}

/// Escribe flag + apaga. Con el proceso parado, `scripts/factory-reset.ps1` o el arranque
/// con flag pendiente completa el wipe.
pub async fn factory_reset(
    State(state): State<AppState>,
    ClientIp(ip): ClientIp,
) -> AppResult<Json<serde_json::Value>> {
    require_loopback(&ip)?;
    let dir = data_dir(&state.config.database.path);
    std::fs::create_dir_all(&dir)
        .map_err(|e| AppError::Internal(format!("No se pudo preparar data/: {e}")))?;
    let flag = dir.join(".factory-reset-pending");
    std::fs::write(&flag, chrono::Utc::now().to_rfc3339())
        .map_err(|e| AppError::Internal(format!("No se pudo escribir flag de reset: {e}")))?;
    let _ = state.shutdown_tx.send(true);
    Ok(Json(serde_json::json!({
        "ok": true,
        "stopping": true,
        "message": "Flag escrito. Al apagar, ejecuta scripts\\factory-reset.ps1 -ConfirmYes o rearranca: el arranque aplicará el wipe si el flag sigue presente.",
        "flag_path": flag.display().to_string(),
    })))
}

/// Si existe `.factory-reset-pending` y el proceso aún no abrió la DB de forma exclusiva,
/// archiva y limpia data (llamado desde main ANTES de init_pool cuando sea posible).
pub fn apply_pending_factory_reset(db_path: &str) -> anyhow::Result<bool> {
    let dir = data_dir(db_path);
    let flag = dir.join(".factory-reset-pending");
    if !flag.exists() {
        return Ok(false);
    }
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S");
    let parent = dir
        .parent()
        .map(std::path::Path::to_path_buf)
        .unwrap_or_else(|| std::path::PathBuf::from("."));
    let archive = parent.join(format!("archive-pre-reset-{stamp}"));
    if dir.exists() {
        // Copiar archivos clave antes de borrar
        std::fs::create_dir_all(&archive)?;
        for name in [
            "mon-red.db",
            "mon-red.db-wal",
            "mon-red.db-shm",
            "preflight-last.json",
        ] {
            let src = dir.join(name);
            if src.exists() {
                let _ = std::fs::copy(&src, archive.join(name));
            }
        }
        for sub in ["media", "backups", "backups-manual"] {
            let src = dir.join(sub);
            if src.exists() {
                let dest = archive.join(sub);
                copy_dir_recursive(&src, &dest)?;
            }
        }
        for name in [
            "mon-red.db",
            "mon-red.db-wal",
            "mon-red.db-shm",
            "preflight-last.json",
            ".factory-reset-pending",
        ] {
            let p = dir.join(name);
            let _ = std::fs::remove_file(p);
        }
        for sub in ["media", "backups", "backups-manual"] {
            let p = dir.join(sub);
            let _ = std::fs::remove_dir_all(p);
        }
    }
    let _ = std::fs::remove_file(&flag);
    tracing::warn!(
        "Factory reset aplicado. Archivo en {}. Completa el setup en el panel.",
        archive.display()
    );
    Ok(true)
}

fn copy_dir_recursive(src: &std::path::Path, dst: &std::path::Path) -> anyhow::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let to = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &to)?;
        } else {
            std::fs::copy(entry.path(), to)?;
        }
    }
    Ok(())
}
