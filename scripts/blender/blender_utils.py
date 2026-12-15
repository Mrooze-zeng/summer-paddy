"""Blender 5.x 无头建模公共工具与 .bin 二进制模型打包导出器（SPBIN001）。"""
import json
import pathlib
import struct
import zlib
import bpy
from mathutils import Matrix, Quaternion

PROJECT_DIR = pathlib.Path(__file__).resolve().parent.parent.parent
ASSETS_DIR = PROJECT_DIR / "assets"
MODELS_DIR = PROJECT_DIR / "public" / "models"

# Blender (+Z 上, -Y 前) -> Three.js (+Y 上, +Z 前) 右手坐标系变换矩阵 (Rx -90°)
C_BL_TO_TH = Matrix((
    (1.0, 0.0, 0.0, 0.0),
    (0.0, 0.0, 1.0, 0.0),
    (0.0, -1.0, 0.0, 0.0),
    (0.0, 0.0, 0.0, 1.0),
))
C_TH_TO_BL = C_BL_TO_TH.inverted()
C_3X3 = C_BL_TO_TH.to_3x3()


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # 禁止保存时产生 *.blend1 备份文件，保持 assets/ 目录整洁
    bpy.context.preferences.filepaths.save_version = 0


def s2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(hex_str, mul=1.0):
    h = hex_str.lstrip("#")
    return (
        s2lin(int(h[0:2], 16) / 255.0) * mul,
        s2lin(int(h[2:4], 16) / 255.0) * mul,
        s2lin(int(h[4:6], 16) / 255.0) * mul,
        1.0,
    )


def apply_all(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def set_vcolor(obj, hex_str, mul=1.0):
    mesh = obj.data
    col = hex_lin(hex_str, mul)
    if "Color" not in mesh.color_attributes:
        mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="CORNER")
    attr = mesh.color_attributes["Color"]
    mesh.color_attributes.active_color = attr
    for d in attr.data:
        d.color = col
    return obj


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def set_flat(obj):
    for p in obj.data.polygons:
        p.use_smooth = False
    return obj


def join_objects(name, objs, at_origin=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = name
    merged.data.name = name
    if at_origin:
        apply_all(merged)
    return merged


def _append_bytes(payload, raw_bytes, array_type, item_size, count):
    offset = len(payload)
    payload.extend(raw_bytes)
    pad = (-len(payload)) % 4
    if pad:
        payload.extend(b"\x00" * pad)
    return {
        "arrayType": array_type,
        "itemSize": item_size,
        "count": count,
        "byteOffset": offset,
        "byteLength": len(raw_bytes),
    }


def _pack_floats(payload, vals, item_size):
    raw = struct.pack(f"<{len(vals)}f", *vals)
    return _append_bytes(payload, raw, "Float32Array", item_size, len(vals) // item_size)


def _extract_mesh_entry(obj, payload, depsgraph, bone_map=None, export_apply=True, export_texcoords=False):
    eval_obj = obj.evaluated_get(depsgraph) if export_apply else obj
    mesh = eval_obj.to_mesh() if export_apply else obj.data
    try:
        mesh.calc_loop_triangles()
        world_bl = obj.matrix_world
        world_th = C_BL_TO_TH @ world_bl
        norm_mat_th = (C_3X3 @ world_bl.to_3x3().inverted().transposed())

        color_attr = mesh.color_attributes.get("Color") if not bone_map else None
        color_domain = color_attr.domain if color_attr else None
        ci_attr = mesh.attributes.get("_colorinfo")
        ci_domain = ci_attr.domain if ci_attr else None
        uv_layer = mesh.uv_layers.active if (export_texcoords and mesh.uv_layers.active) else None
        corner_norms = mesh.corner_normals

        # 预计算蒙皮权重与骨骼索引（每个顶点最多 4 根）
        skin_data = None
        if bone_map:
            group_to_bone = [bone_map.get(vg.name, -1) for vg in obj.vertex_groups]
            skin_data = []
            for v in mesh.vertices:
                pairs = []
                for g in v.groups:
                    if g.weight > 1e-6 and 0 <= g.group < len(group_to_bone):
                        bi = group_to_bone[g.group]
                        if bi >= 0:
                            pairs.append((bi, g.weight))
                pairs.sort(key=lambda it: it[1], reverse=True)
                pairs = pairs[:4]
                tot = sum(w for _, w in pairs)
                if tot > 0:
                    pairs = [(bi, w / tot) for bi, w in pairs]
                else:
                    pairs = [(0, 1.0)]
                while len(pairs) < 4:
                    pairs.append((0, 0.0))
                skin_data.append(pairs)

        vert_map = {}
        positions = []
        normals = []
        colors = [] if color_attr else None
        uvs = [] if uv_layer else None
        colorinfos = [] if ci_attr else None
        skin_indices = [] if skin_data else None
        skin_weights = [] if skin_data else None
        indices = []

        for tri in mesh.loop_triangles:
            for li in tri.loops:
                vi = mesh.loops[li].vertex_index
                v = mesh.vertices[vi]
                p = world_th @ v.co
                n = (norm_mat_th @ corner_norms[li].vector).normalized()

                col = None
                if color_attr:
                    c4 = color_attr.data[li if color_domain == "CORNER" else vi].color
                    col = (float(c4[0]), float(c4[1]), float(c4[2]))

                uv = None
                if uv_layer:
                    uv2 = uv_layer.data[li].uv
                    # 与 glTF 一致：V 轴翻转适配 Three.js Texture.flipY
                    uv = (float(uv2[0]), float(1.0 - uv2[1]))

                ci = None
                if ci_attr:
                    c2 = ci_attr.data[li if ci_domain == "CORNER" else vi].vector
                    ci = (float(c2[0]), float(c2[1]))

                key = (
                    vi,
                    round(n.x, 4), round(n.y, 4), round(n.z, 4),
                    (round(col[0], 4), round(col[1], 4), round(col[2], 4)) if col else None,
                    (round(uv[0], 4), round(uv[1], 4)) if uv else None,
                    (round(ci[0], 3), round(ci[1], 3)) if ci else None,
                )
                idx = vert_map.get(key)
                if idx is None:
                    idx = len(vert_map)
                    vert_map[key] = idx
                    positions.extend((p.x, p.y, p.z))
                    normals.extend((n.x, n.y, n.z))
                    if col is not None:
                        colors.extend(col)
                    if uv is not None:
                        uvs.extend(uv)
                    if ci is not None:
                        colorinfos.extend(ci)
                    if skin_data is not None:
                        pairs = skin_data[vi]
                        skin_indices.extend(bi for bi, _ in pairs)
                        skin_weights.extend(w for _, w in pairs)
                indices.append(idx)

        vcount = len(vert_map)
        attrs = {
            "position": _pack_floats(payload, positions, 3),
            "normal": _pack_floats(payload, normals, 3),
        }
        if colors is not None:
            attrs["color"] = _pack_floats(payload, colors, 3)
        if uvs is not None:
            attrs["uv"] = _pack_floats(payload, uvs, 2)
        if colorinfos is not None:
            attrs["_colorinfo"] = _pack_floats(payload, colorinfos, 2)
        if skin_indices is not None:
            raw_si = struct.pack(f"<{len(skin_indices)}H", *skin_indices)
            attrs["skinIndex"] = _append_bytes(payload, raw_si, "Uint16Array", 4, vcount)
            attrs["skinWeight"] = _pack_floats(payload, skin_weights, 4)

        if vcount <= 65535:
            raw_idx = struct.pack(f"<{len(indices)}H", *indices)
            idx_desc = _append_bytes(payload, raw_idx, "Uint16Array", 1, len(indices))
        else:
            raw_idx = struct.pack(f"<{len(indices)}I", *indices)
            idx_desc = _append_bytes(payload, raw_idx, "Uint32Array", 1, len(indices))

        return {"name": obj.name, "index": idx_desc, "attributes": attrs}
    finally:
        if export_apply:
            eval_obj.to_mesh_clear()


def _extract_armature(arm, payload):
    pbones = list(arm.pose.bones)
    bone_map = {pb.name: i for i, pb in enumerate(pbones)}
    bones = []
    for pb in pbones:
        p_idx = bone_map[pb.parent.name] if pb.parent else -1
        if pb.parent is None:
            m_bl = arm.matrix_world @ pb.bone.matrix_local
        else:
            m_bl = pb.parent.bone.matrix_local.inverted() @ pb.bone.matrix_local
        m_th = C_BL_TO_TH @ m_bl @ C_TH_TO_BL
        pos, quat, scl = m_th.decompose()
        bones.append({
            "name": pb.name,
            "parent": p_idx,
            "position": [pos.x, pos.y, pos.z],
            "quaternion": [quat.x, quat.y, quat.z, quat.w],
            "scale": [scl.x, scl.y, scl.z],
        })

    clips = []
    fps = float(bpy.context.scene.render.fps or 24)
    if arm.animation_data and arm.animation_data.nla_tracks:
        prev_use_nla = arm.animation_data.use_nla
        prev_action = arm.animation_data.action
        arm.animation_data.use_nla = False
        try:
            for tr in arm.animation_data.nla_tracks:
                if not tr.strips:
                    continue
                strip = tr.strips[0]
                act = strip.action
                if not act:
                    continue
                f0 = int(round(act.frame_range[0]))
                f1 = int(round(act.frame_range[1]))
                if f1 <= f0:
                    f0 = int(round(strip.frame_start))
                    f1 = int(round(strip.frame_end))
                frames = list(range(f0, f1 + 1))
                times = [(f - f0) / fps for f in frames]
                times_desc = _pack_floats(payload, times, 1)

                arm.animation_data.action = act
                samples = {
                    pb.name: {
                        "pos": [],
                        "quat": [],
                        "scl": [],
                        "prev_q": Quaternion((
                            bones[b_idx]["quaternion"][3],
                            bones[b_idx]["quaternion"][0],
                            bones[b_idx]["quaternion"][1],
                            bones[b_idx]["quaternion"][2],
                        )),
                    }
                    for b_idx, pb in enumerate(pbones)
                }
                for f in frames:
                    bpy.context.scene.frame_set(f)
                    bpy.context.view_layer.update()
                    for pb in pbones:
                        if pb.parent is None:
                            m_bl = arm.matrix_world @ pb.matrix
                        else:
                            m_bl = pb.parent.matrix.inverted() @ pb.matrix
                        m_th = C_BL_TO_TH @ m_bl @ C_TH_TO_BL
                        pos, quat, scl = m_th.decompose()
                        st = samples[pb.name]
                        if st["prev_q"] is not None and st["prev_q"].dot(quat) < 0.0:
                            quat = -quat
                        st["prev_q"] = quat
                        st["pos"].extend((pos.x, pos.y, pos.z))
                        st["quat"].extend((quat.x, quat.y, quat.z, quat.w))
                        st["scl"].extend((scl.x, scl.y, scl.z))

                tracks = []
                for b_idx, pb in enumerate(pbones):
                    st = samples[pb.name]
                    rest = bones[b_idx]
                    p_diff = max(abs(st["pos"][k] - rest["position"][k % 3]) for k in range(len(st["pos"])))
                    if p_diff > 1e-5:
                        tracks.append({
                            "bone": pb.name,
                            "prop": "position",
                            **_pack_floats(payload, st["pos"], 3),
                        })
                    q_diff = max(abs(st["quat"][k] - rest["quaternion"][k % 4]) for k in range(len(st["quat"])))
                    if q_diff > 1e-5:
                        tracks.append({
                            "bone": pb.name,
                            "prop": "quaternion",
                            **_pack_floats(payload, st["quat"], 4),
                        })
                    s_diff = max(abs(st["scl"][k] - rest["scale"][k % 3]) for k in range(len(st["scl"])))
                    if s_diff > 1e-5:
                        tracks.append({
                            "bone": pb.name,
                            "prop": "scale",
                            **_pack_floats(payload, st["scl"], 3),
                        })

                clips.append({
                    "name": tr.name,
                    "duration": times[-1] if times else 0.0,
                    "times": times_desc,
                    "tracks": tracks,
                })
        finally:
            arm.animation_data.action = prev_action
            arm.animation_data.use_nla = prev_use_nla

    return bone_map, {"bones": bones, "clips": clips}


def save_and_export(blend_path, bin_path, export_apply=True, export_texcoords=False, export_skins=False):
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    bin_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    depsgraph = bpy.context.evaluated_depsgraph_get()
    payload = bytearray()
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    mesh_objs = [o for o in bpy.data.objects if o.type == "MESH"]

    bone_map = None
    rig_header = {}
    if export_skins and arms:
        bone_map, rig_header = _extract_armature(arms[0], payload)

    meshes = [
        _extract_mesh_entry(
            obj,
            payload,
            depsgraph,
            bone_map=bone_map,
            export_apply=export_apply and not export_skins,
            export_texcoords=export_texcoords,
        )
        for obj in mesh_objs
    ]

    header = {"kind": "character" if rig_header else "pack", "meshes": meshes, **rig_header}
    json_bytes = json.dumps(header, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    pad = (-len(json_bytes)) % 4
    if pad:
        json_bytes += b" " * pad

    bin_bytes = b"SPBIN001" + struct.pack("<I", len(json_bytes)) + json_bytes + payload
    bin_bytes = b"SPBIN00Z" + zlib.compress(bin_bytes, level=9)
    bin_path.write_bytes(bin_bytes)
    print(f"OK blend={blend_path.stat().st_size} bin={bin_path.stat().st_size} objs={[o.name for o in mesh_objs]}")
