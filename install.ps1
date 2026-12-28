# Downloads Aura into your user folder and sets it up, on Windows.
# Run it again to update. Your rooms, calendars and settings are kept.
# Plain characters only: older versions of PowerShell garble the rest.

function Install-Aura {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $dir = if ($env:AURA_DIR) { $env:AURA_DIR } else { Join-Path $HOME 'Aura' }
  $from = if ($env:AURA_ARCHIVE) { $env:AURA_ARCHIVE } else { 'https://github.com/siddhesh1008/aura/archive/refs/heads/main.zip' }
  function Step($text) { Write-Host "`n$text" -ForegroundColor White }
  function Good($text) { Write-Host "  OK  $text" -ForegroundColor Green }
  function Bad($text, $more) { Write-Host "`n  $text" -ForegroundColor Red; foreach ($line in $more) { Write-Host "  $line" }; Write-Host '' }
  # Docker writes its progress as errors, which must not stop this script.
  function Try-Docker { $ErrorActionPreference = 'Continue'; & docker @args 2>&1 | ForEach-Object { "$_" } }
  function Test-Docker { $null = Try-Docker info; $LASTEXITCODE -eq 0 }
  function Test-Aura($port) { try { (Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 3).ok -eq $true } catch { $false } }
  function Test-Busy($port) { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('localhost', $port); $true } catch { $false } finally { $c.Dispose() } }
  function Read-Hidden($text) { $s = Read-Host $text -AsSecureString; (New-Object Net.NetworkCredential('', $s)).Password }

  Write-Host "`nAura setup" -ForegroundColor White
  Write-Host '  This takes a few minutes the first time.'

  Step '1 of 3  Checking this computer'
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Bad 'Aura needs Docker Desktop, which is free for personal use.' @('Its download page opens now. Install it, open it once, then run this again.', 'https://www.docker.com/products/docker-desktop/')
    try { Start-Process 'https://www.docker.com/products/docker-desktop/' } catch { }
    return
  }
  if (-not (Test-Docker)) {
    Write-Host '  Starting Docker. This can take a few minutes.'
    try { Start-Process (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe') } catch { }
    foreach ($n in 1..60) { if (Test-Docker) { break }; Start-Sleep 3 }
    if (-not (Test-Docker)) { Bad 'Docker is installed but is not running.' @('Open Docker Desktop, wait until it says it is running, then run this again.'); return }
  }
  Good 'Docker is ready'

  if ((Test-Path $dir) -and -not (Test-Path (Join-Path $dir 'compose.yaml')) -and (Get-ChildItem $dir -Force)) { Bad "$dir already holds something else." @('Rename that folder, then run this again.'); return }
  if (Test-Path (Join-Path $dir '.git')) { Bad 'This copy came from Git.' @("Run git pull in $dir, then docker compose up -d --build."); return }
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('aura-' + [Guid]::NewGuid())
  try {
    $null = New-Item -ItemType Directory $tmp
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest $from -OutFile (Join-Path $tmp 'aura.zip') -UseBasicParsing
    Expand-Archive (Join-Path $tmp 'aura.zip') (Join-Path $tmp 'files')
    $new = (Get-ChildItem (Join-Path $tmp 'files') -Directory | Select-Object -First 1).FullName
    if (-not (Test-Path (Join-Path $new 'compose.yaml'))) { throw 'The download is not complete.' }
    $null = New-Item -ItemType Directory $dir -Force
    # Only Aura's own code is replaced, so files removed in a new version don't stay behind.
    foreach ($part in 'src', 'server', 'public', 'docs') { $old = Join-Path $dir $part; if (Test-Path $old) { Remove-Item $old -Recurse -Force } }
    Get-ChildItem $new -Force | Copy-Item -Destination $dir -Recurse -Force
  } catch { Bad 'Aura could not be downloaded.' @('Check your internet connection, then run this again.'); return }
  finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  Good "Aura is in $dir"

  Push-Location $dir
  try {
    Step '2 of 3  Your settings'
    $file = Join-Path $dir '.env'
    $lines = @(); if (Test-Path $file) { $lines = @(Get-Content $file) }
    $port = 8099; $password = ''
    foreach ($line in $lines) {
      if ($line -match '^AURA_PORT=(\d+)$') { $port = [int]$Matches[1] }
      if ($line -match "^AURA_PASSWORD='?(.*?)'?$") { $password = $Matches[1] }
    }
    if (-not ((Try-Docker compose port aura 8099) -match ":$port`$")) { while (Test-Busy $port) { $port++ } }
    if (-not $password -or (Read-Host '  Aura already has a password. Change or remove it? [y/N]') -match '^y') {
      Write-Host '  Anyone on your network who opens Aura can control the devices in your rooms.'
      Write-Host '  A password prevents that.'
      while ($true) {
        $password = Read-Hidden '  Password (press Enter for none)'
        if (-not $password) { break }
        if ($password -match "['\\]") { Write-Host "  Please leave out quote marks (') and backslashes (\)."; continue }
        if ($password -ceq (Read-Hidden '  Type it again')) { break }
        Write-Host '  Those did not match. Try again.'
      }
    }
    $keep = @($lines | Where-Object { $_ -notmatch '^(AURA_PORT|AURA_PASSWORD)=' })
    # Without the invisible mark that Windows puts at the start of a file, which Docker can't read.
    [IO.File]::WriteAllLines($file, [string[]]($keep + "AURA_PORT=$port" + "AURA_PASSWORD='$password'"))
    if ($password) { Good 'Saved, with a password' } else { Good 'Saved, without a password' }

    Step '3 of 3  Building and starting Aura'
    Write-Host '  Please wait. Details go to setup.log.'
    Try-Docker compose up -d --build aura | Set-Content setup.log
    if ($LASTEXITCODE -ne 0) { Bad 'Aura could not be started. Here is the end of setup.log:' (Get-Content setup.log -Tail 12); return }
    foreach ($n in 1..40) { if (Test-Aura $port) { break }; Start-Sleep 1 }
    if (-not (Test-Aura $port)) { Bad 'Aura started but is not answering.' (Try-Docker compose logs --tail 12 aura); return }
    Good 'Aura is running'
    if (-not (Try-Docker compose ps -q designer) -and (Test-Busy 5183)) { Write-Host '  Another program uses 5183, so Room Designer was left out.' }
    else {
      Try-Docker compose up -d --build designer | Add-Content setup.log
      if ($LASTEXITCODE -eq 0) { Good 'Room Designer is running' } else { Write-Host '  Room Designer could not be started. Aura works without it. Run this again later to retry.' }
    }

    Step 'Ready. Open Aura here:'
    Write-Host "  On this computer:       http://localhost:$port"
    try {
      $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress
      if ($ip) { Write-Host "  On a phone or tablet:   http://${ip}:$port" }
    } catch { }
    if ($password) { Write-Host "`n  When it asks, any username works with your password." }
    Write-Host "`n  To stop or start Aura, use Docker Desktop. To update it, run this again.`n"
    try { Start-Process "http://localhost:$port" } catch { }
  } finally { Pop-Location }
}
Install-Aura
