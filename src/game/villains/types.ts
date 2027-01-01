import type { BossId, BossLocomotion, BossThreatClass, BuildingBox, Vec3 } from '../types';
import type { WitchVariant } from '../villainModels';

export type VillainKind = 'doom' | 'witch' | 'decoy' | 'drone' | 'undead' | 'doombot';

export type AttackSlot = 'primary' | 'secondary' | 'special' | 'ultimate';

export type BossAttackVisualStyle =
  | 'orb'
  | 'beam'
  | 'bomb'
  | 'grenade'
  | 'blade'
  | 'shockwave'
  | 'pillar'
  | 'smoke'
  | 'snare'
  | 'gravity-pulse'
  | 'web-blast';

export type VillainAiState =
  | 'ground-stalk'
  | 'ground-melee'
  | 'ballistic-leap'
  | 'hover-strafe'
  | 'rooftop-flank'
  | 'arcane-blink'
  | 'glider-swoop'
  | 'aerial-bombardment'
  | 'tactical-dodge'
  | 'counter-stance'
  | 'block-stance'
  | 'counter-strike'
  | 'self-repair'
  | 'grab-throw'
  | 'telekinetic-lift'
  | 'bull-rush'
  | 'charge-primary'
  | 'charge-secondary'
  | 'charge-special'
  | 'charge-ultimate'
  | 'staggered';

export interface BossMoveSpec {
  slot: AttackSlot;
  name: string;
  kind: 'melee' | 'ranged' | 'special' | 'ultimate';
  summary: string;
  cooldownSec: number;
  windupSec: number;
}

export interface BossFlightProfile {
  canFly: boolean;
  canGround: boolean;
  canSuperJump: boolean;
  canTeleport: boolean;
  walkSpeed: number;
  airSpeed: number;
  airAccel: number;
  minHoverAlt: number;
  maxHoverAlt: number;
  preferredRangeM: number;
}

export interface BossDefinition {
  id: BossId;
  tier: number; // 1..10
  difficulty: number; // 10..100
  name: string;
  alias: string;
  title: string;
  threatClass: BossThreatClass;
  unlockLevel: number;
  recommendedLevelLabel: string;
  visualColorLabel: string;
  locomotion: BossLocomotion;
  flight: BossFlightProfile;
  scale: number;
  baseHp: number;
  defense: number; // 0.04..0.42 damage mitigation factor scaled with level
  primaryDmg: number;
  secondaryDmg: number;
  specialDmg: number;
  ultimateDmg: number;
  // Backward-compatible aliases kept in sync with primary/secondary/ultimate
  lightDmg: number;
  heavyDmg: number;
  ultDmg: number;
  walkSpeed: number;
  airSpeed: number;
  webResist: number;
  coinReward: number;
  xpReward: number;
  accentColor: string;
  secondaryColor: string;
  energyColor: string;
  summonsWitchesOnWave2?: boolean;
  canSpawnDecoys?: boolean;
  canBallisticLeap?: boolean;
  usesGliderWhenAirborne?: boolean;
  hasRageMeter?: boolean;
  hasForceField?: boolean;
  hasBattleworld?: boolean;
  moves: [BossMoveSpec, BossMoveSpec, BossMoveSpec, BossMoveSpec];
}

export interface ScaledBossStats {
  maxHp: number;
  defense: number;
  primaryDmg: number;
  secondaryDmg: number;
  specialDmg: number;
  ultimateDmg: number;
  lightDmg: number;
  heavyDmg: number;
  ultDmg: number;
  attackCadenceMult: number;
  coinReward: number;
  xpReward: number;
}

export interface VillainSimState {
  id: string;
  kind: VillainKind;
  bossId: BossId;
  tier: number;
  difficulty: number;
  name: string;
  variant?: WitchVariant;
  color: string;
  energyColor: string;
  locomotion: BossLocomotion;
  canFly: boolean;
  canSuperJump: boolean;
  canTeleport: boolean;
  scale: number;
  walkSpeed: number;
  airSpeed: number;
  airAccel: number;
  minHoverAlt: number;
  maxHoverAlt: number;
  preferredRangeM: number;
  defense: number;
  webResist: number;
  primaryDmg: number;
  secondaryDmg: number;
  specialDmg: number;
  ultimateDmg: number;
  lightDmg: number;
  heavyDmg: number;
  ultDmg: number;
  usesGliderWhenAirborne: boolean;
  canBallisticLeap: boolean;
  canSpawnDecoys: boolean;
  isDecoy: boolean;
  isMinion: boolean;
  isGrounded: boolean;
  stridePhase: number;
  leapAirborne: boolean;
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
  activeAttackLabel: string | null;
  webbedTimer: number;
  hitFlashTimer: number;
  alive: boolean;
  deathRecorded?: boolean;
  strafeDir: -1 | 1;
  hoverPhase: number;
  homeOffsetAngle: number;
  /** Per-slot attack cooldown timers */
  cooldowns: Record<AttackSlot, number>;
  /** Boss-specific live mechanic fields */
  rage: number; // 0..100 (World Breaker Hulk)
  enraged: boolean; // Hela <40% HP / Hulk high rage
  forceFieldHp: number; // Scarlet Witch / Dr. Doom / God Emperor Doom shield HP
  forceFieldMaxHp: number;
  forceFieldTimer: number;
  counterStanceTimer: number; // Red Skull parry/counter window
  bodyTransferUsed: boolean; // Ultron 1-time consciousness transfer to drone
  recentPlayerMeleeHits: number; // Ultron adaptive protocol tracker
  recentPlayerWebHits: number; // Ultron adaptive protocol tracker
  adaptiveCounterMode: 'none' | 'anti-melee' | 'anti-web';
  techMagicPhase: 'tech' | 'magic'; // Dr. Doom dual AI mode
  repairInterrupted: boolean; // Ultron self-repair interruption state
  summonLifetime: number; // Auto-cleanup timer for temporary drones/clones/undead
  subStepTimer: number; // Multi-shot barrage / strafing timer
  subStepCount: number;
  chargeDirX: number;
  chargeDirZ: number;
  webBreakTimer: number; // Thanos / Hulk active web-break impulse
  ambushTelegraphTimer: number; // God Emperor Doom teleport behind-the-back telegraph
  smokeConcealTimer: number; // Mysterio smoke screen concealment
  /** Hardcore anti-stunlock consecutive player melee hit counter & cooldown */
  consecutiveMeleeHits: number;
  consecutiveHitResetTimer: number;
  blockCooldownTimer: number;
  counterTelegraphTimer: number;
}

export interface MagicProjectileSim {
  id: number;
  kind: 'fireball' | 'witch-bolt' | 'shockwave' | 'pillar' | 'web-blast' | 'smoke' | 'snare' | 'gravity-pulse';
  visualStyle: BossAttackVisualStyle;
  ownerId: string;
  ownerName: string;
  pos: Vec3;
  vel: Vec3;
  radius: number;
  maxRadius: number;
  blastRadius?: number;
  damage: number;
  age: number;
  maxAge: number;
  active: boolean;
  color: string;
  homingStrength?: number;
  gravity?: number;
  bouncesLeft?: number;
  pullPlayer?: boolean;
  snareSec?: number;
  liftImpulse?: number;
  knockbackForce?: number;
}

export interface BattleworldPlatform {
  id: string;
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  thickness: number;
  baseY: number;
  phase: number;
  hasMonolith: boolean;
}

export interface CombatSimState {
  wave: number;
  /** Universal sequential gauntlet stage: 1..10 (Mysterio..God Emperor Doom), 11 = Final All-10 Wave */
  gauntletStage: number;
  /** How many full 11-stage gauntlet cycles have been started (starts at 1) */
  gauntletCycle: number;
  /** True when Stage 11 (All 10 Villains Simultaneously) is currently active */
  isFinalAllTenWave: boolean;
  /** Total main bosses spawned in current encounter (1 for Stages 1-10, 10 for Stage 11) */
  totalBossesInEncounter: number;
  /** ID of the boss last damaged by the player for top-HUD focus during Stage 11 */
  focusedBossEntityId: string | null;
  active: boolean;
  activeBossId: BossId | null;
  activeBossTier: number;
  activeBossDifficulty: number;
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
  /** Real interactive battlefield states */
  illusionFogTimer: number; // Mysterio arena green holographic distortion
  battleworldActive: boolean; // God Emperor Doom skybox + floating platforms active
  battleworldCenter: Vec3;
  battleworldPlatforms: BattleworldPlatform[];
  battleworldColliders: BuildingBox[];
  /** Scarlet Witch real telekinetic lift state manipulating Spider-Man physics */
  telekinesisActive: boolean;
  telekinesisTimer: number;
  telekinesisCooldown: number;
  telekinesisTargetPos: Vec3;
  telekinesisCasterId: string | null;
  /** Hulk / Thanos grab-and-throw restraint */
  playerSnareTimer: number;
  /** Latest telegraph / special alert for HUD */
  bossStatusAlert: string | null;
}

export interface CombatStepEvents {
  waveSpawned: number | null;
  bossSpawnedId: BossId | null;
  finalWaveSpawned: boolean;
  waveCleared: number | null;
  bossDefeatedId: BossId | null;
  defeatedBossIdsThisStep: BossId[];
  gauntletCompleted: boolean;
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
  battleworldChanged: boolean;
}

export interface MeleeAttackResult {
  hit: boolean;
  targetId: string | null;
  targetName: string | null;
  damageDealt: number;
  comboStep: number;
  targetDefeated: boolean;
  wasDecoy: boolean;
  wasCountered: boolean;
  wasShieldBlocked: boolean;
  wasGuardBlocked?: boolean;
  wasGuardBroken?: boolean;
  chargeTier?: 'quick-tap' | 'partial-heavy' | 'super-power-punch';
  hitPos: Vec3 | null;
  bannerOverride?: string;
}
