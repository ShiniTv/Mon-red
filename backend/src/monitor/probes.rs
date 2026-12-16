use chrono::{DateTime, Utc};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, Error as RustlsError, SignatureScheme};
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::process::Command;
use tokio_rustls::TlsConnector;
use x509_parser::prelude::*;

#[derive(Debug, Clone)]
pub struct ProbeOutcome {
    pub reachable: bool,
    pub latency_ms: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub packet_loss_pct: Option<f64>,
    pub method_used: String,
    pub error_detail: Option<String>,
    pub failed_ports: Vec<u16>,
}

#[derive(Debug, Clone)]
pub struct ServiceProbeOutcome {
    pub status: String, // "online" | "degraded" | "offline"
    pub latency_ms: Option<f64>,
    pub error_detail: Option<String>,
    pub ssl_days_remaining: Option<i64>,
    pub ssl_expires_at: Option<String>,
    pub ssl_subject: Option<String>,
}

/// Ráfaga ICMP (N paquetes) para medir latencia media, jitter y pérdida de paquetes (%).
/// En Windows usa `ping -n <count>` sin ventana; en Unix `ping -c <count>`.
pub async fn probe_icmp_burst(ip: &str, count: u8, timeout_ms: u64) -> ProbeOutcome {
    let count = count.clamp(1, 5);
    let mut cmd = if cfg!(target_os = "windows") {
        let mut c = Command::new("ping");
        c.args([
            "-n",
            &count.to_string(),
            "-w",
            &timeout_ms.to_string(),
            ip,
        ]);
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            c.creation_flags(CREATE_NO_WINDOW);
        }
        c
    } else {
        let sec = ((timeout_ms + 999) / 1000).max(1);
        let mut c = Command::new("ping");
        c.args(["-c", &count.to_string(), "-W", &sec.to_string(), ip]);
        c
    };

    let total_wait = Duration::from_millis(timeout_ms * (count as u64) + 1800);
    let output = match tokio::time::timeout(total_wait, cmd.output()).await {
        Ok(Ok(out)) => out,
        Ok(Err(e)) => {
            return ProbeOutcome {
                reachable: false,
                latency_ms: None,
                jitter_ms: None,
                packet_loss_pct: Some(100.0),
                method_used: "icmp".into(),
                error_detail: Some(format!("Error ejecutando ping: {}", e)),
                failed_ports: vec![],
            };
        }
        Err(_) => {
            return ProbeOutcome {
                reachable: false,
                latency_ms: None,
                jitter_ms: None,
                packet_loss_pct: Some(100.0),
                method_used: "icmp".into(),
                error_detail: Some("Timeout ICMP".into()),
                failed_ports: vec![],
            };
        }
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let samples = extract_all_ping_latencies(&stdout);
    let received = samples.len();

    if received == 0 {
        return ProbeOutcome {
            reachable: false,
            latency_ms: None,
            jitter_ms: None,
            packet_loss_pct: Some(100.0),
            method_used: "icmp".into(),
            error_detail: Some("Sin respuesta ICMP (100% pérdida)".into()),
            failed_ports: vec![],
        };
    }

    let avg = (samples.iter().sum::<f64>() / received as f64 * 10.0).round() / 10.0;
    let jitter = if samples.len() >= 2 {
        let mut diff_sum = 0.0;
        for w in samples.windows(2) {
            diff_sum += (w[1] - w[0]).abs();
        }
        Some((diff_sum / (samples.len() - 1) as f64 * 10.0).round() / 10.0)
    } else {
        Some(0.0)
    };
    let loss_pct = (((count as usize).saturating_sub(received) as f64 / count as f64) * 100.0)
        .round()
        .clamp(0.0, 100.0);

    ProbeOutcome {
        reachable: true,
        latency_ms: Some(avg),
        jitter_ms: jitter,
        packet_loss_pct: Some(loss_pct),
        method_used: "icmp".into(),
        error_detail: if loss_pct > 0.0 {
            Some(format!("Pérdida de paquetes ICMP: {:.0}%", loss_pct))
        } else {
            None
        },
        failed_ports: vec![],
    }
}

/// Ping rápido de 1 paquete (usado por el escáner de subred).
pub async fn probe_icmp(ip: &str, timeout_ms: u64) -> ProbeOutcome {
    probe_icmp_burst(ip, 1, timeout_ms).await
}

fn extract_all_ping_latencies(stdout: &str) -> Vec<f64> {
    let mut out = Vec::new();
    for line in stdout.lines() {
        let lower = line.to_lowercase();
        if !lower.contains("ttl=") {
            continue;
        }
        for needle in ["tiempo=", "tiempo<", "time=", "time<"] {
            if let Some(idx) = lower.find(needle) {
                let rest = &lower[idx + needle.len()..];
                let num_str: String = rest
                    .chars()
                    .take_while(|c| c.is_ascii_digit() || *c == '.')
                    .collect();
                if let Ok(val) = num_str.parse::<f64>() {
                    let ms = if needle.ends_with('<') && val <= 1.0 {
                        0.5
                    } else {
                        (val * 10.0).round() / 10.0
                    };
                    out.push(ms);
                    break;
                }
            }
        }
    }
    out
}

pub async fn probe_tcp_single(ip: &str, port: u16, timeout_ms: u64) -> (bool, Option<f64>) {
    let addr_str = format!("{}:{}", ip, port);
    let Ok(addr) = addr_str.parse::<SocketAddr>() else {
        return (false, None);
    };
    let start = Instant::now();
    if let Ok(Ok(_)) =
        tokio::time::timeout(Duration::from_millis(timeout_ms), TcpStream::connect(addr)).await
    {
        let ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
        (true, Some(ms))
    } else {
        (false, None)
    }
}

pub async fn probe_tcp_ports(ip: &str, ports: &[u16], timeout_ms: u64) -> ProbeOutcome {
    if ports.is_empty() {
        return ProbeOutcome {
            reachable: false,
            latency_ms: None,
            jitter_ms: None,
            packet_loss_pct: None,
            method_used: "tcp".into(),
            error_detail: Some("Sin puertos TCP configurados".into()),
            failed_ports: vec![],
        };
    }

    let per_port_timeout = (timeout_ms / 2).clamp(400, 1500);
    let mut open_ports = Vec::new();
    let mut failed_ports = Vec::new();
    let mut best_ms: Option<f64> = None;

    for &port in ports {
        let (ok, ms) = probe_tcp_single(ip, port, per_port_timeout).await;
        if ok {
            open_ports.push(port);
            if best_ms.is_none() {
                best_ms = ms;
            }
        } else {
            failed_ports.push(port);
        }
    }

    if !open_ports.is_empty() {
        ProbeOutcome {
            reachable: true,
            latency_ms: best_ms,
            jitter_ms: Some(0.0),
            packet_loss_pct: Some(0.0),
            method_used: format!("tcp:{}", open_ports[0]),
            error_detail: if !failed_ports.is_empty() {
                Some(format!("Puertos TCP sin respuesta: {:?}", failed_ports))
            } else {
                None
            },
            failed_ports,
        }
    } else {
        ProbeOutcome {
            reachable: false,
            latency_ms: None,
            jitter_ms: None,
            packet_loss_pct: Some(100.0),
            method_used: "tcp".into(),
            error_detail: Some(format!("Puertos TCP sin respuesta: {:?}", failed_ports)),
            failed_ports,
        }
    }
}

/// Sondeo híbrido corregido (Fase 0 + 1A):
/// En `icmp_and_tcp`, ejecuta ICMP burst Y verifica también los puertos TCP configurados,
/// reportando en `failed_ports` los servicios que no responden incluso si el host responde ping.
pub async fn probe_device(
    ip: &str,
    method: &str,
    ports: &[u16],
    ping_count: u8,
    timeout_ms: u64,
) -> ProbeOutcome {
    match method {
        "icmp" => probe_icmp_burst(ip, ping_count, timeout_ms).await,
        "tcp" => probe_tcp_ports(ip, ports, timeout_ms).await,
        _ => {
            let icmp = probe_icmp_burst(ip, ping_count, timeout_ms).await;
            if ports.is_empty() {
                return icmp;
            }
            let tcp = probe_tcp_ports(ip, ports, timeout_ms).await;
            if icmp.reachable {
                return ProbeOutcome {
                    reachable: true,
                    latency_ms: icmp.latency_ms,
                    jitter_ms: icmp.jitter_ms,
                    packet_loss_pct: icmp.packet_loss_pct,
                    method_used: if tcp.reachable {
                        format!("icmp+{}", tcp.method_used)
                    } else {
                        "icmp".into()
                    },
                    error_detail: if !tcp.failed_ports.is_empty() && !tcp.reachable {
                        Some(format!(
                            "Responde ping pero ningún puerto TCP configurado responde ({:?})",
                            tcp.failed_ports
                        ))
                    } else {
                        icmp.error_detail
                    },
                    failed_ports: if !tcp.reachable {
                        tcp.failed_ports
                    } else {
                        vec![]
                    },
                };
            }
            if tcp.reachable {
                return tcp;
            }
            ProbeOutcome {
                reachable: false,
                latency_ms: None,
                jitter_ms: None,
                packet_loss_pct: Some(100.0),
                method_used: "icmp+tcp".into(),
                error_detail: Some("Sin respuesta por ICMP ni puertos TCP".into()),
                failed_ports: tcp.failed_ports,
            }
        }
    }
}

/// Ejecuta una sonda específica de servicio (`tcp`, `http`, `https`, `tls`, `dns`).
pub async fn probe_service(
    device_ip: &str,
    service_type: &str,
    target: &str,
    expected_status: Option<i64>,
    expected_keyword: Option<&str>,
    ssl_warn_days: i64,
    timeout_ms: u64,
) -> ServiceProbeOutcome {
    match service_type {
        "tcp" => {
            let port: u16 = target.trim().parse().unwrap_or(80);
            let (ok, ms) = probe_tcp_single(device_ip, port, timeout_ms).await;
            ServiceProbeOutcome {
                status: if ok { "online" } else { "offline" }.into(),
                latency_ms: ms,
                error_detail: if ok {
                    None
                } else {
                    Some(format!("Puerto TCP {} cerrado o sin respuesta", port))
                },
                ssl_days_remaining: None,
                ssl_expires_at: None,
                ssl_subject: None,
            }
        }
        "http" | "https" => {
            let url = if target.starts_with("http://") || target.starts_with("https://") {
                target.to_string()
            } else {
                format!("{}://{}{}", service_type, device_ip, if target.starts_with('/') { target.to_string() } else { format!(":{}", target) })
            };
            if let Err(msg) = crate::ssrf::validate_http_probe_url(&url) {
                return ServiceProbeOutcome {
                    status: "offline".into(),
                    latency_ms: None,
                    error_detail: Some(format!("URL de servicio bloqueada: {msg}")),
                    ssl_days_remaining: None,
                    ssl_expires_at: None,
                    ssl_subject: None,
                };
            }
            // Equipos de red suelen usar certs autofirmados; la URL ya pasó validación SSRF.
            let client = match reqwest::Client::builder()
                .timeout(Duration::from_millis(timeout_ms.max(2500)))
                .danger_accept_invalid_certs(true)
                .build()
            {
                Ok(c) => c,
                Err(e) => {
                    return ServiceProbeOutcome {
                        status: "offline".into(),
                        latency_ms: None,
                        error_detail: Some(e.to_string()),
                        ssl_days_remaining: None,
                        ssl_expires_at: None,
                        ssl_subject: None,
                    };
                }
            };

            let start = Instant::now();
            let resp = match client.get(&url).send().await {
                Ok(r) => r,
                Err(e) => {
                    return ServiceProbeOutcome {
                        status: "offline".into(),
                        latency_ms: None,
                        error_detail: Some(format!("Error HTTP: {}", e)),
                        ssl_days_remaining: None,
                        ssl_expires_at: None,
                        ssl_subject: None,
                    };
                }
            };
            let ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
            let code = resp.status().as_u16() as i64;
            let body_text = resp.text().await.unwrap_or_default();

            let mut status = "online".to_string();
            let mut err: Option<String> = None;

            if let Some(exp) = expected_status {
                if code != exp {
                    status = "offline".into();
                    err = Some(format!("HTTP {} (esperado {})", code, exp));
                }
            } else if code >= 500 {
                status = "offline".into();
                err = Some(format!("Error de servidor HTTP {}", code));
            } else if code >= 400 {
                status = "degraded".into();
                err = Some(format!("Respuesta HTTP {}", code));
            }

            if status == "online" {
                if let Some(kw) = expected_keyword.filter(|s| !s.is_empty()) {
                    if !body_text.contains(kw) {
                        status = "degraded".into();
                        err = Some(format!("Texto esperado '{}' no encontrado en respuesta", kw));
                    }
                }
            }

            // Si es HTTPS, inspeccionar también el certificado TLS
            let mut ssl_days = None;
            let mut ssl_exp = None;
            let mut ssl_subj = None;
            if url.starts_with("https://") {
                if let Some((host, port)) = parse_host_port_from_url(&url, device_ip, 443) {
                    if let Ok(info) = inspect_tls_certificate(&host, port, timeout_ms.max(2500)).await {
                        ssl_days = Some(info.days_remaining);
                        ssl_exp = Some(info.expires_at);
                        ssl_subj = Some(info.subject);
                        if info.days_remaining <= 0 {
                            status = "offline".into();
                            err = Some("Certificado SSL/TLS VENCIDO".into());
                        } else if info.days_remaining <= ssl_warn_days && status == "online" {
                            status = "degraded".into();
                            err = Some(format!(
                                "Certificado SSL vence en {} días",
                                info.days_remaining
                            ));
                        }
                    }
                }
            }

            ServiceProbeOutcome {
                status,
                latency_ms: Some(ms),
                error_detail: err,
                ssl_days_remaining: ssl_days,
                ssl_expires_at: ssl_exp,
                ssl_subject: ssl_subj,
            }
        }
        "tls" => {
            let (host, port) = if let Some((h, p)) = target.split_once(':') {
                (h.to_string(), p.parse::<u16>().unwrap_or(443))
            } else if let Ok(p) = target.parse::<u16>() {
                (device_ip.to_string(), p)
            } else {
                (target.to_string(), 443)
            };
            let start = Instant::now();
            match inspect_tls_certificate(&host, port, timeout_ms.max(2500)).await {
                Ok(info) => {
                    let ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
                    let (st, err) = if info.days_remaining <= 0 {
                        ("offline", Some("Certificado TLS vencido".to_string()))
                    } else if info.days_remaining <= ssl_warn_days {
                        (
                            "degraded",
                            Some(format!("Certificado TLS vence en {} días", info.days_remaining)),
                        )
                    } else {
                        ("online", None)
                    };
                    ServiceProbeOutcome {
                        status: st.into(),
                        latency_ms: Some(ms),
                        error_detail: err,
                        ssl_days_remaining: Some(info.days_remaining),
                        ssl_expires_at: Some(info.expires_at),
                        ssl_subject: Some(info.subject),
                    }
                }
                Err(e) => ServiceProbeOutcome {
                    status: "offline".into(),
                    latency_ms: None,
                    error_detail: Some(format!("Error TLS: {}", e)),
                    ssl_days_remaining: None,
                    ssl_expires_at: None,
                    ssl_subject: None,
                },
            }
        }
        "dns" => probe_dns_query(device_ip, target, expected_keyword, timeout_ms).await,
        "rtsp" => probe_rtsp(device_ip, target, timeout_ms).await,
        _ => ServiceProbeOutcome {
            status: "offline".into(),
            latency_ms: None,
            error_detail: Some("Tipo de servicio no soportado".into()),
            ssl_days_remaining: None,
            ssl_expires_at: None,
            ssl_subject: None,
        },
    }
}

/// Sonda RTSP: abre TCP, manda OPTIONS y espera respuesta RTSP/1.x.
async fn probe_rtsp(device_ip: &str, target: &str, timeout_ms: u64) -> ServiceProbeOutcome {
    let (host, port, path) = parse_rtsp_target(device_ip, target);
    let start = Instant::now();
    let addr = format!("{host}:{port}");
    let connect = tokio::time::timeout(
        Duration::from_millis(timeout_ms.max(1500)),
        tokio::net::TcpStream::connect(&addr),
    )
    .await;
    let Ok(Ok(mut stream)) = connect else {
        return ServiceProbeOutcome {
            status: "offline".into(),
            latency_ms: None,
            error_detail: Some(format!("RTSP {addr} sin respuesta TCP")),
            ssl_days_remaining: None,
            ssl_expires_at: None,
            ssl_subject: None,
        };
    };
    let uri = format!("rtsp://{host}:{port}{path}");
    let req = format!(
        "OPTIONS {uri} RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: MON-RED/2.0\r\n\r\n"
    );
    if tokio::time::timeout(
        Duration::from_millis(timeout_ms.max(1500)),
        stream.write_all(req.as_bytes()),
    )
    .await
    .ok()
    .and_then(|r| r.ok())
    .is_none()
    {
        return ServiceProbeOutcome {
            status: "offline".into(),
            latency_ms: None,
            error_detail: Some("No se pudo enviar OPTIONS RTSP".into()),
            ssl_days_remaining: None,
            ssl_expires_at: None,
            ssl_subject: None,
        };
    }
    let mut buf = [0u8; 512];
    let read = tokio::time::timeout(
        Duration::from_millis(timeout_ms.max(1500)),
        stream.read(&mut buf),
    )
    .await;
    let ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
    match read {
        Ok(Ok(n)) if n > 0 => {
            let text = String::from_utf8_lossy(&buf[..n]);
            if text.starts_with("RTSP/1.") {
                let ok = text.contains(" 200 ") || text.contains("200 OK");
                ServiceProbeOutcome {
                    status: if ok { "online" } else { "degraded" }.into(),
                    latency_ms: Some(ms),
                    error_detail: if ok {
                        None
                    } else {
                        Some(format!("RTSP respondió: {}", text.lines().next().unwrap_or("")))
                    },
                    ssl_days_remaining: None,
                    ssl_expires_at: None,
                    ssl_subject: None,
                }
            } else {
                ServiceProbeOutcome {
                    status: "degraded".into(),
                    latency_ms: Some(ms),
                    error_detail: Some("El puerto abre pero no habla RTSP".into()),
                    ssl_days_remaining: None,
                    ssl_expires_at: None,
                    ssl_subject: None,
                }
            }
        }
        _ => ServiceProbeOutcome {
            status: "offline".into(),
            latency_ms: Some(ms),
            error_detail: Some("RTSP sin respuesta al OPTIONS".into()),
            ssl_days_remaining: None,
            ssl_expires_at: None,
            ssl_subject: None,
        },
    }
}

fn parse_rtsp_target(device_ip: &str, target: &str) -> (String, u16, String) {
    let t = target.trim();
    if let Some(rest) = t.strip_prefix("rtsp://") {
        let (authority, path) = rest
            .split_once('/')
            .map(|(a, p)| (a, format!("/{p}")))
            .unwrap_or((rest, "/".into()));
        if let Some((h, p)) = authority.rsplit_once(':') {
            return (
                if h.is_empty() { device_ip.to_string() } else { h.to_string() },
                p.parse().unwrap_or(554),
                path,
            );
        }
        return (authority.to_string(), 554, path);
    }
    if let Ok(port) = t.parse::<u16>() {
        return (device_ip.to_string(), port, "/".into());
    }
    if t.starts_with('/') {
        return (device_ip.to_string(), 554, t.to_string());
    }
    (device_ip.to_string(), 554, "/".into())
}

fn parse_host_port_from_url(url: &str, fallback_ip: &str, default_port: u16) -> Option<(String, u16)> {
    let stripped = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let authority = stripped.split('/').next()?;
    if let Some((h, p)) = authority.rsplit_once(':') {
        Some((h.to_string(), p.parse().unwrap_or(default_port)))
    } else if authority.is_empty() {
        Some((fallback_ip.to_string(), default_port))
    } else {
        Some((authority.to_string(), default_port))
    }
}

#[derive(Debug)]
struct TlsCertInfo {
    days_remaining: i64,
    expires_at: String,
    subject: String,
}

#[derive(Debug)]
struct CapturingCertVerifier {
    captured_der: Arc<Mutex<Option<Vec<u8>>>>,
}

impl ServerCertVerifier for CapturingCertVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
        if let Ok(mut guard) = self.captured_der.lock() {
            *guard = Some(end_entity.as_ref().to_vec());
        }
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::RSA_PKCS1_SHA384,
            SignatureScheme::RSA_PKCS1_SHA512,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::ECDSA_NISTP384_SHA384,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::RSA_PSS_SHA384,
            SignatureScheme::RSA_PSS_SHA512,
            SignatureScheme::ED25519,
        ]
    }
}

async fn inspect_tls_certificate(host: &str, port: u16, timeout_ms: u64) -> anyhow::Result<TlsCertInfo> {
    let captured = Arc::new(Mutex::new(None));
    let verifier = Arc::new(CapturingCertVerifier {
        captured_der: captured.clone(),
    });
    let cfg = ClientConfig::builder()
        .dangerous()
        .with_custom_certificate_verifier(verifier)
        .with_no_client_auth();
    let connector = TlsConnector::from(Arc::new(cfg));

    let stream = tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        TcpStream::connect((host, port)),
    )
    .await??;

    let server_name = ServerName::try_from(host.to_string())
        .unwrap_or_else(|_| ServerName::try_from("localhost".to_string()).unwrap());

    let _tls = tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        connector.connect(server_name, stream),
    )
    .await??;

    let der = captured
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .ok_or_else(|| anyhow::anyhow!("Servidor no presentó certificado TLS"))?;

    let (_, cert) = X509Certificate::from_der(&der)
        .map_err(|e| anyhow::anyhow!("Error parseando X.509: {}", e))?;

    let not_after_ts = cert.validity().not_after.timestamp();
    let exp_dt = DateTime::<Utc>::from_timestamp(not_after_ts, 0).unwrap_or_else(Utc::now);
    let days_remaining = (exp_dt - Utc::now()).num_days();
    let subject = cert.subject().to_string();

    Ok(TlsCertInfo {
        days_remaining,
        expires_at: exp_dt.to_rfc3339(),
        subject,
    })
}

/// Consulta DNS A directa por UDP al servidor IP especificado (puerto 53).
async fn probe_dns_query(
    dns_server_ip: &str,
    domain: &str,
    expected_ip: Option<&str>,
    timeout_ms: u64,
) -> ServiceProbeOutcome {
    let mut pkt = Vec::with_capacity(64);
    let tx_id: u16 = rand::random();
    pkt.extend_from_slice(&tx_id.to_be_bytes());
    pkt.extend_from_slice(&[0x01, 0x00]); // standard recursive query
    pkt.extend_from_slice(&[0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]); // 1 question

    for label in domain.trim().trim_end_matches('.').split('.') {
        if label.is_empty() || label.len() > 63 {
            continue;
        }
        pkt.push(label.len() as u8);
        pkt.extend_from_slice(label.as_bytes());
    }
    pkt.push(0x00);
    pkt.extend_from_slice(&[0x00, 0x01, 0x00, 0x01]); // QTYPE=A, QCLASS=IN

    let socket = match UdpSocket::bind("0.0.0.0:0").await {
        Ok(s) => s,
        Err(e) => {
            return ServiceProbeOutcome {
                status: "offline".into(),
                latency_ms: None,
                error_detail: Some(e.to_string()),
                ssl_days_remaining: None,
                ssl_expires_at: None,
                ssl_subject: None,
            };
        }
    };

    let target_addr = format!("{}:53", dns_server_ip);
    let start = Instant::now();
    if let Err(e) = socket.send_to(&pkt, &target_addr).await {
        return ServiceProbeOutcome {
            status: "offline".into(),
            latency_ms: None,
            error_detail: Some(format!("Error enviando DNS: {}", e)),
            ssl_days_remaining: None,
            ssl_expires_at: None,
            ssl_subject: None,
        };
    }

    let mut buf = [0u8; 512];
    match tokio::time::timeout(Duration::from_millis(timeout_ms), socket.recv_from(&mut buf)).await {
        Ok(Ok((n, _))) if n >= 12 => {
            let ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
            let rcode = buf[3] & 0x0F;
            let ancount = u16::from_be_bytes([buf[6], buf[7]]);
            if rcode != 0 || ancount == 0 {
                return ServiceProbeOutcome {
                    status: "offline".into(),
                    latency_ms: Some(ms),
                    error_detail: Some(format!(
                        "DNS falló para '{}' (rcode={}, respuestas={})",
                        domain, rcode, ancount
                    )),
                    ssl_days_remaining: None,
                    ssl_expires_at: None,
                    ssl_subject: None,
                };
            }

            if let Some(exp) = expected_ip.filter(|s| !s.is_empty()) {
                let ips = extract_dns_a_ips(&buf[..n]);
                if !ips.iter().any(|ip| ip == exp) {
                    return ServiceProbeOutcome {
                        status: "degraded".into(),
                        latency_ms: Some(ms),
                        error_detail: Some(format!(
                            "DNS resolvió {:?} (esperado {})",
                            ips, exp
                        )),
                        ssl_days_remaining: None,
                        ssl_expires_at: None,
                        ssl_subject: None,
                    };
                }
            }

            ServiceProbeOutcome {
                status: "online".into(),
                latency_ms: Some(ms),
                error_detail: None,
                ssl_days_remaining: None,
                ssl_expires_at: None,
                ssl_subject: None,
            }
        }
        _ => ServiceProbeOutcome {
            status: "offline".into(),
            latency_ms: None,
            error_detail: Some(format!("Timeout DNS consultando {} a {}", domain, dns_server_ip)),
            ssl_days_remaining: None,
            ssl_expires_at: None,
            ssl_subject: None,
        },
    }
}

fn extract_dns_a_ips(pkt: &[u8]) -> Vec<String> {
    let mut ips = Vec::new();
    if pkt.len() < 12 {
        return ips;
    }
    // Saltar cabecera (12) y sección Question
    let mut pos = 12;
    while pos < pkt.len() && pkt[pos] != 0 {
        pos += 1 + pkt[pos] as usize;
    }
    pos += 5; // null byte + QTYPE(2) + QCLASS(2)

    while pos + 12 <= pkt.len() {
        // Saltar NAME (puntero comprimido 0xC0xx o etiquetas)
        if (pkt[pos] & 0xC0) == 0xC0 {
            pos += 2;
        } else {
            while pos < pkt.len() && pkt[pos] != 0 {
                pos += 1 + pkt[pos] as usize;
            }
            pos += 1;
        }
        if pos + 10 > pkt.len() {
            break;
        }
        let rtype = u16::from_be_bytes([pkt[pos], pkt[pos + 1]]);
        let rdlen = u16::from_be_bytes([pkt[pos + 8], pkt[pos + 9]]) as usize;
        pos += 10;
        if pos + rdlen > pkt.len() {
            break;
        }
        if rtype == 1 && rdlen == 4 {
            let ip = Ipv4Addr::new(pkt[pos], pkt[pos + 1], pkt[pos + 2], pkt[pos + 3]);
            ips.push(ip.to_string());
        }
        pos += rdlen;
    }
    ips
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_spanish_and_english_ping_burst() {
        let es = "Respuesta desde 192.168.1.1: bytes=32 tiempo=4ms TTL=64\nRespuesta desde 192.168.1.1: bytes=32 tiempo<1m TTL=64\nRespuesta desde 192.168.1.1: bytes=32 tiempo=6ms TTL=64";
        let res = extract_all_ping_latencies(es);
        assert_eq!(res, vec![4.0, 0.5, 6.0]);

        let en = "64 bytes from 10.0.0.1: icmp_seq=1 ttl=64 time=1.24 ms";
        assert_eq!(extract_all_ping_latencies(en), vec![1.2]);
    }
}
