# Infinity World — 100% Free Unreal Engine 5 Dark Fantasy Asset Catalog & Migration Guide

**Strict Cost Policy:** `$0` — Every pack, plugin, AI concept tool, 3D converter, and auto-rigger listed here is **100% free**.

This catalog maps **Infinity World**'s 27 biomes (`shared/types.ts` `Theme`), 10 tactical surfaces (`SurfaceType`), 8 signature companions (`shared/origins.ts`), and dark fantasy creatures (`blender_pipeline/builders/creature_builder.py`) to free Unreal Engine 5.5+ assets on **Fab.com** and free open-source tools.

---

## 1. Installing Free Unreal Engine 5.5+ (macOS)

1. Download and install the free **Epic Games Launcher** from [unrealengine.com](https://www.unrealengine.com/).
2. Sign in with a free Epic Games account, go to **Unreal Engine → Library → Engine Versions (`+`)**, and install **UE 5.5** (or newer 5.x).
3. Open `/Users/adamdamore/Desktop/Vibes/Infinity_world/unreal_project/InfinityWorldUE/InfinityWorldUE.uproject`.
   - When prompted *"Missing InfinityWorldUE Modules — Would you like to rebuild them now?"*, click **Yes** (requires free Xcode installed on macOS).
4. Start the existing Infinity World AI DM & Rules server in a terminal:
   ```bash
   cd /Users/adamdamore/Desktop/Vibes/Infinity_world
   npm run dev:server
   ```
   The UE5 `UIWGameBridgeSubsystem` connects directly to `http://localhost:8787` (`/api/health`, `/api/new-game`, `/api/chat`).

---

## 2. Free Pre-Made UE5 Environment Packs (Fab.com & CC0)

Claim these free packs via **Fab.com** (or the **Fab** plugin inside UE5) and place/migrate them into `unreal_project/InfinityWorldUE/Content/FabFree/`.

### Core Dark Fantasy & Baldur's Gate 3 Tone Packs ($0)

| Free Pack / Source | What It Includes | Mapped Infinity World Biomes (`Theme`) | Target Content Path |
| :--- | :--- | :--- | :--- |
| **Quixel *Dark Ruins*** *(Official Free UE 5.5+ Sample Project on Fab)* | Nanite & Lumen ruined gothic stonework, moss, volumetric fog, shallow puddle/water shaders, MegaLights dark-fantasy lighting rigs | `ruins`, `crypt`, `castle`, `sanguine`, `swamp`, `abyssal` | `Content/FabFree/DarkRuins/` |
| **Quixel Megascans** *(Permanently Free on Fab)* | Photogrammetry gothic masonry, stone pillars, cracked flagstones, cliffs, skeletal deadwood, ferns, mud, blood/water decals, cave rocks | All 27 biomes (floors, walls, cliffs, foliage, decals) | `Content/FabFree/Megascans/` |
| **Epic *Soul: Cave*** *(Free on Fab / Epic Legacy Collection)* | Subterranean cavern walls, stalagmites, chasms, lava/water accents, eerie underground lighting | `cavern`, `volcano`, `sewer`, `abyssal`, `mountain` | `Content/FabFree/SoulCave/` |
| **Epic *Niagara Examples Pack*** *(Free on Fab)* | 50+ real-time Niagara VFX: fire, embers, smoke, arcane sparks, lightning, mist, magic projectiles | All 10 `SurfaceType`s (`fire`, `blood`, `poison`, `water`, `ice`, `oil`, `electrified_water`, `steam`, `blessed`, `mud`) & spell VFX | `Content/FabFree/NiagaraExamples/` |
| **Fab Free Modular Dungeon / Crypt Kits** *(Filter `Price: Free` on Fab, e.g. HowardCoats Dungeon/Crypt Kit)* | Modular crypt walls, sarcophagi, barrels, stairs, torches, rigged skeletons | `crypt`, `temple`, `sewer`, `castle` | `Content/FabFree/FreeDungeon/` |
| **Poly Haven** *(100% CC0 — polyhaven.com)* | Medieval tavern wooden barrels, tables, crates, lanterns, PBR stone/wood/mud materials, overcast & night HDRIs | `tavern`, `village`, `plains`, `desert`, `ocean`, `island` | `Content/FabFree/PolyHaven/` |
| **itch.io UE5 Free Kits** *(100% Free / CC0 — itch.io tag `unreal-engine`)* | Low-poly/stylized dungeon tilesets, medieval props, gothic scatter pieces | Fallback modular props for `city`, `cyberpunk`, `steampunk`, `space`, `sky`, `celestial`, `astral` | `Content/FabFree/ItchFree/` |

---

## 3. Free AAA Dark Fantasy Stand-In Characters & Animations (Epic *Paragon* on Fab)

Epic released full AAA *Paragon* character packs for **$0** on Fab. Use them as immediate dark-fantasy combat rigs and **IK Retargeting** sources for your custom Nano Banana characters:

| Free Paragon Pack (Fab) | Infinity World Archetype / Monster Fit |
| :--- | :--- |
| **Paragon: Sevarog** | `sepulcher_lich`, `malakor_the_bound`, `lich_wraith` (spectral armored necromancer/warlock animations) |
| **Paragon: Greystone** | `brannoc_ironvow`, `vanguard`, `rune_knight` (sword & shield plate knight locomotion & swings) |
| **Paragon: Countess / Kallari** | `sable_wren`, `shadowblade`, `vampire_spawn` (dual-blade assassin & gothic vampire animations) |
| **Paragon: Gideon / Morigesh** | `ilyra_vey`, `arcanist`, `warlock`, `mire_hag` (dark staff/tome spellcasting & curse animations) |
| **Paragon: Serath** | `oswin_thale`, `warden`, `solar_seraph` (oathkeeper mace/winged paladin animations) |
| **Paragon: Rampage / Grux** | `cavern_troll`, `brute_troll`, `dread_bear`, `abyssal_demon` (heavy monster slams & roars) |

---

## 4. Biome-to-Pack Mapping (All 27 Infinity World `Theme` Values)

- **`crypt`, `ruins`, `castle`, `sanguine`**: Quixel *Dark Ruins* + Megascans Gothic Masonry + Fab Free Crypt Props.
- **`cavern`, `sewer`, `volcano`, `abyssal`**: Epic *Soul: Cave* + Megascans Obsidian/Basalt + *Niagara Examples* (Fire/Embers/Mist).
- **`forest`, `swamp`, `mountain`, `plains`**: Megascans Deadwood/Forest/Bog + *Dark Ruins* puddle shaders + *Niagara Examples* (Fog/Spores).
- **`tavern`, `village`**: Poly Haven CC0 wood/stone PBR + barrels/tables/crates + warm flickering `SceneLight` torches.
- **`temple`, `celestial`, `sky`, `astral`, `glacier`, `ocean`, `island`, `desert`, `city`, `cyberpunk`, `steampunk`, `space`, `dessert`**: Megascans/Poly Haven PBR surfaces + `IWSceneBuilderActor` procedural fallback geometry + DataTable overrides in `Content/Data/DT_Themes.json`.

---

## 5. 100% Free Nano Banana → Image-to-3D → Auto-Rig → UE5 Pipeline

Every custom character/creature follows this **review-gated** workflow:

1. **Concept Generation (Free Built-in Nano Banana):**
   - Generated into `unreal_migration/concept_art/pending_review/<asset_id>.png` in symmetrical **A-pose** on a flat mid-gray `#808080` studio backdrop.
   - **Review Gate #1:** You review and approve the concept art in the review gallery before 3D conversion.
2. **Free Image-to-3D Mesh & PBR Textures ($0):**
   - **Local on your 24 GB Mac (Free & Open-Source):**
     - **Modelr** (`github.com/ZimengXiong/Modelr`) — native Apple Silicon MLX app running **Hunyuan3D** locally, outputs `.glb`.
     - **trellis-silicon** (`github.com/sanchez-kim/trellis-silicon`) — Microsoft **TRELLIS** on Apple Silicon MPS/Metal, outputs `.glb`.
   - **Zero-Install Cloud Free (Browser):**
     - **Hugging Face Spaces** (`huggingface.co/spaces`) — search `Hunyuan3D-2` or `TRELLIS` to upload the approved PNG and download `.glb` for free.
3. **Free Auto-Rigging ($0):**
   - **AccuRIG** (free desktop app from Reallusion) — one-click biped auto-rigging with clean finger weights and direct **UE5 Manny/Quinn** skeleton compatibility.
   - **Mixamo** (`mixamo.com`, free with Adobe account) — instant biped rigging + free walk/idle/attack/cast FBX clips.
4. **Local Blender Cleanup & UE5 Scale Normalization (Free, Uses Your Installed Blender):**
   ```bash
   python3 unreal_migration/prepare_for_ue5.py \
     --input path/to/raw_model.glb \
     --output /tmp/prepared_asset.fbx \
     --target-height-cm 180
   ```
5. **Final Review Gate #2 & Insertion into the Game:**
   - Only after your final approval, run:
     ```bash
     python3 unreal_migration/insert_approved_asset.py \
       --asset-id brannoc_ironvow \
       --input path/to/final_rigged_model.glb \
       --approve
     ```
   - This normalizes the asset into `unreal_project/InfinityWorldUE/Content/InfinityWorld/Assets/` and updates `Content/Data/DT_Characters.json` (or `DT_Creatures.json`). Optionally pass `--also-web` to also register a Draco `.glb` in `public/assets/overrides/` and `public/assets/manifest.json`.
