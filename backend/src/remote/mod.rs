use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp, Role};
use crate::devices::get_device_by_id;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    http::{header, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Deserialize)]
pub struct RemoteLaunchRequest {
    pub tool: String,
    pub reason: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RemoteLaunchResponse {
    pub tool: String,
    pub launch_uri: Option<String>,
    pub download_url: Option<String>,
    pub cli_command: Option<String>,
    pub target_label: String,
}

fn sanitize_id(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '@' || *c == '.')
        .collect()
}

pub async fn launch_remote_session(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<RemoteLaunchRequest>,
) -> AppResult<Json<RemoteLaunchResponse>> {
    actor.require_permission("devices.remote")?;
    let device = get_device_by_id(&state, &id).await?;
    let ra = &device.remote_access;

    let response = match payload.tool.as_str() {
        "teamviewer" => {
            let tv_id = ra
                .teamviewer_id
                .as_deref()
                .map(sanitize_id)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::BadRequest("Este equipo no tiene ID de TeamViewer configurado".into())
                })?;
            RemoteLaunchResponse {
                tool: "teamviewer".into(),
                launch_uri: Some(format!("teamviewer10://control?device={}", tv_id)),
                download_url: None,
                cli_command: Some(format!("TeamViewer.exe --id {}", tv_id)),
                target_label: format!("TeamViewer {}", tv_id),
            }
        }
        "anydesk" => {
            let ad_id = ra
                .anydesk_id
                .as_deref()
                .map(sanitize_id)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::BadRequest("Este equipo no tiene ID de AnyDesk configurado".into())
                })?;
            RemoteLaunchResponse {
                tool: "anydesk".into(),
                launch_uri: Some(format!("anydesk:{}", ad_id)),
                download_url: None,
                cli_command: Some(format!("anydesk.exe {}", ad_id)),
                target_label: format!("AnyDesk {}", ad_id),
            }
        }
        "rustdesk" => {
            let rd_id = ra
                .rustdesk_id
                .as_deref()
                .map(sanitize_id)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::BadRequest("Este equipo no tiene ID de RustDesk configurado".into())
                })?;
            RemoteLaunchResponse {
                tool: "rustdesk".into(),
                launch_uri: Some(format!("rustdesk://{}", rd_id)),
                download_url: None,
                cli_command: Some(format!("rustdesk.exe --connect {}", rd_id)),
                target_label: format!("RustDesk {}", rd_id),
            }
        }
        "rdp" => {
            if !ra.rdp_enabled {
                return Err(AppError::BadRequest(
                    "RDP no está habilitado en la ficha de este equipo".into(),
                ));
            }
            let addr = if ra.rdp_port != 3389 {
                format!("{}:{}", device.ip_address, ra.rdp_port)
            } else {
                device.ip_address.clone()
            };
            RemoteLaunchResponse {
                tool: "rdp".into(),
                launch_uri: None,
                download_url: Some(format!("/api/devices/{}/rdp", device.id)),
                cli_command: Some(format!("mstsc /v:{}", addr)),
                target_label: format!("RDP {}", addr),
            }
        }
        "ssh" => {
            if !ra.ssh_enabled {
                return Err(AppError::BadRequest(
                    "SSH no está habilitado en la ficha de este equipo".into(),
                ));
            }
            let user_part = ra
                .ssh_username
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .map(|u| format!("{}@", u.trim()))
                .unwrap_or_default();
            let port_flag = if ra.ssh_port != 22 {
                format!(" -p {}", ra.ssh_port)
            } else {
                String::new()
            };
            let uri = if ra.ssh_port != 22 {
                format!("ssh://{}{}:{}", user_part, device.ip_address, ra.ssh_port)
            } else {
                format!("ssh://{}{}", user_part, device.ip_address)
            };
            RemoteLaunchResponse {
                tool: "ssh".into(),
                launch_uri: Some(uri),
                download_url: None,
                cli_command: Some(format!("ssh {}{}{}", user_part, device.ip_address, port_flag)),
                target_label: format!("SSH {}", device.ip_address),
            }
        }
        other => {
            return Err(AppError::BadRequest(format!(
                "Herramienta remota no soportada: {}",
                other
            )));
        }
    };

    let reason = payload
        .reason
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("Sin motivo especificado");

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        &format!("remote.launch.{}", payload.tool),
        "device",
        Some(&device.id),
        &format!(
            "Inició conexión {} hacia '{}' ({}) — Motivo: {}",
            response.target_label, device.display_name, device.ip_address, reason
        ),
        Some(json!({
            "tool": payload.tool,
            "target": response.target_label,
            "ip": device.ip_address,
            "reason": reason
        })),
        ip.as_deref(),
    )
    .await?;

    Ok(Json(response))
}

pub async fn download_rdp_file(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    actor.require_permission("devices.remote")?;
    let device = get_device_by_id(&state, &id).await?;
    let ra = &device.remote_access;

    let full_addr = if ra.rdp_port != 3389 {
        format!("{}:{}", device.ip_address, ra.rdp_port)
    } else {
        device.ip_address.clone()
    };

    let mut content = format!(
        "full address:s:{}\r\nprompt for credentials:i:1\r\nadministrative session:i:0\r\nsmart sizing:i:1\r\nscreen mode id:i:2\r\ncompression:i:1\r\n",
        full_addr
    );
    if let Some(u) = ra.rdp_username.as_deref().filter(|s| !s.trim().is_empty()) {
        content.push_str(&format!("username:s:{}\r\n", u.trim()));
    }

    let safe_name: String = device
        .hostname
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();

    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/x-rdp; charset=utf-8".to_string(),
            ),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{}.rdp\"", safe_name),
            ),
        ],
        content,
    ))
}
