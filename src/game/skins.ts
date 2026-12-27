import type { SkinDefinition, SkinId } from './types';

export const DEFAULT_SKIN_ID: SkinId = 'skyline-runner';

export const HERO_SKINS: SkinDefinition[] = [
  {
    id: 'skyline-runner',
    name: 'Skyline Runner',
    tierLabel: 'DEFAULT · LV 0',
    cost: 0,
    tagline: 'Teal aero helmet, wraparound visor & graphite runner suit with slanted teal speed stripes.',
    visorType: 'visor',
    swatches: ['#12a89d', '#262c35', '#5eead4'],
    primaryColor: '#12a89d',
    secondaryColor: '#262c35',
    accentColor: '#5eead4',
    trimColor: '#161a21',
    emissiveColor: '#000000',
    emissiveIntensity: 0,
    armorMetalness: 0.28,
    armorRoughness: 0.34,
    suitRoughness: 0.56,
    suitMetalness: 0.08,
    hasUtilityBelt: false,
    hasHeavyArmorPlates: false,
  },
  {
    id: 'shadow-vector',
    name: 'Shadow Vector',
    tierLabel: 'TIER 1',
    cost: 500,
    tagline: 'Matte charcoal stealth bodysuit, crimson tactical piping, red-lit wraparound visor & utility belt.',
    visorType: 'visor',
    swatches: ['#232730', '#e01e37', '#f8fafc'],
    primaryColor: '#232730',
    secondaryColor: '#161920',
    accentColor: '#e01e37',
    trimColor: '#353c48',
    emissiveColor: '#ff2b44',
    emissiveIntensity: 0.22,
    armorMetalness: 0.36,
    armorRoughness: 0.44,
    suitRoughness: 0.62,
    suitMetalness: 0.14,
    hasUtilityBelt: true,
    hasHeavyArmorPlates: false,
  },
  {
    id: 'aero-striker',
    name: 'Aero Striker',
    tierLabel: 'TIER 2',
    cost: 1000,
    tagline: 'Crimson, cobalt & silver armored exo-suit with glowing cyan energy seams and visor strip.',
    visorType: 'strip',
    swatches: ['#d4262d', '#1d4080', '#e4edf7'],
    primaryColor: '#d4262d',
    secondaryColor: '#1d4080',
    accentColor: '#dce5f0',
    trimColor: '#263244',
    emissiveColor: '#7be8ff',
    emissiveIntensity: 1.55,
    armorMetalness: 0.58,
    armorRoughness: 0.28,
    suitRoughness: 0.44,
    suitMetalness: 0.26,
    hasUtilityBelt: false,
    hasHeavyArmorPlates: true,
  },
  {
    id: 'eclipse-pulse',
    name: 'Eclipse Pulse',
    tierLabel: 'TIER 3',
    cost: 1500,
    tagline: 'Glossy obsidian kinetic armor laced with glowing electric-cyan energy veins & gunmetal gauntlets.',
    visorType: 'visor',
    swatches: ['#151a24', '#22d3ee', '#596578'],
    primaryColor: '#151a24',
    secondaryColor: '#1d2432',
    accentColor: '#596578',
    trimColor: '#0e131c',
    emissiveColor: '#2ee6ff',
    emissiveIntensity: 2.1,
    armorMetalness: 0.74,
    armorRoughness: 0.24,
    suitRoughness: 0.34,
    suitMetalness: 0.42,
    hasUtilityBelt: false,
    hasHeavyArmorPlates: true,
  },
  {
    id: 'solar-apex',
    name: 'Solar Apex Armor',
    tierLabel: 'ULTIMATE',
    cost: 2000,
    tagline: 'Obsidian & brushed-gold nanotech exo-suit with radiant golden-amber wing crest & visor.',
    visorType: 'strip',
    swatches: ['#181b22', '#e2b44b', '#ffe078'],
    primaryColor: '#181b22',
    secondaryColor: '#20242e',
    accentColor: '#e2b44b',
    trimColor: '#c9932c',
    emissiveColor: '#ffcf5c',
    emissiveIntensity: 2.2,
    armorMetalness: 0.9,
    armorRoughness: 0.18,
    suitRoughness: 0.42,
    suitMetalness: 0.32,
    hasUtilityBelt: false,
    hasHeavyArmorPlates: true,
  },
];

export const HERO_SKIN_MAP: Record<SkinId, SkinDefinition> = HERO_SKINS.reduce(
  (acc, skin) => {
    acc[skin.id] = skin;
    return acc;
  },
  {} as Record<SkinId, SkinDefinition>,
);

export function getSkinById(id: SkinId): SkinDefinition {
  return HERO_SKIN_MAP[id] ?? HERO_SKIN_MAP[DEFAULT_SKIN_ID];
}

export function isValidSkinId(value: unknown): value is SkinId {
  return typeof value === 'string' && value in HERO_SKIN_MAP;
}
