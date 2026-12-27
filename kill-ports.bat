@echo off
set PORT=3000
if not "%~1"=="" set PORT=%~1
echo Stopping processes listening on port %PORT%...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /r /c:":%PORT% .*LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
)
echo Done.
pause
