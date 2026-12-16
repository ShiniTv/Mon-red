use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AppConfig {
    #[serde(default)]
    pub server: ServerConfig,
    #[serde(default)]
    pub database: DatabaseConfig,
    #[serde(default)]
    pub monitoring: MonitoringConfig,
    #[serde(default)]
    pub scanner: ScannerConfig,
    #[serde(default)]
    pub syslog: SyslogConfig,
    #[serde(default)]
    pub backup: BackupConfig,
    #[serde(default)]
    pub ldap: LdapConfig,
    #[serde(default)]
    pub media: MediaConfig,
    #[serde(default)]
    pub license: LicenseConfig,
    #[serde(default)]
    pub agent: AgentConfig,
    #[serde(default)]
    pub audit: AuditConfig,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AgentConfig {
    /// Días de validez al generar/rotar token (`mra_…`). Default 90.
    #[serde(default = "default_agent_token_ttl_days")]
    pub token_ttl_days: i64,
    /// Intervalo mínimo entre telemetrías por dispositivo (anti-flood).
    #[serde(default = "default_agent_telemetry_min_interval_ms")]
    pub telemetry_min_interval_ms: u64,
    /// Fija el token a la primera IP cliente que lo use (renovar token para cambiar IP).
    #[serde(default = "default_true")]
    pub bind_client_ip: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AuditConfig {
    /// Días de retención de `audit_logs` (purga WORM controlada). `0` = no purgar.
    #[serde(default = "default_audit_retention_days")]
    pub retention_days: i64,
}

fn default_agent_token_ttl_days() -> i64 {
    90
}
fn default_agent_telemetry_min_interval_ms() -> u64 {
    5_000
}
fn default_audit_retention_days() -> i64 {
    365
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct LicenseConfig {
    /// Ruta al archivo `.lic` (override con `MON_RED_LICENSE`).
    #[serde(default)]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct LdapConfig {
    #[serde(default)]
    pub enabled: bool,
    /// ldap://host:389 o ldaps://host:636
    #[serde(default)]
    pub url: String,
    /// Prefijo DN, ej. "uid={},ou=people,dc=empresa,dc=local" o "EMPRESA\\{}"
    #[serde(default)]
    pub bind_dn_template: String,
    /// Rol local que reciben los usuarios LDAP nuevos.
    #[serde(default = "default_ldap_role")]
    pub default_role: String,
    /// Solo para labs: permite LDAPS sin validar el certificado del servidor.
    /// En producción debe permanecer en false.
    #[serde(default)]
    pub insecure_skip_tls_verify: bool,
}

fn default_ldap_role() -> String {
    "technician".into()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ServerConfig {
    #[serde(default = "default_host")]
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default)]
    pub secure_cookies: bool,
    #[serde(default = "default_org_name")]
    pub organization_name: String,
    #[serde(default)]
    pub allowed_origins: Vec<String>,
    /// Solo si hay un proxy de confianza delante. Si es false, se ignora X-Forwarded-For.
    /// Nota: `/api/local/*` y setup usan PeerIp (TCP real) y nunca confían en XFF.
    #[serde(default)]
    pub trust_proxy: bool,
    /// true si publicas detrás de HTTPS (proxy o TLS propio). Activa cookies Secure.
    #[serde(default)]
    pub behind_https: bool,
    /// Permite SMTP sin TLS (`tls_mode=none`). Solo labs; en producción déjalo false.
    #[serde(default)]
    pub allow_insecure_smtp: bool,
    /// Ruta al certificado PEM para TLS propio (junto con tls_key_path).
    #[serde(default)]
    pub tls_cert_path: Option<String>,
    /// Ruta a la clave privada PEM para TLS propio.
    #[serde(default)]
    pub tls_key_path: Option<String>,
    /// Roles que deben tener MFA (TOTP) activo. Vacío = no forzar.
    /// Ejemplo: `["admin"]`. Hasta enrolar, solo se permiten rutas `/api/auth/mfa/*` y logout.
    #[serde(default = "default_require_mfa_roles")]
    pub require_mfa_roles: Vec<String>,
}

fn default_require_mfa_roles() -> Vec<String> {
    vec!["admin".into()]
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DatabaseConfig {
    /// URL Postgres, p. ej. `postgres://monred:secret@127.0.0.1:5432/monred`.
    /// También: `MON_RED_DATABASE_URL` o `DATABASE_URL`.
    #[serde(default)]
    pub url: String,
    /// Directorio de datos locales (media, preflight, clave AES, backups). Ya no es el archivo SQLite.
    #[serde(default = "default_db_path")]
    pub path: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct MonitoringConfig {
    #[serde(default = "default_max_concurrent_checks")]
    pub max_concurrent_checks: usize,
    #[serde(default = "default_probe_timeout_ms")]
    pub probe_timeout_ms: u64,
    #[serde(default = "default_degraded_latency_ms")]
    pub degraded_latency_ms: f64,
    #[serde(default = "default_raw_retention_days")]
    pub raw_retention_days: i64,
    #[serde(default = "default_ping_count")]
    pub ping_count: u8,
    #[serde(default = "default_snmp_interval_sec")]
    pub snmp_interval_sec: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ScannerConfig {
    #[serde(default = "default_subnets")]
    pub default_subnets: Vec<String>,
    #[serde(default = "default_max_concurrent_hosts")]
    pub max_concurrent_hosts: usize,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct SyslogConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_syslog_port")]
    pub udp_port: u16,
    #[serde(default = "default_syslog_retention_days")]
    pub retention_days: i64,
    /// Si no está vacío, solo se aceptan datagramas de estas IPs/CIDR.
    #[serde(default)]
    pub allowed_sources: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BackupConfig {
    #[serde(default = "default_true")]
    pub auto_enabled: bool,
    #[serde(default = "default_backup_dir")]
    pub directory: String,
    #[serde(default = "default_backup_interval_hours")]
    pub interval_hours: u64,
    #[serde(default = "default_backup_keep_count")]
    pub keep_count: usize,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct MediaConfig {
    #[serde(default = "default_media_dir")]
    pub directory: String,
    #[serde(default = "default_max_upload_bytes")]
    pub max_upload_bytes: u64,
    #[serde(default = "default_max_edge_px")]
    pub max_edge_px: u32,
    #[serde(default = "default_thumb_edge_px")]
    pub thumb_edge_px: u32,
    #[serde(default = "default_webp_quality")]
    pub webp_quality: f32,
}

fn default_host() -> String {
    "0.0.0.0".to_string()
}
fn default_port() -> u16 {
    8440
}
fn default_org_name() -> String {
    "Organización".to_string()
}
fn default_db_path() -> String {
    "data/mon-red.db".to_string()
}
fn default_max_concurrent_checks() -> usize {
    32
}
fn default_probe_timeout_ms() -> u64 {
    // Starlink / WAN con jitter: 2s era corto (M3).
    3500
}
fn default_degraded_latency_ms() -> f64 {
    120.0
}
fn default_raw_retention_days() -> i64 {
    14
}
fn default_ping_count() -> u8 {
    3
}
fn default_snmp_interval_sec() -> u64 {
    120
}
fn default_subnets() -> Vec<String> {
    vec!["192.168.1.0/24".to_string()]
}
fn default_max_concurrent_hosts() -> usize {
    48
}
fn default_true() -> bool {
    true
}
fn default_syslog_port() -> u16 {
    5140
}
fn default_syslog_retention_days() -> i64 {
    30
}
fn default_backup_dir() -> String {
    "data/backups".to_string()
}
fn default_backup_interval_hours() -> u64 {
    24
}
fn default_backup_keep_count() -> usize {
    14
}
fn default_media_dir() -> String {
    "data/media".to_string()
}
fn default_max_upload_bytes() -> u64 {
    10_485_760
}
fn default_max_edge_px() -> u32 {
    1920
}
fn default_thumb_edge_px() -> u32 {
    400
}
fn default_webp_quality() -> f32 {
    80.0
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            host: default_host(),
            port: default_port(),
            secure_cookies: false,
            organization_name: default_org_name(),
            allowed_origins: Vec::new(),
            trust_proxy: false,
            behind_https: false,
            allow_insecure_smtp: false,
            tls_cert_path: None,
            tls_key_path: None,
            require_mfa_roles: default_require_mfa_roles(),
        }
    }
}

impl Default for DatabaseConfig {
    fn default() -> Self {
        Self {
            url: String::new(),
            path: default_db_path(),
        }
    }
}

impl DatabaseConfig {
    /// URL efectiva: `url` en TOML, o `MON_RED_DATABASE_URL`, o `DATABASE_URL`.
    pub fn effective_url(&self) -> anyhow::Result<String> {
        if !self.url.trim().is_empty() {
            return Ok(self.url.trim().to_string());
        }
        if let Ok(u) = std::env::var("MON_RED_DATABASE_URL") {
            if !u.trim().is_empty() {
                return Ok(u.trim().to_string());
            }
        }
        if let Ok(u) = std::env::var("DATABASE_URL") {
            if !u.trim().is_empty() {
                return Ok(u.trim().to_string());
            }
        }
        Err(anyhow::anyhow!(
            "Falta la URL de PostgreSQL. Define [database] url en mon-red.toml o MON_RED_DATABASE_URL / DATABASE_URL \
(ej. postgres://monred:clave@127.0.0.1:5432/monred)"
        ))
    }
}

impl Default for MonitoringConfig {
    fn default() -> Self {
        Self {
            max_concurrent_checks: default_max_concurrent_checks(),
            probe_timeout_ms: default_probe_timeout_ms(),
            degraded_latency_ms: default_degraded_latency_ms(),
            raw_retention_days: default_raw_retention_days(),
            ping_count: default_ping_count(),
            snmp_interval_sec: default_snmp_interval_sec(),
        }
    }
}

impl Default for ScannerConfig {
    fn default() -> Self {
        Self {
            default_subnets: default_subnets(),
            max_concurrent_hosts: default_max_concurrent_hosts(),
        }
    }
}

impl Default for SyslogConfig {
    fn default() -> Self {
        Self {
            enabled: default_true(),
            udp_port: default_syslog_port(),
            retention_days: default_syslog_retention_days(),
            allowed_sources: Vec::new(),
        }
    }
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self {
            auto_enabled: default_true(),
            directory: default_backup_dir(),
            interval_hours: default_backup_interval_hours(),
            keep_count: default_backup_keep_count(),
        }
    }
}

impl Default for MediaConfig {
    fn default() -> Self {
        Self {
            directory: default_media_dir(),
            max_upload_bytes: default_max_upload_bytes(),
            max_edge_px: default_max_edge_px(),
            thumb_edge_px: default_thumb_edge_px(),
            webp_quality: default_webp_quality(),
        }
    }
}

impl Default for AgentConfig {
    fn default() -> Self {
        Self {
            token_ttl_days: default_agent_token_ttl_days(),
            telemetry_min_interval_ms: default_agent_telemetry_min_interval_ms(),
            bind_client_ip: true,
        }
    }
}

impl Default for AuditConfig {
    fn default() -> Self {
        Self {
            retention_days: default_audit_retention_days(),
        }
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            server: ServerConfig::default(),
            database: DatabaseConfig::default(),
            monitoring: MonitoringConfig::default(),
            scanner: ScannerConfig::default(),
            syslog: SyslogConfig::default(),
            backup: BackupConfig::default(),
            ldap: LdapConfig::default(),
            media: MediaConfig::default(),
            license: LicenseConfig::default(),
            agent: AgentConfig::default(),
            audit: AuditConfig::default(),
        }
    }
}

impl AppConfig {
    pub fn effective_secure_cookies(&self) -> bool {
        self.server.secure_cookies
            || self.server.behind_https
            || (self.server.tls_cert_path.as_ref().is_some_and(|s| !s.is_empty())
                && self.server.tls_key_path.as_ref().is_some_and(|s| !s.is_empty()))
    }

    pub fn load() -> anyhow::Result<Self> {
        let config_path = std::env::var("MON_RED_CONFIG")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("mon-red.toml"));

        let mut cfg = if Path::new(&config_path).exists() {
            let content = std::fs::read_to_string(&config_path)?;
            toml::from_str::<AppConfig>(&content)?
        } else {
            AppConfig::default()
        };

        if let Ok(host) = std::env::var("MON_RED_HOST") {
            cfg.server.host = host;
        }
        if let Ok(port) = std::env::var("MON_RED_PORT") {
            if let Ok(parsed) = port.parse::<u16>() {
                cfg.server.port = parsed;
            }
        }
        if let Ok(db_path) = std::env::var("MON_RED_DB_PATH") {
            cfg.database.path = db_path;
        }
        if let Ok(db_url) = std::env::var("MON_RED_DATABASE_URL") {
            cfg.database.url = db_url;
        } else if cfg.database.url.trim().is_empty() {
            if let Ok(db_url) = std::env::var("DATABASE_URL") {
                cfg.database.url = db_url;
            }
        }
        if let Ok(org) = std::env::var("MON_RED_ORG") {
            cfg.server.organization_name = org;
        }
        if let Ok(syslog_port) = std::env::var("MON_RED_SYSLOG_PORT") {
            if let Ok(parsed) = syslog_port.parse::<u16>() {
                cfg.syslog.udp_port = parsed;
            }
        }

        Ok(cfg)
    }
}
