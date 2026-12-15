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

pub fn require_loopback_ip(ip: Option<&str>) -> AppResult<()> {
    let peer = ip.unwrap_or("");
    if peer == "127.0.0.1" || peer == "::1" || peer == "localhost" {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

fn require_loopback(ip: &Option<String>) -> AppResult<()> {
    require_loopback_ip(ip.as_deref())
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
    pub license_status: String,
    pub licensed_to: Option<String>,
    /// Nombre visible del sistema (p. ej. B.U.H.O). Motor: MON-RED.
    pub product_name: String,
    pub engine_name: String,
    pub has_system_logo: bool,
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
    let lic = crate::license::public_view(&state).await;
    let product_name = crate::company::effective_product_name(&state.pool).await;
    let has_system_logo = crate::company::load_profile(&state)
        .await
        .map(|p| p.has_system_logo)
        .unwrap_or(false);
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
        license_status: match lic.status {
            crate::license::LicenseStatus::Valid => "valid".into(),
            crate::license::LicenseStatus::Grace => "grace".into(),
            crate::license::LicenseStatus::Expired => "expired".into(),
            crate::license::LicenseStatus::Missing => "missing".into(),
            crate::license::LicenseStatus::Invalid => "invalid".into(),
            crate::license::LicenseStatus::ClockSkew => "clock_skew".into(),
        },
        licensed_to: lic.licensed_to,
        product_name,
        engine_name: "MON-RED".into(),
        has_system_logo,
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

/// Escribe flag + apaga. Al rearrancar, `apply_pending_factory_reset` aplica el wipe.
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
        "message": "Flag escrito. Detén el proceso/servicio si no se apaga solo y rearranca mon-red: el wipe (nivel B) corre al arrancar. Luego edita organization_name en mon-red.toml y completa el setup admin en localhost.",
        "flag_path": flag.display().to_string(),
    })))
}

fn secret_key_path(db_path: &str) -> std::path::PathBuf {
    std::path::Path::new(db_path).with_extension("key")
}

fn factory_pending_path(db_path: &str) -> std::path::PathBuf {
    data_dir(db_path).join(".factory-reset-pending")
}

pub fn factory_reset_pending(db_path: &str) -> bool {
    factory_pending_path(db_path).exists()
}

fn prune_manual_backups(dir: &std::path::Path, keep: usize) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<_> = rd
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_file())
        .collect();
    entries.sort_by_key(|e| {
        std::cmp::Reverse(
            e.metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::SystemTime::UNIX_EPOCH),
        )
    });
    for e in entries.into_iter().skip(keep) {
        let _ = std::fs::remove_file(e.path());
    }
}

/// Nivel A: borra acceso (users/sessions/rate limits/overrides/shifts). Conserva inventario.
/// Backup en `data/backups-manual`. Requiere acceso exclusivo a la DB.
pub async fn reset_admin(db_path: &str) -> anyhow::Result<()> {
    use sqlx::sqlite::{
        SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous,
    };
    use std::str::FromStr;

    if factory_reset_pending(db_path) {
        anyhow::bail!(
            "Hay un factory reset pendiente (.factory-reset-pending). Arranca mon-red una vez para aplicarlo, o bórralo a mano antes de reset-admin."
        );
    }
    let path = std::path::Path::new(db_path);
    if !path.exists() {
        anyhow::bail!("No existe la base {db_path}. Arranca mon-red una vez para crearla.");
    }

    let dir = data_dir(db_path);
    let manual = dir.join("backups-manual");
    std::fs::create_dir_all(&manual)?;
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S");
    let bak = manual.join(format!("mon-red-before-admin-reset-{stamp}.db"));
    std::fs::copy(path, &bak)?;
    prune_manual_backups(&manual, 3);

    let opts = SqliteConnectOptions::from_str(&format!("sqlite://{}", db_path))?
        .create_if_missing(false)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(std::time::Duration::from_secs(3));
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .map_err(|e| {
            anyhow::anyhow!(
                "No se pudo abrir la DB en exclusivo (¿mon-red sigue corriendo?): {e}"
            )
        })?;

    let mut tx = pool.begin().await?;
    for sql in [
        "DELETE FROM sessions",
        "DELETE FROM login_rate_limits",
        "DELETE FROM user_permission_overrides",
        "DELETE FROM duty_shifts",
        "DELETE FROM users",
    ] {
        if let Err(err) = sqlx::query(sql).execute(&mut *tx).await {
            let msg = err.to_string();
            if !msg.contains("no such table") {
                pool.close().await;
                return Err(err.into());
            }
        }
    }
    tx.commit().await?;
    pool.close().await;

    tracing::warn!(
        "reset-admin OK. Backup: {}. Arranca mon-red y crea el admin en http://127.0.0.1:8440",
        bak.display()
    );
    Ok(())
}

/// Si existe `.factory-reset-pending`, archiva y limpia data (antes de init_pool).
/// Incluye rotación de `mon-red.key` (nivel B — otra empresa).
pub fn apply_pending_factory_reset(db_path: &str) -> anyhow::Result<bool> {
    let dir = data_dir(db_path);
    let flag = factory_pending_path(db_path);
    if !flag.exists() {
        return Ok(false);
    }
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S");
    let parent = dir
        .parent()
        .map(std::path::Path::to_path_buf)
        .unwrap_or_else(|| std::path::PathBuf::from("."));
    let archive = parent.join(format!("archive-pre-reset-{stamp}"));
    let key = secret_key_path(db_path);
    if dir.exists() {
        std::fs::create_dir_all(&archive)?;
        for name in [
            "mon-red.db",
            "mon-red.db-wal",
            "mon-red.db-shm",
            "mon-red.key",
            "preflight-last.json",
        ] {
            let src = dir.join(name);
            if src.exists() {
                let _ = std::fs::copy(&src, archive.join(name));
            }
        }
        if key.exists() {
            let dest_name = key
                .file_name()
                .map(|s| s.to_os_string())
                .unwrap_or_else(|| std::ffi::OsString::from("mon-red.key"));
            let _ = std::fs::copy(&key, archive.join(dest_name));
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
            "mon-red.key",
            "preflight-last.json",
            ".factory-reset-pending",
        ] {
            let p = dir.join(name);
            let _ = std::fs::remove_file(p);
        }
        if key.exists() {
            let _ = std::fs::remove_file(&key);
        }
        for sub in ["media", "backups", "backups-manual"] {
            let p = dir.join(sub);
            let _ = std::fs::remove_dir_all(p);
        }
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for e in rd.flatten() {
                let name = e.file_name();
                let s = name.to_string_lossy();
                if s.ends_with(".db")
                    || s.ends_with(".db-wal")
                    || s.ends_with(".db-shm")
                    || s == "preflight-last.json"
                {
                    let _ = std::fs::remove_file(e.path());
                }
            }
        }
    }
    let _ = std::fs::remove_file(&flag);
    tracing::warn!(
        "Factory reset aplicado (DB + media + mon-red.key). Archivo en {}. Edita organization_name en mon-red.toml y completa el setup admin.",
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_pool;

    #[tokio::test]
    async fn reset_admin_clears_auth_keeps_devices() {
        let tmp =
            std::env::temp_dir().join(format!("mon_red_reset_admin_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let db = tmp.join("mon-red.db");
        let db_str = db.to_string_lossy().to_string();
        let pool = init_pool(&db_str).await.expect("init");
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO users (id, username, full_name, password_hash, role, is_active, created_at, updated_at) VALUES ('u1', 'admin', 'Admin', 'x', 'admin', 1, ?, ?)",
        )
        .bind(&now)
        .bind(&now)
        .execute(&pool)
        .await
        .expect("user");
        let _ = sqlx::query(
            "INSERT INTO user_permission_overrides (user_id, permission, effect) VALUES ('u1', 'devices.view', 'grant')",
        )
        .execute(&pool)
        .await;
        let _ = sqlx::query(
            "INSERT INTO duty_shifts (id, label, user_id, start_at, end_at, recurrence, is_enabled, created_at) VALUES ('s1', 'Noche', 'u1', ?, ?, 'once', 1, ?)",
        )
        .bind(&now)
        .bind(&now)
        .bind(&now)
        .execute(&pool)
        .await;
        sqlx::query(
            "INSERT INTO devices (id, hostname, display_name, device_type, ip_address, status, criticality, created_at, updated_at) VALUES ('d1', 'sw1', 'SW1', 'switch', '10.0.0.1', 'online', 'high', ?, ?)",
        )
        .bind(&now)
        .bind(&now)
        .execute(&pool)
        .await
        .expect("device");
        pool.close().await;

        reset_admin(&db_str).await.expect("reset_admin");

        let pool = init_pool(&db_str).await.expect("reopen");
        let users: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&pool)
            .await
            .unwrap();
        let devices: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM devices")
            .fetch_one(&pool)
            .await
            .unwrap();
        let overrides: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM user_permission_overrides")
            .fetch_one(&pool)
            .await
            .unwrap();
        let shifts: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM duty_shifts")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(users, 0);
        assert_eq!(overrides, 0);
        assert_eq!(shifts, 0);
        assert_eq!(devices, 1);
        let report = crate::db::run_preflight(&pool, &db_str).await;
        assert!(
            report.ok,
            "preflight after reset-admin: {:?}",
            report.checks
        );
        pool.close().await;
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn factory_pending_wipes_db_and_key() {
        let tmp = std::env::temp_dir().join(format!("mon_red_factory_{}", uuid::Uuid::new_v4()));
        let data = tmp.join("data");
        std::fs::create_dir_all(&data).unwrap();
        let db = data.join("mon-red.db");
        let key = data.join("mon-red.key");
        std::fs::write(&db, b"fake-db").unwrap();
        std::fs::write(&key, b"aabb").unwrap();
        std::fs::write(data.join(".factory-reset-pending"), b"now").unwrap();
        std::fs::create_dir_all(data.join("media")).unwrap();
        std::fs::write(data.join("media").join("x.bin"), b"1").unwrap();

        let db_str = db.to_string_lossy().to_string();
        assert!(apply_pending_factory_reset(&db_str).unwrap());
        assert!(!db.exists());
        assert!(!key.exists());
        assert!(!data.join("media").exists());
        assert!(!data.join(".factory-reset-pending").exists());
        assert!(!apply_pending_factory_reset(&db_str).unwrap());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
