import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PALETTE, sunDir, mulberry } from '../lib/palette.js';

const skyVertex = /* glsl */`
  varying vec3 vDir;
  void main(){
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;

const skyFragment = /* glsl */`
  uniform vec3 uZenith, uMid, uHorizon, uSun, uSunDir;
  varying vec3 vDir;
  void main(){
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    // 地平线暖杏色 → 浅天蓝 → 天顶蓝，经过中间色避免混出灰紫
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.18, h));
    col = mix(col, uZenith, smoothstep(0.12, 0.7, h));
    col = mix(col, uHorizon * 0.95, smoothstep(0.0, -0.15, d.y));
    float s = max(dot(d, uSunDir), 0.0);
    col += uSun * pow(s, 900.0) * 6.0;   // 太阳盘
    col += uSun * pow(s, 18.0) * 0.45;   // 光晕
    col += vec3(1.0, 0.7, 0.4) * pow(s, 4.0) * 0.18 * (1.0 - h);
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
    uSunDir: { value: sunDir },
  }), []);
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

// 蓬松积云：多个球体拼成一朵，缓慢向东飘
export function Clouds() {
  const clouds = useMemo(() => {
    const rand = mulberry(7);
    return Array.from({ length: 16 }, (_, i) => {
      const n = 6 + Math.floor(rand() * 7);
      const puffs = Array.from({ length: n }, () => {
        const s = 8 + rand() * 12;
        return { s, x: (rand() - 0.5) * n * 9, y: rand() * 6, z: (rand() - 0.5) * 14 };
      });
      const ang = rand() * Math.PI * 2;
      const r = 320 + rand() * 260;
      return {
        key: i, puffs,
        pos: [Math.cos(ang) * r, 110 + rand() * 90, Math.sin(ang) * r],
        rot: rand() * Math.PI,
        speed: 1.2 + rand() * 1.5,
      };
    });
  }, []);

  const group = useRef();
  useFrame((_, dt) => {
    group.current.children.forEach((c, i) => {
      c.position.x += clouds[i].speed * dt;
      if (c.position.x > 650) c.position.x = -650;
    });
  });

  return (
    <group ref={group}>
      {clouds.map((c) => (
        <group key={c.key} position={c.pos} rotation-y={c.rot}>
          {c.puffs.map((p, j) => (
            <mesh key={j} position={[p.x, p.y, p.z]} scale={[p.s, p.s * 0.8, p.s]}>
              <icosahedronGeometry args={[1, 2]} />
              <meshLambertMaterial color="#ffffff" emissive="#ffd9b5" emissiveIntensity={0.35} fog={false} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
