import * as THREE from 'three';
import { createBossRig } from './bossModels';
import {
  computeScaledBossStats,
  getBossById,
  getRecommendedBossForLevel,
} from './bossRoster';
import { computeForwardDir, getBaseFloorHeight } from './physics';
import type { AbilityStats } from './progression';
import type {
  BossId,
  BossLocomotion,
  BuildingBox,
  PlayerSimState,
  Vec3,
} from './types';
import {
  createLatverianWitchRig,
  type VillainRig,
  type WitchVariant,
} from './villainModels';

export type VillainKind = 'doom' | 'witch' | 'decoy';

export type VillainAiState =
  | 'ground-stalk'
  | 'ground-melee'
  | 'ballistic-leap'
  | 'hover-strafe'
  | 'rooftop-flank'
  | 'arcane-blink'
  | 'charge-fireball'
  | 'charge-spread'
  | 'charge-shockwave'
  | 'charge-pillar'
  | 'charge-gravity'
  | 'staggered';

export interface VillainSimState {
  id: string;
  kind: VillainKind;
  bossId: BossId;
  tier: number;
  name: string;
  variant?: WitchVariant;
  color: string;
  energyColor: string;
  locomotion: BossLocomotion;
  scale: number;
  walkSpeed: number;
  airSpeed: number;
  webResist: number;
  lightDmg: number;
  heavyDmg: number;
  ultDmg: number;
  usesGliderWhenAirborne: boolean;
  canBallisticLeap: boolean;
  canSpawnDecoys: boolean;
  isDecoy: boolean;
  isGrounded: boolean;
  stridePhase: number;
  leapAirborne: boolean;
  decoyCooldown: number;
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
  kind: 'fireball' | 'witch-bolt' | 'shockwave' | 'pillar' | 'web-blast';
  ownerId: string;
  ownerName: string;
  pos: Vec3;
  vel: Vec3;
  radius: number;
  maxRadius: number;
  damage: number;
  age: number;
  maxAge: number;
  active: boolean;
  color: string;
  homingStrength?: number;
  gravity?: number;
  pullPlayer?: boolean;
}

export interface CombatSimState {
  wave: number;
  active: boolean;
  activeBossId: BossId | null;
  activeBossTier: number;
  activeBossName: string;
  activeBossAccent: string;
  activeRewardCoins: number;
  activeRewardXp: number;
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
  blinkEvents: Array<{ pos: Vec3; color: string }>;
}

export interface CombatStepEvents {
  waveSpawned: number | null;
  bossSpawnedId: BossId | null;
  waveCleared: number | null;
  bossDefeatedId: BossId | null;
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
  wasDecoy: boolean;
  hitPos: Vec3 | null;
}

const AIR_ENGAGE_ALTITUDE_M = 10.5;

export function createCombatSimState(initialSpawnDelaySec = 18): CombatSimState {
  return {
    wave: 0,
    active: false,
    activeBossId: null,
    activeBossTier: 0,
    activeBossName: '',
    activeBossAccent: '#10b981',
    activeRewardCoins: 0,
    activeRewardXp: 0,
    nextSpawnTimer: initialSpawnDelaySec,
    villains: [],
    projectiles: [],
    nextProjectileId: 1,
    wavesCleared: 0,
    totalVillainsDefeated: 0,
    comboCount: 0,
    comboResetTimer: 0,
    webBlastCooldown: 0,
    webBlastMaxCooldown: 4.2,
    blinkEvents: [],
  };
}

/**
 * Resolves the walkable surface height (street, MRT-6 viaduct, or Dhaka building rooftop) at (x, z).
 * Ensures grounded & hybrid bosses stand cleanly on solid surfaces without floating or sinking.
 */
export function resolveBossSurfaceY(
  x: number,
  z: number,
  refY: number,
  buildings?: BuildingBox[],
): number {
  let surfaceY = Math.max(0, getBaseFloorHeight(x, z, refY));
  if (!buildings || buildings.length === 0) return surfaceY;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.style === 'metroPier') continue;
    const halfW = b.width * 0.5;
    const halfD = b.depth * 0.5;
    if (Math.abs(x - b.x) > halfW + 0.5 || Math.abs(z - b.z) > halfD + 0.5) continue;

    let localX = x - b.x;
    let localZ = z - b.z;
    if (b.rotY) {
      const c = Math.cos(-b.rotY);
      const s = Math.sin(-b.rotY);
      const rx = localX * c - localZ * s;
      const rz = localX * s + localZ * c;
      localX = rx;
      localZ = rz;
    }

    if (Math.abs(localX) <= halfW && Math.abs(localZ) <= halfD) {
      const topY = b.height;
      // Only snap to rooftop if boss/reference is already near or above the rooftop
      if (refY >= topY - 4.0 && topY > surfaceY) {
        surfaceY = topY;
      }
    }
  }
  return surfaceY;
}

/**
 * Spawns any of the 10 Dhaka Supervillain Bosses with adaptive ground/air spawning and scaled stats.
 */
export function spawnBossEncounter(
  combat: CombatSimState,
  bossId: BossId,
  playerLevel: number,
  wave: number,
  playerPos: Vec3,
  playerYaw: number,
  buildings?: BuildingBox[],
): void {
  const safeWave = Math.max(1, Math.floor(wave));
  const def = getBossById(bossId);
  const scaled = computeScaledBossStats(bossId, playerLevel, safeWave);

  combat.wave = safeWave;
  combat.active = true;
  combat.activeBossId = def.id;
  combat.activeBossTier = def.tier;
  combat.activeBossName = def.name.toUpperCase();
  combat.activeBossAccent = def.accentColor;
  combat.activeRewardCoins = scaled.coinReward;
  combat.activeRewardXp = scaled.xpReward;
  combat.villains = [];
  combat.projectiles = [];
  combat.blinkEvents = [];

  const fwd = computeForwardDir(playerYaw);
  const rightX = -fwd.z;
  const rightZ = fwd.x;
  const spawnDist = def.locomotion === 'ground' ? 22 : 26;
  const baseX = playerPos.x + fwd.x * spawnDist;
  const baseZ = playerPos.z + fwd.z * spawnDist;

  const surfaceY = resolveBossSurfaceY(baseX, baseZ, playerPos.y, buildings);
  const playerSurfaceY = resolveBossSurfaceY(playerPos.x, playerPos.z, playerPos.y, buildings);
  const playerHighAboveSurface = playerPos.y - playerSurfaceY > AIR_ENGAGE_ALTITUDE_M;
  const startGrounded = def.locomotion === 'ground' || !playerHighAboveSurface;
  const baseY = startGrounded ? surfaceY : Math.max(playerPos.y + 4.0, surfaceY + 8.5);

  const displayName =
    safeWave === 1 ? def.name.toUpperCase() : `${def.name.toUpperCase()} (W${safeWave})`;

  combat.villains.push({
    id: `boss-${def.id}-w${safeWave}`,
    kind: 'doom',
    bossId: def.id,
    tier: def.tier,
    name: displayName,
    color: def.accentColor,
    energyColor: def.energyColor,
    locomotion: def.locomotion,
    scale: def.scale,
    walkSpeed: def.walkSpeed,
    airSpeed: def.airSpeed,
    webResist: def.webResist,
    lightDmg: scaled.lightDmg,
    heavyDmg: scaled.heavyDmg,
    ultDmg: scaled.ultDmg,
    usesGliderWhenAirborne: Boolean(def.usesGliderWhenAirborne),
    canBallisticLeap: Boolean(def.canBallisticLeap),
    canSpawnDecoys: Boolean(def.canSpawnDecoys),
    isDecoy: false,
    isGrounded: startGrounded,
    stridePhase: 0,
    leapAirborne: false,
    decoyCooldown: 6.5,
    pos: { x: baseX, y: baseY, z: baseZ },
    vel: { x: 0, y: 0, z: 0 },
    yaw: Math.atan2(playerPos.x - baseX, playerPos.z - baseZ),
    hp: scaled.maxHp,
    maxHp: scaled.maxHp,
    aiState: startGrounded ? 'ground-stalk' : 'hover-strafe',
    aiTimer: 1.35,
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

  // Preserve Dr. Doom's signature Wave 2+ 3 Latverian Witches coven!
  if (def.summonsWitchesOnWave2 && safeWave >= 2) {
    const witchSpecs: Array<{
      variant: WitchVariant;
      name: string;
      color: string;
      offsetRight: number;
      offsetBack: number;
      offsetY: number;
      angle: number;
    }> = [
      { variant: 'crimson', name: 'CRIMSON WITCH', color: '#ef4444', offsetRight: -11.5, offsetBack: 5.5, offsetY: 2.0, angle: -0.95 },
      { variant: 'violet', name: 'VIOLET WITCH', color: '#a855f7', offsetRight: 0, offsetBack: 11.0, offsetY: 5.2, angle: 0.15 },
      { variant: 'emerald', name: 'EMERALD WITCH', color: '#10b981', offsetRight: 11.5, offsetBack: 5.5, offsetY: 2.0, angle: 1.1 },
    ];
    const witchHp = Math.round(160 + (safeWave - 2) * 55 + Math.max(0, playerLevel - 15) * 8);
    const witchDmg = Math.round(22 + (safeWave - 2) * 4);

    for (let i = 0; i < witchSpecs.length; i++) {
      const spec = witchSpecs[i];
      const wx = baseX + rightX * spec.offsetRight + fwd.x * spec.offsetBack;
      const wz = baseZ + rightZ * spec.offsetRight + fwd.z * spec.offsetBack;
      const wy = Math.max(8.5, baseY + spec.offsetY);
      combat.villains.push({
        id: `witch-${spec.variant}-w${safeWave}`,
        kind: 'witch',
        bossId: def.id,
        tier: def.tier,
        name: spec.name,
        variant: spec.variant,
        color: spec.color,
        energyColor: spec.color,
        locomotion: 'air',
        scale: 1.0,
        walkSpeed: 6.0,
        airSpeed: 15.0,
        webResist: 1.0,
        lightDmg: witchDmg,
        heavyDmg: witchDmg + 6,
        ultDmg: witchDmg + 10,
        usesGliderWhenAirborne: false,
        canBallisticLeap: false,
        canSpawnDecoys: false,
        isDecoy: false,
        isGrounded: false,
        stridePhase: 0,
        leapAirborne: false,
        decoyCooldown: 0,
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

/**
 * Backward-compatible Dr. Doom wave helper (used by legacy tests & ?spawn=boss / ?spawn=boss2).
 */
export function spawnBossWave(
  combat: CombatSimState,
  wave: number,
  playerPos: Vec3,
  playerYaw: number,
  buildings?: BuildingBox[],
): void {
  spawnBossEncounter(combat, 'dr-doom', 17, wave, playerPos, playerYaw, buildings);
}

function spawnMysterioDecoys(
  combat: CombatSimState,
  master: VillainSimState,
  playerPos: Vec3,
  buildings?: BuildingBox[],
): void {
  const activeDecoys = combat.villains.filter((x) => x.alive && x.isDecoy).length;
  if (activeDecoys >= 2) return;

  const offsets = [-8.5, 8.5];
  for (let i = 0; i < offsets.length; i++) {
    const ang = master.yaw + (i === 0 ? 1.1 : -1.1);
    const dx = master.pos.x + Math.sin(ang) * 9.5;
    const dz = master.pos.z + Math.cos(ang) * 9.5;
    const dy = master.isGrounded
      ? resolveBossSurfaceY(dx, dz, master.pos.y, buildings)
      : master.pos.y;
    combat.blinkEvents.push({ pos: { x: dx, y: dy, z: dz }, color: '#22ff99' });
    combat.villains.push({
      ...master,
      id: `decoy-${master.id}-${combat.nextProjectileId++}`,
      kind: 'decoy',
      name: 'MYSTERIO ILLUSION',
      isDecoy: true,
      canSpawnDecoys: false,
      hp: 1,
      maxHp: 1,
      lightDmg: Math.round(master.lightDmg * 0.7),
      heavyDmg: Math.round(master.lightDmg * 0.8),
      ultDmg: master.lightDmg,
      pos: { x: dx, y: dy, z: dz },
      vel: { x: 0, y: 0, z: 0 },
      yaw: Math.atan2(playerPos.x - dx, playerPos.z - dz),
      aiState: master.isGrounded ? 'ground-stalk' : 'hover-strafe',
      aiTimer: 1.1 + i * 0.4,
      attackChargeNorm: 0,
      attackFired: false,
      webbedTimer: 0,
      hitFlashTimer: 0,
      alive: true,
      strafeDir: i === 0 ? -1 : 1,
      hoverPhase: master.hoverPhase + (i + 1) * 1.9,
      homeOffsetAngle: i === 0 ? -0.8 : 0.8,
    });
  }
}

function chooseNextVillainState(
  v: VillainSimState,
  distToPlayer: number,
  wantGrounded: boolean,
  simTime: number,
): VillainAiState {
  const seed = Math.abs(Math.sin(simTime * 13.7 + v.hoverPhase * 5.3 + v.hp * 0.17));

  const isMovementState =
    v.aiState === 'ground-stalk' ||
    v.aiState === 'hover-strafe' ||
    v.aiState === 'rooftop-flank' ||
    v.aiState === 'arcane-blink' ||
    v.aiState === 'ballistic-leap';

  if (isMovementState) {
    if (v.kind === 'witch') {
      const pool: VillainAiState[] = ['charge-fireball', 'charge-spread'];
      const filtered = pool.filter((s) => s !== v.lastAttackState);
      const chosen = filtered[Math.floor(seed * filtered.length) % filtered.length] ?? pool[0];
      v.lastAttackState = chosen;
      return chosen;
    }

    if (v.isDecoy) {
      v.lastAttackState = 'charge-fireball';
      return 'charge-fireball';
    }

    const attackPool: VillainAiState[] = [];
    if (wantGrounded && distToPlayer <= 10.5) {
      attackPool.push('ground-melee', 'ground-melee');
    }
    if (v.canBallisticLeap && distToPlayer > 11.5) {
      attackPool.push('ballistic-leap');
    }
    if (v.bossId === 'hela' || v.bossId === 'god-emperor-doom') {
      attackPool.push('charge-pillar');
    }
    if (v.bossId === 'ultron') {
      attackPool.push('charge-gravity');
    }
    attackPool.push('charge-fireball', 'charge-spread', 'charge-shockwave');

    const filtered = attackPool.filter((s) => s !== v.lastAttackState);
    const chosen =
      filtered[Math.floor(seed * filtered.length) % filtered.length] ?? attackPool[0];
    v.lastAttackState = chosen;
    return chosen;
  }

  // Movement phase after attacking
  if (
    (v.bossId === 'mysterio' || v.bossId === 'dr-doom' || v.bossId === 'god-emperor-doom') &&
    seed < 0.30 &&
    distToPlayer < 52
  ) {
    return 'arcane-blink';
  }
  if (v.canBallisticLeap && distToPlayer > 16 && seed < 0.48) {
    return 'ballistic-leap';
  }
  if (wantGrounded) {
    return 'ground-stalk';
  }
  return seed < 0.62 ? 'hover-strafe' : 'rooftop-flank';
}

function pushProjectile(combat: CombatSimState, proj: Omit<MagicProjectileSim, 'id'>): void {
  if (combat.projectiles.length >= 48) {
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
 * Left-Click close-range martial arts melee combo (3-hit ground combo + aerial uppercut).
 * Lunges smoothly toward the nearest villain, scales by LV 1..20 meleeDamage, pops Mysterio decoys!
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
    wasDecoy: false,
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
    if (dist > 14.0) continue;

    const hDist = Math.max(0.01, Math.hypot(dx, dz));
    const forwardDot = (dx / hDist) * fwd.x + (dz / hDist) * fwd.z;
    const score = dist - forwardDot * 3.5;
    if (score < bestScore) {
      bestScore = score;
      bestTarget = v;
    }
  }

  if (!bestTarget) return empty;

  const nextStep = !player.grounded ? 4 : (combat.comboCount % 3) + 1;
  combat.comboCount = combat.comboResetTimer > 0 ? combat.comboCount + 1 : 1;
  combat.comboResetTimer = 2.4;

  player.meleeComboStep = nextStep;
  player.meleeAnimTimer = 0.34;
  player.characterYaw = Math.atan2(bestTarget.pos.x - player.pos.x, bestTarget.pos.z - player.pos.z);

  const dx = bestTarget.pos.x - player.pos.x;
  const dy = bestTarget.pos.y - player.pos.y;
  const dz = bestTarget.pos.z - player.pos.z;
  const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
  const clearance = bestTarget.scale > 1.3 ? 3.2 : 2.65;
  if (dist > clearance + 0.45) {
    const step = Math.min(dist - clearance, 5.8);
    player.pos.x += (dx / dist) * step;
    player.pos.z += (dz / dist) * step;
    if (!player.grounded || dy > 1.2) {
      player.pos.y += Math.max(-1.5, Math.min(3.4, (dy / dist) * step));
      player.vel.y = Math.max(player.vel.y, 6.2);
    }
  }

  const isFinisher = nextStep === 3 || nextStep === 4;
  const webbedBonus = bestTarget.webbedTimer > 0 ? 1.25 : 1.0;
  const damage = bestTarget.isDecoy
    ? bestTarget.hp
    : Math.round(meleeDamage * (isFinisher ? 1.38 : 1.0) * webbedBonus);

  bestTarget.hp = Math.max(0, bestTarget.hp - damage);
  bestTarget.hitFlashTimer = 0.24;

  const kbDirX = dx / dist;
  const kbDirZ = dz / dist;
  const kbResist = bestTarget.scale > 1.3 ? 0.45 : 1.0;
  const kbSpeed = (isFinisher ? 16 : 8) * kbResist;
  bestTarget.vel.x = kbDirX * kbSpeed;
  bestTarget.vel.z = kbDirZ * kbSpeed;
  if (nextStep === 4 && !bestTarget.isGrounded) {
    bestTarget.vel.y = 6.5 * kbResist;
  }

  // Mysterio smoke-blink counter on finisher hit if off cooldown
  if (
    !bestTarget.isDecoy &&
    bestTarget.bossId === 'mysterio' &&
    isFinisher &&
    bestTarget.webbedTimer <= 0 &&
    bestTarget.hp > 0
  ) {
    combat.blinkEvents.push({ pos: { ...bestTarget.pos }, color: '#22ff99' });
    bestTarget.aiState = 'arcane-blink';
    bestTarget.aiTimer = 0.22;
    bestTarget.attackFired = false;
  } else if (
    bestTarget.webbedTimer <= 0 &&
    (isFinisher || bestTarget.kind === 'witch')
  ) {
    bestTarget.aiState = 'staggered';
    bestTarget.aiTimer = meleeStaggerSec * Math.max(0.55, bestTarget.webResist);
    bestTarget.attackChargeNorm = 0;
  }

  let defeated = false;
  if (bestTarget.hp <= 0) {
    bestTarget.alive = false;
    defeated = true;
    if (bestTarget.isDecoy) {
      combat.blinkEvents.push({ pos: { ...bestTarget.pos }, color: '#22ff99' });
    } else {
      combat.totalVillainsDefeated += 1;
    }
  }

  player.cameraTrauma = Math.min(1, player.cameraTrauma + (isFinisher ? 0.26 : 0.14));

  return {
    hit: true,
    targetId: bestTarget.id,
    targetName: bestTarget.name,
    damageDealt: damage,
    comboStep: nextStep,
    targetDefeated: defeated,
    wasDecoy: bestTarget.isDecoy,
    hitPos: { x: bestTarget.pos.x, y: bestTarget.pos.y + 1.8 * bestTarget.scale, z: bestTarget.pos.z },
  };
}

/**
 * Right-Click Web-Shooter Stun Blast: launches a glowing white web projectile toward aimed/nearest villain.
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

  let lockTarget: VillainSimState | null = null;
  let bestDot = 0.68;
  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive) continue;
    const dx = v.pos.x - player.pos.x;
    const dy = v.pos.y + 1.8 * v.scale - (player.pos.y + 2.1);
    const dz = v.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1 || dist > 88) continue;
    const dot = (dx * dirX + dy * dirY + dz * dirZ) / dist;
    if (dot > bestDot) {
      bestDot = dot;
      lockTarget = v;
    }
  }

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
    const dy = lockTarget.pos.y + 1.8 * lockTarget.scale - (player.pos.y + 2.1);
    const dz = lockTarget.pos.z - player.pos.z;
    const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
    dirX = dx / dist;
    dirY = dy / dist;
    dirZ = dz / dist;
    player.characterYaw = Math.atan2(dirX, dirZ);
  }

  const speed = 104;
  pushProjectile(combat, {
    kind: 'web-blast',
    ownerId: 'player',
    ownerName: 'Spider-Man',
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
 * Pure combat simulation tick:
 * - Adaptive Ground + Air locomotion (hybrid bosses walk on streets/rooftops when hero is low, ascend when hero swings high)
 * - Grounded juggernauts (Red Skull, World Breaker Hulk ballistic leap-slams, Thanos cosmic slams)
 * - Heavy variable damage across 3+ moves per boss (18..72+ DMG scaled by Tier & Player Level)
 * - Mysterio decoys, Goblin Bat-Glider & pumpkin arcs, Ultron gravity pull, Hela spires, Scarlet Witch homing hexes, God Emperor Doom golden lightning pillars
 */
export function stepCombatSimulation(
  combat: CombatSimState,
  player: PlayerSimState,
  rawDt: number,
  simTime: number,
  abilityStats: AbilityStats,
  autoSpawnEnabled: boolean,
  buildings?: BuildingBox[],
  playerLevel = 1,
): CombatStepEvents {
  const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
  const events: CombatStepEvents = {
    waveSpawned: null,
    bossSpawnedId: null,
    waveCleared: null,
    bossDefeatedId: null,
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

  // Dynamic Free-Roam progressive boss spawning aligned to Player Level!
  if (!combat.active) {
    if (autoSpawnEnabled && player.hp > 0) {
      combat.nextSpawnTimer -= dt;
      if (combat.nextSpawnTimer <= 0) {
        const nextWave = combat.wave + 1;
        const recommended = getRecommendedBossForLevel(playerLevel);
        spawnBossEncounter(
          combat,
          recommended.id,
          playerLevel,
          nextWave,
          player.pos,
          player.yaw,
          buildings,
        );
        events.waveSpawned = nextWave;
        events.bossSpawnedId = recommended.id;
        events.bannerText = `TIER ${recommended.tier} THREAT: ${recommended.name.toUpperCase()} IN DHAKA!`;
      }
    }
  }

  const playerSurfaceY = resolveBossSurfaceY(player.pos.x, player.pos.z, player.pos.y, buildings);
  const playerHeightAboveGround = player.pos.y - playerSurfaceY;
  const heroIsHighInAir = !player.grounded && playerHeightAboveGround > AIR_ENGAGE_ALTITUDE_M;

  let aliveRealVillains = 0;
  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive) continue;
    if (!v.isDecoy) aliveRealVillains++;

    v.hoverPhase += dt * (v.kind === 'doom' ? 2.1 : 2.8);
    if (v.hitFlashTimer > 0) v.hitFlashTimer = Math.max(0, v.hitFlashTimer - dt);
    if (v.decoyCooldown > 0) v.decoyCooldown = Math.max(0, v.decoyCooldown - dt);

    const dx = player.pos.x - v.pos.x;
    const dy = player.pos.y + 1.5 - (v.pos.y + 1.8 * v.scale);
    const dz = player.pos.z - v.pos.z;
    const horizDist = Math.max(0.01, Math.hypot(dx, dz));
    const dist3D = Math.max(0.01, Math.hypot(dx, dy, dz));
    const toPlayerX = dx / horizDist;
    const toPlayerZ = dz / horizDist;

    const surfaceY = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings);

    // Web-Trap Immobilization (respecting boss webResist — e.g. Hulk 0.55x!)
    if (v.webbedTimer > 0) {
      v.webbedTimer = Math.max(0, v.webbedTimer - dt);
      v.attackChargeNorm = 0;
      v.vel.x *= Math.exp(-7 * dt);
      v.vel.z *= Math.exp(-7 * dt);
      v.vel.y = Math.max(-10, v.vel.y - 16 * dt);
      v.pos.x += v.vel.x * dt;
      v.pos.y += v.vel.y * dt;
      v.pos.z += v.vel.z * dt;
      if (v.pos.y <= surfaceY + 0.05) {
        v.pos.y = surfaceY;
        v.vel.y = 0;
        v.isGrounded = true;
      }
      continue;
    }

    // Mysterio periodic decoy split
    if (v.canSpawnDecoys && !v.isDecoy && v.decoyCooldown <= 0 && horizDist < 44) {
      v.decoyCooldown = 11.5;
      spawnMysterioDecoys(combat, v, player.pos, buildings);
    }

    // Face Spider-Man smoothly
    const targetYaw = Math.atan2(dx, dz);
    let diff = targetYaw - v.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    v.yaw += diff * (1 - Math.exp(-8.0 * dt));

    v.aiTimer -= dt;

    // Determine whether this villain should fight grounded or airborne right now!
    const wantGrounded =
      v.locomotion === 'ground'
        ? true
        : v.locomotion === 'air'
          ? false
          : !heroIsHighInAir;

    // Long-distance catchup blink/leap if Spider-Man swung far away (> 95m)
    if (horizDist > 95 && v.aiState !== 'staggered') {
      const fwd = computeForwardDir(player.yaw);
      const angle = v.homeOffsetAngle;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const dirX = fwd.x * cosA - fwd.z * sinA;
      const dirZ = fwd.x * sinA + fwd.z * cosA;
      combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
      v.pos.x = player.pos.x + dirX * 26;
      v.pos.z = player.pos.z + dirZ * 26;
      const nextSurf = resolveBossSurfaceY(v.pos.x, v.pos.z, player.pos.y, buildings);
      v.pos.y = wantGrounded ? nextSurf : Math.max(player.pos.y + 5.5, nextSurf + 8.0);
      v.isGrounded = wantGrounded;
      v.leapAirborne = false;
      combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
      events.blinkCount++;
      v.aiState = wantGrounded ? 'ground-stalk' : 'hover-strafe';
      v.aiTimer = 1.25;
      continue;
    }

    const idealHoverY =
      Math.max(
        player.pos.y + (v.kind === 'doom' ? 4.4 : 6.8),
        surfaceY + (v.kind === 'doom' ? 7.5 : 10.5),
      ) + Math.sin(v.hoverPhase) * 1.2;

    if (v.aiState === 'staggered') {
      v.attackChargeNorm = 0;
      v.vel.x *= Math.exp(-5 * dt);
      v.vel.z *= Math.exp(-5 * dt);
      if (wantGrounded) {
        v.vel.y = Math.max(-18, v.vel.y - 24 * dt);
      } else {
        v.vel.y *= Math.exp(-5 * dt);
      }
      v.pos.x += v.vel.x * dt;
      v.pos.y += v.vel.y * dt;
      v.pos.z += v.vel.z * dt;
      if (v.pos.y <= surfaceY) {
        v.pos.y = surfaceY;
        v.vel.y = 0;
        v.isGrounded = true;
      }
    } else if (v.aiState === 'ballistic-leap') {
      // World Breaker Hulk seismic ballistic leap-slam!
      v.attackChargeNorm = 0.8;
      if (!v.leapAirborne && !v.attackFired) {
        v.leapAirborne = true;
        v.isGrounded = false;
        const flightTime = 1.1;
        v.vel.x = Math.max(-28, Math.min(28, dx / flightTime));
        v.vel.z = Math.max(-28, Math.min(28, dz / flightTime));
        v.vel.y = Math.max(15.5, (player.pos.y - v.pos.y) / flightTime + 0.5 * 30 * flightTime);
        v.aiTimer = 1.45;
      } else {
        v.vel.y -= 30 * dt;
        v.pos.x += v.vel.x * dt;
        v.pos.y += v.vel.y * dt;
        v.pos.z += v.vel.z * dt;
        const landSurf = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings);
        if (v.vel.y <= 0 && v.pos.y <= landSurf + 0.15) {
          v.pos.y = landSurf;
          v.vel.x = 0;
          v.vel.y = 0;
          v.vel.z = 0;
          v.isGrounded = true;
          v.leapAirborne = false;
          v.attackFired = true;
          v.aiTimer = 0.15;
          events.arcaneCastCount++;
          // Seismic shockwave ring on Hulk touchdown!
          pushProjectile(combat, {
            kind: 'shockwave',
            ownerId: v.id,
            ownerName: `${v.name}'s Seismic Leap Slam`,
            pos: { x: v.pos.x, y: landSurf + 0.65, z: v.pos.z },
            vel: { x: 0, y: 0, z: 0 },
            radius: 2.2,
            maxRadius: 21.0,
            damage: v.ultDmg,
            age: 0,
            maxAge: 0.95,
            active: true,
            color: v.energyColor,
          });
        }
      }
    } else if (v.aiState === 'ground-stalk') {
      v.attackChargeNorm = 0;
      const desiredRange = v.locomotion === 'ground' ? 3.8 : 7.5;
      const stepSpeed = v.walkSpeed;
      const moveFactor = horizDist > desiredRange ? 1 : horizDist < 2.6 ? -0.35 : 0.25;
      const tangentX = -toPlayerZ * v.strafeDir * 0.28;
      const tangentZ = toPlayerX * v.strafeDir * 0.28;

      const targetVx = (toPlayerX * moveFactor + tangentX) * stepSpeed;
      const targetVz = (toPlayerZ * moveFactor + tangentZ) * stepSpeed;
      const blend = 1 - Math.exp(-7 * dt);
      v.vel.x += (targetVx - v.vel.x) * blend;
      v.vel.z += (targetVz - v.vel.z) * blend;

      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;

      // Smoothly descend from mid-air onto street/rooftop surface!
      const nextSurf = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings);
      if (v.pos.y > nextSurf + 0.12) {
        v.vel.y = Math.max(-16, (nextSurf - v.pos.y) * 5.2 - 3.5);
        v.pos.y = Math.max(nextSurf, v.pos.y + v.vel.y * dt);
        v.isGrounded = v.pos.y <= nextSurf + 0.25;
      } else {
        v.pos.y = nextSurf;
        v.vel.y = 0;
        v.isGrounded = true;
      }

      const moveSpd = Math.hypot(v.vel.x, v.vel.z);
      if (v.isGrounded && moveSpd > 0.6) {
        v.stridePhase += dt * moveSpd * 1.45;
      }

      // If close enough while stalking, transition swiftly into a heavy ground melee strike!
      if (v.isGrounded && horizDist < 5.2 && Math.abs(player.pos.y - v.pos.y) < 3.6) {
        v.aiState = 'ground-melee';
        v.aiTimer = 0.56;
        v.attackFired = false;
        v.attackChargeNorm = 0.2;
      }
    } else if (v.aiState === 'ground-melee') {
      const totalSwing = 0.56;
      v.attackChargeNorm = Math.min(1, Math.max(0.2, 1 - v.aiTimer / totalSwing));
      // Lunge slightly forward into the heavy strike
      const lungeSpd = v.aiTimer > 0.2 ? v.walkSpeed * 0.9 : 0;
      v.vel.x = toPlayerX * lungeSpd;
      v.vel.z = toPlayerZ * lungeSpd;
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;
      const nextSurf = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings);
      v.pos.y = nextSurf;
      v.vel.y = 0;
      v.isGrounded = true;
      v.stridePhase += dt * 7.5;

      if (!v.attackFired && v.aiTimer <= 0.16) {
        v.attackFired = true;
        events.arcaneCastCount++;
        const meleeReach = 4.6 + v.scale * 1.6;
        if (
          horizDist <= meleeReach &&
          Math.abs(player.pos.y - v.pos.y) <= 4.2 &&
          player.damageInvulnTimer <= 0 &&
          player.hp > 0
        ) {
          const dmg = v.lightDmg;
          player.hp = Math.max(0, player.hp - dmg);
          player.damageInvulnTimer = 0.85;
          player.timeSinceDamage = 0;
          events.playerDamageTaken += dmg;
          events.playerDamageCause = `${v.name}'s Heavy Strike`;
          events.playerKnockbackVel = {
            x: toPlayerX * (13 + v.scale * 3.5),
            y: 7.5 + v.scale * 1.5,
            z: toPlayerZ * (13 + v.scale * 3.5),
          };
        }
      }
    } else if (v.aiState === 'arcane-blink') {
      v.attackChargeNorm = 0.55;
      if (!v.attackFired && v.aiTimer <= 0.18) {
        v.attackFired = true;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
        const blinkAngle = v.strafeDir * 1.35 + v.homeOffsetAngle * 0.5;
        const cosA = Math.cos(blinkAngle);
        const sinA = Math.sin(blinkAngle);
        const rx = toPlayerX * cosA - toPlayerZ * sinA;
        const rz = toPlayerX * sinA + toPlayerZ * cosA;
        const nextDist = v.bossId === 'god-emperor-doom' ? 9.5 : 16;
        v.pos.x = player.pos.x - rx * nextDist;
        v.pos.z = player.pos.z - rz * nextDist;
        const blinkSurf = resolveBossSurfaceY(v.pos.x, v.pos.z, player.pos.y, buildings);
        v.pos.y = wantGrounded ? blinkSurf : Math.max(player.pos.y + 5.0, blinkSurf + 8.5);
        v.isGrounded = wantGrounded;
        v.strafeDir = v.strafeDir === 1 ? -1 : 1;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
        events.blinkCount++;
      }
    } else if (v.aiState === 'hover-strafe' || v.aiState === 'rooftop-flank') {
      v.attackChargeNorm = 0;
      if (wantGrounded) {
        v.aiState = 'ground-stalk';
        v.aiTimer = Math.max(0.6, v.aiTimer);
        continue;
      }
      v.isGrounded = false;
      const tangentX = -toPlayerZ * v.strafeDir;
      const tangentZ = toPlayerX * v.strafeDir;
      const idealRange = v.kind === 'doom' ? 19 : 25;
      const radialErr = horizDist - idealRange;
      const speed = Math.max(10, v.airSpeed);
      const climbBoost = v.aiState === 'rooftop-flank' ? 5.5 : 0;

      const targetVx = tangentX * speed + toPlayerX * Math.max(-12, Math.min(14, radialErr * 0.85));
      const targetVz = tangentZ * speed + toPlayerZ * Math.max(-12, Math.min(14, radialErr * 0.85));
      const targetVy = (idealHoverY + climbBoost - v.pos.y) * 2.5;

      const blend = 1 - Math.exp(-4.5 * dt);
      v.vel.x += (targetVx - v.vel.x) * blend;
      v.vel.y += (targetVy - v.vel.y) * blend;
      v.vel.z += (targetVz - v.vel.z) * blend;

      v.pos.x += v.vel.x * dt;
      v.pos.y = Math.max(surfaceY + 2.2, v.pos.y + v.vel.y * dt);
      v.pos.z += v.vel.z * dt;
    } else {
      // Telegraphed Heavy Ranged / Special Attack Cast States (ground OR airborne!)
      const totalCastTime =
        v.aiState === 'charge-fireball'
          ? 0.64
          : v.aiState === 'charge-spread'
            ? 0.78
            : v.aiState === 'charge-pillar' || v.aiState === 'charge-gravity'
              ? 0.84
              : 0.9;
      v.attackChargeNorm = Math.min(1, Math.max(0.18, 1 - v.aiTimer / totalCastTime));
      v.vel.x *= Math.exp(-6 * dt);
      v.vel.z *= Math.exp(-6 * dt);
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;

      if (wantGrounded) {
        const nextSurf = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings);
        v.pos.y = Math.max(nextSurf, v.pos.y + (nextSurf - v.pos.y) * (1 - Math.exp(-8 * dt)));
        v.isGrounded = v.pos.y <= nextSurf + 0.25;
      } else {
        v.isGrounded = false;
        v.vel.y = (idealHoverY - v.pos.y) * 2.0;
        v.pos.y = Math.max(surfaceY + 2.2, v.pos.y + v.vel.y * dt);
      }

      if (!v.attackFired && v.aiTimer <= 0.16) {
        v.attackFired = true;
        events.arcaneCastCount++;

        const aimX = dx / dist3D;
        const aimY = dy / dist3D;
        const aimZ = dz / dist3D;
        const origin: Vec3 = {
          x: v.pos.x + toPlayerX * (1.25 * v.scale),
          y: v.pos.y + 2.1 * v.scale,
          z: v.pos.z + toPlayerZ * (1.25 * v.scale),
        };

        if (v.aiState === 'charge-fireball') {
          const isGoblinBomb = v.bossId === 'green-goblin';
          const isHomingHex = v.bossId === 'scarlet-witch';
          const isLaser = v.bossId === 'ultron' || v.bossId === 'thanos' || v.bossId === 'red-skull';
          const speed = isLaser ? 44 : isGoblinBomb ? 28 : 37;
          pushProjectile(combat, {
            kind: v.kind === 'witch' ? 'witch-bolt' : 'fireball',
            ownerId: v.id,
            ownerName: v.name,
            pos: { ...origin },
            vel: {
              x: aimX * speed,
              y: aimY * speed + (isGoblinBomb ? 6.5 : 0),
              z: aimZ * speed,
            },
            radius: v.kind === 'doom' ? 1.25 : 0.95,
            maxRadius: v.kind === 'doom' ? 1.25 : 0.95,
            damage: v.heavyDmg,
            age: 0,
            maxAge: 3.4,
            active: true,
            color: v.energyColor,
            homingStrength: isHomingHex ? 4.8 : 0,
            gravity: isGoblinBomb ? 14.5 : 0,
          });
        } else if (v.aiState === 'charge-spread') {
          const angles =
            v.bossId === 'hela'
              ? [-0.34, -0.17, 0, 0.17, 0.34]
              : v.kind === 'doom'
                ? [-0.24, 0, 0.24]
                : [-0.18, 0.18];
          const speed = v.bossId === 'hela' ? 40 : v.kind === 'doom' ? 35 : 30;
          for (let a = 0; a < angles.length; a++) {
            const ang = angles[a];
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            const rx = aimX * ca - aimZ * sa;
            const rz = aimX * sa + aimZ * ca;
            pushProjectile(combat, {
              kind: v.kind === 'witch' ? 'witch-bolt' : 'fireball',
              ownerId: v.id,
              ownerName: v.name,
              pos: { ...origin },
              vel: { x: rx * speed, y: aimY * speed, z: rz * speed },
              radius: 1.0,
              maxRadius: 1.0,
              damage: v.lightDmg,
              age: 0,
              maxAge: 3.1,
              active: true,
              color: v.energyColor,
              homingStrength: v.bossId === 'scarlet-witch' ? 3.2 : 0,
            });
          }
        } else if (v.aiState === 'charge-pillar') {
          // Hela necrotic ground spires or God Emperor Doom golden cosmic lightning pillars!
          const count = v.bossId === 'god-emperor-doom' ? 3 : 2;
          for (let k = 0; k < count; k++) {
            const spread = (k - (count - 1) * 0.5) * 6.5;
            const px = player.pos.x + (-toPlayerZ) * spread + player.vel.x * 0.25;
            const pz = player.pos.z + toPlayerX * spread + player.vel.z * 0.25;
            const py = resolveBossSurfaceY(px, pz, player.pos.y, buildings);
            pushProjectile(combat, {
              kind: 'pillar',
              ownerId: v.id,
              ownerName: `${v.name}'s Energy Pillar`,
              pos: { x: px, y: py, z: pz },
              vel: { x: 0, y: 0, z: 0 },
              radius: 2.35,
              maxRadius: 2.6,
              damage: v.ultDmg,
              age: 0,
              maxAge: 1.15,
              active: true,
              color: v.energyColor,
            });
          }
        } else if (v.aiState === 'charge-gravity') {
          // Ultron crimson magnetic singularity shockwave (pulls player slightly inward!)
          pushProjectile(combat, {
            kind: 'shockwave',
            ownerId: v.id,
            ownerName: `${v.name}'s Gravity Singularity`,
            pos: { x: v.pos.x, y: v.pos.y + 1.4, z: v.pos.z },
            vel: { x: 0, y: 0, z: 0 },
            radius: 2.2,
            maxRadius: 26.0,
            damage: v.ultDmg,
            age: 0,
            maxAge: 1.18,
            active: true,
            color: v.energyColor,
            pullPlayer: true,
          });
        } else if (v.aiState === 'charge-shockwave') {
          pushProjectile(combat, {
            kind: 'shockwave',
            ownerId: v.id,
            ownerName: `${v.name}'s Shockwave`,
            pos: {
              x: v.pos.x,
              y: v.isGrounded ? v.pos.y + 0.9 : Math.max(player.pos.y + 1.0, v.pos.y - 0.5),
              z: v.pos.z,
            },
            vel: { x: 0, y: 0, z: 0 },
            radius: 2.0,
            maxRadius: v.bossId === 'god-emperor-doom' ? 32.0 : 24.5,
            damage: v.ultDmg,
            age: 0,
            maxAge: 1.22,
            active: true,
            color: v.energyColor,
          });
        }
      }
    }

    if (v.aiTimer <= 0) {
      const nextState = chooseNextVillainState(v, horizDist, wantGrounded, simTime);
      v.aiState = nextState;
      v.attackFired = false;
      v.attackChargeNorm = 0;
      if (nextState === 'ground-stalk') {
        v.aiTimer = v.locomotion === 'ground' ? 1.85 : 1.7;
      } else if (nextState === 'ground-melee') {
        v.aiTimer = 0.56;
      } else if (nextState === 'ballistic-leap') {
        v.leapAirborne = false;
        v.aiTimer = 1.45;
      } else if (nextState === 'hover-strafe') {
        v.aiTimer = v.kind === 'doom' ? 1.9 : 2.6;
        if (Math.sin(simTime * 3.1 + v.hoverPhase) > 0.2) {
          v.strafeDir = v.strafeDir === 1 ? -1 : 1;
        }
      } else if (nextState === 'rooftop-flank') {
        v.aiTimer = 1.85;
      } else if (nextState === 'arcane-blink') {
        v.aiTimer = 0.42;
      } else if (nextState === 'charge-fireball') {
        v.aiTimer = 0.64;
      } else if (nextState === 'charge-spread') {
        v.aiTimer = 0.78;
      } else if (nextState === 'charge-pillar' || nextState === 'charge-gravity') {
        v.aiTimer = 0.84;
      } else if (nextState === 'charge-shockwave') {
        v.aiTimer = 0.9;
      }
    }
  }

  // Step active projectiles (Player Web-Blasts + Heavy Variable Villain Projectiles / Pillars / Shockwaves)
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
      const hDist = Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
      const yDiff = Math.abs(player.pos.y + 1.4 - p.pos.y);

      if (
        Math.abs(hDist - p.radius) < 2.0 &&
        yDiff < 2.9 &&
        player.damageInvulnTimer <= 0 &&
        player.hp > 0
      ) {
        player.hp = Math.max(0, player.hp - p.damage);
        player.damageInvulnTimer = 0.92;
        player.timeSinceDamage = 0;
        events.playerDamageTaken += p.damage;
        events.playerDamageCause = p.ownerName;
        const nx = (player.pos.x - p.pos.x) / Math.max(0.1, hDist);
        const nz = (player.pos.z - p.pos.z) / Math.max(0.1, hDist);
        const sign = p.pullPlayer ? -1 : 1;
        events.playerKnockbackVel = { x: nx * 16.5 * sign, y: 8.5, z: nz * 16.5 * sign };
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
      continue;
    }

    if (p.kind === 'pillar') {
      // Telegraphed for first 0.35s, then erupts vertically dealing ultDmg!
      if (p.age >= 0.35 && player.damageInvulnTimer <= 0 && player.hp > 0) {
        const hDist = Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
        const withinHeight = player.pos.y >= p.pos.y - 1.5 && player.pos.y <= p.pos.y + 18.0;
        if (hDist <= p.radius + 0.9 && withinHeight) {
          player.hp = Math.max(0, player.hp - p.damage);
          player.damageInvulnTimer = 0.95;
          player.timeSinceDamage = 0;
          events.playerDamageTaken += p.damage;
          events.playerDamageCause = p.ownerName;
          events.playerKnockbackVel = {
            x: (player.pos.x - p.pos.x) * 4,
            y: 13.0,
            z: (player.pos.z - p.pos.z) * 4,
          };
          p.active = false;
          combat.projectiles.splice(i, 1);
        }
      }
      continue;
    }

    // Optional Scarlet Witch homing curve or Goblin gravity arc
    if (p.homingStrength && p.homingStrength > 0) {
      const tx = player.pos.x - p.pos.x;
      const ty = player.pos.y + 1.7 - p.pos.y;
      const tz = player.pos.z - p.pos.z;
      const d = Math.max(0.1, Math.hypot(tx, ty, tz));
      const spd = Math.max(12, Math.hypot(p.vel.x, p.vel.y, p.vel.z));
      const k = Math.min(1, p.homingStrength * dt);
      p.vel.x += ((tx / d) * spd - p.vel.x) * k;
      p.vel.y += ((ty / d) * spd - p.vel.y) * k;
      p.vel.z += ((tz / d) * spd - p.vel.z) * k;
    }
    if (p.gravity && p.gravity > 0) {
      p.vel.y -= p.gravity * dt;
    }

    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;

    if (p.kind === 'web-blast') {
      let hit = false;
      for (let vIdx = 0; vIdx < combat.villains.length; vIdx++) {
        const v = combat.villains[vIdx];
        if (!v.alive) continue;
        const dist = Math.hypot(
          p.pos.x - v.pos.x,
          p.pos.y - (v.pos.y + 1.8 * v.scale),
          p.pos.z - v.pos.z,
        );
        if (dist <= 2.4 + v.scale * 1.1) {
          const stunDuration = Number((abilityStats.webStunSec * v.webResist).toFixed(2));
          v.webbedTimer = Math.max(v.webbedTimer, stunDuration);
          v.attackChargeNorm = 0;
          v.aiState = 'staggered';
          v.aiTimer = 0.4;
          v.hitFlashTimer = 0.28;
          v.hp = Math.max(0, v.hp - (v.isDecoy ? v.hp : p.damage));
          if (v.hp <= 0) {
            v.alive = false;
            if (!v.isDecoy) {
              combat.totalVillainsDefeated += 1;
              events.villainsDefeatedThisStep++;
            } else {
              combat.blinkEvents.push({ pos: { ...v.pos }, color: '#22ff99' });
            }
          }
          events.webTrapHitCount++;
          events.bannerText = v.isDecoy ? 'ILLUSION DECOY SHATTERED!' : `${v.name} WEBBED!`;
          hit = true;
          break;
        }
      }
      if (hit) {
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
    } else {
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
          events.playerDamageCause = `${p.ownerName}'s Energy Blast`;
          const vLen = Math.max(0.1, Math.hypot(p.vel.x, p.vel.z));
          events.playerKnockbackVel = {
            x: (p.vel.x / vLen) * 13.0,
            y: 6.5,
            z: (p.vel.z / vLen) * 13.0,
          };
        }
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
    }
  }

  // Check encounter victory (only real boss & real minions count — remaining decoys vanish!)
  if (combat.active && aliveRealVillains === 0) {
    const clearedWave = combat.wave;
    const defeatedBossId = combat.activeBossId;
    const defeatedBossName = combat.activeBossName || 'BOSS';
    combat.active = false;
    combat.wavesCleared += 1;
    combat.villains = [];
    combat.projectiles = [];
    combat.nextSpawnTimer = 30;
    events.waveCleared = clearedWave;
    events.bossDefeatedId = defeatedBossId;
    events.coinsRewarded = combat.activeRewardCoins || 180;
    events.xpRewarded = combat.activeRewardXp || 160;
    events.bannerText = `${defeatedBossName} DEFEATED! +${events.coinsRewarded} COINS`;
  }

  return events;
}

/**
 * Pooled Three.js visual renderer for all 10 Supervillain Bosses, Latverian Witches, Mysterio Decoys,
 * multi-color energy projectiles, expanding shockwave rings, vertical lightning/necro pillars,
 * smoke blink puffs, and Spider-Man's white Web-Blasts.
 * Strictly 0 extra WebGL lights and zero per-frame mesh allocations for 60 FPS!
 */
export class CombatVisualSystem {
  public readonly group = new THREE.Group();
  private readonly rigs = new Map<string, VillainRig>();
  private readonly fireballPool: Array<{
    mesh: THREE.Mesh;
    coreMat: THREE.MeshBasicMaterial;
    glowMat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly shockwavePool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly pillarPool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly webBlastPool: THREE.Mesh[] = [];
  private readonly smokePuffs: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    maxAge: number;
  }> = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    // Pooled Multi-Color Boss Energy Projectiles
    const orbGeo = new THREE.SphereGeometry(1.0, 12, 10);
    const orbGlowGeo = new THREE.SphereGeometry(1.55, 10, 8);
    this.geometries.push(orbGeo, orbGlowGeo);

    for (let i = 0; i < 30; i++) {
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0x34ff77,
        transparent: true,
        opacity: 0.94,
      });
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0x059669,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      this.materials.push(coreMat, glowMat);

      const m = new THREE.Mesh(orbGeo, coreMat);
      const glow = new THREE.Mesh(orbGlowGeo, glowMat);
      m.add(glow);
      m.visible = false;
      this.group.add(m);
      this.fireballPool.push({ mesh: m, coreMat, glowMat });
    }

    // Pooled Expanding Multi-Color Shockwave Rings
    const ringGeo = new THREE.TorusGeometry(1.0, 0.16, 8, 36);
    ringGeo.rotateX(Math.PI * 0.5);
    this.geometries.push(ringGeo);

    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(ringGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.shockwavePool.push({ mesh: m, mat });
    }

    // Pooled Vertical Energy Pillars (Hela emerald spikes / God Emperor Doom golden lightning pillars)
    const pillarGeo = new THREE.CylinderGeometry(0.6, 1.0, 18.0, 10, 1, true);
    pillarGeo.translate(0, 9.0, 0);
    this.geometries.push(pillarGeo);

    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(pillarGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.pillarPool.push({ mesh: m, mat });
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

    // Pooled Teleport / Decoy Smoke Puffs
    const smokeGeo = new THREE.DodecahedronGeometry(1.4, 0);
    this.geometries.push(smokeGeo);

    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(smokeGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.smokePuffs.push({ mesh: m, mat, age: 99, maxAge: 0.65 });
    }
  }

  public sync(combat: CombatSimState, simTime: number, dt: number): void {
    // 1. Spawn blink/decoy smoke puffs
    for (let b = 0; b < combat.blinkEvents.length; b++) {
      const evt = combat.blinkEvents[b];
      const puff = this.smokePuffs.find((s) => s.age >= s.maxAge) ?? this.smokePuffs[0];
      puff.age = 0;
      puff.mat.color.set(evt.color);
      puff.mesh.position.set(evt.pos.x, evt.pos.y + 1.8, evt.pos.z);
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
        s.mat.opacity = (1 - t) * 0.58;
        if (t >= 1) s.mesh.visible = false;
      }
    }

    // 2. Sync all active 3D Boss / Witch / Decoy rigs
    const activeIds = new Set<string>();
    for (let i = 0; i < combat.villains.length; i++) {
      const v = combat.villains[i];
      if (!v.alive) continue;
      activeIds.add(v.id);

      let rig = this.rigs.get(v.id);
      if (!rig) {
        rig =
          v.kind === 'witch'
            ? createLatverianWitchRig(v.variant ?? 'emerald')
            : createBossRig(v.bossId);
        this.group.add(rig.root);
        this.rigs.set(v.id, rig);
      }

      rig.root.visible = true;
      rig.root.position.set(v.pos.x, v.pos.y, v.pos.z);
      rig.root.rotation.y = v.yaw;

      const webbed = v.webbedTimer > 0;
      rig.webCocoon.visible = webbed;

      // Toggle Green Goblin's metallic Bat-Wing Glider only when airborne!
      if (rig.gliderGroup) {
        rig.gliderGroup.visible = v.usesGliderWhenAirborne && !v.isGrounded && !webbed;
        if (rig.gliderGroup.visible) {
          rig.gliderGroup.rotation.z = Math.sin(simTime * 3.2 + v.hoverPhase) * 0.14;
        }
      }

      // Rotate God Emperor Doom's golden divine cosmic rune halo!
      if (rig.haloGroup) {
        rig.haloGroup.rotation.z = simTime * 0.85;
      }

      const horizSpeed = Math.hypot(v.vel.x, v.vel.z);
      if (v.isGrounded) {
        // Grounded purposeful foot stride!
        const walkAmp = webbed ? 0 : Math.min(0.55, horizSpeed * 0.07);
        const stride = Math.sin(v.stridePhase);
        rig.bodyGroup.position.y = Math.abs(stride) * walkAmp * 0.12;
        rig.leftLeg.rotation.x = stride * walkAmp;
        rig.rightLeg.rotation.x = -stride * walkAmp;
      } else {
        // Airborne hover bobbing & dynamic flight leg pose
        const hoverBob = webbed ? 0 : Math.sin(simTime * 3.2 + v.hoverPhase) * 0.16;
        rig.bodyGroup.position.y = hoverBob;
        rig.leftLeg.rotation.x = webbed ? 0 : 0.18;
        rig.rightLeg.rotation.x = webbed ? 0 : -0.14;
      }

      rig.capePivot.rotation.x = webbed
        ? 0.04
        : (v.isGrounded ? 0.09 + Math.min(0.24, horizSpeed * 0.028) : 0.22) +
          Math.sin(simTime * 4.5 + v.hoverPhase) * 0.1 +
          v.attackChargeNorm * 0.18;

      if (webbed) {
        rig.leftArm.rotation.set(-0.2, 0, -0.04);
        rig.rightArm.rotation.set(-0.2, 0, 0.04);
        rig.magicFlame.visible = false;
        if (rig.magicFlameRight) rig.magicFlameRight.visible = false;
      } else {
        const castRaise = v.attackChargeNorm;
        const meleeSwing = v.aiState === 'ground-melee' ? Math.sin(castRaise * Math.PI) * 1.45 : 0;
        const walkArmSwing = v.isGrounded ? Math.sin(v.stridePhase) * Math.min(0.35, horizSpeed * 0.05) : 0;

        if (v.kind === 'witch') {
          rig.rightArm.rotation.set(-0.65 - castRaise * 0.9, 0, 0.2);
          rig.leftArm.rotation.set(-0.35 - castRaise * 0.45, 0, -0.22);
        } else if (v.bossId === 'dr-doom' || v.bossId === 'god-emperor-doom' || v.bossId === 'scarlet-witch') {
          rig.leftArm.rotation.set(-0.65 - castRaise * 0.95 - meleeSwing * 0.6, 0, -0.2 - castRaise * 0.12);
          rig.rightArm.rotation.set(
            (v.bossId === 'god-emperor-doom' || v.bossId === 'scarlet-witch' ? -0.58 : -0.2) -
              castRaise * 0.85 -
              meleeSwing,
            0,
            0.22,
          );
        } else {
          rig.rightArm.rotation.set(-0.32 - castRaise * 1.05 - meleeSwing + walkArmSwing, 0, 0.22);
          rig.leftArm.rotation.set(-0.26 - castRaise * 0.65 - walkArmSwing, 0, -0.22);
        }

        const flamePulse = 0.72 + castRaise * 1.15 + Math.sin(simTime * 16 + v.hoverPhase) * 0.16;
        rig.magicFlame.visible = true;
        rig.magicFlame.scale.setScalar(flamePulse);
        rig.magicFlame.rotation.y = simTime * 4.2;
        if (rig.magicFlameRight) {
          rig.magicFlameRight.visible = true;
          rig.magicFlameRight.scale.setScalar(flamePulse);
          rig.magicFlameRight.rotation.y = -simTime * 4.2;
        }
      }

      // Impact hit-flash on player melee hits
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

    // Cleanly dispose defeated villain rigs
    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(rig.root);
        rig.dispose();
        this.rigs.delete(id);
      }
    }

    // 3. Sync pooled multi-color projectiles, shockwaves, pillars & web-blasts
    let fbIdx = 0;
    let swIdx = 0;
    let plIdx = 0;
    let wbIdx = 0;

    for (let i = 0; i < combat.projectiles.length; i++) {
      const p = combat.projectiles[i];
      if (!p.active) continue;

      if (p.kind === 'shockwave') {
        if (swIdx < this.shockwavePool.length) {
          const slot = this.shockwavePool[swIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          slot.mesh.scale.set(p.radius, 1.4, p.radius);
          slot.mat.color.set(p.color);
          slot.mat.opacity = Math.max(0.15, (1 - p.age / p.maxAge) * 0.9);
        }
      } else if (p.kind === 'pillar') {
        if (plIdx < this.pillarPool.length) {
          const slot = this.pillarPool[plIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          const erupting = p.age >= 0.35;
          const rScale = erupting ? p.radius * 0.95 : 0.45 + (p.age / 0.35) * 0.7;
          const hScale = erupting ? 1.0 : 0.14;
          slot.mesh.scale.set(rScale, hScale, rScale);
          slot.mesh.rotation.y = simTime * 6.5 + p.id;
          slot.mat.color.set(p.color);
          slot.mat.opacity = erupting ? Math.max(0.2, (1 - p.age / p.maxAge) * 0.85) : 0.45;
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
          const slot = this.fireballPool[fbIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          slot.coreMat.color.set(p.color);
          slot.glowMat.color.set(p.color);
          const pulse = p.radius * (0.9 + Math.sin(simTime * 22 + p.id) * 0.14);
          slot.mesh.scale.setScalar(pulse);
        }
      }
    }

    for (let i = fbIdx; i < this.fireballPool.length; i++) this.fireballPool[i].mesh.visible = false;
    for (let i = swIdx; i < this.shockwavePool.length; i++) this.shockwavePool[i].mesh.visible = false;
    for (let i = plIdx; i < this.pillarPool.length; i++) this.pillarPool[i].mesh.visible = false;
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
