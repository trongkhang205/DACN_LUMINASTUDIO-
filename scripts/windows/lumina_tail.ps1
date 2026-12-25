param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('web', 'ai', 'renderer', 'worker')]
    [string]$Service
)
$ErrorActionPreference = 'SilentlyContinue'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$logDir = Join-Path $root 'backups\service'
$registry = Join-Path $logDir 'processes.json'

$titles = @{
    web      = '1. WEB NEXT.JS (:3000) - API & Ket qua tra ve'
    ai       = '2. AI SERVICE (:8001) - OCR / Dich / TTS'
    renderer = '3. COMIC RENDERER (:8002) - Animagine XL 4.0 GPU'
    worker   = '4. WORKER CHAP (BG) - Hang doi & Checkpoint'
}
$colors = @{
    web      = 'Cyan'
    ai       = 'Green'
    renderer = 'Magenta'
    worker   = 'Yellow'
}

$Host.UI.RawUI.WindowTitle = $titles[$Service]
Write-Host "==============================================================" -ForegroundColor $colors[$Service]
Write-Host "  $($titles[$Service])" -ForegroundColor White
Write-Host "==============================================================" -ForegroundColor $colors[$Service]

$currentRun = ''
$outOffset = 0L
$errOffset = 0L

while ($true) {
    $runId = ''
    if (Test-Path -LiteralPath $registry) {
        try {
            $state = Get-Content -LiteralPath $registry -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($state -and $state.run) { $runId = [string]$state.run }
        } catch {}
    }

    if ($runId -and $runId -ne $currentRun) {
        $currentRun = $runId
        $outOffset = 0L
        $errOffset = 0L
        Write-Host "`n[$(Get-Date -Format 'HH:mm:ss')] Dang theo doi phien: $currentRun" -ForegroundColor DarkGray
    }

    if ($currentRun) {
        $outFile = Join-Path $logDir "$Service-$currentRun.out"
        $errFile = Join-Path $logDir "$Service-$currentRun.err"

        if (Test-Path -LiteralPath $outFile) {
            try {
                $fs = [System.IO.File]::Open($outFile, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
                try {
                    if ($fs.Length -lt $outOffset) { $outOffset = 0L }
                    if ($fs.Length -gt $outOffset) {
                        $null = $fs.Seek($outOffset, [System.IO.SeekOrigin]::Begin)
                        $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
                        $chunk = $sr.ReadToEnd()
                        $outOffset = $fs.Position
                        foreach ($line in ($chunk -split "`r?`n")) {
                            if ($line.Trim() -ne '') {
                                Write-Host $line -ForegroundColor Gray
                            }
                        }
                    }
                } finally { $fs.Dispose() }
            } catch {}
        }

        if (Test-Path -LiteralPath $errFile) {
            try {
                $fs = [System.IO.File]::Open($errFile, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
                try {
                    if ($fs.Length -lt $errOffset) { $errOffset = 0L }
                    if ($fs.Length -gt $errOffset) {
                        $null = $fs.Seek($errOffset, [System.IO.SeekOrigin]::Begin)
                        $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
                        $chunk = $sr.ReadToEnd()
                        $errOffset = $fs.Position
                        foreach ($line in ($chunk -split "`r?`n")) {
                            if ($line.Trim() -ne '') {
                                $clr = if ($line -match 'ERROR|Traceback|HTTP 4\d\d|HTTP 5\d\d|Exception|Failed') { 'Red' } else { 'DarkYellow' }
                                Write-Host $line -ForegroundColor $clr
                            }
                        }
                    }
                } finally { $fs.Dispose() }
            } catch {}
        }
    }

    Start-Sleep -Milliseconds 700
}
