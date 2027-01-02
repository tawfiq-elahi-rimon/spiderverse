export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type SkyPresetId = 'day' | 'sunset' | 'night';

export type CourseId = 'freeroam' | 'metroRun' | 'custom';

export type GraphicsQuality = 'high' | 'medium' | 'low';

export type SkinId =
  | 'skyline-runner'
  | 'shadow-vector'
  | 'aero-striker'
  | 'eclipse-pulse'
  | 'solar-apex';

export interface SkinDefinition {
  id: SkinId;
  name: string;
  tierLabel: string;
  cost: number;
  tagline: string;
  visorType: 'visor' | 'lenses' | 'strip';
  swatches: [string, string, string];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  trimColor: string;
  emissiveColor: string;
  emissiveIntensity: number;
  armorMetalness: number;
  armorRoughness: number;
  suitRoughness: number;
  suitMetalness: number;
  hasUtilityBelt: boolean;
  hasHeavyArmorPlates: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface MetroStation {
  id: string;
  name: string;
  bnName: string;
  lat: number;
  lng: number;
  x: number;
  z: number;
  deckY: number;
  roofY: number;
  corridorYaw: number;
  unlockLevel: number;
}

export interface UnlockMilestone {
  level: number;
  xpRequired: number;
  radiusM: number;
  title: string;
  northUnlock: string;
  southUnlock: string;
  eastWestSummary: string;
}

export type AbilityKey = 'maxHealth' | 'meleePower' | 'webMastery' | 'strengthAgility';

export interface AbilityLevels {
  maxHealth: number; // 1..20
  meleePower: number; // 1..20
  webMastery: number; // 1..20
  strengthAgility: number; // 1..20
}

export type BossId =
  | 'mysterio'
  | 'green-goblin'
  | 'red-skull'
  | 'ultron'
  | 'hela'
  | 'world-breaker-hulk'
  | 'thanos'
  | 'scarlet-witch'
  | 'dr-doom'
  | 'god-emperor-doom';

export type BossLocomotion = 'ground' | 'hybrid' | 'air';

export type BossThreatClass =
  | 'Super Human'
  | 'City / Country'
  | 'Global'
  | 'Planetary'
  | 'Cosmic / Universal'
  | 'Multiverse'
  | 'Reality / Divine';

export interface PlayerProgress {
  level: number;
  xp: number;
  unlockedRadiusKm: number;
  coins: number;
  ownedSkins: SkinId[];
  equippedSkinId: SkinId;
  abilities: AbilityLevels;
  spentSkillPoints: number;
  defeatedBossIds: BossId[];
}

export interface BuildingBox {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  /** Optional bottom elevation (defaults to 0) for hollow elevated structures like Metro station canopies & concourses. */
  baseY?: number;
  /** Collider for a hand-built model; skipped by the procedural building renderer. */
  landmark?: boolean;
  /** Optional Y-axis rotation in radians for corridor-aligned Metro station colliders. */
  rotY?: number;
  style: 'residential' | 'commercial' | 'glassTower' | 'metroStation' | 'metroPier';
  paletteIndex: number;
  hasWaterTank: boolean;
  hasRoofHouse: boolean;
  hasShopfront: boolean;
  shopIndex: number;
  unlockLevel: number;
  neighborhood:
    | 'shewrapara'
    | 'westShewrapara'
    | 'kazipara'
    | 'mirpur10'
    | 'agargaon'
    | 'bijoySarani'
    | 'pirerbagh'
    | 'monipur'
    | 'kalyanpur'
    | 'ibrahimpur'
    | 'tejgaon';
}

export interface VehicleCollider {
  id: string;
  kind: 'bus' | 'cng' | 'car' | 'rickshaw' | 'bike';
  x: number;
  y: number;
  z: number;
  halfW: number;
  halfH: number;
  halfL: number;
  vx: number;
  vz: number;
  speed: number;
  /** Unit forward direction X along the curved/diagonal Dhaka corridor. */
  dirX?: number;
  /** Unit forward direction Z along the curved/diagonal Dhaka corridor. */
  dirZ?: number;
}

export interface TrainCollider {
  id: string;
  x: number;
  y: number; // deck floor y (~14.32)
  z: number;
  halfW: number; // ~1.65
  height: number; // ~4.1
  halfL: number; // ~52 (6 coaches)
  vx: number;
  vz: number;
  speed: number;
  dir: -1 | 1;
  /** Unit forward direction X along the curved/diagonal MRT-6 corridor. */
  dirX?: number;
  /** Unit forward direction Z along the curved/diagonal MRT-6 corridor. */
  dirZ?: number;
}

export interface LiveTrainMapPoint {
  id: string;
  lat: number;
  lng: number;
  dir: -1 | 1;
  speedKmh: number;
  label: string;
}

export interface BossMapPoint {
  id: string;
  kind: 'doom' | 'witch' | 'decoy' | 'drone' | 'undead' | 'doombot';
  bossId?: BossId;
  tier?: number;
  label: string;
  lat: number;
  lng: number;
  hp: number;
  maxHp: number;
  webbed: boolean;
}

export interface BossScreenIndicator {
  id: string;
  kind: 'doom' | 'witch' | 'decoy' | 'drone' | 'undead' | 'doombot';
  bossId?: BossId;
  tier?: number;
  name: string;
  color: string;
  hp: number;
  maxHp: number;
  webbed: boolean;
  screenX: number; // 0..100
  screenY: number; // 0..100
  inFront: boolean;
  distanceM: number;
}

export interface Checkpoint {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  label?: string;
}

export interface CourseDefinition {
  id: CourseId;
  name: string;
  subtitle: string;
  startPos: Vec3;
  startYaw: number;
  checkpoints: Checkpoint[];
  parTimeSec: number;
}

export interface SwingAnchor {
  point: Vec3;
  buildingId: string;
  length: number;
  side: -1 | 1;
}

export interface PlayerSimState {
  pos: Vec3;
  vel: Vec3;
  /** Independent 360° camera orbit yaw (moved freely by mouse/touch look). */
  yaw: number;
  /** Character facing yaw (only rotates on WASD/swing/wall-run; stays still when idle so camera orbits to view front face!). */
  characterYaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  /** Brief invulnerability cooldown (s) after taking traffic/train/magic damage so hits feel gradual, never instant one-shot. */
  damageInvulnTimer: number;
  /** Seconds since last damage taken (enables out-of-combat HP recovery). */
  timeSinceDamage: number;
  grounded: boolean;
  inWater: boolean;
  /** Current local water depth in meters (0 on dry land, smooth 0..2.8m in Agargaon Lake). */
  waterDepthM: number;
  /** Water locomotion mode: dry, upright wading (<1.35m), or chest-level surface swimming (>=1.35m). */
  waterMode: 'dry' | 'wading' | 'swimming';
  /** High-Graphics-Only 0..1 suit wetness (strictly 0 on Medium/Low). */
  suitWetness: number;
  wallClimbing: boolean;
  wallRunMode: 'none' | 'vertical' | 'horizontal';
  /** True while holding Left Click to stick/cling firmly onto any building wall (zero gravity/sliding). */
  wallClinging: boolean;
  wallNormal: Vec3;
  swinging: boolean;
  diving: boolean;
  sprinting: boolean;
  /** True while holding Left Click to brace and stop an oncoming Metro train or street vehicle. */
  stoppingActive: boolean;
  /** True while holding Left Click + W/ArrowUp to push a stopped Metro train or vehicle forward. */
  pushingActive: boolean;
  /** Target currently being braked/pushed by superhero stopping power. */
  stoppingTargetKind: 'none' | 'train' | 'vehicle';
  /** 0..1 visual intensity of braking/pushing strain against oncoming train/vehicle. */
  stoppingIntensity: number;
  /** Active melee combat combo step (0 = none, 1 = left jab, 2 = right cross, 3 = spinning kick, 4 = flying kick/uppercut, 5 = super power punch). */
  meleeComboStep: number;
  /** Remaining visual/active timer (s) of current melee strike pose. */
  meleeAnimTimer: number;
  /** 0..1 normalized charge progress for the 3.0s Charged Heavy Power Punch. */
  meleeChargeNorm: number;
  /** True once Left-Click charge reaches 3.0s MAX CHARGE. */
  meleeChargeFull: boolean;
  /** Remaining visual timer (s) of right-click web-shooter blast pose. */
  webShootAnimTimer: number;
  steerBank: number;
  knockbackTimer: number;
  knockbackStrength: number;
  /** Remaining duration (s) of Stage 1 pinned/carried-on-bumper state after an unblocked Metro train hit. */
  trainCarryTimer: number;
  /** Active Metro train ID carrying the hero on its front bumper during Stage 1 impact. */
  trainCarryId: string | null;
  /** Side deflection direction (-1 left / +1 right) for Stage 2 launch off the train bumper. */
  trainCarrySide: -1 | 1;
  anchor: SwingAnchor | null;
  candidateAnchor: SwingAnchor | null;
  coyoteTimer: number;
  jumpBufferTimer: number;
  zipCooldown: number;
  airTime: number;
  trickTimer: number;
  swingChain: number;
  lastSwingReleaseTime: number;
  topSpeedKmh: number;
  totalDistance: number;
  stridePhase: number;
  squashY: number;
  cameraTrauma: number;
  distanceFromCenter: number;
  nearBoundary: boolean;
}

export interface InputSnapshot {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  moveAxisX: number;
  moveAxisZ: number;
  sprint: boolean;
  walk: boolean;
  swingHeld: boolean;
  swingJustPressed: boolean;
  swingJustReleased: boolean;
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  diveHeld: boolean;
  /** Hold Left Mouse Click (or mobile STOP button) to brace/stop/push trains & vehicles OR cling to walls. */
  stopHeld?: boolean;
  /** True on the frame Left Mouse Click was pressed (for melee combos when near enemies). */
  attackJustPressed?: boolean;
  /** True on the frame Left Mouse Click was released after holding for a charged strike. */
  attackJustReleased?: boolean;
  /** Duration (s) Left Mouse Click was held when released. */
  attackChargeSec?: number;
  /** True on the frame Right Mouse Click was pressed (for web-shooter stun blast). */
  webShotJustPressed?: boolean;
  snapCameraJustPressed: boolean;
}

export interface HudSnapshot {
  speedKmh: number;
  altitudeM: number;
  hp: number;
  maxHp: number;
  damageFlash: number; // 0..1
  swinging: boolean;
  diving: boolean;
  inWater: boolean;
  knockbackActive: boolean;
  stoppingActive: boolean;
  pushingActive: boolean;
  stoppingTargetKind: 'none' | 'train' | 'vehicle';
  stoppingPrompt: string | null;
  wallClimbing: boolean;
  wallClinging: boolean;
  wallRunMode: 'none' | 'vertical' | 'horizontal';
  grounded: boolean;
  swingChain: number;
  checkpointIndex: number;
  totalCheckpoints: number;
  nextCheckpointDist: number;
  elapsedSec: number;
  bestTimeSec: number | null;
  topSpeedKmh: number;
  hasCandidateAnchor: boolean;
  anchorScreenX: number | null;
  anchorScreenY: number | null;
  checkpointScreenX: number | null;
  checkpointScreenY: number | null;
  checkpointInFront: boolean;
  playerX: number;
  playerZ: number;
  playerLat: number;
  playerLng: number;
  playerYaw: number;
  distanceFromCenterM: number;
  unlockedRadiusM: number;
  nearBoundary: boolean;
  boundaryNotice: string;
  neighborhoodLabel: string;
  liveTrains: LiveTrainMapPoint[];
  courseId: CourseId;
  courseName: string;
  momentumNorm: number;
  actionBanner: string | null;
  pointerLocked: boolean;
  playerLevel: number;
  playerXp: number;
  nextLevelXp: number;
  playerCoins: number;
  equippedSkinId: SkinId;
  abilities: AbilityLevels;
  availableSkillPoints: number;
  xpGainText: string | null;
  coinGainText: string | null;
  /** Boss & Villain encounter live HUD state */
  bossActive: boolean;
  bossId: BossId | null;
  bossTier: number;
  bossDifficulty: number;
  bossThreatClass: BossThreatClass | null;
  bossGrounded: boolean;
  bossAccentColor: string;
  bossWave: number;
  gauntletStage: number; // 1..10 solo stages, 11 = Final All-10 Wave
  gauntletCycle: number;
  isFinalAllTenWave: boolean;
  remainingBossesInEncounter: number;
  totalBossesInEncounter: number;
  nextBossSpawnSec: number;
  bossTitle: string;
  bossHp: number;
  bossMaxHp: number;
  bossWebbedSec: number;
  bossRage: number; // 0..100 (World Breaker Hulk)
  bossForceFieldPct: number; // 0..100 (Scarlet Witch / Dr. Doom / God Emperor Doom)
  bossIllusionActive: boolean; // Mysterio illusion fog / clones active
  bossBattleworldActive: boolean; // God Emperor Doom reality shift active
  bossTelekinesisActive: boolean; // Scarlet Witch lifting Spider-Man
  bossStatusAlert: string | null;
  playerSnared: boolean;
  witchesAlive: number;
  witchesTotal: number;
  bossMarkers: BossMapPoint[];
  bossIndicators: BossScreenIndicator[];
  defeatedBossIds: BossId[];
  webBlastCooldownNorm: number; // 0 = ready, 1 = just fired
  combatComboCount: number;
  /** 0..1 radial charge arc progress beside crosshair (0 during quick taps). */
  meleeChargeNorm: number;
  /** True when 3.0s Super Power Punch is fully charged (gold/cyan flash). */
  meleeChargeFull: boolean;
  waterMode: 'dry' | 'wading' | 'swimming';
  suitWetness: number;
}

export interface DefeatSummary {
  cause: string;
  survivalSec: number;
  wavesCleared: number;
  villainsDefeated: number;
  topSpeedKmh: number;
  coinsEarned: number;
}

export interface RunSummary {
  courseId: CourseId;
  courseName: string;
  clearTimeSec: number;
  bestTimeSec: number;
  isNewRecord: boolean;
  topSpeedKmh: number;
  checkpointsHit: number;
  totalCheckpoints: number;
  parTimeSec: number;
}

