import type { GraphicsQuality } from './types';

export interface GraphicsQualityConfig {
  quality: GraphicsQuality;
  label: string;
  maxPixelRatio: number;
  chunkDrawRadius: number;
  textureAnisotropy: number;
  enablePBRMaps: boolean;
  aoMapIntensity: number;
  enableContactAO: boolean;
  environmentIntensity: number;
  enableSkyClouds: boolean;
  enableSoftShadows: boolean;
  shadowMapSize: number;
  shadowFrustumHalfSize: number;
  shadowCameraNear: number;
  shadowCameraFar: number;
  shadowBias: number;
  shadowNormalBias: number;
  shadowRadius: number;
  enablePlanarReflections: boolean;
  enableSubsurfaceGlow: boolean;
  enableVolumetricLight: boolean;
  enableMotionBlur: boolean;
  enableSelectiveBloom: boolean;
  enableFilmicColorGrade: boolean;
  particleScale: number;
}

export const GRAPHICS_QUALITY_STORAGE_KEY = 'spiderverse_dhaka_graphics_quality_v1';
export const DEFAULT_GRAPHICS_QUALITY: GraphicsQuality = 'high';

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsQualityConfig> = {
  high: {
    quality: 'high',
    label: 'High',
    maxPixelRatio: 2.0,
    chunkDrawRadius: 1150,
    textureAnisotropy: 8,
    enablePBRMaps: true,
    aoMapIntensity: 0.8,
    enableContactAO: true,
    environmentIntensity: 1.0,
    enableSkyClouds: true,
    enableSoftShadows: true,
    shadowMapSize: 2048,
    shadowFrustumHalfSize: 130,
    shadowCameraNear: 10,
    shadowCameraFar: 650,
    shadowBias: -0.0005,
    shadowNormalBias: 0.04,
    shadowRadius: 2.5,
    enablePlanarReflections: true,
    enableSubsurfaceGlow: true,
    enableVolumetricLight: true,
    enableMotionBlur: true,
    enableSelectiveBloom: true,
    enableFilmicColorGrade: true,
    particleScale: 1.0,
  },
  medium: {
    quality: 'medium',
    label: 'Medium',
    maxPixelRatio: 1.5,
    chunkDrawRadius: 820,
    textureAnisotropy: 4,
    enablePBRMaps: true,
    aoMapIntensity: 0.55,
    enableContactAO: true,
    environmentIntensity: 0.75,
    enableSkyClouds: true,
    enableSoftShadows: true,
    shadowMapSize: 1024,
    shadowFrustumHalfSize: 95,
    shadowCameraNear: 10,
    shadowCameraFar: 550,
    shadowBias: -0.0006,
    shadowNormalBias: 0.05,
    shadowRadius: 2.0,
    enablePlanarReflections: false,
    enableSubsurfaceGlow: true,
    enableVolumetricLight: false,
    enableMotionBlur: false,
    enableSelectiveBloom: false,
    enableFilmicColorGrade: true,
    particleScale: 0.65,
  },
  low: {
    quality: 'low',
    label: 'Low',
    maxPixelRatio: 1.0,
    chunkDrawRadius: 560,
    textureAnisotropy: 1,
    enablePBRMaps: false,
    aoMapIntensity: 0.0,
    enableContactAO: false,
    environmentIntensity: 0.0,
    enableSkyClouds: false,
    enableSoftShadows: false,
    shadowMapSize: 0,
    shadowFrustumHalfSize: 0,
    shadowCameraNear: 10,
    shadowCameraFar: 300,
    shadowBias: -0.0005,
    shadowNormalBias: 0.04,
    shadowRadius: 1.0,
    enablePlanarReflections: false,
    enableSubsurfaceGlow: false,
    enableVolumetricLight: false,
    enableMotionBlur: false,
    enableSelectiveBloom: false,
    enableFilmicColorGrade: false,
    particleScale: 0.35,
  },
};

export function isValidGraphicsQuality(value: unknown): value is GraphicsQuality {
  return value === 'high' || value === 'medium' || value === 'low';
}

export function getGraphicsConfig(quality: GraphicsQuality): GraphicsQualityConfig {
  return GRAPHICS_PRESETS[quality] ?? GRAPHICS_PRESETS[DEFAULT_GRAPHICS_QUALITY];
}

export function loadGraphicsQuality(storage?: Pick<Storage, 'getItem'> | null): GraphicsQuality {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return DEFAULT_GRAPHICS_QUALITY;
    const raw = store.getItem(GRAPHICS_QUALITY_STORAGE_KEY);
    return isValidGraphicsQuality(raw) ? raw : DEFAULT_GRAPHICS_QUALITY;
  } catch {
    return DEFAULT_GRAPHICS_QUALITY;
  }
}

export function saveGraphicsQuality(
  quality: GraphicsQuality,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(GRAPHICS_QUALITY_STORAGE_KEY, quality);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Computes linear atmospheric horizon fog distances synchronized to the active
 * chunk draw radius so distant Dhaka towers smoothly dissolve into horizon haze
 * BEFORE reaching the chunk cutoff (zero abrupt pop-in).
 */
export function computeHorizonFogRange(chunkDrawRadius: number): {
  near: number;
  far: number;
  cameraFar: number;
} {
  const safeRadius = Math.max(280, chunkDrawRadius);
  const near = Math.round(safeRadius * 0.36);
  const far = Math.round(safeRadius * 0.94);
  const cameraFar = Math.round(safeRadius + 650);
  return { near, far, cameraFar };
}
