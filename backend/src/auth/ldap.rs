//! Bind LDAP simple (sin dependencia ldap3): suficiente para validar usuario/clave corporativa.

use crate::config::LdapConfig;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, Error as RustlsError, SignatureScheme};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;

#[derive(Debug)]
struct NoVerify;

impl ServerCertVerifier for NoVerify {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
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
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::ED25519,
            SignatureScheme::RSA_PSS_SHA256,
        ]
    }
}

fn encode_len(len: usize, out: &mut Vec<u8>) {
    if len < 0x80 {
        out.push(len as u8);
    } else if len <= 0xFF {
        out.push(0x81);
        out.push(len as u8);
    } else {
        out.push(0x82);
        out.push((len >> 8) as u8);
        out.push((len & 0xFF) as u8);
    }
}

fn wrap(tag: u8, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 4);
    out.push(tag);
    encode_len(payload.len(), &mut out);
    out.extend_from_slice(payload);
    out
}

fn build_bind(dn: &str, password: &str) -> Vec<u8> {
    let mut bind = Vec::new();
    bind.extend_from_slice(&wrap(0x02, &[0x03])); // version 3
    bind.extend_from_slice(&wrap(0x04, dn.as_bytes()));
    // simple auth [0] IMPLICIT OCTET STRING
    bind.extend_from_slice(&wrap(0x80, password.as_bytes()));
    let bind_req = wrap(0x60, &bind); // APPLICATION 0
    let mut msg = Vec::new();
    msg.extend_from_slice(&wrap(0x02, &[0x01])); // messageID 1
    msg.extend_from_slice(&bind_req);
    wrap(0x30, &msg)
}

fn parse_bind_ok(buf: &[u8]) -> bool {
    // Busca resultCode INTEGER 0 dentro de la respuesta
    buf.windows(3).any(|w| w[0] == 0x0a && w[1] == 0x01 && w[2] == 0x00)
}

fn render_dn(template: &str, username: &str) -> String {
    if template.contains("{}") {
        template.replace("{}", username)
    } else if template.contains("{username}") {
        template.replace("{username}", username)
    } else {
        format!("{template}{username}")
    }
}

fn parse_url(url: &str) -> anyhow::Result<(bool, String, u16)> {
    let url = url.trim();
    if let Some(rest) = url.strip_prefix("ldaps://") {
        let (host, port) = split_host_port(rest, 636);
        Ok((true, host, port))
    } else if let Some(rest) = url.strip_prefix("ldap://") {
        let (host, port) = split_host_port(rest, 389);
        Ok((false, host, port))
    } else {
        anyhow::bail!("La URL LDAP debe empezar por ldap:// o ldaps://");
    }
}

fn split_host_port(rest: &str, default_port: u16) -> (String, u16) {
    let authority = rest.split('/').next().unwrap_or(rest);
    if let Some((h, p)) = authority.rsplit_once(':') {
        (h.to_string(), p.parse().unwrap_or(default_port))
    } else {
        (authority.to_string(), default_port)
    }
}

pub async fn ldap_simple_bind(cfg: &LdapConfig, username: &str, password: &str) -> anyhow::Result<()> {
    if !cfg.enabled {
        anyhow::bail!("LDAP desactivado");
    }
    if cfg.url.trim().is_empty() || cfg.bind_dn_template.trim().is_empty() {
        anyhow::bail!("LDAP incompleto en mon-red.toml");
    }
    let user = username.trim();
    if user.is_empty() || password.is_empty() {
        anyhow::bail!("Credenciales vacías");
    }
    let dn = render_dn(&cfg.bind_dn_template, user);
    let (tls, host, port) = parse_url(&cfg.url)?;
    let addr = format!("{host}:{port}");
    let tcp = tokio::time::timeout(
        std::time::Duration::from_secs(8),
        TcpStream::connect(&addr),
    )
    .await
    .map_err(|_| anyhow::anyhow!("Timeout conectando a LDAP"))??;

    let pkt = build_bind(&dn, password);
    let mut buf = vec![0u8; 4096];
    let n = if tls {
        let provider = rustls::crypto::ring::default_provider();
        let _ = provider.install_default();
        let config = if cfg.insecure_skip_tls_verify {
            tracing::warn!(
                "LDAP insecure_skip_tls_verify=true: LDAPS sin validar certificado (solo labs)"
            );
            rustls::ClientConfig::builder()
                .dangerous()
                .with_custom_certificate_verifier(std::sync::Arc::new(NoVerify))
                .with_no_client_auth()
        } else {
            let mut root_store = rustls::RootCertStore::empty();
            root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            rustls::ClientConfig::builder()
                .with_root_certificates(root_store)
                .with_no_client_auth()
        };
        let connector = TlsConnector::from(std::sync::Arc::new(config));
        let server = rustls::pki_types::ServerName::try_from(host.clone())
            .map_err(|_| anyhow::anyhow!("Nombre LDAPS inválido"))?;
        let mut stream = connector.connect(server, tcp).await?;
        stream.write_all(&pkt).await?;
        tokio::time::timeout(std::time::Duration::from_secs(8), stream.read(&mut buf))
            .await
            .map_err(|_| anyhow::anyhow!("Timeout leyendo LDAPS"))??
    } else {
        let mut stream = tcp;
        stream.write_all(&pkt).await?;
        tokio::time::timeout(std::time::Duration::from_secs(8), stream.read(&mut buf))
            .await
            .map_err(|_| anyhow::anyhow!("Timeout leyendo LDAP"))??
    };
    if parse_bind_ok(&buf[..n]) {
        Ok(())
    } else {
        anyhow::bail!("LDAP rechazó el bind");
    }
}
