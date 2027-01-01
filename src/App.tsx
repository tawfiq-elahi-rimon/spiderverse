import { useCallback, useEffect, useRef, useState } from 'react';
import { AbilitiesModal } from './components/AbilitiesModal';
import { CompleteModal } from './components/CompleteModal';
import { FullScreenDhakaMapModal } from './components/FullScreenDhakaMapModal';
import { GameHud } from './components/GameHud';
import { GameOverModal } from './components/GameOverModal';
import { MapUnlockModal } from './components/MapUnlockModal';
import { MobileTouchControls } from './components/MobileTouchControls';
import { PauseModal } from './components/PauseModal';
import { SuitShopModal } from './components/SuitShopModal';
import { TitleOverlay } from './components/TitleOverlay';
import { VillainThreatBoardModal } from './components/VillainThreatBoardModal';
import {
  BUILTIN_COURSES,
  DHAKA_CENTER,
  DHAKA_LEVEL0_RADIUS_M,
  SKY_PRESET_ORDER,
} from './game/courses';
import { loadGraphicsQuality } from './game/graphicsConfig';
import {
  getAbilityStats,
  getAvailableSkillPoints,
  getBoundaryLockNotice,
  getXpForNextLevel,
  loadPlayerProgress,
} from './game/progression';
import { SwingverseEngine } from './game/SwingverseEngine';
import type {
  AbilityKey,
  BossId,
  CourseId,
  DefeatSummary,
  GamePhase,
  GraphicsQuality,
  HudSnapshot,
  PlayerProgress,
  RunSummary,
  SkinId,
  SkyPresetId,
} from './game/types';

function createInitialHud(): HudSnapshot {
  const prog = loadPlayerProgress();
  const abilityStats = getAbilityStats(prog.abilities);
  return {
    speedKmh: 0,
    altitudeM: BUILTIN_COURSES.freeroam.startPos.y,
    hp: abilityStats.maxHp,
    maxHp: abilityStats.maxHp,
    damageFlash: 0,
    swinging: false,
    diving: false,
    inWater: false,
    waterMode: 'dry',
    suitWetness: 0,
    knockbackActive: false,
    stoppingActive: false,
    pushingActive: false,
    stoppingTargetKind: 'none',
    stoppingPrompt: null,
    wallClimbing: false,
    wallClinging: false,
    wallRunMode: 'none',
    grounded: true,
    swingChain: 0,
    checkpointIndex: 0,
    totalCheckpoints: 0,
    nextCheckpointDist: 0,
    elapsedSec: 0,
    bestTimeSec: null,
    topSpeedKmh: 0,
    hasCandidateAnchor: false,
    anchorScreenX: null,
    anchorScreenY: null,
    checkpointScreenX: null,
    checkpointScreenY: null,
    checkpointInFront: true,
    playerX: BUILTIN_COURSES.freeroam.startPos.x,
    playerZ: BUILTIN_COURSES.freeroam.startPos.z,
    playerLat: DHAKA_CENTER.lat,
    playerLng: DHAKA_CENTER.lng,
    playerYaw: BUILTIN_COURSES.freeroam.startYaw,
    distanceFromCenterM: 76,
    unlockedRadiusM: Math.round(prog.unlockedRadiusKm * 1000) || DHAKA_LEVEL0_RADIUS_M,
    nearBoundary: false,
    boundaryNotice: getBoundaryLockNotice(prog.level),
    neighborhoodLabel: 'SHEWRAPARA · BEGUM ROKEYA SARANI',
    liveTrains: [],
    courseId: 'freeroam',
    courseName: BUILTIN_COURSES.freeroam.name,
    momentumNorm: 0,
    actionBanner: null,
    pointerLocked: false,
    playerLevel: prog.level,
    playerXp: prog.xp,
    nextLevelXp: getXpForNextLevel(prog.level),
    playerCoins: prog.coins,
    equippedSkinId: prog.equippedSkinId,
    abilities: prog.abilities,
    availableSkillPoints: getAvailableSkillPoints(prog),
    xpGainText: null,
    coinGainText: null,
    bossActive: false,
    bossId: null,
    bossTier: 0,
    bossDifficulty: 0,
    bossThreatClass: null,
    bossGrounded: false,
    bossAccentColor: '#10b981',
    bossWave: 0,
    bossTitle: '',
    bossHp: 0,
    bossMaxHp: 1,
    bossWebbedSec: 0,
    bossRage: 0,
    bossForceFieldPct: 0,
    bossIllusionActive: false,
    bossBattleworldActive: false,
    bossTelekinesisActive: false,
    bossStatusAlert: null,
    playerSnared: false,
    witchesAlive: 0,
    witchesTotal: 0,
    bossMarkers: [],
    bossIndicators: [],
    defeatedBossIds: prog.defeatedBossIds,
    webBlastCooldownNorm: 0,
    combatComboCount: 0,
    meleeChargeNorm: 0,
    meleeChargeFull: false,
    gauntletStage: 1,
    gauntletCycle: 1,
    isFinalAllTenWave: false,
    remainingBossesInEncounter: 0,
    totalBossesInEncounter: 0,
    nextBossSpawnSec: 14,
  };
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SwingverseEngine | null>(null);
  const startupControlsTimerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [courseId, setCourseId] = useState<CourseId>('freeroam');
  const [skyPresetId, setSkyPresetId] = useState<SkyPresetId>(() => {
    if (typeof window !== 'undefined') {
      const s = new URLSearchParams(window.location.search).get('sky');
      if (s === 'day' || s === 'sunset' || s === 'night') return s;
    }
    return 'day';
  });
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() =>
    loadGraphicsQuality(),
  );
  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>(createInitialHud);
  const [playerProgress, setPlayerProgress] = useState<PlayerProgress>(() => loadPlayerProgress());
  const [ownedSkins, setOwnedSkins] = useState<SkinId[]>(() => loadPlayerProgress().ownedSkins);
  const [runSummary, setRunSummary] = useState<RunSummary | null>(null);
  const [defeatSummary, setDefeatSummary] = useState<DefeatSummary | null>(null);
  const [customCheckpointCount, setCustomCheckpointCount] = useState(0);
  const [showStartupControls, setShowStartupControls] = useState(false);
  const [showZonesModal, setShowZonesModal] = useState(false);
  const [showFullMap, setShowFullMap] = useState(false);
  const [showSuitShop, setShowSuitShop] = useState(false);
  const [showAbilitiesModal, setShowAbilitiesModal] = useState(false);
  const [showThreatBoard, setShowThreatBoard] = useState(false);
  const [showTitleSettings, setShowTitleSettings] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const syncProgressFromEngine = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const p = engine.getProgress();
    setPlayerProgress({
      ...p,
      abilities: { ...p.abilities },
      ownedSkins: [...p.ownedSkins],
      defeatedBossIds: [...p.defeatedBossIds],
    });
    setOwnedSkins([...p.ownedSkins]);
  }, []);

  const triggerStartupControlsBanner = useCallback(() => {
    setShowStartupControls(true);
    if (startupControlsTimerRef.current !== null) {
      window.clearTimeout(startupControlsTimerRef.current);
    }
    startupControlsTimerRef.current = window.setTimeout(() => {
      setShowStartupControls(false);
      startupControlsTimerRef.current = null;
    }, 4600);
  }, []);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new SwingverseEngine(container, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onCourseComplete: (summary) => {
        setDefeatSummary(null);
        setRunSummary(summary);
        setPhase('gameover');
      },
      onPlayerDefeated: (summary) => {
        setRunSummary(null);
        setDefeatSummary(summary);
        setPhase('gameover');
      },
      onPhaseRequest: (nextPhase) => {
        setPhase(nextPhase);
      },
    });
    engineRef.current = engine;
    const initialProg = engine.getProgress();
    setPlayerProgress({
      ...initialProg,
      abilities: { ...initialProg.abilities },
      ownedSkins: [...initialProg.ownedSkins],
    });
    setOwnedSkins([...initialProg.ownedSkins]);

    // Support ?autostart=1 for instant gameplay & boss testing
    if (new URLSearchParams(window.location.search).get('autostart') === '1') {
      engine.setCourse('freeroam');
      setPhase('playing');
    }

    return () => {
      if (startupControlsTimerRef.current !== null) {
        window.clearTimeout(startupControlsTimerRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setPhase(phase);
  }, [phase]);

  const launchCourse = useCallback(
    (targetCourse: CourseId) => {
      setRunSummary(null);
      setDefeatSummary(null);
      setShowZonesModal(false);
      setShowSuitShop(false);
      setShowAbilitiesModal(false);
      setShowTitleSettings(false);
      setCourseId(targetCourse);
      engineRef.current?.audio.unlock();
      engineRef.current?.setCourse(targetCourse);
      setPhase('playing');
      engineRef.current?.requestPointerLock();
      triggerStartupControlsBanner();
    },
    [triggerStartupControlsBanner],
  );

  const handlePlayNow = useCallback(() => {
    launchCourse('freeroam');
  }, [launchCourse]);

  const handleResume = useCallback(() => {
    setShowZonesModal(false);
    setShowSuitShop(false);
    setShowAbilitiesModal(false);
    setShowTitleSettings(false);
    setPhase('playing');
    engineRef.current?.requestPointerLock();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.exitPointerLock();
    syncProgressFromEngine();
    setPhase('paused');
  }, [syncProgressFromEngine]);

  const handleOpenZonesFromGameplay = useCallback(() => {
    engineRef.current?.exitPointerLock();
    setPhase('paused');
    setShowZonesModal(true);
  }, []);

  const handleOpenAbilities = useCallback(() => {
    syncProgressFromEngine();
    if (phase === 'playing') {
      engineRef.current?.exitPointerLock();
      setPhase('paused');
    }
    setShowZonesModal(false);
    setShowSuitShop(false);
    setShowFullMap(false);
    setShowThreatBoard(false);
    setShowTitleSettings(false);
    setShowAbilitiesModal(true);
  }, [phase, syncProgressFromEngine]);

  const handleOpenThreatBoard = useCallback(() => {
    syncProgressFromEngine();
    if (phase === 'playing') {
      engineRef.current?.exitPointerLock();
      setPhase('paused');
    }
    setShowZonesModal(false);
    setShowSuitShop(false);
    setShowFullMap(false);
    setShowAbilitiesModal(false);
    setShowTitleSettings(false);
    setShowThreatBoard(true);
  }, [phase, syncProgressFromEngine]);

  const handleChallengeBoss = useCallback(
    (bossId: BossId | 'final-gauntlet') => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.audio.unlock();
      setRunSummary(null);
      setDefeatSummary(null);
      setShowThreatBoard(false);
      setShowZonesModal(false);
      setShowSuitShop(false);
      setShowAbilitiesModal(false);
      setShowTitleSettings(false);
      if (phase === 'title' || courseId !== 'freeroam') {
        setCourseId('freeroam');
        engine.setCourse('freeroam');
      }
      engine.triggerBossEncounter(1, bossId);
      setPhase('playing');
      engine.requestPointerLock();
      triggerStartupControlsBanner();
    },
    [courseId, phase, triggerStartupControlsBanner],
  );

  const handleUpgradeAbility = useCallback((key: AbilityKey, preferSkillPoint: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    const res = engine.upgradeAbility(key, preferSkillPoint);
    setPlayerProgress({
      ...res.progress,
      abilities: { ...res.progress.abilities },
      ownedSkins: [...res.progress.ownedSkins],
      defeatedBossIds: [...res.progress.defeatedBossIds],
    });
  }, []);

  const handleTriggerBoss = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.audio.unlock();
    setRunSummary(null);
    setDefeatSummary(null);
    setShowZonesModal(false);
    setShowSuitShop(false);
    setShowAbilitiesModal(false);
    setShowThreatBoard(false);
    setShowTitleSettings(false);
    if (phase === 'title' || courseId !== 'freeroam') {
      setCourseId('freeroam');
      engine.setCourse('freeroam');
    }
    engine.triggerBossEncounter();
    if (phase === 'paused' || phase === 'title') {
      setPhase('playing');
      engine.requestPointerLock();
      triggerStartupControlsBanner();
    }
  }, [courseId, phase, triggerStartupControlsBanner]);

  const handleOpenFullMap = useCallback(() => {
    engineRef.current?.exitPointerLock();
    if (phase === 'playing') {
      setPhase('paused');
    }
    setShowZonesModal(false);
    setShowSuitShop(false);
    setShowAbilitiesModal(false);
    setShowTitleSettings(false);
    setShowFullMap(true);
  }, [phase]);

  const handleCloseFullMap = useCallback(() => {
    setShowFullMap(false);
  }, []);

  const handleSelectCourse = useCallback(
    (id: CourseId) => {
      setCourseId(id);
      engineRef.current?.setCourse(id);
      if (phase === 'paused' || phase === 'gameover') {
        setRunSummary(null);
        setDefeatSummary(null);
        setShowZonesModal(false);
        setShowFullMap(false);
        setShowSuitShop(false);
        setShowAbilitiesModal(false);
        setPhase('playing');
        engineRef.current?.requestPointerLock();
        triggerStartupControlsBanner();
      }
    },
    [phase, triggerStartupControlsBanner],
  );

  const handleRestart = useCallback(() => {
    setRunSummary(null);
    setDefeatSummary(null);
    setShowZonesModal(false);
    setShowFullMap(false);
    setShowSuitShop(false);
    setShowAbilitiesModal(false);
    engineRef.current?.restartRun();
    setPhase('playing');
    engineRef.current?.requestPointerLock();
    triggerStartupControlsBanner();
  }, [triggerStartupControlsBanner]);

  const handleSelectSky = useCallback((id: SkyPresetId) => {
    setSkyPresetId(id);
    engineRef.current?.setSkyPreset(id);
  }, []);

  const handleCycleSky = useCallback(() => {
    setSkyPresetId((prev) => {
      const idx = SKY_PRESET_ORDER.indexOf(prev);
      const next = SKY_PRESET_ORDER[(idx + 1) % SKY_PRESET_ORDER.length];
      engineRef.current?.setSkyPreset(next);
      return next;
    });
  }, []);

  const handleSelectQuality = useCallback((q: GraphicsQuality) => {
    setGraphicsQuality(q);
    engineRef.current?.setGraphicsQuality(q);
  }, []);

  const handleToggleMute = useCallback(() => {
    if (!engineRef.current) return;
    const nextMuted = engineRef.current.audio.toggleMute();
    setMuted(nextMuted);
  }, []);

  const handlePreviewSkin = useCallback((skinId: SkinId) => {
    engineRef.current?.previewSkin(skinId);
  }, []);

  const handleBuySkin = useCallback((skinId: SkinId) => {
    if (!engineRef.current) return;
    const res = engineRef.current.buySkin(skinId);
    if (res.purchased) {
      setOwnedSkins([...res.progress.ownedSkins]);
      setPlayerProgress({
        ...res.progress,
        abilities: { ...res.progress.abilities },
        ownedSkins: [...res.progress.ownedSkins],
      });
    }
  }, []);

  const handleEquipSkin = useCallback((skinId: SkinId) => {
    if (!engineRef.current) return;
    const next = engineRef.current.equipSkin(skinId);
    setOwnedSkins([...next.ownedSkins]);
    setPlayerProgress({
      ...next,
      abilities: { ...next.abilities },
      ownedSkins: [...next.ownedSkins],
    });
  }, []);

  const handleRotatePreview = useCallback((deltaRad: number) => {
    engineRef.current?.rotateTitleHero(deltaRad);
  }, []);

  const handlePlaceCheckpoint = useCallback(() => {
    if (!engineRef.current) return;
    const count = engineRef.current.placeCustomCheckpoint();
    setCustomCheckpointCount(count);
  }, []);

  const handleClearCheckpoints = useCallback(() => {
    engineRef.current?.clearCustomCheckpoints();
    setCustomCheckpointCount(0);
  }, []);

  const handleStartCustomCourse = useCallback(() => {
    if (customCheckpointCount === 0) return;
    launchCourse('custom');
  }, [customCheckpointCount, launchCourse]);

  // Global hotkeys: ESC / P pause & resume, R restart, T cycle sky mood, M toggle Full-Screen Live Dhaka Map
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (e.code === 'KeyM' && (phase === 'playing' || phase === 'paused')) {
        e.preventDefault();
        if (showFullMap) {
          setShowFullMap(false);
        } else {
          handleOpenFullMap();
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (showFullMap) {
          e.preventDefault();
          setShowFullMap(false);
          return;
        }
        if (showThreatBoard) {
          e.preventDefault();
          setShowThreatBoard(false);
          return;
        }
        if (showAbilitiesModal) {
          e.preventDefault();
          setShowAbilitiesModal(false);
          return;
        }
        if (showSuitShop) {
          e.preventDefault();
          engineRef.current?.previewSkin(hud.equippedSkinId);
          setShowSuitShop(false);
          return;
        }
        if (showZonesModal) {
          e.preventDefault();
          setShowZonesModal(false);
          return;
        }
        if (showTitleSettings) {
          e.preventDefault();
          setShowTitleSettings(false);
          return;
        }
        if (phase === 'playing') {
          e.preventDefault();
          handlePause();
        } else if (phase === 'paused') {
          e.preventDefault();
          handleResume();
        }
        return;
      }

      if (phase === 'playing') {
        if (e.code === 'KeyR') {
          e.preventDefault();
          handleRestart();
        } else if (e.code === 'KeyT') {
          e.preventDefault();
          handleCycleSky();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    showFullMap,
    showThreatBoard,
    showAbilitiesModal,
    showSuitShop,
    showZonesModal,
    showTitleSettings,
    hud.equippedSkinId,
    handleOpenFullMap,
    handlePause,
    handleResume,
    handleRestart,
    handleCycleSky,
  ]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0b101d]" data-state={phase}>
      {/* Non-intrusive Google Maps Demo Key Quota Exceeded Banner */}
      {quotaExceeded && (
        <div
          role="alert"
          className="fixed top-0 inset-x-0 z-50 bg-amber-950/95 border-b border-amber-500/60 text-amber-100 text-xs px-4 py-2 text-center"
        >
          This application has exceeded the temporary Google Maps usage quota for the demo key.
          Please generate and attach your own Google Maps Platform API key in your project settings.{' '}
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-bold text-amber-300"
          >
            Learn more
          </a>
        </div>
      )}

      {/* Full-viewport Three.js Dhaka WebGL Canvas */}
      <div
        ref={mountRef}
        className={`w-full h-full ${phase === 'playing' ? 'cursor-none' : ''}`}
      />

      {/* AAA Editorial Main Menu Overlay (hidden cleanly while Suit Shop, Abilities, or Threat Board is open) */}
      {phase === 'title' && !showSuitShop && !showAbilitiesModal && !showThreatBoard && (
        <TitleOverlay
          skyPresetId={skyPresetId}
          playerLevel={hud.playerLevel}
          playerXp={hud.playerXp}
          playerCoins={hud.playerCoins}
          availableSkillPoints={hud.availableSkillPoints}
          defeatedBossCount={hud.defeatedBossIds.length}
          equippedSkinId={hud.equippedSkinId}
          unlockedRadiusKm={hud.unlockedRadiusM / 1000}
          muted={muted}
          onPlayNow={handlePlayNow}
          onSelectSky={handleSelectSky}
          onOpenSuitShop={() => setShowSuitShop(true)}
          onOpenAbilities={handleOpenAbilities}
          onOpenThreatBoard={handleOpenThreatBoard}
          onOpenZones={() => setShowZonesModal(true)}
          onOpenSettings={() => setShowTitleSettings(true)}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Active Gameplay HUD + Auto-Detected Mobile Touch Controls */}
      {phase === 'playing' && (
        <>
          <GameHud
            hud={hud}
            skyPresetId={skyPresetId}
            muted={muted}
            customCheckpointCount={customCheckpointCount}
            showStartupControls={showStartupControls}
            quotaExceeded={quotaExceeded}
            onPause={handlePause}
            onOpenZones={handleOpenZonesFromGameplay}
            onOpenAbilities={handleOpenAbilities}
            onOpenThreatBoard={handleOpenThreatBoard}
            onTriggerBoss={handleTriggerBoss}
            onOpenFullMap={handleOpenFullMap}
            onRestart={handleRestart}
            onCycleSky={handleCycleSky}
            onToggleMute={handleToggleMute}
            onPlaceCheckpoint={handlePlaceCheckpoint}
            onClearCheckpoints={handleClearCheckpoints}
            onStartCustomCourse={handleStartCustomCourse}
          />
          <MobileTouchControls
            onMoveAxis={(x, z) => engineRef.current?.setTouchMoveAxis(x, z)}
            onCameraDelta={(dx, dy) => engineRef.current?.addTouchCameraDelta(dx, dy)}
            onTouchAction={(action) => engineRef.current?.triggerTouchAction(action)}
            onPause={handlePause}
            swinging={hud.swinging}
          />
        </>
      )}

      {/* Pause Modal (during gameplay) or Settings & Controls Modal (from Main Menu) */}
      {(phase === 'paused' || (phase === 'title' && showTitleSettings)) &&
        !showZonesModal &&
        !showFullMap &&
        !showSuitShop &&
        !showAbilitiesModal &&
        !showThreatBoard && (
          <PauseModal
            mode={phase === 'title' ? 'settings' : 'pause'}
            courseId={courseId}
            skyPresetId={skyPresetId}
            graphicsQuality={graphicsQuality}
            muted={muted}
            customCheckpointCount={customCheckpointCount}
            availableSkillPoints={hud.availableSkillPoints}
            bossActive={hud.bossActive}
            onResume={() => {
              if (phase === 'title') {
                setShowTitleSettings(false);
              } else {
                handleResume();
              }
            }}
            onRestart={handleRestart}
            onOpenSuitShop={() => setShowSuitShop(true)}
            onOpenAbilities={handleOpenAbilities}
            onOpenThreatBoard={handleOpenThreatBoard}
            onTriggerBoss={handleTriggerBoss}
            onOpenZones={() => setShowZonesModal(true)}
            onOpenFullMap={handleOpenFullMap}
            onSelectCourse={handleSelectCourse}
            onSelectSky={handleSelectSky}
            onSelectQuality={handleSelectQuality}
            onToggleMute={handleToggleMute}
            onReturnTitle={() => {
              setRunSummary(null);
              setDefeatSummary(null);
              setShowZonesModal(false);
              setShowFullMap(false);
              setShowSuitShop(false);
              setShowAbilitiesModal(false);
              setShowThreatBoard(false);
              setShowTitleSettings(false);
              setPhase('title');
            }}
          />
        )}

      {/* Full-Screen Live Dhaka Map Modal (Leaflet + OpenStreetMap / Esri Satellite) */}
      {showFullMap && (
        <FullScreenDhakaMapModal
          playerLat={hud.playerLat}
          playerLng={hud.playerLng}
          playerYaw={hud.playerYaw}
          unlockedRadiusM={hud.unlockedRadiusM}
          playerLevel={hud.playerLevel}
          liveTrains={hud.liveTrains}
          onClose={handleCloseFullMap}
        />
      )}

      {/* 5-Skin Suit Shop / Wardrobe Modal with Live 3D Skyscraper Hero Preview */}
      {showSuitShop && (
        <SuitShopModal
          playerCoins={hud.playerCoins}
          ownedSkins={ownedSkins}
          equippedSkinId={hud.equippedSkinId}
          onPreviewSkin={handlePreviewSkin}
          onBuySkin={handleBuySkin}
          onEquipSkin={handleEquipSkin}
          onRotatePreview={handleRotatePreview}
          onClose={() => setShowSuitShop(false)}
        />
      )}

      {/* Spider-Man Abilities & Level-Up Upgrades Modal (LV 1..20) */}
      {showAbilitiesModal && (
        <AbilitiesModal
          progress={playerProgress}
          onUpgrade={handleUpgradeAbility}
          onClose={() => setShowAbilitiesModal(false)}
        />
      )}

      {/* 11-Stage Universal Dhaka Villain Gauntlet Threat Board Modal */}
      {showThreatBoard && (
        <VillainThreatBoardModal
          progress={playerProgress}
          activeBossId={hud.bossId}
          gauntletStage={hud.gauntletStage}
          gauntletCycle={hud.gauntletCycle}
          isFinalAllTenWave={hud.isFinalAllTenWave}
          bossActive={hud.bossActive}
          onSummonNext={handleTriggerBoss}
          onChallengeBoss={handleChallengeBoss}
          onChallengeFinalWave={() => handleChallengeBoss('final-gauntlet')}
          onClose={() => setShowThreatBoard(false)}
        />
      )}

      {/* Map & Unlock Zones Modal (Level 0 -> 5 -> 10 -> 15 -> 20 Dhaka Circular Expansion) */}
      {showZonesModal && (
        <MapUnlockModal
          playerLevel={hud.playerLevel}
          playerXp={hud.playerXp}
          unlockedRadiusKm={hud.unlockedRadiusM / 1000}
          onClose={() => setShowZonesModal(false)}
        />
      )}

      {/* Course Complete Modal */}
      {phase === 'gameover' && runSummary && !showAbilitiesModal && (
        <CompleteModal
          summary={runSummary}
          onReplay={handleRestart}
          onNextCourse={(nextId) => launchCourse(nextId)}
          onReturnTitle={() => {
            setRunSummary(null);
            setPhase('title');
          }}
        />
      )}

      {/* Spider-Man Defeated (0 HP) Game Over Modal */}
      {phase === 'gameover' && defeatSummary && !showAbilitiesModal && (
        <GameOverModal
          summary={defeatSummary}
          onRestart={handleRestart}
          onOpenAbilities={handleOpenAbilities}
          onMainMenu={() => {
            setDefeatSummary(null);
            setPhase('title');
          }}
        />
      )}
    </main>
  );
}
