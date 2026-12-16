@echo off
title MON-RED - Iniciar sistema
cd /d "%~dp0"
echo.
echo  Iniciando MON-RED (Docker + Postgres + panel)...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar-sistema.ps1"
if errorlevel 1 (
  echo.
  echo  ERROR al arrancar. Revisa el mensaje de arriba.
  echo  Guia: docs\ARRANQUE-Y-LIMPIEZA.md
  pause
  exit /b 1
)
echo.
pause
