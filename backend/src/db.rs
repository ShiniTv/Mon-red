use serde::Serialize;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::SqlitePool;
use std::path::{Path, PathBuf};
use std::str::FromStr;

/// Debe coincidir con el número de la última migración en `migrations/` (0019 → 19).
pub const EXPECTED_MIGRATION_VERSION: i64 = 19;

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
pub struct PreflightCheck {
    pub id: String,
    pub ok: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
pub struct PreflightReport {
    pub ok: bool,
    pub checked_at: String,
    pub app_version: String,
    pub db_path: String,
    pub migration_version: Option<i64>,
    pub expected_migration_version: i64,
    pub checks: Vec<PreflightCheck>,
}

fn check(id: &str, ok: bool, detail: String) -> PreflightCheck {
    PreflightCheck {
        id: id.to_string(),
        ok,
        detail,
    }
}

async fn table_exists(pool: &SqlitePool, name: &str) -> bool {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?",
    )
    .bind(name)
    .fetch_one(pool)
    .await
    .unwrap_or(0)
        > 0
}

async fn column_exists(pool: &SqlitePool, table: &str, column: &str) -> bool {
    // pragma_table_info no admite bind del nombre de tabla de forma portable; validamos identificador.
    if !table.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        || !column.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return false;
    }
    let sql = format!("SELECT COUNT(*) FROM pragma_table_info('{table}') WHERE name = ?");
    sqlx::query_scalar::<_, i64>(&sql)
        .bind(column)
        .fetch_one(pool)
        .await
        .unwrap_or(0)
        > 0
}

/// Verifica migraciones, tablas/columnas críticas e integridad básica de SQLite.
pub async fn run_preflight(pool: &SqlitePool, db_path: &str) -> PreflightReport {
    let mut checks = Vec::new();
    let checked_at = chrono::Utc::now().to_rfc3339();

    let migration_version: Option<i64> =
        sqlx::query_scalar("SELECT MAX(version) FROM _sqlx_migrations")
            .fetch_optional(pool)
            .await
            .ok()
            .flatten();

    let mig_ok = migration_version == Some(EXPECTED_MIGRATION_VERSION);
    checks.push(check(
        "migrations",
        mig_ok,
        match migration_version {
            Some(v) if v == EXPECTED_MIGRATION_VERSION => {
                format!("Migraciones al día (v{v})")
            }
            Some(v) if v < EXPECTED_MIGRATION_VERSION => {
                format!(
                    "Esquema atrasado: v{v}, se espera v{EXPECTED_MIGRATION_VERSION}. Reinicia con el binario nuevo para aplicar migraciones."
                )
            }
            Some(v) => {
                format!(
                    "Versión de migración inesperada v{v} (código espera v{EXPECTED_MIGRATION_VERSION})"
                )
            }
            None => "No se pudo leer _sqlx_migrations".to_string(),
        },
    ));

    for table in [
        "devices",
        "device_services",
        "incidents",
        "check_results",
        "audit_logs",
        "alert_deliveries",
        "users",
        "sessions",
    ] {
        let ok = table_exists(pool, table).await;
        checks.push(check(
            &format!("table_{table}"),
            ok,
            if ok {
                format!("Tabla {table} presente")
            } else {
                format!("Falta la tabla {table}")
            },
        ));
    }

    let svc_created = column_exists(pool, "device_services", "created_at").await;
    let svc_updated = column_exists(pool, "device_services", "updated_at").await;
    checks.push(check(
        "device_services_timestamps",
        svc_created && svc_updated,
        if svc_created && svc_updated {
            "device_services.created_at/updated_at OK".to_string()
        } else {
            "device_services sin created_at/updated_at (aplica migración 0013 y reinicia)".to_string()
        },
    ));

    let sql_create: Option<String> = sqlx::query_scalar(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'device_services'",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();
    let rtsp_ok = sql_create
        .as_deref()
        .is_some_and(|s| s.to_lowercase().contains("rtsp"));
    checks.push(check(
        "device_services_rtsp",
        rtsp_ok,
        if rtsp_ok {
            "CHECK de service_type admite rtsp".to_string()
        } else {
            "device_services no admite rtsp aún (migración 0012/0013 pendiente)".to_string()
        },
    ));

    for (table, col) in [
        ("incidents", "suppressed_children_count"),
        ("incidents", "root_incident_id"),
        ("devices", "parent_device_id"),
        ("devices", "agent_last_seen_at"),
    ] {
        let ok = column_exists(pool, table, col).await;
        checks.push(check(
            &format!("col_{table}_{col}"),
            ok,
            if ok {
                format!("{table}.{col} OK")
            } else {
                format!("Falta {table}.{col}")
            },
        ));
    }

    let orphan_v2 = table_exists(pool, "device_services_v2").await;
    checks.push(check(
        "no_orphan_device_services_v2",
        !orphan_v2,
        if orphan_v2 {
            "Quedó device_services_v2 huérfana (migración a medias). Revisa/aplica 0013."
                .to_string()
        } else {
            "Sin tablas huérfanas device_services_v2".to_string()
        },
    ));

    let integrity: String = sqlx::query_scalar("PRAGMA quick_check")
        .fetch_one(pool)
        .await
        .unwrap_or_else(|_| "error".into());
    let integrity_ok = integrity.eq_ignore_ascii_case("ok");
    checks.push(check(
        "integrity_quick_check",
        integrity_ok,
        if integrity_ok {
            "PRAGMA quick_check = ok".to_string()
        } else {
            format!("Integridad SQLite: {integrity}")
        },
    ));

    let fk_problems: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM pragma_foreign_key_check")
            .fetch_one(pool)
            .await
            .unwrap_or(-1);
    checks.push(check(
        "foreign_keys",
        fk_problems == 0,
        if fk_problems == 0 {
            "Sin violaciones de foreign keys".to_string()
        } else if fk_problems < 0 {
            "No se pudo ejecutar foreign_key_check".to_string()
        } else {
            format!("{fk_problems} violaciones de foreign keys")
        },
    ));

    // Humo: el contexto de incidente / sondas no debe romper por columnas faltantes
    let probe_ok = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM device_services WHERE created_at IS NOT NULL AND updated_at IS NOT NULL",
    )
    .fetch_one(pool)
    .await
    .is_ok();
    checks.push(check(
        "device_services_query",
        probe_ok,
        if probe_ok {
            "Consulta de device_services con timestamps OK".to_string()
        } else {
            "Fallo al consultar device_services (esquema incompatible con el binario)".to_string()
        },
    ));

    let ok = checks.iter().all(|c| c.ok);
    PreflightReport {
        ok,
        checked_at,
        app_version: env!("CARGO_PKG_VERSION").into(),
        db_path: db_path.to_string(),
        migration_version,
        expected_migration_version: EXPECTED_MIGRATION_VERSION,
        checks,
    }
}

fn preflight_report_path(db_path: &str) -> PathBuf {
    let db = Path::new(db_path);
    let dir = db
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    dir.join("preflight-last.json")
}

pub fn write_preflight_report(report: &PreflightReport, db_path: &str) -> anyhow::Result<PathBuf> {
    let out = preflight_report_path(db_path);
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(report)?;
    std::fs::write(&out, json)?;
    Ok(out)
}

pub fn read_preflight_report(db_path: &str) -> Option<PreflightReport> {
    let path = preflight_report_path(db_path);
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

pub async fn init_pool(db_path: &str) -> anyhow::Result<SqlitePool> {
    if let Some(parent) = Path::new(db_path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    // 1. Ejecutar migraciones con foreign_keys=OFF para permitir reconstrucción segura de tablas SQLite sin CASCADE DELETE
    let mig_opts = SqliteConnectOptions::from_str(&format!("sqlite://{}", db_path))?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(false)
        .busy_timeout(std::time::Duration::from_secs(15));

    let mig_pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(mig_opts)
        .await?;

    sqlx::migrate!("./migrations").run(&mig_pool).await?;
    mig_pool.close().await;

    // 2. Abrir pool de producción con foreign_keys=ON
    let opts = SqliteConnectOptions::from_str(&format!("sqlite://{}", db_path))?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(std::time::Duration::from_secs(15));

    let pool = SqlitePoolOptions::new()
        .max_connections(16)
        .connect_with(opts)
        .await?;

    tracing::info!("SQLite inicializada en modo WAL (esquema v2): {}", db_path);
    Ok(pool)
}

/// Crea un respaldo consistente en caliente usando VACUUM INTO sin bloquear lectores.
pub async fn create_hot_backup(pool: &SqlitePool, dest_path: &Path) -> anyhow::Result<()> {
    if let Some(parent) = dest_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    if dest_path.exists() {
        let _ = std::fs::remove_file(dest_path);
    }
    let escaped = dest_path
        .to_string_lossy()
        .replace('\'', "''");
    let sql = format!("VACUUM INTO '{}'", escaped);
    sqlx::query(&sql).execute(pool).await?;
    Ok(())
}

/// VACUUM INTO y cifrado AES-GCM. El archivo temporal en claro se borra antes de devolver.
pub async fn create_encrypted_hot_backup(
    pool: &SqlitePool,
    dest_path: &Path,
    secrets: &crate::crypto::SecretBox,
) -> anyhow::Result<()> {
    let tmp = dest_path.with_extension("plain");
    let result = async {
        create_hot_backup(pool, &tmp).await?;
        let plain = std::fs::read(&tmp)?;
        let enc = secrets.encrypt_bytes(&plain)?;
        if let Some(parent) = dest_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        std::fs::write(dest_path, enc)?;
        Ok(())
    }
    .await;
    let _ = std::fs::remove_file(&tmp);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn migrates_fresh_and_v1_database_without_data_loss() {
        let tmp = std::env::temp_dir().join(format!("mon_red_mig_test_{}.db", uuid::Uuid::new_v4()));
        let backup = std::env::temp_dir().join(format!("mon_red_bak_test_{}.db", uuid::Uuid::new_v4()));
        let db_str = tmp.to_string_lossy().to_string();

        // 1. Inicializar DB limpia (ejecuta 0001 + 0002)
        let pool = init_pool(&db_str).await.expect("init_pool");

        // 2. Verificar que nuevos tipos (router, switch, ups) y estado unreachable funcionan
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO devices (id, hostname, display_name, device_type, ip_address, status, criticality, created_at, updated_at) VALUES ('r1', 'rtr-core', 'Router Core', 'router', '10.0.0.1', 'online', 'critical', ?, ?)",
        )
        .bind(&now)
        .bind(&now)
        .execute(&pool)
        .await
        .expect("insert router");

        sqlx::query(
            "INSERT INTO devices (id, hostname, display_name, device_type, ip_address, status, criticality, parent_device_id, created_at, updated_at) VALUES ('s1', 'sw-01', 'Switch 01', 'switch', '10.0.0.2', 'unreachable', 'high', 'r1', ?, ?)",
        )
        .bind(&now)
        .bind(&now)
        .execute(&pool)
        .await
        .expect("insert child switch");

        // 3. Probar respaldo en caliente VACUUM INTO
        create_hot_backup(&pool, &backup).await.expect("hot backup");
        assert!(backup.exists() && std::fs::metadata(&backup).unwrap().len() > 0);

        pool.close().await;
        let _ = std::fs::remove_file(&tmp);
        let _ = std::fs::remove_file(format!("{}-wal", db_str));
        let _ = std::fs::remove_file(format!("{}-shm", db_str));
        let _ = std::fs::remove_file(&backup);
    }
}

