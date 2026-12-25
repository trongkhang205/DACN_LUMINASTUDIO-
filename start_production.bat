@echo off
chcp 65001 >nul
setlocal
title LuminaNovel - He Thong & Bang Trang Thai Truc Tiep
echo Dang khoi dong he thong LuminaNovel...
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina.ps1" start
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina_dashboard.ps1"
exit /b %errorlevel%
