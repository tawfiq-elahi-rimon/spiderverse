import { Map as MapIcon, Play, RotateCcw, Shield, Skull, Sliders, Sparkles, Sun, Volume2, VolumeX, X } from 'lucide-react';
import { BUILTIN_COURSES, SKY_PRESET_ORDER, SKY_PRESETS } from '../game/courses';
import { getGraphicsConfig } from '../game/graphicsConfig';
import type { CourseId, GraphicsQuality, SkyPresetId } from '../game/types';

interface PauseModalProps {
  mode?: 'pause' | 'settings';
  courseId: CourseId;
  skyPresetId: SkyPresetId;
  graphicsQuality: GraphicsQuality;
  muted: boolean;
  customCheckpointCount: number;
  availableSkillPoints?: number;
  bossActive?: boolean;
  onResume: () => void;
  onRestart: () => void;
  onOpenSuitShop: () => void;
  onOpenAbilities: () => void;
  onOpenThreatBoard?: () => void;
  onTriggerBoss?: () => void;
  onOpenZones: () => void;
  onOpenFullMap?: () => void;
  onSelectCourse: (id: CourseId) => void;
  onSelectSky: (id: SkyPresetId) => void;
  onSelectQuality: (q: GraphicsQuality) => void;
  onToggleMute: () => void;
  onReturnTitle: () => void;
}

const QUALITY_OPTIONS: Array<{ id: GraphicsQuality; label: string }> = [
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
];

export function PauseModal({
  mode = 'pause',
  courseId,
  skyPresetId,
  graphicsQuality,
  muted,
  customCheckpointCount,
  availableSkillPoints = 0,
  bossActive = false,
  onResume,
  onRestart,
  onOpenSuitShop,
  onOpenAbilities,
  onOpenThreatBoard,
  onTriggerBoss,
  onOpenZones,
  onOpenFullMap,
  onSelectCourse,
  onSelectSky,
  onSelectQuality,
  onToggleMute,
  onReturnTitle,
}: PauseModalProps) {
  const isSettingsOnly = mode === 'settings';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#070b14]/84 p-4 overflow-y-auto"
      data-testid="pause-modal"
    >
      <div className="w-full max-w-2xl bg-[#0c111d] border border-white/15 rounded-md p-5 sm:p-7 shadow-[0_24px_60px_rgba(0,0,0,0.85)] text-white my-auto">
        {/* Clean Editorial Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/15 pb-4">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.22em] uppercase text-[#f59e0b]">
              SPIDERVERSE · DHAKA — BEGUM ROKEYA SARANI
            </div>
            <h2 className="mt-1 font-display text-3xl sm:text-4xl font-bold tracking-wide uppercase text-white leading-none">
              {isSettingsOnly ? 'SETTINGS & CONTROLS' : 'PAUSED'}
            </h2>
            <div className="text-xs text-white/60 mt-1">
              {isSettingsOnly
                ? 'Configure graphics quality, Dhaka time of day, audio, and view all controls'
                : 'Cursor unlocked · Press ESC or Resume to re-lock 360° camera'}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              className="flex items-center gap-2 px-3 py-2 rounded-[4px] bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#f59e0b]" />}
              <span>{muted ? 'Muted' : 'Sound On'}</span>
            </button>

            {isSettingsOnly && (
              <button
                type="button"
                onClick={onResume}
                aria-label="Close Settings"
                className="p-2 rounded-[4px] bg-white/5 hover:bg-white/10 border border-white/15 text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Primary Action Buttons (in Pause Mode) */}
        {!isSettingsOnly && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
            <button
              type="button"
              onClick={onResume}
              data-testid="resume-button"
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-white hover:bg-[#f1f5f9] text-[#090d16] font-bold text-xs tracking-[0.14em] uppercase cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Resume
            </button>
            <button
              type="button"
              onClick={onOpenAbilities}
              data-testid="pause-abilities-btn"
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/55 font-bold text-xs tracking-wider uppercase text-emerald-200 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
              Abilities{availableSkillPoints > 0 ? ` (+${availableSkillPoints})` : ''}
            </button>
            <button
              type="button"
              onClick={onOpenSuitShop}
              data-testid="pause-suit-shop"
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-[#f59e0b]/15 hover:bg-[#f59e0b]/25 border border-[#f59e0b]/45 font-semibold text-xs tracking-wider uppercase text-[#fbbf24] cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              Suits
            </button>
            {onOpenFullMap && (
              <button
                type="button"
                onClick={onOpenFullMap}
                data-testid="pause-live-map"
                className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/45 font-bold text-xs tracking-wider uppercase text-sky-200 cursor-pointer"
              >
                <MapIcon className="w-3.5 h-3.5 text-sky-300" />
                Live Map (M)
              </button>
            )}
            <button
              type="button"
              onClick={onRestart}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-white/10 hover:bg-white/15 border border-white/15 font-semibold text-xs tracking-wider uppercase cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restart
            </button>
            <button
              type="button"
              onClick={onOpenZones}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-white/5 hover:bg-white/10 border border-white/15 font-semibold text-xs tracking-wider uppercase text-white/90 cursor-pointer"
            >
              <MapIcon className="w-3.5 h-3.5 text-[#f59e0b]" />
              Zones
            </button>
            {onOpenThreatBoard && (
              <button
                type="button"
                onClick={onOpenThreatBoard}
                data-testid="pause-threat-board-btn"
                className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-rose-950/90 hover:bg-rose-900 border border-rose-400/60 font-bold text-xs tracking-wider uppercase text-rose-200 cursor-pointer"
              >
                <Skull className="w-3.5 h-3.5 text-rose-400" />
                Boss Board
              </button>
            )}
            {onTriggerBoss && !bossActive && courseId === 'freeroam' && (
              <button
                type="button"
                onClick={onTriggerBoss}
                data-testid="pause-summon-boss"
                className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-emerald-950/90 hover:bg-emerald-900 border border-emerald-400/60 font-bold text-xs tracking-wider uppercase text-emerald-300 cursor-pointer"
              >
                <Skull className="w-3.5 h-3.5" />
                Summon Boss
              </button>
            )}
            <button
              type="button"
              onClick={onReturnTitle}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-[4px] bg-white/5 hover:bg-white/10 border border-white/15 font-semibold text-xs tracking-wider uppercase text-white/75 cursor-pointer"
            >
              Menu
            </button>
          </div>
        )}

        {/* Dhaka Mode & Graphics Quality + Time of Day Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
          {/* Dhaka Modes */}
          <div className="bg-white/[0.03] border border-white/10 rounded-[4px] p-3.5">
            <div className="text-[10px] font-bold tracking-[0.18em] uppercase text-white/60 mb-2.5">
              Dhaka Game Mode
            </div>
            <div className="flex flex-col gap-1.5">
              {(['freeroam', 'metroRun'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectCourse(id)}
                  className={`text-left px-3 py-2 rounded-[4px] border text-xs font-semibold transition-colors cursor-pointer ${
                    courseId === id
                      ? 'bg-white/12 border-white text-white'
                      : 'bg-white/[0.02] border-white/10 text-white/70 hover:border-white/35'
                  }`}
                >
                  {BUILTIN_COURSES[id].name}
                </button>
              ))}
              {customCheckpointCount > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectCourse('custom')}
                  className={`text-left px-3 py-2 rounded-[4px] border text-xs font-semibold transition-colors cursor-pointer ${
                    courseId === 'custom'
                      ? 'bg-emerald-500/20 border-emerald-400 text-white'
                      : 'bg-white/[0.02] border-white/10 text-white/70 hover:border-white/35'
                  }`}
                >
                  Custom Dhaka Course ({customCheckpointCount} gates)
                </button>
              )}
            </div>
          </div>

          {/* Graphics Quality & Time of Day */}
          <div className="flex flex-col gap-3">
            <div className="bg-white/[0.03] border border-white/10 rounded-[4px] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.18em] uppercase text-white/60 mb-2">
                <Sliders className="w-3.5 h-3.5 text-[#f59e0b]" />
                Graphics Quality
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {QUALITY_OPTIONS.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    data-testid={`quality-${q.id}`}
                    aria-pressed={graphicsQuality === q.id}
                    onClick={() => onSelectQuality(q.id)}
                    className={`py-1.5 rounded-[4px] border text-xs font-semibold cursor-pointer ${
                      graphicsQuality === q.id
                        ? 'bg-white text-[#090d16] border-white'
                        : 'bg-white/[0.03] border-white/10 text-white/70 hover:border-white/35'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              {(() => {
                const cfg = getGraphicsConfig(graphicsQuality);
                const features = cfg.enablePBRMaps
                  ? cfg.enablePlanarReflections
                    ? 'PBR · Soft Shadows · Filmic'
                    : 'PBR · Soft Shadows'
                  : 'Flat Fast Shaders · Shadows Off';
                return (
                  <div
                    data-testid="quality-summary"
                    className="mt-2 text-[10px] text-white/55 tracking-wide"
                  >
                    Draw {cfg.chunkDrawRadius}m · {cfg.maxPixelRatio.toFixed(1)}× DPR · {features}
                  </div>
                );
              })()}
            </div>

            <div className="bg-white/[0.03] border border-white/10 rounded-[4px] p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.18em] uppercase text-white/60 mb-2">
                <Sun className="w-3.5 h-3.5 text-[#f59e0b]" />
                Time of Day [T]
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {SKY_PRESET_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectSky(id)}
                    className={`py-1.5 px-2 rounded-[4px] border text-xs font-semibold cursor-pointer ${
                      skyPresetId === id
                        ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#f59e0b]'
                        : 'bg-white/[0.03] border-white/10 text-white/70 hover:border-white/35'
                    }`}
                  >
                    {SKY_PRESETS[id].name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Full Controls Reference */}
        <div className="mt-4 bg-white/[0.03] border border-white/10 rounded-[4px] p-3.5">
          <div className="text-[10px] font-bold tracking-[0.18em] uppercase text-white/60 mb-2.5">
            Controls Reference
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Move / Push</span>
              <span className="font-mono font-bold text-white">W A S D / ↑↓←→</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Melee / Cling / Stop</span>
              <span className="font-mono font-bold text-[#fbbf24]">L-CLICK</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Web-Trap Stun</span>
              <span className="font-mono font-bold text-sky-300">R-CLICK</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Web-Swing</span>
              <span className="font-mono font-bold text-[#ff4655]">HOLD E</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Jump / Web-Zip</span>
              <span className="font-mono font-bold text-sky-300">SPACE</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Sprint / Reel-In</span>
              <span className="font-mono font-bold text-white">SHIFT</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Full Live Map</span>
              <span className="font-mono font-bold text-emerald-300">M</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">Nose-Dive</span>
              <span className="font-mono font-bold text-[#f59e0b]">HOLD Q</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-white/60">360° Camera / Pause</span>
              <span className="font-mono font-bold text-white">MOUSE / ESC</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
