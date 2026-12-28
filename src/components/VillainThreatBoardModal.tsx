import React from 'react';
import {
  CheckCircle2,
  Coins,
  Flame,
  Footprints,
  Play,
  Skull,
  Sparkles,
  Swords,
  Wind,
  X,
} from 'lucide-react';
import {
  BOSS_ROSTER,
  canBossTeleport,
  computeScaledBossStats,
  GAUNTLET_FINAL_STAGE,
  GAUNTLET_SOLO_STAGES,
  getBossForGauntletStage,
} from '../game/bossRoster';
import type { BossId, PlayerProgress } from '../game/types';

interface VillainThreatBoardModalProps {
  progress: PlayerProgress;
  activeBossId: BossId | null;
  gauntletStage: number;
  gauntletCycle: number;
  isFinalAllTenWave: boolean;
  bossActive: boolean;
  onSummonNext: () => void;
  onChallengeBoss: (bossId: BossId) => void;
  onChallengeFinalWave: () => void;
  onClose: () => void;
}

const SLOT_LABELS: Record<'primary' | 'secondary' | 'special' | 'ultimate', string> = {
  primary: '1. PRI',
  secondary: '2. SEC',
  special: '3. SPC',
  ultimate: '4. ULT',
};

export const VillainThreatBoardModal: React.FC<VillainThreatBoardModalProps> = ({
  progress,
  activeBossId,
  gauntletStage,
  gauntletCycle,
  isFinalAllTenWave,
  bossActive,
  onSummonNext,
  onChallengeBoss,
  onChallengeFinalWave,
  onClose,
}) => {
  const defeatedSet = new Set(progress.defeatedBossIds ?? []);
  const heroLevel = Math.max(1, progress.level);
  const clampedStage = Math.max(1, Math.min(GAUNTLET_FINAL_STAGE, gauntletStage));
  const nextStageBoss =
    clampedStage <= GAUNTLET_SOLO_STAGES ? getBossForGauntletStage(clampedStage) : null;

  return (
    <div
      data-testid="villain-threat-board-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090f]/88 px-3 sm:px-6 py-4"
    >
      <div className="w-full max-w-6xl bg-[#0b111c] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-white flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-white/10 bg-[#0e1624] shrink-0">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-rose-400">
              UNIVERSAL DHAKA GAUNTLET · STAGE 1 → STAGE 10 → STAGE 11 ALL-10 FINALE
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[0.06em] uppercase text-white mt-0.5">
              VILLAIN THREAT BOARD
            </h2>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/12 text-xs font-mono">
              <Skull className="w-4 h-4 text-rose-400" />
              <span className="text-white/60">DEFEATED</span>
              <strong className="text-white">
                {defeatedSet.size} / {BOSS_ROSTER.length}
              </strong>
            </div>

            <div
              data-testid="threat-board-hero-level"
              className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/12 border border-amber-400/35 text-xs font-mono"
            >
              <span className="text-amber-200/80">SCALED TO LV</span>
              <strong className="text-amber-300">{heroLevel}</strong>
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

        {/* Universal 11-Stage Gauntlet Progress Strip */}
        <div
          data-testid="gauntlet-progress-strip"
          className="px-5 sm:px-6 py-3 border-b border-white/10 bg-[#0b1320] flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0"
        >
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/50 text-rose-200 font-bold tracking-wider uppercase">
                CYCLE {gauntletCycle}
              </span>
              <span className="text-white/90 font-bold tracking-wider uppercase">
                {isFinalAllTenWave
                  ? 'ACTIVE: STAGE 11 — FINAL ALL-10 AMBUSH'
                  : clampedStage >= GAUNTLET_FINAL_STAGE
                    ? 'NEXT UP: STAGE 11 — FINAL ALL-10 AMBUSH'
                    : bossActive
                      ? `ACTIVE: STAGE ${clampedStage}/10`
                      : `NEXT UP: STAGE ${clampedStage}/10 — ${nextStageBoss?.name ?? 'MYSTERIO'}`}
              </span>
              <span className="text-white/50 hidden sm:inline">
                · Same sequential order at every Hero Level · Stats auto-scale to LV {heroLevel}
              </span>
            </div>

            {/* 11 Compact Stage Progress Nodes */}
            <div className="flex items-center gap-1 flex-wrap">
              {BOSS_ROSTER.map((boss) => {
                const clearedThisCycle = clampedStage > boss.tier;
                const isCurrent = !isFinalAllTenWave && clampedStage === boss.tier;
                return (
                  <span
                    key={boss.id}
                    title={`Stage ${boss.tier}: ${boss.name}`}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border transition-colors ${
                      isCurrent
                        ? 'bg-amber-400 text-[#090d16] border-amber-300'
                        : clearedThisCycle
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-300'
                          : 'bg-white/5 border-white/12 text-white/50'
                    }`}
                  >
                    S{boss.tier}
                  </span>
                );
              })}
              <span
                title="Stage 11: Final All-10 Ambush"
                className={`px-2 py-0.5 rounded text-[9px] font-mono font-black border ${
                  isFinalAllTenWave || clampedStage >= GAUNTLET_FINAL_STAGE
                    ? 'bg-rose-500 text-white border-rose-300'
                    : 'bg-rose-500/12 border-rose-400/35 text-rose-300/80'
                }`}
              >
                S11 · ALL 10
              </span>
            </div>
          </div>

          <button
            type="button"
            data-testid="threat-board-summon-next"
            onClick={onSummonNext}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#090d16] font-mono text-xs font-black uppercase tracking-[0.14em] transition-colors cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>
              {clampedStage >= GAUNTLET_FINAL_STAGE
                ? 'SUMMON STAGE 11: ALL-10 WAVE'
                : `SUMMON NEXT: STAGE ${clampedStage} (${nextStageBoss?.name ?? 'MYSTERIO'})`}
            </span>
          </button>
        </div>

        {/* 10-Stage Villain Grid + Stage 11 Final All-10 Ambush Card */}
        <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-3.5 overflow-y-auto">
          {BOSS_ROSTER.map((boss) => {
            const defeated = defeatedSet.has(boss.id);
            const isActive = activeBossId === boss.id;
            const isNextUp = !bossActive && clampedStage === boss.tier;
            const scaled = computeScaledBossStats(boss.id, heroLevel, 1, false);
            const allowsTeleport = canBossTeleport(boss.id);

            const movementLabel = boss.flight.canFly
              ? allowsTeleport
                ? 'Fly + Ground · Blink'
                : 'Fly + Ground'
              : boss.flight.canSuperJump
                ? 'Ground + Super Jump'
                : 'Ground Only';

            return (
              <div
                key={boss.id}
                data-testid={`boss-card-${boss.id}`}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                  isActive
                    ? 'bg-[#121f2c] border-emerald-400/60'
                    : isNextUp
                      ? 'bg-[#141c2c] border-amber-400/55'
                      : 'bg-[#111927] border-white/14'
                }`}
              >
                <div>
                  {/* Top Row: Stage Badge + Name + Difficulty + Locomotion */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-11 h-11 rounded-lg border flex flex-col items-center justify-center shrink-0 font-mono font-black leading-none"
                        style={{
                          backgroundColor: `${boss.accentColor}22`,
                          borderColor: `${boss.accentColor}77`,
                          color: boss.accentColor,
                        }}
                      >
                        <span className="text-[9px] opacity-80">STAGE</span>
                        <span className="text-sm">{boss.tier}</span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-display text-lg font-bold tracking-[0.04em] uppercase text-white leading-tight truncate">
                            {boss.name}
                          </h3>
                          <span
                            data-testid={`boss-difficulty-${boss.id}`}
                            className="px-1.5 py-0.5 rounded bg-white/10 border border-white/20 text-[10px] font-mono font-black text-white shrink-0"
                          >
                            {boss.difficulty}/100
                          </span>
                          {isNextUp && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-300/60 text-[9px] font-mono font-bold uppercase text-amber-200">
                              Next Stage
                            </span>
                          )}
                          {defeated && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[9px] font-mono font-bold uppercase text-emerald-300">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Defeated
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap text-[10px] font-mono">
                          <span className="text-white/60">
                            Stage {boss.tier}/10 · {boss.threatClass}
                          </span>
                          <span className="inline-flex items-center gap-1 text-white/80">
                            <span
                              className="w-2 h-2 rounded-full inline-block"
                              style={{ backgroundColor: boss.accentColor }}
                            />
                            {boss.visualColorLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Strict Movement & Teleport Capability Badge */}
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 border ${
                        allowsTeleport
                          ? 'bg-fuchsia-500/18 border-fuchsia-400/50 text-fuchsia-200'
                          : boss.flight.canFly
                            ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                            : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                      }`}
                    >
                      {boss.flight.canFly ? (
                        <Wind className="w-3 h-3" />
                      ) : (
                        <Footprints className="w-3 h-3" />
                      )}
                      {movementLabel}
                    </span>
                  </div>

                  {/* Live Player-Level-Scaled Combat Stats Strip */}
                  <div className="mt-3 grid grid-cols-4 gap-2 px-3 py-2 rounded-lg bg-black/40 border border-white/8 text-[10px] font-mono">
                    <div>
                      <span className="text-white/45 block text-[9px]">LV {heroLevel} HP</span>
                      <span className="text-white font-bold">{scaled.maxHp}</span>
                    </div>
                    <div>
                      <span className="text-white/45 block text-[9px]">DEFENSE</span>
                      <span className="text-sky-300 font-bold">
                        {Math.round(scaled.defense * 100)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-white/45 block text-[9px]">DMG (1–4)</span>
                      <span className="text-rose-300 font-bold">
                        {scaled.primaryDmg}–{scaled.ultimateDmg}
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

                  {/* All 4 Unique Playable Moves */}
                  <div className="mt-2.5 space-y-1">
                    {boss.moves.map((mv) => (
                      <div
                        key={mv.slot}
                        className="flex items-baseline justify-between gap-2 text-[11px] leading-snug"
                      >
                        <span className="font-semibold text-white/95 shrink-0">
                          <span className="font-mono text-[9px] mr-1.5 px-1 py-0.5 rounded bg-white/8 text-white/75">
                            {SLOT_LABELS[mv.slot]}
                          </span>
                          {mv.name}
                        </span>
                        <span className="text-white/55 text-right truncate">{mv.summary}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Always-Unlocked Direct Summon Action */}
                <div className="pt-1">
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
                        : `SUMMON STAGE ${boss.tier}: ${boss.name}`}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}

          {/* Stage 11 — Final All-10 Villain Ambush Card */}
          <div
            data-testid="boss-card-final-gauntlet"
            className="md:col-span-2 rounded-xl border border-amber-400/55 bg-gradient-to-r from-[#1c101b] via-[#171226] to-[#1d1610] p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-mono font-black uppercase tracking-wider">
                  <Flame className="w-3 h-3" />
                  STAGE 11 · FINALE WAVE
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-400/20 border border-amber-300/60 text-amber-200 text-[10px] font-mono font-bold uppercase">
                  360° RING AMBUSH (55–95M)
                </span>
                <span className="px-2 py-0.5 rounded bg-white/10 border border-white/20 text-white/85 text-[10px] font-mono font-bold uppercase">
                  60% SOLO HP · STAGGERED ULTS
                </span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold tracking-[0.05em] uppercase text-white">
                FINAL GAUNTLET: ALL 10 VILLAINS IN DHAKA
              </h3>
              <p className="text-xs text-white/75 leading-relaxed max-w-3xl">
                After clearing Stage 10 (God Emperor Doom), all 10 Dhaka supervillains ambush Spider-Man together in a 360° perimeter ring. Summons are capped (≤3) and heavy attacks stagger cleanly for smooth 60 FPS chaos. Clearing the finale awards a massive Coin &amp; XP bonus and resets the gauntlet to Stage 1.
              </p>
            </div>

            <button
              type="button"
              data-testid="challenge-boss-final-gauntlet"
              onClick={onChallengeFinalWave}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#090d16] font-mono text-xs font-black uppercase tracking-[0.14em] transition-colors cursor-pointer shrink-0"
            >
              <Skull className="w-4 h-4" />
              <span>{isFinalAllTenWave ? 'RESTART ALL-10 FINALE' : 'LAUNCH ALL-10 FINALE'}</span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3 border-t border-white/10 bg-[#090e17] flex items-center justify-between gap-3 text-xs text-white/65 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            Strict Teleport Rules: Only Scarlet Witch, Doctor Doom, and God Emperor Doom can blink. All 7 other villains pursue via flight, glider, running, or super-jump.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-white font-mono text-xs uppercase tracking-[0.14em] cursor-pointer shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
