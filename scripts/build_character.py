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


def make_uv_sphere(name, center, scale, segs=24, rings=16, subsurf=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=center)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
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


def join_with_colorinfo(name, parts_with_info):
    """分别写入每个子部件的 _colorinfo 后，合并为单一拓扑网格。"""
    objs = []
    for obj, row, mode in parts_with_info:
        set_colorinfo(obj, row, mode)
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

    return join_with_colorinfo("outfit_hat_straw", [(hat, 75, 0), (band, 0, 4)])


def build_beanie_mesh():
    rings = [
        (1.235, 0.174, 0.178, 0.008),
        (1.285, 0.176, 0.180, 0.008),
        (1.345, 0.158, 0.162, 0.008),
        (1.390, 0.105, 0.108, 0.008),
        (1.412, 0.038, 0.038, 0.008),
    ]
    dome = make_loft_obj("beanie_dome", rings, segs=24, cap_top=True, cap_bottom=False, subsurf=1)
    cuff = make_loft_obj(
        "beanie_cuff",
        [(1.215, 0.184, 0.188, 0.008), (1.258, 0.182, 0.186, 0.008)],
        segs=24, cap_top=True, cap_bottom=True, subsurf=1,
    )
    pom = make_uv_sphere("beanie_pom", (0.0, 0.015, 1.43), (0.045, 0.045, 0.042), segs=14, rings=10)
    return join_with_colorinfo("outfit_hat_beanie", [(dome, 0, 4), (cuff, 0, 5), (pom, 0, 5)])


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
    parts.append((cap, 77, 0))

    # 5 缕顺滑微弯的刘海，自然搭在额头
    bang_specs = [
        (-0.088, -0.118, 1.255, 0.25, 0.42, 0.036, 0.095),
        (-0.044, -0.142, 1.262, 0.22, 0.18, 0.040, 0.105),
        (0.002, -0.148, 1.264, 0.24, -0.05, 0.042, 0.108),
        (0.048, -0.140, 1.260, 0.22, -0.22, 0.038, 0.100),
        (0.092, -0.115, 1.252, 0.24, -0.42, 0.035, 0.092),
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
        # 让尖端向下（z=0 是尖端，移动到头部下方位置）
        b.location.z -= h * 0.72
        bpy.context.view_layer.objects.active = b
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        parts.append((b, 77, 0))

    return parts


def build_base_body():
    """构建人物裸体基准部件（头、面颊、眼睛、耳朵、颈、细长手脚），支持四季共享或局部显隐。"""
    # 头部 + 脸部（略长微收下巴的柔和少年轮廓）
    head_rings = [
        (1.032, 0.055, 0.052, 0.0),
        (1.060, 0.118, 0.112, -0.008),
        (1.115, 0.154, 0.150, -0.008),
        (1.185, 0.160, 0.156, -0.004),
        (1.265, 0.148, 0.146, 0.002),
        (1.330, 0.096, 0.095, 0.005),
        (1.356, 0.025, 0.025, 0.006),
    ]
    head = make_loft_obj("body_head", head_rings, segs=24, cap_top=True, cap_bottom=True, subsurf=1)
    neck = make_tube_limb("body_neck", (0, 0, 0.985), (0, 0, 1.065), 0.050, 0.044, segs=14)
    ear_l = make_uv_sphere("ear_l", (0.156, 0.004, 1.158), (0.024, 0.020, 0.036), segs=12, rings=8)
    ear_r = make_uv_sphere("ear_r", (-0.156, 0.004, 1.158), (0.024, 0.020, 0.036), segs=12, rings=8)
    nose = make_uv_sphere("nose", (0.0, -0.154, 1.148), (0.014, 0.016, 0.013), segs=10, rings=8)

    eye_l = make_uv_sphere("eye_l", (0.054, -0.144, 1.168), (0.016, 0.011, 0.022), segs=12, rings=8)
    eye_r = make_uv_sphere("eye_r", (-0.054, -0.144, 1.168), (0.016, 0.011, 0.022), segs=12, rings=8)
    brow_l = make_tube_limb("brow_l", (0.036, -0.144, 1.206), (0.072, -0.138, 1.203), 0.006, 0.005, segs=8)
    brow_r = make_tube_limb("brow_r", (-0.036, -0.144, 1.206), (-0.072, -0.138, 1.203), 0.006, 0.005, segs=8)
    cheek_l = make_uv_sphere("cheek_l", (0.092, -0.128, 1.125), (0.024, 0.010, 0.014), segs=10, rings=8)
    cheek_r = make_uv_sphere("cheek_r", (-0.092, -0.128, 1.125), (0.024, 0.010, 0.014), segs=10, rings=8)

    # 双手（始终露出）
    hand_l = make_uv_sphere("hand_l", (0.190, -0.012, 0.545), (0.036, 0.034, 0.046), segs=14, rings=10)
    hand_r = make_uv_sphere("hand_r", (-0.190, -0.012, 0.545), (0.036, 0.034, 0.046), segs=14, rings=10)
    thumb_l = make_uv_sphere("thumb_l", (0.164, -0.030, 0.560), (0.015, 0.018, 0.022), segs=8, rings=6)
    thumb_r = make_uv_sphere("thumb_r", (-0.164, -0.030, 0.560), (0.015, 0.018, 0.022), segs=8, rings=6)

    head_parts = [
        (head, 0, 1), (neck, 0, 1), (ear_l, 0, 1), (ear_r, 0, 1), (nose, 0, 1),
        (eye_l, 76, 0), (eye_r, 76, 0), (brow_l, 77, 0), (brow_r, 77, 0),
        (cheek_l, 0, 6), (cheek_r, 0, 6),
        (hand_l, 0, 1), (hand_r, 0, 1), (thumb_l, 0, 1), (thumb_r, 0, 1),
        *build_hair_parts(),
    ]
    mesh_head = join_with_colorinfo("char_head_hands", head_parts)

    # 短袖款露出的双臂与双腿（春夏展示）
    arm_l_u = make_tube_limb("bare_arm_lu", (0.172, 0.0, 0.875), (0.180, 0.0, 0.755), 0.042, 0.039, segs=12)
    arm_l_f = make_tube_limb("bare_arm_lf", (0.180, 0.0, 0.755), (0.190, -0.01, 0.575), 0.038, 0.032, segs=12)
    arm_r_u = make_tube_limb("bare_arm_ru", (-0.172, 0.0, 0.875), (-0.180, 0.0, 0.755), 0.042, 0.039, segs=12)
    arm_r_f = make_tube_limb("bare_arm_rf", (-0.180, 0.0, 0.755), (-0.190, -0.01, 0.575), 0.038, 0.032, segs=12)
    leg_l_u = make_tube_limb("bare_leg_lu", (0.075, 0.0, 0.50), (0.075, 0.0, 0.34), 0.056, 0.049, segs=14, mid_bulge=1.04)
    leg_l_s = make_tube_limb("bare_leg_ls", (0.075, 0.0, 0.34), (0.075, 0.0, 0.055), 0.048, 0.038, segs=14, mid_bulge=1.08)
    leg_r_u = make_tube_limb("bare_leg_ru", (-0.075, 0.0, 0.50), (-0.075, 0.0, 0.34), 0.056, 0.049, segs=14, mid_bulge=1.04)
    leg_r_s = make_tube_limb("bare_leg_rs", (-0.075, 0.0, 0.34), (-0.075, 0.0, 0.055), 0.048, 0.038, segs=14, mid_bulge=1.08)

    mesh_limbs = join_with_colorinfo(
        "char_bare_limbs",
        [(arm_l_u, 0, 1), (arm_l_f, 0, 1), (arm_r_u, 0, 1), (arm_r_f, 0, 1),
         (leg_l_u, 0, 1), (leg_l_s, 0, 1), (leg_r_u, 0, 1), (leg_r_s, 0, 1)],
    )
    return mesh_head, mesh_limbs


def build_shirts():
    # 短袖 T 恤（春夏）：自然肩线 + 微蓬下摆 + 领口
    torso_rings = [
        (0.605, 0.165, 0.132, 0.0),
        (0.675, 0.152, 0.122, 0.0),
        (0.790, 0.156, 0.125, 0.0),
        (0.910, 0.154, 0.122, 0.0),
        (0.975, 0.115, 0.095, 0.0),
        (1.005, 0.068, 0.064, 0.0),
    ]
    torso = make_loft_obj("shirt_short_torso", torso_rings, segs=24, cap_top=True, cap_bottom=True, subsurf=1)
    sl_l = make_tube_limb("shirt_sl_l", (0.125, 0.0, 0.935), (0.185, 0.0, 0.840), 0.058, 0.062, segs=16)
    sl_r = make_tube_limb("shirt_sl_r", (-0.125, 0.0, 0.935), (-0.185, 0.0, 0.840), 0.058, 0.062, segs=16)
    collar = make_loft_obj(
        "shirt_collar",
        [(0.988, 0.072, 0.068, 0.0), (1.012, 0.062, 0.058, 0.0)],
        segs=20, cap_top=False, cap_bottom=False, subsurf=1,
    )
    mod = collar.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.010
    bpy.context.view_layer.objects.active = collar
    bpy.ops.object.modifier_apply(modifier=mod.name)
    short_shirt = join_with_colorinfo("outfit_top_short", [(torso, 0, 3), (sl_l, 0, 3), (sl_r, 0, 3), (collar, 0, 5)])

    # 长袖套头衫 / 冬日外套（秋冬）
    long_rings = [
        (0.585, 0.178, 0.145, 0.0),
        (0.675, 0.168, 0.136, 0.0),
        (0.800, 0.170, 0.138, 0.0),
        (0.920, 0.166, 0.134, 0.0),
        (0.980, 0.120, 0.100, 0.0),
        (1.010, 0.072, 0.068, 0.0),
    ]
    l_torso = make_loft_obj("shirt_long_torso", long_rings, segs=24, cap_top=True, cap_bottom=True, subsurf=1)
    arm_l = make_tube_limb("shirt_long_al", (0.150, 0.0, 0.945), (0.188, -0.01, 0.575), 0.060, 0.048, segs=14, mid_bulge=1.05)
    arm_r = make_tube_limb("shirt_long_ar", (-0.150, 0.0, 0.945), (-0.188, -0.01, 0.575), 0.060, 0.048, segs=14, mid_bulge=1.05)
    l_collar = make_loft_obj(
        "shirt_long_collar",
        [(0.992, 0.076, 0.072, 0.0), (1.018, 0.066, 0.062, 0.0)],
        segs=20, cap_top=False, cap_bottom=False, subsurf=1,
    )
    mod_lc = l_collar.modifiers.new("Solidify", "SOLIDIFY")
    mod_lc.thickness = 0.012
    bpy.context.view_layer.objects.active = l_collar
    bpy.ops.object.modifier_apply(modifier=mod_lc.name)
    long_shirt = join_with_colorinfo("outfit_top_long", [(l_torso, 0, 3), (arm_l, 0, 3), (arm_r, 0, 3), (l_collar, 0, 5)])

    return short_shirt, long_shirt


def build_bottoms():
    # 短裤（春夏）
    waist = make_loft_obj(
        "shorts_waist",
        [(0.535, 0.156, 0.128, 0.0), (0.595, 0.152, 0.124, 0.0), (0.635, 0.146, 0.118, 0.0)],
        segs=22, cap_top=True, cap_bottom=True, subsurf=1,
    )
    leg_l = make_tube_limb("shorts_l", (0.075, 0.0, 0.585), (0.075, 0.0, 0.425), 0.076, 0.084, segs=16)
    leg_r = make_tube_limb("shorts_r", (-0.075, 0.0, 0.585), (-0.075, 0.0, 0.425), 0.076, 0.084, segs=16)
    shorts = join_with_colorinfo("outfit_bottom_shorts", [(waist, 0, 2), (leg_l, 0, 2), (leg_r, 0, 2)])

    # 长裤（秋冬）
    p_waist = make_loft_obj(
        "pants_waist",
        [(0.530, 0.160, 0.132, 0.0), (0.600, 0.155, 0.126, 0.0), (0.635, 0.148, 0.120, 0.0)],
        segs=22, cap_top=True, cap_bottom=True, subsurf=1,
    )
    p_l = make_tube_limb("pants_l", (0.075, 0.0, 0.585), (0.075, 0.0, 0.085), 0.078, 0.060, segs=16, mid_bulge=1.02)
    p_r = make_tube_limb("pants_r", (-0.075, 0.0, 0.585), (-0.075, 0.0, 0.085), 0.078, 0.060, segs=16, mid_bulge=1.02)
    pants = join_with_colorinfo("outfit_bottom_pants", [(p_waist, 0, 2), (p_l, 0, 2), (p_r, 0, 2)])

    return shorts, pants


def build_scarf():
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
    return join_with_colorinfo("outfit_scarf", [(ring, 0, 4), (tail_f, 0, 4), (tail_b, 0, 4)])


def build_footwear():
    def shoe_pair(closed=False):
        parts = []
        for sign, tag in [(1, "l"), (-1, "r")]:
            x = sign * 0.075
            foot = make_uv_sphere(f"shoe_foot_{tag}", (x, -0.025, 0.034), (0.041, 0.078, 0.028), segs=14, rings=10)
            sole = make_uv_sphere(f"shoe_sole_{tag}", (x, -0.026, 0.014), (0.044, 0.084, 0.014), segs=14, rings=8)
            if not closed:
                strap = make_tube_limb(f"strap_{tag}", (x - 0.038, -0.030, 0.025), (x + 0.038, -0.030, 0.025), 0.012, 0.012, segs=8)
                strap.location.z += 0.028
                bpy.context.view_layer.objects.active = strap
                bpy.ops.object.transform_apply(location=True)
                parts.extend([(foot, 0, 1), (sole, 78, 0), (strap, 78, 0)])
            else:
                cuff = make_loft_obj(
                    f"shoe_cuff_{tag}",
                    [(0.055, 0.054, 0.062, -0.006), (0.105, 0.056, 0.060, -0.004)],
                    segs=14, cap_top=True, cap_bottom=True, subsurf=1,
                )
                cuff.location.x = x
                bpy.context.view_layer.objects.active = cuff
                bpy.ops.object.transform_apply(location=True)
                parts.extend([(foot, 78, 0), (sole, 76, 0), (cuff, 0, 5)])
        return parts

    sandals = join_with_colorinfo("outfit_shoes_sandals", shoe_pair(closed=False))
    boots = join_with_colorinfo("outfit_shoes_closed", shoe_pair(closed=True))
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


def bind_smooth_weights(mesh_obj, arm_obj, rigid_bone=None):
    """基于骨骼线段空间距离生成干净柔和的蒙皮权重，彻底避免自动权重异常。"""
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    for bone in arm_obj.data.bones:
        if bone.name not in mesh_obj.vertex_groups:
            mesh_obj.vertex_groups.new(name=bone.name)

    if rigid_bone:
        vg = mesh_obj.vertex_groups[rigid_bone]
        vg.add(list(range(len(mesh_obj.data.vertices))), 1.0, "REPLACE")
        return

    bones_seg = [(b.name, b.head_local.copy(), b.tail_local.copy()) for b in arm_obj.data.bones if b.name != "root"]

    for vi, v in enumerate(mesh_obj.data.vertices):
        p = v.co
        # 头部与脸部全部刚性绑定到 head（z >= 1.045）
        if p.z >= 1.045:
            mesh_obj.vertex_groups["head"].add([vi], 1.0, "REPLACE")
            continue

        # 如果是围巾尾端（靠近胸部前后），允许轻微摆动
        if mesh_obj.name == "outfit_scarf":
            if p.z < 0.96 and p.y < -0.04:
                mesh_obj.vertex_groups["scarf_front"].add([vi], 1.0, "REPLACE")
            elif p.z < 0.96 and p.y > 0.04:
                mesh_obj.vertex_groups["scarf_back"].add([vi], 1.0, "REPLACE")
            else:
                mesh_obj.vertex_groups["chest"].add([vi], 1.0, "REPLACE")
            continue

        scored = []
        for bname, h, t in bones_seg:
            if bname in ("hat", "scarf_front", "scarf_back"):
                continue
            # 防止左右肢体之间互相误吸权重
            if bname.endswith(".L") and p.x < 0.02:
                continue
            if bname.endswith(".R") and p.x > -0.02:
                continue
            if bname.startswith(("thigh", "shin", "foot")) and p.z > 0.65:
                continue
            if bname.startswith(("upperArm", "foreArm", "hand")) and abs(p.x) < 0.11:
                continue
            d = dist_to_seg(p, h, t)
            scored.append((d, bname))

        scored.sort(key=lambda x: x[0])
        top = scored[:3]
        if not top:
            mesh_obj.vertex_groups["pelvis"].add([vi], 1.0, "REPLACE")
            continue

        dmin = top[0][0]
        weights = []
        for d, bname in top:
            # 高斯平滑衰减，让关节柔和过渡但不会过度虚软
            w = math.exp(-((d - dmin) / 0.045) ** 2)
            weights.append((bname, w))
        tot = sum(w for _, w in weights) or 1.0
        for bname, w in weights:
            nw = w / tot
            if nw > 0.02:
                mesh_obj.vertex_groups[bname].add([vi], nw, "REPLACE")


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

    # 1. idle：舒缓呼吸、轻微手臂与头部自然律动
    def anim_idle(pb, t):
        ang = t * math.pi * 2.0
        b = math.sin(ang)
        pb["pelvis"].location = (0, 0, 0.008 * b)
        pb["spine"].rotation_euler = (0.02 * b, 0, 0)
        pb["chest"].rotation_euler = (0.025 * b, 0, 0)
        pb["head"].rotation_euler = (-0.02 * b, 0, 0.03 * math.sin(ang * 0.5))
        pb["upperArm.L"].rotation_euler = (0.03 * b, 0, -0.06)
        pb["upperArm.R"].rotation_euler = (-0.03 * b, 0, 0.06)
        pb["foreArm.L"].rotation_euler = (0.14 + 0.03 * b, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.14 - 0.03 * b, 0, 0)

    # 2. run：18 帧循环奔跑，贴合 Summer Afternoon 的轻快跑步感（+X 向前摆，-X 向后摆）
    def anim_run(pb, t):
        ang = t * math.pi * 2.0
        s = math.sin(ang)
        c = math.cos(ang)
        bounce = abs(c) * 0.045 - 0.015
        pb["pelvis"].location = (0, 0, bounce)
        pb["pelvis"].rotation_euler = (0.10, s * 0.08, 0)
        pb["spine"].rotation_euler = (0.14, -s * 0.08, 0)
        pb["chest"].rotation_euler = (0.10, -s * 0.10, 0)
        pb["head"].rotation_euler = (-0.14, 0.04 * s, 0)
        pb["hat"].rotation_euler = (0.05 * c, 0, 0)
        pb["scarf_front"].rotation_euler = (0.28 + 0.16 * abs(s), 0, 0)
        pb["scarf_back"].rotation_euler = (-0.38 - 0.18 * abs(c), 0, 0)

        # 大腿向前为 +X，膝盖向后弯为 -X
        pb["thigh.L"].rotation_euler = (0.72 * s, 0, 0)
        pb["thigh.R"].rotation_euler = (-0.72 * s, 0, 0)
        pb["shin.L"].rotation_euler = (-max(0.0, -c) * 1.10 - 0.10, 0, 0)
        pb["shin.R"].rotation_euler = (-max(0.0, c) * 1.10 - 0.10, 0, 0)
        pb["foot.L"].rotation_euler = (0.20 * c, 0, 0)
        pb["foot.R"].rotation_euler = (-0.20 * c, 0, 0)

        # 手臂反相摆动，手肘向前弯为 +X
        pb["upperArm.L"].rotation_euler = (-0.75 * s, 0, -0.07)
        pb["upperArm.R"].rotation_euler = (0.75 * s, 0, 0.07)
        pb["foreArm.L"].rotation_euler = (0.95 - 0.25 * s, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.95 + 0.25 * s, 0, 0)

    # 3. air：跳跃滞空姿势（高抬臂平衡，一腿前收一腿后伸）
    def anim_air(pb, t):
        ang = t * math.pi * 2.0
        w = math.sin(ang) * 0.06
        pb["pelvis"].rotation_euler = (0.08, 0, 0)
        pb["spine"].rotation_euler = (0.08, 0, 0)
        pb["head"].rotation_euler = (-0.10, 0, 0)
        pb["hat"].rotation_euler = (-0.08 + w * 0.5, 0, 0)
        pb["scarf_front"].rotation_euler = (0.45 + w, 0, 0)
        pb["scarf_back"].rotation_euler = (-0.45 - w, 0, 0)

        pb["thigh.L"].rotation_euler = (0.72 + w, 0, 0)
        pb["shin.L"].rotation_euler = (-1.05, 0, 0)
        pb["thigh.R"].rotation_euler = (-0.38 - w, 0, 0)
        pb["shin.R"].rotation_euler = (-0.45, 0, 0)

        pb["upperArm.L"].rotation_euler = (0.45 + w, 0, -0.62)
        pb["upperArm.R"].rotation_euler = (0.35 - w, 0, 0.62)
        pb["foreArm.L"].rotation_euler = (0.45, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.45, 0, 0)

    # 4. bored：待机久了四处张望
    def anim_bored(pb, t):
        ang = t * math.pi * 2.0
        pb["pelvis"].location = (0, 0, 0.006 * math.sin(ang * 2))
        pb["head"].rotation_euler = (0.04 * math.sin(ang * 2), 0.35 * math.sin(ang), 0)
        pb["upperArm.L"].rotation_euler = (0.04 * math.sin(ang), 0, -0.08)
        pb["upperArm.R"].rotation_euler = (-0.04 * math.sin(ang), 0, 0.08)
        pb["foreArm.L"].rotation_euler = (0.18, 0, 0)
        pb["foreArm.R"].rotation_euler = (0.18, 0, 0)

    bpy.context.scene.render.fps = 24
    make_clip("idle", 72, anim_idle)
    make_clip("run", 19, anim_run)
    make_clip("air", 24, anim_air)
    make_clip("bored", 48, anim_bored)
    arm.animation_data.action = None
    clear_pose()


def main():
    clear_scene()
    arm = build_armature()

    head_hands, bare_limbs = build_base_body()
    hat_straw = build_straw_hat_mesh()
    hat_beanie = build_beanie_mesh()
    top_short, top_long = build_shirts()
    bottom_shorts, bottom_pants = build_bottoms()
    scarf = build_scarf()
    shoes_sandals, shoes_closed = build_footwear()

    # 蒙皮绑定
    bind_smooth_weights(head_hands, arm)
    bind_smooth_weights(bare_limbs, arm)
    bind_smooth_weights(hat_straw, arm, rigid_bone="hat")
    bind_smooth_weights(hat_beanie, arm, rigid_bone="hat")
    bind_smooth_weights(top_short, arm)
    bind_smooth_weights(top_long, arm)
    bind_smooth_weights(bottom_shorts, arm)
    bind_smooth_weights(bottom_pants, arm)
    bind_smooth_weights(scarf, arm)
    bind_smooth_weights(shoes_sandals, arm)
    bind_smooth_weights(shoes_closed, arm)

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
