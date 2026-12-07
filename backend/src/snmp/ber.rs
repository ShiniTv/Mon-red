//! Codificador/decodificador ASN.1 BER ligero en Rust puro para consultas SNMP v2c (GET / GETNEXT / WALK).

use std::time::Duration;
use tokio::net::UdpSocket;

#[derive(Debug, Clone, PartialEq)]
pub enum SnmpValue {
    Integer(i64),
    OctetString(Vec<u8>),
    Null,
    Oid(Vec<u32>),
    Counter32(u32),
    Gauge32(u32),
    TimeTicks(u32),
    Counter64(u64),
    EndOfMibView,
    NoSuchObject,
}

impl SnmpValue {
    pub fn as_i64(&self) -> Option<i64> {
        match self {
            SnmpValue::Integer(v) => Some(*v),
            SnmpValue::Counter32(v) => Some(*v as i64),
            SnmpValue::Gauge32(v) => Some(*v as i64),
            SnmpValue::TimeTicks(v) => Some(*v as i64),
            SnmpValue::Counter64(v) => Some(*v as i64),
            _ => None,
        }
    }

    pub fn as_string(&self) -> Option<String> {
        match self {
            SnmpValue::OctetString(b) => Some(String::from_utf8_lossy(b).trim().to_string()),
            SnmpValue::Integer(v) => Some(v.to_string()),
            _ => None,
        }
    }

    pub fn as_oid_string(&self) -> Option<String> {
        match self {
            SnmpValue::Oid(parts) => Some(oid_to_string(parts)),
            SnmpValue::OctetString(b) => {
                let s = String::from_utf8_lossy(b).trim().trim_start_matches('.').to_string();
                if s.is_empty() { None } else { Some(s) }
            }
            _ => None,
        }
    }
}

pub fn parse_oid(s: &str) -> anyhow::Result<Vec<u32>> {
    let trimmed = s.trim().trim_start_matches('.');
    let mut parts = Vec::new();
    for seg in trimmed.split('.') {
        parts.push(seg.parse::<u32>()?);
    }
    if parts.len() < 2 {
        anyhow::bail!("OID inválido: {}", s);
    }
    Ok(parts)
}

pub fn oid_to_string(oid: &[u32]) -> String {
    oid.iter()
        .map(|n| n.to_string())
        .collect::<Vec<_>>()
        .join(".")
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

fn wrap_tlv(tag: u8, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len() + 4);
    out.push(tag);
    encode_len(payload.len(), &mut out);
    out.extend_from_slice(payload);
    out
}

fn encode_int(val: i32) -> Vec<u8> {
    let bytes = val.to_be_bytes();
    let mut start = 0;
    while start < 3 {
        if (bytes[start] == 0x00 && (bytes[start + 1] & 0x80) == 0)
            || (bytes[start] == 0xFF && (bytes[start + 1] & 0x80) != 0)
        {
            start += 1;
        } else {
            break;
        }
    }
    wrap_tlv(0x02, &bytes[start..])
}

fn encode_oid(oid: &[u32]) -> Vec<u8> {
    let mut body = Vec::new();
    if oid.len() >= 2 {
        body.push((oid[0] * 40 + oid[1]) as u8);
        for &arc in &oid[2..] {
            if arc < 0x80 {
                body.push(arc as u8);
            } else {
                let mut tmp = Vec::new();
                let mut v = arc;
                tmp.push((v & 0x7F) as u8);
                v >>= 7;
                while v > 0 {
                    tmp.push(((v & 0x7F) as u8) | 0x80);
                    v >>= 7;
                }
                tmp.reverse();
                body.extend_from_slice(&tmp);
            }
        }
    }
    wrap_tlv(0x06, &body)
}

fn build_snmp_v2c_packet(community: &str, pdu_tag: u8, req_id: i32, oids: &[Vec<u32>]) -> Vec<u8> {
    let mut varbinds = Vec::new();
    for oid in oids {
        let mut vb = Vec::new();
        vb.extend_from_slice(&encode_oid(oid));
        vb.extend_from_slice(&[0x05, 0x00]); // NULL
        varbinds.extend_from_slice(&wrap_tlv(0x30, &vb));
    }
    let vb_list = wrap_tlv(0x30, &varbinds);

    let mut pdu_body = Vec::new();
    pdu_body.extend_from_slice(&encode_int(req_id));
    pdu_body.extend_from_slice(&encode_int(0)); // error-status
    pdu_body.extend_from_slice(&encode_int(0)); // error-index
    pdu_body.extend_from_slice(&vb_list);
    let pdu = wrap_tlv(pdu_tag, &pdu_body);

    let mut msg_body = Vec::new();
    msg_body.extend_from_slice(&encode_int(1)); // version = 1 (SNMPv2c)
    msg_body.extend_from_slice(&wrap_tlv(0x04, community.as_bytes()));
    msg_body.extend_from_slice(&pdu);
    wrap_tlv(0x30, &msg_body)
}

fn read_tlv(buf: &[u8]) -> anyhow::Result<(u8, &[u8], &[u8])> {
    if buf.len() < 2 {
        anyhow::bail!("BER truncado");
    }
    let tag = buf[0];
    let first_len = buf[1];
    let (len, header_len) = if first_len < 0x80 {
        (first_len as usize, 2usize)
    } else {
        let num_bytes = (first_len & 0x7F) as usize;
        if num_bytes == 0 || num_bytes > 4 || buf.len() < 2 + num_bytes {
            anyhow::bail!("Longitud BER inválida");
        }
        let mut l = 0usize;
        for &b in &buf[2..2 + num_bytes] {
            l = (l << 8) | (b as usize);
        }
        (l, 2 + num_bytes)
    };
    if buf.len() < header_len + len {
        anyhow::bail!("Payload BER incompleto");
    }
    Ok((tag, &buf[header_len..header_len + len], &buf[header_len + len..]))
}

fn decode_oid(bytes: &[u8]) -> Vec<u32> {
    if bytes.is_empty() {
        return vec![];
    }
    let mut out = vec![(bytes[0] / 40) as u32, (bytes[0] % 40) as u32];
    let mut val = 0u32;
    for &b in &bytes[1..] {
        val = (val << 7) | ((b & 0x7F) as u32);
        if (b & 0x80) == 0 {
            out.push(val);
            val = 0;
        }
    }
    out
}

fn decode_signed_int(bytes: &[u8]) -> i64 {
    if bytes.is_empty() {
        return 0;
    }
    let neg = (bytes[0] & 0x80) != 0;
    let mut val: i64 = if neg { -1 } else { 0 };
    for &b in bytes {
        val = (val << 8) | (b as i64);
    }
    val
}

fn decode_unsigned(bytes: &[u8]) -> u64 {
    let mut val = 0u64;
    for &b in bytes {
        val = (val << 8) | (b as u64);
    }
    val
}

fn parse_response_varbinds(pkt: &[u8]) -> anyhow::Result<Vec<(Vec<u32>, SnmpValue)>> {
    let (tag, msg, _) = read_tlv(pkt)?;
    if tag != 0x30 {
        anyhow::bail!("Mensaje SNMP no es SEQUENCE");
    }
    let (_, _, rest) = read_tlv(msg)?; // version
    let (_, _, rest) = read_tlv(rest)?; // community
    let (_pdu_tag, pdu, _) = read_tlv(rest)?;
    let (_, _, rest) = read_tlv(pdu)?; // request-id
    let (_, _, rest) = read_tlv(rest)?; // error-status
    let (_, _, rest) = read_tlv(rest)?; // error-index
    let (_, mut vb_list, _) = read_tlv(rest)?;

    let mut results = Vec::new();
    while !vb_list.is_empty() {
        let (_, vb, next) = read_tlv(vb_list)?;
        vb_list = next;
        let (oid_tag, oid_bytes, val_buf) = read_tlv(vb)?;
        if oid_tag != 0x06 {
            continue;
        }
        let oid = decode_oid(oid_bytes);
        let (vtag, vbytes, _) = read_tlv(val_buf)?;
        let val = match vtag {
            0x02 => SnmpValue::Integer(decode_signed_int(vbytes)),
            0x04 => SnmpValue::OctetString(vbytes.to_vec()),
            0x05 => SnmpValue::Null,
            0x06 => SnmpValue::Oid(decode_oid(vbytes)),
            0x41 => SnmpValue::Counter32(decode_unsigned(vbytes) as u32),
            0x42 => SnmpValue::Gauge32(decode_unsigned(vbytes) as u32),
            0x43 => SnmpValue::TimeTicks(decode_unsigned(vbytes) as u32),
            0x46 => SnmpValue::Counter64(decode_unsigned(vbytes)),
            0x80 | 0x81 => SnmpValue::NoSuchObject,
            0x82 => SnmpValue::EndOfMibView,
            _ => SnmpValue::OctetString(vbytes.to_vec()),
        };
        results.push((oid, val));
    }
    Ok(results)
}

pub async fn snmp_get(
    ip: &str,
    port: u16,
    community: &str,
    oids: &[&str],
    timeout_ms: u64,
) -> anyhow::Result<Vec<(String, SnmpValue)>> {
    let parsed: Result<Vec<Vec<u32>>, _> = oids.iter().map(|s| parse_oid(s)).collect();
    let oid_vecs = parsed?;
    let req_id: i32 = (rand::random::<u16>() as i32) + 1;
    let pkt = build_snmp_v2c_packet(community, 0xA0, req_id, &oid_vecs);

    let sock = UdpSocket::bind("0.0.0.0:0").await?;
    sock.send_to(&pkt, format!("{}:{}", ip, port)).await?;

    let mut buf = vec![0u8; 4096];
    let (n, _) = tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        sock.recv_from(&mut buf),
    )
    .await??;

    let vbs = parse_response_varbinds(&buf[..n])?;
    Ok(vbs
        .into_iter()
        .map(|(o, v)| (oid_to_string(&o), v))
        .collect())
}

pub async fn snmp_walk(
    ip: &str,
    port: u16,
    community: &str,
    root_oid: &str,
    max_entries: usize,
    timeout_ms: u64,
) -> anyhow::Result<Vec<(String, SnmpValue)>> {
    let root = parse_oid(root_oid)?;
    let mut current = root.clone();
    let sock = UdpSocket::bind("0.0.0.0:0").await?;
    let target = format!("{}:{}", ip, port);
    let mut buf = vec![0u8; 4096];
    let mut out = Vec::new();

    for step in 0..max_entries {
        let pkt = build_snmp_v2c_packet(community, 0xA1, (step as i32) + 100, &[current.clone()]);
        sock.send_to(&pkt, &target).await?;
        let Ok(Ok((n, _))) = tokio::time::timeout(
            Duration::from_millis(timeout_ms),
            sock.recv_from(&mut buf),
        )
        .await
        else {
            break;
        };

        let Ok(vbs) = parse_response_varbinds(&buf[..n]) else {
            break;
        };
        let Some((next_oid, val)) = vbs.into_iter().next() else {
            break;
        };
        if matches!(val, SnmpValue::EndOfMibView | SnmpValue::NoSuchObject) {
            break;
        }
        if !next_oid.starts_with(&root) || next_oid == current {
            break;
        }
        out.push((oid_to_string(&next_oid), val));
        current = next_oid;
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_and_decodes_oid_roundtrip() {
        let oid = parse_oid("1.3.6.1.2.1.1.3.0").unwrap();
        let encoded = encode_oid(&oid);
        let (tag, body, _) = read_tlv(&encoded).unwrap();
        assert_eq!(tag, 0x06);
        assert_eq!(decode_oid(body), oid);
    }
}
