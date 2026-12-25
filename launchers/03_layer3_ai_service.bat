@echo off
chcp 65001 > nul
setlocal

for %%I in ("%~dp0..") do set "APP_ROOT=%%~fI"
set "PY_EXE=%APP_ROOT%\ai-service\venv\Scripts\python.exe"

title Lumina Layer 3 - Python AI Microservice (:8001)
echo ==========================================================
echo   [LAYER 3/4] PYTHON AI SERVICE (:8001)
echo   Manga ONNX/LaMa GPU + Kokoro-VI TTS CPU + Crawler
echo ==========================================================

if not exist "%PY_EXE%" (
    echo [ERROR] Khong tim thay Python venv tai: %PY_EXE%
    pause
    exit /b 1
)

cd /d "%APP_ROOT%\ai-service"
:ai_loop
echo [AI] Dang khoi dong FastAPI AI Service tai http://127.0.0.1:8001/health ...
"%PY_EXE%" -m uvicorn main:app --host 127.0.0.1 --port 8001
echo [AI] Server vua dung. Tu dong khoi dong lai sau 2 giay (nhan Ctrl+C de thoat)...
timeout /t 2 /nobreak >nul
goto :ai_loop
