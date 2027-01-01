import {
  AlertTriangle,
  Coins,
  Compass,
  Flag,
  Heart,
  Map as MapIcon,
  Pause,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatRaceTime, SKY_PRESETS } from '../game/courses';
import type { HudSnapshot, SkyPresetId } from '../game/types';
import { DhakaGoogleMinimap } from './DhakaGoogleMinimap';

interface GameHudProps {
  hud: HudSnapshot;
  skyPresetId: SkyPresetId;
  muted: boolean;
  customCheckpointCount: number;
  showStartupControls: boolean;
  quotaExceeded: boolean;
  onPause: () => void;
  onOpenZones: () => void;
  onOpenAbilities: () => void;
  onOpenThreatBoard: () => void;
  onTriggerBoss: () => void;
  onOpenFullMap: () => void;
  onRestart: () => void;
  onCycleSky: () => void;
  onToggleMute: () => void;
  onPlaceCheckpoint: () => void;
  onClearCheckpoints: () => void;
  onStartCustomCourse: () => void;
}

export function GameHud({
  hud,
  skyPresetId,
  muted,
  customCheckpointCount,
  showStartupControls,
  quotaExceeded,
  onPause,
  onOpenZones,
  onOpenAbilities,
  onOpenThreatBoard,
  onTriggerBoss,
  onOpenFullMap,
  onRestart,
  onCycleSky,
  onToggleMute,
  onPlaceCheckpoint,
  onClearCheckpoints,
  onStartCustomCourse,
}: GameHudProps) {
  const isFreeRoam = hud.courseId === 'freeroam';
  const showAnchorReticle =
    !hud.swinging &&
    hud.hasCandidateAnchor &&
    hud.anchorScreenX !== null &&
    hud.anchorScreenY !== null &&
    hud.anchorScreenX > 6 &&
    hud.anchorScreenX < 94 &&
    hud.anchorScreenY > 8 &&
    hud.anchorScreenY < 88;

  const showCheckpointMarker =
    hud.totalCheckpoints > 0 &&
    hud.checkpointInFront &&
    hud.checkpointScreenX !== null &&
    hud.checkpointScreenY !== null;

  const hpPct = hud.maxHp > 0 ? Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100)) : 0;
  const hpBarColor =
    hpPct > 55
      ? 'from-emerald-400 to-emerald-500'
      : hpPct > 25
        ? 'from-amber-400 to-orange-500'
        : 'from-rose-500 to-red-600';

  const bossHpPct =
    hud.bossMaxHp > 0 ? Math.max(0, Math.min(100, (hud.bossHp / hud.bossMaxHp) * 100)) : 0;
  const webReadyPct = Math.round((1 - Math.max(0, Math.min(1, hud.webBlastCooldownNorm))) * 100);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Subtle Crimson Damage Vignette on HP Loss */}
      {hud.damageFlash > 0.01 && (
        <div
          style={{
            opacity: Math.min(0.85, hud.damageFlash * 0.85),
            boxShadow: 'inset 0 0 110px 38px rgba(220, 38, 38, 0.72)',
          }}
          className="fixed inset-0 pointer-events-none transition-opacity duration-75"
        />
      )}

      {/* Scarlet Witch Telekinetic Lift Crimson Grip Edge Vignette */}
      {hud.bossTelekinesisActive && (
        <div
          data-testid="telekinesis-vignette"
          style={{
            boxShadow: 'inset 0 0 95px 28px rgba(244, 63, 94, 0.62)',
          }}
          className="fixed inset-0 pointer-events-none animate-pulse"
        />
      )}

      {/* Mysterio Illusion Arena Emerald Holographic Edge Vignette */}
      {hud.bossIllusionActive && !hud.bossTelekinesisActive && (
        <div
          data-testid="illusion-vignette"
          style={{
            boxShadow: 'inset 0 0 85px 20px rgba(16, 185, 129, 0.34)',
          }}
          className="fixed inset-0 pointer-events-none"
        />
      )}

      {/* Minimal Kinetic Radial Charge Arc beside Center Crosshair (Hold L-Click 0.25s -> 3.0s MAX CHARGE) */}
      {hud.meleeChargeNorm > 0.01 && (
        <div
          data-testid="melee-charge-meter"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
        >
          <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-90 drop-shadow-[0_0_8px_rgba(56,189,248,0.65)]">
            <circle
              cx="32"
              cy="32"
              r="24"
              fill="none"
              stroke="rgba(255,255,255,0.18)"
              strokeWidth="3.5"
            />
            <circle
              cx="32"
              cy="32"
              r="24"
              fill="none"
              stroke={hud.meleeChargeFull ? '#fbbf24' : '#38bdf8'}
              strokeWidth={hud.meleeChargeFull ? '4.5' : '3.5'}
              strokeLinecap="round"
              strokeDasharray={150.8}
              strokeDashoffset={150.8 * (1 - Math.min(1, hud.meleeChargeNorm))}
            />
          </svg>
          {hud.meleeChargeFull && (
            <span className="absolute -bottom-5 px-1.5 py-0.5 rounded bg-[#070b14]/90 border border-amber-400/75 text-[9px] font-mono font-black tracking-[0.14em] text-amber-300 whitespace-nowrap animate-pulse">
              MAX PUNCH
            </span>
          )}
        </div>
      )}

      {/* Subtle 3D Web-Swing Anchor Target Diamond */}
      {showAnchorReticle && (
        <div
          style={{
            left: `${hud.anchorScreenX}%`,
            top: `${hud.anchorScreenY}%`,
          }}
          className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
        >
          <div className="w-3.5 h-3.5 rotate-45 border-2 border-white bg-[#e62432]/40 shadow-[0_0_10px_rgba(230,36,50,0.8)]" />
          <span className="mt-1 px-1.5 py-0.5 rounded-[3px] bg-[#070b14]/88 text-[9px] font-bold tracking-widest text-white">
            E
          </span>
        </div>
      )}

      {/* Next Checkpoint On-Screen Waypoint */}
      {showCheckpointMarker && (
        <div
          style={{
            left: `${Math.min(93, Math.max(7, hud.checkpointScreenX!))}%`,
            top: `${Math.min(82, Math.max(12, hud.checkpointScreenY!))}%`,
          }}
          className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
        >
          <div className="w-3.5 h-3.5 rotate-45 border-2 border-[#f59e0b] bg-[#f59e0b]/30" />
          <span className="mt-1 px-1.5 py-0.5 rounded-[3px] bg-[#070b14]/90 border border-[#f59e0b]/50 text-[10px] font-mono font-bold text-[#f59e0b]">
            {hud.nextCheckpointDist}m
          </span>
        </div>
      )}

      {/* Overhead Enemy HP Bars & Off-Screen Edge Indicators (Dr. Doom & Latverian Witches) */}
      {hud.bossIndicators.map((ind) => {
        const indPct = ind.maxHp > 0 ? Math.max(0, Math.min(100, (ind.hp / ind.maxHp) * 100)) : 0;
        return (
          <div
            key={ind.id}
            style={{
              left: `${Math.min(92, Math.max(8, ind.screenX))}%`,
              top: `${Math.min(84, Math.max(16, ind.screenY))}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none"
          >
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#070b14]/90 border border-white/15 text-[9px] font-mono font-bold tracking-wider text-white whitespace-nowrap shadow">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: ind.color }}
              />
              <span>{ind.name}</span>
              <span className="text-white/55">{ind.distanceM}m</span>
              {ind.webbed && (
                <span className="ml-0.5 px-1 rounded bg-sky-500/30 text-sky-200 text-[8px]">
                  WEBBED!
                </span>
              )}
            </div>
            <div className="w-20 h-1.5 mt-0.5 rounded-full bg-black/75 border border-white/20 overflow-hidden">
              <div
                style={{ width: `${indPct}%`, backgroundColor: ind.color }}
                className="h-full transition-all duration-75"
              />
            </div>
          </div>
        );
      })}

      {/* TOP BAR */}
      <div className="flex items-start justify-between p-3 sm:p-5 gap-3">
        {/* Top-Left: Real-Time Circular Live Dhaka Minimap + Spider-Man HP Bar + Course Timer */}
        <div className="flex flex-col items-start gap-2">
          <DhakaGoogleMinimap
            playerLat={hud.playerLat}
            playerLng={hud.playerLng}
            playerX={hud.playerX}
            playerZ={hud.playerZ}
            playerYaw={hud.playerYaw}
            distanceFromCenterM={hud.distanceFromCenterM}
            unlockedRadiusM={hud.unlockedRadiusM}
            playerLevel={hud.playerLevel}
            nearBoundary={hud.nearBoundary}
            neighborhoodLabel={hud.neighborhoodLabel}
            liveTrains={hud.liveTrains}
            bossMarkers={hud.bossMarkers}
            quotaExceeded={quotaExceeded}
            onOpenFullMap={onOpenFullMap}
          />

          {/* Spider-Man Live Health Bar */}
          <div
            data-testid="hud-hp-bar"
            className="w-[158px] sm:w-[205px] bg-[#080d18]/92 border border-white/15 rounded-[4px] px-2.5 py-1.5 shadow-lg"
          >
            <div className="flex items-center justify-between text-[10px] font-mono font-bold tracking-wider">
              <span className="inline-flex items-center gap-1 text-white/90">
                <Heart className="w-3 h-3 text-rose-500 fill-rose-500" />
                SPIDER-MAN HP
              </span>
              <span className={hpPct <= 25 ? 'text-rose-400 animate-pulse' : 'text-white'}>
                {hud.hp} / {hud.maxHp}
              </span>
            </div>
            <div className="w-full h-2 mt-1 rounded-full bg-white/12 overflow-hidden">
              <div
                style={{ width: `${hpPct}%` }}
                className={`h-full bg-gradient-to-r ${hpBarColor} transition-all duration-150`}
              />
            </div>
          </div>

          {/* Course Timer & Gates readout for Mirpur 10 <-> Bijoy Sarani Run or Custom Course */}
          {hud.totalCheckpoints > 0 && (
            <div className="bg-[#080d18]/92 border border-white/15 rounded-[4px] px-3 py-2 shadow-lg">
              <div className="text-[10px] font-bold tracking-[0.14em] uppercase text-white/65">
                {hud.courseName}
              </div>
              <div className="flex items-baseline gap-3 mt-0.5">
                <span className="text-xl font-black font-mono text-white">
                  {formatRaceTime(hud.elapsedSec)}
                </span>
                <span className="text-xs font-bold text-[#f59e0b]">
                  GATE {Math.min(hud.checkpointIndex + 1, hud.totalCheckpoints)}/{hud.totalCheckpoints}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Top-Right: Editorial Level/XP Strip + Compact Utility Controls */}
        <div className="pointer-events-none flex flex-col items-end gap-1.5 sm:gap-2 shrink-0 max-w-[calc(100vw-164px)]">
          {/* Level, XP & Coins Strip */}
          <div className="pointer-events-none flex items-center gap-1.5 sm:gap-2.5 px-2 sm:px-3 py-1.5 rounded-[4px] bg-[#080d18]/88 border border-white/15 text-[10px] sm:text-[11px] text-white">
            <span className="font-bold tracking-[0.12em] uppercase" data-testid="hud-level">
              LV <strong className="font-mono text-[#f59e0b]">{hud.playerLevel}</strong>
            </span>
            <span className="hidden sm:inline-block h-3 w-px bg-white/20" />
            <span className="hidden sm:inline font-mono text-white/85" data-testid="hud-xp">
              {hud.playerXp} / {hud.nextLevelXp} XP
            </span>
            <span className="h-3 w-px bg-white/20" />
            <span className="inline-flex items-center gap-1 font-mono font-bold text-[#fbbf24]" data-testid="hud-coins">
              <Coins className="w-3.5 h-3.5 text-[#f59e0b]" />
              {hud.playerCoins.toLocaleString()}
            </span>
            <button
              type="button"
              onClick={onOpenAbilities}
              data-testid="hud-abilities-btn"
              title="Upgrade Spider-Man Abilities"
              className="pointer-events-auto hidden sm:inline-flex items-center gap-1 pl-2 border-l border-white/20 text-[10px] font-semibold uppercase tracking-wider text-emerald-300 hover:text-white cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Skills{hud.availableSkillPoints > 0 ? ` (${hud.availableSkillPoints})` : ''}</span>
            </button>
            <button
              type="button"
              onClick={onOpenZones}
              title="Map & Unlock Zones"
              className="pointer-events-auto hidden md:inline-flex items-center gap-1 pl-2 border-l border-white/20 text-[10px] font-semibold uppercase tracking-wider text-white/75 hover:text-white cursor-pointer"
            >
              <MapIcon className="w-3 h-3 text-[#f59e0b]" />
              Zones
            </button>
          </div>

          <div className="pointer-events-none flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenThreatBoard}
              data-testid="hud-threat-board-btn"
              title="Open 10-Tier Villain Threat Board"
              className="pointer-events-auto hidden sm:flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] bg-rose-950/92 border border-rose-400/55 hover:bg-rose-900 text-rose-200 text-[10px] font-bold tracking-wider uppercase transition-colors cursor-pointer"
            >
              <Skull className="w-3.5 h-3.5 text-rose-400" />
              <span>Bosses</span>
            </button>

            {isFreeRoam && !hud.bossActive && (
              <button
                type="button"
                onClick={onTriggerBoss}
                data-testid="hud-summon-boss-btn"
                title={
                  hud.gauntletStage >= 11
                    ? 'Summon Stage 11: Final All-10 Villain Ambush Now'
                    : `Summon Gauntlet Stage ${hud.gauntletStage} Now`
                }
                className="pointer-events-auto hidden sm:flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] bg-emerald-950/92 border border-emerald-400/60 hover:bg-emerald-900 text-emerald-200 text-[10px] font-bold tracking-wider uppercase transition-colors cursor-pointer"
              >
                <Skull className="w-3.5 h-3.5 text-emerald-400" />
                <span>{hud.gauntletStage >= 11 ? 'Summon All-10' : `Summon S${hud.gauntletStage}`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onCycleSky}
              title={`Time of Day: ${SKY_PRESETS[skyPresetId].name} [T]`}
              className="pointer-events-auto flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-white/45 text-white text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <Sun className="w-3.5 h-3.5 text-[#f59e0b]" />
              <span className="hidden md:inline">{SKY_PRESETS[skyPresetId].name}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title="Toggle Audio"
              aria-label="Toggle Audio"
              className="pointer-events-auto flex items-center justify-center w-8 h-8 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-white/45 text-white transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-300" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={onRestart}
              title="Restart [R]"
              aria-label="Restart Run"
              className="pointer-events-auto flex items-center justify-center w-8 h-8 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-white/45 text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onPause}
              data-testid="pause-button"
              title="Pause [ESC]"
              className="pointer-events-auto hidden sm:flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-white hover:bg-[#f1f5f9] text-[#090d16] text-[11px] font-bold tracking-[0.14em] uppercase cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>ESC</span>
            </button>
          </div>

          {/* Free Roam Custom Course Maker mini-toolbar */}
          {isFreeRoam && (
            <div className="pointer-events-none hidden sm:flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPlaceCheckpoint}
                className="pointer-events-auto flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-emerald-400 text-[10px] font-semibold tracking-wider uppercase text-white/85 cursor-pointer"
              >
                <Flag className="w-3 h-3 text-emerald-400" />
                Drop Gate ({customCheckpointCount})
              </button>
              {customCheckpointCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={onStartCustomCourse}
                    className="pointer-events-auto px-2.5 py-1 rounded-[4px] bg-emerald-600/90 hover:bg-emerald-500 text-[10px] font-bold tracking-wider uppercase text-white cursor-pointer"
                  >
                    Race
                  </button>
                  <button
                    type="button"
                    onClick={onClearCheckpoints}
                    aria-label="Clear custom gates"
                    className="pointer-events-auto p-1 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-rose-400 text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          )}

          {/* Live XP & Coins Gain Toasts */}
          {(hud.xpGainText || hud.coinGainText) && (
            <div className="flex items-center gap-1.5">
              {hud.xpGainText && (
                <div
                  data-testid="xp-gain-toast"
                  className="px-2.5 py-1 rounded-[4px] bg-emerald-950/92 border border-emerald-400/60 text-emerald-200 font-mono text-[11px] font-bold tracking-wider uppercase shadow-lg"
                >
                  {hud.xpGainText}
                </div>
              )}
              {hud.coinGainText && (
                <div
                  data-testid="coin-gain-toast"
                  className="px-2.5 py-1 rounded-[4px] bg-amber-950/92 border border-amber-400/60 text-amber-200 font-mono text-[11px] font-bold tracking-wider uppercase shadow-lg"
                >
                  {hud.coinGainText}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating Top-Center Boss Health Bar + Dynamic Boundary/Action Banners */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2 pointer-events-none max-w-[90vw]">
        {/* Dynamic 10-Tier Boss Health Bar with Gauntlet Stage, Final All-10 Counter, Ground/Air Stance, Rage Meter & Force Field */}
        {hud.bossActive && (
          <div
            data-testid="boss-health-bar"
            className="w-[330px] sm:w-[560px] bg-[#070b14]/94 border rounded-[6px] px-3.5 py-2 shadow-[0_12px_30px_rgba(0,0,0,0.72)]"
            style={{ borderColor: hud.isFinalAllTenWave ? '#f59e0b' : `${hud.bossAccentColor}99` }}
          >
            {/* Stage 11 Final All-10 Wave Live Remaining Counter Banner */}
            {hud.isFinalAllTenWave && (
              <div
                data-testid="final-wave-counter"
                className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-amber-400/35 text-[10px] font-mono font-black tracking-[0.14em] uppercase"
              >
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <Skull className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>
                    FINAL GAUNTLET · ALL 10 VILLAINS
                    {hud.gauntletCycle > 1 ? ` · CYCLE ${hud.gauntletCycle}` : ''}
                  </span>
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-500/25 border border-rose-400/70 text-rose-100 shrink-0">
                  {hud.remainingBossesInEncounter} / {hud.totalBossesInEncounter || 10} REMAINING
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-mono font-bold tracking-[0.11em] uppercase">
              <div className="flex items-center gap-1.5 min-w-0">
                {!hud.isFinalAllTenWave && (
                  <span
                    data-testid="gauntlet-stage-badge"
                    className="px-1.5 py-0.5 rounded text-[9px] font-black bg-white/12 border border-white/25 text-white shrink-0"
                  >
                    S{Math.min(10, Math.max(1, hud.gauntletStage))}/10
                  </span>
                )}
                <span
                  data-testid="boss-tier-badge"
                  className="px-1.5 py-0.5 rounded text-[9px] font-black text-[#090d16] shrink-0"
                  style={{ backgroundColor: hud.bossAccentColor }}
                >
                  T{hud.bossTier || 1}
                </span>
                {hud.bossDifficulty > 0 && (
                  <span
                    data-testid="boss-difficulty-badge"
                    className="hidden sm:inline-block px-1.5 py-0.5 rounded text-[9px] font-bold bg-white/10 border border-white/20 text-white/90 shrink-0"
                  >
                    {hud.bossDifficulty}/100
                  </span>
                )}
                <span
                  data-testid="boss-stance-badge"
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 border ${
                    hud.bossGrounded
                      ? 'bg-amber-500/20 border-amber-400/55 text-amber-200'
                      : 'bg-sky-500/20 border-sky-400/55 text-sky-200'
                  }`}
                >
                  {hud.bossGrounded ? 'GROUND' : 'AIRBORNE'}
                </span>
                <span className="truncate text-white">{hud.bossTitle}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {hud.bossBattleworldActive && (
                  <span
                    data-testid="boss-battleworld-badge"
                    className="px-1.5 py-0.5 rounded bg-amber-400/25 border border-amber-300/70 text-amber-200 text-[9px]"
                  >
                    BATTLEWORLD
                  </span>
                )}
                {hud.bossIllusionActive && (
                  <span
                    data-testid="boss-illusion-badge"
                    className="px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-300/70 text-emerald-200 text-[9px]"
                  >
                    ILLUSION
                  </span>
                )}
                {hud.bossWebbedSec > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/25 border border-sky-300/60 text-sky-200 text-[9px]">
                    WEBBED {hud.bossWebbedSec.toFixed(1)}s
                  </span>
                )}
                {hud.witchesTotal > 0 && (
                  <span className="text-purple-300 text-[10px]">
                    WITCHES {hud.witchesAlive}/{hud.witchesTotal}
                  </span>
                )}
                <span className="text-white">
                  {hud.bossHp}/{hud.bossMaxHp}
                </span>
              </div>
            </div>

            {/* Boss HP Bar */}
            <div className="w-full h-2.5 mt-1.5 rounded-full bg-black/70 border border-white/15 overflow-hidden">
              <div
                style={{
                  width: `${bossHpPct}%`,
                  backgroundColor: hud.bossAccentColor,
                }}
                className="h-full transition-all duration-100"
              />
            </div>

            {/* World Breaker Hulk Live Rage Meter (0..100) */}
            {hud.bossId === 'world-breaker-hulk' && (
              <div data-testid="boss-rage-bar" className="mt-1.5">
                <div className="flex items-center justify-between text-[9px] font-mono font-bold tracking-[0.14em] uppercase">
                  <span className="text-lime-300">WORLD BREAKER RAGE</span>
                  <span className={hud.bossRage >= 75 ? 'text-rose-300 animate-pulse' : 'text-lime-200'}>
                    {hud.bossRage}% {hud.bossRage >= 85 ? '· CRITICAL' : ''}
                  </span>
                </div>
                <div className="w-full h-1.5 mt-0.5 rounded-full bg-black/75 border border-lime-400/35 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, Math.max(0, hud.bossRage))}%` }}
                    className={`h-full transition-all duration-100 ${
                      hud.bossRage >= 75
                        ? 'bg-gradient-to-r from-lime-400 via-amber-400 to-rose-500'
                        : 'bg-gradient-to-r from-emerald-500 to-lime-400'
                    }`}
                  />
                </div>
              </div>
            )}

            {/* Scarlet Witch / Doctor Doom / God Emperor Doom Active Force Field Shield Bar */}
            {hud.bossForceFieldPct > 0 && (
              <div data-testid="boss-shield-bar" className="mt-1.5">
                <div className="flex items-center justify-between text-[9px] font-mono font-bold tracking-[0.14em] uppercase">
                  <span className="text-sky-200">ARCANE / COSMIC FORCE FIELD</span>
                  <span className="text-white">{hud.bossForceFieldPct}%</span>
                </div>
                <div className="w-full h-1.5 mt-0.5 rounded-full bg-black/75 border border-sky-300/45 overflow-hidden">
                  <div
                    style={{ width: `${hud.bossForceFieldPct}%` }}
                    className="h-full bg-gradient-to-r from-sky-300 via-white to-amber-300 transition-all duration-100"
                  />
                </div>
              </div>
            )}

            {/* Active Boss Mechanic / Telegraph Alert Line */}
            {(hud.bossStatusAlert || hud.bossTelekinesisActive || hud.playerSnared) && (
              <div
                data-testid="boss-status-alert"
                className="mt-1.5 flex items-center justify-between gap-2 text-[9px] sm:text-[10px] font-mono font-bold tracking-[0.12em] uppercase text-amber-200 border-t border-white/10 pt-1"
              >
                <span className="truncate">
                  {hud.bossTelekinesisActive
                    ? 'TELEKINETIC LIFT — WEB-TRAP SCARLET WITCH TO BREAK FREE!'
                    : hud.bossStatusAlert || 'CHAOS SNARE — MOVEMENT SLOWED!'}
                </span>
                {hud.playerSnared && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/25 border border-rose-400/60 text-rose-200 shrink-0">
                    SNARED
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {hud.nearBoundary && (
          <div
            data-testid="boundary-warning"
            className="flex items-center gap-2 px-4 py-2 rounded-[4px] bg-[#991b1b]/95 border border-[#f59e0b] text-white font-bold text-xs sm:text-sm tracking-[0.08em] shadow-[0_8px_24px_rgba(0,0,0,0.65)] animate-pulse text-center"
          >
            <AlertTriangle className="w-4 h-4 text-[#f59e0b] shrink-0" />
            <span>{hud.boundaryNotice}</span>
          </div>
        )}

        {!hud.nearBoundary && hud.stoppingPrompt && (
          <div
            data-testid="stopping-prompt"
            className={`px-4 py-1.5 rounded-[4px] border font-bold text-xs tracking-[0.14em] uppercase shadow-lg text-center whitespace-nowrap ${
              hud.pushingActive
                ? 'bg-emerald-800/95 border-emerald-300 text-white'
                : hud.stoppingActive
                  ? 'bg-[#b91c1c]/95 border-[#fbbf24] text-white animate-pulse'
                  : 'bg-[#080d18]/92 border-[#f59e0b]/70 text-[#fbbf24]'
            }`}
          >
            {hud.stoppingPrompt}
          </div>
        )}

        {!hud.nearBoundary && !hud.stoppingPrompt && hud.actionBanner && (
          <div className="hidden sm:block px-4 py-1.5 rounded-[4px] bg-[#080d18]/90 border border-white/20 text-white font-semibold text-xs tracking-[0.16em] uppercase shadow-lg text-center whitespace-nowrap">
            {hud.actionBanner}
          </div>
        )}

        {hud.wallClinging && (
          <div
            data-testid="wall-cling-badge"
            className="px-3 py-1 rounded-[4px] bg-sky-900/95 border border-sky-300/70 text-white text-[10px] font-bold tracking-[0.18em] uppercase whitespace-nowrap"
          >
            WALL CLINGING · SPACE TO WALL-JUMP
          </div>
        )}

        {!hud.wallClinging && hud.wallClimbing && (
          <div className="px-3 py-1 rounded-[4px] bg-[#143b8c]/92 border border-sky-300/60 text-white text-[10px] font-bold tracking-[0.18em] uppercase whitespace-nowrap">
            {hud.wallRunMode === 'horizontal' ? 'HORIZONTAL WALL-RUN' : 'VERTICAL WALL-RUN'}
          </div>
        )}
      </div>

      {/* 4–5 SECOND STARTUP CONTROLS GUIDE OVERLAY */}
      <div
        data-testid="startup-controls-banner"
        className={`pointer-events-none fixed left-1/2 -translate-x-1/2 bottom-48 sm:bottom-14 w-[92%] max-w-3xl transition-opacity duration-700 ${
          showStartupControls ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="bg-[#080d18]/94 border border-white/20 rounded-[6px] px-4 py-3 shadow-[0_14px_38px_rgba(0,0,0,0.75)]">
          <div className="flex items-center justify-between border-b border-white/15 pb-1.5 mb-2">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#f59e0b]" />
              <span className="text-[11px] sm:text-xs font-bold tracking-[0.16em] uppercase text-white">
                SPIDERVERSE CONTROLS — DHAKA
              </span>
            </div>
            <span className="hidden sm:inline text-[10px] font-semibold tracking-wider uppercase text-white/60">
              {hud.pointerLocked ? '360° MOUSE LOCKED' : 'MOVE MOUSE OR DRAG TO LOOK 360°'}
            </span>
          </div>

          {/* Desktop Keyboard + Mouse Controls Grid */}
          <div className="hidden sm:grid grid-cols-6 gap-2 text-[11px]">
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-[#f59e0b]">WASD / ↑↓←→</div>
              <div className="text-white/80">Move &amp; Push</div>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-[#ff4655]">HOLD E</div>
              <div className="text-white/80">Web-Swing</div>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-sky-300">SPACE</div>
              <div className="text-white/80">Jump / Zip</div>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-[#fbbf24]">L-CLICK</div>
              <div className="text-white/80">Hit / Cling / Stop</div>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-sky-200">R-CLICK</div>
              <div className="text-white/80">Web-Trap Stun</div>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-emerald-300">M / ESC</div>
              <div className="text-white/80">Map · Pause</div>
            </div>
          </div>

          {/* Mobile Touch Controls Quick Guide */}
          <div className="grid sm:hidden grid-cols-2 gap-1.5 text-[10px]">
            <div className="bg-white/5 rounded-[4px] px-2 py-1 border border-white/10">
              <span className="font-bold text-[#f59e0b]">LEFT PAD</span>{' '}
              <span className="text-white/80">Move &amp; Wall-Run</span>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1 border border-white/10">
              <span className="font-bold text-rose-300">ATK / WEB / STOP</span>{' '}
              <span className="text-white/80">Fight &amp; Brace</span>
            </div>
          </div>

          <div className="hidden sm:flex items-center justify-between mt-2 text-[10px] font-medium text-white/65">
            <span>HOLD L-CLICK + W: Push Stopped Metro/Car · HOLD L-CLICK ON WALL: Cling</span>
            <span>ESC: Pause, Upgrades &amp; Live Map</span>
          </div>
        </div>
      </div>

      {/* BOTTOM-RIGHT SPEEDOMETER, COMBAT COMBO & WEB-TRAP READINESS */}
      <div className="hidden sm:flex fixed right-5 bottom-10 flex-col items-end gap-1.5">
        {hud.combatComboCount > 1 && (
          <div className="px-2.5 py-0.5 rounded-[3px] bg-amber-500 text-[#090d16] text-[11px] font-black tracking-widest uppercase shadow">
            COMBO ×{hud.combatComboCount}
          </div>
        )}
        {hud.swingChain > 1 && (
          <div className="px-2.5 py-0.5 rounded-[3px] bg-[#e62432] text-white text-[11px] font-bold tracking-widest uppercase shadow">
            WEB CHAIN ×{hud.swingChain}
          </div>
        )}

        {/* Right-Click Web-Trap Stun Readiness */}
        <div className="bg-[#080d18]/90 border border-white/15 rounded-[4px] px-3 py-1.5 shadow-lg min-w-[168px]">
          <div className="flex items-center justify-between gap-3 text-[9px] font-mono font-bold tracking-wider uppercase">
            <span className="inline-flex items-center gap-1 text-sky-300">
              <Shield className="w-3 h-3" />
              R-CLICK WEB-TRAP
            </span>
            <span className={webReadyPct >= 100 ? 'text-emerald-300' : 'text-white/60'}>
              {webReadyPct >= 100 ? 'READY' : `${webReadyPct}%`}
            </span>
          </div>
          <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden mt-1">
            <div
              style={{ width: `${webReadyPct}%` }}
              className={`h-full transition-all duration-75 ${
                webReadyPct >= 100 ? 'bg-sky-300' : 'bg-sky-600/80'
              }`}
            />
          </div>
        </div>

        <div className="bg-[#080d18]/90 border border-white/15 rounded-[4px] px-4 py-2.5 shadow-xl min-w-[152px]">
          <div className="flex items-baseline justify-end gap-1.5">
            <span className="text-3xl font-black font-mono text-white leading-none">
              {hud.speedKmh}
            </span>
            <span className="text-[11px] font-bold tracking-wider text-[#f59e0b]">KM/H</span>
          </div>
          <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden mt-2">
            <div
              style={{ width: `${Math.round(hud.momentumNorm * 100)}%` }}
              className="h-full bg-gradient-to-r from-sky-400 via-[#ff4655] to-[#f59e0b] transition-all duration-100"
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-white/65 mt-1.5">
            <span>ALT {hud.altitudeM}M</span>
            <span>
              {hud.pushingActive
                ? 'PUSHING'
                : hud.stoppingActive
                  ? 'BRACING'
                  : hud.wallClinging
                    ? 'WALL CLING'
                    : hud.inWater
                      ? hud.waterMode === 'swimming'
                        ? 'SWIMMING'
                        : 'WADING'
                      : hud.knockbackActive
                        ? 'IMPACT'
                        : hud.swinging
                          ? 'SWINGING'
                          : hud.diving
                            ? 'DIVING'
                            : hud.grounded
                              ? 'ROOF/STREET'
                              : 'AIRBORNE'}
            </span>
          </div>
        </div>
      </div>

      {/* SUBTLE COMPACT ONE-LINE CONTROLS HINT AT BOTTOM (desktop) */}
      <div className="hidden sm:flex fixed bottom-2.5 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-[4px] bg-[#070b14]/82 border border-white/10 text-[10px] font-medium tracking-wide text-white/75 whitespace-nowrap">
        WASD/↑↓←→ Move · E Swing · SPACE Jump/Zip · L-CLICK Attack / Hold Cling / Stop (+W Push) · R-CLICK Web-Trap · M Map · ESC Pause
      </div>
    </div>
  );
}
