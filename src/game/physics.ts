import {
  DHAKA_LEVEL0_RADIUS_M,
  getCorridorCenterX,
  isInsideWater,
} from './courses';
import {
  WATER_SURFACE_Y,
  computeLakeBedY,
  computeLakeDepthM,
  computeWaterMovementInfo,
} from './gameplayUpgrades';
import type {
  BuildingBox,
  Checkpoint,
  InputSnapshot,
  PlayerSimState,
  SwingAnchor,
  TrainCollider,
  Vec3,
  VehicleCollider,
} from './types';

export const PHYSICS = {
  gravity: 34,
  diveGravityMultiplier: 1.95,
  playerRadius: 1.25,
  playerHeight: 3.5,
  walkSpeed: 10,
  runSpeed: 20,
  sprintSpeed: 31,
  jumpVelocity: 21,
  airZipSpeed: 40,
  airZipUpBoost: 13,
  airZipCooldown: 0.72,
  wallClimbSpeed: 26,
  wallRunHorizSpeed: 28,
  swingMinRange: 14,
  swingMaxRange: 215,
  swingPumpAccel: 30,
  swingSteerAccel: 52,
  airSteerAccel: 36,
  swingReelSpeed: 13,
  swingReleaseForwardBoost: 8.6,
  swingReleaseUpBoost: 13.0,
  maxAirSpeed: 94,
  groundFriction: 10.5,
  airDrag: 0.12,
  waterSurfaceY: 0.08,
  waterBedY: -6.2,
  waterSinkGravity: 6.4,
  waterJumpOutVel: 26.5,
  coyoteDuration: 0.14,
  jumpBufferDuration: 0.15,
} as const;

export interface AbilityPhysicsMods {
  swingSpeedMult?: number;
  brakePowerMult?: number;
  pushSpeedMs?: number;
  hpRegenPerSec?: number;
  speedSlowMult?: number;
  telekinesisLocked?: boolean;
  /** Web anchor on a flying aircraft. When set, it wins over building anchors. */
  airAnchor?: SwingAnchor | null;
}

export interface StepEvents {
  jumped: boolean;
  zipped: boolean;
  swingStarted: boolean;
  swingReleased: boolean;
  landed: boolean;
  landingImpact: number;
  checkpointHit: boolean;
  courseCompleted: boolean;
  boundaryClamped: boolean;
  waterSplash: boolean;
  vehicleHit: boolean;
  vehicleHitStrength: number;
  trainHit: boolean;
  trainHitStrength: number;
  trainCarryHit: boolean;
  trainCarryActive: boolean;
  brakingTargetKind: 'none' | 'train' | 'vehicle';
  brakingTargetId: string | null;
  brakingDecel: number;
  brakingHoldStopped: boolean;
  pushVelZ: number;
  canBraceTargetKind: 'none' | 'train' | 'vehicle';
  canWallCling: boolean;
  hpDamageTaken: number;
  hpDamageCause: string | null;
}

export function createInitialPlayerState(
  startPos: Vec3,
  startYaw: number,
  unlockedRadiusM = DHAKA_LEVEL0_RADIUS_M,
  maxHp = 100,
): PlayerSimState {
  const dist = Math.hypot(startPos.x, startPos.z);
  const warningRadius = Math.max(0, unlockedRadiusM - 280);
  return {
    pos: { ...startPos },
    vel: { x: 0, y: 0, z: 0 },
    yaw: startYaw,
    characterYaw: startYaw,
    pitch: -0.06,
    hp: maxHp,
    maxHp,
    damageInvulnTimer: 0,
    timeSinceDamage: 10,
    grounded: true,
    inWater: false,
    waterDepthM: 0,
    waterMode: 'dry',
    suitWetness: 0,
    wallClimbing: false,
    wallRunMode: 'none',
    wallClinging: false,
    wallNormal: { x: 0, y: 0, z: 1 },
    swinging: false,
    diving: false,
    sprinting: false,
    stoppingActive: false,
    pushingActive: false,
    stoppingTargetKind: 'none',
    stoppingIntensity: 0,
    meleeComboStep: 0,
    meleeAnimTimer: 0,
    meleeChargeNorm: 0,
    meleeChargeFull: false,
    webShootAnimTimer: 0,
    steerBank: 0,
    knockbackTimer: 0,
    knockbackStrength: 0,
    trainCarryTimer: 0,
    trainCarryId: null,
    trainCarrySide: 1,
    anchor: null,
    candidateAnchor: null,
    coyoteTimer: PHYSICS.coyoteDuration,
    jumpBufferTimer: 0,
    zipCooldown: 0,
    airTime: 0,
    trickTimer: 0,
    swingChain: 0,
    lastSwingReleaseTime: -10,
    topSpeedKmh: 0,
    totalDistance: 0,
    stridePhase: 0,
    squashY: 1,
    cameraTrauma: 0,
    distanceFromCenter: dist,
    nearBoundary: dist >= warningRadius,
  };
}

function applyGradualDamage(
  state: PlayerSimState,
  events: StepEvents,
  amount: number,
  cause: string,
  invulnSec: number,
): void {
  if (amount <= 0 || state.damageInvulnTimer > 0 || state.hp <= 0) return;
  state.hp = Math.max(0, state.hp - amount);
  state.damageInvulnTimer = invulnSec;
  state.timeSinceDamage = 0;
  events.hpDamageTaken += amount;
  events.hpDamageCause = cause;
}

export function vecLength(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function horizontalSpeed(v: Vec3): number {
  return Math.hypot(v.x, v.z);
}

export function computeForwardDir(yaw: number): Vec3 {
  return { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
}

export function computeRightDir(yaw: number): Vec3 {
  // Right-handed Y-up: forward = (sin y, 0, cos y), right = forward x up = (-cos y, 0, sin y)
  return { x: -Math.cos(yaw), y: 0, z: Math.sin(yaw) };
}

function dampAngle(current: number, target: number, rate: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-rate * dt));
}

/**
 * Find the best web-swing / web-zip anchor point on nearby 60–70 story Dhaka skyscrapers,
 * elevated MRT Line 6 viaduct parapet edges, overhead catenary gantries, arched station roofs,
 * or flared support piers within the player's forward cone.
 */
export function findBestSwingAnchor(
  pos: Vec3,
  vel: Vec3,
  yaw: number,
  buildings: BuildingBox[],
  steerBias = 0, // -1 left, +1 right
  lookPitch = 0, // negative = looking upward toward sky/viaduct
): SwingAnchor | null {
  const fwd = computeForwardDir(yaw);
  const right = computeRightDir(yaw);
  const lowAltitude = pos.y < 5.5;
  const lookingUp = lookPitch < -0.14;
  const minClearanceAboveHero = lowAltitude ? 14.0 : 7.5;

  let bestScore = -Infinity;
  let bestAnchor: SwingAnchor | null = null;

  const evaluateCandidate = (
    ax: number,
    ay: number,
    az: number,
    buildingId: string,
    extraBonus: number,
    maxRopeLen = 132,
  ) => {
    if (ay < pos.y + minClearanceAboveHero) return;
    const dx = ax - pos.x;
    const dy = ay - pos.y;
    const dz = az - pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < PHYSICS.swingMinRange || dist > PHYSICS.swingMaxRange) return;

    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 3.5) return;

    const dirX = dx / horizDist;
    const dirZ = dz / horizDist;
    const forwardDot = dirX * fwd.x + dirZ * fwd.z;
    if (forwardDot < 0.12) return;

    const sideDot = dirX * right.x + dirZ * right.z;
    const idealDist = lowAltitude ? 44 : 66;
    const distScore = 1 - Math.abs(dist - idealDist) / PHYSICS.swingMaxRange;
    const heightAdvantage = Math.min(1, (ay - pos.y) / 52);
    const steerBonus = steerBias !== 0 ? sideDot * steerBias * 0.55 : 0;

    const velHoriz = horizontalSpeed(vel);
    let velBonus = 0;
    if (velHoriz > 5) {
      velBonus = ((dx * vel.x + dz * vel.z) / (horizDist * velHoriz)) * 0.35;
    }

    const score =
      forwardDot * 2.15 + distScore * 1.4 + heightAdvantage * 0.9 + steerBonus + velBonus + extraBonus;
    if (score > bestScore) {
      bestScore = score;
      bestAnchor = {
        point: { x: ax, y: ay, z: az },
        buildingId,
        length: Math.max(14, Math.min(maxRopeLen, dist * 0.9)),
        side: sideDot >= 0 ? 1 : -1,
      };
    }
  };

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    // Skip lower hollow station sub-colliders (platforms/concourse/walls); anchor to the elevated arched roof!
    if (b.style === 'metroStation' && (b.baseY ?? 0) < 18) continue;

    const halfW = b.width * 0.5;
    const halfD = b.depth * 0.5;

    let clampedX: number;
    let clampedZ: number;
    if (b.rotY) {
      const cosY = Math.cos(b.rotY);
      const sinY = Math.sin(b.rotY);
      const relX = pos.x - b.x;
      const relZ = pos.z - b.z;
      const lx = Math.max(-halfW, Math.min(halfW, relX * cosY - relZ * sinY));
      const lz = Math.max(-halfD, Math.min(halfD, relX * sinY + relZ * cosY));
      clampedX = b.x + lx * cosY + lz * sinY;
      clampedZ = b.z - lx * sinY + lz * cosY;
    } else {
      clampedX = Math.max(b.x - halfW, Math.min(pos.x, b.x + halfW));
      clampedZ = Math.max(b.z - halfD, Math.min(pos.z, b.z + halfD));
    }

    const idealAnchorY = Math.max(pos.y + 24, Math.min(b.height, pos.y + 68));
    const anchorY =
      b.style === 'metroPier'
        ? Math.max(b.height, 15.8)
        : b.style === 'metroStation'
          ? Math.max(b.height, 24.4)
          : Math.min(b.height, Math.max(pos.y + 20, idealAnchorY));

    const metroBonus =
      b.style === 'metroStation'
        ? lookingUp && pos.y < 18
          ? 0.95
          : 0.35
        : b.style === 'metroPier'
          ? pos.y < 12.5
            ? 0.45
            : 0.14
          : 0;

    evaluateCandidate(clampedX, anchorY, clampedZ, b.id, metroBonus);
  }

  // First-class elevated MRT-6 viaduct parapet edges & overhead steel catenary gantries
  // along Begum Rokeya Sarani (available at street level and low-to-mid flight!)
  if (pos.y < 26 && pos.z >= -8800 && pos.z <= 6800) {
    const corridorXHere = getCorridorCenterX(pos.z);
    const distToCorridor = Math.abs(pos.x - corridorXHere);
    if (distToCorridor < 64) {
      const sampleSteps = [22, 42];
      for (let s = 0; s < sampleSteps.length; s++) {
        const aheadZ = pos.z + fwd.z * sampleSteps[s];
        const viaductX = getCorridorCenterX(aheadZ);
        const nearEdgeSide = pos.x < viaductX ? -1 : 1;

        // 1. Viaduct parapet bridge edge (ideal for street-to-viaduct vaulting & swinging!)
        const edgeX = viaductX + nearEdgeSide * 5.7;
        const streetToViaductBonus =
          pos.y < 12.5 && distToCorridor < 36
            ? lookingUp
              ? 1.45
              : 0.55
            : 0.18;
        evaluateCandidate(edgeX, 15.9, aheadZ, 'mrt-viaduct-edge', streetToViaductBonus, 58);

        // 2. Overhead steel catenary gantry crossbeam (20.6m — great high swing & zip anchor!)
        const gantryX = viaductX + nearEdgeSide * 2.8;
        const gantryBonus =
          pos.y < 16.0 && distToCorridor < 36
            ? lookingUp
              ? 1.25
              : 0.48
            : 0.25;
        evaluateCandidate(gantryX, 20.6, aheadZ, 'mrt-gantry-portal', gantryBonus, 66);
      }
    }
  }

  return bestAnchor;
}

/**
 * Returns the surface height directly under (x, z).
 * Returns lakebed depth (-6.2m) inside Agargaon Lake water so the hero sinks realistically instead of walking on water!
 * Supports street level (Y = 0) and the elevated MRT Line 6 viaduct deck (Y = 14.2m).
 */
export function getBaseFloorHeight(x: number, z: number, currentY = 0): number {
  if (z >= -8800 && z <= 6800 && currentY >= 12.2) {
    const corridorX = getCorridorCenterX(z);
    if (Math.abs(x - corridorX) <= 7.6) {
      return 14.2;
    }
  }
  if (isInsideWater(x, z)) {
    return computeLakeBedY(x, z);
  }
  return 0;
}

/**
 * Pure simulation step for the hero in Dhaka. Mutates `state` in place for zero-GC 60fps execution.
 * - Independent 360° camera orbit (`state.yaw`) decoupled from character facing (`state.characterYaw`).
 * - Responsive A/D lateral air & web-swing steering with visual banking (`state.steerBank`).
 * - Realistic water sinking physics in Agargaon Lake with splash & web/jump escape.
 * - Moving vehicle collision & velocity-proportional knockback physics.
 */
export function stepPlayerSimulation(
  state: PlayerSimState,
  input: InputSnapshot,
  buildings: BuildingBox[],
  checkpoints: Checkpoint[],
  activeCheckpointIndex: number,
  simTime: number,
  rawDt: number,
  unlockedRadiusM = DHAKA_LEVEL0_RADIUS_M,
  vehicles: VehicleCollider[] = [],
  trains: TrainCollider[] = [],
  lookPitch = 0,
  abilityMods?: AbilityPhysicsMods,
): StepEvents {
  const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
  const swingSpeedMult = abilityMods?.swingSpeedMult ?? 1.0;
  const brakePowerMult = abilityMods?.brakePowerMult ?? 1.0;
  const pushSpeedMs = abilityMods?.pushSpeedMs ?? 6.5;
  const hpRegenPerSec = abilityMods?.hpRegenPerSec ?? 3.5;
  const speedSlowMult = abilityMods?.speedSlowMult ?? 1.0;
  const telekinesisLocked = Boolean(abilityMods?.telekinesisLocked);

  const events: StepEvents = {
    jumped: false,
    zipped: false,
    swingStarted: false,
    swingReleased: false,
    landed: false,
    landingImpact: 0,
    checkpointHit: false,
    courseCompleted: false,
    boundaryClamped: false,
    waterSplash: false,
    vehicleHit: false,
    vehicleHitStrength: 0,
    trainHit: false,
    trainHitStrength: 0,
    trainCarryHit: false,
    trainCarryActive: false,
    brakingTargetKind: 'none',
    brakingTargetId: null,
    brakingDecel: 0,
    brakingHoldStopped: false,
    pushVelZ: 0,
    canBraceTargetKind: 'none',
    canWallCling: false,
    hpDamageTaken: 0,
    hpDamageCause: null,
  };

  state.stoppingActive = false;
  state.pushingActive = false;
  state.stoppingTargetKind = 'none';
  state.stoppingIntensity = 0;

  // Timers & passive out-of-combat HP recovery
  if (state.zipCooldown > 0) state.zipCooldown = Math.max(0, state.zipCooldown - dt);
  if (state.trickTimer > 0) state.trickTimer = Math.max(0, state.trickTimer - dt);
  if (state.knockbackTimer > 0) state.knockbackTimer = Math.max(0, state.knockbackTimer - dt);
  if (state.damageInvulnTimer > 0) state.damageInvulnTimer = Math.max(0, state.damageInvulnTimer - dt);
  if (state.meleeAnimTimer > 0) {
    state.meleeAnimTimer = Math.max(0, state.meleeAnimTimer - dt);
    if (state.meleeAnimTimer === 0) state.meleeComboStep = 0;
  }
  if (state.webShootAnimTimer > 0) state.webShootAnimTimer = Math.max(0, state.webShootAnimTimer - dt);
  if (state.cameraTrauma > 0) state.cameraTrauma = Math.max(0, state.cameraTrauma - dt * 2.2);
  state.squashY += (1 - state.squashY) * (1 - Math.exp(-12 * dt));

  state.timeSinceDamage += dt;
  if (state.hp > 0 && state.hp < state.maxHp && state.timeSinceDamage >= 5.0) {
    state.hp = Math.min(state.maxHp, state.hp + hpRegenPerSec * dt);
  }

  if (input.jumpJustPressed) {
    state.jumpBufferTimer = PHYSICS.jumpBufferDuration;
  } else if (state.jumpBufferTimer > 0) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  // Camera Snap toward next checkpoint [F]
  if (input.snapCameraJustPressed && activeCheckpointIndex >= 0 && activeCheckpointIndex < checkpoints.length) {
    const cp = checkpoints[activeCheckpointIndex];
    state.yaw = Math.atan2(cp.x - state.pos.x, cp.z - state.pos.z);
  }

  // All movement & steering inputs are camera-relative (`state.yaw`)!
  const fwd = computeForwardDir(state.yaw);
  const right = computeRightDir(state.yaw);

  const keyFwd = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
  const keySide = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const moveFwd = Math.max(-1, Math.min(1, keyFwd + input.moveAxisZ));
  const moveSide = Math.max(-1, Math.min(1, keySide + input.moveAxisX));

  let wishX = fwd.x * moveFwd + right.x * moveSide;
  let wishZ = fwd.z * moveFwd + right.z * moveSide;
  const wishMag = Math.min(1, Math.hypot(wishX, wishZ));
  if (wishMag > 0.001) {
    const inv = 1 / Math.hypot(wishX, wishZ);
    wishX *= inv;
    wishZ *= inv;
  }

  // Smooth lateral banking visual cue (-1 left, +1 right) while swinging or flying
  const targetBank = (!state.grounded && !state.wallClimbing && !state.inWater) ? moveSide : 0;
  state.steerBank += (targetBank - state.steerBank) * (1 - Math.exp(-8.5 * dt));

  // Update candidate anchor for HUD aiming indicator when not swinging
  if (!state.swinging) {
    state.candidateAnchor =
      (abilityMods?.airAnchor ? { ...abilityMods.airAnchor, point: { ...abilityMods.airAnchor.point } } : null) ??
      findBestSwingAnchor(
        state.pos,
        state.vel,
        state.yaw,
        buildings,
        moveSide,
        lookPitch,
      );
  } else {
    state.candidateAnchor = null;
  }

  const inKnockback = state.knockbackTimer > 0;
  const inTrainCarry = state.trainCarryTimer > 0;

  // Release Wall-Cling immediately when Left Click is released or interrupted
  if (state.wallClinging && (!input.stopHeld || inKnockback || inTrainCarry || state.inWater)) {
    state.wallClinging = false;
  }

  // Begin Web Swing on E press (or hold in air / escape from water!)
  if (
    !telekinesisLocked &&
    !inKnockback &&
    !inTrainCarry &&
    (input.swingJustPressed || (input.swingHeld && !state.swinging && !state.grounded && (state.airTime > 0.08 || state.inWater)))
  ) {
    let anchor =
      (abilityMods?.airAnchor ? { ...abilityMods.airAnchor, point: { ...abilityMods.airAnchor.point } } : null) ??
      findBestSwingAnchor(state.pos, state.vel, state.yaw, buildings, moveSide, lookPitch);
    // Allow reliable web-escape out of Agargaon Lake if player presses E in water
    if (!anchor && state.inWater && input.swingJustPressed) {
      anchor = {
        point: {
          x: state.pos.x + fwd.x * 58,
          y: 52,
          z: state.pos.z + fwd.z * 58,
        },
        buildingId: 'agargaon-escape-tower',
        length: 56,
        side: moveSide < 0 ? -1 : 1,
      };
    }
    if (anchor) {
      const wasInWater = state.inWater;
      const wasLowOrGrounded = state.grounded || state.pos.y < 5.5;
      state.swinging = true;
      state.inWater = false;
      state.diving = false;
      state.wallClimbing = false;
      state.wallClinging = false;
      state.wallRunMode = 'none';
      state.grounded = false;
      state.anchor = anchor;
      events.swingStarted = true;
      if (wasInWater) {
        events.waterSplash = true;
        state.vel.y = Math.max(state.vel.y, PHYSICS.waterJumpOutVel * 0.88);
      }

      if (simTime - state.lastSwingReleaseTime < 3.4) {
        state.swingChain = Math.min(12, state.swingChain + 1);
      } else {
        state.swingChain = 1;
      }

      const hSpeed = horizontalSpeed(state.vel);
      if (wasLowOrGrounded) {
        // Snappy ground-to-air upward launch + slightly taut initial rope so pendulum lifts cleanly off asphalt!
        const distToAnchor = Math.hypot(
          anchor.point.x - state.pos.x,
          anchor.point.y - state.pos.y,
          anchor.point.z - state.pos.z,
        );
        anchor.length = Math.max(13.5, Math.min(anchor.length, distToAnchor * 0.78, distToAnchor - 4.2));
        state.pos.y += 0.35;
        state.vel.y = Math.max(state.vel.y, 16.8);
        const targetLaunchH = Math.max(hSpeed + 12, 23);
        state.vel.x = fwd.x * targetLaunchH;
        state.vel.z = fwd.z * targetLaunchH;
        state.squashY = 1.18;
      } else if (hSpeed < 20) {
        state.vel.x += fwd.x * 14;
        state.vel.z += fwd.z * 14;
        state.vel.y = Math.max(state.vel.y, 7.5);
      }
    }
  }

  // Release Web Swing (releasing E or hitting Space to slingshot-launch)
  if (state.swinging && (!input.swingHeld || input.swingJustReleased || input.jumpJustPressed)) {
    state.swinging = false;
    state.anchor = null;
    state.lastSwingReleaseTime = simTime;
    events.swingReleased = true;

    const boostMult = input.jumpJustPressed ? 1.3 : 1.0;
    const chainBonus = 1 + Math.min(state.swingChain, 8) * 0.04;
    const hSpeed = horizontalSpeed(state.vel);
    const launchDirX = hSpeed > 3 ? state.vel.x / hSpeed : fwd.x;
    const launchDirZ = hSpeed > 3 ? state.vel.z / hSpeed : fwd.z;

    state.vel.x += launchDirX * PHYSICS.swingReleaseForwardBoost * boostMult * chainBonus;
    state.vel.z += launchDirZ * PHYSICS.swingReleaseForwardBoost * boostMult * chainBonus;
    state.vel.y = Math.max(
      state.vel.y + PHYSICS.swingReleaseUpBoost * boostMult,
      16 * boostMult,
    );
    state.trickTimer = 0.65;
    state.jumpBufferTimer = 0;
    state.squashY = 1.18;
    state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.22);
  }

  // Diving [Q] when airborne & not swinging / not in water / not knocked back
  state.diving =
    !state.grounded &&
    !state.swinging &&
    !state.wallClimbing &&
    !state.inWater &&
    !inKnockback &&
    !inTrainCarry &&
    input.diveHeld;
  state.sprinting = input.sprint && !input.walk;

  // Ground / Coyote / Jump / Water Launch / Air Zip & Viaduct Vault handling
  if (state.grounded) {
    state.coyoteTimer = PHYSICS.coyoteDuration;
    state.airTime = 0;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    state.airTime += dt;
  }

  const isViaductTarget = (a: SwingAnchor | null): boolean =>
    Boolean(
      a &&
        (a.buildingId.startsWith('mrt-viaduct') ||
          a.buildingId.startsWith('mrt-gantry') ||
          a.buildingId.startsWith('mrt-pier') ||
          a.buildingId.startsWith('station-')),
    );

  if (state.jumpBufferTimer > 0 && !state.swinging && !inKnockback && !inTrainCarry) {
    if (state.inWater) {
      // Crisp superhero water launch straight out of Agargaon Lake!
      state.inWater = false;
      state.grounded = false;
      state.jumpBufferTimer = 0;
      state.vel.y = PHYSICS.waterJumpOutVel;
      state.vel.x += (wishMag > 0.1 ? wishX : fwd.x) * 14;
      state.vel.z += (wishMag > 0.1 ? wishZ : fwd.z) * 14;
      state.squashY = 1.2;
      events.jumped = true;
      events.waterSplash = true;
    } else if (
      state.coyoteTimer > 0 &&
      lookPitch < -0.14 &&
      state.pos.y < 13.5 &&
      isViaductTarget(state.candidateAnchor) &&
      state.candidateAnchor
    ) {
      // Street-to-Viaduct Web-Zip Vault: launch directly up & over the MRT-6 parapet onto the 14.2m viaduct deck!
      const ap = state.candidateAnchor.point;
      const toX = ap.x - state.pos.x;
      const toZ = ap.z - state.pos.z;
      const toLen = Math.max(1, Math.hypot(toX, toZ));
      state.grounded = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      state.zipCooldown = PHYSICS.airZipCooldown;
      const vaultSpeed = Math.min(36, Math.max(20, toLen * 0.95));
      state.vel.x = (toX / toLen) * vaultSpeed;
      state.vel.z = (toZ / toLen) * vaultSpeed;
      state.vel.y = Math.max(24.5, Math.sqrt(Math.max(1, 2 * PHYSICS.gravity * (17.5 - state.pos.y))));
      state.trickTimer = 0.5;
      state.squashY = 1.22;
      state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.18);
      events.zipped = true;
    } else if (state.coyoteTimer > 0) {
      state.grounded = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      state.vel.y = PHYSICS.jumpVelocity;
      if (wishMag > 0.1) {
        state.vel.x += wishX * 7;
        state.vel.z += wishZ * 7;
      }
      state.squashY = 1.22;
      events.jumped = true;
    } else if (state.wallClimbing || state.wallClinging) {
      state.wallClimbing = false;
      state.wallClinging = false;
      state.wallRunMode = 'none';
      state.jumpBufferTimer = 0;
      state.pos.x += state.wallNormal.x * 0.45;
      state.pos.z += state.wallNormal.z * 0.45;
      state.vel.x = state.wallNormal.x * 22 + fwd.x * 13;
      state.vel.z = state.wallNormal.z * 22 + fwd.z * 13;
      state.vel.y = 23;
      state.squashY = 1.2;
      events.jumped = true;
    } else if (state.zipCooldown <= 0 && !events.swingReleased) {
      state.jumpBufferTimer = 0;
      state.zipCooldown = PHYSICS.airZipCooldown;
      state.diving = false;
      if (state.pos.y < 14.5 && isViaductTarget(state.candidateAnchor) && state.candidateAnchor) {
        // Mid-air Web-Zip straight onto the elevated MRT-6 viaduct or station platform!
        const ap = state.candidateAnchor.point;
        const toX = ap.x - state.pos.x;
        const toZ = ap.z - state.pos.z;
        const toLen = Math.max(1, Math.hypot(toX, toZ));
        const zipSpd = Math.min(42, Math.max(24, toLen * 1.1));
        state.vel.x = (toX / toLen) * zipSpd;
        state.vel.z = (toZ / toLen) * zipSpd;
        state.vel.y = Math.max(18.5, Math.sqrt(Math.max(1, 2 * PHYSICS.gravity * Math.max(4, 17.2 - state.pos.y))));
      } else {
        const zipX = wishMag > 0.1 ? wishX : fwd.x;
        const zipZ = wishMag > 0.1 ? wishZ : fwd.z;
        const currentH = horizontalSpeed(state.vel);
        const targetSpeed = Math.max(currentH + 8, PHYSICS.airZipSpeed);
        state.vel.x = zipX * targetSpeed;
        state.vel.z = zipZ * targetSpeed;
        const lowBoost = state.pos.y < 6.0 ? 16.5 : PHYSICS.airZipUpBoost;
        state.vel.y = Math.max(state.vel.y * 0.45, 0) + lowBoost;
      }
      state.trickTimer = 0.45;
      state.squashY = 1.15;
      state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.16);
      events.zipped = true;
    }
  }

  // Apply forces per movement mode
  if (telekinesisLocked) {
    // Suspended mid-air by Scarlet Witch's Telekinetic Lift (position controlled by combat sim)
    state.swinging = false;
    state.anchor = null;
    state.grounded = false;
    state.diving = false;
    state.wallClimbing = false;
    state.wallClinging = false;
    state.wallRunMode = 'none';
  } else if (inTrainCarry) {
    // Stage 1 Unblocked Metro Train Impact: pinned strictly outside the diagonal front nose bumper for 1.25s,
    // then Stage 2 launches hero realistically upward & off to the side!
    const tr = trains.find((t) => t.id === state.trainCarryId) ?? null;
    if (tr && tr.speed > 2.0) {
      state.trainCarryTimer = Math.max(0, state.trainCarryTimer - dt);
      const rawFx = tr.dirX ?? 0;
      const rawFz = tr.dirZ ?? tr.dir;
      const fLen = Math.max(0.0001, Math.hypot(rawFx, rawFz));
      const ux = rawFx / fLen;
      const uz = rawFz / fLen;
      const rx = uz;
      const rz = -ux;
      const noseX = tr.x + ux * tr.halfL;
      const noseZ = tr.z + uz * tr.halfL;
      const noseClear = PHYSICS.playerRadius + 0.48;
      const sideOffset = state.trainCarrySide * Math.min(0.55, tr.halfW * 0.3);

      state.pos.x = noseX + ux * noseClear + rx * sideOffset;
      state.pos.z = noseZ + uz * noseClear + rz * sideOffset;
      state.pos.y = Math.max(14.65, tr.y + 0.42);
      state.vel.x = tr.vx;
      state.vel.y = 0;
      state.vel.z = tr.vz;
      state.grounded = false;
      state.characterYaw = Math.atan2(-ux, -uz);
      state.cameraTrauma = Math.max(state.cameraTrauma, 0.36);
      events.trainCarryActive = true;

      if (state.trainCarryTimer <= 0) {
        // Stage 2 Launch: clear upward + sideways knockback arc off the front nose!
        const side = state.trainCarrySide;
        const launchFwd = Math.max(15, tr.speed * 0.56);
        state.vel.x = rx * side * 16.5 + ux * launchFwd;
        state.vel.z = rz * side * 16.5 + uz * launchFwd;
        state.vel.y = 16.8;
        state.pos.x = noseX + ux * (PHYSICS.playerRadius + 1.55) + rx * side * (tr.halfW + PHYSICS.playerRadius + 0.65);
        state.pos.z = noseZ + uz * (PHYSICS.playerRadius + 1.55) + rz * side * (tr.halfW + PHYSICS.playerRadius + 0.65);
        state.pos.y = 15.25;
        state.trainCarryId = null;
        state.knockbackTimer = 0.72;
        state.knockbackStrength = 0.9;
        state.characterYaw = Math.atan2(-state.vel.x, -state.vel.z);
        state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.62);
        state.squashY = 0.72;
        events.trainHit = true;
        events.trainHitStrength = 0.92;
      }
    } else {
      state.trainCarryTimer = 0;
      state.trainCarryId = null;
    }
  } else if (inKnockback) {
    // Realistic brief knockback tumble arc with gravity + air friction
    state.vel.y -= PHYSICS.gravity * dt;
    const damp = Math.exp(-1.8 * dt);
    state.vel.x *= damp;
    state.vel.z *= damp;
    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;
  } else if (state.wallClinging) {
    // Firm Wall-Cling: zero gravity, zero sliding, locked flush to building facade while Left Click is held!
    state.vel.x = 0;
    state.vel.y = 0;
    state.vel.z = 0;
    state.grounded = false;
    state.diving = false;
    state.wallClimbing = false;
    state.wallRunMode = 'none';
    state.characterYaw = dampAngle(
      state.characterYaw,
      Math.atan2(-state.wallNormal.x, -state.wallNormal.z),
      18,
      dt,
    );
  } else if (state.inWater) {
    // Realistic Agargaon Lake bathymetry:
    // 0m..8m from water edge -> upright wading on sloped lakebed (0.82x movement drag)
    // Deep water (depth >= 1.35m) -> smooth buoyant floating/swimming at chest level (head & shoulders above waterline)
    const depthM = computeLakeDepthM(state.pos.x, state.pos.z);
    const waterInfo = computeWaterMovementInfo(depthM);
    state.waterDepthM = depthM;
    state.waterMode = waterInfo.mode;

    if (waterInfo.mode === 'dry') {
      // Smooth exit back onto grassy Agargaon park shoreline
      state.inWater = false;
      state.waterDepthM = 0;
      state.waterMode = 'dry';
      state.pos.y = Math.max(0, state.pos.y);
      state.vel.y = Math.max(0, state.vel.y);
      state.grounded = true;
      events.waterSplash = true;
    } else if (waterInfo.mode === 'wading') {
      // Upright wading on sloped lakebed with natural 0.82x movement drag
      const baseSpeed = input.walk
        ? PHYSICS.walkSpeed
        : input.sprint
          ? PHYSICS.sprintSpeed
          : PHYSICS.runSpeed;
      const maxWadeSpeed = baseSpeed * waterInfo.speedMult * speedSlowMult;
      if (wishMag > 0.08) {
        const targetVx = wishX * maxWadeSpeed;
        const targetVz = wishZ * maxWadeSpeed;
        const accelAlpha = 1 - Math.exp(-9.5 * dt);
        state.vel.x += (targetVx - state.vel.x) * accelAlpha;
        state.vel.z += (targetVz - state.vel.z) * accelAlpha;
        state.stridePhase += dt * horizontalSpeed(state.vel) * 0.42;
      } else {
        const wadeFriction = Math.exp(-8.5 * dt);
        state.vel.x *= wadeFriction;
        state.vel.z *= wadeFriction;
      }
      state.pos.x += state.vel.x * dt;
      state.pos.z += state.vel.z * dt;
      const nextDepth = computeLakeDepthM(state.pos.x, state.pos.z);
      const bedY = WATER_SURFACE_Y - nextDepth;
      state.pos.y += (bedY - state.pos.y) * Math.min(1, dt * 14);
      state.vel.y = 0;
      state.grounded = true;
    } else {
      // Deep water (>= 1.35m): buoyant surface swimming / treading right at waterline (feet ~ -1.15m, head cleanly above!)
      const swimAccel = 18 * speedSlowMult;
      if (wishMag > 0.08) {
        state.vel.x += wishX * swimAccel * dt;
        state.vel.z += wishZ * swimAccel * dt;
        state.stridePhase += dt * Math.max(3.5, horizontalSpeed(state.vel) * 0.55);
      }
      const waterDrag = Math.exp(-3.1 * dt);
      state.vel.x *= waterDrag;
      state.vel.z *= waterDrag;

      // Smooth spring buoyancy toward surface treading level (with subtle gentle wave bob)
      const bobY = Math.sin(simTime * 2.6) * 0.045;
      const targetY = waterInfo.targetFootY + bobY;
      const buoyancyForce = (targetY - state.pos.y) * 9.5;
      state.vel.y += buoyancyForce * dt;
      state.vel.y *= Math.exp(-4.6 * dt);

      state.pos.x += state.vel.x * dt;
      state.pos.y += state.vel.y * dt;
      state.pos.z += state.vel.z * dt;

      // Never sink below sloped lakebed floor
      const bedY = computeLakeBedY(state.pos.x, state.pos.z);
      if (state.pos.y < bedY) {
        state.pos.y = bedY;
        state.vel.y = Math.max(0, state.vel.y);
      }
      state.grounded = false;
    }
  } else if (state.swinging && state.anchor) {
    state.vel.y -= PHYSICS.gravity * dt;

    const pumpInput = moveFwd > 0.1 ? moveFwd : moveFwd < -0.1 ? moveFwd * 0.35 : 0.48;
    state.vel.x += fwd.x * PHYSICS.swingPumpAccel * swingSpeedMult * pumpInput * dt;
    state.vel.z += fwd.z * PHYSICS.swingPumpAccel * swingSpeedMult * pumpInput * dt;

    // Strong, silky-smooth A / D lateral steering while web-swinging!
    if (Math.abs(moveSide) > 0.04) {
      state.vel.x += right.x * moveSide * PHYSICS.swingSteerAccel * dt;
      state.vel.z += right.z * moveSide * PHYSICS.swingSteerAccel * dt;
      // Gently curve existing horizontal velocity vector toward the steering side for responsive carving
      const hSpd = horizontalSpeed(state.vel);
      if (hSpd > 8) {
        const turnAngle = moveSide * 1.15 * dt;
        const cosA = Math.cos(turnAngle);
        const sinA = Math.sin(turnAngle);
        const nvx = state.vel.x * cosA - state.vel.z * sinA;
        const nvz = state.vel.x * sinA + state.vel.z * cosA;
        state.vel.x = nvx;
        state.vel.z = nvz;
      }
    }

    if (input.sprint && state.anchor.length > 18) {
      state.anchor.length = Math.max(18, state.anchor.length - PHYSICS.swingReelSpeed * dt);
    }

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;

    // Enforce taut pendulum rope constraint
    const rx = state.pos.x - state.anchor.point.x;
    const ry = state.pos.y - state.anchor.point.y;
    const rz = state.pos.z - state.anchor.point.z;
    const dist = Math.hypot(rx, ry, rz);

    if (dist > state.anchor.length && dist > 0.001) {
      const nx = rx / dist;
      const ny = ry / dist;
      const nz = rz / dist;

      state.pos.x = state.anchor.point.x + nx * state.anchor.length;
      state.pos.y = state.anchor.point.y + ny * state.anchor.length;
      state.pos.z = state.anchor.point.z + nz * state.anchor.length;

      const radialVel = state.vel.x * nx + state.vel.y * ny + state.vel.z * nz;
      if (radialVel > 0) {
        state.vel.x -= nx * radialVel;
        state.vel.y -= ny * radialVel;
        state.vel.z -= nz * radialVel;

        if (ny < -0.3) {
          state.vel.x *= 1 + 0.095 * dt * 6;
          state.vel.z *= 1 + 0.095 * dt * 6;
        }
      }
    }

    // Auto-release above anchor point
    if (state.pos.y > state.anchor.point.y + 4.5) {
      state.swinging = false;
      state.anchor = null;
      state.lastSwingReleaseTime = simTime;
      events.swingReleased = true;
    }
  } else if (state.wallClimbing) {
    // Vertical & Horizontal Wall-Running across Dhaka skyscraper facades!
    const tx = -state.wallNormal.z;
    const tz = state.wallNormal.x;
    const wishAlongTangent = wishX * tx + wishZ * tz;
    const wishIntoWall = wishX * state.wallNormal.x + wishZ * state.wallNormal.z;

    if (Math.abs(wishAlongTangent) > 0.55 && wishIntoWall > -0.65) {
      state.wallRunMode = 'horizontal';
      const sign = wishAlongTangent >= 0 ? 1 : -1;
      const runSpd = input.sprint ? PHYSICS.wallRunHorizSpeed * 1.15 : PHYSICS.wallRunHorizSpeed;
      state.vel.x = tx * sign * runSpd - state.wallNormal.x * 2.5;
      state.vel.z = tz * sign * runSpd - state.wallNormal.z * 2.5;
      state.vel.y = moveFwd > 0.2 ? 4.5 : 0.8;
      state.stridePhase += runSpd * dt * 0.65;
    } else {
      state.wallRunMode = 'vertical';
      const climbSpd = input.sprint ? PHYSICS.wallClimbSpeed * 1.18 : PHYSICS.wallClimbSpeed;
      state.vel.x = tx * wishAlongTangent * 12 - state.wallNormal.x * 2.5;
      state.vel.z = tz * wishAlongTangent * 12 - state.wallNormal.z * 2.5;
      state.vel.y = moveFwd > 0.15 ? climbSpd : moveFwd < -0.15 ? -14 : 2;
      state.stridePhase += Math.abs(state.vel.y) * dt * 0.72;
    }

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;
  } else if (state.grounded) {
    const sprintSpd = PHYSICS.sprintSpeed * (0.94 + 0.06 * swingSpeedMult);
    const targetSpeed =
      (input.walk ? PHYSICS.walkSpeed : input.sprint ? sprintSpd : PHYSICS.runSpeed) *
      wishMag *
      speedSlowMult;
    const accel = 11.5;
    const blend = 1 - Math.exp(-accel * dt);
    state.vel.x += (wishX * targetSpeed - state.vel.x) * blend;
    state.vel.z += (wishZ * targetSpeed - state.vel.z) * blend;
    state.vel.y = 0;

    state.pos.x += state.vel.x * dt;
    state.pos.z += state.vel.z * dt;

    const hSpeed = horizontalSpeed(state.vel);
    state.stridePhase += hSpeed * dt * 0.62;
  } else {
    const grav = state.diving
      ? PHYSICS.gravity * PHYSICS.diveGravityMultiplier
      : PHYSICS.gravity;
    state.vel.y -= grav * dt;

    if (state.diving) {
      state.vel.x += fwd.x * 19 * dt;
      state.vel.z += fwd.z * 19 * dt;
      if (Math.abs(moveSide) > 0.04) {
        state.vel.x += right.x * moveSide * PHYSICS.airSteerAccel * 0.9 * dt;
        state.vel.z += right.z * moveSide * PHYSICS.airSteerAccel * 0.9 * dt;
      }
      state.vel.y = Math.max(state.vel.y, -74);
    } else if (wishMag > 0.06) {
      // Responsive mid-air steering (A/D & W/S) to weave cleanly between Dhaka skyscrapers!
      state.vel.x += wishX * PHYSICS.airSteerAccel * dt;
      state.vel.z += wishZ * PHYSICS.airSteerAccel * dt;
      if (Math.abs(moveSide) > 0.05) {
        const hSpd = horizontalSpeed(state.vel);
        if (hSpd > 8) {
          const turnAngle = moveSide * 0.95 * dt;
          const cosA = Math.cos(turnAngle);
          const sinA = Math.sin(turnAngle);
          const nvx = state.vel.x * cosA - state.vel.z * sinA;
          const nvz = state.vel.x * sinA + state.vel.z * cosA;
          state.vel.x = nvx;
          state.vel.z = nvz;
        }
      }
    }

    const drag = Math.max(0, 1 - PHYSICS.airDrag * dt);
    state.vel.x *= drag;
    state.vel.z *= drag;

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;
  }

  // Clamp peak speed
  const peakAirSpeed = PHYSICS.maxAirSpeed * swingSpeedMult;
  const totalSpeed = vecLength(state.vel);
  if (totalSpeed > peakAirSpeed) {
    const scale = peakAirSpeed / totalSpeed;
    state.vel.x *= scale;
    state.vel.y *= scale;
    state.vel.z *= scale;
  }

  // Independent Character Facing (`state.characterYaw`):
  // - NEVER rotates while standing idle so mouse 360° orbit can freely view the hero's FRONT visor & chest emblem!
  // - Smoothly turns toward movement / swing / wall-run direction only when actively moving!
  if (!inKnockback && !state.wallClinging) {
    if (state.wallClimbing) {
      const targetCharYaw =
        state.wallRunMode === 'horizontal' && horizontalSpeed(state.vel) > 1
          ? Math.atan2(state.vel.x, state.vel.z)
          : Math.atan2(-state.wallNormal.x, -state.wallNormal.z);
      state.characterYaw = dampAngle(state.characterYaw, targetCharYaw, 14, dt);
    } else if (state.swinging) {
      if (horizontalSpeed(state.vel) > 2.2) {
        const velYaw = Math.atan2(state.vel.x, state.vel.z);
        state.characterYaw = dampAngle(state.characterYaw, velYaw, 11, dt);
      }
    } else if (wishMag > 0.08) {
      const moveYaw = Math.atan2(wishX, wishZ);
      state.characterYaw = dampAngle(state.characterYaw, moveYaw, state.grounded ? 13 : 8.5, dt);
    }
  }

  // Resolve Dhaka building / hollow rotated MRT station / MRT pier AABB collisions + Wall-Cling detection
  const wasGrounded = state.grounded;
  let landedThisStep = false;
  let touchingWall = false;
  let touchingClingWall = false;
  const r = PHYSICS.playerRadius;
  const clingReach = 0.72;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const baseY = b.baseY ?? 0;
    // Skip elevated hollow colliders (e.g., station canopy roof or concourse) when hero is cleanly underneath!
    if (state.pos.y + PHYSICS.playerHeight <= baseY + 0.05) continue;
    // Skip when cleanly above the rooftop
    if (state.pos.y > b.height + 0.85) continue;

    const halfW = b.width * 0.5 + r;
    const halfD = b.depth * 0.5 + r;
    const hasRot = Boolean(b.rotY);
    const cosY = hasRot ? Math.cos(b.rotY!) : 1;
    const sinY = hasRot ? Math.sin(b.rotY!) : 0;

    const relX = state.pos.x - b.x;
    const relZ = state.pos.z - b.z;
    const lx = hasRot ? relX * cosY - relZ * sinY : relX;
    const lz = hasRot ? relX * sinY + relZ * cosY : relZ;

    // Wall-Cling Proximity Check (slightly outside AABB so holding Left Click near any building wall sticks cleanly!)
    const nearWallForCling =
      !state.swinging &&
      !inKnockback &&
      !inTrainCarry &&
      !state.inWater &&
      state.pos.y < b.height - 1.0 &&
      state.pos.y + PHYSICS.playerHeight > baseY + 0.3 &&
      Math.abs(lx) < halfW + clingReach &&
      Math.abs(lz) < halfD + clingReach;

    if (nearWallForCling && !(lx > -halfW && lx < halfW && lz > -halfD && lz < halfD)) {
      const distLeft = Math.abs(lx - -halfW);
      const distRight = Math.abs(halfW - lx);
      const distFront = Math.abs(lz - -halfD);
      const distBack = Math.abs(halfD - lz);
      const minEdgeDist = Math.min(distLeft, distRight, distFront, distBack);

      let lnx = 0;
      let lnz = 0;
      let snapLx = lx;
      let snapLz = lz;
      if (minEdgeDist === distLeft) {
        lnx = -1;
        snapLx = -halfW - 0.02;
      } else if (minEdgeDist === distRight) {
        lnx = 1;
        snapLx = halfW + 0.02;
      } else if (minEdgeDist === distFront) {
        lnz = -1;
        snapLz = -halfD - 0.02;
      } else {
        lnz = 1;
        snapLz = halfD + 0.02;
      }

      const nx = hasRot ? lnx * cosY + lnz * sinY : lnx;
      const nz = hasRot ? -lnx * sinY + lnz * cosY : lnz;
      const facingWall = fwd.x * nx + fwd.z * nz < -0.22;

      const movingAwayFromWall = state.vel.x * nx + state.vel.z * nz > 4.5;
      if (!events.jumped && !movingAwayFromWall && (!state.grounded || state.pos.y > 0.85 || facingWall)) {
        events.canWallCling = true;
        if (input.stopHeld) {
          touchingClingWall = true;
          state.wallClinging = true;
          state.wallClimbing = false;
          state.wallRunMode = 'none';
          state.grounded = false;
          state.diving = false;
          state.vel.x = 0;
          state.vel.y = 0;
          state.vel.z = 0;
          state.wallNormal = { x: nx, y: 0, z: nz };
          state.pos.x = b.x + (hasRot ? snapLx * cosY + snapLz * sinY : snapLx);
          state.pos.z = b.z + (hasRot ? -snapLx * sinY + snapLz * cosY : snapLz);
          state.pos.y = Math.max(state.pos.y, baseY + 0.55);
          state.characterYaw = Math.atan2(-nx, -nz);
          continue;
        }
      }
    }

    if (lx > -halfW && lx < halfW && lz > -halfD && lz < halfD) {
      // Underside ceiling clamp when jumping up into an elevated slab (station canopy/concourse)
      if (baseY > 0 && state.pos.y < baseY && state.pos.y + PHYSICS.playerHeight > baseY + 0.05 && state.vel.y > 0) {
        state.pos.y = baseY - PHYSICS.playerHeight;
        state.vel.y = 0;
        continue;
      }

      // Smooth step-up onto raised station passenger platforms (0.95m above tracks) + exact rooftop landing
      const isPlatformStepUp =
        b.style === 'metroStation' &&
        baseY > 0 &&
        state.pos.y >= baseY - 0.5 &&
        state.pos.y >= b.height - 1.35 &&
        state.pos.y <= b.height + 0.8 &&
        state.vel.y <= 3.5;
      const isRoofLanding =
        !state.wallClinging &&
        state.pos.y >= b.height - 2.8 &&
        state.pos.y <= b.height + 0.8 &&
        state.vel.y <= 2.2;

      if (isPlatformStepUp || isRoofLanding) {
        const impact = Math.abs(state.vel.y);
        state.pos.y = b.height;
        state.vel.y = 0;
        state.grounded = true;
        state.inWater = false;
        state.wallClimbing = false;
        state.wallClinging = false;
        state.wallRunMode = 'none';
        state.diving = false;
        if (!wasGrounded) {
          landedThisStep = true;
          events.landingImpact = impact;
        }
        continue;
      }

      // Building side push-out + Wall-Cling + vertical/horizontal wall-run engagement (including MRT-6 flared piers!)
      if (state.pos.y < b.height - 1.2 && state.pos.y + PHYSICS.playerHeight > baseY + 0.2) {
        const penLeft = lx - -halfW;
        const penRight = halfW - lx;
        const penFront = lz - -halfD;
        const penBack = halfD - lz;
        const minPen = Math.min(penLeft, penRight, penFront, penBack);

        let newLx = lx;
        let newLz = lz;
        let lnx = 0;
        let lnz = 0;
        if (minPen === penLeft) {
          newLx = -halfW;
          lnx = -1;
        } else if (minPen === penRight) {
          newLx = halfW;
          lnx = 1;
        } else if (minPen === penFront) {
          newLz = -halfD;
          lnz = -1;
        } else {
          newLz = halfD;
          lnz = 1;
        }

        const nx = hasRot ? lnx * cosY + lnz * sinY : lnx;
        const nz = hasRot ? -lnx * sinY + lnz * cosY : lnz;
        state.pos.x = b.x + (hasRot ? newLx * cosY + newLz * sinY : newLx);
        state.pos.z = b.z + (hasRot ? -newLx * sinY + newLz * cosY : newLz);

        const intoWall = state.vel.x * nx + state.vel.z * nz;
        if (intoWall < 0) {
          state.vel.x -= nx * intoWall;
          state.vel.z -= nz * intoWall;
        }

        const facingWall = fwd.x * nx + fwd.z * nz < -0.22;
        const movingAway = state.vel.x * nx + state.vel.z * nz > 4.5;
        if (!events.jumped && !movingAway && !state.swinging && !inKnockback && !inTrainCarry && !state.inWater) {
          events.canWallCling = true;
          if (input.stopHeld && (!state.grounded || state.pos.y > 0.85 || facingWall)) {
            touchingClingWall = true;
            state.wallClinging = true;
            state.wallClimbing = false;
            state.wallRunMode = 'none';
            state.grounded = false;
            state.diving = false;
            state.vel.x = 0;
            state.vel.y = 0;
            state.vel.z = 0;
            state.wallNormal = { x: nx, y: 0, z: nz };
            state.characterYaw = Math.atan2(-nx, -nz);
            continue;
          }
        }

        const wishIntoWall = wishX * nx + wishZ * nz;
        const tx = -nz;
        const tz = nx;
        const wishTangent = Math.abs(wishX * tx + wishZ * tz);
        const canWallRun =
          !state.swinging &&
          !state.wallClinging &&
          !inKnockback &&
          !inTrainCarry &&
          state.pos.y < b.height - 1.5 &&
          wishMag > 0.25 &&
          (wishIntoWall < -0.25 || (!state.grounded && wishTangent > 0.45 && state.pos.y > 2.2));

        if (canWallRun) {
          touchingWall = true;
          state.wallClimbing = true;
          state.grounded = false;
          state.diving = false;
          state.wallNormal = { x: nx, y: 0, z: nz };
          state.wallRunMode =
            b.style === 'metroPier'
              ? 'vertical'
              : wishTangent > 0.55 && wishIntoWall > -0.65
                ? 'horizontal'
                : 'vertical';
        }
      }
    }
  }

  if (state.wallClinging && !touchingClingWall) {
    state.wallClinging = false;
  }

  // Mantle onto rooftop / viaduct deck smoothly if wall-running past the top edge
  if (state.wallClimbing && !touchingWall) {
    state.wallClimbing = false;
    state.wallRunMode = 'none';
    state.vel.y = Math.max(state.vel.y, 13.5);
    state.vel.x += fwd.x * 10;
    state.vel.z += fwd.z * 10;
  }

  // Water Entry Detection (Agargaon / Taltola Lake) + Ground & Elevated MRT-6 Deck Check
  if (!landedThisStep && !state.inWater && !inTrainCarry && !state.wallClinging) {
    const overWater = isInsideWater(state.pos.x, state.pos.z);
    if (overWater && state.pos.y <= PHYSICS.waterSurfaceY + 0.04 && state.vel.y <= 0.5 && !state.swinging) {
      const entryDepth = computeLakeDepthM(state.pos.x, state.pos.z);
      const entryInfo = computeWaterMovementInfo(entryDepth);
      if (entryInfo.mode !== 'dry') {
        state.inWater = true;
        state.waterDepthM = entryDepth;
        state.waterMode = entryInfo.mode;
        state.grounded = entryInfo.mode === 'wading';
        state.diving = false;
        state.wallClimbing = false;
        state.wallRunMode = 'none';
        state.vel.x *= entryInfo.mode === 'wading' ? 0.82 : 0.48;
        state.vel.z *= entryInfo.mode === 'wading' ? 0.82 : 0.48;
        state.vel.y =
          entryInfo.mode === 'wading'
            ? 0
            : Math.max(-5.5, Math.min(-1.8, state.vel.y * 0.25));
        events.waterSplash = true;
      }
    } else {
      state.waterDepthM = 0;
      state.waterMode = 'dry';
      const floorY = getBaseFloorHeight(state.pos.x, state.pos.z, state.pos.y);

      let supportedOnRoof = false;
      if (state.grounded) {
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (Math.abs(state.pos.y - b.height) >= 0.85) continue;
          const relX = state.pos.x - b.x;
          const relZ = state.pos.z - b.z;
          let lx = relX;
          let lz = relZ;
          if (b.rotY) {
            const cosY = Math.cos(b.rotY);
            const sinY = Math.sin(b.rotY);
            lx = relX * cosY - relZ * sinY;
            lz = relX * sinY + relZ * cosY;
          }
          if (Math.abs(lx) <= b.width * 0.5 + r && Math.abs(lz) <= b.depth * 0.5 + r) {
            supportedOnRoof = true;
            state.pos.y = b.height;
            break;
          }
        }
      }

      if (!supportedOnRoof) {
        if (!overWater && state.pos.y <= floorY + 0.12 && state.vel.y <= 0.6) {
          const impact = Math.abs(state.vel.y);
          state.pos.y = floorY;
          state.vel.y = 0;
          state.grounded = true;
          state.diving = false;
          state.wallClimbing = false;
          state.wallRunMode = 'none';
          if (!wasGrounded) {
            landedThisStep = true;
            events.landingImpact = impact;
          }
        } else {
          state.grounded = false;
        }
      }
    }
  }

  if (landedThisStep) {
    events.landed = true;
    state.squashY = Math.max(0.7, 1 - Math.min(0.3, events.landingImpact * 0.008));
    if (events.landingImpact > 20) {
      state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.25);
    }
  }

  // --- SOLID REAL-TIME DHAKA METRO RAIL (MRT-6) COLLISION + 2-3s STOPPING + FORWARD PUSHING ---
  const stopHeld =
    Boolean(input.stopHeld || (state.pos.y >= 13.0 && state.pos.y <= 17.0 && (input.swingHeld || input.webShotJustPressed))) &&
    !inKnockback &&
    !inTrainCarry &&
    !state.swinging &&
    !state.wallClimbing &&
    !state.wallClinging &&
    !state.inWater;
  let brakedTarget = false;

  if (!inTrainCarry && !state.wallClinging && trains.length > 0 && state.pos.y >= 11.5 && state.pos.y <= 24.5) {
    for (let i = 0; i < trains.length; i++) {
      const tr = trains[i];
      const dx = state.pos.x - tr.x;
      const dz = state.pos.z - tr.z;
      const roofY = tr.y + tr.height;
      const hitHalfX = tr.halfW + r * 0.78;
      const hitHalfZ = tr.halfL + r * 0.78;

      // Exact diagonal corridor-aligned local frame for the 104m 6-coach MRT-6 train!
      const rawFx = tr.dirX ?? 0;
      const rawFz = tr.dirZ ?? tr.dir;
      const fLen = Math.max(0.0001, Math.hypot(rawFx, rawFz));
      const ux = rawFx / fLen;
      const uz = rawFz / fLen;
      const rx = uz;
      const rz = -ux;

      const localFwd = dx * ux + dz * uz;
      const localRight = dx * rx + dz * rz;
      const aheadDist = localFwd - tr.halfL;
      const noseX = tr.x + ux * tr.halfL;
      const noseZ = tr.z + uz * tr.halfL;

      // 1. Safe Landing & Riding on Top of the 6-Coach Metro Train Roof!
      if (
        Math.abs(localRight) < hitHalfX &&
        Math.abs(localFwd) < hitHalfZ &&
        state.pos.y >= roofY - 1.5 &&
        state.pos.y <= roofY + 1.1 &&
        state.vel.y <= 2.6
      ) {
        const impact = Math.abs(state.vel.y);
        state.pos.y = roofY;
        state.vel.y = 0;
        state.grounded = true;
        state.diving = false;
        state.wallClimbing = false;
        state.wallRunMode = 'none';
        state.pos.x += tr.vx * dt;
        state.pos.z += tr.vz * dt;
        if (!wasGrounded) {
          events.landed = true;
          events.landingImpact = impact;
        }
        continue;
      }

      // 2. Check if standing on the tracks in front of an oncoming OR stopped Metro Train
      const onTrackLevel = state.pos.y >= tr.y - 2.0 && state.pos.y < roofY + 0.15;

      if (
        onTrackLevel &&
        Math.abs(localRight) < tr.halfW + r + 2.6 &&
        aheadDist > -4.8 &&
        aheadDist < 28
      ) {
        if (tr.speed > 0.3 || aheadDist < 9.5) {
          events.canBraceTargetKind = 'train';
        }

        if (stopHeld && (tr.speed > 0.1 || aheadDist < 10.5)) {
          // CASE A: 100% RELIABLE DIAGONAL-CORRIDOR TRAIN STOPPING + FORWARD PUSHING!
          // Zero clipping, zero HP loss, 2-3s smooth stop to 0 km/h, hold indefinitely, push with W/ArrowUp!
          brakedTarget = true;
          state.stoppingActive = true;
          state.stoppingTargetKind = 'train';
          state.stoppingIntensity = tr.speed > 0.3 ? Math.min(1, 0.45 + tr.speed / 38) : 0.32;
          state.vel.x *= Math.exp(-14 * dt);
          state.vel.z *= Math.exp(-14 * dt);
          state.vel.y = 0;
          state.pos.y = Math.max(state.pos.y, 14.2);
          state.grounded = true;

          // Smoothly center hero onto the track centerline in front of the diagonal nose
          const newLocalRight = localRight * Math.exp(-7.5 * dt);
          let newLocalFwd = localFwd;
          const minStandDist = r + 0.58;

          if (tr.speed > 0.3 && aheadDist < 8.5) {
            // Heroic slide-back while absorbing train momentum over 2-3s
            newLocalFwd += Math.min(tr.speed * 0.44, 15.5) * dt;
          }
          if (newLocalFwd < tr.halfL + minStandDist) {
            newLocalFwd = tr.halfL + minStandDist;
          }

          // Forward Pushing: Hold Left Click + Press W / ArrowUp once stopped (or nearly stopped)!
          const isPushing = tr.speed <= 0.45 && moveFwd > 0.2;
          if (isPushing) {
            const pushSignZ = uz >= 0 ? -1 : 1;
            events.pushVelZ = pushSignZ * pushSpeedMs;
            state.pushingActive = true;
            state.stoppingIntensity = 0.92;
            // Keep Spider-Man locked snugly against the front bumper while pushing forward
            newLocalFwd = Math.min(newLocalFwd, tr.halfL + minStandDist + 0.35) - pushSpeedMs * dt;
          }

          state.pos.x = tr.x + ux * newLocalFwd + rx * newLocalRight;
          state.pos.z = tr.z + uz * newLocalFwd + rz * newLocalRight;
          state.characterYaw = Math.atan2(-ux, -uz);

          state.cameraTrauma = Math.max(state.cameraTrauma, (isPushing ? 0.18 : 0.22) * state.stoppingIntensity);
          events.brakingTargetKind = 'train';
          events.brakingTargetId = tr.id;
          events.brakingDecel = Math.max(14.5, tr.speed * 0.5) * brakePowerMult;
          events.brakingHoldStopped = true;
          break;
        }
      }

      // 3. Unblocked Solid Collision with Metro Train Hull (Case B Two-Stage Impact OR Side Push-Out!)
      const frontBumperHit = tr.speed > 5.0 && aheadDist > -5.5 && aheadDist <= r + 0.4;
      if (onTrackLevel && Math.abs(localRight) < hitHalfX && (Math.abs(localFwd) < hitHalfZ || frontBumperHit)) {
        const sideSign: -1 | 1 = localRight >= 0 ? 1 : -1;
        if (tr.speed > 5.0 && state.knockbackTimer <= 0) {
          if (aheadDist > -5.5) {
            // CASE B — STAGE 1 (1.25s): Solidly pin & carry Spider-Man strictly outside diagonal front nose!
            state.trainCarryTimer = 1.25;
            state.trainCarryId = tr.id;
            state.trainCarrySide = sideSign;
            const sideOffset = sideSign * Math.min(0.55, tr.halfW * 0.3);
            state.pos.x = noseX + ux * (r + 0.48) + rx * sideOffset;
            state.pos.z = noseZ + uz * (r + 0.48) + rz * sideOffset;
            state.pos.y = Math.max(14.65, tr.y + 0.42);
            state.vel.x = tr.vx;
            state.vel.y = 0;
            state.vel.z = tr.vz;
            state.grounded = false;
            state.swinging = false;
            state.anchor = null;
            state.diving = false;
            state.wallClimbing = false;
            state.wallRunMode = 'none';
            state.characterYaw = Math.atan2(-ux, -uz);
            state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.48);
            state.squashY = 0.78;
            events.trainCarryHit = true;
            events.trainCarryActive = true;
            applyGradualDamage(state, events, 14, 'Struck by Dhaka Metro Rail (MRT-6)', 1.25);
            break;
          } else {
            // Side swipe against passing coaches: clean immediate knockback outside hull + gradual HP damage
            const knockSpeed = Math.min(28, Math.max(13, tr.speed * 0.72));
            state.vel.x = rx * sideSign * knockSpeed * 0.85 + ux * knockSpeed * 0.48;
            state.vel.z = rz * sideSign * knockSpeed * 0.85 + uz * knockSpeed * 0.48;
            state.vel.y = 11.5;
            state.pos.x = tr.x + ux * localFwd + rx * sideSign * (hitHalfX + 0.7);
            state.pos.z = tr.z + uz * localFwd + rz * sideSign * (hitHalfX + 0.7);
            state.pos.y = Math.max(state.pos.y, 14.7);
            state.grounded = false;
            state.swinging = false;
            state.anchor = null;
            state.diving = false;
            state.wallClimbing = false;
            state.wallRunMode = 'none';
            state.knockbackTimer = 0.62;
            state.knockbackStrength = 0.8;
            state.characterYaw = Math.atan2(-state.vel.x, -state.vel.z);
            state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.55);
            state.squashY = 0.74;
            events.trainHit = true;
            events.trainHitStrength = 0.8;
            applyGradualDamage(state, events, 12, 'Clipped by Dhaka Metro Rail (MRT-6)', 1.15);
            break;
          }
        } else {
          // Stationary or slow train: solid corridor-aligned push-out so hero can NEVER clip through!
          const penRight = hitHalfX - Math.abs(localRight);
          const penFwd = hitHalfZ - Math.abs(localFwd);
          if (penRight < penFwd) {
            const clampedRight = sideSign * hitHalfX;
            state.pos.x = tr.x + ux * localFwd + rx * clampedRight;
            state.pos.z = tr.z + uz * localFwd + rz * clampedRight;
          } else {
            const fwdSign = localFwd >= 0 ? 1 : -1;
            const clampedFwd = fwdSign * hitHalfZ;
            state.pos.x = tr.x + ux * clampedFwd + rx * localRight;
            state.pos.z = tr.z + uz * clampedFwd + rz * localRight;
          }
          state.vel.x *= 0.25;
          state.vel.z *= 0.25;
        }
      }
    }
  }

  // --- REALISTIC MOVING VEHICLE COLLISION + HOLD-TO-STOP + FORWARD PUSHING ---
  if (
    !brakedTarget &&
    !inTrainCarry &&
    !state.wallClinging &&
    vehicles.length > 0 &&
    state.pos.y < 4.2 &&
    state.pos.y >= -0.4 &&
    state.knockbackTimer <= 0
  ) {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const dx = state.pos.x - v.x;
      const dz = state.pos.z - v.z;
      const hitHalfX = v.halfW + PHYSICS.playerRadius * 0.72;
      const hitHalfZ = v.halfL + PHYSICS.playerRadius * 0.72;

      const norm = Math.max(0.01, Math.hypot(v.vx, v.vz));
      const rawFx = v.dirX !== undefined ? v.dirX : v.speed > 0.1 ? v.vx / norm : 0;
      const rawFz = v.dirZ !== undefined ? v.dirZ : v.speed > 0.1 ? v.vz / norm : dz >= 0 ? 1 : -1;
      const fLen = Math.max(0.0001, Math.hypot(rawFx, rawFz));
      const ux = rawFx / fLen;
      const uz = rawFz / fLen;
      const rx = uz;
      const rz = -ux;

      const localFwd = dx * ux + dz * uz;
      const localRight = dx * rx + dz * rz;
      const aheadDot = localFwd - v.halfL;

      // Check if standing in front of an oncoming OR stopped Dhaka bus/car/CNG/rickshaw
      if (
        Math.abs(localRight) < v.halfW + r + 1.6 &&
        aheadDot > -2.2 &&
        aheadDot < 19 &&
        state.pos.y < v.halfH * 2 + 0.65
      ) {
        if ((v.speed > 0.4 || aheadDot < 6.5) && events.canBraceTargetKind === 'none') {
          events.canBraceTargetKind = 'vehicle';
        }
        if (stopHeld && (v.speed > 0.1 || aheadDot < 7.2)) {
          brakedTarget = true;
          state.stoppingActive = true;
          state.stoppingTargetKind = 'vehicle';
          state.stoppingIntensity = v.speed > 0.3 ? Math.min(1, 0.38 + v.speed / 18) : 0.25;
          state.vel.x *= Math.exp(-13 * dt);
          state.vel.z *= Math.exp(-13 * dt);
          state.characterYaw = Math.atan2(-ux, -uz);

          const minDist = r + 0.38;
          let newLocalFwd = Math.max(localFwd, v.halfL + minDist);
          const newLocalRight = localRight * Math.exp(-7 * dt);

          // Push stopped car/bus/CNG forward along Begum Rokeya Sarani when holding Left Click + W/ArrowUp!
          const isPushing = v.speed <= 0.45 && moveFwd > 0.2;
          if (isPushing) {
            const vehPushSpeed = pushSpeedMs * 1.18;
            const pushSignZ = uz >= 0 ? -1 : 1;
            events.pushVelZ = pushSignZ * vehPushSpeed;
            state.pushingActive = true;
            state.stoppingIntensity = 0.85;
            newLocalFwd = Math.min(newLocalFwd, v.halfL + minDist + 0.28) - vehPushSpeed * dt;
          }

          state.pos.x = v.x + ux * newLocalFwd + rx * newLocalRight;
          state.pos.z = v.z + uz * newLocalFwd + rz * newLocalRight;

          state.cameraTrauma = Math.max(state.cameraTrauma, 0.12 * state.stoppingIntensity);
          events.brakingTargetKind = 'vehicle';
          events.brakingTargetId = v.id;
          events.brakingDecel = Math.max(13, v.speed * 0.95) * brakePowerMult;
          events.brakingHoldStopped = true;
          break;
        }
      }

      if (Math.abs(localRight) < hitHalfX && Math.abs(localFwd) < hitHalfZ && state.pos.y < v.halfH * 2 + 0.45) {
        if (v.speed <= 0.4) {
          // Stopped vehicle: solid push-out instead of knockback
          const sideSign = localRight >= 0 ? 1 : -1;
          state.pos.x = v.x + ux * localFwd + rx * sideSign * hitHalfX;
          state.pos.z = v.z + uz * localFwd + rz * sideSign * hitHalfX;
          state.vel.x *= 0.2;
          state.vel.z *= 0.2;
          continue;
        }

        // Compute realistic mass & velocity-proportional knockback (capped cleanly <= 25 m/s)
        const massFactor =
          v.kind === 'bus'
            ? 1.45
            : v.kind === 'car'
              ? 1.05
              : v.kind === 'cng'
                ? 0.92
                : v.kind === 'bike'
                  ? 0.78
                  : 0.65; // rickshaw gentle bump

        const damageAmt =
          v.kind === 'bus' ? 8 : v.kind === 'car' ? 6 : v.kind === 'cng' ? 6 : 5;
        const vehLabel =
          v.kind === 'bus'
            ? 'Dhaka City Bus'
            : v.kind === 'car'
              ? 'Speeding Car'
              : v.kind === 'cng'
                ? 'Dhaka CNG Auto'
                : v.kind === 'bike'
                  ? 'Motorbike'
                  : 'Dhaka Rickshaw';

        const vehSpeed = Math.max(2, v.speed);
        const knockSpeed = Math.min(25, Math.max(6.5, vehSpeed * 1.08 * massFactor));

        // Lateral deflection away from vehicle centerline so player doesn't get trapped underneath
        const sideSign = localRight >= 0 ? 1 : -1;
        const pushX = ux * 0.78 + rx * sideSign * 0.55;
        const pushZ = uz * 0.78 + rz * sideSign * 0.55;
        const pushNorm = Math.max(0.01, Math.hypot(pushX, pushZ));

        state.vel.x = (pushX / pushNorm) * knockSpeed;
        state.vel.z = (pushZ / pushNorm) * knockSpeed;
        state.vel.y = Math.min(10.5, 4.2 + knockSpeed * 0.26);

        // Push outside vehicle hull immediately
        state.pos.x = v.x + ux * localFwd + rx * sideSign * (hitHalfX + 0.35);
        state.pos.z = v.z + uz * localFwd + rz * sideSign * (hitHalfX + 0.35);
        state.pos.y = Math.max(state.pos.y, 0.35);
        state.grounded = false;
        state.swinging = false;
        state.anchor = null;
        state.diving = false;
        state.wallClimbing = false;
        state.wallRunMode = 'none';

        const strengthNorm = Math.min(1, knockSpeed / 24);
        state.knockbackTimer = 0.32 + strengthNorm * 0.45;
        state.knockbackStrength = strengthNorm;
        state.characterYaw = Math.atan2(-state.vel.x, -state.vel.z);
        state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.25 + strengthNorm * 0.4);
        state.squashY = 0.78;

        events.vehicleHit = true;
        events.vehicleHitStrength = strengthNorm;
        applyGradualDamage(state, events, damageAmt, `Hit by ${vehLabel}`, 0.85);
        break;
      }
    }
  }

  // Allow ready-brace stance visual when holding Left Click while grounded even before contact
  if (!brakedTarget && stopHeld && state.grounded && !state.wallClinging) {
    state.stoppingActive = true;
    state.stoppingTargetKind = 'none';
    state.stoppingIntensity = 0.15;
    state.vel.x *= Math.exp(-10 * dt);
    state.vel.z *= Math.exp(-10 * dt);
  }

  // DYNAMIC LEVEL-BASED CIRCULAR DHAKA PLAYABLE BOUNDARY (centered on Shewrapara Metro Station 0,0)
  const distFromCenter = Math.hypot(state.pos.x, state.pos.z);
  const hardLimit = Math.max(400, unlockedRadiusM - 4);
  const warningRadius = Math.max(0, unlockedRadiusM - 280);
  if (distFromCenter > hardLimit) {
    const nx = state.pos.x / distFromCenter;
    const nz = state.pos.z / distFromCenter;
    state.pos.x = nx * hardLimit;
    state.pos.z = nz * hardLimit;

    const outwardVel = state.vel.x * nx + state.vel.z * nz;
    if (outwardVel > 0) {
      state.vel.x -= nx * (outwardVel + 16);
      state.vel.z -= nz * (outwardVel + 16);
    } else {
      state.vel.x -= nx * 10;
      state.vel.z -= nz * 10;
    }

    if (state.swinging) {
      state.swinging = false;
      state.anchor = null;
    }

    const inwardYaw = Math.atan2(-state.pos.x, -state.pos.z);
    state.yaw = dampAngle(state.yaw, inwardYaw, 3.5, dt);
    state.characterYaw = dampAngle(state.characterYaw, inwardYaw, 5.0, dt);

    state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.14);
    events.boundaryClamped = true;
  }

  const finalDist = Math.hypot(state.pos.x, state.pos.z);
  state.distanceFromCenter = finalDist;
  state.nearBoundary = finalDist >= warningRadius;

  // Track metrics
  const speedMs = vecLength(state.vel);
  const speedKmh = speedMs * 3.6;
  if (speedKmh > state.topSpeedKmh) state.topSpeedKmh = speedKmh;
  state.totalDistance += speedMs * dt;

  // Checkpoint detection
  if (activeCheckpointIndex >= 0 && activeCheckpointIndex < checkpoints.length) {
    const cp = checkpoints[activeCheckpointIndex];
    const dCp = Math.hypot(state.pos.x - cp.x, state.pos.y - cp.y, state.pos.z - cp.z);
    if (dCp <= cp.radius + 2.0) {
      events.checkpointHit = true;
      state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.2);
      if (activeCheckpointIndex === checkpoints.length - 1) {
        events.courseCompleted = true;
      }
    }
  }

  return events;
}
