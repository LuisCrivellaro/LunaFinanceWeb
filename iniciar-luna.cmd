@echo off
rem Luna Finance - roda a demonstracao no seu computador (dois cliques).
rem Abre http://localhost:5173 sozinho. Login: lipe@demo / teste123
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e rode de novo.
  echo.
  pause
  exit /b 1
)
if /i "%~1"=="reset" (call npm run demo:reset) else (call npm run demo:local)
echo.
pause
