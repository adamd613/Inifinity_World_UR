#!/usr/bin/env bash
# 1-Click Mac Launcher for Infinity World (Unreal Engine 5.9 + Free AI DM & Kokoro TTS Server)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
cd "$SCRIPT_DIR"

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls "$HOME/.nvm/versions/node" 2>/dev/null | tail -n 1)/bin:$PATH"

UPROJECT="$SCRIPT_DIR/unreal_project/InfinityWorldUE/InfinityWorldUE.uproject"
SERVER_PID=""

cleanup() {
    if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
        echo ""
        echo "Stopping Infinity World AI DM server (PID $SERVER_PID)..."
        kill "$SERVER_PID" 2>/dev/null || true
    fi
}
trap cleanup EXIT INT TERM

echo "========================================================"
echo "             INFINITY WORLD — UNREAL ENGINE 5"
echo "    Dark Fantasy AI Dungeon Master + Free Neural Voice"
echo "========================================================"
echo ""

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "Error: Node.js & npm are required for the AI DM and Kokoro TTS server."
    echo "Install from https://nodejs.org or 'brew install node'."
    read -n 1 -s -r -p "Press any key to exit..."
    echo ""
    exit 1
fi

if [ ! -d "node_modules" ] || [ ! -f "node_modules/.bin/tsx" ]; then
    echo "Installing / verifying Node dependencies..."
    npm install
fi

if curl -sf "http://localhost:8787/api/health" >/dev/null 2>&1; then
    echo "[1/2] Infinity World AI DM server is already running on :8787."
else
    echo "[1/2] Starting Infinity World AI DM & Kokoro TTS server on :8787..."
    npm run dev:server >/tmp/infinity_world_ue_server.log 2>&1 &
    SERVER_PID=$!

    for i in {1..40}; do
        if curl -sf "http://localhost:8787/api/health" >/dev/null 2>&1; then
            echo "      AI DM + Voice server ready!"
            break
        fi
        sleep 0.5
    done
fi

UE_APP=""
for ver in UE_5.9 UE_5.8 UE_5.7 UE_5.6 UE_5.5; do
    CANDIDATE="/Users/Shared/Epic Games/$ver/Engine/Binaries/Mac/UnrealEditor.app"
    if [ -d "$CANDIDATE" ]; then
        UE_APP="$CANDIDATE"
        break
    fi
done

if [ -z "$UE_APP" ]; then
    echo "Error: Could not find UnrealEditor.app under /Users/Shared/Epic Games/UE_5.*"
    echo "Open $UPROJECT manually once Unreal Engine 5.5+ is installed."
    read -n 1 -s -r -p "Press any key to exit..."
    echo ""
    exit 1
fi

echo "[2/2] Launching Unreal Engine: $UE_APP"
echo "      Press Play (▶) in Unreal Editor if opening for the first time."
open -W -a "$UE_APP" "$UPROJECT"
