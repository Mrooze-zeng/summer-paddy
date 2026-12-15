import { useEffect, useState } from 'react';
import * as THREE from 'three';

const MAGIC = 'SPBIN001';
const MAGIC_Z = 'SPBIN00Z';
const decoder = new TextDecoder();
const binCache = new Map();

const ARRAY_CTORS = {
  Float32Array,
  Uint16Array,
  Uint32Array,
};

function baseUrl() {
  return (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
}

function makeTypedView(buffer, payloadStart, desc) {
  const Ctor = ARRAY_CTORS[desc.arrayType];
  if (!Ctor) throw new Error(`Unsupported typed array in .bin: ${desc.arrayType}`);
  const length = desc.count * desc.itemSize;
  return new Ctor(buffer, payloadStart + desc.byteOffset, length);
}

function buildGeometryFromEntry(buffer, payloadStart, entry) {
  const geo = new THREE.BufferGeometry();
  if (entry.index) {
    const idxArr = makeTypedView(buffer, payloadStart, entry.index);
    geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
  }
  for (const [name, desc] of Object.entries(entry.attributes)) {
    const arr = makeTypedView(buffer, payloadStart, desc);
    if (name === 'skinIndex') {
      geo.setAttribute(name, new THREE.Uint16BufferAttribute(arr, desc.itemSize));
    } else {
      geo.setAttribute(name, new THREE.BufferAttribute(arr, desc.itemSize));
    }
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

async function parseSpBin(buffer) {
  const magic = decoder.decode(new Uint8Array(buffer, 0, 8));
  if (magic === MAGIC_Z) {
    const stream = new Blob([buffer.slice(8)]).stream().pipeThrough(new DecompressionStream('deflate'));
    return parseSpBin(await new Response(stream).arrayBuffer());
  }
  if (magic !== MAGIC) throw new Error(`Invalid model binary header: ${magic}`);
  const jsonLen = new DataView(buffer, 8, 4).getUint32(0, true);
  const payloadStart = 12 + jsonLen;
  const header = JSON.parse(decoder.decode(new Uint8Array(buffer, 12, jsonLen)));

  const meshes = {};
  for (const entry of header.meshes) {
    meshes[entry.name] = buildGeometryFromEntry(buffer, payloadStart, entry);
  }

  let clips = null;
  if (header.bones && header.clips) {
    clips = header.clips.map((clipDef) => {
      const times = makeTypedView(buffer, payloadStart, clipDef.times);
      const tracks = clipDef.tracks.map((tr) => {
        const vals = makeTypedView(buffer, payloadStart, tr);
        const TrackCtor = tr.prop === 'quaternion' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
        return new TrackCtor(`${tr.bone}.${tr.prop}`, times, vals);
      });
      return new THREE.AnimationClip(clipDef.name, clipDef.duration, tracks);
    });
  }

  return { header, meshes, clips };
}

function fetchSpBin(relPath) {
  if (binCache.has(relPath)) return binCache.get(relPath);
  const promise = fetch(`${baseUrl()}${relPath}`)
    .then((res) => {
      if (!res.ok) throw new Error(`Failed to load ${relPath}: HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then((buf) => parseSpBin(buf))
    .catch((err) => {
      binCache.delete(relPath);
      throw err;
    });
  binCache.set(relPath, promise);
  return promise;
}

/** 加载并缓存 Blender 导出的二进制 .bin 模型包，按名称索引其 BufferGeometry。 */
export function loadModelPack(relPath) {
  return fetchSpBin(relPath).then((pack) => pack.meshes);
}

/** 加载骨骼与动作数据来自 .bin 的角色包，并提供 instantiate() 工厂构建 SkinnedMesh 骨架实例。 */
export function loadCharacterBin(relPath = 'models/character.bin') {
  return fetchSpBin(relPath).then(({ header, meshes, clips }) => ({
    animations: clips || [],
    instantiate() {
      const root = new THREE.Group();
      root.name = 'character_root';
      const bones = header.bones.map((b) => {
        const bone = new THREE.Bone();
        bone.name = b.name;
        bone.position.fromArray(b.position);
        bone.quaternion.fromArray(b.quaternion).normalize();
        bone.scale.fromArray(b.scale);
        return bone;
      });
      const roots = [];
      header.bones.forEach((b, i) => {
        if (b.parent < 0) roots.push(bones[i]);
        else bones[b.parent].add(bones[i]);
      });
      roots.forEach((rb) => root.add(rb));
      root.updateMatrixWorld(true);

      const skeleton = new THREE.Skeleton(bones);
      skeleton.calculateInverses();

      const meshMap = new Map();
      for (const [name, geo] of Object.entries(meshes)) {
        const sm = new THREE.SkinnedMesh(geo);
        sm.name = name;
        sm.bind(skeleton, new THREE.Matrix4());
        meshMap.set(name, sm);
        root.add(sm);
      }
      return { root, meshes: meshMap, skeleton };
    },
  }));
}

let preloadPromise = null;

/** 预加载全部 .bin 模型资源包，并返回等待全部资源就绪的 Promise。 */
export function preloadModelPacks() {
  if (!preloadPromise) {
    preloadPromise = Promise.all([
      loadModelPack('models/props.bin'),
      loadModelPack('models/creatures.bin'),
      loadModelPack('models/foliage_props.bin'),
      loadCharacterBin('models/character.bin'),
    ]).catch((err) => {
      preloadPromise = null;
      throw err;
    });
  }
  return preloadPromise;
}

export function useModelPack(relPath) {
  const [meshes, setMeshes] = useState(null);
  useEffect(() => {
    let alive = true;
    loadModelPack(relPath)
      .then((m) => { if (alive) setMeshes(m); })
      .catch(() => {});
    return () => { alive = false; };
  }, [relPath]);
  return meshes;
}
