@echo off
chcp 65001 >nul
title Lumina - Layer 6: Local Anime Comic Renderer (Animagine XL 4.0 + IP-Adapter RTX 4060)

set "VENV_PY=D:\MyLocalAIGateway\venv_comic\Scripts\python.exe"
set "SERVER_PY=D:\MyLocalAIGateway\comic_renderer\server.py"
set "HF_HOME=D:\MyLocalAIGateway\models\comic\hf_cache"
set "LUMINA_COMIC_MODEL_DIR=D:\MyLocalAIGateway\models\comic"

echo ============================================================================
echo   LAYER 6: LUMINA LOCAL COMIC RENDERER (RTX 4060 8GB - O D)
echo   Model : Animagine XL 4.0 (FP16) + IP-Adapter Plus SDXL khoa khuon mat
echo   API   : http://127.0.0.1:8002
echo ============================================================================
echo.

if not exist "%VENV_PY%" (
    echo [LOI] Chua tim thay moi truong Python tai %VENV_PY%
    pause
    exit /b 1
)

if not exist "%SERVER_PY%" (
    echo [LOI] Chua tim thay server tai %SERVER_PY%
    pause
    exit /b 1
)

cd /d "D:\MyLocalAIGateway\comic_renderer"
"%VENV_PY%" "%SERVER_PY%"
pause
