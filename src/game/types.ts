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

export interface PlayerProgress {
  level: number;
  xp: number;
  unlockedRadiusKm: number;
  coins: number;
  ownedSkins: SkinId[];
  equippedSkinId: SkinId;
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
}

export interface LiveTrainMapPoint {
  id: string;
  lat: number;
  lng: number;
  dir: -1 | 1;
  speedKmh: number;
  label: string;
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
  grounded: boolean;
  inWater: boolean;
  wallClimbing: boolean;
  wallRunMode: 'none' | 'vertical' | 'horizontal';
  wallNormal: Vec3;
  swinging: boolean;
  diving: boolean;
  sprinting: boolean;
  /** True while holding Left Click to brace and stop an oncoming Metro train or street vehicle. */
  stoppingActive: boolean;
  /** Target currently being braked by superhero stopping power. */
  stoppingTargetKind: 'none' | 'train' | 'vehicle';
  /** 0..1 visual intensity of braking strain against oncoming train/vehicle. */
  stoppingIntensity: number;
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
  /** Hold Left Mouse Click (or mobile STOP button) to brace and stop oncoming Metro trains / vehicles. */
  stopHeld?: boolean;
  snapCameraJustPressed: boolean;
}

export interface HudSnapshot {
  speedKmh: number;
  altitudeM: number;
  swinging: boolean;
  diving: boolean;
  inWater: boolean;
  knockbackActive: boolean;
  stoppingActive: boolean;
  stoppingTargetKind: 'none' | 'train' | 'vehicle';
  stoppingPrompt: string | null;
  wallClimbing: boolean;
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
  xpGainText: string | null;
  coinGainText: string | null;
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
