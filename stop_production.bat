@echo off
chcp 65001 >nul
setlocal
title LuminaNovel - Tat He Thong An Toan
echo Dang tat he thong LuminaNovel va xa VRAM an toan...
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina.ps1" stop
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina_dashboard.ps1" -Once
echo.
echo Da tat xong. Ban co the dong cua so nay.
pause
exit /b %errorlevel%
