import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PALETTE, TOD, realSunDir, moonDir } from '../lib/palette.js';
import { WEATHER } from '../lib/weather.js';

// 天空：渐变天穹、太阳、霞光、粉色地平带、月亮和星星（云在 Clouds.jsx）

const skyVertex = /* glsl */`
  varying vec3 vDir;
  void main(){
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;

const skyFragment = /* glsl */`
  uniform vec3 uZenith, uMid, uHorizon, uSun, uSunDir, uGlow, uBelt, uMoonDir;
  uniform float uNight, uStars, uTime;
  varying vec3 vDir;
  float sh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    // Summer Afternoon 天穹：浅青地平线 → 清澈天蓝 → 碧蓝天顶 + 柔和水青地平过渡带
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, h));
    col = mix(col, uZenith, smoothstep(0.10, 0.58, h));
    col = mix(col, mix(uHorizon, vec3(0.85, 0.93, 1.0), 0.35), smoothstep(0.06, -0.05, d.y));
    float s = max(dot(d, uSunDir), 0.0);
    float above = smoothstep(-0.02, 0.02, d.y);                     // 地平线以下看不到太阳 / 月亮 / 星星
    col += uSun * pow(max(s, 1e-4), 750.0) * 2.4 * above;   // 太阳盘（日间清透不刺眼溢出）
    col += uSun * pow(max(s, 1e-4), 22.0) * 0.28;           // 柔和日光晕

    // ---------- 夜空：星星（随机分布、一闪一闪）----------
    if (uStars > 0.001) {
      vec2 sp = vec2(atan(d.z, d.x) * 60.0, asin(clamp(d.y, -1.0, 1.0)) * 60.0);
      vec2 cell = floor(sp), f = fract(sp) - 0.5;
      float r = sh(cell);
      if (r > 0.965) {
        vec2 off = vec2(sh(cell + 1.7), sh(cell + 3.1)) - 0.5;
        float dist = length(f - off * 0.6);
        float tw = 0.6 + 0.4 * sin(uTime * (1.5 + r * 3.0) + r * 60.0);
        float b = smoothstep(0.12, 0.0, dist) * (r - 0.965) / 0.035 * tw;
        col += vec3(0.85, 0.9, 1.0) * b * 1.6 * uStars * smoothstep(0.05, 0.3, d.y);
      }
    }
    // ---------- 月亮：淡黄白色的月盘 + 一圈朦胧的月晕 ----------
    float m = max(dot(d, uMoonDir), 0.0);
    vec3 moonCol = vec3(1.0, 0.96, 0.86);
    float disc = smoothstep(0.99955, 0.99975, m);
    // 月面上淡淡的暗斑
    float spots = sh(floor((d.xz - uMoonDir.xz) * 900.0)) * 0.12;
    col += moonCol * disc * (1.8 - spots) * uNight * above;
    col += vec3(0.55, 0.65, 0.95) * pow(max(m, 1e-4), 60.0) * 0.35 * uNight;   // 月晕
    // 太阳方向的大片霞光：贴近地平线最浓，沿地平线向两侧铺开
    vec2 sunXZ = uSunDir.xz / max(length(uSunDir.xz), 1e-4);
    vec2 dXZ = d.xz / max(length(d.xz), 1e-4);
    float azim = clamp(dot(dXZ, sunXZ) * 0.5 + 0.5, 0.0, 1.0);
    col += uGlow * (pow(max(s, 1e-4), 4.0) + pow(max(azim, 1e-4), 3.0) * 0.6) * (1.0 - smoothstep(0.0, 0.45, h));
    // 太阳对面：地平线上方一条粉色带（黄昏时的“维纳斯带”）
    float anti = pow(max(1.0 - azim, 1e-4), 2.0);
    col += uBelt * anti * smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.08, 0.28, h));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function Sky() {
  const uniforms = useMemo(() => ({
    uZenith: { value: PALETTE.zenith },
    uMid: { value: PALETTE.skyMid },
    uHorizon: { value: PALETTE.horizon },
    uSun: { value: PALETTE.sun },
    uSunDir: { value: realSunDir },
    uGlow: { value: PALETTE.skyGlow },
    uBelt: { value: PALETTE.belt },
    uMoonDir: { value: moonDir },
    uNight: { value: 0 },
    uStars: { value: 0 },
    uTime: { value: 0 },
  }), []);
  useFrame(({ clock }) => {
    uniforms.uTime.value = clock.elapsedTime;
    // 月亮：阴雨天被云遮住；星星：只有晴朗的夜里才看得到
    uniforms.uNight.value = TOD.night * (1 - WEATHER.p.overcast * 0.9);
    uniforms.uStars.value = TOD.night * WEATHER.p.stars;
  });
  return (
    <mesh frustumCulled={false} renderOrder={-1}>
      <sphereGeometry args={[900, 48, 24]} />
      <shaderMaterial
        side={THREE.BackSide}
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={skyVertex}
        fragmentShader={skyFragment}
      />
    </mesh>
  );
}
