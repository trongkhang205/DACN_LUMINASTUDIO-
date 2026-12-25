@echo off
setlocal
python -B "%~dp0lumina_backup.py" --backup %*
exit /b %errorlevel%
