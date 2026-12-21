@echo off
title MON-RED - Verificar Base de Datos
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ops.ps1" db-check
echo.
pause
