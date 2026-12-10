@echo off
title LuminaNovel - Cap quyen Chu so huu
color 0E

echo.
echo  ======================================================
echo     DANG NANG CAP TAI KHOAN LEN CHU SO HUU (OWNER)
echo  ======================================================
echo.

cd /d "%~dp0..\.."

:: Thuc thi script bang tsx
call npx tsx --env-file=.env scripts/db/elevate.ts

echo.
echo Nhap mot phim bat ky de thoat...
pause > nul
