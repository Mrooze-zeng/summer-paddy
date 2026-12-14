"""Blender 5.x 无头建模公共工具与路径约定。"""
import pathlib
import bpy

PROJECT_DIR = pathlib.Path(__file__).resolve().parent.parent.parent
ASSETS_DIR = PROJECT_DIR / "assets"
MODELS_DIR = PROJECT_DIR / "public" / "models"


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


def save_and_export(blend_path, glb_path, **gltf_kwargs):
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    glb_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    opts = {
        "filepath": str(glb_path),
        "export_format": "GLB",
        "export_yup": True,
        "export_apply": True,
        "export_texcoords": False,
        "export_normals": True,
        "export_attributes": True,
    }
    opts.update(gltf_kwargs)
    bpy.ops.export_scene.gltf(**opts)
    print(f"OK blend={blend_path.stat().st_size} glb={glb_path.stat().st_size} objs={[o.name for o in bpy.data.objects]}")
