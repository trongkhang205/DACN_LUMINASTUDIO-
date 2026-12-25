@echo off
chcp 65001 >nul
setlocal
title LuminaNovel - He Thong & Live Logs 4 Khung
echo Dang khoi dong he thong LuminaNovel...
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina.ps1" start
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina_open_split.ps1"
exit /b %errorlevel%
