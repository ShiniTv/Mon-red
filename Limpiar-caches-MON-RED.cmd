@echo off
title MON-RED - Limpiar caches
cd /d "%~dp0"
echo.
echo  Esto libera espacio de COMPILACION (build, targets, debug).
echo  NO borra Postgres ni mon-red.toml ni la clave data\mon-red.key.
echo  Se detendra mon-red si esta corriendo (para poder borrar caches).
echo.
set /p OK=Continuar? (S/N): 
if /I not "%OK%"=="S" (
  echo Cancelado.
  pause
  exit /b 0
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\detener-sistema.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ops.ps1" prune -BuildArtifacts -OldBackups
echo.
echo  Listo. Para volver a usar el panel: doble clic en Iniciar-MON-RED.cmd
echo  (si borraste el .exe release, primero: ops.ps1 build)
echo.
pause
