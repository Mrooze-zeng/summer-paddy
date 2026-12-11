import { forwardRef, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { TOD } from '../lib/palette.js';
import * as THREE from 'three';
import { Effect, EffectAttribute, BlendFunction, ToneMappingMode } from 'postprocessing';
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
  uniform float uLite;

  vec3 lutLinearToSRGB(vec3 v) {
    return mix(pow(max(v, vec3(0.0)), vec3(0.41666)) * 1.055 - vec3(0.055), v * 12.92, vec3(lessThanEqual(v, vec3(0.0031308))));
  }
  vec3 lutSRGBToLinear(vec3 v) {
    return mix(pow(max(v * 0.9478672986 + vec3(0.0521327014), vec3(0.0)), vec3(2.4)), v * 0.0773993808, vec3(lessThanEqual(v, vec3(0.04045))));
  }
  vec3 afRgb2Hsv(vec3 c) {
    vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    float e = 1.0e-10;
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
  }
  vec3 afHsv2Rgb(vec3 c) {
    vec3 rgb = clamp(abs(mod(c.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
    return c.z * mix(vec3(1.0), rgb, c.y);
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
  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    vec3 c = max(inputColor.rgb, vec3(0.0));
    if (uLite < 0.5 && depth < 0.9992) {
      float dist = -getViewZ(depth);
      float fogDist = clamp((dist - 70.0) / 360.0, 0.0, 1.0) * (1.0 - 0.88 * uNight);
      vec3 hsv = afRgb2Hsv(c);
      hsv.z = max(hsv.z, mix(hsv.z, 0.72, fogDist * 0.55));
      hsv.y = mix(hsv.y, 0.24, fogDist * 0.55);
      c = afHsv2Rgb(hsv);
    }
    c = c / (1.0 + 0.14 * max(c - 0.88, vec3(0.0)));
    float intensity = uLUTLoaded * mix(0.95, 0.42, uNight);
    outputColor = vec4(apply3DLUTTetrahedral(c, tLUT, uLUTSize, intensity), inputColor.a);
  }`;

class AfternoonLUTEffect extends Effect {
  constructor({ lite = false } = {}) {
    super('AfternoonLUT', afternoonLUTShader, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map([
        ['tLUT', new THREE.Uniform(getAfternoonLUT())],
        ['uLUTSize', new THREE.Uniform(LUT_SIZE)],
        ['uLUTLoaded', new THREE.Uniform(0)],
        ['uNight', new THREE.Uniform(0)],
        ['uLite', new THREE.Uniform(lite ? 1 : 0)],
      ]),
    });
  }
}

const AfternoonLUT = forwardRef(function AfternoonLUT({ lite = false }, ref) {
  const effect = useMemo(() => new AfternoonLUTEffect({ lite }), [lite]);
  useFrame(() => {
    const tex = effect.uniforms.get('tLUT').value;
    effect.uniforms.get('uLUTLoaded').value = tex.userData.loaded ? 1 : 0;
    effect.uniforms.get('uNight').value = TOD.night;
  });
  return <primitive ref={ref} object={effect} dispose={null} />;
});

// 低画质：只做 3D LUT 调色（不做深度雾，手机也跑得动）
export function EffectsLite() {
  return (
    <EffectComposer multisampling={0}>
      <ToneMapping mode={ToneMappingMode.LINEAR} />
      <AfternoonLUT lite />
    </EffectComposer>
  );
}

export function Effects() {
  const bloom = useRef();
  useFrame(() => {
    if (bloom.current) bloom.current.intensity = Math.max(0.05, TOD.bloom * 0.45);
  });
  return (
    <EffectComposer multisampling={0}>
      {!isOff('bloom') && <Bloom ref={bloom} mipmapBlur luminanceThreshold={1.0} luminanceSmoothing={0.3} intensity={0.34} radius={0.78} />}
      <ToneMapping mode={ToneMappingMode.LINEAR} />
      <AfternoonLUT />
      <SMAA />
    </EffectComposer>
  );
}
