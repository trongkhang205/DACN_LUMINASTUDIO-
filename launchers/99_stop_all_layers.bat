@echo off
chcp 65001 > nul
setlocal

title Lumina Studio - Tat sach toan bo cac lop (0% GPU)
call "%~dp0..\stop_production.bat" %*
exit /b %errorlevel%
