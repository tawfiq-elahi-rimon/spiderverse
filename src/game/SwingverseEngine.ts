import * as THREE from 'three';
import {
  createAAAParticleSystem,
  type AAAParticleSystem,
  type ParticlePoolStats,
} from './aaaParticles';
import { runwayToWorld } from './airfield';
import { SwingAudio } from './audio';
import { createAviation, type Aviation } from './aviation';
import {
  GAUNTLET_SOLO_STAGES,
  getBossById,
  isValidBossId,
} from './bossRoster';
import { ChunkStreamer, type StreamingStats } from './chunkStreaming';
import { buildCheckpointBeacons, buildCityScene, type CityVisuals } from './cityBuilder';
import {
  getGraphicsConfig,
  loadGraphicsQuality,
  saveGraphicsQuality,
  type GraphicsQualityConfig,
} from './graphicsConfig';
import {
  buildWebBarrageAnchorLayout,
  CHARGE_FULL_DURATION_SEC,
  clampCameraAboveWater,
  computeChargeMeterNorm,
  computeSimulationDelta,
  isSimulationFrozen,
  updateSuitWetness,
} from './gameplayUpgrades';
import { computeAtmosphericFogRange } from './skylineLighting';
import {
  CombatVisualSystem,
  createCombatSimState,
  firePlayerWebBlast,
  getFocusedBossEntity,
  performPlayerMeleeAttack,
  spawnBossEncounter,
  spawnFinalGauntletWave,
  spawnNextGauntletStage,
  stepCombatSimulation,
  type CombatSimState,
} from './combatSystem';
import {
  AGARGAON_LAKE,
  BUILTIN_COURSES,
  SKY_PRESETS,
  TEJGAON_RUNWAY,
  createCustomCourse,
  generateCityBuildings,
  getCorridorCenterX,
  getDhakaNeighborhoodName,
  isInsideWater,
  loadBestTimes,
  saveBestTime,
  worldToLatLng,
} from './courses';
import {
  computeForwardDir,
  computeRightDir,
  createInitialPlayerState,
  stepPlayerSimulation,
  vecLength,
} from './physics';
import {
  addXpAndCoins,
  equipSkin as applyEquipSkin,
  getAbilityStats,
  getAvailableSkillPoints,
  getBoundaryLockNotice,
  getUnlockedMilestone,
  getUnlockedRadiusM,
  getXpForNextLevel,
  loadPlayerProgress,
  markBossDefeated,
  purchaseSkin as applyPurchaseSkin,
  savePlayerProgress,
  upgradeAbility as applyUpgradeAbility,
} from './progression';
import {
  createPlanarWaterSystem,
  type PlanarWaterStats,
  type PlanarWaterSystem,
} from './planarWater';
import {
  computeKineticFov,
  createPostProcessingPipeline,
  dampFov,
  FOV_BASE,
  FOV_TITLE,
  getFilmicExposureForMood,
  MOTION_BLUR_KICK_DURATION_SEC,
  shouldUpdateFovProjection,
  type PostProcessingPipeline,
  type PostProcessingState,
} from './postProcessing';
import {
  applyShadowQualityToLight,
  computeShadowDiscState,
  computeTexelSnappedShadowPose,
  type ActiveShadowConfig,
  type ShadowDiscState,
} from './shadowSystem';
import { createSkyEnvironmentSystem, type SkyEnvironmentSystem } from './skyEnvironment';
import { createSpiderManRig, type SpiderManRig } from './spidermanModel';
import {
  syncSubsurfaceGraphicsConfig,
  syncSubsurfaceSkyMood,
  syncSubsurfaceSunDirection,
} from './subsurfaceRim';
import { createContactShadowTexture } from './textures';
import { createDhakaTrafficSystem, type DhakaTrafficSystem } from './trafficSystem';
import { createSunbeamCluster, type SunbeamClusterSystem } from './volumetricLight';
import type {
  AbilityKey,
  BossId,
  BossMapPoint,
  BossScreenIndicator,
  BuildingBox,
  Checkpoint,
  CourseDefinition,
  CourseId,
  DefeatSummary,
  GamePhase,
  GraphicsQuality,
  HudSnapshot,
  InputSnapshot,
  PlayerProgress,
  PlayerSimState,
  RunSummary,
  SkinId,
  SkyPresetId,
} from './types';

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onCourseComplete: (summary: RunSummary) => void;
  onPlayerDefeated: (summary: DefeatSummary) => void;
  onPhaseRequest: (phase: GamePhase) => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class SwingverseEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private skyEnv: SkyEnvironmentSystem;
  private _sunDir = new THREE.Vector3(0.4, 0.7, -0.5);
  private _bgColor = new THREE.Color(0xdcf0fd);

  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;

  private buildings: BuildingBox[];
  private chunkStreamer: ChunkStreamer;
  private atmosphereMode: 'normal' | 'battleworld' | 'illusion' = 'normal';
  private cityVisuals: CityVisuals;
  private planarWater: PlanarWaterSystem;
  private traffic: DhakaTrafficSystem;
  private aviation: Aviation;
  private airfieldBounds = new THREE.Box3();
  private combatVisuals: CombatVisualSystem;
  private spiderMan: SpiderManRig;
  private shadowDisc: THREE.Mesh;
  private shadowDiscMat: THREE.MeshBasicMaterial;
  private activeShadowConfig: ActiveShadowConfig = {
    shadowsActive: false,
    effectiveMapSize: 0,
    frustumHalfSize: 0,
    lightDist: 250,
  };
  private readonly _shadowDiscState: ShadowDiscState = { visible: false, opacity: 0, scale: 1 };

  // Dynamic glowing twin-strand web line + luminous 3D beam + anchor spark + 16-strand MRT-6 train-stopping web barrage
  private webLineA: THREE.Line;
  private webLineB: THREE.Line;
  private webBeam: THREE.Mesh;
  private webPosA: Float32Array;
  private webPosB: Float32Array;
  private anchorRing: THREE.Mesh;
  private readonly barrageLayout = buildWebBarrageAnchorLayout(16);
  private barrageMaterial: THREE.LineBasicMaterial;
  private barrageStrands: Array<{ line: THREE.Line; positions: Float32Array }> = [];

  // Checkpoint beacons
  private checkpointRoot: THREE.Group;
  private checkpointCleanup: (() => void) | null = null;
  private checkpointGroups: THREE.Group[] = [];

  // Unified pooled AAA soft-sprite particle system (zero GC, zero extra lights)
  private aaaParticles: AAAParticleSystem;
  private sunbeams: SunbeamClusterSystem;
  private postProcessing: PostProcessingPipeline;
  private airbornePeakY = 0;
  private prevSwinging = false;
  private prevDiving = false;
  private motionBlurKickTimer = 0;

  // Audio
  public audio: SwingAudio;

  // Simulation state
  private phase: GamePhase = 'title';
  private skyPresetId: SkyPresetId = (() => {
    if (typeof window !== 'undefined') {
      const s = new URLSearchParams(window.location.search).get('sky');
      if (s === 'day' || s === 'sunset' || s === 'night') return s;
    }
    return 'day';
  })();
  private graphicsQuality: GraphicsQuality = loadGraphicsQuality();
  private graphicsConfig: GraphicsQualityConfig = getGraphicsConfig(this.graphicsQuality);
  private course: CourseDefinition = BUILTIN_COURSES.freeroam;
  private customCheckpoints: Checkpoint[] = [];
  private playerProgress: PlayerProgress = loadPlayerProgress();
  private unlockedRadiusM = getUnlockedRadiusM(this.playerProgress.level);
  private player: PlayerSimState;
  private combat: CombatSimState = createCombatSimState(14);
  private activeCheckpointIndex = 0;
  private raceElapsedSec = 0;
  private raceStarted = false;
  private runSurvivalSec = 0;
  private runCoinsEarned = 0;
  private damageFlash = 0;
  private lastDamageCause = 'Defeated in Dhaka';
  private simTime = 0;
  private hitstopTimer = 0;
  private actionBanner: string | null = null;
  private actionBannerTimer = 0;
  private stoppingPrompt: string | null = null;
  private xpGainText: string | null = null;
  private xpGainTimer = 0;
  private coinGainText: string | null = null;
  private coinGainTimer = 0;
  private metroRaceCooldown = 0;
  private wallRunXpAccum = 0;

  // 360° Camera & Pointer Lock state
  private camPos = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  private camPitch = 0.14;
  private titleHeroSpin = 0;
  private titleHeroSpinTarget = 0;
  private isDraggingCamera = false;
  private leftMouseHeld = false;
  private leftMouseHoldSec = 0;
  private attackJustPressedQueued = false;
  private attackJustReleasedQueued = false;
  private attackReleaseChargeSec = 0;
  private webShotJustPressedQueued = false;
  private waterRippleTimer = 0;
  private suitDripAccum = 0;
  private trainScreechTimer = 0;
  private pointerLocked = false;
  private ignoreNextPointerUnlock = false;
  private lastMouseClickTime = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Input tracking (keyboard + analog mobile joystick + touch actions)
  private keysHeld = new Set<string>();
  private justPressed = new Set<string>();
  private justReleased = new Set<string>();
  private touchMoveAxisX = 0;
  private touchMoveAxisZ = 0;
  private touchSwingHeld = false;
  private touchSprintHeld = false;
  private touchDiveHeld = false;
  private touchStopHeld = false;

  // Loop & lifecycle
  private frameId = 0;
  private lastNow = 0;
  private lastHudEmit = 0;
  private disposed = false;

  // Reusable scratch vectors
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.audio = new SwingAudio();
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth || window.innerWidth, 320);
    const height = Math.max(container.clientHeight || window.innerHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = getFilmicExposureForMood(this.skyPresetId);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'spiderverse-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = this._bgColor;
    this.scene.fog = new THREE.Fog('#7892ad', 320, 1500);

    // Procedural HDRI Atmospheric Sky Dome + Pre-Baked Cached PMREM Environment Cubemaps (Day/Sunset/Night/Battleworld)
    this.skyEnv = createSkyEnvironmentSystem(this.renderer, this.skyPresetId, this.graphicsConfig);
    this.scene.add(this.skyEnv.dome);

    this.camera = new THREE.PerspectiveCamera(FOV_BASE, width / height, 0.4, 2300);

    const supportsHalfFloat =
      this.renderer.capabilities.isWebGL2 &&
      Boolean(this.renderer.extensions.has('EXT_color_buffer_float'));

    // Modular EffectComposer post-processing pipeline (Selective Bloom + Radial Motion Blur + Color Grade + OutputPass)
    this.postProcessing = createPostProcessingPipeline(
      this.renderer,
      this.scene,
      this.camera,
      width,
      height,
      this.renderer.getPixelRatio(),
      supportsHalfFloat,
      this.skyPresetId,
    );

    // Warm Golden-Hour / Sunset / Daylight Dhaka Lighting Rig (zero extra WebGL lights)
    const preset = SKY_PRESETS[this.skyPresetId];
    this.hemiLight = new THREE.HemisphereLight(
      preset.hemiSkyColor,
      preset.hemiGroundColor,
      preset.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(preset.keyLightColor, preset.keyLightIntensity);
    this.keyLight.position.set(-240, 260, -140);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 1024;
    this.keyLight.shadow.mapSize.height = 1024;
    this.keyLight.shadow.camera.near = 20;
    this.keyLight.shadow.camera.far = 520;
    const d = 140;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(preset.rimLightColor, 0.78);
    this.rimLight.position.set(180, 195, 160);
    this.scene.add(this.rimLight);

    // Dhaka City World (Shewrapara Center, Begum Rokeya Sarani, 60-70 Story Skyscrapers, MRT-6 Viaduct)
    this.buildings = generateCityBuildings();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.cityVisuals = buildCityScene(this.buildings, maxAniso);
    this.chunkStreamer = new ChunkStreamer(this.cityVisuals.chunks);
    this.cityVisuals.setUnlockedRadius(this.unlockedRadiusM, this.playerProgress.level);
    this.scene.add(this.cityVisuals.group);

    // Real-Time Fresnel Planar Mirror Reflection Water on Agargaon Lake (strict 750m + frustum + High quality gated)
    this.planarWater = createPlanarWaterSystem(
      this.cityVisuals.pbr.waterNormal,
      this.isSoftwareGl,
      supportsHalfFloat,
    );
    this.scene.add(this.planarWater.mesh);

    // Lively Bangladeshi Street Traffic along Begum Rokeya Sarani
    this.traffic = createDhakaTrafficSystem(this.cityVisuals.pbr);
    this.scene.add(this.traffic.group);

    // Unified Pooled AAA Soft-Sprite Particle Engine (wind streaks, sparks, web mist, water spray, smoke & contrails)
    this.aaaParticles = createAAAParticleSystem(this.graphicsConfig.particleScale);
    this.scene.add(this.aaaParticles.group);

    // Old Tejgaon Airfield (Apron, Taxiways, 4 H Helipads, Parked Planes & Helis) + Dhaka Skies Aviation
    this.aviation = createAviation(this.buildings, Math.random, this.cityVisuals.pbr, this.aaaParticles);
    this.scene.add(this.aviation.group);
    const runwayHalf = Math.max(TEJGAON_RUNWAY.width, TEJGAON_RUNWAY.length) * 0.58;
    this.airfieldBounds.set(
      new THREE.Vector3(TEJGAON_RUNWAY.centerX - runwayHalf, -4, TEJGAON_RUNWAY.centerZ - runwayHalf),
      new THREE.Vector3(TEJGAON_RUNWAY.centerX + runwayHalf, 48, TEJGAON_RUNWAY.centerZ + runwayHalf),
    );

    // Dr. Doom & 3 Latverian Witches Boss Encounter Visuals (0 extra WebGL lights!)
    this.combatVisuals = new CombatVisualSystem(this.aaaParticles);
    this.scene.add(this.combatVisuals.group);

    // Atmospheric diagonal sunbeam god-ray shafts between Dhaka skyscrapers (0 extra WebGL lights!)
    this.sunbeams = createSunbeamCluster();
    this.scene.add(this.sunbeams.group);

    // Apply Crisp Dhaka Daylight (or Sunset / Night) Sky & Lighting Mood + Saved AAA Graphics Preset
    this.applySkyPreset(this.skyPresetId);
    this.applyGraphicsPreset(this.graphicsQuality, false);

    // Sculpted Articulated 5-Skin Athletic Hero Rig + Grounding Contact Shadow Disc
    this.spiderMan = createSpiderManRig(this.playerProgress.equippedSkinId);
    this.scene.add(this.spiderMan.root);

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.56,
    });
    this.shadowDiscMat = shadowMat;
    this.shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(1.85, 20), shadowMat);
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.receiveShadow = false;
    this.shadowDisc.castShadow = false;
    this.scene.add(this.shadowDisc);

    // Crisp Glowing Twin-Strand Web Line + 3D Core Silk Beam
    const segs = 14;
    this.webPosA = new Float32Array((segs + 1) * 3);
    this.webPosB = new Float32Array((segs + 1) * 3);
    const geoA = new THREE.BufferGeometry();
    geoA.setAttribute('position', new THREE.BufferAttribute(this.webPosA, 3));
    const geoB = new THREE.BufferGeometry();
    geoB.setAttribute('position', new THREE.BufferAttribute(this.webPosB, 3));

    const matA = new THREE.LineBasicMaterial({ color: 0xf8fcff });
    const matB = new THREE.LineBasicMaterial({
      color: 0xd6efff,
      transparent: true,
      opacity: 0.78,
    });
    this.webLineA = new THREE.Line(geoA, matA);
    this.webLineB = new THREE.Line(geoB, matB);
    this.webLineA.frustumCulled = false;
    this.webLineB.frustumCulled = false;
    this.webLineA.visible = false;
    this.webLineB.visible = false;

    const beamGeo = new THREE.CylinderGeometry(0.11, 0.075, 1, 6);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff });
    this.webBeam = new THREE.Mesh(beamGeo, beamMat);
    this.webBeam.frustumCulled = false;
    this.webBeam.visible = false;
    this.scene.add(this.webLineA, this.webLineB, this.webBeam);

    this.anchorRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.4, 0.22, 8, 18),
      new THREE.MeshBasicMaterial({ color: 0xe8f7ff }),
    );
    this.anchorRing.visible = false;
    this.scene.add(this.anchorRing);

    // Pre-allocated 16-strand MRT-6 train-stopping web barrage pool (zero GC during braking!)
    this.barrageMaterial = new THREE.LineBasicMaterial({
      color: 0xf4fbff,
      transparent: true,
      opacity: 0.92,
    });
    const barrageSegs = 10;
    for (let s = 0; s < this.barrageLayout.length; s++) {
      const positions = new Float32Array((barrageSegs + 1) * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const line = new THREE.Line(geo, this.barrageMaterial);
      line.frustumCulled = false;
      line.visible = false;
      this.scene.add(line);
      this.barrageStrands.push({ line, positions });
    }

    // Checkpoint beacons container
    this.checkpointRoot = new THREE.Group();
    this.scene.add(this.checkpointRoot);

    // Initialize Spider-Man on Shewrapara Rooftop Overlook (or optional ?spawn=station|train|boss|boss2 inspection view)
    const initialSpawn = this.resolveInitialSpawn();
    const initStats = getAbilityStats(this.playerProgress.abilities);
    this.player = createInitialPlayerState(
      initialSpawn.pos,
      initialSpawn.yaw,
      this.unlockedRadiusM,
      initStats.maxHp,
    );
    this.camPitch = initialSpawn.pitch;
    this.rebuildCourseBeacons();
    this.syncTitleCameraInstant();
    this.updateChunkStreaming();
    this.emitHud(true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastNow = performance.now();
    this.tick();
  }

  private awardRewards(xpAmount: number, coinAmount: number, reason: string): void {
    if (xpAmount <= 0 && coinAmount <= 0) return;
    const prevLevel = this.playerProgress.level;
    const prevRadius = this.unlockedRadiusM;
    let nextProg = addXpAndCoins(this.playerProgress, xpAmount, coinAmount);

    // Level-up bonus coins!
    let totalCoinsAdded = coinAmount;
    if (nextProg.level > prevLevel) {
      const levelUps = nextProg.level - prevLevel;
      const bonusCoins = levelUps * 100;
      totalCoinsAdded += bonusCoins;
      nextProg = addXpAndCoins(nextProg, 0, bonusCoins);
    }

    this.runCoinsEarned += totalCoinsAdded;
    this.playerProgress = nextProg;
    savePlayerProgress(this.playerProgress);

    if (xpAmount > 0) {
      this.xpGainText = `+${xpAmount} XP · ${reason}`;
      this.xpGainTimer = 2.1;
    }
    if (coinAmount > 0) {
      this.coinGainText = `+${coinAmount} COINS`;
      this.coinGainTimer = 2.1;
    }

    const nextRadius = getUnlockedRadiusM(this.playerProgress.level);
    if (nextRadius > prevRadius) {
      this.unlockedRadiusM = nextRadius;
      this.cityVisuals.setUnlockedRadius(this.unlockedRadiusM, this.playerProgress.level);
      const milestone = getUnlockedMilestone(this.playerProgress.level);
      this.actionBanner = `LEVEL ${this.playerProgress.level} UNLOCKED · ${milestone.northUnlock.toUpperCase()} & ${milestone.southUnlock.toUpperCase()}`;
      this.actionBannerTimer = 4.2;
      this.audio.playCourseComplete();
    } else if (this.playerProgress.level > prevLevel) {
      this.actionBanner = `LEVEL UP · LEVEL ${this.playerProgress.level} (+1 SKILL PT & +100 COINS)`;
      this.actionBannerTimer = 2.8;
      this.audio.playCheckpoint(this.playerProgress.level);
    }
    this.emitHud(true);
  }

  public getProgress(): PlayerProgress {
    return this.playerProgress;
  }

  public upgradeAbility(
    key: AbilityKey,
    preferSkillPoint = true,
  ): { progress: PlayerProgress; upgraded: boolean } {
    const prevStats = getAbilityStats(this.playerProgress.abilities);
    const res = applyUpgradeAbility(this.playerProgress, key, preferSkillPoint);
    if (res.upgraded) {
      this.playerProgress = res.progress;
      savePlayerProgress(this.playerProgress);
      const nextStats = getAbilityStats(this.playerProgress.abilities);
      const hpGain = Math.max(0, nextStats.maxHp - prevStats.maxHp);
      this.player.maxHp = nextStats.maxHp;
      if (this.player.hp > 0) {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + hpGain);
      }
      this.audio.playUpgrade();
      this.emitHud(true);
    }
    return { progress: this.playerProgress, upgraded: res.upgraded };
  }

  public triggerBossEncounter(
    waveOverride?: number,
    bossIdOverride?: BossId | 'final-gauntlet',
  ): void {
    const effectiveLevel = Math.max(1, this.playerProgress.level);

    if (bossIdOverride === 'final-gauntlet') {
      const nextWave = waveOverride ?? this.combat.wave + 1;
      spawnFinalGauntletWave(
        this.combat,
        effectiveLevel,
        nextWave,
        this.player.pos,
        this.player.yaw,
        this.buildings,
      );
      this.syncBattleworldAndAtmosphere(true);
      this.combatVisuals.sync(this.combat, this.simTime, 0.016, this.player.pos);
      this.audio.playBossSpawn();
      this.actionBanner = 'FINAL GAUNTLET: ALL 10 VILLAINS IN DHAKA!';
      this.actionBannerTimer = 4.2;
      this.emitHud(true);
      return;
    }

    if (bossIdOverride) {
      const targetBoss = getBossById(bossIdOverride);
      const nextWave =
        waveOverride ??
        (this.combat.active && this.combat.activeBossId === targetBoss.id
          ? Math.max(1, this.combat.wave)
          : 1);
      spawnBossEncounter(
        this.combat,
        targetBoss.id,
        effectiveLevel,
        nextWave,
        this.player.pos,
        this.player.yaw,
        this.buildings,
      );
      this.syncBattleworldAndAtmosphere(true);
      this.combatVisuals.sync(this.combat, this.simTime, 0.016, this.player.pos);
      this.audio.playBossSpawn();
      this.actionBanner =
        targetBoss.summonsWitchesOnWave2 && nextWave >= 2
          ? `STAGE ${targetBoss.tier}/${GAUNTLET_SOLO_STAGES} · ${targetBoss.name.toUpperCase()} & 3 LATVERIAN WITCHES!`
          : `STAGE ${targetBoss.tier}/${GAUNTLET_SOLO_STAGES}: ${targetBoss.name.toUpperCase()} IN DHAKA!`;
      this.actionBannerTimer = 3.2;
      this.emitHud(true);
      return;
    }

    // Manual SUMMON button: immediately summons the next boss/stage in the Universal Gauntlet!
    const spawned = spawnNextGauntletStage(
      this.combat,
      effectiveLevel,
      this.player.pos,
      this.player.yaw,
      this.buildings,
    );
    this.syncBattleworldAndAtmosphere(true);
    this.combatVisuals.sync(this.combat, this.simTime, 0.016, this.player.pos);
    this.audio.playBossSpawn();
    this.actionBanner = spawned.bannerText;
    this.actionBannerTimer = spawned.isFinalWave ? 4.2 : 3.2;
    this.emitHud(true);
  }

  public previewSkin(skinId: SkinId): void {
    this.spiderMan.setSkin(skinId);
  }

  public buySkin(skinId: SkinId): { progress: PlayerProgress; purchased: boolean } {
    const result = applyPurchaseSkin(this.playerProgress, skinId);
    if (result.purchased) {
      this.playerProgress = result.progress;
      savePlayerProgress(this.playerProgress);
      this.spiderMan.setSkin(this.playerProgress.equippedSkinId);
      this.audio.playCourseComplete();
      this.emitHud(true);
    }
    return result;
  }

  public equipSkin(skinId: SkinId): PlayerProgress {
    this.playerProgress = applyEquipSkin(this.playerProgress, skinId);
    savePlayerProgress(this.playerProgress);
    this.spiderMan.setSkin(this.playerProgress.equippedSkinId);
    this.audio.playCheckpoint(2);
    this.emitHud(true);
    return this.playerProgress;
  }

  public rotateTitleHero(deltaRad: number): void {
    this.titleHeroSpinTarget += deltaRad;
  }

  /**
   * Automatically engages 360° desktop mouse Pointer Lock (called on PLAY NOW / Resume).
   */
  public requestPointerLock(): void {
    try {
      const el = this.renderer.domElement;
      if (document.pointerLockElement !== el && typeof el.requestPointerLock === 'function') {
        const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            // Silently fall back to drag-to-look if browser blocks Pointer Lock
          });
        }
      }
    } catch {
      // Ignore in restricted environments
    }
  }

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement === this.renderer.domElement) {
        this.ignoreNextPointerUnlock = true;
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  public setPhase(nextPhase: GamePhase): void {
    const prevPhase = this.phase;
    this.phase = nextPhase;
    this.updateCheckpointMaterials();

    // Hide system cursor cleanly during active gameplay, restore in menus/pause
    const hideCursor = nextPhase === 'playing';
    this.renderer.domElement.style.cursor = hideCursor ? 'none' : '';
    this.container.style.cursor = hideCursor ? 'none' : '';

    if (nextPhase === 'playing') {
      this.audio.setPaused(false);
      this.audio.unlock();
      this.clearInputs();
      // CRITICAL: Reset frame timestamp so resuming from Pause has ZERO dt spike or entity teleport!
      this.lastNow = performance.now();
      if (prevPhase === 'title') {
        const params =
          typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const spawnParam = params?.get('spawn') ?? null;
        const bossParam = params?.get('boss') ?? null;
        if (
          spawnParam === 'station' ||
          spawnParam === 'train' ||
          spawnParam === 'airfield' ||
          spawnParam === 'street' ||
          spawnParam === 'lake' ||
          spawnParam === 'boss' ||
          spawnParam === 'boss2' ||
          spawnParam === 'highspeed' ||
          bossParam === 'final-gauntlet' ||
          isValidBossId(bossParam)
        ) {
          this.restartRun();
          return;
        }
        this.player.characterYaw = this.player.yaw;
        this.camPitch = this.resolveInitialSpawn().pitch;
        this.syncCameraInstant();
      } else if (prevPhase !== 'paused') {
        this.camPitch = this.resolveInitialSpawn().pitch;
        this.syncCameraInstant();
      }
      this.emitHud(true);
    } else if (nextPhase === 'paused') {
      // TRUE 100% PAUSE FREEZE: suspend audio loops cleanly & preserve exact camera/pose/contact state!
      this.clearInputs();
      this.player.meleeChargeNorm = 0;
      this.player.meleeChargeFull = false;
      this.audio.setPaused(true);
      this.exitPointerLock();
      this.emitHud(true);
    } else {
      this.audio.setPaused(false);
      this.clearInputs();
      this.player.meleeChargeNorm = 0;
      this.player.meleeChargeFull = false;
      this.motionBlurKickTimer = 0;
      this.prevSwinging = false;
      this.prevDiving = false;
      this.postProcessing.update(0, nextPhase, 0, this.graphicsConfig, 0);
      this.audio.updateWind(0, false);
      this.audio.updateAviation(Infinity, Infinity, 0, false, false);
      this.audio.updateChargeHum(0, false);
      if (nextPhase === 'title') {
        this.syncTitleCameraInstant();
      } else if (shouldUpdateFovProjection(this.camera.fov, FOV_BASE)) {
        this.camera.fov = FOV_BASE;
        this.camera.updateProjectionMatrix();
      }
      this.exitPointerLock();
    }
  }

  public setCourse(courseId: CourseId): void {
    if (courseId === 'custom') {
      this.course = createCustomCourse(this.customCheckpoints);
    } else {
      this.course = BUILTIN_COURSES[courseId];
    }
    this.restartRun();
  }

  private resolveInitialSpawn(): { pos: { x: number; y: number; z: number }; yaw: number; pitch: number } {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const spawnParam = params?.get('spawn') ?? null;
    const bossParam = params?.get('boss') ?? null;
    if (isValidBossId(bossParam) || bossParam === 'final-gauntlet') {
      // Spawn grounded cleanly on the open Begum Rokeya Sarani carriageway clear of trees
      const stZ = 195;
      return {
        pos: { x: getCorridorCenterX(stZ) + 6.8, y: 0.0, z: stZ },
        yaw: Math.PI - 0.34,
        pitch: 0.04,
      };
    }
    if (spawnParam === 'station') {
      // Positioned cleanly south of Shewrapara open station looking straight into the concourse & arched canopy
      const stZ = 78;
      return {
        pos: { x: getCorridorCenterX(stZ) + 1.2, y: 14.3, z: stZ },
        yaw: Math.PI - 0.34,
        pitch: -0.02,
      };
    }
    if (spawnParam === 'train') {
      // Positioned cleanly on the elevated MRT-6 viaduct east walkway looking straight at the approaching 6-car Dhaka Metro Rail train
      const tr = this.cityVisuals.getTrainColliders()[0];
      const baseZ = tr ? tr.z + tr.dir * 52 : 95;
      const posX = getCorridorCenterX(baseZ) + 4.4;
      const trainX = tr ? tr.x : getCorridorCenterX(145) - 2.6;
      const trainZ = tr ? tr.z : 145;
      return {
        pos: { x: posX, y: 14.3, z: baseZ },
        yaw: Math.atan2(trainX - posX, trainZ - baseZ),
        pitch: 0.05,
      };
    }
    if (spawnParam === 'airfield') {
      // Positioned right beside Old Tejgaon Airfield apron & H helipads overlooking parked planes, helis & runway
      const pos = runwayToWorld(185, 0, -295);
      const lookAt = runwayToWorld(95, 6, -110);
      return {
        pos: { x: pos.x, y: 0.09, z: pos.z },
        yaw: Math.atan2(lookAt.x - pos.x, lookAt.z - pos.z),
        pitch: 0.08,
      };
    }
    if (spawnParam === 'street') {
      // Ground-level Begum Rokeya Sarani viewpoint framing asphalt, MRT-6 concrete piers/viaduct & skyscrapers
      const stZ = 215;
      return {
        pos: { x: getCorridorCenterX(stZ) + 11.2, y: 0.04, z: stZ },
        yaw: Math.PI - 0.14,
        pitch: -0.05,
      };
    }
    if (spawnParam === 'lake') {
      // Shoreline viewpoint framing Agargaon park grass, shimmering rippling lake water & skyline
      return {
        pos: { x: AGARGAON_LAKE.centerX - AGARGAON_LAKE.radiusX - 18, y: 0.05, z: AGARGAON_LAKE.centerZ + 45 },
        yaw: Math.PI * 0.44,
        pitch: 0.06,
      };
    }
    if (spawnParam === 'boss' || spawnParam === 'boss2') {
      return {
        pos: { x: getCorridorCenterX(160) + 10, y: 14.25, z: 160 },
        yaw: Math.PI - 0.34,
        pitch: -0.08,
      };
    }
    if (spawnParam === 'highspeed') {
      const z = 180;
      return {
        pos: { x: getCorridorCenterX(z) + 1.8, y: 26.5, z },
        yaw: Math.PI,
        pitch: 0.04,
      };
    }
    return { pos: this.course.startPos, yaw: this.course.startYaw, pitch: 0.12 };
  }

  public restartRun(): void {
    const spawn = this.resolveInitialSpawn();
    const abilityStats = getAbilityStats(this.playerProgress.abilities);
    this.aviation.contacts.reset();
    this.player = createInitialPlayerState(
      spawn.pos,
      spawn.yaw,
      this.unlockedRadiusM,
      abilityStats.maxHp,
    );
    this.combat = createCombatSimState(14);
    this.activeCheckpointIndex = 0;
    this.raceElapsedSec = 0;
    this.raceStarted = false;
    this.runSurvivalSec = 0;
    this.runCoinsEarned = 0;
    this.damageFlash = 0;
    this.lastDamageCause = 'Defeated in Dhaka';
    this.motionBlurKickTimer = 0;
    this.prevSwinging = false;
    this.prevDiving = false;
    this.camPitch = spawn.pitch;
    this.actionBanner =
      this.course.checkpoints.length > 0
        ? this.course.name.toUpperCase()
        : 'SHEWRAPARA · BEGUM ROKEYA SARANI';
    this.actionBannerTimer = 2.2;
    this.rebuildCourseBeacons();

    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const spawnParam = params?.get('spawn') ?? null;
    const bossParam = params?.get('boss') ?? null;
    if (spawnParam === 'highspeed') {
      this.player.grounded = false;
      this.player.vel.x = 0;
      this.player.vel.y = 5;
      this.player.vel.z = -112;
      this.motionBlurKickTimer = MOTION_BLUR_KICK_DURATION_SEC;
    }
    if (bossParam === 'final-gauntlet') {
      this.triggerBossEncounter(1, 'final-gauntlet');
    } else if (isValidBossId(bossParam)) {
      this.triggerBossEncounter(1, bossParam);
    } else if (spawnParam === 'boss') {
      this.triggerBossEncounter(1, 'dr-doom');
    } else if (spawnParam === 'boss2') {
      this.triggerBossEncounter(2, 'dr-doom');
    } else {
      this.syncBattleworldAndAtmosphere(true);
      this.combatVisuals.sync(this.combat, this.simTime, 0.016, this.player.pos);
    }

    this.syncCameraInstant();
    this.updateChunkStreaming();
    this.emitHud(true);
  }

  public setSkyPreset(skyId: SkyPresetId): void {
    this.skyPresetId = skyId;
    this.atmosphereMode = 'normal';
    this.applySkyPreset(skyId);
    this.syncBattleworldAndAtmosphere(false);
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.applyGraphicsPreset(quality, true);
  }

  private applyGraphicsPreset(quality: GraphicsQuality, persist: boolean): void {
    this.graphicsQuality = quality;
    const cfg = getGraphicsConfig(quality);
    this.graphicsConfig = cfg;
    if (persist) {
      saveGraphicsQuality(quality);
    }

    const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetDpr = this.isSoftwareGl ? 1 : Math.min(deviceDpr, cfg.maxPixelRatio);
    this.renderer.setPixelRatio(targetDpr);
    const width = Math.max(this.container.clientWidth || window.innerWidth, 320);
    const height = Math.max(this.container.clientHeight || window.innerHeight, 240);
    this.postProcessing.resize(width, height, targetDpr);

    this.activeShadowConfig = applyShadowQualityToLight(
      this.renderer,
      this.keyLight,
      cfg,
      this.isSoftwareGl,
    );
    this.syncSunLightDirection();

    // ACES Filmic Tone Mapping stays enabled across High, Medium, and Low for cinema highlight roll-off
    const activeMood = this.atmosphereMode === 'battleworld' ? 'battleworld' : this.skyPresetId;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = getFilmicExposureForMood(activeMood);
    this.postProcessing.setMood(activeMood);

    const { cameraFar } = computeAtmosphericFogRange(quality, activeMood);
    this.camera.far = cameraFar;
    this.camera.updateProjectionMatrix();

    this.skyEnv.applyGraphicsConfig(cfg, cameraFar, this.scene);
    syncSubsurfaceGraphicsConfig(cfg);
    this.cityVisuals.applyGraphicsConfig(cfg);
    this.planarWater.applyGraphicsConfig(cfg);
    this.aviation.applyGraphicsConfig(cfg);
    this.aaaParticles.setParticleScale(cfg.particleScale);
    this.traffic.setQuality(quality);
    this.sunbeams.applyQuality(quality);
    this.applyHorizonFog();

    if (this.player) {
      if (quality !== 'high') {
        this.player.suitWetness = 0;
        this.spiderMan.setSuitWetness(0);
      }
      this.updateChunkStreaming();
    }
  }

  public getGraphicsQuality(): GraphicsQuality {
    return this.graphicsQuality;
  }

  public getGraphicsConfig(): GraphicsQualityConfig {
    return this.graphicsConfig;
  }

  public getStreamingStats(): StreamingStats {
    return this.chunkStreamer.getStats();
  }

  public getPlanarWaterStats(): PlanarWaterStats {
    return this.planarWater.getStats();
  }

  public getParticleStats(): ParticlePoolStats {
    return this.aaaParticles.getStats();
  }

  public getPostProcessingStats(): PostProcessingState {
    return this.postProcessing.getState();
  }

  private updateChunkStreaming(): void {
    const bwActive = this.combat.battleworldActive && this.combat.battleworldColliders.length > 0;
    this.chunkStreamer.update(
      this.camera,
      this.player.pos.x,
      this.player.pos.z,
      this.graphicsConfig.chunkDrawRadius,
      bwActive ? this.combat.battleworldColliders : undefined,
      this.activeShadowConfig.shadowsActive,
    );
  }

  private applyHorizonFog(): void {
    const activeMood = this.atmosphereMode === 'battleworld' ? 'battleworld' : this.skyPresetId;
    const { near, far, cameraFar } = computeAtmosphericFogRange(this.graphicsQuality, activeMood);
    if (Math.abs(this.camera.far - cameraFar) > 1) {
      this.camera.far = cameraFar;
      this.camera.updateProjectionMatrix();
      this.skyEnv.applyGraphicsConfig(this.graphicsConfig, cameraFar, this.scene);
    }

    let fog = this.scene.fog instanceof THREE.Fog ? this.scene.fog : null;
    if (!fog) {
      fog = new THREE.Fog('#7892ad', near, far);
      this.scene.fog = fog;
    }

    if (this.atmosphereMode === 'illusion') {
      this._bgColor.setHex(0x0b4f3a);
      fog.color.setHex(0x0b4f3a);
      fog.near = 18;
      fog.far = Math.min(220, Math.round(far * 0.45));
    } else {
      const fogHex = this.skyEnv.getFogColorHex();
      this._bgColor.set(fogHex);
      fog.color.set(fogHex);
      fog.near = near;
      fog.far = far;
    }
  }

  private syncSunLightDirection(): void {
    this.skyEnv.getSunDirection(this._sunDir);
    syncSubsurfaceSunDirection(this._sunDir);
    const px = this.player ? this.player.pos.x : 0;
    const py = this.player ? this.player.pos.y : 0;
    const pz = this.player ? this.player.pos.z : 0;
    if (this.activeShadowConfig.shadowsActive) {
      computeTexelSnappedShadowPose(
        px,
        py,
        pz,
        this._sunDir,
        this.activeShadowConfig.frustumHalfSize,
        this.activeShadowConfig.effectiveMapSize,
        this.activeShadowConfig.lightDist,
        this.keyLight.target.position,
        this.keyLight.position,
      );
    } else {
      this.keyLight.position.set(
        px + this._sunDir.x * 240,
        py + Math.max(58, this._sunDir.y * 240),
        pz + this._sunDir.z * 240,
      );
      this.keyLight.target.position.set(px, py, pz);
    }
    this.keyLight.target.updateMatrixWorld();
    this.rimLight.position.set(-this._sunDir.x * 190, 175, -this._sunDir.z * 190);
  }

  /**
   * Zero-GC ground/rooftop elevation lookup directly underneath Spider-Man for projecting
   * the altitude-aware fallback landing-spot disc when swinging high above Dhaka.
   */
  private sampleGroundSurfaceY(x: number, y: number, z: number): number {
    let bestY = 0;
    const activeColliders = this.chunkStreamer.activeColliders;
    for (let i = 0; i < activeColliders.length; i++) {
      const b = activeColliders[i];
      if (b.height <= bestY || b.height > y + 0.5) continue;
      const hx = b.width * 0.5;
      const hz = b.depth * 0.5;
      if (Math.abs(x - b.x) <= hx && Math.abs(z - b.z) <= hz) {
        bestY = b.height;
      }
    }
    // Check MRT-6 elevated viaduct deck along Begum Rokeya Sarani
    const corridorX = getCorridorCenterX(z);
    if (Math.abs(x - corridorX) <= 5.6 && y >= 13.8 && 14.2 > bestY) {
      bestY = 14.2;
    }
    return bestY;
  }

  public placeCustomCheckpoint(): number {
    if (this.customCheckpoints.length >= 20) return this.customCheckpoints.length;
    const cp: Checkpoint = {
      id: this.customCheckpoints.length + 1,
      x: Math.round(this.player.pos.x),
      y: Math.max(18, Math.round(this.player.pos.y + 4)),
      z: Math.round(this.player.pos.z),
      radius: 16,
      label: `Dhaka Gate ${this.customCheckpoints.length + 1}`,
    };
    this.customCheckpoints = [...this.customCheckpoints, cp];
    if (this.course.id === 'custom' || this.course.id === 'freeroam') {
      this.rebuildCourseBeacons(this.customCheckpoints);
    }
    this.aaaParticles.emitCombatHit(cp.x, cp.y, cp.z, false, 0x38bdf8);
    this.audio.playCheckpoint(this.customCheckpoints.length);
    this.actionBanner = `CHECKPOINT #${this.customCheckpoints.length} PLACED`;
    this.actionBannerTimer = 1.6;
    return this.customCheckpoints.length;
  }

  public clearCustomCheckpoints(): void {
    this.customCheckpoints = [];
    if (this.course.id === 'custom' || this.course.id === 'freeroam') {
      this.rebuildCourseBeacons([]);
    }
  }

  public getCustomCheckpointCount(): number {
    return this.customCheckpoints.length;
  }

  public setTouchMoveAxis(x: number, z: number): void {
    this.touchMoveAxisX = Math.max(-1, Math.min(1, x));
    this.touchMoveAxisZ = Math.max(-1, Math.min(1, z));
  }

  public addTouchCameraDelta(dx: number, dy: number): void {
    if (this.phase !== 'playing') return;
    this.player.yaw -= dx * 0.0055;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.004, -0.58, 0.92);
  }

  public triggerTouchAction(
    action:
      | 'swingStart'
      | 'swingEnd'
      | 'jump'
      | 'sprintStart'
      | 'sprintEnd'
      | 'diveStart'
      | 'diveEnd'
      | 'stopStart'
      | 'stopEnd'
      | 'attack'
      | 'webShot'
      | 'snap',
  ): void {
    this.audio.unlock();
    if (action === 'swingStart') {
      this.touchSwingHeld = true;
      this.justPressed.add('KeyE');
    } else if (action === 'swingEnd') {
      this.touchSwingHeld = false;
      this.justReleased.add('KeyE');
    } else if (action === 'jump') {
      this.justPressed.add('Space');
    } else if (action === 'sprintStart') {
      this.touchSprintHeld = true;
    } else if (action === 'sprintEnd') {
      this.touchSprintHeld = false;
    } else if (action === 'diveStart') {
      this.touchDiveHeld = true;
    } else if (action === 'diveEnd') {
      this.touchDiveHeld = false;
    } else if (action === 'stopStart') {
      this.touchStopHeld = true;
    } else if (action === 'stopEnd') {
      this.touchStopHeld = false;
    } else if (action === 'attack') {
      this.attackJustPressedQueued = true;
    } else if (action === 'webShot') {
      this.webShotJustPressedQueued = true;
    } else if (action === 'snap') {
      this.justPressed.add('KeyF');
    }
  }

  private applySkyPreset(skyId: SkyPresetId): void {
    const preset = SKY_PRESETS[skyId];
    this.skyEnv.applyMode(skyId, this.scene);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = getFilmicExposureForMood(skyId);
    this.postProcessing.setMood(skyId);
    this.applyHorizonFog();

    this.keyLight.color.setHex(preset.keyLightColor);
    this.keyLight.intensity = preset.keyLightIntensity;
    this.hemiLight.color.setHex(preset.hemiSkyColor);
    this.hemiLight.groundColor.setHex(preset.hemiGroundColor);
    this.hemiLight.intensity = preset.hemiIntensity;
    this.rimLight.color.setHex(preset.rimLightColor);
    this.rimLight.intensity = skyId === 'night' ? 0.5 : skyId === 'sunset' ? 0.92 : 0.78;
    this.syncSunLightDirection();
    syncSubsurfaceSkyMood(skyId, this._sunDir);

    this.cityVisuals.applyLightingMood(preset);
    this.traffic.setLightingMood(skyId);
    this.aviation.setVolumetricMood(skyId);
    this.sunbeams.applyMood(skyId);
    const fogRange = computeAtmosphericFogRange(this.graphicsQuality, skyId);
    this.planarWater.applySkyMode(
      skyId,
      this._sunDir,
      this.skyEnv.getFogColorHex(),
      fogRange.near,
      fogRange.far,
    );
  }

  /**
   * Synchronizes God Emperor Doom's reversible Battleworld floating platforms & golden-white cosmic skybox,
   * plus Mysterio's emerald Illusion Arena haze, cleanly restoring normal Dhaka when the boss is defeated.
   */
  private syncBattleworldAndAtmosphere(forceRebuildColliders = false): void {
    const bwActive = this.combat.battleworldActive && this.combat.battleworldColliders.length > 0;
    if (forceRebuildColliders && this.player) {
      this.updateChunkStreaming();
    }

    const desiredMode: 'normal' | 'battleworld' | 'illusion' = bwActive
      ? 'battleworld'
      : this.combat.illusionFogTimer > 0
        ? 'illusion'
        : 'normal';

    if (desiredMode === this.atmosphereMode) return;
    this.atmosphereMode = desiredMode;

    if (desiredMode === 'battleworld') {
      this.skyEnv.applyMode('battleworld', this.scene);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = getFilmicExposureForMood('battleworld');
      this.postProcessing.setMood('battleworld');
      this.applyHorizonFog();
      this.keyLight.color.setHex(0xfff8dc);
      this.keyLight.intensity = 2.6;
      this.hemiLight.color.setHex(0xfef9c3);
      this.hemiLight.groundColor.setHex(0x475569);
      this.hemiLight.intensity = 1.35;
      this.rimLight.color.setHex(0xfde047);
      this.rimLight.intensity = 1.0;
      this.syncSunLightDirection();
      syncSubsurfaceSkyMood('battleworld', this._sunDir);
      this.cityVisuals.setVolumetricMood('battleworld');
      this.traffic.setLightingMood('battleworld');
      this.aviation.setVolumetricMood('battleworld');
      this.sunbeams.applyMood('battleworld');
      const fogRange = computeAtmosphericFogRange(this.graphicsQuality, 'battleworld');
      this.planarWater.applySkyMode(
        'battleworld',
        this._sunDir,
        this.skyEnv.getFogColorHex(),
        fogRange.near,
        fogRange.far,
      );
    } else if (desiredMode === 'illusion') {
      this.applyHorizonFog();
      this.rimLight.color.setHex(0x22ff99);
      this.rimLight.intensity = 0.95;
    } else {
      this.applySkyPreset(this.skyPresetId);
    }
  }

  private rebuildCourseBeacons(overrideCheckpoints?: Checkpoint[]): void {
    if (this.checkpointCleanup) {
      this.checkpointCleanup();
      this.checkpointCleanup = null;
    }
    const list = overrideCheckpoints ?? this.course.checkpoints;
    if (list.length === 0) {
      this.checkpointGroups = [];
      return;
    }
    const built = buildCheckpointBeacons(list, this.checkpointRoot);
    this.checkpointGroups = built.groups;
    this.checkpointCleanup = built.dispose;
    this.updateCheckpointMaterials();
  }

  private updateCheckpointMaterials(): void {
    for (let i = 0; i < this.checkpointGroups.length; i++) {
      const g = this.checkpointGroups[i];
      const { outer, inner, core, activeMat, upcomingMat } = g.userData as {
        outer: THREE.Mesh;
        inner: THREE.Mesh;
        core: THREE.Mesh;
        activeMat: THREE.Material;
        upcomingMat: THREE.Material;
      };
      const visible =
        this.phase !== 'title' &&
        i >= this.activeCheckpointIndex &&
        i <= this.activeCheckpointIndex + 1;
      g.visible = visible;
      if (visible) {
        const isCurrent = i === this.activeCheckpointIndex;
        const mat = isCurrent ? activeMat : upcomingMat;
        outer.material = mat;
        inner.material = mat;
        core.material = mat;
        const s = isCurrent ? 1.12 : 0.74;
        g.scale.set(s, s, s);
      }
    }
  }

  private clearInputs(): void {
    this.keysHeld.clear();
    this.justPressed.clear();
    this.justReleased.clear();
    this.touchMoveAxisX = 0;
    this.touchMoveAxisZ = 0;
    this.touchSwingHeld = false;
    this.touchSprintHeld = false;
    this.touchDiveHeld = false;
    this.touchStopHeld = false;
    this.leftMouseHeld = false;
    this.leftMouseHoldSec = 0;
    this.attackJustPressedQueued = false;
    this.attackJustReleasedQueued = false;
    this.attackReleaseChargeSec = 0;
    this.webShotJustPressedQueued = false;
    this.isDraggingCamera = false;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      if (this.phase === 'playing') e.preventDefault();
    }
    if (!this.keysHeld.has(e.code)) {
      this.justPressed.add(e.code);
    }
    this.keysHeld.add(e.code);
    if (this.phase === 'playing') {
      this.audio.unlock();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
    this.justReleased.add(e.code);
  };

  private onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    const wasLocked = this.pointerLocked;
    this.pointerLocked = locked;

    // When the browser exits Pointer Lock via ESC during active gameplay, automatically pause.
    // Ignore spurious browser unlocks occurring right on a left/right combat click so 360° look auto-relocks seamlessly.
    if (wasLocked && !locked) {
      if (this.ignoreNextPointerUnlock) {
        this.ignoreNextPointerUnlock = false;
      } else if (this.phase === 'playing') {
        const recentClick = performance.now() - this.lastMouseClickTime < 260;
        if (!recentClick && !this.leftMouseHeld) {
          this.callbacks.onPhaseRequest('paused');
        }
      }
    }
    this.emitHud(true);
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing' || e.target === this.renderer.domElement) {
      e.preventDefault();
    }
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl &&
      targetEl !== this.renderer.domElement &&
      targetEl.closest('button, a, input, select, [role="button"], [data-interactive-ui="true"]')
    ) {
      return;
    }
    this.audio.unlock();
    this.lastMouseClickTime = performance.now();
    if (e.pointerType === 'mouse' && e.button === 0) {
      this.leftMouseHeld = true;
      this.leftMouseHoldSec = 0;
      // Seamless auto-relock guard on Left-Click if Pointer Lock ever dropped during active play
      if (document.pointerLockElement !== this.renderer.domElement) {
        this.requestPointerLock();
      }
      this.isDraggingCamera = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    } else if (e.pointerType === 'mouse' && e.button === 2) {
      e.preventDefault();
      // Seamless auto-relock guard on Right-Click too so Web-Trap never leaves 360° look unlocked
      if (document.pointerLockElement !== this.renderer.domElement) {
        this.requestPointerLock();
      }
      this.webShotJustPressedQueued = true;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    if (document.pointerLockElement === this.renderer.domElement) {
      // Full 360° smooth horizontal yaw & vertical pitch mouse look!
      this.player.yaw -= e.movementX * 0.0028;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + e.movementY * 0.0022, -0.58, 0.92);
      return;
    }
    if (!this.isDraggingCamera) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.player.yaw -= dx * 0.0044;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0032, -0.58, 0.92);
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.isDraggingCamera = false;
    if (e.button === 0 && this.leftMouseHeld) {
      this.leftMouseHeld = false;
      if (this.phase === 'playing') {
        this.attackReleaseChargeSec = this.leftMouseHoldSec;
        this.attackJustReleasedQueued = true;
      }
      this.leftMouseHoldSec = 0;
    }
  };

  private onBlur = (): void => {
    this.clearInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearInputs();
    }
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth || window.innerWidth, 320);
    const height = Math.max(this.container.clientHeight || window.innerHeight, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.postProcessing.resize(width, height, this.renderer.getPixelRatio());
    this.postProcessing.render();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('fullscreenchange', this.onResize);
    window.addEventListener('resize', this.onResize);
  }

  private sampleInput(): InputSnapshot {
    const snap: InputSnapshot = {
      forward: this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp'),
      backward: this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown'),
      left: this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft'),
      right: this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight'),
      moveAxisX: this.touchMoveAxisX,
      moveAxisZ: this.touchMoveAxisZ,
      sprint:
        this.keysHeld.has('ShiftLeft') ||
        this.keysHeld.has('ShiftRight') ||
        this.touchSprintHeld,
      walk: this.keysHeld.has('KeyC'),
      swingHeld: this.keysHeld.has('KeyE') || this.touchSwingHeld,
      swingJustPressed: this.justPressed.has('KeyE'),
      swingJustReleased: this.justReleased.has('KeyE'),
      jumpHeld: this.keysHeld.has('Space'),
      jumpJustPressed: this.justPressed.has('Space'),
      diveHeld: this.keysHeld.has('KeyQ') || this.touchDiveHeld,
      stopHeld: this.leftMouseHeld || this.touchStopHeld,
      attackJustPressed: this.attackJustPressedQueued,
      attackJustReleased: this.attackJustReleasedQueued,
      attackChargeSec: this.attackReleaseChargeSec,
      webShotJustPressed: this.webShotJustPressedQueued,
      snapCameraJustPressed: this.justPressed.has('KeyF'),
    };

    // NOTE: A/D are pure camera-relative lateral movement & air-steering — never rotate cameraYaw!
    this.justPressed.clear();
    this.justReleased.clear();
    this.attackJustPressedQueued = false;
    this.attackJustReleasedQueued = false;
    this.attackReleaseChargeSec = 0;
    this.webShotJustPressedQueued = false;
    return snap;
  }

  private hideBarrageStrands(): void {
    for (let s = 0; s < this.barrageStrands.length; s++) {
      this.barrageStrands[s].line.visible = false;
    }
  }

  private updateWebVisuals(): void {
    // Iconic 16-strand MRT-6 train-stopping web barrage anchored from hands & chest
    // to viaduct parapet walls, overhead catenary gantries & flanking Dhaka building facades!
    if (this.player.stoppingActive && this.player.stoppingTargetKind === 'train') {
      this.spiderMan.leftHandTip.getWorldPosition(this._v1);
      this.spiderMan.rightHandTip.getWorldPosition(this._v2);
      const chestX = this.player.pos.x;
      const chestY = this.player.pos.y + 1.48;
      const chestZ = this.player.pos.z;
      const braceBehindZ = this.player.pos.z - Math.cos(this.player.characterYaw) * 10.5;
      const forwardSign = -Math.cos(this.player.characterYaw) >= 0 ? 1 : -1;
      const corridorX = getCorridorCenterX(braceBehindZ);
      const wallY = 15.65;
      const strain = Math.max(0.25, this.player.stoppingIntensity);
      const segs = 14;

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const vib = Math.sin(t * Math.PI * 5 + this.simTime * 36) * 0.09 * strain * Math.sin(t * Math.PI);
        // Primary Left wrist -> West viaduct parapet wall
        this.webPosA[i * 3] = THREE.MathUtils.lerp(this._v1.x, corridorX - 5.65, t);
        this.webPosA[i * 3 + 1] = THREE.MathUtils.lerp(this._v1.y, wallY, t) + vib;
        this.webPosA[i * 3 + 2] = THREE.MathUtils.lerp(this._v1.z, braceBehindZ, t);

        // Primary Right wrist -> East viaduct parapet wall
        this.webPosB[i * 3] = THREE.MathUtils.lerp(this._v2.x, corridorX + 5.65, t);
        this.webPosB[i * 3 + 1] = THREE.MathUtils.lerp(this._v2.y, wallY, t) - vib;
        this.webPosB[i * 3 + 2] = THREE.MathUtils.lerp(this._v2.z, braceBehindZ, t);
      }
      (this.webLineA.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.webLineB.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.webLineA.visible = true;
      this.webLineB.visible = true;
      this.webBeam.visible = false;
      this.anchorRing.visible = false;

      // Update all 16 pre-allocated high-tension web barrage strands (zero GC!)
      const bSegs = 10;
      for (let s = 0; s < this.barrageStrands.length; s++) {
        const spec = this.barrageLayout[s];
        const strand = this.barrageStrands[s];
        const ox =
          spec.origin === 'leftHand'
            ? this._v1.x
            : spec.origin === 'rightHand'
              ? this._v2.x
              : chestX;
        const oy =
          spec.origin === 'leftHand'
            ? this._v1.y
            : spec.origin === 'rightHand'
              ? this._v2.y
              : chestY;
        const oz =
          spec.origin === 'leftHand'
            ? this._v1.z
            : spec.origin === 'rightHand'
              ? this._v2.z
              : chestZ;

        const targetZ = this.player.pos.z + forwardSign * spec.behindZ;
        const targetCorridorX = getCorridorCenterX(targetZ);
        const tx = targetCorridorX + spec.lateralX;
        const ty = spec.targetY;
        const pos = strand.positions;

        for (let k = 0; k <= bSegs; k++) {
          const t = k / bSegs;
          const env = Math.sin(t * Math.PI);
          const vib =
            Math.sin(t * Math.PI * 4 + this.simTime * 42 + spec.phase) *
            0.075 *
            strain *
            env;
          const idx = k * 3;
          pos[idx] = ox + (tx - ox) * t + vib * 0.5;
          pos[idx + 1] = oy + (ty - oy) * t + vib;
          pos[idx + 2] = oz + (targetZ - oz) * t;
        }
        (strand.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        strand.line.visible = true;
      }
      return;
    }

    this.hideBarrageStrands();

    if (!this.player.swinging || !this.player.anchor) {
      this.webLineA.visible = false;
      this.webLineB.visible = false;
      this.webBeam.visible = false;
      this.anchorRing.visible = false;
      return;
    }

    const handObj =
      this.player.anchor.side < 0
        ? this.spiderMan.leftHandTip
        : this.spiderMan.rightHandTip;
    handObj.getWorldPosition(this._v1);
    const ap = this.player.anchor.point;
    this._v2.set(ap.x, ap.y, ap.z);

    this._v3.subVectors(this._v2, this._v1);
    const len = this._v3.length();
    if (len > 0.1) {
      this.webBeam.position.copy(this._v1).addScaledVector(this._v3, 0.5);
      this.webBeam.scale.set(1, len, 1);
      this.webBeam.quaternion.setFromUnitVectors(this._up, this._v3.normalize());
      this.webBeam.visible = true;
    } else {
      this.webBeam.visible = false;
    }

    const segs = 14;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const sag = Math.sin(t * Math.PI) * 0.95;
      const wave = Math.sin(t * Math.PI * 3 + this.simTime * 14) * 0.22 * (1 - t);
      const px = THREE.MathUtils.lerp(this._v1.x, this._v2.x, t) + wave;
      const py = THREE.MathUtils.lerp(this._v1.y, this._v2.y, t) + sag;
      const pz = THREE.MathUtils.lerp(this._v1.z, this._v2.z, t) - wave;

      this.webPosA[i * 3] = px;
      this.webPosA[i * 3 + 1] = py;
      this.webPosA[i * 3 + 2] = pz;

      const split = Math.sin(t * Math.PI) * 0.55;
      this.webPosB[i * 3] = px + split;
      this.webPosB[i * 3 + 1] = py + split * 0.42;
      this.webPosB[i * 3 + 2] = pz - split * 0.55;
    }

    (this.webLineA.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.webLineB.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.webLineA.visible = true;
    this.webLineB.visible = true;

    this.anchorRing.position.set(ap.x, ap.y, ap.z);
    this.anchorRing.lookAt(this.camera.position);
    this.anchorRing.visible = true;
  }

  private syncTitleCameraInstant(): void {
    // Dramatic 60-story Dhaka skyscraper rooftop 3/4 front-side hero shot:
    // Hero stands flush on the right third of the screen showing front visor, chest emblem & boots,
    // with towering 60-70 story Dhaka skyscrapers and elevated MRT-6 gliding far below!
    const px = this.course.startPos.x;
    const py = this.course.startPos.y;
    const pz = this.course.startPos.z;
    this.player.pos.x = px;
    this.player.pos.y = py;
    this.player.pos.z = pz;
    this.player.grounded = true;
    this.player.characterYaw = -0.42 + this.titleHeroSpin;

    this.camPos.set(px - 3.6, py + 2.38, pz + 6.45);
    this.camTarget.set(px - 1.95, py + 1.82, pz - 1.0);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.camera.fov = 48;
    this.camera.updateProjectionMatrix();
  }

  private syncCameraInstant(): void {
    const fwd = computeForwardDir(this.player.yaw);
    const right = computeRightDir(this.player.yaw);
    const dist = 7.4;
    this.camPos.set(
      this.player.pos.x - fwd.x * dist + right.x * 0.75,
      this.player.pos.y + 3.6,
      this.player.pos.z - fwd.z * dist + right.z * 0.75,
    );
    this.camTarget.set(
      this.player.pos.x + fwd.x * 8 + right.x * 0.35,
      this.player.pos.y + 2.6,
      this.player.pos.z + fwd.z * 8 + right.z * 0.35,
    );
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.skyEnv.update(this.camera.position, 0);
  }

  private updateCamera(dt: number): void {
    if (this.phase === 'title') {
      // Smoothly ease any Front/Back flip spin requested in Suit Shop
      this.titleHeroSpin += (this.titleHeroSpinTarget - this.titleHeroSpin) * (1 - Math.exp(-8 * dt));
      this.player.characterYaw = -0.36 + this.titleHeroSpin;

      const px = this.course.startPos.x;
      const py = this.course.startPos.y;
      const pz = this.course.startPos.z;
      const sway = Math.sin(this.simTime * 0.35);

      const camX = px - 3.6 + sway * 0.32;
      const camY = py + 2.38 + Math.cos(this.simTime * 0.28) * 0.14;
      const camZ = pz + 6.45 + Math.cos(this.simTime * 0.35) * 0.25;

      const focusX = px - 1.95 + sway * 0.12;
      const focusY = py + 1.82;
      const focusZ = pz - 1.0;

      const k = 1 - Math.exp(-4.5 * dt);
      this.camPos.lerp(this._v1.set(camX, camY, camZ), k);
      this.camTarget.lerp(this._v2.set(focusX, focusY, focusZ), k);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camTarget);
      const nextTitleFov = dampFov(this.camera.fov, FOV_TITLE, dt);
      if (shouldUpdateFovProjection(this.camera.fov, nextTitleFov)) {
        this.camera.fov = nextTitleFov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    // True 360° Free-Orbit Heroic Third-Person Camera (orbits smoothly around idle character to view front face!)
    const speed = vecLength(this.player.vel);
    const speedKmh = speed * 3.6;
    const speedNorm = Math.min(1, speed / 60);
    const isIdleInspect = this.player.grounded && speed < 1.8 && !this.player.swinging;

    const desiredYaw = this.player.yaw;
    const dist = isIdleInspect
      ? 6.4
      : 7.0 + speedNorm * 3.1 + (this.player.swinging ? 1.9 : 0);
    const cosPitch = Math.cos(this.camPitch);
    const sinPitch = Math.sin(this.camPitch);
    const horizDist = dist * cosPitch;
    const vertOffset = (isIdleInspect ? 2.6 : 3.4) + dist * sinPitch - (this.player.diving ? 1.2 : 0);

    const sinY = Math.sin(desiredYaw);
    const cosY = Math.cos(desiredYaw);
    const rightX = -cosY;
    const rightZ = sinY;
    const shoulderOffset = isIdleInspect ? 0.18 : this.player.swinging ? 0.55 : 0.85;

    const desiredCamX = this.player.pos.x - sinY * horizDist + rightX * shoulderOffset;
    const desiredCamZ = this.player.pos.z - cosY * horizDist + rightZ * shoulderOffset;
    const camOverLake = this.player.inWater || isInsideWater(desiredCamX, desiredCamZ);
    const desiredCamY = camOverLake
      ? clampCameraAboveWater(this.player.pos.y + vertOffset, true, 0.08)
      : Math.max(1.5, this.player.pos.y + vertOffset);

    this._v1.set(desiredCamX, desiredCamY, desiredCamZ);

    const lookAhead = isIdleInspect ? 1.6 : 10.5 + speedNorm * 7;
    const lookPitchY = -sinPitch * (isIdleInspect ? 2.4 : 6.2);
    this._v2.set(
      this.player.pos.x + sinY * lookAhead + rightX * (shoulderOffset * 0.4),
      this.player.pos.y + (isIdleInspect ? 2.25 : 2.95) + lookPitchY + (this.player.swinging ? 1.2 : 0),
      this.player.pos.z + cosY * lookAhead + rightZ * (shoulderOffset * 0.4),
    );

    const posAlpha = 1 - Math.exp(-12.5 * dt);
    const lookAlpha = 1 - Math.exp(-15.5 * dt);
    this.camPos.lerp(this._v1, posAlpha);
    if (this.player.inWater || isInsideWater(this.camPos.x, this.camPos.z)) {
      this.camPos.y = clampCameraAboveWater(this.camPos.y, true, 0.08);
    }
    this.camTarget.lerp(this._v2, lookAlpha);

    const shake = this.player.cameraTrauma * this.player.cameraTrauma * 0.48;
    const sx = shake > 0.001 ? Math.sin(this.simTime * 57) * shake : 0;
    const sy = shake > 0.001 ? Math.cos(this.simTime * 49) * shake : 0;

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camTarget);

    // Dynamic kinetic swing & dive FOV (62 deg base -> 78-82 deg at 450 km/h; instant return when paused)
    const targetFov = computeKineticFov(
      speedKmh,
      this.player.diving,
      this.graphicsQuality,
      this.phase,
    );
    const nextFov = dampFov(this.camera.fov, targetFov, dt, this.phase !== 'playing');
    if (shouldUpdateFovProjection(this.camera.fov, nextFov)) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private emitHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmit < 95) return;
    this.lastHudEmit = now;

    const speedKmh = Math.round(vecLength(this.player.vel) * 3.6);
    const altitudeM = Math.max(0, Math.round(this.player.pos.y));

    const checkpoints = this.course.checkpoints;
    const nextCp =
      this.activeCheckpointIndex < checkpoints.length
        ? checkpoints[this.activeCheckpointIndex]
        : null;

    let nextDist = 0;
    let cpX: number | null = null;
    let cpY: number | null = null;
    let cpInFront = true;

    if (nextCp) {
      nextDist = Math.round(
        Math.hypot(
          nextCp.x - this.player.pos.x,
          nextCp.y - this.player.pos.y,
          nextCp.z - this.player.pos.z,
        ),
      );
      this._v3.set(nextCp.x, nextCp.y, nextCp.z).project(this.camera);
      cpInFront = this._v3.z >= -1 && this._v3.z <= 1;
      if (cpInFront) {
        cpX = (this._v3.x * 0.5 + 0.5) * 100;
        cpY = (-this._v3.y * 0.5 + 0.5) * 100;
      }
    }

    let anchorX: number | null = null;
    let anchorY: number | null = null;
    if (this.player.candidateAnchor) {
      const p = this.player.candidateAnchor.point;
      this._v3.set(p.x, p.y, p.z).project(this.camera);
      if (this._v3.z >= -1 && this._v3.z <= 1) {
        anchorX = (this._v3.x * 0.5 + 0.5) * 100;
        anchorY = (-this._v3.y * 0.5 + 0.5) * 100;
      }
    }

    const gps = worldToLatLng(this.player.pos.x, this.player.pos.z);
    const bests = loadBestTimes();

    // Project active Bosses, Witches & Decoys to minimap GPS & screen-space overhead indicators
    const bossMarkers: BossMapPoint[] = [];
    const bossIndicators: BossScreenIndicator[] = [];
    const mainBossEntity = getFocusedBossEntity(this.combat, this.player.pos);
    let remainingBossesInEncounter = 0;
    let witchesAlive = 0;
    let witchesTotal = 0;

    for (let i = 0; i < this.combat.villains.length; i++) {
      const v = this.combat.villains[i];
      if (v.kind === 'witch') {
        witchesTotal++;
        if (v.alive) witchesAlive++;
      } else if (v.kind === 'doom' && !v.isDecoy && v.alive) {
        remainingBossesInEncounter++;
      }
      if (!v.alive) continue;

      const vGps = worldToLatLng(v.pos.x, v.pos.z);
      bossMarkers.push({
        id: v.id,
        kind: v.kind,
        bossId: v.bossId,
        tier: v.tier,
        label: v.name,
        lat: vGps.lat,
        lng: vGps.lng,
        hp: Math.ceil(v.hp),
        maxHp: v.maxHp,
        webbed: v.webbedTimer > 0,
      });

      this._v3.set(v.pos.x, v.pos.y + 3.95 * v.scale, v.pos.z).project(this.camera);
      const inFront = this._v3.z >= -1 && this._v3.z <= 1;
      const sx = inFront
        ? Math.max(4, Math.min(96, (this._v3.x * 0.5 + 0.5) * 100))
        : this._v3.x > 0
          ? 6
          : 94;
      const sy = inFront
        ? Math.max(10, Math.min(86, (-this._v3.y * 0.5 + 0.5) * 100))
        : 50;
      const distM = Math.round(
        Math.hypot(
          v.pos.x - this.player.pos.x,
          v.pos.y - this.player.pos.y,
          v.pos.z - this.player.pos.z,
        ),
      );

      bossIndicators.push({
        id: v.id,
        kind: v.kind,
        bossId: v.bossId,
        tier: v.tier,
        name: v.name,
        color: v.color,
        hp: Math.ceil(v.hp),
        maxHp: v.maxHp,
        webbed: v.webbedTimer > 0,
        screenX: sx,
        screenY: sy,
        inFront,
        distanceM: distM,
      });
    }

    const activeBossDef = mainBossEntity
      ? getBossById(mainBossEntity.bossId)
      : this.combat.activeBossId
        ? getBossById(this.combat.activeBossId)
        : null;
    const totalBossHp = this.combat.villains.reduce(
      (s, v) => s + (v.alive && !v.isDecoy ? v.hp : 0),
      0,
    );
    const totalBossMaxHp = this.combat.villains.reduce((s, v) => s + (!v.isDecoy ? v.maxHp : 0), 0);
    const bossTitle = activeBossDef
      ? activeBossDef.name.toUpperCase()
      : 'SUPERVILLAIN ENCOUNTER';

    this.callbacks.onHudUpdate({
      speedKmh,
      altitudeM: Math.round(this.player.pos.y),
      hp: Math.ceil(this.player.hp),
      maxHp: this.player.maxHp,
      damageFlash: this.damageFlash,
      swinging: this.player.swinging,
      diving: this.player.diving,
      inWater: this.player.inWater,
      waterMode: this.player.waterMode,
      suitWetness: this.player.suitWetness,
      knockbackActive: this.player.knockbackTimer > 0 || this.player.trainCarryTimer > 0,
      stoppingActive: this.player.stoppingActive,
      pushingActive: this.player.pushingActive,
      stoppingTargetKind: this.player.stoppingTargetKind,
      stoppingPrompt: this.stoppingPrompt,
      wallClimbing: this.player.wallClimbing,
      wallClinging: this.player.wallClinging,
      wallRunMode: this.player.wallRunMode,
      grounded: this.player.grounded,
      swingChain: this.player.swingChain,
      checkpointIndex: this.activeCheckpointIndex,
      totalCheckpoints: checkpoints.length,
      nextCheckpointDist: nextDist,
      elapsedSec: this.raceElapsedSec,
      bestTimeSec: bests[this.course.id] ?? null,
      topSpeedKmh: Math.round(this.player.topSpeedKmh),
      hasCandidateAnchor: this.player.candidateAnchor !== null,
      anchorScreenX: anchorX,
      anchorScreenY: anchorY,
      checkpointScreenX: cpX,
      checkpointScreenY: cpY,
      checkpointInFront: cpInFront,
      playerX: this.player.pos.x,
      playerZ: this.player.pos.z,
      playerLat: gps.lat,
      playerLng: gps.lng,
      playerYaw: this.player.characterYaw,
      distanceFromCenterM: Math.round(this.player.distanceFromCenter),
      unlockedRadiusM: this.unlockedRadiusM,
      nearBoundary: this.player.nearBoundary,
      boundaryNotice: getBoundaryLockNotice(this.playerProgress.level),
      neighborhoodLabel: getDhakaNeighborhoodName(this.player.pos.x, this.player.pos.z),
      liveTrains: this.cityVisuals.getLiveTrainMapPoints(),
      courseId: this.course.id,
      courseName: this.course.name,
      momentumNorm: Math.min(1, speedKmh / 190),
      actionBanner: this.actionBannerTimer > 0 ? this.actionBanner : null,
      pointerLocked: this.pointerLocked,
      playerLevel: this.playerProgress.level,
      playerXp: this.playerProgress.xp,
      nextLevelXp: getXpForNextLevel(this.playerProgress.level),
      playerCoins: this.playerProgress.coins,
      equippedSkinId: this.playerProgress.equippedSkinId,
      abilities: this.playerProgress.abilities,
      availableSkillPoints: getAvailableSkillPoints(this.playerProgress),
      xpGainText: this.xpGainTimer > 0 ? this.xpGainText : null,
      coinGainText: this.coinGainTimer > 0 ? this.coinGainText : null,
      bossActive: this.combat.active,
      bossId: mainBossEntity ? mainBossEntity.bossId : this.combat.activeBossId,
      bossTier: mainBossEntity ? mainBossEntity.tier : this.combat.activeBossTier,
      bossDifficulty: mainBossEntity ? mainBossEntity.difficulty : this.combat.activeBossDifficulty,
      bossThreatClass: activeBossDef ? activeBossDef.threatClass : null,
      bossGrounded: Boolean(mainBossEntity?.isGrounded),
      bossAccentColor: mainBossEntity ? mainBossEntity.color : this.combat.activeBossAccent,
      bossWave: this.combat.wave,
      gauntletStage: this.combat.gauntletStage,
      gauntletCycle: this.combat.gauntletCycle,
      isFinalAllTenWave: this.combat.isFinalAllTenWave,
      remainingBossesInEncounter,
      totalBossesInEncounter: this.combat.totalBossesInEncounter,
      nextBossSpawnSec: Math.max(0, Math.ceil(this.combat.nextSpawnTimer)),
      bossTitle,
      bossHp: Math.ceil(mainBossEntity && mainBossEntity.alive ? mainBossEntity.hp : totalBossHp),
      bossMaxHp:
        mainBossEntity && mainBossEntity.alive ? mainBossEntity.maxHp : Math.max(1, totalBossMaxHp),
      bossWebbedSec:
        mainBossEntity && mainBossEntity.alive ? Number(mainBossEntity.webbedTimer.toFixed(1)) : 0,
      bossRage: mainBossEntity && mainBossEntity.alive ? Math.round(mainBossEntity.rage) : 0,
      bossForceFieldPct:
        mainBossEntity &&
        mainBossEntity.alive &&
        mainBossEntity.forceFieldMaxHp > 0 &&
        mainBossEntity.forceFieldTimer > 0
          ? Math.round((mainBossEntity.forceFieldHp / mainBossEntity.forceFieldMaxHp) * 100)
          : 0,
      bossIllusionActive:
        this.combat.illusionFogTimer > 0 ||
        this.combat.villains.some((v) => v.alive && v.isDecoy),
      bossBattleworldActive: this.combat.battleworldActive,
      bossTelekinesisActive: this.combat.telekinesisActive,
      bossStatusAlert: this.combat.bossStatusAlert,
      playerSnared: this.combat.playerSnareTimer > 0,
      witchesAlive,
      witchesTotal,
      bossMarkers,
      bossIndicators,
      defeatedBossIds: this.playerProgress.defeatedBossIds,
      webBlastCooldownNorm:
        this.combat.webBlastMaxCooldown > 0
          ? Math.min(1, this.combat.webBlastCooldown / this.combat.webBlastMaxCooldown)
          : 0,
      combatComboCount: this.combat.comboCount,
      meleeChargeNorm: this.player.meleeChargeNorm,
      meleeChargeFull: this.player.meleeChargeFull,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastNow) / 1000;
    this.lastNow = now;

    // TRUE 100% PAUSE FREEZE: Zero physics, aviation, trains, traffic, combat, particles, water, or timers!
    if (isSimulationFrozen(this.phase)) {
      this.postProcessing.render();
      if (this.isSoftwareGl) {
        this.frameId = window.setTimeout(this.tick, 140);
      } else {
        this.frameId = requestAnimationFrame(this.tick);
      }
      return;
    }

    const dt = computeSimulationDelta(rawDt, this.phase);

    this.simTime += dt;
    if (this.actionBannerTimer > 0) {
      this.actionBannerTimer = Math.max(0, this.actionBannerTimer - dt);
    }
    if (this.xpGainTimer > 0) {
      this.xpGainTimer = Math.max(0, this.xpGainTimer - dt);
    }
    if (this.coinGainTimer > 0) {
      this.coinGainTimer = Math.max(0, this.coinGainTimer - dt);
    }
    if (this.metroRaceCooldown > 0) {
      this.metroRaceCooldown = Math.max(0, this.metroRaceCooldown - dt);
    }

    // Animate autonomous 6-coach Dhaka Metro Rail trains, frustum-culled street traffic & Dhaka Skies Aviation!
    this.cityVisuals.updateMetroTrains(dt, this.simTime, this.player.pos.z);
    this.traffic.update(this.player.pos.z, dt, {
      playerX: this.player.pos.x,
      drawRadiusM: this.graphicsConfig.chunkDrawRadius,
      frustum: this.chunkStreamer.frustum,
    });
    this.aviation.update(dt, this.player.pos);

    // Update dynamic circular Dhaka horizon boundary intensity based on proximity to unlocked radius
    const boundaryWarningStart = Math.max(0, this.unlockedRadiusM - 540);
    const boundaryAlpha = THREE.MathUtils.clamp(
      (this.player.distanceFromCenter - boundaryWarningStart) /
        Math.max(1, this.unlockedRadiusM - boundaryWarningStart),
      0,
      1,
    );
    this.cityVisuals.setBoundaryIntensity(boundaryAlpha, this.simTime);

    // Animate glowing checkpoint rings
    for (let i = 0; i < this.checkpointGroups.length; i++) {
      const g = this.checkpointGroups[i];
      if (!g.visible) continue;
      g.rotation.y = this.simTime * 1.15 + i * 0.5;
      const core = g.userData.core as THREE.Mesh;
      if (core) {
        core.rotation.x = this.simTime * 2.1;
        core.rotation.z = this.simTime * 1.4;
      }
    }

    if (this.phase === 'playing') {
      this.runSurvivalSec += dt;
      if (this.damageFlash > 0) {
        this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
      }

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        const input = this.sampleInput();
        const abilityStats = getAbilityStats(this.playerProgress.abilities);
        this.player.maxHp = abilityStats.maxHp;

        if (
          !this.raceStarted &&
          this.course.checkpoints.length > 0 &&
          (input.forward ||
            input.moveAxisZ > 0.2 ||
            input.swingHeld ||
            input.jumpJustPressed ||
            vecLength(this.player.vel) > 3)
        ) {
          this.raceStarted = true;
        }
        if (this.raceStarted && this.course.checkpoints.length > 0) {
          this.raceElapsedSec += dt;
        }

        const localBuildings =
          this.chunkStreamer.activeColliders.length > 0
            ? this.chunkStreamer.activeColliders
            : this.buildings;

        // Carry Spider-Man smoothly with any aircraft he is standing on or web-swinging from
        this.aviation.contacts.carry(this.player);
        const airAnchor = this.aviation.contacts.findAirAnchor(
          this.player.pos,
          this.player.yaw,
          this.camPitch,
        );

        const events = stepPlayerSimulation(
          this.player,
          input,
          localBuildings,
          this.course.checkpoints,
          this.activeCheckpointIndex,
          this.simTime,
          dt,
          this.unlockedRadiusM,
          this.traffic.getActiveVehicleColliders(),
          this.cityVisuals.getTrainColliders(),
          this.camPitch,
          {
            swingSpeedMult: abilityStats.swingSpeedMult,
            brakePowerMult: abilityStats.brakePowerMult,
            pushSpeedMs: abilityStats.pushSpeedMs,
            hpRegenPerSec: abilityStats.hpRegenPerSec,
            speedSlowMult: this.combat.playerSnareTimer > 0 ? 0.58 : 1.0,
            telekinesisLocked: this.combat.telekinesisActive,
            airAnchor,
          },
        );

        // Resolve aircraft top-deck landing/riding, dynamic web anchor attachment, and gentle side/bottom push-out
        this.aviation.contacts.resolve(this.player);

        // Apply non-lethal helicopter crash explosion shove + 3D boom audio
        const blastDists = this.aviation.applyExplosions(this.player);
        for (let b = 0; b < blastDists.length; b++) {
          this.audio.playExplosion(blastDists[b]);
        }

        // Apply Superhero Train / Vehicle Stopping + Forward Pushing Power!
        if (events.brakingTargetKind === 'train' && events.brakingTargetId) {
          const res = this.cityVisuals.applyTrainBraking(
            events.brakingTargetId,
            events.brakingDecel,
            dt,
            events.brakingHoldStopped,
            events.pushVelZ,
          );
          const sparkDirX = -Math.sin(this.player.characterYaw);
          const sparkDirZ = -Math.cos(this.player.characterYaw);
          if (this.player.pushingActive) {
            this.stoppingPrompt = 'PUSHING METRO FORWARD! (HOLD LEFT CLICK + W)';
            if (Math.random() < 0.72) {
              this.aaaParticles.emitBrakingSparks(
                this.player.pos.x,
                this.player.pos.y + 0.08,
                this.player.pos.z,
                sparkDirX,
                sparkDirZ,
                0.75,
              );
            }
          } else if (res.speed > 0.25) {
            this.stoppingPrompt = 'BRACING MRT-6 WITH 16-STRAND WEB BARRAGE!';
            this.trainScreechTimer -= dt;
            if (this.trainScreechTimer <= 0) {
              this.trainScreechTimer = 0.34;
              this.audio.playTrainBrakeScreech(Math.min(1, res.speed / 35));
            }
            if (Math.random() < 0.88) {
              this.aaaParticles.emitBrakingSparks(
                this.player.pos.x,
                this.player.pos.y + 0.08,
                this.player.pos.z,
                sparkDirX,
                sparkDirZ,
                Math.min(1.6, 0.75 + res.speed * 0.04),
              );
            }
          } else {
            this.stoppingPrompt = 'MRT-6 AT 0 KM/H — PRESS W / ↑ TO PUSH OR RELEASE';
          }
          if (res.stoppedNow) {
            this.audio.playCheckpoint(2);
            this.aaaParticles.emitBrakingSparks(
              this.player.pos.x,
              this.player.pos.y + 0.12,
              this.player.pos.z,
              sparkDirX,
              sparkDirZ,
              1.9,
            );
            this.aaaParticles.emitHardLandingDust(
              this.player.pos.x,
              this.player.pos.y + 0.05,
              this.player.pos.z,
              26,
            );
            this.awardRewards(250, 75, 'MRT-6 STOPPED!');
            this.actionBanner = 'MRT-6 STOPPED! +250 XP';
            this.actionBannerTimer = 3.0;
            this.stoppingPrompt = 'MRT-6 STOPPED! +250 XP · HOLD + W TO PUSH';
          }
        } else if (events.brakingTargetKind === 'vehicle' && events.brakingTargetId) {
          const res = this.traffic.applyVehicleBraking(
            events.brakingTargetId,
            events.brakingDecel,
            dt,
            events.brakingHoldStopped,
            events.pushVelZ,
          );
          const sparkDirX = -Math.sin(this.player.characterYaw);
          const sparkDirZ = -Math.cos(this.player.characterYaw);
          if (this.player.pushingActive) {
            this.stoppingPrompt = 'PUSHING VEHICLE FORWARD! (HOLD LEFT CLICK + W)';
          } else if (res.speed > 0.25) {
            this.stoppingPrompt = 'HOLD LEFT CLICK — BRACING VEHICLE!';
            if (Math.random() < 0.65) {
              this.aaaParticles.emitBrakingSparks(
                this.player.pos.x,
                this.player.pos.y + 0.08,
                this.player.pos.z,
                sparkDirX,
                sparkDirZ,
                0.7,
              );
            }
          } else {
            this.stoppingPrompt = 'VEHICLE HELD — PRESS W / ↑ TO PUSH OR RELEASE';
          }
          if (res.stoppedNow) {
            this.audio.playCheckpoint(1);
            this.aaaParticles.emitBrakingSparks(
              this.player.pos.x,
              this.player.pos.y + 0.12,
              this.player.pos.z,
              sparkDirX,
              sparkDirZ,
              1.35,
            );
            this.awardRewards(20, 15, 'VEHICLE STOPPED! +15 COINS');
            this.stoppingPrompt = 'VEHICLE STOPPED! HOLD + W TO PUSH';
          }
        } else if (this.player.wallClinging) {
          this.stoppingPrompt = 'WALL CLINGING — RELEASE OR SPACE TO WALL-JUMP';
        } else if (events.canBraceTargetKind === 'train') {
          this.stoppingPrompt = 'HOLD LEFT CLICK — STOP ONCOMING METRO!';
        } else if (events.canBraceTargetKind === 'vehicle') {
          this.stoppingPrompt = 'HOLD LEFT CLICK — STOP VEHICLE!';
        } else if (events.canWallCling && !this.player.grounded) {
          this.stoppingPrompt = 'HOLD LEFT CLICK — CLING TO BUILDING WALL';
        } else if (this.player.stoppingActive) {
          this.stoppingPrompt = 'HOLD LEFT CLICK — BRACING!';
        } else {
          this.stoppingPrompt = null;
        }

        if (events.hpDamageTaken > 0) {
          this.damageFlash = 1.0;
          this.lastDamageCause = events.hpDamageCause ?? this.lastDamageCause;
          this.audio.playPlayerDamage();
        }

        // Hold Left-Click Charged Heavy Power Punch tracking (0.25s -> 3.0s MAX CHARGE!)
        const canChargePunch =
          this.leftMouseHeld &&
          events.brakingTargetKind === 'none' &&
          !this.player.wallClinging &&
          !this.player.swinging &&
          !this.player.inWater &&
          this.player.hp > 0;
        if (canChargePunch) {
          this.leftMouseHoldSec = Math.min(3.5, this.leftMouseHoldSec + dt);
          this.player.meleeChargeNorm = computeChargeMeterNorm(this.leftMouseHoldSec);
          this.player.meleeChargeFull = this.leftMouseHoldSec >= CHARGE_FULL_DURATION_SEC;
          this.audio.updateChargeHum(this.player.meleeChargeNorm, this.player.meleeChargeFull);
        } else {
          this.player.meleeChargeNorm = 0;
          this.player.meleeChargeFull = false;
          this.audio.updateChargeHum(0, false);
        }

        // Smart Context Left-Click 4-Hit Martial Arts Combo & 3.0s Charged Super Power Punch
        if (
          (input.attackJustReleased || input.attackJustPressed) &&
          events.brakingTargetKind === 'none' &&
          !this.player.wallClinging
        ) {
          const chargeSec = input.attackJustReleased ? (input.attackChargeSec ?? 0) : 0;
          const melee = performPlayerMeleeAttack(
            this.combat,
            this.player,
            this.player.yaw,
            abilityStats.meleeDamage,
            abilityStats.meleeStaggerSec,
            chargeSec,
          );
          if (melee.wasCountered) {
            this.damageFlash = 0.9;
            this.lastDamageCause = `${melee.targetName ?? 'Red Skull'}'s Tactical Counterattack`;
            this.audio.playBlockClang();
            this.audio.playPlayerDamage();
            if (melee.hitPos) {
              this.aaaParticles.emitImpactRing(
                melee.hitPos.x,
                melee.hitPos.y,
                melee.hitPos.z,
                0xf97316,
                3.4,
                0.3,
                false,
              );
            }
            if (melee.bannerOverride) {
              this.actionBanner = melee.bannerOverride;
              this.actionBannerTimer = 2.0;
            }
          } else if (melee.wasGuardBlocked) {
            this.audio.playBlockClang();
            if (melee.hitPos) {
              this.aaaParticles.emitImpactRing(
                melee.hitPos.x,
                melee.hitPos.y,
                melee.hitPos.z,
                0xfbbf24,
                3.2,
                0.28,
                false,
              );
              this.aaaParticles.emitCombatHit(
                melee.hitPos.x,
                melee.hitPos.y,
                melee.hitPos.z,
                false,
                0xfbbf24,
              );
            }
            if (melee.bannerOverride) {
              this.actionBanner = melee.bannerOverride;
              this.actionBannerTimer = 1.9;
            }
          } else if (melee.hit) {
            const isSuperPunch = melee.chargeTier === 'super-power-punch' || melee.wasGuardBroken;
            if (isSuperPunch) {
              this.audio.playSuperPowerPunch();
              this.hitstopTimer = 0.06;
              if (melee.hitPos) {
                this.aaaParticles.emitImpactRing(
                  melee.hitPos.x,
                  melee.hitPos.y,
                  melee.hitPos.z,
                  0x38bdf8,
                  8.5,
                  0.44,
                  true,
                );
                this.aaaParticles.emitCombatHit(
                  melee.hitPos.x,
                  melee.hitPos.y,
                  melee.hitPos.z,
                  true,
                  0x38bdf8,
                );
              }
            } else {
              if (melee.comboStep === 3 || melee.comboStep === 4) {
                this.audio.playKickWhoosh();
              }
              this.audio.playMeleeHit(melee.comboStep);
              if (melee.hitPos) {
                this.aaaParticles.emitCombatHit(
                  melee.hitPos.x,
                  melee.hitPos.y,
                  melee.hitPos.z,
                  melee.comboStep >= 3,
                );
              }
              if (melee.comboStep >= 3) {
                this.hitstopTimer = 0.032;
              }
            }
            if (melee.bannerOverride) {
              this.actionBanner = melee.bannerOverride;
              this.actionBannerTimer = isSuperPunch ? 2.4 : 1.8;
            } else if (melee.targetDefeated && melee.targetName && !melee.wasDecoy) {
              this.awardRewards(45, 65, `${melee.targetName} DEFEATED`);
              this.actionBanner = `${melee.targetName} DEFEATED!`;
              this.actionBannerTimer = 2.0;
            }
          } else if (chargeSec >= CHARGE_FULL_DURATION_SEC) {
            // Tactile full-charge shockwave punch even on open air!
            this.player.meleeComboStep = 5;
            this.player.meleeAnimTimer = 0.5;
            this.audio.playSuperPowerPunch();
            this.player.cameraTrauma = Math.min(1, this.player.cameraTrauma + 0.24);
            this.spiderMan.rightHandTip.getWorldPosition(this._v3);
            this.aaaParticles.emitImpactRing(
              this._v3.x,
              this._v3.y,
              this._v3.z,
              0x38bdf8,
              6.0,
              0.36,
              true,
            );
          }
        }

        // Right-Click Web-Shooter Stun Blast (Preserves 100% Boss Web-Trap + Adds Helicopter Rotor Web-Trap!)
        if (input.webShotJustPressed) {
          const cp = Math.cos(-this.camPitch);
          this._v1.set(this.player.pos.x, this.player.pos.y + 2.4, this.player.pos.z);
          this._v2
            .set(Math.sin(this.player.yaw) * cp, Math.sin(-this.camPitch), Math.cos(this.player.yaw) * cp)
            .normalize();
          const heliTarget = this.aviation.helicopters.findWebTarget(this._v1, this._v2);
          let heliWebbed = false;
          if (heliTarget && this.aviation.helicopters.webTrap(heliTarget)) {
            heliWebbed = true;
            this.player.webShootAnimTimer = 0.28;
            this.audio.playWebFire();
            this.audio.playWebTrapHit();
            this.spiderMan.rightHandTip.getWorldPosition(this._v3);
            this.aaaParticles.emitWebBurst(this._v3.x, this._v3.y, this._v3.z, false);
            this.aaaParticles.emitWebBurst(heliTarget.pos.x, heliTarget.pos.y + 4.8, heliTarget.pos.z, true);
            this.awardRewards(25, 35, 'HELICOPTER WEBBED');
            this.actionBanner = 'HELICOPTER ROTOR WEBBED!';
            this.actionBannerTimer = 2.6;
          }

          const fired = firePlayerWebBlast(
            this.combat,
            this.player,
            this.player.yaw,
            this.camPitch,
            abilityStats.webCooldownSec,
          );
          if (fired && !heliWebbed) {
            this.audio.playWebFire();
            this.spiderMan.rightHandTip.getWorldPosition(this._v3);
            this.aaaParticles.emitWebBurst(this._v3.x, this._v3.y, this._v3.z, false);
          }
        }

        // Step 10-Tier Progressive Dhaka Supervillain Boss Encounter Simulation
        const combatEvents = stepCombatSimulation(
          this.combat,
          this.player,
          dt,
          this.simTime,
          abilityStats,
          this.course.id === 'freeroam',
          this.buildings,
          this.playerProgress.level,
        );
        this.syncBattleworldAndAtmosphere(combatEvents.battleworldChanged);
        if (combatEvents.waveSpawned !== null) {
          this.audio.playBossSpawn();
        }
        if (combatEvents.arcaneCastCount > 0) {
          this.audio.playArcaneCast();
        }
        if (combatEvents.webTrapHitCount > 0) {
          this.audio.playWebTrapHit();
          this.awardRewards(15, 20, 'WEB TRAP');
        }
        if (combatEvents.playerDamageTaken > 0) {
          this.damageFlash = 1.0;
          this.lastDamageCause = combatEvents.playerDamageCause ?? 'Supervillain Attack';
          this.audio.playPlayerDamage();
          this.player.cameraTrauma = Math.min(1, this.player.cameraTrauma + 0.42);
          if (combatEvents.playerKnockbackVel) {
            this.player.vel.x = combatEvents.playerKnockbackVel.x;
            this.player.vel.y = Math.max(this.player.vel.y, combatEvents.playerKnockbackVel.y);
            this.player.vel.z = combatEvents.playerKnockbackVel.z;
            this.player.grounded = false;
          }
        }
        if (combatEvents.defeatedBossIdsThisStep.length > 0) {
          for (let dIdx = 0; dIdx < combatEvents.defeatedBossIdsThisStep.length; dIdx++) {
            this.playerProgress = markBossDefeated(
              this.playerProgress,
              combatEvents.defeatedBossIdsThisStep[dIdx],
            );
          }
          savePlayerProgress(this.playerProgress);
        }
        if (combatEvents.waveCleared !== null) {
          if (combatEvents.bossDefeatedId) {
            this.playerProgress = markBossDefeated(
              this.playerProgress,
              combatEvents.bossDefeatedId,
            );
            savePlayerProgress(this.playerProgress);
          }
          const bossLabel = combatEvents.gauntletCompleted
            ? 'ALL-10 GAUNTLET COMPLETE'
            : combatEvents.bossDefeatedId
              ? `${getBossById(combatEvents.bossDefeatedId).name.toUpperCase()} DEFEATED`
              : `WAVE ${combatEvents.waveCleared} CLEARED`;
          this.awardRewards(
            combatEvents.xpRewarded,
            combatEvents.coinsRewarded,
            bossLabel,
          );
          this.audio.playCourseComplete();
        }
        if (combatEvents.bannerText) {
          this.actionBanner = combatEvents.bannerText;
          this.actionBannerTimer =
            combatEvents.finalWaveSpawned || combatEvents.gauntletCompleted ? 4.4 : 2.8;
        }

        // Check Spider-Man Defeat (0 HP -> AAA Game Over Screen!)
        if (this.player.hp <= 0) {
          this.phase = 'gameover';
          this.clearInputs();
          this.exitPointerLock();
          this.audio.updateWind(0, false);
          this.emitHud(true);
          this.callbacks.onPlayerDefeated({
            cause: this.lastDamageCause,
            survivalSec: this.runSurvivalSec,
            wavesCleared: this.combat.wavesCleared,
            villainsDefeated: this.combat.totalVillainsDefeated,
            topSpeedKmh: Math.round(this.player.topSpeedKmh),
            coinsEarned: this.runCoinsEarned,
          });
        }

        if (!this.player.grounded) {
          if (this.player.pos.y > this.airbornePeakY) {
            this.airbornePeakY = this.player.pos.y;
          }
        } else if (!events.landed) {
          this.airbornePeakY = this.player.pos.y;
        }

        if (events.trainCarryHit) {
          this.audio.playLanding(28);
          this.aaaParticles.emitCombatHit(this.player.pos.x, this.player.pos.y + 1.0, this.player.pos.z, true);
          this.aaaParticles.emitBrakingSparks(
            this.player.pos.x,
            this.player.pos.y + 0.4,
            this.player.pos.z,
            -Math.sin(this.player.characterYaw),
            -Math.cos(this.player.characterYaw),
            1.2,
          );
          this.actionBanner = 'METRO TRAIN COLLISION! (-14 HP · HOLD LEFT CLICK TO STOP)';
          this.actionBannerTimer = 2.4;
        } else if (events.trainCarryActive && Math.random() < 0.72) {
          this.aaaParticles.emitBrakingSparks(
            this.player.pos.x,
            this.player.pos.y + 0.25,
            this.player.pos.z,
            -Math.sin(this.player.characterYaw),
            -Math.cos(this.player.characterYaw),
            0.7,
          );
        }

        if (events.swingStarted && this.player.anchor) {
          this.audio.playWebFire();
          const ap = this.player.anchor.point;
          const handTip =
            this.player.anchor.side < 0
              ? this.spiderMan.leftHandTip
              : this.spiderMan.rightHandTip;
          handTip.getWorldPosition(this._v3);
          this.aaaParticles.emitWebBurst(this._v3.x, this._v3.y, this._v3.z, false);
          this.aaaParticles.emitWebBurst(ap.x, ap.y, ap.z, true);
        }
        if (events.swingReleased) {
          this.audio.playSwingRelease();
          this.aaaParticles.emitTakeoffDust(this.player.pos.x, this.player.pos.y + 1.1, this.player.pos.z, true);
          const chainBonus = Math.min(20, this.player.swingChain * 2);
          const coinReward = 15 + Math.min(30, this.player.swingChain * 4);
          this.awardRewards(
            10 + chainBonus,
            coinReward,
            this.player.swingChain > 1 ? `SWING ×${this.player.swingChain}` : 'WEB SWING',
          );
        }
        if (events.jumped) {
          this.audio.playJump(false);
          this.aaaParticles.emitTakeoffDust(this.player.pos.x, this.player.pos.y + 0.08, this.player.pos.z, false);
        }
        if (events.zipped) {
          this.audio.playJump(true);
          this.aaaParticles.emitTakeoffDust(this.player.pos.x, this.player.pos.y + 1.2, this.player.pos.z, true);
          this.awardRewards(8, 10, 'AIR ZIP');
        }
        if (events.landed) {
          const dropHeight = Math.max(0, this.airbornePeakY - this.player.pos.y);
          this.airbornePeakY = this.player.pos.y;
          if (events.landingImpact > 5 || dropHeight > 8) {
            this.audio.playLanding(events.landingImpact);
            const effectiveImpact = Math.max(events.landingImpact, dropHeight > 20 ? 22 + (dropHeight - 20) * 0.4 : dropHeight * 0.9);
            this.aaaParticles.emitHardLandingDust(
              this.player.pos.x,
              this.player.pos.y + 0.06,
              this.player.pos.z,
              effectiveImpact,
            );
          }
        }
        if (events.waterSplash) {
          this.audio.playLanding(14);
          this.aaaParticles.emitWaterSplash(this.player.pos.x, 0.08, this.player.pos.z, 1.2);
          if (this.player.inWater) {
            this.actionBanner = 'AGARGAON LAKE · PRESS SPACE OR E TO LAUNCH OUT';
            this.actionBannerTimer = 2.4;
          }
        }
        if (events.trainHit) {
          this.audio.playLanding(22 + events.trainHitStrength * 26);
          this.aaaParticles.emitCombatHit(this.player.pos.x, this.player.pos.y + 1.2, this.player.pos.z, true);
          this.aaaParticles.emitBrakingSparks(
            this.player.pos.x,
            this.player.pos.y + 0.5,
            this.player.pos.z,
            -Math.sin(this.player.characterYaw),
            -Math.cos(this.player.characterYaw),
            1.4,
          );
          this.actionBanner = 'METRO RAIL IMPACT! HOLD LEFT CLICK TO STOP TRAINS';
          this.actionBannerTimer = 2.0;
        }
        if (events.vehicleHit) {
          this.audio.playLanding(16 + events.vehicleHitStrength * 22);
          this.aaaParticles.emitCombatHit(this.player.pos.x, this.player.pos.y + 1.1, this.player.pos.z, false);
          this.actionBanner = 'TRAFFIC IMPACT!';
          this.actionBannerTimer = 1.4;
        }
        if (events.boundaryClamped) {
          this.actionBanner = getBoundaryLockNotice(this.playerProgress.level).toUpperCase();
          this.actionBannerTimer = 2.2;
        }

        // Wall-run XP & Coins reward
        if (this.player.wallClimbing) {
          this.wallRunXpAccum += dt;
          if (this.wallRunXpAccum >= 1.2) {
            this.wallRunXpAccum = 0;
            this.awardRewards(12, 15, 'WALL-RUN');
          }
        } else {
          this.wallRunXpAccum = 0;
        }

        const spdKmh = vecLength(this.player.vel) * 3.6;
        // Brief ~0.25s radial velocity-kick boost when nose-diving (Q) or releasing a high-speed swing arc
        if (this.motionBlurKickTimer > 0) {
          this.motionBlurKickTimer = Math.max(0, this.motionBlurKickTimer - dt);
        }
        const releasedFastSwing = this.prevSwinging && !this.player.swinging && spdKmh >= 105;
        const startedFastDive = !this.prevDiving && this.player.diving && spdKmh >= 95;
        if (releasedFastSwing || startedFastDive) {
          this.motionBlurKickTimer = MOTION_BLUR_KICK_DURATION_SEC;
        } else if (this.player.diving && spdKmh >= 145) {
          this.motionBlurKickTimer = Math.max(this.motionBlurKickTimer, 0.14);
        }
        this.prevSwinging = this.player.swinging;
        this.prevDiving = this.player.diving;

        this.audio.updateWind(spdKmh, true);
        const avSound = this.aviation.soundState(this.player.pos);
        this.audio.updateAviation(
          avSound.planeDist,
          avSound.heliDist,
          avSound.heliRpm,
          avSound.heliStutter,
          true,
        );

        // Award Metro Race XP & Coins when swinging/racing near a moving autonomous Dhaka Metro train
        if (this.metroRaceCooldown <= 0 && spdKmh > 30) {
          const trains = this.cityVisuals.getTrainWorldPositions();
          for (let t = 0; t < trains.length; t++) {
            const tr = trains[t];
            if (tr.speed < 4) continue;
            const d = Math.hypot(this.player.pos.x - tr.x, this.player.pos.y - tr.y, this.player.pos.z - tr.z);
            if (d < 46) {
              this.metroRaceCooldown = 3.5;
              this.awardRewards(25, 40, 'METRO RACE');
              break;
            }
          }
        }

        // High-speed aerodynamic wind streaks (> 110 km/h up to 450 km/h)
        if (spdKmh > 110) {
          this.aaaParticles.emitWindStreaks(
            this.player.pos.x,
            this.player.pos.y,
            this.player.pos.z,
            this.player.vel.x,
            this.player.vel.y,
            this.player.vel.z,
            this.camera.position.x,
            this.camera.position.y,
            this.camera.position.z,
            spdKmh,
            dt,
          );
        }

        // High-Graphics-Only Wet Suit PBR sheen & downward water drips (strictly 0 overhead on Medium/Low!)
        this.player.suitWetness = updateSuitWetness(
          this.player.suitWetness,
          this.player.inWater,
          this.player.waterDepthM,
          spdKmh,
          this.graphicsQuality,
          dt,
        );
        this.spiderMan.setSuitWetness(this.player.suitWetness);
        if (
          this.graphicsQuality === 'high' &&
          !this.player.inWater &&
          this.player.suitWetness > 0.08
        ) {
          this.suitDripAccum += dt * (6 + this.player.suitWetness * 8);
          while (this.suitDripAccum >= 1) {
            this.suitDripAccum -= 1;
            const ox = (Math.random() - 0.5) * 0.72;
            const oy = 0.55 + Math.random() * 1.15;
            const oz = (Math.random() - 0.5) * 0.52;
            this.aaaParticles.emitSuitDrip(
              this.player.pos.x + ox,
              this.player.pos.y + oy,
              this.player.pos.z + oz,
              this.player.vel.x,
              this.player.vel.z,
            );
          }
        } else {
          this.suitDripAccum = 0;
        }

        // Clean expanding concentric water ripple rings while wading/swimming in Agargaon Lake
        if (this.player.inWater) {
          const waterHorizSpd = Math.hypot(this.player.vel.x, this.player.vel.z);
          this.waterRippleTimer -= dt;
          if (this.waterRippleTimer <= 0) {
            this.waterRippleTimer = waterHorizSpd > 1.2 ? 0.26 : 0.78;
            this.aaaParticles.emitWaterRipple(
              this.player.pos.x,
              0.08,
              this.player.pos.z,
              waterHorizSpd > 1.2 ? 2.4 : 1.7,
              waterHorizSpd > 1.2 ? 0.28 : 0.2,
            );
          }
        } else {
          this.waterRippleTimer = 0;
        }

        // Low-altitude Agargaon Lake water-skim spray when swinging within 6m of the water surface
        if (
          !this.player.inWater &&
          this.player.pos.y > 0.08 &&
          this.player.pos.y <= 6.2 &&
          isInsideWater(this.player.pos.x, this.player.pos.z)
        ) {
          this.aaaParticles.emitWaterSkimSpray(
            this.player.pos.x,
            0.08,
            this.player.pos.z,
            this.player.vel.x,
            this.player.vel.z,
            this.player.pos.y - 0.08,
            dt,
          );
        }

        if (events.checkpointHit) {
          const hitCp = this.course.checkpoints[this.activeCheckpointIndex];
          this.hitstopTimer = 0.04;
          if (hitCp) {
            this.aaaParticles.emitCombatHit(hitCp.x, hitCp.y, hitCp.z, true, 0x38bdf8);
          }
          this.activeCheckpointIndex += 1;
          this.updateCheckpointMaterials();

          if (events.courseCompleted) {
            this.awardRewards(150, 250, 'MRT-6 RUN CLEAR');
            this.audio.playCourseComplete();
            const { best, isNewRecord } = saveBestTime(this.course.id, this.raceElapsedSec);
            this.phase = 'gameover';
            this.exitPointerLock();
            this.audio.updateWind(0, false);
            this.emitHud(true);
            this.callbacks.onCourseComplete({
              courseId: this.course.id,
              courseName: this.course.name,
              clearTimeSec: this.raceElapsedSec,
              bestTimeSec: best,
              isNewRecord,
              topSpeedKmh: Math.round(this.player.topSpeedKmh),
              checkpointsHit: this.course.checkpoints.length,
              totalCheckpoints: this.course.checkpoints.length,
              parTimeSec: this.course.parTimeSec,
            });
          } else {
            this.awardRewards(35, 50, 'GATE CLEARED');
            this.audio.playCheckpoint(this.activeCheckpointIndex);
            const nextLabel = this.course.checkpoints[this.activeCheckpointIndex]?.label;
            this.actionBanner = nextLabel
              ? `CHECKPOINT ${this.activeCheckpointIndex}/${this.course.checkpoints.length} · ${nextLabel.toUpperCase()}`
              : `CHECKPOINT ${this.activeCheckpointIndex}/${this.course.checkpoints.length}`;
            this.actionBannerTimer = 1.6;
            this.emitHud(true);
          }
        }
      }
    }

    // Update all 10 Supervillain Bosses, Battleworld platforms, Spider-Man rig, shadow, webs, particles & camera
    this.combatVisuals.sync(this.combat, this.simTime, dt, this.player.pos);
    this.spiderMan.updatePose(this.player, this.simTime, dt);
    // Smart altitude-aware contact shadow disc:
    // - High/Medium (real soft shadows ON): hidden below 8m so it never doubles under Spider-Man's real shadow;
    //   fades in smoothly above 8m as a subtle airborne landing-spot indicator.
    // - Low (real shadows OFF): active normally as the lightweight grounding disc.
    const groundY = this.player.grounded
      ? this.player.pos.y
      : this.sampleGroundSurfaceY(this.player.pos.x, this.player.pos.y, this.player.pos.z);
    const altitude = Math.max(0, this.player.pos.y - groundY);
    const discState = computeShadowDiscState(
      this.activeShadowConfig.shadowsActive,
      this.player.grounded,
      altitude,
      this._shadowDiscState,
    );
    this.shadowDisc.visible = discState.visible;
    if (discState.visible) {
      this.shadowDisc.position.set(this.player.pos.x, groundY + 0.06, this.player.pos.z);
      this.shadowDisc.scale.setScalar(discState.scale);
      this.shadowDiscMat.opacity = discState.opacity;
    }

    // Keep texel-snapped directional sun/moon shadow frustum locked to Spider-Man (zero shimmer, zero GC)
    if (this.activeShadowConfig.shadowsActive) {
      computeTexelSnappedShadowPose(
        this.player.pos.x,
        this.player.pos.y,
        this.player.pos.z,
        this._sunDir,
        this.activeShadowConfig.frustumHalfSize,
        this.activeShadowConfig.effectiveMapSize,
        this.activeShadowConfig.lightDist,
        this.keyLight.target.position,
        this.keyLight.position,
      );
      this.keyLight.target.updateMatrixWorld();
    }

    this.updateWebVisuals();
    this.updateCamera(dt);
    this.aaaParticles.update(
      dt,
      this.camera.position,
      this.renderer.domElement.clientHeight || 900,
    );
    this.skyEnv.update(this.camera.position, dt);
    this.camera.getWorldDirection(this._v1);
    this.sunbeams.update(this.player.pos, this.camera.position, this._v1, this._sunDir, dt);

    // GTA-style 280m spatial chunk streaming & strict behind-camera frustum culling (zero GC)
    this.updateChunkStreaming();

    // Sync static Old Tejgaon Airfield props (apron, parked planes, 4 H helipads) with chunk draw radius & frustum
    const airfieldDist = Math.hypot(
      this.player.pos.x - TEJGAON_RUNWAY.centerX,
      this.player.pos.z - TEJGAON_RUNWAY.centerZ,
    );
    const airfieldVisible =
      airfieldDist <= 420 ||
      (airfieldDist <= this.graphicsConfig.chunkDrawRadius + 820 &&
        this.chunkStreamer.frustum.intersectsBox(this.airfieldBounds));
    this.aviation.setAirfieldVisible(airfieldVisible);

    if (this.phase === 'playing') {
      this.emitHud(false);
    } else {
      this.audio.updateAviation(Infinity, Infinity, 0, false, false);
    }

    // Update animated water ripples & run 750m + frustum + High-quality gated planar mirror reflection pass
    const activeFog = this.scene.fog instanceof THREE.Fog ? this.scene.fog : null;
    const waterFogHex = this.atmosphereMode === 'illusion' ? '#0b4f3a' : this.skyEnv.getFogColorHex();
    this.planarWater.update(
      dt,
      this._sunDir,
      waterFogHex,
      activeFog ? activeFog.near : 400,
      activeFog ? activeFog.far : 1100,
    );
    this.planarWater.renderReflection(
      this.renderer,
      this.scene,
      this.camera,
      this.chunkStreamer.frustum,
      this.skyEnv.dome,
    );

    const renderSpeedKmh = this.phase === 'playing' ? vecLength(this.player.vel) * 3.6 : 0;
    this.postProcessing.update(
      renderSpeedKmh,
      this.phase,
      this.motionBlurKickTimer,
      this.graphicsConfig,
      dt,
    );
    this.postProcessing.render();

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('fullscreenchange', this.onResize);
    window.removeEventListener('resize', this.onResize);

    this.exitPointerLock();

    if (this.checkpointCleanup) this.checkpointCleanup();
    this.cityVisuals.dispose();
    this.planarWater.dispose();
    this.traffic.dispose();
    this.aviation.dispose();
    this.combatVisuals.dispose();
    this.spiderMan.dispose();
    this.audio.dispose();

    this.skyEnv.dispose();
    this.webLineA.geometry.dispose();
    (this.webLineA.material as THREE.Material).dispose();
    this.webLineB.geometry.dispose();
    (this.webLineB.material as THREE.Material).dispose();
    this.webBeam.geometry.dispose();
    (this.webBeam.material as THREE.Material).dispose();
    for (let s = 0; s < this.barrageStrands.length; s++) {
      this.barrageStrands[s].line.geometry.dispose();
    }
    this.barrageMaterial.dispose();
    this.anchorRing.geometry.dispose();
    (this.anchorRing.material as THREE.Material).dispose();
    this.shadowDisc.geometry.dispose();
    (this.shadowDisc.material as THREE.Material).dispose();
    this.aaaParticles.dispose();
    this.sunbeams.dispose();
    this.postProcessing.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
