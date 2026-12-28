import * as THREE from 'three';
import type { GraphicsQuality } from './types';

// ── Deterministic Tileable 2D Value Noise & Multi-Octave FBM ────────────────

function hash2D(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/**
 * Seamlessly periodic 2D value noise on [0, 1) x [0, 1) with integer lattice periods.
 */
export function tileableValueNoise2D(
  u: number,
  v: number,
  periodX: number,
  periodY: number,
  seed: number
): number {
  const px = Math.max(1, Math.floor(periodX));
  const py = Math.max(1, Math.floor(periodY));
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);

  const ix0 = ((x0 % px) + px) % px;
  const ix1 = (ix0 + 1) % px;
  const iy0 = ((y0 % py) + py) % py;
  const iy1 = (iy0 + 1) % py;

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = lerp(n00, n10, fx);
  const nx1 = lerp(n01, n11, fx);
  return lerp(nx0, nx1, fy);
}

/**
 * Seamlessly periodic multi-octave Fractal Brownian Motion (FBM) on [0, 1) x [0, 1).
 * Each octave doubles the integer lattice period so tiling remains 100% seamless.
 */
export function tileableFbm2D(
  u: number,
  v: number,
  basePeriodX: number,
  basePeriodY: number,
  octaves: number,
  seed: number,
  persistence = 0.5
): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let px = Math.max(1, Math.floor(basePeriodX));
  let py = Math.max(1, Math.floor(basePeriodY));

  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise2D(u, v, px, py, seed + o * 97) * amp;
    norm += amp;
    amp *= persistence;
    px *= 2;
    py *= 2;
  }

  return norm > 0 ? sum / norm : 0;
}

// ── Heightfield -> Tangent-Space Normal Map (Sobel Gradient) ────────────────

/**
 * Converts a periodic scalar heightfield (row 0 = bottom / v=0, row H-1 = top / v=1)
 * into a tangent-space normal map RGBA Uint8Array using a seamless 3x3 Sobel filter.
 */
export function heightFieldToNormalRgba(
  heights: Float32Array,
  width: number,
  height: number,
  strength: number,
  topDownRows = false
): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  const ySign = topDownRows ? -1 : 1;

  for (let y = 0; y < height; y++) {
    const ym = (y - 1 + height) % height;
    const yp = (y + 1) % height;
    const rowM = ym * width;
    const rowC = y * width;
    const rowP = yp * width;

    for (let x = 0; x < width; x++) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;

      const tl = heights[rowM + xm];
      const t = heights[rowM + x];
      const tr = heights[rowM + xp];
      const l = heights[rowC + xm];
      const r = heights[rowC + xp];
      const bl = heights[rowP + xm];
      const b = heights[rowP + x];
      const br = heights[rowP + xp];

      // Sobel gradients along +u (right) and +v (up in UV space)
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * ySign;

      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1.0;

      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (rowC + x) * 4;
      rgba[idx] = clampByte((nx * 0.5 + 0.5) * 255);
      rgba[idx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      rgba[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      rgba[idx + 3] = 255;
    }
  }

  return rgba;
}

/**
 * Converts an HTML5 Canvas ImageData buffer (top-down RGBA grayscale heightfield)
 * into a tangent-space normal map THREE.DataTexture aligned with CanvasTexture (flipY = true).
 */
export function canvasHeightDataToNormalTexture(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
  anisotropy: number
): THREE.DataTexture {
  const heights = new Float32Array(width * height);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = imageData[i * 4] / 255;
  }

  const rgba = heightFieldToNormalRgba(heights, width, height, strength, true);
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = true;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

// ── Target Anisotropy & AO Helpers ──────────────────────────────────────────

export function getTargetAnisotropy(quality: GraphicsQuality, maxAnisotropy: number): number {
  const cap = Math.max(1, Math.floor(maxAnisotropy || 1));
  if (quality === 'high') return Math.min(8, cap);
  if (quality === 'medium') return Math.min(4, cap);
  return 1;
}

export function getTargetAoIntensity(quality: GraphicsQuality): number {
  if (quality === 'high') return 0.8;
  if (quality === 'medium') return 0.55;
  return 0.0;
}

// ── DataTexture Construction Helpers ────────────────────────────────────────

function createAlbedoDataTexture(
  rgba: Uint8Array,
  width: number,
  height: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createLinearGrayDataTexture(
  values01: Float32Array,
  width: number,
  height: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.DataTexture {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const b = clampByte(clamp01(values01[i]) * 255);
    const idx = i * 4;
    rgba[idx] = b;
    rgba[idx + 1] = b;
    rgba[idx + 2] = b;
    rgba[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a smooth Gaussian/cosine-feathered radial Ambient Occlusion shadow disc texture
 * (RGB = 0, soft alpha falloff from center to zero at radius 1.0) for zero-lag contact AO decals.
 */
export function createRadialAoTexture(size = 128): THREE.DataTexture {
  const rgba = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    const dy = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      let alpha = 0;
      if (r < 1) {
        // Smooth core + feathered outer edge for natural contact grounding
        const t = 1 - r;
        const smooth = t * t * (3 - 2 * t);
        const core = Math.exp(-r * r * 2.6);
        alpha = clamp01(smooth * 0.72 + core * 0.28) * 0.84;
      }
      const idx = (y * size + x) * 4;
      rgba[idx] = 8;
      rgba[idx + 1] = 10;
      rgba[idx + 2] = 15;
      rgba[idx + 3] = clampByte(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft feathered linear Ambient Occlusion shadow band (darkest at u=0.5,
 * smooth zero fade at u=0 and u=1) projected under the elevated MRT-6 viaduct.
 */
export function createStripAoTexture(width = 128, height = 32): THREE.DataTexture {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const dist = Math.abs(u - 0.5) * 2; // 0 at center, 1 at outer edges
      let alpha = 0;
      if (dist < 1) {
        // Flat deep core beneath the 11.8m viaduct deck (dist < 0.45), smoothly feathered outside
        const edge = dist < 0.45 ? 1 : (1 - dist) / 0.55;
        const smooth = edge * edge * (3 - 2 * edge);
        alpha = clamp01(smooth) * 0.62;
      }
      const idx = (y * width + x) * 4;
      rgba[idx] = 8;
      rgba[idx + 1] = 10;
      rgba[idx + 2] = 16;
      rgba[idx + 3] = clampByte(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createNormalDataTexture(
  heights: Float32Array,
  width: number,
  height: number,
  strength: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.DataTexture {
  const rgba = heightFieldToNormalRgba(heights, width, height, strength, false);
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

// ── Surface Procedural Generators ───────────────────────────────────────────

function buildAsphaltSurface(size: number, anisotropy: number) {
  const rgba = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Broad urban road weathering + oil/dust variation
      const broad = tileableFbm2D(u, v, 4, 4, 4, 101, 0.55);
      // Medium asphalt patch variation
      const medium = tileableFbm2D(u, v, 16, 16, 3, 211, 0.5);
      // Fine mineral aggregate stone grit
      const grit = tileableFbm2D(u, v, 48, 48, 3, 307, 0.55);
      const speckle = hash2D(x, y, 409);

      // Subtle longitudinal wheel tracks (periodic across U so tiling stays seamless)
      const trackWave = Math.sin(u * Math.PI * 4);
      const wheelTrack = Math.pow(Math.max(0, trackWave), 2.4);

      // Occasional fine hair-crack veins
      const crackNoise = Math.abs(tileableFbm2D(u, v, 6, 6, 3, 503, 0.5) - 0.5);
      const crack = crackNoise < 0.012 ? (0.012 - crackNoise) / 0.012 : 0;

      const baseTone = 50 + broad * 18 + (medium - 0.5) * 14 + (grit - 0.5) * 16 - wheelTrack * 3.0 - crack * 16;
      const mineralSpark = speckle > 0.87 ? (speckle - 0.87) * 95 : (speckle - 0.5) * 8;
      const tone = baseTone + mineralSpark;

      const idx = (y * size + x) * 4;
      rgba[idx] = clampByte(tone * 0.98);
      rgba[idx + 1] = clampByte(tone * 1.0);
      rgba[idx + 2] = clampByte(tone * 1.06);
      rgba[idx + 3] = 255;

      // Heightfield emphasizes crisp aggregate grain + subtle cracks
      heights[y * size + x] = clamp01(
        0.5 + (grit - 0.5) * 0.55 + (medium - 0.5) * 0.25 + (speckle - 0.5) * 0.22 - crack * 0.35
      );

      // Roughness: polished tire-track lanes (~0.52-0.62), rough dusty edges & cracks (~0.88-0.95)
      const baseRough = lerp(0.88, 0.54, wheelTrack);
      rough[y * size + x] = clamp01(
        baseRough + (grit - 0.5) * 0.08 + (broad - 0.5) * 0.06 + crack * 0.14
      );
    }
  }

  const albedo = createAlbedoDataTexture(rgba, size, size, anisotropy, 1, 1);
  const normal = createNormalDataTexture(heights, size, size, 2.2, anisotropy, 1, 1);
  const roughness = createLinearGrayDataTexture(rough, size, size, anisotropy, 1, 1);
  return { albedo, normal, roughness };
}

/**
 * Generates a 6-lane Begum Rokeya Sarani roughness map aligned to createBegumRokeyaRoadTexture:
 * worn wheel tracks (~0.52-0.62) catch grazing sunlight sheen while curbs, shoulders & median stay matte (~0.88-0.95).
 */
function buildBegumRokeyaRoadRoughness(size: number, anisotropy: number): THREE.DataTexture {
  const rough = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const isOuterShoulder = u < 0.055 || u > 0.945;
      const isMedian = Math.abs(u - 0.5) < 0.045;
      const grit = tileableFbm2D(u, v, 32, 32, 3, 4337, 0.52);

      let r: number;
      if (isOuterShoulder || isMedian) {
        r = 0.90 + (grit - 0.5) * 0.08;
      } else {
        const laneDist1 = Math.min(Math.abs(u - 0.145), Math.abs(u - 0.275), Math.abs(u - 0.40));
        const laneDist2 = Math.min(Math.abs(u - 0.60), Math.abs(u - 0.725), Math.abs(u - 0.855));
        const laneDist = Math.min(laneDist1, laneDist2);
        const polish = Math.exp(-Math.pow(laneDist / 0.036, 2));
        // Worn tire lanes ~0.52-0.62, inter-lane dusty asphalt ~0.84-0.92
        r = lerp(0.88, 0.54, polish) + (grit - 0.5) * 0.08;
      }
      rough[y * size + x] = clamp01(r);
    }
  }
  return createLinearGrayDataTexture(
    rough,
    size,
    size,
    anisotropy,
    1,
    14,
    THREE.ClampToEdgeWrapping,
    THREE.RepeatWrapping
  );
}

function buildRunwaySurface(size: number, anisotropy: number) {
  const rgba = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const broad = tileableFbm2D(u, v, 4, 8, 4, 601, 0.5);
      const grit = tileableFbm2D(u, v, 40, 40, 3, 709, 0.55);
      const speckle = hash2D(x, y, 811);

      // Subtle runway centerline aircraft tire rubber darkening
      const distCenter = Math.abs(u - 0.5);
      const rubberStreak = Math.exp(-Math.pow(distCenter / 0.19, 2)) * (0.45 + 0.55 * tileableFbm2D(u, v, 8, 2, 3, 863, 0.5));
      const rubberDarken = rubberStreak * 20;

      // Faint expansion seams across runway slabs
      const seamV = Math.min(Math.abs(((v * 8) % 1) - 0.5), 0.5);
      const seam = seamV > 0.486 ? (seamV - 0.486) / 0.014 : 0;

      const tone = 72 + broad * 18 + (grit - 0.5) * 16 + (speckle - 0.5) * 12 - rubberDarken - seam * 18;

      const idx = (y * size + x) * 4;
      rgba[idx] = clampByte(tone * 0.97);
      rgba[idx + 1] = clampByte(tone * 1.0);
      rgba[idx + 2] = clampByte(tone * 1.05);
      rgba[idx + 3] = 255;

      heights[y * size + x] = clamp01(
        0.52 + (grit - 0.5) * 0.48 + (speckle - 0.5) * 0.2 - seam * 0.34
      );

      // Center touchdown zone slightly smoother (~0.58-0.66), shoulders & slab joints deeply matte (~0.88-0.95)
      rough[y * size + x] = clamp01(
        lerp(0.90, 0.58, rubberStreak) + (grit - 0.5) * 0.08 + seam * 0.12
      );
    }
  }

  const albedo = createAlbedoDataTexture(rgba, size, size, anisotropy, 1, 1);
  const normal = createNormalDataTexture(heights, size, size, 2.0, anisotropy, 1, 1);
  const roughness = createLinearGrayDataTexture(rough, size, size, anisotropy, 1, 1);
  return { albedo, normal, roughness };
}

function buildConcreteSurface(size: number, anisotropy: number) {
  const rgba = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const panelsX = 4;
  const panelsY = 4;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const py = (v * panelsY) % 1;
    const panelRow = Math.floor(v * panelsY);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const px = (u * panelsX) % 1;
      const panelCol = Math.floor(u * panelsX);

      // Gentle tonal variation per precast formwork panel
      const panelTint = (hash2D(panelCol, panelRow, 919) - 0.5) * 14;
      // Organic weathering & rainwater streaks
      const weather = tileableFbm2D(u, v, 4, 4, 4, 1013, 0.55);
      const verticalStreak = tileableFbm2D(u, v, 16, 3, 3, 1109, 0.5);
      const fineGrain = tileableFbm2D(u, v, 48, 48, 3, 1217, 0.5);
      const micro = hash2D(x, y, 1301);

      // Precast formwork seam grooves at panel edges
      const edgeX = Math.min(px, 1 - px);
      const edgeY = Math.min(py, 1 - py);
      const seamX = edgeX < 0.018 ? (0.018 - edgeX) / 0.018 : 0;
      const seamY = edgeY < 0.018 ? (0.018 - edgeY) / 0.018 : 0;
      const seam = Math.max(seamX, seamY);

      // Subtle weathering stain hugging top of each horizontal joint
      const jointStain = py > 0.78 ? ((py - 0.78) / 0.22) * verticalStreak * 15 : 0;

      // Subtle formwork tie-rod dimples
      const dxTie = Math.min(Math.abs(px - 0.25), Math.abs(px - 0.75));
      const dyTie = Math.abs(py - 0.5);
      const tieDist = Math.sqrt(dxTie * dxTie + dyTie * dyTie);
      const tieHole = tieDist < 0.022 ? (0.022 - tieDist) / 0.022 : 0;

      // Keep bright neutral warm-concrete albedo so material.color tints (viaduct/pier/sidewalk) work accurately
      const base = 212 + panelTint + (weather - 0.5) * 24 + (verticalStreak - 0.5) * 14 + (fineGrain - 0.5) * 12 + (micro - 0.5) * 6 - seam * 36 - jointStain - tieHole * 28;

      const idx = (y * size + x) * 4;
      rgba[idx] = clampByte(base * 1.01);
      rgba[idx + 1] = clampByte(base * 1.0);
      rgba[idx + 2] = clampByte(base * 0.97);
      rgba[idx + 3] = 255;

      heights[y * size + x] = clamp01(
        0.58 + (fineGrain - 0.5) * 0.34 + (weather - 0.5) * 0.16 + (micro - 0.5) * 0.1 - seam * 0.46 - tieHole * 0.32
      );

      // Concrete stays authentically matte (~0.82-0.95), slightly rougher in joints & rain stains
      rough[y * size + x] = clamp01(
        0.86 + (weather - 0.5) * 0.08 + (fineGrain - 0.5) * 0.06 + seam * 0.08 + (jointStain / 15) * 0.05
      );
    }
  }

  const albedo = createAlbedoDataTexture(rgba, size, size, anisotropy, 1, 1);
  const normal = createNormalDataTexture(heights, size, size, 1.9, anisotropy, 1, 1);
  const roughness = createLinearGrayDataTexture(rough, size, size, anisotropy, 1, 1);
  return { albedo, normal, roughness };
}

function buildGrassSurface(size: number, anisotropy: number) {
  const rgba = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Large organic park grass patches (deep lush green vs sunlit olive vs warm earth)
      const patch = tileableFbm2D(u, v, 4, 4, 4, 1409, 0.55);
      const oliveMask = tileableFbm2D(u, v, 6, 6, 3, 1511, 0.5);
      const earthMask = clamp01((tileableFbm2D(u, v, 5, 5, 3, 1607, 0.5) - 0.62) * 3.4);
      // High-frequency blade tufts
      const tuft = tileableFbm2D(u, v, 40, 40, 3, 1709, 0.58);
      const blade = tileableValueNoise2D(u, v, 96, 128, 1811);
      const micro = hash2D(x, y, 1907);

      // Blend rich Dhaka park greens (neutralized slightly brighter so material tint preserves vibrancy)
      // Deep lush green: (54, 118, 56) -> Sunlit olive-green: (108, 146, 64)
      let r = lerp(54, 114, clamp01(oliveMask * 0.85 + patch * 0.25));
      let g = lerp(114, 156, clamp01(patch * 0.7 + oliveMask * 0.35));
      let b = lerp(54, 68, clamp01(patch * 0.55 + (1 - oliveMask) * 0.35));

      // Subtle warm earthy patches where grass is thin
      r = lerp(r, 112, earthMask * 0.45);
      g = lerp(g, 102, earthMask * 0.45);
      b = lerp(b, 64, earthMask * 0.45);

      // Blade highlight & shadow micro-contrast
      const bladeShade = (tuft - 0.5) * 26 + (blade - 0.5) * 18 + (micro - 0.5) * 10;

      const idx = (y * size + x) * 4;
      rgba[idx] = clampByte(r + bladeShade * 0.85);
      rgba[idx + 1] = clampByte(g + bladeShade * 1.05);
      rgba[idx + 2] = clampByte(b + bladeShade * 0.65);
      rgba[idx + 3] = 255;

      heights[y * size + x] = clamp01(
        0.5 + (tuft - 0.5) * 0.5 + (blade - 0.5) * 0.36 + (micro - 0.5) * 0.16 - earthMask * 0.15
      );
    }
  }

  const albedo = createAlbedoDataTexture(rgba, size, size, anisotropy, 1, 1);
  const normal = createNormalDataTexture(heights, size, size, 2.1, anisotropy, 1, 1);
  return { albedo, normal };
}

function buildRooftopSurface(size: number, anisotropy: number) {
  const rgba = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const tiles = 4;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const ty = (v * tiles) % 1;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const tx = (u * tiles) % 1;

      const moisture = tileableFbm2D(u, v, 4, 4, 4, 2011, 0.55);
      const gravel = tileableFbm2D(u, v, 32, 32, 3, 2113, 0.55);
      const pebble = hash2D(x, y, 2207);

      // Waterproof slab / tar expansion grid seams
      const seamX = Math.min(tx, 1 - tx) < 0.022 ? 1 : 0;
      const seamY = Math.min(ty, 1 - ty) < 0.022 ? 1 : 0;
      const seam = Math.max(seamX, seamY);

      const tone = 166 + (moisture - 0.5) * 34 + (gravel - 0.5) * 24 + (pebble - 0.5) * 18 - seam * 38;

      const idx = (y * size + x) * 4;
      rgba[idx] = clampByte(tone * 1.01);
      rgba[idx + 1] = clampByte(tone * 0.99);
      rgba[idx + 2] = clampByte(tone * 0.95);
      rgba[idx + 3] = 255;

      heights[y * size + x] = clamp01(
        0.54 + (gravel - 0.5) * 0.44 + (pebble - 0.5) * 0.24 - seam * 0.36
      );

      // Weathered rooftop concrete/tar stays matte (~0.82-0.95)
      rough[y * size + x] = clamp01(
        0.88 + (gravel - 0.5) * 0.08 - (moisture - 0.5) * 0.08 + seam * 0.06
      );
    }
  }

  const albedo = createAlbedoDataTexture(rgba, size, size, anisotropy, 1, 1);
  const normal = createNormalDataTexture(heights, size, size, 1.85, anisotropy, 1, 1);
  const roughness = createLinearGrayDataTexture(rough, size, size, anisotropy, 1, 1);
  return { albedo, normal, roughness };
}

function buildWaterRippleNormal(size: number, anisotropy: number): THREE.DataTexture {
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Multi-directional periodic ripples + smooth FBM chop
      const w1 = Math.sin((u * 4 + v * 2) * Math.PI * 2) * 0.16;
      const w2 = Math.sin((u * 3 - v * 5) * Math.PI * 2 + 1.1) * 0.14;
      const w3 = Math.cos((u * 7 + v * 6) * Math.PI * 2 + 2.3) * 0.09;
      const fbm1 = tileableFbm2D(u, v, 6, 6, 4, 2411, 0.52);
      const fbm2 = tileableFbm2D(u, v, 14, 10, 3, 2521, 0.5);

      heights[y * size + x] = clamp01(0.5 + w1 + w2 + w3 + (fbm1 - 0.5) * 0.48 + (fbm2 - 0.5) * 0.24);
    }
  }

  return createNormalDataTexture(heights, size, size, 1.6, anisotropy, 14, 14);
}

// ── Cached Dhaka PBR Texture Bundle ─────────────────────────────────────────

export interface DhakaPbrTextureSet {
  // Primary shared textures
  asphaltAlbedo: THREE.DataTexture;
  asphaltNormal: THREE.DataTexture;
  asphaltRoughness: THREE.DataTexture;
  roadRoughness: THREE.DataTexture;
  runwayAlbedo: THREE.DataTexture;
  runwayNormal: THREE.DataTexture;
  runwayRoughness: THREE.DataTexture;
  concreteAlbedo: THREE.DataTexture;
  concreteNormal: THREE.DataTexture;
  concreteRoughness: THREE.DataTexture;
  grassAlbedo: THREE.DataTexture;
  grassNormal: THREE.DataTexture;
  rooftopAlbedo: THREE.DataTexture;
  rooftopNormal: THREE.DataTexture;
  rooftopRoughness: THREE.DataTexture;
  waterNormal: THREE.DataTexture;
  radialAoMap: THREE.DataTexture;
  stripAoMap: THREE.DataTexture;

  /** Creates a lightweight texture clone sharing the same underlying pixel buffer with a custom UV repeat. */
  cloneRepeat(base: THREE.DataTexture, repeatX: number, repeatY: number): THREE.DataTexture;
  /** Updates anisotropy across all primary textures and registered clones. */
  setAnisotropy(anisotropy: number): void;
  /** Disposes all primary textures and clones cleanly. */
  dispose(): void;
}

export function createDhakaPbrTextureSet(initialAnisotropy = 8): DhakaPbrTextureSet {
  const aniso = Math.max(1, Math.floor(initialAnisotropy || 1));

  const asphalt = buildAsphaltSurface(512, aniso);
  const roadRoughness = buildBegumRokeyaRoadRoughness(512, aniso);
  const runway = buildRunwaySurface(512, aniso);
  const concrete = buildConcreteSurface(512, aniso);
  const grass = buildGrassSurface(512, aniso);
  const rooftop = buildRooftopSurface(256, aniso);
  const waterNormal = buildWaterRippleNormal(256, aniso);
  const radialAoMap = createRadialAoTexture(128);
  const stripAoMap = createStripAoTexture(128, 32);

  const allTextures: THREE.DataTexture[] = [
    asphalt.albedo,
    asphalt.normal,
    asphalt.roughness,
    roadRoughness,
    runway.albedo,
    runway.normal,
    runway.roughness,
    concrete.albedo,
    concrete.normal,
    concrete.roughness,
    grass.albedo,
    grass.normal,
    rooftop.albedo,
    rooftop.normal,
    rooftop.roughness,
    waterNormal,
    radialAoMap,
    stripAoMap,
  ];

  const cloneRepeat = (base: THREE.DataTexture, repeatX: number, repeatY: number): THREE.DataTexture => {
    const cloned = base.clone();
    cloned.wrapS = base.wrapS;
    cloned.wrapT = base.wrapT;
    cloned.colorSpace = base.colorSpace;
    cloned.repeat.set(repeatX, repeatY);
    cloned.anisotropy = base.anisotropy;
    cloned.needsUpdate = true;
    allTextures.push(cloned);
    return cloned;
  };

  const setAnisotropy = (nextAnisotropy: number) => {
    const val = Math.max(1, Math.floor(nextAnisotropy || 1));
    for (let i = 0; i < allTextures.length; i++) {
      const tex = allTextures[i];
      if (tex.anisotropy !== val) {
        tex.anisotropy = val;
        tex.needsUpdate = true;
      }
    }
  };

  const dispose = () => {
    for (let i = 0; i < allTextures.length; i++) {
      allTextures[i].dispose();
    }
    allTextures.length = 0;
  };

  return {
    asphaltAlbedo: asphalt.albedo,
    asphaltNormal: asphalt.normal,
    asphaltRoughness: asphalt.roughness,
    roadRoughness,
    runwayAlbedo: runway.albedo,
    runwayNormal: runway.normal,
    runwayRoughness: runway.roughness,
    concreteAlbedo: concrete.albedo,
    concreteNormal: concrete.normal,
    concreteRoughness: concrete.roughness,
    grassAlbedo: grass.albedo,
    grassNormal: grass.normal,
    rooftopAlbedo: rooftop.albedo,
    rooftopNormal: rooftop.normal,
    rooftopRoughness: rooftop.roughness,
    waterNormal,
    radialAoMap,
    stripAoMap,
    cloneRepeat,
    setAnisotropy,
    dispose,
  };
}
