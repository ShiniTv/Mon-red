@echo off
title MON-RED - Detener
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\detener-sistema.ps1"
echo.
pause
