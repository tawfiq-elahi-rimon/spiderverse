import type { BuildingBox, GraphicsQuality, SkyPresetId } from './types';
import type { SkyEnvironmentMode } from './skyEnvironment';

export type FacadeArchetypeId =
  | 'corporate-office'
  | 'mixed-commercial'
  | 'tech-accent'
  | 'residential-warm'
  | 'dark-silhouette';

export interface FacadeArchetypeSpec {
  slotIndex: number;
  archetype: FacadeArchetypeId;
  label: string;
  isGlassCurtainWall: boolean;
  /** Daytime wall / spandrel concrete base color (strictly zero lit window glow). */
  wallBaseHex: string;
  wallUpperHex: string;
  balconyHex: string;
  /** Daytime architectural glass palette (deep charcoal-navy, dark slate-teal, bronze-gray, blue-gray). */
  dayGlassPrimaryHex: string;
  dayGlassSecondaryHex: string;
  dayGlassReflectHex: string;
  /** Nighttime emissive intensity multipliers (Day is strictly 0.0). */
  nightEmissiveIntensity: number;
  sunsetEmissiveIntensity: number;
  /** PBR roughness / metalness targets for glass panes vs matte concrete walls. */
  glassRoughnessRange: readonly [number, number];
  concreteRoughnessRange: readonly [number, number];
  glassMetalnessRange: readonly [number, number];
  concreteMetalness: number;
  /** Optional architectural LED trim hex for tech-accent towers (Night/Dusk emissiveMap only). */
  ledAccentHex: string | null;
  /** Target fraction of windows illuminated at night (e.g. 0.12 dark-silhouette .. 0.42 mixed). */
  targetNightLitRatio: number;
}

/**
 * 6 shared procedural Dhaka building material slots spanning all 5 realistic night skyline archetypes.
 * Reused across every chunked InstancedMesh (zero per-building textures or extra draw calls).
 */
export const FACADE_ARCHETYPE_SPECS: readonly FacadeArchetypeSpec[] = [
  // Slot 0 — Archetype 1: Corporate Glass Office Tower (Cool White & Ice Blue horizontal office bands)
  {
    slotIndex: 0,
    archetype: 'corporate-office',
    label: 'Corporate Glass Office Tower',
    isGlassCurtainWall: true,
    wallBaseHex: '#334659',
    wallUpperHex: '#3f566b',
    balconyHex: '#233240',
    dayGlassPrimaryHex: '#1c2735',
    dayGlassSecondaryHex: '#24364a',
    dayGlassReflectHex: '#2d465e',
    nightEmissiveIntensity: 1.48,
    sunsetEmissiveIntensity: 0.48,
    glassRoughnessRange: [0.16, 0.22],
    concreteRoughnessRange: [0.82, 0.88],
    glassMetalnessRange: [0.46, 0.58],
    concreteMetalness: 0.05,
    ledAccentHex: null,
    targetNightLitRatio: 0.38,
  },
  // Slot 1 — Archetype 2: Mixed Commercial Dhaka High-Rise (Warm + Neutral + Cool + Cyan balance)
  {
    slotIndex: 1,
    archetype: 'mixed-commercial',
    label: 'Mixed Commercial High-Rise',
    isGlassCurtainWall: false,
    wallBaseHex: '#cfc3b2',
    wallUpperHex: '#dad0c1',
    balconyHex: '#8d8170',
    dayGlassPrimaryHex: '#213340',
    dayGlassSecondaryHex: '#24364a',
    dayGlassReflectHex: '#364d60',
    nightEmissiveIntensity: 1.38,
    sunsetEmissiveIntensity: 0.50,
    glassRoughnessRange: [0.18, 0.25],
    concreteRoughnessRange: [0.83, 0.91],
    glassMetalnessRange: [0.38, 0.50],
    concreteMetalness: 0.05,
    ledAccentHex: null,
    targetNightLitRatio: 0.40,
  },
  // Slot 2 — Archetype 3A: Modern Tech / Luxury Accent Tower (Electric Blue & Cyan-Teal LED strips)
  {
    slotIndex: 2,
    archetype: 'tech-accent',
    label: 'Modern Tech Tower (Blue/Teal LED)',
    isGlassCurtainWall: true,
    wallBaseHex: '#283645',
    wallUpperHex: '#324456',
    balconyHex: '#1b2632',
    dayGlassPrimaryHex: '#1c2735',
    dayGlassSecondaryHex: '#213340',
    dayGlassReflectHex: '#2b4459',
    nightEmissiveIntensity: 1.62,
    sunsetEmissiveIntensity: 0.54,
    glassRoughnessRange: [0.16, 0.22],
    concreteRoughnessRange: [0.82, 0.88],
    glassMetalnessRange: [0.48, 0.60],
    concreteMetalness: 0.05,
    ledAccentHex: '#2d9cff',
    targetNightLitRatio: 0.28,
  },
  // Slot 3 — Archetype 4: Residential Apartment Tower (Sparse Cozy Warmth + Stairwell Core)
  {
    slotIndex: 3,
    archetype: 'residential-warm',
    label: 'Dhaka Residential Apartment Tower',
    isGlassCurtainWall: false,
    wallBaseHex: '#b88c79',
    wallUpperHex: '#c69d8b',
    balconyHex: '#7c5b4d',
    dayGlassPrimaryHex: '#2e2c2a',
    dayGlassSecondaryHex: '#1c2735',
    dayGlassReflectHex: '#3c454f',
    nightEmissiveIntensity: 1.28,
    sunsetEmissiveIntensity: 0.44,
    glassRoughnessRange: [0.20, 0.28],
    concreteRoughnessRange: [0.84, 0.92],
    glassMetalnessRange: [0.35, 0.44],
    concreteMetalness: 0.05,
    ledAccentHex: null,
    targetNightLitRatio: 0.25,
  },
  // Slot 4 — Archetype 5: Dark Silhouette / Low-Occupancy Tower (~86-90% dark + lobby band)
  {
    slotIndex: 4,
    archetype: 'dark-silhouette',
    label: 'Dark Silhouette / Low-Occupancy Tower',
    isGlassCurtainWall: false,
    wallBaseHex: '#8796a3',
    wallUpperHex: '#96a5b2',
    balconyHex: '#5a6875',
    dayGlassPrimaryHex: '#1c2735',
    dayGlassSecondaryHex: '#2e2c2a',
    dayGlassReflectHex: '#2c3d4d',
    nightEmissiveIntensity: 1.18,
    sunsetEmissiveIntensity: 0.36,
    glassRoughnessRange: [0.20, 0.27],
    concreteRoughnessRange: [0.84, 0.92],
    glassMetalnessRange: [0.36, 0.48],
    concreteMetalness: 0.05,
    ledAccentHex: null,
    targetNightLitRatio: 0.13,
  },
  // Slot 5 — Archetype 3B: Luxury Commercial Glass & Champagne Gold Accent Tower
  {
    slotIndex: 5,
    archetype: 'tech-accent',
    label: 'Luxury Commercial Tower (Champagne Gold LED)',
    isGlassCurtainWall: true,
    wallBaseHex: '#363d47',
    wallUpperHex: '#444c57',
    balconyHex: '#242930',
    dayGlassPrimaryHex: '#24364a',
    dayGlassSecondaryHex: '#2e2c2a',
    dayGlassReflectHex: '#375066',
    nightEmissiveIntensity: 1.56,
    sunsetEmissiveIntensity: 0.52,
    glassRoughnessRange: [0.16, 0.22],
    concreteRoughnessRange: [0.82, 0.88],
    glassMetalnessRange: [0.46, 0.58],
    concreteMetalness: 0.05,
    ledAccentHex: '#ffd166',
    targetNightLitRatio: 0.32,
  },
] as const;

/**
 * Colorful rooftop crown accent palette (batched via per-instance setColorAt on 1 InstancedMesh).
 * Strictly hidden during Daytime (0 draw calls in Day).
 */
export const ROOFTOP_CROWN_PALETTE: readonly string[] = [
  '#ffca5c', // Warm architectural gold
  '#2b8cff', // Electric metro blue
  '#eef6ff', // Crisp architectural white
  '#2ce0d0', // Cool cyan-teal
  '#ff4560', // Subtle ruby accent
] as const;

export const AVIATION_BEACON_HEX = '#ff2233';

/** Throttle aviation warning beacon blink updates to ~15 Hz (zero waste at 60-144 FPS). */
export const BEACON_UPDATE_INTERVAL_S = 1 / 15;

/**
 * Computes deterministic facade material slot (0..5) across all 5 night skyline archetypes
 * so neighboring Dhaka skyscrapers exhibit varied architectural illumination instead of
 * repeating identical window grids.
 */
export function selectFacadeSlotForBuilding(
  building: Pick<BuildingBox, 'x' | 'z' | 'height' | 'style' | 'paletteIndex' | 'neighborhood'>,
  index: number,
): number {
  const hash = Math.abs(
    Math.imul(Math.round(building.x) | 0, 73856093) ^
      Math.imul(Math.round(building.z) | 0, 19349663) ^
      Math.imul((index + 1) | 0, 83492791),
  );
  const roll = hash % 100;

  if (building.style === 'glassTower') {
    if (roll < 36) return 0; // corporate-office (cool white & ice blue)
    if (roll < 68) return 2; // tech-accent (electric blue / cyan-teal)
    if (roll < 90) return 5; // tech-accent (champagne gold luxury)
    return 4; // dark-silhouette modern tower
  }

  if (building.style === 'residential') {
    if (roll < 52) return 3; // residential-warm (sparse cozy amber + stairwell)
    if (roll < 78) return 1; // mixed-commercial / apartment blend
    return 4; // dark-silhouette low-occupancy residential
  }

  // Commercial & high-rise Dhaka mix (balanced across all 5 archetypes)
  if (building.height >= 155) {
    if (roll < 28) return 0; // corporate-office
    if (roll < 52) return 2; // tech-accent blue/teal
    if (roll < 74) return 5; // tech-accent champagne gold
    if (roll < 90) return 1; // mixed-commercial
    return 4; // dark-silhouette
  }

  if (roll < 20) return 0; // corporate-office
  if (roll < 48) return 1; // mixed-commercial
  if (roll < 62) return 2; // tech-accent blue/teal
  if (roll < 80) return 3; // residential-warm
  if (roll < 92) return 4; // dark-silhouette
  return 5; // tech-accent gold
}

/**
 * Returns the exact emissiveIntensity for a building facade slot in Day, Sunset, Night, or Battleworld.
 * Guarantees strictly 0.0 during Daytime so zero warm/lit window pixels ever appear in daylight.
 */
export function computeFacadeEmissiveIntensity(
  slotIndex: number,
  mode: SkyPresetId | 'battleworld',
): number {
  const spec = FACADE_ARCHETYPE_SPECS[slotIndex % FACADE_ARCHETYPE_SPECS.length];
  if (mode === 'day' || mode === 'battleworld') {
    return 0.0;
  }
  if (mode === 'sunset') {
    return spec.sunsetEmissiveIntensity;
  }
  return spec.nightEmissiveIntensity;
}

/**
 * Determines whether a skyscraper qualifies for a night-only rooftop crown accent band
 * (tallest ~15-20% towers + landmark skyscrapers around Shewrapara, Agargaon & Tejgaon).
 */
export function shouldHaveRooftopCrown(
  building: Pick<BuildingBox, 'id' | 'height' | 'style' | 'neighborhood'>,
  index: number,
): boolean {
  if (building.id === 'shewrapara-spawn-plaza') return false;
  if (building.height >= 202) return true;
  if (building.style === 'glassTower' && building.height >= 165) {
    return index % 2 === 0;
  }
  if (
    building.height >= 172 &&
    (building.neighborhood === 'shewrapara' ||
      building.neighborhood === 'agargaon' ||
      building.neighborhood === 'tejgaon')
  ) {
    return index % 3 === 0;
  }
  return building.height >= 182 && index % 4 === 0;
}

/**
 * Determines whether rooftop crown trim & aviation warning beacons should render.
 * Strictly FALSE in Daytime (0 draw calls), TRUE at Night & Sunset/Dusk.
 */
export function isNightSkylineAccentVisible(mode: SkyEnvironmentMode): boolean {
  return mode === 'night' || mode === 'sunset';
}

/**
 * Computes smooth staggered aviation warning beacon blink pulse in [0.12, 1.0].
 * Uses a sharp-peak aviation strobe curve with staggered per-spire phases.
 */
export function computeAviationBeaconPulse(simTime: number, phaseOffset: number): number {
  const wave = 0.5 + 0.5 * Math.sin(simTime * 2.4 + phaseOffset);
  const shaped = Math.pow(wave, 2.2);
  return 0.12 + shaped * 0.88;
}

export interface AtmosphericFogRange {
  near: number;
  far: number;
  cameraFar: number;
}

/**
 * Mood- and quality-aware linear atmospheric fog distances.
 * Pushes fog far enough back so mid-distance Dhaka towers keep rich architectural contrast,
 * while distant towers fade smoothly without chalk-white clipping or chunk pop-in.
 */
export function computeAtmosphericFogRange(
  quality: GraphicsQuality,
  mode: SkyEnvironmentMode,
): AtmosphericFogRange {
  if (mode === 'night') {
    if (quality === 'high') return { near: 350, far: 1600, cameraFar: 2300 };
    if (quality === 'medium') return { near: 320, far: 1200, cameraFar: 1900 };
    return { near: 280, far: 900, cameraFar: 1550 };
  }
  if (mode === 'sunset' || mode === 'battleworld') {
    if (quality === 'high') return { near: 320, far: 1450, cameraFar: 2150 };
    if (quality === 'medium') return { near: 300, far: 1100, cameraFar: 1800 };
    return { near: 260, far: 850, cameraFar: 1500 };
  }
  // Grounded Dhaka Daytime atmospheric perspective
  if (quality === 'high') return { near: 320, far: 1500, cameraFar: 2200 };
  if (quality === 'medium') return { near: 300, far: 1150, cameraFar: 1850 };
  return { near: 260, far: 850, cameraFar: 1500 };
}

/**
 * Capped anisotropy for shared building facade atlases (High: 4, Medium: 2, Low: 1)
 * to preserve crisp architectural mullions at oblique angles while keeping GPU bandwidth lean.
 */
export function getFacadeAnisotropy(quality: GraphicsQuality, maxHardwareAniso: number): number {
  const safeMax = Math.max(1, Math.floor(maxHardwareAniso || 1));
  if (quality === 'low') return 1;
  if (quality === 'medium') return Math.min(2, safeMax);
  return Math.min(4, safeMax);
}

/**
 * Grounded distant skyline silhouette ring base tint per sky mood.
 * Keeps distant towers darker architectural slate/charcoal-blue in daytime (never chalk-white!).
 */
export function getDistantSilhouetteColorHex(mode: SkyPresetId): string {
  if (mode === 'night') return '#111a2e';
  if (mode === 'sunset') return '#5c4654';
  return '#4b5b6e';
}
