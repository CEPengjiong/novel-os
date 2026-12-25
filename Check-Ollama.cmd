@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 24.24.x from https://nodejs.org/ and try again.
  pause
  popd
  exit /b 1
)
node.exe scripts\launch.mjs model-check
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
