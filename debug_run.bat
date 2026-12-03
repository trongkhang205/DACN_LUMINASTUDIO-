@echo off
chcp 65001 > nul
echo Dang kiem tra loi he thong...
echo ---------------------------------------

:: Thu chay lenh node don gian
echo Kiem tra Node.js:
node -v
if %errorlevel% neq 0 (
    echo [LOI] May ban chua cai Node.js hoac chua cho vao bien Path!
    pause
    exit
)

:: Xoa cache .next bi xung dot junction neu co
echo Dang kiem tra va don dep cache .next truoc khi khoi dong...
if exist .next rmdir /s /q .next >nul 2>&1

:: Thu chay dev
echo Dang thu kich hoat Server (Turbopack)...
call npm run dev
if %errorlevel% neq 0 (
    echo.
    echo ----------------------------------------------------
    echo [THONG BAO] Neu gap loi Turbopack tren Windows, thu chay bang Webpack:
    echo npm run dev:webpack
    echo ----------------------------------------------------
)

echo ---------------------------------------
pause
