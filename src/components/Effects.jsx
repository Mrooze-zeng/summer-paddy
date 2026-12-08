import { forwardRef, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { TOD } from '../lib/palette.js';
import * as THREE from 'three';
import { Effect, EffectAttribute, BlendFunction, ToneMappingMode } from 'postprocessing';
import { SY, STYLE } from '../lib/style.js';
import { EffectComposer, Bloom, ToneMapping, Vignette, Noise, SMAA } from '@react-three/postprocessing';
import { isOff } from '../lib/params.js';

// 自定义调色：暗部提亮偏暖、高光偏金、整体略微褪色（胶片 / 回忆感）
const gradeShader = /* glsl */`
  uniform float uStrength;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
    vec3 c = inputColor.rgb;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c += vec3(0.025, 0.014, 0.0) * (1.0 - l) * uStrength;                         // 暖色暗部
    c *= mix(vec3(1.0), vec3(1.05, 1.0, 0.9), smoothstep(0.35, 1.0, l) * uStrength); // 金色高光
    c = mix(vec3(l), c, 1.0 + 0.14 * uStrength);                                     // 轻微提饱和
    c = c * (1.0 - 0.025 * uStrength) + 0.012 * uStrength;                             // 哑光褪色
    // 画面上方加一层很淡的暖色光晕，像阳光漫射进镜头
    c += vec3(0.03, 0.018, 0.0) * smoothstep(0.5, 1.0, uv.y) * uStrength;
    outputColor = vec4(c, inputColor.a);
  }`;

class WarmGradeEffect extends Effect {
  constructor({ strength = 1 } = {}) {
    super('WarmGrade', gradeShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([['uStrength', new THREE.Uniform(strength)]]),
    });
  }
}

const WarmGrade = forwardRef(function WarmGrade({ strength = 1 }, ref) {
  const effect = useMemo(() => new WarmGradeEffect({ strength }), [strength]);
  return <primitive ref={ref} object={effect} dispose={null} />;
});

// ---------- 插画风格 ----------
// 1. 笔触：简化的 Kuwahara 滤镜（四个象限里取颜色最均匀的一块的平均色），
//    让画面变成一块块柔和的色块，边缘保持清楚，像水彩 / 水粉；半径很小（约 1 像素），远处稍大。
//    之后再做一次轻微锐化（和四周平均色的差值放大），色块平整但轮廓清楚，不会糊。
//    半径按屏幕像素算：自动分辨率降低时，笔触不会跟着变粗变糊
// 2. 调色：降低饱和度、暗部抬亮并偏冷紫、高光偏奶油暖色、对比度放平
// 3. 纸纹：很淡的纸张纹理
const painterlyShader = /* glsl */`
  uniform float uK;
  uniform float uLite;
  uniform float uDpr;
  float pHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float pNoise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(pHash(i), pHash(i + vec2(1, 0)), f.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), f.x), f.y);
  }
  // 一个象限：2x2 采样的平均色和方差
  void quadrant(vec2 uv, vec2 dir, vec2 r, inout vec3 best, inout float bestVar, inout vec3 sum){
    vec3 a = texture2D(inputBuffer, uv + dir * r * vec2(0.5, 0.5)).rgb;
    vec3 b = texture2D(inputBuffer, uv + dir * r * vec2(1.5, 0.5)).rgb;
    vec3 c = texture2D(inputBuffer, uv + dir * r * vec2(0.5, 1.5)).rgb;
    vec3 d = texture2D(inputBuffer, uv + dir * r * vec2(1.5, 1.5)).rgb;
    vec3 m = (a + b + c + d) * 0.25;
    vec3 v3 = (a * a + b * b + c * c + d * d) * 0.25 - m * m;
    float v = v3.r + v3.g + v3.b;
    sum += m;
    if (v < bestVar) { bestVar = v; best = m; }
  }
  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
    if (uK < 0.001) { outputColor = inputColor; return; }
    vec3 c = inputColor.rgb;
    if (uLite < 0.5) {
      float dist = -getViewZ(depth);
      float rad = mix(0.75, 1.3, smoothstep(30.0, 180.0, dist)) * clamp(uDpr, 0.5, 2.0);
      vec2 r = texelSize * rad;
      vec3 best = c, sum = vec3(0.0); float bestVar = 1e9;
      quadrant(uv, vec2(-1.0, -1.0), r, best, bestVar, sum);
      quadrant(uv, vec2( 1.0, -1.0), r, best, bestVar, sum);
      quadrant(uv, vec2(-1.0,  1.0), r, best, bestVar, sum);
      quadrant(uv, vec2( 1.0,  1.0), r, best, bestVar, sum);
      vec3 painted = mix(c, best, 0.55);
      painted += (painted - sum * 0.25) * 0.6;                                   // 锐化轮廓
      c = mix(c, max(painted, vec3(0.0)), uK);
    }
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 g = mix(vec3(l), c, 0.95);                                              // 略降饱和
    g = mix(g, g * 0.92 + vec3(0.035, 0.025, 0.05), 1.0 - smoothstep(0.0, 0.55, l)); // 暗部抬亮，偏一点紫
    g = mix(g, g * vec3(1.03, 1.0, 0.93) + vec3(0.025, 0.018, 0.0), smoothstep(0.45, 1.0, l)); // 奶油色高光
    g = g * 0.97 + 0.012;                                                        // 略微放平对比
    g *= vec3(1.04, 1.0, 0.93);                                                  // 整体偏暖
    float paper = pNoise(uv * resolution / 3.0) * 0.6 + pNoise(uv * resolution / 11.0) * 0.4;
    g *= 1.0 + (paper - 0.5) * 0.06;                                             // 纸纹
    outputColor = vec4(mix(c, g, uK), inputColor.a);
  }`;

class PainterlyEffect extends Effect {
  constructor({ lite = false } = {}) {
    super('Painterly', painterlyShader, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map([['uK', SY.k], ['uLite', new THREE.Uniform(lite ? 1 : 0)], ['uDpr', new THREE.Uniform(1)]]),
    });
  }
}
const Painterly = forwardRef(function Painterly({ lite = false }, ref) {
  const effect = useMemo(() => new PainterlyEffect({ lite }), [lite]);
  const dpr = useThree((s) => s.viewport.dpr);
  effect.uniforms.get('uDpr').value = dpr;
  return <primitive ref={ref} object={effect} dispose={null} />;
});

// 插画效果是否需要挂载：选了插画风格，或者正在从插画淡出。
// 经典风格下完全不挂这个通道，省掉一次全屏采样和深度读取。
export function usePainterlyActive() {
  const [active, setActive] = useState(() => STYLE.current === 'painterly' || SY.k.value > 0);
  const ref = useRef(active);
  useFrame(() => {
    const a = STYLE.current === 'painterly' || SY.k.value > 0.001;
    if (a !== ref.current) { ref.current = a; setActive(a); }
  });
  return active;
}

// 低画质 + 插画风格：只做调色和纸纹（不做笔触滤镜，手机也跑得动）
export function EffectsLite() {
  return (
    <EffectComposer multisampling={0}>
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <WarmGrade strength={1} />
      <Painterly lite />
    </EffectComposer>
  );
}

export function Effects() {
  const painterly = usePainterlyActive();
  const bloom = useRef();
  // 黄昏时辉光更强，火烧云和萤火虫更“亮”
  // 插画风格：辉光稍强一点
  useFrame(() => { if (bloom.current) bloom.current.intensity = TOD.bloom * (1 + 0.2 * SY.k.value); });
  return (
    <EffectComposer multisampling={0}>
      {/* 柔和辉光：太阳、水面碎光、逆光叶尖、花粉 */}
      {!isOff('bloom') && <Bloom ref={bloom} mipmapBlur luminanceThreshold={1.0} luminanceSmoothing={0.3} intensity={0.75} radius={0.78} />}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <WarmGrade strength={1} />
      {painterly && <Painterly />}
      <Vignette offset={0.28} darkness={0.5} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.14} />
      <SMAA />
    </EffectComposer>
  );
}
