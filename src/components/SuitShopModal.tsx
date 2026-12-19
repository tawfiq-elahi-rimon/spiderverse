import { Check, Coins, Lock, RotateCw, Shield, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { HERO_SKINS } from '../game/skins';
import type { SkinId } from '../game/types';

interface SuitShopModalProps {
  playerCoins: number;
  ownedSkins: SkinId[];
  equippedSkinId: SkinId;
  onPreviewSkin: (skinId: SkinId) => void;
  onBuySkin: (skinId: SkinId) => void;
  onEquipSkin: (skinId: SkinId) => void;
  onRotatePreview: (deltaAngle: number) => void;
  onClose: () => void;
}

export function SuitShopModal({
  playerCoins,
  ownedSkins,
  equippedSkinId,
  onPreviewSkin,
  onBuySkin,
  onEquipSkin,
  onRotatePreview,
  onClose,
}: SuitShopModalProps) {
  const [selectedId, setSelectedId] = useState<SkinId>(equippedSkinId);

  useEffect(() => {
    onPreviewSkin(selectedId);
  }, [selectedId, onPreviewSkin]);

  const handleClose = () => {
    onPreviewSkin(equippedSkinId);
    onClose();
  };

  const selectedSkin = HERO_SKINS.find((s) => s.id === selectedId) ?? HERO_SKINS[0];
  const isOwned = ownedSkins.includes(selectedSkin.id);
  const isEquipped = equippedSkinId === selectedSkin.id;
  const canAfford = playerCoins >= selectedSkin.cost;

  return (
    <div
      className="fixed inset-0 z-30 pointer-events-none flex items-stretch justify-start"
      data-testid="suit-shop-modal"
    >
      {/* Left-side editorial Suit Wardrobe drawer so the right half stays 100% open for live 3D skyscraper hero preview! */}
      <div className="pointer-events-auto relative w-full sm:w-[440px] md:w-[470px] h-full bg-[#090e19]/94 border-r border-white/15 flex flex-col justify-between p-5 sm:p-6 text-white shadow-[24px_0_60px_rgba(0,0,0,0.75)] overflow-y-auto">
        <div>
          {/* Editorial Header */}
          <div className="flex items-start justify-between gap-3 border-b border-white/15 pb-4">
            <div>
              <div className="text-[10px] font-semibold tracking-[0.22em] uppercase text-[#f59e0b]">
                SPIDERVERSE · DHAKA ARMORY
              </div>
              <h2 className="mt-1 font-['Barlow_Condensed'] text-3xl sm:text-4xl font-black tracking-wide uppercase text-white leading-none">
                SUITS & SKINS
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <div
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[4px] bg-[#f59e0b]/15 border border-[#f59e0b]/45 text-[#fbbf24] font-mono text-xs font-bold"
                data-testid="shop-coins-balance"
              >
                <Coins className="w-3.5 h-3.5" />
                <span>{playerCoins.toLocaleString()}</span>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close Suit Shop"
                data-testid="close-suit-shop"
                className="p-2 rounded-[4px] bg-white/5 hover:bg-white/12 border border-white/15 text-white/75 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 5 Progressive Suit Tiers */}
          <div className="mt-4 flex flex-col gap-2">
            {HERO_SKINS.map((skin) => {
              const owned = ownedSkins.includes(skin.id);
              const equipped = equippedSkinId === skin.id;
              const selected = selectedId === skin.id;

              return (
                <button
                  key={skin.id}
                  type="button"
                  data-testid={`skin-card-${skin.id}`}
                  onClick={() => setSelectedId(skin.id)}
                  className={`w-full text-left px-3.5 py-3 rounded-[4px] border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-white/12 border-white shadow-[0_6px_20px_rgba(0,0,0,0.4)]'
                      : 'bg-white/[0.03] border-white/10 hover:border-white/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {/* 3-color crisp suit swatch */}
                      <div className="flex items-center gap-0.5 shrink-0">
                        {skin.swatches.map((hex, i) => (
                          <span
                            key={i}
                            style={{ backgroundColor: hex }}
                            className="w-2.5 h-6 first:rounded-l-[2px] last:rounded-r-[2px] border border-white/20"
                          />
                        ))}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold tracking-wide text-white truncate">
                            {skin.name}
                          </span>
                          <span className="text-[9px] font-bold tracking-[0.14em] uppercase text-white/55">
                            {skin.tierLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-white/60 truncate mt-0.5">{skin.tagline}</p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {equipped ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-[10px] font-bold tracking-wider uppercase">
                          <Check className="w-3 h-3" />
                          EQUIPPED
                        </span>
                      ) : owned ? (
                        <span className="text-[10px] font-bold tracking-wider uppercase text-white/75">
                          OWNED
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-[#fbbf24]">
                          <Lock className="w-3 h-3 text-[#f59e0b]" />
                          {skin.cost.toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Suit Action Footer */}
        <div className="mt-5 pt-4 border-t border-white/15 flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 text-white/70">
              <Shield className="w-3.5 h-3.5 text-[#f59e0b]" />
              <span>Previewing: <strong className="text-white">{selectedSkin.name}</strong></span>
            </div>
            <button
              type="button"
              onClick={() => onRotatePreview(Math.PI)}
              data-testid="rotate-hero-preview"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-white/8 hover:bg-white/16 border border-white/20 text-[11px] font-semibold text-white cursor-pointer"
            >
              <RotateCw className="w-3 h-3 text-[#f59e0b]" />
              Flip Front / Back
            </button>
          </div>

          {isEquipped ? (
            <button
              type="button"
              disabled
              className="w-full py-3 rounded-[4px] bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold text-xs tracking-[0.18em] uppercase"
            >
              CURRENTLY EQUIPPED
            </button>
          ) : isOwned ? (
            <button
              type="button"
              data-testid="equip-skin-button"
              onClick={() => onEquipSkin(selectedSkin.id)}
              className="w-full py-3 rounded-[4px] bg-white hover:bg-[#f1f5f9] text-[#090d16] font-bold text-xs tracking-[0.18em] uppercase cursor-pointer transition-colors"
            >
              EQUIP {selectedSkin.name.toUpperCase()}
            </button>
          ) : (
            <button
              type="button"
              data-testid="buy-skin-button"
              disabled={!canAfford}
              onClick={() => onBuySkin(selectedSkin.id)}
              className={`w-full py-3 rounded-[4px] font-bold text-xs tracking-[0.16em] uppercase transition-colors ${
                canAfford
                  ? 'bg-[#f59e0b] hover:bg-[#fbbf24] text-[#090d16] cursor-pointer'
                  : 'bg-white/10 border border-white/15 text-white/45 cursor-not-allowed'
              }`}
            >
              {canAfford
                ? `UNLOCK FOR ${selectedSkin.cost.toLocaleString()} COINS`
                : `NEED ${(selectedSkin.cost - playerCoins).toLocaleString()} MORE COINS`}
            </button>
          )}

          <div className="text-[11px] text-white/55 text-center">
            Earn Coins by web-swinging, chaining combos, clearing MRT-6 gates & racing Dhaka Metro trains.
          </div>
        </div>
      </div>

      {/* Subtle right-side preview hint badge */}
      <div className="hidden md:flex flex-1 items-end justify-end p-8 pointer-events-none">
        <div className="px-3.5 py-2 rounded-[4px] bg-[#090e19]/82 border border-white/15 text-right text-white">
          <div className="text-[10px] font-bold tracking-[0.18em] uppercase text-[#f59e0b]">
            LIVE 3D PREVIEW · SHEWRAPARA SKYSCRAPER
          </div>
          <div className="text-xs text-white/80 mt-0.5">
            {selectedSkin.name} · {selectedSkin.cost === 0 ? 'FREE DEFAULT' : `${selectedSkin.cost.toLocaleString()} COINS`}
          </div>
        </div>
      </div>
    </div>
  );
}
