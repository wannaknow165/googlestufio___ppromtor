@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto no_node
node -e "process.exit(+process.versions.node.split('.')[0] >= 18 ? 0 : 1)"
if errorlevel 1 goto no_node
node server.cjs
if errorlevel 1 pause
exit /b
:no_node
echo Provider mode requires Node.js 18 or newer.
echo Opening the ChatGPT and offline validation mode instead.
start "" "%~dp0START.html"
pause
