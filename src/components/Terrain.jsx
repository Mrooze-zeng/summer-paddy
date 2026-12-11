import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FIELD, heightAt, dikeT, outsideField, fbm, smoothstep } from '../lib/world.js';
import { mulberry } from '../lib/palette.js';
import { LAYOUT } from '../lib/layout.js';
import { withSeasonTerrain } from '../lib/seasonShader.js';
import { SU, SEASON } from '../lib/seasons.js';
import { SY } from '../lib/style.js';
import { useFrame } from '@react-three/fiber';
import { roadQuery, riverQuery, ROAD, RIVER } from '../lib/corridor.js';
import { forestDensity } from '../lib/forest.js';

function buildTerrainGeometry() {
  const size = 760, seg = 460;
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

  // 顶点分布：稻田（±78 米）内均匀加密到约 0.55 米一格，田埂的圆润截面才能表现出来；
  // 田外间距逐渐放大，到地形边缘约 6 米一格
  const half = seg / 2, inner = 142, innerSize = 78, outerSegs = half - inner, outerSize = size / 2 - innerSize;
  const step0 = innerSize / inner, grow = (outerSize - step0 * outerSegs) / (outerSegs * outerSegs);
  const squeeze = (v) => {
    const j = Math.abs(v) / (size / 2) * half;
    const out = j <= inner ? j * step0 : innerSize + step0 * (j - inner) + grow * (j - inner) ** 2;
    return Math.sign(v) * out;
  };

  for (let i = 0; i < pos.count; i++) {
    const x = squeeze(pos.getX(i)), z = squeeze(pos.getZ(i));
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
export function DikeTufts({ count = 30000 }) {
  const ref = useRef();
  const material = useMemo(() => new THREE.MeshLambertMaterial({ color: '#8fb04a', side: THREE.DoubleSide }), []);
  const afTuft = useMemo(() => new THREE.Color('#6aa884'), []);
  useFrame(() => {
    material.color.copy(SU.tufts);
    const af = SY.a.value * (1 - SU.snow.value) * (SEASON.current === 'autumn' ? 0.25 : 1);
    if (af > 0.001) material.color.lerp(afTuft, af * 0.8);
  }); // 田埂小草随季节和午后画风变色
  const geometry = useMemo(() => {
    // 一小丛草：几片向外散开的细长叶片（比圆锥自然）
    const pos = [];
    const blades = 5;
    for (let i = 0; i < blades; i++) {
      const a = (i / blades) * Math.PI * 2 + i * 0.7, lean = 0.07 + (i % 3) * 0.04, h = 0.24 + (i % 2) * 0.1, w = 0.022;
      const cx = Math.cos(a), cz = Math.sin(a), px = -cz * w, pz = cx * w;
      pos.push(-px, 0, -pz, px, 0, pz, cx * lean, h, cz * lean);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, []);

  useLayoutEffect(() => {
    const rand = mulberry(11);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    let n = 0;
    for (let tries = 0; n < count && tries < count * 20; tries++) {
      const x = (rand() * 2 - 1) * FIELD.half, z = (rand() * 2 - 1) * FIELD.half;
      const t = dikeT(x, z);
      if (t > 1.02) continue;
      // 埂顶小路上少，坡上和水边多；水边的更高、往外倒
      const edge = smoothstep(0.35, 0.9, t);
      if (rand() > 0.18 + 0.82 * edge) continue;
      const lean = 0.3 + edge * 0.5;
      q.setFromEuler(e.set((rand() - 0.5) * lean, rand() * 6, (rand() - 0.5) * lean));
      const sc = 0.85 + rand() * 0.9;
      s.set(sc, sc * (0.8 + edge * 0.9 + rand() * 0.5), sc);
      p.set(x, heightAt(x, z) - 0.02, z);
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
