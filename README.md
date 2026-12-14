# 夏日稻田 · Summer Paddy

一个基于 **React 19 + @react-three/fiber 9 + Three.js** 构建的风格化田园 3D 开放小世界：风吹稻浪的水田、浅蓝灰柏油公路与白杨、鹅卵石小河与芦苇、受惊飞起的白鹭，以及可操控的四季度换装小孩。场景融合了 **Summer Afternoon** 风格的通透粉彩光影、`ramps.png` 色带采样与四面体 3D LUT 调色，并支持 **24 小时昼夜**、**春 / 夏 / 秋 / 冬四季**与 **晴 / 多云 / 雨 / 雷雨 / 雾五种天气**的任意实时过渡。

场景地形、水体、天空云层、大批植被由代码程序化生成，**主角及核心景物、生物网格则通过 `scripts/blender/*.py` 在 Blender 5.x 中建模并导出为二进制 `.bin` 模型（`public/models/*.bin`）**，音效采用真实采集的环境音频轨与脚步采样（`public/audio/*.mp3`）结合 Web Audio 动态混音。

在线体验：<https://mrooze-zeng.github.io/summer-paddy/>

---

## 快速开始

```bash
npm install
npm run dev        # 本地开发，浏览器打开终端里显示的地址
npm run build      # 打包到 dist/
npm run preview    # 预览打包结果
```

> 国内网络如果 npm 较慢，可以先执行 `npm config set registry https://registry.npmmirror.com`。

环境要求：Node.js 18+（CI 使用 Node 22），支持 WebGL 2 的浏览器。

### Blender 资产重生成（可选）

如果修改了 `scripts/blender/` 下的无头建模脚本，可使用 Blender 5.x 重新生成 `assets/*.blend` 与 `public/models/*.bin`：

```bash
blender -b --python scripts/blender/build_all.py             # 一键重生成全部 .blend 与 .bin
# 或按需单独生成：
blender -b --python scripts/blender/build_character.py       # 生成 public/models/character.bin
blender -b --python scripts/blender/build_props.py           # 生成 public/models/props.bin
blender -b --python scripts/blender/build_creatures.py       # 生成 public/models/creatures.bin
blender -b --python scripts/blender/build_foliage_props.py   # 生成 public/models/foliage_props.bin
```

---

## 操作

| 输入 | 作用 |
| --- | --- |
| W A S D / 方向键 | 移动 |
| Shift | 奔跑 |
| 空格 / 鼠标右键 | 跳跃 |
| 鼠标拖动 | 转动视角 |
| 滚轮 | 拉近 / 拉远 |
| 触屏 | 左半屏虚拟摇杆，右半屏拖动视角，右下角按钮跳跃 |

右上角工具栏：

| 按钮 | 作用 |
| --- | --- |
| 春 / 夏 / 秋 / 冬 | 切换季节（平滑过渡，植被、地形积雪/枯荣与人物服饰同步变化） |
| ☀️ 晴 / ⛅ 多云 / 🌧️ 雨 / ⛈️ 雷雨 / 🌫️ 雾 | 切换天气（平滑过渡；冬天的雨、雷雨自动转为雪、暴雪） |
| 🎲 自动 | 自动天气：每隔几个游戏小时按季节概率轮换天气（夏多雷雨、秋多雾、冬多雪） |
| ▶ / ⏸ | 时间流动 / 暂停 |
| 时钟和拖动条 | 显示当前时刻；拖动可直接跳转到一天中的任意时刻 |
| 1× / 10× / 60× | 时间流速：每真实秒推进 1 / 10 / 60 游戏分钟（`1×` 时一昼夜约 24 分钟） |
| 画质 高 / 低 | 高：后期 3D LUT + SMAA + 2048 阴影 + 更高植被密度；低：适合手机/集显（触屏默认低画质） |
| 🔊 / 🔈 环境音 | 开关 Web Audio 实时合成的环境音与动态脚步声 |

### 网址参数

| 参数 | 说明 | 示例 |
| --- | --- | --- |
| `season` | 初始季节：`spring` / `summer` / `autumn` / `winter` | `?season=winter` |
| `time` | 初始时刻：`0～24` 数字，或 `dawn` / `morning` / `noon` / `afternoon` / `dusk` / `night` / `midnight` | `?time=18.4`、`?time=night` |
| `speed` | 初始时间流速（游戏分钟 / 秒，`0` 为暂停） | `?speed=60` |
| `weather` | 初始天气：`clear` / `cloudy` / `rain` / `storm` / `fog` / `auto` | `?weather=storm` |
| `spawn` | 出生位置 `x,z`（米） | `?spawn=-84,40` 公路上，`?spawn=-97,-16` 河边 |
| `off` | 关闭图层，逗号分隔（性能排查用） | `?off=fx,bloom,meadow,reeds` |
| `stats` | 显示性能面板（帧率、Draw Call、三角形数与动态分辨率） | `?stats` |

`off` 可选值：`fx`（后期）、`bloom`（夜间/黄昏微辉光）、`meadow`（草地）、`flowers`（野花）、`reeds`（芦苇）、`pollen`（飘浮粒子/雪花）、`rain`（雨丝）、`butterflies`、`dragonflies`、`egrets`、`forest`（山林）。

参数支持自由组合，例如：`?season=autumn&time=dusk&weather=cloudy&spawn=-84,40`。

---

## 场景与核心特性

### 稻田、田埂与四季生态
- **风吹稻浪**：基于分块与 LOD 的数万丛稻子（高画质约 3.4 万～5 万丛），阵风掠过时叶片按 `aT²` 弯曲并泛出受光亮带，角色走过时周围 1.5 米稻穗向两侧分开。
- **手工感田埂与小草**：田埂带噪声弯曲与圆角路口，叠加 `DikeTufts` 田埂小草，在冬季会与稻茬、草地同步变为枯黄/橄榄棕并覆雪，避免冬日绿草穿帮。
- **乡村道具（Blender `props.glb`）**：暖灰褐泥墙（`#ccb4ac`）搭配珊瑚陶土红屋顶（`#e47860`）与砖烟囱的乡村小屋（夜里窗户自动亮起暖灯，冬季屋顶积雪）、稻草人、树下老式自行车、电线杆与公路里程桩。

### 公路、白杨、小河与山林
- **浅蓝灰粉彩公路**：沿着稻田西侧延伸上远山的公路（`#9aa6b4` 浅蓝灰路面配白边线与虚线中线），路边竖有红顶里程桩与白杨（`poplar_*`）。
- **鹅卵石小河**：山谷缓坡间流动的清浅小河，水面折射天空与波纹、卵石滩可涉水行走，冬季两岸结冰仅余河心流动，岸边分布随季节变化的芦苇（`Reeds`）。
- **分块山林（`foliage_props.glb`）**：远山与近郊的阔叶树、针叶树与灌木按距离分块渲染，夏季呈饱满的祖母绿/蓝绿色系（`#4ba27e` / `#64b68e` / `#347d6c`），春秋显花/金红，冬季落叶或覆雪，近处树干带物理碰撞。

### 生态生物与白鹭（Blender `creatures.glb`）
- **多段骨架感白鹭**：包含身体、三节颈部、头部、腿与翅膀分段网格，可在浅水田或河岸站立啄食、张望；角色靠近到 7 米内会展翅惊飞并滑翔降落到远处。
- **空中与电线生物**：每隔数十秒有白鹭从高空飞越；电线上栖息小鸟（`wire_bird_*`），白天有蜻蜓与蝴蝶随季节/天气出没（雨天自动躲藏）。

### 主角、骨骼动画与天气情绪 AI
- **Blender 22 骨人物模型（`character.glb`）**：采用平滑骨骼蒙皮权重与 `_colorinfo` 顶点色带属性，内置 `idle`、`run`、`air`、`bored` 四组完整动画，所有动作之间平滑融合，起跳和落地保持干净的体积与比例。
- **四季换装**：同一角色随季节切换对应网格与服装配色：
  - **春**：草帽 + 浅蓝短袖 + 蓝灰短裤 + 凉鞋
  - **夏**：草帽（紫灰帽带）+ 米白短袖（`#fff3e0`）+ 藕紫短裤（`#9c6482`）+ 凉鞋
  - **秋**：草帽 + 卡其长袖长裤 + 围巾 + 包头鞋
  - **冬**：毛线帽 + 红色棉袄 + 深蓝长裤 + 围巾 + 冬靴
- **闲置动作与天气自主行为**：
  - 长时间静止后会自然触发 `bored` 闲置张望/伸展动画；
  - 进入游戏且无手动输入时，**非冬季大雨天**会慌张转弯乱跑并在水田间偶尔急跳、偶尔停步四顾；**冬季下雪/暴雪天**会轻快小跑并开心地一跳一跳。

### Summer Afternoon 统一画风、光影与后期
- **晴空、柔云与阴影**：`AFTERNOON` 晴空梯度（`#469ee0 -> #88ccf2 -> #cceafc`），圆润平底两段式粉彩积云（`#fff0cc` / `#b8cde8`），紧贴主角 `±16m` 的 `2048×2048` `PCFSoft` 锐利地面投影与脚底接触阴影。
- **色带 + 33³ 四面体 3D LUT 调色**：使用共享 `public/ramps.png` 驱动地形、植被、人物的两段卡通明暗与色彩偏移，并在 `Effects.jsx` 中通过 `public/lut-afternoon.bin` 执行四面体 3D LUT 插值与 SMAA 抗锯齿；日间保持无 Bloom 锐利通透，仅黄昏与夜晚火光微亮。
- **冬季降雪严格跟随天气**：只在冬季“雨（雪）/ 雷雨（暴雪）”天气飘落雪花；冬季“晴 / 多云”仅呈现静态积雪、冰面与呼出的白雾/枯草。

### 24 小时昼夜、四季与天气组合

| 维度 | 支持选项 |
| --- | --- |
| **24 小时昼夜** | 深夜、黎明、日出、清晨、正午、下午、傍晚火烧云、蓝调时刻、月夜萤火虫 |
| **四季** | 春（新秧花瓣）、夏（青稻蝉鸣）、秋（金黄落叶）、冬（覆雪结冰） |
| **天气** | 晴、多云、雨（冬为雪）、雷雨（冬为暴雪）、雾，以及按季节概率轮换的自动天气 |

---

## 技术栈

| 依赖 | 用途 |
| --- | --- |
| [three](https://threejs.org/) `0.170.0` | 3D 渲染内核、自定义着色器注入、`.bin` 二进制模型加载 |
| [@react-three/fiber](https://docs.pmnd.rs/react-three-fiber) `9.8.2` | 用 React 声明式组件与 `useFrame` 管理 3D 场景 |
| [@react-three/postprocessing](https://github.com/pmndrs/react-postprocessing) `3.2.2` / `postprocessing` `6.39.6` | 四面体 3D LUT 后处理、ToneMapping、SMAA、夜间微 Bloom |
| React `19.3.1` | 控制面板与 HUD 界面 |
| Vite `5.4.21` | 开发服务器与静态构建打包 |
| Blender `5.x`（可选离线资产管线） | `scripts/blender/*.py` 无头建模、骨骼蒙皮、动画烘焙与 `.bin` 导出 |

---

## 目录结构

```text
assets/
  character.blend        主角源文件（Blender 5.x，脚本自动管理且不产生 .blend1 备份）
  props.blend            小屋与田园道具源文件
  creatures.blend        白鹭与昆虫源文件
  foliage_props.blend    树木、野花与鹅卵石源文件
public/
  lut-afternoon.bin      33×33×33 午后 3D LUT 调色数据
  ramps.png              100 行调色带纹理（地形、草叶、角色共同采样）
  audio/
    forest.mp3           真实林间鸟鸣与微风环境录音
    beach.mp3            真实水流与雨声质感环境录音
    footsteps.mp3        真实录制的脚步采样音频
    song.mp3             田园午后原声背景音乐
    click1.mp3           界面按钮点击反馈音
  models/
    character.bin        主角 22 骨模型、四季服饰子网格与动作（SPBIN001 二进制导出）
    props.bin            小屋（body/roof/windows）、稻草人、自行车、电线杆、里程桩
    creatures.bin        白鹭、电线小鸟、蜻蜓、蝴蝶模型
    foliage_props.bin    近景树、白杨、远山树/灌木、野花、浮萍、鹅卵石
scripts/blender/
  blender_utils.py       共享路径解析、顶点色/法线设置与 .bin 二进制导出工具
  build_all.py           一键按序构建全部 Blender 资产的入口脚本
  build_character.py     Blender 无头构建主角网格、骨架、权重与动画
  build_props.py         Blender 无头构建建筑与田园道具
  build_creatures.py     Blender 无头构建白鹭与昆虫模型
  build_foliage_props.py Blender 无头构建树冠、野花、浮萍与鹅卵石
src/
  main.jsx               入口：初始化时间 / 季节 / 天气并挂载 React
  App.jsx                <Canvas> 与 UI 层（开场、HUD、季节/画质/音效/天气/时间栏、触屏控件）
  store.js               每帧更新的共享状态（位置、速度、输入、涟漪池、脚步声回调）
  styles.css             界面样式
  components/
    Scene.jsx            全局光照、雾、风场以及场景组件装配与每帧步进
    Panel.jsx            <TimePanel> 时钟与流速控制；<WeatherPanel> 天气按钮
    AdaptiveResolution.jsx  按帧率动态调节渲染分辨率
    dev/Stats.jsx        ?stats 调试面板
    Sky.jsx              渐变天空、太阳、霞光、月亮与闪烁星空
    Clouds.jsx           积云、火烧云、积雨云塔、云幕与高空卷云
    Weather.jsx          雨丝 / 雪线、闪电
    Terrain.jsx          地形与顶点烘焙阴影、季节着色器、田埂小草 <DikeTufts>
    FoliageField.jsx     分块 + LOD + 距离抽稀植被渲染器
    Rice.jsx             <Rice> 水稻与 <Meadow> 田边草地
    Forest.jsx           山坡阔叶树、针叶树与灌木实例化渲染
    Water.jsx            水田水面、结冰效果与 <Ripples> 涟漪水花
    Road.jsx             浅蓝灰柏油路、里程桩与 <Poplars> 白杨
    River.jsx            流动河水、冬季冰岸、鹅卵石与芦苇
    Props.jsx            树木、稻草人、小屋（雪顶与夜灯）、电线杆
    Details.jsx          野花、浮萍、飘落粒子（花瓣/花粉/萤火虫/落叶/雪）、自行车
    Critters.jsx         蜻蜓、蝴蝶、电线上的小鸟
    Egrets.jsx           站立 / 啄食 / 惊飞 / 飞越的白鹭群
    Character.jsx        加载 models/character.bin、四季换装、_colorinfo 阶调着色器与动作混合器
    Player.jsx           移动 / 跳跃 / 碰撞 / 涉水 / 冰面行走、雨水雪天自主 AI 与相机跟随
    Effects.jsx          3D LUT 调色、ToneMapping、夜间微 Bloom 与 SMAA
  lib/
    models.js            .bin 模型包加载（SPBIN001 解析）与 Geometry / 骨骼缓存工具
    ramps.js             加载共享 ramps.png 色带纹理
    params.js            解析 URL 查询参数
    world.js             地形高度 heightAt()、田埂轮廓、水位与地表类型判断
    corridor.js          Catmull-Rom 公路与河道中心线、河谷挖填与带状网格生成
    layout.js            小屋、树木、电线杆、白杨与碰撞体布局
    forest.js            山林密度噪声、海拔树种分布与碰撞体
    chunks.js            分块剔除、LOD 与远处抽稀（buildTiles / updateTiles）
    palette.js           全场景共享色彩与太阳 / 月亮方向
    timeOfDay.js         24 小时关键帧插值与四季/天气色调叠加
    seasons.js           四季预设 PRESETS、当前季节与共享 uniform（SU）
    weather.js           五种天气预设与平滑过渡（WU）
    style.js             午后双色调渐变纹理（TOON_RAMP / CHAR_RAMP）
    foliage.js           叶片着色器与叶丛几何体
    seasonShader.js      地形季节着色 / ramps.png 融合与物体顶面积雪着色注入
    cloudShadow.js       云影 GLSL 函数注入
    materials.js         卡通材质与树冠摆动材质工具
    Input.js             键盘、鼠标与触屏虚拟摇杆输入
    Ambience.js          真实 MP3 环境音轨（林间/流水/脚步/原声/点击）与物理声场混合器
```

---

## 常用调整

| 想调整的内容 | 位置 |
| --- | --- |
| 四季颜色、高度、积雪、结冰、生物密度与天色 | `src/lib/seasons.js` 的 `PRESETS` |
| 一天各时刻天空、云、主光、雾与太阳轨迹 | `src/lib/timeOfDay.js` 的关键帧与 `sunAt()` / `moonAt()` |
| 天气效果与自动天气概率 | `src/lib/weather.js` 的 `PRESETS` 与 `AUTO_ODDS` |
| 主角四季服装配色与可见网格集 | `src/components/Character.jsx` 的 `SEASON_STYLE` |
| 雨雪天自主跑跳 AI 触发与转弯节奏 | `src/components/Player.jsx`（`heavyRain` / `happySnow` 分支） |
| 地形 `ramps.png` 融合、沙土路肩与地影对比度 | `src/lib/seasonShader.js` 的 `withSeasonTerrain()` |
| 树木与山林夏季蓝绿/祖母绿配色 | `src/components/Props.jsx` 与 `src/components/Forest.jsx` 的 `afCanopy` |
| 公路浅蓝灰路面纹理 | `src/components/Road.jsx` 的 `asphaltTexture()` |
| 小屋墙面、红瓦屋顶或主角建模重导出 | `scripts/blender/build_props.py`、`build_character.py`、`build_all.py` |
| 后期 3D LUT 与夜间微辉光强度 | `src/components/Effects.jsx` 的 `AfternoonLUT` 与 `<Bloom>` |

---

## 致谢

画面气质、色彩阶调（`ramps.png`）、3D LUT 配色与夏日午后氛围参考自 Vicente Lucendo 的 [Summer Afternoon](https://summer-afternoon.vlucendo.com/)。本项目的 React + R3F 世界架构、四季与天气系统、Blender 建模脚本及田园交互逻辑均为自主构建与扩展。
