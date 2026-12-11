"""
Blender 5.x 生态生物建模脚本：
生成分段可动白鹭（egret_body / egret_neck_0..2 / egret_head / egret_legs / egret_wing / egret_tip）、
电线小鸟（wire_bird_body / wire_bird_head）、蜻蜓（dragonfly_body / dragonfly_wing）、
蝴蝶翅膀（butterfly_wing），写入线性顶点色 COLOR_0，保存 assets/creatures.blend 并导出 public/models/creatures.glb。
"""
import math
import pathlib
import bpy
import bmesh
from mathutils import Vector, Euler

PROJECT_DIR = pathlib.Path(r"c:\Users\User1\Downloads\summer-paddy\summer-paddy")
BLEND_PATH = PROJECT_DIR / "assets" / "creatures.blend"
GLB_PATH = PROJECT_DIR / "public" / "models" / "creatures.glb"
LOG_PATH = pathlib.Path(r"C:\Users\User1\.gemini\antigravity\brain\0b5b3ab7-5f3e-4929-b2a1-e85516b16b14\scratch\creatures_build.log")

BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
GLB_PATH.parent.mkdir(parents=True, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def s2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(hex_str):
    h = hex_str.lstrip("#")
    return (
        s2lin(int(h[0:2], 16) / 255.0),
        s2lin(int(h[2:4], 16) / 255.0),
        s2lin(int(h[4:6], 16) / 255.0),
        1.0,
    )


def apply_all(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def set_vcolor(obj, hex_str):
    mesh = obj.data
    col = hex_lin(hex_str)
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


def make_sphere(name, center, scale, segs=16, rings=12, color="#ffffff"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=center)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    apply_all(obj)
    smooth(obj)
    return set_vcolor(obj, color)


def make_cyl(name, p0, p1, r0, r1, segs=10, color="#ffffff"):
    v0, v1 = Vector(p0), Vector(p1)
    axis = v1 - v0
    length = axis.length
    bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=1.0, depth=length, location=(v0 + v1) * 0.5)
    obj = bpy.context.active_object
    obj.name = name
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for v in bm.verts:
        t = (v.co.z / max(length, 1e-5)) + 0.5
        r = r0 + (r1 - r0) * t
        v.co.x *= r
        v.co.y *= r
    bm.to_mesh(obj.data)
    bm.free()
    obj.rotation_euler = axis.normalized().to_track_quat("Z", "Y").to_euler()
    apply_all(obj)
    smooth(obj)
    return set_vcolor(obj, color)


def make_loft_y(name, rings_y, segs=16, cap_start=True, cap_end=True, color="#ffffff"):
    """沿 Blender Y 轴（前后）放样：(y, rx, rz, oz)。-Y 为前方向（Three +Z）。"""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vrings = []
    for y, rx, rz, oz in rings_y:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            ring.append(bm.verts.new((math.cos(a) * rx, y, oz + math.sin(a) * rz)))
        vrings.append(ring)
    for k in range(len(vrings) - 1):
        r0, r1 = vrings[k], vrings[k + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r1[i], r1[ni], r0[ni]))
    if cap_start:
        c = bm.verts.new((0.0, rings_y[0][0], rings_y[0][3]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, vrings[0][i], vrings[0][ni]))
    if cap_end:
        c = bm.verts.new((0.0, rings_y[-1][0], rings_y[-1][3]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, vrings[-1][ni], vrings[-1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    smooth(obj)
    return set_vcolor(obj, color)


def join_objects(name, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = name
    merged.data.name = name
    apply_all(merged)
    return merged


# =====================================================================
# 1. 白鹭（分段枢纽完全匹配 Egrets.jsx 动画骨架：-Y 为前，+Z 为上，+X 为右翼展）
# =====================================================================
def build_egret():
    white = "#fbfaf6"
    tail_c = "#f2f1eb"
    beak_c = "#e8b23a"
    eye_c = "#231e1b"
    leg_c = "#2f2925"

    # 身体 + 尾羽
    body_main = make_loft_y(
        "eg_body",
        [
            (-0.22, 0.025, 0.025, 0.015),
            (-0.14, 0.088, 0.082, 0.010),
            (-0.02, 0.105, 0.095, 0.000),
            (0.11, 0.088, 0.075, -0.005),
            (0.21, 0.048, 0.040, 0.005),
            (0.26, 0.015, 0.012, 0.010),
        ],
        segs=18, color=white,
    )
    tail_f = make_loft_y(
        "eg_tail",
        [
            (0.21, 0.042, 0.018, 0.008),
            (0.32, 0.072, 0.014, 0.015),
            (0.40, 0.032, 0.006, 0.018),
        ],
        segs=10, color=tail_c,
    )
    mantle = make_loft_y(
        "eg_mantle",
        [
            (0.02, 0.080, 0.028, 0.072),
            (0.16, 0.066, 0.020, 0.055),
            (0.28, 0.038, 0.008, 0.032),
        ],
        segs=10, color=white,
    )
    egret_body = join_objects("egret_body", [body_main, tail_f, mantle])

    # 三节 S 形颈段（每段枢轴在 z=0，向上长 0.12，底部包圆头关节）
    def neck_seg(idx, r0, r1, length):
        seg = make_cyl(f"eg_n_{idx}", (0, 0, 0), (0, 0, length), r0, r1, 12, color=white)
        cap = make_sphere(f"eg_nj_{idx}", (0, 0, 0), (r0 * 1.04, r0 * 1.04, r0 * 1.04), 10, 8, color=white)
        return join_objects(f"egret_neck_{idx}", [seg, cap])

    neck_seg(0, 0.031, 0.027, 0.122)
    neck_seg(1, 0.027, 0.023, 0.122)
    neck_seg(2, 0.023, 0.020, 0.112)

    # 头 + 冠羽 + 双眼 + 金色长喙（朝向 Blender -Y）
    head_s = make_loft_y(
        "eg_head_s",
        [
            (-0.055, 0.022, 0.020, 0.008),
            (-0.025, 0.040, 0.038, 0.012),
            (0.015, 0.045, 0.040, 0.012),
            (0.050, 0.030, 0.028, 0.010),
        ],
        segs=14, color=white,
    )
    crest = make_cyl("eg_crest", (0, 0.025, 0.034), (0, 0.135, 0.022), 0.014, 0.003, 6, color=white)
    crest2 = make_cyl("eg_crest2", (0, 0.028, 0.030), (0, 0.115, 0.008), 0.010, 0.002, 6, color=white)
    eye_l = make_sphere("eg_eye_l", (0.036, -0.024, 0.020), (0.008, 0.008, 0.008), 8, 6, color=eye_c)
    eye_r = make_sphere("eg_eye_r", (-0.036, -0.024, 0.020), (0.008, 0.008, 0.008), 8, 6, color=eye_c)
    lore_l = make_sphere("eg_lore_l", (0.026, -0.036, 0.014), (0.008, 0.014, 0.007), 6, 5, color=beak_c)
    lore_r = make_sphere("eg_lore_r", (-0.026, -0.036, 0.014), (0.008, 0.014, 0.007), 6, 5, color=beak_c)
    beak = make_cyl("eg_beak", (0, -0.045, 0.008), (0, -0.195, -0.005), 0.014, 0.002, 8, color=beak_c)
    join_objects("egret_head", [head_s, crest, crest2, eye_l, eye_r, lore_l, lore_r, beak])

    # 双腿 + 涉水三趾（枢轴在髋部 z=0，向下到 z=-0.55）
    leg_parts = []
    for sx in (-0.036, 0.036):
        leg_parts.append(make_cyl(f"eg_thigh_{sx}", (sx, 0, 0), (sx, 0.018, -0.26), 0.013, 0.009, 8, color=leg_c))
        leg_parts.append(make_sphere(f"eg_knee_{sx}", (sx, 0.018, -0.26), (0.012, 0.013, 0.014), 8, 6, color=leg_c))
        leg_parts.append(make_cyl(f"eg_shin_{sx}", (sx, 0.018, -0.26), (sx, 0, -0.55), 0.009, 0.008, 8, color=leg_c))
        # 三前趾 + 一后趾
        for ang, flen in [(-0.32, 0.068), (0.0, 0.080), (0.32, 0.068)]:
            leg_parts.append(make_cyl(
                f"eg_toe_{sx}_{ang}",
                (sx, 0, -0.548),
                (sx + math.sin(ang) * flen, -math.cos(ang) * flen, -0.554),
                0.005, 0.002, 5, color=leg_c,
            ))
        leg_parts.append(make_cyl(f"eg_htoe_{sx}", (sx, 0, -0.548), (sx, 0.032, -0.552), 0.005, 0.002, 5, color=leg_c))
    join_objects("egret_legs", leg_parts)

    # 内翼 + 外飞羽（沿 +X 伸展，枢轴在肩根 x=0，带弓形翼面曲度与多层飞羽）
    def build_wing_mesh(name, span, chord, fingers):
        mesh = bpy.data.meshes.new(name)
        bm = bmesh.new()
        nx = 8
        ny = 4
        grid = []
        for ix in range(nx + 1):
            u = ix / nx
            x = u * span
            # 弦向前后缘轮廓：前缘弧凸，后缘有飞羽指裂
            le = -chord * (0.45 + 0.16 * math.sin(u * math.pi)) * (1.0 - 0.35 * u * u)
            te_base = chord * (0.40 - 0.15 * u)
            if fingers > 1 and u > 0.72:
                # 末梢呈手指状锯齿飞羽
                saw = abs(math.sin((u - 0.72) / 0.28 * fingers * math.pi))
                te_base -= chord * 0.22 * saw * (u - 0.72) / 0.28
            col_verts = []
            for iy in range(ny + 1):
                v = iy / ny
                y = le + (te_base - le) * v
                # 翼面拱起 + 展向下弧
                camber = 0.038 * chord * math.sin(v * math.pi) * (1.0 - u * 0.5)
                droop = -0.10 * span * (u * u)
                thick = 0.008 * (1.0 - 0.65 * u) * math.sin(v * math.pi)
                col_verts.append((bm.verts.new((x, y, droop + camber + thick)),
                                  bm.verts.new((x, y, droop + camber - thick))))
            grid.append(col_verts)

        for ix in range(nx):
            for iy in range(ny):
                t00, b00 = grid[ix][iy]
                t10, b10 = grid[ix + 1][iy]
                t01, b01 = grid[ix][iy + 1]
                t11, b11 = grid[ix + 1][iy + 1]
                bm.faces.new((t00, t10, t11, t01))
                bm.faces.new((b00, b01, b11, b10))
        # 前后缘与翼梢封边（仅取未重合顶点）
        for ix in range(nx):
            t0, b0 = grid[ix][0]
            t1, b1 = grid[ix + 1][0]
            if (t0.co - b0.co).length > 1e-4 or (t1.co - b1.co).length > 1e-4:
                bm.faces.new((b0, b1, t1, t0))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        smooth(obj)
        return set_vcolor(obj, white)

    build_wing_mesh("egret_wing", 0.50, 0.34, 1)
    build_wing_mesh("egret_tip", 0.46, 0.25, 5)


# =====================================================================
# 2. 电线上的小鸟（身体与头部拆开，保留一顿一顿转头动作）
# =====================================================================
def build_wire_bird():
    body_c = "#4e3d31"
    belly_c = "#ece0c8"
    wing_c = "#3a2d24"
    head_c = "#584436"
    eye_c = "#1a1614"
    beak_c = "#e2a23f"
    foot_c = "#302822"

    parts_b = [
        make_sphere("wb_torso", (0, 0.0, 0.078), (0.068, 0.102, 0.072), 14, 10, color=body_c),
        make_sphere("wb_belly", (0, -0.042, 0.062), (0.052, 0.074, 0.056), 12, 8, color=belly_c),
        make_cyl("wb_tail", (0, 0.088, 0.075), (0, 0.205, 0.025), 0.028, 0.012, 6, color=wing_c),
    ]
    for sx in (-1, 1):
        w = make_sphere(f"wb_w_{sx}", (sx * 0.056, 0.015, 0.082), (0.020, 0.085, 0.044), 10, 8, color=wing_c)
        parts_b.append(w)
        parts_b.append(make_cyl(f"wb_leg_{sx}", (sx * 0.024, 0.0, 0.032), (sx * 0.024, 0.0, 0.002), 0.005, 0.004, 5, color=foot_c))
        parts_b.append(make_sphere(f"wb_claw_{sx}", (sx * 0.024, -0.006, 0.0), (0.012, 0.016, 0.008), 6, 4, color=foot_c))
    join_objects("wire_bird_body", parts_b)

    # 头组（枢轴在 (0,0,0)，喙指向 Blender -Y / Three +Z）
    parts_h = [
        make_sphere("wb_head", (0, 0, 0), (0.056, 0.058, 0.054), 12, 10, color=head_c),
        make_cyl("wb_beak", (0, -0.048, -0.004), (0, -0.095, -0.010), 0.016, 0.002, 6, color=beak_c),
        make_sphere("wb_eye_l", (0.036, -0.036, 0.014), (0.009, 0.009, 0.009), 6, 5, color=eye_c),
        make_sphere("wb_eye_r", (-0.036, -0.036, 0.014), (0.009, 0.009, 0.009), 6, 5, color=eye_c),
    ]
    join_objects("wire_bird_head", parts_h)


# =====================================================================
# 3. 蜻蜓 & 蝴蝶
# =====================================================================
def build_dragonfly():
    ab_c = "#c44b2d"
    ring_c = "#7b2918"
    th_c = "#9f3920"
    eye_c = "#2a1e18"
    parts = [
        make_sphere("df_head", (0, -0.145, 0.006), (0.022, 0.020, 0.018), 10, 8, color=th_c),
        make_sphere("df_el", (0.014, -0.152, 0.009), (0.011, 0.012, 0.011), 8, 6, color=eye_c),
        make_sphere("df_er", (-0.014, -0.152, 0.009), (0.011, 0.012, 0.011), 8, 6, color=eye_c),
        make_sphere("df_thorax", (0, -0.095, 0.004), (0.024, 0.036, 0.024), 10, 8, color=th_c),
        make_cyl("df_abdomen", (0, -0.065, 0.0), (0, 0.175, -0.004), 0.015, 0.008, 8, color=ab_c),
        make_sphere("df_tail_tip", (0, 0.180, -0.004), (0.009, 0.015, 0.007), 6, 4, color=th_c),
    ]
    for ry in (-0.02, 0.03, 0.08, 0.13):
        parts.append(make_sphere(f"df_ring_{ry}", (0, ry, -0.001), (0.014, 0.008, 0.013), 8, 6, color=ring_c))
    join_objects("dragonfly_body", parts)

    # 半透蜻蜓翅膀（沿 +X，枢轴 x=0）
    mesh = bpy.data.meshes.new("dragonfly_wing")
    bm = bmesh.new()
    pts = [
        (0.0, 0.0, 0.0),
        (0.05, -0.018, 0.003),
        (0.14, -0.026, 0.004),
        (0.22, -0.018, 0.002),
        (0.24, 0.0, 0.0),
        (0.21, 0.022, -0.002),
        (0.12, 0.028, -0.002),
        (0.04, 0.016, 0.0),
    ]
    vs = [bm.verts.new(p) for p in pts]
    bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    w = bpy.data.objects.new("dragonfly_wing", mesh)
    bpy.context.collection.objects.link(w)
    smooth(w)
    set_vcolor(w, "#ffffff")


def build_butterfly():
    # 右半片雕花扇形蝶翼（沿 +X 伸展，枢轴 x=0，微向上翘，前翼高后翼圆润）
    mesh = bpy.data.meshes.new("butterfly_wing")
    bm = bmesh.new()
    ring = [
        (0.00, -0.02, 0.000),
        (0.04, -0.07, 0.005),
        (0.11, -0.10, 0.012),
        (0.15, -0.07, 0.010),
        (0.14, -0.01, 0.005),
        (0.11, 0.015, 0.003),
        (0.13, 0.055, 0.006),
        (0.10, 0.092, 0.008),
        (0.045, 0.088, 0.004),
        (0.00, 0.04, 0.000),
    ]
    vs = [bm.verts.new(p) for p in ring]
    c = bm.verts.new((0.075, -0.005, 0.009))
    for i in range(len(vs)):
        ni = (i + 1) % len(vs)
        bm.faces.new((c, vs[ni], vs[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    bw = bpy.data.objects.new("butterfly_wing", mesh)
    bpy.context.collection.objects.link(bw)
    smooth(bw)
    set_vcolor(bw, "#ffffff")


def main():
    clear_scene()
    build_egret()
    build_wire_bird()
    build_dragonfly()
    build_butterfly()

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
