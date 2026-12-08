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
import { Sky } from './Sky.jsx';
import { Clouds, Cirrus, CloudDeck } from './Clouds.jsx';
import { Terrain, DikeTufts } from './Terrain.jsx';
import { Rice, Meadow } from './Rice.jsx';
import { Water, Ripples } from './Water.jsx';
import { Props } from './Props.jsx';
import { Wildflowers, Duckweed, Pollen, Bicycle } from './Details.jsx';
import { Dragonflies, Butterflies, WireBirds } from './Critters.jsx';
import { Player } from './Player.jsx';
import { Road, Poplars } from './Road.jsx';
import { RiverWater, Pebbles, Reeds } from './River.jsx';
import { Egrets } from './Egrets.jsx';
import { Effects, EffectsLite, usePainterlyActive } from './Effects.jsx';
import { AdaptiveResolution } from './AdaptiveResolution.jsx';
import { Stats } from './dev/Stats.jsx';
import { SY, stepStyle } from '../lib/style.js';
import { PARAMS, isOff } from '../lib/params.js';

// 调试：URL 加 ?off=fx,bloom,pollen,butterflies,meadow,flowers,dragonflies 可以关闭对应图层（排查性能时用）

export function Scene({ season, onRiceCount, quality = 'high', dpr = 1, onDpr }) {
  const gl = useThree((s) => s.gl);
  const sun = useRef();
  const hemi = useRef();
  const scene = useThree((s) => s.scene);
  const high = quality === 'high';
  const painterlyFx = usePainterlyActive();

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
    stepStyle(Math.min(dt, 0.1));
    // 插画风格：天光更强、直射光稍弱 → 阴影更浅更柔；远处多一层暖色的空气感
    const k = SY.k.value;
    sun.current.color.copy(PALETTE.sunLight);
    sun.current.intensity = TOD.sunIntensity * (1 - 0.18 * k);
    sun.current.shadow.radius = 4 + 6 * k;
    hemi.current.color.copy(PALETTE.hemiSky);
    hemi.current.groundColor.copy(PALETTE.hemiGround);
    if (k > 0) hemi.current.groundColor.lerp(PALETTE.sunLight, 0.25 * k);   // 地面反光带一点阳光的暖色
    hemi.current.intensity = TOD.hemiIntensity * (1 + 0.28 * k);
    if (scene.fog) {
      scene.fog.color.copy(PALETTE.fog);
      scene.fog.near = TOD.fogNear * (1 - 0.12 * k);
      scene.fog.far = TOD.fogFar * (1 - 0.05 * k);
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
      {!isOff('meadow') && <Meadow count={high ? 60000 : 22000} />}
      <DikeTufts />
      {!isOff('flowers') && <Wildflowers count={high ? 5000 : 2500} />}

      {/* 水 */}
      <Water />
      <Duckweed />
      <Ripples />

      {/* 物件与生物 */}
      <Props />
      {!isOff('forest') && <Forest quality={quality} />}
      <Bicycle />
      <WireBirds />
      {!isOff('dragonflies') && <Dragonflies />}
      {!isOff('butterflies') && <Butterflies />}
      {!isOff('pollen') && <Pollen count={high ? 900 : 400} />}

      {/* 田边的公路、白杨、小河、卵石、芦苇、白鹭 */}
      <Road />
      <Poplars />
      <RiverWater />
      <Pebbles max={high ? 11000 : 6000} />
      {!isOff('reeds') && <Reeds density={high ? 40 : 16} />}
      {!isOff('egrets') && <Egrets />}

      {/* 天气 */}
      {!isOff('rain') && <Rain count={high ? 5000 : 2000} />}
      <Lightning />

      <Player sunRef={sun} season={season} />

      {PARAMS.stats && <Stats />}
      {high && !isOff('fx') && <Effects />}
      {!high && painterlyFx && !isOff('fx') && <EffectsLite />}
      {onDpr && <AdaptiveResolution dpr={dpr} onChange={onDpr} min={high ? 0.75 : 0.65} max={high ? Math.min(window.devicePixelRatio || 1, 1.5) : 1} />}
    </>
  );
}
