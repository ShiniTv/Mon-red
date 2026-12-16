use crate::audit::record_audit;
use crate::auth::{AuthUser, ClientIp};
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::net::{IpAddr, SocketAddr};
use std::process::Stdio;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiagnoseTool {
    Ping,
    Traceroute,
    Dns,
    Tcp,
    Http,
    CompareNeighbors,
}

pub fn parse_diagnose_tool(tool: &str) -> AppResult<DiagnoseTool> {
    match tool.trim() {
        "ping" => Ok(DiagnoseTool::Ping),
        "traceroute" => Ok(DiagnoseTool::Traceroute),
        "dns" => Ok(DiagnoseTool::Dns),
        "tcp" => Ok(DiagnoseTool::Tcp),
        "http" => Ok(DiagnoseTool::Http),
        "compare-neighbors" | "neighbors" => Ok(DiagnoseTool::CompareNeighbors),
        _ => Err(AppError::BadRequest(
            "Herramienta inválida (ping, traceroute, dns, tcp, http, compare-neighbors)".into(),
        )),
    }
}

pub fn is_literal_ip(ip: &str) -> bool {
    if ip.is_empty() || ip.chars().any(|c| c.is_whitespace()) {
        return false;
    }
    ip.parse::<IpAddr>().is_ok()
}

fn trim_output(raw: &str) -> String {
    const MAX: usize = 12_000;
    if raw.len() <= MAX {
        return raw.to_string();
    }
    let mut end = MAX;
    while end > 0 && !raw.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n… salida recortada", &raw[..end])
}

fn command_for(tool: DiagnoseTool, ip: &str) -> (&'static str, Vec<String>, Duration) {
    match tool {
        DiagnoseTool::Ping => {
            #[cfg(windows)]
            {
                (
                    "ping",
                    vec!["-n".into(), "4".into(), "-w".into(), "1000".into(), ip.into()],
                    Duration::from_secs(12),
                )
            }
            #[cfg(not(windows))]
            {
                (
                    "ping",
                    vec!["-c".into(), "4".into(), "-W".into(), "1".into(), ip.into()],
                    Duration::from_secs(12),
                )
            }
        }
        DiagnoseTool::Traceroute => {
            #[cfg(windows)]
            {
                (
                    "tracert",
                    vec!["-d".into(), "-h".into(), "12".into(), "-w".into(), "800".into(), ip.into()],
                    Duration::from_secs(25),
                )
            }
            #[cfg(not(windows))]
            {
                (
                    "traceroute",
                    vec!["-n".into(), "-m".into(), "12".into(), "-w".into(), "1".into(), ip.into()],
                    Duration::from_secs(25),
                )
            }
        }
        _ => ("", Vec::new(), Duration::from_secs(1)),
    }
}

#[derive(Debug, Deserialize)]
pub struct DiagnoseRequest {
    pub tool: String,
    pub port: Option<u16>,
    pub url: Option<String>,
    /// Solo si el equipo usa certificado autofirmado. Por defecto se valida TLS.
    #[serde(default)]
    pub accept_invalid_certs: bool,
}

#[derive(Debug, Serialize)]
pub struct DiagnoseResponse {
    pub tool: String,
    pub target_ip: String,
    pub exit_code: Option<i32>,
    pub output: String,
    pub duration_ms: u128,
    pub timed_out: bool,
}

async fn run_external(
    program: &str,
    args: &[String],
    limit: Duration,
) -> AppResult<(Option<i32>, String, bool, u128)> {
    let started = Instant::now();
    let mut command = tokio::process::Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        command.creation_flags(0x08000000);
    }
    let child = command.spawn().map_err(|err| {
        AppError::Internal(format!("No se pudo ejecutar {program} en este servidor: {err}"))
    })?;

    let run = tokio::time::timeout(limit, child.wait_with_output()).await;
    let duration_ms = started.elapsed().as_millis();
    match run {
        Ok(Ok(out)) => {
            let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
            let err_text = String::from_utf8_lossy(&out.stderr);
            if !err_text.trim().is_empty() {
                if !text.is_empty() && !text.ends_with('\n') {
                    text.push('\n');
                }
                text.push_str(err_text.trim_end());
            }
            if text.trim().is_empty() {
                text = "El comando terminó sin texto.".into();
            }
            Ok((out.status.code(), trim_output(&text), false, duration_ms))
        }
        Ok(Err(err)) => Err(AppError::Internal(format!(
            "No se pudo leer la salida de {program}: {err}"
        ))),
        Err(_) => Ok((
            None,
            "El diagnóstico superó el tiempo límite y se detuvo.".into(),
            true,
            duration_ms,
        )),
    }
}

async fn probe_tcp(ip: &str, port: u16, timeout_ms: u64) -> (bool, String, u128) {
    let started = Instant::now();
    let addr: SocketAddr = match format!("{ip}:{port}").parse() {
        Ok(a) => a,
        Err(_) => return (false, format!("Dirección inválida {ip}:{port}"), 0),
    };
    match tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        TcpStream::connect(addr),
    )
    .await
    {
        Ok(Ok(mut stream)) => {
            let _ = stream.shutdown().await;
            (
                true,
                format!("TCP {ip}:{port} abierto"),
                started.elapsed().as_millis(),
            )
        }
        Ok(Err(err)) => (
            false,
            format!("TCP {ip}:{port} falló: {err}"),
            started.elapsed().as_millis(),
        ),
        Err(_) => (
            false,
            format!("TCP {ip}:{port} tiempo agotado"),
            started.elapsed().as_millis(),
        ),
    }
}

async fn probe_http(url: &str, timeout_ms: u64, accept_invalid_certs: bool) -> (bool, String, u128) {
    let started = Instant::now();
    if let Err(msg) = crate::ssrf::validate_http_probe_url(url) {
        return (false, format!("URL bloqueada: {msg}"), 0);
    }
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .danger_accept_invalid_certs(accept_invalid_certs)
        .redirect(reqwest::redirect::Policy::limited(3))
        .build()
    {
        Ok(c) => c,
        Err(err) => return (false, format!("No se pudo crear cliente HTTP: {err}"), 0),
    };
    match client.head(url).send().await {
        Ok(resp) => {
            let status = resp.status();
            (
                status.is_success() || status.is_redirection(),
                format!("HTTP HEAD {url} → {status}"),
                started.elapsed().as_millis(),
            )
        }
        Err(err) => {
            // Algunos hosts no aceptan HEAD; reintentar GET
            match client.get(url).send().await {
                Ok(resp) => {
                    let status = resp.status();
                    (
                        status.is_success() || status.is_redirection(),
                        format!("HTTP GET {url} → {status}"),
                        started.elapsed().as_millis(),
                    )
                }
                Err(_) => (
                    false,
                    format!("HTTP {url} falló: {err}"),
                    started.elapsed().as_millis(),
                ),
            }
        }
    }
}

async fn resolve_dns(host_or_ip: &str) -> (bool, String, u128) {
    let started = Instant::now();
    if is_literal_ip(host_or_ip) {
        match tokio::net::lookup_host(format!("{host_or_ip}:0")).await {
            Ok(iter) => {
                let addrs: Vec<_> = iter.map(|a| a.ip().to_string()).collect();
                (
                    true,
                    format!("IP literal {host_or_ip} · lookup → {}", addrs.join(", ")),
                    started.elapsed().as_millis(),
                )
            }
            Err(err) => (
                false,
                format!("Lookup de {host_or_ip} falló: {err}"),
                started.elapsed().as_millis(),
            ),
        }
    } else {
        match tokio::net::lookup_host(format!("{host_or_ip}:0")).await {
            Ok(iter) => {
                let addrs: Vec<_> = iter.map(|a| a.ip().to_string()).collect();
                if addrs.is_empty() {
                    (
                        false,
                        format!("DNS {host_or_ip}: sin resultados"),
                        started.elapsed().as_millis(),
                    )
                } else {
                    (
                        true,
                        format!("DNS {host_or_ip} → {}", addrs.join(", ")),
                        started.elapsed().as_millis(),
                    )
                }
            }
            Err(err) => (
                false,
                format!("DNS {host_or_ip} falló: {err}"),
                started.elapsed().as_millis(),
            ),
        }
    }
}

async fn compare_neighbors(state: &AppState, device_id: &str, ip: &str) -> (bool, String, u128) {
    let started = Instant::now();
    #[derive(sqlx::FromRow)]
    struct Neighbor {
        display_name: String,
        ip_address: String,
        status: String,
        last_latency_ms: Option<f64>,
    }

    let parent_id: Option<String> =
        sqlx::query_scalar("SELECT parent_device_id FROM devices WHERE id = $1")
            .bind(device_id)
            .fetch_optional(&state.pool)
            .await
            .ok()
            .flatten()
            .flatten();

    let neighbors = if let Some(pid) = parent_id.as_deref() {
        sqlx::query_as::<_, Neighbor>(
            r#"
            SELECT display_name, ip_address, status, last_latency_ms
            FROM devices
            WHERE parent_device_id = $1 AND id != $2 AND is_enabled = 1
            ORDER BY display_name ASC
            LIMIT 12
            "#,
        )
        .bind(pid)
        .bind(device_id)
        .fetch_all(&state.pool)
        .await
        .unwrap_or_default()
    } else {
        sqlx::query_as::<_, Neighbor>(
            r#"
            SELECT display_name, ip_address, status, last_latency_ms
            FROM devices
            WHERE id != $1 AND is_enabled = 1
              AND (ip_address LIKE $2 OR parent_device_id IS NULL)
            ORDER BY display_name ASC
            LIMIT 8
            "#,
        )
        .bind(device_id)
        .bind({
            let parts: Vec<_> = ip.split('.').collect();
            if parts.len() == 4 {
                format!("{}.{}.{}.%", parts[0], parts[1], parts[2])
            } else {
                "%".into()
            }
        })
        .fetch_all(&state.pool)
        .await
        .unwrap_or_default()
    };

    let mut lines = Vec::new();
    lines.push(format!(
        "Comparación de vecinos para {ip}{}",
        parent_id
            .as_ref()
            .map(|_| " (mismo padre)")
            .unwrap_or(" (misma subred aproximada)")
    ));

    let (self_ok, self_msg, _) = probe_tcp(ip, 445, 1200).await;
    let (self_ping_code, self_ping_out, _, _) = {
        let (program, args, limit) = command_for(DiagnoseTool::Ping, ip);
        run_external(program, &args, limit)
            .await
            .unwrap_or((None, "ping falló".into(), true, 0))
    };
    lines.push(format!(
        "Este host: ping exit={} · TCP/445 {} · {}",
        self_ping_code.map(|c| c.to_string()).unwrap_or_else(|| "timeout".into()),
        if self_ok { "OK" } else { "FAIL" },
        self_msg
    ));
    lines.push(trim_output(&self_ping_out));

    let mut online = 0i64;
    let mut offline = 0i64;
    if neighbors.is_empty() {
        lines.push("No hay vecinos inventariados para comparar.".into());
    } else {
        for n in &neighbors {
            match n.status.as_str() {
                "online" | "degraded" => online += 1,
                "offline" | "unreachable" => offline += 1,
                _ => {}
            }
            lines.push(format!(
                "· {} ({}) · {} · lat {:?}",
                n.display_name, n.ip_address, n.status, n.last_latency_ms
            ));
        }
        if offline == 0 && online > 0 {
            lines.push(
                "Conclusión: los vecinos responden → el fallo parece LOCAL a este host.".into(),
            );
        } else if offline > online {
            lines.push(
                "Conclusión: varios vecinos caídos → probable fallo de ENLACE/PADRE, no solo este equipo."
                    .into(),
            );
        } else {
            lines.push(
                "Conclusión: señal mixta. Revisa el padre y el puerto de acceso.".into(),
            );
        }
    }

    (
        self_ping_code == Some(0),
        lines.join("\n"),
        started.elapsed().as_millis(),
    )
}

pub async fn diagnose_device(
    State(state): State<AppState>,
    actor: AuthUser,
    ClientIp(client_ip): ClientIp,
    Path(id): Path<String>,
    Json(payload): Json<DiagnoseRequest>,
) -> AppResult<Json<DiagnoseResponse>> {
    actor.require_permission("devices.operate")?;
    let tool = parse_diagnose_tool(&payload.tool)?;
    let tool_name = match tool {
        DiagnoseTool::Ping => "ping",
        DiagnoseTool::Traceroute => "traceroute",
        DiagnoseTool::Dns => "dns",
        DiagnoseTool::Tcp => "tcp",
        DiagnoseTool::Http => "http",
        DiagnoseTool::CompareNeighbors => "compare-neighbors",
    };

    #[derive(sqlx::FromRow)]
    struct Row {
        ip_address: String,
        display_name: String,
        hostname: String,
    }
    let device = sqlx::query_as::<_, Row>(
        "SELECT ip_address, display_name, hostname FROM devices WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Equipo no encontrado".into()))?;

    if !is_literal_ip(&device.ip_address)
        && !matches!(tool, DiagnoseTool::Dns | DiagnoseTool::Http)
    {
        return Err(AppError::BadRequest(
            "La IP del equipo no es una dirección literal; no se ejecuta el diagnóstico".into(),
        ));
    }

    let (exit_code, output, timed_out, duration_ms) = match tool {
        DiagnoseTool::Ping | DiagnoseTool::Traceroute => {
            let (program, args, limit) = command_for(tool, device.ip_address.trim());
            run_external(program, &args, limit).await?
        }
        DiagnoseTool::Dns => {
            let host = if !device.hostname.trim().is_empty() {
                device.hostname.trim()
            } else {
                device.ip_address.trim()
            };
            let (ok, text, ms) = resolve_dns(host).await;
            (Some(if ok { 0 } else { 1 }), text, false, ms)
        }
        DiagnoseTool::Tcp => {
            let port = if let Some(p) = payload.port {
                p
            } else {
                let svc_port: Option<String> = sqlx::query_scalar(
                    r#"
                    SELECT target FROM device_services
                    WHERE device_id = $1 AND service_type = 'tcp' AND status IN ('offline', 'degraded')
                    ORDER BY is_critical DESC, name ASC LIMIT 1
                    "#,
                )
                .bind(&id)
                .fetch_optional(&state.pool)
                .await
                .ok()
                .flatten();
                svc_port
                    .as_deref()
                    .and_then(|t| t.trim().parse().ok())
                    .unwrap_or(445)
            };
            let (ok, text, ms) = probe_tcp(device.ip_address.trim(), port, 2500).await;
            (Some(if ok { 0 } else { 1 }), text, false, ms)
        }
        DiagnoseTool::Http => {
            let url = if let Some(u) = payload.url.as_deref().map(str::trim).filter(|s| !s.is_empty())
            {
                u.to_string()
            } else {
                let svc_target: Option<(String, String)> = sqlx::query_as(
                    r#"
                    SELECT service_type, target FROM device_services
                    WHERE device_id = $1 AND service_type IN ('http', 'https', 'tls')
                    ORDER BY
                      CASE WHEN status IN ('offline', 'degraded') THEN 0 ELSE 1 END,
                      is_critical DESC
                    LIMIT 1
                    "#,
                )
                .bind(&id)
                .fetch_optional(&state.pool)
                .await
                .ok()
                .flatten();
                match svc_target {
                    Some((stype, target)) => {
                        if target.starts_with("http://") || target.starts_with("https://") {
                            target
                        } else if stype == "https" || stype == "tls" {
                            format!("https://{}/", device.ip_address)
                        } else {
                            format!("http://{}/", device.ip_address)
                        }
                    }
                    None => format!("http://{}/", device.ip_address),
                }
            };
            if let Err(msg) = crate::ssrf::validate_http_probe_url(&url) {
                return Err(AppError::BadRequest(msg));
            }
            let (ok, text, ms) =
                probe_http(&url, 4000, payload.accept_invalid_certs).await;
            (Some(if ok { 0 } else { 1 }), text, false, ms)
        }
        DiagnoseTool::CompareNeighbors => {
            let (ok, text, ms) =
                compare_neighbors(&state, &id, device.ip_address.trim()).await;
            (Some(if ok { 0 } else { 1 }), text, false, ms)
        }
    };

    record_audit(
        &state.pool,
        Some(&actor.id),
        &actor.username,
        "device.diagnose",
        "device",
        Some(&id),
        &format!(
            "Diagnóstico {tool_name} hacia {} ({})",
            device.display_name, device.ip_address
        ),
        Some(json!({
            "tool": tool_name,
            "ip": device.ip_address,
            "exit_code": exit_code,
            "timed_out": timed_out,
            "duration_ms": duration_ms,
        })),
        client_ip.as_deref(),
    )
    .await?;

    Ok(Json(DiagnoseResponse {
        tool: tool_name.into(),
        target_ip: device.ip_address,
        exit_code,
        output,
        duration_ms,
        timed_out,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_tool() {
        let err = parse_diagnose_tool("cmd").unwrap_err();
        assert!(matches!(err, AppError::BadRequest(_)));
        assert!(parse_diagnose_tool("").is_err());
        assert!(parse_diagnose_tool("ping;whoami").is_err());
    }

    #[test]
    fn accepts_extended_tools() {
        assert_eq!(parse_diagnose_tool("ping").unwrap(), DiagnoseTool::Ping);
        assert_eq!(
            parse_diagnose_tool(" traceroute ").unwrap(),
            DiagnoseTool::Traceroute
        );
        assert_eq!(parse_diagnose_tool("dns").unwrap(), DiagnoseTool::Dns);
        assert_eq!(parse_diagnose_tool("tcp").unwrap(), DiagnoseTool::Tcp);
        assert_eq!(parse_diagnose_tool("http").unwrap(), DiagnoseTool::Http);
        assert_eq!(
            parse_diagnose_tool("compare-neighbors").unwrap(),
            DiagnoseTool::CompareNeighbors
        );
    }

    #[test]
    fn literal_ip_only() {
        assert!(is_literal_ip("10.1.1.5"));
        assert!(is_literal_ip("::1"));
        assert!(!is_literal_ip("10.1.1.5;whoami"));
        assert!(!is_literal_ip("router.local"));
        assert!(!is_literal_ip(""));
        assert!(!is_literal_ip("10.1.1.5 extra"));
    }
}
