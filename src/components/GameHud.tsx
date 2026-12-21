import {
  AlertTriangle,
  Coins,
  Compass,
  Flag,
  Map as MapIcon,
  Pause,
  RotateCcw,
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

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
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

      {/* TOP BAR */}
      <div className="flex items-start justify-between p-3 sm:p-5 gap-3">
        {/* Top-Left: Real-Time Circular Live Dhaka Minimap + Course Timer */}
        <div className="flex flex-col items-start gap-2.5">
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
            quotaExceeded={quotaExceeded}
            onOpenFullMap={onOpenFullMap}
          />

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
        <div className="pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2 shrink-0 max-w-[calc(100vw-164px)]">
          {/* Level, XP & Coins Strip */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 px-2 sm:px-3 py-1.5 rounded-[4px] bg-[#080d18]/88 border border-white/15 text-[10px] sm:text-[11px] text-white">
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
              onClick={onOpenZones}
              title="Map & Unlock Zones"
              className="hidden sm:inline-flex items-center gap-1 pl-2 border-l border-white/20 text-[10px] font-semibold uppercase tracking-wider text-white/75 hover:text-white cursor-pointer"
            >
              <MapIcon className="w-3 h-3 text-[#f59e0b]" />
              Zones
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCycleSky}
              title={`Time of Day: ${SKY_PRESETS[skyPresetId].name} [T]`}
              className="flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-white/45 text-white text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <Sun className="w-3.5 h-3.5 text-[#f59e0b]" />
              <span className="hidden md:inline">{SKY_PRESETS[skyPresetId].name}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title="Toggle Audio [M]"
              aria-label="Toggle Audio"
              className="flex items-center justify-center w-8 h-8 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-white/45 text-white transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-300" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={onRestart}
              title="Restart [R]"
              aria-label="Restart Run"
              className="flex items-center justify-center w-8 h-8 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-white/45 text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onPause}
              data-testid="pause-button"
              title="Pause [ESC]"
              className="hidden sm:flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-white hover:bg-[#f1f5f9] text-[#090d16] text-[11px] font-bold tracking-[0.14em] uppercase cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>ESC</span>
            </button>
          </div>

          {/* Free Roam Custom Course Maker mini-toolbar */}
          {isFreeRoam && (
            <div className="hidden sm:flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPlaceCheckpoint}
                className="flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-emerald-400 text-[10px] font-semibold tracking-wider uppercase text-white/85 cursor-pointer"
              >
                <Flag className="w-3 h-3 text-emerald-400" />
                Drop Gate ({customCheckpointCount})
              </button>
              {customCheckpointCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={onStartCustomCourse}
                    className="px-2.5 py-1 rounded-[4px] bg-emerald-600/90 hover:bg-emerald-500 text-[10px] font-bold tracking-wider uppercase text-white cursor-pointer"
                  >
                    Race
                  </button>
                  <button
                    type="button"
                    onClick={onClearCheckpoints}
                    aria-label="Clear custom gates"
                    className="p-1 rounded-[4px] bg-[#080d18]/88 border border-white/15 hover:border-rose-400 text-rose-300 cursor-pointer"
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

      {/* Floating Top-Center Dynamic Boundary Lock Warning / Action Banner */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2 pointer-events-none max-w-[90vw]">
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
              hud.stoppingActive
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

        {hud.wallClimbing && (
          <div className="px-3 py-1 rounded-[4px] bg-[#143b8c]/92 border border-sky-300/60 text-white text-[10px] font-bold tracking-[0.18em] uppercase whitespace-nowrap">
            {hud.wallRunMode === 'horizontal' ? 'HORIZONTAL WALL-RUN' : 'VERTICAL WALL-RUN'}
          </div>
        )}
      </div>

      {/* 4–5 SECOND STARTUP CONTROLS GUIDE OVERLAY */}
      <div
        data-testid="startup-controls-banner"
        className={`fixed left-1/2 -translate-x-1/2 bottom-48 sm:bottom-14 w-[92%] max-w-2xl transition-opacity duration-700 ${
          showStartupControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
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
          <div className="hidden sm:grid grid-cols-5 gap-2 text-[11px]">
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-[#f59e0b]">W A S D</div>
              <div className="text-white/80">Move & Wall-Run</div>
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
              <div className="font-bold text-[#fbbf24]">HOLD L-CLICK</div>
              <div className="text-white/80">Stop Train/Car</div>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1.5 border border-white/10">
              <div className="font-bold text-emerald-300">M / ESC</div>
              <div className="text-white/80">Live Map · Pause</div>
            </div>
          </div>

          {/* Mobile Touch Controls Quick Guide */}
          <div className="grid sm:hidden grid-cols-2 gap-1.5 text-[10px]">
            <div className="bg-white/5 rounded-[4px] px-2 py-1 border border-white/10">
              <span className="font-bold text-[#f59e0b]">LEFT PAD</span>{' '}
              <span className="text-white/80">Move & Wall-Run</span>
            </div>
            <div className="bg-white/5 rounded-[4px] px-2 py-1 border border-white/10">
              <span className="font-bold text-rose-300">HOLD STOP</span>{' '}
              <span className="text-white/80">Stop Train/Car</span>
            </div>
          </div>

          <div className="hidden sm:flex items-center justify-between mt-2 text-[10px] font-medium text-white/65">
            <span>MOUSE: 360° Camera Look · SHIFT: Sprint · Q: Dive</span>
            <span>ESC: Pause Menu & Live Map</span>
          </div>
        </div>
      </div>

      {/* BOTTOM-RIGHT SPEEDOMETER & ALTITUDE */}
      <div className="hidden sm:flex fixed right-5 bottom-10 flex-col items-end gap-1.5">
        {hud.swingChain > 1 && (
          <div className="px-2.5 py-0.5 rounded-[3px] bg-[#e62432] text-white text-[11px] font-bold tracking-widest uppercase shadow">
            WEB CHAIN ×{hud.swingChain}
          </div>
        )}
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
              {hud.stoppingActive
                ? 'BRACING'
                : hud.inWater
                  ? 'IN WATER'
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
        WASD Move/Wall-Run · E Swing · SPACE Jump/Zip · LEFT CLICK (Hold) Stop Train/Vehicle · M Full Map · Q Dive · ESC Pause
      </div>
    </div>
  );
}
