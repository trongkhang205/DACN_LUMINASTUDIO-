$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
Set-Location -LiteralPath $root

Write-Host "========================================================================" -ForegroundColor Magenta
Write-Host "   LUMINA NOVEL - CAP NHAT VA PHAT HANH BAN MOI (1-CLICK DEPLOY)" -ForegroundColor White
Write-Host "========================================================================" -ForegroundColor Magenta

Write-Host "`n[1/5] Dang tat he thong hien tai va xa VRAM an toan..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $PSScriptRoot 'lumina.ps1') stop
if ($LASTEXITCODE -ne 0) { throw "Loi khi tat he thong (exit $LASTEXITCODE)" }

Write-Host "`n[2/5] Dang sao luu an toan SQL Server + thu muc uploads..." -ForegroundColor Cyan
$py = Join-Path $root 'ai-service\venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $py)) { $py = 'python' }
& $py -B (Join-Path $PSScriptRoot 'lumina_backup.py') --backup
if ($LASTEXITCODE -ne 0) { throw "Sao luu that bai (exit $LASTEXITCODE) - DUNG PHAT HANH DE BAO TOAN DU LIEU!" }

Write-Host "`n[3/5] Dang ap dung migration idempotent V39 va doi chieu 2 bo Demo..." -ForegroundColor Cyan
& node (Join-Path $PSScriptRoot 'apply_v39_migrations.mjs')
if ($LASTEXITCODE -ne 0) { throw "Migration that bai (exit $LASTEXITCODE)" }

Write-Host "`n[4/5] Dang sinh Prisma Client va dong goi ban build Production (.next)..." -ForegroundColor Cyan
& npx.cmd prisma generate
if ($LASTEXITCODE -ne 0) { throw "prisma generate that bai (exit $LASTEXITCODE)" }
if (Test-Path -LiteralPath (Join-Path $root '.next')) {
    $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
    $stash = Join-Path $root "backups\service\next-prev-$stamp"
    try {
        Move-Item -LiteralPath (Join-Path $root '.next') -Destination $stash -Force
        Write-Host "[OK] Da chuyen .next cu sang $stash" -ForegroundColor DarkGray
    } catch {
        Remove-Item -LiteralPath (Join-Path $root '.next') -Recurse -Force -ErrorAction SilentlyContinue
    }
}
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "npm run build that bai (exit $LASTEXITCODE)" }

Write-Host "`n[5/5] Dang khoi dong lai he thong tren ban build moi..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $PSScriptRoot 'lumina.ps1') start
if ($LASTEXITCODE -ne 0) { throw "Khoi dong he thong that bai (exit $LASTEXITCODE)" }
Start-Sleep -Seconds 6
& powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $PSScriptRoot 'lumina_dashboard.ps1') -Once

Write-Host "`n[HOAN TAT] He thong da len ban V39.1 moi nhat tai http://localhost:3000" -ForegroundColor Green
