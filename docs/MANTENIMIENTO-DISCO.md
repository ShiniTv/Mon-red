# Mantenimiento de disco (MON-RED)

Cheatsheet completa: [COMANDOS-Y-OPERACION.md](COMANDOS-Y-OPERACION.md).  
Guía de instalación: [GUIA-INSTALACION.md](GUIA-INSTALACION.md).

## Qué puede crecer

| Ruta | Contenido | Acción |
|------|-----------|--------|
| `build\` | Cache unificada de compilación Rust | `-BuildArtifacts` |
| `backend\target\` / `agent\target\` | Restos antiguos (antes de `build\`) | `-BuildArtifacts` |
| `frontend\node_modules\` | Dependencias de desarrollo | `-NodeModules` |
| `dist\data\backups\` | Respaldos cifrados automáticos | `-OldBackups` / `keep_count` en toml |
| `dist\data\backups-manual\` | Copias de reset/admin | `-OldBackups` |
| `dist\data\media\` | Evidencias de tickets | `-OrphanMedia` / borrar ticket |
| `dist\data\mon-red.db` | Base operativa | **No borrar**; usar `backup-sqlite.ps1` |

## Comandos recomendados (con Bypass)

En Windows suele fallar `.\scripts\....ps1` por política de ejecución. Usa siempre:

### PC de desarrollo (proyecto completo)

```powershell
cd C:\Users\USUARIO\Documents\MON-RED

powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -WhatIf -BuildArtifacts -OldBackups -OrphanMedia

powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -BuildArtifacts -OldBackups -OrphanMedia
```

### Solo servidor / carpeta con `dist` + `scripts`

```powershell
cd RUTA\A\MON-RED
powershell -ExecutionPolicy Bypass -File .\scripts\prune-disk.ps1 -OldBackups
```

### Desde el panel (admin)

**Sistema → Disco / mantenimiento → Podar ahora**

## Retención en `mon-red.toml`

- `raw_retention_days = 14` — muestras de monitoreo crudas  
- `syslog.retention_days = 30`  
- `backup.keep_count = 14` — respaldos automáticos  

## Factory reset (otra empresa)

No es “poda”: borra datos operativos tras archivar.

```powershell
# mon-red.exe DETENIDO
powershell -ExecutionPolicy Bypass -File .\scripts\factory-reset.ps1 -ConfirmYes
```

## Errores típicos

1. **Scripts deshabilitados** → añade `-ExecutionPolicy Bypass -File`.  
2. **ParserError `$Label:`** → actualiza `prune-disk.ps1`.  
3. **Error en `cargo clean` (NativeCommandError)** → el backend a veces ya se limpió; vuelve a lanzar el mismo comando con el script actualizado para terminar `agent` y backups.
