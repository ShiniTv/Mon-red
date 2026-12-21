@echo off
title MON-RED - Empaquetar Instalador Portable
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ops.ps1" package
echo.
pause
