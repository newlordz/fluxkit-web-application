@echo off
setlocal
cd /d "%~dp0.."
if not exist "backups" mkdir "backups"
echo [%DATE% %TIME%] Starting backup >> "backups\backup.log"
node scripts\backup-db.mjs >> "backups\backup.log" 2>&1
echo [%DATE% %TIME%] Finished with exit code %ERRORLEVEL% >> "backups\backup.log"
