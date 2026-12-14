@echo off
setlocal enabledelayedexpansion
title Infinity World - Unreal Engine 5 Launcher

set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
cd /d "%SCRIPT_DIR%"

set "UPROJECT=%SCRIPT_DIR%\unreal_project\InfinityWorldUE\InfinityWorldUE.uproject"

echo ========================================================
echo              INFINITY WORLD - UNREAL ENGINE 5
echo     Dark Fantasy AI Dungeon Master + Free Neural Voice
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo Error: Node.js is required for the AI DM and Kokoro TTS server.
    echo Please install Node.js LTS from https://nodejs.org/
    pause
    exit /b 1
)

if not exist "node_modules\.bin\tsx.cmd" (
    echo Installing / verifying Node dependencies...
    call npm install
    if errorlevel 1 (
        echo Failed installing Node dependencies.
        pause
        exit /b 1
    )
)

curl -sf http://localhost:8787/api/health >nul 2>nul
if errorlevel 1 (
    echo [1/2] Starting Infinity World AI DM & Kokoro TTS server on :8787...
    start "Infinity World AI DM Server" /MIN cmd /c "cd /d "%SCRIPT_DIR%" && npm run dev:server"
    for /L %%i in (1,1,30) do (
        curl -sf http://localhost:8787/api/health >nul 2>nul
        if not errorlevel 1 goto server_ready
        timeout /t 1 /nobreak >nul
    )
) else (
    echo [1/2] Infinity World AI DM server already running on :8787.
)

:server_ready
set "UE_EXE="
for %%V in (UE_5.9 UE_5.8 UE_5.7 UE_5.6 UE_5.5) do (
    if exist "C:\Program Files\Epic Games\%%V\Engine\Binaries\Win64\UnrealEditor.exe" (
        set "UE_EXE=C:\Program Files\Epic Games\%%V\Engine\Binaries\Win64\UnrealEditor.exe"
        goto found_ue
    )
)

:found_ue
if "%UE_EXE%"=="" (
    echo Note: Could not locate UnrealEditor.exe in C:\Program Files\Epic Games\UE_5.*
    echo Attempting Windows default .uproject association...
    start "" "%UPROJECT%"
    goto done
)

echo [2/2] Launching Unreal Engine: %UE_EXE%
echo       Click Play in Unreal Editor to start your adventure!
start "" "%UE_EXE%" "%UPROJECT%"

:done
endlocal
