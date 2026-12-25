param([switch]$LogsOnly)
$ErrorActionPreference = 'SilentlyContinue'
$dash = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'lumina_dashboard.ps1')).Path
$tail = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'lumina_tail.ps1')).Path
$ps = 'powershell.exe'

$wt = Get-Command wt.exe -ErrorAction SilentlyContinue
if ($wt) {
    # Open 1 clean Windows Terminal: Tab 1 = Dashboard (unless -LogsOnly), Tab 2 = 2x2 split panes for Web / AI / Renderer / Worker
    $argList = @()
    if (-not $LogsOnly) {
        $argList += @('new-tab', '--title', 'Tong Quan He Thong', $ps, '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $dash, ';')
    }
    $argList += @(
        'new-tab', '--title', 'Live Logs (4 Khung)', $ps, '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $tail, '-Service', 'web', ';',
        'split-pane', '-V', '--title', 'AI Service :8001', $ps, '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $tail, '-Service', 'ai', ';',
        'move-focus', 'left', ';',
        'split-pane', '-H', '--title', 'Renderer :8002', $ps, '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $tail, '-Service', 'renderer', ';',
        'move-focus', 'right', ';',
        'split-pane', '-H', '--title', 'Worker Chap', $ps, '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $tail, '-Service', 'worker'
    )
    Start-Process -FilePath $wt.Source -ArgumentList $argList
} else {
    if (-not $LogsOnly) {
        Start-Process $ps -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $dash)
    }
    foreach ($svc in @('web', 'ai', 'renderer', 'worker')) {
        Start-Process $ps -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $tail, '-Service', $svc)
    }
}
