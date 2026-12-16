//! Emisor de licencias MON-RED (solo vendor).
//!
//! Uso:
//!   cargo run --bin issue-license -- --gen-keys
//!   cargo run --bin issue-license -- --customer acme-01 --org "ACME C.A." --days 365 --edition standard --out license.lic

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::{Duration, Utc};
use ed25519_dalek::{Signer, SigningKey};
use rand::rngs::OsRng;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

const ALL_FEATURES: &[&str] = &[
    "network_core",
    "noc",
    "scanner",
    "syslog",
    "tickets",
    "audit",
    "remote",
    "knowledge",
];

#[derive(Serialize, Deserialize)]
struct LicensePayload {
    key_id: String,
    license_id: String,
    customer_id: String,
    org_name: String,
    edition: String,
    issued_at: String,
    expires_at: String,
    max_users: i64,
    features: Vec<String>,
    hw_fingerprint: Option<String>,
}

#[derive(Serialize)]
struct LicenseFile {
    payload: LicensePayload,
    signature: String,
}

fn keys_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("license-keys")
}

fn edition_features(edition: &str) -> Vec<String> {
    match edition {
        "lite" => vec![
            "network_core".into(),
            "noc".into(),
            "audit".into(),
        ],
        "tickets" => vec![
            "network_core".into(),
            "tickets".into(),
            "knowledge".into(),
            "audit".into(),
        ],
        _ => ALL_FEATURES.iter().map(|s| (*s).to_string()).collect(),
    }
}

fn gen_keys() -> anyhow::Result<()> {
    let dir = keys_dir();
    std::fs::create_dir_all(&dir)?;
    let sk = SigningKey::generate(&mut OsRng);
    let pk = sk.verifying_key();
    let key_id = "2026-01";
    let sk_path = dir.join(format!("{key_id}.sk"));
    let pk_path = dir.join(format!("{key_id}.pub"));
    std::fs::write(&sk_path, hex::encode(sk.to_bytes()))?;
    std::fs::write(&pk_path, hex::encode(pk.to_bytes()))?;
    println!("Claves generadas:");
    println!("  privada: {}  (NO subir a git)", sk_path.display());
    println!("  pública: {}  (se embebe en el binario)", pk_path.display());
    Ok(())
}

fn issue(args: &[String]) -> anyhow::Result<()> {
    let mut customer = "customer".to_string();
    let mut org = "Organización".to_string();
    let mut days: i64 = 365;
    let mut edition = "standard".to_string();
    let mut max_users: i64 = 25;
    let mut out = PathBuf::from("license.lic");
    let mut key_id = "2026-01".to_string();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--customer" => {
                i += 1;
                customer = args.get(i).cloned().unwrap_or(customer);
            }
            "--org" => {
                i += 1;
                org = args.get(i).cloned().unwrap_or(org);
            }
            "--days" => {
                i += 1;
                days = args
                    .get(i)
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(days);
            }
            "--edition" => {
                i += 1;
                edition = args.get(i).cloned().unwrap_or(edition);
            }
            "--max-users" => {
                i += 1;
                max_users = args
                    .get(i)
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(max_users);
            }
            "--out" => {
                i += 1;
                out = PathBuf::from(args.get(i).cloned().unwrap_or_else(|| "license.lic".into()));
            }
            "--key-id" => {
                i += 1;
                key_id = args.get(i).cloned().unwrap_or(key_id);
            }
            other => anyhow::bail!("Argumento desconocido: {other}"),
        }
        i += 1;
    }

    let sk_hex = std::fs::read_to_string(keys_dir().join(format!("{key_id}.sk")))
        .map_err(|_| anyhow::anyhow!("Falta {}.sk — ejecuta --gen-keys primero", key_id))?;
    let sk_bytes = hex::decode(sk_hex.trim())?;
    let sk_arr: [u8; 32] = sk_bytes
        .as_slice()
        .try_into()
        .map_err(|_| anyhow::anyhow!("Clave privada debe ser 32 bytes"))?;
    let sk = SigningKey::from_bytes(&sk_arr);

    let now = Utc::now();
    let payload = LicensePayload {
        key_id: key_id.clone(),
        license_id: uuid::Uuid::new_v4().to_string(),
        customer_id: customer,
        org_name: org,
        edition: edition.clone(),
        issued_at: now.to_rfc3339(),
        expires_at: (now + Duration::days(days)).to_rfc3339(),
        max_users,
        features: edition_features(&edition),
        hw_fingerprint: None,
    };
    let msg = serde_json::to_vec(&payload)?;
    let sig = sk.sign(&msg);
    let file = LicenseFile {
        payload,
        signature: B64.encode(sig.to_bytes()),
    };
    std::fs::write(&out, serde_json::to_string_pretty(&file)?)?;
    println!("Licencia emitida: {}", out.display());
    Ok(())
}

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() || args.iter().any(|a| a == "--help" || a == "-h") {
        eprintln!(
            "issue-license --gen-keys\nissue-license --customer ID --org NOMBRE [--days N] [--edition standard|lite|tickets|full] [--max-users N] [--out license.lic]"
        );
        return Ok(());
    }
    if args.iter().any(|a| a == "--gen-keys") {
        return gen_keys();
    }
    issue(&args)
}
