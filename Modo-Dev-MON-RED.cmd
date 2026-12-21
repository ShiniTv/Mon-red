@echo off
title MON-RED - Modo Desarrollo
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ops.ps1" dev
if errorlevel 1 (
  echo.
  echo  ERROR al iniciar modo desarrollo. Revisa el mensaje de arriba.
  pause
  exit /b 1
)
