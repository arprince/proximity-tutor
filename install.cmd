@echo off
rem Installs Proximity Tutor on Windows: double-click this file. It runs install.ps1, which needs no
rem admin rights. From a terminal, add -Yes to download Node.js without asking.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set "code=%errorlevel%"
rem A double-clicked window closes as soon as it ends, so keep it open to read.
echo %cmdcmdline% | find /i "%~nx0" >nul && pause
exit /b %code%
