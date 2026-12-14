"""Headless Blender visual inspection renderer for character and creature GLBs.

Imports baked GLBs + attachment kits (`headgear_kit.glb`, `weapons_kit.glb`,
`back_kit.glb`), mounts requested attachments to the character armature's exact
socket bones (`Head`, `Hand_R`, `Spine_Upper`), tints semantic materials, and
renders 512x512 CPU Cycles close-ups & 3/4 turnarounds to /tmp/iw_previews/.
"""

import math
import os
from typing import Any, Dict, List, Optional, Tuple

import bpy  # type: ignore
from mathutils import Vector  # type: ignore

OUT_DIR = "/Users/adamdamore/.gemini/antigravity/brain/617e6b48-382b-4682-93e2-4c0fa4d5dbdc/scratch/previews"


def _clean_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _setup_lighting_and_camera(
    target: Vector,
    cam_pos: Vector,
    lens: float = 48.0,
) -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.06, 0.07, 0.10, 1.0)
        bg.inputs[1].default_value = 0.85

    def _add_light(
        name: str,
        loc: Tuple[float, float, float],
        rot_deg: Tuple[float, float, float],
        energy: float,
        color: Tuple[float, float, float],
        size: float = 2.0,
    ) -> None:
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name=name, object_data=ld)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        scene.collection.objects.link(lo)

    # 3-point warm key + cool fill + crisp rim light
    _add_light("KeyLight", (2.2, -2.6, 2.6), (55, 0, 38), 180.0, (1.0, 0.94, 0.86), size=2.4)
    _add_light("FillLight", (-2.6, -2.0, 1.6), (68, 0, -48), 65.0, (0.68, 0.80, 1.0), size=3.0)
    _add_light("RimLight", (-1.4, 2.6, 2.4), (-52, 0, 152), 130.0, (0.85, 0.92, 1.0), size=2.0)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = lens
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    cam_obj.location = cam_pos
    direction = (target - cam_pos).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj


def _srgb(r: float, g: float, b: float, a: float = 1.0) -> Tuple[float, float, float, float]:
    return (r ** 2.2, g ** 2.2, b ** 2.2, a)


def _tint_material(
    mat_name_sub: str,
    rgba: Tuple[float, float, float, float],
    metallic: Optional[float] = None,
    roughness: Optional[float] = None,
    emit: Optional[Tuple[float, float, float]] = None,
) -> None:
    lin_rgba = _srgb(rgba[0], rgba[1], rgba[2], rgba[3])
    for mat in bpy.data.materials:
        key = mat.name.lower()
        if mat_name_sub in key and mat.node_tree:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                base_in = bsdf.inputs["Base Color"]
                for link in list(base_in.links):
                    mat.node_tree.links.remove(link)
                base_in.default_value = lin_rgba
                if metallic is not None:
                    bsdf.inputs["Metallic"].default_value = metallic
                if roughness is not None:
                    bsdf.inputs["Roughness"].default_value = roughness
                if emit is not None and "Emission Color" in bsdf.inputs:
                    lin_emit = _srgb(emit[0], emit[1], emit[2])
                    bsdf.inputs["Emission Color"].default_value = lin_emit
                    bsdf.inputs["Emission Strength"].default_value = 0.85


def _attach_character_kits(root: str, keep_parts: List[str]) -> None:
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if not arm:
        return
    bone_pos: Dict[str, Vector] = {}
    for bname in ("Head", "Hand_R", "Hand_L", "Spine_Upper"):
        bone = arm.data.bones.get(bname)
        if bone:
            bone_pos[bname] = arm.matrix_world @ bone.head_local

    keep_set = set(keep_parts)
    kit_specs = (
        ("headgear_kit.glb", "Head"),
        ("weapons_kit.glb", "Hand_R"),
        ("back_kit.glb", "Spine_Upper"),
    )
    for kit_file, bone_name in kit_specs:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(root, "weapons", kit_file))
        new_objs = [o for o in bpy.data.objects if o not in before]
        for o in new_objs:
            clean = o.name.split(".")[0]
            if o.type == "MESH" and clean in keep_set:
                if bone_name in bone_pos:
                    o.location = bone_pos[bone_name]
            else:
                bpy.data.objects.remove(o, do_unlink=True)


def _render_asset(
    root: str,
    glb_path: str,
    out_png: str,
    cam_pos: Tuple[float, float, float],
    target: Tuple[float, float, float],
    keep_parts: Optional[List[str]] = None,
    tints: Optional[List[Tuple[Any, ...]]] = None,
    lens: float = 52.0,
) -> None:
    _clean_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)
    if keep_parts:
        _attach_character_kits(root, keep_parts)
    if tints:
        for t in tints:
            _tint_material(*t)
    _setup_lighting_and_camera(Vector(target), Vector(cam_pos), lens=lens)
    bpy.context.scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "assets"))

    # 1. Close-up + 3/4 full view of Female Tiefling Robed Caster (exact failure case)
    tiefling_tints = [
        ("matskin", (0.58, 0.11, 0.14, 1.0), 0.0, 0.56),
        ("matlip", (0.36, 0.05, 0.08, 1.0), 0.0, 0.34),
        ("mateyewhite", (0.14, 0.10, 0.13, 1.0), 0.0, 0.25),
        ("matglow", (0.96, 0.68, 0.18, 1.0), 0.0, 0.12, (0.96, 0.58, 0.10)),
        ("mateyeiris", (0.96, 0.68, 0.18, 1.0), 0.0, 0.12, (0.96, 0.58, 0.10)),
        ("mathair", (0.09, 0.08, 0.11, 1.0), 0.0, 0.58),
        ("matcloth", (0.11, 0.14, 0.24, 1.0), 0.04, 0.78),
        ("matleather", (0.18, 0.12, 0.09, 1.0), 0.02, 0.62),
        ("mataccent", (0.52, 0.42, 0.22, 1.0), 0.76, 0.36),
        ("matdarksteel", (0.16, 0.14, 0.16, 1.0), 0.45, 0.46),
    ]
    _render_asset(
        root,
        os.path.join(root, "characters", "humanoid_fem_robed.glb"),
        os.path.join(OUT_DIR, "tiefling_closeup.png"),
        cam_pos=(0.24, -0.78, 1.18),
        target=(0.0, -0.02, 1.10),
        keep_parts=["hg_horns", "hair_wavy"],
        tints=tiefling_tints,
        lens=60.0,
    )
    _render_asset(
        root,
        os.path.join(root, "characters", "humanoid_fem_robed.glb"),
        os.path.join(OUT_DIR, "tiefling_full.png"),
        cam_pos=(0.72, -1.95, 1.15),
        target=(0.0, 0.0, 0.78),
        keep_parts=["hg_horns", "hair_wavy", "weapon_staff", "back_cape"],
        tints=tiefling_tints,
        lens=46.0,
    )

    # 2. Bulky Heavy Armored Warrior (horned helm + greatsword + cape)
    _render_asset(
        root,
        os.path.join(root, "characters", "humanoid_bulky.glb"),
        os.path.join(OUT_DIR, "warrior_bulky.png"),
        cam_pos=(0.82, -2.05, 1.18),
        target=(0.0, 0.0, 0.80),
        keep_parts=["hg_horned_helm", "weapon_greatsword", "back_cape"],
        tints=[
            ("matsteel", (0.34, 0.36, 0.40, 1.0), 0.86, 0.32),
            ("matdarksteel", (0.18, 0.19, 0.22, 1.0), 0.82, 0.38),
            ("mataccent", (0.58, 0.46, 0.24, 1.0), 0.80, 0.32),
            ("matcloth", (0.34, 0.08, 0.10, 1.0), 0.02, 0.82),
            ("matglow", (0.98, 0.42, 0.10, 1.0), 0.0, 0.15, (1.0, 0.38, 0.08)),
        ],
        lens=46.0,
    )

    # 3. Flagship Creatures
    creature_views = [
        ("dragon", (1.35, -2.35, 1.35), (0.0, -0.15, 0.72)),
        ("mind_flayer", (0.62, -1.75, 1.22), (0.0, -0.04, 0.90)),
        ("beholder", (0.72, -1.90, 1.08), (0.0, -0.10, 0.78)),
        ("owlbear", (0.85, -2.05, 1.22), (0.0, -0.05, 0.86)),
        ("fiend_demon", (0.82, -2.05, 1.24), (0.0, 0.0, 0.88)),
        ("lich_wraith", (0.68, -1.85, 1.22), (0.0, 0.0, 0.88)),
    ]
    for cname, cpos, ctgt in creature_views:
        _render_asset(
            root,
            os.path.join(root, "creatures", f"{cname}.glb"),
            os.path.join(OUT_DIR, f"{cname}.png"),
            cam_pos=cpos,
            target=ctgt,
            lens=46.0,
        )
    print(f"Rendered preview suite to {OUT_DIR}")


if __name__ == "__main__":
    main()
