param(
    [string]$Python,
    [string]$ChatModel = 'qwen3:8b'
)
$ErrorActionPreference = 'Stop'
if (!$Python) {
    $Python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
    if (!(Test-Path -LiteralPath $Python)) {
        $Python = (Get-Command python.exe -CommandType Application -ErrorAction Stop).Source
    }
}
$api = 'http://127.0.0.1:8010'
$ui = 'http://127.0.0.1:5183'
$ollamaUrl = 'http://127.0.0.1:11434'
$logs = Join-Path $PSScriptRoot 'temp'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

function Test-HtaPort([int]$Port) {
    $client = [Net.Sockets.TcpClient]::new()
    try { $client.Connect('127.0.0.1', $Port); return $true }
    catch { return $false }
    finally { $client.Dispose() }
}

function Start-HtaService($Name, $Executable, $Arguments, $Directory, $Port) {
    if (Test-HtaPort $Port) { return }
    $log = Join-Path $logs "$Name-$PID"
    $process = Start-Process -FilePath $Executable -ArgumentList $Arguments -WorkingDirectory $Directory -WindowStyle Hidden -PassThru -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
    $until = (Get-Date).AddMinutes(2)
    while (!(Test-HtaPort $Port)) {
        if ($process.HasExited -or (Get-Date) -gt $until) { throw "$Name failed to start. Check $log.err and $log.out" }
        Start-Sleep -Milliseconds 500
    }
}

$saved = @{}
foreach ($key in 'OLLAMA_HOST','HTA_EMBED_MODEL','HTA_CHAT_MODEL','HTA_GROUNDING_STRICT','HTA_API_HOST','HTA_API_PORT','VITE_HTA_API_URL') {
    $saved[$key] = [Environment]::GetEnvironmentVariable($key)
}
try {
    $env:OLLAMA_HOST = $ollamaUrl
    $env:HTA_EMBED_MODEL = 'bge-m3'
    Start-HtaService 'ollama' 'ollama.exe' 'serve' $PSScriptRoot 11434
    $models = (Invoke-RestMethod "$ollamaUrl/api/tags" -TimeoutSec 15).models.name
    foreach ($model in @('bge-m3', $ChatModel)) {
        if ($models -notcontains $model -and $models -notcontains "${model}:latest") {
            throw "Missing model. Run ollama pull $model and retry."
        }
    }
    $env:HTA_CHAT_MODEL = $ChatModel
    $env:HTA_GROUNDING_STRICT = 'true'
    $env:HTA_API_HOST = '127.0.0.1'
    $env:HTA_API_PORT = '8010'
    $env:VITE_HTA_API_URL = $api
    Start-HtaService 'hta-api' $Python '-m hta_api' (Join-Path $PSScriptRoot 'backend') 8010
    $health = Invoke-RestMethod "$api/health" -TimeoutSec 30
    if ($health.status -ne 'ok' -or !$health.grounding.strict -or !$health.models.chat.available -or $health.models.chat.model -ne $ChatModel -or $health.index.vectors -lt 1) {
        throw "Check $api/health. Stop any stale API on port 8010 and rerun this launcher."
    }
    Start-HtaService 'hta-ui' 'node.exe' 'node_modules/vite/bin/vite.js' (Join-Path $PSScriptRoot 'ui') 5183
    $page = Invoke-WebRequest "$ui/assistant" -UseBasicParsing -TimeoutSec 15
    if ($page.Content -notmatch 'Heritage Tourism Assistant') { throw "Unexpected service on port 5183." }
    Write-Host "HTA ready at $ui/assistant with $ChatModel and strict grounding."
} finally {
    foreach ($key in $saved.Keys) {
        [Environment]::SetEnvironmentVariable($key, $saved[$key])
    }
}
