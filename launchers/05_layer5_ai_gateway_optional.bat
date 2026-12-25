@echo off
chcp 65001 > nul
setlocal

set "GW_ROOT=D:\MyLocalAIGateway"
set "GW_PY=%GW_ROOT%\venv_gateway\Scripts\python.exe"

title Lumina Layer 5 (Optional) - MyLocalAIGateway (:8000)
echo ==========================================================
echo   [LAYER 5 - TUY CHON] MY LOCAL AI GATEWAY (:8000)
echo   Swagger Docs: http://127.0.0.1:8000/docs
echo ==========================================================

if not exist "%GW_PY%" (
    echo [ERROR] Khong tim thay venv_gateway tai: %GW_PY%
    pause
    exit /b 1
)

cd /d "%GW_ROOT%"
"%GW_PY%" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
pause
exit /b 0
