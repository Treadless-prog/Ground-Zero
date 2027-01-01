@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Please install Node.js 24 from https://nodejs.org/ & pause & exit /b 1)
start "Ground Zero browser" /min cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8787"
node launcher.mjs
pause
