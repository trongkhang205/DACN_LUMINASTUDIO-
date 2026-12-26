@echo off
chcp 65001 >nul
title LuminaNovel - Bang Trang Thai He Thong
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\windows\lumina_open_split.ps1"
