"""一键重生成全部 Blender (.blend) 与前端二进制模型 (.bin) 资产。

用法：
  blender -b --python scripts/blender/build_all.py
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import build_character
import build_props
import build_creatures
import build_foliage_props


def main():
    for name, mod in (
        ("character", build_character),
        ("props", build_props),
        ("creatures", build_creatures),
        ("foliage_props", build_foliage_props),
    ):
        print(f"=== Building {name} ===")
        mod.main()


if __name__ == "__main__":
    main()
