@echo off
chcp 65001 > nul
title Lumina Studio - Sao luu Database & Anh Uploads
setlocal

for %%I in ("%~dp0..\..") do set "ROOT_DIR=%%~fI"
set "BACKUP_DIR=%ROOT_DIR%\backups"
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"

for /f "tokens=2 delims==" %%I in ('wmic os get localdatetime /value') do set "dt=%%I"
set "STAMP=%dt:~0,8%_%dt:~8,6%"
set "BAK_FILE=%BACKUP_DIR%\LuminaNovel_%STAMP%.bak"
set "ZIP_FILE=%BACKUP_DIR%\LuminaUploads_%STAMP%.zip"

echo ==========================================================
echo   SAO LUU CO SO DU LIEU & ANH UPLOADS - LUMINA STUDIO
echo ==========================================================
echo [1/2] Sao luu SQL Server: %BAK_FILE%
echo.

sqlcmd -E -S "DESKTOP-01UO5CO" -Q "BACKUP DATABASE [LuminaNovel] TO DISK = N'%BAK_FILE%' WITH NOFORMAT, INIT, NAME = N'LuminaNovel-Full Backup', SKIP, STATS = 25;"

if %errorlevel% equ 0 (
    echo [OK] Sao luu SQL thanh cong! Giu lai 7 ban .bak gan nhat...
    powershell -NoProfile -Command "Get-ChildItem '%BACKUP_DIR%\LuminaNovel_*.bak' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 7 | Remove-Item -Force"
) else (
    echo [LOI] Khong the sao luu SQL Server. Hay kiem tra SQL Server dang chay!
)

echo.
echo [2/2] Sao luu thu muc anh public\uploads (bo qua cache): %ZIP_FILE%
powershell -NoProfile -Command "$src = Join-Path '%ROOT_DIR%' 'public\uploads'; if (Test-Path $src) { $items = Get-ChildItem $src -Recurse -File | Where-Object { $_.FullName -notmatch '\\cache\\' }; if ($items.Count -gt 0) { Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip = [System.IO.Compression.ZipFile]::Open('%ZIP_FILE%', 'Create'); foreach ($f in $items) { $rel = $f.FullName.Substring($src.Length + 1); [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $rel, 'Optimal') | Out-Null }; $zip.Dispose(); Write-Output ('[OK] Da nen ' + $items.Count + ' file anh thanh cong!') } else { Write-Output '[INFO] Khong co file anh nao de sao luu.' } }; Get-ChildItem '%BACKUP_DIR%\LuminaUploads_*.zip' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -Skip 7 | Remove-Item -Force"

echo.
echo ==========================================================
echo   HOAN TAT SAO LUU AN TOAN!
echo ==========================================================
pause
