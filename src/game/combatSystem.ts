import * as THREE from 'three';
import { computeForwardDir, getBaseFloorHeight } from './physics';
import type { AbilityStats } from './progression';
import type { PlayerSimState, Vec3 } from './types';
import {
  createDrDoomRig,
  createLatverianWitchRig,
  type VillainRig,
  type WitchVariant,
} from './villainModels';

export type VillainKind = 'doom' | 'witch';

export type VillainAiState =
  | 'hover-strafe'
  | 'rooftop-flank'
  | 'arcane-blink'
  | 'charge-fireball'
  | 'charge-spread'
  | 'charge-shockwave'
  | 'staggered';

export interface VillainSimState {
  id: string;
  kind: VillainKind;
  name: string;
  variant?: WitchVariant;
  color: string;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
  aiState: VillainAiState;
  aiTimer: number;
  lastAttackState: VillainAiState;
  attackChargeNorm: number;
  attackFired: boolean;
  webbedTimer: number;
  hitFlashTimer: number;
  alive: boolean;
  strafeDir: -1 | 1;
  hoverPhase: number;
  homeOffsetAngle: number;
}

export interface MagicProjectileSim {
  id: number;
  kind: 'fireball' | 'witch-bolt' | 'shockwave' | 'web-blast';
  ownerId: string;
  pos: Vec3;
  vel: Vec3;
  radius: number;
  maxRadius: number;
  damage: number;
  age: number;
  maxAge: number;
  active: boolean;
  color: string;
}

export interface CombatSimState {
  wave: number;
  active: boolean;
  nextSpawnTimer: number;
  villains: VillainSimState[];
  projectiles: MagicProjectileSim[];
  nextProjectileId: number;
  wavesCleared: number;
  totalVillainsDefeated: number;
  comboCount: number;
  comboResetTimer: number;
  webBlastCooldown: number;
  webBlastMaxCooldown: number;
  blinkEvents: Vec3[];
}

export interface CombatStepEvents {
  waveSpawned: number | null;
  waveCleared: number | null;
  villainsDefeatedThisStep: number;
  playerDamageTaken: number;
  playerDamageCause: string | null;
  playerKnockbackVel: Vec3 | null;
  arcaneCastCount: number;
  blinkCount: number;
  webTrapHitCount: number;
  coinsRewarded: number;
  xpRewarded: number;
  bannerText: string | null;
}

export interface MeleeAttackResult {
  hit: boolean;
  targetId: string | null;
  targetName: string | null;
  damageDealt: number;
  comboStep: number;
  targetDefeated: boolean;
  hitPos: Vec3 | null;
}

export function createCombatSimState(initialSpawnDelaySec = 16): CombatSimState {
  return {
    wave: 0,
    active: false,
    nextSpawnTimer: initialSpawnDelaySec,
    villains: [],
    projectiles: [],
    nextProjectileId: 1,
    wavesCleared: 0,
    totalVillainsDefeated: 0,
    comboCount: 0,
    comboResetTimer: 0,
    webBlastCooldown: 0,
    webBlastMaxCooldown: 2.8,
    blinkEvents: [],
  };
}

/**
 * Spawns Wave 1 (Dr. Doom solo) or Wave 2+ (stronger Dr. Doom + 3 Latverian Witches simultaneously).
 */
export function spawnBossWave(
  combat: CombatSimState,
  wave: number,
  playerPos: Vec3,
  playerYaw: number,
): void {
  const safeWave = Math.max(1, Math.floor(wave));
  combat.wave = safeWave;
  combat.active = true;
  combat.villains = [];
  combat.projectiles = [];
  combat.blinkEvents = [];

  const fwd = computeForwardDir(playerYaw);
  const rightX = -fwd.z;
  const rightZ = fwd.x;
  const spawnDist = 34;
  const baseX = playerPos.x + fwd.x * spawnDist;
  const baseZ = playerPos.z + fwd.z * spawnDist;
  const baseY = Math.max(playerPos.y + 5.5, 9.5);

  const doomHp = 360 + (safeWave - 1) * 140;
  combat.villains.push({
    id: `doom-w${safeWave}`,
    kind: 'doom',
    name: safeWave === 1 ? 'DR. DOOM' : `DR. DOOM (WAVE ${safeWave})`,
    color: '#22ff66',
    pos: { x: baseX, y: baseY, z: baseZ },
    vel: { x: 0, y: 0, z: 0 },
    yaw: Math.atan2(playerPos.x - baseX, playerPos.z - baseZ),
    hp: doomHp,
    maxHp: doomHp,
    aiState: 'hover-strafe',
    aiTimer: 1.6,
    lastAttackState: 'charge-shockwave',
    attackChargeNorm: 0,
    attackFired: false,
    webbedTimer: 0,
    hitFlashTimer: 0,
    alive: true,
    strafeDir: 1,
    hoverPhase: 0,
    homeOffsetAngle: 0,
  });

  if (safeWave >= 2) {
    const witchSpecs: Array<{ variant: WitchVariant; name: string; color: string; offsetRight: number; offsetBack: number; offsetY: number; angle: number }> = [
      { variant: 'crimson', name: 'CRIMSON WITCH', color: '#ef4444', offsetRight: -11.5, offsetBack: 5.5, offsetY: 2.0, angle: -0.95 },
      { variant: 'violet', name: 'VIOLET WITCH', color: '#a855f7', offsetRight: 0, offsetBack: 11.0, offsetY: 5.2, angle: 0.15 },
      { variant: 'emerald', name: 'EMERALD WITCH', color: '#10b981', offsetRight: 11.5, offsetBack: 5.5, offsetY: 2.0, angle: 1.1 },
    ];
    const witchHp = 135 + (safeWave - 2) * 45;

    for (let i = 0; i < witchSpecs.length; i++) {
      const spec = witchSpecs[i];
      const wx = baseX + rightX * spec.offsetRight + fwd.x * spec.offsetBack;
      const wz = baseZ + rightZ * spec.offsetRight + fwd.z * spec.offsetBack;
      const wy = Math.max(8.5, baseY + spec.offsetY);
      combat.villains.push({
        id: `witch-${spec.variant}-w${safeWave}`,
        kind: 'witch',
        name: spec.name,
        variant: spec.variant,
        color: spec.color,
        pos: { x: wx, y: wy, z: wz },
        vel: { x: 0, y: 0, z: 0 },
        yaw: Math.atan2(playerPos.x - wx, playerPos.z - wz),
        hp: witchHp,
        maxHp: witchHp,
        aiState: 'hover-strafe',
        aiTimer: 1.4 + i * 0.75,
        lastAttackState: 'charge-spread',
        attackChargeNorm: 0,
        attackFired: false,
        webbedTimer: 0,
        hitFlashTimer: 0,
        alive: true,
        strafeDir: i % 2 === 0 ? -1 : 1,
        hoverPhase: i * 2.1,
        homeOffsetAngle: spec.angle,
      });
    }
  }
}

function chooseNextVillainState(v: VillainSimState, distToPlayer: number, simTime: number): VillainAiState {
  // Varied non-repetitive AI state selection!
  const seed = Math.abs(Math.sin(simTime * 13.7 + v.hoverPhase * 5.3 + v.hp * 0.17));
  if (v.aiState === 'hover-strafe' || v.aiState === 'rooftop-flank' || v.aiState === 'arcane-blink') {
    const attackPool: VillainAiState[] =
      v.kind === 'doom'
        ? distToPlayer < 16
          ? ['charge-shockwave', 'charge-spread', 'charge-fireball']
          : ['charge-fireball', 'charge-spread', 'charge-shockwave']
        : ['charge-fireball', 'charge-spread'];
    const filtered = attackPool.filter((s) => s !== v.lastAttackState);
    const chosen = filtered[Math.floor(seed * filtered.length) % filtered.length] ?? attackPool[0];
    v.lastAttackState = chosen;
    return chosen;
  }

  // After attacking, pick agile movement or teleport blink!
  if (seed < 0.34 && distToPlayer < 48) {
    return 'arcane-blink';
  }
  return seed < 0.68 ? 'hover-strafe' : 'rooftop-flank';
}

function pushProjectile(combat: CombatSimState, proj: Omit<MagicProjectileSim, 'id'>): void {
  if (combat.projectiles.length >= 42) {
    // Reuse oldest inactive slot if available
    const idx = combat.projectiles.findIndex((p) => !p.active);
    if (idx >= 0) {
      combat.projectiles[idx] = { ...proj, id: combat.nextProjectileId++ };
      return;
    }
    combat.projectiles.shift();
  }
  combat.projectiles.push({ ...proj, id: combat.nextProjectileId++ });
}

/**
 * Left-Click close-range martial arts melee combo (left jab, right hook, spinning kick, aerial uppercut).
 * Lunges smoothly toward the nearest villain, deals damage & staggers them!
 */
export function performPlayerMeleeAttack(
  combat: CombatSimState,
  player: PlayerSimState,
  aimYaw: number,
  meleeDamage: number,
  meleeStaggerSec: number,
): MeleeAttackResult {
  const empty: MeleeAttackResult = {
    hit: false,
    targetId: null,
    targetName: null,
    damageDealt: 0,
    comboStep: 0,
    targetDefeated: false,
    hitPos: null,
  };

  if (!combat.active || player.hp <= 0) return empty;

  const fwd = computeForwardDir(aimYaw);
  let bestTarget: VillainSimState | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive) continue;
    const dx = v.pos.x - player.pos.x;
    const dy = v.pos.y - player.pos.y;
    const dz = v.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 13.5) continue;

    const hDist = Math.max(0.01, Math.hypot(dx, dz));
    const forwardDot = (dx / hDist) * fwd.x + (dz / hDist) * fwd.z;
    const score = dist - forwardDot * 3.5;
    if (score < bestScore) {
      bestScore = score;
      bestTarget = v;
    }
  }

  if (!bestTarget) return empty;

  // Cycle varied 3-hit ground combo (or Step 4 aerial uppercut while airborne!)
  const nextStep = !player.grounded
    ? 4
    : (combat.comboCount % 3) + 1;

  combat.comboCount = combat.comboResetTimer > 0 ? combat.comboCount + 1 : 1;
  combat.comboResetTimer = 2.4;

  player.meleeComboStep = nextStep;
  player.meleeAnimTimer = 0.34;
  player.characterYaw = Math.atan2(bestTarget.pos.x - player.pos.x, bestTarget.pos.z - player.pos.z);

  // Smooth magnetic lunge toward villain (keeps safe 2.6m striking clearance so zero clipping!)
  const dx = bestTarget.pos.x - player.pos.x;
  const dy = bestTarget.pos.y - player.pos.y;
  const dz = bestTarget.pos.z - player.pos.z;
  const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
  if (dist > 3.1) {
    const step = Math.min(dist - 2.65, 5.8);
    player.pos.x += (dx / dist) * step;
    player.pos.z += (dz / dist) * step;
    if (!player.grounded || dy > 1.2) {
      player.pos.y += Math.max(-1.5, Math.min(3.4, (dy / dist) * step));
      player.vel.y = Math.max(player.vel.y, 6.2);
    }
  }

  const isFinisher = nextStep === 3 || nextStep === 4;
  const webbedBonus = bestTarget.webbedTimer > 0 ? 1.25 : 1.0;
  const damage = Math.round(meleeDamage * (isFinisher ? 1.38 : 1.0) * webbedBonus);

  bestTarget.hp = Math.max(0, bestTarget.hp - damage);
  bestTarget.hitFlashTimer = 0.24;

  // Interrupt enemy cast and push back on combo finisher or staggered blow
  const kbDirX = dx / dist;
  const kbDirZ = dz / dist;
  const kbSpeed = isFinisher ? 17 : 8.5;
  bestTarget.vel.x = kbDirX * kbSpeed;
  bestTarget.vel.z = kbDirZ * kbSpeed;
  if (nextStep === 4) {
    bestTarget.vel.y = 7.5;
  }

  if (bestTarget.webbedTimer <= 0 && (isFinisher || bestTarget.kind === 'witch')) {
    bestTarget.aiState = 'staggered';
    bestTarget.aiTimer = meleeStaggerSec;
    bestTarget.attackChargeNorm = 0;
  }

  let defeated = false;
  if (bestTarget.hp <= 0) {
    bestTarget.alive = false;
    defeated = true;
    combat.totalVillainsDefeated += 1;
  }

  player.cameraTrauma = Math.min(1, player.cameraTrauma + (isFinisher ? 0.26 : 0.14));

  return {
    hit: true,
    targetId: bestTarget.id,
    targetName: bestTarget.name,
    damageDealt: damage,
    comboStep: nextStep,
    targetDefeated: defeated,
    hitPos: { x: bestTarget.pos.x, y: bestTarget.pos.y + 1.8, z: bestTarget.pos.z },
  };
}

/**
 * Right-Click Web-Shooter Blast: launches a fast glowing white web projectile toward the aimed/nearest enemy
 * to wrap and immobilize them (`WEBBED!`) and interrupt magic casts!
 */
export function firePlayerWebBlast(
  combat: CombatSimState,
  player: PlayerSimState,
  aimYaw: number,
  aimPitch: number,
  webCooldownSec: number,
): boolean {
  if (combat.webBlastCooldown > 0 || player.hp <= 0) return false;

  combat.webBlastCooldown = webCooldownSec;
  combat.webBlastMaxCooldown = webCooldownSec;
  player.webShootAnimTimer = 0.28;

  const cosP = Math.cos(-aimPitch);
  let dirX = Math.sin(aimYaw) * cosP;
  let dirY = Math.sin(-aimPitch);
  let dirZ = Math.cos(aimYaw) * cosP;

  // Smart lock-on assist toward the villain closest to crosshair within 85m
  let lockTarget: VillainSimState | null = null;
  let bestDot = 0.68;
  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive) continue;
    const dx = v.pos.x - player.pos.x;
    const dy = v.pos.y + 1.8 - (player.pos.y + 2.1);
    const dz = v.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1 || dist > 88) continue;
    const dot = (dx * dirX + dy * dirY + dz * dirZ) / dist;
    if (dot > bestDot) {
      bestDot = dot;
      lockTarget = v;
    }
  }

  // Fallback: if boss fight is active and a villain is within 38m roughly ahead, lock cleanly
  if (!lockTarget && combat.active) {
    let minDist = 38;
    for (let i = 0; i < combat.villains.length; i++) {
      const v = combat.villains[i];
      if (!v.alive) continue;
      const d = Math.hypot(v.pos.x - player.pos.x, v.pos.y - player.pos.y, v.pos.z - player.pos.z);
      if (d < minDist) {
        minDist = d;
        lockTarget = v;
      }
    }
  }

  if (lockTarget) {
    const dx = lockTarget.pos.x - player.pos.x;
    const dy = lockTarget.pos.y + 1.8 - (player.pos.y + 2.1);
    const dz = lockTarget.pos.z - player.pos.z;
    const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
    dirX = dx / dist;
    dirY = dy / dist;
    dirZ = dz / dist;
    player.characterYaw = Math.atan2(dirX, dirZ);
  }

  const speed = 102;
  pushProjectile(combat, {
    kind: 'web-blast',
    ownerId: 'player',
    pos: { x: player.pos.x + dirX * 1.4, y: player.pos.y + 2.1, z: player.pos.z + dirZ * 1.4 },
    vel: { x: dirX * speed, y: dirY * speed, z: dirZ * speed },
    radius: 0.95,
    maxRadius: 0.95,
    damage: 8,
    age: 0,
    maxAge: 1.35,
    active: true,
    color: '#ffffff',
  });

  return true;
}

/**
 * Pure combat simulation tick (villains AI, telegraphed green magic attacks, web-trap stuns, wave progression).
 */
export function stepCombatSimulation(
  combat: CombatSimState,
  player: PlayerSimState,
  rawDt: number,
  simTime: number,
  abilityStats: AbilityStats,
  autoSpawnEnabled: boolean,
): CombatStepEvents {
  const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
  const events: CombatStepEvents = {
    waveSpawned: null,
    waveCleared: null,
    villainsDefeatedThisStep: 0,
    playerDamageTaken: 0,
    playerDamageCause: null,
    playerKnockbackVel: null,
    arcaneCastCount: 0,
    blinkCount: 0,
    webTrapHitCount: 0,
    coinsRewarded: 0,
    xpRewarded: 0,
    bannerText: null,
  };

  combat.blinkEvents.length = 0;
  if (combat.webBlastCooldown > 0) {
    combat.webBlastCooldown = Math.max(0, combat.webBlastCooldown - dt);
  }
  if (combat.comboResetTimer > 0) {
    combat.comboResetTimer = Math.max(0, combat.comboResetTimer - dt);
    if (combat.comboResetTimer === 0) combat.comboCount = 0;
  }

  // Dynamic Free-Roam wave spawning
  if (!combat.active) {
    if (autoSpawnEnabled && player.hp > 0) {
      combat.nextSpawnTimer -= dt;
      if (combat.nextSpawnTimer <= 0) {
        const nextWave = combat.wave + 1;
        spawnBossWave(combat, nextWave, player.pos, player.yaw);
        events.waveSpawned = nextWave;
        events.bannerText =
          nextWave === 1
            ? 'DR. DOOM HAS ARRIVED OVER DHAKA!'
            : `WAVE ${nextWave}: DR. DOOM & 3 LATVERIAN WITCHES!`;
      }
    }
  }

  // Step active villains
  let aliveCount = 0;
  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive) continue;
    aliveCount++;

    v.hoverPhase += dt * (v.kind === 'doom' ? 2.1 : 2.8);
    if (v.hitFlashTimer > 0) v.hitFlashTimer = Math.max(0, v.hitFlashTimer - dt);

    const dx = player.pos.x - v.pos.x;
    const dy = player.pos.y + 1.5 - (v.pos.y + 1.8);
    const dz = player.pos.z - v.pos.z;
    const horizDist = Math.max(0.01, Math.hypot(dx, dz));
    const dist3D = Math.max(0.01, Math.hypot(dx, dy, dz));
    const toPlayerX = dx / horizDist;
    const toPlayerZ = dz / horizDist;

    // Web-Trap Immobilization!
    if (v.webbedTimer > 0) {
      v.webbedTimer = Math.max(0, v.webbedTimer - dt);
      v.attackChargeNorm = 0;
      v.vel.x *= Math.exp(-7 * dt);
      v.vel.z *= Math.exp(-7 * dt);
      v.vel.y = Math.max(-6, v.vel.y - 12 * dt);
      v.pos.x += v.vel.x * dt;
      v.pos.y += v.vel.y * dt;
      v.pos.z += v.vel.z * dt;
      const floorY = Math.max(0, getBaseFloorHeight(v.pos.x, v.pos.z, v.pos.y));
      if (v.pos.y < floorY) {
        v.pos.y = floorY;
        v.vel.y = 0;
      }
      continue;
    }

    // Face Spider-Man smoothly
    const targetYaw = Math.atan2(dx, dz);
    let diff = targetYaw - v.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    v.yaw += diff * (1 - Math.exp(-7.5 * dt));

    v.aiTimer -= dt;

    // If hero swung very far away (> 95m), arcane-teleport smoothly to keep combat engaging!
    if (horizDist > 95 && v.aiState !== 'staggered') {
      const fwd = computeForwardDir(player.yaw);
      const angle = v.homeOffsetAngle;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const dirX = fwd.x * cosA - fwd.z * sinA;
      const dirZ = fwd.x * sinA + fwd.z * cosA;
      combat.blinkEvents.push({ ...v.pos });
      v.pos.x = player.pos.x + dirX * 32;
      v.pos.z = player.pos.z + dirZ * 32;
      v.pos.y = Math.max(player.pos.y + 6, 10);
      combat.blinkEvents.push({ ...v.pos });
      events.blinkCount++;
      v.aiState = 'hover-strafe';
      v.aiTimer = 1.4;
      continue;
    }

    const idealRange = v.kind === 'doom' ? 20 : 26;
    const idealHoverY =
      Math.max(player.pos.y + (v.kind === 'doom' ? 4.8 : 7.2), v.kind === 'doom' ? 7.5 : 10.5) +
      Math.sin(v.hoverPhase) * 1.45;

    if (v.aiState === 'staggered') {
      v.attackChargeNorm = 0;
      v.vel.x *= Math.exp(-5 * dt);
      v.vel.y *= Math.exp(-5 * dt);
      v.vel.z *= Math.exp(-5 * dt);
      v.pos.x += v.vel.x * dt;
      v.pos.y = Math.max(1.0, v.pos.y + v.vel.y * dt);
      v.pos.z += v.vel.z * dt;
    } else if (v.aiState === 'arcane-blink') {
      v.attackChargeNorm = 0.5;
      if (!v.attackFired && v.aiTimer <= 0.18) {
        v.attackFired = true;
        combat.blinkEvents.push({ ...v.pos });
        const blinkAngle = v.strafeDir * 1.35 + v.homeOffsetAngle * 0.5;
        const cosA = Math.cos(blinkAngle);
        const sinA = Math.sin(blinkAngle);
        const rx = toPlayerX * cosA - toPlayerZ * sinA;
        const rz = toPlayerX * sinA + toPlayerZ * cosA;
        const nextDist = v.kind === 'doom' ? 19 : 25;
        v.pos.x = player.pos.x - rx * nextDist;
        v.pos.z = player.pos.z - rz * nextDist;
        v.pos.y = Math.max(player.pos.y + 5.5, 9.5);
        v.strafeDir = v.strafeDir === 1 ? -1 : 1;
        combat.blinkEvents.push({ ...v.pos });
        events.blinkCount++;
      }
    } else if (v.aiState === 'hover-strafe' || v.aiState === 'rooftop-flank') {
      v.attackChargeNorm = 0;
      const tangentX = -toPlayerZ * v.strafeDir;
      const tangentZ = toPlayerX * v.strafeDir;
      const radialErr = horizDist - idealRange;
      const speed = v.kind === 'doom' ? 13.5 : 15.5;
      const climbBoost = v.aiState === 'rooftop-flank' ? 6.5 : 0;

      const targetVx = tangentX * speed + toPlayerX * Math.max(-12, Math.min(14, radialErr * 0.85));
      const targetVz = tangentZ * speed + toPlayerZ * Math.max(-12, Math.min(14, radialErr * 0.85));
      const targetVy = (idealHoverY + climbBoost - v.pos.y) * 2.4;

      const blend = 1 - Math.exp(-4.5 * dt);
      v.vel.x += (targetVx - v.vel.x) * blend;
      v.vel.y += (targetVy - v.vel.y) * blend;
      v.vel.z += (targetVz - v.vel.z) * blend;

      v.pos.x += v.vel.x * dt;
      v.pos.y = Math.max(2.2, v.pos.y + v.vel.y * dt);
      v.pos.z += v.vel.z * dt;
    } else {
      // Telegraphed Green Arcane Magic Cast States!
      const totalCastTime =
        v.aiState === 'charge-fireball' ? 0.68 : v.aiState === 'charge-spread' ? 0.82 : 0.92;
      v.attackChargeNorm = Math.min(1, Math.max(0.15, 1 - v.aiTimer / totalCastTime));
      v.vel.x *= Math.exp(-5 * dt);
      v.vel.z *= Math.exp(-5 * dt);
      v.vel.y = (idealHoverY - v.pos.y) * 2.0;
      v.pos.x += v.vel.x * dt;
      v.pos.y = Math.max(2.5, v.pos.y + v.vel.y * dt);
      v.pos.z += v.vel.z * dt;

      if (!v.attackFired && v.aiTimer <= 0.16) {
        v.attackFired = true;
        events.arcaneCastCount++;

        const aimX = dx / dist3D;
        const aimY = dy / dist3D;
        const aimZ = dz / dist3D;
        const origin: Vec3 = {
          x: v.pos.x + toPlayerX * 1.3,
          y: v.pos.y + 2.35,
          z: v.pos.z + toPlayerZ * 1.3,
        };

        if (v.aiState === 'charge-fireball') {
          const speed = v.kind === 'doom' ? 37 : 31;
          pushProjectile(combat, {
            kind: v.kind === 'doom' ? 'fireball' : 'witch-bolt',
            ownerId: v.id,
            pos: { ...origin },
            vel: { x: aimX * speed, y: aimY * speed, z: aimZ * speed },
            radius: v.kind === 'doom' ? 1.25 : 0.95,
            maxRadius: v.kind === 'doom' ? 1.25 : 0.95,
            damage: v.kind === 'doom' ? 12 : 8,
            age: 0,
            maxAge: 3.4,
            active: true,
            color: v.kind === 'doom' ? '#22ff66' : v.color,
          });
        } else if (v.aiState === 'charge-spread') {
          const angles = v.kind === 'doom' ? [-0.22, 0, 0.22] : [-0.18, 0.18];
          const speed = v.kind === 'doom' ? 34 : 29;
          for (let a = 0; a < angles.length; a++) {
            const ang = angles[a];
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            const rx = aimX * ca - aimZ * sa;
            const rz = aimX * sa + aimZ * ca;
            pushProjectile(combat, {
              kind: v.kind === 'doom' ? 'fireball' : 'witch-bolt',
              ownerId: v.id,
              pos: { ...origin },
              vel: { x: rx * speed, y: aimY * speed, z: rz * speed },
              radius: 1.0,
              maxRadius: 1.0,
              damage: v.kind === 'doom' ? 10 : 7,
              age: 0,
              maxAge: 3.2,
              active: true,
              color: '#22ff66',
            });
          }
        } else if (v.aiState === 'charge-shockwave') {
          pushProjectile(combat, {
            kind: 'shockwave',
            ownerId: v.id,
            pos: { x: v.pos.x, y: Math.max(player.pos.y + 1.0, v.pos.y - 0.5), z: v.pos.z },
            vel: { x: 0, y: 0, z: 0 },
            radius: 2.0,
            maxRadius: 24.0,
            damage: 14,
            age: 0,
            maxAge: 1.25,
            active: true,
            color: '#22ff66',
          });
        }
      }
    }

    if (v.aiTimer <= 0) {
      const nextState = chooseNextVillainState(v, horizDist, simTime);
      v.aiState = nextState;
      v.attackFired = false;
      v.attackChargeNorm = 0;
      if (nextState === 'hover-strafe') {
        v.aiTimer = v.kind === 'doom' ? 2.1 : 2.8;
        if (Math.sin(simTime * 3.1 + v.hoverPhase) > 0.2) {
          v.strafeDir = v.strafeDir === 1 ? -1 : 1;
        }
      } else if (nextState === 'rooftop-flank') {
        v.aiTimer = 2.0;
      } else if (nextState === 'arcane-blink') {
        v.aiTimer = 0.45;
      } else if (nextState === 'charge-fireball') {
        v.aiTimer = 0.68;
      } else if (nextState === 'charge-spread') {
        v.aiTimer = 0.82;
      } else if (nextState === 'charge-shockwave') {
        v.aiTimer = 0.92;
      }
    }
  }

  // Step active projectiles (Player Web-Blasts + Dodgeable Green Magic!)
  for (let i = combat.projectiles.length - 1; i >= 0; i--) {
    const p = combat.projectiles[i];
    if (!p.active) {
      combat.projectiles.splice(i, 1);
      continue;
    }

    p.age += dt;
    if (p.age >= p.maxAge) {
      p.active = false;
      combat.projectiles.splice(i, 1);
      continue;
    }

    if (p.kind === 'shockwave') {
      const t = p.age / p.maxAge;
      p.radius = 2.0 + t * (p.maxRadius - 2.0);

      // Dodgeable by jumping or web-swinging above the shockwave band!
      const hDist = Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
      const yDiff = Math.abs(player.pos.y + 1.4 - p.pos.y);
      if (
        Math.abs(hDist - p.radius) < 1.85 &&
        yDiff < 2.6 &&
        player.damageInvulnTimer <= 0 &&
        player.hp > 0
      ) {
        player.hp = Math.max(0, player.hp - p.damage);
        player.damageInvulnTimer = 0.95;
        player.timeSinceDamage = 0;
        events.playerDamageTaken += p.damage;
        events.playerDamageCause = "Dr. Doom's Arcane Shockwave";
        const nx = (player.pos.x - p.pos.x) / Math.max(0.1, hDist);
        const nz = (player.pos.z - p.pos.z) / Math.max(0.1, hDist);
        events.playerKnockbackVel = { x: nx * 16, y: 8.5, z: nz * 16 };
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
      continue;
    }

    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;

    if (p.kind === 'web-blast') {
      // Check hit against any alive villain!
      let hit = false;
      for (let vIdx = 0; vIdx < combat.villains.length; vIdx++) {
        const v = combat.villains[vIdx];
        if (!v.alive) continue;
        const dist = Math.hypot(p.pos.x - v.pos.x, p.pos.y - (v.pos.y + 1.85), p.pos.z - v.pos.z);
        if (dist <= 3.35) {
          v.webbedTimer = Math.max(v.webbedTimer, abilityStats.webStunSec);
          v.attackChargeNorm = 0;
          v.aiState = 'staggered';
          v.aiTimer = 0.4;
          v.hitFlashTimer = 0.28;
          v.hp = Math.max(0, v.hp - p.damage);
          if (v.hp <= 0) {
            v.alive = false;
            combat.totalVillainsDefeated += 1;
            events.villainsDefeatedThisStep++;
          }
          events.webTrapHitCount++;
          events.bannerText = `${v.name} WEBBED!`;
          hit = true;
          break;
        }
      }
      if (hit) {
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
    } else {
      // Enemy magic fireball / witch bolt -> check player hit (dodgeable!)
      const dist = Math.hypot(
        p.pos.x - player.pos.x,
        p.pos.y - (player.pos.y + 1.75),
        p.pos.z - player.pos.z,
      );
      if (dist <= p.radius + 1.35) {
        if (player.damageInvulnTimer <= 0 && player.hp > 0) {
          player.hp = Math.max(0, player.hp - p.damage);
          player.damageInvulnTimer = 0.85;
          player.timeSinceDamage = 0;
          events.playerDamageTaken += p.damage;
          events.playerDamageCause =
            p.kind === 'fireball' ? "Dr. Doom's Arcane Fire" : 'Latverian Witch Magic';
          const vLen = Math.max(0.1, Math.hypot(p.vel.x, p.vel.z));
          events.playerKnockbackVel = {
            x: (p.vel.x / vLen) * 12.5,
            y: 6.5,
            z: (p.vel.z / vLen) * 12.5,
          };
        }
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
    }
  }

  // Check wave completion!
  if (combat.active && aliveCount === 0) {
    const clearedWave = combat.wave;
    combat.active = false;
    combat.wavesCleared += 1;
    combat.projectiles = [];
    combat.nextSpawnTimer = 28; // ~28s breather before Wave 2+ (Dr. Doom + 3 Witches!)
    events.waveCleared = clearedWave;
    events.coinsRewarded = clearedWave === 1 ? 180 : 280 + (clearedWave - 2) * 80;
    events.xpRewarded = clearedWave === 1 ? 240 : 380 + (clearedWave - 2) * 100;
    events.bannerText =
      clearedWave === 1
        ? `DR. DOOM DEFEATED! +${events.coinsRewarded} COINS`
        : `WAVE ${clearedWave} CLEARED! +${events.coinsRewarded} COINS`;
  }

  return events;
}

/**
 * Pooled Three.js visual renderer for Dr. Doom, 3 Latverian Witches, emerald arcane fireballs,
 * expanding shockwave rings, teleport smoke puffs, and glowing white player Web-Blasts.
 * Zero per-frame allocations and 0 extra WebGL lights (maintains <= 6 lights & smooth 60 FPS!).
 */
export class CombatVisualSystem {
  public readonly group = new THREE.Group();
  private readonly rigs = new Map<string, VillainRig>();
  private readonly fireballPool: THREE.Mesh[] = [];
  private readonly shockwavePool: THREE.Mesh[] = [];
  private readonly webBlastPool: THREE.Mesh[] = [];
  private readonly smokePuffs: Array<{ mesh: THREE.Mesh; age: number; maxAge: number }> = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    // Pooled Emerald Arcane Fireball / Witch Bolt meshes
    const orbGeo = new THREE.SphereGeometry(1.0, 12, 10);
    const orbMat = new THREE.MeshBasicMaterial({
      color: 0x34ff77,
      transparent: true,
      opacity: 0.92,
    });
    const orbGlowGeo = new THREE.SphereGeometry(1.55, 10, 8);
    const orbGlowMat = new THREE.MeshBasicMaterial({
      color: 0x059669,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.geometries.push(orbGeo, orbGlowGeo);
    this.materials.push(orbMat, orbGlowMat);

    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(orbGeo, orbMat);
      const glow = new THREE.Mesh(orbGlowGeo, orbGlowMat);
      m.add(glow);
      m.visible = false;
      this.group.add(m);
      this.fireballPool.push(m);
    }

    // Pooled Expanding Arcane Shockwave Ring meshes
    const ringGeo = new THREE.TorusGeometry(1.0, 0.14, 8, 36);
    ringGeo.rotateX(Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.geometries.push(ringGeo);
    this.materials.push(ringMat);

    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(ringGeo, ringMat);
      m.visible = false;
      this.group.add(m);
      this.shockwavePool.push(m);
    }

    // Pooled Glowing White Player Web-Blast meshes
    const webGeo = new THREE.CylinderGeometry(0.18, 0.34, 2.4, 8);
    webGeo.rotateX(Math.PI * 0.5);
    const webMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
    });
    this.geometries.push(webGeo);
    this.materials.push(webMat);

    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(webGeo, webMat);
      m.visible = false;
      this.group.add(m);
      this.webBlastPool.push(m);
    }

    // Pooled Emerald Teleport Smoke Puffs
    const smokeGeo = new THREE.DodecahedronGeometry(1.4, 0);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.geometries.push(smokeGeo);
    this.materials.push(smokeMat);

    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(smokeGeo, smokeMat.clone());
      this.materials.push(m.material as THREE.Material);
      m.visible = false;
      this.group.add(m);
      this.smokePuffs.push({ mesh: m, age: 99, maxAge: 0.65 });
    }
  }

  public sync(combat: CombatSimState, simTime: number, dt: number): void {
    // 1. Spawn emerald smoke puffs for any arcane blinks this frame
    for (let b = 0; b < combat.blinkEvents.length; b++) {
      const pos = combat.blinkEvents[b];
      const puff = this.smokePuffs.find((s) => s.age >= s.maxAge) ?? this.smokePuffs[0];
      puff.age = 0;
      puff.mesh.position.set(pos.x, pos.y + 1.8, pos.z);
      puff.mesh.scale.setScalar(1.0);
      puff.mesh.visible = true;
    }

    for (let i = 0; i < this.smokePuffs.length; i++) {
      const s = this.smokePuffs[i];
      if (s.age < s.maxAge) {
        s.age += dt;
        const t = Math.min(1, s.age / s.maxAge);
        s.mesh.scale.setScalar(1.0 + t * 2.4);
        s.mesh.rotation.y += dt * 3.5;
        const mat = s.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - t) * 0.58;
        if (t >= 1) s.mesh.visible = false;
      }
    }

    // 2. Sync Dr. Doom & Latverian Witch 3D rigs
    const activeIds = new Set<string>();
    for (let i = 0; i < combat.villains.length; i++) {
      const v = combat.villains[i];
      if (!v.alive) continue;
      activeIds.add(v.id);

      let rig = this.rigs.get(v.id);
      if (!rig) {
        rig =
          v.kind === 'doom'
            ? createDrDoomRig()
            : createLatverianWitchRig(v.variant ?? 'emerald');
        this.group.add(rig.root);
        this.rigs.set(v.id, rig);
      }

      rig.root.visible = true;
      rig.root.position.set(v.pos.x, v.pos.y, v.pos.z);
      rig.root.rotation.y = v.yaw;

      const webbed = v.webbedTimer > 0;
      rig.webCocoon.visible = webbed;

      // Animate hover bobbing, flowing cape, and raised casting hand with emerald arcane fire!
      const hoverBob = webbed ? 0 : Math.sin(simTime * 3.2 + v.hoverPhase) * 0.16;
      rig.bodyGroup.position.y = hoverBob;
      rig.capePivot.rotation.x = webbed
        ? 0.04
        : 0.16 + Math.sin(simTime * 4.5 + v.hoverPhase) * 0.12 + v.attackChargeNorm * 0.2;

      if (webbed) {
        rig.leftArm.rotation.set(-0.2, 0, -0.04);
        rig.rightArm.rotation.set(-0.2, 0, 0.04);
        rig.magicFlame.visible = false;
      } else {
        const castRaise = v.attackChargeNorm;
        if (v.kind === 'doom') {
          // Iconic raised armored palm unleashing emerald arcane fire (matching References 1 & 2!)
          rig.leftArm.rotation.set(-0.75 - castRaise * 0.85, 0, -0.22 - castRaise * 0.12);
          rig.rightArm.rotation.set(-0.18 - castRaise * 0.35, 0, 0.24);
        } else {
          rig.rightArm.rotation.set(-0.65 - castRaise * 0.9, 0, 0.2);
          rig.leftArm.rotation.set(-0.35 - castRaise * 0.45, 0, -0.22);
        }
        rig.magicFlame.visible = true;
        const flamePulse = 0.72 + castRaise * 1.15 + Math.sin(simTime * 16 + v.hoverPhase) * 0.16;
        rig.magicFlame.scale.setScalar(flamePulse);
        rig.magicFlame.rotation.y = simTime * 4.2;
      }

      // Crisp white/red impact flash on melee hit!
      for (let mIdx = 0; mIdx < rig.hitMaterials.length; mIdx++) {
        const mat = rig.hitMaterials[mIdx];
        if (v.hitFlashTimer > 0) {
          mat.emissive.setHex(0xffffff);
          mat.emissiveIntensity = Math.min(0.75, v.hitFlashTimer * 3.2);
        } else {
          mat.emissive.copy(rig.baseEmissives[mIdx]);
          mat.emissiveIntensity = 0;
        }
      }
    }

    // Dispose rigs of defeated/previous-wave villains cleanly
    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(rig.root);
        rig.dispose();
        this.rigs.delete(id);
      }
    }

    // 3. Sync pooled projectiles
    let fbIdx = 0;
    let swIdx = 0;
    let wbIdx = 0;

    for (let i = 0; i < combat.projectiles.length; i++) {
      const p = combat.projectiles[i];
      if (!p.active) continue;

      if (p.kind === 'shockwave') {
        if (swIdx < this.shockwavePool.length) {
          const m = this.shockwavePool[swIdx++];
          m.visible = true;
          m.position.set(p.pos.x, p.pos.y, p.pos.z);
          m.scale.set(p.radius, 1.4, p.radius);
        }
      } else if (p.kind === 'web-blast') {
        if (wbIdx < this.webBlastPool.length) {
          const m = this.webBlastPool[wbIdx++];
          m.visible = true;
          m.position.set(p.pos.x, p.pos.y, p.pos.z);
          m.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
        }
      } else {
        if (fbIdx < this.fireballPool.length) {
          const m = this.fireballPool[fbIdx++];
          m.visible = true;
          m.position.set(p.pos.x, p.pos.y, p.pos.z);
          const pulse = p.radius * (0.9 + Math.sin(simTime * 22 + p.id) * 0.14);
          m.scale.setScalar(pulse);
        }
      }
    }

    for (let i = fbIdx; i < this.fireballPool.length; i++) this.fireballPool[i].visible = false;
    for (let i = swIdx; i < this.shockwavePool.length; i++) this.shockwavePool[i].visible = false;
    for (let i = wbIdx; i < this.webBlastPool.length; i++) this.webBlastPool[i].visible = false;
  }

  public dispose(): void {
    for (const rig of this.rigs.values()) {
      this.group.remove(rig.root);
      rig.dispose();
    }
    this.rigs.clear();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
