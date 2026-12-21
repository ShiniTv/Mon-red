@echo off
title MON-RED - Iniciar sistema
cd /d "%~dp0"
echo.
echo  Iniciando MON-RED (Postgres + servidor + panel)...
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
echo  El sistema YA esta corriendo en segundo plano.
echo  Puedes cerrar esta ventana (o pulsar una tecla).
echo  Panel: usa la URL que salio arriba. Si 127.0.0.1 muestra otra version, abre la URL LAN.
echo.
pause
