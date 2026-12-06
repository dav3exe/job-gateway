@echo off
rem Supervisor for the WhatsApp AI gateway, started by the "WhatsApp AI Gateway" scheduled task.
rem Restarts the gateway after a crash. Stops for good on exit code 3 (device unlinked, or another
rem instance took over), because restarting cannot fix that: a person has to act first.

setlocal
cd /d "%~dp0.."
if not exist "data\logs" mkdir "data\logs"
set "LOG=data\logs\gateway.log"

:loop
rem Rotate the log at about 10 MB, keeping one previous file.
if exist "%LOG%" for %%F in ("%LOG%") do if %%~zF GTR 10485760 move /y "%LOG%" "data\logs\gateway.old.log" >nul

echo {"msg":"supervisor: starting gateway","time":"%DATE% %TIME%"}>> "%LOG%"
node --env-file-if-exists=.env dist\server.js >> "%LOG%" 2>&1
set "CODE=%ERRORLEVEL%"

if "%CODE%"=="3" (
  echo {"msg":"supervisor: gateway needs attention, not restarting","code":3,"time":"%DATE% %TIME%"}>> "%LOG%"
  exit /b 3
)
echo {"msg":"supervisor: gateway exited, restarting in 15 s","code":%CODE%,"time":"%DATE% %TIME%"}>> "%LOG%"
timeout /t 15 /nobreak >nul
goto loop
