import * as THREE from 'three';
import type { GraphicsQualityConfig } from './graphicsConfig';

export interface ActiveShadowConfig {
  shadowsActive: boolean;
  effectiveMapSize: number;
  frustumHalfSize: number;
  lightDist: number;
}

export interface ShadowDiscState {
  visible: boolean;
  opacity: number;
  scale: number;
}

// Module-level scratch vectors to guarantee ZERO per-frame heap allocations
const _lightDir = new THREE.Vector3();
const _upRef = new THREE.Vector3();
const _lightRight = new THREE.Vector3();
const _lightUp = new THREE.Vector3();

/**
 * Computes a texel-snapped DirectionalLight + target pose in light space so static
 * Dhaka buildings, viaduct piers, and trees never suffer shadow-edge pixel crawling
 * or shimmer while Spider-Man runs or swings across the city.
 *
 * Zero per-frame GC allocations when `outTarget` and `outLightPos` are pre-allocated.
 */
export function computeTexelSnappedShadowPose(
  focusX: number,
  focusY: number,
  focusZ: number,
  sunDir: THREE.Vector3,
  frustumHalfSize: number,
  shadowMapSize: number,
  lightDist: number,
  outTarget: THREE.Vector3,
  outLightPos: THREE.Vector3,
): { worldUnitsPerTexel: number } {
  // Clamp minimum light elevation (~12.7°) so low golden-hour sunset shadows stay long
  // and dramatic without clipping outside the orthographic shadow depth range.
  _lightDir.set(sunDir.x, Math.max(0.22, sunDir.y), sunDir.z).normalize();

  if (Math.abs(_lightDir.y) > 0.99) {
    _upRef.set(0, 0, 1);
  } else {
    _upRef.set(0, 1, 0);
  }

  _lightRight.crossVectors(_upRef, _lightDir).normalize();
  _lightUp.crossVectors(_lightDir, _lightRight).normalize();

  const safeMapSize = Math.max(1, shadowMapSize);
  const worldUnitsPerTexel = (frustumHalfSize * 2) / safeMapSize;

  const rx = focusX * _lightRight.x + focusY * _lightRight.y + focusZ * _lightRight.z;
  const ry = focusX * _lightUp.x + focusY * _lightUp.y + focusZ * _lightUp.z;
  const rz = focusX * _lightDir.x + focusY * _lightDir.y + focusZ * _lightDir.z;

  const snappedRx = Math.round(rx / worldUnitsPerTexel) * worldUnitsPerTexel;
  const snappedRy = Math.round(ry / worldUnitsPerTexel) * worldUnitsPerTexel;

  outTarget.set(
    _lightRight.x * snappedRx + _lightUp.x * snappedRy + _lightDir.x * rz,
    _lightRight.y * snappedRx + _lightUp.y * snappedRy + _lightDir.y * rz,
    _lightRight.z * snappedRx + _lightUp.z * snappedRy + _lightDir.z * rz,
  );

  outLightPos.copy(outTarget).addScaledVector(_lightDir, lightDist);

  return { worldUnitsPerTexel };
}

/**
 * Configures renderer & main sun/moon DirectionalLight shadow parameters for High/Medium/Low.
 * Safely disposes & recreates the shadow WebGLRenderTarget whenever shadow resolution changes.
 */
export function applyShadowQualityToLight(
  renderer: THREE.WebGLRenderer,
  keyLight: THREE.DirectionalLight,
  cfg: GraphicsQualityConfig,
  isSoftwareGl: boolean,
): ActiveShadowConfig {
  const shadowsActive = cfg.enableSoftShadows && cfg.shadowMapSize > 0;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.enabled = shadowsActive;
  keyLight.castShadow = shadowsActive;

  if (!shadowsActive) {
    renderer.shadowMap.needsUpdate = true;
    return {
      shadowsActive: false,
      effectiveMapSize: 0,
      frustumHalfSize: 0,
      lightDist: 250,
    };
  }

  // Real GPUs run full 2048 (High) / 1024 (Medium); CPU software WebGL caps map at 512 & tighter frustum
  // so SwiftShader stays fast & responsive while still rendering genuine PCFSoftShadowMap shadows
  const effectiveMapSize = isSoftwareGl ? Math.min(cfg.shadowMapSize, 512) : cfg.shadowMapSize;
  const frustumHalfSize = isSoftwareGl
    ? Math.min(cfg.shadowFrustumHalfSize, 75)
    : cfg.shadowFrustumHalfSize;

  const prevW = keyLight.shadow.mapSize.width;
  const prevH = keyLight.shadow.mapSize.height;

  if (prevW !== effectiveMapSize || prevH !== effectiveMapSize) {
    keyLight.shadow.mapSize.set(effectiveMapSize, effectiveMapSize);
    if (keyLight.shadow.map) {
      keyLight.shadow.map.dispose();
      keyLight.shadow.map = null;
    }
  }

  const cam = keyLight.shadow.camera;
  cam.left = -frustumHalfSize;
  cam.right = frustumHalfSize;
  cam.top = frustumHalfSize;
  cam.bottom = -frustumHalfSize;
  cam.near = cfg.shadowCameraNear;
  cam.far = cfg.shadowCameraFar;
  cam.updateProjectionMatrix();

  keyLight.shadow.bias = cfg.shadowBias;
  keyLight.shadow.normalBias = cfg.shadowNormalBias;
  keyLight.shadow.radius = cfg.shadowRadius;
  renderer.shadowMap.needsUpdate = true;

  // Position light ~44% into [near, far] so tall Dhaka towers ahead AND streets below stay in range
  const lightDist = Math.round(cfg.shadowCameraFar * 0.44);

  return {
    shadowsActive: true,
    effectiveMapSize,
    frustumHalfSize,
    lightDist,
  };
}

/**
 * Computes visibility, opacity, and scale for the fallback circular contact shadow disc
 * underneath Spider-Man:
 * - When real soft shadows are active (`High` / `Medium`): hidden below 8m altitude so it never
 *   doubles up on top of Spider-Man's real articulated shadow; gently fades in above 8m as a subtle
 *   landing-spot indicator when swinging high (> 12m).
 * - When real shadows are disabled (`Low`): active normally as the lightweight grounding disc.
 */
export function computeShadowDiscState(
  shadowsActive: boolean,
  grounded: boolean,
  altitudeAboveGround: number,
  out: ShadowDiscState = { visible: false, opacity: 0, scale: 1 },
): ShadowDiscState {
  const alt = Math.max(0, altitudeAboveGround);

  if (!shadowsActive) {
    if (!grounded && alt > 36) {
      out.visible = false;
      out.opacity = 0;
      out.scale = 1;
      return out;
    }
    const falloff = Math.max(0.16, 1 - alt / 38);
    out.visible = true;
    out.opacity = grounded ? 0.56 : 0.56 * falloff;
    out.scale = Math.max(0.58, 1 - alt * 0.012);
    return out;
  }

  if (grounded || alt <= 8) {
    out.visible = false;
    out.opacity = 0;
    out.scale = 1;
    return out;
  }

  if (alt < 12) {
    const t = (alt - 8) / 4;
    out.visible = true;
    out.opacity = t * 0.24;
    out.scale = 1.15;
    return out;
  }

  const highT = Math.min(1, (alt - 12) / 140);
  out.visible = true;
  out.opacity = Math.max(0.08, 0.24 * (1 - highT * 0.65));
  out.scale = Math.max(0.75, 1.25 - highT * 0.45);
  return out;
}
