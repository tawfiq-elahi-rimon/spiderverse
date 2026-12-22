import React from 'react';
import { Coins, Heart, Shield, Sparkles, Swords, X, Zap } from 'lucide-react';
import {
  ABILITY_DEFINITIONS,
  MAX_ABILITY_LEVEL,
  canUpgradeAbility,
  getAbilityStats,
  getAbilityUpgradeCost,
  getAvailableSkillPoints,
} from '../game/progression';
import type { AbilityKey, PlayerProgress } from '../game/types';

interface AbilitiesModalProps {
  progress: PlayerProgress;
  onUpgrade: (key: AbilityKey, preferSkillPoint: boolean) => void;
  onClose: () => void;
}

const ABILITY_ICONS: Record<AbilityKey, React.ReactNode> = {
  maxHealth: <Heart className="w-5 h-5 text-rose-400" />,
  meleePower: <Swords className="w-5 h-5 text-amber-400" />,
  webMastery: <Shield className="w-5 h-5 text-sky-400" />,
  strengthAgility: <Zap className="w-5 h-5 text-emerald-400" />,
};

export const AbilitiesModal: React.FC<AbilitiesModalProps> = ({
  progress,
  onUpgrade,
  onClose,
}) => {
  const skillPoints = getAvailableSkillPoints(progress);
  const stats = getAbilityStats(progress.abilities);

  return (
    <div
      data-testid="abilities-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06090f]/82 px-4 py-6"
    >
      <div className="w-full max-w-3xl bg-[#0b111c] border border-white/15 rounded-2xl shadow-2xl overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#0e1624]">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.26em] text-rose-400">
              SPIDER-MAN SKILL TREE · LEVEL {progress.level}
            </p>
            <h2 className="font-display text-3xl font-bold tracking-[0.06em] uppercase text-white mt-0.5">
              ABILITIES &amp; UPGRADES
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35">
              <Sparkles className="w-4 h-4 text-emerald-300" />
              <div className="leading-none">
                <div className="text-[9px] font-mono uppercase tracking-[0.16em] text-emerald-200/80">
                  Skill Points
                </div>
                <div className="text-sm font-mono font-bold text-emerald-300">{skillPoints}</div>
              </div>
            </div>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35">
              <Coins className="w-4 h-4 text-amber-300" />
              <div className="leading-none">
                <div className="text-[9px] font-mono uppercase tracking-[0.16em] text-amber-200/80">
                  Coins
                </div>
                <div className="text-sm font-mono font-bold text-amber-300">
                  {progress.coins.toLocaleString()}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close abilities"
              className="w-9 h-9 rounded-lg bg-white/8 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white/80 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-6 py-3 bg-[#090e17] border-b border-white/8 text-xs font-mono">
          <div>
            <span className="text-white/45 block text-[10px]">MAX HP</span>
            <span className="text-rose-300 font-bold">{stats.maxHp} HP</span>
          </div>
          <div>
            <span className="text-white/45 block text-[10px]">MELEE POWER</span>
            <span className="text-amber-300 font-bold">{stats.meleeDamage} DMG</span>
          </div>
          <div>
            <span className="text-white/45 block text-[10px]">WEB STUN</span>
            <span className="text-sky-300 font-bold">{stats.webStunSec.toFixed(1)}s</span>
          </div>
          <div>
            <span className="text-white/45 block text-[10px]">PUSH SPEED</span>
            <span className="text-emerald-300 font-bold">{stats.pushSpeedMs.toFixed(1)} m/s</span>
          </div>
        </div>

        {/* 4 Ability Upgrade Cards */}
        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[65vh] overflow-y-auto">
          {ABILITY_DEFINITIONS.map((def) => {
            const level = progress.abilities[def.key] ?? 1;
            const isMax = level >= MAX_ABILITY_LEVEL;
            const coinCost = getAbilityUpgradeCost(level);
            const canWithSkillPoint = canUpgradeAbility(progress, def.key, true);
            const canWithCoins = canUpgradeAbility(progress, def.key, false);

            return (
              <div
                key={def.key}
                data-testid={`ability-card-${def.key}`}
                className="rounded-xl bg-[#111927] border border-white/12 p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-lg bg-white/6 border border-white/12 flex items-center justify-center shrink-0">
                        {ABILITY_ICONS[def.key]}
                      </div>
                      <div>
                        <h3 className="font-display text-lg font-bold tracking-[0.05em] uppercase text-white leading-tight">
                          {def.name}
                        </h3>
                        <p className="text-[11px] font-mono text-white/55">
                          LV {level} / {MAX_ABILITY_LEVEL}
                        </p>
                      </div>
                    </div>

                    {/* 5-pip level progress */}
                    <div className="flex items-center gap-1 pt-1">
                      {[1, 2, 3, 4, 5].map((pip) => (
                        <span
                          key={pip}
                          className={`w-4 h-1.5 rounded-sm ${
                            pip <= level ? 'bg-rose-500' : 'bg-white/15'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <p className="text-xs text-white/70 mt-2.5 leading-relaxed">
                    {def.subtitle}
                  </p>

                  <div className="mt-2.5 px-3 py-2 rounded-lg bg-black/35 border border-white/8 text-[11px] font-mono space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-white/45">CURRENT</span>
                      <span className="text-white font-semibold">{def.levelSummary(level)}</span>
                    </div>
                    {!isMax && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-emerald-300/80">NEXT LV {level + 1}</span>
                        <span className="text-emerald-300 font-semibold">
                          {def.levelSummary(level + 1)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Upgrade Action Buttons */}
                <div className="flex items-center gap-2 pt-1">
                  {isMax ? (
                    <div className="w-full py-2 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-center text-xs font-mono font-bold uppercase tracking-[0.16em] text-emerald-300">
                      MAX LEVEL REACHED
                    </div>
                  ) : (
                    <>
                      {canWithSkillPoint && (
                        <button
                          type="button"
                          onClick={() => onUpgrade(def.key, true)}
                          className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold uppercase tracking-[0.1em] transition-colors"
                        >
                          Use 1 Skill Pt
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!canWithCoins}
                        onClick={() => onUpgrade(def.key, false)}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-mono font-bold uppercase tracking-[0.1em] transition-colors ${
                          canWithCoins
                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                            : 'bg-white/6 text-white/35 border border-white/10 cursor-not-allowed'
                        }`}
                      >
                        Upgrade · {coinCost} Coins
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/10 bg-[#090e17] flex items-center justify-between text-xs text-white/60">
          <span>Earn Coins &amp; Skill Points by stopping Metro trains, swinging, and defeating Dr. Doom.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-white font-mono text-xs uppercase tracking-[0.14em]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
