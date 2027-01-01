import * as THREE from 'three';

export type ParticleSpriteKind = 'puff' | 'spark' | 'streak' | 'droplet';

export interface ParticleTextureAtlas {
  puff: THREE.Texture;
  spark: THREE.Texture;
  streak: THREE.Texture;
  droplet: THREE.Texture;
  dispose: () => void;
}

export interface ParticlePoolStats {
  activePuffs: number;
  activeSparks: number;
  activeDroplets: number;
  activeStreaks: number;
  totalActive: number;
  particleScale: number;
}

export interface AAAParticleSystem {
  group: THREE.Group;
  textures: ParticleTextureAtlas;
  setParticleScale: (scale: number) => void;
  getParticleScale: () => number;
  getStats: () => ParticlePoolStats;

  /** High-speed swinging/diving aerodynamic wind streaks (> 110 km/h up to 450 km/h). */
  emitWindStreaks: (
    playerX: number,
    playerY: number,
    playerZ: number,
    velX: number,
    velY: number,
    velZ: number,
    camX: number,
    camY: number,
    camZ: number,
    speedKmh: number,
    dt: number,
  ) => void;

  /** Glowing orange-gold friction spark streaks + soft ground dust when braking/pushing MRT-6 trains or cars. */
  emitBrakingSparks: (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    intensity?: number,
  ) => void;

  /** Radial ground dust cloud burst (plus subtle embers on extreme drops > 20m). */
  emitHardLandingDust: (x: number, y: number, z: number, impactSpeed: number) => void;

  /** Soft footstep / jump takeoff dust puff (replaces old blocky tan squares). */
  emitTakeoffDust: (x: number, y: number, z: number, isAirZip?: boolean) => void;

  /** Crisp white web-mist micro-burst at wrist launcher or anchor contact point. */
  emitWebBurst: (x: number, y: number, z: number, isAnchor?: boolean) => void;

  /** Subtle concentric water ripple rings + crisp fine water droplets on Agargaon Lake entry/wading. */
  emitWaterSplash: (x: number, y: number, z: number, strength?: number) => void;

  /** Subtle flat concentric expanding surface ripple ring at Agargaon Lake waterline (max 24 pooled). */
  emitWaterRipple: (x: number, z: number, startRadius?: number, maxRadius?: number, surfaceY?: number) => void;

  /** High-Graphics-Only downward water drip droplet detaching from Spider-Man's wet suit (max 28 pooled). */
  emitSuitDrip: (x: number, y: number, z: number, velX?: number, velZ?: number) => void;

  /** Continuous bright water skim spray when swinging within 6m over Agargaon Lake. */
  emitWaterSkimSpray: (
    x: number,
    surfaceY: number,
    z: number,
    velX: number,
    velZ: number,
    heightAboveWater: number,
    dt: number,
  ) => void;

  /** Crisp additive combat hit spark streaks + subtle impact dust. */
  emitCombatHit: (
    x: number,
    y: number,
    z: number,
    heavy?: boolean,
    accentHex?: number | string,
  ) => void;

  /** Expanding 3D kinetic shockwave / villain parry block spark ring (pooled, 0 lights). */
  emitImpactRing: (
    x: number,
    y: number,
    z: number,
    colorHex: number | string,
    maxRadius?: number,
    durationSec?: number,
    horizontal?: boolean,
  ) => void;

  /** Soft volumetric runway touchdown tire smoke puffs. */
  emitTireSmoke: (
    x: number,
    y: number,
    z: number,
    velX: number,
    velY: number,
    velZ: number,
    count?: number,
  ) => void;

  /** Faint wispy white contrail puffs behind high-flying airplanes. */
  emitContrail: (x: number, y: number, z: number, scale?: number) => void;

  /** Circular ground dust blowing radially outward beneath low-hovering helicopters (< 18m). */
  emitRotorDownwash: (
    x: number,
    groundY: number,
    z: number,
    heightAboveGround: number,
    dt: number,
  ) => void;

  /** Dark volumetric smoke puff for damaged/crashing helicopters. */
  emitHeliSmoke: (x: number, y: number, z: number) => void;

  /** Bright electrical/mechanical sparks for webbed/crashing helicopters. */
  emitHeliSpark: (x: number, y: number, z: number) => void;

  /** Full AAA helicopter crash explosion: billowing soft smoke + blazing spark streaks & embers. */
  emitExplosion: (x: number, y: number, z: number) => void;

  /** Soft volumetric colored magic/smoke burst for boss teleports, decoys, and web blasts. */
  emitMagicPuff: (x: number, y: number, z: number, colorHex: string | number) => void;

  /** Advance all ring-buffer particle pools and billboard streak quads toward the camera (zero GC). */
  update: (dt: number, cameraPos: THREE.Vector3, viewportHeight?: number) => void;

  dispose: () => void;
}

/**
 * Pure helper computing effective integer spawn count for a requested burst scaled by
 * `graphicsConfig.particleScale` (High: 1.0, Medium: 0.65, Low: 0.35).
 */
export function computeScaledParticleCount(
  baseCount: number,
  particleScale: number,
  minOneIfPositive = true,
): number {
  if (baseCount <= 0 || particleScale <= 0) return 0;
  const scaled = Math.round(baseCount * Math.max(0, Math.min(1.5, particleScale)));
  return minOneIfPositive ? Math.max(1, scaled) : scaled;
}

/**
 * Computes normalized aerodynamic wind-streak intensity [0..1] from Spider-Man's speed in km/h.
 * Silent below 110 km/h, smoothly ramps up to full intensity at 450 km/h.
 */
export function computeWindStreakIntensity(speedKmh: number): number {
  if (speedKmh <= 110) return 0;
  return Math.min(1, (speedKmh - 110) / (450 - 110));
}

function makeFallbackTexture(): THREE.DataTexture {
  const data = new Uint8Array([255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates 4 crisp procedural 128x128 offscreen <canvas> alpha textures ONCE at startup
 * (Soft Volumetric Puff, Glowing Ember/Spark, Aerodynamic Wind Streak, Water Droplet/Mist).
 */
export function createParticleTextureAtlas(): ParticleTextureAtlas {
  if (typeof document === 'undefined') {
    const puff = makeFallbackTexture();
    const spark = makeFallbackTexture();
    const streak = makeFallbackTexture();
    const droplet = makeFallbackTexture();
    return {
      puff,
      spark,
      streak,
      droplet,
      dispose: () => {
        puff.dispose();
        spark.dispose();
        streak.dispose();
        droplet.dispose();
      },
    };
  }

  const makeCanvasTex = (draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture => {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);
    draw(ctx, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  };

  // 1. Soft Volumetric Puff — multi-lobe organic cloud with smooth zero-edge radial falloff
  const puff = makeCanvasTex((ctx, size) => {
    const c = size * 0.5;
    // Layered soft offset lobes so every puff reads as billowing organic vapor (never a hard circle/square)
    const lobes: Array<[number, number, number, number]> = [
      [0, 0, 56, 0.55],
      [-14, -10, 42, 0.36],
      [15, -8, 40, 0.34],
      [-10, 14, 38, 0.32],
      [14, 12, 36, 0.30],
      [0, -16, 34, 0.28],
    ];
    for (const [ox, oy, rad, peak] of lobes) {
      const g = ctx.createRadialGradient(c + ox, c + oy, 2, c + ox, c + oy, rad);
      g.addColorStop(0.0, `rgba(255, 255, 255, ${peak})`);
      g.addColorStop(0.42, `rgba(248, 250, 252, ${peak * 0.58})`);
      g.addColorStop(0.75, `rgba(235, 240, 245, ${peak * 0.16})`);
      g.addColorStop(1.0, 'rgba(235, 240, 245, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c + ox, c + oy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    // Enforce clean radial edge vignette so border pixels are guaranteed alpha === 0
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(c, c, size * 0.18, c, c, size * 0.49);
    mask.addColorStop(0.0, 'rgba(255,255,255,1)');
    mask.addColorStop(0.7, 'rgba(255,255,255,0.65)');
    mask.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
  });

  // 2. Glowing Ember / Spark — blazing hot-white core with warm orange-gold radial halo
  const spark = makeCanvasTex((ctx, size) => {
    const c = size * 0.5;
    const g = ctx.createRadialGradient(c, c, 1, c, c, size * 0.48);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.14, 'rgba(255, 250, 224, 0.95)');
    g.addColorStop(0.32, 'rgba(255, 198, 96, 0.68)');
    g.addColorStop(0.62, 'rgba(255, 118, 24, 0.22)');
    g.addColorStop(1.0, 'rgba(255, 80, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // Subtle crisp star cross flare at core
    ctx.save();
    ctx.translate(c, c);
    const flare = ctx.createLinearGradient(-size * 0.36, 0, size * 0.36, 0);
    flare.addColorStop(0, 'rgba(255,255,255,0)');
    flare.addColorStop(0.5, 'rgba(255,252,235,0.65)');
    flare.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = flare;
    ctx.fillRect(-size * 0.36, -2.5, size * 0.72, 5);
    ctx.restore();
  });

  // 3. Aerodynamic Wind Streak — sleek elongated tapered ribbon fading softly to 0 at both ends & sides
  const streak = makeCanvasTex((ctx, size) => {
    const c = size * 0.5;
    const horiz = ctx.createLinearGradient(0, c, size, c);
    horiz.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    horiz.addColorStop(0.22, 'rgba(255, 255, 255, 0.52)');
    horiz.addColorStop(0.62, 'rgba(255, 255, 255, 1.0)');
    horiz.addColorStop(0.86, 'rgba(255, 255, 255, 0.78)');
    horiz.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

    // Draw tapered diamond-elliptical ribbon
    ctx.save();
    ctx.fillStyle = horiz;
    ctx.beginPath();
    ctx.moveTo(4, c);
    ctx.quadraticCurveTo(size * 0.58, c - size * 0.22, size - 4, c);
    ctx.quadraticCurveTo(size * 0.58, c + size * 0.22, 4, c);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Soft vertical feathering across thickness so edges are velvety smooth
    ctx.globalCompositeOperation = 'destination-in';
    const vert = ctx.createLinearGradient(c, c - size * 0.26, c, c + size * 0.26);
    vert.addColorStop(0.0, 'rgba(255,255,255,0)');
    vert.addColorStop(0.32, 'rgba(255,255,255,0.75)');
    vert.addColorStop(0.5, 'rgba(255,255,255,1)');
    vert.addColorStop(0.68, 'rgba(255,255,255,0.75)');
    vert.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = vert;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
  });

  // 4. Water Droplet / Mist — crisp translucent splash bead with bright highlight & soft mist aura
  const droplet = makeCanvasTex((ctx, size) => {
    const c = size * 0.5;
    // Soft outer spray halo
    const mist = ctx.createRadialGradient(c, c, 4, c, c, size * 0.48);
    mist.addColorStop(0.0, 'rgba(245, 253, 255, 0.85)');
    mist.addColorStop(0.35, 'rgba(214, 245, 255, 0.48)');
    mist.addColorStop(0.7, 'rgba(186, 236, 250, 0.14)');
    mist.addColorStop(1.0, 'rgba(186, 236, 250, 0.0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, size, size);

    // Crisp bright droplet bead core
    const bead = ctx.createRadialGradient(c - 4, c - 5, 1, c, c, size * 0.2);
    bead.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    bead.addColorStop(0.55, 'rgba(232, 250, 255, 0.82)');
    bead.addColorStop(1.0, 'rgba(210, 245, 255, 0.0)');
    ctx.fillStyle = bead;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.2, 0, Math.PI * 2);
    ctx.fill();
  });

  return {
    puff,
    spark,
    streak,
    droplet,
    dispose: () => {
      puff.dispose();
      spark.dispose();
      streak.dispose();
      droplet.dispose();
    },
  };
}

const SOFT_POINT_VERTEX_SHADER = /* glsl */ `
  uniform float uPointScale;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRotation;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vRot;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vRot = aRotation;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float dist = max(1.0, -mvPosition.z);
    gl_PointSize = aAlpha > 0.002 ? clamp(aSize * uPointScale / dist, 1.5, 240.0) : 0.0;
  }
`;

const SOFT_POINT_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  uniform sampler2D uTex;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vRot;

  void main() {
    if (vAlpha <= 0.002) discard;
    vec2 centered = gl_PointCoord - 0.5;
    float s = sin(vRot);
    float c = cos(vRot);
    vec2 uv = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;

    vec4 texel = texture2D(uTex, uv);
    float alpha = texel.a * vAlpha;
    if (alpha <= 0.003) discard;

    gl_FragColor = vec4(vColor * texel.rgb, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface PointRingPool {
  points: THREE.Points;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  capacity: number;
  cursor: number;
  activeCount: number;
  posArr: Float32Array;
  colArr: Float32Array;
  sizeArr: Float32Array;
  alphaArr: Float32Array;
  rotArr: Float32Array;
  velX: Float32Array;
  velY: Float32Array;
  velZ: Float32Array;
  age: Float32Array;
  life: Float32Array;
  startSize: Float32Array;
  endSize: Float32Array;
  peakAlpha: Float32Array;
  gravity: Float32Array;
  drag: Float32Array;
  spin: Float32Array;
  fadeInFrac: Float32Array;
}

function createPointRingPool(
  capacity: number,
  texture: THREE.Texture,
  additive: boolean,
  renderOrder: number,
): PointRingPool {
  const posArr = new Float32Array(capacity * 3);
  const colArr = new Float32Array(capacity * 3);
  const sizeArr = new Float32Array(capacity);
  const alphaArr = new Float32Array(capacity);
  const rotArr = new Float32Array(capacity);

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArr, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colArr, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(sizeArr, 1);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alphaArr, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  const rotAttr = new THREE.BufferAttribute(rotArr, 1);
  rotAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('aColor', colAttr);
  geometry.setAttribute('aSize', sizeAttr);
  geometry.setAttribute('aAlpha', alphaAttr);
  geometry.setAttribute('aRotation', rotAttr);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: texture },
      uPointScale: { value: 520.0 },
    },
    vertexShader: SOFT_POINT_VERTEX_SHADER,
    fragmentShader: SOFT_POINT_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = renderOrder;

  const life = new Float32Array(capacity);
  const age = new Float32Array(capacity);
  life.fill(1);
  age.fill(2);

  return {
    points,
    geometry,
    material,
    capacity,
    cursor: 0,
    activeCount: 0,
    posArr,
    colArr,
    sizeArr,
    alphaArr,
    rotArr,
    velX: new Float32Array(capacity),
    velY: new Float32Array(capacity),
    velZ: new Float32Array(capacity),
    age,
    life,
    startSize: new Float32Array(capacity),
    endSize: new Float32Array(capacity),
    peakAlpha: new Float32Array(capacity),
    gravity: new Float32Array(capacity),
    drag: new Float32Array(capacity),
    spin: new Float32Array(capacity),
    fadeInFrac: new Float32Array(capacity),
  };
}

function spawnPointParticle(
  pool: PointRingPool,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  r: number,
  g: number,
  b: number,
  startSize: number,
  endSize: number,
  peakAlpha: number,
  life: number,
  gravity: number,
  drag: number,
  spin: number,
  fadeInFrac = 0.14,
): void {
  const i = pool.cursor;
  pool.cursor = (i + 1) % pool.capacity;

  const i3 = i * 3;
  pool.posArr[i3] = x;
  pool.posArr[i3 + 1] = y;
  pool.posArr[i3 + 2] = z;
  pool.colArr[i3] = r;
  pool.colArr[i3 + 1] = g;
  pool.colArr[i3 + 2] = b;

  pool.velX[i] = vx;
  pool.velY[i] = vy;
  pool.velZ[i] = vz;
  pool.age[i] = 0;
  pool.life[i] = Math.max(0.05, life);
  pool.startSize[i] = startSize;
  pool.endSize[i] = endSize;
  pool.peakAlpha[i] = peakAlpha;
  pool.gravity[i] = gravity;
  pool.drag[i] = drag;
  pool.spin[i] = spin;
  pool.fadeInFrac[i] = fadeInFrac;
  pool.rotArr[i] = Math.random() * Math.PI * 2;
  pool.sizeArr[i] = startSize;
  pool.alphaArr[i] = peakAlpha * 0.25;
}

function updatePointRingPool(pool: PointRingPool, dt: number, pointScale: number): void {
  pool.material.uniforms.uPointScale.value = pointScale;
  let active = 0;
  let dirty = false;

  for (let i = 0; i < pool.capacity; i++) {
    const a = pool.age[i];
    const l = pool.life[i];
    if (a >= l) {
      if (pool.alphaArr[i] !== 0) {
        pool.alphaArr[i] = 0;
        pool.sizeArr[i] = 0;
        dirty = true;
      }
      continue;
    }

    dirty = true;
    const nextAge = a + dt;
    pool.age[i] = nextAge;
    if (nextAge >= l) {
      pool.alphaArr[i] = 0;
      pool.sizeArr[i] = 0;
      continue;
    }

    active++;
    const damp = Math.max(0, 1 - pool.drag[i] * dt);
    pool.velX[i] *= damp;
    pool.velY[i] = (pool.velY[i] - pool.gravity[i] * dt) * damp;
    pool.velZ[i] *= damp;

    const i3 = i * 3;
    pool.posArr[i3] += pool.velX[i] * dt;
    pool.posArr[i3 + 1] += pool.velY[i] * dt;
    pool.posArr[i3 + 2] += pool.velZ[i] * dt;

    // Gentle ground bounce for falling embers/sparks
    if (pool.gravity[i] > 12 && pool.posArr[i3 + 1] < 0.08) {
      pool.posArr[i3 + 1] = 0.08;
      pool.velY[i] = Math.abs(pool.velY[i]) * 0.36;
      pool.velX[i] *= 0.72;
      pool.velZ[i] *= 0.72;
    }

    const t = nextAge / l;
    const fi = pool.fadeInFrac[i];
    const fadeIn = fi > 0.001 ? Math.min(1, t / fi) : 1;
    const fadeOut = (1 - t) * (1 - t);
    pool.alphaArr[i] = pool.peakAlpha[i] * fadeIn * fadeOut;
    pool.sizeArr[i] = pool.startSize[i] + (pool.endSize[i] - pool.startSize[i]) * t;
    pool.rotArr[i] += pool.spin[i] * dt;
  }

  pool.activeCount = active;
  if (dirty) {
    (pool.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (pool.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (pool.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (pool.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (pool.geometry.attributes.aRotation as THREE.BufferAttribute).needsUpdate = true;
  }
}

interface StreakRingPool {
  mesh: THREE.InstancedMesh;
  geometry: THREE.PlaneGeometry;
  material: THREE.MeshBasicMaterial;
  capacity: number;
  cursor: number;
  activeCount: number;
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  age: Float32Array;
  life: Float32Array;
  length: Float32Array;
  width: Float32Array;
  gravity: Float32Array;
  drag: Float32Array;
  baseR: Float32Array;
  baseG: Float32Array;
  baseB: Float32Array;
}

function createStreakRingPool(capacity: number, texture: THREE.Texture): StreakRingPool {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 14;

  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const initCol = new THREE.Color(1, 1, 1);
  for (let i = 0; i < capacity; i++) {
    mesh.setMatrixAt(i, zero);
    mesh.setColorAt(i, initCol);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const life = new Float32Array(capacity);
  const age = new Float32Array(capacity);
  life.fill(1);
  age.fill(2);

  return {
    mesh,
    geometry,
    material,
    capacity,
    cursor: 0,
    activeCount: 0,
    px: new Float32Array(capacity),
    py: new Float32Array(capacity),
    pz: new Float32Array(capacity),
    vx: new Float32Array(capacity),
    vy: new Float32Array(capacity),
    vz: new Float32Array(capacity),
    age,
    life,
    length: new Float32Array(capacity),
    width: new Float32Array(capacity),
    gravity: new Float32Array(capacity),
    drag: new Float32Array(capacity),
    baseR: new Float32Array(capacity),
    baseG: new Float32Array(capacity),
    baseB: new Float32Array(capacity),
  };
}

function spawnStreak(
  pool: StreakRingPool,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  length: number,
  width: number,
  r: number,
  g: number,
  b: number,
  life: number,
  gravity: number,
  drag: number,
): void {
  const i = pool.cursor;
  pool.cursor = (i + 1) % pool.capacity;
  pool.px[i] = x;
  pool.py[i] = y;
  pool.pz[i] = z;
  pool.vx[i] = vx;
  pool.vy[i] = vy;
  pool.vz[i] = vz;
  pool.age[i] = 0;
  pool.life[i] = Math.max(0.05, life);
  pool.length[i] = length;
  pool.width[i] = width;
  pool.gravity[i] = gravity;
  pool.drag[i] = drag;
  pool.baseR[i] = r;
  pool.baseG[i] = g;
  pool.baseB[i] = b;
}

/**
 * Builds the unified zero-GC, zero-extra-light AAA soft-sprite particle system for SPIDERVERSE (Dhaka).
 */
export function createAAAParticleSystem(initialParticleScale = 1.0): AAAParticleSystem {
  const group = new THREE.Group();
  group.name = 'dhaka-aaa-particles';

  const textures = createParticleTextureAtlas();
  const puffPool = createPointRingPool(460, textures.puff, false, 10);
  const dropletPool = createPointRingPool(40, textures.droplet, false, 11);
  const suitDripPool = createPointRingPool(28, textures.droplet, false, 11);
  const sparkPool = createPointRingPool(360, textures.spark, true, 12);
  const streakPool = createStreakRingPool(220, textures.streak);

  // Pooled flat concentric expanding water surface ripple rings (max 24 active, waterLevel + 0.02, opacity 0.28 -> 0.0)
  const RIPPLE_CAP = 24;
  const rippleGeo = new THREE.RingGeometry(0.84, 1.0, 28);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMeshes: THREE.Mesh[] = [];
  const rippleMats: THREE.MeshBasicMaterial[] = [];
  const rippleAge = new Float32Array(RIPPLE_CAP);
  const rippleLife = new Float32Array(RIPPLE_CAP);
  const rippleStartR = new Float32Array(RIPPLE_CAP);
  const rippleMaxR = new Float32Array(RIPPLE_CAP);
  rippleLife.fill(1);
  rippleAge.fill(2);
  let rippleCursor = 0;
  for (let i = 0; i < RIPPLE_CAP; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xdcf5ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(rippleGeo, mat);
    m.visible = false;
    m.renderOrder = 9;
    rippleMeshes.push(m);
    rippleMats.push(mat);
    group.add(m);
  }

  // Pooled 3D expanding combat shockwave / block spark rings (max 8 active, zero GC)
  const IMPACT_RING_CAP = 8;
  const impactRingGeo = new THREE.RingGeometry(0.76, 1.0, 28);
  const impactRingMeshes: THREE.Mesh[] = [];
  const impactRingMats: THREE.MeshBasicMaterial[] = [];
  const impactRingAge = new Float32Array(IMPACT_RING_CAP);
  const impactRingLife = new Float32Array(IMPACT_RING_CAP);
  const impactRingMaxR = new Float32Array(IMPACT_RING_CAP);
  const impactRingHoriz = new Uint8Array(IMPACT_RING_CAP);
  impactRingLife.fill(1);
  impactRingAge.fill(2);
  let impactRingCursor = 0;
  for (let i = 0; i < IMPACT_RING_CAP; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(impactRingGeo, mat);
    m.visible = false;
    m.renderOrder = 15;
    impactRingMeshes.push(m);
    impactRingMats.push(mat);
    group.add(m);
  }

  group.add(puffPool.points, dropletPool.points, suitDripPool.points, sparkPool.points, streakPool.mesh);

  let particleScale = initialParticleScale;
  let windAccum = 0;
  let skimAccum = 0;
  let downwashAccum = 0;

  // Scratch math objects (zero per-frame GC)
  const _axisX = new THREE.Vector3();
  const _axisY = new THREE.Vector3();
  const _axisZ = new THREE.Vector3();
  const _toCam = new THREE.Vector3();
  const _mat = new THREE.Matrix4();
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const _col = new THREE.Color();

  const scaleCount = (base: number, minOne = true): number =>
    computeScaledParticleCount(base, particleScale, minOne);

  const emitWindStreaks: AAAParticleSystem['emitWindStreaks'] = (
    playerX,
    playerY,
    playerZ,
    velX,
    velY,
    velZ,
    camX,
    camY,
    camZ,
    speedKmh,
    dt,
  ) => {
    const intensity = computeWindStreakIntensity(speedKmh);
    if (intensity <= 0 || particleScale <= 0) return;

    const rate = (28 + intensity * 68) * particleScale;
    windAccum += rate * dt;
    const count = Math.min(10, Math.floor(windAccum));
    if (count <= 0) return;
    windAccum -= count;

    const spd = Math.max(1, Math.hypot(velX, velY, velZ));
    const dirX = velX / spd;
    const dirY = velY / spd;
    const dirZ = velZ / spd;
    // Perpendicular basis around flight vector for peripheral airflow ribbons
    const perpLen = Math.hypot(dirZ, dirX);
    const rx = perpLen > 0.001 ? -dirZ / perpLen : 1;
    const rz = perpLen > 0.001 ? dirX / perpLen : 0;

    for (let i = 0; i < count; i++) {
      const peripheral = i % 2 === 0;
      const angle = Math.random() * Math.PI * 2;
      const radialDist = peripheral ? 2.4 + Math.random() * 5.8 : 0.9 + Math.random() * 2.5;
      const forwardLead = peripheral ? 5 + Math.random() * 12 : 1.5 + Math.random() * 6;

      const ox = (peripheral ? camX * 0.45 + playerX * 0.55 : playerX) + dirX * forwardLead;
      const oy = (peripheral ? camY * 0.45 + (playerY + 1.4) * 0.55 : playerY + 1.4) + dirY * forwardLead;
      const oz = (peripheral ? camZ * 0.45 + playerZ * 0.55 : playerZ) + dirZ * forwardLead;

      const cosA = Math.cos(angle) * radialDist;
      const sinA = Math.sin(angle) * radialDist;

      const sx = ox + rx * cosA;
      const sy = oy + sinA * 0.72;
      const sz = oz + rz * cosA;

      const streakSpeed = spd * (0.65 + Math.random() * 0.35);
      const len = 5.5 + intensity * 9.5 + Math.random() * 3.0;
      const width = 0.16 + intensity * 0.16;
      const alphaTone = 0.42 + intensity * 0.48;

      spawnStreak(
        streakPool,
        sx,
        sy,
        sz,
        -dirX * streakSpeed,
        -dirY * streakSpeed,
        -dirZ * streakSpeed,
        len,
        width,
        alphaTone * 0.92,
        alphaTone * 0.97,
        alphaTone * 1.05,
        0.22 + Math.random() * 0.18,
        0,
        0.8,
      );
    }
  };

  const emitBrakingSparks: AAAParticleSystem['emitBrakingSparks'] = (
    x,
    y,
    z,
    dirX,
    dirZ,
    intensity = 1.0,
  ) => {
    const sparkCount = scaleCount(Math.round(6 * intensity), true);
    const dustCount = scaleCount(Math.round(3 * intensity), true);
    const len = Math.max(0.001, Math.hypot(dirX, dirZ));
    const bx = dirX / len;
    const bz = dirZ / len;
    const px = -bz;
    const pz = bx;

    for (let i = 0; i < sparkCount; i++) {
      const side = (Math.random() - 0.5) * 1.4;
      const spraySpeed = 11 + Math.random() * 19 * intensity;
      const spread = (Math.random() - 0.5) * 7.5;
      const vx = bx * spraySpeed + px * spread;
      const vy = 2.6 + Math.random() * 7.2;
      const vz = bz * spraySpeed + pz * spread;
      const hot = Math.random();

      // Blazing elongated spark streak
      spawnStreak(
        streakPool,
        x + px * side * 0.45,
        y + 0.08 + Math.random() * 0.22,
        z + pz * side * 0.45,
        vx,
        vy,
        vz,
        1.35 + Math.random() * 1.9,
        0.11 + Math.random() * 0.08,
        1.0,
        0.6 + hot * 0.36,
        0.14 + hot * 0.34,
        0.26 + Math.random() * 0.3,
        24,
        1.1,
      );

      // Glowing ember dot companion
      spawnPointParticle(
        sparkPool,
        x + px * side * 0.45,
        y + 0.1,
        z + pz * side * 0.45,
        vx * 0.9,
        vy * 1.05,
        vz * 0.9,
        1.0,
        0.68 + hot * 0.3,
        0.18 + hot * 0.26,
        0.52 + Math.random() * 0.36,
        0.1,
        0.98,
        0.32 + Math.random() * 0.34,
        22,
        1.2,
        0,
        0.05,
      );
    }

    for (let i = 0; i < dustCount; i++) {
      const side = (Math.random() - 0.5) * 1.6;
      spawnPointParticle(
        puffPool,
        x + px * side * 0.5,
        y + 0.2,
        z + pz * side * 0.5,
        bx * (3 + Math.random() * 5) + px * (Math.random() - 0.5) * 3,
        0.9 + Math.random() * 1.8,
        bz * (3 + Math.random() * 5) + pz * (Math.random() - 0.5) * 3,
        0.82,
        0.79,
        0.74,
        1.2,
        3.4 + Math.random() * 1.4,
        0.36,
        0.65 + Math.random() * 0.45,
        -0.6,
        2.1,
        (Math.random() - 0.5) * 1.6,
        0.16,
      );
    }
  };

  const emitHardLandingDust: AAAParticleSystem['emitHardLandingDust'] = (x, y, z, impactSpeed) => {
    const heavy = impactSpeed >= 18;
    const ringCount = scaleCount(heavy ? 18 : 10, true);
    const speedBase = heavy ? 8.5 : 4.6;

    for (let i = 0; i < ringCount; i++) {
      const ang = (i / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = speedBase * (0.65 + Math.random() * 0.55);
      const tone = 0.76 + Math.random() * 0.14;
      spawnPointParticle(
        puffPool,
        x + Math.cos(ang) * 0.45,
        y + 0.18,
        z + Math.sin(ang) * 0.45,
        Math.cos(ang) * spd,
        0.8 + Math.random() * (heavy ? 2.4 : 1.1),
        Math.sin(ang) * spd,
        tone,
        tone * 0.96,
        tone * 0.9,
        heavy ? 1.4 : 0.95,
        heavy ? 4.8 + Math.random() * 1.8 : 2.6 + Math.random() * 1.0,
        heavy ? 0.46 : 0.3,
        heavy ? 0.75 + Math.random() * 0.45 : 0.48 + Math.random() * 0.25,
        -0.5,
        2.6,
        (Math.random() - 0.5) * 1.8,
        0.1,
      );
    }

    if (heavy) {
      const embers = scaleCount(8, true);
      for (let i = 0; i < embers; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 6 + Math.random() * 10;
        spawnPointParticle(
          sparkPool,
          x,
          y + 0.15,
          z,
          Math.cos(ang) * spd,
          2.5 + Math.random() * 5,
          Math.sin(ang) * spd,
          1.0,
          0.76,
          0.32,
          0.32,
          0.08,
          0.85,
          0.32 + Math.random() * 0.22,
          20,
          1.5,
          0,
          0.05,
        );
      }
    }
  };

  const emitTakeoffDust: AAAParticleSystem['emitTakeoffDust'] = (x, y, z, isAirZip = false) => {
    const count = scaleCount(isAirZip ? 8 : 5, true);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (isAirZip ? 5.5 : 3.2) * (0.5 + Math.random() * 0.6);
      spawnPointParticle(
        isAirZip ? dropletPool : puffPool,
        x + Math.cos(ang) * 0.3,
        y + (isAirZip ? 0.2 : 0.15),
        z + Math.sin(ang) * 0.3,
        Math.cos(ang) * spd,
        (isAirZip ? -1.2 : 0.8) + Math.random() * 1.4,
        Math.sin(ang) * spd,
        isAirZip ? 0.92 : 0.82,
        isAirZip ? 0.97 : 0.8,
        isAirZip ? 1.0 : 0.76,
        isAirZip ? 0.55 : 0.8,
        isAirZip ? 1.65 : 2.1,
        isAirZip ? 0.42 : 0.26,
        0.34 + Math.random() * 0.22,
        isAirZip ? 0.8 : -0.3,
        2.8,
        (Math.random() - 0.5) * 2.0,
        0.1,
      );
    }
  };

  const emitWebBurst: AAAParticleSystem['emitWebBurst'] = (x, y, z, isAnchor = false) => {
    const count = scaleCount(isAnchor ? 12 : 7, true);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.35) * Math.PI * 0.6;
      const spd = (isAnchor ? 6.5 : 4.2) * (0.45 + Math.random() * 0.75);
      const cx = Math.cos(elev) * Math.cos(ang) * spd;
      const cy = Math.sin(elev) * spd;
      const cz = Math.cos(elev) * Math.sin(ang) * spd;

      spawnPointParticle(
        dropletPool,
        x,
        y,
        z,
        cx,
        cy,
        cz,
        0.94,
        0.98,
        1.0,
        isAnchor ? 0.42 : 0.28,
        isAnchor ? 1.35 : 0.9,
        isAnchor ? 0.72 : 0.58,
        0.24 + Math.random() * 0.2,
        3.5,
        3.2,
        (Math.random() - 0.5) * 3.0,
        0.08,
      );
    }

    // Soft white silk mist puff
    const mistCount = scaleCount(isAnchor ? 3 : 2, true);
    for (let i = 0; i < mistCount; i++) {
      spawnPointParticle(
        puffPool,
        x + (Math.random() - 0.5) * 0.3,
        y + (Math.random() - 0.5) * 0.3,
        z + (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 2.5,
        (Math.random() - 0.5) * 2.5,
        (Math.random() - 0.5) * 2.5,
        0.92,
        0.96,
        1.0,
        0.6,
        isAnchor ? 2.2 : 1.35,
        0.36,
        0.3 + Math.random() * 0.16,
        0,
        3.4,
        (Math.random() - 0.5) * 2.0,
        0.08,
      );
    }
  };

  const emitWaterRipple: AAAParticleSystem['emitWaterRipple'] = (
    x,
    z,
    startRadius = 0.48,
    maxRadius = 3.4,
    surfaceY = 0.08,
  ) => {
    if (particleScale <= 0) return;
    const idx = rippleCursor;
    rippleCursor = (idx + 1) % RIPPLE_CAP;
    rippleAge[idx] = 0;
    rippleLife[idx] = 0.95 + Math.random() * 0.45;
    rippleStartR[idx] = startRadius;
    rippleMaxR[idx] = maxRadius;
    const m = rippleMeshes[idx];
    m.position.set(x, surfaceY + 0.02, z);
    m.scale.setScalar(startRadius);
    m.visible = true;
    rippleMats[idx].opacity = 0.28;
  };

  const emitSuitDrip: AAAParticleSystem['emitSuitDrip'] = (
    x,
    y,
    z,
    velX = 0,
    velZ = 0,
  ) => {
    if (particleScale <= 0) return;
    spawnPointParticle(
      suitDripPool,
      x,
      y,
      z,
      velX * 0.18 + (Math.random() - 0.5) * 0.35,
      -0.4 - Math.random() * 0.8,
      velZ * 0.18 + (Math.random() - 0.5) * 0.35,
      0.84,
      0.95,
      1.0,
      0.08 + Math.random() * 0.05,
      0.06,
      0.58,
      0.42 + Math.random() * 0.28,
      14.5,
      0.4,
      0,
      0.04,
    );
  };

  const emitImpactRing: AAAParticleSystem['emitImpactRing'] = (
    x,
    y,
    z,
    colorHex,
    maxRadius = 5.5,
    durationSec = 0.36,
    horizontal = false,
  ) => {
    const idx = impactRingCursor;
    impactRingCursor = (idx + 1) % IMPACT_RING_CAP;
    impactRingAge[idx] = 0;
    impactRingLife[idx] = Math.max(0.14, durationSec);
    impactRingMaxR[idx] = maxRadius;
    impactRingHoriz[idx] = horizontal ? 1 : 0;
    const m = impactRingMeshes[idx];
    m.position.set(x, y, z);
    m.scale.setScalar(0.35);
    if (horizontal) {
      m.rotation.set(-Math.PI / 2, 0, 0);
    }
    impactRingMats[idx].color.set(colorHex);
    impactRingMats[idx].opacity = 0.85;
    m.visible = true;
  };

  const emitWaterSplash: AAAParticleSystem['emitWaterSplash'] = (x, y, z, strength = 1.0) => {
    const s = Math.max(0.35, Math.min(1.6, strength));
    // Spawn 2 staggered flat concentric surface ripple rings (replaces blocky white circle puffs!)
    emitWaterRipple(x, z, 0.42, 2.8 + s * 1.4, y);
    emitWaterRipple(x, z, 0.22, 1.8 + s * 0.9, y);

    // Fine crisp translucent water droplets with clean gravity arcs (max 40 pooled)
    const droplets = Math.min(18, scaleCount(Math.round(14 * s), true));
    for (let i = 0; i < droplets; i++) {
      const ang = Math.random() * Math.PI * 2;
      const outSpd = (2.4 + Math.random() * 5.2) * s;
      const upSpd = (3.8 + Math.random() * 6.2) * s;
      const bright = Math.random();
      spawnPointParticle(
        dropletPool,
        x + Math.cos(ang) * 0.35,
        y + 0.08,
        z + Math.sin(ang) * 0.35,
        Math.cos(ang) * outSpd,
        upSpd,
        Math.sin(ang) * outSpd,
        0.82 + bright * 0.16,
        0.95 + bright * 0.05,
        1.0,
        0.13 + Math.random() * 0.12,
        0.1 + Math.random() * 0.08,
        0.62,
        0.38 + Math.random() * 0.32,
        18.5,
        0.75,
        (Math.random() - 0.5) * 1.8,
        0.04,
      );
    }
  };

  const emitWaterSkimSpray: AAAParticleSystem['emitWaterSkimSpray'] = (
    x,
    surfaceY,
    z,
    velX,
    velZ,
    heightAboveWater,
    dt,
  ) => {
    if (heightAboveWater < 0 || heightAboveWater > 6.2 || particleScale <= 0) return;
    const horizSpeed = Math.hypot(velX, velZ);
    if (horizSpeed < 8) return;

    const proximity = 1 - heightAboveWater / 6.2;
    const rate = (16 + proximity * 28) * particleScale;
    skimAccum += rate * dt;
    const count = Math.min(4, Math.floor(skimAccum));
    if (count <= 0) return;
    skimAccum -= count;

    const dirX = velX / horizSpeed;
    const dirZ = velZ / horizSpeed;
    const sideX = -dirZ;
    const sideZ = dirX;

    // Subtle concentric wake ripple beneath low skim
    emitWaterRipple(x, z, 0.55, 2.8 + proximity * 1.4, surfaceY);

    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const spread = (1.4 + Math.random() * 3.4) * side;
      spawnPointParticle(
        dropletPool,
        x + sideX * side * (0.35 + Math.random() * 0.6),
        surfaceY + 0.08,
        z + sideZ * side * (0.35 + Math.random() * 0.6),
        -dirX * (horizSpeed * 0.2) + sideX * spread,
        2.0 + Math.random() * (3.4 * proximity + 1.2),
        -dirZ * (horizSpeed * 0.2) + sideZ * spread,
        0.84,
        0.96,
        1.0,
        0.12 + Math.random() * 0.1,
        0.14,
        0.58 * (0.45 + proximity * 0.55),
        0.34 + Math.random() * 0.22,
        14.5,
        1.1,
        (Math.random() - 0.5) * 1.6,
        0.05,
      );
    }
  };

  const emitCombatHit: AAAParticleSystem['emitCombatHit'] = (
    x,
    y,
    z,
    heavy = false,
    accentHex = 0xffb347,
  ) => {
    _col.set(accentHex);
    const sparkCount = scaleCount(heavy ? 14 : 8, true);
    const dustCount = scaleCount(heavy ? 5 : 3, true);

    for (let i = 0; i < sparkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.3) * Math.PI * 0.65;
      const spd = (heavy ? 12 : 8) + Math.random() * (heavy ? 14 : 9);
      const vx = Math.cos(elev) * Math.cos(ang) * spd;
      const vy = Math.sin(elev) * spd + 2.0;
      const vz = Math.cos(elev) * Math.sin(ang) * spd;

      spawnStreak(
        streakPool,
        x,
        y,
        z,
        vx,
        vy,
        vz,
        heavy ? 1.4 + Math.random() * 1.2 : 0.85 + Math.random() * 0.75,
        heavy ? 0.11 : 0.08,
        Math.min(1, _col.r * 0.55 + 0.45),
        Math.min(1, _col.g * 0.55 + 0.35),
        Math.min(1, _col.b * 0.55 + 0.18),
        0.18 + Math.random() * 0.18,
        16,
        2.2,
      );

      spawnPointParticle(
        sparkPool,
        x,
        y,
        z,
        vx * 0.8,
        vy * 0.9,
        vz * 0.8,
        Math.min(1, _col.r * 0.6 + 0.4),
        Math.min(1, _col.g * 0.6 + 0.32),
        Math.min(1, _col.b * 0.6 + 0.14),
        heavy ? 0.55 : 0.38,
        0.08,
        0.95,
        0.24 + Math.random() * 0.2,
        14,
        2.0,
        0,
        0.05,
      );
    }

    for (let i = 0; i < dustCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 4.5;
      spawnPointParticle(
        puffPool,
        x,
        y,
        z,
        Math.cos(ang) * spd,
        (Math.random() - 0.3) * 2.5,
        Math.sin(ang) * spd,
        0.86,
        0.84,
        0.8,
        0.85,
        heavy ? 3.2 : 2.1,
        0.34,
        0.38 + Math.random() * 0.22,
        0,
        2.8,
        (Math.random() - 0.5) * 2.0,
        0.1,
      );
    }
  };

  const emitTireSmoke: AAAParticleSystem['emitTireSmoke'] = (
    x,
    y,
    z,
    velX,
    velY,
    velZ,
    count = 10,
  ) => {
    const n = scaleCount(count, true);
    for (let i = 0; i < n; i++) {
      const tone = 0.88 + Math.random() * 0.1;
      spawnPointParticle(
        puffPool,
        x + (Math.random() - 0.5) * 1.4,
        y + Math.random() * 0.35,
        z + (Math.random() - 0.5) * 1.4,
        velX + (Math.random() - 0.5) * 4.5,
        velY + 0.6 + Math.random() * 1.8,
        velZ + (Math.random() - 0.5) * 4.5,
        tone,
        tone,
        tone * 1.02,
        1.6 + Math.random() * 0.9,
        5.8 + Math.random() * 2.6,
        0.48,
        0.95 + Math.random() * 0.75,
        -0.7,
        1.8,
        (Math.random() - 0.5) * 1.2,
        0.12,
      );
    }
  };

  const emitContrail: AAAParticleSystem['emitContrail'] = (x, y, z, scale = 1.0) => {
    if (particleScale <= 0) return;
    spawnPointParticle(
      puffPool,
      x,
      y,
      z,
      (Math.random() - 0.5) * 0.8,
      (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 0.8,
      0.95,
      0.97,
      1.0,
      1.8 * scale,
      7.4 * scale,
      0.24 * Math.min(1, 0.5 + particleScale * 0.5),
      2.8 + Math.random() * 1.4,
      -0.12,
      0.6,
      (Math.random() - 0.5) * 0.4,
      0.16,
    );
  };

  const emitRotorDownwash: AAAParticleSystem['emitRotorDownwash'] = (
    x,
    groundY,
    z,
    heightAboveGround,
    dt,
  ) => {
    if (heightAboveGround < 0 || heightAboveGround > 18 || particleScale <= 0) return;
    const strength = 1 - heightAboveGround / 18;
    const rate = (12 + strength * 26) * particleScale;
    downwashAccum += rate * dt;
    const count = Math.min(5, Math.floor(downwashAccum));
    if (count <= 0) return;
    downwashAccum -= count;

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const startR = 1.4 + Math.random() * 2.6;
      const outSpd = 6.5 + strength * 9.5 + Math.random() * 3.5;
      const tone = 0.72 + Math.random() * 0.14;
      spawnPointParticle(
        puffPool,
        x + Math.cos(ang) * startR,
        groundY + 0.25,
        z + Math.sin(ang) * startR,
        Math.cos(ang) * outSpd,
        0.5 + Math.random() * 1.4,
        Math.sin(ang) * outSpd,
        tone,
        tone * 0.94,
        tone * 0.84,
        1.4,
        4.6 + Math.random() * 1.8,
        0.34 * (0.35 + strength * 0.65),
        0.65 + Math.random() * 0.4,
        -0.4,
        2.2,
        (Math.random() - 0.5) * 1.6,
        0.16,
      );
    }
  };

  const emitHeliSmoke: AAAParticleSystem['emitHeliSmoke'] = (x, y, z) => {
    const count = scaleCount(2, true);
    for (let i = 0; i < count; i++) {
      const shade = 0.16 + Math.random() * 0.14;
      spawnPointParticle(
        puffPool,
        x + (Math.random() - 0.5) * 0.9,
        y + (Math.random() - 0.5) * 0.8,
        z + (Math.random() - 0.5) * 0.9,
        (Math.random() - 0.5) * 3.2,
        2.4 + Math.random() * 2.8,
        (Math.random() - 0.5) * 3.2,
        shade,
        shade * 1.02,
        shade * 1.08,
        2.0 + Math.random() * 0.8,
        7.5 + Math.random() * 2.5,
        0.68,
        1.3 + Math.random() * 0.9,
        -2.2,
        0.9,
        (Math.random() - 0.5) * 1.4,
        0.14,
      );
    }
  };

  const emitHeliSpark: AAAParticleSystem['emitHeliSpark'] = (x, y, z) => {
    const count = scaleCount(3, true);
    for (let i = 0; i < count; i++) {
      const vx = (Math.random() - 0.5) * 18;
      const vy = 2 + Math.random() * 8;
      const vz = (Math.random() - 0.5) * 18;
      spawnStreak(
        streakPool,
        x,
        y,
        z,
        vx,
        vy,
        vz,
        1.1 + Math.random() * 0.9,
        0.09,
        1.0,
        0.74,
        0.24,
        0.28 + Math.random() * 0.24,
        22,
        1.1,
      );
      spawnPointParticle(
        sparkPool,
        x,
        y,
        z,
        vx * 0.85,
        vy,
        vz * 0.85,
        1.0,
        0.78,
        0.28,
        0.52,
        0.12,
        0.96,
        0.35 + Math.random() * 0.25,
        22,
        1.0,
        0,
        0.05,
      );
    }
  };

  const emitExplosion: AAAParticleSystem['emitExplosion'] = (x, y, z) => {
    const smokeCount = scaleCount(34, true);
    const sparkCount = scaleCount(32, true);

    // Billowing volumetric fire-lit smoke plume
    for (let i = 0; i < smokeCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 14;
      const fireLit = i < smokeCount * 0.35;
      const shade = 0.14 + Math.random() * 0.14;
      spawnPointParticle(
        puffPool,
        x + (Math.random() - 0.5) * 2.4,
        y + 1.5 + Math.random() * 2.0,
        z + (Math.random() - 0.5) * 2.4,
        Math.cos(ang) * spd,
        5 + Math.random() * 12,
        Math.sin(ang) * spd,
        fireLit ? 0.98 : shade,
        fireLit ? 0.44 + Math.random() * 0.2 : shade * 1.02,
        fireLit ? 0.1 : shade * 1.06,
        fireLit ? 3.5 : 3.2,
        fireLit ? 10.5 : 14.5 + Math.random() * 4.5,
        fireLit ? 0.72 : 0.76,
        fireLit ? 0.7 + Math.random() * 0.45 : 2.0 + Math.random() * 1.4,
        -2.8,
        1.1,
        (Math.random() - 0.5) * 1.6,
        0.1,
      );
    }

    // Blazing explosive spark streaks + glowing embers
    for (let i = 0; i < sparkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = Math.random() * Math.PI * 0.48;
      const spd = 14 + Math.random() * 34;
      const vx = Math.cos(elev) * Math.cos(ang) * spd;
      const vy = Math.sin(elev) * spd + 6;
      const vz = Math.cos(elev) * Math.sin(ang) * spd;
      const hot = Math.random();

      spawnStreak(
        streakPool,
        x,
        y + 1.6,
        z,
        vx,
        vy,
        vz,
        2.2 + Math.random() * 2.4,
        0.14 + Math.random() * 0.08,
        1.0,
        0.55 + hot * 0.4,
        0.12 + hot * 0.22,
        0.55 + Math.random() * 0.65,
        28,
        0.9,
      );

      spawnPointParticle(
        sparkPool,
        x,
        y + 1.6,
        z,
        vx * 0.85,
        vy * 0.9,
        vz * 0.85,
        1.0,
        0.62 + hot * 0.34,
        0.14 + hot * 0.24,
        0.95 + Math.random() * 0.55,
        0.16,
        1.0,
        0.75 + Math.random() * 0.7,
        26,
        0.85,
        0,
        0.04,
      );
    }
  };

  const emitMagicPuff: AAAParticleSystem['emitMagicPuff'] = (x, y, z, colorHex) => {
    _col.set(colorHex);
    const puffs = scaleCount(8, true);
    const sparks = scaleCount(6, true);

    for (let i = 0; i < puffs; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 5.0;
      spawnPointParticle(
        puffPool,
        x + (Math.random() - 0.5) * 0.8,
        y + (Math.random() - 0.5) * 0.8,
        z + (Math.random() - 0.5) * 0.8,
        Math.cos(ang) * spd,
        0.8 + Math.random() * 3.0,
        Math.sin(ang) * spd,
        _col.r,
        _col.g,
        _col.b,
        1.6,
        4.6 + Math.random() * 1.5,
        0.56,
        0.55 + Math.random() * 0.3,
        -0.8,
        2.2,
        (Math.random() - 0.5) * 2.2,
        0.12,
      );
    }
    for (let i = 0; i < sparks; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 4.0 + Math.random() * 7.5;
      spawnPointParticle(
        sparkPool,
        x,
        y,
        z,
        Math.cos(ang) * spd,
        1.5 + Math.random() * 4.5,
        Math.sin(ang) * spd,
        Math.min(1, _col.r + 0.35),
        Math.min(1, _col.g + 0.35),
        Math.min(1, _col.b + 0.35),
        0.55,
        0.1,
        0.92,
        0.38 + Math.random() * 0.25,
        8,
        1.8,
        0,
        0.06,
      );
    }
  };

  const updateStreaks = (dt: number, cameraPos: THREE.Vector3): void => {
    let active = 0;
    let dirty = false;

    for (let i = 0; i < streakPool.capacity; i++) {
      const a = streakPool.age[i];
      const l = streakPool.life[i];
      if (a >= l) continue;

      dirty = true;
      const nextAge = a + dt;
      streakPool.age[i] = nextAge;
      if (nextAge >= l) {
        streakPool.mesh.setMatrixAt(i, _zeroMat);
        continue;
      }

      active++;
      const damp = Math.max(0, 1 - streakPool.drag[i] * dt);
      streakPool.vx[i] *= damp;
      streakPool.vy[i] = (streakPool.vy[i] - streakPool.gravity[i] * dt) * damp;
      streakPool.vz[i] *= damp;

      streakPool.px[i] += streakPool.vx[i] * dt;
      streakPool.py[i] += streakPool.vy[i] * dt;
      streakPool.pz[i] += streakPool.vz[i] * dt;

      if (streakPool.gravity[i] > 12 && streakPool.py[i] < 0.08) {
        streakPool.py[i] = 0.08;
        streakPool.vy[i] = Math.abs(streakPool.vy[i]) * 0.32;
        streakPool.vx[i] *= 0.72;
        streakPool.vz[i] *= 0.72;
      }

      const t = nextAge / l;
      const fade = Math.min(1, t / 0.14) * (1 - t);
      const len = streakPool.length[i] * (0.45 + 0.55 * (1 - t * 0.5));
      const wid = streakPool.width[i] * (0.65 + 0.35 * (1 - t));

      // Align local X axis along 3D velocity vector and billboard local Y perpendicular to camera view
      _axisX.set(streakPool.vx[i], streakPool.vy[i], streakPool.vz[i]);
      if (_axisX.lengthSq() < 1e-5) {
        _axisX.set(1, 0, 0);
      } else {
        _axisX.normalize();
      }
      _toCam.set(
        cameraPos.x - streakPool.px[i],
        cameraPos.y - streakPool.py[i],
        cameraPos.z - streakPool.pz[i],
      );
      if (_toCam.lengthSq() < 1e-5) {
        _toCam.set(0, 1, 0);
      } else {
        _toCam.normalize();
      }

      _axisY.crossVectors(_toCam, _axisX);
      if (_axisY.lengthSq() < 1e-5) {
        _axisY.set(0, 1, 0);
      } else {
        _axisY.normalize();
      }
      _axisZ.crossVectors(_axisX, _axisY).normalize();

      const me = _mat.elements;
      me[0] = _axisX.x * len;
      me[1] = _axisX.y * len;
      me[2] = _axisX.z * len;
      me[3] = 0;
      me[4] = _axisY.x * wid;
      me[5] = _axisY.y * wid;
      me[6] = _axisY.z * wid;
      me[7] = 0;
      me[8] = _axisZ.x;
      me[9] = _axisZ.y;
      me[10] = _axisZ.z;
      me[11] = 0;
      me[12] = streakPool.px[i];
      me[13] = streakPool.py[i];
      me[14] = streakPool.pz[i];
      me[15] = 1;

      streakPool.mesh.setMatrixAt(i, _mat);
      _col.setRGB(
        streakPool.baseR[i] * fade,
        streakPool.baseG[i] * fade,
        streakPool.baseB[i] * fade,
      );
      streakPool.mesh.setColorAt(i, _col);
    }

    streakPool.activeCount = active;
    if (dirty) {
      streakPool.mesh.instanceMatrix.needsUpdate = true;
      if (streakPool.mesh.instanceColor) streakPool.mesh.instanceColor.needsUpdate = true;
    }
  };

  const update: AAAParticleSystem['update'] = (dt, cameraPos, viewportHeight = 900) => {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    const pointScale = Math.max(260, viewportHeight * 0.62);
    updatePointRingPool(puffPool, safeDt, pointScale);
    updatePointRingPool(dropletPool, safeDt, pointScale);
    updatePointRingPool(suitDripPool, safeDt, pointScale);
    updatePointRingPool(sparkPool, safeDt, pointScale);
    updateStreaks(safeDt, cameraPos);

    // Update pooled concentric water surface ripple rings
    for (let i = 0; i < RIPPLE_CAP; i++) {
      const a = rippleAge[i];
      const l = rippleLife[i];
      if (a >= l) continue;
      const nextAge = a + safeDt;
      rippleAge[i] = nextAge;
      const m = rippleMeshes[i];
      if (nextAge >= l) {
        m.visible = false;
        rippleMats[i].opacity = 0;
        continue;
      }
      const t = nextAge / l;
      const easeOut = 1 - (1 - t) * (1 - t);
      const radius = rippleStartR[i] + (rippleMaxR[i] - rippleStartR[i]) * easeOut;
      m.scale.setScalar(radius);
      rippleMats[i].opacity = 0.28 * (1 - t);
    }

    // Update pooled combat shockwave & block spark rings
    for (let i = 0; i < IMPACT_RING_CAP; i++) {
      const a = impactRingAge[i];
      const l = impactRingLife[i];
      if (a >= l) continue;
      const nextAge = a + safeDt;
      impactRingAge[i] = nextAge;
      const m = impactRingMeshes[i];
      if (nextAge >= l) {
        m.visible = false;
        impactRingMats[i].opacity = 0;
        continue;
      }
      const t = nextAge / l;
      const easeOut = 1 - (1 - t) * (1 - t);
      m.scale.setScalar(0.35 + impactRingMaxR[i] * easeOut);
      if (impactRingHoriz[i] === 0) {
        m.lookAt(cameraPos);
      }
      impactRingMats[i].opacity = 0.85 * (1 - t);
    }
  };

  const dispose = (): void => {
    puffPool.geometry.dispose();
    puffPool.material.dispose();
    dropletPool.geometry.dispose();
    dropletPool.material.dispose();
    suitDripPool.geometry.dispose();
    suitDripPool.material.dispose();
    sparkPool.geometry.dispose();
    sparkPool.material.dispose();
    streakPool.geometry.dispose();
    streakPool.material.dispose();
    streakPool.mesh.dispose();
    rippleGeo.dispose();
    for (let i = 0; i < rippleMats.length; i++) rippleMats[i].dispose();
    impactRingGeo.dispose();
    for (let i = 0; i < impactRingMats.length; i++) impactRingMats[i].dispose();
    textures.dispose();
    group.clear();
  };

  return {
    group,
    textures,
    setParticleScale: (scale: number) => {
      particleScale = Math.max(0, Math.min(1.5, scale));
    },
    getParticleScale: () => particleScale,
    getStats: () => ({
      activePuffs: puffPool.activeCount,
      activeSparks: sparkPool.activeCount,
      activeDroplets: dropletPool.activeCount + suitDripPool.activeCount,
      activeStreaks: streakPool.activeCount,
      totalActive:
        puffPool.activeCount +
        sparkPool.activeCount +
        dropletPool.activeCount +
        suitDripPool.activeCount +
        streakPool.activeCount,
      particleScale,
    }),
    emitWindStreaks,
    emitBrakingSparks,
    emitHardLandingDust,
    emitTakeoffDust,
    emitWebBurst,
    emitWaterSplash,
    emitWaterRipple,
    emitSuitDrip,
    emitWaterSkimSpray,
    emitCombatHit,
    emitImpactRing,
    emitTireSmoke,
    emitContrail,
    emitRotorDownwash,
    emitHeliSmoke,
    emitHeliSpark,
    emitExplosion,
    emitMagicPuff,
    update,
    dispose,
  };
}
