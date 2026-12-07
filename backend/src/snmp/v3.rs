//! Cliente SNMP v3 USM: authNoPriv y authPriv (AES-128-CFB).
//! Discovery + GET / GETNEXT suficientes para el sondeo de MON-RED.

use super::ber::{oid_to_string, parse_oid, SnmpValue};
use aes::cipher::{
    BlockDecrypt, BlockEncrypt, KeyInit as BlockKeyInit, generic_array::GenericArray,
};
use aes::Aes128;
use des::Des;
use hmac::{Hmac, Mac};
use md5::{Digest as _, Md5};
use rand::RngCore;
use sha1::Sha1;
use sha2::Sha256;
use std::time::Duration;
use tokio::net::UdpSocket;

type HmacMd5 = Hmac<Md5>;
type HmacSha1 = Hmac<Sha1>;
type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthProto {
    Md5,
    Sha1,
    Sha256,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrivProto {
    Aes128,
    Des,
}

impl PrivProto {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "aes" | "aes128" | "aes-128" | "cfb128aes128" => Some(Self::Aes128),
            "des" | "cbcdes" | "des56" => Some(Self::Des),
            _ => None,
        }
    }
}

#[derive(Clone)]
enum PrivMaterial {
    Aes([u8; 16]),
    Des([u8; 8]),
}

impl AuthProto {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "md5" => Some(Self::Md5),
            "sha" | "sha1" => Some(Self::Sha1),
            "sha256" => Some(Self::Sha256),
            _ => None,
        }
    }

    fn digest_len(self) -> usize {
        match self {
            Self::Md5 => 16,
            Self::Sha1 => 20,
            Self::Sha256 => 32,
        }
    }

    fn mac_trunc(self) -> usize {
        match self {
            Self::Md5 | Self::Sha1 => 12,
            Self::Sha256 => 24,
        }
    }
}

#[derive(Debug, Clone)]
pub struct SnmpV3Creds {
    pub username: String,
    pub auth: AuthProto,
    pub auth_password: String,
    pub privacy: Option<PrivProto>,
    pub priv_password: Option<String>,
}

impl SnmpV3Creds {
    fn wants_priv(&self) -> bool {
        self.privacy.is_some()
            && self
                .priv_password
                .as_deref()
                .map(|s| !s.is_empty())
                .unwrap_or(false)
    }

    fn priv_material(&self, engine_id: &[u8]) -> anyhow::Result<PrivMaterial> {
        let pass = self
            .priv_password
            .as_deref()
            .filter(|s| !s.is_empty())
            .ok_or_else(|| anyhow::anyhow!("Falta contraseña priv SNMPv3"))?;
        let localized = password_to_key(pass, engine_id, self.auth);
        match self.privacy {
            Some(PrivProto::Aes128) => {
                let mut key = [0u8; 16];
                let n = localized.len().min(16);
                key[..n].copy_from_slice(&localized[..n]);
                Ok(PrivMaterial::Aes(key))
            }
            Some(PrivProto::Des) => {
                let mut key = [0u8; 8];
                let n = localized.len().min(8);
                key[..n].copy_from_slice(&localized[..n]);
                Ok(PrivMaterial::Des(key))
            }
            None => Err(anyhow::anyhow!("Sin protocolo de privacidad SNMPv3")),
        }
    }
}

#[derive(Debug, Clone)]
struct EngineState {
    engine_id: Vec<u8>,
    boots: u32,
    time: u32,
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

fn encode_int(val: i64) -> Vec<u8> {
    let mut bytes = val.to_be_bytes().to_vec();
    while bytes.len() > 1
        && ((bytes[0] == 0x00 && (bytes[1] & 0x80) == 0)
            || (bytes[0] == 0xFF && (bytes[1] & 0x80) != 0))
    {
        bytes.remove(0);
    }
    wrap_tlv(0x02, &bytes)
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

fn password_to_key(password: &str, engine_id: &[u8], auth: AuthProto) -> Vec<u8> {
    let pass = password.as_bytes();
    if pass.is_empty() {
        return vec![0; auth.digest_len()];
    }
    let mut buf = Vec::with_capacity(1_048_576);
    while buf.len() < 1_048_576 {
        buf.extend_from_slice(pass);
    }
    buf.truncate(1_048_576);
    let ku = match auth {
        AuthProto::Md5 => Md5::digest(&buf).to_vec(),
        AuthProto::Sha1 => Sha1::digest(&buf).to_vec(),
        AuthProto::Sha256 => Sha256::digest(&buf).to_vec(),
    };
    let mut localize = Vec::with_capacity(ku.len() + engine_id.len() + ku.len());
    localize.extend_from_slice(&ku);
    localize.extend_from_slice(engine_id);
    localize.extend_from_slice(&ku);
    match auth {
        AuthProto::Md5 => Md5::digest(&localize).to_vec(),
        AuthProto::Sha1 => Sha1::digest(&localize).to_vec(),
        AuthProto::Sha256 => Sha256::digest(&localize).to_vec(),
    }
}

fn hmac_trunc(key: &[u8], msg: &[u8], auth: AuthProto) -> anyhow::Result<Vec<u8>> {
    let full = match auth {
        AuthProto::Md5 => {
            let mut mac = <HmacMd5 as Mac>::new_from_slice(key)?;
            mac.update(msg);
            mac.finalize().into_bytes().to_vec()
        }
        AuthProto::Sha1 => {
            let mut mac = <HmacSha1 as Mac>::new_from_slice(key)?;
            mac.update(msg);
            mac.finalize().into_bytes().to_vec()
        }
        AuthProto::Sha256 => {
            let mut mac = <HmacSha256 as Mac>::new_from_slice(key)?;
            mac.update(msg);
            mac.finalize().into_bytes().to_vec()
        }
    };
    Ok(full[..auth.mac_trunc()].to_vec())
}

fn build_usm_params(
    engine: &EngineState,
    user: &str,
    auth_params: &[u8],
    priv_params: &[u8],
) -> Vec<u8> {
    let mut body = Vec::new();
    body.extend_from_slice(&wrap_tlv(0x04, &engine.engine_id));
    body.extend_from_slice(&encode_int(engine.boots as i64));
    body.extend_from_slice(&encode_int(engine.time as i64));
    body.extend_from_slice(&wrap_tlv(0x04, user.as_bytes()));
    body.extend_from_slice(&wrap_tlv(0x04, auth_params));
    body.extend_from_slice(&wrap_tlv(0x04, priv_params));
    wrap_tlv(0x30, &body)
}

fn aes_iv(engine: &EngineState, salt: &[u8]) -> anyhow::Result<[u8; 16]> {
    if salt.len() != 8 {
        anyhow::bail!("Salt AES SNMPv3 inválido (8 bytes)");
    }
    let mut iv = [0u8; 16];
    iv[0..4].copy_from_slice(&engine.boots.to_be_bytes());
    iv[4..8].copy_from_slice(&engine.time.to_be_bytes());
    iv[8..16].copy_from_slice(salt);
    Ok(iv)
}

fn des_iv(engine: &EngineState, salt: &[u8]) -> anyhow::Result<[u8; 8]> {
    if salt.len() != 8 {
        anyhow::bail!("Salt DES SNMPv3 inválido (8 bytes)");
    }
    let mut pre = [0u8; 8];
    pre[0..4].copy_from_slice(&engine.boots.to_be_bytes());
    pre[4..8].copy_from_slice(&engine.time.to_be_bytes());
    let mut iv = [0u8; 8];
    for i in 0..8 {
        iv[i] = salt[i] ^ pre[i];
    }
    Ok(iv)
}

fn aes_cfb_crypt(key: &[u8; 16], iv: &[u8; 16], input: &[u8], encrypt: bool) -> Vec<u8> {
    let cipher = <Aes128 as BlockKeyInit>::new(GenericArray::from_slice(key));
    let mut out = Vec::with_capacity(input.len());
    let mut feedback = *iv;
    for chunk in input.chunks(16) {
        let mut keystream = GenericArray::clone_from_slice(&feedback);
        cipher.encrypt_block(&mut keystream);
        let mut produced = Vec::with_capacity(chunk.len());
        for (i, b) in chunk.iter().enumerate() {
            produced.push(b ^ keystream[i]);
        }
        if encrypt {
            if produced.len() == 16 {
                feedback.copy_from_slice(&produced);
            }
        } else if chunk.len() == 16 {
            feedback.copy_from_slice(chunk);
        }
        out.extend_from_slice(&produced);
    }
    out
}

fn pkcs5_pad(data: &[u8], block: usize) -> Vec<u8> {
    let pad = block - (data.len() % block);
    let mut out = data.to_vec();
    out.extend(std::iter::repeat(pad as u8).take(pad));
    out
}

fn pkcs5_unpad(data: &[u8]) -> anyhow::Result<Vec<u8>> {
    let Some(&pad) = data.last() else {
        anyhow::bail!("DES vacío");
    };
    let pad = pad as usize;
    if pad == 0 || pad > 8 || data.len() < pad {
        anyhow::bail!("Padding DES inválido");
    }
    if !data[data.len() - pad..].iter().all(|&b| b as usize == pad) {
        anyhow::bail!("Padding DES corrupto");
    }
    Ok(data[..data.len() - pad].to_vec())
}

fn des_cbc_encrypt(key: &[u8; 8], iv: &[u8; 8], plaintext: &[u8]) -> Vec<u8> {
    let cipher = <Des as BlockKeyInit>::new(GenericArray::from_slice(key));
    let padded = pkcs5_pad(plaintext, 8);
    let mut out = Vec::with_capacity(padded.len());
    let mut prev = *iv;
    for chunk in padded.chunks(8) {
        let mut block = [0u8; 8];
        for i in 0..8 {
            block[i] = chunk[i] ^ prev[i];
        }
        let mut ga = GenericArray::clone_from_slice(&block);
        cipher.encrypt_block(&mut ga);
        prev.copy_from_slice(&ga);
        out.extend_from_slice(&ga);
    }
    out
}

fn des_cbc_decrypt(key: &[u8; 8], iv: &[u8; 8], ciphertext: &[u8]) -> anyhow::Result<Vec<u8>> {
    if ciphertext.len() % 8 != 0 {
        anyhow::bail!("Ciphertext DES no alineado");
    }
    let cipher = <Des as BlockKeyInit>::new(GenericArray::from_slice(key));
    let mut out = Vec::with_capacity(ciphertext.len());
    let mut prev = *iv;
    for chunk in ciphertext.chunks(8) {
        let mut ga = GenericArray::clone_from_slice(chunk);
        cipher.decrypt_block(&mut ga);
        let mut plain = [0u8; 8];
        for i in 0..8 {
            plain[i] = ga[i] ^ prev[i];
        }
        prev.copy_from_slice(chunk);
        out.extend_from_slice(&plain);
    }
    pkcs5_unpad(&out)
}

fn encrypt_scoped(
    material: &PrivMaterial,
    engine: &EngineState,
    salt: &[u8],
    scoped: &[u8],
) -> anyhow::Result<Vec<u8>> {
    match material {
        PrivMaterial::Aes(key) => {
            let iv = aes_iv(engine, salt)?;
            Ok(aes_cfb_crypt(key, &iv, scoped, true))
        }
        PrivMaterial::Des(key) => {
            let iv = des_iv(engine, salt)?;
            Ok(des_cbc_encrypt(key, &iv, scoped))
        }
    }
}

fn decrypt_scoped(
    material: &PrivMaterial,
    engine: &EngineState,
    salt: &[u8],
    ciphertext: &[u8],
) -> anyhow::Result<Vec<u8>> {
    match material {
        PrivMaterial::Aes(key) => {
            let iv = aes_iv(engine, salt)?;
            Ok(aes_cfb_crypt(key, &iv, ciphertext, false))
        }
        PrivMaterial::Des(key) => {
            let iv = des_iv(engine, salt)?;
            des_cbc_decrypt(key, &iv, ciphertext)
        }
    }
}

fn build_scoped_pdu(engine_id: &[u8], pdu_tag: u8, req_id: i32, oids: &[Vec<u32>]) -> Vec<u8> {
    let mut varbinds = Vec::new();
    for oid in oids {
        let mut vb = Vec::new();
        vb.extend_from_slice(&encode_oid(oid));
        vb.extend_from_slice(&[0x05, 0x00]);
        varbinds.extend_from_slice(&wrap_tlv(0x30, &vb));
    }
    let vb_list = wrap_tlv(0x30, &varbinds);
    let mut pdu_body = Vec::new();
    pdu_body.extend_from_slice(&encode_int(req_id as i64));
    pdu_body.extend_from_slice(&encode_int(0));
    pdu_body.extend_from_slice(&encode_int(0));
    pdu_body.extend_from_slice(&vb_list);
    let pdu = wrap_tlv(pdu_tag, &pdu_body);

    let mut scoped = Vec::new();
    scoped.extend_from_slice(&wrap_tlv(0x04, engine_id)); // contextEngineID
    scoped.extend_from_slice(&wrap_tlv(0x04, &[])); // contextName
    scoped.extend_from_slice(&pdu);
    wrap_tlv(0x30, &scoped)
}

fn build_v3_message(
    msg_id: i32,
    flags: u8,
    security_model: i64,
    usm: &[u8],
    data: &[u8],
) -> Vec<u8> {
    let mut header = Vec::new();
    header.extend_from_slice(&encode_int(msg_id as i64));
    header.extend_from_slice(&encode_int(65507));
    header.extend_from_slice(&wrap_tlv(0x04, &[flags]));
    header.extend_from_slice(&encode_int(security_model));
    let header_data = wrap_tlv(0x30, &header);

    let mut msg = Vec::new();
    msg.extend_from_slice(&encode_int(3));
    msg.extend_from_slice(&header_data);
    msg.extend_from_slice(&wrap_tlv(0x04, usm));
    msg.extend_from_slice(data);
    wrap_tlv(0x30, &msg)
}

fn read_tlv<'a>(buf: &'a [u8]) -> anyhow::Result<(u8, &'a [u8], &'a [u8])> {
    if buf.len() < 2 {
        anyhow::bail!("BER truncado");
    }
    let tag = buf[0];
    let first = buf[1];
    let (len, hdr) = if first < 0x80 {
        (first as usize, 2)
    } else if first == 0x81 && buf.len() >= 3 {
        (buf[2] as usize, 3)
    } else if first == 0x82 && buf.len() >= 4 {
        (((buf[2] as usize) << 8) | buf[3] as usize, 4)
    } else {
        anyhow::bail!("Longitud BER inválida");
    };
    if buf.len() < hdr + len {
        anyhow::bail!("BER incompleto");
    }
    Ok((tag, &buf[hdr..hdr + len], &buf[hdr + len..]))
}

fn decode_int(bytes: &[u8]) -> i64 {
    let mut v: i64 = if bytes.first().map(|b| b & 0x80).unwrap_or(0) != 0 {
        -1
    } else {
        0
    };
    for b in bytes {
        v = (v << 8) | (*b as i64);
    }
    v
}

fn decode_oid(bytes: &[u8]) -> Vec<u32> {
    if bytes.is_empty() {
        return Vec::new();
    }
    let mut out = vec![bytes[0] as u32 / 40, bytes[0] as u32 % 40];
    let mut i = 1;
    while i < bytes.len() {
        let mut v = 0u32;
        loop {
            let b = bytes[i];
            i += 1;
            v = (v << 7) | (b & 0x7F) as u32;
            if b & 0x80 == 0 {
                break;
            }
            if i >= bytes.len() {
                break;
            }
        }
        out.push(v);
    }
    out
}

fn parse_usm(params: &[u8]) -> anyhow::Result<(EngineState, Vec<u8>)> {
    let (_, seq, _) = read_tlv(params)?;
    let mut rest = seq;
    let (_, eng, r1) = read_tlv(rest)?;
    rest = r1;
    let (_, boots_b, r2) = read_tlv(rest)?;
    rest = r2;
    let (_, time_b, r3) = read_tlv(rest)?;
    rest = r3;
    let (_, _user, r4) = read_tlv(rest)?;
    rest = r4;
    let (_, _auth, r5) = read_tlv(rest)?;
    rest = r5;
    let (_, priv_params, _) = read_tlv(rest)?;
    Ok((
        EngineState {
            engine_id: eng.to_vec(),
            boots: decode_int(boots_b) as u32,
            time: decode_int(time_b) as u32,
        },
        priv_params.to_vec(),
    ))
}

fn parse_varbinds_from_scoped(scoped: &[u8]) -> anyhow::Result<Vec<(Vec<u32>, SnmpValue)>> {
    let (_, body, _) = read_tlv(scoped)?;
    let mut rest = body;
    let (_, _ctx_eng, r1) = read_tlv(rest)?;
    rest = r1;
    let (_, _ctx_name, r2) = read_tlv(rest)?;
    rest = r2;
    let (pdu_tag, pdu, _) = read_tlv(rest)?;
    if pdu_tag != 0xA2 && pdu_tag != 0xA8 {
        // response or report
    }
    let mut p = pdu;
    let (_, _, r) = read_tlv(p)?; // req id
    p = r;
    let (_, _, r) = read_tlv(p)?; // err
    p = r;
    let (_, _, r) = read_tlv(p)?; // idx
    p = r;
    let (_, vb_list, _) = read_tlv(p)?;
    let mut results = Vec::new();
    let mut cur = vb_list;
    while !cur.is_empty() {
        let (_, vb, next) = read_tlv(cur)?;
        cur = next;
        let mut vb_rest = vb;
        let (_, oid_b, r) = read_tlv(vb_rest)?;
        vb_rest = r;
        let (vtag, vbytes, _) = read_tlv(vb_rest)?;
        let oid = decode_oid(oid_b);
        let val = match vtag {
            0x02 => SnmpValue::Integer(decode_int(vbytes)),
            0x04 => SnmpValue::OctetString(vbytes.to_vec()),
            0x05 => SnmpValue::Null,
            0x06 => SnmpValue::Oid(decode_oid(vbytes)),
            0x41 => SnmpValue::Counter32(decode_int(vbytes) as u32),
            0x42 => SnmpValue::Gauge32(decode_int(vbytes) as u32),
            0x43 => SnmpValue::TimeTicks(decode_int(vbytes) as u32),
            0x46 => SnmpValue::Counter64(decode_int(vbytes) as u64),
            0x80 | 0x81 => SnmpValue::NoSuchObject,
            0x82 => SnmpValue::EndOfMibView,
            _ => SnmpValue::OctetString(vbytes.to_vec()),
        };
        results.push((oid, val));
    }
    Ok(results)
}

fn parse_v3_response(
    buf: &[u8],
    priv_material: Option<&PrivMaterial>,
) -> anyhow::Result<(EngineState, Vec<u8>)> {
    let (_, msg, _) = read_tlv(buf)?;
    let mut rest = msg;
    let (_, _ver, r) = read_tlv(rest)?;
    rest = r;
    let (_, _hdr, r) = read_tlv(rest)?;
    rest = r;
    let (_, usm_raw, r) = read_tlv(rest)?;
    rest = r;
    let (engine, priv_params) = parse_usm(usm_raw)?;
    let (data_tag, data, _) = read_tlv(rest)?;
    let scoped_bytes = if data_tag == 0x30 {
        wrap_tlv(0x30, data)
    } else if data_tag == 0x04 {
        let material = priv_material.ok_or_else(|| {
            anyhow::anyhow!("Respuesta SNMPv3 cifrada: falta clave de privacidad")
        })?;
        let plain = decrypt_scoped(material, &engine, &priv_params, data)?;
        if plain.first() == Some(&0x30) {
            plain
        } else {
            wrap_tlv(0x30, &plain)
        }
    } else {
        wrap_tlv(data_tag, data)
    };
    Ok((engine, scoped_bytes))
}

async fn exchange(
    sock: &UdpSocket,
    target: &str,
    pkt: &[u8],
    timeout_ms: u64,
) -> anyhow::Result<Vec<u8>> {
    sock.send_to(pkt, target).await?;
    let mut buf = vec![0u8; 65535];
    let (n, _) = tokio::time::timeout(
        Duration::from_millis(timeout_ms.max(800)),
        sock.recv_from(&mut buf),
    )
    .await??;
    Ok(buf[..n].to_vec())
}

async fn discover(
    sock: &UdpSocket,
    target: &str,
    timeout_ms: u64,
) -> anyhow::Result<EngineState> {
    let empty = EngineState {
        engine_id: Vec::new(),
        boots: 0,
        time: 0,
    };
    let usm = build_usm_params(&empty, "", &[], &[]);
    // empty scoped get for discovery - reportable flag 0x04
    let scoped = build_scoped_pdu(&[], 0xA0, 1, &[parse_oid("1.3.6.1.2.1.1.1.0")?]);
    let pkt = build_v3_message(1, 0x04, 3, &usm, &scoped);
    let resp = exchange(sock, target, &pkt, timeout_ms).await?;
    let (engine, _) = parse_v3_response(&resp, None)?;
    if engine.engine_id.is_empty() {
        anyhow::bail!("El equipo no devolvió engineID SNMPv3");
    }
    Ok(engine)
}

fn sign_and_build(
    engine: &EngineState,
    creds: &SnmpV3Creds,
    msg_id: i32,
    pdu_tag: u8,
    req_id: i32,
    oids: &[Vec<u32>],
) -> anyhow::Result<Vec<u8>> {
    let key = password_to_key(&creds.auth_password, &engine.engine_id, creds.auth);
    let zeros = vec![0u8; creds.auth.mac_trunc()];
    let scoped = build_scoped_pdu(&engine.engine_id, pdu_tag, req_id, oids);

    let (msg_data, priv_params, flags) = if creds.wants_priv() {
        let material = creds.priv_material(&engine.engine_id)?;
        let mut salt = [0u8; 8];
        rand::thread_rng().fill_bytes(&mut salt);
        let encrypted = encrypt_scoped(&material, engine, &salt, &scoped)?;
        (wrap_tlv(0x04, &encrypted), salt.to_vec(), 0x07u8)
    } else {
        (scoped, Vec::new(), 0x05u8)
    };

    let usm = build_usm_params(engine, &creds.username, &zeros, &priv_params);
    let mut pkt = build_v3_message(msg_id, flags, 3, &usm, &msg_data);

    // Find authParameters zeros inside packet and replace with HMAC
    let auth = hmac_trunc(&key, &pkt, creds.auth)?;
    if let Some(pos) = find_subslice(&pkt, &zeros) {
        pkt[pos..pos + auth.len()].copy_from_slice(&auth);
    } else {
        anyhow::bail!("No se localizó el hueco de autenticación SNMPv3");
    }
    Ok(pkt)
}

fn find_subslice(hay: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || hay.len() < needle.len() {
        return None;
    }
    hay.windows(needle.len()).position(|w| w == needle)
}

pub async fn snmp_v3_get(
    ip: &str,
    port: u16,
    creds: &SnmpV3Creds,
    oids: &[&str],
    timeout_ms: u64,
) -> anyhow::Result<Vec<(String, SnmpValue)>> {
    let oid_vecs: Vec<Vec<u32>> = oids.iter().map(|s| parse_oid(s)).collect::<Result<_, _>>()?;
    let sock = UdpSocket::bind("0.0.0.0:0").await?;
    let target = format!("{ip}:{port}");
    let engine = discover(&sock, &target, timeout_ms).await?;
    let priv_material = if creds.wants_priv() {
        Some(creds.priv_material(&engine.engine_id)?)
    } else {
        None
    };
    let pkt = sign_and_build(&engine, creds, 10, 0xA0, 10, &oid_vecs)?;
    let resp = exchange(&sock, &target, &pkt, timeout_ms).await?;
    let (_, scoped) = parse_v3_response(&resp, priv_material.as_ref())?;
    let vbs = parse_varbinds_from_scoped(&scoped)?;
    Ok(vbs
        .into_iter()
        .map(|(o, v)| (oid_to_string(&o), v))
        .collect())
}

pub async fn snmp_v3_walk(
    ip: &str,
    port: u16,
    creds: &SnmpV3Creds,
    root_oid: &str,
    max_entries: usize,
    timeout_ms: u64,
) -> anyhow::Result<Vec<(String, SnmpValue)>> {
    let root = parse_oid(root_oid)?;
    let sock = UdpSocket::bind("0.0.0.0:0").await?;
    let target = format!("{ip}:{port}");
    let engine = discover(&sock, &target, timeout_ms).await?;
    let priv_material = if creds.wants_priv() {
        Some(creds.priv_material(&engine.engine_id)?)
    } else {
        None
    };
    let mut current = root.clone();
    let mut out = Vec::new();
    for step in 0..max_entries {
        let pkt = sign_and_build(
            &engine,
            creds,
            100 + step as i32,
            0xA1,
            100 + step as i32,
            &[current.clone()],
        )?;
        let resp = match exchange(&sock, &target, &pkt, timeout_ms).await {
            Ok(r) => r,
            Err(_) => break,
        };
        let (_, scoped) = match parse_v3_response(&resp, priv_material.as_ref()) {
            Ok(v) => v,
            Err(_) => break,
        };
        let vbs = match parse_varbinds_from_scoped(&scoped) {
            Ok(v) => v,
            Err(_) => break,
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
    fn auth_proto_aliases() {
        assert_eq!(AuthProto::parse("SHA"), Some(AuthProto::Sha1));
        assert_eq!(AuthProto::parse("sha256"), Some(AuthProto::Sha256));
        assert_eq!(AuthProto::parse("MD5"), Some(AuthProto::Md5));
        assert_eq!(PrivProto::parse("aes128"), Some(PrivProto::Aes128));
        assert_eq!(PrivProto::parse("des"), Some(PrivProto::Des));
        assert!(AuthProto::parse("des").is_none());
    }

    #[test]
    fn password_key_is_deterministic() {
        let eng = hex::decode("8000000001020304").unwrap();
        let a = password_to_key("maplesyrup", &eng, AuthProto::Sha1);
        let b = password_to_key("maplesyrup", &eng, AuthProto::Sha1);
        assert_eq!(a, b);
        assert_eq!(a.len(), 20);
    }
}
