import * as THREE from 'three';
import type { GraphicsQualityConfig } from './graphicsConfig';
import type { SkyEnvironmentMode } from './skyEnvironment';
import type { GraphicsQuality } from './types';

export interface SubsurfaceMoodPalette {
  mode: SkyEnvironmentMode;
  sunColorHex: string;
  foliageTintHex: string;
  foliageSssScale: number;
  rimMoodMultiplier: number;
}

export interface SharedSubsurfaceUniforms {
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uFoliageTint: { value: THREE.Color };
  uFoliageSssScale: { value: number };
  uRimMoodScale: { value: number };
  uSssStrength: { value: number };
}

/**
 * Deterministic SSS & Rim lighting palette per Dhaka time-of-day / Battleworld mood.
 * - Day: Warm daylight (#fff2d6) with lush emerald-chartreuse backlit foliage translucency.
 * - Sunset: Rich golden amber (#ff9c42) with dramatic backlit canopy & silhouette rim glow.
 * - Night: Cool silver-blue moonlight (#7aa8ff) with crisp silhouette readability & restrained canopy scatter.
 */
export function getSubsurfaceMoodPalette(mode: SkyEnvironmentMode): SubsurfaceMoodPalette {
  if (mode === 'sunset') {
    return {
      mode: 'sunset',
      sunColorHex: '#ff9c42',
      foliageTintHex: '#a3e635',
      foliageSssScale: 0.88,
      rimMoodMultiplier: 1.28,
    };
  }
  if (mode === 'night') {
    return {
      mode: 'night',
      sunColorHex: '#7aa8ff',
      foliageTintHex: '#357a64',
      foliageSssScale: 0.22,
      rimMoodMultiplier: 1.22,
    };
  }
  if (mode === 'battleworld') {
    return {
      mode: 'battleworld',
      sunColorHex: '#fde68a',
      foliageTintHex: '#a3e635',
      foliageSssScale: 0.82,
      rimMoodMultiplier: 1.3,
    };
  }
  return {
    mode: 'day',
    sunColorHex: '#fff2d6',
    foliageTintHex: '#8cd933',
    foliageSssScale: 0.68,
    rimMoodMultiplier: 1.05,
  };
}

/**
 * Maps centralized GraphicsQuality presets to shader SSS / Rim strength:
 * - High:   1.0 (full foliage SSS + cloud forward scatter + hero/boss rim glow)
 * - Medium: 0.65 (moderate glow with zero extra render passes)
 * - Low:    0.0 (completely disabled)
 */
export function computeSubsurfaceStrength(
  quality: GraphicsQuality,
  enableSubsurfaceGlow: boolean,
): number {
  if (!enableSubsurfaceGlow || quality === 'low') return 0.0;
  if (quality === 'medium') return 0.65;
  return 1.0;
}

/**
 * Pure reference Henyey-Greenstein phase function (mirrors GLSL cloud forward-scattering math).
 */
export function computeHenyeyGreenstein(cosTheta: number, g: number): number {
  const clampedCos = Math.max(-1, Math.min(1, cosTheta));
  const clampedG = Math.max(-0.95, Math.min(0.95, g));
  const g2 = clampedG * clampedG;
  const denom = Math.max(0.001, 1 + g2 - 2 * clampedG * clampedCos);
  return (1 - g2) / (4 * Math.PI * Math.pow(denom, 1.5));
}

/**
 * Pure reference evaluation of backlit foliage translucency & Fresnel character rim factors
 * for deterministic unit-testing of directional alignment.
 */
export function evaluateFoliageBackScatter(viewDir: THREE.Vector3, sunDir: THREE.Vector3): number {
  const dotVal = -(viewDir.x * sunDir.x + viewDir.y * sunDir.y + viewDir.z * sunDir.z);
  const clamped = Math.max(0, Math.min(1, dotVal));
  return Math.pow(clamped, 3.0);
}

export function evaluateCharacterRimFactor(
  normal: THREE.Vector3,
  viewDir: THREE.Vector3,
  sunDir: THREE.Vector3,
): number {
  const nDotV = Math.max(0, normal.x * viewDir.x + normal.y * viewDir.y + normal.z * viewDir.z);
  const fresnel = Math.pow(1 - Math.min(1, nDotV), 3.2);
  const nDotL = normal.x * sunDir.x + normal.y * sunDir.y + normal.z * sunDir.z;
  const sunFacing = Math.max(0, Math.min(1, nDotL * 0.65 + 0.45));
  return fresnel * sunFacing;
}

const DEFAULT_PALETTE = getSubsurfaceMoodPalette('day');

/**
 * Module-shared atmospheric scattering uniform block referenced directly by every patched
 * foliage, hero, and boss MeshStandardMaterial. Mutating `.value` updates every material
 * simultaneously in O(1) with ZERO extra WebGL lights, ZERO material traversals, and ZERO GC.
 */
export const SHARED_SUBSURFACE_UNIFORMS: SharedSubsurfaceUniforms = {
  uSunDir: { value: new THREE.Vector3(0.4, 0.72, -0.56).normalize() },
  uSunColor: { value: new THREE.Color(DEFAULT_PALETTE.sunColorHex) },
  uFoliageTint: { value: new THREE.Color(DEFAULT_PALETTE.foliageTintHex) },
  uFoliageSssScale: { value: DEFAULT_PALETTE.foliageSssScale },
  uRimMoodScale: { value: DEFAULT_PALETTE.rimMoodMultiplier },
  uSssStrength: { value: 1.0 },
};

/**
 * Syncs shared sun/moon color & mood intensities when Day / Sunset / Night / Battleworld changes.
 */
export function syncSubsurfaceSkyMood(
  mode: SkyEnvironmentMode,
  sunDir: THREE.Vector3,
): SubsurfaceMoodPalette {
  const pal = getSubsurfaceMoodPalette(mode);
  if (sunDir.lengthSq() > 1e-6) {
    SHARED_SUBSURFACE_UNIFORMS.uSunDir.value.copy(sunDir).normalize();
  }
  SHARED_SUBSURFACE_UNIFORMS.uSunColor.value.set(pal.sunColorHex);
  SHARED_SUBSURFACE_UNIFORMS.uFoliageTint.value.set(pal.foliageTintHex);
  SHARED_SUBSURFACE_UNIFORMS.uFoliageSssScale.value = pal.foliageSssScale;
  SHARED_SUBSURFACE_UNIFORMS.uRimMoodScale.value = pal.rimMoodMultiplier;
  return pal;
}

/**
 * Syncs shared SSS / Rim strength when Graphics Quality (High / Medium / Low) changes.
 */
export function syncSubsurfaceGraphicsConfig(cfg: GraphicsQualityConfig): number {
  const strength = computeSubsurfaceStrength(cfg.quality, cfg.enableSubsurfaceGlow);
  SHARED_SUBSURFACE_UNIFORMS.uSssStrength.value = strength;
  return strength;
}

/**
 * Zero-GC per-frame sun direction sync (safe to call once per tick).
 */
export function syncSubsurfaceSunDirection(sunDir: THREE.Vector3): void {
  if (sunDir.lengthSq() > 1e-6) {
    SHARED_SUBSURFACE_UNIFORMS.uSunDir.value.copy(sunDir).normalize();
  }
}

const FOLIAGE_SSS_UNIFORM_DECL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFoliageTint;
uniform float uFoliageSssScale;
uniform float uSssStrength;
`;

const FOLIAGE_SSS_FRAGMENT_INJECT = /* glsl */ `
  if (uSssStrength > 0.001) {
    vec3 sssSunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
    vec3 sssUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 sssN = normalize(geometryNormal);
    vec3 sssV = normalize(geometryViewDir);

    // Thin outer-edge canopy translucency mask: thick shaded core stays deep green while
    // translucent leaf borders and sunlit crown tips catch luminous backlit glow!
    float nDotV = max(dot(sssN, sssV), 0.0);
    float edgeThinness = pow(1.0 - nDotV, 1.85);
    float crownLift = smoothstep(-0.15, 0.85, dot(sssN, sssUpView));
    float thinMask = clamp(edgeThinness * 0.92 + crownLift * 0.24, 0.0, 1.0);

    // View-dependent backlit scatter through the tree crown + distorted normal transmission
    vec3 sssHalfBack = normalize(-sssSunView + sssN * 0.48);
    float directBack = pow(clamp(dot(sssV, -sssSunView), 0.0, 1.0), 3.0);
    float normBack = pow(clamp(dot(sssV, sssHalfBack), 0.0, 1.0), 3.2);

    // Subtle wrap-diffuse grazing transmission around the sun-lit canopy silhouette
    float nDotL = dot(sssN, sssSunView);
    float wrapDiffuse = clamp((nDotL + 0.45) / 1.45, 0.0, 1.0);
    float sunSideRim = pow(1.0 - nDotV, 2.3) * (0.28 + 0.72 * wrapDiffuse);

    vec3 foliageGlow = uFoliageTint * uSunColor;
    float sssFactor =
      (directBack * 0.95 + normBack * 0.85) * thinMask +
      sunSideRim * 0.68 +
      wrapDiffuse * crownLift * 0.16;

    outgoingLight += foliageGlow * sssFactor * uFoliageSssScale * uSssStrength;
  }
  #include <opaque_fragment>
`;

/**
 * Injects lightweight backlit Subsurface Scattering (SSS) via `onBeforeCompile` onto Dhaka
 * park & roadside tree canopy `MeshStandardMaterial`s. Preserves 100% of PCF soft shadows.
 */
export function applyFoliageSubsurfaceScattering(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData.dhakaFoliageSssPatched) return;
  mat.userData.dhakaFoliageSssPatched = true;

  const prevOnBeforeCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevOnBeforeCompile) {
      prevOnBeforeCompile(shader, renderer);
    }
    shader.uniforms.uSunDir = SHARED_SUBSURFACE_UNIFORMS.uSunDir;
    shader.uniforms.uSunColor = SHARED_SUBSURFACE_UNIFORMS.uSunColor;
    shader.uniforms.uFoliageTint = SHARED_SUBSURFACE_UNIFORMS.uFoliageTint;
    shader.uniforms.uFoliageSssScale = SHARED_SUBSURFACE_UNIFORMS.uFoliageSssScale;
    shader.uniforms.uSssStrength = SHARED_SUBSURFACE_UNIFORMS.uSssStrength;

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FOLIAGE_SSS_UNIFORM_DECL}`)
      .replace('#include <opaque_fragment>', FOLIAGE_SSS_FRAGMENT_INJECT);
  };
  mat.customProgramCacheKey = () => 'dhaka-foliage-sss-v1';
  mat.needsUpdate = true;
}

const CHAR_RIM_UNIFORM_DECL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uRimMoodScale;
uniform float uSssStrength;
uniform float uRimIntensity;
`;

const CHAR_RIM_FRAGMENT_INJECT = /* glsl */ `
  if (uSssStrength > 0.001 && uRimIntensity > 0.001) {
    vec3 rimSunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
    vec3 rimUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 rimN = normalize(geometryNormal);
    vec3 rimV = normalize(geometryViewDir);

    float fresnel = pow(1.0 - max(dot(rimN, rimV), 0.0), 3.2);
    float sunFacing = clamp(dot(rimN, rimSunView) * 0.65 + 0.45, 0.0, 1.0);
    float skyBias = smoothstep(-0.55, 0.45, dot(rimN, rimUpView)) * 0.42 + 0.58;

    outgoingLight += uSunColor * (fresnel * sunFacing * skyBias * uRimIntensity * uRimMoodScale * uSssStrength);
  }
  #include <opaque_fragment>
`;

/**
 * Injects a refined Fresnel Sun/Moon Rim Light via `onBeforeCompile` onto Spider-Man and
 * Supervillain Boss `MeshStandardMaterial`s so silhouettes pop crisply against Dhaka's skyline.
 */
export function applyCharacterRimGlow(
  mat: THREE.MeshStandardMaterial,
  rimIntensity = 0.3,
): void {
  if (mat.userData.dhakaCharRimPatched) {
    if (mat.userData.dhakaRimIntensityUniform) {
      mat.userData.dhakaRimIntensityUniform.value = rimIntensity;
    }
    return;
  }
  mat.userData.dhakaCharRimPatched = true;
  const rimIntensityUniform = { value: rimIntensity };
  mat.userData.dhakaRimIntensityUniform = rimIntensityUniform;

  const prevOnBeforeCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevOnBeforeCompile) {
      prevOnBeforeCompile(shader, renderer);
    }
    shader.uniforms.uSunDir = SHARED_SUBSURFACE_UNIFORMS.uSunDir;
    shader.uniforms.uSunColor = SHARED_SUBSURFACE_UNIFORMS.uSunColor;
    shader.uniforms.uRimMoodScale = SHARED_SUBSURFACE_UNIFORMS.uRimMoodScale;
    shader.uniforms.uSssStrength = SHARED_SUBSURFACE_UNIFORMS.uSssStrength;
    shader.uniforms.uRimIntensity = rimIntensityUniform;

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CHAR_RIM_UNIFORM_DECL}`)
      .replace('#include <opaque_fragment>', CHAR_RIM_FRAGMENT_INJECT);
  };
  mat.customProgramCacheKey = () => 'dhaka-char-rim-v1';
  mat.needsUpdate = true;
}

/**
 * Traverses a hero or boss rig group and applies subtle Fresnel Sun/Moon Rim Lighting to all
 * opaque MeshStandardMaterials (deduplicated per material instance; skips glowing/transparent VFX).
 */
export function applyCharacterRimGlowToGroup(
  group: THREE.Object3D,
  rimIntensity = 0.34,
): number {
  const seen = new Set<THREE.Material>();
  let patchedCount = 0;

  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < rawMats.length; i++) {
      const mat = rawMats[i];
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (mat.transparent) continue;
      // Skip heavily self-emissive energy cores/eyes so their emissive color stays pure
      if (mat.emissiveIntensity >= 1.2) continue;
      applyCharacterRimGlow(mat, rimIntensity);
      patchedCount++;
    }
  });

  return patchedCount;
}
