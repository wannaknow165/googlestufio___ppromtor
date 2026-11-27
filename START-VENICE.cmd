@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto no_node
node.exe -e "process.exit(+process.versions.node.split('.')[0] >= 18 ? 0 : 1)"
if errorlevel 1 goto no_node
if /I "%~1"=="-ReplaceKey" (
  node.exe start-venice.cjs --replace-key
) else (
  node.exe start-venice.cjs
)
if errorlevel 1 pause
exit /b
:no_node
echo Install Node.js 18 or newer, then open START-VENICE.cmd again.
pause
exit /b 1
