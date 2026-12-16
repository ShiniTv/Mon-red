use aes_gcm::{
    aead::{Aead, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::RngCore;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::Path;

const ENC_PREFIX: &str = "enc:v1:";
const SECRET_KEYS: &[&str] = &[
    "bot_token",
    "smtp_pass",
    "api_key",
    "bearer_token",
    "token",
    "password",
    "secret",
    "v3_auth_pass",
    "community",
];

#[derive(Clone)]
pub struct SecretBox {
    key: [u8; 32],
}

impl SecretBox {
    /// Carga o genera una clave local de 32 bytes en el directorio de datos (`database.path`).
    /// Si existe `MON_RED_SECRET_KEY`, deriva la clave desde esa variable.
    pub fn load_or_create(db_path: &str) -> anyhow::Result<Self> {
        if let Ok(env_key) = std::env::var("MON_RED_SECRET_KEY") {
            if !env_key.trim().is_empty() {
                let mut hasher = Sha256::new();
                hasher.update(env_key.as_bytes());
                let digest = hasher.finalize();
                let mut key = [0u8; 32];
                key.copy_from_slice(&digest);
                return Ok(Self { key });
            }
        }

        let key_path = Path::new(db_path).with_extension("key");
        if key_path.exists() {
            let content = std::fs::read_to_string(&key_path)?;
            let raw = hex::decode(content.trim())?;
            if raw.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&raw);
                return Ok(Self { key });
            }
        }

        if let Some(parent) = key_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let mut key = [0u8; 32];
        OsRng.fill_bytes(&mut key);
        std::fs::write(&key_path, hex::encode(key))?;
        Ok(Self { key })
    }

    pub fn encrypt_str(&self, plaintext: &str) -> anyhow::Result<String> {
        if plaintext.is_empty() || plaintext.starts_with(ENC_PREFIX) {
            return Ok(plaintext.to_string());
        }
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|_| anyhow::anyhow!("Clave AES inválida"))?;
        let mut nonce_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|_| anyhow::anyhow!("Error cifrando secreto"))?;

        let mut combined = Vec::with_capacity(12 + ciphertext.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&ciphertext);
        Ok(format!("{}{}", ENC_PREFIX, B64.encode(combined)))
    }

    /// Cifra un archivo completo (respaldo `pg_dump`). Formato: `MRB1` + nonce de 12 bytes + AES-GCM.
    pub fn encrypt_bytes(&self, plaintext: &[u8]) -> anyhow::Result<Vec<u8>> {
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|_| anyhow::anyhow!("Clave AES inválida"))?;
        let mut nonce_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut nonce_bytes);
        let ciphertext = cipher
            .encrypt(Nonce::from_slice(&nonce_bytes), plaintext)
            .map_err(|_| anyhow::anyhow!("Error cifrando respaldo"))?;
        let mut out = Vec::with_capacity(4 + 12 + ciphertext.len());
        out.extend_from_slice(b"MRB1");
        out.extend_from_slice(&nonce_bytes);
        out.extend_from_slice(&ciphertext);
        Ok(out)
    }

    #[allow(dead_code)]
    pub fn decrypt_bytes(&self, blob: &[u8]) -> anyhow::Result<Vec<u8>> {
        if blob.len() < 4 + 13 || &blob[..4] != b"MRB1" {
            anyhow::bail!("El respaldo no tiene el formato cifrado de MON-RED");
        }
        let nonce_bytes = &blob[4..16];
        let ct = &blob[16..];
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|_| anyhow::anyhow!("Clave AES inválida"))?;
        cipher
            .decrypt(Nonce::from_slice(nonce_bytes), ct)
            .map_err(|_| anyhow::anyhow!("No se pudo descifrar el respaldo"))
    }

    /// Solo acepta secretos con prefijo `enc:v1:`. Rechaza texto plano legacy.
    pub fn decrypt_secret(&self, value: &str) -> anyhow::Result<String> {
        if !value.starts_with(ENC_PREFIX) {
            anyhow::bail!("El secreto no está cifrado; vuelve a guardarlo en el panel");
        }
        self.decrypt_str(value)
    }

    pub fn decrypt_str(&self, value: &str) -> anyhow::Result<String> {
        let Some(rest) = value.strip_prefix(ENC_PREFIX) else {
            // Compatibilidad de lectura puntual; preferir decrypt_secret para credenciales.
            return Ok(value.to_string());
        };
        let combined = B64.decode(rest)?;
        if combined.len() < 13 {
            anyhow::bail!("Payload cifrado corrupto");
        }
        let (nonce_bytes, ct) = combined.split_at(12);
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|_| anyhow::anyhow!("Clave AES inválida"))?;
        let pt = cipher
            .decrypt(Nonce::from_slice(nonce_bytes), ct)
            .map_err(|_| anyhow::anyhow!("No se pudo descifrar secreto"))?;
        Ok(String::from_utf8(pt)?)
    }

    pub fn encrypt_json_secrets(&self, mut val: Value) -> anyhow::Result<Value> {
        if let Some(obj) = val.as_object_mut() {
            for (k, v) in obj.iter_mut() {
                if SECRET_KEYS.iter().any(|sk| k.eq_ignore_ascii_case(sk)) {
                    if let Some(s) = v.as_str() {
                        if !s.is_empty() && !s.starts_with("••••") {
                            *v = Value::String(self.encrypt_str(s)?);
                        }
                    }
                }
            }
        }
        Ok(val)
    }

    pub fn decrypt_json_secrets(&self, mut val: Value) -> anyhow::Result<Value> {
        if let Some(obj) = val.as_object_mut() {
            for (k, v) in obj.iter_mut() {
                if SECRET_KEYS.iter().any(|sk| k.eq_ignore_ascii_case(sk)) {
                    if let Some(s) = v.as_str() {
                        if s.starts_with(ENC_PREFIX) {
                            *v = Value::String(self.decrypt_str(s)?);
                        }
                    }
                }
            }
        }
        Ok(val)
    }
}

pub fn mask_json_secrets(mut val: Value) -> Value {
    if let Some(obj) = val.as_object_mut() {
        for (k, v) in obj.iter_mut() {
            if SECRET_KEYS.iter().any(|sk| k.eq_ignore_ascii_case(sk)) {
                if let Some(s) = v.as_str() {
                    if !s.is_empty() {
                        *v = Value::String("••••••••".to_string());
                    }
                }
            }
        }
    }
    val
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_secret_encryption() {
        let sb = SecretBox { key: [42u8; 32] };
        let enc = sb.encrypt_str("super-secret-token").unwrap();
        assert!(enc.starts_with(ENC_PREFIX));
        assert_ne!(enc, "super-secret-token");
        let dec = sb.decrypt_str(&enc).unwrap();
        assert_eq!(dec, "super-secret-token");
    }

    #[test]
    fn roundtrip_backup_bytes() {
        let sb = SecretBox { key: [7u8; 32] };
        let blob = sb.encrypt_bytes(b"sqlite-bytes").unwrap();
        assert!(blob.starts_with(b"MRB1"));
        assert_eq!(sb.decrypt_bytes(&blob).unwrap(), b"sqlite-bytes");
        assert!(sb.decrypt_bytes(b"plain").is_err());
    }
}
