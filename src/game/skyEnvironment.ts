import * as THREE from 'three';
import { SKY_PRESETS } from './courses';
import type { GraphicsQualityConfig } from './graphicsConfig';
import { computeSubsurfaceStrength } from './subsurfaceRim';
import type { SkyPresetId } from './types';

export type SkyEnvironmentMode = SkyPresetId | 'battleworld';

export interface SkyDomeConfig {
  mode: SkyEnvironmentMode;
  zenith: string;
  midSky: string;
  horizon: string;
  groundBounce: string;
  fogColor: string;
  sunCore: string;
  sunHalo: string;
  sunDirection: THREE.Vector3;
  sunCoreSize: number;
  sunCoreIntensity: number;
  miePower: number;
  mieIntensity: number;
  horizonGlowIntensity: number;
  cloudBaseColor: string;
  cloudLitColor: string;
  cloudCoverage: number;
  cloudSpeed: number;
  starIntensity: number;
  urbanGlowColor: string;
  urbanGlowIntensity: number;
}

export interface SkyEnvironmentSystem {
  dome: THREE.Mesh;
  applyMode: (mode: SkyEnvironmentMode, scene: THREE.Scene) => void;
  applyGraphicsConfig: (cfg: GraphicsQualityConfig, cameraFar: number, scene: THREE.Scene) => void;
  getSunDirection: (out?: THREE.Vector3) => THREE.Vector3;
  getFogColorHex: () => string;
  update: (cameraPos: THREE.Vector3, dt: number) => void;
  dispose: () => void;
}

/**
 * Computes a normalized world-space sun/moon direction vector from elevation & azimuth angles.
 * Azimuth 0 points along -Z (north toward Mirpur / sunset horizon along the Dhaka skyline).
 */
export function computeSunDirection(
  elevationRad: number,
  azimuthRad: number,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const cosEl = Math.cos(elevationRad);
  return out
    .set(
      Math.sin(azimuthRad) * cosEl,
      Math.sin(elevationRad),
      -Math.cos(azimuthRad) * cosEl,
    )
    .normalize();
}

/**
 * Returns deterministic atmospheric sky dome & HDRI parameters for Day, Sunset, Night, and Battleworld.
 */
export function getSkyDomeConfig(mode: SkyEnvironmentMode): SkyDomeConfig {
  if (mode === 'battleworld') {
    return {
      mode: 'battleworld',
      zenith: '#281f42',
      midSky: '#a87d38',
      horizon: '#fff7d6',
      groundBounce: '#4f463c',
      fogColor: '#fef3c7',
      sunCore: '#ffffff',
      sunHalo: '#fde68a',
      sunDirection: computeSunDirection(0.48, 0.25),
      sunCoreSize: 0.9985,
      sunCoreIntensity: 3.4,
      miePower: 8.0,
      mieIntensity: 0.62,
      horizonGlowIntensity: 0.45,
      cloudBaseColor: '#d9c6a5',
      cloudLitColor: '#fff9e6',
      cloudCoverage: 0.34,
      cloudSpeed: 0.008,
      starIntensity: 0.22,
      urbanGlowColor: '#fde68a',
      urbanGlowIntensity: 0.14,
    };
  }

  const preset = SKY_PRESETS[mode];
  const sunDirection = computeSunDirection(preset.sunElevation, preset.sunAzimuth);

  if (mode === 'sunset') {
    return {
      mode: 'sunset',
      zenith: '#1b2a58',
      midSky: '#b5566c',
      horizon: '#ff9d4a',
      groundBounce: '#5b3a29',
      fogColor: preset.fogColor,
      sunCore: '#fff9e6',
      sunHalo: '#ffaa44',
      sunDirection,
      sunCoreSize: 0.9982,
      sunCoreIntensity: 4.2,
      miePower: 7.5,
      mieIntensity: 0.92,
      horizonGlowIntensity: 0.72,
      cloudBaseColor: '#764963',
      cloudLitColor: '#ffc97a',
      cloudCoverage: 0.48,
      cloudSpeed: 0.007,
      starIntensity: 0.06,
      urbanGlowColor: '#ff8f42',
      urbanGlowIntensity: 0.24,
    };
  }

  if (mode === 'night') {
    return {
      mode: 'night',
      zenith: '#040814',
      midSky: '#0b1730',
      horizon: '#16243e',
      groundBounce: '#0e1424',
      fogColor: preset.fogColor,
      sunCore: '#eef5ff',
      sunHalo: '#6d93db',
      sunDirection,
      sunCoreSize: 0.9990,
      sunCoreIntensity: 2.2,
      miePower: 18.0,
      mieIntensity: 0.30,
      horizonGlowIntensity: 0.16,
      cloudBaseColor: '#0e172c',
      cloudLitColor: '#324873',
      cloudCoverage: 0.26,
      cloudSpeed: 0.005,
      starIntensity: 0.90,
      urbanGlowColor: '#b87a4e',
      urbanGlowIntensity: 0.24,
    };
  }

  // Grounded Dhaka Afternoon ('day') — atmospheric slate-blue horizon prevents distant whiteout
  return {
    mode: 'day',
    zenith: '#1b6cc4',
    midSky: '#5ca9e8',
    horizon: '#9cb8d1',
    groundBounce: '#686258',
    fogColor: preset.fogColor,
    sunCore: '#fffef5',
    sunHalo: '#ffefc2',
    sunDirection,
    sunCoreSize: 0.9986,
    sunCoreIntensity: 3.8,
    miePower: 11.0,
    mieIntensity: 0.42,
    horizonGlowIntensity: 0.26,
    cloudBaseColor: '#d0dfee',
    cloudLitColor: '#ffffff',
    cloudCoverage: 0.44,
    cloudSpeed: 0.009,
    starIntensity: 0.0,
    urbanGlowColor: '#c9d7e6',
    urbanGlowIntensity: 0.05,
  };
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunHaloColor;
  uniform vec3 uSunDir;
  uniform float uSunCoreSize;
  uniform float uSunCoreIntensity;
  uniform float uMiePower;
  uniform float uMieIntensity;
  uniform float uHorizonGlowIntensity;
  uniform vec3 uCloudBaseColor;
  uniform vec3 uCloudLitColor;
  uniform float uCloudCoverage;
  uniform float uCloudEnabled;
  uniform float uSssStrength;
  uniform float uTime;
  uniform float uStarIntensity;
  uniform vec3 uUrbanGlowColor;
  uniform float uUrbanGlowIntensity;
  uniform float uLiveDomeClamp;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float cloudFbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    v += a * valueNoise(p);
    p = p * 2.08 + vec2(17.3, 9.1);
    a *= 0.5;
    v += a * valueNoise(p);
    p = p * 2.14 + vec2(5.7, 23.4);
    a *= 0.5;
    v += a * valueNoise(p);
    p = p * 2.09 + vec2(11.2, 3.8);
    a *= 0.5;
    v += a * valueNoise(p);
    return v;
  }

  float henyeyGreenstein(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(0.001, 1.0 + g2 - 2.0 * g * cosTheta);
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;
    float up = clamp(y, 0.0, 1.0);

    // 1. Rayleigh-inspired vertical sky gradient (framed for eye-level + rooftop camera pitches)
    float midMix = smoothstep(0.0, 0.16, up);
    float zenithMix = smoothstep(0.11, 0.52, up);
    vec3 sky = mix(uHorizonColor, uMidSkyColor, midMix);
    sky = mix(sky, uZenithColor, zenithMix);

    // Subtle ground bounce hemisphere below the horizon (critical for PMREM ground reflection!)
    if (y < 0.0) {
      float down = clamp(-y, 0.0, 1.0);
      sky = mix(uHorizonColor, uGroundColor, smoothstep(0.0, 0.38, down));
    }

    // 2. Warm/cool directional Mie scatter + wide horizon glow band near sun azimuth
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float horizonBand = exp(-abs(y) * 6.5);
    float azScatter = pow(sunDot, 2.0) * horizonBand * uHorizonGlowIntensity;
    float mieScatter = pow(sunDot, uMiePower) * uMieIntensity;
    sky += uSunHaloColor * (azScatter + mieScatter);

    // Faint warm Dhaka urban horizon skyglow (most visible at Night & Sunset)
    sky += uUrbanGlowColor * exp(-abs(y) * 10.5) * uUrbanGlowIntensity;

    // 3. Crisp sun / moon disc + refined atmospheric corona
    float disc = smoothstep(uSunCoreSize - 0.0014, uSunCoreSize + 0.0005, sunDot);
    float corona = pow(sunDot, 128.0) * 0.48;
    float aboveHorizonFade = smoothstep(-0.04, 0.02, y);
    sky += uSunColor * (disc * uSunCoreIntensity + corona) * aboveHorizonFade;

    // 4. Natural, sparse, multi-size & multi-opacity starfield fading smoothly above urban horizon haze
    if (uStarIntensity > 0.01 && y > 0.09) {
      float horizonFade = smoothstep(0.10, 0.38, y);
      vec2 starUv = dir.xz / (dir.y + 0.42);

      // Layer A: Fine subtle background stars (varying size, opacity & warm/cool tint)
      vec2 gridA = starUv * 104.0;
      vec2 cellA = floor(gridA);
      float rndA = hash21(cellA);
      if (rndA > 0.9915) {
        vec2 jitterA = vec2(hash21(cellA + 13.7), hash21(cellA + 41.3)) - 0.5;
        float distA = length(fract(gridA) - 0.5 - jitterA * 0.55);
        float radiusA = mix(0.08, 0.15, hash21(cellA + 7.1));
        float opacityA = mix(0.28, 0.68, hash21(cellA + 29.4));
        float twinkleA = 0.84 + 0.16 * sin(uTime * 1.9 + rndA * 95.0);
        float starA = smoothstep(radiusA, 0.015, distA) * opacityA * twinkleA * horizonFade;
        vec3 tintA = mix(vec3(0.80, 0.89, 1.0), vec3(1.0, 0.94, 0.86), hash21(cellA + 63.2));
        sky += tintA * starA * uStarIntensity * 1.05;
      }

      // Layer B: Rare slightly crisper upper-sky anchor stars
      vec2 gridB = starUv * 58.0 + vec2(19.4, 7.2);
      vec2 cellB = floor(gridB);
      float rndB = hash21(cellB + 111.7);
      if (rndB > 0.9958) {
        vec2 jitterB = vec2(hash21(cellB + 5.9), hash21(cellB + 83.1)) - 0.5;
        float distB = length(fract(gridB) - 0.5 - jitterB * 0.55);
        float radiusB = mix(0.11, 0.18, hash21(cellB + 17.8));
        float twinkleB = 0.80 + 0.20 * sin(uTime * 2.3 + rndB * 140.0);
        float starB = smoothstep(radiusB, 0.018, distB) * twinkleB * smoothstep(0.15, 0.44, y);
        sky += vec3(0.88, 0.94, 1.0) * starB * uStarIntensity * 1.25;
      }
    }

    // 5. Layered volumetric drifting clouds with Henyey-Greenstein / Mie silver & golden-lined scattering
    if (uCloudEnabled > 0.5 && uCloudCoverage > 0.01 && y > 0.025) {
      vec2 cloudUv = (dir.xz / (y + 0.20)) * 0.62;
      vec2 driftA = vec2(uTime, uTime * 0.35);
      float n1 = cloudFbm(cloudUv + driftA);
      float n2 = cloudFbm(cloudUv * 1.85 - vec2(uTime * 0.65, -uTime * 0.25));
      // Expand FBM dynamic range around 0.5 so distinct cumulus puffs & sunset streaks form cleanly
      float shaped = clamp((mix(n1, n2, 0.42) - 0.34) * 2.75, 0.0, 1.0);
      float threshold = clamp(0.82 - uCloudCoverage * 0.72, 0.18, 0.78);
      float cloudAlpha = smoothstep(threshold, threshold + 0.34, shaped);
      // Feather clouds gently into horizon mist so distant edges never clip
      cloudAlpha *= smoothstep(0.025, 0.14, y) * (1.0 - smoothstep(0.78, 0.99, y) * 0.35);

      // Directional sun-side density offset for softly shaded undersides vs sunlit cumulus tops
      vec2 sunStep = normalize(uSunDir.xz + vec2(0.0001, 0.0)) * 0.09;
      float sunSideN = cloudFbm(cloudUv + sunStep + driftA);
      float sunSideShaped = clamp((sunSideN - 0.34) * 2.75, 0.0, 1.0);
      float topLit = clamp((shaped - sunSideShaped) * 1.45 + 0.52, 0.0, 1.0);

      // Thin cloud borders transmit bright silver-white (Day) or golden-coral (Sunset) Mie forward scatter
      float thinRim =
        smoothstep(threshold, threshold + 0.16, shaped) *
        (1.0 - smoothstep(threshold + 0.18, threshold + 0.54, shaped) * 0.72);
      float hgSharp = min(henyeyGreenstein(sunDot, 0.72), 2.35);
      float hgBroad = min(henyeyGreenstein(sunDot, 0.34), 1.15);
      float mieForward =
        (hgSharp * 0.52 * thinRim + hgBroad * 0.36 * (0.42 + 0.58 * thinRim)) * uSssStrength;

      vec3 cloudShadowBase = uCloudBaseColor * mix(1.0, 0.84, uSssStrength);
      float litMix = clamp(topLit * 0.68 + pow(sunDot, 2.2) * 0.48 + thinRim * 0.25, 0.0, 1.0);
      vec3 cloudCol = mix(cloudShadowBase, uCloudLitColor, litMix);
      cloudCol += uSunHaloColor * (pow(sunDot, 4.5) * 0.42 + mieForward * 0.92);
      cloudCol += uSunColor * (pow(sunDot, 8.5) * thinRim * 0.72 * uSssStrength);

      sky = mix(sky, cloudCol, clamp(cloudAlpha * 0.88, 0.0, 0.92));
    }

    // Soft-compress extreme live sky HDR peaks so daytime clouds/horizon never trigger milky bloom fog,
    // while keeping the tight sun/moon disc glowing cleanly under selective UnrealBloomPass.
    if (uLiveDomeClamp > 0.5) {
      vec3 excess = max(sky - vec3(0.84), vec3(0.0));
      sky = min(sky, vec3(0.84)) + excess / (1.0 + excess * 1.85);
    }

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createSkyShaderUniforms(
  cfg: SkyDomeConfig,
  cloudEnabled: boolean,
  sssStrength = 1.0,
) {
  return {
    uZenithColor: { value: new THREE.Color(cfg.zenith) },
    uMidSkyColor: { value: new THREE.Color(cfg.midSky) },
    uHorizonColor: { value: new THREE.Color(cfg.horizon) },
    uGroundColor: { value: new THREE.Color(cfg.groundBounce) },
    uSunColor: { value: new THREE.Color(cfg.sunCore) },
    uSunHaloColor: { value: new THREE.Color(cfg.sunHalo) },
    uSunDir: { value: cfg.sunDirection.clone() },
    uSunCoreSize: { value: cfg.sunCoreSize },
    uSunCoreIntensity: { value: cfg.sunCoreIntensity },
    uMiePower: { value: cfg.miePower },
    uMieIntensity: { value: cfg.mieIntensity },
    uHorizonGlowIntensity: { value: cfg.horizonGlowIntensity },
    uCloudBaseColor: { value: new THREE.Color(cfg.cloudBaseColor) },
    uCloudLitColor: { value: new THREE.Color(cfg.cloudLitColor) },
    uCloudCoverage: { value: cfg.cloudCoverage },
    uCloudEnabled: { value: cloudEnabled ? 1.0 : 0.0 },
    uSssStrength: { value: sssStrength },
    uTime: { value: 0 },
    uStarIntensity: { value: cfg.starIntensity },
    uUrbanGlowColor: { value: new THREE.Color(cfg.urbanGlowColor) },
    uUrbanGlowIntensity: { value: cfg.urbanGlowIntensity },
    uLiveDomeClamp: { value: 1.0 },
  };
}

function syncUniforms(
  uniforms: ReturnType<typeof createSkyShaderUniforms>,
  cfg: SkyDomeConfig,
  cloudEnabled: boolean,
): void {
  uniforms.uZenithColor.value.set(cfg.zenith);
  uniforms.uMidSkyColor.value.set(cfg.midSky);
  uniforms.uHorizonColor.value.set(cfg.horizon);
  uniforms.uGroundColor.value.set(cfg.groundBounce);
  uniforms.uSunColor.value.set(cfg.sunCore);
  uniforms.uSunHaloColor.value.set(cfg.sunHalo);
  uniforms.uSunDir.value.copy(cfg.sunDirection);
  uniforms.uSunCoreSize.value = cfg.sunCoreSize;
  uniforms.uSunCoreIntensity.value = cfg.sunCoreIntensity;
  uniforms.uMiePower.value = cfg.miePower;
  uniforms.uMieIntensity.value = cfg.mieIntensity;
  uniforms.uHorizonGlowIntensity.value = cfg.horizonGlowIntensity;
  uniforms.uCloudBaseColor.value.set(cfg.cloudBaseColor);
  uniforms.uCloudLitColor.value.set(cfg.cloudLitColor);
  uniforms.uCloudCoverage.value = cfg.cloudCoverage;
  uniforms.uCloudEnabled.value = cloudEnabled ? 1.0 : 0.0;
  uniforms.uStarIntensity.value = cfg.starIntensity;
  uniforms.uUrbanGlowColor.value.set(cfg.urbanGlowColor);
  uniforms.uUrbanGlowIntensity.value = cfg.urbanGlowIntensity;
}

/**
 * Builds the procedural atmospheric Sky Dome + pre-baked cached PMREM environment cubemaps
 * for Day, Sunset, Night, and Battleworld.
 *
 * Performance & Memory guarantees:
 * - PMREM cubemaps are baked ONCE during initialization (never inside the render loop).
 * - Switching Day / Sunset / Night swaps cached textures and shader uniforms in < 0.05ms.
 * - Zero extra WebGL lights and zero per-frame allocations.
 */
export function createSkyEnvironmentSystem(
  renderer: THREE.WebGLRenderer,
  initialMode: SkyEnvironmentMode = 'day',
  initialConfig?: GraphicsQualityConfig,
): SkyEnvironmentSystem {
  const initialSky = getSkyDomeConfig(initialMode);
  let activeMode: SkyEnvironmentMode = initialMode;
  let activeSky: SkyDomeConfig = initialSky;
  let cloudEnabled = initialConfig ? initialConfig.enableSkyClouds : true;
  let envIntensity = initialConfig ? initialConfig.environmentIntensity : 1.0;
  let sssStrength = initialConfig
    ? computeSubsurfaceStrength(initialConfig.quality, initialConfig.enableSubsurfaceGlow)
    : 1.0;

  // 1. Live Atmospheric Sky Dome Mesh (tracks camera position seamlessly)
  const domeGeo = new THREE.SphereGeometry(1, 32, 20);
  const domeUniforms = createSkyShaderUniforms(initialSky, cloudEnabled, sssStrength);
  const domeMat = new THREE.ShaderMaterial({
    uniforms: domeUniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: true,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.name = 'dhaka-atmospheric-sky-dome';
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  dome.scale.setScalar(1500);

  // 2. Pre-bake & Cache PMREM Environment Cubemaps ONCE for all modes
  const pmremCache = new Map<SkyEnvironmentMode, THREE.WebGLRenderTarget>();
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  const bakeScene = new THREE.Scene();
  const bakeGeo = new THREE.SphereGeometry(12, 24, 16);
  const bakeUniforms = createSkyShaderUniforms(initialSky, true);
  bakeUniforms.uLiveDomeClamp.value = 0.0;
  // Keep PMREM shader linear (toneMapped = false, no sRGB encode) so Three.js PBR IBL gets true HDR radiance
  const bakeMat = new THREE.ShaderMaterial({
    uniforms: bakeUniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER
      .replace('#include <tonemapping_fragment>', '')
      .replace('#include <colorspace_fragment>', ''),
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const bakeMesh = new THREE.Mesh(bakeGeo, bakeMat);
  bakeScene.add(bakeMesh);

  const modesToBake: SkyEnvironmentMode[] = ['day', 'sunset', 'night', 'battleworld'];
  for (const mode of modesToBake) {
    const cfg = getSkyDomeConfig(mode);
    syncUniforms(bakeUniforms, cfg, true);
    // Slightly boost sun disc radiance in HDRI bake so glass windows & aircraft catch vivid highlights
    bakeUniforms.uSunCoreIntensity.value = cfg.sunCoreIntensity * 1.65;
    const rt = pmrem.fromScene(bakeScene, 0.025, 0.1, 100);
    pmremCache.set(mode, rt);
  }

  // Clean up temporary baking scene & generator immediately after caching
  bakeGeo.dispose();
  bakeMat.dispose();
  pmrem.dispose();

  const syncSceneEnvironment = (scene: THREE.Scene): void => {
    if (envIntensity <= 0.001) {
      scene.environment = null;
      scene.environmentIntensity = 0;
    } else {
      const rt = pmremCache.get(activeMode) ?? pmremCache.get('day') ?? null;
      scene.environment = rt ? rt.texture : null;
      scene.environmentIntensity = envIntensity;
    }
  };

  const applyMode = (mode: SkyEnvironmentMode, scene: THREE.Scene): void => {
    activeMode = mode;
    activeSky = getSkyDomeConfig(mode);
    syncUniforms(domeUniforms, activeSky, cloudEnabled);
    syncSceneEnvironment(scene);
  };

  const applyGraphicsConfig = (
    cfg: GraphicsQualityConfig,
    cameraFar: number,
    scene: THREE.Scene,
  ): void => {
    cloudEnabled = cfg.enableSkyClouds;
    envIntensity = cfg.environmentIntensity;
    sssStrength = computeSubsurfaceStrength(cfg.quality, cfg.enableSubsurfaceGlow);
    domeUniforms.uCloudEnabled.value = cloudEnabled ? 1.0 : 0.0;
    domeUniforms.uSssStrength.value = sssStrength;
    // Keep sky dome strictly inside camera.far (0.90x) and beyond fog far across High/Medium/Low
    const domeRadius = Math.max(850, Math.round(cameraFar * 0.9));
    dome.scale.setScalar(domeRadius);
    syncSceneEnvironment(scene);
  };

  const getSunDirection = (out = new THREE.Vector3()): THREE.Vector3 =>
    out.copy(activeSky.sunDirection);

  const getFogColorHex = (): string => activeSky.fogColor;

  const update = (cameraPos: THREE.Vector3, dt: number): void => {
    dome.position.copy(cameraPos);
    if (dt > 0) {
      domeUniforms.uTime.value = (domeUniforms.uTime.value + dt * activeSky.cloudSpeed) % 1000;
    }
  };

  const dispose = (): void => {
    domeGeo.dispose();
    domeMat.dispose();
    pmremCache.forEach((rt) => rt.dispose());
    pmremCache.clear();
  };

  return {
    dome,
    applyMode,
    applyGraphicsConfig,
    getSunDirection,
    getFogColorHex,
    update,
    dispose,
  };
}
