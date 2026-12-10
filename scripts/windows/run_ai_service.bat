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

cd /d "%~dp0..\..\ai-service"

echo [1/2] Kiem tra va cai dat thu vien Python neu can...
"%~dp0..\..\ai-service\venv\Scripts\python.exe" -m pip install -r requirements.txt --quiet

echo.
echo [2/2] Khoi dong AI Microservice tren http://localhost:8001 ...
"%~dp0..\..\ai-service\venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8001

pause
