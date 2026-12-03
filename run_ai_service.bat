@echo off
chcp 65001 > nul
title Lumina Studio - AI Translation Microservice
color 0a
cls

echo ==========================================================
echo    LUMINA STUDIO - AI TRANSLATION MICROSERVICE
echo    FastAPI Engine chay tren cong: 8001
echo ==========================================================
echo.

cd /d "%~dp0ai-service"

echo [1/2] Kiem tra va cai dat thu vien Python neu can...
python -m pip install -r requirements.txt --quiet

echo.
echo [2/2] Khoi dong AI Microservice tren http://localhost:8001 ...
python main.py

pause
