import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GraphicsQualityConfig } from './graphicsConfig';
import type { SkyEnvironmentMode } from './skyEnvironment';
import type { GamePhase, GraphicsQuality } from './types';

// Speed thresholds & visual tuning constants (km/h & degrees)
export const MOTION_BLUR_MIN_KMH = 105;
export const MOTION_BLUR_MAX_KMH = 450;
export const MOTION_BLUR_MAX_STRENGTH = 0.022;
export const MOTION_BLUR_KICK_MAX_ADD = 0.006;
export const MOTION_BLUR_ABSOLUTE_CAP = 0.028;
export const MOTION_BLUR_KICK_DURATION_SEC = 0.25;
export const MOTION_BLUR_VIGNETTE_MAX = 0.09;
export const MOTION_BLUR_ACTIVE_EPSILON = 0.0005;

export const FOV_TITLE = 48;
export const FOV_BASE = 62;
export const FOV_SPEED_THRESHOLD_KMH = 60;
export const FOV_HIGH_SPEED_MAX = 78;
export const FOV_DIVE_BONUS = 4;
export const FOV_LOW_QUALITY_MAX = 70;
export const FOV_DAMP_RATE = 6.0;
export const FOV_PROJECTION_EPSILON = 0.01;

export interface SelectiveBloomConfig {
  threshold: number;
  strength: number;
  radius: number;
}

export interface ColorGradeConfig {
  mode: SkyEnvironmentMode;
  contrast: number;
  saturation: number;
  highlightTint: [number, number, number];
  shadowTint: [number, number, number];
  vignetteStrength: number;
}

/**
 * ACES Filmic Tone Mapping exposure calibrated per Time-of-Day mood:
 * - Day: ~1.05 (crisp punchy tropical daylight without blowing out white clouds or concrete)
 * - Sunset: ~1.12 (rich luminous golden hour)
 * - Night: ~0.96 (deep velvety night shadows with vibrant glowing windows and headlights)
 * - Battleworld: ~1.08 (golden-white cosmic arena)
 */
export function getFilmicExposureForMood(mode: SkyEnvironmentMode): number {
  switch (mode) {
    case 'sunset':
      return 1.12;
    case 'night':
      return 0.96;
    case 'battleworld':
      return 1.08;
    case 'day':
    default:
      return 1.05;
  }
}

/**
 * High-threshold selective UnrealBloomPass parameters (High quality only).
 * Keeps daytime concrete, skies, and HUD 100% washout-free while giving a refined halo
 * strictly to bright emissive highlights (sun/moon disc, headlights, fireballs, night windows,
 * suit neon trim, and boss magic blasts).
 */
export function getSelectiveBloomConfig(mode: SkyEnvironmentMode): SelectiveBloomConfig {
  switch (mode) {
    case 'sunset':
      return { threshold: 0.88, strength: 0.36, radius: 0.45 };
    case 'night':
      return { threshold: 0.78, strength: 0.42, radius: 0.45 };
    case 'battleworld':
      return { threshold: 0.88, strength: 0.34, radius: 0.45 };
    case 'day':
    default:
      return { threshold: 0.88, strength: 0.28, radius: 0.45 };
  }
}

/**
 * Time-of-Day cinematic split-toning, S-curve contrast, saturation, and subtle ~8% optical lens vignette.
 */
export function getColorGradeConfig(mode: SkyEnvironmentMode): ColorGradeConfig {
  switch (mode) {
    case 'sunset':
      return {
        mode: 'sunset',
        contrast: 1.1,
        saturation: 1.12,
        highlightTint: [1.08, 0.99, 0.88],
        shadowTint: [0.94, 0.95, 1.07],
        vignetteStrength: 0.08,
      };
    case 'night':
      return {
        mode: 'night',
        contrast: 1.12,
        saturation: 1.1,
        highlightTint: [1.06, 1.0, 0.94],
        shadowTint: [0.91, 0.95, 1.08],
        vignetteStrength: 0.08,
      };
    case 'battleworld':
      return {
        mode: 'battleworld',
        contrast: 1.08,
        saturation: 1.06,
        highlightTint: [1.05, 1.02, 0.92],
        shadowTint: [0.96, 0.96, 1.05],
        vignetteStrength: 0.07,
      };
    case 'day':
    default:
      return {
        mode: 'day',
        contrast: 1.06,
        saturation: 1.08,
        highlightTint: [1.03, 1.01, 0.97],
        shadowTint: [0.96, 0.99, 1.04],
        vignetteStrength: 0.08,
      };
  }
}

/**
 * Resolves exact active post-processing pass routing for each GraphicsQuality preset:
 * - High: RenderPass -> UnrealBloomPass -> RadialMotionBlurPass (speed > 105 km/h) -> ColorGradePass -> OutputPass
 * - Medium: RenderPass -> ColorGradePass -> OutputPass (skips Bloom & Motion Blur)
 * - Low: Direct renderer.render(scene, camera) (zero post-processing passes, ACESFilmicToneMapping active)
 */
export function resolvePostPassRouting(
  config: GraphicsQualityConfig,
  motionBlurActive: boolean,
): {
  useComposer: boolean;
  bloomEnabled: boolean;
  motionBlurEnabled: boolean;
  colorGradeEnabled: boolean;
} {
  if (config.quality === 'low') {
    return {
      useComposer: false,
      bloomEnabled: false,
      motionBlurEnabled: false,
      colorGradeEnabled: false,
    };
  }
  const bloomEnabled = config.enableSelectiveBloom;
  const motionBlurEnabled = config.enableMotionBlur && motionBlurActive;
  const colorGradeEnabled = config.enableFilmicColorGrade;
  return {
    useComposer: bloomEnabled || motionBlurEnabled || colorGradeEnabled,
    bloomEnabled,
    motionBlurEnabled,
    colorGradeEnabled,
  };
}

export function smoothstep01(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes target radial motion blur strength for the current speed, phase, quality, and kick timer.
 * - Strictly 0 below 105 km/h, outside 'playing', or when enableMotionBlur is false (Medium/Low).
 * - Smoothly eases 105 -> 450 km/h up to ~0.022, plus a brief ~0.25s velocity-kick boost
 *   during nose-dives or high-speed swing-arc releases.
 */
export function computeMotionBlurStrength(
  speedKmh: number,
  phase: GamePhase,
  enableMotionBlur: boolean,
  kickTimerSec = 0,
): number {
  if (!enableMotionBlur || phase !== 'playing' || speedKmh < MOTION_BLUR_MIN_KMH) {
    return 0;
  }
  const speedNorm = smoothstep01(MOTION_BLUR_MIN_KMH, MOTION_BLUR_MAX_KMH, speedKmh);
  const baseStrength = speedNorm * MOTION_BLUR_MAX_STRENGTH;
  const kickNorm =
    kickTimerSec > 0 ? Math.min(1, kickTimerSec / MOTION_BLUR_KICK_DURATION_SEC) : 0;
  const kickBonus = kickNorm * (0.0025 + speedNorm * (MOTION_BLUR_KICK_MAX_ADD - 0.0025));
  return Math.min(MOTION_BLUR_ABSOLUTE_CAP, baseStrength + kickBonus);
}

/**
 * Computes subtle outer-edge speed-rush darkening (~6-9% at 450 km/h) that reinforces
 * high-speed tunnel vision without dimming HUD or the razor-sharp center hero.
 */
export function computeSpeedVignetteStrength(
  speedKmh: number,
  phase: GamePhase,
  enableMotionBlur: boolean,
): number {
  if (!enableMotionBlur || phase !== 'playing' || speedKmh < MOTION_BLUR_MIN_KMH) {
    return 0;
  }
  const speedNorm = smoothstep01(MOTION_BLUR_MIN_KMH, MOTION_BLUR_MAX_KMH, speedKmh);
  return speedNorm * MOTION_BLUR_VIGNETTE_MAX;
}

/**
 * Computes dynamic kinetic camera FOV driven by velocity and dive state:
 * - Title / Lobby & Suit Shop preview: 48 deg (heroic rooftop portrait).
 * - Paused / Game Over: cleanly returns to 62 deg base gameplay FOV.
 * - Walking / Resting (0-60 km/h): 62 deg.
 * - High-speed swinging / diving (60-450 km/h): smoothly widens up to 78-82 deg (62-70 deg on Low).
 */
export function computeKineticFov(
  speedKmh: number,
  diving: boolean,
  quality: GraphicsQuality,
  phase: GamePhase,
): number {
  if (phase === 'title') return FOV_TITLE;
  if (phase !== 'playing') return FOV_BASE;
  if (speedKmh <= FOV_SPEED_THRESHOLD_KMH) return FOV_BASE;

  const speedNorm = smoothstep01(FOV_SPEED_THRESHOLD_KMH, MOTION_BLUR_MAX_KMH, speedKmh);
  if (quality === 'low') {
    const diveAdd = diving && speedKmh > 105 ? 1.2 : 0;
    return Math.min(
      FOV_LOW_QUALITY_MAX,
      FOV_BASE + speedNorm * (FOV_LOW_QUALITY_MAX - FOV_BASE) + diveAdd,
    );
  }
  const diveAdd = diving && speedKmh > 95 ? FOV_DIVE_BONUS : 0;
  return FOV_BASE + speedNorm * (FOV_HIGH_SPEED_MAX - FOV_BASE) + diveAdd;
}

/**
 * Frame-rate-independent exponential FOV damping (1 - exp(-6 * dt)).
 */
export function dampFov(
  currentFov: number,
  targetFov: number,
  dt: number,
  immediate = false,
): number {
  if (immediate || dt <= 0) return immediate ? targetFov : currentFov;
  const alpha = 1 - Math.exp(-FOV_DAMP_RATE * Math.min(dt, 0.1));
  return currentFov + (targetFov - currentFov) * alpha;
}

export function shouldUpdateFovProjection(currentFov: number, nextFov: number): boolean {
  return Math.abs(nextFov - currentFov) > FOV_PROJECTION_EPSILON;
}

/**
 * Single-pass 8-tap Radial Velocity Motion Blur Shader.
 * - Keeps center ~20% (dist <= 0.18, where Spider-Man sits) 100% razor-sharp via smoothstep(0.18, 0.85, dist).
 * - Streaks outer skyscrapers, MRT-6 viaduct, streets, and sky clouds radially outward at 105-450 km/h.
 * - Adds subtle outer-edge speed-rush darkening (~6-9% max) for peripheral tunnel-vision punch.
 */
export const RADIAL_MOTION_BLUR_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uBlurStrength: { value: 0.0 },
    uVignetteStrength: { value: 0.0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform float uVignetteStrength;
    uniform vec2 uCenter;
    varying vec2 vUv;

    void main() {
      vec2 offset = vUv - uCenter;
      float dist = length(offset);
      float radialMask = smoothstep(0.18, 0.85, dist);

      if (uBlurStrength <= 0.0001 || radialMask <= 0.0001) {
        vec4 sharp = texture2D(tDiffuse, vUv);
        gl_FragColor = sharp;
        return;
      }

      // Radial streak step scaled smoothly from center (0) to screen corners
      vec2 stepVec = offset * (radialMask * uBlurStrength);

      // 8 weighted taps along the radial velocity line (weights sum to 1.00)
      vec4 accum = vec4(0.0);
      accum += texture2D(tDiffuse, vUv) * 0.22;
      accum += texture2D(tDiffuse, clamp(vUv - stepVec * 0.28, 0.001, 0.999)) * 0.17;
      accum += texture2D(tDiffuse, clamp(vUv - stepVec * 0.58, 0.001, 0.999)) * 0.15;
      accum += texture2D(tDiffuse, clamp(vUv - stepVec * 0.90, 0.001, 0.999)) * 0.13;
      accum += texture2D(tDiffuse, clamp(vUv - stepVec * 1.24, 0.001, 0.999)) * 0.11;
      accum += texture2D(tDiffuse, clamp(vUv - stepVec * 1.60, 0.001, 0.999)) * 0.09;
      accum += texture2D(tDiffuse, clamp(vUv - stepVec * 1.98, 0.001, 0.999)) * 0.07;
      accum += texture2D(tDiffuse, clamp(vUv - stepVec * 2.38, 0.001, 0.999)) * 0.06;

      // Subtle outer-edge speed-rush darkening (~6-9% max) for kinetic tunnel vision
      float vignette = 1.0 - smoothstep(0.36, 0.96, dist) * uVignetteStrength;
      accum.rgb *= vignette;

      gl_FragColor = accum;
    }
  `,
};

/**
 * Ultra-fast single-pass Cinematic Color Grading Shader (placed right before OutputPass).
 * Operates in linear HDR space so highlights retain smooth ACES filmic roll-off in OutputPass:
 * - Split-toning (shadow lift + highlight gain) tuned per Day / Sunset / Night / Battleworld
 * - Photographic mid-gray (0.18) S-curve contrast with smooth HDR preservation
 * - Clean Rec.709 saturation boost
 * - Subtle ~8% optical lens vignette (smoothstep(0.55, 1.15, distFromCenter))
 */
export const COLOR_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.08 },
    uHighlightTint: { value: new THREE.Vector3(1.03, 1.01, 0.97) },
    uShadowTint: { value: new THREE.Vector3(0.96, 0.99, 1.04) },
    uVignetteStrength: { value: 0.08 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uHighlightTint;
    uniform vec3 uShadowTint;
    uniform float uVignetteStrength;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = max(texel.rgb, vec3(0.0));

      // Perceptual luminance range (0..1) for smooth HDR-safe split-toning
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float lumaComp = luma / (1.0 + luma);

      // Split-toning: cool shadow lift & warm sunlit/golden highlight gain
      float shadowW = 1.0 - smoothstep(0.0, 0.45, lumaComp);
      float highW = smoothstep(0.22, 0.78, lumaComp);
      col *= mix(vec3(1.0), uShadowTint, shadowW * 0.85);
      col *= mix(vec3(1.0), uHighlightTint, highW * 0.85);

      // Filmic S-curve contrast pivoted around photographic 18% linear mid-gray,
      // blending smoothly back to linear above 0.85 so HDR sun/bloom highlights roll off in ACES
      float lumaToned = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 contrasted = pow(max(col, vec3(0.0001)) / 0.18, vec3(uContrast)) * 0.18;
      col = mix(contrasted, col, smoothstep(0.85, 2.5, lumaToned));

      // Clean Rec.709 saturation
      float lumaSat = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(vec3(0.0), mix(vec3(lumaSat), col, uSaturation));

      // Subtle ~8% optical lens corner vignette (never darkens center hero or HUD)
      float distFromCenter = length((vUv - 0.5) * 2.0);
      float lensVignette = 1.0 - smoothstep(0.55, 1.15, distFromCenter) * uVignetteStrength;
      col *= lensVignette;

      gl_FragColor = vec4(col, texel.a);
    }
  `,
};

export interface PostProcessingState {
  blurStrength: number;
  vignetteStrength: number;
  bloomEnabled: boolean;
  colorGradeEnabled: boolean;
  composerActive: boolean;
  quality: GraphicsQuality;
  mood: SkyEnvironmentMode;
}

export interface PostProcessingPipeline {
  readonly composer: EffectComposer;
  readonly bloomPass: UnrealBloomPass;
  readonly motionBlurPass: ShaderPass;
  readonly colorGradePass: ShaderPass;
  readonly outputPass: OutputPass;
  insertPassBeforeOutput: (pass: Pass) => void;
  setMood: (mode: SkyEnvironmentMode) => void;
  update: (
    speedKmh: number,
    phase: GamePhase,
    kickTimerSec: number,
    config: GraphicsQualityConfig,
    dt: number,
  ) => void;
  render: () => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
  getState: () => PostProcessingState;
  dispose: () => void;
}

export function createPostProcessingPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  pixelRatio: number,
  supportsHalfFloat: boolean,
  initialMood: SkyEnvironmentMode = 'day',
): PostProcessingPipeline {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));

  const renderTarget = new THREE.WebGLRenderTarget(safeW, safeH, {
    type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(safeW, safeH);

  const initialBloom = getSelectiveBloomConfig(initialMood);
  const initialGrade = getColorGradeConfig(initialMood);

  // Exact AAA Pass Order:
  // RenderPass -> UnrealBloomPass (High) -> RadialMotionBlurPass (High >105 km/h) -> ColorGradePass (High/Med) -> OutputPass
  const renderPass = new RenderPass(scene, camera);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(safeW * 0.5)), Math.max(1, Math.floor(safeH * 0.5))),
    initialBloom.strength,
    initialBloom.radius,
    initialBloom.threshold,
  );
  bloomPass.enabled = false;

  const motionBlurPass = new ShaderPass(RADIAL_MOTION_BLUR_SHADER);
  motionBlurPass.enabled = false;

  const colorGradePass = new ShaderPass(COLOR_GRADE_SHADER);
  colorGradePass.uniforms.uContrast.value = initialGrade.contrast;
  colorGradePass.uniforms.uSaturation.value = initialGrade.saturation;
  (colorGradePass.uniforms.uHighlightTint.value as THREE.Vector3).set(
    initialGrade.highlightTint[0],
    initialGrade.highlightTint[1],
    initialGrade.highlightTint[2],
  );
  (colorGradePass.uniforms.uShadowTint.value as THREE.Vector3).set(
    initialGrade.shadowTint[0],
    initialGrade.shadowTint[1],
    initialGrade.shadowTint[2],
  );
  colorGradePass.uniforms.uVignetteStrength.value = initialGrade.vignetteStrength;
  colorGradePass.enabled = false;

  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(motionBlurPass);
  composer.addPass(colorGradePass);
  composer.addPass(outputPass);

  let currentBlur = 0;
  let currentVignette = 0;
  let currentQuality: GraphicsQuality = 'high';
  let currentMood: SkyEnvironmentMode = initialMood;
  let useComposer = false;
  let customPassesBeforeOutput = 0;

  const insertPassBeforeOutput = (pass: Pass) => {
    const outputIndex = composer.passes.indexOf(outputPass);
    if (outputIndex >= 0) {
      composer.insertPass(pass, outputIndex);
    } else {
      composer.addPass(pass);
    }
    customPassesBeforeOutput += 1;
  };

  const setMood = (mode: SkyEnvironmentMode) => {
    currentMood = mode;
    const bloomCfg = getSelectiveBloomConfig(mode);
    bloomPass.threshold = bloomCfg.threshold;
    bloomPass.strength = bloomCfg.strength;
    bloomPass.radius = bloomCfg.radius;

    const gradeCfg = getColorGradeConfig(mode);
    colorGradePass.uniforms.uContrast.value = gradeCfg.contrast;
    colorGradePass.uniforms.uSaturation.value = gradeCfg.saturation;
    (colorGradePass.uniforms.uHighlightTint.value as THREE.Vector3).set(
      gradeCfg.highlightTint[0],
      gradeCfg.highlightTint[1],
      gradeCfg.highlightTint[2],
    );
    (colorGradePass.uniforms.uShadowTint.value as THREE.Vector3).set(
      gradeCfg.shadowTint[0],
      gradeCfg.shadowTint[1],
      gradeCfg.shadowTint[2],
    );
    colorGradePass.uniforms.uVignetteStrength.value = gradeCfg.vignetteStrength;
  };

  const update = (
    speedKmh: number,
    phase: GamePhase,
    kickTimerSec: number,
    config: GraphicsQualityConfig,
    dt: number,
  ) => {
    currentQuality = config.quality;
    const targetBlur = computeMotionBlurStrength(
      speedKmh,
      phase,
      config.enableMotionBlur,
      kickTimerSec,
    );
    const targetVignette = computeSpeedVignetteStrength(
      speedKmh,
      phase,
      config.enableMotionBlur,
    );

    // Snap immediately to zero when pausing, returning to Lobby/Suit Shop, or when motion blur is disabled
    if (phase !== 'playing' || !config.enableMotionBlur) {
      currentBlur = 0;
      currentVignette = 0;
    } else {
      const rate = targetBlur > currentBlur ? 11.5 : 8.5;
      const alpha = 1 - Math.exp(-rate * Math.min(Math.max(dt, 0), 0.1));
      currentBlur += (targetBlur - currentBlur) * alpha;
      currentVignette += (targetVignette - currentVignette) * alpha;
      if (targetBlur === 0 && currentBlur < MOTION_BLUR_ACTIVE_EPSILON) {
        currentBlur = 0;
        currentVignette = 0;
      }
    }

    const motionBlurActive =
      config.enableMotionBlur &&
      phase === 'playing' &&
      currentBlur > MOTION_BLUR_ACTIVE_EPSILON;

    const routing = resolvePostPassRouting(config, motionBlurActive);
    bloomPass.enabled = routing.bloomEnabled;
    motionBlurPass.enabled = routing.motionBlurEnabled;
    colorGradePass.enabled = routing.colorGradeEnabled;
    useComposer = routing.useComposer || (config.quality !== 'low' && customPassesBeforeOutput > 0);

    motionBlurPass.uniforms.uBlurStrength.value = motionBlurPass.enabled ? currentBlur : 0;
    motionBlurPass.uniforms.uVignetteStrength.value = motionBlurPass.enabled ? currentVignette : 0;
  };

  const render = () => {
    if (!useComposer) {
      renderer.render(scene, camera);
      return;
    }
    composer.render();
  };

  const resize = (nextWidth: number, nextHeight: number, nextPixelRatio: number) => {
    const w = Math.max(1, Math.floor(nextWidth));
    const h = Math.max(1, Math.floor(nextHeight));
    composer.setPixelRatio(nextPixelRatio);
    composer.setSize(w, h);
    bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
  };

  const getState = (): PostProcessingState => ({
    blurStrength: motionBlurPass.enabled ? currentBlur : 0,
    vignetteStrength: motionBlurPass.enabled ? currentVignette : 0,
    bloomEnabled: bloomPass.enabled,
    colorGradeEnabled: colorGradePass.enabled,
    composerActive: useComposer,
    quality: currentQuality,
    mood: currentMood,
  });

  const dispose = () => {
    bloomPass.dispose();
    motionBlurPass.dispose();
    colorGradePass.dispose();
    outputPass.dispose();
    renderTarget.dispose();
    composer.dispose();
  };

  return {
    composer,
    bloomPass,
    motionBlurPass,
    colorGradePass,
    outputPass,
    insertPassBeforeOutput,
    setMood,
    update,
    render,
    resize,
    getState,
    dispose,
  };
}
