@echo off
chcp 65001 >nul
setlocal
title LuminaNovel - Live Logs 4 Khung
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina_open_split.ps1" -LogsOnly
exit /b %errorlevel%
