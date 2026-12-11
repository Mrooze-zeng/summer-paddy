"""
Blender 5.x 自然植被与地表细节建模脚本：
生成：
  - 近景阔叶树：tree_trunk, tree_branch, tree_blob
  - 公路白杨树（保留圆柱 UV 供斑纹树皮贴图）：poplar_trunk, poplar_branch, poplar_blob
  - 远山森林（极简低面数保持高帧率）：forest_broad_trunk, forest_broad_canopy, forest_conifer, forest_shrub
  - 地表细节：wildflower_stem, wildflower_head, duckweed_cluster, pebble
保存 assets/foliage_props.blend 并导出 public/models/foliage_props.glb。
"""
import math
import pathlib
import random
import bpy
import bmesh
from mathutils import Vector, Euler

PROJECT_DIR = pathlib.Path(r"c:\Users\User1\Downloads\summer-paddy\summer-paddy")
BLEND_PATH = PROJECT_DIR / "assets" / "foliage_props.blend"
GLB_PATH = PROJECT_DIR / "public" / "models" / "foliage_props.glb"
LOG_PATH = pathlib.Path(r"C:\Users\User1\.gemini\antigravity\brain\0b5b3ab7-5f3e-4929-b2a1-e85516b16b14\scratch\foliage_build.log")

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


def make_organic_loft(name, rings, segs=8, wobble=0.0, seed=1, cap_top=False, cap_bottom=False, make_uv=False, color="#ffffff"):
    """rings: [(z, r, ox, oy), ...] 沿 +Z 生成略带自然弯曲与树皮起伏的树干/枝条，可选生成圆柱 UV。"""
    rng = random.Random(seed)
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap") if make_uv else None
    vrings = []
    for k, (z, r, ox, oy) in enumerate(rings):
        ring = []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            rr = r * (1.0 + wobble * (rng.random() - 0.5))
            ring.append(bm.verts.new((ox + math.cos(a) * rr, oy + math.sin(a) * rr, z)))
        vrings.append(ring)

    nz = max(1, len(rings) - 1)
    for k in range(len(vrings) - 1):
        r0, r1 = vrings[k], vrings[k + 1]
        v0 = k / nz
        v1 = (k + 1) / nz
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            if uv_layer:
                u0 = i / segs
                u1 = (i + 1) / segs
                f.loops[0][uv_layer].uv = (u0, v0)
                f.loops[1][uv_layer].uv = (u1, v0)
                f.loops[2][uv_layer].uv = (u1, v1)
                f.loops[3][uv_layer].uv = (u0, v1)

    if cap_bottom:
        c = bm.verts.new((rings[0][2], rings[0][3], rings[0][0]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, vrings[0][ni], vrings[0][i]))
    if cap_top:
        c = bm.verts.new((rings[-1][2], rings[-1][3], rings[-1][0]))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((c, vrings[-1][i], vrings[-1][ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    smooth(obj)
    return set_vcolor(obj, color)


def make_sculpt_blob(name, center=(0, 0, 0), radius=1.0, scale=(1, 1, 1), subdiv=1, seed=7, amp=0.14, color="#ffffff"):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=radius, location=center)
    obj = bpy.context.active_object
    obj.name = name
    for v in obj.data.vertices:
        n = v.co.normalized()
        bump = 1.0 + amp * (math.sin(n.x * 3.7 + seed) * math.cos(n.y * 4.1 - seed) + 0.5 * math.sin(n.z * 5.3 + seed * 2))
        v.co.x *= bump * scale[0]
        v.co.y *= bump * scale[1]
        v.co.z *= bump * scale[2]
    apply_all(obj)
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
# 1. 近景大树与农田边树木（对应 Props.jsx <Trees>）
# =====================================================================
def build_field_trees():
    # 有机粗壮根颈 + 微弯树干（保留树皮凹凸纹理）
    make_organic_loft(
        "tree_trunk",
        [
            (0.00, 0.44, 0.00, 0.00),
            (0.28, 0.33, 0.01, -0.01),
            (0.65, 0.27, 0.03, 0.00),
            (1.30, 0.23, 0.05, 0.02),
            (2.05, 0.19, 0.01, 0.04),
            (2.65, 0.14, -0.02, 0.02),
        ],
        segs=10, wobble=0.10, seed=11, cap_top=True,
    )
    make_organic_loft(
        "tree_branch",
        [
            (0.00, 0.088, 0.00, 0.00),
            (0.42, 0.062, 0.03, 0.01),
            (0.78, 0.042, 0.05, -0.02),
            (1.02, 0.022, 0.02, -0.01),
        ],
        segs=7, wobble=0.06, seed=19, cap_top=True,
    )
    # 细腻蓬松雕塑叶团簇（subdiv=2 平滑轮廓）
    make_sculpt_blob("tree_blob", radius=1.0, scale=(1.04, 1.00, 0.90), subdiv=2, seed=23, amp=0.15)


# =====================================================================
# 2. 公路白杨树（保留圆柱 UV 供 barkTexture 贴图）
# =====================================================================
def build_poplars():
    make_organic_loft(
        "poplar_trunk",
        [
            (0.00, 0.26, 0.00, 0.00),
            (0.22, 0.19, 0.01, 0.00),
            (0.55, 0.15, 0.015, 0.01),
            (0.85, 0.12, 0.005, 0.00),
            (1.00, 0.095, 0.00, 0.00),
        ],
        segs=10, wobble=0.05, seed=31, cap_top=True, make_uv=True,
    )
    make_organic_loft(
        "poplar_branch",
        [
            (0.00, 0.062, 0.00, 0.00),
            (0.50, 0.042, 0.02, 0.00),
            (1.00, 0.020, 0.01, 0.01),
        ],
        segs=6, wobble=0.04, seed=37, cap_top=True, make_uv=True,
    )
    make_sculpt_blob("poplar_blob", radius=1.0, scale=(0.95, 0.95, 1.06), subdiv=2, seed=41, amp=0.16)


# =====================================================================
# 3. 远山森林（低面数兼顾几千棵 GPU 实例化性能）
# =====================================================================
def build_forest():
    make_organic_loft(
        "forest_broad_trunk",
        [(0.0, 0.25, 0.0, 0.0), (1.2, 0.18, 0.04, 0.02), (2.4, 0.12, 0.0, 0.03)],
        segs=5, wobble=0.05, seed=51,
    )
    # 两团融合的阔叶树冠（中心仍在 z ≈ 3.1，匹配 Forest.jsx 冬天落叶收缩 shader）
    c1 = make_sculpt_blob("fc_a", center=(0.0, 0.0, 3.25), radius=1.75, scale=(1.02, 1.0, 0.94), subdiv=0, seed=53, amp=0.14)
    c2 = make_sculpt_blob("fc_b", center=(0.72, -0.25, 2.85), radius=1.35, scale=(1.0, 1.0, 1.0), subdiv=0, seed=59, amp=0.14)
    join_objects("forest_broad_canopy", [c1, c2])

    # 3 层针叶松 + 树干（顶点色：树干 #5a4030，树冠 #ffffff，匹配 conifer vertexColors）
    parts = [
        make_organic_loft("fcon_t", [(0.0, 0.17, 0.0, 0.0), (1.5, 0.10, 0.0, 0.0)], segs=5, color="#5a4030"),
    ]
    for z0, z1, r0, r1 in [(1.1, 3.6, 1.48, 0.35), (2.4, 4.7, 1.12, 0.25), (3.5, 5.6, 0.72, 0.02)]:
        parts.append(make_organic_loft(f"fcon_{z0}", [(z0, r0, 0, 0), (z1, r1, 0, 0)], segs=6, wobble=0.06, seed=int(z0 * 10), color="#ffffff"))
    join_objects("forest_conifer", parts)

    # 山坡灌木簇
    s1 = make_sculpt_blob("fs_a", center=(0.0, 0.0, 0.45), radius=1.05, scale=(1.0, 1.0, 0.65), subdiv=0, seed=61, amp=0.14)
    s2 = make_sculpt_blob("fs_b", center=(0.65, -0.15, 0.35), radius=0.75, scale=(1.0, 1.0, 0.62), subdiv=0, seed=67, amp=0.14)
    join_objects("forest_shrub", [s1, s2])


# =====================================================================
# 4. 地表细节：野花 / 浮萍 / 河滩鹅卵石
# =====================================================================
def build_details():
    # 野花细茎 + 一对小叶片（z=0..1 归一化高度）
    stem = make_organic_loft(
        "wf_stem_core",
        [(0.0, 0.010, 0.0, 0.0), (0.5, 0.008, 0.02, 0.01), (1.0, 0.006, 0.0, 0.0)],
        segs=4, color="#ffffff",
    )
    leaves = []
    for sx, rot_y, z0 in [(1, 0.65, 0.36), (-1, -0.65, 0.46)]:
        bm = bmesh.new()
        v0 = bm.verts.new((0.0, 0.0, z0))
        v1 = bm.verts.new((sx * 0.045, 0.025, z0 + 0.08))
        v2 = bm.verts.new((sx * 0.095, 0.0, z0 + 0.14))
        v3 = bm.verts.new((sx * 0.045, -0.025, z0 + 0.08))
        bm.faces.new((v0, v1, v2, v3))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        lm = bpy.data.meshes.new(f"wf_leaf_{sx}")
        bm.to_mesh(lm)
        bm.free()
        lo = bpy.data.objects.new(f"wf_leaf_{sx}", lm)
        bpy.context.collection.objects.link(lo)
        smooth(lo)
        leaves.append(set_vcolor(lo, "#ffffff"))
    join_objects("wildflower_stem", [stem, *leaves])

    # 8 瓣杯状精细雏菊花冠（隆起花心暖黄，重瓣花瓣微翘）
    mesh = bpy.data.meshes.new("wildflower_head")
    bm = bmesh.new()
    vc_col = hex_lin("#ffd84d")
    vp_col = hex_lin("#ffffff")
    center_v = bm.verts.new((0.0, 0.0, 0.028))
    ring_in = []
    ring_out = []
    petals = 8
    segs = petals * 2
    for i in range(segs):
        a = (i / segs) * math.pi * 2.0
        r_in = 0.024
        r_out = 0.076 if i % 2 == 0 else 0.038
        z_out = 0.018 if i % 2 == 0 else 0.007
        ring_in.append(bm.verts.new((math.cos(a) * r_in, math.sin(a) * r_in, 0.014)))
        ring_out.append(bm.verts.new((math.cos(a) * r_out, math.sin(a) * r_out, z_out)))
    center_faces = []
    petal_faces = []
    for i in range(segs):
        ni = (i + 1) % segs
        center_faces.append(bm.faces.new((center_v, ring_in[i], ring_in[ni])))
        petal_faces.append(bm.faces.new((ring_in[i], ring_out[i], ring_out[ni], ring_in[ni])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    wf_head = bpy.data.objects.new("wildflower_head", mesh)
    bpy.context.collection.objects.link(wf_head)
    smooth(wf_head)
    if "Color" not in mesh.color_attributes:
        mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="CORNER")
    attr = mesh.color_attributes["Color"]
    mesh.color_attributes.active_color = attr
    # 按顶点高度/半径写入花心与花瓣顶点色
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            p = mesh.vertices[vi].co
            r = math.hypot(p.x, p.y)
            attr.data[li].color = vc_col if r < 0.026 else vp_col

    # 浮萍：3 片错落心形小浮叶群落（贴在 z=0 水面）
    dw_parts = []
    for idx, (ox, oy, rad, ang) in enumerate([(0.0, 0.0, 0.048, 0.2), (-0.048, 0.032, 0.036, 2.3), (0.046, -0.028, 0.032, 4.1)]):
        dm = bpy.data.meshes.new(f"dw_{idx}")
        bm = bmesh.new()
        c = bm.verts.new((0.0, 0.0, 0.002))
        ring = []
        for i in range(6):
            a = (i / 6) * math.pi * 2.0 + ang
            notch = 0.65 if i == 0 else 1.0
            ring.append(bm.verts.new((ox + math.cos(a) * rad * notch, oy + math.sin(a) * rad * notch, 0.0)))
        for i in range(6):
            ni = (i + 1) % 6
            bm.faces.new((c, ring[i], ring[ni]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(dm)
        bm.free()
        do = bpy.data.objects.new(f"dw_{idx}", dm)
        bpy.context.collection.objects.link(do)
        smooth(do)
        dw_parts.append(set_vcolor(do, "#ffffff"))
    join_objects("duckweed_cluster", dw_parts)

    # 河边圆润鹅卵石（6x3 有机鹅卵石约 24 面，兼具光滑圆润感与 7000 实例高帧率）
    bpy.ops.mesh.primitive_uv_sphere_add(segments=6, ring_count=4, radius=1.0, location=(0, 0, 0))
    peb = bpy.context.active_object
    peb.name = "pebble"
    for v in peb.data.vertices:
        n = v.co.normalized() if v.co.length > 1e-5 else Vector((0, 0, 1))
        bump = 1.0 + 0.12 * math.sin(n.x * 3.1 + 1.4) * math.cos(n.y * 2.7 - 0.8)
        v.co.x *= bump * 1.08
        v.co.y *= bump * 0.92
        v.co.z *= bump * 0.85
    apply_all(peb)
    smooth(peb)
    set_vcolor(peb, "#ffffff")


def main():
    clear_scene()
    build_field_trees()
    build_poplars()
    build_forest()
    build_details()

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_attributes=True,
    )
    msg = f"OK blend={BLEND_PATH.stat().st_size} glb={GLB_PATH.stat().st_size} objs={[o.name for o in bpy.data.objects]}"
    LOG_PATH.write_text(msg, encoding="utf-8")


if __name__ == "__main__":
    main()
