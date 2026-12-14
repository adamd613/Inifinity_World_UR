"""
Shared Blender 5.2 bmesh sculpting, clean bone weighting, NLA clip baking,
socket anchoring, and Draco GLB export utilities.
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass, field
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

import bmesh  # type: ignore
import bpy  # type: ignore
from mathutils import Euler, Matrix, Quaternion, Vector  # type: ignore


Vec3 = Tuple[float, float, float]


def reset_scene() -> None:
    """Reset Blender to a clean empty factory scene without camera/lights."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


class MaterialBank:
    """Creates and caches semantic Principled BSDF materials exported to GLTF."""

    def __init__(self) -> None:
        self.cache: Dict[str, bpy.types.Material] = {}

    def get(
        self,
        name: str,
        rgb: Tuple[float, float, float] = (0.5, 0.5, 0.5),
        roughness: float = 0.65,
        metallic: float = 0.0,
        emit_rgb: Optional[Tuple[float, float, float]] = None,
        emit_strength: float = 0.0,
        alpha: float = 1.0,
    ) -> bpy.types.Material:
        if name in self.cache:
            return self.cache[name]
        mat = bpy.data.materials.new(name=name)
        if not getattr(mat, "use_nodes", True):
            mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF") if mat.node_tree else None
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
            bsdf.inputs["Roughness"].default_value = roughness
            bsdf.inputs["Metallic"].default_value = metallic
            if "Alpha" in bsdf.inputs and alpha < 1.0:
                bsdf.inputs["Alpha"].default_value = alpha
            if emit_rgb and emit_strength > 0:
                if "Emission Color" in bsdf.inputs:
                    bsdf.inputs["Emission Color"].default_value = (emit_rgb[0], emit_rgb[1], emit_rgb[2], 1.0)
                if "Emission Strength" in bsdf.inputs:
                    bsdf.inputs["Emission Strength"].default_value = emit_strength
        if alpha < 1.0 and hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        self.cache[name] = mat
        return mat


def make_semantic_materials(bank: MaterialBank) -> Dict[str, bpy.types.Material]:
    """Standard PBR semantic slots overridden per unit Appearance at Three.js runtime."""
    return {
        "skin": bank.get("MatSkin", (0.85, 0.72, 0.60), roughness=0.62, metallic=0.02),
        "cloth": bank.get("MatCloth", (0.28, 0.36, 0.52), roughness=0.78, metallic=0.05),
        "accent": bank.get("MatAccent", (0.82, 0.68, 0.25), roughness=0.28, metallic=0.82),
        "dark_steel": bank.get("MatDarkSteel", (0.14, 0.16, 0.20), roughness=0.38, metallic=0.82),
        "steel": bank.get("MatSteel", (0.58, 0.62, 0.68), roughness=0.25, metallic=0.88),
        "leather": bank.get("MatLeather", (0.28, 0.17, 0.10), roughness=0.58, metallic=0.06),
        "hair": bank.get("MatHair", (0.20, 0.16, 0.14), roughness=0.75, metallic=0.04),
        "bone": bank.get("MatBone", (0.84, 0.80, 0.72), roughness=0.55, metallic=0.05),
        "wood": bank.get("MatWood", (0.34, 0.21, 0.11), roughness=0.72, metallic=0.02),
        "chitin": bank.get("MatChitin", (0.16, 0.18, 0.22), roughness=0.34, metallic=0.25),
        "feather": bank.get("MatFeather", (0.76, 0.74, 0.70), roughness=0.74, metallic=0.04),
        "fur": bank.get("MatFur", (0.16, 0.14, 0.13), roughness=0.92, metallic=0.02),
        "glow": bank.get("MatGlow", (0.95, 0.65, 0.25), roughness=0.25, metallic=0.1, emit_rgb=(1.0, 0.65, 0.22), emit_strength=3.2),
        "eye_white": bank.get("MatEyeWhite", (0.96, 0.95, 0.94), roughness=0.18, metallic=0.0),
        "eye_iris": bank.get("MatEyeIris", (0.20, 0.50, 0.75), roughness=0.12, metallic=0.05),
        "eye_pupil": bank.get("MatEyePupil", (0.03, 0.03, 0.04), roughness=0.06, metallic=0.02),
        "lip": bank.get("MatLip", (0.74, 0.44, 0.42), roughness=0.42, metallic=0.02),
    }


@dataclass
class RigPart:
    """A sculpted bmesh sub-part paired with explicit vertex bone weighting rules."""

    bm: bmesh.types.BMesh
    mat: bpy.types.Material
    bone_a: str
    bone_b: Optional[str] = None
    blend_axis: int = 2  # 0=X, 1=Y, 2=Z (Blender Z is world Y up)
    blend_min: float = 0.0
    blend_max: float = 0.0
    smooth: bool = True
    extra_mats: List[bpy.types.Material] = field(default_factory=list)


def subdivide_rig_part(part: RigPart, levels: int = 1, apply_catmull: bool = True) -> RigPart:
    """Apply smooth Catmull-Clark (or simple) subdivision via a temporary evaluated mesh."""
    if levels <= 0:
        return part
    tmp_mesh = bpy.data.meshes.new("_tmp_subdiv")
    part.bm.to_mesh(tmp_mesh)
    all_mats = [part.mat] + list(part.extra_mats)
    for m in all_mats:
        tmp_mesh.materials.append(m)

    tmp_obj = bpy.data.objects.new("_tmp_subdiv_obj", tmp_mesh)
    bpy.context.collection.objects.link(tmp_obj)
    sub = tmp_obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = levels
    sub.render_levels = levels
    sub.subdivision_type = "CATMULL_CLARK" if apply_catmull else "SIMPLE"
    sub.boundary_smooth = "PRESERVE_CORNERS"

    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = tmp_obj.evaluated_get(deps)
    eval_mesh = eval_obj.to_mesh()

    new_bm = bmesh.new()
    new_bm.from_mesh(eval_mesh)
    bmesh.ops.recalc_face_normals(new_bm, faces=new_bm.faces)

    eval_obj.to_mesh_clear()
    bpy.data.objects.remove(tmp_obj, do_unlink=True)
    bpy.data.meshes.remove(tmp_mesh)
    part.bm.free()

    return RigPart(
        bm=new_bm,
        mat=part.mat,
        bone_a=part.bone_a,
        bone_b=part.bone_b,
        blend_axis=part.blend_axis,
        blend_min=part.blend_min,
        blend_max=part.blend_max,
        smooth=part.smooth,
        extra_mats=list(part.extra_mats),
    )


def _apply_noise_to_bm(bm: bmesh.types.BMesh, amp: float, seed: int = 1) -> None:
    if amp <= 0:
        return
    for v in bm.verts:
        p = v.co
        n = math.sin(p.x * 19.3 + seed * 7.1) * math.cos(p.y * 23.7 + seed * 3.3) * math.sin(p.z * 17.9 + seed * 5.9)
        v.co += v.normal * (n * amp)


def make_beveled_box(
    center: Vec3,
    size: Vec3,
    mat: bpy.types.Material,
    bone_a: str,
    bevel: float = 0.012,
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
    taper_top: float = 1.0,
    taper_bot: float = 1.0,
    bone_b: Optional[str] = None,
    blend_min: float = 0.0,
    blend_max: float = 0.0,
    smooth: bool = True,
) -> RigPart:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    for v in bm.verts:
        f = taper_top if v.co.z > 0 else taper_bot
        v.co.x *= f
        v.co.y *= f
    if bevel > 0 and min(size) > bevel * 2.2:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    rot_m = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rot_m, verts=bm.verts)
    bm.normal_update()
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, bone_b=bone_b, blend_min=blend_min, blend_max=blend_max, smooth=smooth)


def make_icosphere(
    center: Vec3,
    radii: Vec3,
    mat: bpy.types.Material,
    bone_a: str,
    subdivs: int = 2,
    noise_amp: float = 0.0,
    noise_seed: int = 1,
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
    smooth: bool = True,
) -> RigPart:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)
    bmesh.ops.scale(bm, vec=Vector(radii), verts=bm.verts)
    bm.normal_update()
    if noise_amp > 0:
        _apply_noise_to_bm(bm, noise_amp, noise_seed)
    rot_m = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rot_m, verts=bm.verts)
    bm.normal_update()
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=smooth)


def make_lathe(
    profile: Sequence[Tuple[float, float]],
    segments: int,
    mat: bpy.types.Material,
    bone_a: str,
    offset: Vec3 = (0.0, 0.0, 0.0),
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
    scale_xy: Tuple[float, float] = (1.0, 1.0),
    bone_b: Optional[str] = None,
    blend_axis: int = 2,
    blend_min: float = 0.0,
    blend_max: float = 0.0,
    cap_bottom: bool = True,
    cap_top: bool = True,
    smooth: bool = True,
) -> RigPart:
    """Create a revolved mesh around Z from [(radius, z), ...] points."""
    bm = bmesh.new()
    rings: List[List[bmesh.types.BMVert]] = []
    for r, z in profile:
        if r <= 1e-4:
            # Pole ring collapses cleanly after cap logic below
            ring = [bm.verts.new((0.0, 0.0, z)) for _ in range(segments)]
        else:
            ring = []
            for s in range(segments):
                ang = (s / segments) * math.tau
                vx = math.cos(ang) * r * scale_xy[0]
                vy = math.sin(ang) * r * scale_xy[1]
                ring.append(bm.verts.new((vx, vy, z)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            ns = (s + 1) % segments
            verts = [r0[s], r0[ns], r1[ns], r1[s]]
            uniq = []
            for v in verts:
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) >= 3:
                try:
                    bm.faces.new(uniq)
                except ValueError:
                    pass

    if cap_bottom and profile[0][0] > 1e-4:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_top and profile[-1][0] > 1e-4:
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    rot_m = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(offset)) @ rot_m, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(
        bm=bm,
        mat=mat,
        bone_a=bone_a,
        bone_b=bone_b,
        blend_axis=blend_axis,
        blend_min=blend_min,
        blend_max=blend_max,
        smooth=smooth,
    )


def make_open_cowl(
    profile: Sequence[Tuple[float, float, float]],
    segments: int,
    mat: bpy.types.Material,
    bone_a: str,
    scale_xy: Tuple[float, float] = (1.0, 1.0),
    wall_thickness: float = 0.018,
) -> RigPart:
    """Create a manifold thick revolved cowl/helm with an arched front (-Y) face opening."""
    bm = bmesh.new()
    outer_rings: List[List[bmesh.types.BMVert]] = []
    inner_rings: List[List[bmesh.types.BMVert]] = []
    col_count = max(8, segments)

    for r_out, z, half_open_deg in profile:
        r_in = max(0.002, r_out - wall_thickness)
        if r_out <= 1e-4:
            out_ring = [bm.verts.new((0.0, 0.0, z)) for _ in range(col_count + 1)]
            in_ring = [bm.verts.new((0.0, 0.0, z - wall_thickness * 0.5)) for _ in range(col_count + 1)]
        else:
            gap = math.radians(max(0.0, min(85.0, half_open_deg)))
            start_ang = -math.pi * 0.5 + gap
            end_ang = math.pi * 1.5 - gap
            out_ring = []
            in_ring = []
            for s in range(col_count + 1):
                t = s / col_count
                ang = start_ang + (end_ang - start_ang) * t
                cx = math.cos(ang) * scale_xy[0]
                sy = math.sin(ang) * scale_xy[1]
                out_ring.append(bm.verts.new((cx * r_out, sy * r_out, z)))
                in_ring.append(bm.verts.new((cx * r_in, sy * r_in, z)))
        outer_rings.append(out_ring)
        inner_rings.append(in_ring)

    def add_quad(v0: bmesh.types.BMVert, v1: bmesh.types.BMVert, v2: bmesh.types.BMVert, v3: bmesh.types.BMVert) -> None:
        uniq: List[bmesh.types.BMVert] = []
        for v in (v0, v1, v2, v3):
            if v not in uniq:
                uniq.append(v)
        if len(uniq) >= 3:
            try:
                bm.faces.new(uniq)
            except ValueError:
                pass

    for i in range(len(profile) - 1):
        o0, o1 = outer_rings[i], outer_rings[i + 1]
        in0, in1 = inner_rings[i], inner_rings[i + 1]
        for s in range(col_count):
            add_quad(o0[s], o0[s + 1], o1[s + 1], o1[s])
            add_quad(in0[s], in1[s], in1[s + 1], in0[s + 1])
        if profile[i][2] > 0.0 or profile[i + 1][2] > 0.0:
            add_quad(in0[0], o0[0], o1[0], in1[0])
            add_quad(o0[col_count], in0[col_count], in1[col_count], o1[col_count])

    for s in range(col_count):
        add_quad(inner_rings[0][s], inner_rings[0][s + 1], outer_rings[0][s + 1], outer_rings[0][s])

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a)


def make_anatomical_loft(
    rings_spec: Sequence[Tuple[float, float, float, float, float]],
    segments: int,
    mat: bpy.types.Material,
    bone_a: str,
    bone_b: Optional[str] = None,
    blend_min: float = 0.0,
    blend_max: float = 0.0,
    cap_bottom: bool = True,
    cap_top: bool = True,
    smooth: bool = True,
) -> RigPart:
    """
    Loft an organic multi-ring cross section along Z with anatomical sculpting.
    Each ring spec is (z, rx, ry, y_offset, front_chest_contour).
    Blender -Y is front (face/chest/toes), +Y is back.
    """
    bm = bmesh.new()
    rings: List[List[bmesh.types.BMVert]] = []
    for z, rx, ry, y_off, front_contour in rings_spec:
        ring: List[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            ca = math.cos(ang)
            sa = math.sin(ang)
            vx = ca * rx
            vy = sa * ry + y_off
            if sa < 0.0 and front_contour > 0.0:
                # Dual bilateral pectoral / bust fullness on front (-Y)
                bilateral = 0.42 + 0.58 * min(1.0, abs(ca) * 1.35) * max(0.0, 1.0 - abs(abs(ca) - 0.58))
                vy -= (-sa) * front_contour * bilateral
            elif sa > 0.55 and rx > 0.08:
                # Subtle dorsal spine furrow along upper/mid back (+Y)
                spine_dip = (1.0 - min(1.0, abs(ca) * 2.4)) * 0.008
                vy -= spine_dip * sa
            ring.append(bm.verts.new((vx, vy, z)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                bm.faces.new([r0[s], r0[ns], r1[ns], r1[s]])
            except ValueError:
                pass

    if cap_bottom and len(rings) > 0:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_top and len(rings) > 0:
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(
        bm=bm,
        mat=mat,
        bone_a=bone_a,
        bone_b=bone_b,
        blend_axis=2,
        blend_min=blend_min,
        blend_max=blend_max,
        smooth=smooth,
    )


def make_sculpted_head(
    frame: str,
    head_base_z: float,
    head_r: float,
    head_h: float,
    skin_mat: bpy.types.Material,
    eye_white_mat: bpy.types.Material,
    iris_mat: bpy.types.Material,
    lip_mat: bpy.types.Material,
    bone_a: str = "Head",
    hair_mat: Optional[bpy.types.Material] = None,
    pupil_mat: Optional[bpy.types.Material] = None,
) -> List[RigPart]:
    """
    Build ONE high-resolution native (60x28) sculpted anatomical head mesh with
    deep recessed orbital sockets, wrapped upper & lower eyelid folds, seamless
    sculpted nose bridge/wings/nostrils, philtrum, tapered Cupid's bow lips with
    elliptical per-face lip coloring, flush ears, recessed glossy eyes + iris + pupil,
    and natural arched eyebrows. Built at native high density so zero features melt.
    """
    parts: List[RigPart] = []
    bm = bmesh.new()
    segs = 60
    is_fem = frame == "feminine"
    is_androg = frame == "androgynous"
    jaw_taper = 0.72 if is_fem else 0.80 if is_androg else 0.90
    cheek_width = 0.96 if is_fem else 0.99 if is_androg else 1.03
    brow_proj = 0.013 if is_fem else 0.016 if is_androg else 0.022

    # 28 dense anatomical horizontal latitude rings from smooth neck column -> chin -> cranium crown
    skull_profile = [
        (-0.10, 0.44, 0.46, 0.004),
        (-0.02, 0.48, 0.50, 0.002),
        (0.05, 0.50, 0.53, -0.006),
        (0.11, 0.54 * jaw_taper + 0.04, 0.58 * jaw_taper + 0.04, -0.018),
        (0.16, 0.65 * jaw_taper, 0.70 * jaw_taper, -0.017),
        (0.21, 0.74 * jaw_taper, 0.78, -0.014),
        (0.25, 0.79 * jaw_taper, 0.82, -0.012),
        (0.275, 0.82 * jaw_taper, 0.84, -0.011),
        (0.295, 0.83 * jaw_taper, 0.85, -0.010),
        (0.32, 0.85 * jaw_taper, 0.87, -0.009),
        (0.355, 0.88 * jaw_taper, 0.89, -0.008),
        (0.40, 0.92 * cheek_width, 0.92, -0.006),
        (0.445, 0.95 * cheek_width, 0.94, -0.005),
        (0.49, 0.97 * cheek_width, 0.96, -0.003),
        (0.53, 0.98 * cheek_width, 0.97, -0.001),
        (0.565, 0.98 * cheek_width, 0.98, 0.000),
        (0.595, 0.98 * cheek_width, 0.99, 0.001),
        (0.625, 0.98, 0.99, 0.002),
        (0.66, 0.97, 1.00, 0.003),
        (0.70, 0.97, 1.00, 0.005),
        (0.75, 0.96, 1.01, 0.007),
        (0.81, 0.94, 1.01, 0.009),
        (0.87, 0.88, 0.94, 0.010),
        (0.92, 0.76, 0.82, 0.010),
        (0.96, 0.56, 0.60, 0.009),
        (0.99, 0.28, 0.30, 0.006),
        (1.01, 0.015, 0.015, 0.005),
    ]

    rings: List[List[bmesh.types.BMVert]] = []
    ring_ts: List[float] = []
    ring_angs: List[float] = [(s / segs) * math.tau for s in range(segs)]

    for t_h, rx_s, ry_s, y_shift in skull_profile:
        z = head_base_z + t_h * head_h
        ring: List[bmesh.types.BMVert] = []
        ring_ts.append(t_h)
        for ang in ring_angs:
            ca = math.cos(ang)
            sa = math.sin(ang)
            vx = ca * head_r * rx_s
            vy = sa * head_r * ry_s + y_shift
            vz = z

            # Front facial anatomy sculpt on -Y hemisphere
            if sa < -0.10:
                abs_x = abs(ca)

                # 1. Deep concave orbital eye sockets beneath overhanging brow bone
                if 0.48 <= t_h <= 0.66 and abs_x <= 0.62:
                    eye_gauss = math.exp(-((t_h - 0.565) / 0.048) ** 2 - ((abs_x - 0.305) / 0.115) ** 2)
                    vy += eye_gauss * head_r * 0.235

                # 2. Defined sculpted upper & lower eyelid folds cradling the recessed eyeball
                if 0.50 <= t_h <= 0.64 and 0.13 <= abs_x <= 0.48:
                    upper_lid = math.exp(-((t_h - 0.604) / 0.017) ** 2 - ((abs_x - 0.305) / 0.105) ** 2)
                    lower_lid = math.exp(-((t_h - 0.522) / 0.016) ** 2 - ((abs_x - 0.305) / 0.095) ** 2)
                    vy -= (upper_lid * 0.0135 + lower_lid * 0.0095)
                    vz -= upper_lid * 0.003

                # 3. Sculpted brow bone arch + soft glabella valley + temple plane
                if 0.62 <= t_h <= 0.77 and abs_x < 0.76:
                    brow_arch = math.exp(-((t_h - 0.675) / 0.050) ** 2) * (1.0 - abs_x * 0.45)
                    glabella_dip = 0.003 * math.exp(-(abs_x / 0.075) ** 2)
                    vy -= max(0.0, brow_arch * brow_proj - glabella_dip)
                if 0.56 <= t_h <= 0.76 and 0.64 <= abs_x <= 0.86:
                    vy += 0.006 * math.exp(-((abs_x - 0.75) / 0.08) ** 2)

                # 4. Crisp sculpted nose bridge, tip projection & nostril alar wings
                if 0.36 <= t_h <= 0.64 and abs_x <= 0.20:
                    bridge_w = math.exp(-(abs_x / (0.062 if is_fem else 0.076)) ** 2)
                    if t_h >= 0.415:
                        bridge_h = math.sin(max(0.0, min(1.0, (0.635 - t_h) / 0.220)) * (math.pi * 0.56))
                        vy -= bridge_w * bridge_h * (0.025 if is_fem else 0.029)
                    else:
                        underside = max(0.0, (t_h - 0.36) / 0.055)
                        vy -= bridge_w * underside * (0.019 if is_fem else 0.023)
                    # Flared nostril wings near nasal base
                    wing = math.exp(-((t_h - 0.415) / 0.024) ** 2 - ((abs_x - 0.095) / 0.042) ** 2)
                    vy -= wing * 0.010

                # 5. Zygomatic cheekbones + soft buccal cheek hollow below
                if 0.42 <= t_h <= 0.55 and 0.34 <= abs_x <= 0.72:
                    cheek = math.exp(-((t_h - 0.475) / 0.052) ** 2 - ((abs_x - 0.52) / 0.14) ** 2)
                    vy -= cheek * (0.014 if is_fem else 0.011)
                if 0.24 <= t_h <= 0.38 and 0.36 <= abs_x <= 0.68:
                    hollow = math.exp(-((t_h - 0.31) / 0.055) ** 2 - ((abs_x - 0.50) / 0.12) ** 2)
                    vy += hollow * (0.009 if is_fem else 0.007)

                # 6. Continuous muzzle mound, philtrum groove, Cupid's bow upper/lower lips & mouth crease
                if 0.20 <= t_h <= 0.37 and abs_x <= 0.34:
                    muzzle = math.exp(-((t_h - 0.288) / 0.065) ** 2 - (abs_x / 0.24) ** 2)
                    vy -= muzzle * 0.0085
                    lip_lat = math.exp(-(abs_x / 0.165) ** 2)
                    cupid = 1.0 - 0.22 * math.exp(-(abs_x / 0.042) ** 2)
                    upper_lip = math.exp(-((t_h - 0.308) / 0.014) ** 2) * lip_lat * cupid
                    lower_lip = math.exp(-((t_h - 0.264) / 0.015) ** 2) * lip_lat
                    mouth_part = math.exp(-((t_h - 0.286) / 0.007) ** 2) * lip_lat
                    philtrum = math.exp(-((t_h - 0.346) / 0.020) ** 2 - (abs_x / 0.030) ** 2)
                    lip_vol = 0.0095 if is_fem else 0.0075
                    vy -= (upper_lip + lower_lip * 1.05) * lip_vol
                    vy += mouth_part * 0.007 + philtrum * 0.003

                # 7. Contoured chin & mentolabial shadow crease
                if 0.10 <= t_h <= 0.23 and abs_x < 0.36:
                    chin = math.exp(-((t_h - 0.155) / 0.045) ** 2 - (abs_x / 0.22) ** 2)
                    vy -= chin * (0.012 if is_fem else 0.015)

            # 8. Flush anatomical outer ear helix & inner concha on lateral sides
            if abs(ca) >= 0.92 and 0.44 <= t_h <= 0.62 and sa > -0.25 and sa < 0.35:
                ear_env = math.exp(-((t_h - 0.53) / 0.070) ** 2 - ((sa - 0.06) / 0.16) ** 2)
                inner_bowl = math.exp(-((t_h - 0.53) / 0.040) ** 2 - ((sa - 0.02) / 0.09) ** 2)
                ear_push = (ear_env * 0.016 - inner_bowl * 0.009) * (1.0 if ca > 0 else -1.0)
                vx += ear_push

            ring.append(bm.verts.new((vx, vy, vz)))
        rings.append(ring)

    # Smooth elliptical Cupid's bow lip color assignment (no square polygon patches!)
    for i in range(len(rings) - 1):
        t_mid = 0.5 * (ring_ts[i] + ring_ts[i + 1])
        for s in range(segs):
            ns = (s + 1) % segs
            ang_mid = 0.5 * (ring_angs[s] + (ring_angs[ns] if ns > 0 else math.tau))
            ca_m = math.cos(ang_mid)
            sa_m = math.sin(ang_mid)
            try:
                f = bm.faces.new([rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]])
                lip_ellip = ((t_mid - 0.286) / 0.028) ** 2 + (ca_m / 0.195) ** 2
                if sa_m < -0.78 and lip_ellip <= 1.0:
                    f.material_index = 1  # lip_mat (extra_mats[0])
                else:
                    f.material_index = 0
                f.smooth = True
            except ValueError:
                pass
    try:
        bm.faces.new(list(reversed(rings[0]))).material_index = 0
        bm.faces.new(list(rings[-1])).material_index = 0
    except ValueError:
        pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    parts.append(
        RigPart(
            bm=bm,
            mat=skin_mat,
            bone_a=bone_a,
            smooth=True,
            extra_mats=[lip_mat],
        )
    )

    # Expressive recessed eyes tucked cleanly behind sculpted eyelids inside orbital cavities
    eye_z = head_base_z + head_h * 0.562
    eye_x_off = head_r * 0.308
    eye_y = -head_r * 0.764
    eye_r = head_r * (0.146 if is_fem else 0.132)
    for sx in (-eye_x_off, eye_x_off):
        parts.append(
            make_icosphere(
                center=(sx, eye_y, eye_z),
                radii=(eye_r * 1.06, eye_r * 0.78, eye_r * 0.84),
                mat=eye_white_mat,
                bone_a=bone_a,
                subdivs=2,
                smooth=True,
            )
        )
        parts.append(
            make_icosphere(
                center=(sx, eye_y - eye_r * 0.56, eye_z),
                radii=(eye_r * 0.66, eye_r * 0.28, eye_r * 0.66),
                mat=iris_mat,
                bone_a=bone_a,
                subdivs=2,
                smooth=True,
            )
        )
        if pupil_mat is not None:
            parts.append(
                make_icosphere(
                    center=(sx, eye_y - eye_r * 0.74, eye_z),
                    radii=(eye_r * 0.38, eye_r * 0.14, eye_r * 0.38),
                    mat=pupil_mat,
                    bone_a=bone_a,
                    subdivs=1,
                    smooth=True,
                )
            )

    # Expressive low-arched eyebrows hugging the supraorbital brow ridge naturally
    if hair_mat is not None:
        brow_z = head_base_z + head_h * (0.638 if is_fem else 0.632)
        brow_y = -head_r * (0.945 if is_fem else 0.965)
        brow_thick = 0.0042 if is_fem else 0.0062
        for side_s in (-1.0, 1.0):
            parts.append(
                make_tube(
                    [
                        (side_s * eye_x_off * 0.52, brow_y - 0.004, brow_z - 0.002),
                        (side_s * eye_x_off * 0.98, brow_y + 0.001, brow_z + (0.005 if is_fem else 0.002)),
                        (side_s * eye_x_off * 1.44, brow_y + 0.015, brow_z - 0.003),
                    ],
                    [brow_thick * 0.78, brow_thick * 1.0, brow_thick * 0.40],
                    7,
                    hair_mat,
                    bone_names=[bone_a],
                )
            )

    return parts


def make_sculpted_monster_head(
    center: Vec3,
    radii: Vec3,
    snout_len: float,
    snout_w: float,
    skin_mat: bpy.types.Material,
    eye_mat: bpy.types.Material,
    bone_a: str = "Head",
    pupil_mat: Optional[bpy.types.Material] = None,
    brow_heavy: float = 0.024,
    jaw_drop: float = 0.0,
    subdivide: int = 0,
) -> List[RigPart]:
    """
    Build a native high-resolution (44x24) continuous beast/monster skull with heavy
    brow ridges, deeply recessed orbital sockets, crisp snout/muzzle, and recessed
    fierce eyes with pupils. Native high density avoids Catmull-Clark feature melt.
    """
    parts: List[RigPart] = []
    cx, cy, cz = center
    rx, ry, rz = radii
    segs = 44
    lat_rows = 24
    bm = bmesh.new()
    rings: List[List[bmesh.types.BMVert]] = []

    for li in range(lat_rows):
        v = li / (lat_rows - 1)
        phi = (v - 0.5) * math.pi  # -pi/2..+pi/2
        cp = math.cos(phi)
        sp = math.sin(phi)
        row: List[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            ca = math.cos(ang)
            sa = math.sin(ang)
            dx = ca * cp * rx
            dy = sa * cp * ry
            dz = sp * rz

            if sa < -0.15 and cp > 0.12:
                fwd_w = max(0.0, -sa)
                abs_x = abs(ca)
                # Tapered snout/muzzle extending along -Y
                if -0.45 <= sp <= 0.25 and abs_x <= 0.65:
                    snout_env = math.exp(-((sp + 0.10) / 0.34) ** 2 - (abs_x / max(0.28, snout_w)) ** 2)
                    dy -= snout_env * snout_len * fwd_w
                    dz -= snout_env * jaw_drop * 0.25
                # Deep recessed eye orbits above & outside snout bridge
                if 0.05 <= sp <= 0.55 and 0.20 <= abs_x <= 0.78:
                    orb = math.exp(-((sp - 0.28) / 0.16) ** 2 - ((abs_x - 0.46) / 0.16) ** 2)
                    dy += orb * rx * 0.28
                # Heavy overhanging supraorbital brow crest
                if 0.32 <= sp <= 0.74 and abs_x <= 0.80:
                    brow = math.exp(-((sp - 0.48) / 0.15) ** 2) * (1.0 - abs_x * 0.36)
                    dy -= brow * brow_heavy

            row.append(bm.verts.new((cx + dx, cy + dy, cz + dz)))
        rings.append(row)

    for li in range(lat_rows - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            try:
                f = bm.faces.new([rings[li][s], rings[li][ns], rings[li + 1][ns], rings[li + 1][s]])
                f.smooth = True
            except ValueError:
                pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    head_part = RigPart(bm=bm, mat=skin_mat, bone_a=bone_a, smooth=True)
    if subdivide > 0:
        head_part = subdivide_rig_part(head_part, levels=subdivide)
    parts.append(head_part)

    # Recessed fierce eyes nested deeply inside sculpted brow orbits
    eye_r = min(rx, rz) * 0.145
    ex = rx * 0.45
    ey = cy - ry * 0.72
    ez = cz + rz * 0.24
    for sx in (-ex, ex):
        parts.append(make_icosphere((cx + sx, ey, ez), (eye_r * 1.05, eye_r * 0.85, eye_r * 0.90), eye_mat, bone_a, subdivs=2))
        if pupil_mat is not None:
            parts.append(
                make_icosphere(
                    (cx + sx, ey - eye_r * 0.72, ez),
                    (eye_r * 0.34, eye_r * 0.22, eye_r * 0.56),
                    pupil_mat,
                    bone_a,
                    subdivs=1,
                )
            )
    return parts


def make_armor_chevron_band(
    z_center: float,
    rx: float,
    ry: float,
    height: float,
    v_dip: float,
    thickness: float,
    mat: bpy.types.Material,
    bone_a: str,
    bone_b: Optional[str] = None,
    blend_min: float = 0.0,
    blend_max: float = 0.0,
    trim_mat: Optional[bpy.types.Material] = None,
    segments: int = 24,
    y_bias: float = 0.0,
) -> List[RigPart]:
    """
    Create a wraparound articulated armor lame / V-chevron abdominal band with
    front downward V peak (-Y) and optional raised filigree trim along its lower rim.
    """
    out: List[RigPart] = []

    def _build_band(z_c: float, h: float, dr: float, m_mat: bpy.types.Material) -> RigPart:
        bm = bmesh.new()
        top_o: List[bmesh.types.BMVert] = []
        mid_o: List[bmesh.types.BMVert] = []
        bot_o: List[bmesh.types.BMVert] = []
        top_i: List[bmesh.types.BMVert] = []
        bot_i: List[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            ca = math.cos(ang)
            sa = math.sin(ang)
            front_w = max(0.0, -sa) ** 1.35
            dip = v_dip * front_w
            ox = ca * (rx + dr + front_w * 0.008)
            oy = sa * (ry + dr) + y_bias - front_w * 0.008
            mx = ca * (rx + dr + front_w * 0.011 + 0.0025)
            my = sa * (ry + dr + 0.0025) + y_bias - front_w * 0.010
            ix = ca * max(0.01, rx + dr - thickness)
            iy = sa * max(0.01, ry + dr - thickness) + y_bias
            zt = z_c + h * 0.5 - dip
            zm = z_c - dip
            zb = z_c - h * 0.5 - dip
            top_o.append(bm.verts.new((ox, oy, zt)))
            mid_o.append(bm.verts.new((mx, my, zm)))
            bot_o.append(bm.verts.new((ox, oy, zb)))
            top_i.append(bm.verts.new((ix, iy, zt)))
            bot_i.append(bm.verts.new((ix, iy, zb)))

        for s in range(segments):
            ns = (s + 1) % segments
            for fv in (
                [top_o[s], top_o[ns], mid_o[ns], mid_o[s]],
                [mid_o[s], mid_o[ns], bot_o[ns], bot_o[s]],
                [bot_i[s], bot_i[ns], top_i[ns], top_i[s]],
                [top_i[s], top_i[ns], top_o[ns], top_o[s]],
                [bot_o[s], bot_o[ns], bot_i[ns], bot_i[s]],
            ):
                try:
                    bm.faces.new(fv)
                except ValueError:
                    pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return RigPart(
            bm=bm,
            mat=m_mat,
            bone_a=bone_a,
            bone_b=bone_b,
            blend_min=blend_min,
            blend_max=blend_max,
            smooth=True,
        )

    out.append(_build_band(z_center, height, 0.0, mat))
    if trim_mat is not None:
        out.append(_build_band(z_center - height * 0.44, max(0.006, height * 0.18), 0.0025, trim_mat))
    return out


def make_fur_mantle(
    z_base: float,
    rx: float,
    ry: float,
    mat: bpy.types.Material,
    bone_a: str = "Spine_Upper",
    tuft_count: int = 22,
    scale: float = 1.0,
) -> List[RigPart]:
    """Sculpt a dense dark-fantasy fur pelt mantle draped smoothly across upper back and shoulders."""
    parts: List[RigPart] = []
    bm_base = bmesh.new()
    segs = 24
    rings = [
        (z_base - 0.025, 1.10, 0.94, 0.020),
        (z_base + 0.018, 1.05, 0.88, 0.018),
        (z_base + 0.060, 0.86, 0.76, 0.014),
    ]
    v_rings: List[List[bmesh.types.BMVert]] = []
    for rz, s_x, s_y, y_back in rings:
        row: List[bmesh.types.BMVert] = []
        for i in range(segs):
            ang = math.radians(-24.0 + (i / (segs - 1)) * 228.0)
            px = math.cos(ang) * rx * s_x
            py = math.sin(ang) * ry * s_y + y_back
            sh_lift = 0.020 * abs(math.cos(ang)) + (0.016 if math.sin(ang) > 0 else 0.0)
            row.append(bm_base.verts.new((px, py, rz + sh_lift * scale)))
        v_rings.append(row)
    for ri in range(len(v_rings) - 1):
        for i in range(segs - 1):
            try:
                bm_base.faces.new([v_rings[ri][i], v_rings[ri][i + 1], v_rings[ri + 1][i + 1], v_rings[ri + 1][i]])
            except ValueError:
                pass
    bmesh.ops.solidify(bm_base, geom=list(bm_base.faces), thickness=0.024 * scale)
    bmesh.ops.recalc_face_normals(bm_base, faces=bm_base.faces)
    parts.append(subdivide_rig_part(RigPart(bm=bm_base, mat=mat, bone_a=bone_a, smooth=True), levels=1))

    # Organic curved fur lock wisps arcing gracefully down shoulders & back
    for idx in range(tuft_count):
        t = idx / max(1, tuft_count - 1)
        ang = math.radians(-18.0 + t * 216.0)
        ca = math.cos(ang)
        sa = math.sin(ang)
        jitter = math.sin(idx * 3.7) * 0.008 * scale
        tx = ca * (rx * 0.96 + jitter)
        ty = sa * (ry * 0.86) + 0.022
        tz = z_base + (0.028 if abs(ca) > 0.6 else 0.040) * scale
        p0 = (tx * 0.94, ty * 0.94, tz + 0.022 * scale)
        p1 = (tx * 1.06, ty * 1.05, tz - 0.015 * scale)
        p2 = (tx * 1.12, ty * 1.10, tz - 0.052 * scale)
        parts.append(make_tube([p0, p1, p2], [0.016 * scale, 0.014 * scale, 0.004 * scale], 6, mat, bone_names=[bone_a]))
    return parts


def make_ornate_pauldron(
    side_sx: float,
    center: Vec3,
    scale: float,
    mat_main: bpy.types.Material,
    mat_trim: bpy.types.Material,
    mat_dark: bpy.types.Material,
    bone_a: str,
    beast_crest: bool = True,
) -> List[RigPart]:
    """
    Sculpt a multi-tiered dark-fantasy armored pauldron with overlapping articulated
    lames, raised gold filigree border trim, studs, and optional beast-head crest relief.
    """
    cx, cy, cz = center
    s = scale
    parts: List[RigPart] = []

    # 1. Main curved upper shoulder dome (beveled & contoured)
    parts.append(
        make_icosphere(
            center=(cx, cy, cz),
            radii=(0.074 * s, 0.082 * s, 0.062 * s),
            mat=mat_main,
            bone_a=bone_a,
            subdivs=2,
            rot_deg=(0.0, side_sx * -12.0, 0.0),
        )
    )
    # Upper ornate filigree trim ridge across top arc
    parts.append(
        make_beveled_box(
            center=(cx + side_sx * 0.010 * s, cy, cz + 0.044 * s),
            size=(0.118 * s, 0.026 * s, 0.022 * s),
            mat=mat_trim,
            bone_a=bone_a,
            bevel=0.005 * s,
            rot_deg=(0.0, side_sx * -18.0, 0.0),
            taper_top=0.82,
        )
    )
    # Inner gorget-facing neck guard flange with gold rim
    parts.append(
        make_beveled_box(
            center=(cx - side_sx * 0.052 * s, cy, cz + 0.036 * s),
            size=(0.026 * s, 0.115 * s, 0.056 * s),
            mat=mat_trim,
            bone_a=bone_a,
            bevel=0.005 * s,
            rot_deg=(0.0, side_sx * 24.0, 0.0),
            taper_top=0.72,
        )
    )

    # 2. Two overlapping lower articulating arm lames with gold border edges
    for lame_i in range(2):
        off_z = -(0.036 + lame_i * 0.032) * s
        off_x = side_sx * (0.048 + lame_i * 0.012) * s
        lame_w = (0.046 - lame_i * 0.006) * s
        lame_d = (0.128 - lame_i * 0.014) * s
        tilt = side_sx * (-26.0 - lame_i * 10.0)
        parts.append(
            make_beveled_box(
                center=(cx + off_x, cy, cz + off_z),
                size=(lame_w, lame_d, 0.036 * s),
                mat=mat_dark if lame_i == 0 else mat_main,
                bone_a=bone_a,
                bevel=0.006 * s,
                rot_deg=(0.0, tilt, 0.0),
                taper_bot=1.10,
            )
        )
        parts.append(
            make_beveled_box(
                center=(cx + off_x + side_sx * 0.008 * s, cy, cz + off_z - 0.015 * s),
                size=(lame_w * 0.85, lame_d * 1.02, 0.010 * s),
                mat=mat_trim,
                bone_a=bone_a,
                bevel=0.003 * s,
                rot_deg=(0.0, tilt, 0.0),
            )
        )

    # 3. Embossed Lion / Beast Relief Crest facing outward (+side_sx) on bulky/champion armor
    if beast_crest:
        crest_x = cx + side_sx * 0.068 * s
        # Sculpted mane ring
        parts.append(
            make_icosphere(
                center=(crest_x, cy - 0.004 * s, cz + 0.006 * s),
                radii=(0.022 * s, 0.050 * s, 0.048 * s),
                mat=mat_trim,
                bone_a=bone_a,
                subdivs=1,
            )
        )
        # Beast brow & snout projecting outward
        parts.append(
            make_beveled_box(
                center=(crest_x + side_sx * 0.016 * s, cy - 0.006 * s, cz + 0.004 * s),
                size=(0.028 * s, 0.042 * s, 0.040 * s),
                mat=mat_main,
                bone_a=bone_a,
                bevel=0.006 * s,
                taper_top=0.82,
            )
        )
        # Sharp upper brow ridges & swept ear spikes
        for e_y in (-0.020 * s, 0.016 * s):
            parts.append(
                make_beveled_box(
                    center=(crest_x + side_sx * 0.010 * s, cy + e_y, cz + 0.032 * s),
                    size=(0.020 * s, 0.016 * s, 0.026 * s),
                    mat=mat_trim,
                    bone_a=bone_a,
                    bevel=0.003 * s,
                    rot_deg=(0.0, side_sx * -18.0, 0.0),
                    taper_top=0.35,
                )
            )
    else:
        # Winged ridge crest & riveted filigree stud
        parts.append(
            make_beveled_box(
                center=(cx + side_sx * 0.054 * s, cy, cz + 0.012 * s),
                size=(0.022 * s, 0.056 * s, 0.024 * s),
                mat=mat_trim,
                bone_a=bone_a,
                bevel=0.004 * s,
                rot_deg=(0.0, side_sx * -22.0, 0.0),
            )
        )

    return parts


def make_articulated_gauntlet(
    side_sx: float,
    sh_arm_x: float,
    arm_thin: float,
    is_fem: bool,
    is_heavy: bool,
    mat_vambrace: bpy.types.Material,
    mat_trim: bpy.types.Material,
    mat_hand: bpy.types.Material,
    bone_elbow: str,
    bone_hand: str,
    bone_upper_arm: str,
) -> List[RigPart]:
    """
    Sculpt an elbow couter guard, fluted forearm vambrace with filigree trim cuffs &
    optional forearm armor fins, dorsal hand guard, and articulated fingers + thumb.
    """
    parts: List[RigPart] = []
    fore_x = (sh_arm_x + 0.012) * side_sx
    hand_x = (sh_arm_x + 0.022) * side_sx
    h_scale = 0.84 if is_fem else 1.0

    # 1. Sculpted Elbow Couter Cap (outside/back of elbow)
    if is_heavy:
        parts.append(
            make_icosphere(
                center=(fore_x + side_sx * 0.020 * arm_thin, 0.014, 0.72),
                radii=(0.034 * arm_thin, 0.032 * arm_thin, 0.042 * arm_thin),
                mat=mat_vambrace,
                bone_a=bone_upper_arm,
                subdivs=1,
            )
        )
        parts.append(
            make_beveled_box(
                center=(fore_x + side_sx * 0.042 * arm_thin, 0.016, 0.72),
                size=(0.018 * arm_thin, 0.022, 0.026),
                mat=mat_trim,
                bone_a=bone_upper_arm,
                bevel=0.004,
                taper_top=0.45,
            )
        )

    # 2. Contoured Fluted Vambrace + Flush Wrist/Elbow Cuffs (smooth 18 segments, no bulky rings)
    parts.append(
        make_lathe(
            [
                (0.030 * arm_thin, 0.53),
                (0.038 * arm_thin, 0.57),
                (0.044 * arm_thin, 0.64),
                (0.047 * arm_thin, 0.70),
                (0.042 * arm_thin, 0.725),
            ],
            18,
            mat_vambrace,
            bone_elbow,
            offset=(fore_x, -0.015, 0.0),
        )
    )
    for cuff_z, cuff_r in ((0.542, 0.033 * arm_thin), (0.696, 0.047 * arm_thin)):
        parts.append(
            make_lathe(
                [(cuff_r, cuff_z - 0.007), (cuff_r + 0.0022, cuff_z), (cuff_r, cuff_z + 0.007)],
                18,
                mat_trim,
                bone_elbow,
                offset=(fore_x, -0.015, 0.0),
            )
        )

    # Outer forearm steel armor fins (heavy armored builds)
    if is_heavy:
        for fin_i, fin_z in enumerate((0.60, 0.65)):
            parts.append(
                make_beveled_box(
                    center=(fore_x + side_sx * (0.048 - fin_i * 0.003) * arm_thin, -0.008, fin_z),
                    size=(0.028 * arm_thin, 0.014, 0.032),
                    mat=mat_trim if fin_i == 1 else mat_vambrace,
                    bone_a=bone_elbow,
                    bevel=0.003,
                    rot_deg=(0.0, side_sx * (32.0 + fin_i * 8.0), 0.0),
                    taper_top=0.32,
                )
            )

    # 3. Sculpted Metacarpal Palm + Armored Back-of-Hand Plate + Knuckle Ridge
    palm_mat = mat_vambrace if is_heavy else mat_hand
    parts.append(
        make_beveled_box(
            center=(hand_x, -0.034, 0.500),
            size=(0.042 * h_scale, 0.052 * h_scale, 0.050 * h_scale),
            mat=palm_mat,
            bone_a=bone_hand,
            bevel=0.009 * h_scale,
            taper_bot=0.88,
        )
    )
    if is_heavy:
        parts.append(
            make_beveled_box(
                center=(hand_x + side_sx * 0.016 * h_scale, -0.036, 0.502),
                size=(0.016 * h_scale, 0.046 * h_scale, 0.042 * h_scale),
                mat=mat_trim,
                bone_a=bone_hand,
                bevel=0.004 * h_scale,
            )
        )

    # 4. Individual Articulated Fingers & Thumb
    finger_r = 0.0068 * h_scale
    for fi, fy in enumerate((-0.050, -0.039, -0.028, -0.018)):
        f_len = (0.036 if fi in (1, 2) else 0.030) * h_scale
        parts.append(
            make_tube(
                [
                    (hand_x, fy * h_scale, 0.478),
                    (hand_x - side_sx * 0.008 * h_scale, fy * h_scale - 0.006, 0.478 - f_len * 0.55),
                    (hand_x - side_sx * 0.018 * h_scale, fy * h_scale - 0.004, 0.478 - f_len),
                ],
                [finger_r, finger_r * 0.88, finger_r * 0.65],
                6,
                mat_hand,
                bone_names=[bone_hand],
            )
        )
    # Thumb curving subtly forward/inward
    parts.append(
        make_tube(
            [
                (hand_x - side_sx * 0.014 * h_scale, -0.054 * h_scale, 0.508),
                (hand_x - side_sx * 0.024 * h_scale, -0.068 * h_scale, 0.488),
            ],
            [finger_r * 1.12, finger_r * 0.72],
            6,
            mat_hand,
            bone_names=[bone_hand],
        )
    )
    return parts


def make_waist_harness_and_tassets(
    w_scale: float,
    is_fem: bool,
    is_heavy: bool,
    is_robed: bool,
    mats: Dict[str, bpy.types.Material],
) -> List[RigPart]:
    """
    Sculpt layered studded leather belts, ornate gold buckle, hip tassets, leather
    scabbard/pouch, draped cloth war-tabard, and hanging waist chains/medallions.
    """
    parts: List[RigPart] = []
    belt_rx = (0.152 if is_fem else 0.156) * w_scale
    belt_z = 0.618 if is_fem else 0.592

    # 1. Double-wrapped leather waist belt + diagonal secondary sword-belt strap
    parts.append(
        make_lathe(
            [(belt_rx * 0.94, belt_z - 0.028), (belt_rx * 1.02, belt_z), (belt_rx * 0.94, belt_z + 0.028)],
            18,
            mats["leather"],
            "Hips",
            scale_xy=(1.04, 0.80),
        )
    )
    parts.append(
        make_beveled_box(
            center=(0.0, -belt_rx * 0.82, belt_z + 0.002),
            size=(0.062 if is_fem else 0.074, 0.028, 0.052),
            mat=mats["accent"],
            bone_a="Hips",
            bevel=0.008,
        )
    )
    parts.append(
        make_beveled_box(
            center=(0.0, -belt_rx * 0.85, belt_z + 0.002),
            size=(0.036, 0.018, 0.030),
            mat=mats["dark_steel"],
            bone_a="Hips",
            bevel=0.005,
        )
    )

    # Diagonal lower sword belt on armored & slender builds
    if not is_robed:
        parts.append(
            make_lathe(
                [(belt_rx * 0.96, belt_z - 0.056), (belt_rx * 1.03, belt_z - 0.038), (belt_rx * 0.96, belt_z - 0.020)],
                16,
                mats["leather"],
                "Hips",
                rot_deg=(0.0, 5.5, 0.0),
                scale_xy=(1.05, 0.81),
            )
        )

        # Left-hip leather scabbard sheath + gold chape tip
        parts.append(
            make_beveled_box(
                center=(belt_rx * 0.98, 0.06, belt_z - 0.19),
                size=(0.038, 0.072, 0.36),
                mat=mats["leather"],
                bone_a="Hips",
                bevel=0.007,
                rot_deg=(-28.0, 8.0, -6.0),
                taper_bot=0.55,
            )
        )
        parts.append(
            make_beveled_box(
                center=(belt_rx * 1.01, -0.02, belt_z - 0.05),
                size=(0.044, 0.080, 0.046),
                mat=mats["accent"],
                bone_a="Hips",
                bevel=0.005,
                rot_deg=(-28.0, 8.0, -6.0),
            )
        )

    # 2. Gold belt rivet studs around hips
    for s_ang in (-135, -90, -45, 45, 90, 135):
        a = math.radians(s_ang)
        sx = math.cos(a) * belt_rx * 1.04
        sy = math.sin(a) * belt_rx * 0.82
        parts.append(
            make_icosphere(
                center=(sx, sy, belt_z),
                radii=(0.012, 0.012, 0.012),
                mat=mats["accent"],
                bone_a="Hips",
                subdivs=1,
            )
        )

    # 3. Draped Crimson/House-Color Battle Tabard with layered gold edge trim (front & rear)
    if not is_robed:
        tab_w = (0.115 if is_fem else 0.130) * w_scale
        tab_len = 0.28 if is_heavy else 0.24
        # Front tabard
        parts.append(
            make_beveled_box(
                center=(0.0, -belt_rx * 0.88, belt_z - tab_len * 0.50),
                size=(tab_w, 0.022, tab_len),
                mat=mats["cloth"],
                bone_a="Hips",
                bevel=0.005,
                rot_deg=(7.5, 0.0, 0.0),
                taper_top=0.84,
                taper_bot=1.18,
            )
        )
        # Smoothly draped catenary medallion chains hugging flush against the front tabard
        for side_sx in (-1.0, 1.0):
            pts: List[Vec3] = []
            x0, x1 = side_sx * 0.022, side_sx * 0.095
            z0 = belt_z - 0.018
            for ci in range(9):
                t = ci / 8.0
                sag = 4.0 * t * (1.0 - t)
                px = x0 + (x1 - x0) * t
                pz = z0 - sag * 0.068
                # Follow tabard forward slope cleanly without poking out
                py = -belt_rx * 0.87 - 0.014 - (z0 - pz) * 0.13
                pts.append((px, py, pz))
            parts.append(make_tube(pts, [0.0042] * 9, 6, mats["accent"], bone_names=["Hips"]))
            mid_pt = pts[4]
            parts.append(
                make_icosphere(
                    center=(mid_pt[0], mid_pt[1] - 0.004, mid_pt[2] - 0.008),
                    radii=(0.010, 0.006, 0.013),
                    mat=mats["accent"],
                    bone_a="Hips",
                    subdivs=1,
                )
            )

        # Layered Armored Hip Tassets flanking both thighs (subdivided for smooth curvature)
        if is_heavy:
            for side_sx in (-1.0, 1.0):
                tx = side_sx * (belt_rx * 0.98)
                parts.append(
                    subdivide_rig_part(
                        make_beveled_box(
                            center=(tx, -0.015, belt_z - 0.115),
                            size=(0.030, 0.150, 0.190),
                            mat=mats["dark_steel"],
                            bone_a="Hips",
                            bevel=0.007,
                            rot_deg=(0.0, side_sx * -14.0, 0.0),
                            taper_bot=1.18,
                        ),
                        levels=1,
                    )
                )
                parts.append(
                    subdivide_rig_part(
                        make_beveled_box(
                            center=(tx + side_sx * 0.011, -0.015, belt_z - 0.195),
                            size=(0.020, 0.162, 0.018),
                            mat=mats["accent"],
                            bone_a="Hips",
                            bevel=0.004,
                            rot_deg=(0.0, side_sx * -14.0, 0.0),
                            taper_bot=1.15,
                        ),
                        levels=1,
                    )
                )

    return parts


def make_fluted_greave_and_sabaton(
    side_sx: float,
    lx: float,
    leg_thin: float,
    is_fem: bool,
    is_heavy: bool,
    mats: Dict[str, bpy.types.Material],
) -> List[RigPart]:
    """Sculpt thigh cuisse, winged knee poleyn, fluted shin greave, and armored sabaton boot."""
    parts: List[RigPart] = []
    # Thigh cuisse plate on armored builds
    if is_heavy:
        parts.append(
            make_beveled_box(
                center=(lx, -0.038 * leg_thin, 0.42),
                size=(0.108 * leg_thin, 0.072 * leg_thin, 0.175),
                mat=mats["dark_steel"],
                bone_a=f"Thigh_{'L' if side_sx > 0 else 'R'}",
                bevel=0.010,
                taper_top=1.08,
                taper_bot=0.88,
            )
        )
        parts.append(
            make_beveled_box(
                center=(lx, -0.068 * leg_thin, 0.348),
                size=(0.088 * leg_thin, 0.024, 0.016),
                mat=mats["accent"],
                bone_a=f"Thigh_{'L' if side_sx > 0 else 'R'}",
                bevel=0.004,
            )
        )

    shin_bone = f"Shin_{'L' if side_sx > 0 else 'R'}"
    foot_bone = f"Foot_{'L' if side_sx > 0 else 'R'}"

    # Winged Knee Cop (Poleyn) with central keel + outer wing guard
    parts.append(
        make_icosphere(
            center=(lx, -0.056, 0.302),
            radii=((0.048 if is_fem else 0.056) * leg_thin, 0.040, 0.054),
            mat=mats["steel"] if is_heavy else mats["leather"],
            bone_a=shin_bone,
            subdivs=2,
        )
    )
    parts.append(
        make_beveled_box(
            center=(lx, -0.072, 0.302),
            size=(0.020 * leg_thin, 0.028, 0.064),
            mat=mats["accent"],
            bone_a=shin_bone,
            bevel=0.004,
            taper_top=0.65,
            taper_bot=0.65,
        )
    )
    if is_heavy:
        parts.append(
            make_beveled_box(
                center=(lx + side_sx * 0.052 * leg_thin, -0.030, 0.302),
                size=(0.022, 0.058, 0.056),
                mat=mats["accent"],
                bone_a=shin_bone,
                bevel=0.005,
                rot_deg=(0.0, side_sx * -18.0, 0.0),
                taper_top=0.72,
            )
        )

    # Fluted Shin Greave + Central Armor Keel + Gold Ankle Cuff (smooth 18 segments)
    parts.append(
        make_lathe(
            [
                (0.043 * leg_thin, 0.072),
                (0.054 * leg_thin, 0.16),
                (0.060 * leg_thin, 0.25),
                (0.058 * leg_thin, 0.295),
            ],
            18,
            mats["dark_steel"] if is_heavy else mats["leather"],
            shin_bone,
            offset=(lx, 0.005, 0.0),
        )
    )
    parts.append(
        make_beveled_box(
            center=(lx, -0.054 * leg_thin, 0.185),
            size=(0.022 * leg_thin, 0.026, 0.185),
            mat=mats["accent"] if is_heavy else mats["steel"],
            bone_a=shin_bone,
            bevel=0.005,
            taper_top=0.75,
            taper_bot=0.65,
        )
    )
    parts.append(
        make_lathe(
            [(0.046 * leg_thin, 0.076), (0.050 * leg_thin, 0.088), (0.046 * leg_thin, 0.100)],
            12,
            mats["accent"],
            shin_bone,
            offset=(lx, 0.004, 0.0),
        )
    )

    # Articulated Armored Sabaton / Sculpted Boot
    foot_w = (0.082 if is_fem else 0.098) * leg_thin
    foot_l = 0.192 if is_fem else 0.205
    parts.append(
        make_beveled_box(
            center=(lx, -0.044, 0.044),
            size=(foot_w, foot_l, 0.082),
            mat=mats["dark_steel"],
            bone_a=foot_bone,
            bevel=0.014,
            taper_top=0.84,
        )
    )
    # Boot tread sole + toe cap armor lame
    parts.append(
        make_beveled_box(
            center=(lx, -0.046, 0.012),
            size=(foot_w * 1.06, foot_l * 1.04, 0.022),
            mat=mats["leather"],
            bone_a=foot_bone,
            bevel=0.005,
        )
    )
    parts.append(
        make_beveled_box(
            center=(lx, -0.105, 0.048),
            size=(foot_w * 0.88, 0.072, 0.048),
            mat=mats["steel"] if is_heavy else mats["accent"],
            bone_a=foot_bone,
            bevel=0.008,
            taper_top=0.72,
        )
    )
    if is_heavy:
        # Gothic sabaton toe crest/spur accents
        for s_x in (-0.018, 0.018):
            parts.append(
                make_beveled_box(
                    center=(lx + s_x, -0.118, 0.076),
                    size=(0.012, 0.016, 0.024),
                    mat=mats["accent"],
                    bone_a=foot_bone,
                    bevel=0.003,
                    rot_deg=(-25.0, 0.0, 0.0),
                    taper_top=0.35,
                )
            )
    return parts


def make_tattered_cloak(mats: Dict[str, bpy.types.Material], bone_a: str = "Spine_Upper") -> List[RigPart]:
    """
    Sculpt a flowing dark-fantasy cloth cape with natural vertical folds, shoulder
    fur pelt drape, twin gold clasp medallions, and jagged weathered tattered lower hem.
    """
    parts: List[RigPart] = []
    bm = bmesh.new()
    cols = 15
    rows = 7
    top_z = 0.03
    bot_z = -0.84

    grid: List[List[bmesh.types.BMVert]] = []
    for ri in range(rows):
        t = ri / (rows - 1)
        z_base = top_z + (bot_z - top_z) * t
        half_w = 0.165 + 0.195 * (t ** 0.85)
        y_back = 0.078 + 0.145 * t + 0.032 * math.sin(t * math.pi)
        row: List[bmesh.types.BMVert] = []
        for ci in range(cols):
            u = (ci / (cols - 1)) * 2.0 - 1.0  # -1..+1
            vx = u * half_w
            # Deep organic drapery folds
            fold = math.sin(u * math.pi * 2.5) * (0.008 + 0.024 * t) + math.cos(u * math.pi * 4.0) * 0.010 * t
            vy = y_back + fold - (1.0 - abs(u)) * 0.012
            # Tattered jagged bottom teeth along final row
            if ri == rows - 1:
                rag = ((ci % 2) * 0.055) + 0.025 * math.sin(ci * 2.7)
                vz = z_base + rag - (abs(u) * 0.035)
            else:
                vz = z_base - (abs(u) * 0.018 * t)
            row.append(bm.verts.new((vx, vy, vz)))
        grid.append(row)

    for ri in range(rows - 1):
        for ci in range(cols - 1):
            try:
                bm.faces.new([grid[ri][ci], grid[ri][ci + 1], grid[ri + 1][ci + 1], grid[ri + 1][ci]])
            except ValueError:
                pass
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.014)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts.append(RigPart(bm=bm, mat=mats["cloth"], bone_a=bone_a, smooth=True))

    # Fur collar wrap + twin chest clasp medallions at cape shoulders
    parts.extend(make_fur_mantle(z_base=-0.01, rx=0.17, ry=0.12, mat=mats["fur"], bone_a=bone_a, tuft_count=12, scale=0.88))
    for sx in (-1.0, 1.0):
        parts.append(
            make_icosphere(
                center=(sx * 0.115, -0.055, 0.012),
                radii=(0.024, 0.012, 0.024),
                mat=mats["accent"],
                bone_a=bone_a,
                subdivs=1,
            )
        )
    return parts


def make_hair_ribbon_strand(
    points: Sequence[Vec3],
    widths: Sequence[float],
    thickness: float,
    mat: bpy.types.Material,
    bone_a: str = "Head",
    smooth: bool = True,
) -> RigPart:
    """Create a sculpted tapered ribbon lock of hair following a 3D curve."""
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    rings: List[List[bmesh.types.BMVert]] = []
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()
        if tangent.length < 1e-5:
            tangent = Vector((0.0, 0.0, -1.0))
        normal = p.copy()
        normal.z = 0.0
        if normal.length < 1e-4:
            normal = Vector((0.0, 1.0, 0.0))
        normal.normalize()
        side = tangent.cross(normal)
        if side.length < 1e-4:
            side = Vector((1.0, 0.0, 0.0))
        side.normalize()
        hw = widths[i] * 0.5
        ht = thickness * (0.45 if i == len(pts) - 1 else 0.5)
        rings.append([
            bm.verts.new(p - side * hw + normal * ht),
            bm.verts.new(p + side * hw + normal * ht),
            bm.verts.new(p + side * hw * 0.8 - normal * ht),
            bm.verts.new(p - side * hw * 0.8 - normal * ht),
        ])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(4):
            ns = (s + 1) % 4
            try:
                bm.faces.new([r0[s], r0[ns], r1[ns], r1[s]])
            except ValueError:
                pass
    if len(rings) >= 2:
        try:
            bm.faces.new(list(reversed(rings[0])))
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=smooth)


def make_pleated_skirt(
    top_z: float,
    bot_z: float,
    top_rx: float,
    top_ry: float,
    bot_rx: float,
    bot_ry: float,
    pleats: int,
    mat: bpy.types.Material,
    bone_a: str = "Hips",
    pleat_amp: float = 0.012,
    y_off: float = 0.004,
) -> RigPart:
    """Sculpt an open pleated battle-skirt / armored tasset / robe hem."""
    bm = bmesh.new()
    segs = max(12, pleats * 2)
    z_steps = 4
    rings: List[List[bmesh.types.BMVert]] = []
    for zi in range(z_steps):
        t = zi / (z_steps - 1)
        z = top_z + (bot_z - top_z) * t
        rx = top_rx + (bot_rx - top_rx) * t
        ry = top_ry + (bot_ry - top_ry) * t
        ring: List[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            ripple = math.cos(ang * pleats) * pleat_amp * (0.2 + 0.8 * t)
            vx = math.cos(ang) * (rx + ripple)
            vy = math.sin(ang) * (ry + ripple) + y_off
            ring.append(bm.verts.new((vx, vy, z)))
        rings.append(ring)
    for zi in range(z_steps - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            try:
                bm.faces.new([rings[zi][s], rings[zi][ns], rings[zi + 1][ns], rings[zi + 1][s]])
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=True)


def make_tube(
    points: Sequence[Vec3],
    radii: Sequence[float],
    segments: int,
    mat: bpy.types.Material,
    bone_names: Optional[Sequence[str]] = None,
    bone_a: str = "Root",
    cap_ends: bool = True,
    smooth: bool = True,
) -> RigPart:
    """Sweeps a smoothly oriented circular/elliptical tube along a 3D spine polyline."""
    bm = bmesh.new()
    rings: List[List[bmesh.types.BMVert]] = []
    pts = [Vector(p) for p in points]

    prev_up = Vector((0.0, 0.0, 1.0))
    for idx, p in enumerate(pts):
        if idx == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()
        if tangent.length < 1e-5:
            tangent = Vector((0.0, 0.0, 1.0))

        side = tangent.cross(prev_up)
        if side.length < 1e-4:
            alt = Vector((1.0, 0.0, 0.0)) if abs(tangent.x) < 0.8 else Vector((0.0, 1.0, 0.0))
            side = tangent.cross(alt)
        side.normalize()
        binorm = side.cross(tangent).normalized()
        prev_up = binorm

        rad = max(0.002, radii[idx])
        ring: List[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            offset = (side * math.cos(ang) + binorm * math.sin(ang)) * rad
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                bm.faces.new([rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]])
            except ValueError:
                pass

    if cap_ends and len(rings) >= 2:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    resolved_a = bone_names[0] if bone_names else bone_a
    resolved_b = bone_names[-1] if bone_names and len(bone_names) > 1 and bone_names[-1] != resolved_a else None
    z0 = min(p.z for p in pts)
    z1 = max(p.z for p in pts)
    return RigPart(
        bm=bm,
        mat=mat,
        bone_a=resolved_a,
        bone_b=resolved_b,
        blend_axis=2,
        blend_min=z0,
        blend_max=z1 if z1 > z0 + 1e-4 else z0 + 0.01,
        smooth=smooth,
    )


def _sample_polyline(points: Sequence[Vector], radii: Sequence[float], t: float) -> Tuple[Vector, float]:
    if len(points) == 1:
        return points[0].copy(), radii[0]
    seg_total = len(points) - 1
    scaled = max(0.0, min(float(seg_total), t * seg_total))
    idx = min(seg_total - 1, int(scaled))
    local_t = scaled - idx
    p = points[idx].lerp(points[idx + 1], local_t)
    r = radii[idx] * (1.0 - local_t) + radii[idx + 1] * local_t
    return p, r


def make_bark_tube(
    points: Sequence[Vec3],
    radii: Sequence[float],
    segments: int,
    mat: bpy.types.Material,
    bone_a: str = "Root",
    rib_count: int = 0,
    rib_amp: float = 0.0,
    twist_deg: float = 0.0,
    ring_cycles: int = 0,
    ring_amp: float = 0.0,
    cap_ends: bool = True,
    smooth: bool = True,
) -> RigPart:
    """Sweep a fluted or growth-ringed trunk/root/cactus tube along a 3D spine."""
    bm = bmesh.new()
    base_pts = [Vector(p) for p in points]
    base_rads = list(radii)

    sampled_pts: List[Vector] = []
    sampled_rads: List[float] = []
    if ring_cycles > 0:
        total_rings = max(len(base_pts), ring_cycles * 2 + 1)
        for s_idx in range(total_rings):
            t = s_idx / max(1, total_rings - 1)
            p, r = _sample_polyline(base_pts, base_rads, t)
            # Alternating tucked bark notch & raised shelf ridge mimics coconut palm leaf-scars
            cycle_pos = (s_idx % 2)
            r_mod = r * (1.0 + (ring_amp if cycle_pos == 1 else -ring_amp * 0.55))
            sampled_pts.append(p)
            sampled_rads.append(max(0.004, r_mod))
    else:
        sampled_pts = base_pts
        sampled_rads = base_rads

    rings: List[List[bmesh.types.BMVert]] = []
    prev_up = Vector((0.0, 0.0, 1.0))
    twist_rad = math.radians(twist_deg)
    n_pts = len(sampled_pts)
    for idx, p in enumerate(sampled_pts):
        if idx == 0:
            tangent = (sampled_pts[1] - sampled_pts[0]).normalized()
        elif idx == n_pts - 1:
            tangent = (sampled_pts[-1] - sampled_pts[-2]).normalized()
        else:
            tangent = (sampled_pts[idx + 1] - sampled_pts[idx - 1]).normalized()
        if tangent.length < 1e-5:
            tangent = Vector((0.0, 0.0, 1.0))

        side = tangent.cross(prev_up)
        if side.length < 1e-4:
            alt = Vector((1.0, 0.0, 0.0)) if abs(tangent.x) < 0.8 else Vector((0.0, 1.0, 0.0))
            side = tangent.cross(alt)
        side.normalize()
        binorm = side.cross(tangent).normalized()
        prev_up = binorm

        frac = idx / max(1, n_pts - 1)
        rad = max(0.003, sampled_rads[idx])
        ring: List[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            flute = 0.0
            if rib_count > 0 and rib_amp != 0.0:
                flute = math.cos(ang * rib_count + frac * twist_rad) * rib_amp
            eff_r = max(0.002, rad + flute)
            offset = (side * math.cos(ang) + binorm * math.sin(ang)) * eff_r
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                bm.faces.new([rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]])
            except ValueError:
                pass

    if cap_ends and len(rings) >= 2:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=smooth)


def make_faceted_rock(
    center: Vec3,
    radii: Vec3,
    mat: bpy.types.Material,
    bone_a: str = "Root",
    subdivs: int = 2,
    noise_amp: float = 0.16,
    noise_seed: int = 1,
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
    cleave_planes: int = 6,
    flat_base: bool = True,
    smooth: bool = False,
) -> RigPart:
    """Sculpt an angular cleaved crag/boulder with flat fracture planes and grounded base."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)

    # Low-frequency geological shear & multi-octave strata displacement in unit sphere space
    seed_f = float(noise_seed)
    for v in bm.verts:
        p = v.co
        coarse = (
            math.sin(p.x * 3.1 + seed_f * 2.7) * math.cos(p.y * 2.9 + seed_f * 1.9) * 0.18
            + math.cos(p.z * 3.4 - seed_f * 3.1) * 0.12
        )
        fine = math.sin(p.x * 8.7 + seed_f * 4.3) * math.sin(p.y * 7.9 - seed_f * 2.1) * math.cos(p.z * 9.1 + seed_f * 5.7) * noise_amp
        v.co *= max(0.55, 1.0 + coarse + fine)

    # Cleave angular geological fracture planes using golden-spiral normals
    planes: List[Tuple[Vector, float]] = []
    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    for k in range(max(0, cleave_planes)):
        t = (k + 0.5) / max(1, cleave_planes)
        y_coord = 1.0 - 1.65 * t  # Focus planes around top & upper flanks
        r_ring = math.sqrt(max(0.0, 1.0 - y_coord * y_coord))
        theta = golden_angle * k + seed_f * 1.618
        nx = math.cos(theta) * r_ring
        ny = math.sin(theta) * r_ring
        nz = max(-0.25, y_coord)
        n_vec = Vector((nx, ny, nz)).normalized()
        limit = 0.68 + 0.16 * (0.5 + 0.5 * math.sin(seed_f * 11.3 + k * 4.7))
        planes.append((n_vec, limit))

    for v in bm.verts:
        for n_vec, limit in planes:
            d = v.co.dot(n_vec)
            if d > limit:
                v.co -= n_vec * (d - limit) * 0.90

    bmesh.ops.scale(bm, vec=Vector(radii), verts=bm.verts)
    if flat_base:
        floor_cut = -radii[2] * 0.58
        for v in bm.verts:
            if v.co.z < floor_cut:
                v.co.z = floor_cut + (v.co.z - floor_cut) * 0.18

    rot_m = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rot_m, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=smooth)


def make_foliage_cluster(
    center: Vec3,
    radii: Vec3,
    mat: bpy.types.Material,
    bone_a: str = "Root",
    subdivs: int = 2,
    lobe_amp: float = 0.20,
    seed: int = 1,
    rot_deg: Vec3 = (0.0, 0.0, 0.0),
    smooth: bool = False,
) -> RigPart:
    """Create a crisp botanical foliage clump with flattened canopy underside and faceted leaf lobes."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)
    sf = float(seed)
    for v in bm.verts:
        p = v.co
        # Puff multi-lobe botanical sub-clusters while flattening underside like canopy shelf
        lobe = (
            math.sin(p.x * 4.4 + sf * 1.9) * math.cos(p.y * 4.1 - sf * 2.3)
            + 0.65 * math.cos(p.z * 5.2 + sf * 3.1) * math.sin((p.x - p.y) * 3.7 + sf)
        )
        v.co *= 1.0 + lobe * lobe_amp
        if v.co.z < -0.35:
            v.co.z = -0.35 + (v.co.z + 0.35) * 0.38
    bmesh.ops.scale(bm, vec=Vector(radii), verts=bm.verts)
    rot_m = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(center)) @ rot_m, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=smooth)


def make_palm_frond(
    origin: Vec3,
    yaw_deg: float,
    arch_deg: float,
    length: float,
    width: float,
    droop: float,
    mat: bpy.types.Material,
    bone_a: str = "Root",
    leaflet_pairs: int = 8,
    twist_deg: float = 0.0,
    smooth: bool = False,
) -> RigPart:
    """Sculpt an arching 3D pinnate coconut palm frond with rachis spine and V-folded solid leaflets."""
    bm = bmesh.new()
    arch_rad = math.radians(arch_deg)
    yaw_rad = math.radians(yaw_deg)
    twist_rad = math.radians(twist_deg)
    steps = max(4, leaflet_pairs)

    def spine_point(u: float) -> Vector:
        fwd = length * (0.30 + 0.70 * math.cos(arch_rad * 0.55)) * u
        rise = math.sin(arch_rad) * length * 0.78 * u * (1.0 - 0.32 * u)
        drop = droop * (u ** 2.15)
        lateral = math.sin(u * math.pi) * twist_rad * 0.08 * length
        return Vector((fwd, lateral, rise - drop))

    # Build triangular cross-section rachis stem along spine
    spine_rings: List[List[bmesh.types.BMVert]] = []
    for i in range(steps + 2):
        u = i / (steps + 1)
        p = spine_point(u)
        tang = (spine_point(min(1.0, u + 0.02)) - spine_point(max(0.0, u - 0.02))).normalized()
        up_vec = Vector((0.0, 0.0, 1.0))
        side_vec = tang.cross(up_vec).normalized()
        if side_vec.length < 1e-4:
            side_vec = Vector((0.0, 1.0, 0.0))
        binorm = side_vec.cross(tang).normalized()

        rw = max(0.005, 0.024 * (1.0 - 0.75 * u))
        rh = max(0.004, 0.018 * (1.0 - 0.72 * u))
        v_top = bm.verts.new(p + binorm * rh)
        v_left = bm.verts.new(p + side_vec * rw - binorm * (rh * 0.45))
        v_right = bm.verts.new(p - side_vec * rw - binorm * (rh * 0.45))
        spine_rings.append([v_top, v_left, v_right])

    for i in range(len(spine_rings) - 1):
        r0, r1 = spine_rings[i], spine_rings[i + 1]
        for s in range(3):
            ns = (s + 1) % 3
            try:
                bm.faces.new([r0[s], r0[ns], r1[ns], r1[s]])
            except ValueError:
                pass
    try:
        bm.faces.new(list(reversed(spine_rings[0])))
        bm.faces.new(spine_rings[-1])
    except ValueError:
        pass

    # Build watertight double-sided V-creased pinnate leaflets radiating left & right along rachis
    for i in range(1, steps + 1):
        u = 0.14 + 0.80 * (i / steps)
        p = spine_point(u)
        tang = (spine_point(min(1.0, u + 0.02)) - spine_point(max(0.0, u - 0.02))).normalized()
        base_up = Vector((0.0, 0.0, 1.0))
        side_base = tang.cross(base_up).normalized()
        if side_base.length < 1e-4:
            side_base = Vector((0.0, 1.0, 0.0))
        up_base = side_base.cross(tang).normalized()

        env = math.sin(math.pi * (0.14 + 0.82 * (i / steps))) ** 0.72
        l_len = width * 0.58 * env
        l_half_w = max(0.018, (length / steps) * 0.42 * (0.55 + 0.45 * env))
        leaf_drop = 0.24 + 0.26 * u
        forward_sweep = 0.36 + 0.28 * u

        for side_sign in (-1.0, 1.0):
            roll = twist_rad * (0.25 + 0.45 * u) * side_sign
            out_dir = (side_base * side_sign * math.cos(roll) + up_base * math.sin(roll) + tang * forward_sweep).normalized()
            l_dir = (out_dir - Vector((0.0, 0.0, leaf_drop * 0.35))).normalized()
            wing_fwd = tang.lerp(out_dir, 0.22).normalized()

            root_pt = p + side_base * (side_sign * 0.012)
            mid_pt = root_pt + l_dir * (l_len * 0.46) + up_base * (l_len * 0.06)
            tip_pt = root_pt + out_dir * l_len - Vector((0.0, 0.0, l_len * leaf_drop))

            # Closed 7-vertex bent V-folded leaflet blade prism (10 tris, zero backface culling)
            v_rf = bm.verts.new(root_pt + wing_fwd * (l_half_w * 0.85))
            v_rb = bm.verts.new(root_pt - wing_fwd * (l_half_w * 0.85))
            v_rd = bm.verts.new(root_pt - up_base * 0.012)

            v_mf = bm.verts.new(mid_pt + wing_fwd * l_half_w)
            v_mb = bm.verts.new(mid_pt - wing_fwd * l_half_w)
            v_mt = bm.verts.new(mid_pt + up_base * 0.014)

            v_tip = bm.verts.new(tip_pt)

            leaflet_faces = (
                [v_rf, v_rb, v_rd],
                [v_rf, v_mf, v_mt],
                [v_rf, v_mt, v_rb],
                [v_rb, v_mt, v_mb],
                [v_mf, v_tip, v_mt],
                [v_mt, v_tip, v_mb],
                [v_rf, v_rd, v_mf],
                [v_rd, v_mb, v_mf],
                [v_rb, v_mb, v_rd],
                [v_mf, v_mb, v_tip],
            )
            for face_verts in leaflet_faces:
                try:
                    bm.faces.new(face_verts)
                except ValueError:
                    pass

    rot_z = Euler((0.0, 0.0, yaw_rad), "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(origin)) @ rot_z, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=smooth)


def make_pine_tier(
    z_top: float,
    radius: float,
    height: float,
    bough_count: int,
    mat: bpy.types.Material,
    bone_a: str = "Root",
    yaw_offset_deg: float = 0.0,
    seed: int = 1,
    smooth: bool = False,
) -> RigPart:
    """Create a radial drooping conifer bough whorl instead of a solid smooth traffic cone."""
    bm = bmesh.new()
    n_pts = max(10, bough_count * 2)
    z_bot = z_top - height
    v_apex = bm.verts.new((0.0, 0.0, z_top + height * 0.14))
    v_core_bot = bm.verts.new((0.0, 0.0, z_bot + height * 0.16))

    top_ring: List[bmesh.types.BMVert] = []
    outer_ring: List[bmesh.types.BMVert] = []
    under_ring: List[bmesh.types.BMVert] = []
    base_yaw = math.radians(yaw_offset_deg)

    for i in range(n_pts):
        ang = base_yaw + (i / n_pts) * math.tau
        is_tip = (i % 2 == 0)
        jitter = 1.0 + 0.12 * math.sin(seed * 7.3 + i * 2.9)
        r_out = radius * ((1.02 if is_tip else 0.56) * jitter)
        r_mid = r_out * 0.48
        z_outer = z_bot - (height * 0.10 if is_tip else -height * 0.08)
        z_upper = z_top - height * (0.28 if is_tip else 0.36)

        outer_ring.append(bm.verts.new((math.cos(ang) * r_out, math.sin(ang) * r_out, z_outer)))
        top_ring.append(bm.verts.new((math.cos(ang) * r_mid, math.sin(ang) * r_mid, z_upper)))
        under_ring.append(bm.verts.new((math.cos(ang) * (r_mid * 0.72), math.sin(ang) * (r_mid * 0.72), z_bot + height * 0.08)))

    for i in range(n_pts):
        ni = (i + 1) % n_pts
        for fv in (
            [v_apex, top_ring[i], top_ring[ni]],
            [top_ring[i], outer_ring[i], outer_ring[ni], top_ring[ni]],
            [outer_ring[i], under_ring[i], under_ring[ni], outer_ring[ni]],
            [under_ring[i], v_core_bot, under_ring[ni]],
        ):
            try:
                bm.faces.new(fv)
            except ValueError:
                pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return RigPart(bm=bm, mat=mat, bone_a=bone_a, smooth=smooth)


def make_wing(
    side: int,  # -1 = right (-X), +1 = left (+X)
    origin: Vec3,
    span: float,
    height: float,
    mat_frame: bpy.types.Material,
    mat_mem: bpy.types.Material,
    bone_root: str,
    bone_mid: str,
    feathered: bool = False,
) -> List[RigPart]:
    """Creates either a 4-fingered dragon/demon wing or a layered feathered wing."""
    ox, oy, oz = origin
    parts: List[RigPart] = []

    p0 = (ox, oy, oz)
    p1 = (ox + side * span * 0.45, oy + 0.06, oz + height * 0.65)
    p2 = (ox + side * span * 0.95, oy + 0.14, oz + height * 0.42)
    parts.append(
        make_tube(
            [p0, p1, p2],
            [0.036, 0.026, 0.014],
            7,
            mat_frame,
            bone_names=[bone_root, bone_mid],
        )
    )

    if not feathered:
        tip1 = (ox + side * span * 1.02, oy + 0.20, oz + height * 0.06)
        tip2 = (ox + side * span * 0.72, oy + 0.22, oz - height * 0.28)
        tip3 = (ox + side * span * 0.36, oy + 0.16, oz - height * 0.34)
        base_inner = (ox + side * 0.04, oy + 0.05, oz - height * 0.22)

        for tip in (tip1, tip2, tip3):
            parts.append(make_tube([p1, tip], [0.014, 0.006], 5, mat_frame, bone_names=[bone_mid, bone_mid]))

        bm = bmesh.new()
        verts = [bm.verts.new(Vector(p)) for p in (p0, p1, p2, tip1, tip2, tip3, base_inner)]
        tris = [(0, 1, 6), (1, 5, 6), (1, 4, 5), (1, 3, 4), (1, 2, 3)]
        for a, b, c in tris:
            try:
                bm.faces.new([verts[a], verts[b], verts[c]])
            except ValueError:
                pass
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.012)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        parts.append(
            RigPart(
                bm=bm,
                mat=mat_mem,
                bone_a=bone_root,
                bone_b=bone_mid,
                blend_axis=0,
                blend_min=min(ox, p2[0]),
                blend_max=max(ox, p2[0]),
            )
        )
    else:
        # Layered tapered wing pinions arcing outward
        feather_count = 6
        for i in range(feather_count):
            frac = i / (feather_count - 1)
            root_pt = (
                p0[0] + (p2[0] - p0[0]) * frac,
                p0[1] + (p2[1] - p0[1]) * frac,
                p0[2] + (p2[2] - p0[2]) * frac,
            )
            f_len = height * (0.48 + 0.38 * math.sin(frac * math.pi * 0.75 + 0.4))
            parts.append(
                make_beveled_box(
                    center=(
                        root_pt[0] + side * span * 0.08 * frac,
                        root_pt[1] + 0.04,
                        root_pt[2] - f_len * 0.46,
                    ),
                    size=(span * 0.16, 0.022, f_len),
                    mat=mat_mem,
                    bone_a=bone_root if frac < 0.45 else bone_mid,
                    bevel=0.005,
                    rot_deg=(6.0, side * (-18.0 - 24.0 * frac), side * 8.0),
                    taper_bot=0.35,
                )
            )
    return parts


def create_armature(name: str, bone_defs: Sequence[Tuple[str, Vec3, Vec3, Optional[str]]]) -> bpy.types.Object:
    """Create an Armature object from [(bone_name, head, tail, parent_name), ...]."""
    arm_data = bpy.data.armatures.new(name)
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    created: Dict[str, bpy.types.EditBone] = {}
    for bname, head, tail, parent_name in bone_defs:
        eb = arm_data.edit_bones.new(bname)
        eb.head = Vector(head)
        tail_v = Vector(tail)
        if (tail_v - eb.head).length < 1e-4:
            tail_v = eb.head + Vector((0.0, 0.0, 0.05))
        eb.tail = tail_v
        if parent_name and parent_name in created:
            eb.parent = created[parent_name]
        created[bname] = eb

    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def add_bone_socket(arm_obj: bpy.types.Object, bone_name: str, socket_name: str, offset: Vec3 = (0.0, 0.0, 0.0), rot_deg: Vec3 = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    """Attach a named Empty socket child onto a bone tail for runtime Three.js gear attachment."""
    sock = bpy.data.objects.new(socket_name, None)
    sock.empty_display_type = "PLAIN_AXES"
    sock.empty_display_size = 0.05
    bpy.context.collection.objects.link(sock)
    sock.parent = arm_obj
    sock.parent_type = "BONE"
    sock.parent_bone = bone_name
    sock.location = Vector(offset)
    sock.rotation_mode = "XYZ"
    sock.rotation_euler = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ")
    return sock


_EMISSIVE_MAT_KEYWORDS = (
    "glow",
    "emissive",
    "neon",
    "cyan",
    "lava",
    "flame",
    "magic",
    "crystal",
    "portal",
    "energy",
    "rune",
    "fire",
    "ice",
    "plasma",
    "shroom",
)


def bake_procedural_vertex_ao_and_wear(mesh_data: bpy.types.Mesh) -> None:
    """
    Bake deterministic per-corner cavity AO, grounding shadow, sky-bounce, and
    convex edge-wear highlight into COLOR_0 ('Col' BYTE_COLOR on CORNER domain).
    Preserves pure white (1,1,1,1) on emissive materials so HDR bloom stays crisp.
    """
    vert_count = len(mesh_data.vertices)
    loop_count = len(mesh_data.loops)
    if vert_count == 0 or loop_count == 0:
        return

    mesh_data.update()

    min_z = min(v.co.z for v in mesh_data.vertices)
    max_z = max(v.co.z for v in mesh_data.vertices)
    span_z = max(1e-4, max_z - min_z)

    # Identify emissive material indices so we never darken glowing elements
    emissive_mat_indices = set()
    for idx_m, mat in enumerate(mesh_data.materials):
        if not mat:
            continue
        lname = mat.name.lower()
        if any(kw in lname for kw in _EMISSIVE_MAT_KEYWORDS):
            emissive_mat_indices.add(idx_m)

    # Compute per-vertex concavity / sharp-convex-edge factor using linked face normals
    bm = bmesh.new()
    bm.from_mesh(mesh_data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()

    vert_scores: List[float] = [1.0] * vert_count
    for vi, bv in enumerate(bm.verts):
        linked_faces = bv.link_faces
        if not linked_faces:
            continue
        v_norm = bv.normal
        # Measure normal variance among adjacent faces + angle relative to smoothed vertex normal
        min_dot = 1.0
        concavity_accum = 0.0
        adj_count = 0
        # Bounding grounding AO (lowest 28% of mesh height darkened toward ~0.78)
        h_frac = (bv.co.z - min_z) / span_z
        ground_ao = 0.78 + 0.22 * min(1.0, h_frac / 0.28) if h_frac < 0.28 else 1.0

        # Sky-bounce bias on upward-facing vs downward-facing surfaces
        sky_bias = 0.045 if v_norm.z > 0.2 else (-0.095 if v_norm.z < -0.25 else 0.0)

        # Crease vs convex edge estimate: compare each edge vector from bv to neighbors against vertex normal.
        # If neighbors sit in FRONT of the tangent plane (dot(edge_dir, v_norm) > 0), the region is concave (cavity).
        # If neighbors fall BEHIND the tangent plane (dot(edge_dir, v_norm) < 0), the region is convex (ridge/edge).
        for e in bv.link_edges:
            other = e.other_vert(bv)
            delta = other.co - bv.co
            dlen = delta.length
            if dlen > 1e-5:
                concavity_accum += delta.dot(v_norm) / dlen
                adj_count += 1
            if len(e.link_faces) == 2:
                d = e.link_faces[0].normal.dot(e.link_faces[1].normal)
                if d < min_dot:
                    min_dot = d

        cavity_mean = (concavity_accum / adj_count) if adj_count > 0 else 0.0
        # cavity_mean > 0 => crease cavity -> darken toward 0.54
        # cavity_mean < 0 & sharp normal delta (min_dot < 0.72) => convex edge -> highlight up to +0.10
        if cavity_mean > 0.035:
            shape_mod = -min(0.30, cavity_mean * 0.48)
        else:
            sharpness = max(0.0, 0.72 - min_dot)
            shape_mod = min(0.10, max(0.0, -cavity_mean) * 0.18 + sharpness * 0.07)

        val = max(0.54, min(1.10, ground_ao + sky_bias + shape_mod))
        vert_scores[vi] = val

    bm.free()

    # Mark vertices belonging to emissive faces so they stay pure (1,1,1,1) for crisp HDR bloom
    if emissive_mat_indices:
        for poly in mesh_data.polygons:
            if poly.material_index in emissive_mat_indices:
                for vi in poly.vertices:
                    if vi < vert_count:
                        vert_scores[vi] = 1.0

    # Create or overwrite 'Col' BYTE_COLOR on POINT (vertex) domain so Draco compression stays compact
    attr = mesh_data.color_attributes.get("Col")
    if attr is None or attr.domain != "POINT" or attr.data_type != "BYTE_COLOR":
        if attr is not None:
            mesh_data.color_attributes.remove(attr)
        attr = mesh_data.color_attributes.new(name="Col", type="BYTE_COLOR", domain="POINT")
    mesh_data.color_attributes.active_color = attr
    try:
        mesh_data.color_attributes.render_color_index = 0
    except Exception:
        pass

    flat_colors: List[float] = [1.0] * (vert_count * 4)
    for vi in range(vert_count):
        c = vert_scores[vi]
        base = vi * 4
        flat_colors[base] = c
        flat_colors[base + 1] = c
        flat_colors[base + 2] = c
        flat_colors[base + 3] = 1.0

    attr.data.foreach_set("color", flat_colors)
    mesh_data.update()


def assemble_skinned_mesh(arm_obj: bpy.types.Object, parts: List[RigPart], mesh_name: str) -> bpy.types.Object:
    """Merge RigPart geometry into one weighted, UV-projected SkinnedMesh under arm_obj."""
    combined_bm = bmesh.new()
    mat_slots: List[bpy.types.Material] = []
    mat_to_idx: Dict[str, int] = {}

    # Preserve exact vertex ranges for deterministic per-bone weight assignment
    weight_spans: List[Tuple[int, int, RigPart]] = []
    running_v = 0

    for part in parts:
        if part.mat.name not in mat_to_idx:
            mat_to_idx[part.mat.name] = len(mat_slots)
            mat_slots.append(part.mat)
        mat_map: Dict[int, int] = {0: mat_to_idx[part.mat.name]}
        for ei, emat in enumerate(part.extra_mats, start=1):
            if emat.name not in mat_to_idx:
                mat_to_idx[emat.name] = len(mat_slots)
                mat_slots.append(emat)
            mat_map[ei] = mat_to_idx[emat.name]

        pbm = part.bm
        pbm.verts.ensure_lookup_table()
        vert_map: Dict[bmesh.types.BMVert, bmesh.types.BMVert] = {}
        start_idx = running_v
        for v in pbm.verts:
            nv = combined_bm.verts.new(v.co)
            vert_map[v] = nv
            running_v += 1
        end_idx = running_v

        for f in pbm.faces:
            try:
                nf = combined_bm.faces.new([vert_map[v] for v in f.verts])
                nf.material_index = mat_map.get(f.material_index, mat_map[0])
                nf.smooth = part.smooth
            except ValueError:
                pass

        weight_spans.append((start_idx, end_idx, part))
        pbm.free()

    mesh_data = bpy.data.meshes.new(mesh_name)
    combined_bm.to_mesh(mesh_data)
    combined_bm.free()

    for m in mat_slots:
        mesh_data.materials.append(m)

    obj = bpy.data.objects.new(mesh_name, mesh_data)
    bpy.context.collection.objects.link(obj)

    # Ensure vertex groups exist for all armature bones & write exact clean weights
    vg_map: Dict[str, bpy.types.VertexGroup] = {}
    for b in arm_obj.data.bones:
        vg_map[b.name] = obj.vertex_groups.new(name=b.name)

    mesh_verts = obj.data.vertices
    for start_i, end_i, part in weight_spans:
        vg_a = vg_map.get(part.bone_a) or obj.vertex_groups.new(name=part.bone_a)
        vg_b = (vg_map.get(part.bone_b) or obj.vertex_groups.new(name=part.bone_b)) if part.bone_b else None
        for vi in range(start_i, end_i):
            if vg_b and abs(part.blend_max - part.blend_min) > 1e-4:
                coord = mesh_verts[vi].co[part.blend_axis]
                t = max(0.0, min(1.0, (coord - part.blend_min) / (part.blend_max - part.blend_min)))
                wa = 1.0 - t
                wb = t
                if wa > 0.001:
                    vg_a.add([vi], wa, "REPLACE")
                if wb > 0.001:
                    vg_b.add([vi], wb, "REPLACE")
            else:
                vg_a.add([vi], 1.0, "REPLACE")

    # UV project cleanly in Edit mode
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")

    bake_procedural_vertex_ao_and_wear(obj.data)

    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    return obj


def assemble_static_parts(parts: List[RigPart], mesh_name: str, origin: Vec3 = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    """Merge RigParts into a standalone prop/weapon/headgear mesh centered at origin."""
    combined_bm = bmesh.new()
    mat_slots: List[bpy.types.Material] = []
    mat_to_idx: Dict[str, int] = {}

    for part in parts:
        if part.mat.name not in mat_to_idx:
            mat_to_idx[part.mat.name] = len(mat_slots)
            mat_slots.append(part.mat)
        mat_map: Dict[int, int] = {0: mat_to_idx[part.mat.name]}
        for ei, emat in enumerate(part.extra_mats, start=1):
            if emat.name not in mat_to_idx:
                mat_to_idx[emat.name] = len(mat_slots)
                mat_slots.append(emat)
            mat_map[ei] = mat_to_idx[emat.name]

        pbm = part.bm
        vert_map: Dict[bmesh.types.BMVert, bmesh.types.BMVert] = {}
        ox, oy, oz = origin
        for v in pbm.verts:
            vert_map[v] = combined_bm.verts.new((v.co.x - ox, v.co.y - oy, v.co.z - oz))
        for f in pbm.faces:
            try:
                nf = combined_bm.faces.new([vert_map[v] for v in f.verts])
                nf.material_index = mat_map.get(f.material_index, mat_map[0])
                nf.smooth = part.smooth
            except ValueError:
                pass
        pbm.free()

    mesh_data = bpy.data.meshes.new(mesh_name)
    combined_bm.to_mesh(mesh_data)
    combined_bm.free()

    for m in mat_slots:
        mesh_data.materials.append(m)

    obj = bpy.data.objects.new(mesh_name, mesh_data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")

    bake_procedural_vertex_ao_and_wear(obj.data)
    return obj


def _reset_pose(arm_obj: bpy.types.Object) -> None:
    for pb in arm_obj.pose.bones:
        pb.location = Vector((0.0, 0.0, 0.0))
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
        pb.scale = Vector((1.0, 1.0, 1.0))


def author_nla_clip(
    arm_obj: bpy.types.Object,
    clip_name: str,
    frame_poses: Sequence[Tuple[int, Mapping[str, Tuple[Optional[Vec3], Optional[Vec3]]]]],
) -> None:
    """
    Bake keyframed bone poses into a Blender 5.2 NLA track/action.
    frame_poses: [(frame_num, { bone_name: (rot_deg_xyz_or_None, loc_offset_or_None) }), ...]
    """
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    ad = arm_obj.animation_data or arm_obj.animation_data_create()
    act = bpy.data.actions.new(clip_name)
    ad.action = act

    # Keyframe every referenced bone across frames
    all_bones = set()
    for _, pose_map in frame_poses:
        all_bones.update(pose_map.keys())

    for frame_num, pose_map in frame_poses:
        _reset_pose(arm_obj)
        for bname, (rot_deg, loc_off) in pose_map.items():
            pb = arm_obj.pose.bones.get(bname)
            if not pb:
                continue
            if rot_deg is not None:
                e = Euler((math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])), "XYZ")
                pb.rotation_quaternion = e.to_quaternion()
            if loc_off is not None:
                pb.location = Vector(loc_off)

        for bname in all_bones:
            pb = arm_obj.pose.bones.get(bname)
            if pb:
                pb.keyframe_insert("rotation_quaternion", frame=frame_num)
                pb.keyframe_insert("location", frame=frame_num)

    # Register NLA track with Blender 5.2 slot binding so glTF exports all clips cleanly
    track = ad.nla_tracks.new()
    track.name = clip_name
    start_f = frame_poses[0][0]
    strip = track.strips.new(clip_name, start_f, act)
    if hasattr(act, "slots") and act.slots:
        strip.action_slot = act.slots[0]
    ad.action = None
    _reset_pose(arm_obj)
    bpy.ops.object.mode_set(mode="OBJECT")


def export_glb(filepath: str, include_animations: bool = True) -> int:
    """Export scene to Draco-compressed GLB with tangents and clean NLA actions."""
    os.makedirs(os.path.dirname(os.path.abspath(filepath)), exist_ok=True)
    export_kwargs: Dict[str, Any] = {
        "filepath": filepath,
        "export_format": "GLB",
        "export_apply": True,
        "export_tangents": True,
        "export_lights": False,
        "export_cameras": False,
        "export_animations": include_animations,
    }
    if include_animations:
        export_kwargs["export_animation_mode"] = "ACTIONS"
        export_kwargs["export_optimize_animation_size"] = True

    rna_props = bpy.ops.export_scene.gltf.get_rna_type().properties
    if "export_draco_mesh_compression_enable" in rna_props:
        export_kwargs["export_draco_mesh_compression_enable"] = True
        export_kwargs["export_draco_mesh_compression_level"] = 8
    if "export_draco_position_quantization" in rna_props:
        export_kwargs["export_draco_position_quantization"] = 11
    if "export_draco_normal_quantization" in rna_props:
        export_kwargs["export_draco_normal_quantization"] = 8
    if "export_draco_texcoord_quantization" in rna_props:
        export_kwargs["export_draco_texcoord_quantization"] = 10
    if "export_draco_color_quantization" in rna_props:
        export_kwargs["export_draco_color_quantization"] = 7
    if "export_draco_generic_quantization" in rna_props:
        export_kwargs["export_draco_generic_quantization"] = 8
    if "export_vertex_color" in rna_props:
        export_kwargs["export_vertex_color"] = "ACTIVE"
    if "export_active_vertex_color_when_no_material" in rna_props:
        export_kwargs["export_active_vertex_color_when_no_material"] = True

    bpy.ops.export_scene.gltf(**export_kwargs)
    return os.path.getsize(filepath)

