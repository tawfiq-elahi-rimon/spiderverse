import { AGARGAON_LAKE } from './courses';
import type { GamePhase, GraphicsQuality } from './types';

export const WATER_SURFACE_Y = 0.08;
export const WATER_CAMERA_CLEARANCE_M = 0.45;
export const WATER_SHALLOW_BAND_M = 8.0;
export const WATER_SWIM_DEPTH_THRESHOLD_M = 1.35;
export const WATER_DEEP_BED_DEPTH_M = 2.8;
export const WATER_WADE_SPEED_MULT = 0.82;
export const WATER_SWIM_FOOT_SUBMERGE_M = 1.23; // Feet at -1.15m -> chest/shoulders right at surface (0.08m), head cleanly above!

export const CHARGE_TAP_THRESHOLD_SEC = 0.25;
export const CHARGE_PARTIAL_THRESHOLD_SEC = 1.0;
export const CHARGE_FULL_DURATION_SEC = 3.0;
export const COMBO_RESET_WINDOW_SEC = 1.1;

export const VILLAIN_BLOCK_STANCE_SEC = 0.4;
export const VILLAIN_COUNTER_STRIKE_SEC = 0.45;

export const MRT6_WEB_BARRAGE_STRAND_COUNT = 16; // 14-18 pre-allocated strands
export const MRT6_STOP_TRIGGER_DIST_M = 28.0;
export const MRT6_STOP_HOLD_DURATION_SEC = 3.0;

/**
 * Pure Pause Freeze Guard: returns exact 0 when simulation should be frozen (paused or modal),
 * and safely clamped [0.001, 0.05] when active (prevents resume teleport spikes).
 */
export function computeSimulationDelta(
  rawDtSec: number,
  phase: GamePhase,
  isBlockingModalOpen = false,
): number {
  if (phase === 'paused' || isBlockingModalOpen) {
    return 0;
  }
  if (!Number.isFinite(rawDtSec) || rawDtSec <= 0) {
    return 0.001;
  }
  return Math.min(Math.max(rawDtSec, 0.001), 0.05);
}

/**
 * Returns true if the world simulation (physics, trains, traffic, aviation, AI, particles, water)
 * must be completely frozen for true 100% pause & zero-CPU idle.
 */
export function isSimulationFrozen(phase: GamePhase, isBlockingModalOpen = false): boolean {
  return phase === 'paused' || isBlockingModalOpen;
}

/**
 * Computes approximate signed inward distance in meters from the elliptical shoreline of Agargaon Lake.
 * Returns <= 0 outside the lake, and positive meters inward inside the lake.
 */
export function computeLakeEdgeDistanceM(x: number, z: number): number {
  const dx = x - AGARGAON_LAKE.centerX;
  const dz = z - AGARGAON_LAKE.centerZ;
  const rx = AGARGAON_LAKE.radiusX;
  const rz = AGARGAON_LAKE.radiusZ;
  const nx = dx / rx;
  const nz = dz / rz;
  const rNorm = Math.hypot(nx, nz);
  if (rNorm >= 1.0) return 0;

  if (rNorm < 0.0001) return Math.min(rx, rz);

  // Approximate local radial radius along direction (nx, nz)
  const ux = nx / rNorm;
  const uz = nz / rNorm;
  const localRadius = Math.hypot(ux * rx, uz * rz);
  return Math.max(0, (1.0 - rNorm) * localRadius);
}

/**
 * Computes realistic gradual Agargaon Lake water depth in meters from shoreline to deep center:
 * - 0m..8m from water edge: smoothly slopes 0.0m (ankle) -> 0.5m (knee at ~3.6m) -> 1.1m (waist at 8m)
 * - 8m..18m: transitions smoothly from 1.1m -> 2.8m (deep swim zone)
 * - > 18m: 2.8m deep
 */
export function computeLakeDepthM(x: number, z: number): number {
  const edgeDist = computeLakeEdgeDistanceM(x, z);
  if (edgeDist <= 0) return 0;

  if (edgeDist <= WATER_SHALLOW_BAND_M) {
    const t = edgeDist / WATER_SHALLOW_BAND_M;
    // Slight smooth curve: t=0 -> 0.0m, t=0.45 -> ~0.50m, t=1.0 -> 1.10m
    return 1.1 * Math.pow(t, 0.98);
  }

  const deepT = Math.min(1, (edgeDist - WATER_SHALLOW_BAND_M) / 10.0);
  const smoothDeep = deepT * deepT * (3 - 2 * deepT);
  return 1.1 + (WATER_DEEP_BED_DEPTH_M - 1.1) * smoothDeep;
}

/**
 * Computes world Y of the sloped lakebed floor at (x, z) inside Agargaon Lake.
 */
export function computeLakeBedY(x: number, z: number): number {
  const depth = computeLakeDepthM(x, z);
  if (depth <= 0) return 0;
  return WATER_SURFACE_Y - depth;
}

export type WaterMovementMode = 'dry' | 'wading' | 'swimming';

export interface WaterMovementInfo {
  mode: WaterMovementMode;
  depthM: number;
  speedMult: number;
  targetFootY: number;
}

/**
 * Determines Spider-Man's water locomotion mode from local water depth:
 * - depth <= 0.02m: dry
 * - 0.02m < depth < 1.35m: upright wading on sloped bed with 0.82x movement drag
 * - depth >= 1.35m: chest-level floating/swimming right at the waterline (head & shoulders cleanly above)
 */
export function computeWaterMovementInfo(depthM: number): WaterMovementInfo {
  if (depthM <= 0.02) {
    return { mode: 'dry', depthM: 0, speedMult: 1.0, targetFootY: 0 };
  }
  if (depthM < WATER_SWIM_DEPTH_THRESHOLD_M) {
    return {
      mode: 'wading',
      depthM,
      speedMult: WATER_WADE_SPEED_MULT,
      targetFootY: WATER_SURFACE_Y - depthM,
    };
  }
  return {
    mode: 'swimming',
    depthM,
    speedMult: 0.72,
    targetFootY: WATER_SURFACE_Y - WATER_SWIM_FOOT_SUBMERGE_M,
  };
}

/**
 * Enforces the camera surface clamp so camera Y never drops below waterSurfaceY + 0.45m over water.
 */
export function clampCameraAboveWater(
  camY: number,
  isNearOrOverWater: boolean,
  waterSurfaceY = WATER_SURFACE_Y,
): number {
  if (!isNearOrOverWater) return camY;
  return Math.max(camY, waterSurfaceY + WATER_CAMERA_CLEARANCE_M);
}

/**
 * Updates High-Graphics-Only `suitWetness` (0..1):
 * - Strictly 0 on Medium & Low quality (zero cost / zero drips).
 * - On High quality: increases based on water depth entered (ankle ~0.35 -> waist/swim 1.0),
 *   and decays smoothly on land over 5–10s (faster when swinging at high wind speed, ~9.5s standing still).
 */
export function updateSuitWetness(
  currentWetness: number,
  inWater: boolean,
  waterDepthM: number,
  speedKmh: number,
  quality: GraphicsQuality,
  dt: number,
): number {
  if (quality !== 'high') return 0;
  const clampedCur = Math.max(0, Math.min(1, currentWetness));
  if (inWater && waterDepthM > 0.03) {
    const targetWet = Math.min(1.0, 0.32 + (waterDepthM / 1.15) * 0.68);
    return Math.max(clampedCur, Math.min(1.0, clampedCur + (targetWet - clampedCur) * Math.min(1, dt * 6.5)));
  }
  if (clampedCur <= 0 || dt <= 0) return 0;
  // Standing still: ~9.5s to dry (1/9.5 = 0.105/s). High speed swinging (200+ km/h): ~5.2s (0.192/s).
  const windFactor = Math.min(1, Math.max(0, speedKmh / 200));
  const dryDurationSec = 9.5 - windFactor * 4.3;
  const next = clampedCur - dt / dryDurationSec;
  return next <= 0.004 ? 0 : next;
}

export interface WetSuitMaterialParams {
  roughness: number;
  albedoMult: number;
  envMapIntensity: number;
}

/**
 * Computes wet PBR material modulation for Spider-Man's suit (applied in-place on High quality).
 */
export function computeWetSuitMaterialParams(
  baseRoughness: number,
  baseEnvIntensity: number,
  wetness: number,
): WetSuitMaterialParams {
  const w = Math.max(0, Math.min(1, wetness));
  const targetRoughness = Math.min(baseRoughness, 0.16);
  return {
    roughness: baseRoughness + (targetRoughness - baseRoughness) * w,
    albedoMult: 1.0 - 0.15 * w, // Darkens to 0.85x when fully soaked (0.82-0.88 range)
    envMapIntensity: baseEnvIntensity + 0.45 * w,
  };
}

/**
 * Returns damage multiplier for Spider-Man's 4-hit quick martial arts combo:
 * 1: Fast Left Jab (1.0x), 2: Heavy Right Cross (1.15x),
 * 3: Spinning Roundhouse Kick (1.35x), 4: Flying Kick / Rising Uppercut Finisher (1.60x)
 */
export function getComboStepMultiplier(step: number): number {
  switch (step) {
    case 1:
      return 1.0;
    case 2:
      return 1.15;
    case 3:
      return 1.35;
    case 4:
      return 1.6;
    default:
      return 1.0;
  }
}

export type ChargeAttackTier = 'quick-tap' | 'partial-heavy' | 'super-power-punch';

export interface ChargeReleaseResult {
  tier: ChargeAttackTier;
  damageMult: number;
  breaksGuard: boolean;
  hitstopSec: number;
  knockbackMult: number;
}

/**
 * Evaluates a Left-Click hold duration (seconds) upon release:
 * - < 1.0s: quick tap combo hit (fires with zero latency on < 0.25s release)
 * - 1.0s..2.99s: Partial Heavy Strike (2.0x DMG + moderate knockback)
 * - >= 3.0s: FULL 3.0s SUPER POWER PUNCH (4.0x DMG, Guard Breaker, 60ms hitstop, heavy knockback)
 */
export function evaluateMeleeChargeRelease(holdSec: number): ChargeReleaseResult {
  if (holdSec >= CHARGE_FULL_DURATION_SEC) {
    return {
      tier: 'super-power-punch',
      damageMult: 4.0,
      breaksGuard: true,
      hitstopSec: 0.06,
      knockbackMult: 2.35,
    };
  }
  if (holdSec >= CHARGE_PARTIAL_THRESHOLD_SEC) {
    return {
      tier: 'partial-heavy',
      damageMult: 2.0,
      breaksGuard: false,
      hitstopSec: 0.032,
      knockbackMult: 1.55,
    };
  }
  return {
    tier: 'quick-tap',
    damageMult: 1.0,
    breaksGuard: false,
    hitstopSec: 0,
    knockbackMult: 1.0,
  };
}

/**
 * Computes normalized 0..1 visual charge progress for the radial crosshair arc & coiled fist aura.
 * Returns 0 during the initial 0.25s quick-tap grace period so fast clicks never flash the charge meter.
 */
export function computeChargeMeterNorm(holdSec: number): number {
  if (holdSec < CHARGE_TAP_THRESHOLD_SEC) return 0;
  return Math.max(0, Math.min(1, holdSec / CHARGE_FULL_DURATION_SEC));
}

/**
 * Anti-stunlock & Hardcore Villain Block/Counter trigger rule:
 * After 3-4 rapid player melee hits (scaled by villain tier) when block cooldown is ready
 * and the incoming strike is NOT a 3.0s Guard-Breaker Super Power Punch, villain raises guard & counters!
 */
export function shouldTriggerVillainBlock(
  consecutiveMeleeHits: number,
  blockCooldownSec: number,
  villainTier: number,
  isGuardBreaker: boolean,
  isWebbed: boolean,
): boolean {
  if (isGuardBreaker || isWebbed || blockCooldownSec > 0) return false;
  // Higher-tier bosses (T5+) block on the 3rd rapid consecutive hit; T1-T4 block on the 4th hit.
  const threshold = villainTier >= 5 ? 3 : 4;
  return consecutiveMeleeHits >= threshold;
}

/**
 * Computes reliable MRT-6 central corridor loop bounds & travel cadence so two autonomous 6-car trains
 * (Northbound + Southbound) regularly pass Mirpur 10 <-> Shewrapara <-> Agargaon <-> Bijoy Sarani every 20-30s.
 */
export function computeMetroCorridorLoopZ(
  currentZ: number,
  dir: -1 | 1,
  minLoopZ = -960,
  maxLoopZ = 1040,
): { z: number; dir: -1 | 1; trackOffset: number; wrapped: boolean } {
  if (dir < 0 && currentZ < minLoopZ) {
    return { z: maxLoopZ, dir: -1, trackOffset: -2.6, wrapped: true };
  }
  if (dir > 0 && currentZ > maxLoopZ) {
    return { z: minLoopZ, dir: 1, trackOffset: 2.6, wrapped: true };
  }
  return { z: currentZ, dir, trackOffset: dir < 0 ? -2.6 : 2.6, wrapped: false };
}

/**
 * Computes deterministic anchor offsets for the iconic 16-strand train-stopping web barrage fanning
 * from Spider-Man's hands & chest to viaduct parapet walls, overhead catenary gantries, and building facades.
 */
export interface WebBarrageAnchorOffset {
  side: -1 | 1;
  origin: 'leftHand' | 'rightHand' | 'chest';
  lateralX: number;
  targetY: number;
  behindZ: number;
  phase: number;
}

export function buildWebBarrageAnchorLayout(count = MRT6_WEB_BARRAGE_STRAND_COUNT): WebBarrageAnchorOffset[] {
  const layout: WebBarrageAnchorOffset[] = [];
  const clamped = Math.max(14, Math.min(18, count));
  for (let i = 0; i < clamped; i++) {
    const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const band = Math.floor(i / 2); // 0..7
    // Mix viaduct parapet walls (5.65m), overhead catenary gantries (5.55m high), and nearby buildings (14-22m wide)
    let lateralX: number;
    let targetY: number;
    let behindZ: number;
    if (band < 3) {
      // Lower & upper concrete viaduct parapet walls
      lateralX = side * 5.68;
      targetY = 14.95 + band * 0.42;
      behindZ = 4.5 + band * 4.8;
    } else if (band < 5) {
      // Overhead steel catenary portal posts & crossbeam
      lateralX = side * (band === 3 ? 5.55 : 4.2);
      targetY = band === 3 ? 18.6 : 20.4;
      behindZ = 8.5 + (band - 3) * 7.0;
    } else {
      // Nearby Dhaka building facades flanking Begum Rokeya Sarani
      lateralX = side * (16.5 + (band - 5) * 4.5);
      targetY = 16.5 + (band - 5) * 3.8;
      behindZ = 10.0 + (band - 5) * 6.5;
    }
    const origin: 'leftHand' | 'rightHand' | 'chest' =
      band % 3 === 2 ? 'chest' : side < 0 ? 'leftHand' : 'rightHand';
    layout.push({
      side,
      origin,
      lateralX,
      targetY,
      behindZ,
      phase: i * 1.17,
    });
  }
  return layout;
}
