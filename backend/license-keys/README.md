# Claves de firma de licencia

- `2026-01.pub` — clave pública embebida en el binario (`include_str` en `license.rs`). **Versionar.**
- `2026-01.sk` — clave privada del vendor. **No versionar** (está en `.gitignore`). Guardar en vault.

Generar: `cargo run --bin issue-license -- --gen-keys`
