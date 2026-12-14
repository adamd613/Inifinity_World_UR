# Infinity World ⚔️
*A 3D Tactical Tabletop RPG Inspired by Baldur's Gate 3 with an AI Game Master and Procedural Blender Environments*

Reinvented from *DM_in_a_Box*, **Infinity World** elevates the experience from static 2D images into an interactable 3D tabletop realm rendered with Three.js, procedurally compiled with headless Blender 5.2, and arbitrated by an AI Game Master (Google Gemini / OpenAI).

---

## 🌟 Key Features

1. **AI Game Master (Google Gemini & OpenAI Dual-Engine)**:
   - **Google Gemini**: Leverages a 1M+ token context window to remember your party's entire history, past NPC dialogues, and dungeon rooms across multi-session campaigns.
   - **OpenAI Fallback**: Seamless fallback support for GPT-4o.
   - **Offline GM Mode**: Fully playable even without API keys!
   - **Freeform Action Adjudication**: Type creative tabletop moves (*"I kick the flaming brazier into the goblin"*, *"I flip the table for cover"*). The AI DM evaluates the 3D geometry and calls checks dynamically.

2. **Procedural 3D World Generation with Blender 5.2**:
   - The AI DM emits a structured `SceneBlueprint` JSON manifest.
   - A headless Blender 5.2 worker (`blender_pipeline/scene_compiler.py`) automatically compiles the room geometry, diorama borders, walls, pillars, and props into an optimized `.glb` file.
   - Dual-path rendering: Instant 0-second Three.js loading with an on-demand "Bake 3D" pass.

3. **Baldur's Gate 3-Style Tactical Initiative & Combat**:
   - Exploration mode switches into turn-based tactical combat when hostile actions occur.
   - BG3 portrait initiative bar across the top with active turn halos.
   - Movement range ring projected onto the 3D ground (30 ft / 6 cells).
   - Action economy: Standard Action, Bonus Action, Movement Budget, and Reaction.
   - Automated enemy AI turns with pathfinding and attacks.

4. **Rich Hero Creation Studio & Menus**:
   - Class Archetypes: **Vanguard**, **Shadowblade**, **Arcanist**, **Warden**.
   - Origins: *Exiled Noble, Ash-Waste Survivor, Wandering Scholar, Street Shadow, Temple Foundling, Pit Fighter*.
   - Point-buy attribute allocator (Might, Agility, Resilience, Intellect, Awareness, Presence).
   - 3D miniature appearance customizer (cloth tint, armor accent, skin, headgear).
   - Backstory prompt input directly fed to the AI Dungeon Master.

5. **100% Legal & Safe "Infinity Ruleset"**:
   - Open d20 framework free of Wizards of the Coast (WotC / Hasbro) copyright or trademarks.

---

## 🚀 Quick Start

### 1. Install Dependencies
```bash
cd Infinity_World
npm install
```

### 2. Configure Environment (`.env`)
A `.env` file is pre-configured in `Infinity_World/.env`:
```env
# Paste your Gemini key from https://aistudio.google.com/apikey
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-flash-latest

# Secondary OpenAI fallback
OPENAI_API_KEY=your_openai_key
OPENAI_MODEL=gpt-4o

# Headless Blender 5.2 path
BLENDER_PATH=C:\Program Files\Blender Foundation\Blender 5.2\blender.exe
```

### 3. Launch the Game
- **On Mac**: Double-click **`Launch Infinity World.app`** or **`play.command`**!
- **On Windows**: Double-click **`play.bat`**
- **Or via Terminal**:
```bash
npm run dev
```
- Client runs at: **http://localhost:5180**
- API & Bake Server runs at: **http://localhost:8787**

---

## 🎮 Controls

- **Right Click + Drag** (or **Shift + Drag**): Orbit & tilt the tactical camera.
- **Mouse Wheel**: Zoom in / out.
- **Left Click on Ground**: Preview movement path & move party leader.
- **Left Click on Chests / Altars**: Inspect and interact.
- **Action Bar**: Click Melee, Ranged, Dash, Potion, or type freeform actions into the AI prompt bar!
- **End Turn Button**: Pass turn to next combatant in the top initiative bar.
- **Bake 3D Button**: Compile the current room into a Blender `.glb` file with one click.

