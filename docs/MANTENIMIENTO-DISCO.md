# Mantenimiento de disco (MON-RED)

Cheatsheet de comandos: [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md).

## Qué puede crecer

| Ruta | Contenido | Acción |
|------|-----------|--------|
| `backend\target\` | Caché de compilación Rust | `.\scripts\prune-disk.ps1 -BuildArtifacts` |
| `agent\target\` | Caché del agente | (incluido en `-BuildArtifacts`) |
| `frontend\node_modules\` | Dependencias de desarrollo | `-BuildArtifacts -NodeModules` |
| `dist\data\backups\` | Respaldos cifrados automáticos | `[backup] keep_count` + `-OldBackups` |
| `dist\data\backups-manual\` | Copias de reset/admin | `-OldBackups` (deja N recientes) |
| `dist\data\media\` | Evidencias de tickets | `-OrphanMedia` / borrar ticket |
| `dist\data\mon-red.db` | Base operativa | No borrar; `scripts\backup-sqlite.ps1` |

## Retención recomendada (ya en `mon-red.toml` / `config.example.toml`)

- `raw_retention_days = 14` — muestras de monitoreo crudas
- `syslog.retention_days = 30`
- `backup.keep_count = 14` — cantidad máxima de respaldos automáticos

Tras compilar para producción:

```powershell
.\scripts\prune-disk.ps1 -BuildArtifacts -WhatIf
.\scripts\prune-disk.ps1 -BuildArtifacts
```

Para **otra empresa** (wipe total de datos): `.\scripts\factory-reset.ps1 -ConfirmYes` — ver cheatsheet.
