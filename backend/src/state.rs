use crate::config::AppConfig;
use crate::crypto::SecretBox;
use serde::Serialize;
use sqlx::PgPool;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::{broadcast, mpsc, watch, Mutex};

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "payload")]
pub enum RealtimeEvent {
    #[serde(rename = "device_check")]
    DeviceCheck {
        device_id: String,
        status: String,
        latency_ms: Option<f64>,
        packet_loss_pct: Option<f64>,
        jitter_ms: Option<f64>,
        method_used: String,
        checked_at: String,
    },
    #[serde(rename = "incident_created")]
    IncidentCreated {
        incident_id: String,
        device_id: String,
        device_name: String,
        incident_type: String,
        severity: String,
        title: String,
        started_at: String,
    },
    #[serde(rename = "incident_updated")]
    IncidentUpdated {
        incident_id: String,
        device_id: String,
        status: String,
    },
    #[serde(rename = "inventory_updated")]
    InventoryUpdated { action: String, device_id: String },
    #[serde(rename = "finding_created")]
    FindingCreated {
        finding_id: String,
        finding_type: String,
        severity: String,
        ip_address: String,
        summary: String,
    },
    #[serde(rename = "syslog_alert")]
    SyslogAlert {
        source_ip: String,
        severity: String,
        message: String,
    },
    #[serde(rename = "syslog_event")]
    SyslogEvent {
        id: i64,
        received_at: String,
        source_ip: String,
        device_id: Option<String>,
        facility: i64,
        severity: i64,
        severity_label: String,
        hostname: Option<String>,
        app_name: Option<String>,
        message: String,
    },
    #[serde(rename = "metrics_updated")]
    MetricsUpdated {
        device_id: String,
        source: String,
        cpu_pct: Option<f64>,
        mem_pct: Option<f64>,
        disk_max_pct: Option<f64>,
    },
}

#[derive(Debug)]
pub enum MonitorCommand {
    CheckDeviceNow(String),
    CheckAllNow,
    PollSnmpNow(String),
}

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    /// URL Postgres para `pg_dump` / restore.
    pub database_url: String,
    pub config: AppConfig,
    pub secret_box: SecretBox,
    pub events_tx: broadcast::Sender<RealtimeEvent>,
    pub monitor_tx: mpsc::Sender<MonitorCommand>,
    /// Claves con rate-limit reciente (tabla `login_rate_limits`).
    pub login_limiter: Arc<Mutex<HashMap<String, Instant>>>,
    /// Última telemetría aceptada por `device_id` (rate-limit agente).
    pub agent_telemetry_limiter: Arc<Mutex<HashMap<String, Instant>>>,
    pub shutdown_tx: watch::Sender<bool>,
    pub license: crate::license::LicenseHandle,
}

impl AppState {
    pub fn emit(&self, event: RealtimeEvent) {
        let _ = self.events_tx.send(event);
    }
}
