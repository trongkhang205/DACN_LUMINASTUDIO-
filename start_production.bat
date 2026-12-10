@echo off
chcp 65001 > nul
setlocal

if "%~1"=="--ai" goto :run_ai
if "%~1"=="--web" goto :run_web

title Lumina Studio - Production Server Launcher
echo ==========================================================
echo   LUMINA STUDIO - PRODUCTION LAUNCHER (AUTO-RESTART)
echo   Web: http://localhost:3000  ^|  AI: http://127.0.0.1:8001
echo ==========================================================
echo.

REM 1. Don cache cu (>14 ngay / >2GB / manga pre-V16) truoc khi khoi dong (~90ms)
"C:\Program Files\nodejs\node.exe" "%~dp0scripts\maintenance\cleanup-cache.js"

REM 1b. [V23-HybridGroqOllama] Tu dong bat Ollama API chay ngam 100% an cua so (khong pop-up GUI!)
curl.exe -sf --max-time 1 http://127.0.0.1:11434/api/tags >nul 2>&1
if errorlevel 1 (
    if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" (
        echo [OK] Dang kich hoat Ollama Local AI chay ngam ^(RTX 4060^)...
        powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath \"$env:LOCALAPPDATA\Programs\Ollama\ollama.exe\" -ArgumentList 'serve' -WindowStyle Hidden"
    )
)

REM 2. Khoi dong SONG SONG ca 2 server cung luc (Web ~0.5s, AI ~4s -> tong chi ~4-5 giay!)
echo [OK] Dang khoi dong song song AI Service (:8001) va Web App (:3000)...
start "Lumina AI Service (:8001)" cmd /k ""%~f0" --ai"
start "Lumina Web Production (:3000)" cmd /k ""%~f0" --web"

REM 3. Cho Web (:3000) va AI (:8001) san sang (toi da 15 giay, khong dung ngoac trong if de tranh loi CMD!)
set WAIT_SEC=0
:wait_ready
curl.exe -sf --max-time 1 http://127.0.0.1:8001/health >nul 2>&1
if errorlevel 1 goto :wait_next
curl.exe -sf --max-time 1 http://127.0.0.1:3000/login >nul 2>&1
if errorlevel 1 goto :wait_next
echo [OK] Ca 2 server da SAN SANG trong %WAIT_SEC% giay!
goto :open_browser

:wait_next
if %WAIT_SEC% GEQ 15 goto :wait_timeout
set /a WAIT_SEC+=1
ping -n 2 127.0.0.1 >nul
goto :wait_ready

:wait_timeout
echo [CANH BAO] Mot trong 2 server van dang nap model trong nen, dang mo trinh duyet...

:open_browser
echo.
echo [OK] 2 cua so server dang chay:
echo      - Lumina AI Service : http://127.0.0.1:8001/health
echo      - Lumina Web App    : http://localhost:3000
echo.
start "" "http://localhost:3000"
echo (De tat server: chi can dong 2 cua so "Lumina AI Service" va "Lumina Web Production")
pause
exit /b 0

:run_ai
title Lumina AI Service (:8001)
cd /d "%~dp0ai-service"
:ai_loop
echo [AI] Dang khoi dong FastAPI AI Service tai http://127.0.0.1:8001 ...
"%~dp0ai-service\venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8001
echo [AI] Server vua dung. Tu dong khoi dong lai sau 2 giay...
timeout /t 2 /nobreak >nul
goto :ai_loop

:run_web
title Lumina Web Production (:3000)
cd /d "%~dp0"
:web_loop
echo [WEB] Dang khoi dong Next.js Production tai http://localhost:3000 ...
"C:\Program Files\nodejs\node.exe" "%~dp0node_modules\next\dist\bin\next" start -H 127.0.0.1 -p 3000
echo [WEB] Server vua dung. Tu dong khoi dong lai sau 2 giay...
timeout /t 2 /nobreak >nul
goto :web_loop
