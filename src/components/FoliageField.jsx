import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { createFoliageMaterial } from '../lib/foliage.js';
import { updateTiles, disposeTiles } from '../lib/chunks.js';
import { store } from '../store.js';

// 分块渲染的植被（稻子、草地、芦苇共用）：每块一个网格，按镜头距离切换细节层级、抽稀远处的实例
//   data：lib/chunks.js 的 buildTiles() 结果
//   kind / stiff：叶片着色器的季节配色和硬度
//   keep(d)：距离 d 处保留的实例比例
export const FoliageField = memo(function FoliageField({ data, kind, stiff = 1, keep, name }) {
  const camera = useThree((s) => s.camera);
  const material = useMemo(() => createFoliageMaterial({ kind, stiff }), [kind, stiff]);
  const meshes = useRef([]);

  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    material.uniforms.uPlayer.value.copy(store.player.pos);
    updateTiles(data, meshes.current, camera, keep);
  });
  useEffect(() => () => disposeTiles(data), [data]);
  useEffect(() => () => material.dispose(), [material]);

  return (
    <group name={name}>
      {data.tiles.map((t, i) => (
        <mesh
          key={i}
          ref={(m) => {
            meshes.current[i] = m;
            if (m && (!m.geometry || !t.geos.includes(m.geometry))) m.geometry = t.geos[0];
          }}
          material={material}
        />
      ))}
    </group>
  );
});
