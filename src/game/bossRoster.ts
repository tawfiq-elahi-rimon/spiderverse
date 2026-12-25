import type { BossId, BossLocomotion, BossThreatClass } from './types';

export interface BossMoveSummary {
  name: string;
  kind: 'melee' | 'ranged' | 'special';
  summary: string;
}

export interface BossDefinition {
  id: BossId;
  tier: number; // 1..10
  name: string;
  title: string;
  threatClass: BossThreatClass;
  unlockLevel: number;
  recommendedLevelLabel: string;
  locomotion: BossLocomotion;
  scale: number;
  baseHp: number;
  lightDmg: number;
  heavyDmg: number;
  ultDmg: number;
  walkSpeed: number;
  airSpeed: number;
  webResist: number;
  coinReward: number;
  xpReward: number;
  accentColor: string;
  secondaryColor: string;
  energyColor: string;
  summonsWitchesOnWave2?: boolean;
  canSpawnDecoys?: boolean;
  canBallisticLeap?: boolean;
  usesGliderWhenAirborne?: boolean;
  moves: [BossMoveSummary, BossMoveSummary, BossMoveSummary];
}

export interface ScaledBossStats {
  maxHp: number;
  lightDmg: number;
  heavyDmg: number;
  ultDmg: number;
  attackCadenceMult: number;
  coinReward: number;
  xpReward: number;
}

export const BOSS_ROSTER: readonly BossDefinition[] = [
  {
    id: 'mysterio',
    tier: 1,
    name: 'Mysterio',
    title: 'Master of Illusions',
    threatClass: 'Super Human',
    unlockLevel: 0,
    recommendedLevelLabel: 'LV 1–3',
    locomotion: 'hybrid',
    scale: 1.02,
    baseHp: 220,
    lightDmg: 18,
    heavyDmg: 24,
    ultDmg: 30,
    walkSpeed: 6.4,
    airSpeed: 11.5,
    webResist: 1.0,
    coinReward: 180,
    xpReward: 150,
    accentColor: '#10b981',
    secondaryColor: '#7c3aed',
    energyColor: '#22ff99',
    canSpawnDecoys: true,
    moves: [
      { name: 'Illusion Mist Beam', kind: 'ranged', summary: 'Fires sweeping emerald-cyan illusion beams' },
      { name: 'Mirage Gauntlet Strike', kind: 'melee', summary: 'Close-range emerald smoke palm strike' },
      { name: 'Phantom Decoy Split', kind: 'special', summary: 'Splits into decoy illusions & smoke-teleports on hit' },
    ],
  },
  {
    id: 'green-goblin',
    tier: 2,
    name: 'Green Goblin',
    title: 'Emerald Sky Raider',
    threatClass: 'Super Human',
    unlockLevel: 3,
    recommendedLevelLabel: 'LV 3–5',
    locomotion: 'hybrid',
    scale: 1.02,
    baseHp: 290,
    lightDmg: 22,
    heavyDmg: 30,
    ultDmg: 38,
    walkSpeed: 7.4,
    airSpeed: 15.0,
    webResist: 0.95,
    coinReward: 240,
    xpReward: 200,
    accentColor: '#22c55e',
    secondaryColor: '#6d28d9',
    energyColor: '#ff7b00',
    usesGliderWhenAirborne: true,
    moves: [
      { name: 'Pumpkin Bomb Volley', kind: 'ranged', summary: 'Hurls explosive glowing orange pumpkin bombs' },
      { name: 'Goblin Armored Slash', kind: 'melee', summary: 'Fierce close-quarters armored gauntlet combo' },
      { name: 'Bat-Glider Swoop Raid', kind: 'special', summary: 'Mounts bat-wing glider for aerial bomb strafing' },
    ],
  },
  {
    id: 'red-skull',
    tier: 3,
    name: 'Red Skull',
    title: 'Crimson Tactical Commander',
    threatClass: 'City / Country',
    unlockLevel: 5,
    recommendedLevelLabel: 'LV 5–7',
    locomotion: 'ground',
    scale: 1.04,
    baseHp: 370,
    lightDmg: 25,
    heavyDmg: 34,
    ultDmg: 42,
    walkSpeed: 7.8,
    airSpeed: 0,
    webResist: 0.92,
    coinReward: 310,
    xpReward: 260,
    accentColor: '#dc2626',
    secondaryColor: '#18181b',
    energyColor: '#22d3ee',
    moves: [
      { name: 'Cosmic Pistol Barrage', kind: 'ranged', summary: 'Rapid cyan cosmic-energy sidearm bolts' },
      { name: 'Tactical CQC Strike', kind: 'melee', summary: 'Disciplined heavy ground martial counter-combo' },
      { name: 'Arc Shock Grenade', kind: 'special', summary: 'Throws high-voltage cyan shockwave charges' },
    ],
  },
  {
    id: 'ultron',
    tier: 4,
    name: 'Ultron',
    title: 'Titanium AI Overlord',
    threatClass: 'Global',
    unlockLevel: 7,
    recommendedLevelLabel: 'LV 7–9',
    locomotion: 'hybrid',
    scale: 1.12,
    baseHp: 460,
    lightDmg: 28,
    heavyDmg: 38,
    ultDmg: 48,
    walkSpeed: 7.2,
    airSpeed: 14.5,
    webResist: 0.85,
    coinReward: 390,
    xpReward: 320,
    accentColor: '#ef4444',
    secondaryColor: '#475569',
    energyColor: '#ff2e4c',
    moves: [
      { name: 'Crimson Repulsor Beam', kind: 'ranged', summary: 'Sweeping red chest & gauntlet plasma lasers' },
      { name: 'Titanium Haymaker', kind: 'melee', summary: 'Crushing metallic overdrive ground punch' },
      { name: 'Gravity Singularity Pull', kind: 'special', summary: 'Magnetic pull followed by radial crimson shockwave' },
    ],
  },
  {
    id: 'hela',
    tier: 5,
    name: 'Hela',
    title: 'Obsidian Goddess of Death',
    threatClass: 'Global',
    unlockLevel: 9,
    recommendedLevelLabel: 'LV 9–11',
    locomotion: 'hybrid',
    scale: 1.08,
    baseHp: 560,
    lightDmg: 30,
    heavyDmg: 42,
    ultDmg: 52,
    walkSpeed: 8.0,
    airSpeed: 13.0,
    webResist: 0.8,
    coinReward: 480,
    xpReward: 390,
    accentColor: '#10b981',
    secondaryColor: '#0f172a',
    energyColor: '#10ff9c',
    moves: [
      { name: 'Necro-Blade Fan Volley', kind: 'ranged', summary: 'Rapid spreads of glowing emerald necro-blades' },
      { name: 'Obsidian Greatsword Cleave', kind: 'melee', summary: 'Wide sweeping emerald energy sword arc' },
      { name: 'Helheim Ground Spikes', kind: 'special', summary: 'Erupts emerald necrotic spires beneath Spider-Man' },
    ],
  },
  {
    id: 'world-breaker-hulk',
    tier: 6,
    name: 'World Breaker Hulk',
    title: 'Jade Gladiator Juggernaut',
    threatClass: 'Planetary',
    unlockLevel: 11,
    recommendedLevelLabel: 'LV 11–13',
    locomotion: 'ground',
    scale: 1.56,
    baseHp: 740,
    lightDmg: 35,
    heavyDmg: 48,
    ultDmg: 58,
    walkSpeed: 8.6,
    airSpeed: 0,
    webResist: 0.55,
    coinReward: 600,
    xpReward: 480,
    accentColor: '#65a30d',
    secondaryColor: '#b45309',
    energyColor: '#f59e0b',
    canBallisticLeap: true,
    moves: [
      { name: 'Thunderclap Shock Blast', kind: 'ranged', summary: 'Concussive sonic clap wave that knocks targets back' },
      { name: 'Colossal World-Breaker Fist', kind: 'melee', summary: 'Earth-shattering heavy gladiator melee slam' },
      { name: 'Seismic Ballistic Leap', kind: 'special', summary: 'Leaps across streets & rooftops with a seismic shockwave' },
    ],
  },
  {
    id: 'thanos',
    tier: 7,
    name: 'Thanos',
    title: 'Cosmic Warlord Titan',
    threatClass: 'Cosmic / Universal',
    unlockLevel: 13,
    recommendedLevelLabel: 'LV 13–15',
    locomotion: 'ground',
    scale: 1.34,
    baseHp: 880,
    lightDmg: 38,
    heavyDmg: 52,
    ultDmg: 62,
    walkSpeed: 7.4,
    airSpeed: 0,
    webResist: 0.68,
    coinReward: 740,
    xpReward: 580,
    accentColor: '#eab308',
    secondaryColor: '#581c87',
    energyColor: '#facc15',
    moves: [
      { name: 'Infinity Gauntlet Beam', kind: 'ranged', summary: 'Sweeping golden-violet cosmic energy torrent' },
      { name: 'Titan Backhand Uppercut', kind: 'melee', summary: 'Commanding heavy armored melee blow' },
      { name: 'Cosmic Shockwave Slam', kind: 'special', summary: 'Slams golden gauntlet into Dhaka asphalt for radial blast' },
    ],
  },
  {
    id: 'scarlet-witch',
    tier: 8,
    name: 'Scarlet Witch',
    title: 'Multiverse Chaos Sorceress',
    threatClass: 'Multiverse',
    unlockLevel: 15,
    recommendedLevelLabel: 'LV 15–17',
    locomotion: 'hybrid',
    scale: 1.03,
    baseHp: 940,
    lightDmg: 40,
    heavyDmg: 54,
    ultDmg: 64,
    walkSpeed: 7.2,
    airSpeed: 14.0,
    webResist: 0.72,
    coinReward: 880,
    xpReward: 680,
    accentColor: '#e11d48',
    secondaryColor: '#4c0519',
    energyColor: '#ff1f5a',
    moves: [
      { name: 'Curving Chaos Hex Bolts', kind: 'ranged', summary: 'Homing ruby-red chaos orbs that curve mid-flight' },
      { name: 'Telekinetic Surge Pulse', kind: 'melee', summary: 'Close-range scarlet hex blast that lifts & hurls foes' },
      { name: 'Reality-Warp Ring', kind: 'special', summary: 'Expanding crimson chaos ring across the battlefield' },
    ],
  },
  {
    id: 'dr-doom',
    tier: 9,
    name: 'Dr. Doom',
    title: 'Armored Arcane Sovereign',
    threatClass: 'Multiverse',
    unlockLevel: 17,
    recommendedLevelLabel: 'LV 17–19',
    locomotion: 'hybrid',
    scale: 1.12,
    baseHp: 1080,
    lightDmg: 30,
    heavyDmg: 42,
    ultDmg: 55,
    walkSpeed: 6.9,
    airSpeed: 13.5,
    webResist: 0.72,
    coinReward: 1050,
    xpReward: 800,
    accentColor: '#16a34a',
    secondaryColor: '#14532d',
    energyColor: '#22ff66',
    summonsWitchesOnWave2: true,
    moves: [
      { name: 'Emerald Arcane Fireballs', kind: 'ranged', summary: 'Rapid green arcane plasma volleys (40+ DMG)' },
      { name: 'Iron-Gauntlet Ground Strike', kind: 'melee', summary: 'Deliberate armored ground stride & crushing strike (30+ DMG)' },
      { name: 'Latverian Lightning Wave', kind: 'special', summary: 'Telegraphed emerald-lightning shockwave + Witch coven' },
    ],
  },
  {
    id: 'god-emperor-doom',
    tier: 10,
    name: 'God Emperor Doom',
    title: 'White Divine Reality Sovereign',
    threatClass: 'Reality / Divine',
    unlockLevel: 20,
    recommendedLevelLabel: 'LV 20+ FINAL BOSS',
    locomotion: 'hybrid',
    scale: 1.18,
    baseHp: 1450,
    lightDmg: 45,
    heavyDmg: 58,
    ultDmg: 72,
    walkSpeed: 7.5,
    airSpeed: 16.0,
    webResist: 0.65,
    coinReward: 1800,
    xpReward: 1200,
    accentColor: '#f59e0b',
    secondaryColor: '#f8fafc',
    energyColor: '#fde047',
    moves: [
      { name: 'Divine Cosmic Pillars', kind: 'ranged', summary: 'Summons golden lightning pillars & radiant bursts' },
      { name: 'Teleport Divine Slam', kind: 'melee', summary: 'Blinks beside Spider-Man for a heavy golden gauntlet slam' },
      { name: 'Omnidirectional Reality Wave', kind: 'special', summary: 'Massive expanding golden-white reality shockwave' },
    ],
  },
];

const BOSS_BY_ID: Record<BossId, BossDefinition> = BOSS_ROSTER.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<BossId, BossDefinition>,
);

export function isValidBossId(value: unknown): value is BossId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BOSS_BY_ID, value);
}

export function getBossById(id: BossId): BossDefinition {
  return BOSS_BY_ID[id] ?? BOSS_ROSTER[0];
}

export function isBossUnlocked(boss: BossDefinition, playerLevel: number): boolean {
  return Math.max(0, Math.floor(playerLevel)) >= boss.unlockLevel;
}

export function getUnlockedBosses(playerLevel: number): BossDefinition[] {
  return BOSS_ROSTER.filter((b) => isBossUnlocked(b, playerLevel));
}

export function getRecommendedBossForLevel(playerLevel: number): BossDefinition {
  const unlocked = getUnlockedBosses(playerLevel);
  return unlocked.length > 0 ? unlocked[unlocked.length - 1] : BOSS_ROSTER[0];
}

export function computeScaledBossStats(
  bossId: BossId,
  playerLevel: number,
  wave = 1,
): ScaledBossStats {
  const def = getBossById(bossId);
  const safeLv = Math.max(1, Math.min(30, Math.floor(playerLevel) || 1));
  const safeWave = Math.max(1, Math.floor(wave));

  const nativeLv = Math.max(1, def.unlockLevel || 1);
  const lvDelta = Math.max(0, safeLv - nativeLv);
  const hpLevelMult = 1 + lvDelta * 0.065 + (safeWave - 1) * 0.16;
  const dmgLevelMult = 1 + lvDelta * 0.032 + (safeWave - 1) * 0.08;
  const rewardMult = 1 + lvDelta * 0.04 + (safeWave - 1) * 0.2;

  return {
    maxHp: Math.round(def.baseHp * hpLevelMult),
    lightDmg: Math.round(def.lightDmg * dmgLevelMult),
    heavyDmg: Math.round(def.heavyDmg * dmgLevelMult),
    ultDmg: Math.round(def.ultDmg * dmgLevelMult),
    attackCadenceMult: Number((1 + (def.tier - 1) * 0.04 + Math.min(0.25, lvDelta * 0.012)).toFixed(2)),
    coinReward: Math.round(def.coinReward * rewardMult),
    xpReward: Math.round(def.xpReward * rewardMult),
  };
}
