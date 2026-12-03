@echo off
chcp 65001 > nul
title Lumina Studio - Cloudflare Tunnel (https://luminatruyen.click)
setlocal

echo ========================================================================
echo   LUMINA STUDIO - CLOUDFLARE TUNNEL (https://luminatruyen.click)
echo ========================================================================
echo.

set "CF_EXE=cloudflared"
where cloudflared >nul 2>nul
if %errorlevel% neq 0 (
    if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" (
        set "CF_EXE=C:\Program Files (x86)\cloudflared\cloudflared.exe"
    ) else if exist "C:\Program Files\cloudflared\cloudflared.exe" (
        set "CF_EXE=C:\Program Files\cloudflared\cloudflared.exe"
    ) else (
        echo [!] Chua tim thay cloudflared. Dang cai dat qua winget...
        winget install --id Cloudflare.cloudflared --accept-package-agreements --accept-source-agreements
        pause
        exit /b 0
    )
)

echo [OK] Da san sang:
"%CF_EXE%" --version
echo.

if exist "%USERPROFILE%\.cloudflared\config.yml" (
    echo [AUTO] Phat hien cau hinh Tunnel lumina-live da san sang!
    echo        Dang mo ket noi https://luminatruyen.click -> http://127.0.0.1:3000 ...
    echo        (Giu cua so nay mo khi muon web chay Online)
    echo.
    "%CF_EXE%" tunnel run lumina-live
    pause
    goto :eof
)

echo ========================================================================
echo   CHON CHE DO CHAY DUONG HAM:
echo   [1] Test nhanh (Quick Tunnel - cap link *.trycloudflare.com ngay lap tuc)
echo   [2] Noi ten mien chinh thuc https://luminatruyen.click (Can Token Cloudflare)
echo ========================================================================
set /p choice="Nhap 1 hoac 2 roi nhan Enter: "

if "%choice%"=="1" (
    echo.
    echo Dang mo Quick Tunnel tro toi http://127.0.0.1:3000 ...
    "%CF_EXE%" tunnel --url http://127.0.0.1:3000
    goto :eof
)

if "%choice%"=="2" (
    echo.
    set /p cf_token="Dan Cloudflare Tunnel Token vao day roi nhan Enter: "
    "%CF_EXE%" tunnel run --token %cf_token%
    goto :eof
)

pause
