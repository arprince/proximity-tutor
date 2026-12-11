# Installs Proximity Tutor on Windows. Double-click install.cmd, or run:
#   powershell -ExecutionPolicy Bypass -File install.ps1 [-Yes]
#
#   1. Finds Node.js 24 or newer. Without it, offers to download a private copy into .node\ here,
#      from nodejs.org and checked against its published SHA-256, so nothing needs admin rights.
#   2. Installs the packages and builds the page, unless the built page is already current.
#   3. Lists the AI tools it finds (Claude Code, opencode, Codex). The tutor needs one.
#   If any step can't finish and Docker is installed, it offers to build a Docker image instead.
#
# Then start the tutor with start.cmd.
#
# Options:  -Yes     answer yes to every question (for scripts)
#           -Docker  skip the direct install and build the Docker image
#
# Written for Windows PowerShell 5.1, which every Windows 10 and 11 has.

param([switch]$Yes, [switch]$Docker)

$ErrorActionPreference = 'Stop'
# Invoke-WebRequest downloads many times slower while it draws a progress bar.
$ProgressPreference = 'SilentlyContinue'
Set-Location -LiteralPath $PSScriptRoot

$MinNode = 24
$NodeReleases = 'https://nodejs.org/dist/latest-v24.x'
$PrivateNode = Join-Path $PSScriptRoot '.node'
$Download = Join-Path $PSScriptRoot '.node-download'
$Image = 'proximity-tutor'

function Write-Step($text) { Write-Host ''; Write-Host "==> $text" }

# Asks a yes-or-no question; yes is the default.
function Confirm-Step($question) {
  if ($Yes) { return $true }
  $answer = Read-Host "$question [Y/n]"
  return (-not $answer -or $answer -match '^[Yy]')
}

function Test-Docker {
  # Windows PowerShell 5.1 turns a redirected stderr line into an error, which 'Stop' would throw.
  $ErrorActionPreference = 'Continue'
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { return $false }
  & docker info *> $null
  return ($LASTEXITCODE -eq 0)
}

function Install-Docker {
  if (-not (Test-Docker)) {
    Write-Host "Install stopped: Docker isn't installed or isn't running. Start Docker Desktop, then run install.cmd -Docker again." -ForegroundColor Red
    exit 1
  }
  Write-Step 'Building the Docker image (a few minutes the first time)'
  & docker build -t $Image .
  if ($LASTEXITCODE -ne 0) { Write-Host "Install stopped: the Docker image didn't build. Run install.cmd -Docker again." -ForegroundColor Red; exit 1 }
  Write-Step 'Installed in Docker'
  Write-Host 'Start Proximity Tutor by double-clicking start.cmd. It runs in Docker and opens http://localhost:4747 in your browser.'
  Write-Host "opencode's free models work right away. To use Claude Code or Codex, log in inside Docker once:"
  Write-Host '  start.cmd --login claude'
  Write-Host '  start.cmd --login codex'
  exit 0
}

# The direct install can't go on: says why, then offers Docker when it's there.
function Stop-Install($text) {
  Write-Host ''
  Write-Host "Install stopped: $text" -ForegroundColor Red
  if ((Test-Docker) -and (Confirm-Step 'Docker is installed. Run Proximity Tutor in Docker instead?')) { Install-Docker }
  exit 1
}

# The first line a command prints for --version, or '' if it doesn't run.
function Get-Version($exe) {
  # Windows PowerShell 5.1 turns a redirected stderr line into an error, which 'Stop' would throw.
  $ErrorActionPreference = 'Continue'
  try { $out = @(& $exe --version 2>$null) } catch { return '' }
  if ($LASTEXITCODE -ne 0 -or $out.Count -eq 0) { return '' }
  return "$($out[0])".Trim()
}

# The major version of the Node.js at $exe, or 0 if it doesn't run.
function Get-NodeMajor($exe) {
  $version = Get-Version $exe
  if ($version -notmatch '^v(\d+)\.') { return 0 }
  return [int]$Matches[1]
}

# Uses a new enough Node.js on PATH, else the private copy from an earlier install.
function Find-Node {
  $onPath = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($onPath -and (Get-NodeMajor $onPath.Source) -ge $MinNode) { return $true }
  $private = Join-Path $PrivateNode 'node.exe'
  if ((Test-Path $private) -and (Get-NodeMajor $private) -ge $MinNode) {
    $env:Path = "$PrivateNode;$env:Path"
    return $true
  }
  return $false
}

# nodejs.org's name for this system.
function Get-NodePlatform {
  $arch = $env:PROCESSOR_ARCHITEW6432
  if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
  switch ($arch) {
    'AMD64' { return 'win-x64' }
    'ARM64' { return 'win-arm64' }
  }
  Stop-Install "nodejs.org has no Node.js $MinNode build for this processor ($arch). Install Node.js $MinNode or newer yourself, then run install.cmd again."
}

function Install-PrivateNode {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $platform = Get-NodePlatform
  if (Test-Path $Download) { Remove-Item -Recurse -Force $Download }
  New-Item -ItemType Directory $Download | Out-Null
  try {
    $sums = Join-Path $Download 'SHASUMS256.txt'
    try { Invoke-WebRequest -UseBasicParsing -Uri "$NodeReleases/SHASUMS256.txt" -OutFile $sums }
    catch { Stop-Install "Couldn't reach nodejs.org. Check your internet connection, then run install.cmd again." }
    $line = Get-Content $sums | Where-Object { $_ -match "^[0-9a-f]{64}\s+node-v[\d.]+-$platform\.zip$" } | Select-Object -First 1
    if (-not $line) { Stop-Install "nodejs.org has no Node.js $MinNode build for $platform." }
    $sum, $name = $line -split '\s+'
    Write-Host "Downloading $name"
    $zip = Join-Path $Download $name
    try { Invoke-WebRequest -UseBasicParsing -Uri "$NodeReleases/$name" -OutFile $zip }
    catch { Stop-Install "The Node.js download didn't finish. Run install.cmd again." }
    if ((Get-FileHash -Algorithm SHA256 $zip).Hash.ToLower() -ne $sum) {
      Stop-Install "The Node.js download didn't match its published checksum. Run install.cmd again."
    }
    # tar.exe (Windows 10 1803 and later) unpacks a zip far faster than Expand-Archive.
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    if (Test-Path $tar) {
      & $tar -xf $zip -C $Download
      if ($LASTEXITCODE -ne 0) { Stop-Install "Couldn't unpack $name. Run install.cmd again." }
    } else {
      Expand-Archive -LiteralPath $zip -DestinationPath $Download
    }
    if (Test-Path $PrivateNode) { Remove-Item -Recurse -Force $PrivateNode }
    Move-Item (Join-Path $Download ($name -replace '\.zip$', '')) $PrivateNode
  } finally {
    if (Test-Path $Download) { Remove-Item -Recurse -Force $Download }
  }
  $env:Path = "$PrivateNode;$env:Path"
}

# The built page is current when nothing it's built from changed after it.
function Test-PageCurrent {
  $page = Join-Path $PSScriptRoot 'dist\index.html'
  if (-not (Test-Path $page)) { return $false }
  $built = (Get-Item $page).LastWriteTime
  $sources = @(Get-ChildItem -Recurse -File web | Where-Object { $_.FullName -notmatch '\\node_modules\\' })
  $sources += @(Get-Item package.json, package-lock.json, vite.config.ts)
  return -not ($sources | Where-Object { $_.LastWriteTime -gt $built } | Select-Object -First 1)
}

if ($Docker) { Install-Docker }

Write-Step "Checking for Node.js $MinNode or newer"
if (-not (Find-Node)) {
  $old = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($old) {
    Write-Host "Node.js $(Get-Version $old.Source) is installed, but Proximity Tutor needs $MinNode or newer."
  } else {
    Write-Host "Node.js isn't installed."
  }
  if (-not (Confirm-Step "Download Node.js $MinNode from nodejs.org into this folder? It's about 35 MB, used only by Proximity Tutor, and needs no admin rights.")) {
    Stop-Install "Proximity Tutor needs Node.js $MinNode or newer. Run install.cmd again to download it, or install it from https://nodejs.org."
  }
  Install-PrivateNode
}
$node = (Get-Command node.exe | Select-Object -First 1).Source
Write-Host "Using Node.js $(Get-Version $node) at $node"

Write-Step 'Building the page'
if (Test-PageCurrent) {
  Write-Host 'The page is already built.'
} else {
  & npm.cmd ci --include=dev --no-audit --no-fund --no-update-notifier
  if ($LASTEXITCODE -ne 0) { Stop-Install "npm couldn't install the packages. Check your internet connection, then run install.cmd again." }
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) { Stop-Install "The page didn't build. Run install.cmd again, and if it fails the same way, send the error above to the course staff." }
}

Write-Step 'Looking for an AI tool'
$tools = [ordered]@{ claude = 'Claude Code'; opencode = 'opencode'; codex = 'Codex' }
$found = $false
foreach ($tool in $tools.Keys) {
  $command = Get-Command $tool -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $command) { continue }
  Write-Host "Found $($tools[$tool]): $(Get-Version $command.Source)"
  $found = $true
}
if ($found) {
  Write-Host "Claude Code and Codex must be logged in; opencode's free models need no account."
} else {
  Write-Host 'No AI tool found. The tutor runs on one you already use. Install one, then start the tutor:'
  Write-Host '  opencode (free models, no account):  npm install -g opencode-ai'
  Write-Host '  Claude Code (Claude subscription):    irm https://claude.ai/install.ps1 | iex    then run: claude'
  Write-Host '  Codex (ChatGPT plan):                 npm install -g @openai/codex             then run: codex login'
}

Write-Step 'Installed'
Write-Host 'Start Proximity Tutor by double-clicking start.cmd. It opens http://localhost:4747 in your browser.'
$home_ = if ($env:PROXIMITY_TUTOR_HOME) { $env:PROXIMITY_TUTOR_HOME } else { Join-Path $HOME '.proximity-tutor' }
Write-Host "Your work is saved in $home_."
