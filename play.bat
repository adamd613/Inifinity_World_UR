@echo off
title Infinity World - AI Tactical Tabletop RPG
echo ========================================================
echo                 INFINITY WORLD
echo       AI Game Master & 3D Blender Tactical RPG
echo ========================================================
echo.
echo Launching Infinity World...
echo Client Viewport: http://localhost:5180
echo Game Server:     http://localhost:8787
echo.

cd /d "%~dp0"

:: Check if node_modules exists, install if missing
if not exist "node_modules\" (
    echo Installing dependencies...
    call npm install
    echo.
)

:: Wait 3 seconds and open the browser
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:5180"

echo Press Ctrl+C to stop the game server.
echo ========================================================
echo.

npm run dev

