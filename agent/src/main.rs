use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use sysinfo::{Disks, System};
use tokio::process::Command;

#[derive(Debug, Serialize)]
struct DiskSample {
    mount: String,
    total_gb: f64,
    used_gb: f64,
    used_pct: f64,
}

#[derive(Debug, Serialize)]
struct ServiceSample {
    name: String,
    running: bool,
}

#[derive(Debug, Serialize)]
struct TelemetryPayload {
    agent_version: String,
    os_info: String,
    hostname: String,
    uptime_sec: u64,
    cpu_pct: f64,
    mem_pct: f64,
    mem_total_mb: u64,
    mem_used_mb: u64,
    disks: Vec<DiskSample>,
    services: Vec<ServiceSample>,
}

#[derive(Debug, Deserialize)]
struct TelemetryResponse {
    #[serde(default)]
    interval_sec: Option<u64>,
    #[serde(default)]
    jobs: Vec<AgentJob>,
}

#[derive(Debug, Deserialize)]
struct AgentJob {
    id: String,
    command_key: String,
    args_json: String,
}

struct AgentConfig {
    server_url: String,
    token: String,
    interval_sec: u64,
    watched_services: Vec<String>,
}

fn parse_args() -> Result<AgentConfig, String> {
    let mut server_url = std::env::var("MON_RED_SERVER").unwrap_or_default();
    let mut token = std::env::var("MON_RED_TOKEN").unwrap_or_default();
    let mut interval_sec: u64 = std::env::var("MON_RED_INTERVAL")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(30);
    let mut services_raw = std::env::var("MON_RED_SERVICES").unwrap_or_default();

    let args: Vec<String> = std::env::args().collect();
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--server" if i + 1 < args.len() => {
                server_url = args[i + 1].clone();
                i += 2;
            }
            "--token" if i + 1 < args.len() => {
                token = args[i + 1].clone();
                i += 2;
            }
            "--interval" if i + 1 < args.len() => {
                interval_sec = args[i + 1].parse().unwrap_or(30);
                i += 2;
            }
            "--services" if i + 1 < args.len() => {
                services_raw = args[i + 1].clone();
                i += 2;
            }
            _ => i += 1,
        }
    }

    if server_url.trim().is_empty() || token.trim().is_empty() {
        return Err(
            "Uso: mon-red-agent --server http://<IP>:8440 --token <TOKEN> [--interval 30] [--services MSSQLSERVER,Spooler]".into(),
        );
    }

    let watched_services = services_raw
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    Ok(AgentConfig {
        server_url: server_url.trim_end_matches('/').to_string(),
        token: token.trim().to_string(),
        interval_sec: interval_sec.clamp(10, 600),
        watched_services,
    })
}

fn apply_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

async fn check_os_service(name: &str) -> bool {
    if cfg!(target_os = "windows") {
        let mut cmd = Command::new("sc");
        cmd.args(["query", name]);
        apply_no_window(&mut cmd);
        if let Ok(out) = cmd.output().await {
            let txt = String::from_utf8_lossy(&out.stdout).to_uppercase();
            return txt.contains("RUNNING");
        }
        false
    } else {
        let mut cmd = Command::new("systemctl");
        cmd.args(["is-active", "--quiet", name]);
        cmd.status().await.map(|s| s.success()).unwrap_or(false)
    }
}

fn sanitize_service_name(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() || s.len() > 64 {
        return None;
    }
    if s.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
    {
        Some(s.to_string())
    } else {
        None
    }
}

async fn run_allowlisted(command_key: &str, args_json: &str) -> (i32, String) {
    let args: Value = serde_json::from_str(args_json).unwrap_or(Value::Object(Default::default()));
    match command_key {
        "system_info" => {
            let info = format!(
                "hostname={}\nos={}\nuptime_sec={}\n",
                System::host_name().unwrap_or_else(|| "unknown".into()),
                format!(
                    "{} {}",
                    System::name().unwrap_or_else(|| "OS".into()),
                    System::os_version().unwrap_or_default()
                )
                .trim(),
                System::uptime()
            );
            (0, info)
        }
        "flush_dns" => {
            if cfg!(target_os = "windows") {
                let mut cmd = Command::new("ipconfig");
                cmd.arg("/flushdns");
                apply_no_window(&mut cmd);
                match cmd.output().await {
                    Ok(out) => (
                        out.status.code().unwrap_or(1),
                        String::from_utf8_lossy(&out.stdout).to_string()
                            + &String::from_utf8_lossy(&out.stderr),
                    ),
                    Err(e) => (1, e.to_string()),
                }
            } else {
                let mut cmd = Command::new("resolvectl");
                cmd.args(["flush-caches"]);
                match cmd.output().await {
                    Ok(out) => (
                        out.status.code().unwrap_or(1),
                        String::from_utf8_lossy(&out.stdout).to_string()
                            + &String::from_utf8_lossy(&out.stderr),
                    ),
                    Err(e) => (1, e.to_string()),
                }
            }
        }
        "service_restart" => {
            let Some(name) = args
                .get("name")
                .and_then(|v| v.as_str())
                .and_then(sanitize_service_name)
            else {
                return (1, "args.name inválido".into());
            };
            if cfg!(target_os = "windows") {
                let mut stop = Command::new("sc");
                stop.args(["stop", &name]);
                apply_no_window(&mut stop);
                let _ = stop.output().await;
                tokio::time::sleep(Duration::from_millis(800)).await;
                let mut start = Command::new("sc");
                start.args(["start", &name]);
                apply_no_window(&mut start);
                match start.output().await {
                    Ok(out) => (
                        out.status.code().unwrap_or(1),
                        String::from_utf8_lossy(&out.stdout).to_string()
                            + &String::from_utf8_lossy(&out.stderr),
                    ),
                    Err(e) => (1, e.to_string()),
                }
            } else {
                let mut cmd = Command::new("systemctl");
                cmd.args(["restart", &name]);
                match cmd.output().await {
                    Ok(out) => (
                        out.status.code().unwrap_or(1),
                        String::from_utf8_lossy(&out.stdout).to_string()
                            + &String::from_utf8_lossy(&out.stderr),
                    ),
                    Err(e) => (1, e.to_string()),
                }
            }
        }
        other => (1, format!("Comando no soportado en agente: {other}")),
    }
}

async fn complete_job(client: &reqwest::Client, cfg: &AgentConfig, job_id: &str, exit_code: i32, stdout: &str) {
    let url = format!("{}/api/agent/jobs/{}/complete", cfg.server_url, job_id);
    let body = serde_json::json!({
        "exit_code": exit_code,
        "stdout": stdout.chars().take(4000).collect::<String>(),
    });
    match client
        .post(&url)
        .bearer_auth(&cfg.token)
        .json(&body)
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {}
        Ok(resp) => eprintln!("[MON-RED Agent] complete HTTP {}", resp.status()),
        Err(e) => eprintln!("[MON-RED Agent] complete error: {e}"),
    }
}

#[tokio::main]
async fn main() {
    let cfg = match parse_args() {
        Ok(c) => c,
        Err(msg) => {
            eprintln!("{}", msg);
            std::process::exit(1);
        }
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .danger_accept_invalid_certs(true)
        .build()
        .expect("HTTP client");

    let endpoint = format!("{}/api/agent/telemetry", cfg.server_url);
    println!(
        "MON-RED Agent v{} iniciado -> {} (cada {}s, servicios: {:?})",
        env!("CARGO_PKG_VERSION"),
        endpoint,
        cfg.interval_sec,
        cfg.watched_services
    );

    let mut sys = System::new_all();
    let mut disks = Disks::new_with_refreshed_list();
    let mut current_interval_sec = cfg.interval_sec;
    let mut interval = tokio::time::interval(Duration::from_secs(current_interval_sec));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

    loop {
        interval.tick().await;

        sys.refresh_cpu_usage();
        tokio::time::sleep(Duration::from_millis(250)).await;
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        disks.refresh(true);

        let cpu_pct = (sys.global_cpu_usage() as f64 * 10.0).round() / 10.0;
        let mem_total_mb = sys.total_memory() / (1024 * 1024);
        let mem_used_mb = sys.used_memory() / (1024 * 1024);
        let mem_pct = if mem_total_mb > 0 {
            ((mem_used_mb as f64 / mem_total_mb as f64) * 100.0 * 10.0).round() / 10.0
        } else {
            0.0
        };

        let disk_samples: Vec<DiskSample> = disks
            .list()
            .iter()
            .filter(|d| d.total_space() > 0)
            .map(|d| {
                let total_gb = (d.total_space() as f64 / 1_073_741_824.0 * 10.0).round() / 10.0;
                let avail_gb = d.available_space() as f64 / 1_073_741_824.0;
                let used_gb = ((total_gb - avail_gb).max(0.0) * 10.0).round() / 10.0;
                let used_pct = if total_gb > 0.0 {
                    ((used_gb / total_gb) * 100.0 * 10.0).round() / 10.0
                } else {
                    0.0
                };
                DiskSample {
                    mount: d.mount_point().to_string_lossy().to_string(),
                    total_gb,
                    used_gb,
                    used_pct,
                }
            })
            .collect();

        let mut service_samples = Vec::with_capacity(cfg.watched_services.len());
        for svc in &cfg.watched_services {
            service_samples.push(ServiceSample {
                name: svc.clone(),
                running: check_os_service(svc).await,
            });
        }

        let os_info = format!(
            "{} {}",
            System::name().unwrap_or_else(|| "OS".into()),
            System::os_version().unwrap_or_default()
        )
        .trim()
        .to_string();

        let payload = TelemetryPayload {
            agent_version: env!("CARGO_PKG_VERSION").to_string(),
            os_info,
            hostname: System::host_name().unwrap_or_else(|| "unknown".into()),
            uptime_sec: System::uptime(),
            cpu_pct,
            mem_pct,
            mem_total_mb,
            mem_used_mb,
            disks: disk_samples,
            services: service_samples,
        };

        match client
            .post(&endpoint)
            .bearer_auth(&cfg.token)
            .json(&payload)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(body) = resp.json::<TelemetryResponse>().await {
                    if let Some(next) = body.interval_sec {
                        let next = next.clamp(10, 600);
                        if next != current_interval_sec {
                            println!(
                                "[MON-RED Agent] Intervalo actualizado: {}s → {}s (servidor)",
                                current_interval_sec, next
                            );
                            current_interval_sec = next;
                            interval =
                                tokio::time::interval(Duration::from_secs(current_interval_sec));
                            interval.set_missed_tick_behavior(
                                tokio::time::MissedTickBehavior::Delay,
                            );
                            // Evita un tick inmediato al recrear el intervalo.
                            interval.tick().await;
                        }
                    }
                    for job in body.jobs {
                        println!(
                            "[MON-RED Agent] Ejecutando trabajo {} ({})",
                            job.id, job.command_key
                        );
                        let (code, out) = run_allowlisted(&job.command_key, &job.args_json).await;
                        complete_job(&client, &cfg, &job.id, code, &out).await;
                    }
                }
            }
            Ok(resp) => eprintln!("[MON-RED Agent] Error HTTP {}", resp.status()),
            Err(e) => eprintln!("[MON-RED Agent] Error enviando telemetría: {}", e),
        }
    }
}
