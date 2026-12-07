import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PALETTE } from '../lib/palette.js';
import { Input } from '../lib/Input.js';
import { windUniforms } from '../lib/materials.js';
import { store } from '../store.js';
import { Sky, Clouds, Cirrus } from './Sky.jsx';
import { Terrain, DikeTufts } from './Terrain.jsx';
import { Rice, Meadow } from './Rice.jsx';
import { Water, Ripples } from './Water.jsx';
import { Props, Dragonflies } from './Props.jsx';
import { Wildflowers, Duckweed, Pollen, Butterflies, WireBirds, Bicycle } from './Details.jsx';
import { Player } from './Player.jsx';
import { Effects } from './Effects.jsx';

// 调试：URL 加 ?off=fx,bloom,pollen,butterflies,meadow,flowers,dragonflies 可以关闭对应图层（排查性能时用）
export const OFF = new Set((new URLSearchParams(location.search).get('off') || '').split(','));

export function Scene({ riceColors, onRiceCount, quality = 'high' }) {
  const gl = useThree((s) => s.gl);
  const sun = useRef();
  const high = quality === 'high';

  // 输入绑定在画布上
  useEffect(() => {
    const input = new Input(gl.domElement);
    store.input = input;
    return () => { input.dispose(); store.input = null; };
  }, [gl]);

  // 共享风场时间（树冠摆动）
  useFrame(({ clock }) => { windUniforms.uTime.value = clock.elapsedTime; });

  return (
    <>
      <fog attach="fog" args={[PALETTE.fog, 45, 560]} />

      {/* 午后暖阳：偏蓝的天光 + 低角度的金色方向光（阴影相机由 <Player> 跟随） */}
      <hemisphereLight args={['#c6dcf2', '#6f7a3a', 1.05]} />
      <directionalLight
        ref={sun}
        color={PALETTE.sunLight}
        intensity={2.9}
        castShadow
        shadow-mapSize={high ? [2048, 2048] : [1024, 1024]}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
        shadow-camera-near={1}
        shadow-camera-far={170}
        shadow-bias={-0.0008}
        shadow-normalBias={0.04}
        shadow-radius={4}
      />

      {/* 天空与远景 */}
      <Sky />
      <Cirrus />
      <Clouds />
      <Terrain />

      {/* 稻田与植被 */}
      <Rice {...riceColors} step={high ? 0.5 : 0.62} onCount={onRiceCount} />
      {!OFF.has('meadow') && <Meadow count={high ? 60000 : 22000} />}
      <DikeTufts />
      {!OFF.has('flowers') && <Wildflowers count={high ? 5000 : 2500} />}

      {/* 水 */}
      <Water />
      <Duckweed />
      <Ripples />

      {/* 物件与生物 */}
      <Props />
      <Bicycle />
      <WireBirds />
      {!OFF.has('dragonflies') && <Dragonflies />}
      {!OFF.has('butterflies') && <Butterflies />}
      {!OFF.has('pollen') && <Pollen count={high ? 900 : 400} />}

      <Player sunRef={sun} />

      {high && !OFF.has('fx') && <Effects />}
    </>
  );
}
