@echo off
chcp 65001 > nul
setlocal

title Lumina Studio - Khoi dong tuan tu tat ca cac lop
echo ==========================================================
echo   [INFO] Chuyen tiep sang bo khoi dong chuan duy nhat:
echo          ..\start_production.bat
echo ==========================================================
call "%~dp0..\start_production.bat" %*
exit /b %errorlevel%
