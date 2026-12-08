import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FIELD, heightAt, dikeFactor, outsideField, fbm, smoothstep } from '../lib/world.js';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { withSeasonTerrain } from '../lib/seasonShader.js';
import { SU } from '../lib/seasons.js';
import { useFrame } from '@react-three/fiber';
import { roadQuery, riverQuery, ROAD, RIVER } from '../lib/corridor.js';
import { forestDensity } from '../lib/forest.js';

function buildTerrainGeometry() {
  const size = 760, seg = 380;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const grass = new Float32Array(pos.count); // 1 = 草地（随季节变色），0 = 泥地 / 碎石 / 卵石

  const mud = new THREE.Color('#6b5a3a');
  const dikeGrass = new THREE.Color('#7fa33f');
  const grassA = new THREE.Color('#8db04a');
  const grassB = new THREE.Color('#b8b85a');
  const far = new THREE.Color('#86a3a6'); // 远山偏蓝：空气透视
  const gravel = new THREE.Color('#a39478');   // 路肩碎石
  const pebble = new THREE.Color('#a8a293');   // 河岸卵石
  const riverBed = new THREE.Color('#6b6a55'); // 河床
  const c = new THREE.Color();
  const outside = new THREE.Color();

  // 把网格往中心压缩：稻田附近顶点更密，田埂边缘更清晰
  const squeeze = (v) => Math.sign(v) * Math.pow(Math.abs(v) / (size / 2), 1.6) * (size / 2);

  for (let i = 0; i < pos.count; i++) {
    const x = squeeze(pos.getX(i)), z = squeeze(pos.getZ(i));
    pos.setXYZ(i, x, heightAt(x, z), z);

    const out = outsideField(x, z);
    c.copy(mud).lerp(dikeGrass, dikeFactor(x, z));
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
    grass[i] = Math.max(out, dikeFactor(x, z)) * (1 - gravelK) * (1 - pebbleK);
    if (vd < RIVER.half) c.lerp(riverBed, smoothstep(RIVER.half, RIVER.half * 0.4, vd));
    let v = 0.9 + fbm(x * 0.4, z * 0.4, 2) * 0.2;
    // 烘焙的环境光遮蔽：田埂坡脚、树下更暗（比屏幕空间 AO 便宜也更稳定）
    const dk = dikeFactor(x, z);
    v *= 1 - 0.35 * (1 - out) * (dk > 0 && dk < 0.6 ? Math.sin((dk / 0.6) * Math.PI) : 0);
    // 树林下的地面更暗一些，远看能分出林地和草坡
    if (out > 0.5) v *= 1 - 0.28 * forestDensity(x, z, pos.getY(i)) * smoothstep(5, 12, Math.min(rd - ROAD.half, vd - RIVER.half));
    for (const c of LAYOUT.colliders) {
      const d = Math.hypot(x - c.x, z - c.z) / (c.r * 5 + 1.5);
      if (d < 1) v *= 1 - 0.45 * (1 - d) * (1 - d);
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
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

// 田埂上的小草丛
export function DikeTufts({ count = 16000 }) {
  const ref = useRef();
  const material = useMemo(() => new THREE.MeshLambertMaterial({ color: '#8fb04a' }), []);
  useFrame(() => material.color.copy(SU.tufts)); // 田埂小草随季节变色，冬天覆雪发白
  const geometry = useMemo(() => {
    const g = new THREE.ConeGeometry(0.03, 0.26, 3);
    g.translate(0, 0.13, 0);
    return g;
  }, []);

  useLayoutEffect(() => {
    const rand = mulberry(11);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const s = new THREE.Vector3(), p = new THREE.Vector3();
    let n = 0;
    for (let tries = 0; n < count && tries < count * 20; tries++) {
      const x = (rand() * 2 - 1) * FIELD.half, z = (rand() * 2 - 1) * FIELD.half;
      if (dikeFactor(x, z) < 0.95) continue;
      q.setFromEuler(e.set((rand() - 0.5) * 0.6, rand() * 6, (rand() - 0.5) * 0.6));
      s.setScalar(0.6 + rand() * 0.9);
      p.set(x, heightAt(x, z) - 0.02, z);
      ref.current.setMatrixAt(n++, m.compose(p, q, s));
    }
    ref.current.count = n;
    ref.current.instanceMatrix.needsUpdate = true;
  }, [count]);

  return (
    <instancedMesh ref={ref} args={[geometry, material, count]} />
  );
}
