import React from 'react';
import {
  CheckCircle2,
  Coins,
  Footprints,
  Lock,
  ShieldAlert,
  Skull,
  Swords,
  Wind,
  X,
} from 'lucide-react';
import {
  BOSS_ROSTER,
  computeScaledBossStats,
  isBossUnlocked,
} from '../game/bossRoster';
import type { BossId, PlayerProgress } from '../game/types';

interface VillainThreatBoardModalProps {
  progress: PlayerProgress;
  activeBossId: BossId | null;
  onChallengeBoss: (bossId: BossId) => void;
  onClose: () => void;
}

export const VillainThreatBoardModal: React.FC<VillainThreatBoardModalProps> = ({
  progress,
  activeBossId,
  onChallengeBoss,
  onClose,
}) => {
  const defeatedSet = new Set(progress.defeatedBossIds ?? []);

  return (
    <div
      data-testid="villain-threat-board-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090f]/86 px-3 sm:px-6 py-4"
    >
      <div className="w-full max-w-5xl bg-[#0b111c] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-white flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-white/10 bg-[#0e1624] shrink-0">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.24em] text-rose-400">
              DHAKA SUPER-THREAT REGISTRY · 10 PROGRESSIVE TIERS
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[0.06em] uppercase text-white mt-0.5">
              VILLAIN THREAT BOARD
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/12 text-xs font-mono">
              <Skull className="w-4 h-4 text-rose-400" />
              <span className="text-white/60">DEFEATED</span>
              <strong className="text-white">
                {defeatedSet.size} / {BOSS_ROSTER.length}
              </strong>
            </div>

            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/12 border border-amber-400/35 text-xs font-mono">
              <span className="text-amber-200/80">HERO LV</span>
              <strong className="text-amber-300">{progress.level}</strong>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close villain threat board"
              className="w-9 h-9 rounded-lg bg-white/8 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 10-Tier Boss Roster Grid */}
        <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-3.5 overflow-y-auto">
          {BOSS_ROSTER.map((boss) => {
            const unlocked = isBossUnlocked(boss, progress.level);
            const defeated = defeatedSet.has(boss.id);
            const isActive = activeBossId === boss.id;
            const scaled = computeScaledBossStats(boss.id, Math.max(1, progress.level), 1);

            return (
              <div
                key={boss.id}
                data-testid={`boss-card-${boss.id}`}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                  unlocked
                    ? 'bg-[#111927] border-white/14'
                    : 'bg-[#0c121d]/80 border-white/8 opacity-80'
                }`}
              >
                <div>
                  {/* Top Row: Tier Badge + Name + Locomotion & Defeated Badges */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-10 h-10 rounded-lg border flex flex-col items-center justify-center shrink-0 font-mono font-black leading-none"
                        style={{
                          backgroundColor: `${boss.accentColor}22`,
                          borderColor: `${boss.accentColor}77`,
                          color: boss.accentColor,
                        }}
                      >
                        <span className="text-[9px] opacity-80">TIER</span>
                        <span className="text-sm">{boss.tier}</span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-display text-lg font-bold tracking-[0.04em] uppercase text-white leading-tight truncate">
                            {boss.name}
                          </h3>
                          {defeated && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[9px] font-mono font-bold uppercase text-emerald-300">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Defeated
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-white/55 truncate">
                          {boss.recommendedLevelLabel} · {boss.threatClass}
                        </p>
                      </div>
                    </div>

                    {/* Locomotion Badge */}
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 border ${
                        boss.locomotion === 'ground'
                          ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                          : 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                      }`}
                    >
                      {boss.locomotion === 'ground' ? (
                        <>
                          <Footprints className="w-3 h-3" />
                          Grounded
                        </>
                      ) : (
                        <>
                          <Wind className="w-3 h-3" />
                          Ground + Air
                        </>
                      )}
                    </span>
                  </div>

                  {/* Scaled Combat Stats Strip */}
                  <div className="mt-3 grid grid-cols-3 gap-2 px-3 py-2 rounded-lg bg-black/40 border border-white/8 text-[11px] font-mono">
                    <div>
                      <span className="text-white/45 block text-[9px]">SCALED HP</span>
                      <span className="text-white font-bold">{scaled.maxHp} HP</span>
                    </div>
                    <div>
                      <span className="text-white/45 block text-[9px]">LIGHT / HEAVY / ULT</span>
                      <span className="text-rose-300 font-bold">
                        {scaled.lightDmg} / {scaled.heavyDmg} / {scaled.ultDmg}
                      </span>
                    </div>
                    <div>
                      <span className="text-white/45 block text-[9px]">REWARD</span>
                      <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                        <Coins className="w-3 h-3" />
                        +{scaled.coinReward}
                      </span>
                    </div>
                  </div>

                  {/* 3 Signature Moves */}
                  <div className="mt-2.5 space-y-1">
                    {boss.moves.map((mv) => (
                      <div
                        key={mv.name}
                        className="flex items-baseline justify-between gap-2 text-[11px] leading-snug"
                      >
                        <span className="font-semibold text-white/90 shrink-0">
                          • {mv.name}
                        </span>
                        <span className="text-white/55 text-right truncate">{mv.summary}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Challenge / Locked Action Footer */}
                <div className="pt-1">
                  {unlocked ? (
                    <button
                      type="button"
                      data-testid={`challenge-boss-${boss.id}`}
                      onClick={() => onChallengeBoss(boss.id)}
                      className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg font-mono text-xs font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer text-[#090d16]"
                      style={{
                        backgroundColor: isActive ? '#34d399' : boss.accentColor,
                      }}
                    >
                      <Swords className="w-3.5 h-3.5" />
                      <span>
                        {isActive
                          ? `ACTIVE IN DHAKA — RE-SUMMON ${boss.name}`
                          : `CHALLENGE ${boss.name}`}
                      </span>
                    </button>
                  ) : (
                    <div className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-white/6 border border-white/10 text-white/45 font-mono text-xs font-bold uppercase tracking-[0.12em]">
                      <Lock className="w-3.5 h-3.5" />
                      <span>UNLOCKS AT HERO LEVEL {boss.unlockLevel}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3 border-t border-white/10 bg-[#090e17] flex items-center justify-between gap-3 text-xs text-white/60 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            Bosses fight on Dhaka streets when you stay low and take to the skies when you swing high.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-white font-mono text-xs uppercase tracking-[0.14em] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
