param([switch]$Once, [switch]$Snapshot)
if (!$Once -and !$Snapshot) {
    & (Join-Path $PSScriptRoot 'lumina_open_split.ps1')
    return
}
$ErrorActionPreference = 'Stop'
$logDir = Join-Path $PSScriptRoot '..\..\backups\service'
$state = $null
try { $state = Get-Content -LiteralPath (Join-Path $logDir 'processes.json') -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
$ports = @()
try { $ports = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port } catch { $ports = $null }

function Get-LuminaHealth($port, $path) {
    if ($null -ne $ports -and $ports -notcontains $port) { return }
    try { Invoke-RestMethod -Uri "http://127.0.0.1:$port/$path" -TimeoutSec 3 -MaximumRedirection 0 } catch { return }
}
function Format-LuminaFlag($value) {
    if ($null -eq $value) { return '—' }
    if ($value) { return 'Có' }
    return 'Không'
}
function Get-LuminaRow($name, $key, $port, $probe, $detail) {
    $entry = if ($key -eq 'parent') { $state.parent } elseif ($key) { $state.children.$key }
    $proc = $null
    if ($entry.pid) {
        try {
            $candidate = Get-Process -Id $entry.pid
            if ($candidate.StartTime.ToUniversalTime().Ticks.ToString() -eq $entry.started -and $candidate.Path -eq $entry.path) {
                $proc = $candidate
            }
        } catch {}
    }
    $status = 'Đã tắt'
    if (!$port) {
        if ($proc) { $status = 'Đang chạy' }
    } elseif ($probe) { $status = 'Phản hồi' }
    elseif ($ports -contains $port) { $status = if ($key -eq 'relay') { 'Mở cổng' } else { 'Chưa xác nhận' } }
    elseif ($proc) { $status = 'Chờ mở cổng' }
    elseif ($null -eq $ports) { $status = 'Chưa rõ' }
    [pscustomobject]@{
        Name=$name
        Port=if ($port) { "$port" } else { '—' }
        Status=$status
        Process=if ($proc) { "$($proc.Id)   /   $([math]::Round($proc.WorkingSet64 / 1MB)) MB" } else { '—' }
        Detail=$detail
    }
}

$cpu = $ram = $gpu = 'Chưa có số liệu'
try {
    $os = Get-CimInstance Win32_OperatingSystem
    $total = $os.TotalVisibleMemorySize
    $used = $total - $os.FreePhysicalMemory
    $ram = '{0:N1} / {1:N1} GB ({2:N0}%)' -f ($used/1MB), ($total/1MB), ($used*100/$total)
    $load = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
    if ($null -ne $load) { $cpu = '{0:N0}%' -f $load }
} catch {}
try {
    # No console window for the periodic NVIDIA query.
    $exe = (Get-Command nvidia-smi.exe).Source
    $info = [Diagnostics.ProcessStartInfo]::new($exe,'--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw --format=csv,noheader,nounits')
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $query = [Diagnostics.Process]::Start($info)
    try {
        if (!$query.WaitForExit(2500)) { $query.Kill() }
        elseif ($query.ExitCode -eq 0) {
            $v = $query.StandardOutput.ReadLine() -split ',\s*'
            if ($v.Count -eq 6) { $gpu = '{0}   •   {1}%   •   VRAM {2} / {3} MiB   •   {4} °C   •   {5} W' -f $v }
        }
    } finally { $query.Dispose() }
} catch {}
$web = Get-LuminaHealth 3000 'api/health'
$ai = Get-LuminaHealth 8001 'health'
$ren = Get-LuminaHealth 8002 'health'
$ollama = Get-LuminaHealth 11434 'api/ps'
$db = $web.services.database
$c = $web.capabilities
$pending = Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Lumina\gpu\ollama.pending')
$rows = @(
    Get-LuminaRow 'Web · Next.js' web 3000 $web $(if ($web) { "Đã chạy $([timespan]::FromSeconds($web.uptimeSec))   •   Đọc $(Format-LuminaFlag $c.read)   Dịch $(Format-LuminaFlag $c.translate)   Vẽ $(Format-LuminaFlag $c.render)   AI local $(Format-LuminaFlag $c.localAI)" })
    Get-LuminaRow 'AI · OCR / TTS' ai 8001 $ai $(if ($ai) { "Kokoro sẵn sàng $(Format-LuminaFlag $ai.engines.kokoro_vi_tts_ready)   •   Đã nạp detector $(Format-LuminaFlag $ai.engines.manga_detector_loaded)   •   Số khóa Gemini $($ai.gemini_keys_pool) / Groq $($ai.groq_keys_pool)" })
    Get-LuminaRow 'Vẽ truyện' renderer 8002 $ren $(if ($ren) { "$($ren.model)   •   $($ren.placement_mode)   •   Đã nạp $(Format-LuminaFlag $ren.pipeline_loaded)" })
    Get-LuminaRow 'Ollama' ollama 11434 $ollama $(if ($ollama.models.Count) { $ollama.models.name -join ', ' } elseif ($ollama) { 'Chưa nạp model' })
    Get-LuminaRow 'SQL Server' '' 1433 $db.online $(if ($db.online) { "Truy vấn từ Web   •   $($db.latencyMs) ms" } else { 'Chưa xác minh kết nối từ Web' })
    Get-LuminaRow 'GPU Relay' relay 18093 $null "Có tệp ollama.pending   •   $(Format-LuminaFlag $pending)"
    Get-LuminaRow 'Worker' worker 0 $null 'Xử lý chương và checkpoint'
    Get-LuminaRow 'Supervisor' parent 0 $null "Phiên ghi nhận   $($state.run)"
)
$sample = [pscustomobject]@{ Time=(Get-Date -Format 'HH:mm:ss'); CPU=$cpu; RAM=$ram; GPU=$gpu; Rows=$rows }
if ($Snapshot) { return $sample }
"Luc $($sample.Time)   CPU $cpu   RAM $ram"
"GPU $gpu"
$rows | Format-Table -AutoSize -Wrap
"Logs: $logDir"
