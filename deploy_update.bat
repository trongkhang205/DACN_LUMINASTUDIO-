@echo off
chcp 65001 >nul
setlocal
title LuminaNovel - Cap Nhat Va Phat Hanh Ban Moi (1-Click)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina_deploy.ps1"
if errorlevel 1 (
    echo.
    echo [LOI] Qua trinh cap nhat bi dung de bao ve du lieu. Hay xem dong thong bao phia tren.
)
echo.
pause
exit /b %errorlevel%
