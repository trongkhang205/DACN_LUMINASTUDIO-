@echo off
chcp 65001 > nul
title Lumina Studio - Cai dat & Noi Cloudflare Tunnel (luminatruyen.click)
setlocal

echo ========================================================================
echo   LUMINA STUDIO - CLOUDFLARE TUNNEL SETUP (https://luminatruyen.click)
echo ========================================================================
echo.

where cloudflared >nul 2>nul
if %errorlevel% neq 0 (
    echo [1/3] Dang cai dat Cloudflare Tunnel (cloudflared) qua winget...
    winget install --id Cloudflare.cloudflared --accept-package-agreements --accept-source-agreements
    echo.
    echo [!] Sau khi cai xong, hay dong cua so nay va mo lai file nay 1 lan nua!
    pause
    exit /b 0
)

echo [OK] Da tim thay cloudflared:
cloudflared --version
echo.
echo ========================================================================
echo   CHON CHE DO CHAY DUONG HAM:
echo   [1] Test nhanh (Quick Tunnel - cap link *.trycloudflare.com ngay lap tuc)
echo   [2] Noi ten mien chinh thuc https://luminatruyen.click (Can Token Cloudflare)
echo ========================================================================
set /p choice="Nhap 1 hoac 2 roi nhan Enter: "

if "%choice%"=="1" (
    echo.
    echo Dang mo Quick Tunnel tro toi http://127.0.0.1:3000 ...
    cloudflared tunnel --url http://127.0.0.1:3000
    goto :eof
)

if "%choice%"=="2" (
    echo.
    echo Huong dan lay Token (chi lam 1 lan):
    echo   1. Vao https://one.dash.cloudflare.com -> Networks -> Tunnels -> Create a tunnel
    echo   2. Chon Cloudflared -> Dat ten: lumina-studio -> Copy chuoi Token (eyJh...)
    echo   3. Trong muc Public Hostname: them luminatruyen.click -> HTTP -> 127.0.0.1:3000
    echo      (TUYET DOI KHONG mo cong 8001 va 1433!)
    echo.
    set /p cf_token="Dan Cloudflare Tunnel Token vao day roi nhan Enter: "
    cloudflared tunnel run --token %cf_token%
    goto :eof
)

pause
