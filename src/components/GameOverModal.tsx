import React from 'react';
import { Coins, RotateCcw, ShieldAlert, Skull, Sparkles, Timer, Zap } from 'lucide-react';
import type { DefeatSummary } from '../game/types';

interface GameOverModalProps {
  summary: DefeatSummary;
  onRestart: () => void;
  onOpenAbilities: () => void;
  onMainMenu: () => void;
}

function formatDuration(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  summary,
  onRestart,
  onOpenAbilities,
  onMainMenu,
}) => {
  return (
    <div
      data-testid="gameover-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06070c]/88 px-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0c101a] border border-rose-500/35 shadow-2xl overflow-hidden text-white">
        {/* Dramatic Top Header */}
        <div className="px-7 pt-7 pb-5 border-b border-white/10 bg-gradient-to-b from-rose-950/60 to-transparent">
          <div className="flex items-center gap-2 text-rose-400 text-[11px] font-mono uppercase tracking-[0.28em]">
            <ShieldAlert className="w-4 h-4" />
            SPIDER-MAN FALLEN IN DHAKA
          </div>
          <h2 className="font-display text-5xl font-bold tracking-[0.08em] uppercase text-white mt-1.5">
            GAME OVER
          </h2>
          <p className="text-sm text-rose-200/85 mt-1.5 font-medium">
            Defeated by: <span className="text-white font-semibold">{summary.cause}</span>
          </p>
        </div>

        {/* Run Stats Grid */}
        <div className="px-7 py-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-white/50">
              <Timer className="w-3.5 h-3.5 text-sky-400" />
              SURVIVAL TIME
            </div>
            <div className="text-2xl font-mono font-bold text-white mt-1">
              {formatDuration(summary.survivalSec)}
            </div>
          </div>

          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-white/50">
              <Skull className="w-3.5 h-3.5 text-emerald-400" />
              VILLAINS DEFEATED
            </div>
            <div className="text-2xl font-mono font-bold text-white mt-1">
              {summary.villainsDefeated}{' '}
              <span className="text-xs font-normal text-white/55">
                ({summary.wavesCleared} {summary.wavesCleared === 1 ? 'wave' : 'waves'})
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-white/50">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              TOP SPEED
            </div>
            <div className="text-2xl font-mono font-bold text-white mt-1">
              {summary.topSpeedKmh} <span className="text-xs font-normal text-white/55">km/h</span>
            </div>
          </div>

          <div className="rounded-xl bg-white/5 border border-white/10 p-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-white/50">
              <Coins className="w-3.5 h-3.5 text-amber-300" />
              COINS EARNED
            </div>
            <div className="text-2xl font-mono font-bold text-amber-300 mt-1">
              +{summary.coinsEarned}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="px-7 pb-7 pt-2 flex flex-col gap-2.5">
          <button
            type="button"
            data-testid="play-again-btn"
            onClick={onRestart}
            className="w-full py-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display text-lg font-bold tracking-[0.14em] uppercase flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            PLAY AGAIN / RESTART
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenAbilities}
              className="py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-400/35 text-emerald-200 font-mono text-xs font-bold uppercase tracking-[0.12em] flex items-center justify-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Upgrade Abilities
            </button>
            <button
              type="button"
              onClick={onMainMenu}
              className="py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-white/85 font-mono text-xs font-bold uppercase tracking-[0.12em] transition-colors"
            >
              Main Menu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
