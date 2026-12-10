@echo off
chcp 65001 > nul
title Lumina Studio - Cap nhat CSDL SQL Server
color 0b
cls

for %%I in ("%~dp0..\..") do set "ROOT_DIR=%%~fI"

echo ==========================================================
echo    CAP NHAT DATABASE CHO LUMINA STUDIO (SQL SERVER)
echo    May chu: DESKTOP-01UO5CO
echo ==========================================================
echo.
echo Dang chay file2_add_manga_studio_tables.sql va file3_add_glossary_and_logs.sql...
echo.

sqlcmd -E -S "DESKTOP-01UO5CO" -i "%ROOT_DIR%\database\file2_add_manga_studio_tables.sql"
sqlcmd -E -S "DESKTOP-01UO5CO" -i "%ROOT_DIR%\database\file3_add_glossary_and_logs.sql"

echo.
echo ==========================================================
echo [XONG] Da cap nhat cac bang cho Lumina Studio thanh cong!
echo ==========================================================
echo.
pause
