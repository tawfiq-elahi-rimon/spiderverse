import { DEFAULT_SKIN_ID, getSkinById, isValidSkinId } from './skins';
import type { AbilityKey, AbilityLevels, PlayerProgress, SkinId, UnlockMilestone } from './types';

export const PROGRESS_STORAGE_KEY = 'spiderverse_dhaka_progress_v3';
const LEGACY_PROGRESS_STORAGE_KEY = 'spiderverse_dhaka_progress_v2';

export const MAX_ABILITY_LEVEL = 5;
export const ABILITY_UPGRADE_COSTS = [0, 200, 450, 800, 1250] as const;

export interface AbilityDefinition {
  key: AbilityKey;
  name: string;
  subtitle: string;
  accent: string;
  levelSummary: (level: number) => string;
}

export const ABILITY_DEFINITIONS: AbilityDefinition[] = [
  {
    key: 'maxHealth',
    name: 'Max Health (HP)',
    subtitle: 'Expands Spider-Man HP & boosts out-of-combat recovery',
    accent: '#ef4444',
    levelSummary: (lvl) => {
      const stats = getAbilityStats({ maxHealth: lvl, meleePower: 1, webMastery: 1, strengthAgility: 1 });
      return `${stats.maxHp} HP · +${stats.hpRegenPerSec.toFixed(1)} HP/s Regen`;
    },
  },
  {
    key: 'meleePower',
    name: 'Melee Combat Power',
    subtitle: 'Boosts Left-Click 3-hit combo damage & boss stagger force',
    accent: '#f59e0b',
    levelSummary: (lvl) => {
      const stats = getAbilityStats({ maxHealth: 1, meleePower: lvl, webMastery: 1, strengthAgility: 1 });
      return `${stats.meleeDamage} DMG · ${Math.round(stats.meleeStaggerMult * 100)}% Stagger`;
    },
  },
  {
    key: 'webMastery',
    name: 'Web-Trap Mastery',
    subtitle: 'Longer Right-Click web immobilization & faster recharge',
    accent: '#38bdf8',
    levelSummary: (lvl) => {
      const stats = getAbilityStats({ maxHealth: 1, meleePower: 1, webMastery: lvl, strengthAgility: 1 });
      return `${stats.webStunSec.toFixed(1)}s Stun · ${stats.webCooldownSec.toFixed(1)}s CD`;
    },
  },
  {
    key: 'strengthAgility',
    name: 'Super Strength & Agility',
    subtitle: 'Higher swing speed, stronger train braking & faster pushing',
    accent: '#10b981',
    levelSummary: (lvl) => {
      const stats = getAbilityStats({ maxHealth: 1, meleePower: 1, webMastery: 1, strengthAgility: lvl });
      return `+${Math.round((stats.swingSpeedMult - 1) * 100)}% Speed · ${stats.pushSpeedMs.toFixed(1)} m/s Push`;
    },
  },
];

export const DEFAULT_ABILITIES: AbilityLevels = {
  maxHealth: 1,
  meleePower: 1,
  webMastery: 1,
  strengthAgility: 1,
};

export interface ComputedAbilityStats {
  maxHp: number;
  hpRegenPerSec: number;
  meleeDamage: number;
  meleeStaggerMult: number;
  meleeStaggerSec: number;
  webStunSec: number;
  webCooldownSec: number;
  swingSpeedMult: number;
  brakePowerMult: number;
  pushSpeedMs: number;
}

export type AbilityStats = ComputedAbilityStats;

function clampAbilityLevel(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : 1;
  return Math.max(1, Math.min(MAX_ABILITY_LEVEL, n));
}

export function sanitizeAbilities(raw?: Partial<AbilityLevels>): AbilityLevels {
  return {
    maxHealth: clampAbilityLevel(raw?.maxHealth),
    meleePower: clampAbilityLevel(raw?.meleePower),
    webMastery: clampAbilityLevel(raw?.webMastery),
    strengthAgility: clampAbilityLevel(raw?.strengthAgility),
  };
}

export function getAbilityStats(abilities: AbilityLevels): ComputedAbilityStats {
  const hpTable = [100, 130, 160, 200, 250];
  const regenTable = [2.4, 3.8, 5.2, 7.0, 9.5];
  const dmgTable = [22, 31, 42, 56, 74];
  const staggerTable = [1.0, 1.15, 1.3, 1.48, 1.68];
  const stunTable = [2.6, 3.0, 3.4, 3.9, 4.5];
  const cdTable = [3.0, 2.5, 2.1, 1.7, 1.3];
  const speedTable = [1.0, 1.08, 1.16, 1.24, 1.32];
  const brakeTable = [1.0, 1.12, 1.24, 1.38, 1.54];
  const pushTable = [7.5, 9.5, 11.8, 14.2, 17.0];

  const hi = clampAbilityLevel(abilities.maxHealth) - 1;
  const mi = clampAbilityLevel(abilities.meleePower) - 1;
  const wi = clampAbilityLevel(abilities.webMastery) - 1;
  const si = clampAbilityLevel(abilities.strengthAgility) - 1;

  return {
    maxHp: hpTable[hi],
    hpRegenPerSec: regenTable[hi],
    meleeDamage: dmgTable[mi],
    meleeStaggerMult: staggerTable[mi],
    meleeStaggerSec: Number((0.85 * staggerTable[mi]).toFixed(2)),
    webStunSec: stunTable[wi],
    webCooldownSec: cdTable[wi],
    swingSpeedMult: speedTable[si],
    brakePowerMult: brakeTable[si],
    pushSpeedMs: pushTable[si],
  };
}

export function getAbilityUpgradeCost(currentLevel: number): number {
  const clamped = clampAbilityLevel(currentLevel);
  if (clamped >= MAX_ABILITY_LEVEL) return 0;
  return ABILITY_UPGRADE_COSTS[clamped];
}

export function getAvailableSkillPoints(progress: PlayerProgress): number {
  return Math.max(0, progress.level - Math.max(0, Math.floor(progress.spentSkillPoints ?? 0)));
}

export function canUpgradeAbility(
  progress: PlayerProgress,
  key: AbilityKey,
  useSkillPoint = false,
): boolean {
  const cur = clampAbilityLevel(progress.abilities[key]);
  if (cur >= MAX_ABILITY_LEVEL) return false;
  if (useSkillPoint) {
    return getAvailableSkillPoints(progress) > 0;
  }
  return progress.coins >= getAbilityUpgradeCost(cur);
}

export function upgradeAbility(
  progress: PlayerProgress,
  key: AbilityKey,
  preferSkillPoint = false,
): { progress: PlayerProgress; upgraded: boolean; usedSkillPoint: boolean } {
  const cur = clampAbilityLevel(progress.abilities[key]);
  if (cur >= MAX_ABILITY_LEVEL) {
    return { progress, upgraded: false, usedSkillPoint: false };
  }
  const hasSp = getAvailableSkillPoints(progress) > 0;
  const cost = getAbilityUpgradeCost(cur);

  if (preferSkillPoint && hasSp) {
    const nextProgress = createProgressFromXp(progress.xp, {
      coins: progress.coins,
      ownedSkins: progress.ownedSkins,
      equippedSkinId: progress.equippedSkinId,
      abilities: { ...progress.abilities, [key]: cur + 1 },
      spentSkillPoints: progress.spentSkillPoints + 1,
    });
    return { progress: nextProgress, upgraded: true, usedSkillPoint: true };
  }

  if (progress.coins >= cost) {
    const nextProgress = createProgressFromXp(progress.xp, {
      coins: progress.coins - cost,
      ownedSkins: progress.ownedSkins,
      equippedSkinId: progress.equippedSkinId,
      abilities: { ...progress.abilities, [key]: cur + 1 },
      spentSkillPoints: progress.spentSkillPoints,
    });
    return { progress: nextProgress, upgraded: true, usedSkillPoint: false };
  }

  if (hasSp) {
    const nextProgress = createProgressFromXp(progress.xp, {
      coins: progress.coins,
      ownedSkins: progress.ownedSkins,
      equippedSkinId: progress.equippedSkinId,
      abilities: { ...progress.abilities, [key]: cur + 1 },
      spentSkillPoints: progress.spentSkillPoints + 1,
    });
    return { progress: nextProgress, upgraded: true, usedSkillPoint: true };
  }

  return { progress, upgraded: false, usedSkillPoint: false };
}

/**
 * Progressive Dhaka Circular Map Unlock Milestones centered on Shewrapara Metro Station (23.7909°N, 90.3755°E).
 * Level 0 unlocks the full 2.80 km radius (Mirpur 10 <-> Shewrapara <-> Bijoy Sarani + equal East-West Dhaka).
 * Levels 5, 10, 15, and 20 progressively unlock stations North & South and expand the circular radius proportionally.
 */
export const UNLOCK_MILESTONES: UnlockMilestone[] = [
  {
    level: 0,
    xpRequired: 0,
    radiusM: 2800,
    title: 'Shewrapara Core Zone',
    northUnlock: 'Mirpur 10 · Kazipara · Shewrapara',
    southUnlock: 'Agargaon · Bijoy Sarani',
    eastWestSummary: 'Old Tejgaon Airport & Agargaon Lake (East) · West Shewrapara, Pirerbagh & Monipur (West)',
  },
  {
    level: 5,
    xpRequired: 500,
    radiusM: 4100,
    title: 'Mid-Dhaka Expansion',
    northUnlock: 'Mirpur 11',
    southUnlock: 'Farmgate',
    eastWestSummary: 'Banani Cantonment Edge (East) · Kalyanpur & Shyamoli (West)',
  },
  {
    level: 10,
    xpRequired: 1400,
    radiusM: 5600,
    title: 'Greater Mirpur & Karwan Bazar',
    northUnlock: 'Pallabi',
    southUnlock: 'Karwan Bazar',
    eastWestSummary: 'Gulshan & Tejgaon Industrial (East) · Mohammadpur & Gabtoli (West)',
  },
  {
    level: 15,
    xpRequired: 2700,
    radiusM: 7600,
    title: 'Uttara Approach & Shahbagh',
    northUnlock: 'Uttara South',
    southUnlock: 'Shahbagh',
    eastWestSummary: 'Kuril & Baridhara (East) · Dhanmondi & Bosila (West)',
  },
  {
    level: 20,
    xpRequired: 4500,
    radiusM: 10200,
    title: 'Full Dhaka MRT-6 Metropolis',
    northUnlock: 'Uttara Center · Uttara North',
    southUnlock: 'Dhaka University · Motijheel · Kamalapur',
    eastWestSummary: 'Complete 360° Greater Dhaka Circular Metropolis',
  },
];

/**
 * Computes player level (0..20+) smoothly from total XP.
 * Aligns cleanly with milestone thresholds: L0 = 0, L5 = 500, L10 = 1400, L15 = 2700, L20 = 4500.
 */
export function computeLevelFromXp(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp));
  const thresholds = [
    0, 80, 170, 270, 380, // L0..L4
    500, 660, 830, 1010, 1200, // L5..L9
    1400, 1640, 1890, 2150, 2420, // L10..L14
    2700, 3040, 3390, 3750, 4120, // L15..L19
    4500, // L20
  ];
  let lvl = 0;
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (safeXp >= thresholds[i]) {
      lvl = i;
      break;
    }
  }
  if (safeXp > 4500) {
    lvl = 20 + Math.floor((safeXp - 4500) / 500);
  }
  return lvl;
}

export function getXpForNextLevel(level: number): number {
  const thresholds = [
    0, 80, 170, 270, 380,
    500, 660, 830, 1010, 1200,
    1400, 1640, 1890, 2150, 2420,
    2700, 3040, 3390, 3750, 4120,
    4500,
  ];
  if (level < thresholds.length - 1) {
    return thresholds[level + 1];
  }
  return 4500 + (level - 19) * 500;
}

export function getUnlockedMilestone(level: number): UnlockMilestone {
  let active = UNLOCK_MILESTONES[0];
  for (const m of UNLOCK_MILESTONES) {
    if (level >= m.level) active = m;
  }
  return active;
}

export function getNextMilestone(level: number): UnlockMilestone | null {
  for (const m of UNLOCK_MILESTONES) {
    if (m.level > level) return m;
  }
  return null;
}

export function getUnlockedRadiusM(level: number): number {
  return getUnlockedMilestone(level).radiusM;
}

export function getBoundaryLockNotice(level: number): string {
  const next = getNextMilestone(level);
  if (!next) {
    return 'DHAKA METROPOLIS LIMIT — 10.2 KM ZONE';
  }
  return `Reach Level ${next.level} to unlock ${next.northUnlock} & ${next.southUnlock}!`;
}

export function createProgressFromXp(
  xp: number,
  extras?: {
    coins?: number;
    ownedSkins?: SkinId[];
    equippedSkinId?: SkinId;
    abilities?: Partial<AbilityLevels>;
    spentSkillPoints?: number;
  },
): PlayerProgress {
  const level = computeLevelFromXp(xp);
  const radiusM = getUnlockedRadiusM(level);
  const rawOwned = extras?.ownedSkins ?? [DEFAULT_SKIN_ID];
  const ownedSet = new Set<SkinId>([DEFAULT_SKIN_ID]);
  for (const id of rawOwned) {
    if (isValidSkinId(id)) ownedSet.add(id);
  }
  const ownedSkins = Array.from(ownedSet);
  const equippedSkinId =
    extras?.equippedSkinId && ownedSet.has(extras.equippedSkinId)
      ? extras.equippedSkinId
      : DEFAULT_SKIN_ID;

  return {
    level,
    xp: Math.max(0, Math.floor(xp)),
    unlockedRadiusKm: Number((radiusM / 1000).toFixed(2)),
    coins: Math.max(0, Math.floor(extras?.coins ?? 0)),
    ownedSkins,
    equippedSkinId,
    abilities: sanitizeAbilities(extras?.abilities),
    spentSkillPoints: Math.max(0, Math.floor(extras?.spentSkillPoints ?? 0)),
  };
}

export function addXpAndCoins(
  progress: PlayerProgress,
  xpDelta: number,
  coinDelta: number,
): PlayerProgress {
  return createProgressFromXp(progress.xp + Math.max(0, Math.floor(xpDelta)), {
    coins: progress.coins + Math.max(0, Math.floor(coinDelta)),
    ownedSkins: progress.ownedSkins,
    equippedSkinId: progress.equippedSkinId,
    abilities: progress.abilities,
    spentSkillPoints: progress.spentSkillPoints,
  });
}

export function canPurchaseSkin(progress: PlayerProgress, skinId: SkinId): boolean {
  if (progress.ownedSkins.includes(skinId)) return false;
  const skin = getSkinById(skinId);
  return progress.coins >= skin.cost;
}

export function purchaseSkin(
  progress: PlayerProgress,
  skinId: SkinId,
): { progress: PlayerProgress; purchased: boolean } {
  if (progress.ownedSkins.includes(skinId)) {
    return { progress: equipSkin(progress, skinId), purchased: false };
  }
  const skin = getSkinById(skinId);
  if (progress.coins < skin.cost) {
    return { progress, purchased: false };
  }
  const nextProgress = createProgressFromXp(progress.xp, {
    coins: progress.coins - skin.cost,
    ownedSkins: [...progress.ownedSkins, skinId],
    equippedSkinId: skinId,
    abilities: progress.abilities,
    spentSkillPoints: progress.spentSkillPoints,
  });
  return { progress: nextProgress, purchased: true };
}

export function equipSkin(progress: PlayerProgress, skinId: SkinId): PlayerProgress {
  if (!progress.ownedSkins.includes(skinId)) return progress;
  return {
    ...progress,
    equippedSkinId: skinId,
  };
}

export function loadPlayerProgress(): PlayerProgress {
  try {
    const raw =
      localStorage.getItem(PROGRESS_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_PROGRESS_STORAGE_KEY);
    if (!raw) return createProgressFromXp(0);
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    const xp = typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) ? parsed.xp : 0;
    const coins = typeof parsed.coins === 'number' && Number.isFinite(parsed.coins) ? parsed.coins : 0;
    const ownedSkins = Array.isArray(parsed.ownedSkins)
      ? parsed.ownedSkins.filter((s): s is SkinId => isValidSkinId(s))
      : [DEFAULT_SKIN_ID];
    const equippedSkinId = isValidSkinId(parsed.equippedSkinId)
      ? parsed.equippedSkinId
      : DEFAULT_SKIN_ID;
    const abilities = sanitizeAbilities(parsed.abilities);
    const spentSkillPoints =
      typeof parsed.spentSkillPoints === 'number' && Number.isFinite(parsed.spentSkillPoints)
        ? Math.max(0, Math.floor(parsed.spentSkillPoints))
        : 0;
    return createProgressFromXp(xp, {
      coins,
      ownedSkins,
      equippedSkinId,
      abilities,
      spentSkillPoints,
    });
  } catch {
    return createProgressFromXp(0);
  }
}

export function savePlayerProgress(progress: PlayerProgress): void {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // ignore storage quota errors
  }
}

