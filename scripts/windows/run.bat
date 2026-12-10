@echo off
title LuminaNovel Dev Server
color 0a
cls

echo ==========================================================
echo        LUMINA NOVEL - NEBULA DEV SYSTEM
echo ==========================================================
echo [📡] Dang khoi dong Server tai http://localhost:3000...
echo.

cd /d "%~dp0..\.."

call npm run dev
if %errorlevel% neq 0 (
    echo.
    echo ==========================================================
    echo [!] Phat hien su co, dang tu dong chuyen sang che do Webpack...
    echo ==========================================================
    call npm run dev:webpack
)

pause
