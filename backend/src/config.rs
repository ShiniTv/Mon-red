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
    #[serde(default)]
    pub trust_proxy: bool,
    /// true si publicas detrás de HTTPS (proxy o TLS propio). Activa cookies Secure.
    #[serde(default)]
    pub behind_https: bool,
    /// Ruta al certificado PEM para TLS propio (junto con tls_key_path).
    #[serde(default)]
    pub tls_cert_path: Option<String>,
    /// Ruta a la clave privada PEM para TLS propio.
    #[serde(default)]
    pub tls_key_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DatabaseConfig {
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
    2000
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
            tls_cert_path: None,
            tls_key_path: None,
        }
    }
}

impl Default for DatabaseConfig {
    fn default() -> Self {
        Self {
            path: default_db_path(),
        }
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
