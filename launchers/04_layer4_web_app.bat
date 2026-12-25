@echo off
chcp 65001 > nul
setlocal

for %%I in ("%~dp0..") do set "APP_ROOT=%%~fI"
set "MODE=local"
if /I "%~1"=="--tunnel" set "MODE=tunnel"

set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

title Lumina Layer 4 - Next.js Web Production (:3000) [%MODE%]
echo ==========================================================
echo   [LAYER 4/4] NEXT.JS WEB PRODUCTION (:3000)
echo   Che do: %MODE% (mac dinh Local; them --tunnel neu dung Cloudflare)
echo ==========================================================

cd /d "%APP_ROOT%"

if not exist "%APP_ROOT%\.next\BUILD_ID" (
    echo [INFO] Chua co ban build .next, dang chay npm run build...
    call npm run build
    if errorlevel 1 (
        echo [ERROR] Build that bai!
        pause
        exit /b 1
    )
)

if /I "%MODE%"=="local" (
    set "NEXTAUTH_URL=http://localhost:3000"
    set "NEXT_PUBLIC_BASE_URL=http://localhost:3000"
    echo [OK] NEXTAUTH_URL=http://localhost:3000 ^(Local Demo Mode^)
) else (
    echo [OK] Dang dung NEXTAUTH_URL trong .env ^(Tunnel / Domain Mode^)
)

:web_loop
echo [WEB] Dang khoi dong Next.js Production tai http://localhost:3000 ...
"%NODE_EXE%" "%APP_ROOT%\node_modules\next\dist\bin\next" start -H 127.0.0.1 -p 3000
echo [WEB] Server vua dung. Tu dong khoi dong lai sau 2 giay (nhan Ctrl+C de thoat)...
timeout /t 2 /nobreak >nul
goto :web_loop
