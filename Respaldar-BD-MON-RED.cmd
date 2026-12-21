@echo off
title MON-RED - Respaldar Base de Datos
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ops.ps1" db-backup
echo.
pause
