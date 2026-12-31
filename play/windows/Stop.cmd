@powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\scripts\run.ps1" stop %* && exit /b 0 || exit /b 1
