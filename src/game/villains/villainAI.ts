import {
  COMBO_RESET_WINDOW_SEC,
  evaluateMeleeChargeRelease,
  getComboStepMultiplier,
  shouldTriggerVillainBlock,
} from '../gameplayUpgrades';
import { computeForwardDir } from '../physics';
import type { AbilityStats } from '../progression';
import type { BossId, BuildingBox, PlayerSimState, Vec3 } from '../types';
import type { WitchVariant } from '../villainModels';
import {
  BOSS_ROSTER,
  GAUNTLET_FINAL_STAGE,
  GAUNTLET_SOLO_STAGES,
  MAX_ACTIVE_SUMMONS_FINAL_WAVE,
  MAX_ACTIVE_SUMMONS_PER_BOSS,
  canBossTeleport,
  computeScaledBossStats,
  getBossById,
  getBossForGauntletStage,
} from './villainRegistry';
import {
  pushProjectile,
  resolveBossSurfaceY,
  stepProjectiles,
} from './villainProjectiles';
import type {
  AttackSlot,
  BattleworldPlatform,
  CombatSimState,
  CombatStepEvents,
  MeleeAttackResult,
  VillainAiState,
  VillainKind,
  VillainSimState,
} from './types';

const AIR_ENGAGE_ALTITUDE_M = 10.5;

export function createCombatSimState(initialSpawnDelaySec = 14): CombatSimState {
  return {
    wave: 0,
    gauntletStage: 1,
    gauntletCycle: 1,
    isFinalAllTenWave: false,
    totalBossesInEncounter: 0,
    focusedBossEntityId: null,
    active: false,
    activeBossId: null,
    activeBossTier: 0,
    activeBossDifficulty: 0,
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
    illusionFogTimer: 0,
    battleworldActive: false,
    battleworldCenter: { x: 0, y: 0, z: 0 },
    battleworldPlatforms: [],
    battleworldColliders: [],
    telekinesisActive: false,
    telekinesisTimer: 0,
    telekinesisCooldown: 0,
    telekinesisTargetPos: { x: 0, y: 0, z: 0 },
    telekinesisCasterId: null,
    playerSnareTimer: 0,
    bossStatusAlert: null,
  };
}

/**
 * Creates 5 floating golden-white Battleworld cosmic platforms & monoliths suspended
 * above Begum Rokeya Sarani that Spider-Man can land on and web-swing from!
 */
export function buildBattleworldPlatforms(center: Vec3): {
  platforms: BattleworldPlatform[];
  colliders: BuildingBox[];
} {
  const specs = [
    { dx: -18, dz: -16, dy: 11.5, w: 12, d: 12, mono: true },
    { dx: 18, dz: -18, dy: 15.0, w: 12, d: 12, mono: false },
    { dx: -20, dz: 18, dy: 17.5, w: 11, d: 11, mono: false },
    { dx: 20, dz: 16, dy: 13.0, w: 12, d: 12, mono: true },
    { dx: 0, dz: -28, dy: 21.0, w: 14, d: 14, mono: true },
  ];
  const baseFloor = Math.max(0, center.y);
  const platforms: BattleworldPlatform[] = [];
  const colliders: BuildingBox[] = [];

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const px = center.x + s.dx;
    const pz = center.z + s.dz;
    const py = baseFloor + s.dy;
    const id = `battleworld-plat-${i}`;
    platforms.push({
      id,
      x: px,
      y: py,
      z: pz,
      width: s.w,
      depth: s.d,
      thickness: 1.6,
      baseY: py,
      phase: i * 1.25,
      hasMonolith: s.mono,
    });
    colliders.push({
      id,
      x: px,
      z: pz,
      width: s.w,
      depth: s.d,
      height: py,
      baseY: py - 1.6,
      style: 'commercial',
      paletteIndex: 0,
      hasWaterTank: false,
      hasRoofHouse: false,
      hasShopfront: false,
      shopIndex: 0,
      unlockLevel: 0,
      neighborhood: 'shewrapara',
    });
  }

  return { platforms, colliders };
}

function clearBattleworld(combat: CombatSimState): boolean {
  const wasActive = combat.battleworldActive;
  combat.battleworldActive = false;
  combat.battleworldPlatforms = [];
  combat.battleworldColliders = [];
  return wasActive;
}

function countActiveSummons(combat: CombatSimState): number {
  let n = 0;
  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (v.alive && (v.isDecoy || v.isMinion)) n++;
  }
  return n;
}

function spawnSummonEntity(
  combat: CombatSimState,
  master: VillainSimState,
  kind: VillainKind,
  opts: {
    name: string;
    hp: number;
    color: string;
    energyColor: string;
    pos: Vec3;
    canFly: boolean;
    scale: number;
    walkSpeed: number;
    airSpeed: number;
    lightDmg: number;
    isDecoy?: boolean;
    variant?: WitchVariant;
    lifetime?: number;
    angle?: number;
  },
): VillainSimState | null {
  const summonCap = combat.isFinalAllTenWave
    ? MAX_ACTIVE_SUMMONS_FINAL_WAVE
    : MAX_ACTIVE_SUMMONS_PER_BOSS;
  if (kind !== 'witch' && countActiveSummons(combat) >= summonCap) {
    return null;
  }

  const entity: VillainSimState = {
    id: `${kind}-${master.bossId}-${combat.nextProjectileId++}`,
    kind,
    bossId: master.bossId,
    tier: master.tier,
    difficulty: master.difficulty,
    name: opts.name,
    variant: opts.variant,
    color: opts.color,
    energyColor: opts.energyColor,
    locomotion: opts.canFly ? 'air' : 'ground',
    canFly: opts.canFly,
    canSuperJump: false,
    canTeleport: false,
    scale: opts.scale,
    walkSpeed: opts.walkSpeed,
    airSpeed: opts.airSpeed,
    airAccel: 6.0,
    minHoverAlt: 6.5,
    maxHoverAlt: 16.0,
    preferredRangeM: opts.canFly ? 21 : 4.2,
    defense: 0.04,
    webResist: 1.0,
    primaryDmg: opts.lightDmg,
    secondaryDmg: opts.lightDmg + 4,
    specialDmg: opts.lightDmg + 6,
    ultimateDmg: opts.lightDmg + 8,
    lightDmg: opts.lightDmg,
    heavyDmg: opts.lightDmg + 4,
    ultDmg: opts.lightDmg + 8,
    usesGliderWhenAirborne: false,
    canBallisticLeap: false,
    canSpawnDecoys: false,
    isDecoy: Boolean(opts.isDecoy),
    isMinion: kind !== 'doom',
    isGrounded: !opts.canFly,
    stridePhase: 0,
    leapAirborne: false,
    pos: { ...opts.pos },
    vel: { x: 0, y: 0, z: 0 },
    yaw: master.yaw,
    hp: opts.hp,
    maxHp: opts.hp,
    aiState: opts.canFly ? 'hover-strafe' : 'ground-stalk',
    aiTimer: 1.0 + Math.abs(Math.sin(combat.nextProjectileId)) * 0.6,
    lastAttackState: 'charge-primary',
    attackChargeNorm: 0,
    attackFired: false,
    activeAttackLabel: null,
    webbedTimer: 0,
    hitFlashTimer: 0,
    alive: true,
    strafeDir: combat.nextProjectileId % 2 === 0 ? -1 : 1,
    hoverPhase: combat.nextProjectileId * 1.4,
    homeOffsetAngle: opts.angle ?? 0,
    cooldowns: { primary: 0.8, secondary: 4, special: 99, ultimate: 99 },
    rage: 0,
    enraged: false,
    forceFieldHp: 0,
    forceFieldMaxHp: 0,
    forceFieldTimer: 0,
    counterStanceTimer: 0,
    bodyTransferUsed: true,
    recentPlayerMeleeHits: 0,
    recentPlayerWebHits: 0,
    adaptiveCounterMode: 'none',
    techMagicPhase: 'tech',
    repairInterrupted: false,
    summonLifetime: opts.lifetime ?? 22,
    subStepTimer: 0,
    subStepCount: 0,
    chargeDirX: 0,
    chargeDirZ: 1,
    webBreakTimer: 0,
    ambushTelegraphTimer: 0,
    smokeConcealTimer: 0,
    consecutiveMeleeHits: 0,
    consecutiveHitResetTimer: 0,
    blockCooldownTimer: 0,
    counterTelegraphTimer: 0,
  };

  combat.blinkEvents.push({ pos: { ...opts.pos }, color: opts.energyColor });
  combat.villains.push(entity);
  return entity;
}

function createMainBossEntity(
  combat: CombatSimState,
  bossId: BossId,
  playerLevel: number,
  safeWave: number,
  isFinalWave: boolean,
  spawnPos: Vec3,
  playerPos: Vec3,
  startGrounded: boolean,
  opts?: {
    idSuffix?: string;
    homeOffsetAngle?: number;
    staggerIndex?: number;
  },
): { entity: VillainSimState; coinReward: number; xpReward: number } {
  const def = getBossById(bossId);
  const scaled = computeScaledBossStats(bossId, playerLevel, safeWave, isFinalWave);
  const stagger = opts?.staggerIndex ?? 0;

  const displayName =
    isFinalWave || safeWave === 1
      ? def.name.toUpperCase()
      : `${def.name.toUpperCase()} (W${safeWave})`;

  const entity: VillainSimState = {
    id: `boss-${def.id}-${opts?.idSuffix ?? `w${safeWave}`}`,
    kind: 'doom',
    bossId: def.id,
    tier: def.tier,
    difficulty: def.difficulty,
    name: displayName,
    color: def.accentColor,
    energyColor: def.energyColor,
    locomotion: def.locomotion,
    canFly: def.flight.canFly,
    canSuperJump: def.flight.canSuperJump,
    // STRICT TELEPORT WHITELIST: ONLY Scarlet Witch, Doctor Doom, and God Emperor Doom
    canTeleport: canBossTeleport(def.id),
    scale: def.scale,
    walkSpeed: def.flight.walkSpeed,
    airSpeed: def.flight.airSpeed,
    airAccel: def.flight.airAccel,
    minHoverAlt: def.flight.minHoverAlt,
    maxHoverAlt: def.flight.maxHoverAlt,
    preferredRangeM: def.flight.preferredRangeM,
    defense: scaled.defense,
    webResist: def.webResist,
    primaryDmg: scaled.primaryDmg,
    secondaryDmg: scaled.secondaryDmg,
    specialDmg: scaled.specialDmg,
    ultimateDmg: scaled.ultimateDmg,
    lightDmg: scaled.lightDmg,
    heavyDmg: scaled.heavyDmg,
    ultDmg: scaled.ultDmg,
    usesGliderWhenAirborne: Boolean(def.usesGliderWhenAirborne),
    canBallisticLeap: Boolean(def.canBallisticLeap),
    canSpawnDecoys: Boolean(def.canSpawnDecoys),
    isDecoy: false,
    isMinion: false,
    isGrounded: startGrounded,
    stridePhase: 0,
    leapAirborne: false,
    pos: { ...spawnPos },
    vel: { x: 0, y: 0, z: 0 },
    yaw: Math.atan2(playerPos.x - spawnPos.x, playerPos.z - spawnPos.z),
    hp: scaled.maxHp,
    maxHp: scaled.maxHp,
    aiState: startGrounded ? 'ground-stalk' : 'hover-strafe',
    aiTimer: isFinalWave ? 1.0 + stagger * 0.25 : 1.2,
    lastAttackState: 'charge-ultimate',
    attackChargeNorm: 0,
    attackFired: false,
    activeAttackLabel: null,
    webbedTimer: 0,
    hitFlashTimer: 0,
    alive: true,
    deathRecorded: false,
    strafeDir: stagger % 2 === 0 ? 1 : -1,
    hoverPhase: stagger * 0.7,
    homeOffsetAngle: opts?.homeOffsetAngle ?? 0,
    cooldowns: isFinalWave
      ? {
          primary: 1.0 + stagger * 0.55,
          secondary: 3.5 + stagger * 0.9,
          special: 7.2 + stagger * 1.35,
          ultimate: 12.0 + stagger * 2.0,
        }
      : {
          primary: 0.6,
          secondary: 2.2,
          special: 4.5,
          ultimate: 8.5,
        },
    rage: def.hasRageMeter ? 15 : 0,
    enraged: false,
    forceFieldHp: 0,
    forceFieldMaxHp: def.hasForceField ? Math.round(scaled.maxHp * 0.16) : 0,
    forceFieldTimer: 0,
    counterStanceTimer: 0,
    bodyTransferUsed: false,
    recentPlayerMeleeHits: 0,
    recentPlayerWebHits: 0,
    adaptiveCounterMode: 'none',
    techMagicPhase: 'magic',
    repairInterrupted: false,
    summonLifetime: 99999,
    subStepTimer: 0,
    subStepCount: 0,
    chargeDirX: 0,
    chargeDirZ: 1,
    webBreakTimer: 0,
    ambushTelegraphTimer: 0,
    smokeConcealTimer: 0,
    consecutiveMeleeHits: 0,
    consecutiveHitResetTimer: 0,
    blockCooldownTimer: 0,
    counterTelegraphTimer: 0,
  };

  void combat;
  return { entity, coinReward: scaled.coinReward, xpReward: scaled.xpReward };
}

/**
 * Returns the focused main boss entity for top-center HUD display:
 * - Stages 1-10: the active solo boss
 * - Stage 11 (All-10): prefers the last boss damaged by Spider-Man if alive & close, otherwise the nearest alive boss.
 */
export function getFocusedBossEntity(
  combat: CombatSimState,
  playerPos: Vec3,
): VillainSimState | null {
  let focused: VillainSimState | null = null;
  if (combat.focusedBossEntityId) {
    const candidate = combat.villains.find(
      (v) => v.alive && v.kind === 'doom' && !v.isDecoy && v.id === combat.focusedBossEntityId,
    );
    if (candidate) {
      focused = candidate;
    }
  }
  if (focused && !combat.isFinalAllTenWave) return focused;

  let nearest: VillainSimState | null = null;
  let nearestDist = Infinity;
  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive || v.kind !== 'doom' || v.isDecoy) continue;
    const d = Math.hypot(v.pos.x - playerPos.x, v.pos.y - playerPos.y, v.pos.z - playerPos.z);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = v;
    }
  }

  // Keep player's recently-hit target focused while within 48m; otherwise focus nearest approaching boss
  if (focused && nearest) {
    const focusedDist = Math.hypot(
      focused.pos.x - playerPos.x,
      focused.pos.y - playerPos.y,
      focused.pos.z - playerPos.z,
    );
    if (focusedDist <= 48) return focused;
  }
  return nearest ?? focused;
}

/**
 * Spawns any of the 10 Dhaka Supervillain Bosses in Stages 1–10 with player-level-scaled stats,
 * strict flight/ground/teleport profile, Battleworld environment (for God Emperor Doom),
 * and Wave 2+ Latverian Witches (for Dr. Doom).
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

  clearBattleworld(combat);

  combat.wave = safeWave;
  combat.gauntletStage = def.tier;
  combat.isFinalAllTenWave = false;
  combat.totalBossesInEncounter = 1;
  combat.active = true;
  combat.activeBossId = def.id;
  combat.activeBossTier = def.tier;
  combat.activeBossDifficulty = def.difficulty;
  combat.activeBossName = def.name.toUpperCase();
  combat.activeBossAccent = def.accentColor;
  combat.villains = [];
  combat.projectiles = [];
  combat.blinkEvents = [];
  combat.illusionFogTimer = 0;
  combat.telekinesisActive = false;
  combat.telekinesisTimer = 0;
  combat.telekinesisCooldown = 4.0;
  combat.telekinesisCasterId = null;
  combat.playerSnareTimer = 0;
  combat.bossStatusAlert = null;

  const fwd = computeForwardDir(playerYaw);
  const rightX = -fwd.z;
  const rightZ = fwd.x;
  const spawnDist = !def.flight.canFly ? 21 : 25;
  const baseX = playerPos.x + fwd.x * spawnDist;
  const baseZ = playerPos.z + fwd.z * spawnDist;

  // Activate God Emperor Doom's Battleworld floating platforms & cosmic skybox!
  if (def.hasBattleworld) {
    const center = { x: baseX, y: Math.max(0, playerPos.y), z: baseZ };
    const bw = buildBattleworldPlatforms(center);
    combat.battleworldActive = true;
    combat.battleworldCenter = center;
    combat.battleworldPlatforms = bw.platforms;
    combat.battleworldColliders = bw.colliders;
    combat.bossStatusAlert = 'BATTLEWORLD REALITY SHIFT ACTIVE';
  }

  const surfaceY = resolveBossSurfaceY(
    baseX,
    baseZ,
    playerPos.y,
    buildings,
    combat.battleworldColliders,
  );
  const playerSurfaceY = resolveBossSurfaceY(
    playerPos.x,
    playerPos.z,
    playerPos.y,
    buildings,
    combat.battleworldColliders,
  );
  const playerHighAboveSurface = playerPos.y - playerSurfaceY > AIR_ENGAGE_ALTITUDE_M;
  const startGrounded = !def.flight.canFly || !playerHighAboveSurface;
  const baseY = startGrounded
    ? surfaceY
    : Math.max(playerPos.y + 4.0, surfaceY + def.flight.minHoverAlt);

  const built = createMainBossEntity(
    combat,
    def.id,
    playerLevel,
    safeWave,
    false,
    { x: baseX, y: baseY, z: baseZ },
    playerPos,
    startGrounded,
  );
  combat.activeRewardCoins = built.coinReward;
  combat.activeRewardXp = built.xpReward;
  combat.focusedBossEntityId = built.entity.id;
  combat.villains.push(built.entity);

  // Preserve Doctor Doom's signature Wave 2+ 3 Latverian Witches coven!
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
    const witchHp = Math.round(160 + (safeWave - 2) * 55 + Math.max(0, playerLevel - 1) * 8);
    const witchDmg = Math.round(24 + (safeWave - 2) * 4 + Math.min(28, Math.max(0, playerLevel - 1) * 0.28));

    for (let i = 0; i < witchSpecs.length; i++) {
      const spec = witchSpecs[i];
      const wx = baseX + rightX * spec.offsetRight + fwd.x * spec.offsetBack;
      const wz = baseZ + rightZ * spec.offsetRight + fwd.z * spec.offsetBack;
      const wy = Math.max(8.5, baseY + spec.offsetY);
      spawnSummonEntity(combat, built.entity, 'witch', {
        name: spec.name,
        hp: witchHp,
        color: spec.color,
        energyColor: spec.color,
        pos: { x: wx, y: wy, z: wz },
        canFly: true,
        scale: 1.0,
        walkSpeed: 6.0,
        airSpeed: 15.0,
        lightDmg: witchDmg,
        variant: spec.variant,
        lifetime: 99999,
        angle: spec.angle,
      });
    }
  }
}

/**
 * Stage 11 — FINAL ALL-OUT AMBUSH: Spawns ALL 10 Supervillains simultaneously distributed
 * evenly across a 360° ring (55–95m radius) around Spider-Man with 60% individual HP,
 * staggered cooldowns, and strict summon/projectile throttling for smooth 60 FPS!
 */
export function spawnFinalGauntletWave(
  combat: CombatSimState,
  playerLevel: number,
  wave: number,
  playerPos: Vec3,
  playerYaw: number,
  buildings?: BuildingBox[],
): void {
  const safeWave = Math.max(1, Math.floor(wave));
  clearBattleworld(combat);

  const center = { x: playerPos.x, y: Math.max(0, playerPos.y), z: playerPos.z };
  const bw = buildBattleworldPlatforms(center);

  combat.wave = safeWave;
  combat.gauntletStage = GAUNTLET_FINAL_STAGE;
  combat.isFinalAllTenWave = true;
  combat.totalBossesInEncounter = BOSS_ROSTER.length;
  combat.active = true;
  combat.battleworldActive = true;
  combat.battleworldCenter = center;
  combat.battleworldPlatforms = bw.platforms;
  combat.battleworldColliders = bw.colliders;
  combat.villains = [];
  combat.projectiles = [];
  combat.blinkEvents = [];
  combat.illusionFogTimer = 0;
  combat.telekinesisActive = false;
  combat.telekinesisTimer = 0;
  combat.telekinesisCooldown = 5.5;
  combat.telekinesisCasterId = null;
  combat.playerSnareTimer = 0;

  const safeLv = Math.max(1, Math.floor(playerLevel) || 1);
  const rewardScale = 1 + Math.pow(Math.max(0, safeLv - 1) / 20, 0.8) * 0.35 + (combat.gauntletCycle - 1) * 0.25;
  combat.activeRewardCoins = Math.round(3800 * rewardScale);
  combat.activeRewardXp = Math.round(2800 * rewardScale);

  const playerSurfaceY = resolveBossSurfaceY(
    playerPos.x,
    playerPos.z,
    playerPos.y,
    buildings,
    combat.battleworldColliders,
  );
  const playerHighAboveSurface = playerPos.y - playerSurfaceY > AIR_ENGAGE_ALTITUDE_M;

  for (let i = 0; i < BOSS_ROSTER.length; i++) {
    const def = BOSS_ROSTER[i];
    // Distribute all 10 villains evenly across a 360° ring at 58m / 74m / 90m (strictly 55-95m!)
    const ringAngle = playerYaw + (i / BOSS_ROSTER.length) * Math.PI * 2 + 0.15;
    const radius = 58 + (i % 3) * 16;
    const sx = playerPos.x + Math.sin(ringAngle) * radius;
    const sz = playerPos.z + Math.cos(ringAngle) * radius;
    const surfaceY = resolveBossSurfaceY(
      sx,
      sz,
      playerPos.y,
      buildings,
      combat.battleworldColliders,
    );
    const startGrounded = !def.flight.canFly || (!playerHighAboveSurface && i % 2 === 0);
    const sy = startGrounded
      ? surfaceY
      : Math.max(playerPos.y + 5.0, surfaceY + def.flight.minHoverAlt);

    const built = createMainBossEntity(
      combat,
      def.id,
      safeLv,
      safeWave,
      true,
      { x: sx, y: sy, z: sz },
      playerPos,
      startGrounded,
      {
        idSuffix: `final-c${combat.gauntletCycle}-${i}`,
        homeOffsetAngle: (i / BOSS_ROSTER.length) * Math.PI * 2,
        staggerIndex: i,
      },
    );
    combat.villains.push(built.entity);
  }

  const focused = getFocusedBossEntity(combat, playerPos) ?? combat.villains[0];
  combat.focusedBossEntityId = focused?.id ?? null;
  combat.activeBossId = focused?.bossId ?? 'mysterio';
  combat.activeBossTier = focused?.tier ?? 1;
  combat.activeBossDifficulty = focused?.difficulty ?? 100;
  combat.activeBossName = focused?.name ?? 'ALL 10 VILLAINS';
  combat.activeBossAccent = '#f43f5e';
  combat.bossStatusAlert = `FINAL GAUNTLET: ${BOSS_ROSTER.length} / ${BOSS_ROSTER.length} REMAINING`;
}

/**
 * Spawns the next stage in the Universal Sequential Gauntlet (Stage 1..10 -> Stage 11 All-10 Finale).
 */
export function spawnNextGauntletStage(
  combat: CombatSimState,
  playerLevel: number,
  playerPos: Vec3,
  playerYaw: number,
  buildings?: BuildingBox[],
): { stage: number; isFinalWave: boolean; bossId: BossId; bannerText: string } {
  const stage = Math.max(1, Math.min(GAUNTLET_FINAL_STAGE, Math.floor(combat.gauntletStage) || 1));
  const nextWave = combat.wave + 1;

  if (stage >= GAUNTLET_FINAL_STAGE) {
    spawnFinalGauntletWave(combat, playerLevel, nextWave, playerPos, playerYaw, buildings);
    return {
      stage: GAUNTLET_FINAL_STAGE,
      isFinalWave: true,
      bossId: combat.activeBossId ?? 'god-emperor-doom',
      bannerText: 'FINAL GAUNTLET: ALL 10 VILLAINS IN DHAKA!',
    };
  }

  const def = getBossForGauntletStage(stage) ?? BOSS_ROSTER[0];
  spawnBossEncounter(combat, def.id, playerLevel, nextWave, playerPos, playerYaw, buildings);
  return {
    stage: def.tier,
    isFinalWave: false,
    bossId: def.id,
    bannerText: `STAGE ${def.tier}/${GAUNTLET_SOLO_STAGES}: ${def.name.toUpperCase()} IN DHAKA!`,
  };
}

export function spawnBossWave(
  combat: CombatSimState,
  wave: number,
  playerPos: Vec3,
  playerYaw: number,
  buildings?: BuildingBox[],
): void {
  spawnBossEncounter(combat, 'dr-doom', 17, wave, playerPos, playerYaw, buildings);
}

/**
 * Left-Click close-range martial arts melee combo (3-hit ground combo + aerial uppercut).
 * Interacts cleanly with Mysterio clones, Red Skull Tactical Counterattack, Ultron Adaptive Protocol,
 * Hulk Rage buildup, and Crimson/Arcane/Cosmic Force Fields!
 */
export function performPlayerMeleeAttack(
  combat: CombatSimState,
  player: PlayerSimState,
  aimYaw: number,
  meleeDamage: number,
  meleeStaggerSec: number,
  chargeSec = 0,
): MeleeAttackResult {
  const chargeInfo = evaluateMeleeChargeRelease(chargeSec);
  const empty: MeleeAttackResult = {
    hit: false,
    targetId: null,
    targetName: null,
    damageDealt: 0,
    comboStep: 0,
    targetDefeated: false,
    wasDecoy: false,
    wasCountered: false,
    wasShieldBlocked: false,
    wasGuardBlocked: false,
    wasGuardBroken: false,
    chargeTier: chargeInfo.tier,
    hitPos: null,
  };

  if (!combat.active || player.hp <= 0 || combat.telekinesisActive) return empty;

  const fwd = computeForwardDir(aimYaw);
  let bestTarget: VillainSimState | null = null;
  let bestScore = Infinity;
  const engageRange = chargeInfo.tier === 'super-power-punch' ? 16.5 : 14.5;

  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive) continue;
    const dx = v.pos.x - player.pos.x;
    const dy = v.pos.y - player.pos.y;
    const dz = v.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > engageRange) continue;

    const hDist = Math.max(0.01, Math.hypot(dx, dz));
    const forwardDot = (dx / hDist) * fwd.x + (dz / hDist) * fwd.z;
    const score = dist - forwardDot * 3.5;
    if (score < bestScore) {
      bestScore = score;
      bestTarget = v;
    }
  }

  if (!bestTarget) return empty;
  if (bestTarget.kind === 'doom' && !bestTarget.isDecoy) {
    combat.focusedBossEntityId = bestTarget.id;
  }

  let nextStep: number;
  if (chargeInfo.tier === 'super-power-punch') {
    nextStep = 5;
    combat.comboCount = 1;
    combat.comboResetTimer = COMBO_RESET_WINDOW_SEC;
    player.meleeAnimTimer = 0.52;
  } else if (chargeInfo.tier === 'partial-heavy') {
    nextStep = 4;
    combat.comboCount = 1;
    combat.comboResetTimer = COMBO_RESET_WINDOW_SEC;
    player.meleeAnimTimer = 0.42;
  } else {
    combat.comboCount = combat.comboResetTimer > 0 ? combat.comboCount + 1 : 1;
    combat.comboResetTimer = COMBO_RESET_WINDOW_SEC;
    nextStep = !player.grounded ? 4 : ((combat.comboCount - 1) % 4) + 1;
    player.meleeAnimTimer = nextStep >= 3 ? 0.38 : 0.32;
  }

  player.meleeComboStep = nextStep;
  player.characterYaw = Math.atan2(bestTarget.pos.x - player.pos.x, bestTarget.pos.z - player.pos.z);

  const dx = bestTarget.pos.x - player.pos.x;
  const dy = bestTarget.pos.y - player.pos.y;
  const dz = bestTarget.pos.z - player.pos.z;
  const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
  const clearance = bestTarget.scale > 1.3 ? 3.2 : 2.65;
  if (dist > clearance + 0.45) {
    const step = Math.min(dist - clearance, chargeInfo.tier === 'super-power-punch' ? 8.5 : 5.8);
    player.pos.x += (dx / dist) * step;
    player.pos.z += (dz / dist) * step;
    if (!player.grounded || dy > 1.2) {
      player.pos.y += Math.max(-1.5, Math.min(3.4, (dy / dist) * step));
      player.vel.y = Math.max(player.vel.y, 6.2);
    }
  }

  let guardBroken = false;

  // Red Skull Tactical Counterattack parry check (shattered by 3.0s Guard Breaker!)
  if (
    bestTarget.bossId === 'red-skull' &&
    bestTarget.counterStanceTimer > 0 &&
    bestTarget.webbedTimer <= 0
  ) {
    if (chargeInfo.breaksGuard) {
      bestTarget.counterStanceTimer = 0;
      guardBroken = true;
    } else {
      bestTarget.counterStanceTimer = 0;
      bestTarget.aiState = 'ground-melee';
      bestTarget.aiTimer = 0.28;
      const counterDmg = Math.round(bestTarget.specialDmg * 0.85);
      if (player.damageInvulnTimer <= 0) {
        player.hp = Math.max(0, player.hp - counterDmg);
        player.damageInvulnTimer = 0.75;
        player.timeSinceDamage = 0;
      }
      const nx = -dx / dist;
      const nz = -dz / dist;
      player.vel.x = nx * 17;
      player.vel.y = 8.5;
      player.vel.z = nz * 17;
      player.grounded = false;
      player.cameraTrauma = Math.min(1, player.cameraTrauma + 0.35);
      return {
        hit: true,
        targetId: bestTarget.id,
        targetName: bestTarget.name,
        damageDealt: 0,
        comboStep: nextStep,
        targetDefeated: false,
        wasDecoy: false,
        wasCountered: true,
        wasShieldBlocked: false,
        wasGuardBlocked: true,
        wasGuardBroken: false,
        chargeTier: chargeInfo.tier,
        hitPos: { x: bestTarget.pos.x, y: bestTarget.pos.y + 1.8, z: bestTarget.pos.z },
        bannerOverride: `RED SKULL PARRIED & COUNTERED! (-${counterDmg} HP)`,
      };
    }
  }

  // Track melee frequency for Ultron's Adaptive Protocol
  if (bestTarget.bossId === 'ultron' && bestTarget.kind === 'doom') {
    bestTarget.recentPlayerMeleeHits += 1;
  }

  // Universal Villain Active Block Stance check!
  if (bestTarget.aiState === 'block-stance' && bestTarget.webbedTimer <= 0) {
    if (chargeInfo.breaksGuard) {
      guardBroken = true;
      bestTarget.blockCooldownTimer = 3.6;
    } else {
      const chipDmg = Math.max(1, Math.round(meleeDamage * 0.2));
      bestTarget.hp = Math.max(1, bestTarget.hp - chipDmg);
      bestTarget.hitFlashTimer = 0.14;
      bestTarget.aiState = 'counter-strike';
      bestTarget.aiTimer = 0.45;
      bestTarget.attackFired = false;
      bestTarget.counterTelegraphTimer = 0.28;
      bestTarget.activeAttackLabel = 'COUNTER-STRIKE';
      const nx = -dx / dist;
      const nz = -dz / dist;
      player.vel.x = nx * 10.5;
      player.vel.z = nz * 10.5;
      player.cameraTrauma = Math.min(1, player.cameraTrauma + 0.2);
      return {
        hit: true,
        targetId: bestTarget.id,
        targetName: bestTarget.name,
        damageDealt: chipDmg,
        comboStep: nextStep,
        targetDefeated: false,
        wasDecoy: false,
        wasCountered: false,
        wasShieldBlocked: false,
        wasGuardBlocked: true,
        wasGuardBroken: false,
        chargeTier: chargeInfo.tier,
        hitPos: { x: bestTarget.pos.x, y: bestTarget.pos.y + 1.8 * bestTarget.scale, z: bestTarget.pos.z },
        bannerOverride: `${bestTarget.name} BLOCKED! DODGE COUNTER-STRIKE!`,
      };
    }
  }

  // Anti-Stunlock Dynamic Block Trigger after 3–4 rapid consecutive hits on unwebbed main bosses
  if (
    bestTarget.kind === 'doom' &&
    !bestTarget.isDecoy &&
    bestTarget.webbedTimer <= 0 &&
    !chargeInfo.breaksGuard &&
    bestTarget.aiState !== 'counter-strike'
  ) {
    bestTarget.consecutiveMeleeHits += 1;
    bestTarget.consecutiveHitResetTimer = 2.4;
    if (
      shouldTriggerVillainBlock(
        bestTarget.consecutiveMeleeHits,
        bestTarget.blockCooldownTimer,
        bestTarget.tier,
        false,
        false,
      )
    ) {
      bestTarget.consecutiveMeleeHits = 0;
      bestTarget.blockCooldownTimer = 3.2;
      bestTarget.aiState = 'block-stance';
      bestTarget.aiTimer = 0.4;
      bestTarget.attackFired = false;
      bestTarget.attackChargeNorm = 0.55;
      bestTarget.hitFlashTimer = 0.14;
      const chipDmg = Math.max(1, Math.round(meleeDamage * 0.2));
      bestTarget.hp = Math.max(1, bestTarget.hp - chipDmg);
      const nx = -dx / dist;
      const nz = -dz / dist;
      player.vel.x = nx * 9.5;
      player.vel.z = nz * 9.5;
      player.cameraTrauma = Math.min(1, player.cameraTrauma + 0.18);
      return {
        hit: true,
        targetId: bestTarget.id,
        targetName: bestTarget.name,
        damageDealt: chipDmg,
        comboStep: nextStep,
        targetDefeated: false,
        wasDecoy: false,
        wasCountered: false,
        wasShieldBlocked: false,
        wasGuardBlocked: true,
        wasGuardBroken: false,
        chargeTier: chargeInfo.tier,
        hitPos: { x: bestTarget.pos.x, y: bestTarget.pos.y + 1.8 * bestTarget.scale, z: bestTarget.pos.z },
        bannerOverride: `${bestTarget.name} RAISED GUARD — COUNTER INCOMING!`,
      };
    }
  }

  const isFinisher = nextStep >= 3;
  const webbedBonus = bestTarget.webbedTimer > 0 ? 1.28 : 1.0;
  const strikeMult =
    chargeInfo.tier === 'quick-tap'
      ? getComboStepMultiplier(nextStep)
      : chargeInfo.damageMult;

  const rawDamage = bestTarget.isDecoy
    ? bestTarget.hp
    : Math.round(meleeDamage * strikeMult * webbedBonus);

  // Force Field absorption (Scarlet Witch / Doctor Doom / God Emperor Doom) — Guard Breaker shatters instantly!
  if (bestTarget.forceFieldHp > 0 && bestTarget.forceFieldTimer > 0) {
    if (chargeInfo.breaksGuard) {
      bestTarget.forceFieldHp = 0;
      bestTarget.forceFieldTimer = 0;
      guardBroken = true;
    } else {
      const shieldDmg = Math.max(10, Math.round(rawDamage * 0.85));
      bestTarget.forceFieldHp = Math.max(0, bestTarget.forceFieldHp - shieldDmg);
      bestTarget.hitFlashTimer = 0.2;
      const broken = bestTarget.forceFieldHp <= 0;
      if (broken) {
        bestTarget.forceFieldTimer = 0;
        bestTarget.aiState = 'staggered';
        bestTarget.aiTimer = 0.85;
      }
      return {
        hit: true,
        targetId: bestTarget.id,
        targetName: bestTarget.name,
        damageDealt: Math.round(rawDamage * 0.25),
        comboStep: nextStep,
        targetDefeated: false,
        wasDecoy: false,
        wasCountered: false,
        wasShieldBlocked: true,
        wasGuardBlocked: false,
        wasGuardBroken: broken,
        chargeTier: chargeInfo.tier,
        hitPos: { x: bestTarget.pos.x, y: bestTarget.pos.y + 1.8 * bestTarget.scale, z: bestTarget.pos.z },
        bannerOverride: broken
          ? `${bestTarget.name}'S FORCE FIELD SHATTERED!`
          : `${bestTarget.name}'S FORCE FIELD BLOCKED HIT!`,
      };
    }
  }

  // Apply gentle defense reduction on bosses above LV 1 base (Guard Breaker pierces defense!)
  const defenseMult =
    bestTarget.isDecoy || bestTarget.webbedTimer > 0 || chargeInfo.breaksGuard
      ? 1.0
      : bestTarget.kind === 'doom' && meleeDamage > 14
        ? 1 - bestTarget.defense * 0.45
        : 1.0;
  const damage = bestTarget.isDecoy ? bestTarget.hp : Math.max(1, Math.round(rawDamage * defenseMult));

  bestTarget.hp = Math.max(0, bestTarget.hp - damage);
  bestTarget.hitFlashTimer = chargeInfo.breaksGuard ? 0.36 : 0.24;

  // World Breaker Hulk Rage increases when taking melee hits!
  if (bestTarget.bossId === 'world-breaker-hulk' && bestTarget.kind === 'doom') {
    bestTarget.rage = Math.min(100, bestTarget.rage + (isFinisher ? 11 : 7));
    bestTarget.enraged = bestTarget.rage >= 75;
  }

  // Interrupt Scarlet Witch Telekinesis if hit!
  if (combat.telekinesisActive && combat.telekinesisCasterId === bestTarget.id) {
    combat.telekinesisActive = false;
    combat.telekinesisTimer = 0;
    combat.telekinesisCasterId = null;
  }

  const kbDirX = dx / dist;
  const kbDirZ = dz / dist;
  const kbResist = bestTarget.scale > 1.3 ? 0.42 : 1.0;
  const kbSpeed =
    (chargeInfo.tier === 'super-power-punch'
      ? 26
      : chargeInfo.tier === 'partial-heavy'
        ? 18
        : isFinisher
          ? 14
          : 7) * kbResist;
  bestTarget.vel.x = kbDirX * kbSpeed;
  bestTarget.vel.z = kbDirZ * kbSpeed;
  if (chargeInfo.tier === 'super-power-punch') {
    bestTarget.vel.y = 8.5 * kbResist;
  } else if (nextStep === 4 && !bestTarget.isGrounded) {
    bestTarget.vel.y = 6.5 * kbResist;
  }

  // Anti-Stunlock Rule: Normal basic combo hits NEVER permanently stunlock main bosses!
  // Only minions/witches OR a full 3.0s Guard Breaker Super Power Punch stagger bosses.
  if (
    bestTarget.webbedTimer <= 0 &&
    (chargeInfo.breaksGuard || bestTarget.kind !== 'doom')
  ) {
    bestTarget.aiState = 'staggered';
    bestTarget.aiTimer = chargeInfo.breaksGuard
      ? 0.9
      : meleeStaggerSec * Math.max(0.5, bestTarget.webResist);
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

  player.cameraTrauma = Math.min(
    1,
    player.cameraTrauma + (chargeInfo.breaksGuard ? 0.45 : isFinisher ? 0.24 : 0.12),
  );

  const bannerOverride = bestTarget.isDecoy
    ? 'ILLUSION CLONE SHATTERED INTO GREEN SMOKE!'
    : guardBroken
      ? `GUARD BREAKER! ${bestTarget.name}'S DEFENSE SHATTERED! (-${damage})`
      : chargeInfo.tier === 'super-power-punch'
        ? `SUPER POWER PUNCH! (-${damage} DMG)`
        : undefined;

  return {
    hit: true,
    targetId: bestTarget.id,
    targetName: bestTarget.name,
    damageDealt: damage,
    comboStep: nextStep,
    targetDefeated: defeated,
    wasDecoy: bestTarget.isDecoy,
    wasCountered: false,
    wasShieldBlocked: false,
    wasGuardBlocked: false,
    wasGuardBroken: guardBroken,
    chargeTier: chargeInfo.tier,
    hitPos: { x: bestTarget.pos.x, y: bestTarget.pos.y + 1.8 * bestTarget.scale, z: bestTarget.pos.z },
    bannerOverride,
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
  if (combat.webBlastCooldown > 0 || player.hp <= 0 || combat.telekinesisActive) return false;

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
    let minDist = 42;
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

  const speed = 106;
  pushProjectile(combat, {
    kind: 'web-blast',
    visualStyle: 'web-blast',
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

function dealDirectBossHit(
  player: PlayerSimState,
  events: CombatStepEvents,
  damage: number,
  cause: string,
  kbX: number,
  kbY: number,
  kbZ: number,
): boolean {
  if (player.damageInvulnTimer > 0 || player.hp <= 0) return false;
  player.hp = Math.max(0, player.hp - damage);
  player.damageInvulnTimer = 0.85;
  player.timeSinceDamage = 0;
  events.playerDamageTaken += damage;
  events.playerDamageCause = cause;
  events.playerKnockbackVel = { x: kbX, y: kbY, z: kbZ };
  return true;
}

/**
 * Selects the next unique attack or movement state per boss using real per-slot cooldowns!
 */
function pickBossNextAction(
  v: VillainSimState,
  combat: CombatSimState,
  distToPlayer: number,
  wantGrounded: boolean,
  simTime: number,
): { state: VillainAiState; duration: number; label: string | null } {
  const def = getBossById(v.bossId);
  const seed = Math.abs(Math.sin(simTime * 11.7 + v.hoverPhase * 4.3 + v.hp * 0.13));

  const isMovement =
    v.aiState === 'ground-stalk' ||
    v.aiState === 'hover-strafe' ||
    v.aiState === 'rooftop-flank' ||
    v.aiState === 'arcane-blink' ||
    v.aiState === 'tactical-dodge';

  // Minions / Decoys / Witches have focused support kits
  if (v.kind === 'witch' || v.kind === 'drone' || v.kind === 'doombot' || v.isDecoy) {
    if (isMovement) {
      return { state: 'charge-primary', duration: 0.58, label: null };
    }
    return {
      state: wantGrounded && !v.canFly ? 'ground-stalk' : 'hover-strafe',
      duration: 1.9,
      label: null,
    };
  }
  if (v.kind === 'undead') {
    if (distToPlayer < 4.5) {
      return { state: 'ground-melee', duration: 0.52, label: null };
    }
    return { state: 'ground-stalk', duration: 1.4, label: null };
  }

  // Main 10-Boss Dedicated Attack Selection (4 Real Moves per Boss!)
  // During Stage 11 (All-10 Simultaneous Wave), throttle cooldowns and cap simultaneous heavy windups
  // to at most 2 bosses at once so combat stays intense, readable, fair, and 60 FPS!
  const cdMult = combat.isFinalAllTenWave ? 1.65 : 1.0;
  let activeHeavyCasters = 0;
  if (combat.isFinalAllTenWave) {
    for (let i = 0; i < combat.villains.length; i++) {
      const other = combat.villains[i];
      if (!other.alive || other.kind !== 'doom' || other.id === v.id) continue;
      if (
        other.aiState === 'charge-special' ||
        other.aiState === 'charge-ultimate' ||
        other.aiState === 'aerial-bombardment' ||
        other.aiState === 'bull-rush' ||
        other.aiState === 'telekinetic-lift'
      ) {
        activeHeavyCasters++;
      }
    }
  }
  const allowHeavyNow = !combat.isFinalAllTenWave || activeHeavyCasters < 2;

  if (isMovement) {
    // Priority 1: Ultimate when off cooldown (especially dramatic for Hulk at high Rage, Hela <40% HP, God Emperor Doom!)
    const rageReady = v.bossId !== 'world-breaker-hulk' || v.rage >= 60;
    if (allowHeavyNow && v.cooldowns.ultimate <= 0 && rageReady && seed < 0.65) {
      v.cooldowns.ultimate = def.moves[3].cooldownSec * cdMult;
      if (v.bossId === 'green-goblin' && !wantGrounded) {
        return { state: 'aerial-bombardment', duration: 1.95, label: def.moves[3].name };
      }
      if (v.bossId === 'thanos') {
        return { state: 'bull-rush', duration: 1.35, label: def.moves[3].name };
      }
      return { state: 'charge-ultimate', duration: def.moves[3].windupSec, label: def.moves[3].name };
    }

    // Priority 2: Special when off cooldown
    if (allowHeavyNow && v.cooldowns.special <= 0 && seed < 0.8) {
      v.cooldowns.special = def.moves[2].cooldownSec * cdMult;
      if (v.bossId === 'red-skull' && distToPlayer < 14) {
        return { state: 'counter-stance', duration: 1.65, label: def.moves[2].name };
      }
      if (v.bossId === 'ultron' && v.hp < v.maxHp * 0.85) {
        return { state: 'self-repair', duration: 2.3, label: def.moves[2].name };
      }
      if ((v.bossId === 'world-breaker-hulk' || v.bossId === 'thanos') && distToPlayer < 11.5) {
        return { state: 'grab-throw', duration: 0.85, label: def.moves[2].name };
      }
      return { state: 'charge-special', duration: def.moves[2].windupSec, label: def.moves[2].name };
    }

    // Priority 3: Secondary when off cooldown
    if (v.cooldowns.secondary <= 0) {
      v.cooldowns.secondary = def.moves[1].cooldownSec * cdMult;
      if (v.bossId === 'world-breaker-hulk' && distToPlayer > 10.5) {
        return { state: 'ballistic-leap', duration: 1.45, label: def.moves[1].name };
      }
      if (v.bossId === 'green-goblin' && !v.isGrounded) {
        return { state: 'glider-swoop', duration: 1.05, label: def.moves[1].name };
      }
      if (
        allowHeavyNow &&
        v.bossId === 'scarlet-witch' &&
        combat.telekinesisCooldown <= 0 &&
        distToPlayer < 36
      ) {
        return { state: 'telekinetic-lift', duration: 2.15, label: def.moves[1].name };
      }
      if (v.bossId === 'god-emperor-doom' && canBossTeleport(v.bossId) && distToPlayer < 55) {
        return { state: 'arcane-blink', duration: 0.78, label: def.moves[1].name };
      }
      if (
        (v.bossId === 'ultron' || v.bossId === 'hela' || v.bossId === 'dr-doom') &&
        wantGrounded &&
        distToPlayer < 10.5
      ) {
        return { state: 'ground-melee', duration: 0.56, label: def.moves[1].name };
      }
      return { state: 'charge-secondary', duration: def.moves[1].windupSec, label: def.moves[1].name };
    }

    // Priority 4: Primary attack (always crisp & responsive!)
    v.cooldowns.primary = def.moves[0].cooldownSec * (v.enraged ? 0.72 : 1.0) * cdMult;
    if (
      (v.bossId === 'world-breaker-hulk' || v.bossId === 'thanos') &&
      distToPlayer < 10.0
    ) {
      return { state: 'ground-melee', duration: 0.58, label: def.moves[0].name };
    }
    return { state: 'charge-primary', duration: def.moves[0].windupSec, label: def.moves[0].name };
  }

  // Post-attack movement / repositioning phase
  // STRICT TELEPORT WHITELIST: ONLY Scarlet Witch, Doctor Doom, and God Emperor Doom may blink!
  if (canBossTeleport(v.bossId) && v.canTeleport && seed < 0.28 && distToPlayer < 54) {
    return { state: 'arcane-blink', duration: 0.45, label: null };
  }
  if (v.bossId === 'red-skull' && distToPlayer < 11 && seed < 0.55) {
    return { state: 'tactical-dodge', duration: 0.55, label: null };
  }
  if (v.canSuperJump && distToPlayer > 17 && seed < 0.58) {
    return { state: 'ballistic-leap', duration: 1.45, label: 'Super Jump Slam' };
  }
  if (wantGrounded) {
    return { state: 'ground-stalk', duration: (v.canFly ? 1.5 : 1.7) * (combat.isFinalAllTenWave ? 1.25 : 1.0), label: null };
  }
  return {
    state: seed < 0.62 ? 'hover-strafe' : 'rooftop-flank',
    duration: 1.75 * (combat.isFinalAllTenWave ? 1.25 : 1.0),
    label: null,
  };
}

/**
 * Executes the fired payload of a boss's Primary, Secondary, Special, or Ultimate move!
 */
function executeBossMovePayload(
  v: VillainSimState,
  slot: AttackSlot,
  combat: CombatSimState,
  player: PlayerSimState,
  events: CombatStepEvents,
  buildings?: BuildingBox[],
): void {
  const dx = player.pos.x - v.pos.x;
  const dy = player.pos.y + 1.5 - (v.pos.y + 2.0 * v.scale);
  const dz = player.pos.z - v.pos.z;
  const hDist = Math.max(0.01, Math.hypot(dx, dz));
  const dist3D = Math.max(0.01, Math.hypot(dx, dy, dz));
  const toX = dx / hDist;
  const toZ = dz / hDist;
  const aimX = dx / dist3D;
  const aimY = dy / dist3D;
  const aimZ = dz / dist3D;

  const origin: Vec3 = {
    x: v.pos.x + toX * (1.25 * v.scale),
    y: v.pos.y + 2.05 * v.scale,
    z: v.pos.z + toZ * (1.25 * v.scale),
  };

  events.arcaneCastCount++;

  // Minions / Decoys / Witches simple ranged shot
  if (v.kind !== 'doom') {
    const speed = v.kind === 'drone' ? 42 : 34;
    pushProjectile(combat, {
      kind: v.kind === 'witch' ? 'witch-bolt' : 'fireball',
      visualStyle: v.kind === 'drone' || v.kind === 'doombot' ? 'beam' : 'orb',
      ownerId: v.id,
      ownerName: v.name,
      pos: { ...origin },
      vel: { x: aimX * speed, y: aimY * speed, z: aimZ * speed },
      radius: 0.9,
      maxRadius: 0.9,
      damage: v.primaryDmg,
      age: 0,
      maxAge: 2.9,
      active: true,
      color: v.energyColor,
    });
    return;
  }

  // ==================== 1. MYSTERIO ====================
  if (v.bossId === 'mysterio') {
    if (slot === 'primary') {
      pushProjectile(combat, {
        kind: 'fireball',
        visualStyle: 'orb',
        ownerId: v.id,
        ownerName: v.name,
        pos: { ...origin },
        vel: { x: aimX * 38, y: aimY * 38, z: aimZ * 38 },
        radius: 1.15,
        maxRadius: 1.15,
        damage: v.primaryDmg,
        age: 0,
        maxAge: 3.2,
        active: true,
        color: '#22ff99',
      });
    } else if (slot === 'secondary') {
      // Illusion Clone Generation (2–3 moving holographic clones)
      const count = 2;
      for (let i = 0; i < count; i++) {
        const ang = v.yaw + (i === 0 ? 1.15 : -1.15);
        const cx = v.pos.x + Math.sin(ang) * 9.5;
        const cz = v.pos.z + Math.cos(ang) * 9.5;
        const cy = v.isGrounded
          ? resolveBossSurfaceY(cx, cz, v.pos.y, buildings, combat.battleworldColliders)
          : v.pos.y;
        spawnSummonEntity(combat, v, 'decoy', {
          name: 'MYSTERIO',
          hp: 1,
          color: '#10b981',
          energyColor: '#22ff99',
          pos: { x: cx, y: cy, z: cz },
          canFly: !v.isGrounded,
          scale: v.scale,
          walkSpeed: v.walkSpeed,
          airSpeed: v.airSpeed,
          lightDmg: Math.round(v.primaryDmg * 0.7),
          isDecoy: true,
          lifetime: 14,
          angle: i === 0 ? -0.9 : 0.9,
        });
      }
      combat.bossStatusAlert = 'ILLUSION CLONES ACTIVE — FIND THE REAL MYSTERIO!';
      events.bannerText = 'MYSTERIO SPLIT INTO HOLOGRAPHIC CLONES!';
    } else if (slot === 'special') {
      // Green Smoke Screen concealing Mysterio while he repositions!
      pushProjectile(combat, {
        kind: 'smoke',
        visualStyle: 'smoke',
        ownerId: v.id,
        ownerName: v.name,
        pos: { x: v.pos.x, y: v.pos.y, z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.5,
        maxRadius: 11.5,
        damage: 0,
        age: 0,
        maxAge: 4.5,
        active: true,
        color: '#10b981',
      });
      v.smokeConcealTimer = 3.2;
      v.vel.x = -toZ * v.strafeDir * 18 - toX * 10;
      v.vel.z = toX * v.strafeDir * 18 - toZ * 10;
      combat.bossStatusAlert = 'MYSTERIO SMOKE SCREEN CONCEALMENT!';
    } else {
      // Ultimate: Massive Illusion Environment & Physical Attack Drone Crossfire!
      combat.illusionFogTimer = 7.5;
      for (let i = 0; i < 2; i++) {
        const ang = (i === 0 ? 1.2 : -1.2) + v.yaw;
        const dxPos = player.pos.x + Math.sin(ang) * 18;
        const dzPos = player.pos.z + Math.cos(ang) * 18;
        const dyPos = Math.max(player.pos.y + 8.5, 11);
        spawnSummonEntity(combat, v, 'drone', {
          name: 'ILLUSION DRONE',
          hp: 55,
          color: '#10b981',
          energyColor: '#22ff99',
          pos: { x: dxPos, y: dyPos, z: dzPos },
          canFly: true,
          scale: 0.9,
          walkSpeed: 0,
          airSpeed: 15,
          lightDmg: v.secondaryDmg,
          lifetime: 18,
          angle: i === 0 ? -1.1 : 1.1,
        });
      }
      combat.bossStatusAlert = 'ILLUSION ARENA & DRONE CROSSFIRE!';
      events.bannerText = 'MYSTERIO DEPLOYED ATTACK DRONES!';
    }
    return;
  }

  // ==================== 2. GREEN GOBLIN ====================
  if (v.bossId === 'green-goblin') {
    if (slot === 'primary') {
      // Arcing Pumpkin Bomb
      pushProjectile(combat, {
        kind: 'fireball',
        visualStyle: 'bomb',
        ownerId: v.id,
        ownerName: v.name,
        pos: { ...origin },
        vel: { x: aimX * 28, y: aimY * 22 + 8.5, z: aimZ * 28 },
        radius: 1.05,
        maxRadius: 1.05,
        blastRadius: 6.8,
        damage: v.primaryDmg,
        age: 0,
        maxAge: 3.2,
        active: true,
        color: '#ff7b00',
        gravity: 16.5,
        knockbackForce: 17,
      });
    } else if (slot === 'secondary') {
      // Close punch or swoop bomb
      if (hDist <= 6.2) {
        dealDirectBossHit(player, events, v.secondaryDmg, "Green Goblin's Gauntlet Strike", toX * 15, 8.0, toZ * 15);
      } else {
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'bomb',
          ownerId: v.id,
          ownerName: v.name,
          pos: { ...origin },
          vel: { x: aimX * 32, y: aimY * 20 + 7.0, z: aimZ * 32 },
          radius: 1.1,
          maxRadius: 1.1,
          blastRadius: 7.0,
          damage: v.secondaryDmg,
          age: 0,
          maxAge: 2.8,
          active: true,
          color: '#ff6a00',
          gravity: 16.0,
        });
      }
    } else {
      // Cluster Bomb Barrage (3 staggered pumpkin bombs with varied fuse arcs)
      const spreads = [-0.24, 0, 0.24];
      for (let i = 0; i < spreads.length; i++) {
        const ca = Math.cos(spreads[i]);
        const sa = Math.sin(spreads[i]);
        const rx = aimX * ca - aimZ * sa;
        const rz = aimX * sa + aimZ * ca;
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'bomb',
          ownerId: v.id,
          ownerName: 'Green Goblin Cluster Bomb',
          pos: { ...origin },
          vel: { x: rx * (26 + i * 3), y: 9.0 + i * 2.2, z: rz * (26 + i * 3) },
          radius: 1.0,
          maxRadius: 1.0,
          blastRadius: 6.5,
          damage: slot === 'ultimate' ? v.ultimateDmg : v.specialDmg,
          age: 0,
          maxAge: 2.4 + i * 0.45,
          active: true,
          color: '#ff7b00',
          gravity: 16.5,
        });
      }
      events.bannerText = 'GREEN GOBLIN CLUSTER BOMB BARRAGE!';
    }
    return;
  }

  // ==================== 3. RED SKULL ====================
  if (v.bossId === 'red-skull') {
    if (slot === 'primary') {
      // Predictive Tactical Gunfire leading Spider-Man's velocity!
      const leadT = Math.min(0.65, hDist / 52);
      const predX = player.pos.x + player.vel.x * leadT - origin.x;
      const predY = player.pos.y + 1.5 + player.vel.y * leadT * 0.4 - origin.y;
      const predZ = player.pos.z + player.vel.z * leadT - origin.z;
      const pDist = Math.max(0.1, Math.hypot(predX, predY, predZ));
      for (let b = -1; b <= 1; b++) {
        const ang = b * 0.06;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rx = (predX / pDist) * ca - (predZ / pDist) * sa;
        const rz = (predX / pDist) * sa + (predZ / pDist) * ca;
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'beam',
          ownerId: v.id,
          ownerName: 'Red Skull Tactical Burst',
          pos: { ...origin },
          vel: { x: rx * 52, y: (predY / pDist) * 52, z: rz * 52 },
          radius: 0.72,
          maxRadius: 0.72,
          damage: v.primaryDmg,
          age: 0,
          maxAge: 2.2,
          active: true,
          color: '#ff5722',
        });
      }
    } else if (slot === 'secondary') {
      // Bouncing Hydra Tactical Grenade!
      pushProjectile(combat, {
        kind: 'fireball',
        visualStyle: 'grenade',
        ownerId: v.id,
        ownerName: 'Hydra Grenade',
        pos: { ...origin },
        vel: { x: toX * 24, y: 10.5, z: toZ * 24 },
        radius: 0.92,
        maxRadius: 0.92,
        blastRadius: 7.2,
        damage: v.secondaryDmg,
        age: 0,
        maxAge: 2.6,
        active: true,
        color: '#f97316',
        gravity: 19.0,
        bouncesLeft: 2,
      });
    } else {
      // Ultimate: Hydra Overcharged Plasma Rifle Sweep (5-beam fan)
      const angles = [-0.32, -0.16, 0, 0.16, 0.32];
      for (let i = 0; i < angles.length; i++) {
        const ca = Math.cos(angles[i]);
        const sa = Math.sin(angles[i]);
        const rx = aimX * ca - aimZ * sa;
        const rz = aimX * sa + aimZ * ca;
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'beam',
          ownerId: v.id,
          ownerName: 'Hydra Weapon Assault',
          pos: { ...origin },
          vel: { x: rx * 48, y: aimY * 44, z: rz * 48 },
          radius: 1.0,
          maxRadius: 1.0,
          damage: v.ultimateDmg,
          age: 0,
          maxAge: 2.5,
          active: true,
          color: '#ff3d00',
        });
      }
      events.bannerText = 'RED SKULL — HYDRA PLASMA ASSAULT!';
    }
    return;
  }

  // ==================== 4. ULTRON ====================
  if (v.bossId === 'ultron') {
    if (slot === 'primary') {
      // Sweeping Crimson Repulsor Beams
      for (const ang of [-0.14, 0, 0.14]) {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rx = aimX * ca - aimZ * sa;
        const rz = aimX * sa + aimZ * ca;
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'beam',
          ownerId: v.id,
          ownerName: 'Ultron Repulsor Beam',
          pos: { ...origin },
          vel: { x: rx * 48, y: aimY * 48, z: rz * 48 },
          radius: 0.95,
          maxRadius: 0.95,
          damage: v.primaryDmg,
          age: 0,
          maxAge: 2.4,
          active: true,
          color: '#ff2442',
        });
      }
    } else if (slot === 'secondary') {
      if (hDist <= 6.8) {
        dealDirectBossHit(player, events, v.secondaryDmg, "Ultron's Mechanical Punch", toX * 18, 9.5, toZ * 18);
      } else {
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'beam',
          ownerId: v.id,
          ownerName: 'Ultron Chest Reactor Beam',
          pos: { ...origin },
          vel: { x: aimX * 54, y: aimY * 54, z: aimZ * 54 },
          radius: 1.35,
          maxRadius: 1.35,
          damage: v.secondaryDmg,
          age: 0,
          maxAge: 2.5,
          active: true,
          color: '#ff2442',
        });
      }
    } else if (slot === 'special') {
      // Spawn 2 Ultron Sentry Drones (real physical enemies with HP bars & red lasers!)
      for (let i = 0; i < 2; i++) {
        const ang = v.yaw + (i === 0 ? 1.25 : -1.25);
        spawnSummonEntity(combat, v, 'drone', {
          name: 'ULTRON SENTRY',
          hp: 90,
          color: '#ef4444',
          energyColor: '#ff2442',
          pos: { x: v.pos.x + Math.sin(ang) * 11, y: Math.max(v.pos.y + 4, 8), z: v.pos.z + Math.cos(ang) * 11 },
          canFly: true,
          scale: 0.95,
          walkSpeed: 0,
          airSpeed: 15.5,
          lightDmg: Math.round(v.primaryDmg * 0.78),
          lifetime: 26,
          angle: i === 0 ? -1.0 : 1.0,
        });
      }
      events.bannerText = 'ULTRON DEPLOYED SENTRY DRONES!';
    } else {
      // Adaptive Protocol Counter Wave (reacts to Spider-Man's dominant tactic!)
      v.adaptiveCounterMode =
        v.recentPlayerMeleeHits >= v.recentPlayerWebHits ? 'anti-melee' : 'anti-web';
      const pull = v.adaptiveCounterMode === 'anti-web';
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: 'Ultron Adaptive Singularity',
        pos: { x: v.pos.x, y: v.pos.y + 1.2, z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.2,
        maxRadius: 27.0,
        damage: v.ultimateDmg,
        age: 0,
        maxAge: 1.15,
        active: true,
        color: '#ff2442',
        pullPlayer: pull,
      });
      combat.bossStatusAlert =
        v.adaptiveCounterMode === 'anti-melee'
          ? 'ULTRON ADAPTED: ANTI-MELEE REPULSOR'
          : 'ULTRON ADAPTED: GRAVITY PULL COUNTER';
    }
    return;
  }

  // ==================== 5. HELA ====================
  if (v.bossId === 'hela') {
    const enraged = v.hp < v.maxHp * 0.4;
    v.enraged = enraged;
    if (slot === 'primary') {
      const angles = enraged ? [-0.36, -0.18, 0, 0.18, 0.36] : [-0.2, 0, 0.2];
      for (let i = 0; i < angles.length; i++) {
        const ca = Math.cos(angles[i]);
        const sa = Math.sin(angles[i]);
        const rx = aimX * ca - aimZ * sa;
        const rz = aimX * sa + aimZ * ca;
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'blade',
          ownerId: v.id,
          ownerName: "Hela's Necro-Blade",
          pos: { ...origin },
          vel: { x: rx * 44, y: aimY * 44, z: rz * 44 },
          radius: 0.92,
          maxRadius: 0.92,
          damage: v.primaryDmg,
          age: 0,
          maxAge: 2.8,
          active: true,
          color: '#10ff9c',
        });
      }
    } else if (slot === 'secondary') {
      if (hDist <= 7.2) {
        dealDirectBossHit(player, events, v.secondaryDmg, "Hela's Necrosword Slash", toX * 16, 8.5, toZ * 16);
      } else {
        for (const ang of [-0.12, 0.12]) {
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          pushProjectile(combat, {
            kind: 'fireball',
            visualStyle: 'blade',
            ownerId: v.id,
            ownerName: "Hela's Necrosword Arc",
            pos: { ...origin },
            vel: { x: (aimX * ca - aimZ * sa) * 46, y: aimY * 44, z: (aimX * sa + aimZ * ca) * 46 },
            radius: 1.15,
            maxRadius: 1.15,
            damage: v.secondaryDmg,
            age: 0,
            maxAge: 2.7,
            active: true,
            color: '#10ff9c',
          });
        }
      }
    } else if (slot === 'special') {
      // Blade Rain pillars + Summon 1–2 Undead Asgardian Fighters!
      for (let k = -1; k <= 1; k++) {
        const px = player.pos.x + (-toZ) * k * 5.8 + player.vel.x * 0.25;
        const pz = player.pos.z + toX * k * 5.8 + player.vel.z * 0.25;
        const py = resolveBossSurfaceY(px, pz, player.pos.y, buildings, combat.battleworldColliders);
        pushProjectile(combat, {
          kind: 'pillar',
          visualStyle: 'pillar',
          ownerId: v.id,
          ownerName: "Hela's Blade Rain",
          pos: { x: px, y: py, z: pz },
          vel: { x: 0, y: 0, z: 0 },
          radius: 2.35,
          maxRadius: 2.6,
          damage: v.specialDmg,
          age: 0,
          maxAge: 1.15,
          active: true,
          color: '#10ff9c',
        });
      }
      const undeadCount = enraged ? 2 : 1;
      for (let u = 0; u < undeadCount; u++) {
        const ux = v.pos.x + (-toZ) * (u === 0 ? -7 : 7);
        const uz = v.pos.z + toX * (u === 0 ? -7 : 7);
        const uy = resolveBossSurfaceY(ux, uz, v.pos.y, buildings, combat.battleworldColliders);
        spawnSummonEntity(combat, v, 'undead', {
          name: 'UNDEAD ASGARDIAN',
          hp: 110,
          color: '#10b981',
          energyColor: '#10ff9c',
          pos: { x: ux, y: uy, z: uz },
          canFly: false,
          scale: 0.98,
          walkSpeed: 7.4,
          airSpeed: 0,
          lightDmg: Math.round(v.primaryDmg * 0.72),
          lifetime: 24,
        });
      }
      events.bannerText = 'HELA SUMMONED BLADE RAIN & UNDEAD FIGHTERS!';
    } else {
      // Ultimate: Massive Necrosword Barrage
      const fan = enraged
        ? [-0.52, -0.35, -0.17, 0, 0.17, 0.35, 0.52]
        : [-0.4, -0.2, 0, 0.2, 0.4];
      for (let i = 0; i < fan.length; i++) {
        const ca = Math.cos(fan[i]);
        const sa = Math.sin(fan[i]);
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'blade',
          ownerId: v.id,
          ownerName: "Hela's Necrosword Barrage",
          pos: { ...origin },
          vel: { x: (aimX * ca - aimZ * sa) * 47, y: aimY * 45, z: (aimX * sa + aimZ * ca) * 47 },
          radius: 1.15,
          maxRadius: 1.15,
          damage: v.ultimateDmg,
          age: 0,
          maxAge: 2.9,
          active: true,
          color: '#10ff9c',
        });
      }
      events.bannerText = enraged
        ? 'ENRAGED HELA — MASSIVE NECROSWORD BARRAGE!'
        : 'HELA NECROSWORD BARRAGE!';
    }
    return;
  }

  // ==================== 6. WORLD BREAKER HULK ====================
  if (v.bossId === 'world-breaker-hulk') {
    const rageMult = 1 + (v.rage / 100) * 0.42;
    if (slot === 'primary') {
      // Thunderclap / Gamma Smash wave if player is slightly out of arm reach
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: "Hulk's Gamma Thunderclap",
        pos: { x: v.pos.x, y: v.pos.y + 1.0, z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.2,
        maxRadius: 18.0 * (1 + (v.rage / 100) * 0.35),
        damage: Math.round(v.primaryDmg * rageMult),
        age: 0,
        maxAge: 0.85,
        active: true,
        color: '#4ade80',
        knockbackForce: 21,
      });
    } else if (slot === 'secondary' || slot === 'special') {
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: "Hulk's Ground Smash",
        pos: { x: v.pos.x, y: v.pos.y + 0.85, z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.4,
        maxRadius: 23.0 * (1 + (v.rage / 100) * 0.35),
        damage: Math.round(v.secondaryDmg * rageMult),
        age: 0,
        maxAge: 0.95,
        active: true,
        color: '#22c55e',
        knockbackForce: 23,
      });
    } else {
      // Ultimate: World Breaker Explosion (massive emerald gamma dome!)
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: 'WORLD BREAKER EXPLOSION',
        pos: { x: v.pos.x, y: v.pos.y + 1.2, z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.8,
        maxRadius: 34.0,
        damage: Math.round(v.ultimateDmg * rageMult),
        age: 0,
        maxAge: 1.25,
        active: true,
        color: '#22ff66',
        knockbackForce: 28,
      });
      v.rage = Math.max(25, v.rage - 35);
      combat.bossStatusAlert = 'WORLD BREAKER GAMMA EXPLOSION!';
      events.bannerText = 'WORLD BREAKER EXPLOSION — SWING CLEAR!';
    }
    return;
  }

  // ==================== 7. THANOS (NO INFINITY STONES) ====================
  if (v.bossId === 'thanos') {
    if (slot === 'primary') {
      // Heavy ground shock pulse if Spider-Man backs out of melee range
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: "Thanos's Titan Punch Shock",
        pos: { x: v.pos.x, y: v.pos.y + 0.9, z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.0,
        maxRadius: 15.5,
        damage: v.primaryDmg,
        age: 0,
        maxAge: 0.78,
        active: true,
        color: '#9333ea',
        knockbackForce: 20,
      });
    } else {
      // Titan Ground Slam (purple-blue shockwave cracking Dhaka asphalt!)
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: "Thanos's Titan Ground Slam",
        pos: { x: v.pos.x, y: v.pos.y + 0.85, z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.2,
        maxRadius: slot === 'ultimate' ? 28.0 : 21.5,
        damage: slot === 'ultimate' ? v.ultimateDmg : v.secondaryDmg,
        age: 0,
        maxAge: 1.05,
        active: true,
        color: '#6366f1',
        knockbackForce: 24,
      });
      if (slot === 'secondary') {
        events.bannerText = 'THANOS TITAN GROUND SLAM!';
      }
    }
    return;
  }

  // ==================== 8. SCARLET WITCH ====================
  if (v.bossId === 'scarlet-witch') {
    if (slot === 'primary') {
      // Fast curving homing Red Chaos Energy Blasts
      for (const ang of [-0.18, 0.18]) {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'orb',
          ownerId: v.id,
          ownerName: "Scarlet Witch's Chaos Blast",
          pos: { ...origin },
          vel: { x: (aimX * ca - aimZ * sa) * 36, y: aimY * 36, z: (aimX * sa + aimZ * ca) * 36 },
          radius: 1.1,
          maxRadius: 1.1,
          damage: v.primaryDmg,
          age: 0,
          maxAge: 3.4,
          active: true,
          color: '#ff1f5a',
          homingStrength: 4.8,
        });
      }
    } else if (slot === 'special') {
      // Crimson Force Field + Magic Restraint Snare Rings!
      v.forceFieldHp = v.forceFieldMaxHp;
      v.forceFieldTimer = 6.5;
      for (const ang of [-0.15, 0.15]) {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        pushProjectile(combat, {
          kind: 'snare',
          visualStyle: 'snare',
          ownerId: v.id,
          ownerName: "Scarlet Witch's Chaos Snare",
          pos: { ...origin },
          vel: { x: (aimX * ca - aimZ * sa) * 39, y: aimY * 39, z: (aimX * sa + aimZ * ca) * 39 },
          radius: 1.15,
          maxRadius: 1.15,
          damage: Math.round(v.specialDmg * 0.72),
          age: 0,
          maxAge: 3.0,
          active: true,
          color: '#ff1f5a',
          homingStrength: 2.5,
          snareSec: 2.6,
        });
      }
      combat.bossStatusAlert = 'CRIMSON FORCE FIELD & SNARE RINGS ACTIVE!';
      events.bannerText = 'SCARLET WITCH RAISED CRIMSON FORCE FIELD!';
    } else {
      // Ultimate: Chaos Magic Explosion
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: 'Chaos Magic Explosion',
        pos: { x: v.pos.x, y: Math.max(player.pos.y + 1.0, v.pos.y), z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.4,
        maxRadius: 30.0,
        damage: v.ultimateDmg,
        age: 0,
        maxAge: 1.2,
        active: true,
        color: '#e11d48',
        knockbackForce: 22,
      });
      events.bannerText = 'SCARLET WITCH — CHAOS MAGIC EXPLOSION!';
    }
    return;
  }

  // ==================== 9. DOCTOR DOOM (DUAL TECH + SORCERY AI) ====================
  if (v.bossId === 'dr-doom') {
    v.techMagicPhase = v.techMagicPhase === 'magic' ? 'tech' : 'magic';
    if (slot === 'primary') {
      const isTech = v.techMagicPhase === 'tech';
      const angles = isTech ? [-0.1, 0.1] : [-0.22, 0, 0.22];
      for (let i = 0; i < angles.length; i++) {
        const ca = Math.cos(angles[i]);
        const sa = Math.sin(angles[i]);
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: isTech ? 'beam' : 'orb',
          ownerId: v.id,
          ownerName: isTech ? "Doctor Doom's Tech Plasma" : "Doctor Doom's Arcane Blast",
          pos: { ...origin },
          vel: { x: (aimX * ca - aimZ * sa) * (isTech ? 46 : 38), y: aimY * 38, z: (aimX * sa + aimZ * ca) * (isTech ? 46 : 38) },
          radius: 1.15,
          maxRadius: 1.15,
          damage: v.primaryDmg,
          age: 0,
          maxAge: 3.1,
          active: true,
          color: '#22ff66',
        });
      }
    } else if (slot === 'secondary') {
      // Piercing Armored Tech Plasma Beam
      pushProjectile(combat, {
        kind: 'fireball',
        visualStyle: 'beam',
        ownerId: v.id,
        ownerName: "Doctor Doom's Gauntlet Beam",
        pos: { ...origin },
        vel: { x: aimX * 52, y: aimY * 52, z: aimZ * 52 },
        radius: 1.35,
        maxRadius: 1.35,
        damage: v.secondaryDmg,
        age: 0,
        maxAge: 2.6,
        active: true,
        color: '#34d399',
      });
    } else if (slot === 'special') {
      // Arcane Force Field + Summon 1–2 real physical Doombots!
      v.forceFieldHp = v.forceFieldMaxHp;
      v.forceFieldTimer = 6.5;
      for (let d = 0; d < 2; d++) {
        const dxPos = v.pos.x + (-toZ) * (d === 0 ? -9 : 9);
        const dzPos = v.pos.z + toX * (d === 0 ? -9 : 9);
        const dyPos = resolveBossSurfaceY(dxPos, dzPos, v.pos.y, buildings, combat.battleworldColliders);
        spawnSummonEntity(combat, v, 'doombot', {
          name: 'DOOMBOT',
          hp: 130,
          color: '#16a34a',
          energyColor: '#22ff66',
          pos: { x: dxPos, y: dyPos, z: dzPos },
          canFly: false,
          scale: 1.0,
          walkSpeed: 6.5,
          airSpeed: 0,
          lightDmg: Math.round(v.primaryDmg * 0.72),
          lifetime: 26,
        });
      }
      combat.bossStatusAlert = 'ARCANE FORCE FIELD & DOOMBOTS DEPLOYED!';
      events.bannerText = 'DOCTOR DOOM SUMMONED DOOMBOTS & ARCANE SHIELD!';
    } else {
      // Ultimate: Massive Magical Energy Explosion
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: "Doctor Doom's Arcane Explosion",
        pos: { x: v.pos.x, y: v.isGrounded ? v.pos.y + 1.0 : Math.max(player.pos.y + 1.0, v.pos.y), z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.4,
        maxRadius: 28.5,
        damage: v.ultimateDmg,
        age: 0,
        maxAge: 1.2,
        active: true,
        color: '#22ff66',
        knockbackForce: 22,
      });
      events.bannerText = 'DOCTOR DOOM — LATVERIAN ARCANE EXPLOSION!';
    }
    return;
  }

  // ==================== 10. GOD EMPEROR DOOM (FINAL BOSS) ====================
  if (v.bossId === 'god-emperor-doom') {
    if (slot === 'primary') {
      // Radiant Golden-White Cosmic Energy Beams
      for (const ang of [-0.16, 0, 0.16]) {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'beam',
          ownerId: v.id,
          ownerName: "God Emperor Doom's Cosmic Blast",
          pos: { ...origin },
          vel: { x: (aimX * ca - aimZ * sa) * 52, y: aimY * 52, z: (aimX * sa + aimZ * ca) * 52 },
          radius: 1.25,
          maxRadius: 1.25,
          damage: v.primaryDmg,
          age: 0,
          maxAge: 3.0,
          active: true,
          color: '#fde047',
        });
      }
    } else if (slot === 'special') {
      // Cosmic Force Field + Ground Reality Trap Pillars + Gravity-Lift Pulse!
      v.forceFieldHp = v.forceFieldMaxHp;
      v.forceFieldTimer = 7.0;
      for (let k = -1; k <= 1; k++) {
        const px = player.pos.x + (-toZ) * k * 6.5 + player.vel.x * 0.28;
        const pz = player.pos.z + toX * k * 6.5 + player.vel.z * 0.28;
        const py = resolveBossSurfaceY(px, pz, player.pos.y, buildings, combat.battleworldColliders);
        pushProjectile(combat, {
          kind: k === 0 ? 'gravity-pulse' : 'pillar',
          visualStyle: k === 0 ? 'gravity-pulse' : 'pillar',
          ownerId: v.id,
          ownerName: 'Battleworld Reality Trap',
          pos: { x: px, y: py, z: pz },
          vel: { x: 0, y: 0, z: 0 },
          radius: 2.5,
          maxRadius: 2.8,
          damage: v.specialDmg,
          age: 0,
          maxAge: 1.2,
          active: true,
          color: k === 0 ? '#fef08a' : '#f59e0b',
          liftImpulse: k === 0 ? 22.0 : 14.0,
        });
      }
      combat.bossStatusAlert = 'COSMIC BARRIER & REALITY TRAPS ACTIVE!';
      events.bannerText = 'GOD EMPEROR DOOM — BATTLEWORLD REALITY TRAPS!';
    } else {
      // Ultimate: Battleworld Reality Destruction (multi-pillar lightning + full-arena cosmic wave!)
      for (let k = -2; k <= 2; k++) {
        const px = player.pos.x + (-toZ) * k * 6.0;
        const pz = player.pos.z + toX * k * 6.0;
        const py = resolveBossSurfaceY(px, pz, player.pos.y, buildings, combat.battleworldColliders);
        pushProjectile(combat, {
          kind: 'pillar',
          visualStyle: 'pillar',
          ownerId: v.id,
          ownerName: 'Battleworld Reality Destruction',
          pos: { x: px, y: py, z: pz },
          vel: { x: 0, y: 0, z: 0 },
          radius: 2.5,
          maxRadius: 2.8,
          damage: v.ultimateDmg,
          age: 0,
          maxAge: 1.25,
          active: true,
          color: '#fef08a',
        });
      }
      pushProjectile(combat, {
        kind: 'shockwave',
        visualStyle: 'shockwave',
        ownerId: v.id,
        ownerName: 'Battleworld Reality Destruction',
        pos: { x: v.pos.x, y: Math.max(player.pos.y + 1.0, v.pos.y), z: v.pos.z },
        vel: { x: 0, y: 0, z: 0 },
        radius: 2.6,
        maxRadius: 36.0,
        damage: v.ultimateDmg,
        age: 0,
        maxAge: 1.3,
        active: true,
        color: '#fde047',
        knockbackForce: 26,
      });
      combat.bossStatusAlert = 'BATTLEWORLD REALITY DESTRUCTION!';
      events.bannerText = 'GOD EMPEROR DOOM — BATTLEWORLD REALITY DESTRUCTION!';
    }
  }
}

/**
 * Pure combat simulation tick powering all 10 unique supervillain boss AIs, real physics interactions
 * (Scarlet Witch telekinetic lift & snare, Hulk Rage & Super Jump, Ultron drone transfer & repair,
 * Red Skull counter-parry, Thanos web-break & shockwave charge, God Emperor Doom Battleworld platforms),
 * and pooled projectiles (<= 40 active).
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
    finalWaveSpawned: false,
    waveCleared: null,
    bossDefeatedId: null,
    defeatedBossIdsThisStep: [],
    gauntletCompleted: false,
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
    battleworldChanged: false,
  };

  combat.blinkEvents.length = 0;
  if (combat.webBlastCooldown > 0) combat.webBlastCooldown = Math.max(0, combat.webBlastCooldown - dt);
  if (combat.comboResetTimer > 0) {
    combat.comboResetTimer = Math.max(0, combat.comboResetTimer - dt);
    if (combat.comboResetTimer === 0) combat.comboCount = 0;
  }
  if (combat.illusionFogTimer > 0) combat.illusionFogTimer = Math.max(0, combat.illusionFogTimer - dt);
  if (combat.telekinesisCooldown > 0) {
    combat.telekinesisCooldown = Math.max(0, combat.telekinesisCooldown - dt);
  }
  if (combat.playerSnareTimer > 0) {
    combat.playerSnareTimer = Math.max(0, combat.playerSnareTimer - dt);
  }

  // Gently float God Emperor Doom's Battleworld platforms & keep colliders synced!
  if (combat.battleworldActive && combat.battleworldPlatforms.length > 0) {
    for (let i = 0; i < combat.battleworldPlatforms.length; i++) {
      const plat = combat.battleworldPlatforms[i];
      plat.y = plat.baseY + Math.sin(simTime * 0.9 + plat.phase) * 0.65;
      const col = combat.battleworldColliders[i];
      if (col) {
        col.height = plat.y;
        col.baseY = plat.y - plat.thickness;
      }
    }
  }

  // Scarlet Witch active Telekinetic Lift & Throw — manipulates real Spider-Man physics!
  if (combat.telekinesisActive) {
    combat.telekinesisTimer -= dt;
    const caster = combat.villains.find((x) => x.alive && x.id === combat.telekinesisCasterId);
    if (!caster || caster.webbedTimer > 0 || player.hp <= 0) {
      combat.telekinesisActive = false;
      combat.telekinesisCasterId = null;
    } else if (combat.telekinesisTimer > 0) {
      // Suspend Spider-Man helplessly mid-air at telekinesisTargetPos!
      player.swinging = false;
      player.anchor = null;
      player.grounded = false;
      player.wallClinging = false;
      player.wallClimbing = false;
      const pull = 1 - Math.exp(-9.0 * dt);
      player.pos.x += (combat.telekinesisTargetPos.x - player.pos.x) * pull;
      player.pos.y += (combat.telekinesisTargetPos.y - player.pos.y) * pull;
      player.pos.z += (combat.telekinesisTargetPos.z - player.pos.z) * pull;
      player.vel.x = 0;
      player.vel.y = 0;
      player.vel.z = 0;
      player.cameraTrauma = Math.max(player.cameraTrauma, 0.25);
    } else {
      // Violently hurl Spider-Man away!
      combat.telekinesisActive = false;
      combat.telekinesisCasterId = null;
      const dx = player.pos.x - caster.pos.x;
      const dz = player.pos.z - caster.pos.z;
      const h = Math.max(0.1, Math.hypot(dx, dz));
      const throwDmg = caster.secondaryDmg;
      dealDirectBossHit(
        player,
        events,
        throwDmg,
        "Scarlet Witch's Telekinetic Throw",
        (dx / h) * 28,
        10.5,
        (dz / h) * 28,
      );
      events.bannerText = `SCARLET WITCH TELEKINETIC THROW! (-${throwDmg} HP)`;
    }
  }

  // Universal Sequential 10-Villain Gauntlet + Stage 11 Final All-10 Wave (identical order at LV 1, LV 50, LV 115+)
  if (!combat.active) {
    if (autoSpawnEnabled && player.hp > 0) {
      combat.nextSpawnTimer -= dt;
      if (combat.nextSpawnTimer <= 0) {
        const spawned = spawnNextGauntletStage(
          combat,
          playerLevel,
          player.pos,
          player.yaw,
          buildings,
        );
        events.waveSpawned = combat.wave;
        events.bossSpawnedId = spawned.bossId;
        events.finalWaveSpawned = spawned.isFinalWave;
        events.battleworldChanged = combat.battleworldActive;
        events.bannerText = spawned.bannerText;
      }
    }
  }

  const playerSurfaceY = resolveBossSurfaceY(
    player.pos.x,
    player.pos.z,
    player.pos.y,
    buildings,
    combat.battleworldColliders,
  );
  const playerHeightAboveGround = player.pos.y - playerSurfaceY;
  const heroIsHighInAir = !player.grounded && playerHeightAboveGround > AIR_ENGAGE_ALTITUDE_M;

  let aliveRealVillains = 0;
  let aliveMainBosses = 0;

  for (let i = 0; i < combat.villains.length; i++) {
    const v = combat.villains[i];
    if (!v.alive) {
      if (v.kind === 'doom' && !v.isDecoy && !v.deathRecorded) {
        v.deathRecorded = true;
        events.defeatedBossIdsThisStep.push(v.bossId);
        events.villainsDefeatedThisStep += 1;
        if (v.bossId === 'god-emperor-doom' && combat.battleworldActive) {
          events.battleworldChanged = clearBattleworld(combat) || events.battleworldChanged;
        }
      }
      continue;
    }

    // Auto-expire temporary summoned minions/clones/drones
    if (v.isDecoy || v.isMinion) {
      v.summonLifetime -= dt;
      if (v.summonLifetime <= 0) {
        v.alive = false;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
        continue;
      }
    }

    // Only real bosses & Wave 2 Latverian Witches gate encounter completion (drones/undead/doombots vanish when boss falls!)
    if (v.kind === 'doom' || v.kind === 'witch') aliveRealVillains++;
    if (v.kind === 'doom' && !v.isDecoy) aliveMainBosses++;

    // Tick per-slot cooldowns & timers
    v.cooldowns.primary = Math.max(0, v.cooldowns.primary - dt);
    v.cooldowns.secondary = Math.max(0, v.cooldowns.secondary - dt);
    v.cooldowns.special = Math.max(0, v.cooldowns.special - dt);
    v.cooldowns.ultimate = Math.max(0, v.cooldowns.ultimate - dt);
    if (v.hitFlashTimer > 0) v.hitFlashTimer = Math.max(0, v.hitFlashTimer - dt);
    if (v.forceFieldTimer > 0) {
      v.forceFieldTimer = Math.max(0, v.forceFieldTimer - dt);
      if (v.forceFieldTimer === 0) v.forceFieldHp = 0;
    }
    if (v.counterStanceTimer > 0) v.counterStanceTimer = Math.max(0, v.counterStanceTimer - dt);
    if (v.smokeConcealTimer > 0) v.smokeConcealTimer = Math.max(0, v.smokeConcealTimer - dt);
    if (v.blockCooldownTimer > 0) v.blockCooldownTimer = Math.max(0, v.blockCooldownTimer - dt);
    if (v.counterTelegraphTimer > 0) v.counterTelegraphTimer = Math.max(0, v.counterTelegraphTimer - dt);
    if (v.consecutiveHitResetTimer > 0) {
      v.consecutiveHitResetTimer = Math.max(0, v.consecutiveHitResetTimer - dt);
      if (v.consecutiveHitResetTimer === 0) {
        v.consecutiveMeleeHits = 0;
      }
    }

    // World Breaker Hulk passive combat Rage buildup!
    if (v.bossId === 'world-breaker-hulk' && v.kind === 'doom') {
      v.rage = Math.min(100, v.rage + dt * 2.2);
      v.enraged = v.rage >= 75;
    }

    // Hela enraged <40% HP passive regeneration!
    if (v.bossId === 'hela' && v.kind === 'doom' && v.hp < v.maxHp * 0.4) {
      v.enraged = true;
      v.hp = Math.min(v.maxHp * 0.42, v.hp + dt * 4.5);
    }

    // Ultron 1-time Consciousness Transfer into a live Sentry Drone at <= 20% HP!
    if (
      v.bossId === 'ultron' &&
      v.kind === 'doom' &&
      !v.bodyTransferUsed &&
      v.hp > 0 &&
      v.hp <= v.maxHp * 0.22
    ) {
      const liveDrone = combat.villains.find((d) => d.alive && d.kind === 'drone' && d.bossId === 'ultron');
      if (liveDrone) {
        v.bodyTransferUsed = true;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: '#ff2442' });
        v.pos.x = liveDrone.pos.x;
        v.pos.y = liveDrone.pos.y;
        v.pos.z = liveDrone.pos.z;
        v.hp = Math.min(v.maxHp, Math.round(v.maxHp * 0.36));
        v.webbedTimer = 0;
        liveDrone.alive = false;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: '#ff2442' });
        combat.bossStatusAlert = 'ULTRON TRANSFERRED CONSCIOUSNESS INTO DRONE!';
        events.bannerText = 'ULTRON BODY TRANSFER — SECOND WIND!';
      }
    }

    v.hoverPhase += dt * (v.kind === 'doom' ? 2.1 : 2.9);

    const dx = player.pos.x - v.pos.x;
    const dy = player.pos.y + 1.5 - (v.pos.y + 1.8 * v.scale);
    const dz = player.pos.z - v.pos.z;
    const horizDist = Math.max(0.01, Math.hypot(dx, dz));
    const toPlayerX = dx / horizDist;
    const toPlayerZ = dz / horizDist;

    const surfaceY = resolveBossSurfaceY(
      v.pos.x,
      v.pos.z,
      v.pos.y,
      buildings,
      combat.battleworldColliders,
    );

    // Web-Trap Immobilization (with Thanos active Titan Web-Break!)
    if (v.webbedTimer > 0) {
      if (v.bossId === 'thanos' && v.kind === 'doom' && v.webBreakTimer > 0) {
        v.webBreakTimer -= dt;
        if (v.webBreakTimer <= 0) {
          v.webbedTimer = 0;
          v.aiState = 'ground-stalk';
          v.aiTimer = 0.45;
          combat.blinkEvents.push({ pos: { ...v.pos }, color: '#9333ea' });
          events.bannerText = 'THANOS SNAPPED OUT OF WEB-TRAP!';
          continue;
        }
      }
      const prevWebbed = v.webbedTimer;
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
      if (prevWebbed > 0 && v.webbedTimer <= 0) {
        // Web-Trap Break-Out: snap burst and immediately resume aggressive pursuit!
        combat.blinkEvents.push({ pos: { x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z }, color: '#e0f2fe' });
        v.aiState = v.canFly && !v.isGrounded ? 'hover-strafe' : 'ground-stalk';
        v.aiTimer = 0.45;
      }
      continue;
    }

    // Face Spider-Man smoothly
    const targetYaw = Math.atan2(dx, dz);
    let diff = targetYaw - v.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    v.yaw += diff * (1 - Math.exp(-8.5 * dt));

    v.aiTimer -= dt;

    // Strict Flight vs. Ground Rules:
    // Ground-only bosses NEVER fly; flying bosses descend onto street/rooftop when hero is grounded!
    const wantGrounded = !v.canFly
      ? true
      : v.locomotion === 'air'
        ? false
        : !heroIsHighInAir;

    // Long-distance catch-up if player swung >95m away:
    // STRICT TELEPORT WHITELIST: ONLY Scarlet Witch, Doctor Doom, and God Emperor Doom may blink-leash!
    // The other 7 villains MUST NEVER teleport — they pursue strictly via flight, glider, running, or Hulk super-jump!
    if (horizDist > 95 && v.aiState !== 'staggered') {
      if (canBossTeleport(v.bossId) && v.canTeleport) {
        const fwd = computeForwardDir(player.yaw);
        const cosA = Math.cos(v.homeOffsetAngle);
        const sinA = Math.sin(v.homeOffsetAngle);
        const dirX = fwd.x * cosA - fwd.z * sinA;
        const dirZ = fwd.x * sinA + fwd.z * cosA;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
        v.pos.x = player.pos.x + dirX * 26;
        v.pos.z = player.pos.z + dirZ * 26;
        const nextSurf = resolveBossSurfaceY(
          v.pos.x,
          v.pos.z,
          player.pos.y,
          buildings,
          combat.battleworldColliders,
        );
        v.pos.y = wantGrounded ? nextSurf : Math.max(player.pos.y + 5.5, nextSurf + v.minHoverAlt);
        v.isGrounded = wantGrounded;
        v.leapAirborne = false;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
        events.blinkCount++;
        v.aiState = wantGrounded ? 'ground-stalk' : 'hover-strafe';
        v.aiTimer = 1.1;
        continue;
      }

      // Authentic non-teleporting pursuit for Mysterio, Green Goblin, Red Skull, Ultron, Hela, Hulk, Thanos:
      if (v.canFly) {
        v.isGrounded = false;
        const chaseSpd = Math.max(24, v.airSpeed * 1.95);
        const chaseAlt = Math.max(player.pos.y + 7.5, surfaceY + Math.max(8, v.minHoverAlt));
        v.vel.x = toPlayerX * chaseSpd;
        v.vel.z = toPlayerZ * chaseSpd;
        v.vel.y = (chaseAlt - v.pos.y) * 2.4;
        v.pos.x += v.vel.x * dt;
        v.pos.y = Math.max(surfaceY + 2.2, v.pos.y + v.vel.y * dt);
        v.pos.z += v.vel.z * dt;
        v.aiState = 'hover-strafe';
        v.aiTimer = Math.max(v.aiTimer, 0.5);
        continue;
      } else if (v.canSuperJump && v.aiState !== 'ballistic-leap') {
        v.aiState = 'ballistic-leap';
        v.aiTimer = 1.48;
        v.attackFired = false;
        v.leapAirborne = false;
      } else if (!v.canSuperJump) {
        const sprintSpd = v.walkSpeed * 1.85;
        v.vel.x = toPlayerX * sprintSpd;
        v.vel.z = toPlayerZ * sprintSpd;
        v.pos.x += v.vel.x * dt;
        v.pos.z += v.vel.z * dt;
        v.pos.y = resolveBossSurfaceY(
          v.pos.x,
          v.pos.z,
          v.pos.y,
          buildings,
          combat.battleworldColliders,
        );
        v.isGrounded = true;
        v.stridePhase += dt * sprintSpd * 1.5;
        v.aiState = 'ground-stalk';
        v.aiTimer = Math.max(v.aiTimer, 0.5);
        continue;
      }
    }

    const idealHoverY =
      Math.max(
        player.pos.y + (v.kind === 'doom' ? 4.5 : 6.8),
        surfaceY + Math.max(6.5, v.minHoverAlt),
      ) + Math.sin(v.hoverPhase) * 1.25;

    // ==================== AI STATE EXECUTION ====================
    if (v.aiState === 'staggered') {
      v.attackChargeNorm = 0;
      v.vel.x *= Math.exp(-5 * dt);
      v.vel.z *= Math.exp(-5 * dt);
      v.vel.y = wantGrounded ? Math.max(-18, v.vel.y - 24 * dt) : v.vel.y * Math.exp(-5 * dt);
      v.pos.x += v.vel.x * dt;
      v.pos.y += v.vel.y * dt;
      v.pos.z += v.vel.z * dt;
      if (v.pos.y <= surfaceY) {
        v.pos.y = surfaceY;
        v.vel.y = 0;
        v.isGrounded = true;
      }
    } else if (v.aiState === 'block-stance') {
      // Hardcore Anti-Stunlock Raised Defensive Guard Stance (0.4s -> telegraphed Counter-Strike)
      v.attackChargeNorm = 0.65;
      v.vel.x *= Math.exp(-10 * dt);
      v.vel.z *= Math.exp(-10 * dt);
      if (wantGrounded) {
        v.pos.y = surfaceY;
        v.vel.y = 0;
        v.isGrounded = true;
      }
    } else if (v.aiState === 'counter-strike') {
      // 0.45s Telegraphed Counter-Strike (first 0.24s red/orange telegraph, dodgeable with SPACE!)
      v.attackChargeNorm = 0.96;
      const lunging = v.aiTimer <= 0.24;
      const lungeSpeed = lunging ? Math.max(12, v.walkSpeed * 1.45) : 0;
      v.vel.x = toPlayerX * lungeSpeed;
      v.vel.z = toPlayerZ * lungeSpeed;
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;
      if (wantGrounded) {
        v.pos.y = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings, combat.battleworldColliders);
        v.vel.y = 0;
        v.isGrounded = true;
      } else {
        v.vel.y = (player.pos.y + 0.8 - v.pos.y) * 5.0;
        v.pos.y = Math.max(surfaceY + 1.4, v.pos.y + v.vel.y * dt);
      }
      if (lunging) {
        v.stridePhase += dt * 11;
      }
      if (!v.attackFired && v.aiTimer <= 0.18) {
        v.attackFired = true;
        events.arcaneCastCount++;
        const counterReach = 5.6 + v.scale * 1.45;
        if (horizDist <= counterReach && Math.abs(player.pos.y - v.pos.y) <= 3.8) {
          const counterDmg = Math.round(v.primaryDmg * 1.15);
          const landed = dealDirectBossHit(
            player,
            events,
            counterDmg,
            `${v.name}'s Counter-Strike`,
            toPlayerX * (16 + v.scale * 3.5),
            9.0,
            toPlayerZ * (16 + v.scale * 3.5),
          );
          if (landed) {
            events.bannerText = `${v.name} COUNTER-STRUCK YOU! (-${counterDmg} HP)`;
          }
        }
      }
    } else if (v.aiState === 'counter-stance') {
      // Red Skull Tactical Parry/Counter Stance!
      v.counterStanceTimer = Math.max(v.counterStanceTimer, 0.25);
      v.attackChargeNorm = 0.6;
      v.vel.x *= Math.exp(-8 * dt);
      v.vel.z *= Math.exp(-8 * dt);
      v.pos.y = surfaceY;
      v.isGrounded = true;
    } else if (v.aiState === 'tactical-dodge') {
      // Red Skull crisp ground strafe/dodge-roll
      const dodgeSpd = v.walkSpeed * 1.65;
      v.vel.x = (-toPlayerZ * v.strafeDir * 0.85 - toPlayerX * 0.45) * dodgeSpd;
      v.vel.z = (toPlayerX * v.strafeDir * 0.85 - toPlayerZ * 0.45) * dodgeSpd;
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;
      v.pos.y = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings, combat.battleworldColliders);
      v.isGrounded = true;
      v.stridePhase += dt * dodgeSpd * 1.6;
    } else if (v.aiState === 'self-repair') {
      // Ultron Drone Summon + Interruptible Self-Repair Channel!
      if (!v.attackFired) {
        v.attackFired = true;
        executeBossMovePayload(v, 'special', combat, player, events, buildings);
        combat.bossStatusAlert = 'ULTRON REPAIRING — HIT WITH R-CLICK WEB-TRAP!';
      }
      v.attackChargeNorm = 0.85;
      v.vel.x *= Math.exp(-6 * dt);
      v.vel.z *= Math.exp(-6 * dt);
      if (v.repairInterrupted) {
        v.repairInterrupted = false;
        v.aiState = 'staggered';
        v.aiTimer = 0.6;
      } else {
        v.hp = Math.min(v.maxHp, v.hp + v.maxHp * 0.055 * dt);
      }
    } else if (v.aiState === 'telekinetic-lift') {
      // Scarlet Witch Real Telekinetic Lift & Throw!
      v.attackChargeNorm = 0.92;
      v.vel.x *= Math.exp(-5 * dt);
      v.vel.z *= Math.exp(-5 * dt);
      if (!v.attackFired && v.aiTimer <= 1.65) {
        v.attackFired = true;
        combat.telekinesisActive = true;
        combat.telekinesisTimer = 1.5;
        combat.telekinesisCooldown = 11.5;
        combat.telekinesisCasterId = v.id;
        combat.telekinesisTargetPos = {
          x: player.pos.x,
          y: Math.max(player.pos.y + 7.5, surfaceY + 8.5),
          z: player.pos.z,
        };
        combat.bossStatusAlert = 'TELEKINETIC LIFT — SUSPENDED BY CHAOS MAGIC!';
        events.bannerText = 'SCARLET WITCH TELEKINETIC LIFT!';
        events.arcaneCastCount++;
      }
    } else if (v.aiState === 'glider-swoop') {
      // Green Goblin high-speed bladed Goblin Glider swoop pass!
      v.isGrounded = false;
      v.attackChargeNorm = 0.88;
      if (!v.attackFired) {
        v.chargeDirX = toPlayerX;
        v.chargeDirZ = toPlayerZ;
        v.attackFired = true;
        events.arcaneCastCount++;
      }
      v.vel.x = v.chargeDirX * 29;
      v.vel.z = v.chargeDirZ * 29;
      const targetY = Math.max(surfaceY + 2.4, player.pos.y + 1.4);
      v.vel.y = (targetY - v.pos.y) * 4.5;
      v.pos.x += v.vel.x * dt;
      v.pos.y += v.vel.y * dt;
      v.pos.z += v.vel.z * dt;
      if (horizDist <= 5.2 && Math.abs(player.pos.y - v.pos.y) <= 4.0) {
        dealDirectBossHit(
          player,
          events,
          v.secondaryDmg,
          "Green Goblin's Glider Strike",
          v.chargeDirX * 20,
          9.5,
          v.chargeDirZ * 20,
        );
      }
    } else if (v.aiState === 'aerial-bombardment') {
      // Green Goblin high-speed aerial carpet-bombing run!
      v.isGrounded = false;
      v.attackChargeNorm = 0.9;
      if (!v.attackFired) {
        v.chargeDirX = toPlayerX;
        v.chargeDirZ = toPlayerZ;
        v.attackFired = true;
        v.subStepTimer = 0;
        v.subStepCount = 0;
        events.bannerText = 'GREEN GOBLIN — AERIAL BOMBARDMENT!';
      }
      v.vel.x = v.chargeDirX * 24;
      v.vel.z = v.chargeDirZ * 24;
      v.vel.y = (Math.max(surfaceY + 13, player.pos.y + 9) - v.pos.y) * 3.5;
      v.pos.x += v.vel.x * dt;
      v.pos.y += v.vel.y * dt;
      v.pos.z += v.vel.z * dt;
      v.subStepTimer -= dt;
      if (v.subStepTimer <= 0 && v.subStepCount < 5) {
        v.subStepTimer = 0.34;
        v.subStepCount++;
        events.arcaneCastCount++;
        pushProjectile(combat, {
          kind: 'fireball',
          visualStyle: 'bomb',
          ownerId: v.id,
          ownerName: 'Green Goblin Aerial Bombardment',
          pos: { x: v.pos.x, y: v.pos.y - 0.5, z: v.pos.z },
          vel: { x: v.chargeDirX * 8, y: -4, z: v.chargeDirZ * 8 },
          radius: 1.05,
          maxRadius: 1.05,
          blastRadius: 7.4,
          damage: v.ultimateDmg,
          age: 0,
          maxAge: 2.6,
          active: true,
          color: '#ff6a00',
          gravity: 19.0,
          knockbackForce: 20,
        });
      }
    } else if (v.aiState === 'bull-rush') {
      // Thanos unstoppable armored Shockwave Charge!
      v.isGrounded = true;
      v.attackChargeNorm = 0.95;
      if (v.aiTimer > 0.95) {
        // Brief wind-up telegraph
        v.chargeDirX = toPlayerX;
        v.chargeDirZ = toPlayerZ;
        v.vel.x = 0;
        v.vel.z = 0;
        if (!v.attackFired) {
          events.bannerText = 'THANOS — TITAN SHOCKWAVE CHARGE!';
        }
      } else {
        v.vel.x = v.chargeDirX * 25.5;
        v.vel.z = v.chargeDirZ * 25.5;
        v.pos.x += v.vel.x * dt;
        v.pos.z += v.vel.z * dt;
        v.pos.y = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings, combat.battleworldColliders);
        v.stridePhase += dt * 16;
        if (horizDist <= 5.4 && Math.abs(player.pos.y - v.pos.y) <= 4.2) {
          dealDirectBossHit(
            player,
            events,
            v.ultimateDmg,
            "Thanos's Titan Shockwave Charge",
            v.chargeDirX * 25,
            12.0,
            v.chargeDirZ * 25,
          );
        }
        if (!v.attackFired && v.aiTimer <= 0.16) {
          v.attackFired = true;
          executeBossMovePayload(v, 'ultimate', combat, player, events, buildings);
        }
      }
    } else if (v.aiState === 'grab-throw') {
      // Hulk & Thanos Close-Range Grab & Throw across Dhaka street!
      v.attackChargeNorm = 0.85;
      v.vel.x = toPlayerX * v.walkSpeed * 1.35;
      v.vel.z = toPlayerZ * v.walkSpeed * 1.35;
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;
      v.pos.y = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings, combat.battleworldColliders);
      v.isGrounded = true;
      v.stridePhase += dt * 10;
      if (!v.attackFired && v.aiTimer <= 0.25) {
        v.attackFired = true;
        events.arcaneCastCount++;
        if (horizDist <= 6.2 + v.scale && Math.abs(player.pos.y - v.pos.y) <= 4.5) {
          const rageMult = v.bossId === 'world-breaker-hulk' ? 1 + (v.rage / 100) * 0.35 : 1;
          const dmg = Math.round(v.specialDmg * rageMult);
          dealDirectBossHit(
            player,
            events,
            dmg,
            `${v.name}'s Grab & Throw`,
            toPlayerX * 27,
            13.5,
            toPlayerZ * 27,
          );
          events.bannerText = `${v.name} GRABBED & HURLED YOU! (-${dmg} HP)`;
        }
      }
    } else if (v.aiState === 'ballistic-leap') {
      // World Breaker Hulk enormous parabolic Super Jump & Ground Smash!
      v.attackChargeNorm = 0.85;
      if (!v.leapAirborne && !v.attackFired) {
        v.leapAirborne = true;
        v.isGrounded = false;
        const flightTime = 1.12;
        v.vel.x = Math.max(-32, Math.min(32, dx / flightTime));
        v.vel.z = Math.max(-32, Math.min(32, dz / flightTime));
        v.vel.y = Math.max(17.5, (player.pos.y - v.pos.y) / flightTime + 0.5 * 30 * flightTime);
        v.aiTimer = 1.48;
      } else {
        v.vel.y -= 30 * dt;
        v.pos.x += v.vel.x * dt;
        v.pos.y += v.vel.y * dt;
        v.pos.z += v.vel.z * dt;
        const landSurf = resolveBossSurfaceY(
          v.pos.x,
          v.pos.z,
          v.pos.y,
          buildings,
          combat.battleworldColliders,
        );
        if (v.vel.y <= 0 && v.pos.y <= landSurf + 0.15) {
          v.pos.y = landSurf;
          v.vel.x = 0;
          v.vel.y = 0;
          v.vel.z = 0;
          v.isGrounded = true;
          v.leapAirborne = false;
          v.attackFired = true;
          v.aiTimer = 0.15;
          executeBossMovePayload(v, 'secondary', combat, player, events, buildings);
        }
      }
    } else if (v.aiState === 'ground-stalk') {
      v.attackChargeNorm = 0;
      // Mysterio keeps spacing and retreats when Spider-Man rushes him!
      const isRangedKiter = v.bossId === 'mysterio' || v.bossId === 'red-skull';
      const desiredRange = isRangedKiter ? 16.5 : !v.canFly ? 3.8 : 7.5;
      const rageSpeedMult = v.bossId === 'world-breaker-hulk' ? 1 + (v.rage / 100) * 0.28 : 1.0;
      const stepSpeed = v.walkSpeed * rageSpeedMult;
      const moveFactor =
        horizDist > desiredRange ? 1 : horizDist < (isRangedKiter ? 10 : 2.6) ? -0.65 : 0.25;
      const tangentX = -toPlayerZ * v.strafeDir * 0.35;
      const tangentZ = toPlayerX * v.strafeDir * 0.35;

      const targetVx = (toPlayerX * moveFactor + tangentX) * stepSpeed;
      const targetVz = (toPlayerZ * moveFactor + tangentZ) * stepSpeed;
      const blend = 1 - Math.exp(-7 * dt);
      v.vel.x += (targetVx - v.vel.x) * blend;
      v.vel.z += (targetVz - v.vel.z) * blend;
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;

      const nextSurf = resolveBossSurfaceY(
        v.pos.x,
        v.pos.z,
        v.pos.y,
        buildings,
        combat.battleworldColliders,
      );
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

      if (
        !isRangedKiter &&
        v.isGrounded &&
        horizDist < 5.2 &&
        Math.abs(player.pos.y - v.pos.y) < 3.6
      ) {
        v.aiState = 'ground-melee';
        v.aiTimer = 0.56;
        v.attackFired = false;
        v.attackChargeNorm = 0.2;
      }
    } else if (v.aiState === 'ground-melee') {
      const totalSwing = 0.56;
      v.attackChargeNorm = Math.min(1, Math.max(0.2, 1 - v.aiTimer / totalSwing));
      const lungeSpd = v.aiTimer > 0.2 ? v.walkSpeed * 0.95 : 0;
      v.vel.x = toPlayerX * lungeSpd;
      v.vel.z = toPlayerZ * lungeSpd;
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;
      v.pos.y = resolveBossSurfaceY(v.pos.x, v.pos.z, v.pos.y, buildings, combat.battleworldColliders);
      v.vel.y = 0;
      v.isGrounded = true;
      v.stridePhase += dt * 7.8;

      if (!v.attackFired && v.aiTimer <= 0.16) {
        v.attackFired = true;
        events.arcaneCastCount++;
        const meleeReach = 4.8 + v.scale * 1.65;
        if (horizDist <= meleeReach && Math.abs(player.pos.y - v.pos.y) <= 4.2) {
          const rageMult = v.bossId === 'world-breaker-hulk' ? 1 + (v.rage / 100) * 0.42 : 1.0;
          const dmg = Math.round(v.primaryDmg * rageMult);
          dealDirectBossHit(
            player,
            events,
            dmg,
            `${v.name}'s Heavy Strike`,
            toPlayerX * (14 + v.scale * 4.0),
            8.0 + v.scale * 1.6,
            toPlayerZ * (14 + v.scale * 4.0),
          );
        }
      }
    } else if (v.aiState === 'arcane-blink') {
      // STRICT TELEPORT WHITELIST: ONLY Doctor Doom, God Emperor Doom, and Scarlet Witch may ever blink!
      if (!canBossTeleport(v.bossId) || !v.canTeleport) {
        v.aiState = wantGrounded ? 'ground-stalk' : 'hover-strafe';
        v.aiTimer = 0.8;
        continue;
      }
      v.attackChargeNorm = 0.65;
      if (!v.attackFired && v.aiTimer <= 0.34) {
        v.attackFired = true;
        combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
        if (v.bossId === 'god-emperor-doom') {
          // Instant behind-the-back ambush teleport with brief telegraph before cosmic slam!
          const heroFwd = computeForwardDir(player.characterYaw);
          v.pos.x = player.pos.x - heroFwd.x * 5.2;
          v.pos.z = player.pos.z - heroFwd.z * 5.2;
          const bSurf = resolveBossSurfaceY(
            v.pos.x,
            v.pos.z,
            player.pos.y,
            buildings,
            combat.battleworldColliders,
          );
          v.pos.y = wantGrounded ? bSurf : Math.max(player.pos.y + 1.5, bSurf + 4.5);
          v.isGrounded = wantGrounded;
          v.ambushTelegraphTimer = 0.34;
          events.bannerText = 'GOD EMPEROR DOOM TELEPORT AMBUSH!';
        } else {
          const blinkAngle = v.strafeDir * 1.35 + v.homeOffsetAngle * 0.5;
          const cosA = Math.cos(blinkAngle);
          const sinA = Math.sin(blinkAngle);
          const rx = toPlayerX * cosA - toPlayerZ * sinA;
          const rz = toPlayerX * sinA + toPlayerZ * cosA;
          v.pos.x = player.pos.x - rx * 16;
          v.pos.z = player.pos.z - rz * 16;
          const blinkSurf = resolveBossSurfaceY(
            v.pos.x,
            v.pos.z,
            player.pos.y,
            buildings,
            combat.battleworldColliders,
          );
          v.pos.y = wantGrounded ? blinkSurf : Math.max(player.pos.y + 5.0, blinkSurf + v.minHoverAlt);
          v.isGrounded = wantGrounded;
          v.strafeDir = v.strafeDir === 1 ? -1 : 1;
        }
        combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
        events.blinkCount++;
      }
      if (v.ambushTelegraphTimer > 0) {
        v.ambushTelegraphTimer -= dt;
        if (v.ambushTelegraphTimer <= 0 && v.bossId === 'god-emperor-doom') {
          if (horizDist <= 7.8 && Math.abs(player.pos.y - v.pos.y) <= 5.0) {
            dealDirectBossHit(
              player,
              events,
              v.secondaryDmg,
              "God Emperor Doom's Ambush Strike",
              toPlayerX * 22,
              11.0,
              toPlayerZ * 22,
            );
          }
        }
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
      const idealRange = v.preferredRangeM;
      const radialErr = horizDist - idealRange;
      // Mysterio retreats faster if hero gets close!
      const radialMult = v.bossId === 'mysterio' && radialErr < 0 ? 1.45 : 0.88;
      const speed = Math.max(10, v.airSpeed);
      const climbBoost = v.aiState === 'rooftop-flank' ? 5.0 : 0;

      const targetVx =
        tangentX * speed + toPlayerX * Math.max(-16, Math.min(16, radialErr * radialMult));
      const targetVz =
        tangentZ * speed + toPlayerZ * Math.max(-16, Math.min(16, radialErr * radialMult));
      const targetVy = (idealHoverY + climbBoost - v.pos.y) * 2.6;

      const blend = 1 - Math.exp(-Math.max(3.5, v.airAccel) * dt);
      v.vel.x += (targetVx - v.vel.x) * blend;
      v.vel.y += (targetVy - v.vel.y) * blend;
      v.vel.z += (targetVz - v.vel.z) * blend;

      v.pos.x += v.vel.x * dt;
      v.pos.y = Math.max(surfaceY + 2.2, v.pos.y + v.vel.y * dt);
      v.pos.z += v.vel.z * dt;
    } else {
      // Telegraphed Attack Wind-Up Cast States (charge-primary | charge-secondary | charge-special | charge-ultimate)
      const slot: AttackSlot =
        v.aiState === 'charge-primary'
          ? 'primary'
          : v.aiState === 'charge-secondary'
            ? 'secondary'
            : v.aiState === 'charge-special'
              ? 'special'
              : 'ultimate';
      const totalCast = slot === 'ultimate' ? 0.9 : slot === 'special' ? 0.72 : 0.56;
      v.attackChargeNorm = Math.min(1, Math.max(0.18, 1 - v.aiTimer / totalCast));
      v.vel.x *= Math.exp(-6 * dt);
      v.vel.z *= Math.exp(-6 * dt);
      v.pos.x += v.vel.x * dt;
      v.pos.z += v.vel.z * dt;

      if (wantGrounded) {
        const nextSurf = resolveBossSurfaceY(
          v.pos.x,
          v.pos.z,
          v.pos.y,
          buildings,
          combat.battleworldColliders,
        );
        v.pos.y = Math.max(nextSurf, v.pos.y + (nextSurf - v.pos.y) * (1 - Math.exp(-8 * dt)));
        v.isGrounded = v.pos.y <= nextSurf + 0.25;
      } else {
        v.isGrounded = false;
        v.vel.y = (idealHoverY - v.pos.y) * 2.0;
        v.pos.y = Math.max(surfaceY + 2.2, v.pos.y + v.vel.y * dt);
      }

      if (!v.attackFired && v.aiTimer <= 0.16) {
        v.attackFired = true;
        executeBossMovePayload(v, slot, combat, player, events, buildings);
      }
    }

    if (v.aiTimer <= 0) {
      if (v.aiState === 'block-stance') {
        // Raised guard ALWAYS flows into a 0.45s telegraphed counter-strike!
        v.aiState = 'counter-strike';
        v.aiTimer = 0.45;
        v.activeAttackLabel = 'COUNTER-STRIKE';
        v.attackFired = false;
        v.attackChargeNorm = 0.96;
        v.counterTelegraphTimer = 0.28;
        v.leapAirborne = false;
      } else {
        const next = pickBossNextAction(v, combat, horizDist, wantGrounded, simTime);
        v.aiState = next.state;
        v.aiTimer = next.duration;
        v.activeAttackLabel = next.label;
        v.attackFired = false;
        v.attackChargeNorm = 0;
        v.leapAirborne = false;
        if (next.state === 'hover-strafe' && Math.sin(simTime * 3.1 + v.hoverPhase) > 0.2) {
          v.strafeDir = v.strafeDir === 1 ? -1 : 1;
        }
      }
    }
  }

  // Step all active pooled projectiles (<= 40)
  stepProjectiles(combat, player, dt, abilityStats, events, buildings);

  // Sync Stage 11 focused boss & live remaining count for clean HUD readability
  if (combat.active && combat.isFinalAllTenWave && aliveMainBosses > 0) {
    const focused = getFocusedBossEntity(combat, player.pos);
    if (focused) {
      combat.focusedBossEntityId = focused.id;
      combat.activeBossId = focused.bossId;
      combat.activeBossTier = focused.tier;
      combat.activeBossDifficulty = focused.difficulty;
      combat.activeBossName = focused.name;
      combat.activeBossAccent = focused.color;
    }
    combat.bossStatusAlert = `FINAL GAUNTLET: ${aliveMainBosses} / ${combat.totalBossesInEncounter} REMAINING`;
  }

  // Check encounter victory — automatically cleans up summons, decoys, & restores normal Dhaka from Battleworld!
  if (combat.active && aliveRealVillains === 0) {
    const clearedWave = combat.wave;
    const wasFinalWave = combat.isFinalAllTenWave;
    const clearedStage = combat.gauntletStage;
    const defeatedBossId = wasFinalWave ? null : combat.activeBossId;
    const defeatedBossName = combat.activeBossName || 'BOSS';
    const bwChanged = clearBattleworld(combat);
    combat.active = false;
    combat.isFinalAllTenWave = false;
    combat.totalBossesInEncounter = 0;
    combat.focusedBossEntityId = null;
    combat.wavesCleared += 1;
    combat.villains = [];
    combat.projectiles = [];
    combat.illusionFogTimer = 0;
    combat.telekinesisActive = false;
    combat.telekinesisCasterId = null;
    combat.playerSnareTimer = 0;
    combat.bossStatusAlert = null;

    events.waveCleared = clearedWave;
    events.bossDefeatedId = defeatedBossId;
    events.battleworldChanged = events.battleworldChanged || bwChanged;
    events.coinsRewarded = combat.activeRewardCoins || 190;
    events.xpRewarded = combat.activeRewardXp || 160;

    if (wasFinalWave) {
      // Stage 11 All-10 Victory -> big celebration, reset gauntlet cleanly to Stage 1 (Mysterio)!
      combat.gauntletStage = 1;
      combat.gauntletCycle += 1;
      combat.nextSpawnTimer = 18;
      events.gauntletCompleted = true;
      events.bannerText = 'DHAKA SAVED — GAUNTLET COMPLETE!';
    } else {
      // Stages 1..10 Victory -> advance to next sequential stage (Stage 10 -> Stage 11 All-10)
      const nextStage = Math.min(GAUNTLET_FINAL_STAGE, Math.max(1, clearedStage) + 1);
      combat.gauntletStage = nextStage;
      // Natural breathing pause: ~12s before Stage 11 All-10 Finale, 14–18s between solo Stages 1–10
      combat.nextSpawnTimer =
        nextStage === GAUNTLET_FINAL_STAGE
          ? 12
          : Number((14 + ((clearedStage * 1.7) % 4)).toFixed(1));
      events.bannerText = `${defeatedBossName} DEFEATED! +${events.coinsRewarded} COINS`;
    }
  }

  return events;
}
