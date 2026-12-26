param([ValidateSet('start','supervise','stop','status')][string]$Action='status')
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$homeDir=Join-Path $root 'backups\service'
[void][IO.Directory]::CreateDirectory($homeDir)
$registry=Join-Path $homeDir 'processes.json'
function Get-LuminaIdentity($proc) {
    [ordered]@{pid=$proc.Id; started=$proc.StartTime.ToUniversalTime().Ticks.ToString(); path=$proc.Path}
}
function Test-LuminaOwner($entry) {
    if (!$entry) { return $false }
    $current=Get-Process -Id $entry.pid -ErrorAction SilentlyContinue
    if (!$current) { return $false }
    $id=Get-LuminaIdentity $current
    return ($id.started -eq $entry.started -and $id.path -eq $entry.path)
}
function Test-LuminaListener([int]$port) {
    return [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -eq $port)
}
$previous=if(Test-Path -LiteralPath $registry){ Get-Content -LiteralPath $registry -Raw -Encoding UTF8 | ConvertFrom-Json }
$alive=Test-LuminaOwner $previous.parent
if($Action -eq 'status'){
    [ordered]@{running=$alive;session=$previous} | ConvertTo-Json -Depth 5
    exit 0
}
if($Action -eq 'stop'){
    if(!$alive){ Write-Output 'No active Lumina supervisor. No process was stopped.'; exit 0 }
    $signal=Join-Path $homeDir ("stop-"+[guid]$previous.run)
    [IO.File]::WriteAllText($signal,'drain')
    $deadline=(Get-Date).AddSeconds(60)
    while((Test-LuminaOwner $previous.parent) -and (Get-Date) -lt $deadline){ Start-Sleep -Seconds 1 }
    if(Test-LuminaOwner $previous.parent){ Write-Warning 'Supervisor did not exit within 60s; check backups\service.' }
    if (Get-Command nvidia-smi -ErrorAction SilentlyContinue){ nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader }
    exit 0
}
if($alive){ Write-Output 'Lumina is already managed.'; exit 0 }
if($Action -eq 'start'){
    Start-Process -WindowStyle Hidden -FilePath (Join-Path $PSHOME 'powershell.exe') -WorkingDirectory $root -ArgumentList @('-NoProfile','-ExecutionPolicy','RemoteSigned','-File',('"'+$PSCommandPath+'"'),'supervise') -RedirectStandardError (Join-Path $homeDir 'supervisor.err') -RedirectStandardOutput (Join-Path $homeDir 'supervisor.out')
    Write-Output 'Starting Lumina on http://localhost:3000. Logs in backups\service.'
    exit 0
}
$mutex=[Threading.Mutex]::new($false,'Local\LuminaProductionSupervisor')
if(!$mutex.WaitOne(0)){exit 1}
$run=[guid]::NewGuid().ToString()
$env:LUMINA_STOP_FILE=Join-Path $homeDir ("stop-"+$run)
$env:LUMINA_RELAY_STOP=Join-Path $homeDir ("drain-relay-"+$run)
$env:LUMINA_MANAGED_WORKER='1'
$env:LUMINA_GPU_LOG=Join-Path $homeDir ("gpu-"+$run+".jsonl")
$env:OLLAMA_HOST='127.0.0.1:11434'
$env:OLLAMA_MODELS='D:\MyLocalAIGateway\models\ollama'
$env:OLLAMA_NUM_PARALLEL='1'
$env:OLLAMA_MAX_LOADED_MODELS='1'
$env:OLLAMA_FLASH_ATTENTION='1'
$env:OLLAMA_KV_CACHE_TYPE='q8_0'
$env:OLLAMA_BASE_URL='http://127.0.0.1:18093'
# Đọc COMIC_RENDERER_WORKERS từ .env nếu người dùng trỏ sang Cloud GPU (RunPod / Vast.ai).
# Tự động kiểm tra /health trong 3s: nếu RunPod đang bật -> dùng RunPod và tắt :8002 cục bộ;
# nếu RunPod đang Stop / tắt -> tự động quay về dùng RTX 4060 cục bộ (:8002) không cần sửa tay .env!
$configuredWorkers = ''
$envFile = Join-Path $root '.env'
if (Test-Path -LiteralPath $envFile) {
    foreach ($line in Get-Content -LiteralPath $envFile -ErrorAction SilentlyContinue) {
        if ($line -match '^\s*COMIC_RENDERER_WORKERS\s*=\s*(.+?)\s*$') {
            $configuredWorkers = $matches[1].Trim().Trim('"').Trim("'")
            break
        }
    }
}
$useRemoteRenderer = $false
if ($configuredWorkers -and ($configuredWorkers -notmatch '^https?://(127\.0\.0\.1|localhost)(:\d+)?/?$')) {
    $firstRemote = $configuredWorkers.Split(',')[0].Trim().TrimEnd('/')
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
    } catch {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    }
    try {
        $probe = Invoke-RestMethod -Uri ($firstRemote + '/health') -TimeoutSec 5 -ErrorAction Stop
        if ($probe -and $probe.model_ready -eq $true) {
            $useRemoteRenderer = $true
        }
    } catch {
        $useRemoteRenderer = $false
    }
}
if ($useRemoteRenderer) {
    $env:COMIC_RENDERER_URL = $env:LOCAL_COMIC_RENDERER_URL = $env:COMIC_RENDERER_WORKERS = $configuredWorkers
} else {
    $env:COMIC_RENDERER_URL = $env:LOCAL_COMIC_RENDERER_URL = $env:COMIC_RENDERER_WORKERS = 'http://127.0.0.1:8002'
}
$env:AI_SERVICE_URL='http://127.0.0.1:8001'
$env:COMIC_IDLE_UNLOAD_SEC='45'
$env:PYTHONIOENCODING='utf-8'
$env:PYTHONUTF8='1'
$env:PYTHONUNBUFFERED='1'
$env:HF_HOME='D:\MyLocalAIGateway\models\comic\hf_cache'
$env:TORCH_HOME='D:\MyLocalAIGateway\models\comic\torch_cache'
$node=(Get-Command node.exe).Source
$ai=Join-Path $root 'ai-service'
$python=Join-Path $ai 'venv\Scripts\python.exe'
$hostScript='"'+(Join-Path $PSScriptRoot 'gpu_host.py')+'"'
$services=[ordered]@{}
if(!(Test-LuminaListener 11434)){
    $services.ollama=@((Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'),'serve',$root,11434)
}
$services.relay=@($python,"-B $hostScript relay 18093",$root,18093)
$services.ai=@($python,'-m uvicorn main:app --host 127.0.0.1 --port 8001',$ai,8001)
if (-not $useRemoteRenderer) {
    $services.renderer=@('D:\MyLocalAIGateway\venv_comic\Scripts\python.exe',"-B $hostScript renderer 8002",'D:\MyLocalAIGateway\comic_renderer',8002)
}
$services.web=@($node,'node_modules\next\dist\bin\next start -H 127.0.0.1 -p 3000',$root,3000)
$services.worker=@($node,'scripts\windows\chapter-worker.mjs',$root,0)
$children=@{}
$identity=@{}
function Save-LuminaState {
    $meta=[ordered]@{run=$run;parent=(Get-LuminaIdentity (Get-Process -Id $PID));children=$identity}
    $meta | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath ($registry+'.tmp') -Encoding UTF8
    if(Test-Path -LiteralPath $registry){ [IO.File]::Replace($registry+'.tmp',$registry,($registry+'.prev')) }
    else { [IO.File]::Move($registry+'.tmp',$registry) }
}
function Stop-LuminaChild($name){
    if($children[$name] -and !$children[$name].HasExited -and (Test-LuminaOwner $identity[$name])){
        $children[$name].Kill()
        $children[$name].WaitForExit()
    }
}
try{
    if(!(Test-Path -LiteralPath (Join-Path $root '.next\BUILD_ID'))){throw 'Missing production build'}
    foreach($def in $services.Values){
        if(!(Test-Path -LiteralPath $def[0])){throw "Missing executable $($def[0])"}
        if($def[3] -and (Test-LuminaListener $def[3])){throw "Port already in use $($def[3])"}
    }
    # Clean stale GPU gate markers left by an unclean crash when renderer & relay ports are confirmed free.
    $gpuStateDir=Join-Path $env:LOCALAPPDATA 'Lumina\gpu'
    if((Test-Path -LiteralPath $gpuStateDir) -and !(Test-LuminaListener 8002) -and !(Test-LuminaListener 18093)){
        foreach($marker in 'ollama.pending','renderer.warm','manga.warm'){
            $mp=Join-Path $gpuStateDir $marker
            if(Test-Path -LiteralPath $mp){ Remove-Item -LiteralPath $mp -Force -ErrorAction SilentlyContinue }
        }
        Get-ChildItem -LiteralPath $gpuStateDir -Filter '*.waiting' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
        Get-ChildItem -LiteralPath $gpuStateDir -Filter '*.waiting' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
    }
    Save-LuminaState
    while(!(Test-Path -LiteralPath $env:LUMINA_STOP_FILE)){
        foreach($name in $services.Keys){
            if($children[$name] -and !$children[$name].HasExited){continue}
            $def=$services[$name]
            if($def[3] -and (Test-LuminaListener $def[3])){throw "Port ownership changed $name"}
            $log=Join-Path $homeDir "$name-$run"
            $proc=Start-Process -WindowStyle Hidden -FilePath $def[0] -ArgumentList $def[1] -WorkingDirectory $def[2] -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err" -PassThru
            $children[$name]=$proc
            $identity[$name]=Get-LuminaIdentity $proc
            # Start-Process can return before MainModule is available on Windows.
            if(!$identity[$name].path){$identity[$name].path=(Resolve-Path -LiteralPath $def[0]).Path}
            Save-LuminaState
        }
        Start-Sleep -Seconds 3
    }
} finally {
    [IO.File]::WriteAllText($env:LUMINA_STOP_FILE,'drain')
    Stop-LuminaChild web
    if($children.worker -and !$children.worker.HasExited){
        if(!$children.worker.WaitForExit(30000)){ Stop-LuminaChild worker }
    }
    if(Test-LuminaOwner $identity.renderer){
        try { Invoke-RestMethod -Method Post -Uri "$env:COMIC_RENDERER_URL/api/v1/unload" -TimeoutSec 15 | Out-Null } catch { Write-Warning 'Renderer unavailable' }
    }
    if(Test-LuminaOwner $identity.relay){
        try {
            $ps = Invoke-RestMethod -Method Get -Uri "$env:OLLAMA_BASE_URL/api/ps" -TimeoutSec 5
            foreach($m in @($ps.models)){
                $mName = if($m.name){$m.name}else{$m.model}
                if($mName){
                    $body = (@{model=$mName;keep_alive=0;stream=$false} | ConvertTo-Json -Compress)
                    Invoke-RestMethod -Method Post -Uri "$env:OLLAMA_BASE_URL/api/generate" -ContentType 'application/json' -Body $body -TimeoutSec 15 | Out-Null
                }
            }
        } catch { Write-Warning 'Ollama unload skipped' }
    }
    if($children.relay -and !$children.relay.HasExited){
        [IO.File]::WriteAllText($env:LUMINA_RELAY_STOP,'drain')
        if(!$children.relay.WaitForExit(30000)){ Stop-LuminaChild relay }
    }
    foreach($name in 'ai','renderer','ollama'){ Stop-LuminaChild $name }
    $gpuStateDir=Join-Path $env:LOCALAPPDATA 'Lumina\gpu'
    if((Test-Path -LiteralPath $gpuStateDir) -and !(Test-LuminaListener 8002) -and !(Test-LuminaListener 18093)){
        foreach($marker in 'ollama.pending','renderer.warm','manga.warm'){
            $mp=Join-Path $gpuStateDir $marker
            if(Test-Path -LiteralPath $mp){ Remove-Item -LiteralPath $mp -Force -ErrorAction SilentlyContinue }
        }
        Get-ChildItem -LiteralPath $gpuStateDir -Filter '*.waiting' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
    }
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
