param([switch]$LogsOnly, [switch]$Classic)
$ErrorActionPreference = 'Stop'
if (!$Classic) {
    $terminal = Get-Command wt.exe -ErrorAction SilentlyContinue
    $node = (Get-Command node.exe).Source
    $scriptPath = Join-Path $PSScriptRoot 'lumina-terminal.mjs'
    $options = @()
    if ($LogsOnly) { $options += '--logs' }
    if ($terminal) {
        try {
            & $terminal.Source -w new --maximized new-tab --title Lumina $node $scriptPath @options
            if ($LASTEXITCODE -eq 0) { return }
        } catch { Write-Warning 'Windows Terminal unavailable. Using current console.' }
    }
    & $node $scriptPath @options
    exit $LASTEXITCODE
}
$monitor = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'lumina_monitor.ps1')).Path
$arguments = '-NoProfile -STA -ExecutionPolicy RemoteSigned -File "' + $monitor + '"'
if ($LogsOnly) { $arguments += ' -LogsOnly' }
Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $arguments -WindowStyle Hidden
