$ErrorActionPreference='Stop'
$base=(Resolve-Path -LiteralPath 'backups').Path
$testRoot=Join-Path $base ('supervisor-'+[guid]::NewGuid())
$target=Join-Path $testRoot 'scripts\windows'
[void][IO.Directory]::CreateDirectory($target)
[void][IO.Directory]::CreateDirectory((Join-Path $testRoot '.next'))
[IO.File]::WriteAllText((Join-Path $testRoot '.next\BUILD_ID'),'fixture')
$source=Get-Content -LiteralPath 'scripts\windows\lumina.ps1' -Raw -Encoding UTF8
$start=$source.IndexOf('$services=[ordered]@{}')
$end=$source.IndexOf('$children=@{}')
if($start -lt 0 -or $end -le $start){throw 'Cannot isolate launcher'}
$script=Join-Path $target 'lumina.ps1'
$fixture='$services=[ordered]@{web=@($node,"fake.cjs",$root,0)}'
$isolated=$source.Substring(0,$start)+$fixture+[Environment]::NewLine+$source.Substring($end)
$isolated=$isolated.Replace('Local\LuminaProductionSupervisor','Local\LuminaTest'+[guid]::NewGuid())
if($isolated.Contains('uvicorn') -or $isolated.Contains('next start') -or $isolated.Contains('serve''')){throw 'Isolation failed'}
Set-Content -LiteralPath $script -Value $isolated -Encoding UTF8
Set-Content -LiteralPath (Join-Path $testRoot 'fake.cjs') -Value 'setInterval(()=>{},500)' -Encoding ASCII
$ps=Join-Path $PSHOME 'powershell.exe'
$registry=Join-Path $testRoot 'backups\service\processes.json'
function Wait-LuminaTestChild($previous) {
    for($i=0;$i -lt 50;$i++){
        Start-Sleep -Milliseconds 300
        if(Test-Path -LiteralPath $registry){
            $child=(Get-Content -Raw -Encoding UTF8 -LiteralPath $registry | ConvertFrom-Json).children.web
            if($child -and $child.pid -ne $previous){
                $proc=Get-Process -Id $child.pid
                if($proc.StartTime.ToUniversalTime().Ticks.ToString() -ne $child.started -or $proc.Path -ne $child.path){throw 'Process identity mismatch'}
                return $proc
            }
        }
    }
    throw "No test child. See $testRoot"
}
try {
    & $ps -NoProfile -ExecutionPolicy RemoteSigned -File $script start
    $first=Wait-LuminaTestChild 0
    $first.Kill()
    $first.WaitForExit()
    $second=Wait-LuminaTestChild $first.Id
    Write-Output "Restarted fixture $($first.Id) -> $($second.Id)"
} finally {
    & $ps -NoProfile -ExecutionPolicy RemoteSigned -File $script stop
}
if(!$second.HasExited){throw 'Fixture child still running'}
Write-Output 'PASS: identity, restart, stop'
