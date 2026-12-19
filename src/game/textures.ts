import * as THREE from 'three';
import type { SkyPreset } from './courses';

export interface DhakaPalette {
  name: string;
  baseHex: string;
  upperHex: string;
  balconyHex: string;
  windowWarmHex: string;
  windowCoolHex: string;
  windowDarkHex: string;
}

export const DHAKA_PALETTES: DhakaPalette[] = [
  // 0: Warm Dhaka Cream & Sand Concrete (classic Begum Rokeya Sarani apartment)
  {
    name: 'Dhaka Cream',
    baseHex: '#d9c5a9',
    upperHex: '#ebe0cc',
    balconyHex: '#947c64',
    windowWarmHex: '#ffd78c',
    windowCoolHex: '#a9c7e8',
    windowDarkHex: '#2f2936',
  },
  // 1: Off-White Concrete & Sun-Washed Plaster
  {
    name: 'Off-White',
    baseHex: '#d9d3cb',
    upperHex: '#edeae4',
    balconyHex: '#8d8882',
    windowWarmHex: '#ffe0a3',
    windowCoolHex: '#b8d0eb',
    windowDarkHex: '#2c2c38',
  },
  // 2: Pastel Yellow / Ochre Dhaka Residential
  {
    name: 'Pastel Yellow',
    baseHex: '#dec68a',
    upperHex: '#f0dfad',
    balconyHex: '#9e8450',
    windowWarmHex: '#ffdf94',
    windowCoolHex: '#b3c9e0',
    windowDarkHex: '#33292c',
  },
  // 3: Sky Blue / Mint Dhaka Apartment Block
  {
    name: 'Sky Blue',
    baseHex: '#9ebccf',
    upperHex: '#c4dbe8',
    balconyHex: '#5e7a8c',
    windowWarmHex: '#ffd88f',
    windowCoolHex: '#cce3f5',
    windowDarkHex: '#232d3b',
  },
  // 4: Terracotta & Red Dhaka Brick
  {
    name: 'Terracotta Brick',
    baseHex: '#b86c58',
    upperHex: '#d48c74',
    balconyHex: '#733e32',
    windowWarmHex: '#ffda96',
    windowCoolHex: '#b8c4e0',
    windowDarkHex: '#301f24',
  },
  // 5: Commercial Glass Curtain-Wall Tower (Begum Rokeya Sarani modern bank/plaza)
  {
    name: 'Commercial Glass',
    baseHex: '#34526b',
    upperHex: '#4f7a96',
    balconyHex: '#243a4d',
    windowWarmHex: '#ffc875',
    windowCoolHex: '#89c4e8',
    windowDarkHex: '#1b2c3d',
  },
];

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates an authentic Dhaka 5-to-18 story residential/commercial facade texture
 * with concrete slabs, recessed balconies with iron grilles, weathering, and warm dusk lit windows.
 */
export function createFacadeTextureSet(
  paletteIndex: number,
  maxAnisotropy: number,
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const isGlass = paletteIndex === 5;
  const p = DHAKA_PALETTES[paletteIndex % DHAKA_PALETTES.length];
  const rand = seeded(307 + paletteIndex * 6131);

  const w = 256;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = w;
  emissiveCanvas.height = h;
  const ectx = emissiveCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;

  // Base plaster / glass gradient (slightly weathered near street, sunlit toward roof)
  const baseGrad = ctx.createLinearGradient(0, h, 0, 0);
  baseGrad.addColorStop(0, isGlass ? '#1f3347' : '#574e4a');
  baseGrad.addColorStop(0.22, p.baseHex);
  baseGrad.addColorStop(1, p.upperHex);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#929292';
  bctx.fillRect(0, 0, w, h);

  // Subtle monsoon plaster weathering streaks
  if (!isGlass) {
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(40, 32, 28, 0.06)' : 'rgba(255, 240, 220, 0.07)';
      ctx.fillRect(rand() * w, rand() * h, 6 + rand() * 22, 12 + rand() * 44);
    }
  }

  const cols = isGlass ? 8 : 6;
  const rows = 16;
  const cellW = w / cols;
  const cellH = h / rows;

  // Floor concrete slab bands
  for (let r = 0; r < rows; r++) {
    const y = r * cellH;
    ctx.fillStyle = isGlass ? 'rgba(22, 34, 48, 0.7)' : 'rgba(60, 50, 44, 0.25)';
    ctx.fillRect(0, y, w, 3);
    bctx.fillStyle = '#dcdcdc';
    bctx.fillRect(0, y, w, 4);
  }

  // Windows & Dhaka Balconies with iron grilles
  for (let r = 0; r < rows; r++) {
    const floorLitBias = 0.24 + (r / rows) * 0.2;
    for (let c = 0; c < cols; c++) {
      const isBalconyCol = !isGlass && (c === 1 || c === 4);
      const padX = isGlass ? 3 : 5;
      const padY = isGlass ? 4 : 5;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      const roll = rand();
      const isWarmLit = roll < floorLitBias;
      const isSunsetReflect = !isWarmLit && roll < floorLitBias + 0.28;

      if (isBalconyCol) {
        // Recessed shadowed Dhaka balcony with verandah railing
        ctx.fillStyle = 'rgba(24, 20, 26, 0.58)';
        ctx.fillRect(wx - 2, wy - 1, ww + 4, wh + 2);
        if (isWarmLit) {
          ctx.fillStyle = p.windowWarmHex;
          ctx.fillRect(wx + 3, wy + 2, ww - 6, wh * 0.58);
          ectx.fillStyle = '#ffb866';
          ectx.fillRect(wx + 3, wy + 2, ww - 6, wh * 0.58);
        }
        // Concrete balcony parapet + vertical steel grille bars
        ctx.fillStyle = p.balconyHex;
        ctx.fillRect(wx - 3, wy + wh * 0.56, ww + 6, wh * 0.44);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(wx - 3, wy + wh * 0.54, ww + 6, 2);
        ctx.fillStyle = 'rgba(30, 32, 38, 0.55)';
        for (let gx = wx; gx < wx + ww; gx += 5) {
          ctx.fillRect(gx, wy, 1.2, wh * 0.56);
        }
        bctx.fillStyle = '#282828';
        bctx.fillRect(wx - 2, wy, ww + 4, wh * 0.55);
        bctx.fillStyle = '#e8e8e8';
        bctx.fillRect(wx - 3, wy + wh * 0.56, ww + 6, wh * 0.44);
      } else {
        if (isWarmLit) {
          const wGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          wGrad.addColorStop(0, p.windowWarmHex);
          wGrad.addColorStop(1, '#ff9f61');
          ctx.fillStyle = wGrad;
          ctx.fillRect(wx, wy, ww, wh);
          ectx.fillStyle = rand() > 0.35 ? '#ffb55c' : '#ffe1a6';
          ectx.fillRect(wx, wy, ww, wh);
        } else if (isSunsetReflect) {
          ctx.fillStyle = isGlass
            ? rand() > 0.45
              ? '#e39676'
              : '#7cb5d9'
            : p.windowCoolHex;
          ctx.fillRect(wx, wy, ww, wh);
          ectx.fillStyle = isGlass ? '#5c3b36' : '#2a222e';
          ectx.fillRect(wx, wy, ww, wh);
        } else {
          ctx.fillStyle = p.windowDarkHex;
          ctx.fillRect(wx, wy, ww, wh);
        }

        // Window frame & sunshade cornice (chajja)
        ctx.fillStyle = 'rgba(25, 22, 30, 0.45)';
        ctx.fillRect(wx, wy + wh * 0.5, ww, 1.5);
        if (!isGlass) {
          ctx.fillStyle = 'rgba(255, 250, 240, 0.35)';
          ctx.fillRect(wx - 2, wy - 2, ww + 4, 2.5);
        }
        bctx.fillStyle = '#363636';
        bctx.fillRect(wx, wy, ww, wh);
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { map, emissiveMap, bumpMap };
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
 * Generates Begum Rokeya Sarani 6-lane Dhaka asphalt road texture with crisp yellow curbs & dashed white lane markings.
 */
export function createBegumRokeyaRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Crisp realistic multi-lane asphalt
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#5a5c63');
  grad.addColorStop(0.06, '#363942');
  grad.addColorStop(0.45, '#2f323b');
  grad.addColorStop(0.5, '#5b5e66'); // median concrete base
  grad.addColorStop(0.55, '#2f323b');
  grad.addColorStop(0.94, '#363942');
  grad.addColorStop(1, '#5a5c63');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle tire-wear track shading
  ctx.fillStyle = 'rgba(20, 22, 28, 0.22)';
  ctx.fillRect(36, 0, 22, h);
  ctx.fillRect(82, 0, 22, h);
  ctx.fillRect(150, 0, 22, h);
  ctx.fillRect(196, 0, 22, h);

  // Signature crisp yellow & black curb lines (matching Dhaka / metrorailgame.vercel.app)
  for (let y = 0; y < h; y += 32) {
    ctx.fillStyle = (y / 32) % 2 === 0 ? '#f4c430' : '#23262e';
    ctx.fillRect(9, y, 6, 32);
    ctx.fillRect(w - 15, y, 6, 32);
    ctx.fillRect(w * 0.5 - 9, y, 5, 32);
    ctx.fillRect(w * 0.5 + 4, y, 5, 32);
  }

  // Crisp solid edge white shoulder lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.fillRect(19, 0, 2.5, h);
  ctx.fillRect(w - 21.5, 0, 2.5, h);

  // Crisp dashed white lane dividers (3 lanes each side)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  for (let y = 10; y < h; y += 64) {
    ctx.fillRect(54, y, 3.5, 32);
    ctx.fillRect(92, y, 3.5, 32);
    ctx.fillRect(160, y, 3.5, 32);
    ctx.fillRect(198, y, 3.5, 32);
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
