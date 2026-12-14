#!/usr/bin/env bash

# Resolve project directory regardless of how script was opened
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
cd "$SCRIPT_DIR"

# Ensure common package manager paths (Homebrew, nvm, standard paths) are loaded
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls "$HOME/.nvm/versions/node" 2>/dev/null | tail -n 1)/bin:$PATH"

echo "========================================================"
echo "                 INFINITY WORLD"
echo "      AI Game Master & 3D Tactical Tabletop RPG"
echo "========================================================"
echo ""
echo "Directory:       $SCRIPT_DIR"
echo "Client Viewport: http://localhost:5180"
echo "Game Server:     http://localhost:8787"
echo ""

# Verify Node.js is installed
if ! command -v node >/dev/null 2>&1; then
    echo "❌ Node.js was not found in your PATH."
    echo "Please install Node.js from https://nodejs.org or via Homebrew ('brew install node')."
    echo ""
    read -n 1 -s -r -p "Press any key to close this window..."
    echo ""
    exit 1
fi

# Verify npm is installed
if ! command -v npm >/dev/null 2>&1; then
    echo "❌ npm was not found in your PATH."
    echo ""
    read -n 1 -s -r -p "Press any key to close this window..."
    echo ""
    exit 1
fi

# Install dependencies if node_modules or binaries are missing
if [ ! -d "node_modules" ] || [ ! -f "node_modules/.bin/concurrently" ]; then
    echo "📦 Installing / verifying project dependencies (npm install)..."
    npm install
    if [ $? -ne 0 ]; then
        echo ""
        echo "❌ npm install encountered an error. Please check the messages above."
        read -n 1 -s -r -p "Press any key to close this window..."
        echo ""
        exit 1
    fi
    echo "✅ Dependencies verified!"
    echo ""
fi

# Poll until client dev server is actually listening, then launch browser
(
    for i in {1..30}; do
        if nc -z localhost 5180 2>/dev/null; then
            sleep 0.5
            open "http://localhost:5180"
            exit 0
        fi
        sleep 0.5
    done
    open "http://localhost:5180"
) &

echo "🚀 Starting game server and client..."
echo "Press Ctrl+C at any time in this window to stop Infinity World."
echo "========================================================"
echo ""

npm run dev
