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
import { Effects, EffectsLite } from './Effects.jsx';
import { AdaptiveResolution } from './AdaptiveResolution.jsx';
import { Stats } from './dev/Stats.jsx';
import { PARAMS, isOff } from '../lib/params.js';
import { preloadModelPacks } from '../lib/models.js';

preloadModelPacks();

// 调试：URL 加 ?off=fx,bloom,pollen,butterflies,meadow,flowers,dragonflies 可以关闭对应图层（排查性能时用）

const SHADOW_HIGH = [2048, 2048];
const SHADOW_LOW = [1024, 1024];

export function Scene({ season, onRiceCount, quality = 'high' }) {
  const gl = useThree((s) => s.gl);
  const sun = useRef();
  const hemi = useRef();
  const scene = useThree((s) => s.scene);
  const high = quality === 'high';

  // 画质切换时销毁旧阴影贴图，让 Three.js 按新 mapSize 重新分配 RenderTarget
  useEffect(() => {
    const s = sun.current?.shadow;
    if (s?.map) {
      s.map.dispose();
      s.map = null;
    }
  }, [high]);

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
    // 午后风格：拉大阳光与冷色天光比（冷青阴影 + 暖奶油受光），呈现清透立体质感
    sun.current.color.copy(PALETTE.sunLight);
    sun.current.intensity = TOD.sunIntensity * 0.92;
    hemi.current.color.copy(PALETTE.hemiSky);
    hemi.current.groundColor.copy(PALETTE.hemiGround);
    hemi.current.intensity = TOD.hemiIntensity * 0.78;
    if (scene.fog) {
      scene.fog.color.copy(PALETTE.fog);
      scene.fog.near = TOD.fogNear * 1.9;
      scene.fog.far = TOD.fogFar * 1.6;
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
        shadow-mapSize={high ? SHADOW_HIGH : SHADOW_LOW}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-camera-near={1}
        shadow-camera-far={160}
        shadow-bias={-0.0006}
        shadow-normalBias={0.02}
        shadow-radius={1}
      />

      {/* 天空与远景 */}
      <Sky />
      <Cirrus />
      <Clouds />
      <CloudDeck />
      <Terrain />

      {/* 稻田与植被 */}
      <Rice step={high ? 0.62 : 0.72} onCount={onRiceCount} />
      {!isOff('meadow') && <Meadow count={high ? 28000 : 14000} />}
      <DikeTufts />
      {!isOff('flowers') && <Wildflowers count={high ? 2400 : 1400} />}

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
      {!isOff('pollen') && <Pollen count={high ? 650 : 320} />}

      {/* 田边的公路、白杨、小河、卵石、芦苇、白鹭 */}
      <Road />
      <Poplars />
      <RiverWater />
      <Pebbles max={high ? 7000 : 3500} />
      {!isOff('reeds') && <Reeds density={high ? 28 : 14} />}
      {!isOff('egrets') && <Egrets />}

      {/* 天气 */}
      {!isOff('rain') && <Rain count={high ? 3500 : 1500} />}
      <Lightning />

      <Player sunRef={sun} season={season} />

      {PARAMS.stats && <Stats />}
      {high && !isOff('fx') && <Effects />}
      {!high && !isOff('fx') && <EffectsLite />}
      <AdaptiveResolution resetKey={quality} min={high ? 0.75 : 0.65} max={1} />
    </>
  );
}
