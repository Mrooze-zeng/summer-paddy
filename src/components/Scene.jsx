import { useEffect, useRef } from 'react';
import { Forest } from './Forest.jsx';
import { useFrame, useThree } from '@react-three/fiber';
import { PALETTE, TOD } from '../lib/palette.js';
import { stepTimeOfDay } from '../lib/timeOfDay.js';
import { WU } from '../lib/weather.js';
import { Rain, Lightning } from './Weather.jsx';
import { Input } from '../lib/Input.js';
import { windUniforms } from '../lib/materials.js';
import { store } from '../store.js';
import { Sky, Clouds, Cirrus, CloudDeck } from './Sky.jsx';
import { Terrain, DikeTufts } from './Terrain.jsx';
import { Rice, Meadow } from './Rice.jsx';
import { Water, Ripples } from './Water.jsx';
import { Props, Dragonflies } from './Props.jsx';
import { Wildflowers, Duckweed, Pollen, Butterflies, WireBirds, Bicycle } from './Details.jsx';
import { Player } from './Player.jsx';
import { Road, Poplars } from './Road.jsx';
import { RiverWater, Pebbles, Reeds } from './River.jsx';
import { Egrets } from './Egrets.jsx';
import { Effects } from './Effects.jsx';

// 调试：URL 加 ?off=fx,bloom,pollen,butterflies,meadow,flowers,dragonflies 可以关闭对应图层（排查性能时用）
export const OFF = new Set((new URLSearchParams(location.search).get('off') || '').split(','));

export function Scene({ season, onRiceCount, quality = 'high' }) {
  const gl = useThree((s) => s.gl);
  const sun = useRef();
  const hemi = useRef();
  const scene = useThree((s) => s.scene);
  const high = quality === 'high';

  // 输入绑定在画布上
  useEffect(() => {
    const input = new Input(gl.domElement);
    store.input = input;
    return () => { input.dispose(); store.input = null; };
  }, [gl]);

  useFrame(({ clock }, dt) => {
    // 共享风场时间（树冠摆动、云影）
    windUniforms.uTime.value = clock.elapsedTime;
    windUniforms.uWindAmp.value = WU.wind.value;   // 天气决定风力（树冠摆动幅度）
    // 24 小时 / 季节 / 天气：配色在 timeOfDay 里统一计算，这里同步灯光和雾
    stepTimeOfDay(Math.min(dt, 0.1));
    sun.current.color.copy(PALETTE.sunLight);
    sun.current.intensity = TOD.sunIntensity;
    hemi.current.color.copy(PALETTE.hemiSky);
    hemi.current.groundColor.copy(PALETTE.hemiGround);
    hemi.current.intensity = TOD.hemiIntensity;
    if (scene.fog) {
      scene.fog.color.copy(PALETTE.fog);
      scene.fog.near = TOD.fogNear;
      scene.fog.far = TOD.fogFar;
    }
  });

  return (
    <>
      <fog attach="fog" args={[PALETTE.fog, TOD.fogNear, TOD.fogFar]} />

      {/* 天光 + 方向光：颜色和强度每帧按时间段更新（阴影相机由 <Player> 跟随） */}
      <hemisphereLight ref={hemi} args={[PALETTE.hemiSky, PALETTE.hemiGround, TOD.hemiIntensity]} />
      <directionalLight
        ref={sun}
        color={PALETTE.sunLight}
        intensity={TOD.sunIntensity}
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
      <CloudDeck />
      <Terrain />

      {/* 稻田与植被 */}
      <Rice step={high ? 0.5 : 0.62} onCount={onRiceCount} />
      {!OFF.has('meadow') && <Meadow count={high ? 60000 : 22000} />}
      <DikeTufts />
      {!OFF.has('flowers') && <Wildflowers count={high ? 5000 : 2500} />}

      {/* 水 */}
      <Water />
      <Duckweed />
      <Ripples />

      {/* 物件与生物 */}
      <Props />
      {!OFF.has('forest') && <Forest quality={quality} />}
      <Bicycle />
      <WireBirds />
      {!OFF.has('dragonflies') && <Dragonflies />}
      {!OFF.has('butterflies') && <Butterflies />}
      {!OFF.has('pollen') && <Pollen count={high ? 900 : 400} />}

      {/* 田边的公路、白杨、小河、卵石、芦苇、白鹭 */}
      <Road />
      <Poplars />
      <RiverWater />
      <Pebbles max={high ? 11000 : 6000} />
      {!OFF.has('reeds') && <Reeds density={high ? 40 : 16} />}
      {!OFF.has('egrets') && <Egrets />}

      {/* 天气 */}
      {!OFF.has('rain') && <Rain count={high ? 5000 : 2000} />}
      <Lightning />

      <Player sunRef={sun} season={season} />

      {high && !OFF.has('fx') && <Effects />}
    </>
  );
}
