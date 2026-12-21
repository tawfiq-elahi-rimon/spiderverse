import {
  DHAKA_LEVEL0_RADIUS_M,
  getCorridorCenterX,
  isInsideWater,
} from './courses';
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
  brakingTargetKind: 'none' | 'train' | 'vehicle';
  brakingTargetId: string | null;
  brakingDecel: number;
  canBraceTargetKind: 'none' | 'train' | 'vehicle';
}

export function createInitialPlayerState(
  startPos: Vec3,
  startYaw: number,
  unlockedRadiusM = DHAKA_LEVEL0_RADIUS_M,
): PlayerSimState {
  const dist = Math.hypot(startPos.x, startPos.z);
  const warningRadius = Math.max(0, unlockedRadiusM - 280);
  return {
    pos: { ...startPos },
    vel: { x: 0, y: 0, z: 0 },
    yaw: startYaw,
    characterYaw: startYaw,
    pitch: -0.06,
    grounded: true,
    inWater: false,
    wallClimbing: false,
    wallRunMode: 'none',
    wallNormal: { x: 0, y: 0, z: 1 },
    swinging: false,
    diving: false,
    sprinting: false,
    stoppingActive: false,
    stoppingTargetKind: 'none',
    stoppingIntensity: 0,
    steerBank: 0,
    knockbackTimer: 0,
    knockbackStrength: 0,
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
 * Find the best web-swing anchor point on a nearby 60–70 story Dhaka skyscraper facade,
 * elevated MRT Line 6 station, or viaduct pier within the player's forward cone.
 */
export function findBestSwingAnchor(
  pos: Vec3,
  vel: Vec3,
  yaw: number,
  buildings: BuildingBox[],
  steerBias = 0, // -1 left, +1 right
): SwingAnchor | null {
  const fwd = computeForwardDir(yaw);
  const right = computeRightDir(yaw);

  let bestScore = -Infinity;
  let bestAnchor: SwingAnchor | null = null;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const halfW = b.width * 0.5;
    const halfD = b.depth * 0.5;

    const clampedX = Math.max(b.x - halfW, Math.min(pos.x, b.x + halfW));
    const clampedZ = Math.max(b.z - halfD, Math.min(pos.z, b.z + halfD));

    // Works smoothly from Y=0 street level all the way up to 240m skyscrapers!
    const idealAnchorY = Math.max(pos.y + 24, Math.min(b.height, pos.y + 68));
    const anchorY =
      b.style === 'metroPier' || b.style === 'metroStation'
        ? Math.max(b.height, 16)
        : Math.min(b.height, Math.max(pos.y + 20, idealAnchorY));

    // Require meaningful elevation above the hero for a real pendulum arc
    if (anchorY < pos.y + 7.5) continue;

    const dx = clampedX - pos.x;
    const dy = anchorY - pos.y;
    const dz = clampedZ - pos.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist < PHYSICS.swingMinRange || dist > PHYSICS.swingMaxRange) continue;

    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 4) continue;

    const dirX = dx / horizDist;
    const dirZ = dz / horizDist;
    const forwardDot = dirX * fwd.x + dirZ * fwd.z;

    if (forwardDot < 0.12) continue;

    const sideDot = dirX * right.x + dirZ * right.z;
    const idealDist = 66;
    const distScore = 1 - Math.abs(dist - idealDist) / PHYSICS.swingMaxRange;
    const heightAdvantage = Math.min(1, (anchorY - pos.y) / 55);
    const steerBonus = steerBias !== 0 ? sideDot * steerBias * 0.55 : 0;

    const metroBonus = b.style === 'metroStation' ? 0.25 : b.style === 'metroPier' ? 0.14 : 0;

    const velHoriz = horizontalSpeed(vel);
    let velBonus = 0;
    if (velHoriz > 5) {
      velBonus = ((dx * vel.x + dz * vel.z) / (horizDist * velHoriz)) * 0.35;
    }

    const score =
      forwardDot * 2.15 + distScore * 1.4 + heightAdvantage * 0.9 + steerBonus + velBonus + metroBonus;
    if (score > bestScore) {
      bestScore = score;
      bestAnchor = {
        point: { x: clampedX, y: anchorY, z: clampedZ },
        buildingId: b.id,
        length: Math.max(18, Math.min(132, dist * 0.92)),
        side: sideDot >= 0 ? 1 : -1,
      };
    }
  }

  // Fallback anchor directly onto the elevated MRT Line 6 viaduct girder when swinging low along Begum Rokeya Sarani
  if (!bestAnchor && pos.y < 14 && pos.z >= -8800 && pos.z <= 6800) {
    const aheadZ = pos.z + fwd.z * 32;
    const viaductX = getCorridorCenterX(aheadZ);
    const dx = viaductX - pos.x;
    const dz = aheadZ - pos.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 85) {
      const anchorY = 16.5;
      const dist = Math.hypot(dx, anchorY - pos.y, dz);
      if (dist >= PHYSICS.swingMinRange && dist <= PHYSICS.swingMaxRange) {
        bestAnchor = {
          point: { x: viaductX, y: anchorY, z: aheadZ },
          buildingId: 'mrt-viaduct-girder',
          length: Math.max(14, Math.min(68, dist * 0.92)),
          side: dx * right.x + dz * right.z >= 0 ? 1 : -1,
        };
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
    return PHYSICS.waterBedY;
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
): StepEvents {
  const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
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
    brakingTargetKind: 'none',
    brakingTargetId: null,
    brakingDecel: 0,
    canBraceTargetKind: 'none',
  };

  state.stoppingActive = false;
  state.stoppingTargetKind = 'none';
  state.stoppingIntensity = 0;

  // Timers
  if (state.zipCooldown > 0) state.zipCooldown = Math.max(0, state.zipCooldown - dt);
  if (state.trickTimer > 0) state.trickTimer = Math.max(0, state.trickTimer - dt);
  if (state.knockbackTimer > 0) state.knockbackTimer = Math.max(0, state.knockbackTimer - dt);
  if (state.cameraTrauma > 0) state.cameraTrauma = Math.max(0, state.cameraTrauma - dt * 2.2);
  state.squashY += (1 - state.squashY) * (1 - Math.exp(-12 * dt));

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
    state.candidateAnchor = findBestSwingAnchor(state.pos, state.vel, state.yaw, buildings, moveSide);
  } else {
    state.candidateAnchor = null;
  }

  const inKnockback = state.knockbackTimer > 0;

  // Begin Web Swing on E press (or hold in air / escape from water!)
  if (
    !inKnockback &&
    (input.swingJustPressed || (input.swingHeld && !state.swinging && !state.grounded && (state.airTime > 0.08 || state.inWater)))
  ) {
    let anchor = findBestSwingAnchor(state.pos, state.vel, state.yaw, buildings, moveSide);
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
      state.swinging = true;
      state.inWater = false;
      state.diving = false;
      state.wallClimbing = false;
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
      if (hSpeed < 20) {
        state.vel.x += fwd.x * 14;
        state.vel.z += fwd.z * 14;
        state.vel.y = Math.max(state.vel.y, 5.5);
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
    !state.grounded && !state.swinging && !state.wallClimbing && !state.inWater && !inKnockback && input.diveHeld;
  state.sprinting = input.sprint && !input.walk;

  // Ground / Coyote / Jump / Water Launch / Air Zip handling
  if (state.grounded) {
    state.coyoteTimer = PHYSICS.coyoteDuration;
    state.airTime = 0;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    state.airTime += dt;
  }

  if (state.jumpBufferTimer > 0 && !state.swinging && !inKnockback) {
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
    } else if (state.wallClimbing) {
      state.wallClimbing = false;
      state.wallRunMode = 'none';
      state.jumpBufferTimer = 0;
      state.vel.x = state.wallNormal.x * 22 + fwd.x * 13;
      state.vel.z = state.wallNormal.z * 22 + fwd.z * 13;
      state.vel.y = 23;
      state.squashY = 1.2;
      events.jumped = true;
    } else if (state.zipCooldown <= 0 && !events.swingReleased) {
      state.jumpBufferTimer = 0;
      state.zipCooldown = PHYSICS.airZipCooldown;
      state.diving = false;
      const zipX = wishMag > 0.1 ? wishX : fwd.x;
      const zipZ = wishMag > 0.1 ? wishZ : fwd.z;
      const currentH = horizontalSpeed(state.vel);
      const targetSpeed = Math.max(currentH + 8, PHYSICS.airZipSpeed);
      state.vel.x = zipX * targetSpeed;
      state.vel.z = zipZ * targetSpeed;
      state.vel.y = Math.max(state.vel.y * 0.45, 0) + PHYSICS.airZipUpBoost;
      state.trickTimer = 0.45;
      state.squashY = 1.15;
      state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.16);
      events.zipped = true;
    }
  }

  // Apply forces per movement mode
  if (inKnockback) {
    // Realistic brief knockback tumble arc with gravity + air friction
    state.vel.y -= PHYSICS.gravity * dt;
    const damp = Math.exp(-1.8 * dt);
    state.vel.x *= damp;
    state.vel.z *= damp;
    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;
  } else if (state.inWater) {
    // Realistic water sinking & underwater drag in Agargaon Lake
    state.vel.y -= PHYSICS.waterSinkGravity * dt;
    if (wishMag > 0.08) {
      state.vel.x += wishX * 14 * dt;
      state.vel.z += wishZ * 14 * dt;
    }
    const waterDrag = Math.exp(-3.4 * dt);
    state.vel.x *= waterDrag;
    state.vel.z *= waterDrag;
    state.vel.y *= Math.exp(-2.6 * dt);

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;

    // Clamp at submerged lakebed floor
    if (state.pos.y < PHYSICS.waterBedY) {
      state.pos.y = PHYSICS.waterBedY;
      state.vel.y = Math.max(0, state.vel.y);
    }

    // Exiting lake boundary onto grassy shoreline
    if (!isInsideWater(state.pos.x, state.pos.z) && state.pos.y > -1.2) {
      state.inWater = false;
      state.pos.y = Math.max(0, state.pos.y);
      events.waterSplash = true;
    }
  } else if (state.swinging && state.anchor) {
    state.vel.y -= PHYSICS.gravity * dt;

    const pumpInput = moveFwd > 0.1 ? moveFwd : moveFwd < -0.1 ? moveFwd * 0.35 : 0.48;
    state.vel.x += fwd.x * PHYSICS.swingPumpAccel * pumpInput * dt;
    state.vel.z += fwd.z * PHYSICS.swingPumpAccel * pumpInput * dt;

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
    const targetSpeed =
      (input.walk ? PHYSICS.walkSpeed : input.sprint ? PHYSICS.sprintSpeed : PHYSICS.runSpeed) *
      wishMag;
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
  const totalSpeed = vecLength(state.vel);
  if (totalSpeed > PHYSICS.maxAirSpeed) {
    const scale = PHYSICS.maxAirSpeed / totalSpeed;
    state.vel.x *= scale;
    state.vel.y *= scale;
    state.vel.z *= scale;
  }

  // Independent Character Facing (`state.characterYaw`):
  // - NEVER rotates while standing idle so mouse 360° orbit can freely view the hero's FRONT visor & chest emblem!
  // - Smoothly turns toward movement / swing / wall-run direction only when actively moving!
  if (!inKnockback) {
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

  // Resolve Dhaka building / MRT station / MRT pier AABB collisions
  const wasGrounded = state.grounded;
  let landedThisStep = false;
  let touchingWall = false;
  const r = PHYSICS.playerRadius;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const minX = b.x - b.width * 0.5 - r;
    const maxX = b.x + b.width * 0.5 + r;
    const minZ = b.z - b.depth * 0.5 - r;
    const maxZ = b.z + b.depth * 0.5 + r;

    if (state.pos.x > minX && state.pos.x < maxX && state.pos.z > minZ && state.pos.z < maxZ) {
      // Exact rooftop landing (y === b.height flush!)
      if (state.pos.y >= b.height - 2.8 && state.pos.y <= b.height + 0.8 && state.vel.y <= 2.2) {
        const impact = Math.abs(state.vel.y);
        state.pos.y = b.height;
        state.vel.y = 0;
        state.grounded = true;
        state.inWater = false;
        state.wallClimbing = false;
        state.wallRunMode = 'none';
        state.diving = false;
        if (!wasGrounded) {
          landedThisStep = true;
          events.landingImpact = impact;
        }
        continue;
      }

      // Building side push-out + vertical/horizontal wall-run engagement
      if (state.pos.y < b.height - 1.2) {
        const penLeft = state.pos.x - minX;
        const penRight = maxX - state.pos.x;
        const penFront = state.pos.z - minZ;
        const penBack = maxZ - state.pos.z;
        const minPen = Math.min(penLeft, penRight, penFront, penBack);

        let nx = 0;
        let nz = 0;
        if (minPen === penLeft) {
          state.pos.x = minX;
          nx = -1;
        } else if (minPen === penRight) {
          state.pos.x = maxX;
          nx = 1;
        } else if (minPen === penFront) {
          state.pos.z = minZ;
          nz = -1;
        } else {
          state.pos.z = maxZ;
          nz = 1;
        }

        const intoWall = state.vel.x * nx + state.vel.z * nz;
        if (intoWall < 0) {
          state.vel.x -= nx * intoWall;
          state.vel.z -= nz * intoWall;
        }

        const wishIntoWall = wishX * nx + wishZ * nz;
        const tx = -nz;
        const tz = nx;
        const wishTangent = Math.abs(wishX * tx + wishZ * tz);
        const canWallRun =
          !state.swinging &&
          !inKnockback &&
          b.style !== 'metroPier' &&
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
            wishTangent > 0.55 && wishIntoWall > -0.65 ? 'horizontal' : 'vertical';
        }
      }
    }
  }

  // Mantle onto rooftop smoothly if wall-running past the top edge
  if (state.wallClimbing && !touchingWall) {
    state.wallClimbing = false;
    state.wallRunMode = 'none';
    state.vel.y = Math.max(state.vel.y, 13.5);
    state.vel.x += fwd.x * 10;
    state.vel.z += fwd.z * 10;
  }

  // Water Entry Detection (Agargaon / Taltola Lake) + Ground & Elevated MRT-6 Deck Check
  if (!landedThisStep && !state.inWater) {
    const overWater = isInsideWater(state.pos.x, state.pos.z);
    if (overWater && state.pos.y <= PHYSICS.waterSurfaceY && state.vel.y <= 0.5 && !state.swinging) {
      // Splash right through the water surface and sink realistically!
      state.inWater = true;
      state.grounded = false;
      state.diving = false;
      state.wallClimbing = false;
      state.wallRunMode = 'none';
      state.vel.x *= 0.45;
      state.vel.z *= 0.45;
      state.vel.y = Math.max(-7.5, Math.min(-2.2, state.vel.y * 0.28));
      events.waterSplash = true;
    } else {
      const floorY = getBaseFloorHeight(state.pos.x, state.pos.z, state.pos.y);

      let supportedOnRoof = false;
      if (state.grounded) {
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (
            Math.abs(state.pos.x - b.x) <= b.width * 0.5 + r &&
            Math.abs(state.pos.z - b.z) <= b.depth * 0.5 + r &&
            Math.abs(state.pos.y - b.height) < 0.85
          ) {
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

  // --- SOLID REAL-TIME DHAKA METRO RAIL (MRT-6) COLLISION + SUPERHERO TRAIN-STOPPING POWER ---
  const stopHeld = Boolean(input.stopHeld) && !inKnockback && !state.swinging && !state.wallClimbing && !state.inWater;
  let brakedTarget = false;

  if (trains.length > 0 && state.pos.y >= 11.5 && state.pos.y <= 24.5) {
    for (let i = 0; i < trains.length; i++) {
      const tr = trains[i];
      const dx = state.pos.x - tr.x;
      const dz = state.pos.z - tr.z;
      const roofY = tr.y + tr.height;
      const hitHalfX = tr.halfW + r * 0.78;
      const hitHalfZ = tr.halfL + r * 0.78;

      // 1. Safe Landing & Riding on Top of the 6-Coach Metro Train Roof!
      if (
        Math.abs(dx) < hitHalfX &&
        Math.abs(dz) < hitHalfZ &&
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
        // Carry hero smoothly along the moving train roof
        state.pos.x += tr.vx * dt;
        state.pos.z += tr.vz * dt;
        if (!wasGrounded) {
          events.landed = true;
          events.landingImpact = impact;
        }
        continue;
      }

      // 2. Check if standing on the tracks in front of an oncoming Metro Train
      const frontNoseZ = tr.z + tr.dir * tr.halfL;
      const aheadDist = (state.pos.z - frontNoseZ) * tr.dir;
      const onTrackLevel = state.pos.y >= tr.y - 1.4 && state.pos.y < roofY - 0.55;

      if (
        onTrackLevel &&
        Math.abs(dx) < tr.halfW + r + 1.6 &&
        tr.speed > 0.3 &&
        aheadDist > -3.0 &&
        aheadDist < 26
      ) {
        events.canBraceTargetKind = 'train';

        if (stopHeld) {
          // SUPERHERO TRAIN-STOPPING POWER! Plant hero firmly ahead of nose and brake train!
          brakedTarget = true;
          state.stoppingActive = true;
          state.stoppingTargetKind = 'train';
          state.stoppingIntensity = Math.min(1, 0.38 + tr.speed / 36);
          state.vel.x *= Math.exp(-12 * dt);
          state.vel.z *= Math.exp(-12 * dt);
          state.vel.y = 0;
          state.pos.y = Math.max(state.pos.y, 14.2);
          state.grounded = true;

          // Face directly toward the oncoming Metro cab nose
          state.characterYaw = Math.atan2(tr.x - state.pos.x, frontNoseZ - state.pos.z);

          // Prevent train nose from ever clipping through Spider-Man's hands while sliding back heroically
          const minStandDist = 1.95;
          if (aheadDist < minStandDist) {
            state.pos.z = frontNoseZ + tr.dir * minStandDist;
          } else if (aheadDist < 7.5) {
            state.pos.z += tr.dir * tr.speed * 0.18 * dt;
          }

          state.cameraTrauma = Math.max(state.cameraTrauma, 0.18 * state.stoppingIntensity);
          events.brakingTargetKind = 'train';
          events.brakingTargetId = tr.id;
          events.brakingDecel = 27.5;
          break;
        }
      }

      // 3. Unblocked Solid Collision with Metro Train Hull (High-Speed Knockback OR Solid Side Push-Out!)
      if (onTrackLevel && Math.abs(dx) < hitHalfX && Math.abs(dz) < hitHalfZ) {
        const sideSign = dx >= 0 ? 1 : -1;
        if (tr.speed > 3.5 && state.knockbackTimer <= 0) {
          // Realistic high-speed Metro train knockback launch!
          const knockSpeed = Math.min(34, Math.max(14, tr.speed * 1.05));
          const pushX = sideSign * 0.48 + (tr.vx / Math.max(1, tr.speed)) * 0.85;
          const pushZ = tr.dir * 0.88;
          const pushNorm = Math.max(0.01, Math.hypot(pushX, pushZ));

          state.vel.x = (pushX / pushNorm) * knockSpeed;
          state.vel.z = (pushZ / pushNorm) * knockSpeed;
          state.vel.y = Math.min(14.5, 6.8 + knockSpeed * 0.25);

          // Immediately eject cleanly outside the train hull
          if (aheadDist > -4.0) {
            state.pos.z = frontNoseZ + tr.dir * (r + 1.4);
          } else {
            state.pos.x = tr.x + sideSign * (hitHalfX + 0.5);
          }
          state.pos.y = Math.max(state.pos.y, 14.6);
          state.grounded = false;
          state.swinging = false;
          state.anchor = null;
          state.diving = false;
          state.wallClimbing = false;
          state.wallRunMode = 'none';

          const strengthNorm = Math.min(1, knockSpeed / 30);
          state.knockbackTimer = 0.48 + strengthNorm * 0.45;
          state.knockbackStrength = strengthNorm;
          state.characterYaw = Math.atan2(-state.vel.x, -state.vel.z);
          state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.45 + strengthNorm * 0.4);
          state.squashY = 0.72;

          events.trainHit = true;
          events.trainHitStrength = strengthNorm;
          break;
        } else {
          // Stationary or slow train: solid AABB push-out so hero can NEVER clip through!
          const penX = hitHalfX - Math.abs(dx);
          const penZ = hitHalfZ - Math.abs(dz);
          if (penX < penZ) {
            state.pos.x = tr.x + sideSign * hitHalfX;
            state.vel.x = 0;
          } else {
            const zSign = dz >= 0 ? 1 : -1;
            state.pos.z = tr.z + zSign * hitHalfZ;
            state.vel.z = 0;
          }
        }
      }
    }
  }

  // --- REALISTIC MOVING VEHICLE COLLISION + SUPERHERO VEHICLE-STOPPING POWER ---
  if (
    !brakedTarget &&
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
      const travelX = v.vx / norm;
      const travelZ = v.vz / norm;
      const aheadDot = dx * travelX + dz * travelZ - v.halfL;

      // Check if standing in front of an oncoming Dhaka bus/car/CNG
      if (
        v.speed > 0.4 &&
        Math.abs(dx) < v.halfW + r + 1.3 &&
        aheadDot > -1.8 &&
        aheadDot < 18 &&
        state.pos.y < v.halfH * 2 + 0.6
      ) {
        if (events.canBraceTargetKind === 'none') {
          events.canBraceTargetKind = 'vehicle';
        }
        if (stopHeld) {
          brakedTarget = true;
          state.stoppingActive = true;
          state.stoppingTargetKind = 'vehicle';
          state.stoppingIntensity = Math.min(1, 0.35 + v.speed / 18);
          state.vel.x *= Math.exp(-12 * dt);
          state.vel.z *= Math.exp(-12 * dt);
          state.characterYaw = Math.atan2(v.x - state.pos.x, v.z - state.pos.z);

          const minDist = 1.45;
          if (aheadDot < minDist) {
            state.pos.x = v.x + travelX * (v.halfL + minDist);
            state.pos.z = v.z + travelZ * (v.halfL + minDist);
          }

          state.cameraTrauma = Math.max(state.cameraTrauma, 0.12 * state.stoppingIntensity);
          events.brakingTargetKind = 'vehicle';
          events.brakingTargetId = v.id;
          events.brakingDecel = 25;
          break;
        }
      }

      if (Math.abs(dx) < hitHalfX && Math.abs(dz) < hitHalfZ && state.pos.y < v.halfH * 2 + 0.45) {
        if (v.speed <= 0.4) {
          // Stopped vehicle: solid push-out instead of knockback
          const sideSign = dx >= 0 ? 1 : -1;
          state.pos.x = v.x + sideSign * hitHalfX;
          state.vel.x = 0;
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

        const vehSpeed = Math.max(2, v.speed);
        const knockSpeed = Math.min(25, Math.max(6.5, vehSpeed * 1.08 * massFactor));

        // Lateral deflection away from vehicle centerline so player doesn't get trapped underneath
        const sideSign = dx >= 0 ? 1 : -1;
        const pushX = travelX * 0.78 + sideSign * 0.55;
        const pushZ = travelZ * 0.78 + (dz >= 0 ? 0.15 : -0.15);
        const pushNorm = Math.max(0.01, Math.hypot(pushX, pushZ));

        state.vel.x = (pushX / pushNorm) * knockSpeed;
        state.vel.z = (pushZ / pushNorm) * knockSpeed;
        state.vel.y = Math.min(10.5, 4.2 + knockSpeed * 0.26);

        // Push outside vehicle hull immediately
        state.pos.x = v.x + sideSign * (hitHalfX + 0.35);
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
        break;
      }
    }
  }

  // Allow ready-brace stance visual when holding Left Click while grounded even before contact
  if (!brakedTarget && stopHeld && state.grounded) {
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
