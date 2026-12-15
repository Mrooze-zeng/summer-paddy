import { forwardRef, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { TOD } from '../lib/palette.js';
import * as THREE from 'three';
import { Effect, BlendFunction, ToneMappingMode, SMAAPreset } from 'postprocessing';
import { EffectComposer, Bloom, ToneMapping, SMAA } from '@react-three/postprocessing';
import { isOff } from '../lib/params.js';

// ---------- Summer Afternoon 3D LUT 四面体调色 + HSV 柔雾 ----------
const LUT_SIZE = 33;
let cachedLUT = null;
let lutLoadPromise = null;

function getAfternoonLUT() {
  if (!cachedLUT) {
    const data = new Float32Array(LUT_SIZE * LUT_SIZE * LUT_SIZE * 4);
    cachedLUT = new THREE.Data3DTexture(data, LUT_SIZE, LUT_SIZE, LUT_SIZE);
    cachedLUT.format = THREE.RGBAFormat;
    cachedLUT.type = THREE.FloatType;
    cachedLUT.minFilter = THREE.NearestFilter;
    cachedLUT.magFilter = THREE.NearestFilter;
    cachedLUT.wrapS = cachedLUT.wrapT = cachedLUT.wrapR = THREE.ClampToEdgeWrapping;
    cachedLUT.colorSpace = THREE.NoColorSpace;
    cachedLUT.generateMipmaps = false;
    cachedLUT.userData.loaded = false;
  }
  if (!lutLoadPromise && typeof fetch !== 'undefined') {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
    lutLoadPromise = fetch(`${base}lut-afternoon.bin`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => {
        if (!buf || buf.byteLength !== LUT_SIZE * LUT_SIZE * LUT_SIZE * 16) return;
        cachedLUT.image.data.set(new Float32Array(buf));
        cachedLUT.needsUpdate = true;
        cachedLUT.userData.loaded = true;
      })
      .catch(() => {});
  }
  return cachedLUT;
}

const afternoonLUTShader = /* glsl */`
  precision highp sampler3D;
  uniform sampler3D tLUT;
  uniform float uLUTSize;
  uniform float uLUTLoaded;
  uniform float uNight;

  vec3 lutLinearToSRGB(vec3 v) {
    vec3 safeV = max(v, vec3(1e-6));
    return mix(pow(safeV, vec3(0.41666)) * 1.055 - vec3(0.055), v * 12.92, vec3(lessThanEqual(v, vec3(0.0031308))));
  }
  vec3 lutSRGBToLinear(vec3 v) {
    vec3 safeV = max(v * 0.9478672986 + vec3(0.0521327014), vec3(1e-6));
    return mix(pow(safeV, vec3(2.4)), v * 0.0773993808, vec3(lessThanEqual(v, vec3(0.04045))));
  }
  vec3 apply3DLUTTetrahedral(vec3 color, sampler3D lutTex, float lutSize, float lutIntensity) {
    float scale = lutSize - 1.0;
    float texelSize = 1.0 / lutSize;
    vec3 col = lutLinearToSRGB(clamp(color, 0.0, 1.0));
    vec3 rgb = clamp(col, 0.0, 1.0) * scale;
    vec3 p = min(floor(rgb), vec3(scale - 1.0));
    vec3 f = rgb - p;
    vec3 v1 = (p + 0.5) * texelSize;
    vec3 v4 = (p + 1.5) * texelSize;
    vec3 v2, v3, frac;
    if (f.r >= f.g) {
      if (f.g > f.b) { frac = f.rgb; v2 = vec3(v4.x, v1.y, v1.z); v3 = vec3(v4.x, v4.y, v1.z); }
      else if (f.r >= f.b) { frac = f.rbg; v2 = vec3(v4.x, v1.y, v1.z); v3 = vec3(v4.x, v1.y, v4.z); }
      else { frac = f.brg; v2 = vec3(v1.x, v1.y, v4.z); v3 = vec3(v4.x, v1.y, v4.z); }
    } else {
      if (f.b > f.g) { frac = f.bgr; v2 = vec3(v1.x, v1.y, v4.z); v3 = vec3(v1.x, v4.y, v4.z); }
      else if (f.r >= f.b) { frac = f.grb; v2 = vec3(v1.x, v4.y, v1.z); v3 = vec3(v4.x, v4.y, v1.z); }
      else { frac = f.gbr; v2 = vec3(v1.x, v4.y, v1.z); v3 = vec3(v1.x, v4.y, v4.z); }
    }
    vec4 n1 = texture(lutTex, v1);
    vec4 n2 = texture(lutTex, v2);
    vec4 n3 = texture(lutTex, v3);
    vec4 n4 = texture(lutTex, v4);
    vec4 weights = vec4(1.0 - frac.x, frac.x - frac.y, frac.y - frac.z, frac.z);
    vec3 result = weights.x * n1.rgb + weights.y * n2.rgb + weights.z * n3.rgb + weights.w * n4.rgb;
    return lutSRGBToLinear(mix(col, result, lutIntensity));
  }
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 raw = inputColor.rgb;
    vec3 safe = vec3(
      (raw.r >= 0.0 && raw.r < 1e5) ? raw.r : 0.0,
      (raw.g >= 0.0 && raw.g < 1e5) ? raw.g : 0.0,
      (raw.b >= 0.0 && raw.b < 1e5) ? raw.b : 0.0
    );
    vec3 c = clamp(safe, 0.0, 1.0);
    float intensity = uLUTLoaded * mix(1.0, 0.45, uNight);
    outputColor = vec4(apply3DLUTTetrahedral(c, tLUT, uLUTSize, intensity), inputColor.a);
  }`;

class AfternoonLUTEffect extends Effect {
  constructor() {
    super('AfternoonLUT', afternoonLUTShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ['tLUT', new THREE.Uniform(getAfternoonLUT())],
        ['uLUTSize', new THREE.Uniform(LUT_SIZE)],
        ['uLUTLoaded', new THREE.Uniform(0)],
        ['uNight', new THREE.Uniform(0)],
      ]),
    });
  }
}

const AfternoonLUT = forwardRef(function AfternoonLUT(_, ref) {
  const effect = useMemo(() => new AfternoonLUTEffect(), []);
  useFrame(() => {
    const tex = effect.uniforms.get('tLUT').value;
    effect.uniforms.get('uLUTLoaded').value = tex.userData.loaded ? 1 : 0;
    effect.uniforms.get('uNight').value = TOD.night;
  });
  return <primitive ref={ref} object={effect} dispose={null} />;
});

// 低画质：只做 3D LUT 调色
export function EffectsLite() {
  return (
    <EffectComposer multisampling={0}>
      <ToneMapping mode={ToneMappingMode.LINEAR} />
      <AfternoonLUT />
    </EffectComposer>
  );
}

export function Effects() {
  const bloom = useRef();
  const [bloomOn, setBloomOn] = useState(() => TOD.night * 0.36 + TOD.glowMix.value * 0.16 > 0.001);
  const bloomOnRef = useRef(bloomOn);
  useFrame(() => {
    // Summer Afternoon 日间保持无 Bloom 锐利通透（卸载 Bloom 跳过离屏 MipmapBlur Pass），仅黄昏与夜晚微亮
    const intensity = Math.max(0.0, TOD.night * 0.36 + TOD.glowMix.value * 0.16);
    const active = intensity > 0.001;
    if (active !== bloomOnRef.current) {
      bloomOnRef.current = active;
      setBloomOn(active);
    }
    if (bloom.current) bloom.current.intensity = intensity;
  });
  return (
    <EffectComposer multisampling={0}>
      {!isOff('bloom') && bloomOn && (
        <Bloom
          ref={bloom}
          mipmapBlur
          levels={3}
          resolutionScale={0.5}
          luminanceThreshold={1.08}
          luminanceSmoothing={0.25}
          intensity={Math.max(0.0, TOD.night * 0.36 + TOD.glowMix.value * 0.16)}
          radius={0.68}
        />
      )}
      <ToneMapping mode={ToneMappingMode.LINEAR} />
      <AfternoonLUT />
      <SMAA preset={SMAAPreset.LOW} />
    </EffectComposer>
  );
}
