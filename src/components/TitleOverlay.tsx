import { useEffect, useState } from 'react';
import { ArrowRight, Coins, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { formatRaceTime, SKY_PRESET_ORDER, SKY_PRESETS } from '../game/courses';
import { getSkinById } from '../game/skins';
import type { CourseId, SkinId, SkyPresetId } from '../game/types';

interface TitleOverlayProps {
  selectedCourse: CourseId;
  skyPresetId: SkyPresetId;
  bestTimes: Partial<Record<CourseId, number>>;
  playerLevel: number;
  playerXp: number;
  playerCoins: number;
  availableSkillPoints: number;
  defeatedBossCount: number;
  equippedSkinId: SkinId;
  unlockedRadiusKm: number;
  muted: boolean;
  onSelectCourse: (id: CourseId) => void;
  onLaunchCourse: (id: CourseId) => void;
  onPlayNow: () => void;
  onSelectSky: (id: SkyPresetId) => void;
  onOpenSuitShop: () => void;
  onOpenAbilities: () => void;
  onOpenThreatBoard: () => void;
  onOpenZones: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
}

export function TitleOverlay({
  selectedCourse,
  skyPresetId,
  bestTimes,
  playerLevel,
  playerXp,
  playerCoins,
  availableSkillPoints,
  defeatedBossCount,
  equippedSkinId,
  unlockedRadiusKm,
  muted,
  onSelectCourse,
  onLaunchCourse,
  onPlayNow,
  onSelectSky,
  onOpenSuitShop,
  onOpenAbilities,
  onOpenThreatBoard,
  onOpenZones,
  onOpenSettings,
  onToggleMute,
}: TitleOverlayProps) {
  const metroBest = bestTimes.metroRun;
  const equippedSkin = getSkinById(equippedSkinId);
  const [fontsReady, setFontsReady] = useState(() =>
    typeof document !== 'undefined' && document.fonts ? document.fonts.status === 'loaded' : true,
  );

  useEffect(() => {
    if (fontsReady || typeof document === 'undefined' || !document.fonts) return;
    let active = true;
    const fallbackTimer = window.setTimeout(() => {
      if (active) setFontsReady(true);
    }, 140);
    document.fonts.ready.then(() => {
      if (active) setFontsReady(true);
    });
    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
    };
  }, [fontsReady]);

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
      data-testid="title-overlay"
    >
      {/* Subtle left-side & top-right dark editorial gradient scrims (keeps 3D Dhaka & Metro vista crystal clear) */}
      <div
        className="absolute inset-y-0 left-0 w-full sm:w-[54%] lg:w-[42%] bg-gradient-to-r from-[#070b14]/90 via-[#070b14]/65 to-transparent"
      />
      <div
        className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#070b14]/70 via-[#070b14]/35 to-transparent"
      />
      <div
        className="absolute bottom-0 right-0 w-96 h-28 bg-gradient-to-tl from-[#070b14]/65 via-[#070b14]/25 to-transparent"
      />

      {/* Minimal Top-Right Transparent Hairline Info Strip (matching metrorailgame.vercel.app) */}
      <div className="pointer-events-auto absolute top-5 right-5 sm:top-8 sm:right-10 flex flex-col items-end gap-2 text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.7)]">
        <div className="flex items-center gap-3.5 text-[11px] font-semibold tracking-[0.16em] uppercase">
          <span className="text-white/95" data-testid="menu-level-badge">
            LEVEL <strong className="font-mono text-white">{playerLevel}</strong>
          </span>
          <span className="h-3 w-px bg-white/25" />
          <span className="font-mono text-white/80" data-testid="menu-xp-badge">
            {playerXp} XP
          </span>
          <span className="h-3 w-px bg-white/25" />
          <span className="inline-flex items-center gap-1 font-mono text-[#fbbf24]" data-testid="menu-coins-badge">
            <Coins className="w-3.5 h-3.5 text-[#f59e0b]" />
            {playerCoins.toLocaleString()}
          </span>
          <span className="h-3 w-px bg-white/25" />
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="text-white/75 hover:text-white transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        <div className="w-full h-px bg-white/20" />

        <div className="flex items-center gap-3 text-[11px] tracking-[0.14em] uppercase">
          <span className="hidden sm:inline text-white/55 font-medium">TIME OF DAY</span>
          <div className="flex items-center gap-3">
            {SKY_PRESET_ORDER.map((id) => {
              const active = skyPresetId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectSky(id)}
                  data-testid={`sky-toggle-${id}`}
                  className={`pb-0.5 font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'text-white border-b-2 border-[#f59e0b]'
                      : 'text-white/60 hover:text-white border-b-2 border-transparent'
                  }`}
                >
                  {SKY_PRESETS[id].name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Left-Aligned AAA Editorial Column */}
      <div className="relative h-full flex flex-col justify-between px-6 py-8 sm:px-12 sm:py-12 max-w-xl">
        {/* Top spacer for vertical balance */}
        <div className="h-2 sm:h-6" />

        {/* Center-Left Editorial Title Block & Vertical Hairline Navigation */}
        <div className="pointer-events-auto flex flex-col items-start">
          <div className="text-[11px] font-semibold tracking-[0.24em] uppercase text-white/70">
            DHAKA · SHEWRAPARA CENTER · MRT-6 CORRIDOR
          </div>

          <h1
            data-testid="title-logo"
            className={`mt-2 font-display text-6xl sm:text-7xl md:text-[84px] font-bold tracking-[0.04em] uppercase text-white leading-[0.92] drop-shadow-[0_6px_22px_rgba(0,0,0,0.45)] transition-opacity duration-150 ${
              fontsReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            SPIDERVERSE
          </h1>

          {/* Short crisp editorial accent rule */}
          <div className="mt-3.5 w-14 h-[3px] bg-white/90" />

          <p className="mt-3.5 text-sm sm:text-[15px] font-medium text-white/82 tracking-wide">
            {selectedCourse === 'metroRun'
              ? 'Mirpur 10 ↔ Bijoy Sarani Run'
              : 'Free Roam · Open Dhaka'}{' '}
            <span className="text-white/45 mx-1.5">·</span>
            <span className="text-white/70">
              Level {playerLevel} ({unlockedRadiusKm.toFixed(2)} km Radius)
            </span>
          </p>

          {/* Primary High-Contrast Clean White CTA Button */}
          <div className="mt-7 w-full max-w-[320px]">
            <button
              type="button"
              onClick={onPlayNow}
              data-testid="play-now-button"
              className="group w-full flex items-center justify-between px-6 py-3.5 bg-white hover:bg-[#f1f5f9] active:scale-[0.99] text-[#090d16] rounded-[4px] font-bold text-sm tracking-[0.18em] uppercase shadow-[0_12px_32px_rgba(0,0,0,0.38)] transition-all cursor-pointer"
            >
              <span>PLAY NOW</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
            </button>
          </div>

          {/* Clean Hairline-Divided Vertical Secondary Menu List */}
          <nav className="mt-6 w-full max-w-[320px] flex flex-col" aria-label="Main Menu">
            <button
              type="button"
              onClick={() => {
                onSelectCourse('freeroam');
                onLaunchCourse('freeroam');
              }}
              data-testid="mode-freeroam"
              className="group flex items-center justify-between py-3 border-t border-white/15 text-left transition-colors cursor-pointer"
            >
              <div>
                <div
                  className={`text-sm font-semibold tracking-wide transition-colors ${
                    selectedCourse === 'freeroam'
                      ? 'text-white'
                      : 'text-white/75 group-hover:text-white'
                  }`}
                >
                  Free Roam (Open Dhaka)
                </div>
                <div className="text-[11px] text-white/50 mt-0.5">
                  360° Shewrapara · East–West & MRT-6
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-white/45 group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectCourse('metroRun');
                onLaunchCourse('metroRun');
              }}
              data-testid="mode-metroRun"
              className="group flex items-center justify-between py-3 border-t border-white/15 text-left transition-colors cursor-pointer"
            >
              <div>
                <div
                  className={`text-sm font-semibold tracking-wide transition-colors ${
                    selectedCourse === 'metroRun'
                      ? 'text-white'
                      : 'text-white/75 group-hover:text-white'
                  }`}
                >
                  Mirpur 10 ↔ Bijoy Sarani Run
                </div>
                <div className="text-[11px] text-white/50 mt-0.5">
                  11 Metro Viaduct Gates
                  {metroBest !== undefined ? ` · PB ${formatRaceTime(metroBest)}` : ''}
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-white/45 group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenSuitShop}
              data-testid="open-suit-shop"
              className="group flex items-center justify-between py-3 border-t border-white/15 text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold tracking-wide text-[#fbbf24] group-hover:text-white transition-colors">
                  Suits & Skins
                </div>
                <div className="text-[11px] text-white/55 mt-0.5">
                  Equipped: {equippedSkin.name} · 5 Progressive Suits
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#f59e0b] group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenAbilities}
              data-testid="open-abilities-button"
              className="group flex items-center justify-between py-2.5 border-t border-white/15 text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold tracking-wide text-emerald-300 group-hover:text-white transition-colors">
                  <span>Abilities &amp; Upgrades (LV 1–20)</span>
                  {availableSkillPoints > 0 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/50 text-[10px] font-mono font-bold text-emerald-200">
                      <Sparkles className="w-2.5 h-2.5" />
                      +{availableSkillPoints} PT
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-white/55 mt-0.5">
                  Max HP · Melee Power · Web-Trap · Super Strength
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-emerald-400 group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenThreatBoard}
              data-testid="open-threat-board-button"
              className="group flex items-center justify-between py-2.5 border-t border-white/15 text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold tracking-wide text-rose-400 group-hover:text-white transition-colors">
                  <span>Villain Threat Board</span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/45 text-[10px] font-mono font-bold text-rose-200">
                    {defeatedBossCount}/10
                  </span>
                </div>
                <div className="text-[11px] text-white/55 mt-0.5">
                  10 Progressive Bosses · Mysterio → God Emperor Doom
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-rose-400 group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenZones}
              data-testid="open-zones-button"
              className="group flex items-center justify-between py-3 border-t border-white/15 text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold tracking-wide text-white/80 group-hover:text-white transition-colors">
                  Map & Unlock Zones
                </div>
                <div className="text-[11px] text-white/50 mt-0.5">
                  Level 0 → 20 Dhaka Circular Expansion
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-white/45 group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="open-settings-button"
              className="group flex items-center justify-between py-3 border-t border-b border-white/15 text-left transition-colors cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold tracking-wide text-white/80 group-hover:text-white transition-colors">
                  Settings & Graphics
                </div>
                <div className="text-[11px] text-white/50 mt-0.5">
                  Quality, Audio & Full Controls
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-white/45 group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
            </button>
          </nav>
        </div>

        {/* Clean Bottom-Left Editorial Footer Links */}
        <div className="pointer-events-auto flex items-center gap-4 text-[11px] font-medium tracking-[0.14em] uppercase text-white/60">
          <button
            type="button"
            onClick={onOpenSettings}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Controls
          </button>
          <span className="text-white/25">—</span>
          <button
            type="button"
            onClick={onOpenZones}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Map & Zones
          </button>
        </div>
      </div>

      {/* Subtle Bottom-Right Dhaka Coordinates Stamp (unboxed editorial typography) */}
      <div className="hidden md:flex flex-col items-end text-right absolute bottom-8 right-10 text-white/75 drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]">
        <span className="text-[10px] font-semibold tracking-[0.22em] uppercase text-white/85">
          BEGUM ROKEYA SARANI · DHAKA
        </span>
        <span className="text-[11px] font-mono text-white/65 mt-0.5">
          23.7909° N, 90.3755° E · {unlockedRadiusKm.toFixed(2)} KM ACTIVE ZONE
        </span>
      </div>
    </div>
  );
}
