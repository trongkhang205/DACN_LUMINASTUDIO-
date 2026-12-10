@echo off
echo ===================================================
echo   LUMINA NOVEL - DATABASE MANAGER (PRISMA STUDIO)
echo ===================================================
echo.
echo Dang khoi dong cong cu quan ly co so du lieu...
echo Vui long doi trong giay lat, trinh duyet cua ban se tu dong mo len.
echo De tat cong cu nay, hay an Ctrl + C sau do chon Y, hoac dong cua so nay.
echo.
cd /d "%~dp0..\.."
npx prisma studio
pause
