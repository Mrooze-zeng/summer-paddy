"""
Blender 5.x 无头建模脚本：仿照 Summer Afternoon 的制作方式构建夏稻田主角模型、
22 骨骨架、平滑蒙皮权重、_colorinfo 自定义顶点属性与 idle/run/air/bored 动画，
并包含春夏秋冬四季服装子网格，保存 .blend 并导出 public/character.glb。
"""
import math
import pathlib
import bpy
import bmesh
from mathutils import Vector, Euler

PROJECT_DIR = pathlib.Path(r"c:\Users\User1\Downloads\summer-paddy\summer-paddy")
BLEND_PATH = PROJECT_DIR / "assets" / "character.blend"
GLB_PATH = PROJECT_DIR / "public" / "character.glb"
LOG_PATH = pathlib.Path(r"C:\Users\User1\.gemini\antigravity\brain\0b5b3ab7-5f3e-4929-b2a1-e85516b16b14\scratch\blender_build.log")

BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
GLB_PATH.parent.mkdir(parents=True, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_loft_obj(name, rings, segs=24, cap_top=True, cap_bottom=True, subsurf=1):
    """根据 (z, rx, ry, oy) 环形截面创建光滑曲面网格。"""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts_rings = []
    for z, rx, ry, oy in rings:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            ring.append(bm.verts.new((math.cos(a) * rx, oy + math.sin(a) * ry, z)))
        verts_rings.append(ring)

    for r_idx in range(len(verts_rings) - 1):
        r0 = verts_rings[r_idx]
        r1 = verts_rings[r_idx + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_bottom and len(verts_rings[0]) >= 3:
        c = bm.verts.new((0.0, rings[0][3], rings[0][0]))
        r0 = verts_rings[0]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, r0[ni], r0[i]))

    if cap_top and len(verts_rings[-1]) >= 3:
        c = bm.verts.new((0.0, rings[-1][3], rings[-1][0]))
        rn = verts_rings[-1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, rn[i], rn[ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for p in mesh.polygons:
        p.use_smooth = True

    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    return obj


def apply_transforms(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def make_uv_sphere(name, center, scale, segs=24, rings=16, subsurf=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=center)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    apply_transforms(obj)
    for p in obj.data.polygons:
        p.use_smooth = True
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def make_tube_limb(name, start, end, r_start, r_end, segs=14, mid_bulge=1.0):
    p0 = Vector(start)
    p1 = Vector(end)
    axis = p1 - p0
    length = axis.length
    mid = (p0 + p1) * 0.5

    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    steps = 6
    verts_rings = []
    for s in range(steps + 1):
        t = s / steps
        # 端头略微收圆形成关节球头，中间略呈肌肉弧度
        cap_t = 1.0
        if t < 0.08:
            cap_t = 0.90 + 0.10 * (t / 0.08)
        elif t > 0.92:
            cap_t = 0.90 + 0.10 * ((1.0 - t) / 0.08)
        bulge = 1.0 + (mid_bulge - 1.0) * math.sin(t * math.pi)
        r = (r_start + (r_end - r_start) * t) * cap_t * bulge
        z = -length * 0.5 + length * t
        ring = []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
        verts_rings.append(ring)

    for s in range(steps):
        r0, r1 = verts_rings[s], verts_rings[s + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    cb = bm.verts.new((0, 0, -length * 0.5 - r_start * 0.15))
    ct = bm.verts.new((0, 0, length * 0.5 + r_end * 0.15))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((cb, verts_rings[0][ni], verts_rings[0][i]))
        bm.faces.new((ct, verts_rings[-1][i], verts_rings[-1][ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = mid
    rot = axis.normalized().to_track_quat("Z", "Y").to_euler()
    obj.rotation_euler = rot
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def set_colorinfo(obj, ramp_row, mode):
    mesh = obj.data
    if "_colorinfo" not in mesh.attributes:
        mesh.attributes.new(name="_colorinfo", type="FLOAT2", domain="POINT")
    attr = mesh.attributes["_colorinfo"]
    for i in range(len(mesh.vertices)):
        attr.data[i].vector = (float(ramp_row), float(mode))


def join_parts(name, parts_with_info, arm_obj, sigma=0.055):
    """为每个子部件按允许骨骼白名单写入权重与 _colorinfo，再合并并绑定骨架。"""
    objs = []
    bone_map = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_obj.data.bones}
    all_bones = [b.name for b in arm_obj.data.bones]

    for item in parts_with_info:
        obj, row, mode, bones = item
        apply_transforms(obj)
        set_colorinfo(obj, row, mode)
        for bname in all_bones:
            if bname not in obj.vertex_groups:
                obj.vertex_groups.new(name=bname)

        n_verts = len(obj.data.vertices)
        if isinstance(bones, str):
            obj.vertex_groups[bones].add(list(range(n_verts)), 1.0, "REPLACE")
        elif callable(bones):
            bones(obj)
        else:
            segs = [(bn, *bone_map[bn]) for bn in bones if bn in bone_map]
            for vi, v in enumerate(obj.data.vertices):
                p = v.co
                scored = sorted(((dist_to_seg(p, h, t), bn) for bn, h, t in segs), key=lambda x: x[0])
                top = scored[:3]
                dmin = top[0][0]
                ws = [(bn, math.exp(-((d - dmin) / sigma) ** 2)) for d, bn in top]
                tot = sum(w for _, w in ws) or 1.0
                for bn, w in ws:
                    nw = w / tot
                    if nw > 0.02:
                        obj.vertex_groups[bn].add([vi], nw, "REPLACE")
        objs.append(obj)

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = name
    merged.data.name = name
    apply_transforms(merged)
    merged.parent = arm_obj
    mod = merged.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    return merged


def build_straw_hat_mesh():
    """在 Blender 中用波形帽檐与微凹帽顶构建 Summer Afternoon 风格草帽。"""
    rings = [
        (1.375, 0.025, 0.025, 0.0),
        (1.385, 0.075, 0.075, 0.0),
        (1.378, 0.130, 0.130, 0.0),
        (1.340, 0.165, 0.168, 0.0),
        (1.275, 0.175, 0.178, 0.0),
        (1.265, 0.215, 0.215, 0.0),
        (1.255, 0.285, 0.285, 0.0),
        (1.238, 0.345, 0.345, 0.0),
        (1.222, 0.378, 0.378, 0.0),
    ]
    hat = make_loft_obj("hat_straw_dome", rings, segs=36, cap_top=True, cap_bottom=False, subsurf=1)
    # 轻微翘边起伏与斜戴微倾，增加手绘自然感
    for v in hat.data.vertices:
        ang = math.atan2(v.co.y, v.co.x)
        r = math.hypot(v.co.x, v.co.y)
        if r > 0.19:
            wave = (r - 0.19) * 0.12 * math.cos(ang * 2.0)
            front_dip = -max(0.0, -v.co.y - 0.14) * 0.07
            v.co.z += wave + front_dip
        v.co.y += 0.012
        v.co.z -= (v.co.y - 0.012) * 0.07
    # 添加厚度（内侧面向下偏移复制）避免单面薄片
    mod = hat.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.010
    mod.offset = -1.0
    bpy.context.view_layer.objects.active = hat
    bpy.ops.object.modifier_apply(modifier=mod.name)

    band_rings = [
        (1.272, 0.178, 0.181, 0.012),
        (1.304, 0.173, 0.176, 0.012),
    ]
    band = make_loft_obj("hat_straw_band", band_rings, segs=36, cap_top=False, cap_bottom=False, subsurf=0)
    for v in band.data.vertices:
        v.co.z -= (v.co.y - 0.012) * 0.07
    mod_b = band.modifiers.new("Solidify", "SOLIDIFY")
    mod_b.thickness = 0.006
    mod_b.offset = 1.0
    bpy.context.view_layer.objects.active = band
    bpy.ops.object.modifier_apply(modifier=mod_b.name)

    # 草帽侧边蝴蝶结与两条飘带（紧贴帽带左侧）
    knot = make_uv_sphere("hat_bow_knot", (0.178, 0.02, 1.29), (0.018, 0.018, 0.016), segs=10, rings=8)
    bow_f = make_uv_sphere("hat_bow_f", (0.182, -0.008, 1.292), (0.012, 0.028, 0.015), segs=10, rings=8)
    bow_b = make_uv_sphere("hat_bow_b", (0.182, 0.048, 1.288), (0.012, 0.028, 0.015), segs=10, rings=8)
    tail_1 = make_tube_limb("hat_tail_1", (0.180, 0.015, 1.28), (0.215, 0.055, 1.215), 0.010, 0.007, segs=8)
    tail_2 = make_tube_limb("hat_tail_2", (0.180, 0.022, 1.28), (0.205, 0.082, 1.225), 0.009, 0.006, segs=8)

    arm = bpy.data.objects["KidArmature"]
    return join_parts(
        "outfit_hat_straw",
        [(hat, 75, 0, "hat"), (band, 0, 4, "hat"), (knot, 0, 4, "hat"),
         (bow_f, 0, 4, "hat"), (bow_b, 0, 4, "hat"), (tail_1, 0, 4, "hat"), (tail_2, 0, 4, "hat")],
        arm,
    )


def build_beanie_mesh():
    rings = [
        (1.235, 0.174, 0.178, 0.008),
        (1.285, 0.176, 0.180, 0.008),
        (1.345, 0.158, 0.162, 0.008),
        (1.390, 0.105, 0.108, 0.008),
        (1.412, 0.038, 0.038, 0.008),
    ]
    dome = make_loft_obj("beanie_dome", rings, segs=28, cap_top=True, cap_bottom=False, subsurf=1)
    # 轻微针织竖棱纹理起伏
    for v in dome.data.vertices:
        ang = math.atan2(v.co.y, v.co.x)
        rib = 0.003 * math.cos(ang * 14.0)
        r = math.hypot(v.co.x, v.co.y)
        if r > 0.02:
            v.co.x += (v.co.x / r) * rib
            v.co.y += (v.co.y / r) * rib
    cuff = make_loft_obj(
        "beanie_cuff",
        [(1.212, 0.186, 0.190, 0.008), (1.236, 0.190, 0.194, 0.008), (1.262, 0.184, 0.188, 0.008)],
        segs=28, cap_top=True, cap_bottom=True, subsurf=1,
    )
    pom = make_uv_sphere("beanie_pom", (0.0, 0.015, 1.432), (0.048, 0.048, 0.045), segs=16, rings=12)
    return join_parts("outfit_hat_beanie", [(dome, 0, 4, "hat"), (cuff, 0, 5, "hat"), (pom, 0, 5, "hat")], bpy.data.objects["KidArmature"])


def build_hair_parts():
    parts = []
    # 主体头发壳（包裹后脑与头顶，露出前额和面颊）
    bpy.ops.mesh.primitive_uv_sphere_add(segments=26, ring_count=16, radius=1.0, location=(0.0, 0.018, 1.19))
    cap = bpy.context.active_object
    cap.name = "hair_cap"
    cap.scale = (0.166, 0.165, 0.170)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # 删除前下方挡住脸部的面
    bm = bmesh.new()
    bm.from_mesh(cap.data)
    to_del = [v for v in bm.verts if v.co.y < -0.025 and v.co.z < 1.245]
    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bm.to_mesh(cap.data)
    bm.free()
    mod = cap.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.012
    mod.offset = 1.0
    bpy.context.view_layer.objects.active = cap
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in cap.data.polygons:
        p.use_smooth = True
    parts.append((cap, 77, 0, "head"))

    # 7 缕更蓬松柔和的刘海 + 两侧鬓角发束
    bang_specs = [
        (-0.118, -0.090, 1.235, 0.20, 0.58, 0.032, 0.095),
        (-0.082, -0.122, 1.255, 0.25, 0.40, 0.036, 0.100),
        (-0.042, -0.142, 1.262, 0.22, 0.16, 0.040, 0.108),
        (0.002, -0.148, 1.264, 0.24, -0.04, 0.042, 0.112),
        (0.046, -0.140, 1.260, 0.22, -0.20, 0.038, 0.104),
        (0.088, -0.118, 1.252, 0.24, -0.40, 0.035, 0.096),
        (0.118, -0.088, 1.234, 0.20, -0.58, 0.032, 0.092),
    ]
    for idx, (bx, by, bz, rx, rz, r, h) in enumerate(bang_specs):
        b = make_loft_obj(
            f"bang_{idx}",
            [
                (0.0, 0.005, 0.004, 0.0),
                (h * 0.45, r * 0.85, r * 0.55, 0.0),
                (h * 0.85, r, r * 0.65, 0.0),
                (h, r * 0.5, r * 0.4, 0.0),
            ],
            segs=10, cap_top=True, cap_bottom=True, subsurf=1,
        )
        b.location = (bx, by, bz)
        b.rotation_euler = Euler((rx, 0.0, rz), "XYZ")
        b.location.z -= h * 0.72
        bpy.context.view_layer.objects.active = b
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        parts.append((b, 77, 0, "head"))

    # 后脑与耳后发尾层次
    for sx in (-1, 1):
        sb = make_uv_sphere(f"hair_sideburn_{sx}", (sx * 0.146, -0.035, 1.14), (0.022, 0.028, 0.055), segs=10, rings=8)
        parts.append((sb, 77, 0, "head"))
    nape = make_loft_obj(
        "hair_nape",
        [(1.06, 0.105, 0.045, 0.115), (1.11, 0.138, 0.055, 0.105), (1.16, 0.145, 0.060, 0.085)],
        segs=14, cap_top=True, cap_bottom=True, subsurf=1,
    )
    parts.append((nape, 77, 0, "head"))

    return parts


def build_base_body():
    """构建精细化人物基准部件（圆润脸部+高光眼神+微笑嘴角、塑形手掌手指与四肢）。"""
    head_rings = [
        (1.032, 0.055, 0.052, 0.0),
        (1.060, 0.118, 0.112, -0.008),
        (1.115, 0.154, 0.150, -0.008),
        (1.185, 0.160, 0.156, -0.004),
        (1.265, 0.148, 0.146, 0.002),
        (1.330, 0.096, 0.095, 0.005),
        (1.356, 0.025, 0.025, 0.006),
    ]
    head = make_loft_obj("body_head", head_rings, segs=28, cap_top=True, cap_bottom=True, subsurf=1)
    neck = make_tube_limb("body_neck", (0, 0, 0.985), (0, 0, 1.065), 0.050, 0.044, segs=16)
    ear_l = make_uv_sphere("ear_l", (0.156, 0.004, 1.158), (0.024, 0.020, 0.036), segs=14, rings=10)
    ear_r = make_uv_sphere("ear_r", (-0.156, 0.004, 1.158), (0.024, 0.020, 0.036), segs=14, rings=10)
    nose = make_uv_sphere("nose", (0.0, -0.155, 1.146), (0.015, 0.016, 0.013), segs=10, rings=8)

    eye_l = make_uv_sphere("eye_l", (0.054, -0.144, 1.168), (0.016, 0.011, 0.022), segs=14, rings=10)
    eye_r = make_uv_sphere("eye_r", (-0.054, -0.144, 1.168), (0.016, 0.011, 0.022), segs=14, rings=10)
    eye_hi_l = make_uv_sphere("eye_hi_l", (0.059, -0.153, 1.175), (0.005, 0.004, 0.006), segs=8, rings=6)
    eye_hi_r = make_uv_sphere("eye_hi_r", (-0.049, -0.153, 1.175), (0.005, 0.004, 0.006), segs=8, rings=6)
    brow_l = make_tube_limb("brow_l", (0.036, -0.144, 1.206), (0.072, -0.138, 1.203), 0.006, 0.005, segs=8)
    brow_r = make_tube_limb("brow_r", (-0.036, -0.144, 1.206), (-0.072, -0.138, 1.203), 0.006, 0.005, segs=8)
    cheek_l = make_uv_sphere("cheek_l", (0.092, -0.128, 1.125), (0.024, 0.010, 0.014), segs=10, rings=8)
    cheek_r = make_uv_sphere("cheek_r", (-0.092, -0.128, 1.125), (0.024, 0.010, 0.014), segs=10, rings=8)
    smile_l = make_tube_limb("smile_l", (0.0, -0.146, 1.106), (0.022, -0.142, 1.111), 0.004, 0.003, segs=6)
    smile_r = make_tube_limb("smile_r", (0.0, -0.146, 1.106), (-0.022, -0.142, 1.111), 0.004, 0.003, segs=6)

    # 塑形手掌 + 四指簇 + 拇指
    palm_l = make_uv_sphere("palm_l", (0.190, -0.012, 0.552), (0.028, 0.030, 0.034), segs=14, rings=10)
    palm_r = make_uv_sphere("palm_r", (-0.190, -0.012, 0.552), (0.028, 0.030, 0.034), segs=14, rings=10)
    fing_l = make_uv_sphere("fing_l", (0.191, -0.016, 0.518), (0.024, 0.024, 0.028), segs=12, rings=8)
    fing_r = make_uv_sphere("fing_r", (-0.191, -0.016, 0.518), (0.024, 0.024, 0.028), segs=12, rings=8)
    thumb_l = make_uv_sphere("thumb_l", (0.165, -0.032, 0.556), (0.013, 0.015, 0.020), segs=8, rings=6)
    thumb_r = make_uv_sphere("thumb_r", (-0.165, -0.032, 0.556), (0.013, 0.015, 0.020), segs=8, rings=6)

    head_parts = [
        (head, 0, 1, "head"), (neck, 0, 1, ["chest", "neck", "head"]),
        (ear_l, 0, 1, "head"), (ear_r, 0, 1, "head"), (nose, 0, 1, "head"),
        (eye_l, 76, 0, "head"), (eye_r, 76, 0, "head"),
        (eye_hi_l, 0, 7, "head"), (eye_hi_r, 0, 7, "head"),
        (brow_l, 77, 0, "head"), (brow_r, 77, 0, "head"),
        (cheek_l, 0, 6, "head"), (cheek_r, 0, 6, "head"),
        (smile_l, 77, 0, "head"), (smile_r, 77, 0, "head"),
        (palm_l, 0, 1, "hand.L"), (palm_r, 0, 1, "hand.R"),
        (fing_l, 0, 1, "hand.L"), (fing_r, 0, 1, "hand.R"),
        (thumb_l, 0, 1, "hand.L"), (thumb_r, 0, 1, "hand.R"),
        *build_hair_parts(),
    ]
    arm = bpy.data.objects["KidArmature"]
    mesh_head = join_parts("char_head_hands", head_parts, arm)

    # 短袖款露出的双臂与双腿（春夏展示）
    arm_l_u = make_tube_limb("bare_arm_lu", (0.172, 0.0, 0.875), (0.180, 0.0, 0.755), 0.042, 0.039, segs=12)
    arm_l_f = make_tube_limb("bare_arm_lf", (0.180, 0.0, 0.755), (0.190, -0.01, 0.575), 0.038, 0.032, segs=12)
    arm_r_u = make_tube_limb("bare_arm_ru", (-0.172, 0.0, 0.875), (-0.180, 0.0, 0.755), 0.042, 0.039, segs=12)
    arm_r_f = make_tube_limb("bare_arm_rf", (-0.180, 0.0, 0.755), (-0.190, -0.01, 0.575), 0.038, 0.032, segs=12)
    leg_l_u = make_tube_limb("bare_leg_lu", (0.075, 0.0, 0.50), (0.075, 0.0, 0.34), 0.056, 0.049, segs=14, mid_bulge=1.04)
    leg_l_s = make_tube_limb("bare_leg_ls", (0.075, 0.0, 0.34), (0.075, 0.0, 0.055), 0.048, 0.038, segs=14, mid_bulge=1.08)
    leg_r_u = make_tube_limb("bare_leg_ru", (-0.075, 0.0, 0.50), (-0.075, 0.0, 0.34), 0.056, 0.049, segs=14, mid_bulge=1.04)
    leg_r_s = make_tube_limb("bare_leg_rs", (-0.075, 0.0, 0.34), (-0.075, 0.0, 0.055), 0.048, 0.038, segs=14, mid_bulge=1.08)

    mesh_limbs = join_parts(
        "char_bare_limbs",
        [(arm_l_u, 0, 1, ["upperArm.L", "foreArm.L"]),
         (arm_l_f, 0, 1, ["upperArm.L", "foreArm.L", "hand.L"]),
         (arm_r_u, 0, 1, ["upperArm.R", "foreArm.R"]),
         (arm_r_f, 0, 1, ["upperArm.R", "foreArm.R", "hand.R"]),
         (leg_l_u, 0, 1, ["thigh.L", "shin.L"]),
         (leg_l_s, 0, 1, ["thigh.L", "shin.L", "foot.L"]),
         (leg_r_u, 0, 1, ["thigh.R", "shin.R"]),
         (leg_r_s, 0, 1, ["thigh.R", "shin.R", "foot.R"])],
        arm,
    )
    return mesh_head, mesh_limbs


def build_shirts():
    arm = bpy.data.objects["KidArmature"]
    # 短袖 T 恤（春夏）：自然肩线 + 微蓬下摆 + 领口
    torso_rings = [
        (0.605, 0.165, 0.132, 0.0),
        (0.675, 0.152, 0.122, 0.0),
        (0.790, 0.156, 0.125, 0.0),
        (0.910, 0.154, 0.122, 0.0),
        (0.975, 0.115, 0.095, 0.0),
        (1.005, 0.068, 0.064, 0.0),
    ]
    # 短袖 T 恤（春夏）：袖口翻边 + 胸前小口袋与门襟纽扣
    torso = make_loft_obj("shirt_short_torso", torso_rings, segs=28, cap_top=True, cap_bottom=True, subsurf=1)
    sl_l = make_tube_limb("shirt_sl_l", (0.125, 0.0, 0.935), (0.185, 0.0, 0.840), 0.058, 0.062, segs=18)
    sl_r = make_tube_limb("shirt_sl_r", (-0.125, 0.0, 0.935), (-0.185, 0.0, 0.840), 0.058, 0.062, segs=18)
    sl_cuff_l = make_tube_limb("shirt_sl_cl", (0.174, 0.0, 0.858), (0.188, 0.0, 0.836), 0.066, 0.066, segs=18)
    sl_cuff_r = make_tube_limb("shirt_sl_cr", (-0.174, 0.0, 0.858), (-0.188, 0.0, 0.836), 0.066, 0.066, segs=18)
    pocket = make_uv_sphere("shirt_pocket", (0.068, -0.122, 0.845), (0.030, 0.010, 0.034), segs=10, rings=8)
    btn_1 = make_uv_sphere("shirt_btn1", (0.0, -0.118, 0.945), (0.009, 0.007, 0.009), segs=8, rings=6)
    btn_2 = make_uv_sphere("shirt_btn2", (0.0, -0.125, 0.895), (0.009, 0.007, 0.009), segs=8, rings=6)
    collar = make_loft_obj(
        "shirt_collar",
        [(0.988, 0.072, 0.068, 0.0), (1.012, 0.062, 0.058, 0.0)],
        segs=24, cap_top=False, cap_bottom=False, subsurf=1,
    )
    mod = collar.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.010
    bpy.context.view_layer.objects.active = collar
    bpy.ops.object.modifier_apply(modifier=mod.name)
    short_shirt = join_parts(
        "outfit_top_short",
        [(torso, 0, 3, ["pelvis", "spine", "chest", "neck"]),
         (sl_l, 0, 3, ["shoulder.L", "upperArm.L"]),
         (sl_r, 0, 3, ["shoulder.R", "upperArm.R"]),
         (sl_cuff_l, 0, 5, ["shoulder.L", "upperArm.L"]),
         (sl_cuff_r, 0, 5, ["shoulder.R", "upperArm.R"]),
         (pocket, 0, 5, "chest"),
         (btn_1, 78, 0, "chest"),
         (btn_2, 78, 0, "chest"),
         (collar, 0, 5, ["chest", "neck"])],
        arm,
    )

    # 长袖套头衫 / 冬日外套（秋冬）：针织罗纹袖口、下摆条、前排扣与插兜
    long_rings = [
        (0.585, 0.178, 0.145, 0.0),
        (0.675, 0.168, 0.136, 0.0),
        (0.800, 0.170, 0.138, 0.0),
        (0.920, 0.166, 0.134, 0.0),
        (0.980, 0.120, 0.100, 0.0),
        (1.010, 0.072, 0.068, 0.0),
    ]
    l_torso = make_loft_obj("shirt_long_torso", long_rings, segs=28, cap_top=True, cap_bottom=True, subsurf=1)
    l_hem = make_loft_obj(
        "shirt_long_hem",
        [(0.578, 0.181, 0.148, 0.0), (0.612, 0.178, 0.145, 0.0)],
        segs=28, cap_top=False, cap_bottom=False, subsurf=0,
    )
    mod_h = l_hem.modifiers.new("Solidify", "SOLIDIFY")
    mod_h.thickness = 0.008
    bpy.context.view_layer.objects.active = l_hem
    bpy.ops.object.modifier_apply(modifier=mod_h.name)
    arm_l = make_tube_limb("shirt_long_al", (0.150, 0.0, 0.945), (0.188, -0.01, 0.575), 0.060, 0.048, segs=16, mid_bulge=1.05)
    arm_r = make_tube_limb("shirt_long_ar", (-0.150, 0.0, 0.945), (-0.188, -0.01, 0.575), 0.060, 0.048, segs=16, mid_bulge=1.05)
    cuff_l = make_tube_limb("shirt_long_cl", (0.185, -0.009, 0.605), (0.189, -0.01, 0.568), 0.052, 0.051, segs=16)
    cuff_r = make_tube_limb("shirt_long_cr", (-0.185, -0.009, 0.605), (-0.189, -0.01, 0.568), 0.052, 0.051, segs=16)
    c_btns = [
        (make_uv_sphere(f"coat_btn_{i}", (0.0, -0.142 + i * 0.005, 0.67 + i * 0.08), (0.011, 0.008, 0.011), segs=8, rings=6),
         78, 0, ["pelvis", "spine", "chest"])
        for i in range(4)
    ]
    pock_l = make_uv_sphere("coat_pock_l", (0.095, -0.125, 0.66), (0.036, 0.012, 0.036), segs=10, rings=8)
    pock_r = make_uv_sphere("coat_pock_r", (-0.095, -0.125, 0.66), (0.036, 0.012, 0.036), segs=10, rings=8)
    l_collar = make_loft_obj(
        "shirt_long_collar",
        [(0.992, 0.076, 0.072, 0.0), (1.018, 0.066, 0.062, 0.0)],
        segs=24, cap_top=False, cap_bottom=False, subsurf=1,
    )
    mod_lc = l_collar.modifiers.new("Solidify", "SOLIDIFY")
    mod_lc.thickness = 0.012
    bpy.context.view_layer.objects.active = l_collar
    bpy.ops.object.modifier_apply(modifier=mod_lc.name)
    long_shirt = join_parts(
        "outfit_top_long",
        [(l_torso, 0, 3, ["pelvis", "spine", "chest", "neck"]),
         (l_hem, 0, 5, ["pelvis", "spine"]),
         (arm_l, 0, 3, ["shoulder.L", "upperArm.L", "foreArm.L"]),
         (arm_r, 0, 3, ["shoulder.R", "upperArm.R", "foreArm.R"]),
         (cuff_l, 0, 5, "foreArm.L"),
         (cuff_r, 0, 5, "foreArm.R"),
         (pock_l, 0, 5, ["pelvis", "spine"]),
         (pock_r, 0, 5, ["pelvis", "spine"]),
         *c_btns,
         (l_collar, 0, 5, ["chest", "neck"])],
        arm,
    )

    return short_shirt, long_shirt


def build_bottoms():
    arm = bpy.data.objects["KidArmature"]
    # 短裤（春夏）
    waist = make_loft_obj(
        "shorts_waist",
        [(0.535, 0.156, 0.128, 0.0), (0.595, 0.152, 0.124, 0.0), (0.635, 0.146, 0.118, 0.0)],
        segs=22, cap_top=True, cap_bottom=True, subsurf=1,
    )
    leg_l = make_tube_limb("shorts_l", (0.075, 0.0, 0.585), (0.075, 0.0, 0.425), 0.076, 0.084, segs=16)
    leg_r = make_tube_limb("shorts_r", (-0.075, 0.0, 0.585), (-0.075, 0.0, 0.425), 0.076, 0.084, segs=16)
    shorts = join_parts(
        "outfit_bottom_shorts",
        [(waist, 0, 2, ["pelvis", "spine"]),
         (leg_l, 0, 2, ["pelvis", "thigh.L"]),
         (leg_r, 0, 2, ["pelvis", "thigh.R"])],
        arm,
    )

    # 长裤（秋冬）
    p_waist = make_loft_obj(
        "pants_waist",
        [(0.530, 0.160, 0.132, 0.0), (0.600, 0.155, 0.126, 0.0), (0.635, 0.148, 0.120, 0.0)],
        segs=22, cap_top=True, cap_bottom=True, subsurf=1,
    )
    p_l = make_tube_limb("pants_l", (0.075, 0.0, 0.585), (0.075, 0.0, 0.085), 0.078, 0.060, segs=16, mid_bulge=1.02)
    p_r = make_tube_limb("pants_r", (-0.075, 0.0, 0.585), (-0.075, 0.0, 0.085), 0.078, 0.060, segs=16, mid_bulge=1.02)
    pants = join_parts(
        "outfit_bottom_pants",
        [(p_waist, 0, 2, ["pelvis", "spine"]),
         (p_l, 0, 2, ["pelvis", "thigh.L", "shin.L"]),
         (p_r, 0, 2, ["pelvis", "thigh.R", "shin.R"])],
        arm,
    )

    return shorts, pants


def build_scarf():
    arm = bpy.data.objects["KidArmature"]
    ring = make_loft_obj(
        "scarf_ring",
        [
            (0.965, 0.095, 0.092, 0.0),
            (0.990, 0.106, 0.102, 0.0),
            (1.025, 0.102, 0.098, 0.0),
            (1.045, 0.086, 0.082, 0.0),
        ],
        segs=24, cap_top=True, cap_bottom=True, subsurf=1,
    )
    tail_f = make_uv_sphere("scarf_tail_f", (0.042, -0.108, 0.885), (0.036, 0.015, 0.115), segs=12, rings=8)
    tail_b = make_uv_sphere("scarf_tail_b", (-0.032, 0.110, 0.880), (0.038, 0.016, 0.120), segs=12, rings=8)

    def w_tail(bone_name):
        def _fn(obj):
            for vi, v in enumerate(obj.data.vertices):
                w = max(0.0, min(1.0, (0.98 - v.co.z) / 0.12))
                if w > 0.02:
                    obj.vertex_groups[bone_name].add([vi], w, "REPLACE")
                if 1.0 - w > 0.02:
                    obj.vertex_groups["chest"].add([vi], 1.0 - w, "REPLACE")
        return _fn

    return join_parts(
        "outfit_scarf",
        [(ring, 0, 4, "chest"), (tail_f, 0, 4, w_tail("scarf_front")), (tail_b, 0, 4, w_tail("scarf_back"))],
        arm,
    )


def build_footwear():
    arm = bpy.data.objects["KidArmature"]

    def shoe_pair(closed=False):
        parts = []
        for tag, bn in [("l", "foot.L"), ("r", "foot.R")]:
            x = 0.075 if tag == "l" else -0.075
            shin_bn = "shin.L" if tag == "l" else "shin.R"
            foot = make_uv_sphere(f"shoe_foot_{tag}", (x, -0.025, 0.034), (0.041, 0.078, 0.028), segs=14, rings=10)
            sole = make_uv_sphere(f"shoe_sole_{tag}", (x, -0.026, 0.014), (0.044, 0.084, 0.014), segs=14, rings=8)
            if not closed:
                strap = make_tube_limb(f"strap_{tag}", (x - 0.038, -0.030, 0.053), (x + 0.038, -0.030, 0.053), 0.012, 0.012, segs=8)
                ank_strap = make_tube_limb(f"ank_{tag}", (x - 0.034, 0.008, 0.058), (x + 0.034, 0.008, 0.058), 0.010, 0.010, segs=8)
                buckle = make_uv_sphere(f"sbk_{tag}", (x + (0.034 if tag == "l" else -0.034), -0.012, 0.058), (0.008, 0.010, 0.010), segs=6, rings=4)
                parts.extend([(foot, 0, 1, bn), (sole, 78, 0, bn), (strap, 78, 0, bn), (ank_strap, 78, 0, bn), (buckle, 75, 0, bn)])
            else:
                cuff = make_loft_obj(
                    f"shoe_cuff_{tag}",
                    [(0.055, 0.056, 0.064, -0.006), (0.108, 0.058, 0.062, -0.004)],
                    segs=16, cap_top=True, cap_bottom=True, subsurf=1,
                )
                cuff.location.x = x
                apply_transforms(cuff)
                lace1 = make_tube_limb(f"boot_l1_{tag}", (x - 0.025, -0.055, 0.055), (x + 0.025, -0.055, 0.065), 0.006, 0.006, segs=6)
                lace2 = make_tube_limb(f"boot_l2_{tag}", (x + 0.025, -0.055, 0.055), (x - 0.025, -0.055, 0.065), 0.006, 0.006, segs=6)
                parts.extend([(foot, 78, 0, bn), (sole, 76, 0, bn), (cuff, 0, 5, [bn, shin_bn]), (lace1, 0, 5, bn), (lace2, 0, 5, bn)])
        return parts

    sandals = join_parts("outfit_shoes_sandals", shoe_pair(closed=False), arm)
    boots = join_parts("outfit_shoes_closed", shoe_pair(closed=True), arm)
    return sandals, boots


def build_armature():
    arm_data = bpy.data.armatures.new("KidArmature")
    arm = bpy.data.objects.new("KidArmature", arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, align_fwd=True):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if align_fwd:
            b.align_roll(Vector((0, -1, 0)))
        if parent:
            b.parent = eb[parent]
        return b

    add_bone("root", (0, 0, 0), (0, 0, 0.12))
    add_bone("pelvis", (0, 0, 0.55), (0, 0, 0.65), "root")
    add_bone("spine", (0, 0, 0.65), (0, 0, 0.82), "pelvis")
    add_bone("chest", (0, 0, 0.82), (0, 0, 1.00), "spine")
    add_bone("neck", (0, 0, 1.00), (0, 0, 1.06), "chest")
    add_bone("head", (0, 0, 1.06), (0, 0, 1.34), "neck")
    add_bone("hat", (0, 0.01, 1.24), (0, 0.01, 1.43), "head")

    add_bone("scarf_front", (0.04, -0.10, 0.99), (0.04, -0.11, 0.80), "chest")
    add_bone("scarf_back", (-0.03, 0.10, 0.99), (-0.03, 0.12, 0.80), "chest")

    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(f"shoulder.{side}", (0.04 * s, 0, 0.95), (0.15 * s, 0, 0.945), "chest", align_fwd=False)
        add_bone(f"upperArm.{side}", (0.155 * s, 0, 0.945), (0.180 * s, 0, 0.755), f"shoulder.{side}")
        add_bone(f"foreArm.{side}", (0.180 * s, 0, 0.755), (0.190 * s, -0.01, 0.575), f"upperArm.{side}")
        add_bone(f"hand.{side}", (0.190 * s, -0.01, 0.575), (0.190 * s, -0.01, 0.51), f"foreArm.{side}")

        add_bone(f"thigh.{side}", (0.075 * s, 0, 0.59), (0.075 * s, 0, 0.34), "pelvis")
        add_bone(f"shin.{side}", (0.075 * s, 0, 0.34), (0.075 * s, 0, 0.06), f"thigh.{side}")
        add_bone(f"foot.{side}", (0.075 * s, 0, 0.06), (0.075 * s, -0.10, 0.02), f"shin.{side}", align_fwd=False)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def dist_to_seg(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-8:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * t)).length


def add_actions(arm):
    arm.animation_data_create()
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"

    def clear_pose():
        for pb in arm.pose.bones:
            pb.location = (0, 0, 0)
            pb.rotation_euler = (0, 0, 0)
            pb.scale = (1, 1, 1)

    def kf_all(frame):
        for pb in arm.pose.bones:
            pb.keyframe_insert("location", frame=frame)
            pb.keyframe_insert("rotation_euler", frame=frame)

    def make_clip(name, frame_end, key_fn):
        act = bpy.data.actions.new(name)
        arm.animation_data.action = act
        clear_pose()
        for f in range(1, frame_end + 1):
            t = (f - 1) / max(1, frame_end - 1)
            clear_pose()
            key_fn(arm.pose.bones, t)
            kf_all(f)
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 1, act)
        return act

    def smoothstep(a, b, x):
        if x <= a:
            return 0.0
        if x >= b:
            return 1.0
        u = (x - a) / (b - a)
        return u * u * (3.0 - 2.0 * u)

    def bump(a, b, x, edge=0.22):
        s0 = smoothstep(a, a + (b - a) * edge, x)
        s1 = 1.0 - smoothstep(b - (b - a) * edge, b, x)
        return s0 * s1

    # 1. idle：舒缓自然呼吸、腰胯微晃、肩颈随动与手腕放松
    def anim_idle(pb, t):
        ang = t * math.pi * 2.0
        b = math.sin(ang)
        b_lag = math.sin(ang - 0.65)
        sw = math.sin(ang * 0.5)
        pb["pelvis"].location = (0.012 * sw, 0, 0.008 * b)
        pb["pelvis"].rotation_euler = (0.01 * b, 0.03 * sw, 0.025 * sw)
        pb["spine"].rotation_euler = (0.022 * b, -0.02 * sw, -0.018 * sw)
        pb["chest"].rotation_euler = (0.028 * b_lag, 0.03 * sw, 0)
        pb["neck"].rotation_euler = (-0.015 * b_lag, 0.06 * sw, 0)
        pb["head"].rotation_euler = (-0.020 * b_lag, 0.10 * sw, 0.025 * math.sin(ang - 0.4))
        pb["upperArm.L"].rotation_euler = (0.045 * b, 0, 0.085 + 0.02 * sw)
        pb["upperArm.R"].rotation_euler = (-0.045 * b, 0, -0.085 + 0.02 * sw)
        pb["foreArm.L"].rotation_euler = (0.18 + 0.045 * b_lag, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.18 - 0.045 * b_lag, 0, 0)
        pb["hand.L"].rotation_euler = (0.06 * math.sin(ang - 1.1), 0, -0.04)
        pb["hand.R"].rotation_euler = (-0.06 * math.sin(ang - 1.1), 0, 0.04)

    # 2. run：自然流畅的跑动节奏——跨步带骨盆倾斜、脊柱反向扭转、手肘手腕与草帽/围巾滞后摆动
    def anim_run(pb, t):
        ang = t * math.pi * 2.0
        s = math.sin(ang)
        c = math.cos(ang)
        s_arm = math.sin(ang - 0.35)
        s_hat = math.sin(ang * 2.0 - 0.85)
        bounce = abs(c) * 0.050 - 0.018
        pb["pelvis"].location = (0.012 * s, 0, bounce)
        pb["pelvis"].rotation_euler = (0.11, s * 0.09, -0.055 * s)
        pb["spine"].rotation_euler = (0.13, -s * 0.08, 0.040 * s)
        pb["chest"].rotation_euler = (0.09 + 0.02 * c, -s * 0.12, 0.02 * s)
        pb["neck"].rotation_euler = (-0.06, 0.03 * s, 0)
        pb["head"].rotation_euler = (-0.11 + 0.03 * s_hat, 0.04 * s, 0)
        pb["hat"].rotation_euler = (0.06 * s_hat - 0.03, 0, 0.02 * c)
        pb["scarf_front"].rotation_euler = (0.30 + 0.18 * abs(s_arm), 0.06 * s, 0)
        pb["scarf_back"].rotation_euler = (-0.42 - 0.20 * abs(s_hat), -0.06 * s, 0)

        # 大腿向前为 +X，膝盖向后弯为 -X，脚掌蹬地与着地有柔和俯仰过渡
        pb["thigh.L"].rotation_euler = (0.76 * s, 0, 0)
        pb["thigh.R"].rotation_euler = (-0.76 * s, 0, 0)
        pb["shin.L"].rotation_euler = (-max(0.0, -c) * 1.12 - 0.14 - 0.08 * max(0.0, s), 0, 0)
        pb["shin.R"].rotation_euler = (-max(0.0, c) * 1.12 - 0.14 - 0.08 * max(0.0, -s), 0, 0)
        pb["foot.L"].rotation_euler = (0.28 * c - 0.10, 0, 0)
        pb["foot.R"].rotation_euler = (-0.28 * c - 0.10, 0, 0)

        # 手臂反相摆动，小臂与手腕带明显惯性滞后（+Z 左臂外展 / -Z 右臂外展避免穿模）
        pb["upperArm.L"].rotation_euler = (-0.80 * s, 0, 0.10)
        pb["upperArm.R"].rotation_euler = (0.80 * s, 0, -0.10)
        pb["foreArm.L"].rotation_euler = (1.02 - 0.30 * s_arm, 0, 0)
        pb["foreArm.R"].rotation_euler = (1.02 + 0.30 * s_arm, 0, 0)
        pb["hand.L"].rotation_euler = (-0.14 * math.sin(ang - 0.85), 0, 0)
        pb["hand.R"].rotation_euler = (0.14 * math.sin(ang - 0.85), 0, 0)

    # 3. air：起跳腾空与上升阶段——胸腔舒展、手腕滞后微垂、轻盈收膝
    def anim_air(pb, t):
        ang = t * math.pi * 2.0
        w = math.sin(ang) * 0.06
        w_lag = math.sin(ang - 0.8) * 0.07
        pb["pelvis"].location = (0, 0, 0)
        pb["pelvis"].rotation_euler = (0.04, 0.05, 0)
        pb["spine"].rotation_euler = (0.03, -0.04, 0)
        pb["chest"].rotation_euler = (-0.04, -0.04, 0)
        pb["head"].rotation_euler = (-0.08, 0, 0)
        pb["hat"].rotation_euler = (-0.06 + w_lag * 0.5, 0, 0)
        pb["scarf_front"].rotation_euler = (0.34 + w_lag, 0, 0)
        pb["scarf_back"].rotation_euler = (-0.42 - w_lag, 0, 0)

        pb["thigh.L"].rotation_euler = (0.60 + w, 0, 0)
        pb["shin.L"].rotation_euler = (-0.92 - w * 0.5, 0, 0)
        pb["foot.L"].rotation_euler = (-0.20, 0, 0)
        pb["thigh.R"].rotation_euler = (-0.26 - w, 0, 0)
        pb["shin.R"].rotation_euler = (-0.52 + w * 0.4, 0, 0)
        pb["foot.R"].rotation_euler = (-0.26, 0, 0)

        pb["upperArm.L"].rotation_euler = (0.72 + w, 0, 0.48)
        pb["upperArm.R"].rotation_euler = (0.58 - w, 0, -0.48)
        pb["foreArm.L"].rotation_euler = (0.56 + w_lag, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.56 - w_lag, 0, 0)
        pb["hand.L"].rotation_euler = (-0.14 + w_lag, 0, 0)
        pb["hand.R"].rotation_euler = (-0.14 - w_lag, 0, 0)

    # 4. fall：下落准备落地阶段——双腿顺势下伸迎地、双臂张开平衡、草帽与围巾随气流上扬
    def anim_fall(pb, t):
        ang = t * math.pi * 2.0
        w = math.sin(ang) * 0.05
        pb["pelvis"].location = (0, 0, 0)
        pb["pelvis"].rotation_euler = (0.08, 0, 0)
        pb["spine"].rotation_euler = (0.08, 0, 0)
        pb["chest"].rotation_euler = (0.04, 0, 0)
        pb["head"].rotation_euler = (-0.10, 0, 0)
        pb["hat"].rotation_euler = (-0.14 + w * 0.5, 0, 0)
        pb["scarf_front"].rotation_euler = (0.52 + w, 0, 0)
        pb["scarf_back"].rotation_euler = (-0.62 - w, 0, 0)

        pb["thigh.L"].rotation_euler = (0.28 + w, 0, 0)
        pb["shin.L"].rotation_euler = (-0.42, 0, 0)
        pb["foot.L"].rotation_euler = (-0.24, 0, 0)
        pb["thigh.R"].rotation_euler = (-0.06 - w, 0, 0)
        pb["shin.R"].rotation_euler = (-0.28, 0, 0)
        pb["foot.R"].rotation_euler = (-0.20, 0, 0)

        pb["upperArm.L"].rotation_euler = (0.28 + w, 0, 0.58)
        pb["upperArm.R"].rotation_euler = (0.24 - w, 0, -0.58)
        pb["foreArm.L"].rotation_euler = (0.36, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.36, 0, 0)
        pb["hand.L"].rotation_euler = (0.10, 0, 0)
        pb["hand.R"].rotation_euler = (0.10, 0, 0)

    # 5. bored：待机片刻后的生动动作——重心柔移、肩颈先导顾盼、举手遮额远眺与轻点踢步
    def anim_bored(pb, t):
        shade = bump(0.05, 0.72, t, 0.22)
        look_l = bump(0.04, 0.44, t, 0.26)
        look_r = bump(0.42, 0.84, t, 0.26)
        tap_k = bump(0.48, 0.94, t, 0.24)
        tap = math.sin((t - 0.48) * 14.0) * 0.5 + 0.5

        pb["pelvis"].location = (0.022 * (look_l - look_r), 0, -0.012 * shade + 0.012 * tap_k * tap)
        pb["pelvis"].rotation_euler = (0, 0.15 * (look_l - look_r), 0.04 * (look_l - look_r))
        pb["spine"].rotation_euler = (0.04 * shade, 0.13 * (look_l - look_r), -0.02 * (look_l - look_r))
        pb["chest"].rotation_euler = (-0.04 * shade, 0.15 * (look_l - look_r), 0)
        pb["neck"].rotation_euler = (-0.03 * shade, 0.18 * look_l - 0.20 * look_r, 0)
        pb["head"].rotation_euler = (-0.08 * shade, 0.36 * look_l - 0.38 * look_r, 0.06 * look_r)
        pb["hat"].rotation_euler = (-0.05 * shade, 0, 0.04 * shade)

        pb["upperArm.R"].rotation_euler = (1.48 * shade - 0.04 * tap_k, 0, -0.10 - 0.22 * shade)
        pb["foreArm.R"].rotation_euler = (0.18 + 1.44 * shade + 0.10 * tap_k, 0, 0)
        pb["hand.R"].rotation_euler = (-0.18 * shade, 0, 0)
        pb["upperArm.L"].rotation_euler = (-0.16 * shade + 0.20 * tap_k * tap, 0, 0.12 + 0.24 * shade)
        pb["foreArm.L"].rotation_euler = (0.24 + 0.62 * shade, 0, 0)
        pb["hand.L"].rotation_euler = (0.12 * shade, 0, 0)

        pb["thigh.R"].rotation_euler = (0.32 * tap_k * tap, 0, 0)
        pb["shin.R"].rotation_euler = (-0.44 * tap_k * tap, 0, 0)
        pb["foot.R"].rotation_euler = (-0.22 * tap_k * tap, 0, 0)
        pb["thigh.L"].rotation_euler = (0.04 * shade, 0, 0)
        pb["shin.L"].rotation_euler = (-0.08 * shade, 0, 0)

    # 6. stretch：闲暇高举双手伸大懒腰 + 抬头望天 + 放松抖肩手腕
    def anim_stretch(pb, t):
        prep = bump(0.0, 0.18, t, 0.4)
        reach = bump(0.10, 0.80, t, 0.22)
        shake = bump(0.74, 0.98, t, 0.28)
        wag = math.sin(t * 22.0)

        pb["pelvis"].location = (0, 0, -0.025 * prep + 0.024 * reach)
        pb["spine"].rotation_euler = (0.12 * prep - 0.10 * reach, 0, 0)
        pb["chest"].rotation_euler = (0.10 * prep - 0.14 * reach, 0.08 * shake * wag, 0)
        pb["neck"].rotation_euler = (0.04 * prep - 0.12 * reach, 0.06 * shake * wag, 0)
        pb["head"].rotation_euler = (0.08 * prep - 0.24 * reach, 0.10 * shake * wag, 0)
        pb["hat"].rotation_euler = (-0.10 * reach, 0, 0)

        pb["thigh.L"].rotation_euler = (0.18 * prep, 0, 0)
        pb["shin.L"].rotation_euler = (-0.34 * prep, 0, 0)
        pb["thigh.R"].rotation_euler = (0.18 * prep, 0, 0)
        pb["shin.R"].rotation_euler = (-0.34 * prep, 0, 0)

        pb["upperArm.L"].rotation_euler = (-0.25 * prep + 2.32 * reach + 0.12 * shake * wag, 0, 0.10 - 0.56 * reach + 0.10 * shake)
        pb["upperArm.R"].rotation_euler = (-0.25 * prep + 2.32 * reach - 0.12 * shake * wag, 0, -0.10 + 0.56 * reach - 0.10 * shake)
        pb["foreArm.L"].rotation_euler = (0.45 * prep + 0.14 * reach + 0.35 * shake, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.45 * prep + 0.14 * reach + 0.35 * shake, 0, 0)
        pb["hand.L"].rotation_euler = (0.18 * reach - 0.22 * shake * wag, 0, 0)
        pb["hand.R"].rotation_euler = (0.18 * reach + 0.22 * shake * wag, 0, 0)

    bpy.context.scene.render.fps = 24
    make_clip("idle", 96, anim_idle)
    make_clip("run", 19, anim_run)
    make_clip("air", 24, anim_air)
    make_clip("fall", 24, anim_fall)
    make_clip("bored", 108, anim_bored)
    make_clip("stretch", 108, anim_stretch)
    arm.animation_data.action = None
    clear_pose()


def main():
    clear_scene()
    arm = build_armature()

    build_base_body()
    build_straw_hat_mesh()
    build_beanie_mesh()
    build_shirts()
    build_bottoms()
    build_scarf()
    build_footwear()

    add_actions(arm)

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=False,
        export_normals=True,
        export_attributes=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_frame_step=1,
    )

    msg = f"OK blend={BLEND_PATH.stat().st_size} glb={GLB_PATH.stat().st_size} objs={[o.name for o in bpy.data.objects]}"
    LOG_PATH.write_text(msg, encoding="utf-8")


if __name__ == "__main__":
    main()
