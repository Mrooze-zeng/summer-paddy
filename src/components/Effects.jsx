import { forwardRef, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { TOD } from '../lib/palette.js';
import * as THREE from 'three';
import { Effect, BlendFunction, ToneMappingMode } from 'postprocessing';
import { EffectComposer, Bloom, ToneMapping, Vignette, Noise, SMAA } from '@react-three/postprocessing';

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

export function Effects() {
  const off = new Set((new URLSearchParams(location.search).get('off') || '').split(','));
  const bloom = useRef();
  // 黄昏时辉光更强，火烧云和萤火虫更“亮”
  useFrame(() => { if (bloom.current) bloom.current.intensity = TOD.bloom; });
  return (
    <EffectComposer multisampling={0}>
      {/* 柔和辉光：太阳、水面碎光、逆光叶尖、花粉 */}
      {!off.has('bloom') && <Bloom ref={bloom} mipmapBlur luminanceThreshold={1.0} luminanceSmoothing={0.3} intensity={0.75} radius={0.78} />}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <WarmGrade strength={1} />
      <Vignette offset={0.28} darkness={0.5} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.14} />
      <SMAA />
    </EffectComposer>
  );
}
