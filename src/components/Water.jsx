import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELD } from '../lib/world.js';
import { PALETTE, TOD, sunDir } from '../lib/palette.js';
import { store } from '../store.js';
import { CLOUD_SHADOW_GLSL } from '../lib/cloudShadow.js';
import { SU } from '../lib/seasons.js';
import { WU } from '../lib/weather.js';
import { SY } from '../lib/style.js';

const vertexShader = /* glsl */`
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */`
  uniform float uTime;
  uniform vec3 uSunDir, uZenith, uMid, uHorizon, uSun, uMud;
  uniform float uIce;
  uniform float uRain;
  uniform float uAfternoon;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  ${CLOUD_SHADOW_GLSL}
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y);
  }
  float wave(vec2 p){
    return n(p*1.3 + vec2(uTime*0.4, uTime*0.25)) + n(p*2.7 - vec2(uTime*0.3, -uTime*0.5))*0.5;
  }
  void main(){
    vec2 p = vWorld.xz;
    float e = 0.15;
    float a = wave(p);
    vec3 N = normalize(vec3((a - wave(p + vec2(e, 0.0))) * 0.35, 1.0, (a - wave(p + vec2(0.0, e))) * 0.35));
    vec3 vDiff = cameraPosition - vWorld;
    vec3 V = vDiff / max(length(vDiff), 1e-4);
    vec3 R = reflect(-V, N);
    float fres = pow(max(1.0 - max(dot(N, V), 0.0), 1e-4), 4.0);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.18, R.y));
    sky = mix(sky, uZenith, smoothstep(0.12, 0.7, R.y));
    vec3 col = mix(uMud, sky * mix(vec3(1.0, 0.95, 0.85), vec3(0.92, 0.98, 1.0), uAfternoon), 0.28 + fres * 0.56);
    float shade = cloudShadow(vWorld.xz, uTime);
    col *= mix(1.0, shade, 0.55);
    // 水平海面/水面亮波纹线，呈现 Summer Afternoon 的晴朗水光质感
    float waveGlint = smoothstep(1.10, 1.30, a) * (1.0 - uIce);
    col += vec3(0.95, 0.98, 1.0) * waveGlint * 0.22 * uAfternoon * shade;
    col += uSun * pow(max(dot(R, uSunDir), 1e-4), 220.0) * mix(2.8, 0.32, uAfternoon) * smoothstep(0.8, 1.0, shade);

    // 冬天结冰：白蓝色冰面、细裂纹、斑驳的积雪，几乎不反光
    vec2 ip = vWorld.xz;
    float crack = smoothstep(0.035, 0.0, abs(n(ip * 0.9) - 0.5)) + smoothstep(0.03, 0.0, abs(n(ip * 2.3 + 5.0) - 0.5)) * 0.6;
    vec3 ice = mix(vec3(0.70, 0.80, 0.88), vec3(0.88, 0.93, 0.97), n(ip * 0.25));
    ice -= crack * 0.12;
    ice = mix(ice, vec3(0.94, 0.95, 0.98), smoothstep(0.5, 0.72, n(ip * 0.18 + 3.0)));
    ice *= 0.75 + 0.25 * shade;

    // 下雨：水面上此起彼伏的小涟漪
    if (uRain > 0.01) {
      vec2 rp = vWorld.xz * 1.6;
      for (int L = 0; L < 2; L++) {
        vec2 q = rp + float(L) * 0.5;
        vec2 cell = floor(q), fr = fract(q) - 0.5;
        float rh = h(cell + float(L) * 13.0);
        float tt = fract(uTime * 0.9 + rh);
        vec2 c0 = (vec2(h(cell + 3.1), h(cell + 7.7)) - 0.5) * 0.5;
        float rr = length(fr - c0);
        float ring = smoothstep(0.04, 0.0, abs(rr - tt * 0.45)) * (1.0 - tt) * step(rh, uRain);
        col += vec3(0.55, 0.6, 0.68) * ring * 0.4 * (1.0 - uIce);
      }
    }
    col = mix(col, ice, uIce);
    gl_FragColor = vec4(col, mix(0.9, 1.0, uIce));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export function Water() {
  const material = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      fog: true,
      depthWrite: false,
      vertexShader,
      fragmentShader,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    });
    // 共享配色在合并之后挂上，才能随时间段一起变化
    Object.assign(m.uniforms, {
      uSunDir: { value: sunDir },
      uZenith: { value: PALETTE.zenith },
      uMid: { value: PALETTE.skyMid },
      uHorizon: { value: PALETTE.horizon },
      uSun: { value: PALETTE.sun },
      uMud: { value: PALETTE.waterMud },
      uCsStrength: TOD.cloudShadow,
      uIce: SU.ice,
      uRain: WU.rain,
      uAfternoon: SY.a,
    });
    return m;
  }, []);

  useFrame(({ clock }) => { material.uniforms.uTime.value = clock.elapsedTime; });

  const size = FIELD.half * 2 + 2;
  return (
    <mesh position-y={FIELD.water} rotation-x={-Math.PI / 2} material={material}>
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}

// 涟漪 + 水花对象池：角色在水里走、跳时调用 store.spawnRipple(x, z, splash)
export function Ripples({ pool = 24, drops = 90 }) {
  const refs = useRef([]);
  const life = useRef(new Float32Array(pool));
  const next = useRef(0);
  const dropRefs = useRef([]);
  const dropState = useRef(Array.from({ length: drops }, () => ({ v: new THREE.Vector3(), alive: false, y: 0 })));
  const nextDrop = useRef(0);
  const geometry = useMemo(() => {
    const g = new THREE.RingGeometry(0.85, 1, 40);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const dropGeo = useMemo(() => new THREE.SphereGeometry(0.03, 6, 4), []);

  useEffect(() => {
    store.spawnRipple = (x, z, splash = 1, y = FIELD.water) => {
      const i = next.current++ % pool;
      const m = refs.current[i];
      m.position.set(x, y + 0.01, z);
      m.visible = true;
      life.current[i] = 1;
      const n = Math.round(4 * splash);
      for (let k = 0; k < n; k++) {
        const j = nextDrop.current++ % drops;
        const d = dropRefs.current[j], st = dropState.current[j];
        const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 1.2;
        d.position.set(x, y + 0.05, z);
        st.y = y;
        st.v.set(Math.cos(a) * sp, 1.6 + Math.random() * 1.6 * splash, Math.sin(a) * sp);
        st.alive = true;
        d.visible = true;
      }
    };
    return () => { store.spawnRipple = () => {}; };
  }, [pool, drops]);

  useFrame((_, dt) => {
    refs.current.forEach((m, i) => {
      if (!m.visible) return;
      const l = (life.current[i] -= dt * 0.9);
      if (l <= 0) { m.visible = false; return; }
      m.scale.setScalar(0.2 + (1 - l) * 1.4);
      m.material.opacity = l * 0.55;
    });
    dropRefs.current.forEach((d, j) => {
      const st = dropState.current[j];
      if (!st.alive) return;
      st.v.y -= 9.8 * dt;
      d.position.addScaledVector(st.v, dt);
      if (d.position.y < st.y) { st.alive = false; d.visible = false; }
    });
  });

  return (
    <>
      {Array.from({ length: pool }, (_, i) => (
        <mesh key={i} ref={(el) => (refs.current[i] = el)} geometry={geometry} visible={false}>
          <meshBasicMaterial color="#fff6e0" transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
      {Array.from({ length: drops }, (_, i) => (
        <mesh key={'d' + i} ref={(el) => (dropRefs.current[i] = el)} geometry={dropGeo} visible={false}>
          <meshBasicMaterial color="#fffaf0" transparent opacity={0.8} />
        </mesh>
      ))}
    </>
  );
}
