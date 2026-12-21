use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use axum::{extract::State, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::net::{IpAddr, UdpSocket};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
pub struct AgentRuntimeInfo {
    pub lan_ip: Option<String>,
    pub port: u16,
    pub server_url: String,
    pub agent_dir: String,
    pub agent_exe: String,
}

static LAN_CACHE: Mutex<Option<(Instant, Option<String>)>> = Mutex::new(None);

pub fn agent_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.to_path_buf()))
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."))
}

fn usable_lan_ip(ip: &str) -> bool {
    if ip.starts_with("127.") || ip.starts_with("169.254.") || ip == "10.255.0.1" {
        return false;
    }
    ip.parse::<IpAddr>()
        .map(|addr| addr.is_ipv4())
        .unwrap_or(false)
}

fn rank_lan_ip(ip: &str) -> u8 {
    if ip.starts_with("192.168.") {
        0
    } else if ip.starts_with("10.") {
        1
    } else {
        2
    }
}

fn routed_lan_ipv4() -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("1.1.1.1:80").ok()?;
    let ip = socket.local_addr().ok()?.ip().to_string();
    usable_lan_ip(&ip).then_some(ip)
}

#[cfg(windows)]
fn windows_lan_ipv4() -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -ne '10.255.0.1' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -ExpandProperty IPAddress",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut ips: Vec<String> = text
        .lines()
        .map(str::trim)
        .filter(|ip| usable_lan_ip(ip))
        .map(str::to_string)
        .collect();
    ips.sort_by_key(|ip| rank_lan_ip(ip));
    ips.into_iter().next()
}

fn detect_lan_ipv4_uncached() -> Option<String> {
    if let Some(ip) = routed_lan_ipv4() {
        if ip.starts_with("192.168.") {
            return Some(ip);
        }
    }
    #[cfg(windows)]
    if let Some(ip) = windows_lan_ipv4() {
        return Some(ip);
    }
    routed_lan_ipv4()
}

pub fn detect_lan_ipv4() -> Option<String> {
    if let Ok(guard) = LAN_CACHE.lock() {
        if let Some((at, ip)) = guard.as_ref() {
            if at.elapsed() < Duration::from_secs(8) {
                return ip.clone();
            }
        }
    }
    let ip = detect_lan_ipv4_uncached();
    if let Ok(mut guard) = LAN_CACHE.lock() {
        *guard = Some((Instant::now(), ip.clone()));
    }
    ip
}

pub fn agent_runtime(port: u16) -> AgentRuntimeInfo {
    let lan_ip = detect_lan_ipv4();
    let host = lan_ip.clone().unwrap_or_else(|| "127.0.0.1".into());
    let dir = agent_dir();
    let exe = dir.join("mon-red-agent.exe");
    AgentRuntimeInfo {
        lan_ip,
        port,
        server_url: format!("http://{host}:{port}"),
        agent_dir: dir.to_string_lossy().to_string(),
        agent_exe: exe.to_string_lossy().to_string(),
    }
}

fn ps_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

pub fn windows_agent_command(port: u16, token: &str, interval: i64) -> String {
    let runtime = agent_runtime(port);
    format!(
        "Set-Location -LiteralPath {}; & {} --server {} --token {} --interval {}",
        ps_quote(&runtime.agent_dir),
        ps_quote(&runtime.agent_exe),
        runtime.server_url,
        token,
        interval.clamp(10, 600)
    )
}

fn valid_agent_token(token: &str) -> bool {
    token.starts_with("mra_")
        && (8..=160).contains(&token.len())
        && token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

pub async fn get_agent_runtime(
    State(state): State<crate::state::AppState>,
    user: AuthUser,
) -> AppResult<Json<AgentRuntimeInfo>> {
    user.require_permission("devices.view")?;
    Ok(Json(agent_runtime(state.config.server.port)))
}

#[derive(Debug, Deserialize)]
pub struct AgentCommandRequest {
    pub token: String,
    pub interval_sec: Option<i64>,
}

pub async fn post_agent_command(
    State(state): State<crate::state::AppState>,
    user: AuthUser,
    Json(body): Json<AgentCommandRequest>,
) -> AppResult<Json<Value>> {
    user.require_permission("devices.operate")?;
    let token = body.token.trim();
    if !valid_agent_token(token) {
        return Err(AppError::BadRequest("Token de agente inválido".into()));
    }
    let interval = body.interval_sec.unwrap_or(30);
    let runtime = agent_runtime(state.config.server.port);
    Ok(Json(json!({
        "command": windows_agent_command(state.config.server.port, token, interval),
        "server_url": runtime.server_url,
        "lan_ip": runtime.lan_ip,
        "agent_dir": runtime.agent_dir,
        "agent_exe": runtime.agent_exe,
        "port": runtime.port,
    })))
}
