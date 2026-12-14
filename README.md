# Infinity World — Unreal Engine 5 Edition

*A Baldur's Gate-inspired dark fantasy 3D tactical RPG powered by Unreal Engine 5, limitless Google Gemini AI storytelling, 100% free local Kokoro-82M neural voice narration, adaptive procedural soundtrack + SFX, and skeletal 3D heroes and monsters.*

---

## Key Features

1. **Unreal Engine 5.9 Client (`unreal_project/InfinityWorldUE`)**:
   - **Dynamic Biome Atmosphere**: Adapts directional sun/moon lighting, exponential height fog density/scattering, skylight tint, and glowing water/lava/arcane floor surfaces to every AI-generated scene.
   - **Skeletal Heroes & Dark Fantasy Bestiary**: Skeletal meshes with dedicated Animation Blueprint (`ABP_IWCharacter`), procedural upper-body/action reaction montages, socketed weapons/shields, and Batch 1–2 dark fantasy monsters (Ancient Dragon, Beholder, Mind Flayer, Sepulcher Lich, Owlbear, Cavern Troll, Goblin Raider, Vampire Spawn, Abyssal Demon, Mire Hag, Skeleton Warrior).
   - **Interactive Tactical Grid & Room Exits**: Left-click tiles to walk, heroes to select, enemies to attack, chests/altars to interact, and glowing `[EXIT]` arch portals to traverse into connected rooms.
   - **Dark Fantasy Slate HUD (`SIWGameHudWidget`)**:
     - Centered dark-fantasy landing screen with Continue Save, Hero & Realm Studio, Quick Start Sunken Crypt, Music/Voice toggles, and 60-second Free Gemini API Key setup modal.
     - Top tactical initiative bar, floating damage/heal combat numbers, fiery/arcane spell impact bursts, d20 dice-roll result banner, Character Sheet / Inventory / Quests / Saves drawers, and live per-hero class ability pills on the tactical hotbar.

2. **100% Free ($0) AI DM & Local Neural Narration (`server/`)**:
   - **AI Dungeon Master**: Bring your own free Google Gemini API key (`https://aistudio.google.com/apikey`) directly inside the in-game Settings modal or in `.env`.
   - **Free Neural Voice (`kokoro-82m-onnx`)**: Runs locally with zero paid API keys for natural fantasy narration, paired with adaptive music ducking and 11 procedural 48 kHz WAV tactical/UI SFX.
   - **Offline Crypt Fallback**: Playable even when offline or without an API key via offline campaign presets.

---

## Quick Start (1-Click Launch)

### Prerequisites
- **Node.js LTS** (https://nodejs.org)
- **Unreal Engine 5.5–5.9** (free via Epic Games Launcher)
- *(Mac)* Xcode installed if building C++ locally; *(Windows)* Visual Studio C++ game dev workload

### Launch
- **Mac**: Double-click [`Launch_UE5_Mac.command`](./Launch_UE5_Mac.command)
- **Windows**: Double-click [`Launch_UE5_Windows.bat`](./Launch_UE5_Windows.bat)

Both launchers automatically verify/install Node dependencies, start the `:8787` AI DM & Kokoro TTS server if needed, and open `InfinityWorldUE.uproject`. Click **Play** in Unreal Editor to start.

### Web Reference / Legacy Three.js Mode
The original web client + server can still be launched with:
```bash
npm install
npm run dev
```
- Game Server: `http://localhost:8787`
- Web Client: `http://localhost:5180`

---

## Controls

- **Left Click**: Select party hero, move to tile, attack enemy, speak with NPC, interact with chest/altar, or travel through an `[EXIT]` portal.
- **WASD / Arrow Keys**: Pan tactical camera.
- **Q / E** or **Right-Click + Drag**: Orbit tactical camera.
- **Mouse Wheel**: Zoom camera in / out.
- **C / B / J / Esc**: Toggle Character Sheet, Inventory Bag, Quest Journal, or Saves & Settings drawer.

---

## Rebuilding / Re-importing Assets (Developers)

- Compile UE5 C++ Editor target (Mac example):
  ```bash
  "/Users/Shared/Epic Games/UE_5.9/Engine/Build/BatchFiles/Mac/Build.sh" InfinityWorldUEEditor Mac Development \
    -Project="$PWD/unreal_project/InfinityWorldUE/InfinityWorldUE.uproject" -WaitMutex -FromMsBuild
  ```
- Headless import/sync of meshes, textures, soundtrack, and SFX:
  ```bash
  "/Users/Shared/Epic Games/UE_5.9/Engine/Binaries/Mac/UnrealEditor-Cmd" \
    "$PWD/unreal_project/InfinityWorldUE/InfinityWorldUE.uproject" \
    -ExecutePythonScript="$PWD/unreal_project/InfinityWorldUE/Content/Python/iw_editor_setup.py" \
    -unattended -nop4 -nosplash -nullrhi
  ```
