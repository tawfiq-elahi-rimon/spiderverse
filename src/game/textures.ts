import * as THREE from 'three';
import type { SkyPreset } from './courses';
import { canvasHeightDataToNormalTexture, tileableFbm2D } from './pbrTextures';
import { FACADE_ARCHETYPE_SPECS, type FacadeArchetypeId } from './skylineLighting';

export interface DhakaPalette {
  name: string;
  archetype: FacadeArchetypeId;
  baseHex: string;
  upperHex: string;
  balconyHex: string;
  windowPrimaryHex: string;
  windowSecondaryHex: string;
  windowReflectHex: string;
}

export const DHAKA_PALETTES: DhakaPalette[] = FACADE_ARCHETYPE_SPECS.map((spec) => ({
  name: spec.label,
  archetype: spec.archetype,
  baseHex: spec.wallBaseHex,
  upperHex: spec.wallUpperHex,
  balconyHex: spec.balconyHex,
  windowPrimaryHex: spec.dayGlassPrimaryHex,
  windowSecondaryHex: spec.dayGlassSecondaryHex,
  windowReflectHex: spec.dayGlassReflectHex,
}));

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function grayHex(v01: number): string {
  const b = Math.max(0, Math.min(255, Math.round(v01 * 255)));
  const h = b.toString(16).padStart(2, '0');
  return `#${h}${h}${h}`;
}

/**
 * Generates an authentic, seamlessly tileable Dhaka building facade texture set
 * with strict Day/Night lighting separation:
 * - Daytime `map` contains ZERO yellow/orange lit windows — only realistic dark architectural glass
 *   (#1c2735, #213340, #2e2c2a, #24364a) with recessed shadows, interior blinds, mullions & balconies.
 * - Nighttime `emissiveMap` encodes 5 distinct metropolitan Dhaka illumination archetypes
 *   (Corporate Cool Office, Mixed Commercial, Tech LED Accent, Residential Cozy Warmth, Dark Silhouette).
 * - Paired `roughnessMap` (glass 0.16-0.28 vs concrete 0.82-0.92) & `metalnessMap` (glass 0.35-0.60 vs concrete 0.05).
 */
export function createFacadeTextureSet(
  paletteIndex: number,
  maxAnisotropy: number,
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
} {
  const slot = ((paletteIndex % FACADE_ARCHETYPE_SPECS.length) + FACADE_ARCHETYPE_SPECS.length) % FACADE_ARCHETYPE_SPECS.length;
  const spec = FACADE_ARCHETYPE_SPECS[slot];
  const isGlass = spec.isGlassCurtainWall;
  const rand = seeded(409 + slot * 7919);
  const safeAniso = Math.max(1, Math.min(4, Math.floor(maxAnisotropy || 1)));

  const w = 256;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d', { willReadFrequently: true })!;

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = w;
  emissiveCanvas.height = h;
  const ectx = emissiveCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d', { willReadFrequently: true })!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d')!;

  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = w;
  metalCanvas.height = h;
  const mctx = metalCanvas.getContext('2d')!;

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = w;
  aoCanvas.height = h;
  const actx = aoCanvas.getContext('2d')!;

  // Seamless vertical base tone (identical top & bottom so tall skyscrapers tile without horizontal seams)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, spec.wallBaseHex);
  baseGrad.addColorStop(0.5, spec.wallUpperHex);
  baseGrad.addColorStop(1, spec.wallBaseHex);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Pure black emissive baseline (zero glow anywhere unless painted by night archetype)
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#969696';
  bctx.fillRect(0, 0, w, h);

  // Base wall roughness: concrete/plaster 0.85-0.90, curtain-wall spandrel frame 0.82
  const [cRoughMin, cRoughMax] = spec.concreteRoughnessRange;
  rctx.fillStyle = grayHex((cRoughMin + cRoughMax) * 0.5);
  rctx.fillRect(0, 0, w, h);

  // Base wall metalness: matte concrete 0.05 (spandrel frame 0.14)
  mctx.fillStyle = grayHex(isGlass ? 0.16 : spec.concreteMetalness);
  mctx.fillRect(0, 0, w, h);

  // Base AO: clean unoccluded white
  actx.fillStyle = '#ffffff';
  actx.fillRect(0, 0, w, h);

  // Subtle multi-octave FBM concrete/plaster grain & monsoon weathering (wrapped seamlessly)
  if (!isGlass) {
    const wallImg = ctx.getImageData(0, 0, w, h);
    const bumpImg = bctx.getImageData(0, 0, w, h);
    const wd = wallImg.data;
    const bd = bumpImg.data;
    const seedBase = 3100 + slot * 419;
    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const grain = tileableFbm2D(u, v, 16, 32, 3, seedBase, 0.55) - 0.5;
        const stain = tileableFbm2D(u, v, 4, 8, 3, seedBase + 131, 0.5) - 0.5;
        const delta = grain * 16 + stain * 14;
        const idx = (y * w + x) * 4;
        wd[idx] = Math.max(0, Math.min(255, Math.round(wd[idx] + delta)));
        wd[idx + 1] = Math.max(0, Math.min(255, Math.round(wd[idx + 1] + delta * 0.98)));
        wd[idx + 2] = Math.max(0, Math.min(255, Math.round(wd[idx + 2] + delta * 0.95)));
        const bVal = Math.max(0, Math.min(255, Math.round(bd[idx] + grain * 32)));
        bd[idx] = bVal;
        bd[idx + 1] = bVal;
        bd[idx + 2] = bVal;
      }
    }
    ctx.putImageData(wallImg, 0, 0);
    bctx.putImageData(bumpImg, 0, 0);

    for (let i = 0; i < 42; i++) {
      const rx = rand() * w;
      const ry = rand() * h;
      const rw = 6 + rand() * 22;
      const rh = 10 + rand() * 34;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(32, 36, 42, 0.045)' : 'rgba(244, 240, 232, 0.04)';
      ctx.fillRect(rx, ry, rw, rh);
      rctx.fillStyle = grayHex(cRoughMin + rand() * (cRoughMax - cRoughMin));
      rctx.fillRect(rx, ry, rw, rh);
    }
  }

  const cols = isGlass ? 8 : 6;
  const rows = 16;
  const cellW = w / cols;
  const cellH = h / rows;
  const [gRoughMin, gRoughMax] = spec.glassRoughnessRange;
  const [gMetalMin, gMetalMax] = spec.glassMetalnessRange;

  // Vertical structural concrete pilasters / curtain-wall mullions + subtle crevice AO
  for (let c = 0; c <= cols; c++) {
    const px = c * cellW;
    ctx.fillStyle = isGlass ? 'rgba(16, 24, 34, 0.72)' : 'rgba(42, 38, 36, 0.16)';
    ctx.fillRect(px - 1.5, 0, 3, h);
    if (!isGlass) {
      ctx.fillStyle = 'rgba(250, 246, 240, 0.11)';
      ctx.fillRect(px + 1.5, 0, 1.5, h);
    }
    bctx.fillStyle = '#c8c8c8';
    bctx.fillRect(px - 1.5, 0, 3, h);
    rctx.fillStyle = grayHex(isGlass ? 0.42 : cRoughMax);
    rctx.fillRect(px - 1.5, 0, 3, h);
    mctx.fillStyle = grayHex(isGlass ? 0.36 : spec.concreteMetalness);
    mctx.fillRect(px - 1.5, 0, 3, h);

    actx.fillStyle = isGlass ? 'rgba(0, 0, 0, 0.16)' : 'rgba(0, 0, 0, 0.14)';
    actx.fillRect(px - 2.5, 0, 1.4, h);
    actx.fillRect(px + 1.5, 0, 1.4, h);
  }

  // Floor concrete slab / aluminum spandrel bands + underside crevice AO
  for (let r = 0; r < rows; r++) {
    const y = r * cellH;
    ctx.fillStyle = isGlass ? 'rgba(18, 28, 40, 0.82)' : 'rgba(244, 238, 230, 0.20)';
    ctx.fillRect(0, y, w, 2.5);
    ctx.fillStyle = isGlass ? 'rgba(11, 18, 28, 0.68)' : 'rgba(34, 30, 28, 0.26)';
    ctx.fillRect(0, y + 2.5, w, 2);
    bctx.fillStyle = '#e2e2e2';
    bctx.fillRect(0, y, w, 3.5);
    rctx.fillStyle = grayHex(isGlass ? 0.56 : cRoughMax);
    rctx.fillRect(0, y, w, 4);
    mctx.fillStyle = grayHex(isGlass ? 0.28 : spec.concreteMetalness);
    mctx.fillRect(0, y, w, 4);

    const slabAo = actx.createLinearGradient(0, y + 2, 0, y + 7.5);
    slabAo.addColorStop(0, isGlass ? 'rgba(0, 0, 0, 0.26)' : 'rgba(0, 0, 0, 0.30)');
    slabAo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    actx.fillStyle = slabAo;
    actx.fillRect(0, y + 2, w, 5.5);
  }

  // Pre-roll per-floor occupancy states so office towers show natural horizontal floor bands
  const floorState: Array<'off' | 'office-cool' | 'office-mixed' | 'partial' | 'lobby'> = [];
  for (let r = 0; r < rows; r++) {
    const fr = rand();
    if (spec.archetype === 'corporate-office') {
      if (r === rows - 1 || fr < 0.36) floorState.push('office-cool');
      else if (fr < 0.52) floorState.push('partial');
      else floorState.push('off');
    } else if (spec.archetype === 'mixed-commercial') {
      if (fr < 0.22) floorState.push('office-mixed');
      else if (fr < 0.72) floorState.push('partial');
      else floorState.push('off');
    } else if (spec.archetype === 'tech-accent') {
      if (r === rows - 1 || fr < 0.24) floorState.push('office-cool');
      else if (fr < 0.56) floorState.push('partial');
      else floorState.push('off');
    } else if (spec.archetype === 'residential-warm') {
      floorState.push(fr < 0.78 ? 'partial' : 'off');
    } else {
      if (r === rows - 1) floorState.push('lobby');
      else if (fr < 0.22) floorState.push('partial');
      else floorState.push('off');
    }
  }

  const pickNightWindowColor = (r: number, c: number): string | null => {
    const state = floorState[r];
    const roll = rand();

    if (spec.archetype === 'corporate-office') {
      if (state === 'off') return null;
      if (state === 'office-cool') {
        if (roll < 0.14) return null;
        if (roll < 0.62) return '#eaf4ff';
        if (roll < 0.88) return '#9ad8ff';
        return '#d7e9fa';
      }
      if (roll < 0.68) return null;
      return roll < 0.86 ? '#eaf4ff' : '#9ad8ff';
    }

    if (spec.archetype === 'mixed-commercial') {
      if (state === 'off') return null;
      const litChance = state === 'office-mixed' ? 0.66 : 0.36;
      if (roll > litChance) return null;
      const tone = rand();
      if (tone < 0.30) return '#ffbe6b';
      if (tone < 0.58) return '#fff3de';
      if (tone < 0.84) return '#c4e8ff';
      return '#6ec6ff';
    }

    if (spec.archetype === 'tech-accent') {
      if (state === 'off') return null;
      const litChance = state === 'office-cool' ? 0.56 : 0.24;
      if (roll > litChance) return null;
      const tone = rand();
      if (slot === 2) {
        if (tone < 0.44) return '#eaf4ff';
        if (tone < 0.72) return '#9ad8ff';
        if (tone < 0.90) return '#fff3de';
        return '#6ec6ff';
      }
      if (tone < 0.38) return '#fff3de';
      if (tone < 0.68) return '#ffe0a3';
      if (tone < 0.88) return '#d8ecff';
      return '#ffbe6b';
    }

    if (spec.archetype === 'residential-warm') {
      if (c === 2) {
        return r % 2 === 0 ? '#7a634b' : '#574636';
      }
      if (state === 'off') return null;
      if (roll > 0.28) return null;
      const tone = rand();
      if (tone < 0.54) return '#ffab4a';
      if (tone < 0.86) return '#f5e8cc';
      return '#7eb8ff';
    }

    if (state === 'lobby') {
      return roll < 0.84 ? (roll < 0.5 ? '#ffe7bd' : '#c8e4ff') : null;
    }
    if (state === 'partial' && roll < 0.24) {
      return rand() < 0.55 ? '#ffbe6b' : '#d6ebff';
    }
    if (r === 0 && c === Math.floor(cols / 2)) {
      return '#ff9e66';
    }
    return null;
  };

  const paintDaytimeGlass = (gx: number, gy: number, gw: number, gh: number, subtleBright: boolean): void => {
    const gGrad = ctx.createLinearGradient(gx, gy, gx, gy + gh);
    if (subtleBright) {
      gGrad.addColorStop(0, spec.dayGlassReflectHex);
      gGrad.addColorStop(0.55, spec.dayGlassSecondaryHex);
      gGrad.addColorStop(1, spec.dayGlassPrimaryHex);
    } else {
      gGrad.addColorStop(0, spec.dayGlassSecondaryHex);
      gGrad.addColorStop(1, spec.dayGlassPrimaryHex);
    }
    ctx.fillStyle = gGrad;
    ctx.fillRect(gx, gy, gw, gh);

    const blindRoll = rand();
    if (blindRoll < 0.42) {
      const blindH = gh * (0.22 + rand() * 0.34);
      ctx.fillStyle = 'rgba(18, 26, 36, 0.38)';
      ctx.fillRect(gx + 1, gy + 1, gw - 2, blindH);
    } else if (blindRoll < 0.68) {
      ctx.fillStyle = 'rgba(116, 152, 184, 0.14)';
      ctx.fillRect(gx + 1, gy + 1, gw * 0.48, gh * 0.36);
    }

    const gRough = gRoughMin + rand() * (gRoughMax - gRoughMin);
    const gMetal = gMetalMin + rand() * (gMetalMax - gMetalMin);
    rctx.fillStyle = grayHex(gRough);
    rctx.fillRect(gx + 1, gy + 1, Math.max(1, gw - 2), Math.max(1, gh - 2));
    mctx.fillStyle = grayHex(gMetal);
    mctx.fillRect(gx + 1, gy + 1, Math.max(1, gw - 2), Math.max(1, gh - 2));
  };

  const paintNightWindow = (gx: number, gy: number, gw: number, gh: number, hexColor: string): void => {
    const eGrad = ectx.createLinearGradient(gx, gy, gx, gy + gh);
    eGrad.addColorStop(0, hexColor);
    eGrad.addColorStop(0.72, hexColor);
    eGrad.addColorStop(1, '#10141c');
    ectx.fillStyle = eGrad;
    ectx.fillRect(gx + 1, gy + 1, Math.max(1, gw - 2), Math.max(1, gh - 2));
    ectx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ectx.fillRect(gx + 1, gy + gh * 0.52, Math.max(1, gw - 2), 1.4);
    ectx.fillRect(gx + gw * 0.5 - 0.5, gy + 1, 1.0, Math.max(1, gh - 2));
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isBalconyCol = !isGlass && spec.archetype === 'residential-warm' && (c === 1 || c === 4);
      const padX = isGlass ? 2.5 : 5;
      const padY = isGlass ? 3.5 : 5;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      const nightHex = pickNightWindowColor(r, c);
      const subtleReflect = rand() < 0.36;

      if (isBalconyCol) {
        ctx.fillStyle = 'rgba(18, 22, 28, 0.72)';
        ctx.fillRect(wx - 2, wy - 1, ww + 4, wh + 2);

        paintDaytimeGlass(wx + 3, wy + 2, ww - 6, wh * 0.56, subtleReflect);
        if (nightHex) {
          paintNightWindow(wx + 3, wy + 2, ww - 6, wh * 0.56, nightHex);
        }

        ctx.fillStyle = spec.balconyHex;
        ctx.fillRect(wx - 3, wy + wh * 0.56, ww + 6, wh * 0.44);
        ctx.fillStyle = 'rgba(245, 240, 232, 0.18)';
        ctx.fillRect(wx - 3, wy + wh * 0.54, ww + 6, 2);
        ctx.fillStyle = 'rgba(22, 26, 32, 0.58)';
        for (let gx = wx; gx < wx + ww; gx += 5) {
          ctx.fillRect(gx, wy, 1.2, wh * 0.56);
        }
        bctx.fillStyle = '#222222';
        bctx.fillRect(wx - 2, wy, ww + 4, wh * 0.55);
        bctx.fillStyle = '#e8e8e8';
        bctx.fillRect(wx - 3, wy + wh * 0.56, ww + 6, wh * 0.44);

        rctx.fillStyle = grayHex(cRoughMax);
        rctx.fillRect(wx - 3, wy + wh * 0.56, ww + 6, wh * 0.44);
        mctx.fillStyle = grayHex(spec.concreteMetalness);
        mctx.fillRect(wx - 3, wy + wh * 0.56, ww + 6, wh * 0.44);

        const balcAo = actx.createLinearGradient(wx, wy - 1, wx, wy + wh * 0.56);
        balcAo.addColorStop(0, 'rgba(0, 0, 0, 0.54)');
        balcAo.addColorStop(0.45, 'rgba(0, 0, 0, 0.28)');
        balcAo.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
        actx.fillStyle = balcAo;
        actx.fillRect(wx - 2, wy - 1, ww + 4, wh * 0.57);
        actx.fillStyle = 'rgba(0, 0, 0, 0.24)';
        actx.fillRect(wx - 3, wy + wh, ww + 6, 2.5);
      } else {
        paintDaytimeGlass(wx, wy, ww, wh, subtleReflect);

        if (nightHex) {
          paintNightWindow(wx, wy, ww, wh, nightHex);
        } else if (isGlass && rand() < 0.22) {
          ectx.fillStyle = '#0e1a29';
          ectx.fillRect(wx + 1, wy + 1, Math.max(1, ww - 2), Math.max(1, wh - 2));
        }

        ctx.fillStyle = 'rgba(10, 14, 20, 0.50)';
        ctx.fillRect(wx, wy, ww, 3);
        ctx.fillRect(wx, wy, 2, wh);

        ctx.fillStyle = 'rgba(18, 22, 28, 0.55)';
        ctx.fillRect(wx, wy + wh * 0.52, ww, 1.5);
        ctx.fillRect(wx + ww * 0.5 - 0.6, wy, 1.2, wh);

        if (!isGlass) {
          ctx.fillStyle = 'rgba(248, 244, 238, 0.28)';
          ctx.fillRect(wx - 2, wy - 2.5, ww + 4, 2.5);
          ctx.fillStyle = 'rgba(28, 26, 24, 0.26)';
          ctx.fillRect(wx - 1, wy + wh, ww + 2, 2);
        }

        bctx.fillStyle = '#303030';
        bctx.fillRect(wx, wy, ww, wh);

        rctx.fillStyle = '#737373';
        rctx.fillRect(wx + 1, wy + wh * 0.52, Math.max(1, ww - 2), 1.4);
        rctx.fillRect(wx + ww * 0.5 - 0.6, wy + 1, 1.2, Math.max(1, wh - 2));
        mctx.fillStyle = '#4d4d4d';
        mctx.fillRect(wx + 1, wy + wh * 0.52, Math.max(1, ww - 2), 1.4);
        mctx.fillRect(wx + ww * 0.5 - 0.6, wy + 1, 1.2, Math.max(1, wh - 2));

        actx.fillStyle = isGlass ? 'rgba(0, 0, 0, 0.30)' : 'rgba(0, 0, 0, 0.44)';
        actx.fillRect(wx - 1, wy - 0.5, ww + 2, 3.2);
        actx.fillStyle = isGlass ? 'rgba(0, 0, 0, 0.22)' : 'rgba(0, 0, 0, 0.32)';
        actx.fillRect(wx - 1, wy, 2.2, wh);
        actx.fillRect(wx + ww - 1.2, wy, 2.2, wh);
        if (!isGlass) {
          actx.fillStyle = 'rgba(0, 0, 0, 0.22)';
          actx.fillRect(wx - 1, wy + wh, ww + 2, 2.2);
        }
      }
    }
  }

  if (spec.archetype === 'tech-accent' && spec.ledAccentHex) {
    const primaryLed = spec.ledAccentHex;
    const secondaryLed = slot === 2 ? '#00d4b8' : '#9ad8ff';
    ectx.fillStyle = primaryLed;
    ectx.fillRect(1, 0, 2.4, h);
    ectx.fillRect(w - 3.4, 0, 2.4, h);
    ectx.fillStyle = secondaryLed;
    ectx.fillRect(0, Math.round(cellH * 0.12), w, 2.4);
    ectx.fillStyle = primaryLed;
    ectx.fillRect(0, Math.round(h * 0.5), w, 2.0);
  }

  const configureTex = (tex: THREE.CanvasTexture, colorSpace: THREE.ColorSpace): THREE.CanvasTexture => {
    tex.colorSpace = colorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = safeAniso;
    return tex;
  };

  const map = configureTex(new THREE.CanvasTexture(colorCanvas), THREE.SRGBColorSpace);
  const emissiveMap = configureTex(new THREE.CanvasTexture(emissiveCanvas), THREE.SRGBColorSpace);
  const bumpMap = configureTex(new THREE.CanvasTexture(bumpCanvas), THREE.NoColorSpace);
  const roughnessMap = configureTex(new THREE.CanvasTexture(roughCanvas), THREE.NoColorSpace);
  const metalnessMap = configureTex(new THREE.CanvasTexture(metalCanvas), THREE.NoColorSpace);
  const aoMap = configureTex(new THREE.CanvasTexture(aoCanvas), THREE.NoColorSpace);

  const heightData = bctx.getImageData(0, 0, w, h).data;
  const normalMap = canvasHeightDataToNormalTexture(
    heightData,
    w,
    h,
    isGlass ? 1.15 : 1.75,
    safeAniso,
  );
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;

  return { map, emissiveMap, normalMap, bumpMap, roughnessMap, metalnessMap, aoMap };
}

const DHAKA_SHOPS = [
  { bg: '#c92a2a', accent: '#ffd43b', en: 'SHEWRAPARA BAKERY', bn: 'শেওড়াপাড়া বেকারি' },
  { bg: '#0c7c59', accent: '#ffffff', en: 'LAZZ PHARMA · 24H', bn: 'লাজ ফার্মা' },
  { bg: '#1c5d99', accent: '#ffe066', en: 'BROTHERS FURNITURE', bn: 'ব্রাদার্স ফার্নিচার' },
  { bg: '#d95d1e', accent: '#fff4d6', en: 'DHAKA ELECTRONICS', bn: 'ঢাকা ইলেকট্রনিক্স' },
  { bg: '#7b2cbf', accent: '#ffea75', en: 'MIRPUR SWEETS & CAFE', bn: 'মিরপুর সুইটস' },
  { bg: '#0b525b', accent: '#72efdd', en: 'ROKEYA SUPER MART', bn: 'রোকেয়া সুপার মার্ট' },
];

/**
 * Generates colorful illuminated Dhaka ground-floor shopfront signboards (Bangla + English).
 */
export function createShopfrontTexture(shopIndex: number, maxAnisotropy: number): THREE.CanvasTexture {
  const shop = DHAKA_SHOPS[shopIndex % DHAKA_SHOPS.length];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  // Colorful illuminated Dhaka signboard background
  ctx.fillStyle = shop.bg;
  ctx.fillRect(0, 0, 512, 86);

  // Border frame
  ctx.strokeStyle = shop.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(5, 5, 502, 76);

  // Bilingual shop text
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 28px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(shop.en, 256, 39);

  ctx.fillStyle = shop.accent;
  ctx.font = '700 24px "Noto Sans Bengali", system-ui, sans-serif';
  ctx.fillText(shop.bn, 256, 70);

  // Warm illuminated storefront window / rolling shutter beneath signboard
  const winGrad = ctx.createLinearGradient(0, 86, 0, 128);
  winGrad.addColorStop(0, '#ffe3a3');
  winGrad.addColorStop(1, '#b57b4c');
  ctx.fillStyle = winGrad;
  ctx.fillRect(0, 86, 512, 42);
  ctx.fillStyle = 'rgba(20, 20, 28, 0.55)';
  for (let x = 0; x < 512; x += 64) {
    ctx.fillRect(x, 86, 5, 42);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates an iconic Dhaka Metro Rail (MRT Line 6) emerald-green & white bilingual station signboard.
 */
export function createMetroStationSignTexture(
  name: string,
  bnName: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  // Authentic Dhaka Metro Rail emerald-green header & red Bangladesh stripe
  ctx.fillStyle = '#0d6e43';
  ctx.fillRect(0, 0, 512, 128);

  ctx.fillStyle = '#d62828';
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 114, 512, 14);

  // Left MRT-6 badge
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(16, 26, 74, 74);
  ctx.fillStyle = '#0d6e43';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MRT', 53, 56);
  ctx.fillStyle = '#d62828';
  ctx.font = '900 26px system-ui, sans-serif';
  ctx.fillText('06', 53, 86);

  // Bilingual Station Name
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(name, 108, 60);

  ctx.fillStyle = '#d9f99d';
  ctx.font = '700 28px "Noto Sans Bengali", system-ui, sans-serif';
  ctx.fillText(`${bnName} · ঢাকা মেট্রো`, 108, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates the crisp white-badge + emerald-green front/rear open station portal sign
 * (`MRT-06 | Shewrapara • শেওড়াপাড়া`) matching Reference 2.
 */
export function createStationPortalSignTexture(
  name: string,
  bnName: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  // White left MRT-06 badge + emerald green station bar
  ctx.fillStyle = '#0e7c47';
  ctx.fillRect(0, 0, 512, 96);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 96);

  // Subtle top/bottom white frame border
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 508, 92);

  // Crisp MRT-06 typography
  ctx.fillStyle = '#0b5d36';
  ctx.font = '900 30px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MRT-06', 64, 49);

  // Crisp English + Bengali station title
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px "Noto Sans Bengali", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${name} • ${bnName}`, 144, 49);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates authentic Dhaka Metro Rail (MRT-6) terracotta-brick concourse exterior texture.
 */
export function createTerracottaBrickTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(60612);

  // Warm terracotta mortar base
  ctx.fillStyle = '#8b4634';
  ctx.fillRect(0, 0, w, h);

  const brickH = 16;
  const brickW = 42;
  const tones = ['#b8583e', '#c76447', '#a94f37', '#cc6e50', '#9f4831'];
  for (let row = 0; row < h / brickH; row++) {
    const offset = (row % 2) * (brickW * 0.5);
    for (let x = -brickW; x < w + brickW; x += brickW) {
      ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
      ctx.fillRect(x + offset + 1.5, row * brickH + 1.5, brickW - 3, brickH - 3);
    }
  }

  // Concrete architectural relief bands
  ctx.fillStyle = 'rgba(220, 214, 206, 0.72)';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillRect(0, h - 10, w, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates Begum Rokeya Sarani 6-lane Dhaka asphalt road texture with procedural
 * mineral aggregate noise, wheel-track weathering, crisp yellow curbs & dashed white lane markings.
 */
export function createBegumRokeyaRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(77819);

  // Rich procedural dark-charcoal Dhaka asphalt with mineral aggregate speckle & wheel-track weathering
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;

      // Shoulder curb band & median concrete base vs dark asphalt carriageways
      const isOuterShoulder = u < 0.045 || u > 0.955;
      const isMedian = Math.abs(u - 0.5) < 0.036;
      const broad = tileableFbm2D(u, v, 6, 6, 4, 4111, 0.55);
      const grit = tileableFbm2D(u, v, 48, 48, 3, 4219, 0.55);
      const speckle = rand();

      let tone: number;
      if (isOuterShoulder || isMedian) {
        tone = 94 + (broad - 0.5) * 18 + (grit - 0.5) * 16 + (speckle - 0.5) * 10;
      } else {
        // Dark asphalt lanes with subtle wheel-track darkening along each lane center
        const laneDist1 = Math.min(Math.abs(u - 0.145), Math.abs(u - 0.275), Math.abs(u - 0.40));
        const laneDist2 = Math.min(Math.abs(u - 0.60), Math.abs(u - 0.725), Math.abs(u - 0.855));
        const laneDist = Math.min(laneDist1, laneDist2);
        const wheelDarken = Math.exp(-Math.pow(laneDist / 0.034, 2)) * 13;
        const mineralSpark = speckle > 0.88 ? (speckle - 0.88) * 90 : (speckle - 0.5) * 9;
        tone = 52 + broad * 16 + (grit - 0.5) * 16 + mineralSpark - wheelDarken;
      }

      const idx = (y * w + x) * 4;
      d[idx] = Math.max(0, Math.min(255, Math.round(tone * 0.98)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(tone * 1.0)));
      d[idx + 2] = Math.max(0, Math.min(255, Math.round(tone * 1.06)));
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Bright continuous yellow roadside & median curb stripes (crisp over textured asphalt)
  ctx.fillStyle = '#facc15';
  ctx.fillRect(16, 0, 14, h);
  ctx.fillRect(w - 30, 0, 14, h);
  ctx.fillRect(w * 0.5 - 20, 0, 11, h);
  ctx.fillRect(w * 0.5 + 9, 0, 11, h);

  // Crisp dashed white lane dividers (3 lanes each side)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  for (let y = 10; y < h; y += 64) {
    ctx.fillRect(104, y, 8, 34);
    ctx.fillRect(180, y, 8, 34);
    ctx.fillRect(324, y, 8, 34);
    ctx.fillRect(400, y, 8, 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 14);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates crisp white zebra crossing stripes for Dhaka intersections & station entrances.
 */
export function createZebraCrossingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  for (let x = 8; x < 248; x += 24) {
    ctx.fillRect(x, 6, 13, 52);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates the Dhaka neighborhood ground grid texture covering the 3 km playable circle.
 */
export function createStreetTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5c6069';
  ctx.fillRect(0, 0, size, size);

  // Dhaka neighborhood inner lane network & courtyard plots
  ctx.fillStyle = '#6c7078';
  ctx.fillRect(14, 14, 102, 102);
  ctx.fillRect(140, 14, 102, 102);
  ctx.fillRect(14, 140, 102, 102);
  ctx.fillRect(140, 140, 102, 102);

  // Lush tropical green courtyard & garden patches
  ctx.fillStyle = 'rgba(66, 128, 72, 0.56)';
  ctx.fillRect(28, 28, 38, 32);
  ctx.fillRect(172, 166, 44, 38);

  // Side street markings
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(68, 68);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates the translucent 3 km Dhaka boundary holographic barrier texture.
 */
export function createBoundaryWallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 256, 0, 0);
  grad.addColorStop(0, 'rgba(255, 85, 65, 0.65)');
  grad.addColorStop(0.28, 'rgba(255, 130, 80, 0.35)');
  grad.addColorStop(0.65, 'rgba(90, 200, 255, 0.14)');
  grad.addColorStop(1, 'rgba(90, 200, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Crisp hex/grid energy lines
  ctx.strokeStyle = 'rgba(255, 195, 120, 0.45)';
  ctx.lineWidth = 2;
  for (let y = 16; y < 240; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let x = 0; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(72, 1);
  return tex;
}

/**
 * Generates Spider-Man's iconic classic crimson-red suit fabric with crisp black web-line grid,
 * plus dedicated chest (black spider emblem) and back (red spider emblem) textures!
 */
export function createSpiderManSuitTextures(): {
  redWebMap: THREE.CanvasTexture;
  torsoFrontBackMap: THREE.CanvasTexture;
  blueFabricMap: THREE.CanvasTexture;
} {
  // 1. Red suit with crisp black web-line pattern (for mask, gloves, shoulders, boots)
  const webCanvas = document.createElement('canvas');
  webCanvas.width = 256;
  webCanvas.height = 256;
  const wctx = webCanvas.getContext('2d')!;

  const rGrad = wctx.createLinearGradient(0, 0, 0, 256);
  rGrad.addColorStop(0, '#e32431');
  rGrad.addColorStop(0.5, '#cc1926');
  rGrad.addColorStop(1, '#a81320');
  wctx.fillStyle = rGrad;
  wctx.fillRect(0, 0, 256, 256);

  // Crisp black web lines (vertical ribs + curved scalloped cross-webs)
  wctx.strokeStyle = '#12131a';
  wctx.lineWidth = 2.6;
  const colStep = 32;
  const rowStep = 28;
  for (let x = 0; x <= 256; x += colStep) {
    wctx.beginPath();
    wctx.moveTo(x, 0);
    wctx.lineTo(x, 256);
    wctx.stroke();
  }
  for (let y = 0; y <= 256; y += rowStep) {
    for (let x = 0; x < 256; x += colStep) {
      wctx.beginPath();
      wctx.moveTo(x, y);
      wctx.quadraticCurveTo(x + colStep * 0.5, y + 7, x + colStep, y);
      wctx.stroke();
    }
  }

  const redWebMap = new THREE.CanvasTexture(webCanvas);
  redWebMap.colorSpace = THREE.SRGBColorSpace;
  redWebMap.wrapS = THREE.RepeatWrapping;
  redWebMap.wrapT = THREE.RepeatWrapping;

  // 2. Torso wrap texture: Left half = Back (classic big RED spider emblem on dark-blue/red panel),
  //    Center = Front Chest (crisp BLACK spider emblem on webbed crimson red), Sides = Deep Spider-Blue
  const torsoCanvas = document.createElement('canvas');
  torsoCanvas.width = 512;
  torsoCanvas.height = 512;
  const tctx = torsoCanvas.getContext('2d')!;

  // Deep classic Spider-Man blue base around the torso sides
  tctx.fillStyle = '#143b8c';
  tctx.fillRect(0, 0, 512, 512);

  // Helper to paint webbed red chest/back panels
  const paintWebbedRedPanel = (px: number, py: number, pw: number, ph: number) => {
    tctx.save();
    tctx.beginPath();
    tctx.rect(px, py, pw, ph);
    tctx.clip();
    const g = tctx.createLinearGradient(px, py, px, py + ph);
    g.addColorStop(0, '#e32431');
    g.addColorStop(1, '#ba1622');
    tctx.fillStyle = g;
    tctx.fillRect(px, py, pw, ph);

    tctx.strokeStyle = '#12131a';
    tctx.lineWidth = 2.4;
    for (let x = px; x <= px + pw; x += 24) {
      tctx.beginPath();
      tctx.moveTo(x, py);
      tctx.lineTo(x, py + ph);
      tctx.stroke();
    }
    for (let y = py; y <= py + ph; y += 26) {
      for (let x = px; x < px + pw; x += 24) {
        tctx.beginPath();
        tctx.moveTo(x, y);
        tctx.quadraticCurveTo(x + 12, y + 6, x + 24, y);
        tctx.stroke();
      }
    }
    tctx.restore();
    // Crisp black panel seam
    tctx.strokeStyle = '#11131a';
    tctx.lineWidth = 4;
    tctx.strokeRect(px, py, pw, ph);
  };

  // Front chest V-tapered webbed red panel (UV center around x=128)
  paintWebbedRedPanel(54, 16, 148, 390);
  // Red webbed belt wrap at waist
  paintWebbedRedPanel(0, 390, 512, 64);
  // Upper shoulders red webbed strip
  paintWebbedRedPanel(0, 0, 512, 92);

  // Back blue panel (around x=384) so the bright iconic RED spider emblem on the back POPs crisply!
  tctx.fillStyle = '#143b8c';
  tctx.fillRect(302, 96, 164, 290);
  tctx.strokeStyle = '#11131a';
  tctx.lineWidth = 4;
  tctx.strokeRect(302, 96, 164, 290);

  // Helper to draw a crisp Spider-Man emblem
  const drawSpiderEmblem = (cx: number, cy: number, color: string, scale: number, outline?: string) => {
    tctx.save();
    tctx.translate(cx, cy);
    tctx.scale(scale, scale);

    if (outline) {
      tctx.strokeStyle = outline;
      tctx.lineWidth = 10;
    }
    tctx.fillStyle = color;

    // Head + Abdomen
    tctx.beginPath();
    tctx.ellipse(0, -18, 10, 12, 0, 0, Math.PI * 2);
    tctx.ellipse(0, 14, 16, 24, 0, 0, Math.PI * 2);
    if (outline) tctx.stroke();
    tctx.fill();

    // 8 angular comic spider legs
    tctx.strokeStyle = color;
    tctx.lineCap = 'round';
    tctx.lineJoin = 'round';
    tctx.lineWidth = 6.5;
    const legs: Array<[number, number, number, number, number, number]> = [
      [-6, -12, -28, -32, -34, -56],
      [-8, -6, -38, -18, -46, -42],
      [-8, 4, -40, 14, -44, 44],
      [-6, 12, -30, 34, -26, 60],
    ];
    for (const side of [-1, 1]) {
      for (const [x0, y0, x1, y1, x2, y2] of legs) {
        tctx.beginPath();
        tctx.moveTo(x0 * side, y0);
        tctx.lineTo(x1 * side, y1);
        tctx.lineTo(x2 * side, y2);
        tctx.stroke();
      }
    }
    tctx.restore();
  };

  // BLACK spider emblem on the CHEST (x=128, y=195)
  drawSpiderEmblem(128, 195, '#0f1017', 0.95);
  // RED spider emblem on the BACK (x=384, y=220) — classic bright crimson Spider-Man back emblem!
  drawSpiderEmblem(384, 222, '#e62432', 1.18, '#0f1017');

  const torsoFrontBackMap = new THREE.CanvasTexture(torsoCanvas);
  torsoFrontBackMap.colorSpace = THREE.SRGBColorSpace;

  // 3. Textured heroic Spider-Blue athletic fabric with subtle micro-weave
  const blueCanvas = document.createElement('canvas');
  blueCanvas.width = 128;
  blueCanvas.height = 128;
  const bctx = blueCanvas.getContext('2d')!;
  bctx.fillStyle = '#143b8c';
  bctx.fillRect(0, 0, 128, 128);
  bctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  bctx.lineWidth = 1;
  for (let i = 0; i < 128; i += 8) {
    bctx.beginPath();
    bctx.moveTo(0, i);
    bctx.lineTo(128, i);
    bctx.stroke();
    bctx.beginPath();
    bctx.moveTo(i, 0);
    bctx.lineTo(i, 128);
    bctx.stroke();
  }
  const blueFabricMap = new THREE.CanvasTexture(blueCanvas);
  blueFabricMap.colorSpace = THREE.SRGBColorSpace;
  blueFabricMap.wrapS = THREE.RepeatWrapping;
  blueFabricMap.wrapT = THREE.RepeatWrapping;
  blueFabricMap.repeat.set(3, 3);

  return { redWebMap, torsoFrontBackMap, blueFabricMap };
}

/**
 * Generates clean Day / Sunset / Night Dhaka sky domes (crisp bright blue daylight matching metrorailgame.vercel.app).
 */
export function createPaintedSkyTexture(preset: SkyPreset): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(preset.id.charCodeAt(0) * 997 + 41);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, preset.zenith);
  grad.addColorStop(0.24, preset.zenith);
  grad.addColorStop(0.39, preset.midSky);
  grad.addColorStop(0.485, preset.horizon);
  grad.addColorStop(0.52, preset.id === 'day' ? '#d4e8f5' : preset.sunHalo);
  grad.addColorStop(0.58, preset.id === 'day' ? '#95b2c4' : preset.midSky);
  grad.addColorStop(1.0, preset.id === 'day' ? '#586e7d' : '#12172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (preset.id === 'night') {
    // Crisp starfield in upper sky dome
    ctx.fillStyle = 'rgba(235, 245, 255, 0.85)';
    for (let i = 0; i < 240; i++) {
      const sx = rand() * w;
      const sy = rand() * h * 0.42;
      const sr = 0.7 + rand() * 1.3;
      ctx.fillRect(sx, sy, sr, sr);
    }
  } else {
    const cloudBands =
      preset.id === 'day'
        ? [
            { yBase: 0.22, amp: 26, color: 'rgba(255, 255, 255, 0.42)', count: 20 },
            { yBase: 0.34, amp: 20, color: 'rgba(255, 255, 255, 0.56)', count: 24 },
            { yBase: 0.43, amp: 14, color: 'rgba(244, 250, 255, 0.48)', count: 22 },
          ]
        : [
            { yBase: 0.18, amp: 24, color: 'rgba(130, 56, 128, 0.38)', count: 20 },
            { yBase: 0.30, amp: 20, color: 'rgba(214, 92, 112, 0.42)', count: 24 },
            { yBase: 0.40, amp: 14, color: 'rgba(255, 152, 112, 0.48)', count: 26 },
          ];

    for (const band of cloudBands) {
      ctx.fillStyle = band.color;
      for (let i = 0; i < band.count; i++) {
        const cx = rand() * w;
        const cy = band.yBase * h + (rand() - 0.5) * band.amp;
        const rx = 38 + rand() * 110;
        const ry = 8 + rand() * 18;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((rand() - 0.5) * 0.12);
        ctx.beginPath();
        ctx.moveTo(-rx, 0);
        ctx.quadraticCurveTo(-rx * 0.4, -ry * 1.4, rx * 0.1, -ry * 0.5);
        ctx.quadraticCurveTo(rx * 0.55, -ry * 1.3, rx, 0);
        ctx.quadraticCurveTo(rx * 0.35, ry * 0.9, -rx * 0.3, ry * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  const sunU = (((preset.sunAzimuth / (Math.PI * 2)) + 0.5) % 1 + 1) % 1;
  const sunX = sunU * w;
  const sunY = (0.5 - preset.sunElevation * 0.48) * h;

  const halo = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, preset.id === 'night' ? 75 : 130);
  halo.addColorStop(0, preset.sunCore);
  halo.addColorStop(0.18, preset.sunHalo);
  halo.addColorStop(
    0.5,
    preset.id === 'day'
      ? 'rgba(255, 246, 214, 0.25)'
      : preset.id === 'night'
        ? 'rgba(130, 175, 255, 0.16)'
        : 'rgba(255, 152, 110, 0.36)',
  );
  halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(sunX, sunY, preset.id === 'night' ? 75 : 130, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = preset.sunCore;
  ctx.beginPath();
  ctx.arc(sunX, sunY, preset.id === 'night' ? 11 : 15, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural soft radial contact shadow texture for grounding Spider-Man on rooftops & roads.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(18, 12, 34, 0.78)');
  grad.addColorStop(0.55, 'rgba(18, 12, 34, 0.32)');
  grad.addColorStop(1, 'rgba(18, 12, 34, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates crisp amber-on-black Dhaka Metro Rail (MRT-6) front LED destination display texture.
 */
export function createMetroDestinationLedTexture(
  bnLabel: string,
  enLabel: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090d12';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);

  ctx.fillStyle = '#ffcc33';
  ctx.font = '800 22px "Noto Sans Bengali", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(bnLabel, 128, 30);

  ctx.fillStyle = '#86efac';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText(enLabel, 128, 52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

const DHAKA_BILLBOARDS = [
  {
    bg: '#e06434',
    border: '#facc15',
    title: 'ANWAR CEMENT',
    subtitle: 'আনোয়ার সিমেন্ট · মজবুত বাংলাদেশ',
    titleColor: '#ffffff',
    subColor: '#fef08a',
  },
  {
    bg: '#16489a',
    border: '#e11d36',
    title: "Domino's Pizza",
    subtitle: 'ডমিনোজ পিৎজা · শেওড়াপাড়া',
    titleColor: '#ffffff',
    subColor: '#fde047',
  },
  {
    bg: '#d91c5c',
    border: '#ffffff',
    title: 'bKash · বিকাশ',
    subtitle: 'সহজ ও নিরাপদ ডিজিটাল পেমেন্ট',
    titleColor: '#ffffff',
    subColor: '#ffe4ec',
  },
  {
    bg: '#ea580c',
    border: '#fde047',
    title: 'বসুন্ধরা · BASHUNDHARA',
    subtitle: 'দেশ ও মানুষের কল্যাণে · ঢাকা',
    titleColor: '#ffffff',
    subColor: '#fef3c7',
  },
  {
    bg: '#0369a1',
    border: '#e0f2fe',
    title: 'DHAKA FURNITURE',
    subtitle: 'বেগম রোকেয়া সরণি · শেওড়াপাড়া',
    titleColor: '#ffffff',
    subColor: '#bae6fd',
  },
];

/**
 * Generates crisp Bengali/English Dhaka roadside & rooftop billboards along Begum Rokeya Sarani.
 */
export function createDhakaBillboardTexture(
  index: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const b = DHAKA_BILLBOARDS[index % DHAKA_BILLBOARDS.length];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = b.bg;
  ctx.fillRect(0, 0, 512, 192);

  ctx.strokeStyle = b.border;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 176);

  ctx.fillStyle = b.titleColor;
  ctx.font = '900 44px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(b.title, 256, 86);

  ctx.fillStyle = b.subColor;
  ctx.font = '700 28px "Noto Sans Bengali", system-ui, sans-serif';
  ctx.fillText(b.subtitle, 256, 142);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

