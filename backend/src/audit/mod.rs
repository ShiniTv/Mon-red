use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    extract::{Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    Json,
};
use chrono::Utc;
use rust_xlsxwriter::{Format, Workbook};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AuditLogEntry {
    pub id: i64,
    pub actor_user_id: Option<String>,
    pub actor_username: String,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<String>,
    pub summary: String,
    pub metadata_json: Option<String>,
    pub before_json: Option<String>,
    pub after_json: Option<String>,
    pub client_ip: Option<String>,
    pub prev_hash: Option<String>,
    pub entry_hash: Option<String>,
    pub created_at: String,
}

fn compute_audit_hash(
    prev_hash: &str,
    actor_username: &str,
    action: &str,
    entity_type: &str,
    entity_id: Option<&str>,
    summary: &str,
    metadata_json: Option<&str>,
    before_json: Option<&str>,
    after_json: Option<&str>,
    client_ip: Option<&str>,
    created_at: &str,
) -> String {
    let mut h = Sha256::new();
    h.update(prev_hash.as_bytes());
    h.update(b"|");
    h.update(actor_username.as_bytes());
    h.update(b"|");
    h.update(action.as_bytes());
    h.update(b"|");
    h.update(entity_type.as_bytes());
    h.update(b"|");
    h.update(entity_id.unwrap_or("").as_bytes());
    h.update(b"|");
    h.update(summary.as_bytes());
    h.update(b"|");
    h.update(metadata_json.unwrap_or("").as_bytes());
    h.update(b"|");
    h.update(before_json.unwrap_or("").as_bytes());
    h.update(b"|");
    h.update(after_json.unwrap_or("").as_bytes());
    h.update(b"|");
    h.update(client_ip.unwrap_or("").as_bytes());
    h.update(b"|");
    h.update(created_at.as_bytes());
    hex::encode(h.finalize())
}

pub async fn record_audit(
    pool: &SqlitePool,
    actor_user_id: Option<&str>,
    actor_username: &str,
    action: &str,
    entity_type: &str,
    entity_id: Option<&str>,
    summary: &str,
    metadata: Option<Value>,
    client_ip: Option<&str>,
) -> Result<(), sqlx::Error> {
    record_audit_with_diff(
        pool,
        actor_user_id,
        actor_username,
        action,
        entity_type,
        entity_id,
        summary,
        metadata,
        None,
        None,
        client_ip,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn record_audit_with_diff(
    pool: &SqlitePool,
    actor_user_id: Option<&str>,
    actor_username: &str,
    action: &str,
    entity_type: &str,
    entity_id: Option<&str>,
    summary: &str,
    metadata: Option<Value>,
    before: Option<Value>,
    after: Option<Value>,
    client_ip: Option<&str>,
) -> Result<(), sqlx::Error> {
    let now = Utc::now().to_rfc3339();
    let meta_str = metadata.map(|v| v.to_string());
    let before_str = before.map(|v| v.to_string());
    let after_str = after.map(|v| v.to_string());

    let prev_hash: String = sqlx::query_scalar::<_, Option<String>>(
        "SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .flatten()
    .unwrap_or_else(|| "GENESIS".to_string());

    let entry_hash = compute_audit_hash(
        &prev_hash,
        actor_username,
        action,
        entity_type,
        entity_id,
        summary,
        meta_str.as_deref(),
        before_str.as_deref(),
        after_str.as_deref(),
        client_ip,
        &now,
    );

    sqlx::query(
        r#"
        INSERT INTO audit_logs (
            actor_user_id, actor_username, action, entity_type, entity_id,
            summary, metadata_json, before_json, after_json, client_ip,
            prev_hash, entry_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        "#,
    )
    .bind(actor_user_id)
    .bind(actor_username)
    .bind(action)
    .bind(entity_type)
    .bind(entity_id)
    .bind(summary)
    .bind(meta_str)
    .bind(before_str)
    .bind(after_str)
    .bind(client_ip)
    .bind(prev_hash)
    .bind(entry_hash)
    .bind(now)
    .execute(pool)
    .await?;
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct AuditQuery {
    pub action: Option<String>,
    pub entity_type: Option<String>,
    pub entity_id: Option<String>,
    pub search: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

pub async fn list_audit_logs(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<AuditQuery>,
) -> AppResult<Json<Vec<AuditLogEntry>>> {
    user.require_permission("audit.view")?;
    let limit = q.limit.unwrap_or(100).clamp(1, 500);
    let offset = q.offset.unwrap_or(0).max(0);
    let search_pattern = q.search.as_deref().map(|s| format!("%{}%", s.trim()));

    let rows = sqlx::query_as::<_, AuditLogEntry>(
        r#"
        SELECT id, actor_user_id, actor_username, action, entity_type, entity_id,
               summary, metadata_json, before_json, after_json, client_ip,
               prev_hash, entry_hash, created_at
        FROM audit_logs
        WHERE (?1 IS NULL OR action = ?1)
          AND (?2 IS NULL OR entity_type = ?2)
          AND (?3 IS NULL OR entity_id = ?3)
          AND (?4 IS NULL OR summary LIKE ?4 OR actor_username LIKE ?4 OR action LIKE ?4 OR client_ip LIKE ?4)
        ORDER BY id DESC
        LIMIT ?5 OFFSET ?6
        "#,
    )
    .bind(q.action.as_deref())
    .bind(q.entity_type.as_deref())
    .bind(q.entity_id.as_deref())
    .bind(search_pattern.as_deref())
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(rows))
}

#[derive(Debug, Serialize)]
pub struct AuditChainVerification {
    pub valid: bool,
    pub total_entries: usize,
    pub verified_chained_entries: usize,
    pub legacy_unchained_entries: usize,
    pub first_broken_id: Option<i64>,
    pub message: String,
    pub verified_at: String,
}

pub async fn verify_audit_chain(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<AuditChainVerification>> {
    user.require_permission("audit.view")?;

    let rows = sqlx::query_as::<_, AuditLogEntry>(
        r#"
        SELECT id, actor_user_id, actor_username, action, entity_type, entity_id,
               summary, metadata_json, before_json, after_json, client_ip,
               prev_hash, entry_hash, created_at
        FROM audit_logs
        ORDER BY id ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let mut last_hash = "GENESIS".to_string();
    let mut verified_chained = 0usize;
    let mut legacy = 0usize;
    let mut broken_id: Option<i64> = None;

    for row in &rows {
        let Some(ref stored_hash) = row.entry_hash else {
            legacy += 1;
            continue;
        };
        let stored_prev = row.prev_hash.as_deref().unwrap_or("GENESIS");
        if verified_chained > 0 && stored_prev != last_hash {
            broken_id = Some(row.id);
            break;
        }
        let expected = compute_audit_hash(
            stored_prev,
            &row.actor_username,
            &row.action,
            &row.entity_type,
            row.entity_id.as_deref(),
            &row.summary,
            row.metadata_json.as_deref(),
            row.before_json.as_deref(),
            row.after_json.as_deref(),
            row.client_ip.as_deref(),
            &row.created_at,
        );
        if &expected != stored_hash {
            broken_id = Some(row.id);
            break;
        }
        last_hash = stored_hash.clone();
        verified_chained += 1;
    }

    let valid = broken_id.is_none();
    let message = if valid {
        format!(
            "Integridad verificada: {} registros encadenados con SHA-256 intactos ({} previos a v2).",
            verified_chained, legacy
        )
    } else {
        format!(
            "ALERTA DE INTEGRIDAD: inconsistencia detectada en registro de bitácora #{}.",
            broken_id.unwrap_or_default()
        )
    };

    Ok(Json(AuditChainVerification {
        valid,
        total_entries: rows.len(),
        verified_chained_entries: verified_chained,
        legacy_unchained_entries: legacy,
        first_broken_id: broken_id,
        message,
        verified_at: Utc::now().to_rfc3339(),
    }))
}

pub async fn export_inventory_csv(
    State(state): State<AppState>,
    user: AuthUser,
    crate::auth::ClientIp(ip): crate::auth::ClientIp,
) -> AppResult<impl IntoResponse> {
    let _ = user.require_permission("audit.view")?;

    #[derive(sqlx::FromRow)]
    struct Row {
        asset_tag: Option<String>,
        display_name: String,
        hostname: String,
        device_type: String,
        ip_address: String,
        mac_address: Option<String>,
        vendor: Option<String>,
        os_info: Option<String>,
        site_name: Option<String>,
        department: Option<String>,
        location: Option<String>,
        assigned_user: Option<String>,
        criticality: String,
        status: String,
        last_latency_ms: Option<f64>,
        last_packet_loss_pct: Option<f64>,
        last_seen_at: Option<String>,
        teamviewer_id: Option<String>,
        anydesk_id: Option<String>,
        rustdesk_id: Option<String>,
    }

    let rows = sqlx::query_as::<_, Row>(
        r#"
        SELECT d.asset_tag, d.display_name, d.hostname, d.device_type, d.ip_address,
               d.mac_address, d.vendor, d.os_info, d.site_name, d.department, d.location, d.assigned_user,
               d.criticality, d.status, d.last_latency_ms, d.last_packet_loss_pct, d.last_seen_at,
               r.teamviewer_id, r.anydesk_id, r.rustdesk_id
        FROM devices d
        LEFT JOIN device_remote_access r ON r.device_id = d.id
        ORDER BY d.device_type, d.display_name
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let mut wtr = csv::Writer::from_writer(vec![]);
    wtr.write_record([
        "Codigo_Activo",
        "Nombre",
        "Hostname",
        "Tipo",
        "IP",
        "MAC",
        "Fabricante",
        "Sistema_Operativo",
        "Sede",
        "Departamento",
        "Ubicacion",
        "Usuario_Asignado",
        "Criticidad",
        "Estado",
        "Latencia_ms",
        "Perdida_Paquetes_Pct",
        "Ultima_Conexion",
        "TeamViewer_ID",
        "AnyDesk_ID",
        "RustDesk_ID",
    ])
    .map_err(|e| AppError::Internal(e.to_string()))?;

    for r in rows {
        wtr.write_record([
            r.asset_tag.unwrap_or_default(),
            r.display_name,
            r.hostname,
            r.device_type,
            r.ip_address,
            r.mac_address.unwrap_or_default(),
            r.vendor.unwrap_or_default(),
            r.os_info.unwrap_or_default(),
            r.site_name.unwrap_or_default(),
            r.department.unwrap_or_default(),
            r.location.unwrap_or_default(),
            r.assigned_user.unwrap_or_default(),
            r.criticality,
            r.status,
            r.last_latency_ms.map(|v| format!("{:.1}", v)).unwrap_or_default(),
            r.last_packet_loss_pct.map(|v| format!("{:.0}", v)).unwrap_or_default(),
            r.last_seen_at.unwrap_or_default(),
            r.teamviewer_id.unwrap_or_default(),
            r.anydesk_id.unwrap_or_default(),
            r.rustdesk_id.unwrap_or_default(),
        ])
        .map_err(|e| AppError::Internal(e.to_string()))?;
    }

    let data = wtr
        .into_inner()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "report.export_inventory_csv",
        "report",
        None,
        "Exportó reporte CSV de inventario de equipos",
        None,
        ip.as_deref(),
    )
    .await?;

    let filename = format!(
        "attachment; filename=\"mon-red-inventario-{}.csv\"",
        Utc::now().format("%Y%m%d-%H%M")
    );

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, filename),
        ],
        data,
    ))
}

pub async fn export_audit_csv(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<impl IntoResponse> {
    let _ = user.require_permission("audit.view")?;

    let rows = sqlx::query_as::<_, AuditLogEntry>(
        r#"
        SELECT id, actor_user_id, actor_username, action, entity_type, entity_id,
               summary, metadata_json, before_json, after_json, client_ip,
               prev_hash, entry_hash, created_at
        FROM audit_logs
        ORDER BY id DESC
        LIMIT 5000
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let mut wtr = csv::Writer::from_writer(vec![]);
    wtr.write_record([
        "ID",
        "Fecha_UTC",
        "Usuario",
        "Accion",
        "Entidad",
        "Entidad_ID",
        "Resumen",
        "IP_Cliente",
        "Hash_SHA256",
        "Detalle_JSON",
    ])
    .map_err(|e| AppError::Internal(e.to_string()))?;

    for r in rows {
        wtr.write_record([
            r.id.to_string(),
            r.created_at,
            r.actor_username,
            r.action,
            r.entity_type,
            r.entity_id.unwrap_or_default(),
            r.summary,
            r.client_ip.unwrap_or_default(),
            r.entry_hash.unwrap_or_default(),
            r.metadata_json.unwrap_or_default(),
        ])
        .map_err(|e| AppError::Internal(e.to_string()))?;
    }

    let data = wtr
        .into_inner()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    let filename = format!(
        "attachment; filename=\"mon-red-auditoria-{}.csv\"",
        Utc::now().format("%Y%m%d-%H%M")
    );

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, filename),
        ],
        data,
    ))
}

#[derive(Debug, Deserialize)]
pub struct ReportQuery {
    pub days: Option<i64>,
    pub department: Option<String>,
    pub site_name: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ReportCompanyInfo {
    pub name: String,
    pub product_name: String,
    pub legal_name: String,
    pub tax_id: String,
    pub address: String,
    pub city: String,
    pub phone: String,
    pub email: String,
    pub website: String,
    pub report_footer: String,
    pub has_logo: bool,
    pub has_system_logo: bool,
    pub updated_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AuditSummaryReport {
    pub organization_name: String,
    pub company: ReportCompanyInfo,
    pub generated_at: String,
    pub generated_by: String,
    pub period_days: i64,
    pub totals: ReportTotals,
    pub sla_metrics: SlaMetrics,
    pub devices: Vec<ReportDeviceRow>,
    pub recent_incidents: Vec<ReportIncidentRow>,
    pub recent_remote_sessions: Vec<AuditLogEntry>,
    pub security_findings: Vec<SecurityFindingRow>,
    pub expiring_certs: Vec<ExpiringCertRow>,
}

#[derive(Debug, Serialize)]
pub struct ReportTotals {
    pub total_devices: i64,
    pub online: i64,
    pub degraded: i64,
    pub offline: i64,
    pub unreachable: i64,
    pub maintenance: i64,
    pub unknown: i64,
    pub open_incidents: i64,
    pub open_findings: i64,
}

#[derive(Debug, Serialize)]
pub struct SlaMetrics {
    pub fleet_sla_pct: Option<f64>,
    pub mttr_minutes: Option<f64>,
    pub incidents_in_period: i64,
    pub resolved_in_period: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ReportDeviceRow {
    pub id: String,
    pub asset_tag: Option<String>,
    pub display_name: String,
    pub hostname: String,
    pub device_type: String,
    pub ip_address: String,
    pub site_name: Option<String>,
    pub department: Option<String>,
    pub assigned_user: Option<String>,
    pub criticality: String,
    pub status: String,
    pub last_latency_ms: Option<f64>,
    pub uptime_30d_pct: Option<f64>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ReportIncidentRow {
    pub id: String,
    pub device_name: String,
    pub incident_type: String,
    pub severity: String,
    pub status: String,
    pub title: String,
    pub started_at: String,
    pub resolved_at: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct SecurityFindingRow {
    pub id: String,
    pub finding_type: String,
    pub severity: String,
    pub ip_address: String,
    pub mac_address: Option<String>,
    pub hostname: Option<String>,
    pub summary: String,
    pub status: String,
    pub detected_at: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ExpiringCertRow {
    pub service_id: String,
    pub device_name: String,
    pub service_name: String,
    pub target: String,
    pub ssl_days_remaining: Option<i64>,
    pub ssl_expires_at: Option<String>,
    pub ssl_subject: Option<String>,
}

pub async fn build_executive_report(
    state: &AppState,
    generated_by: &str,
    days: i64,
    department: Option<&str>,
    site_name: Option<&str>,
) -> AppResult<AuditSummaryReport> {
    let period_days = days.clamp(1, 365);
    let date_modifier = format!("-{} days", period_days);

    let devices = sqlx::query_as::<_, ReportDeviceRow>(
        r#"
        SELECT d.id, d.asset_tag, d.display_name, d.hostname, d.device_type,
               d.ip_address, d.site_name, d.department, d.assigned_user, d.criticality,
               d.status, d.last_latency_ms,
               (
                 SELECT CASE WHEN SUM(checks_total) > 0
                        THEN ROUND(100.0 * SUM(checks_ok + checks_degraded) / SUM(checks_total), 2)
                        ELSE NULL END
                 FROM daily_uptime_stats s
                 WHERE s.device_id = d.id
                   AND s.stat_date >= date('now', ?1)
               ) as uptime_30d_pct
        FROM devices d
        WHERE (?2 IS NULL OR d.department = ?2)
          AND (?3 IS NULL OR d.site_name = ?3)
        ORDER BY CASE d.criticality WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
                 d.display_name
        "#,
    )
    .bind(&date_modifier)
    .bind(department)
    .bind(site_name)
    .fetch_all(&state.pool)
    .await?;

    let mut totals = ReportTotals {
        total_devices: devices.len() as i64,
        online: 0,
        degraded: 0,
        offline: 0,
        unreachable: 0,
        maintenance: 0,
        unknown: 0,
        open_incidents: 0,
        open_findings: 0,
    };

    let mut sla_sum = 0.0;
    let mut sla_cnt = 0usize;
    for d in &devices {
        match d.status.as_str() {
            "online" => totals.online += 1,
            "degraded" => totals.degraded += 1,
            "offline" => totals.offline += 1,
            "unreachable" => totals.unreachable += 1,
            "maintenance" => totals.maintenance += 1,
            _ => totals.unknown += 1,
        }
        if let Some(u) = d.uptime_30d_pct {
            sla_sum += u;
            sla_cnt += 1;
        }
    }

    let (open_inc,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM incidents WHERE status != 'resolved'")
            .fetch_one(&state.pool)
            .await?;
    totals.open_incidents = open_inc;

    let (open_find,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM network_findings WHERE status = 'open'")
            .fetch_one(&state.pool)
            .await?;
    totals.open_findings = open_find;

    let recent_incidents = sqlx::query_as::<_, ReportIncidentRow>(
        r#"
        SELECT i.id, d.display_name as device_name, i.incident_type, i.severity, i.status,
               i.title, i.started_at, i.resolved_at
        FROM incidents i
        JOIN devices d ON d.id = i.device_id
        WHERE i.started_at >= datetime('now', ?1)
        ORDER BY i.started_at DESC
        LIMIT 100
        "#,
    )
    .bind(&date_modifier)
    .fetch_all(&state.pool)
    .await?;

    // Calcular MTTR en minutos sobre incidentes resueltos en el período
    let mut mttr_sum_min = 0.0;
    let mut resolved_cnt = 0i64;
    for inc in &recent_incidents {
        if let Some(res_at) = &inc.resolved_at {
            if let (Ok(s), Ok(e)) = (
                chrono::DateTime::parse_from_rfc3339(&inc.started_at),
                chrono::DateTime::parse_from_rfc3339(res_at),
            ) {
                let mins = (e - s).num_seconds().max(0) as f64 / 60.0;
                mttr_sum_min += mins;
                resolved_cnt += 1;
            }
        }
    }

    let sla_metrics = SlaMetrics {
        fleet_sla_pct: if sla_cnt > 0 {
            Some(((sla_sum / sla_cnt as f64) * 100.0).round() / 100.0)
        } else {
            None
        },
        mttr_minutes: if resolved_cnt > 0 {
            Some(((mttr_sum_min / resolved_cnt as f64) * 10.0).round() / 10.0)
        } else {
            None
        },
        incidents_in_period: recent_incidents.len() as i64,
        resolved_in_period: resolved_cnt,
    };

    let recent_remote_sessions = sqlx::query_as::<_, AuditLogEntry>(
        r#"
        SELECT id, actor_user_id, actor_username, action, entity_type, entity_id,
               summary, metadata_json, before_json, after_json, client_ip,
               prev_hash, entry_hash, created_at
        FROM audit_logs
        WHERE action LIKE 'remote.%'
        ORDER BY id DESC
        LIMIT 50
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let security_findings = sqlx::query_as::<_, SecurityFindingRow>(
        r#"
        SELECT id, finding_type, severity, ip_address, mac_address, hostname,
               summary, status, detected_at
        FROM network_findings
        ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
                 detected_at DESC
        LIMIT 50
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let expiring_certs = sqlx::query_as::<_, ExpiringCertRow>(
        r#"
        SELECT s.id as service_id, d.display_name as device_name, s.name as service_name,
               s.target, s.ssl_days_remaining, s.ssl_expires_at, s.ssl_subject
        FROM device_services s
        JOIN devices d ON d.id = s.device_id
        WHERE s.ssl_days_remaining IS NOT NULL AND s.ssl_days_remaining <= 45
        ORDER BY s.ssl_days_remaining ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let company_profile = crate::company::load_profile(&state).await.unwrap_or_default();
    let organization_name = if company_profile.name.trim().is_empty() {
        crate::company::effective_organization_name(
            &state.pool,
            &state.config.server.organization_name,
        )
        .await
    } else {
        company_profile.name.clone()
    };

    Ok(AuditSummaryReport {
        organization_name,
        company: ReportCompanyInfo {
            name: company_profile.name.clone(),
            product_name: crate::company::resolve_product_name(&company_profile.product_name),
            legal_name: company_profile.legal_name,
            tax_id: company_profile.tax_id,
            address: company_profile.address,
            city: company_profile.city,
            phone: company_profile.phone,
            email: company_profile.email,
            website: company_profile.website,
            report_footer: company_profile.report_footer,
            has_logo: company_profile.has_logo,
            has_system_logo: company_profile.has_system_logo,
            updated_at: company_profile.updated_at,
        },
        generated_at: Utc::now().to_rfc3339(),
        generated_by: generated_by.to_string(),
        period_days,
        totals,
        sla_metrics,
        devices,
        recent_incidents,
        recent_remote_sessions,
        security_findings,
        expiring_certs,
    })
}

pub async fn get_executive_report(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ReportQuery>,
) -> AppResult<Json<AuditSummaryReport>> {
    let _ = user.require_permission("audit.view")?;
    let report = build_executive_report(
        &state,
        &user.full_name,
        q.days.unwrap_or(30),
        q.department.as_deref(),
        q.site_name.as_deref(),
    )
    .await?;
    Ok(Json(report))
}

pub async fn export_executive_xlsx(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ReportQuery>,
    crate::auth::ClientIp(ip): crate::auth::ClientIp,
) -> AppResult<impl IntoResponse> {
    let _ = user.require_permission("audit.view")?;
    let report = build_executive_report(
        &state,
        &user.full_name,
        q.days.unwrap_or(30),
        q.department.as_deref(),
        q.site_name.as_deref(),
    )
    .await?;

    let mut wb = Workbook::new();
    let header_fmt = Format::new().set_bold();

    // Portada con marca de empresa + producto
    let cover = wb.add_worksheet();
    let _ = cover.set_name("Portada");
    let _ = cover.write_string_with_format(0, 0, "Empresa", &header_fmt);
    let _ = cover.write_string(0, 1, &report.organization_name);
    if !report.company.legal_name.is_empty() {
        let _ = cover.write_string_with_format(1, 0, "Razón social", &header_fmt);
        let _ = cover.write_string(1, 1, &report.company.legal_name);
    }
    if !report.company.tax_id.is_empty() {
        let _ = cover.write_string_with_format(2, 0, "RIF / NIT", &header_fmt);
        let _ = cover.write_string(2, 1, &report.company.tax_id);
    }
    let _ = cover.write_string_with_format(3, 0, "Sistema", &header_fmt);
    let _ = cover.write_string(
        3,
        1,
        &format!("{} (motor MON-RED)", report.company.product_name),
    );
    let _ = cover.write_string_with_format(4, 0, "Reporte", &header_fmt);
    let _ = cover.write_string(
        4,
        1,
        &format!("Ejecutivo de auditoría y SLA ({} días)", report.period_days),
    );
    let _ = cover.write_string_with_format(5, 0, "Generado", &header_fmt);
    let _ = cover.write_string(5, 1, &report.generated_at);
    let _ = cover.write_string_with_format(6, 0, "Emitido por", &header_fmt);
    let _ = cover.write_string(6, 1, &report.generated_by);
    if !report.company.report_footer.is_empty() {
        let _ = cover.write_string_with_format(7, 0, "Pie", &header_fmt);
        let _ = cover.write_string(7, 1, &report.company.report_footer);
    }

    // Hoja: Inventario y SLA
    let ws1 = wb.add_worksheet();
    let _ = ws1.set_name("Inventario y SLA");
    let cols1 = [
        "Código",
        "Equipo",
        "Hostname",
        "Tipo",
        "IP",
        "Sede",
        "Departamento",
        "Responsable",
        "Criticidad",
        "Estado",
        "Latencia (ms)",
        &format!("SLA {}d (%)", report.period_days),
    ];
    for (c, title) in cols1.iter().enumerate() {
        let _ = ws1.write_string_with_format(0, c as u16, *title, &header_fmt);
    }
    for (idx, d) in report.devices.iter().enumerate() {
        let r = (idx + 1) as u32;
        let _ = ws1.write_string(r, 0, d.asset_tag.as_deref().unwrap_or(""));
        let _ = ws1.write_string(r, 1, &d.display_name);
        let _ = ws1.write_string(r, 2, &d.hostname);
        let _ = ws1.write_string(r, 3, &d.device_type);
        let _ = ws1.write_string(r, 4, &d.ip_address);
        let _ = ws1.write_string(r, 5, d.site_name.as_deref().unwrap_or(""));
        let _ = ws1.write_string(r, 6, d.department.as_deref().unwrap_or(""));
        let _ = ws1.write_string(r, 7, d.assigned_user.as_deref().unwrap_or(""));
        let _ = ws1.write_string(r, 8, &d.criticality);
        let _ = ws1.write_string(r, 9, &d.status);
        if let Some(lat) = d.last_latency_ms {
            let _ = ws1.write_number(r, 10, lat);
        }
        if let Some(sla) = d.uptime_30d_pct {
            let _ = ws1.write_number(r, 11, sla);
        }
    }

    // Hoja 2: Incidentes
    let ws2 = wb.add_worksheet();
    let _ = ws2.set_name("Incidentes");
    let cols2 = ["Equipo", "Tipo", "Severidad", "Estado", "Título", "Inicio UTC", "Resuelto UTC"];
    for (c, title) in cols2.iter().enumerate() {
        let _ = ws2.write_string_with_format(0, c as u16, *title, &header_fmt);
    }
    for (idx, inc) in report.recent_incidents.iter().enumerate() {
        let r = (idx + 1) as u32;
        let _ = ws2.write_string(r, 0, &inc.device_name);
        let _ = ws2.write_string(r, 1, &inc.incident_type);
        let _ = ws2.write_string(r, 2, &inc.severity);
        let _ = ws2.write_string(r, 3, &inc.status);
        let _ = ws2.write_string(r, 4, &inc.title);
        let _ = ws2.write_string(r, 5, &inc.started_at);
        let _ = ws2.write_string(r, 6, inc.resolved_at.as_deref().unwrap_or(""));
    }

    // Hoja 3: Hallazgos Seguridad
    let ws3 = wb.add_worksheet();
    let _ = ws3.set_name("Auditoria Seguridad");
    let cols3 = ["Tipo", "Severidad", "IP", "MAC", "Hostname", "Resumen", "Estado", "Detectado UTC"];
    for (c, title) in cols3.iter().enumerate() {
        let _ = ws3.write_string_with_format(0, c as u16, *title, &header_fmt);
    }
    for (idx, f) in report.security_findings.iter().enumerate() {
        let r = (idx + 1) as u32;
        let _ = ws3.write_string(r, 0, &f.finding_type);
        let _ = ws3.write_string(r, 1, &f.severity);
        let _ = ws3.write_string(r, 2, &f.ip_address);
        let _ = ws3.write_string(r, 3, f.mac_address.as_deref().unwrap_or(""));
        let _ = ws3.write_string(r, 4, f.hostname.as_deref().unwrap_or(""));
        let _ = ws3.write_string(r, 5, &f.summary);
        let _ = ws3.write_string(r, 6, &f.status);
        let _ = ws3.write_string(r, 7, &f.detected_at);
    }

    // Hoja 4: Accesos Remotos
    let ws4 = wb.add_worksheet();
    let _ = ws4.set_name("Accesos Remotos");
    let cols4 = ["Fecha UTC", "Usuario", "Acción", "IP Cliente", "Detalle"];
    for (c, title) in cols4.iter().enumerate() {
        let _ = ws4.write_string_with_format(0, c as u16, *title, &header_fmt);
    }
    for (idx, s) in report.recent_remote_sessions.iter().enumerate() {
        let r = (idx + 1) as u32;
        let _ = ws4.write_string(r, 0, &s.created_at);
        let _ = ws4.write_string(r, 1, &s.actor_username);
        let _ = ws4.write_string(r, 2, &s.action);
        let _ = ws4.write_string(r, 3, s.client_ip.as_deref().unwrap_or(""));
        let _ = ws4.write_string(r, 4, &s.summary);
    }

    let bytes = wb
        .save_to_buffer()
        .map_err(|e| AppError::Internal(format!("Error generando Excel: {}", e)))?;

    record_audit(
        &state.pool,
        Some(&user.id),
        &user.username,
        "report.export_executive_xlsx",
        "report",
        None,
        &format!("Exportó reporte ejecutivo Excel ({} días)", report.period_days),
        Some(json!({ "days": report.period_days })),
        ip.as_deref(),
    )
    .await?;

    let filename = format!(
        "attachment; filename=\"mon-red-auditoria-{}.xlsx\"",
        Utc::now().format("%Y%m%d-%H%M")
    );
    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string(),
            ),
            (header::CONTENT_DISPOSITION, filename),
        ],
        bytes,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audit_hash_is_deterministic_and_tamper_evident() {
        let h1 = compute_audit_hash(
            "GENESIS", "admin", "device.create", "device", Some("1"), "Creado", None, None, None, Some("127.0.0.1"), "2026-01-01T00:00:00Z"
        );
        let h2 = compute_audit_hash(
            "GENESIS", "admin", "device.create", "device", Some("1"), "Creado", None, None, None, Some("127.0.0.1"), "2026-01-01T00:00:00Z"
        );
        let h3 = compute_audit_hash(
            "GENESIS", "admin", "device.create", "device", Some("1"), "Alterado", None, None, None, Some("127.0.0.1"), "2026-01-01T00:00:00Z"
        );
        assert_eq!(h1, h2);
        assert_ne!(h1, h3);
    }
}
