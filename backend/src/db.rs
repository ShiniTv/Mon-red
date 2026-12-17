use serde::Serialize;
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Última migración en `migrations_pg/` (0001–0005).
pub const EXPECTED_MIGRATION_VERSION: i64 = 5;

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

async fn table_exists(pool: &PgPool, name: &str) -> bool {
    sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = $1
        "#,
    )
    .bind(name)
    .fetch_one(pool)
    .await
    .unwrap_or(0)
        > 0
}

async fn column_exists(pool: &PgPool, table: &str, column: &str) -> bool {
    if !table.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        || !column.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return false;
    }
    sqlx::query_scalar::<_, i64>(
        r#"
        SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
        "#,
    )
    .bind(table)
    .bind(column)
    .fetch_one(pool)
    .await
    .unwrap_or(0)
        > 0
}

/// Verifica migraciones, tablas/columnas críticas e integridad básica de PostgreSQL.
pub async fn run_preflight(pool: &PgPool, data_dir: &str) -> PreflightReport {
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
                    "Esquema atrasado: v{v}, se espera v{EXPECTED_MIGRATION_VERSION}. Reinicia con el binario nuevo."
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
            "device_services.created_at/updated_at OK".into()
        } else {
            "Faltan columnas de timestamp en device_services".into()
        },
    ));

    let ping_ok = sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(pool)
        .await
        .is_ok();
    checks.push(check(
        "ping",
        ping_ok,
        if ping_ok {
            "Ping SQL OK".into()
        } else {
            "No se pudo ejecutar SELECT 1".into()
        },
    ));

    let ok = checks.iter().all(|c| c.ok);
    PreflightReport {
        ok,
        checked_at,
        app_version: env!("CARGO_PKG_VERSION").into(),
        db_path: data_dir.to_string(),
        migration_version,
        expected_migration_version: EXPECTED_MIGRATION_VERSION,
        checks,
    }
}

pub fn preflight_report_path(data_dir: &str) -> PathBuf {
    Path::new(data_dir).join("preflight-last.json")
}

pub fn write_preflight_report(report: &PreflightReport, data_dir: &str) -> anyhow::Result<PathBuf> {
    let out = preflight_report_path(data_dir);
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(report)?;
    std::fs::write(&out, json)?;
    Ok(out)
}

pub fn read_preflight_report(data_dir: &str) -> Option<PreflightReport> {
    let path = preflight_report_path(data_dir);
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

/// Vacía el esquema `public` (factory reset nivel B). Luego `init_pool` reaplica migraciones.
pub async fn wipe_public_schema(database_url: &str) -> anyhow::Result<()> {
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(std::time::Duration::from_secs(15))
        .connect(database_url)
        .await?;
    sqlx::query("DROP SCHEMA IF EXISTS public CASCADE")
        .execute(&pool)
        .await?;
    sqlx::query("CREATE SCHEMA public").execute(&pool).await?;
    sqlx::query("GRANT ALL ON SCHEMA public TO CURRENT_USER")
        .execute(&pool)
        .await?;
    sqlx::query("GRANT ALL ON SCHEMA public TO public")
        .execute(&pool)
        .await?;
    pool.close().await;
    tracing::warn!("PostgreSQL: esquema public recreado (factory reset)");
    Ok(())
}

pub async fn init_pool(database_url: &str) -> anyhow::Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(32)
        .acquire_timeout(std::time::Duration::from_secs(15))
        .connect(database_url)
        .await?;

    sqlx::migrate!("./migrations_pg").run(&pool).await?;

    tracing::info!("PostgreSQL inicializada (baseline migrations_pg)");
    Ok(pool)
}

/// Resuelve `pg_dump` / `pg_restore`: `MON_RED_PG_BIN` (wrappers `.cmd` lab) o PATH.
fn resolve_pg_tool(name: &str) -> PathBuf {
    if let Ok(dir) = std::env::var("MON_RED_PG_BIN") {
        let dir = PathBuf::from(dir.trim());
        for ext in ["cmd", "exe", "bat"] {
            let p = dir.join(format!("{name}.{ext}"));
            if p.is_file() {
                return p;
            }
        }
        let p = dir.join(name);
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from(name)
}

/// Respaldo lógico con `pg_dump` (custom format `-Fc`) hacia `dest_path`.
/// Usa stdout (sin `-f`) para compatibilidad con wrappers Docker / clientes remotos.
pub async fn create_hot_backup(database_url: &str, dest_path: &Path) -> anyhow::Result<()> {
    if let Some(parent) = dest_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    if dest_path.exists() {
        let _ = std::fs::remove_file(dest_path);
    }

    let tool = resolve_pg_tool("pg_dump");
    let output = Command::new(&tool)
        .arg("--dbname")
        .arg(database_url)
        .arg("-Fc")
        .output()
        .map_err(|e| {
            anyhow::anyhow!(
                "No se pudo ejecutar pg_dump ({tool}, {e}). Define MON_RED_PG_BIN=scripts/pg-bin o instala cliente PostgreSQL.",
                tool = tool.display()
            )
        })?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        anyhow::bail!(
            "pg_dump falló con código {:?}: {err}",
            output.status.code()
        );
    }
    if output.stdout.is_empty() {
        anyhow::bail!("pg_dump no produjo datos");
    }
    std::fs::write(dest_path, &output.stdout)?;
    Ok(())
}

/// `pg_dump` + cifrado AES-GCM del archivo. El temporal en claro se borra.
pub async fn create_encrypted_hot_backup(
    database_url: &str,
    dest_path: &Path,
    secrets: &crate::crypto::SecretBox,
) -> anyhow::Result<()> {
    let tmp = dest_path.with_extension("pgdump");
    let result = async {
        create_hot_backup(database_url, &tmp).await?;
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

/// Restaura un dump `-Fc` (sin cifrar) con `pg_restore --clean --if-exists`.
/// El archivo se envía por stdin (`-`) para wrappers Docker sin montar el host.
/// Usado por `--restore-dump <ruta>` / ops de DR (RTO ≤ 4 h).
pub fn restore_pg_dump(database_url: &str, dump_path: &Path) -> anyhow::Result<()> {
    use std::fs::File;
    use std::process::Stdio;

    let file = File::open(dump_path)
        .map_err(|e| anyhow::anyhow!("No se pudo abrir dump {}: {e}", dump_path.display()))?;
    let tool = resolve_pg_tool("pg_restore");
    let status = Command::new(&tool)
        .arg("--dbname")
        .arg(database_url)
        .arg("--clean")
        .arg("--if-exists")
        .arg("--no-owner")
        .arg("-")
        .stdin(Stdio::from(file))
        .status()
        .map_err(|e| {
            anyhow::anyhow!(
                "No se pudo ejecutar pg_restore ({}, {e})",
                tool.display()
            )
        })?;
    if !status.success() {
        anyhow::bail!("pg_restore falló con código {:?}", status.code());
    }
    Ok(())
}
