"""
1-Click Unreal Engine 5 Editor Setup Script for Infinity World.

Run inside Unreal Engine 5.5+ Editor Python console:
  py Content/Python/iw_editor_setup.py

Automatically:
1. Imports all custom SK_*.fbx meshes + PBR Textures + T_Portrait_*.png under /Game/InfinityWorld/
2. Imports LegacyBlenderKit FBXs (creatures & biome props) under /Game/InfinityWorld/LegacyBlenderKit/
3. Imports Content/Data/DT_*.json into UDataTable assets under /Game/InfinityWorld/Data/
4. Creates /Game/Maps/L_InfinityWorldMain with dark fantasy lighting, ExponentialHeightFog,
   PostProcessVolume, and AIWSceneBuilderActor wired to all 5 DataTables.
"""

from __future__ import annotations

import os
import unreal  # type: ignore


PROJECT_DIR = unreal.Paths.project_dir()
CONTENT_DIR = unreal.Paths.project_content_dir()


def _import_fbx(fbx_path: str, dest_path: str, as_skeletal: bool = False, force_replace: bool = False) -> None:
    dest_name = os.path.splitext(os.path.basename(fbx_path))[0]
    if not force_replace and unreal.EditorAssetLibrary.does_asset_exist(f"{dest_path}/{dest_name}"):
        return
    task = unreal.AssetImportTask()
    task.filename = fbx_path
    task.destination_path = dest_path
    task.destination_name = dest_name
    task.automated = True
    task.save = True
    task.replace_existing = True

    opts = unreal.FbxImportUI()
    opts.import_mesh = True
    opts.import_textures = True
    opts.import_materials = True
    opts.import_as_skeletal = as_skeletal
    opts.import_animations = as_skeletal
    opts.mesh_type_to_import = (
        unreal.FBXImportType.FBXIT_SKELETAL_MESH if as_skeletal else unreal.FBXImportType.FBXIT_STATIC_MESH
    )
    if as_skeletal:
        try:
            opts.set_editor_property("create_physics_asset", True)
            opts.skeletal_mesh_import_data.set_editor_property("import_morph_targets", False)
            opts.skeletal_mesh_import_data.set_editor_property("use_t0_as_ref_pose", True)
        except Exception:
            pass
    task.options = opts
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])


def _import_sound_wave(wav_path: str, dest_path: str, b_looping: bool = True) -> None:
    dest_name = os.path.splitext(os.path.basename(wav_path))[0]
    asset_path = f"{dest_path}/{dest_name}"
    task = unreal.AssetImportTask()
    task.filename = wav_path
    task.destination_path = dest_path
    task.destination_name = dest_name
    task.automated = True
    task.save = True
    task.replace_existing = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    wave = unreal.load_asset(asset_path)
    if wave:
        try:
            wave.set_editor_property("looping", b_looping)
            unreal.EditorAssetLibrary.save_asset(asset_path, only_if_is_dirty=False)
            unreal.log(f"[InfinityWorld] Imported sound wave {dest_name} (looping={b_looping})")
        except Exception as exc:
            unreal.log_warning(f"[InfinityWorld] Sound wave looping property note ({dest_name}): {exc}")


def _import_sfx_wave(wav_path: str, dest_path: str) -> None:
    _import_sound_wave(wav_path, dest_path, b_looping=False)


def _import_texture(png_path: str, dest_path: str) -> None:
    dest_name = os.path.splitext(os.path.basename(png_path))[0]
    if unreal.EditorAssetLibrary.does_asset_exist(f"{dest_path}/{dest_name}"):
        return
    task = unreal.AssetImportTask()
    task.filename = png_path
    task.destination_path = dest_path
    task.destination_name = dest_name
    task.automated = True
    task.save = True
    task.replace_existing = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])


def _import_datatable(json_path: str, dest_path: str, row_struct_name: str):
    row_struct = unreal.find_object(None, f"/Script/InfinityWorldUE.{row_struct_name}")
    if not row_struct:
        unreal.log_warning(f"[InfinityWorld] Row struct not found: {row_struct_name}")
        return None
    asset_name = os.path.splitext(os.path.basename(json_path))[0]
    full_asset_path = f"{dest_path}/{asset_name}"
    dt = unreal.load_asset(full_asset_path)
    if not dt:
        factory = unreal.DataTableFactory()
        factory.struct = row_struct
        dt = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
            asset_name, dest_path, unreal.DataTable, factory
        )
    if dt:
        ok = unreal.DataTableFunctionLibrary.fill_data_table_from_json_file(dt, json_path, row_struct)
        if not ok:
            unreal.log_warning(f"[InfinityWorld] fill_data_table_from_json_file failed for {json_path}")
        unreal.EditorAssetLibrary.save_asset(full_asset_path, only_if_is_dirty=False)
    return dt


def _try_import(label: str, fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except Exception as exc:
        unreal.log_warning(f"[InfinityWorld] Failed importing {label}: {exc}")
        return None


def _import_biome_textures() -> None:
    biomes_root = os.path.join(CONTENT_DIR, "InfinityWorld", "Textures", "Biomes")
    if not os.path.isdir(biomes_root):
        return
    for biome in sorted(os.listdir(biomes_root)):
        bdir = os.path.join(biomes_root, biome)
        if not os.path.isdir(bdir):
            continue
        dest = f"/Game/InfinityWorld/Textures/Biomes/{biome}"
        for fn in sorted(os.listdir(bdir)):
            if not fn.lower().endswith((".png", ".jpg", ".jpeg", ".tga")):
                continue
            fpath = os.path.join(bdir, fn)
            _try_import(f"biome_tex/{biome}/{fn}", _import_texture, fpath, dest)
            stem = os.path.splitext(fn)[0]
            tex = unreal.load_asset(f"{dest}/{stem}")
            if tex:
                lower = stem.lower()
                changed = False
                if "_nor" in lower:
                    if tex.get_editor_property("compression_settings") != unreal.TextureCompressionSettings.TC_NORMALMAP:
                        tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
                        changed = True
                    if tex.get_editor_property("srgb"):
                        tex.set_editor_property("srgb", False)
                        changed = True
                elif "_rough" in lower:
                    if tex.get_editor_property("srgb"):
                        tex.set_editor_property("srgb", False)
                        changed = True
                if changed:
                    unreal.EditorAssetLibrary.save_asset(f"{dest}/{stem}", only_if_is_dirty=False)


def import_all_assets() -> None:
    # 1. Custom Nano Banana -> 3D PBR Skeletal Assets + Animations
    reimport_anims = (os.environ.get("IW_REIMPORT_ANIMS") == "1")
    assets_root = os.path.join(CONTENT_DIR, "InfinityWorld", "Assets")
    for category in ("characters", "creatures"):
        cat_dir = os.path.join(assets_root, category)
        if not os.path.isdir(cat_dir):
            continue
        for asset_id in sorted(os.listdir(cat_dir)):
            ad = os.path.join(cat_dir, asset_id)
            if not os.path.isdir(ad):
                continue
            dest = f"/Game/InfinityWorld/Assets/{category}/{asset_id}"
            existing_in_dir = (
                unreal.EditorAssetLibrary.list_assets(dest, recursive=False)
                if unreal.EditorAssetLibrary.does_directory_exist(dest)
                else []
            )
            if reimport_anims:
                to_del = []
                for a_path in existing_in_dir:
                    loaded_a = unreal.load_asset(a_path)
                    if isinstance(loaded_a, unreal.AnimSequence):
                        to_del.append((0, a_path))
                    elif isinstance(loaded_a, unreal.PhysicsAsset):
                        to_del.append((1, a_path))
                    elif isinstance(loaded_a, unreal.SkeletalMesh):
                        to_del.append((2, a_path))
                    elif isinstance(loaded_a, unreal.Skeleton):
                        to_del.append((3, a_path))
                    elif isinstance(loaded_a, unreal.MaterialInterface):
                        to_del.append((4, a_path))
                    elif isinstance(loaded_a, unreal.Texture2D):
                        to_del.append((5, a_path))
                    else:
                        to_del.append((6, a_path))
                for _, del_path in sorted(to_del):
                    unreal.EditorAssetLibrary.delete_asset(del_path)
                has_anims = False
            else:
                has_anims = False
                for a_path in existing_in_dir:
                    loaded_a = unreal.load_asset(a_path)
                    if isinstance(loaded_a, unreal.AnimSequence):
                        has_anims = True
                        break

            for fn in sorted(os.listdir(ad)):
                if not fn.lower().endswith(".fbx"):
                    continue
                stem = os.path.splitext(fn)[0]
                asset_path = f"{dest}/{stem}"
                existing_asset = unreal.load_asset(asset_path) if unreal.EditorAssetLibrary.does_asset_exist(asset_path) else None
                is_static = isinstance(existing_asset, unreal.StaticMesh)
                is_skel = isinstance(existing_asset, unreal.SkeletalMesh)
                if is_skel and has_anims:
                    continue
                if is_static:
                    unreal.log(f"[InfinityWorld] Replacing StaticMesh with SkeletalMesh at {asset_path}")
                    unreal.EditorAssetLibrary.delete_asset(asset_path)
                _try_import(
                    f"{category}/{asset_id}/{fn}",
                    _import_fbx,
                    os.path.join(ad, fn),
                    dest,
                    as_skeletal=True,
                    force_replace=True,
                )

    # Verification summary of custom skeletal assets & animation clips
    for category in ("characters", "creatures"):
        cat_dir = os.path.join(assets_root, category)
        if not os.path.isdir(cat_dir):
            continue
        for asset_id in sorted(os.listdir(cat_dir)):
            dest = f"/Game/InfinityWorld/Assets/{category}/{asset_id}"
            sk_path = f"{dest}/SK_{asset_id}"
            sk_obj = unreal.load_asset(sk_path) if unreal.EditorAssetLibrary.does_asset_exist(sk_path) else None
            cls_name = type(sk_obj).__name__ if sk_obj else "Missing"
            bones_n = 0
            if isinstance(sk_obj, unreal.SkeletalMesh):
                try:
                    skel = sk_obj.get_skeleton()
                    bones_n = sk_obj.get_num_bones() if hasattr(sk_obj, "get_num_bones") else (skel.get_num_bones() if skel and hasattr(skel, "get_num_bones") else 0)
                except Exception:
                    bones_n = 0
            dir_assets = (
                unreal.EditorAssetLibrary.list_assets(dest, recursive=False)
                if unreal.EditorAssetLibrary.does_directory_exist(dest)
                else []
            )
            anim_count = sum(1 for ap in dir_assets if isinstance(unreal.load_asset(ap), unreal.AnimSequence))
            unreal.log(f"[InfinityWorld Verify] {category}/{asset_id}: class={cls_name}, bones={bones_n}, anims={anim_count}")

    # 2. Portraits & UI Emblems
    portraits_dir = os.path.join(CONTENT_DIR, "InfinityWorld", "Portraits")
    if os.path.isdir(portraits_dir):
        for fn in sorted(os.listdir(portraits_dir)):
            if fn.lower().endswith(".png"):
                _try_import(f"portrait/{fn}", _import_texture, os.path.join(portraits_dir, fn), "/Game/InfinityWorld/Portraits")

    ui_dir = os.path.join(CONTENT_DIR, "InfinityWorld", "UI")
    if os.path.isdir(ui_dir):
        for fn in sorted(os.listdir(ui_dir)):
            if fn.lower().endswith(".png"):
                _try_import(f"ui/{fn}", _import_texture, os.path.join(ui_dir, fn), "/Game/InfinityWorld/UI")

    # 3. Legacy Blender Kit (characters, creatures + skeletal anims, props, weapons)
    skip_legacy = (os.environ.get("IW_SKIP_LEGACY") == "1")
    legacy_root = os.path.join(CONTENT_DIR, "InfinityWorld", "LegacyBlenderKit")
    creature_assets = unreal.EditorAssetLibrary.list_assets("/Game/InfinityWorld/LegacyBlenderKit/creatures", recursive=False) if unreal.EditorAssetLibrary.does_directory_exist("/Game/InfinityWorld/LegacyBlenderKit/creatures") else []
    has_creature_anims = any("_Anim" in str(a) or "idle" in str(a).lower() for a in creature_assets)

    if not skip_legacy:
        for category in ("characters", "creatures", "props", "weapons"):
            if category == "props" and unreal.EditorAssetLibrary.does_asset_exist("/Game/InfinityWorld/LegacyBlenderKit/props/it_altar"):
                continue
            if category == "weapons" and unreal.EditorAssetLibrary.does_asset_exist("/Game/InfinityWorld/LegacyBlenderKit/weapons/weapons_kit"):
                continue
            cat_dir = os.path.join(legacy_root, category)
            if not os.path.isdir(cat_dir):
                continue
            dest = f"/Game/InfinityWorld/LegacyBlenderKit/{category}"
            is_skel = category in ("characters", "creatures")
            if reimport_anims and is_skel and unreal.EditorAssetLibrary.does_directory_exist(dest):
                to_del = []
                for ap in unreal.EditorAssetLibrary.list_assets(dest, recursive=False):
                    loaded_a = unreal.load_asset(ap)
                    if isinstance(loaded_a, unreal.AnimSequence):
                        to_del.append((0, ap))
                    elif isinstance(loaded_a, unreal.PhysicsAsset):
                        to_del.append((1, ap))
                    elif isinstance(loaded_a, unreal.SkeletalMesh):
                        to_del.append((2, ap))
                    elif isinstance(loaded_a, unreal.Skeleton):
                        to_del.append((3, ap))
                for _, del_path in sorted(to_del):
                    unreal.EditorAssetLibrary.delete_asset(del_path)
            force_cat = reimport_anims or (category == "creatures" and not has_creature_anims)
            for fn in sorted(os.listdir(cat_dir)):
                if fn.lower().endswith(".fbx"):
                    _try_import(
                        f"legacy/{category}/{fn}",
                        _import_fbx,
                        os.path.join(cat_dir, fn),
                        dest,
                        as_skeletal=is_skel,
                        force_replace=force_cat,
                    )

    for leg_cat in ("characters", "creatures"):
        leg_dest = f"/Game/InfinityWorld/LegacyBlenderKit/{leg_cat}"
        leg_assets = (
            unreal.EditorAssetLibrary.list_assets(leg_dest, recursive=False)
            if unreal.EditorAssetLibrary.does_directory_exist(leg_dest)
            else []
        )
        skel_n = sum(1 for ap in leg_assets if isinstance(unreal.load_asset(ap), unreal.SkeletalMesh))
        anim_n = sum(1 for ap in leg_assets if isinstance(unreal.load_asset(ap), unreal.AnimSequence))
        unreal.log(f"[InfinityWorld Verify] LegacyBlenderKit/{leg_cat}: skel_meshes={skel_n}, anims={anim_n}")

    # 4. Free CC0 Poly Haven Biome PBR Maps
    _import_biome_textures()

    # 5. Dark Fantasy Adaptive Soundtrack (.wav -> looping USoundWave)
    repo_root = os.path.abspath(os.path.join(PROJECT_DIR, "..", ".."))
    soundtrack_dir = os.path.join(repo_root, "public", "audio", "soundtrack")
    if os.path.isdir(soundtrack_dir):
        for fn in sorted(os.listdir(soundtrack_dir)):
            if fn.lower().endswith(".wav"):
                _try_import(
                    f"music/{fn}",
                    _import_sound_wave,
                    os.path.join(soundtrack_dir, fn),
                    "/Game/InfinityWorld/Audio/Music",
                )

    # 6. Dark Fantasy Tactical & UI SFX (.wav -> non-looping USoundWave)
    sfx_dir = os.path.join(repo_root, "public", "audio", "sfx")
    if os.path.isdir(sfx_dir):
        for fn in sorted(os.listdir(sfx_dir)):
            if fn.lower().endswith(".wav"):
                _try_import(
                    f"sfx/{fn}",
                    _import_sfx_wave,
                    os.path.join(sfx_dir, fn),
                    "/Game/InfinityWorld/Audio/SFX",
                )


def import_all_datatables():
    data_dir = os.path.join(CONTENT_DIR, "Data")
    dest = "/Game/InfinityWorld/Data"
    mapping = {
        "DT_Themes.json": "IWThemeAssetRow",
        "DT_Obstacles.json": "IWObstacleAssetRow",
        "DT_Characters.json": "IWCharacterAssetRow",
        "DT_Creatures.json": "IWCreatureAssetRow",
        "DT_Surfaces.json": "IWSurfaceVFXRow",
    }
    loaded = {}
    for fname, struct_name in mapping.items():
        jp = os.path.join(data_dir, fname)
        if os.path.exists(jp):
            loaded[fname] = _try_import(f"datatable/{fname}", _import_datatable, jp, dest, struct_name)
    return loaded


def _create_simple_material(name: str, base_rgb, roughness: float, metallic: float = 0.02, emissive_rgb=None):
    mat_path = f"/Game/InfinityWorld/Materials/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(mat_path) and os.environ.get("IW_REBUILD_MATERIALS") != "1":
        return unreal.load_asset(mat_path)
    if unreal.EditorAssetLibrary.does_asset_exist(mat_path):
        unreal.EditorAssetLibrary.delete_asset(mat_path)
    try:
        factory = unreal.MaterialFactoryNew()
        mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
            name, "/Game/InfinityWorld/Materials", unreal.Material, factory
        )
        if not mat:
            return None
        mel = unreal.MaterialEditingLibrary
        base_col = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -300, -140)
        if base_col:
            base_col.set_editor_property("constant", unreal.LinearColor(base_rgb[0], base_rgb[1], base_rgb[2], 1.0))
            mel.connect_material_property(base_col, "", unreal.MaterialProperty.MP_BASE_COLOR)
        rough = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 40)
        if rough:
            rough.set_editor_property("r", roughness)
            mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
        met = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 160)
        if met:
            met.set_editor_property("r", metallic)
            mel.connect_material_property(met, "", unreal.MaterialProperty.MP_METALLIC)
        if emissive_rgb is not None:
            em = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -300, 280)
            if em:
                em.set_editor_property("constant", unreal.LinearColor(emissive_rgb[0], emissive_rgb[1], emissive_rgb[2], 1.0))
                mel.connect_material_property(em, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
        try:
            mat.set_editor_property("used_with_instanced_static_meshes", True)
        except Exception:
            pass
        mel.recompile_material(mat)
        unreal.EditorAssetLibrary.save_asset(mat_path, only_if_is_dirty=False)
        return mat
    except Exception as exc:
        unreal.log_warning(f"[InfinityWorld] Could not create {name}: {exc}")
        return None


def _create_dynamic_vfx_material(name: str = "M_IWDynamicVfx"):
    mat_path = f"/Game/InfinityWorld/Materials/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(mat_path) and os.environ.get("IW_REBUILD_MATERIALS") != "1":
        return unreal.load_asset(mat_path)
    if unreal.EditorAssetLibrary.does_asset_exist(mat_path):
        unreal.EditorAssetLibrary.delete_asset(mat_path)
    try:
        factory = unreal.MaterialFactoryNew()
        mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
            name, "/Game/InfinityWorld/Materials", unreal.Material, factory
        )
        if not mat:
            return None
        mel = unreal.MaterialEditingLibrary
        tint_param = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -460, -140)
        strength_param = mel.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -460, 80)
        rough_const = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 200)
        mul_node = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, 20)

        if tint_param:
            tint_param.set_editor_property("parameter_name", "TintColor")
            tint_param.set_editor_property("default_value", unreal.LinearColor(1.0, 0.72, 0.22, 1.0))
            mel.connect_material_property(tint_param, "", unreal.MaterialProperty.MP_BASE_COLOR)
        if strength_param:
            strength_param.set_editor_property("parameter_name", "EmissiveStrength")
            strength_param.set_editor_property("default_value", 2.5)
        if rough_const:
            rough_const.set_editor_property("r", 0.25)
            mel.connect_material_property(rough_const, "", unreal.MaterialProperty.MP_ROUGHNESS)
        if tint_param and strength_param and mul_node:
            mel.connect_material_expressions(tint_param, "", mul_node, "A")
            mel.connect_material_expressions(strength_param, "", mul_node, "B")
            mel.connect_material_property(mul_node, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

        try:
            mat.set_editor_property("used_with_instanced_static_meshes", True)
        except Exception:
            pass
        mel.recompile_material(mat)
        unreal.EditorAssetLibrary.save_asset(mat_path, only_if_is_dirty=False)
        unreal.log(f"[InfinityWorld] Compiled parameterized VFX material {name}")
        return mat
    except Exception as exc:
        unreal.log_warning(f"[InfinityWorld] Could not create {name}: {exc}")
        return None


def _create_pbr_textured_material(
    mat_name: str,
    biome_folder: str,
    tint_rgb,
    tile_scale: float = 0.7,
    fallback_rgb=(0.06, 0.06, 0.07),
    fallback_rough: float = 0.88,
    world_uv_size: float = 340.0,
):
    tex_base = f"/Game/InfinityWorld/Textures/Biomes/{biome_folder}"
    diff_tex = unreal.load_asset(f"{tex_base}/T_{biome_folder}_diff")
    nor_tex = unreal.load_asset(f"{tex_base}/T_{biome_folder}_nor")
    rough_tex = unreal.load_asset(f"{tex_base}/T_{biome_folder}_rough")

    if not diff_tex or not nor_tex:
        return _create_simple_material(mat_name, fallback_rgb, roughness=fallback_rough, metallic=0.02)

    mat_path = f"/Game/InfinityWorld/Materials/{mat_name}"
    if unreal.EditorAssetLibrary.does_asset_exist(mat_path) and os.environ.get("IW_REBUILD_MATERIALS") != "1":
        return unreal.load_asset(mat_path)
    if unreal.EditorAssetLibrary.does_asset_exist(mat_path):
        unreal.EditorAssetLibrary.delete_asset(mat_path)

    try:
        factory = unreal.MaterialFactoryNew()
        mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
            mat_name, "/Game/InfinityWorld/Materials", unreal.Material, factory
        )
        if not mat:
            return None

        mel = unreal.MaterialEditingLibrary
        uv_node = None
        if world_uv_size > 0.0:
            wpos = mel.create_material_expression(mat, unreal.MaterialExpressionWorldPosition, -1020, 0)
            mask = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -820, 0)
            div_val = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -820, 120)
            div = mel.create_material_expression(mat, unreal.MaterialExpressionDivide, -640, 0)
            if wpos and mask and div_val and div:
                mask.set_editor_property("r", True)
                mask.set_editor_property("g", True)
                mask.set_editor_property("b", False)
                mask.set_editor_property("a", False)
                div_val.set_editor_property("r", world_uv_size)
                mel.connect_material_expressions(wpos, "", mask, "")
                mel.connect_material_expressions(mask, "", div, "A")
                mel.connect_material_expressions(div_val, "", div, "B")
                uv_node = div
        if not uv_node:
            uv_node = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -750, 0)
            if uv_node:
                uv_node.set_editor_property("u_tiling", tile_scale)
                uv_node.set_editor_property("v_tiling", tile_scale)

        diff_sample = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -480, -240)
        if diff_sample:
            diff_sample.set_editor_property("texture", diff_tex)
            if uv_node:
                mel.connect_material_expressions(uv_node, "", diff_sample, "UVs")
            tint = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -480, -420)
            mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, -240)
            if tint and mul:
                tint.set_editor_property("constant", unreal.LinearColor(tint_rgb[0], tint_rgb[1], tint_rgb[2], 1.0))
                mel.connect_material_expressions(diff_sample, "RGB", mul, "A")
                mel.connect_material_expressions(tint, "", mul, "B")
                mel.connect_material_property(mul, "", unreal.MaterialProperty.MP_BASE_COLOR)
            else:
                mel.connect_material_property(diff_sample, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)

        nor_sample = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -480, 40)
        if nor_sample:
            nor_sample.set_editor_property("texture", nor_tex)
            nor_sample.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
            if uv_node:
                mel.connect_material_expressions(uv_node, "", nor_sample, "UVs")
            mel.connect_material_property(nor_sample, "RGB", unreal.MaterialProperty.MP_NORMAL)

        if rough_tex:
            rough_sample = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -480, 280)
            if rough_sample:
                rough_sample.set_editor_property("texture", rough_tex)
                rough_sample.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
                if uv_node:
                    mel.connect_material_expressions(uv_node, "", rough_sample, "UVs")
                mel.connect_material_property(rough_sample, "R", unreal.MaterialProperty.MP_ROUGHNESS)
        else:
            rough_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 280)
            if rough_c:
                rough_c.set_editor_property("r", fallback_rough)
                mel.connect_material_property(rough_c, "", unreal.MaterialProperty.MP_ROUGHNESS)

        try:
            mat.set_editor_property("used_with_instanced_static_meshes", True)
        except Exception:
            pass
        mel.recompile_material(mat)
        unreal.EditorAssetLibrary.save_asset(mat_path, only_if_is_dirty=False)
        unreal.log(f"[InfinityWorld] Compiled PBR material {mat_name} ({biome_folder})")
        return mat
    except Exception as exc:
        unreal.log_warning(f"[InfinityWorld] Could not create textured PBR {mat_name}: {exc}")
        return _create_simple_material(mat_name, fallback_rgb, roughness=fallback_rough, metallic=0.02)


def _get_or_create_dark_stone_material():
    _create_pbr_textured_material(
        "M_CryptWallStone",
        "crypt_wall",
        tint_rgb=(0.72, 0.70, 0.76),
        tile_scale=0.85,
        fallback_rgb=(0.11, 0.105, 0.12),
        fallback_rough=0.90,
        world_uv_size=0.0,
    )
    _create_pbr_textured_material(
        "M_TavernWoodFloor",
        "wood_floor",
        tint_rgb=(0.82, 0.72, 0.60),
        tile_scale=0.75,
        fallback_rgb=(0.14, 0.09, 0.06),
        fallback_rough=0.78,
        world_uv_size=300.0,
    )
    _create_pbr_textured_material(
        "M_ForestGround",
        "forest_ground",
        tint_rgb=(0.76, 0.84, 0.70),
        tile_scale=0.65,
        fallback_rgb=(0.08, 0.12, 0.07),
        fallback_rough=0.92,
        world_uv_size=380.0,
    )
    _create_pbr_textured_material(
        "M_AbyssObsidianFloor",
        "abyss_floor",
        tint_rgb=(0.70, 0.64, 0.82),
        tile_scale=0.65,
        fallback_rgb=(0.06, 0.05, 0.09),
        fallback_rough=0.82,
        world_uv_size=340.0,
    )
    _create_simple_material(
        "M_HoverTileGlow",
        (0.95, 0.78, 0.25),
        roughness=0.25,
        metallic=0.10,
        emissive_rgb=(1.4, 1.05, 0.25),
    )
    _create_dynamic_vfx_material("M_IWDynamicVfx")
    return _create_pbr_textured_material(
        "M_DarkArenaStone",
        "crypt_floor",
        tint_rgb=(0.80, 0.82, 0.88),
        tile_scale=0.65,
        fallback_rgb=(0.055, 0.058, 0.068),
        fallback_rough=0.86,
        world_uv_size=340.0,
    )


def build_main_level(dts) -> None:
    level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    map_path = "/Game/Maps/L_InfinityWorldMain"
    if unreal.EditorAssetLibrary.does_asset_exist(map_path):
        level_sub.load_level(map_path)
    else:
        level_sub.new_level(map_path)

    for existing_actor in list(actor_sub.get_all_level_actors()):
        cls_name = existing_actor.get_class().get_name()
        if cls_name in ("WorldSettings", "Brush", "AbstractNavData", "RecastNavMesh", "DefaultPhysicsVolume"):
            continue
        try:
            actor_sub.destroy_actor(existing_actor)
        except Exception:
            pass

    # Moonlit dark fantasy directional light (strictly one)
    sun = actor_sub.spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 1000), unreal.Rotator(0.0, -48.0, 35.0))
    if sun:
        sun.set_actor_label("IW_MoonlightSun")
        lc = sun.light_component
        lc.set_editor_property("mobility", unreal.ComponentMobility.MOVABLE)
        lc.set_intensity(1.8)
        lc.set_light_color(unreal.LinearColor(0.60, 0.72, 0.96, 1.0))

    # SkyLight + SkyAtmosphere + Volumetric Fog
    sky = actor_sub.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 800))
    if sky:
        sky.set_actor_label("IW_SkyLight")
        try:
            slc = sky.light_component
            slc.set_editor_property("mobility", unreal.ComponentMobility.MOVABLE)
            slc.set_intensity(0.55)
        except Exception:
            pass
    atmo = actor_sub.spawn_actor_from_class(unreal.SkyAtmosphere, unreal.Vector(0, 0, 800))
    if atmo:
        atmo.set_actor_label("IW_SkyAtmosphere")
    fog = actor_sub.spawn_actor_from_class(unreal.ExponentialHeightFog, unreal.Vector(0, 0, 200))
    if fog:
        fog.set_actor_label("IW_DarkFantasyFog")
        fc = fog.component
        fc.set_fog_density(0.019)
        fc.set_fog_inscattering_color(unreal.LinearColor(0.035, 0.04, 0.085, 1.0))
        fc.set_volumetric_fog(True)

    # Unbound Dark Fantasy PostProcessVolume
    ppv = actor_sub.spawn_actor_from_class(unreal.PostProcessVolume, unreal.Vector(0, 0, 0))
    if ppv:
        ppv.set_actor_label("IW_DarkFantasyPostProcess")
        ppv.unbound = True
        try:
            pps = ppv.settings
            pps.override_auto_exposure_min_brightness = True
            pps.auto_exposure_min_brightness = 0.6
            pps.override_auto_exposure_max_brightness = True
            pps.auto_exposure_max_brightness = 1.4
            pps.override_auto_exposure_bias = True
            pps.auto_exposure_bias = 0.0
            pps.override_bloom_intensity = True
            pps.bloom_intensity = 0.3
            pps.override_vignette_intensity = True
            pps.vignette_intensity = 0.45
            ppv.settings = pps
        except Exception as exc:
            unreal.log_warning(f"[InfinityWorld] PPV settings note: {exc}")

    # SceneBuilderActor wired to DataTables
    builder_cls = unreal.load_class(None, "/Script/InfinityWorldUE.IWSceneBuilderActor")
    if builder_cls:
        builder = actor_sub.spawn_actor_from_class(builder_cls, unreal.Vector(0, 0, 0))
        if builder:
            builder.set_actor_label("IW_SceneBuilder")
            if dts.get("DT_Themes.json"):
                builder.set_editor_property("ThemeDataTable", dts["DT_Themes.json"])
            if dts.get("DT_Obstacles.json"):
                builder.set_editor_property("ObstacleDataTable", dts["DT_Obstacles.json"])
            if dts.get("DT_Characters.json"):
                builder.set_editor_property("CharacterDataTable", dts["DT_Characters.json"])
            if dts.get("DT_Creatures.json"):
                builder.set_editor_property("CreatureDataTable", dts["DT_Creatures.json"])
            if dts.get("DT_Surfaces.json"):
                builder.set_editor_property("SurfaceVFXDataTable", dts["DT_Surfaces.json"])

    # Dark Arena Stone Floor (expansive seamless stone floor so no void cliff appears)
    cube_mesh = unreal.load_asset("/Engine/BasicShapes/Cube.Cube")
    dark_mat = _get_or_create_dark_stone_material()
    wall_mat = unreal.load_asset("/Game/InfinityWorld/Materials/M_CryptWallStone")
    if cube_mesh:
        floor = actor_sub.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(150.0, 0.0, -25.0))
        if floor:
            floor.set_actor_label("IW_ArenaFloor")
            floor.static_mesh_component.set_static_mesh(cube_mesh)
            if dark_mat:
                floor.static_mesh_component.set_material(0, dark_mat)
            floor.set_actor_scale3d(unreal.Vector(48.0, 48.0, 0.5))

        # Far Gothic Cathedral Curtain Walls (enclosing the horizon smoothly in volumetric mist)
        curtain_walls = [
            ("IW_Sanctuary_WallBack", unreal.Vector(1150.0, 0.0, 360.0), unreal.Vector(1.2, 34.0, 8.0)),
            ("IW_Sanctuary_WallNorth", unreal.Vector(250.0, -1050.0, 360.0), unreal.Vector(28.0, 1.2, 8.0)),
            ("IW_Sanctuary_WallSouth", unreal.Vector(250.0, 1050.0, 360.0), unreal.Vector(28.0, 1.2, 8.0)),
        ]
        for wlabel, wpos, wscale in curtain_walls:
            wall = actor_sub.spawn_actor_from_class(unreal.StaticMeshActor, wpos)
            if wall:
                wall.set_actor_label(wlabel)
                wall.static_mesh_component.set_static_mesh(cube_mesh)
                if wall_mat:
                    wall.static_mesh_component.set_material(0, wall_mat)
                wall.set_actor_scale3d(wscale)

    # Architectural Gothic Cathedral & Obsidian Rift Sanctuary Setpieces (Symmetrical Landing Backdrop)
    sanctuary_props = [
        ("it_portal_arch", "IW_Sanctuary_RiftPortal", unreal.Vector(520.0, 0.0, 0.0), 180.0, 2.5),
        ("prop_pillar_gothic", "IW_Sanctuary_PillarNW", unreal.Vector(160.0, -340.0, 0.0), 0.0, 1.85),
        ("prop_pillar_gothic", "IW_Sanctuary_PillarSW", unreal.Vector(160.0, 340.0, 0.0), 0.0, 1.85),
        ("prop_pillar_gothic", "IW_Sanctuary_PillarNE", unreal.Vector(420.0, -340.0, 0.0), 0.0, 1.95),
        ("prop_pillar_gothic", "IW_Sanctuary_PillarSE", unreal.Vector(420.0, 340.0, 0.0), 0.0, 1.95),
        ("prop_pillar_gothic", "IW_Sanctuary_PillarBackN", unreal.Vector(720.0, -340.0, 0.0), 0.0, 2.05),
        ("prop_pillar_gothic", "IW_Sanctuary_PillarBackS", unreal.Vector(720.0, 340.0, 0.0), 0.0, 2.05),
        ("prop_statue_gargoyle", "IW_Sanctuary_GargoyleN", unreal.Vector(380.0, -210.0, 0.0), -135.0, 1.35),
        ("prop_statue_gargoyle", "IW_Sanctuary_GargoyleS", unreal.Vector(380.0, 210.0, 0.0), 135.0, 1.35),
        ("prop_sarcophagus", "IW_Sanctuary_TombN", unreal.Vector(60.0, -420.0, 0.0), 90.0, 1.25),
        ("prop_sarcophagus", "IW_Sanctuary_TombS", unreal.Vector(60.0, 420.0, 0.0), -90.0, 1.25),
        ("prop_archway", "IW_Sanctuary_ArchBackN", unreal.Vector(640.0, -210.0, 0.0), 90.0, 1.75),
        ("prop_archway", "IW_Sanctuary_ArchBackS", unreal.Vector(640.0, 210.0, 0.0), 90.0, 1.75),
        ("prop_tree_dead", "IW_Sanctuary_DeadTreeN", unreal.Vector(-180.0, -520.0, 0.0), 25.0, 1.4),
        ("prop_tree_dead", "IW_Sanctuary_DeadTreeS", unreal.Vector(-180.0, 520.0, 0.0), -40.0, 1.4),
        ("it_brazier", "IW_Sanctuary_Brazier1", unreal.Vector(60.0, -200.0, 0.0), 0.0, 1.3),
        ("it_brazier", "IW_Sanctuary_Brazier2", unreal.Vector(60.0, 200.0, 0.0), 0.0, 1.3),
        ("it_brazier", "IW_Sanctuary_Brazier3", unreal.Vector(330.0, -190.0, 0.0), 0.0, 1.3),
        ("it_brazier", "IW_Sanctuary_Brazier4", unreal.Vector(330.0, 190.0, 0.0), 0.0, 1.3),
    ]
    for asset_id, label, spos, syaw, sscale in sanctuary_props:
        pmesh = unreal.load_asset(f"/Game/InfinityWorld/LegacyBlenderKit/props/{asset_id}")
        if not pmesh:
            continue
        p_rot = unreal.Rotator()
        p_rot.roll = 0.0
        p_rot.pitch = 0.0
        p_rot.yaw = syaw
        pactor = actor_sub.spawn_actor_from_class(unreal.StaticMeshActor, spos, p_rot)
        if pactor:
            pactor.set_actor_label(label)
            pactor.static_mesh_component.set_static_mesh(pmesh)
            pactor.set_actor_scale3d(unreal.Vector(sscale, sscale, sscale))
            if wall_mat and asset_id in ("prop_pillar_gothic", "prop_statue_gargoyle", "prop_sarcophagus", "prop_archway", "prop_ancient_menhir"):
                for mat_idx in range(pactor.static_mesh_component.get_num_materials()):
                    pactor.static_mesh_component.set_material(mat_idx, wall_mat)

    # Warm Torchlight PointLights beside Sanctuary Braziers (Lumens + Movable for crisp BG3 glow)
    torch_coords = [(60.0, -200.0, 175.0), (60.0, 200.0, 175.0), (330.0, -190.0, 175.0), (330.0, 190.0, 175.0)]
    for idx, (lx, ly, lz) in enumerate(torch_coords, start=1):
        pt_light = actor_sub.spawn_actor_from_class(unreal.PointLight, unreal.Vector(lx, ly, lz))
        if pt_light:
            pt_light.set_actor_label(f"IW_TorchLight_{idx}")
            plc = pt_light.point_light_component
            plc.set_editor_property("mobility", unreal.ComponentMobility.MOVABLE)
            plc.set_intensity_units(unreal.LightUnits.LUMENS)
            plc.set_intensity(1850.0)
            plc.set_attenuation_radius(760.0)
            plc.set_light_color(unreal.LinearColor(1.0, 0.50, 0.16, 1.0))

    # Subtle Warm Aisle Fill Glow
    aisle_light = actor_sub.spawn_actor_from_class(unreal.PointLight, unreal.Vector(220.0, 0.0, 260.0))
    if aisle_light:
        aisle_light.set_actor_label("IW_TorchLight_Center")
        alc = aisle_light.point_light_component
        alc.set_editor_property("mobility", unreal.ComponentMobility.MOVABLE)
        alc.set_intensity_units(unreal.LightUnits.LUMENS)
        alc.set_intensity(950.0)
        alc.set_attenuation_radius(900.0)
        alc.set_light_color(unreal.LinearColor(0.95, 0.68, 0.38, 1.0))

    # Radiant Amethyst Rift PointLight pouring from the Infinity Portal Arch
    rim_light = actor_sub.spawn_actor_from_class(unreal.PointLight, unreal.Vector(500.0, 0.0, 230.0))
    if rim_light:
        rim_light.set_actor_label("IW_ArcaneRimLight")
        rlc = rim_light.point_light_component
        rlc.set_editor_property("mobility", unreal.ComponentMobility.MOVABLE)
        rlc.set_intensity_units(unreal.LightUnits.LUMENS)
        rlc.set_intensity(3600.0)
        rlc.set_attenuation_radius(1150.0)
        rlc.set_light_color(unreal.LinearColor(0.62, 0.30, 1.0, 1.0))

    # PlayerStart overlooking the arena
    ps_rot = unreal.Rotator()
    ps_rot.roll = 0.0
    ps_rot.pitch = 0.0
    ps_rot.yaw = 90.0
    player_start = actor_sub.spawn_actor_from_class(unreal.PlayerStart, unreal.Vector(0.0, -680.0, 160.0), ps_rot)
    if player_start:
        player_start.set_actor_label("IW_PlayerStart")

    try:
        ed_sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
        if ed_sub:
            cam_rot = unreal.Rotator()
            cam_rot.roll = 0.0
            cam_rot.pitch = -28.0
            cam_rot.yaw = 90.0
            ed_sub.set_level_viewport_camera_info(unreal.Vector(0.0, -900.0, 460.0), cam_rot)
            world = ed_sub.get_editor_world()
            if world:
                unreal.SystemLibrary.execute_console_command(world, "r.LumenScene.SurfaceCache.AtlasSize 2048")
                saved = unreal.EditorLoadingAndSavingUtils.save_map(world, map_path)
                unreal.log(f"[InfinityWorld] save_map({map_path}) -> {saved}")
    except Exception as exc:
        unreal.log_warning(f"[InfinityWorld] Viewport/save_map note: {exc}")

    level_sub.save_current_level()
    unreal.log("[InfinityWorld] Created and saved /Game/Maps/L_InfinityWorldMain!")


def main() -> None:
    unreal.log("[InfinityWorld] Starting automated UE5 Editor setup...")
    import_all_assets()
    dts = import_all_datatables()
    build_main_level(dts)
    unreal.EditorAssetLibrary.save_directory("/Game/InfinityWorld", only_if_is_dirty=True, recursive=True)
    unreal.log("[InfinityWorld] UE5 setup complete!")


if __name__ == "__main__":
    main()
