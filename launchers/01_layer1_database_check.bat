@echo off
chcp 65001 > nul
setlocal

for %%I in ("%~dp0..") do set "APP_ROOT=%%~fI"
set "NO_PAUSE=0"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"

title Lumina Layer 1 - Infrastructure (SQL Server + Cache)
echo ==========================================================
echo   [LAYER 1/4] HA TANG DU LIEU (SQL SERVER :1433 + CACHE)
echo ==========================================================

REM 1. Kiem tra nhanh cong SQL Server 1433 bang TcpClient (~50ms)
powershell -NoProfile -Command "$t = New-Object System.Net.Sockets.TcpClient; try { $ar = $t.BeginConnect('127.0.0.1', 1433, $null, $null); if ($ar.AsyncWaitHandle.WaitOne(1500, $false) -and $t.Connected) { $t.Close(); exit 0 } else { $t.Close(); exit 1 } } catch { exit 1 }"
if errorlevel 1 goto :sql_offline
echo [OK] SQL Server :1433 dang SAN SANG.
goto :cleanup_cache

:sql_offline
echo [WARN] SQL Server chua lang nghe cong 1433!
echo [INFO] Hay mo SQL Server Configuration Manager va bat MSSQLSERVER + TCP/IP :1433.
if "%NO_PAUSE%"=="0" pause
exit /b 1

:cleanup_cache
REM 2. Don cache cu (>14 ngay / >2GB / manga cu) truoc khi chay
if not exist "%APP_ROOT%\scripts\maintenance\cleanup-cache.js" goto :layer1_done
echo [OK] Dang don cache cu...
if exist "C:\Program Files\nodejs\node.exe" (
    "C:\Program Files\nodejs\node.exe" "%APP_ROOT%\scripts\maintenance\cleanup-cache.js"
) else (
    node "%APP_ROOT%\scripts\maintenance\cleanup-cache.js"
)

:layer1_done
echo [DONE] Layer 1 da san sang!
if "%NO_PAUSE%"=="0" pause
exit /b 0
