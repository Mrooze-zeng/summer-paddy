"""
Blender 5.x 乡村静态道具建模脚本：
生成田边小屋（hut_body / hut_roof / hut_windows）、稻草人（scarecrow）、
老式自行车（bicycle）、木质电线杆（power_pole）、路边里程桩（road_post），
写入线性顶点色 COLOR_0，保存 assets/props.blend 并导出 public/models/props.glb。
"""
import math
import pathlib
import bpy
import bmesh
from mathutils import Vector, Euler

PROJECT_DIR = pathlib.Path(r"c:\Users\User1\Downloads\summer-paddy\summer-paddy")
BLEND_PATH = PROJECT_DIR / "assets" / "props.blend"
GLB_PATH = PROJECT_DIR / "public" / "models" / "props.glb"
LOG_PATH = pathlib.Path(r"C:\Users\User1\.gemini\antigravity\brain\0b5b3ab7-5f3e-4929-b2a1-e85516b16b14\scratch\props_build.log")

BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
GLB_PATH.parent.mkdir(parents=True, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def s2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(hex_str, mul=1.0):
    h = hex_str.lstrip("#")
    r = s2lin(int(h[0:2], 16) / 255.0) * mul
    g = s2lin(int(h[2:4], 16) / 255.0) * mul
    b = s2lin(int(h[4:6], 16) / 255.0) * mul
    return (r, g, b, 1.0)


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


def make_box(name, size, center=(0, 0, 0), rot=(0, 0, 0), color="#ffffff", bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.rotation_euler = Euler(rot, "XYZ")
    apply_all(obj)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth(obj)
    return set_vcolor(obj, color)


def make_cyl(name, p0, p1, r0, r1, segs=10, color="#ffffff", cap=True):
    v0, v1 = Vector(p0), Vector(p1)
    axis = v1 - v0
    length = axis.length
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=segs, radius=1.0, depth=length,
        end_fill_type="NGON" if cap else "NOTHING",
        location=(v0 + v1) * 0.5,
    )
    obj = bpy.context.active_object
    obj.name = name
    if abs(r0 - r1) > 1e-5:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        for v in bm.verts:
            t = (v.co.z / max(length, 1e-5)) + 0.5
            r = r0 + (r1 - r0) * t
            v.co.x *= r
            v.co.y *= r
        bm.to_mesh(obj.data)
        bm.free()
    else:
        obj.scale = (r0, r0, 1.0)
    obj.rotation_euler = axis.normalized().to_track_quat("Z", "Y").to_euler()
    apply_all(obj)
    smooth(obj)
    return set_vcolor(obj, color)


def make_sphere(name, center, scale, segs=14, rings=10, color="#ffffff"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=center)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    apply_all(obj)
    smooth(obj)
    return set_vcolor(obj, color)


def make_torus(name, center, major_r, minor_r, maj_segs=26, min_segs=8, rot=(0, 0, 0), color="#ffffff"):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r, minor_radius=minor_r,
        major_segments=maj_segs, minor_segments=min_segs,
        location=center,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler(rot, "XYZ")
    apply_all(obj)
    smooth(obj)
    return set_vcolor(obj, color)


def make_loft(name, rings, segs=16, cap_top=True, cap_bottom=True, subsurf=0, color="#ffffff"):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vrings = []
    for z, rx, ry, oy in rings:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            ring.append(bm.verts.new((math.cos(a) * rx, oy + math.sin(a) * ry, z)))
        vrings.append(ring)
    for k in range(len(vrings) - 1):
        r0, r1 = vrings[k], vrings[k + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    if cap_bottom:
        c = bm.verts.new((0.0, rings[0][3], rings[0][0]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, vrings[0][ni], vrings[0][i]))
    if cap_top:
        c = bm.verts.new((0.0, rings[-1][3], rings[-1][0]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, vrings[-1][i], vrings[-1][ni]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    smooth(obj)
    return set_vcolor(obj, color)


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


# =====================================================================
# 1. 田边小屋（门朝 Blender -Y，即 Three.js +Z，旋转 -90° 后朝公路 -X）
# =====================================================================
def build_hut():
    body_parts = []
    # 墙体 + 石基座 + 石阶
    body_parts.append(make_box("hut_plinth", (4.22, 3.42, 0.24), (0, 0, 0.12), color="#928b7e", bevel=0.02))
    body_parts.append(make_box("hut_step", (1.28, 0.45, 0.16), (0, -1.86, 0.08), color="#a39b8c", bevel=0.02))
    body_parts.append(make_box("hut_wall", (3.96, 3.16, 2.25), (0, 0, 1.32), color="#e9dcc0", bevel=0.03))
    # 四角立柱与屋檐木梁
    for sx in (-1.94, 1.94):
        for sy in (-1.54, 1.54):
            body_parts.append(make_box(f"hut_post_{sx}_{sy}", (0.14, 0.14, 2.35), (sx, sy, 1.30), color="#6b4a2f", bevel=0.015))
    for sy in (-1.56, 1.56):
        body_parts.append(make_box(f"hut_beam_y_{sy}", (4.06, 0.12, 0.12), (0, sy, 2.38), color="#6b4a2f", bevel=0.01))
    for sx in (-1.96, 1.96):
        body_parts.append(make_box(f"hut_beam_x_{sx}", (0.12, 3.24, 0.12), (sx, 0, 2.38), color="#6b4a2f", bevel=0.01))

    # 前门 + 门框 + 门把手 + 小雨棚
    body_parts.append(make_box("hut_door_frame", (1.06, 0.10, 1.62), (0, -1.59, 0.96), color="#523421", bevel=0.01))
    body_parts.append(make_box("hut_door", (0.90, 0.06, 1.54), (0, -1.58, 0.94), color="#6b442b", bevel=0.008))
    body_parts.append(make_sphere("hut_knob", (0.34, -1.62, 0.92), (0.035, 0.035, 0.035), 10, 8, color="#d8b25a"))
    # 小木窗框与十字窗棂（门旁与左右山墙）
    def add_win_frame(x, y, z, w, h, rot_z):
        f1 = make_box("wf_top", (w + 0.12, 0.08, 0.07), (0, 0, h * 0.5 + 0.02), color="#5d3d28", bevel=0.008)
        f2 = make_box("wf_bot", (w + 0.16, 0.12, 0.07), (0, 0, -h * 0.5 - 0.02), color="#5d3d28", bevel=0.008)
        f3 = make_box("wf_l", (0.06, 0.08, h), (-w * 0.5 - 0.02, 0, 0), color="#5d3d28", bevel=0.008)
        f4 = make_box("wf_r", (0.06, 0.08, h), (w * 0.5 + 0.02, 0, 0), color="#5d3d28", bevel=0.008)
        m1 = make_box("wf_mh", (w, 0.04, 0.045), (0, -0.01, 0), color="#5d3d28")
        m2 = make_box("wf_mv", (0.045, 0.04, h), (0, -0.01, 0), color="#5d3d28")
        g = join_objects("wf", [f1, f2, f3, f4, m1, m2], at_origin=False)
        g.location = (x, y, z)
        g.rotation_euler = Euler((0, 0, rot_z), "XYZ")
        apply_all(g)
        body_parts.append(g)

    add_win_frame(1.22, -1.60, 1.38, 0.80, 0.62, 0.0)
    add_win_frame(-1.18, -1.60, 1.38, 0.68, 0.62, 0.0)
    add_win_frame(2.00, 0.0, 1.38, 0.90, 0.62, math.pi * 0.5)
    add_win_frame(-2.00, 0.0, 1.38, 0.90, 0.62, -math.pi * 0.5)

    # 门前长木凳、柴火堆、木雨桶与陶罐
    body_parts.append(make_box("hut_bench_top", (1.15, 0.34, 0.07), (1.22, -1.86, 0.44), color="#8f6339", bevel=0.01))
    for lx in (0.76, 1.68):
        body_parts.append(make_box(f"hut_bench_leg_{lx}", (0.08, 0.28, 0.42), (lx, -1.86, 0.21), color="#684527", bevel=0.008))
    for k in range(3):
        body_parts.append(make_cyl(f"hut_log_{k}", (-1.75, -1.85, 0.14 + k * 0.13), (-1.15, -1.85, 0.14 + k * 0.13), 0.07, 0.07, 8, color="#735032"))
    # 小雨棚遮檐与斜撑 + 窗边百叶窗 + 花箱
    body_parts.append(make_box("hut_awning", (1.28, 0.56, 0.07), (0.0, -1.82, 1.94), rot=(0.24, 0, 0), color="#7b4633", bevel=0.01))
    for sx in (-0.54, 0.54):
        body_parts.append(make_cyl(f"hut_awn_br_{sx}", (sx, -1.59, 1.65), (sx, -1.98, 1.88), 0.032, 0.030, 6, color="#5d3d28"))
    for sx in (0.72, 1.72):
        body_parts.append(make_box(f"hut_shutter_{sx}", (0.20, 0.05, 0.62), (sx, -1.60, 1.38), color="#567668", bevel=0.008))
    body_parts.append(make_box("hut_planter", (0.86, 0.20, 0.16), (1.22, -1.68, 0.96), color="#7c5234", bevel=0.012))
    for fx, fc in [(0.96, "#ffe27a"), (1.14, "#f4a7b9"), (1.32, "#fff8e8"), (1.48, "#f4a7b9")]:
        body_parts.append(make_sphere(f"hut_fl_{fx}", (fx, -1.69, 1.07), (0.06, 0.06, 0.05), 8, 6, color=fc))
    # 左侧木水桶 + 台阶旁陶罐
    body_parts.append(make_cyl("hut_barrel", (-2.18, -1.45, 0.0), (-2.18, -1.45, 0.68), 0.24, 0.22, 12, color="#7e5633"))
    for hz in (0.14, 0.54):
        body_parts.append(make_torus(f"hut_hoop_{hz}", (-2.18, -1.45, hz), 0.242, 0.012, 16, 6, color="#3b3835"))
    body_parts.append(make_cyl("hut_jar", (0.68, -1.80, 0.0), (0.68, -1.80, 0.32), 0.11, 0.14, 10, color="#a86246"))

    hut_body = join_objects("hut_body", body_parts)

    # 屋顶（分开导出，保留 withSnow 冬季积雪）
    roof_parts = []
    # 双坡屋顶（沿 X 为屋脊，悬挑屋檐）
    bm = bmesh.new()
    w, d, z0, z1 = 2.38, 2.02, 2.28, 3.88
    p_fl = bm.verts.new((-w, -d, z0))
    p_fr = bm.verts.new((w, -d, z0))
    p_bl = bm.verts.new((-w, d, z0))
    p_br = bm.verts.new((w, d, z0))
    p_rl = bm.verts.new((-w * 0.92, 0.0, z1))
    p_rr = bm.verts.new((w * 0.92, 0.0, z1))
    bm.faces.new((p_fl, p_fr, p_rr, p_rl))
    bm.faces.new((p_br, p_bl, p_rl, p_rr))
    bm.faces.new((p_bl, p_fl, p_rl))
    bm.faces.new((p_fr, p_br, p_rr))
    bm.faces.new((p_fl, p_bl, p_br, p_fr))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    rmesh = bpy.data.meshes.new("hut_roof_main")
    bm.to_mesh(rmesh)
    bm.free()
    roof_main = bpy.data.objects.new("hut_roof_main", rmesh)
    bpy.context.collection.objects.link(roof_main)
    mod = roof_main.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.14
    mod.offset = 1.0
    bpy.context.view_layer.objects.active = roof_main
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_vcolor(roof_main, "#8a4b37")
    roof_parts.append(roof_main)

    # 叠层木瓦楞条（增加斜顶层次细节）
    for sy_sign in (-1, 1):
        for r in range(5):
            u = (r + 0.5) / 5.0
            ry = sy_sign * (d * (1.0 - u) + 0.05)
            rz = z0 + (z1 - z0) * u + 0.13
            roof_parts.append(make_box(f"shingle_{sy_sign}_{r}", (w * 1.92, 0.12, 0.055), (0, ry, rz), rot=(sy_sign * -0.66, 0, 0), color="#7c4230"))

    # 屋脊瓦 + 山墙三角形填实 + 砖石烟囱
    roof_parts.append(make_cyl("hut_ridge", (-2.26, 0, 3.96), (2.26, 0, 3.96), 0.12, 0.12, 10, color="#6d3a2a"))
    # 山墙三角形
    for sx in (-1.94, 1.94):
        gb = make_box(f"gable_{sx}", (0.12, 2.95, 1.35), (sx, 0, 2.95), color="#e0d0b0")
        # 收敛顶部贴合坡度
        for v in gb.data.vertices:
            if v.co.z > 3.1:
                v.co.y *= 0.06
                v.co.z = 3.72
        roof_parts.append(gb)
    # 砖烟囱
    roof_parts.append(make_box("hut_chimney", (0.48, 0.48, 1.18), (-1.22, 0.72, 3.68), color="#9c5a44", bevel=0.02))
    roof_parts.append(make_box("hut_chimney_cap", (0.60, 0.60, 0.11), (-1.22, 0.72, 4.26), color="#7e4736", bevel=0.02))

    hut_roof = join_objects("hut_roof", roof_parts)

    # 窗户玻璃（单独网格，在 Three.js 绑定会夜亮暖光的 WINDOW 材质）
    win_parts = [
        make_box("win_glass_f1", (0.78, 0.04, 0.60), (1.22, -1.59, 1.38), color="#ffffff"),
        make_box("win_glass_f2", (0.66, 0.04, 0.60), (-1.18, -1.59, 1.38), color="#ffffff"),
        make_box("win_glass_r", (0.04, 0.88, 0.60), (1.99, 0.0, 1.38), color="#ffffff"),
        make_box("win_glass_l", (0.04, 0.88, 0.60), (-1.99, 0.0, 1.38), color="#ffffff"),
    ]
    hut_windows = join_objects("hut_windows", win_parts)
    return [hut_body, hut_roof, hut_windows]


# =====================================================================
# 2. 稻草人
# =====================================================================
def build_scarecrow():
    parts = []
    # 十字木桩 + 麻绳绑扎
    parts.append(make_cyl("sc_pole_v", (0, 0, 0.0), (0, 0, 2.22), 0.062, 0.046, 8, color="#735331"))
    parts.append(make_cyl("sc_pole_h", (-0.82, 0, 1.62), (0.82, 0, 1.65), 0.044, 0.042, 8, color="#735331"))
    parts.append(make_torus("sc_lash", (0, 0, 1.63), 0.065, 0.022, 12, 6, (math.pi * 0.3, 0.2, 0), color="#c8ae70"))

    # 鼓囊麻布旧外套 + 双袖 + 腰带
    coat = make_loft(
        "sc_coat",
        [
            (0.95, 0.34, 0.27, 0.0),
            (1.18, 0.25, 0.20, 0.0),
            (1.42, 0.27, 0.22, 0.0),
            (1.66, 0.25, 0.20, 0.0),
            (1.78, 0.14, 0.12, 0.0),
        ],
        segs=16, cap_top=True, cap_bottom=True, subsurf=1, color="#b8563e",
    )
    parts.append(coat)
    parts.append(make_cyl("sc_sleeve_l", (0.20, 0, 1.64), (0.64, 0, 1.62), 0.11, 0.095, 10, color="#b8563e"))
    parts.append(make_cyl("sc_sleeve_r", (-0.20, 0, 1.64), (-0.64, 0, 1.62), 0.11, 0.095, 10, color="#b8563e"))
    parts.append(make_torus("sc_belt", (0, 0, 1.18), 0.24, 0.032, 16, 6, color="#d3b46e"))
    parts.append(make_box("sc_patch_f", (0.14, 0.02, 0.16), (0.09, -0.20, 1.38), rot=(0, 0.15, 0), color="#7e4f38", bevel=0.006))
    parts.append(make_box("sc_patch_b", (0.15, 0.02, 0.14), (-0.08, 0.20, 1.48), rot=(0, -0.1, 0), color="#a67948", bevel=0.006))
    for bz in (1.30, 1.46, 1.62):
        parts.append(make_sphere(f"sc_btn_{bz}", (0, -0.215, bz), (0.018, 0.010, 0.018), 8, 6, color="#473322"))
    # 领口稻草领圈
    for k in range(10):
        a = (k / 10) * math.pi * 2
        parts.append(make_cyl(f"sc_collar_s_{k}", (math.cos(a) * 0.10, math.sin(a) * 0.09, 1.76), (math.cos(a) * 0.16, math.sin(a) * 0.15, 1.85), 0.022, 0.006, 5, color="#e3c879"))
    # 袖口与下摆伸出的稻草簇
    for sx in (-1, 1):
        for k in range(5):
            ang = (k - 2) * 0.18
            parts.append(make_cyl(f"sc_straw_s_{sx}_{k}", (sx * 0.62, 0, 1.62), (sx * 0.80, math.sin(ang) * 0.08, 1.56 + (k % 2) * 0.04), 0.024, 0.005, 5, color="#e3c879"))
    for k in range(8):
        a = (k / 8) * math.pi * 2
        parts.append(make_cyl(f"sc_straw_b_{k}", (math.cos(a) * 0.24, math.sin(a) * 0.20, 0.97), (math.cos(a) * 0.30, math.sin(a) * 0.25, 0.82), 0.028, 0.006, 5, color="#e3c879"))

    # 布袋头 + 纽扣眼 + 缝线鼻子/微笑 + 稻草乱发 + 歪斜破草帽
    parts.append(make_sphere("sc_head", (0, 0, 2.02), (0.21, 0.20, 0.23), 16, 12, color="#e8d6a8"))
    for sx in (-0.07, 0.07):
        parts.append(make_sphere(f"sc_eye_{sx}", (sx, -0.185, 2.04), (0.024, 0.015, 0.024), 8, 6, color="#2d2621"))
    parts.append(make_cyl("sc_nose", (0, -0.195, 1.99), (0, -0.235, 1.98), 0.018, 0.004, 5, color="#c2633e"))
    for k in range(6):
        ang = (k / 6) * math.pi * 2
        parts.append(make_cyl(f"sc_hair_{k}", (math.cos(ang) * 0.16, math.sin(ang) * 0.16, 2.13), (math.cos(ang) * 0.23, math.sin(ang) * 0.23, 2.04), 0.020, 0.005, 5, color="#dfc16e"))
    hat = make_loft(
        "sc_hat",
        [
            (2.14, 0.45, 0.45, 0.0),
            (2.18, 0.34, 0.34, 0.0),
            (2.21, 0.22, 0.22, 0.0),
            (2.35, 0.17, 0.17, 0.0),
            (2.41, 0.04, 0.04, 0.0),
        ],
        segs=20, cap_top=True, cap_bottom=False, subsurf=1, color="#d9b870",
    )
    hat.location = (0, 0, -2.20)
    apply_all(hat)
    hat.rotation_euler = Euler((-0.14, 0.12, 0.0), "XYZ")
    hat.location = (0, 0, 2.20)
    apply_all(hat)
    parts.append(hat)
    parts.append(make_torus("sc_band", (0.01, -0.02, 2.23), 0.21, 0.018, 18, 6, (-0.14, 0.12, 0), color="#9e4334"))

    return join_objects("scarecrow", parts)


# =====================================================================
# 3. 靠在大树下的老式自行车（轮距沿 X: ±0.52，z_blender=0 着地）
# =====================================================================
def build_bicycle():
    parts = []
    frame_c = "#3f7f7a"
    tire_c = "#282320"
    metal_c = "#c4beb0"
    seat_c = "#5a3a26"
    basket_c = "#c99a58"

    # 前后车轮（轮胎 + 轮圈 + 花鼓 + 辐条 + 挡泥板）
    for wx in (-0.52, 0.52):
        parts.append(make_torus(f"bk_tire_{wx}", (wx, 0, 0.34), 0.315, 0.026, 28, 8, (math.pi * 0.5, 0, 0), color=tire_c))
        parts.append(make_torus(f"bk_rim_{wx}", (wx, 0, 0.34), 0.292, 0.012, 24, 6, (math.pi * 0.5, 0, 0), color=metal_c))
        parts.append(make_cyl(f"bk_hub_{wx}", (wx, -0.045, 0.34), (wx, 0.045, 0.34), 0.024, 0.024, 8, color=metal_c))
        for k in range(8):
            a = (k / 8) * math.pi
            parts.append(make_cyl(
                f"bk_sp_{wx}_{k}",
                (wx - math.cos(a) * 0.29, 0, 0.34 - math.sin(a) * 0.29),
                (wx + math.cos(a) * 0.29, 0, 0.34 + math.sin(a) * 0.29),
                0.004, 0.004, 4, color=metal_c, cap=False,
            ))

    # 钻石车架与前叉
    tubes = [
        ((-0.05, 0, 0.34), (-0.18, 0, 0.80), 0.022),  # 立管
        ((-0.15, 0, 0.77), (0.37, 0, 0.78), 0.022),   # 上梁
        ((-0.05, 0, 0.34), (0.37, 0, 0.72), 0.024),   # 下管
        ((-0.05, -0.03, 0.34), (-0.52, -0.035, 0.34), 0.014),  # 后下叉
        ((-0.05, 0.03, 0.34), (-0.52, 0.035, 0.34), 0.014),
        ((-0.17, -0.02, 0.74), (-0.52, -0.035, 0.34), 0.013), # 后上叉
        ((-0.17, 0.02, 0.74), (-0.52, 0.035, 0.34), 0.013),
        ((0.35, 0, 0.88), (0.41, 0, 0.65), 0.023),    # 头管
        ((0.41, -0.035, 0.65), (0.52, -0.035, 0.34), 0.016),  # 前叉
        ((0.41, 0.035, 0.65), (0.52, 0.035, 0.34), 0.016),
    ]
    for idx, (p0, p1, r) in enumerate(tubes):
        parts.append(make_cyl(f"bk_t_{idx}", p0, p1, r, r, 8, color=frame_c))

    # 曲柄脚踏 + 链轮盘 + 前后挡泥板 + 后货架 + 复古车灯
    parts.append(make_cyl("bk_cg", (-0.05, -0.035, 0.34), (-0.52, -0.04, 0.34), 0.06, 0.03, 8, color=frame_c))
    parts.append(make_cyl("bk_sprocket", (-0.05, -0.042, 0.34), (-0.05, -0.032, 0.34), 0.085, 0.085, 14, color=metal_c))
    parts.append(make_cyl("bk_crank", (-0.05, -0.05, 0.34), (-0.05, 0.05, 0.34), 0.02, 0.02, 8, color=metal_c))
    parts.append(make_box("bk_ped1", (0.08, 0.06, 0.025), (-0.02, -0.09, 0.24), color="#33302d", bevel=0.005))
    parts.append(make_box("bk_ped2", (0.08, 0.06, 0.025), (-0.08, 0.09, 0.44), color="#33302d", bevel=0.005))
    for wx in (-0.52, 0.52):
        for s_ang in range(6):
            a0 = math.pi * (0.15 + s_ang * 0.13)
            a1 = math.pi * (0.15 + (s_ang + 1) * 0.13)
            parts.append(make_cyl(
                f"bk_fend_{wx}_{s_ang}",
                (wx + math.cos(a0) * 0.345, 0, 0.34 + math.sin(a0) * 0.345),
                (wx + math.cos(a1) * 0.345, 0, 0.34 + math.sin(a1) * 0.345),
                0.028, 0.028, 6, color=frame_c,
            ))
    parts.append(make_box("bk_rack", (0.40, 0.16, 0.025), (-0.42, 0, 0.72), color=metal_c, bevel=0.006))
    for sy in (-0.06, 0.06):
        parts.append(make_cyl(f"bk_rack_s_{sy}", (-0.56, sy, 0.71), (-0.52, sy * 0.6, 0.34), 0.008, 0.008, 5, color=metal_c))
    parts.append(make_cyl("bk_lamp_b", (0.39, 0, 0.72), (0.46, 0, 0.73), 0.032, 0.040, 10, color=metal_c))
    parts.append(make_sphere("bk_lamp_l", (0.465, 0, 0.73), (0.015, 0.036, 0.036), 10, 8, color="#fff6d4"))

    # 车座与车把 + 铃铛
    parts.append(make_cyl("bk_spost", (-0.18, 0, 0.80), (-0.20, 0, 0.90), 0.016, 0.016, 8, color=metal_c))
    parts.append(make_sphere("bk_seat", (-0.22, 0, 0.92), (0.14, 0.075, 0.035), 12, 8, color=seat_c))
    parts.append(make_cyl("bk_stem", (0.35, 0, 0.88), (0.33, 0, 0.98), 0.016, 0.016, 8, color=metal_c))
    parts.append(make_cyl("bk_hb_c", (0.33, -0.18, 0.98), (0.33, 0.18, 0.98), 0.015, 0.015, 8, color=metal_c))
    for sy in (-1, 1):
        parts.append(make_cyl(f"bk_grip_{sy}", (0.33, sy * 0.18, 0.98), (0.24, sy * 0.23, 0.96), 0.018, 0.018, 8, color=seat_c))
    parts.append(make_sphere("bk_bell", (0.33, 0.12, 1.005), (0.025, 0.025, 0.02), 8, 6, color=metal_c))

    # 藤编车筐（带包裹感书卷/草束）+ 脚撑
    parts.append(make_box("bk_basket", (0.23, 0.30, 0.19), (0.54, 0, 0.78), color=basket_c, bevel=0.015))
    parts.append(make_box("bk_basket_rim", (0.26, 0.33, 0.035), (0.54, 0, 0.875), color="#a97b42", bevel=0.008))
    parts.append(make_cyl("bk_parcel", (0.54, -0.10, 0.89), (0.54, 0.10, 0.91), 0.055, 0.05, 8, color="#e6dcc6"))
    parts.append(make_cyl("bk_stand", (-0.10, 0.04, 0.34), (-0.20, 0.14, 0.02), 0.012, 0.01, 6, color=metal_c))

    return join_objects("bicycle", parts)


# =====================================================================
# 4. 电线杆（绝缘瓷瓶严格位于 (±0.7, 0.0, 6.65)，对齐电线挂点）
# =====================================================================
def build_power_pole():
    parts = []
    parts.append(make_cyl("pole_base", (0, 0, -0.15), (0, 0, 0.55), 0.20, 0.16, 10, color="#8a867e"))
    parts.append(make_cyl("pole_post", (0, 0, 0.50), (0, 0, 7.15), 0.15, 0.095, 10, color="#5b4632"))
    parts.append(make_box("pole_arm", (1.68, 0.12, 0.12), (0, 0, 6.52), color="#68503a", bevel=0.012))
    # 斜撑铁架 + 瓷瓶绝缘子（位于 ±0.7, z=6.65）
    parts.append(make_cyl("pole_br_l", (0, 0, 5.95), (-0.52, 0, 6.49), 0.018, 0.018, 6, color="#44423e"))
    parts.append(make_cyl("pole_br_r", (0, 0, 5.95), (0.52, 0, 6.49), 0.018, 0.018, 6, color="#44423e"))
    for sx in (-0.70, 0.70):
        parts.append(make_cyl(f"pole_pin_{sx}", (sx, 0, 6.56), (sx, 0, 6.68), 0.036, 0.026, 10, color="#d7dfe3"))
        parts.append(make_torus(f"pole_skirt_{sx}", (sx, 0, 6.61), 0.042, 0.012, 12, 6, color="#cdd7dd"))
    parts.append(make_cyl("pole_trans", (-0.34, 0.0, 5.45), (-0.34, 0.0, 6.02), 0.20, 0.19, 12, color="#6d7276"))
    parts.append(make_cyl("pole_trans_top", (-0.34, 0.0, 6.02), (-0.34, 0.0, 6.07), 0.22, 0.16, 12, color="#55595c"))
    parts.append(make_cyl("pole_cap", (0, 0, 7.12), (0, 0, 7.22), 0.115, 0.02, 10, color="#565452"))
    for kz in (2.4, 3.3, 4.2, 5.1):
        side = 1 if int(kz * 10) % 2 == 0 else -1
        parts.append(make_cyl(f"pole_step_{kz}", (side * 0.11, 0, kz), (side * 0.26, 0, kz + 0.02), 0.012, 0.012, 6, color="#4a4844"))
    return join_objects("power_pole", parts)


# =====================================================================
# 5. 路边里程桩（切角水泥柱 + 红白反光顶）
# =====================================================================
def build_road_post():
    parts = [
        make_box("rp_base", (0.14, 0.14, 0.64), (0, 0, 0.32), color="#efece4", bevel=0.018),
        make_box("rp_ref", (0.146, 0.146, 0.14), (0, 0, 0.67), color="#c8352b", bevel=0.012),
        make_box("rp_cap", (0.142, 0.142, 0.08), (0, 0, 0.77), color="#efece4", bevel=0.024),
    ]
    return join_objects("road_post", parts)


def main():
    clear_scene()
    build_hut()
    build_scarecrow()
    build_bicycle()
    build_power_pole()
    build_road_post()

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=False,
        export_normals=True,
        export_attributes=True,
    )
    msg = f"OK blend={BLEND_PATH.stat().st_size} glb={GLB_PATH.stat().st_size} objs={[o.name for o in bpy.data.objects]}"
    LOG_PATH.write_text(msg, encoding="utf-8")


if __name__ == "__main__":
    main()
