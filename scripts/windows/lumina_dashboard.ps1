param([switch]$Once)
$ErrorActionPreference = 'SilentlyContinue'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$logDir = Join-Path $root 'backups\service'
$registry = Join-Path $logDir 'processes.json'

function Test-Port([int]$port) {
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    return [bool]($listeners | Where-Object Port -eq $port)
}

function Test-ProcAlive($entry) {
    if (!$entry -or !$entry.pid) { return $false }
    return [bool](Get-Process -Id $entry.pid -ErrorAction SilentlyContinue)
}

function Get-JsonSafe([string]$url, [int]$timeoutSec = 2) {
    try { return Invoke-RestMethod -Uri $url -TimeoutSec $timeoutSec } catch { return $null }
}

function Write-Row([string]$label, [string]$target, [bool]$ok, [string]$extra = '') {
    $padLabel = $label.PadRight(26)
    $padTarget = $target.PadRight(8)
    Write-Host -NoNewline "  $padLabel $padTarget "
    if ($ok) {
        Write-Host -NoNewline "[ DANG CHAY ] " -ForegroundColor Green
    } else {
        Write-Host -NoNewline "[  DA TAT   ] " -ForegroundColor Red
    }
    if ($extra) { Write-Host $extra -ForegroundColor Gray } else { Write-Host "" }
}

while ($true) {
    if (!$Once) { Clear-Host }
    $now = Get-Date -Format 'HH:mm:ss dd/MM/yyyy'
    $state = $null
    if (Test-Path -LiteralPath $registry) {
        try { $state = Get-Content -LiteralPath $registry -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
    }

    $supAlive = Test-ProcAlive $state.parent
    $workerAlive = Test-ProcAlive $state.children.worker
    $webHealth = if (Test-Port 3000) { Get-JsonSafe 'http://127.0.0.1:3000/api/health' 3 } else { $null }
    $aiHealth = if (Test-Port 8001) { Get-JsonSafe 'http://127.0.0.1:8001/health' 2 } else { $null }
    $renHealth = if (Test-Port 8002) { Get-JsonSafe 'http://127.0.0.1:8002/health' 2 } else { $null }
    $ollamaPs = if (Test-Port 11434) { Get-JsonSafe 'http://127.0.0.1:11434/api/ps' 2 } else { $null }

    $os = Get-CimInstance Win32_OperatingSystem
    $ramTotalMb = [math]::Round($os.TotalVisibleMemorySize / 1024)
    $ramFreeMb = [math]::Round($os.FreePhysicalMemory / 1024)
    $ramUsedMb = $ramTotalMb - $ramFreeMb
    $ramPct = if ($ramTotalMb -gt 0) { [math]::Round(($ramUsedMb / $ramTotalMb) * 100) } else { 0 }
    $cpuPct = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average

    $uptimeStr = if ($webHealth -and $webHealth.uptimeSec) {
        $ts = [TimeSpan]::FromSeconds([int]$webHealth.uptimeSec)
        "{0:D2}h:{1:D2}m:{2:D2}s" -f [int]$ts.TotalHours, $ts.Minutes, $ts.Seconds
    } else { "-" }

    Write-Host "==============================================================================" -ForegroundColor Magenta
    Write-Host "  LUMINA NOVEL & CREATIVE STUDIO - GIAM SAT TOAN BO THONG SO HE THONG" -ForegroundColor White
    Write-Host "  Cap nhat: $now   |   Uptime Web: $uptimeStr" -ForegroundColor DarkGray
    Write-Host "==============================================================================" -ForegroundColor Magenta

    Write-Row "Supervisor (Quan ly nen)" "PID" $supAlive ($(if ($supAlive) { "PID $($state.parent.pid)" } else { "Chua bat" }))
    Write-Host "------------------------------------------------------------------------------" -ForegroundColor DarkGray
    $webExtra = if ($webHealth) { "http://localhost:3000 | SQL $($webHealth.services.database.latencyMs)ms | PID $($state.children.web.pid)" } else { "http://localhost:3000" }
    $aiExtra = if ($aiHealth) { "TTS:$($aiHealth.engines.kokoro_vi_tts_ready) | OCR:$($aiHealth.engines.manga_detector_loaded) | Keys G:$($aiHealth.gemini_keys_pool)/Q:$($aiHealth.groq_keys_pool)" } else { "OCR + LaMa + Kokoro-VI" }
    $renExtra = if ($renHealth) { "$($renHealth.model) | Mode:$($renHealth.placement_mode) | Loaded:$($renHealth.pipeline_loaded) | $($renHealth.gpu_temp_c)C" } else { "Animagine XL 4.0 GPU" }
    $olModels = @($ollamaPs.models | ForEach-Object { if ($_.name) { $_.name } else { $_.model } })
    $olExtra = if ($olModels.Count -gt 0) { "Dang nap VRAM: $($olModels -join ', ')" } else { "San sang (IDLE 0 MB VRAM)" }

    Write-Row "1. Web Next.js (Chinh)" ":3000" (Test-Port 3000) $webExtra
    Write-Row "2. AI Service (OCR/TTS)" ":8001" (Test-Port 8001) $aiExtra
    Write-Row "3. Comic Renderer (SDXL)" ":8002" (Test-Port 8002) $renExtra
    Write-Row "4. Ollama GPU Relay" ":18093" (Test-Port 18093) "Khoa GPU chong xung dot"
    Write-Row "5. Ollama Local LLM" ":11434" (Test-Port 11434) $olExtra
    Write-Row "6. Worker San Xuat Chap" "BG" $workerAlive ($(if ($workerAlive) { "PID $($state.children.worker.pid)" } else { "Hang doi nen" }))
    Write-Row "7. SQL Server Database" ":1433" (Test-Port 1433) ($(if ($webHealth.services.database.online) { "ONLINE ($($webHealth.services.database.latencyMs) ms) - LuminaNovel" } else { "Database: LuminaNovel" }))

    Write-Host "------------------------------------------------------------------------------" -ForegroundColor DarkGray
    if ($webHealth -and $webHealth.capabilities) {
        $c = $webHealth.capabilities
        Write-Host ("  Nang luc (Capabilities): Doc={0} | Dich={1} | VeGPU={2} | LocalAI={3}" -f $c.read, $c.translate, $c.render, $c.localAI) -ForegroundColor Cyan
    }

    $gpuPending = Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Lumina\gpu\ollama.pending')
    $gpuLockStr = if ($gpuPending) { "CANH BAO: ollama.pending dang ton tai!" } else { "SACH (Khong ket khoa)" }
    Write-Host ("  CPU: {0}%   |   RAM: {1}/{2} MB ({3}%)   |   Khoa GPU: {4}" -f ([math]::Round($cpuPct)), $ramUsedMb, $ramTotalMb, $ramPct, $gpuLockStr) -ForegroundColor White

    if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
        $gpu = (& nvidia-smi --query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw --format=csv,noheader 2>$null)
        if ($gpu) {
            Write-Host "  GPU: $gpu" -ForegroundColor Yellow
        }
    }

    Write-Host "------------------------------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host "  HOAT DONG MOI NHAT (Logs: $logDir)" -ForegroundColor DarkGray
    $runId = $state.run
    if ($runId) {
        foreach ($svc in @('renderer', 'web', 'ai')) {
            $errFile = Join-Path $logDir "$svc-$runId.err"
            if (Test-Path -LiteralPath $errFile) {
                $lastLine = (Get-Content -LiteralPath $errFile -Tail 10 | Where-Object { $_.Trim() -ne '' } | Select-Object -Last 1)
                if ($lastLine) {
                    $trim = if ($lastLine.Length -gt 66) { $lastLine.Substring(0, 66) + '...' } else { $lastLine }
                    Write-Host ("  [{0,-8}] {1}" -f $svc.ToUpper(), $trim) -ForegroundColor DarkGray
                }
            }
        }
    }
    Write-Host "==============================================================================" -ForegroundColor Magenta

    if ($Once) { break }
    Write-Host "  Tu dong lam moi moi 3 giay... (Ctrl+C hoac dong cua so de thoat, server van chay)" -ForegroundColor Yellow
    Start-Sleep -Seconds 3
}
