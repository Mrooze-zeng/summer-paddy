import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { TOD, PALETTE, sunDir } from '../lib/palette.js';
import { WEATHER } from '../lib/weather.js';
import { getRampTexture } from '../lib/ramps.js';
import { loadCharacterBin } from '../lib/models.js';

// 加载 Blender 建模并导出的 models/character.bin（含四季服装子网格、骨骼蒙皮、idle/run/air/bored/stretch 动画），
// 并使用 Summer Afternoon 的 _colorinfo + ramps.png 角色阶调着色器。

const SEASON_STYLE = {
  spring: {
    top: '#a4cce4', bottom: '#4f739c', accent: '#4f869c', scarf: '#4f869c', useRampShirt: 0,
    visible: new Set(['char_head_hands', 'char_bare_limbs', 'outfit_hat_straw', 'outfit_top_short', 'outfit_bottom_shorts', 'outfit_shoes_sandals']),
  },
  summer: {
    top: '#fff3e0', bottom: '#9c6482', accent: '#7b6284', scarf: '#7b6284', useRampShirt: 1,
    visible: new Set(['char_head_hands', 'char_bare_limbs', 'outfit_hat_straw', 'outfit_top_short', 'outfit_bottom_shorts', 'outfit_shoes_sandals']),
  },
  autumn: {
    top: '#e6ca8e', bottom: '#685948', accent: '#c44d38', scarf: '#cc6c3c', useRampShirt: 0,
    visible: new Set(['char_head_hands', 'outfit_hat_straw', 'outfit_top_long', 'outfit_bottom_pants', 'outfit_scarf', 'outfit_shoes_closed']),
  },
  winter: {
    top: '#c74c3e', bottom: '#3d4f69', accent: '#e6a63c', scarf: '#f4e6cc', useRampShirt: 0,
    visible: new Set(['char_head_hands', 'outfit_hat_beanie', 'outfit_top_long', 'outfit_bottom_pants', 'outfit_scarf', 'outfit_shoes_closed']),
  },
};

let assetPromise = null;
let cachedAsset = null;
function loadCharacterAsset() {
  if (assetPromise) return assetPromise;
  assetPromise = loadCharacterBin('models/character.bin')
    .then((binAsset) => {
      cachedAsset = {
        instantiate: binAsset.instantiate,
        animations: binAsset.animations,
        rampTex: getRampTexture(),
      };
      return cachedAsset;
    })
    .catch((err) => {
      assetPromise = null;
      throw err;
    });
  return assetPromise;
}

if (typeof window !== 'undefined') loadCharacterAsset().catch(() => {});

function createKidMaterial(rampTex) {
  const mat = new THREE.MeshToonMaterial({ color: '#ffffff' });
  const extra = {
    tRamp: { value: rampTex },
    uSunDir: { value: sunDir },
    uHemiTint: { value: PALETTE.hemiSky },
    uTopCol: { value: new THREE.Color('#fff3e0') },
    uBottomCol: { value: new THREE.Color('#699265') },
    uAccentCol: { value: new THREE.Color('#3c6f6a') },
    uUseRampShirt: { value: 1 },
    uNight: { value: 0 },
    uDim: { value: 1 },
  };
  mat.userData.kidUniforms = extra;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, extra);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 _colorinfo;\nvarying vec2 vColorInfo;\nvarying vec3 vWorldN;')
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nvWorldN = normalize(mat3(modelMatrix) * objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvColorInfo = _colorinfo;');

    const lightsChunk = THREE.ShaderChunk.lights_fragment_begin.replace(
      'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
      `float _ks = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
       _kidShadow = smoothstep(0.1, 0.9, _ks);
       directLight.color *= _ks;`
    );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tRamp;
        uniform vec3 uSunDir;
        uniform vec3 uHemiTint;
        uniform vec3 uTopCol;
        uniform vec3 uBottomCol;
        uniform vec3 uAccentCol;
        uniform float uUseRampShirt;
        uniform float uNight;
        uniform float uDim;
        varying vec2 vColorInfo;
        varying vec3 vWorldN;
        float getKidRamp(float index) {
          const float rampStep = 1.0 / 100.0;
          return 1.0 - index * rampStep + rampStep * 0.5;
        }
        vec3 celShade(vec3 baseCol, float rx) {
          float k = smoothstep(0.20, 0.65, rx);
          vec3 sh = baseCol * vec3(0.46, 0.52, 0.58);
          vec3 hi = baseCol * vec3(1.03, 1.01, 0.96);
          return mix(sh, hi, k);
        }`)
      .replace('#include <lights_fragment_begin>', `float _kidShadow = 1.0;\n${lightsChunk}`)
      .replace('#include <opaque_fragment>', `
        float rampX = clamp(dot(normalize(vWorldN), normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0) * _kidShadow;
        float mode = vColorInfo.y;
        vec3 rampCol;
        if (mode < 0.5) {
          rampCol = texture2D(tRamp, vec2(rampX, getKidRamp(vColorInfo.x))).rgb;
        } else if (mode < 1.5) {
          rampCol = texture2D(tRamp, vec2(rampX, getKidRamp(79.0))).rgb;
        } else if (mode < 2.5) {
          rampCol = celShade(uBottomCol, rampX);
        } else if (mode < 3.5) {
          vec3 rampShirt = texture2D(tRamp, vec2(rampX, getKidRamp(74.0))).rgb;
          rampCol = mix(celShade(uTopCol, rampX), rampShirt, uUseRampShirt);
        } else if (mode < 4.5) {
          rampCol = celShade(uAccentCol, rampX);
        } else if (mode < 5.5) {
          rampCol = texture2D(tRamp, vec2(rampX, getKidRamp(74.0))).rgb;
        } else if (mode < 6.5) {
          rampCol = celShade(vec3(0.88, 0.36, 0.30), rampX);
        } else {
          rampCol = vec3(0.98, 0.99, 1.0);
        }
        vec3 envTint = mix(vec3(1.0), clamp(uHemiTint * 0.65 + vec3(0.18), 0.25, 1.0), uNight * 0.85);
        outgoingLight = rampCol * envTint * uDim;
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'blenderKid';
  return mat;
}

function applyKidSeasonStyle(rig, season) {
  const st = SEASON_STYLE[season] || SEASON_STYLE.summer;
  rig.meshes.forEach((mesh, name) => {
    mesh.visible = st.visible.has(name);
  });
  const mu = rig.mainMat.userData.kidUniforms;
  mu.uTopCol.value.set(st.top);
  mu.uBottomCol.value.set(st.bottom);
  mu.uAccentCol.value.set(st.accent);
  mu.uUseRampShirt.value = st.useRampShirt;

  const su = rig.scarfMat.userData.kidUniforms;
  su.uTopCol.value.set(st.top);
  su.uBottomCol.value.set(st.bottom);
  su.uAccentCol.value.set(st.scarf);
  su.uUseRampShirt.value = st.useRampShirt;
}

const expLerp = (dt, rate) => 1 - Math.exp(-dt * rate);
const crossedPhase = (a, b, target) => (a <= b ? a < target && b >= target : a < target || b >= target);

export const Character = forwardRef(function Character({ season = 'summer', ...props }, ref) {
  const [asset, setAsset] = useState(() => cachedAsset);
  const groupRef = useRef();

  useEffect(() => {
    if (asset) return undefined;
    let mounted = true;
    loadCharacterAsset().then((a) => { if (mounted) setAsset(a); }).catch(() => {});
    return () => { mounted = false; };
  }, [asset]);

  const rig = useMemo(() => {
    if (!asset) return null;
    const { root, meshes, skeleton } = asset.instantiate();
    const mainMat = createKidMaterial(asset.rampTex);
    const scarfMat = createKidMaterial(asset.rampTex);

    meshes.forEach((obj, key) => {
      obj.material = key === 'outfit_scarf' ? scarfMat : mainMat;
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
    });

    const mixer = new THREE.AnimationMixer(root);
    const clipMap = Object.fromEntries(asset.animations.map((c) => [c.name, c]));
    const actions = {
      idle: mixer.clipAction(clipMap.idle),
      run: mixer.clipAction(clipMap.run),
      air: mixer.clipAction(clipMap.air),
      fall: clipMap.fall ? mixer.clipAction(clipMap.fall) : null,
      bored: mixer.clipAction(clipMap.bored),
      stretch: clipMap.stretch ? mixer.clipAction(clipMap.stretch) : null,
    };
    Object.values(actions).forEach((a) => { if (a) { a.play(); a.setEffectiveWeight(0); } });
    if (actions.idle) actions.idle.setEffectiveWeight(1);
    mixer.update(0);

    const r = { root, skeleton, mainMat, scarfMat, meshes, mixer, actions };
    applyKidSeasonStyle(r, season);
    return r;
  }, [asset]);

  useEffect(() => () => {
    if (!rig) return;
    rig.mixer.stopAllAction();
    rig.mixer.uncacheRoot(rig.root);
    rig.skeleton?.dispose();
    rig.mainMat.dispose();
    rig.scarfMat.dispose();
  }, [rig]);

  // 季节切换时同步显隐与服装颜色
  useEffect(() => {
    if (!rig) return;
    applyKidSeasonStyle(rig, season);
  }, [rig, season]);

  const animState = useRef({
    idleW: 1, runW: 0, airW: 0, fallW: 0, boredW: 0, stretchW: 0,
    idleTime: 0, idleNextAt: 1.8, idleAction: null, idleActTimer: 0, idleActDur: 4.3, nextGesture: 'bored',
    prevRunPhase: 0, lean: 0, wasAir: false, landDip: 0,
  });

  useImperativeHandle(ref, () => ({
    animate(dt, speed, airborne, wading, vy = 0, turn = 0, frantic = false) {
      if (!rig) return false;
      const s = animState.current;

      const dim = 1 - WEATHER.p.overcast * 0.22 - WEATHER.wet * 0.08;
      rig.mainMat.userData.kidUniforms.uNight.value = TOD.night;
      rig.mainMat.userData.kidUniforms.uDim.value = dim;
      rig.scarfMat.userData.kidUniforms.uNight.value = TOD.night;
      rig.scarfMat.userData.kidUniforms.uDim.value = dim;

      const moving = speed > 0.25 && !airborne;
      const targetRun = airborne ? 0 : THREE.MathUtils.clamp((speed - 0.2) / 3.8, 0, 1);
      const fallT = rig.actions.fall ? THREE.MathUtils.clamp((-vy - 0.15) / 4.2, 0, 1) : 0;
      const targetAir = airborne ? (1 - fallT) : 0;
      const targetFall = airborne ? fallT : 0;

      if (airborne && !s.wasAir) {
        if (rig.actions.air) rig.actions.air.time = 0;
        if (rig.actions.fall) rig.actions.fall.time = 0;
      } else if (!airborne && s.wasAir) {
        s.landDip = THREE.MathUtils.clamp(Math.abs(vy) * 0.022, 0.04, 0.12);
      }
      s.wasAir = airborne;
      s.landDip *= Math.exp(-dt * 12);

      if (!moving && !airborne) {
        s.idleTime += dt;
        if (!s.idleAction && s.idleTime >= s.idleNextAt) {
          const g = rig.actions[s.nextGesture] ? s.nextGesture : 'bored';
          const act = rig.actions[g];
          if (act) {
            act.reset().play();
            s.idleAction = g;
            s.idleActTimer = 0;
            s.idleActDur = Math.max(2.5, (act.getClip().duration || 4.5) - 0.15);
            s.nextGesture = g === 'bored' && rig.actions.stretch ? 'stretch' : 'bored';
          }
        } else if (s.idleAction) {
          s.idleActTimer += dt;
          if (s.idleActTimer >= s.idleActDur) {
            s.idleAction = null;
            s.idleNextAt = s.idleTime + 1.2;
          }
        }
      } else {
        s.idleTime = 0;
        s.idleNextAt = 1.8;
        s.idleAction = null;
        s.idleActTimer = 0;
      }

      const targetBored = !moving && !airborne && s.idleAction === 'bored' ? 1 : 0;
      const targetStretch = !moving && !airborne && s.idleAction === 'stretch' ? 1 : 0;

      s.airW += (targetAir - s.airW) * expLerp(dt, airborne ? 14 : 11);
      s.fallW += (targetFall - s.fallW) * expLerp(dt, airborne ? 10 : 12);
      const airMix = THREE.MathUtils.clamp(s.airW + s.fallW, 0, 1);
      const k11 = expLerp(dt, 11), k8 = expLerp(dt, 8);
      s.runW += (targetRun * (1 - airMix) - s.runW) * k11;
      s.boredW += (targetBored * (1 - airMix) - s.boredW) * k8;
      s.stretchW += (targetStretch * (1 - airMix) - s.stretchW) * k8;
      s.idleW = Math.max(0, 1 - airMix - s.runW - s.boredW - s.stretchW);

      rig.actions.idle?.setEffectiveWeight(s.idleW);
      rig.actions.run?.setEffectiveWeight(s.runW);
      rig.actions.air?.setEffectiveWeight(s.airW);
      rig.actions.fall?.setEffectiveWeight(s.fallW);
      rig.actions.bored?.setEffectiveWeight(s.boredW);
      rig.actions.stretch?.setEffectiveWeight(s.stretchW);

      const runSpeed = THREE.MathUtils.clamp(0.75 + speed * 0.16, 0.75, 1.55) * (wading ? 0.78 : 1) * (frantic ? 1.15 : 1);
      rig.actions.run?.setEffectiveTimeScale(runSpeed);
      rig.mixer.update(dt);

      let footDown = false;
      if (moving && speed > 0.55 && s.runW > 0.35 && rig.actions.run) {
        const dur = rig.actions.run.getClip().duration || 0.75;
        const phase = (rig.actions.run.time % dur) / dur;
        const p0 = s.prevRunPhase;
        if (crossedPhase(p0, phase, 0.25) || crossedPhase(p0, phase, 0.75)) {
          footDown = true;
        }
        s.prevRunPhase = phase;
      } else if (rig.actions.run) {
        const dur = rig.actions.run.getClip().duration || 0.75;
        s.prevRunPhase = (rig.actions.run.time % dur) / dur;
      }

      if (groupRef.current) {
        const targetLean = THREE.MathUtils.clamp(-turn * 0.025 * Math.min(speed / 4, 1), -0.14, 0.14);
        s.lean += (targetLean - s.lean) * expLerp(dt, 6.5);
        groupRef.current.rotation.z = s.lean;
        groupRef.current.rotation.x = s.landDip * 0.55;
        rig.root.position.y = -s.landDip * 0.45;
      }

      return footDown;
    },
  }), [rig]);

  return (
    <group ref={groupRef} {...props}>
      {rig && <primitive object={rig.root} />}
    </group>
  );
});
