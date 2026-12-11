@echo off
rem Starts Proximity Tutor and opens it in your browser: double-click this file. Run install.cmd once first.
rem It runs directly when Node.js 24 and the built page are here, and in Docker otherwise.
rem   start.cmd --docker          start it in Docker even if it could run directly
rem   start.cmd --login claude    log in to Claude Code inside Docker (or: codex)
setlocal
cd /d "%~dp0"
set "IMAGE=proximity-tutor"
set "VOLUME=proximity-tutor-home"
set "CONTAINER=proximity-tutor"

if /i "%~1"=="--login" goto login
if /i "%~1"=="--docker" goto docker

rem A new enough Node.js on PATH, else the private copy install.cmd downloaded.
if not exist "dist\index.html" goto docker
set "major=0"
for /f "tokens=1 delims=v." %%v in ('node --version 2^>nul') do set "major=%%v"
if %major% GEQ 24 goto direct
if not exist ".node\node.exe" goto docker
set "PATH=%~dp0.node;%PATH%"

:direct
rem The same command as npm start. The window stays open while the tutor runs; close it to stop.
node --disable-warning=ExperimentalWarning src\server.ts --open
if errorlevel 1 pause
exit /b

:docker
docker image inspect %IMAGE% >nul 2>&1
if errorlevel 1 (
  echo Proximity Tutor isn't installed yet. Run install.cmd first.
  pause
  exit /b 1
)
rem A container left over from a closed window would hold the name and the port.
docker rm -f %CONTAINER% >nul 2>&1
rem Opens the browser once the server answers.
start "" /b powershell -NoProfile -Command "for ($i = 0; $i -lt 120; $i++) { try { Invoke-WebRequest -UseBasicParsing http://localhost:4747/ | Out-Null; Start-Process http://localhost:4747; break } catch { Start-Sleep -Milliseconds 500 } }"
echo Starting Proximity Tutor in Docker at http://localhost:4747. Close this window or press Ctrl+C to stop.
rem Published on this computer's 127.0.0.1 only, like the direct install.
docker run --rm --init -it --name %CONTAINER% -p 127.0.0.1:4747:4747 -v %VOLUME%:/home/ubuntu %IMAGE%
if errorlevel 1 pause
exit /b

:login
docker image inspect %IMAGE% >nul 2>&1
if errorlevel 1 (
  echo There's no Docker image yet. Run install.cmd -Docker first.
  exit /b 1
)
if /i "%~2"=="claude" (
  docker run --rm -it -v %VOLUME%:/home/ubuntu %IMAGE% claude
  exit /b
)
if /i "%~2"=="codex" (
  docker run --rm -it -v %VOLUME%:/home/ubuntu %IMAGE% codex login --device-auth
  exit /b
)
echo Log in to claude or codex. opencode's free models need no login.
exit /b 2
