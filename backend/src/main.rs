#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod agent;
mod alerts;
mod api;
mod audit;
mod auth;
mod company;
mod config;
mod license;
mod crypto;
mod db;
mod devices;
mod diagnose;
mod error;
mod knowledge;
mod monitor;
mod ops;
mod remote;
mod runbooks;
mod runtime_info;
mod scanner;
mod service_records;
mod shifts;
mod sla;
mod snmp;
mod state;
mod syslog;
mod tray;
mod local_control;
mod public_report;
mod permissions;
mod roles;
mod ssrf;

use crate::config::AppConfig;
use crate::crypto::SecretBox;
use crate::state::AppState;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::{broadcast, mpsc, Mutex};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

/// Si el exe vive junto a `mon-red.toml` / `data/`, usa ese directorio como CWD
/// (tray, acceso directo, doble clic) salvo que `MON_RED_CONFIG` o `MON_RED_DB_PATH` fijen la ruta.
fn prefer_runtime_cwd() {
    if std::env::var_os("MON_RED_CONFIG").is_some() || std::env::var_os("MON_RED_DB_PATH").is_some()
    {
        return;
    }
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let Some(dir) = exe.parent() else {
        return;
    };
    if dir.join("mon-red.toml").exists()
        || dir.join("data").join("mon-red.db").exists()
        || dir.join("data").is_dir()
    {
        let _ = std::env::set_current_dir(dir);
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "mon_red_server=info,tower_http=warn".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    prefer_runtime_cwd();

    let args: Vec<String> = std::env::args().collect();
    let preflight_only = args.iter().any(|a| {
        matches!(
            a.as_str(),
            "--preflight" | "--verify" | "-preflight" | "/preflight"
        )
    });
    let force_start = args.iter().any(|a| {
        matches!(a.as_str(), "--force" | "-force" | "/force")
    }) || std::env::var_os("MON_RED_FORCE_START").is_some();
    let reset_admin_only = args.iter().any(|a| {
        matches!(
            a.as_str(),
            "--reset-admin" | "-reset-admin" | "/reset-admin"
        )
    });
    let restore_dump = args.iter().position(|a| {
        matches!(a.as_str(), "--restore-dump" | "-restore-dump" | "/restore-dump")
    });

    let config = AppConfig::load()?;

    let database_url = config.database.effective_url()?;

    if let Some(idx) = restore_dump {
        let path = args
            .get(idx + 1)
            .ok_or_else(|| anyhow::anyhow!("Uso: mon-red --restore-dump <archivo.dump>"))?;
        db::restore_pg_dump(&database_url, std::path::Path::new(path))?;
        tracing::info!("Restore OK desde {path}");
        return Ok(());
    }

    if reset_admin_only {
        local_control::reset_admin(&database_url, &config.database.path).await?;
        return Ok(());
    }

    let factory_wiped = match local_control::apply_pending_factory_reset(&config.database.path) {
        Ok(true) => {
            tracing::warn!("Se aplicó factory reset pendiente (archivos locales)");
            true
        }
        Ok(false) => false,
        Err(err) => {
            tracing::error!("No se pudo aplicar factory reset pendiente: {err}");
            false
        }
    };
    if factory_wiped {
        db::wipe_public_schema(&database_url).await?;
    }
    let pool = db::init_pool(&database_url).await?;

    let report = db::run_preflight(&pool, &config.database.path).await;
    match db::write_preflight_report(&report, &config.database.path) {
        Ok(path) => tracing::info!("Preflight guardado en {}", path.display()),
        Err(err) => tracing::warn!("No se pudo guardar preflight: {err}"),
    }
    for c in &report.checks {
        if c.ok {
            tracing::info!("preflight OK [{}] {}", c.id, c.detail);
        } else {
            tracing::error!("preflight FAIL [{}] {}", c.id, c.detail);
        }
    }
    if preflight_only {
        pool.close().await;
        if report.ok {
            tracing::info!(
                "Preflight OK — migraciones v{:?} / esperado v{}",
                report.migration_version,
                report.expected_migration_version
            );
            return Ok(());
        }
        anyhow::bail!(
            "Preflight FALLÓ — revisa data/preflight-last.json (migración {:?}, se espera {})",
            report.migration_version,
            report.expected_migration_version
        );
    }
    if !report.ok {
        if force_start {
            tracing::error!(
                "Preflight FALLÓ — arranque forzado (--force / MON_RED_FORCE_START). No usar en producción estable."
            );
        } else {
            pool.close().await;
            anyhow::bail!(
                "Preflight FALLÓ — revisa data/preflight-last.json (migración {:?}, se espera {}). Arranque bloqueado. Emergencia: --force o MON_RED_FORCE_START=1",
                report.migration_version,
                report.expected_migration_version
            );
        }
    }

    if !config.effective_secure_cookies() {
        tracing::warn!(
            "Cookies de sesión sin Secure: en multi-sede preferir TLS (tls_*) o behind_https=true detrás de proxy HTTPS"
        );
    }
    if config.server.trust_proxy {
        tracing::warn!(
            "trust_proxy=true: X-Forwarded-For afecta ClientIp (login/auditoría). /api/local y setup usan PeerIp (TCP real)."
        );
    }
    if config.server.allow_insecure_smtp {
        tracing::warn!("allow_insecure_smtp=true: SMTP sin TLS permitido (solo lab)");
    }
    if config.syslog.enabled && config.syslog.allowed_sources.is_empty() {
        tracing::warn!(
            "syslog.allowed_sources vacío: se acepta UDP desde cualquier origen. Define CIDR/IPs de tus MikroTik."
        );
    }

    let secret_box = SecretBox::load_or_create(&config.database.path)?;
    company::ensure_media_layout(&config.media.directory);

    let (events_tx, _) = broadcast::channel(1024);
    let (monitor_tx, monitor_rx) = mpsc::channel(256);
    let (shutdown_tx, mut shutdown_rx) = tokio::sync::watch::channel(false);

    let license = license::new_handle();
    let license_path = license::resolve_license_path(config.license.path.as_deref());
    let _ = license::load_into(&license, &pool, &license_path).await;

    let state = AppState {
        pool,
        database_url: database_url.clone(),
        config: config.clone(),
        secret_box,
        events_tx,
        monitor_tx,
        login_limiter: Arc::new(Mutex::new(HashMap::new())),
        agent_telemetry_limiter: Arc::new(Mutex::new(HashMap::new())),
        shutdown_tx: shutdown_tx.clone(),
        license,
    };
    let _ = license::maybe_seed_company_from_license(&state).await;

    // Iniciar motores en segundo plano
    monitor::spawn_monitor_engine(state.clone(), monitor_rx);
    alerts::spawn_alert_delivery_worker(state.clone());
    alerts::spawn_whatsapp_bridge_watch();
    scanner::spawn_scheduled_scanner(state.clone());
    syslog::spawn_syslog_receiver(state.clone());
    api::spawn_scheduled_reports_worker(state.clone());

    let app = api::build_router(state);
    let addr: SocketAddr = format!("{}:{}", config.server.host, config.server.port).parse()?;

    tray::spawn_tray_icon(config.server.port, shutdown_tx);

    let tls_cert = config.server.tls_cert_path.clone().filter(|s| !s.is_empty());
    let tls_key = config.server.tls_key_path.clone().filter(|s| !s.is_empty());
    let use_tls = tls_cert.is_some() && tls_key.is_some();

    if config.effective_secure_cookies() {
        tracing::info!("Cookies Secure activas (HTTPS/TLS o behind_https)");
    } else {
        tracing::warn!(
            "Cookies sin marca Secure. Activa TLS (tls_cert_path/tls_key_path) o behind_https=true detrás de un proxy HTTPS."
        );
    }

    let shutdown = async move {
        tokio::select! {
            _ = shutdown_signal() => {},
            _ = async {
                while !*shutdown_rx.borrow() {
                    if shutdown_rx.changed().await.is_err() {
                        break;
                    }
                }
            } => {},
        }
        tracing::info!("Apagando MON-RED ordenadamente...");
    };

    if use_tls {
        let cert = tls_cert.unwrap();
        let key = tls_key.unwrap();
        let tls = axum_server::tls_rustls::RustlsConfig::from_pem_file(&cert, &key).await?;
        tracing::info!(
            "MON-RED v{} escuchando en https://{}",
            env!("CARGO_PKG_VERSION"),
            addr
        );
        let handle = axum_server::Handle::new();
        let handle_bg = handle.clone();
        tokio::spawn(async move {
            shutdown.await;
            handle_bg.graceful_shutdown(Some(std::time::Duration::from_secs(5)));
        });
        axum_server::bind_rustls(addr, tls)
            .handle(handle)
            .serve(app.into_make_service_with_connect_info::<SocketAddr>())
            .await?;
    } else {
        let listener = tokio::net::TcpListener::bind(addr).await?;
        tracing::info!(
            "MON-RED v{} escuchando en http://{}",
            env!("CARGO_PKG_VERSION"),
            addr
        );
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(shutdown)
        .await?;
    }

    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        let _ = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("SIGTERM handler")
            .recv()
            .await;
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("Apagando MON-RED ordenadamente...");
}
