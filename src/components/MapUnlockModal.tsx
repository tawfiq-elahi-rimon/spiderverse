import { Check, Lock, MapPin, X } from 'lucide-react';
import {
  UNLOCK_MILESTONES,
  getNextMilestone,
  getXpForNextLevel,
} from '../game/progression';

interface MapUnlockModalProps {
  playerLevel: number;
  playerXp: number;
  unlockedRadiusKm: number;
  onClose: () => void;
}

export function MapUnlockModal({
  playerLevel,
  playerXp,
  unlockedRadiusKm,
  onClose,
}: MapUnlockModalProps) {
  const nextMilestone = getNextMilestone(playerLevel);
  const nextLevelXp = getXpForNextLevel(playerLevel);
  const progressPct = nextMilestone
    ? Math.min(100, Math.round((playerXp / nextMilestone.xpRequired) * 100))
    : 100;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#070b14]/86 p-4 overflow-y-auto"
      data-testid="zones-modal"
    >
      <div className="w-full max-w-2xl bg-[#0c111d] border border-white/15 rounded-md p-6 sm:p-7 text-white shadow-2xl my-auto">
        {/* Editorial Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/15 pb-4">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.22em] uppercase text-white/55">
              DHAKA CIRCULAR MAP PROGRESSION
            </div>
            <h2 className="mt-1 font-['Barlow_Condensed'] text-3xl sm:text-4xl font-black tracking-wide uppercase text-white leading-none">
              MAP & UNLOCK ZONES
            </h2>
            <p className="mt-1.5 text-xs text-white/65">
              Centered on Shewrapara Metro Station (23.7909° N, 90.3755° E) · Active Radius{' '}
              <span className="font-mono text-white font-semibold">{unlockedRadiusKm.toFixed(2)} km</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="close-zones-button"
            aria-label="Close Map & Unlock Zones"
            className="p-2 text-white/60 hover:text-white border border-white/15 hover:border-white/40 rounded-[4px] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Current Level & XP Summary Bar */}
        <div className="mt-4 py-3 px-4 bg-white/[0.03] border border-white/10 rounded-[4px]">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-3">
              <span className="font-semibold tracking-[0.14em] uppercase text-white">
                LEVEL <strong className="font-mono text-base ml-0.5">{playerLevel}</strong>
              </span>
              <span className="h-3 w-px bg-white/20" />
              <span className="font-mono text-white/75">{playerXp} XP</span>
            </div>
            <span className="text-[11px] font-mono text-white/60">
              {nextMilestone
                ? `Next Expansion: Lv ${nextMilestone.level} (${nextMilestone.xpRequired} XP)`
                : `Next Level: ${nextLevelXp} XP · Full Dhaka Unlocked`}
            </span>
          </div>
          <div className="mt-2.5 w-full h-1.5 bg-white/10 overflow-hidden rounded-full">
            <div
              style={{ width: `${progressPct}%` }}
              className="h-full bg-[#f59e0b] transition-all duration-300"
            />
          </div>
          <div className="mt-2 text-[11px] text-white/55">
            Earn XP by chaining Web-Swings, Air-Zips, Wall-Runs, Checkpoint Gates, and racing autonomous Dhaka Metro trains.
          </div>
        </div>

        {/* Level 0 -> 5 -> 10 -> 15 -> 20 Milestone List */}
        <div className="mt-5 flex flex-col">
          {UNLOCK_MILESTONES.map((m) => {
            const unlocked = playerLevel >= m.level;
            return (
              <div
                key={m.level}
                className={`py-3.5 border-t border-white/12 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  unlocked ? 'opacity-100' : 'opacity-65'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 w-6 h-6 rounded-[4px] flex items-center justify-center shrink-0 border ${
                      unlocked
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : 'bg-white/5 border-white/15 text-white/45'
                    }`}
                  >
                    {unlocked ? <Check className="w-3.5 h-3.5" /> : <Lock className="w-3 h-3" />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-mono font-bold tracking-wider uppercase text-[#f59e0b]">
                        LEVEL {m.level}
                      </span>
                      <span className="text-sm font-semibold text-white">{m.title}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-white/75">
                      <span className="inline-flex items-center gap-1 text-emerald-300/90 font-medium">
                        <MapPin className="w-3 h-3" />
                        N: {m.northUnlock}
                      </span>
                      <span className="text-white/30">·</span>
                      <span className="text-sky-300/90 font-medium">S: {m.southUnlock}</span>
                    </div>
                    <div className="text-[11px] text-white/50 mt-0.5">{m.eastWestSummary}</div>
                  </div>
                </div>

                <div className="sm:text-right pl-9 sm:pl-0 shrink-0">
                  <div className="text-xs font-mono font-bold text-white">
                    {(m.radiusM / 1000).toFixed(2)} KM
                  </div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-white/45">
                    {unlocked ? 'UNLOCKED' : `${m.xpRequired} XP`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 pt-4 border-t border-white/15 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 bg-white hover:bg-[#f1f5f9] text-[#090d16] rounded-[4px] font-bold text-xs tracking-[0.16em] uppercase transition-colors cursor-pointer"
          >
            Back
          </button>
        </div>
      </div>
    </div>
  );
}
