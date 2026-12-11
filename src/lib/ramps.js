import * as THREE from 'three';

let cachedRamp = null;

/** 共享 Summer Afternoon 色带纹理 ramps.png（100 行调色带，线性解码后采样）。 */
export function getRampTexture() {
  if (cachedRamp) return cachedRamp;
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const loader = new THREE.TextureLoader();
  const tex = loader.load(`${base}ramps.png`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  cachedRamp = tex;
  return cachedRamp;
}
