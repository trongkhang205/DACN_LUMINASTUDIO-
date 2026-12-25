@echo off
chcp 65001 > nul
setlocal

set "NO_PAUSE=0"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"

set "OLLAMA_EXE=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"
set "OLLAMA_HOST=127.0.0.1:11434"
set "OLLAMA_MODELS=D:\MyLocalAIGateway\models\ollama"
set "OLLAMA_NUM_PARALLEL=2"
set "OLLAMA_MAX_LOADED_MODELS=1"
set "OLLAMA_KEEP_ALIVE=3m"
set "OLLAMA_FLASH_ATTENTION=1"
set "OLLAMA_KV_CACHE_TYPE=q8_0"

title Lumina Layer 2 - Ollama Local AI (lumina-story:4b v2.1)
echo ==========================================================
echo   [LAYER 2] MODEL AI LOCAL (OLLAMA :11434 - O DIA D)
echo   Model chinh: lumina-story:4b v2.1 ^| Parallel: 2 slots ^| Keep-Alive: 3m
echo ==========================================================

curl.exe -sf --max-time 2 http://127.0.0.1:11434/api/tags | findstr /I "lumina-story:4b" >nul 2>&1
if not errorlevel 1 goto :ollama_ready

echo [INFO] Dang khoi dong Ollama dung kho D:\MyLocalAIGateway\models\ollama ...
taskkill /F /IM ollama.exe >nul 2>&1
taskkill /F /IM "ollama app.exe" >nul 2>&1
ping -n 2 127.0.0.1 >nul

if not exist "%OLLAMA_EXE%" goto :ollama_missing
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '%OLLAMA_EXE%' -ArgumentList 'serve' -WindowStyle Hidden"

set WAIT_OL=0
:wait_ollama
curl.exe -sf --max-time 2 http://127.0.0.1:11434/api/tags | findstr /I "lumina-story:4b" >nul 2>&1
if not errorlevel 1 goto :ollama_ready
if %WAIT_OL% GEQ 12 goto :ollama_fail
set /a WAIT_OL+=1
ping -n 2 127.0.0.1 >nul
goto :wait_ollama

:ollama_ready
echo [OK] Ollama :11434 va model lumina-story:4b da SAN SANG (lazy load tiet kiem RAM/VRAM).
where nvidia-smi >nul 2>&1
if not errorlevel 1 nvidia-smi --query-gpu=name,memory.used,memory.total,utilization.gpu --format=csv,noheader
echo [DONE] Layer 2 da san sang!
if "%NO_PAUSE%"=="0" pause
exit /b 0

:ollama_missing
echo [ERROR] Khong tim thay Ollama tai %OLLAMA_EXE%
if "%NO_PAUSE%"=="0" pause
exit /b 1

:ollama_fail
echo [ERROR] Ollama khong phan hoi hoac chua co lumina-story:4b trong kho o D!
if "%NO_PAUSE%"=="0" pause
exit /b 1
