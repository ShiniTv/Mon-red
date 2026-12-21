@echo off
title MON-RED - Compilar Release
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ops.ps1" build
echo.
pause
