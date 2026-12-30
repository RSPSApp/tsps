@powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run.ps1" backup %* && exit /b 0 || exit /b 1
