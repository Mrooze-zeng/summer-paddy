import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const packCache = new Map();
const ID = new THREE.Matrix4();

function baseUrl() {
  return (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
}

/** 加载并缓存 Blender 导出的 GLB 模型包，按名称索引其 BufferGeometry（已应用节点世界变换）。 */
export function loadModelPack(relPath) {
  if (packCache.has(relPath)) return packCache.get(relPath);
  const promise = loader.loadAsync(`${baseUrl()}${relPath}`).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    const meshes = {};
    gltf.scene.traverse((child) => {
      if (!child.isMesh || !child.geometry) return;
      const geo = child.geometry;
      if (!child.matrixWorld.equals(ID)) {
        geo.applyMatrix4(child.matrixWorld);
      }
      meshes[child.name] = geo;
    });
    return meshes;
  });
  packCache.set(relPath, promise);
  return promise;
}

/** 预加载全部 Blender 资源包，减少进入场景瞬间的等待。 */
export function preloadModelPacks() {
  loadModelPack('models/props.glb');
  loadModelPack('models/creatures.glb');
  loadModelPack('models/foliage_props.glb');
}

export function useModelPack(relPath) {
  const [meshes, setMeshes] = useState(null);
  useEffect(() => {
    let alive = true;
    loadModelPack(relPath).then((m) => {
      if (alive) setMeshes(m);
    });
    return () => { alive = false; };
  }, [relPath]);
  return meshes;
}
