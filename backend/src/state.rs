use crate::config::AppConfig;
use crate::crypto::SecretBox;
use serde::Serialize;
use sqlx::SqlitePool;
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

#[derive(Debug, Clone)]
pub struct LoginRateEntry {
    pub failures: u32,
    pub window_start: Instant,
    pub locked_until: Option<Instant>,
}

#[derive(Clone)]
pub struct AppState {
    pub pool: SqlitePool,
    pub config: AppConfig,
    pub secret_box: SecretBox,
    pub events_tx: broadcast::Sender<RealtimeEvent>,
    pub monitor_tx: mpsc::Sender<MonitorCommand>,
    pub login_limiter: Arc<Mutex<HashMap<String, LoginRateEntry>>>,
    pub shutdown_tx: watch::Sender<bool>,
}

impl AppState {
    pub fn emit(&self, event: RealtimeEvent) {
        let _ = self.events_tx.send(event);
    }
}
