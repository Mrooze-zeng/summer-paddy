import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FIELD, heightAt, dikeT, outsideField, fbm, smoothstep, TERRAIN_GRID, terrainSqueeze } from '../lib/world.js';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { withSeasonTerrain } from '../lib/seasonShader.js';
import { windUniforms } from '../lib/materials.js';
import { SU } from '../lib/seasons.js';
import { WU } from '../lib/weather.js';
import { SY } from '../lib/style.js';
import { useFrame } from '@react-three/fiber';
import { roadQuery, riverQuery, ROAD, RIVER } from '../lib/corridor.js';
import { forestDensity } from '../lib/forest.js';

function buildTerrainGeometry() {
  const { size, seg } = TERRAIN_GRID;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const grass = new Float32Array(pos.count); // 1 = 草地（随季节变色），0 = 泥地 / 碎石 / 卵石

  const mud = new THREE.Color('#6b5a3a');
  const dikeGrass = new THREE.Color('#77993b');
  const dikeGrass2 = new THREE.Color('#99ad4c');  // 偏黄的杂草
  const dikeGrass3 = new THREE.Color('#5f8a36');  // 偏深的草
  const dikePath = new THREE.Color('#8f7f58');    // 埂顶踩出来的土路
  const wetMud = new THREE.Color('#4f4532');      // 坡脚湿泥
  const grassA = new THREE.Color('#8db04a');
  const grassB = new THREE.Color('#b8b85a');
  const far = new THREE.Color('#86a3a6'); // 远山偏蓝：空气透视
  const gravel = new THREE.Color('#a39478');   // 路肩碎石
  const pebble = new THREE.Color('#a8a293');   // 河岸卵石
  const riverBed = new THREE.Color('#6b6a55'); // 河床
  const c = new THREE.Color();
  const outside = new THREE.Color();
  const tmpC = new THREE.Color();

  const aoColliders = LAYOUT.colliders.map((col) => {
    const r = col.r * 5 + 1.5;
    return { x: col.x, z: col.z, r, r2: r * r, invR: 1 / r };
  });

  for (let i = 0; i < pos.count; i++) {
    const x = terrainSqueeze(pos.getX(i)), z = terrainSqueeze(pos.getZ(i));
    pos.setXYZ(i, x, heightAt(x, z), z);

    const out = outsideField(x, z);
    // 田埂：草色有深浅杂斑，埂顶断断续续露出踩实的土路，坡脚是一圈湿泥
    const dt = out < 1 ? dikeT(x, z) : 9;
    const dkf = 1 - smoothstep(0.55, 1, dt);
    const gn = fbm(x * 0.35 + 11, z * 0.35, 3);
    tmpC.copy(dikeGrass).lerp(dikeGrass2, smoothstep(0.46, 0.62, gn)).lerp(dikeGrass3, smoothstep(0.42, 0.3, gn) * 0.85);
    const pathK = (1 - smoothstep(0.2, 0.55, dt)) * smoothstep(0.33, 0.45, fbm(x * 0.18 - 4, z * 0.18 + 9, 3)) * 0.95;
    tmpC.lerp(dikePath, pathK);
    c.copy(mud).lerp(wetMud, smoothstep(1.45, 0.95, dt)).lerp(tmpC, dkf);
    outside.copy(grassA).lerp(grassB, smoothstep(0.35, 0.7, fbm(x * 0.05, z * 0.05, 3)));
    outside.lerp(far, smoothstep(140, 320, Math.hypot(x, z)));
    c.lerp(outside, out);
    // 公路路肩、河岸卵石滩、河床
    const rd = roadQuery(x, z).d;
    const gravelK = smoothstep(ROAD.half + 1.6, ROAD.half + 0.6, rd);
    if (rd < ROAD.half + 1.6) c.lerp(gravel, gravelK);
    const vd = riverQuery(x, z).d;
    const pebbleK = smoothstep(RIVER.half + 2.4, RIVER.half + 1.2, vd);
    if (vd < RIVER.half + 2.4) c.lerp(pebble, pebbleK);
    grass[i] = Math.max(out, dkf * (1 - pathK * 0.8)) * (1 - gravelK) * (1 - pebbleK);
    if (vd < RIVER.half) c.lerp(riverBed, smoothstep(RIVER.half, RIVER.half * 0.4, vd));
    let v = 0.9 + fbm(x * 0.4, z * 0.4, 2) * 0.2;
    // 烘焙的环境光遮蔽：田埂坡脚、树下更暗（比屏幕空间 AO 便宜也更稳定）
    const dk = dkf;
    v *= 1 - 0.35 * (1 - out) * (dk > 0 && dk < 0.6 ? Math.sin((dk / 0.6) * Math.PI) : 0);
    // 树林下的地面更暗一些，远看能分出林地和草坡
    if (out > 0.5) v *= 1 - 0.28 * forestDensity(x, z, pos.getY(i)) * smoothstep(5, 12, Math.min(rd - ROAD.half, vd - RIVER.half));
    for (let k = 0; k < aoColliders.length; k++) {
      const col = aoColliders[k];
      const dx = x - col.x;
      if (dx <= -col.r || dx >= col.r) continue;
      const dz = z - col.z;
      if (dz <= -col.r || dz >= col.r) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 >= col.r2) continue;
      const u = 1 - Math.sqrt(d2) * col.invR;
      v *= 1 - 0.45 * u * u;
    }
    colors[i * 3] = c.r * v; colors[i * 3 + 1] = c.g * v; colors[i * 3 + 2] = c.b * v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aGrass', new THREE.BufferAttribute(grass, 1));
  geo.computeVertexNormals();
  return geo;
}

export function Terrain() {
  const geometry = useMemo(buildTerrainGeometry, []);
  const material = useMemo(() => withSeasonTerrain(new THREE.MeshLambertMaterial({ vertexColors: true })), []);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

// 田埂上的小草丛（随四季变色、生长高度、枯萎稀疏、风吹摆动、冬日覆雪）
export function DikeTufts({ count = 11000 }) {
  const ref = useRef();
  const material = useMemo(() => {
    const m = new THREE.MeshLambertMaterial({ color: '#8fb04a', side: THREE.DoubleSide });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uTime: windUniforms.uTime,
        uWind: WU.wind,
        uGrow: SU.tuftGrow,
        uDensity: SU.tuftDensity,
        uSnow: SU.snow,
      });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime, uWind, uGrow, uDensity;
          varying float vT;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float tuftSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          vT = clamp(transformed.y / 0.35, 0.0, 1.0);
          if (tuftSeed > uDensity) {
            transformed = vec3(0.0);
          } else {
            transformed.y *= uGrow;
            float sway = sin(uTime * 2.1 + instanceMatrix[3].x * 0.45 + instanceMatrix[3].z * 0.35) * 0.055 * uWind * uGrow * vT * vT;
            transformed.x += sway;
            transformed.z += sway * 0.6;
          }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSnow;\nvarying float vT;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float baseAO = mix(mix(0.68, 0.84, uSnow), 1.0, smoothstep(0.0, 0.35, vT));
          diffuseColor.rgb *= baseAO;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.97), uSnow * smoothstep(0.28, 0.88, vT));`);
    };
    m.customProgramCacheKey = () => 'dikeTuftsSeasonal';
    return m;
  }, []);
  const afTuft = useMemo(() => new THREE.Color('#6aa884'), []);
  useFrame(() => {
    material.color.copy(SU.tufts);
    const af = SY.a.value * SU.greenShift.value;
    if (af > 0.001) material.color.lerp(afTuft, af * 0.78);
  });
  const geometry = useMemo(() => {
    // 一小丛草：几片向外散开的细长叶片（比圆锥自然）
    const pos = [];
    const blades = 4;
    for (let i = 0; i < blades; i++) {
      const a = (i / blades) * Math.PI * 2 + i * 0.7, lean = 0.08 + (i % 3) * 0.04, h = 0.28 + (i % 2) * 0.1, w = 0.028;
      const cx = Math.cos(a), cz = Math.sin(a), px = -cz * w, pz = cx * w;
      pos.push(-px, 0, -pz, px, 0, pz, cx * lean, h, cz * lean);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, []);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  useLayoutEffect(() => {
    const rand = mulberry(11);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    let n = 0;
    for (let tries = 0; n < count && tries < count * 20; tries++) {
      const x = (rand() * 2 - 1) * FIELD.half, z = (rand() * 2 - 1) * FIELD.half;
      const t = dikeT(x, z);
      if (t > 0.86) continue;
      // 埂顶小路上少，坡上多；坡度边界内收避免草丛悬空在田埂陡边之外
      const edge = smoothstep(0.32, 0.82, t);
      if (rand() > 0.20 + 0.80 * edge) continue;
      const lean = 0.15 + edge * 0.22;
      q.setFromEuler(e.set((rand() - 0.5) * lean, rand() * 6, (rand() - 0.5) * lean));
      const sc = 0.85 + rand() * 0.85;
      s.set(sc, sc * (0.85 + edge * 0.7 + rand() * 0.45), sc);
      // 下沉 5.5cm 并与周围最小地面采样取低值，确保在倾斜或曲面地形上始终扎根地面不悬空
      const hC = heightAt(x, z);
      const hMin = Math.min(hC, heightAt(x + 0.12, z), heightAt(x - 0.12, z), heightAt(x, z + 0.12), heightAt(x, z - 0.12));
      p.set(x, hMin - 0.05, z);
      ref.current.setMatrixAt(n, m.compose(p, q, s));
      const tone = 0.88 + rand() * 0.4;
      ref.current.setColorAt(n++, col.setRGB(tone, tone * (0.95 + rand() * 0.1), tone * 0.9));
    }
    ref.current.count = n;
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [count]);

  return (
    <instancedMesh ref={ref} args={[geometry, material, count]} />
  );
}
