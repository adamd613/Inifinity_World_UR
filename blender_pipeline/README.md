# Infinity World — Blender Scene Compiler Pipeline

Headless procedural 3D environment compiler powered by Blender 5.2.
Compiles a `SceneBlueprint` JSON manifest into a high-performance static `.glb` diorama map for Three.js.

## Usage

```bash
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --factory-startup -P blender_pipeline/scene_compiler.py -- <path/to/blueprint.json> <path/to/out.glb>
```

Or via Node / Python directly:
```bash
python blender_pipeline/scene_compiler.py <path/to/blueprint.json> <path/to/out.glb>
```

## Features
- **Deterministic Coordinate Alignment**: 
  - Tabletop grid cell `(x, z)` centre in Three.js `(x + 0.5, 0, z + 0.5)` maps to Blender `(x + 0.5, -(z + 0.5), 0)`.
  - GlTF exporter transforms Blender Z-up back to Three.js Y-up automatically.
- **Batched Material Buckets**:
  - Meshes are unified by material (`env_MatFloor`, `env_MatStone`, `env_MatFoliage`, etc.), minimizing draw calls to ~10 per full scene.
- **Diorama Plinth**:
  - Adds a stylized border skirt below ground level `Z=0` to give maps the physical feel of a tabletop battle board.
- **Fast compilation**:
  - Bakes a 20x20 dungeon in ~1.4 seconds.

