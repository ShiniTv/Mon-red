use crate::agent;
use crate::alerts;
use crate::audit;
use crate::auth::{self, AuthUser, ClientIp};
use crate::company;
use crate::db::create_encrypted_hot_backup;
use crate::devices;
use crate::diagnose;
use crate::error::{AppError, AppResult};
use crate::license;
use crate::ops;
use crate::remote;
use crate::runbooks;
use crate::scanner;
use crate::snmp;
use crate::state::AppState;
use crate::syslog;
use axum::{
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{header, HeaderValue, Method, StatusCode, Uri},
    middleware::{self, Next},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{delete, get, patch, post, put},
    Json, Router,
};
use chrono::{Datelike, Timelike, Utc};
use futures_util::stream::Stream;
use rust_embed::RustEmbed;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::convert::Infallible;
use std::time::Duration;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;
use uuid::Uuid;

#[derive(RustEmbed)]
#[folder = "../frontend/dist"]
struct FrontendAssets;

pub fn build_router(state: AppState) -> Router {
    let api = Router::new()
        // Auth & Setup
        .route("/auth/status", get(auth::auth_status))
        .route("/auth/setup", post(auth::setup_initial_admin))
        .route("/auth/login", post(auth::login))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/change-password", post(auth::change_my_password))
        .route("/auth/mfa/setup", post(auth::begin_totp_setup))
        .route("/auth/mfa/confirm", post(auth::confirm_totp_setup))
        .route("/auth/mfa/disable", post(auth::disable_totp))
        .route("/auth/sessions", get(auth::list_my_sessions))
        .route("/auth/sessions/{id}", delete(auth::revoke_my_session))
        .route(
            "/auth/session-policy",
            get(auth::get_session_policy).put(auth::set_session_policy),
        )
        // Users (Admin)
        .route("/users", get(auth::list_users).post(auth::create_user))
        .route("/operators", get(auth::list_operators))
        .route(
            "/users/{id}",
            patch(auth::update_user).delete(auth::delete_user),
        )
        // Overview, Topology & Realtime SSE
        .route("/overview", get(devices::get_overview))
        .route("/topology", get(devices::get_topology))
        .route("/events", get(sse_handler))
        .route("/handoff", get(ops::get_handoff))
        // Devices, Services, Bulk Import & Agent Token
        .route("/devices", get(devices::list_devices).post(devices::create_device))
        .route("/devices/templates", get(ops::list_device_templates))
        .route("/devices/check-all", post(devices::trigger_check_all))
        .route("/devices/import-csv", post(devices::import_devices_csv))
        .route(
            "/devices/{id}",
            get(devices::get_device_detail)
                .put(devices::update_device)
                .delete(devices::delete_device),
        )
        .route("/devices/{id}/check-now", post(devices::trigger_check_now))
        .route("/devices/{id}/trends", get(ops::get_device_trends))
        .route(
            "/devices/{id}/services",
            get(devices::list_device_services).post(devices::create_device_service),
        )
        .route(
            "/devices/{id}/services/{service_id}",
            delete(devices::delete_device_service),
        )
        .route("/devices/{id}/agent-token", post(devices::generate_agent_token))
        .route("/agent-runtime", get(crate::runtime_info::get_agent_runtime))
        .route("/agent-command", post(crate::runtime_info::post_agent_command))
        .route("/devices/{id}/diagnose", post(diagnose::diagnose_device))
        // Remote Access
        .route(
            "/devices/{id}/remote-launch",
            post(remote::launch_remote_session),
        )
        .route("/devices/{id}/rdp", get(remote::download_rdp_file))
        // Agent Push Telemetry & Thresholds
        .route("/agent/telemetry", post(agent::ingest_agent_telemetry))
        .route(
            "/agent/jobs/{id}/complete",
            post(agent::complete_remote_command),
        )
        .route("/metric-thresholds", get(agent::list_metric_thresholds))
        .route("/metric-thresholds/{id}", put(agent::update_metric_threshold))
        .route(
            "/devices/{id}/remote-commands",
            get(agent::list_remote_commands).post(agent::create_remote_command),
        )
        .route("/duty-shifts/on-duty", get(crate::shifts::list_on_duty))
        .route("/duty-shifts", get(crate::shifts::list_duty_shifts).post(crate::shifts::create_duty_shift))
        .route("/duty-shifts/{id}", delete(crate::shifts::delete_duty_shift))
        .route("/sla", get(crate::sla::get_sla).put(crate::sla::update_sla))
        .route(
            "/service-sla",
            get(crate::sla::get_service_sla).put(crate::sla::update_service_sla),
        )
        .route(
            "/knowledge",
            get(crate::knowledge::list_articles).post(crate::knowledge::create_article),
        )
        .route(
            "/knowledge/{id}",
            put(crate::knowledge::update_article).delete(crate::knowledge::delete_article),
        )
        // Service records & evidence media
        .route(
            "/service-records",
            get(crate::service_records::list_service_records)
                .post(crate::service_records::create_service_record),
        )
        .route(
            "/service-records/issue-summary",
            get(crate::service_records::issue_summary),
        )
        .route("/permissions", get(crate::roles::list_permissions))
        .route(
            "/roles",
            get(crate::roles::list_roles).post(crate::roles::create_role),
        )
        .route(
            "/roles/{key}",
            axum::routing::patch(crate::roles::update_role).delete(crate::roles::delete_role),
        )
        .route(
            "/users/{id}/permissions",
            get(crate::roles::get_user_permissions).put(crate::roles::set_user_permissions),
        )
        .route(
            "/service-records/{id}",
            get(crate::service_records::get_service_record)
                .patch(crate::service_records::update_service_record)
                .delete(crate::service_records::delete_service_record),
        )
        .route(
            "/service-records/{id}/media",
            post(crate::service_records::upload_service_media),
        )
        .route(
            "/service-records/{id}/comments",
            get(crate::service_records::list_service_comments)
                .post(crate::service_records::create_service_comment),
        )
        .route(
            "/media/{id}",
            get(crate::service_records::get_media_file).delete(crate::service_records::delete_media),
        )
        .route(
            "/media/{id}/thumb",
            get(crate::service_records::get_media_thumb),
        )
        // SNMP Profiles
        .route(
            "/snmp-profiles",
            get(snmp::list_snmp_profiles).post(snmp::create_snmp_profile),
        )
        .route("/snmp-profiles/{id}", delete(snmp::delete_snmp_profile))
        // Subnet Scanner, Schedules, Snapshots & Security Findings
        .route("/scanner/scan", post(scanner::run_subnet_scan))
        .route("/scanner/defaults", get(scanner_defaults).put(update_scanner_defaults))
        .route(
            "/scanner/schedules",
            get(scanner::list_scan_schedules).post(scanner::create_scan_schedule),
        )
        .route("/scanner/schedules/{id}", delete(scanner::delete_scan_schedule))
        .route("/scanner/snapshots", get(scanner::list_scan_snapshots))
        .route(
            "/scanner/snapshots/{id}/diff",
            get(scanner::diff_scan_snapshots),
        )
        .route("/findings", get(scanner::list_network_findings))
        .route("/findings/{id}", patch(scanner::update_network_finding))
        // Syslog Events & Rules
        .route("/syslog", get(syslog::list_syslog_events))
        .route(
            "/syslog/rules",
            get(syslog::list_syslog_rules).post(syslog::create_syslog_rule),
        )
        .route("/syslog/rules/{id}", delete(syslog::delete_syslog_rule))
        // Incidents, Alert Channels, Rules, Deliveries & Maintenance Windows
        .route("/incidents", get(alerts::list_incidents))
        .route("/incidents/{id}/context", get(runbooks::get_incident_context))
        .route("/incidents/{id}/export", get(ops::export_incident))
        .route("/incidents/{id}/steps", post(runbooks::toggle_incident_step))
        .route("/incidents/{id}", patch(alerts::update_incident))
        .route(
            "/runbooks",
            get(runbooks::list_runbooks).post(runbooks::create_runbook),
        )
        .route(
            "/runbooks/{id}",
            put(runbooks::update_runbook).delete(runbooks::delete_runbook),
        )
        .route(
            "/alert-channels",
            get(alerts::list_alert_channels).post(alerts::create_alert_channel),
        )
        .route(
            "/alert-channels/{id}",
            patch(alerts::update_alert_channel).delete(alerts::delete_alert_channel),
        )
        .route("/alert-channels/{id}/test", post(alerts::test_alert_channel))
        .route("/whatsapp/setup", get(alerts::whatsapp_setup))
        .route(
            "/alert-rules",
            get(alerts::list_alert_rules).post(alerts::create_alert_rule),
        )
        .route("/alert-rules/{id}", delete(alerts::delete_alert_rule))
        .route("/alert-policies", get(alerts::list_alert_policies))
        .route(
            "/alert-policies/{id}",
            patch(alerts::patch_alert_policy),
        )
        .route("/alert-deliveries", get(alerts::list_alert_deliveries))
        .route(
            "/alert-templates",
            get(alerts::list_alert_templates).put(alerts::upsert_alert_template),
        )
        .route(
            "/maintenance-windows",
            get(alerts::list_maintenance_windows).post(alerts::create_maintenance_window),
        )
        .route(
            "/maintenance-windows/{id}",
            delete(alerts::delete_maintenance_window),
        )
        // Audit, Chain Verification & Reports
        .route("/audit-logs", get(audit::list_audit_logs))
        .route("/audit-logs/verify", get(audit::verify_audit_chain))
        .route("/reports/executive", get(audit::get_executive_report))
        .route("/reports/executive.xlsx", get(audit::export_executive_xlsx))
        .route("/reports/executive.html", get(audit::export_executive_html))
        .route("/reports/inventory.csv", get(audit::export_inventory_csv))
        .route("/reports/audit.csv", get(audit::export_audit_csv))
        .route(
            "/scheduled-reports",
            get(list_scheduled_reports).post(create_scheduled_report),
        )
        .route("/scheduled-reports/{id}", delete(delete_scheduled_report))
        // Company profile (informes / branding)
        .route(
            "/company",
            get(company::get_company_profile).put(company::update_company_profile),
        )
        .route(
            "/company/logo",
            get(company::get_company_logo)
                .post(company::upload_company_logo)
                .delete(company::delete_company_logo),
        )
        .route(
            "/company/system-logo",
            get(company::get_system_logo)
                .post(company::upload_system_logo)
                .delete(company::delete_system_logo),
        )
        // System & Backup
        .route("/system/info", get(system_info))
        .route("/system/health", get(ops::system_health))
        .route("/system/preflight", get(ops::system_preflight))
        .route("/system/backup", get(download_db_backup))
        .route("/system/disk-usage", get(ops::system_disk_usage))
        .route("/system/prune", post(ops::system_prune))
        // Local control panel (loopback only)
        .route("/local/status", get(crate::local_control::local_status))
        .route(
            "/local/autostart",
            get(crate::local_control::get_autostart).post(crate::local_control::set_autostart_handler),
        )
        .route(
            "/local/preflight",
            get(crate::local_control::get_preflight).post(crate::local_control::run_preflight),
        )
        .route("/local/shutdown", post(crate::local_control::shutdown))
        .route(
            "/local/factory-reset",
            post(crate::local_control::factory_reset),
        )
        .route(
            "/license",
            get(license::get_license).post(license::import_license),
        )
        .route(
            "/local/license",
            get(license::get_license_local).post(license::import_license_local),
        )
        .route(
            "/public/report-config",
            get(crate::public_report::public_report_config),
        )
        .route(
            "/public/tickets",
            post(crate::public_report::create_public_ticket),
        )
        .route(
            "/system/public-report",
            get(crate::public_report::get_public_report_admin)
                .put(crate::public_report::set_public_report_admin),
        )
        .layer(middleware::from_fn_with_state(
            state.clone(),
            license::feature_middleware,
        ))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            license::license_middleware,
        ));

    // El panel embebido es mismo origen y no necesita CORS.
    // Con la lista vacía solo se acepta localhost (el proxy de Vite en desarrollo).
    // Una IP de la LAN no es un origen cruzado cuando la página la sirve este mismo proceso.
    let cors = if state.config.server.allowed_origins.is_empty() {
        CorsLayer::new()
            .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
                let s = origin.to_str().unwrap_or("");
                is_localhost_origin(s)
            }))
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PUT,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION, header::ACCEPT])
            .allow_credentials(true)
    } else {
        let origins: Vec<HeaderValue> = state
            .config
            .server
            .allowed_origins
            .iter()
            .filter_map(|o| HeaderValue::from_str(o).ok())
            .collect();
        CorsLayer::new()
            .allow_origin(origins)
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PUT,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION, header::ACCEPT])
            .allow_credentials(true)
    };

    // Alineado con [media].max_upload_bytes (10 MiB) + margen multipart.
    // Sin esto Axum corta en ~2 MiB y el navegador a menudo muestra "Failed to fetch".
    let body_limit = DefaultBodyLimit::max(
        state
            .config
            .media
            .max_upload_bytes
            .saturating_add(1024 * 1024)
            .max(12 * 1024 * 1024) as usize,
    );

    Router::new()
        .route("/health", get(health))
        .nest("/api", api)
        .fallback(serve_embedded_spa)
        .layer(body_limit)
        .layer(CompressionLayer::new())
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .layer(middleware::from_fn_with_state(
            state.clone(),
            security_headers_middleware,
        ))
        .with_state(state)
}

async fn security_headers_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    h.insert(
        header::HeaderName::from_static("referrer-policy"),
        HeaderValue::from_static("same-origin"),
    );
    if state.config.effective_secure_cookies() {
        h.insert(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        );
    }
    res
}

fn is_localhost_origin(origin: &str) -> bool {
    let rest = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"));
    let Some(rest) = rest else {
        return false;
    };
    let host = rest.split('/').next().unwrap_or(rest);
    let host = host.split(':').next().unwrap_or(host);
    host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "[::1]"
}

async fn health(State(state): State<AppState>) -> impl IntoResponse {
    match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await
    {
        Ok(_) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "version": env!("CARGO_PKG_VERSION"),
            })),
        ),
        Err(_) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "ok": false })),
        ),
    }
}

async fn sse_handler(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, crate::error::AppError> {
    user.require_permission("app.staff")?;
    let rx = state.events_tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(event) => {
            let data = serde_json::to_string(&event).unwrap_or_else(|_| "{}".into());
            Some(Ok(Event::default().data(data)))
        }
        Err(_) => Some(Ok(Event::default().data(r#"{"type":"resync_required","payload":{}}"#))),
    });

    Ok(Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    ))
}

async fn scanner_defaults(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<serde_json::Value>, crate::error::AppError> {
    user.require_any_permission(&["scanner.view", "settings.view"])?;
    let saved: Option<String> = sqlx::query_scalar(
        "SELECT value FROM app_settings WHERE key = 'scanner_subnets'",
    )
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    let subnets: Vec<String> = saved
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| state.config.scanner.default_subnets.clone());

    Ok(Json(json!({
        "default_subnets": subnets,
    })))
}

#[derive(serde::Deserialize)]
struct UpdateScannerDefaultsRequest {
    default_subnets: Vec<String>,
}

async fn update_scanner_defaults(
    State(state): State<AppState>,
    actor: AuthUser,
    crate::auth::ClientIp(ip): crate::auth::ClientIp,
    Json(payload): Json<UpdateScannerDefaultsRequest>,
) -> AppResult<Json<serde_json::Value>> {
    actor.require_permission("settings.manage")?;
    let mut cleaned = Vec::new();
    for raw in payload.default_subnets {
        let s = raw.trim().to_string();
        if s.is_empty() {
            continue;
        }
        // Validar que cada entrada sea un CIDR (hasta /19) o rango IP_INICIO-IP_FIN válido
        let _ = crate::scanner::expand_scan_target(&s)?;
        if !cleaned.contains(&s) {
            cleaned.push(s);
        }
    }
    if cleaned.is_empty() {
        return Err(AppError::BadRequest("Debe incluir al menos una subred o rango válido".into()));
    }

    let json_val = serde_json::to_string(&cleaned).unwrap_or_else(|_| "[]".into());
    let now = chrono::Utc::now().to_rfc3339();
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ('scanner_subnets', $1, $2)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        "#,
    )
    .bind(&json_val)
    .bind(&now)
    .execute(&state.pool)
    .await?;

    crate::audit::record_audit_with_diff(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "system.scanner_subnets_updated",
        "system",
        None,
        &format!("Subredes del escáner actualizadas: {}", cleaned.join(", ")),
        None,
        None,
        Some(json!({ "default_subnets": cleaned })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(json!({ "default_subnets": cleaned })))
}

async fn system_info(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_permission("settings.view")?;
    let db_size_bytes = std::fs::metadata(&state.config.database.path)
        .map(|m| m.len())
        .unwrap_or(0);
    let organization_name = company::effective_organization_name(
        &state.pool,
        &state.config.server.organization_name,
    )
    .await;
    let product_name = company::effective_product_name(&state.pool).await;
    Ok(Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "organization_name": organization_name,
        "product_name": product_name,
        "engine_name": "MON-RED",
        "db_path": state.config.database.path,
        "db_size_bytes": db_size_bytes,
        "monitoring": state.config.monitoring,
        "scanner": state.config.scanner,
        "syslog": state.config.syslog,
        "backup": state.config.backup,
        "server_time_utc": Utc::now().to_rfc3339(),
    })))
}

async fn download_db_backup(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
) -> AppResult<impl IntoResponse> {
    actor.require_permission("settings.manage")?;

    let temp_path = std::env::temp_dir().join(format!("mon-red-backup-{}.pg.dump.enc", Uuid::new_v4()));
    create_encrypted_hot_backup(&state.database_url, &temp_path, &state.secret_box)
        .await
        .map_err(|e| AppError::Internal(format!("No se pudo generar respaldo cifrado: {}", e)))?;

    let bytes = std::fs::read(&temp_path)
        .map_err(|e| AppError::Internal(format!("No se pudo leer respaldo cifrado: {}", e)))?;
    let _ = std::fs::remove_file(&temp_path);

    audit::record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "system.backup_download",
        "system",
        None,
        "Descargó respaldo cifrado pg_dump de PostgreSQL",
        None,
        ip.as_deref(),
    )
    .await?;

    let filename = format!(
        "attachment; filename=\"mon-red-backup-{}.db.enc\"",
        Utc::now().format("%Y%m%d-%H%M")
    );
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/octet-stream".to_string()),
            (header::CONTENT_DISPOSITION, filename),
        ],
        bytes,
    ))
}

// --- Reportes programados (diarios/semanales) ---

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ScheduledReportRow {
    pub id: String,
    pub name: String,
    pub report_type: String,
    pub channel_id: String,
    pub frequency: String,
    pub weekday: Option<i64>,
    pub hour_utc: i64,
    pub last_sent_at: Option<String>,
    pub is_enabled: i64,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateScheduledReportRequest {
    pub name: String,
    pub report_type: Option<String>,
    pub channel_id: String,
    pub frequency: String,
    pub weekday: Option<i64>,
    pub hour_utc: Option<i64>,
}

async fn list_scheduled_reports(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<ScheduledReportRow>>> {
    user.require_permission("settings.view")?;
    let rows = sqlx::query_as::<_, ScheduledReportRow>(
        "SELECT id, name, report_type, channel_id, frequency, weekday, hour_utc, last_sent_at, is_enabled, created_at FROM scheduled_reports ORDER BY created_at DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(rows))
}

async fn create_scheduled_report(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Json(payload): Json<CreateScheduledReportRequest>,
) -> AppResult<Json<ScheduledReportRow>> {
    actor.require_permission("settings.manage")?;
    let rtype = payload.report_type.unwrap_or_else(|| "executive".into());
    if !matches!(rtype.as_str(), "executive" | "security" | "remote") {
        return Err(AppError::BadRequest("Tipo de reporte inválido".into()));
    }
    if !matches!(payload.frequency.as_str(), "daily" | "weekly") {
        return Err(AppError::BadRequest("Frecuencia inválida (daily/weekly)".into()));
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "INSERT INTO scheduled_reports (id, name, report_type, channel_id, frequency, weekday, hour_utc, is_enabled, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8)",
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(&rtype)
    .bind(&payload.channel_id)
    .bind(&payload.frequency)
    .bind(payload.weekday)
    .bind(payload.hour_utc.unwrap_or(12).clamp(0, 23))
    .bind(&now)
    .execute(&state.pool)
    .await?;

    audit::record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "scheduled_report.create",
        "report",
        Some(&id),
        &format!("Programó envío {} de reporte '{}'", payload.frequency, payload.name.trim()),
        None,
        ip.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, ScheduledReportRow>(
        "SELECT id, name, report_type, channel_id, frequency, weekday, hour_utc, last_sent_at, is_enabled, created_at FROM scheduled_reports WHERE id = $1",
    )
    .bind(&id)
    .fetch_one(&state.pool)
    .await?;
    Ok(Json(row))
}

async fn delete_scheduled_report(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<Value>> {
    actor.require_permission("settings.manage")?;
    sqlx::query("DELETE FROM scheduled_reports WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

pub fn spawn_scheduled_reports_worker(state: AppState) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(300));
        loop {
            tick.tick().await;
            let now = Utc::now();
            let reports = sqlx::query_as::<_, ScheduledReportRow>(
                "SELECT id, name, report_type, channel_id, frequency, weekday, hour_utc, last_sent_at, is_enabled, created_at FROM scheduled_reports WHERE is_enabled = 1",
            )
            .fetch_all(&state.pool)
            .await
            .unwrap_or_default();

            for r in reports {
                if now.hour() as i64 != r.hour_utc {
                    continue;
                }
                if r.frequency == "weekly"
                    && r.weekday.unwrap_or(1) != now.weekday().num_days_from_sunday() as i64
                {
                    continue;
                }
                let already_sent_today = r
                    .last_sent_at
                    .as_deref()
                    .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
                    .map(|dt| (now - dt.with_timezone(&Utc)).num_hours() < 18)
                    .unwrap_or(false);
                if already_sent_today {
                    continue;
                }

                let days = if r.frequency == "weekly" { 7 } else { 1 };
                if let Ok((subject, body)) =
                    ops::build_scheduled_report_body(&state, &r.report_type, days).await
                {
                    let ch = sqlx::query_as::<_, alerts::AlertChannelRow>(
                        "SELECT id, name, channel_type, config_json, min_criticality, escalation_level, is_enabled, created_at, updated_at FROM alert_channels WHERE id = $1 AND is_enabled = 1",
                    )
                    .bind(&r.channel_id)
                    .fetch_optional(&state.pool)
                    .await
                    .ok()
                    .flatten();

                    if let Some(ch) = ch {
                        let org_name = company::effective_organization_name(
                            &state.pool,
                            &state.config.server.organization_name,
                        )
                        .await;
                        let product = company::effective_product_name(&state.pool).await;
                        let subject = if r.name.trim().is_empty() {
                            subject
                        } else {
                            format!("[{product}] {} — {}", r.name, org_name)
                        };
                        if alerts::send_to_channel(&state, &ch, &subject, &body, None)
                            .await
                            .is_ok()
                        {
                            let _ = sqlx::query(
                                "UPDATE scheduled_reports SET last_sent_at = $1 WHERE id = $2",
                            )
                            .bind(now.to_rfc3339())
                            .bind(&r.id)
                            .execute(&state.pool)
                            .await;
                        }
                    }
                }
            }
        }
    });
}

async fn serve_embedded_spa(uri: Uri) -> Response {
    let raw = uri.path();
    // Rutas API desconocidas no deben caer al SPA (p. ej. branding eliminado).
    if raw == "/api" || raw.starts_with("/api/") {
        return (
            StatusCode::NOT_FOUND,
            [(header::CONTENT_TYPE, "application/json".to_string())],
            axum::body::Body::from(r#"{"error":"not_found"}"#),
        )
            .into_response();
    }

    // Redirects legacy `/?mode=report|control|widget` → path URLs (Fase 3).
    if raw == "/" || raw.is_empty() {
        if let Some(query) = uri.query() {
            let mut mode: Option<&str> = None;
            let mut rest: Vec<&str> = Vec::new();
            for part in query.split('&') {
                if let Some(v) = part.strip_prefix("mode=") {
                    mode = Some(v);
                } else if !part.is_empty() {
                    rest.push(part);
                }
            }
            if let Some(m) = mode {
                let target = match m {
                    "report" => "/report",
                    "control" => "/control",
                    "widget" => "/widget",
                    _ => "",
                };
                if !target.is_empty() {
                    let loc = if rest.is_empty() {
                        target.to_string()
                    } else {
                        format!("{target}?{}", rest.join("&"))
                    };
                    return (
                        StatusCode::TEMPORARY_REDIRECT,
                        [(header::LOCATION, loc)],
                        axum::body::Body::empty(),
                    )
                        .into_response();
                }
            }
        }
    }

    let path = raw.trim_start_matches('/');
    let candidate = if path.is_empty() { "index.html" } else { path };

    if let Some(asset) = FrontendAssets::get(candidate) {
        let mime = mime_guess::from_path(candidate).first_or_octet_stream();
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, mime.as_ref().to_string())],
            asset.data.into_owned(),
        )
            .into_response();
    }

    if let Some(index) = FrontendAssets::get("index.html") {
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "text/html; charset=utf-8".to_string())],
            index.data.into_owned(),
        )
            .into_response();
    }

    (StatusCode::NOT_FOUND, "Frontend no compilado").into_response()
}
