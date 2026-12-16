//! Validación de URLs de salida para sondeos HTTP (diagnose / monitor).
//! Bloquea metadatos cloud, link-local y esquemas no HTTP(S).
//! Permite RFC1918 y loopback: el producto sondea equipos de la LAN.

use std::net::IpAddr;

/// Valida URL usada en diagnose HTTP o probes de servicio.
pub fn validate_http_probe_url(raw: &str) -> Result<(), String> {
    let url = reqwest::Url::parse(raw.trim()).map_err(|_| "URL inválida".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Solo se permiten direcciones http o https".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("La URL no puede incluir usuario o contraseña".into());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "La URL no tiene servidor".to_string())?;
    if host_is_dangerous(host) {
        return Err(
            "Destino no permitido (metadatos cloud, enlace local o host inválido)".into(),
        );
    }
    Ok(())
}

fn host_is_dangerous(host: &str) -> bool {
    let h = host
        .trim_matches(|c| c == '[' || c == ']')
        .to_ascii_lowercase();
    if h == "metadata.google.internal" || h == "metadata" || h == "metadata.aws.internal" {
        return true;
    }
    // Entero decimal IPv4 (p. ej. 2852039166 → 169.254.169.254)
    if h.chars().all(|c| c.is_ascii_digit()) && !h.is_empty() {
        if let Ok(n) = h.parse::<u32>() {
            let ip = std::net::Ipv4Addr::from(n);
            return ip_is_dangerous(&IpAddr::V4(ip));
        }
        return true;
    }
    if let Ok(ip) = h.parse::<IpAddr>() {
        return ip_is_dangerous(&ip);
    }
    false
}

fn ip_is_dangerous(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            // 169.254.0.0/16 link-local (incl. 169.254.169.254 metadata)
            v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.octets()[0] == 0
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return ip_is_dangerous(&IpAddr::V4(v4));
            }
            v6.is_unspecified()
                || v6.is_multicast()
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

#[cfg(test)]
mod tests {
    use super::validate_http_probe_url;

    #[test]
    fn allows_lan_and_public() {
        assert!(validate_http_probe_url("http://192.168.1.1/").is_ok());
        assert!(validate_http_probe_url("https://10.0.0.5:8443/status").is_ok());
        assert!(validate_http_probe_url("http://127.0.0.1/").is_ok());
        assert!(validate_http_probe_url("https://example.com/health").is_ok());
    }

    #[test]
    fn blocks_metadata_and_schemes() {
        assert!(validate_http_probe_url("http://169.254.169.254/latest/meta-data/").is_err());
        assert!(validate_http_probe_url("http://metadata.google.internal/").is_err());
        assert!(validate_http_probe_url("file:///etc/passwd").is_err());
        assert!(validate_http_probe_url("http://user:pass@host/").is_err());
        // 2852039166 = 169.254.169.254 en forma decimal
        assert!(validate_http_probe_url("http://2852039166/").is_err());
    }
}
