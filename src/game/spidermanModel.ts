import * as THREE from 'three';
import { DEFAULT_SKIN_ID, getSkinById } from './skins';
import type { PlayerSimState, SkinId } from './types';

export interface SpiderManRig {
  root: THREE.Group;
  leftHandTip: THREE.Object3D;
  rightHandTip: THREE.Object3D;
  setSkin: (skinId: SkinId) => void;
  getSkin: () => SkinId;
  updatePose: (state: PlayerSimState, simTime: number, dt: number) => void;
  dispose: () => void;
}

const HERO_SCALE = 1.92;

interface SuitTextureBundle {
  torsoMap: THREE.CanvasTexture;
  torsoEmissive: THREE.CanvasTexture;
  limbMap: THREE.CanvasTexture;
  limbEmissive: THREE.CanvasTexture;
  headMap: THREE.CanvasTexture | null;
  webAccentMap: THREE.CanvasTexture | null;
}

function drawScallopedWebGrid(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
  colStep = 26,
  rowStep = 26,
  lineWidth = 2.2,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  ctx.strokeStyle = '#111218';
  ctx.lineWidth = lineWidth;
  for (let x = x0; x <= x0 + w; x += colStep) {
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y0 + h);
    ctx.stroke();
  }
  for (let y = y0; y <= y0 + h; y += rowStep) {
    for (let x = x0; x < x0 + w; x += colStep) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + colStep * 0.5, y + rowStep * 0.28, x + colStep, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawClassicSpiderEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string,
  scale: number,
  outline?: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 10;
  }
  ctx.fillStyle = color;

  // Cephalothorax + sleek pointed abdomen
  ctx.beginPath();
  ctx.ellipse(0, -18, 9.5, 11.5, 0, 0, Math.PI * 2);
  ctx.ellipse(0, 14, 14, 24, 0, 0, Math.PI * 2);
  if (outline) ctx.stroke();
  ctx.fill();

  // 8 crisp angular comic spider legs
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6.2;
  const legs: Array<[number, number, number, number, number, number]> = [
    [-6, -12, -26, -34, -32, -62],
    [-8, -5, -36, -18, -46, -46],
    [-8, 5, -38, 16, -42, 48],
    [-6, 13, -28, 36, -24, 66],
  ];
  for (const side of [-1, 1]) {
    for (const [x0, y0, x1, y1, x2, y2] of legs) {
      ctx.beginPath();
      ctx.moveTo(x0 * side, y0);
      ctx.lineTo(x1 * side, y1);
      ctx.lineTo(x2 * side, y2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Generates crisp procedural canvas albedo + emissive textures tailored precisely to each of the
 * 5 skins — featuring the classic crimson-red & cobalt-blue webbed Spider-Man suit as default!
 */
function createSuitTextures(skinId: SkinId): SuitTextureBundle {
  const skin = getSkinById(skinId);

  // --- Torso Canvas (512x512 wrapped cylinder: u=0.5 is Front +Z, u=0.0/1.0 is Back -Z) ---
  const tCanvas = document.createElement('canvas');
  tCanvas.width = 512;
  tCanvas.height = 512;
  const ctx = tCanvas.getContext('2d')!;

  const teCanvas = document.createElement('canvas');
  teCanvas.width = 512;
  teCanvas.height = 512;
  const ectx = teCanvas.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  // Base suit color
  ctx.fillStyle = skinId === 'skyline-runner' ? '#123886' : skin.secondaryColor;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle athletic micro-weave / tactical carbon grain
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 512; y += 10) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const drawFrontBack = (fn: (cx: number, isFront: boolean) => void) => {
    fn(256, true); // Front (+Z in Three.js LatheGeometry / Cylinder UV)
    fn(0, false); // Back seam left
    fn(512, false); // Back seam right
  };

  if (skinId === 'skyline-runner') {
    // Classic Spider-Man Suit: Vibrant crimson-red webbed chest/shoulders/belt + deep cobalt-blue sides
    // + crisp BLACK chest spider emblem & bright RED back spider emblem (matching attached references!)
    const redGrad = ctx.createLinearGradient(0, 0, 0, 512);
    redGrad.addColorStop(0, '#e31e2b');
    redGrad.addColorStop(0.55, '#cc1824');
    redGrad.addColorStop(1, '#ab131e');

    // Upper shoulder yoke
    ctx.fillStyle = redGrad;
    ctx.fillRect(0, 0, 512, 118);
    drawScallopedWebGrid(ctx, 0, 0, 512, 118, 24, 24, 2.2);

    // Classic V-tapered webbed front & back torso panels
    drawFrontBack((cx, isFront) => {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - 118, 95);
      ctx.lineTo(cx + 118, 95);
      ctx.lineTo(cx + 88, 245);
      ctx.lineTo(cx + 66, 445);
      ctx.lineTo(cx, 495);
      ctx.lineTo(cx - 66, 445);
      ctx.lineTo(cx - 88, 245);
      ctx.closePath();
      ctx.fillStyle = redGrad;
      ctx.fill();
      ctx.clip();
      drawScallopedWebGrid(ctx, cx - 122, 92, 244, 410, 24, 26, 2.2);
      ctx.restore();

      // Crisp dark seam outlining red panel against cobalt-blue sides
      ctx.strokeStyle = '#11131a';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(cx - 116, 118);
      ctx.lineTo(cx - 88, 245);
      ctx.lineTo(cx - 66, 445);
      ctx.lineTo(cx, 495);
      ctx.lineTo(cx + 66, 445);
      ctx.lineTo(cx + 88, 245);
      ctx.lineTo(cx + 116, 118);
      ctx.stroke();

      if (isFront) {
        drawClassicSpiderEmblem(ctx, cx, 232, '#0d0f16', 1.12);
      } else {
        // Bold classic bright-red back spider emblem with dark outline
        drawClassicSpiderEmblem(ctx, cx, 242, '#ef2333', 1.28, '#0c0e14');
      }
    });

    // Red webbed waist belt wrap
    ctx.fillStyle = redGrad;
    ctx.fillRect(0, 446, 512, 46);
    drawScallopedWebGrid(ctx, 0, 446, 512, 46, 24, 24, 2.0);
    ctx.fillStyle = '#11131a';
    ctx.fillRect(0, 444, 512, 4);
    ctx.fillRect(0, 490, 512, 4);
  } else if (skinId === 'shadow-vector') {
    // Matte charcoal segmented tactical chest & crimson-red piping matching Reference 2
    drawFrontBack((cx) => {
      ctx.fillStyle = '#2a2f3a';
      ctx.beginPath();
      ctx.moveTo(cx - 95, 50);
      ctx.lineTo(cx + 95, 50);
      ctx.lineTo(cx + 76, 220);
      ctx.lineTo(cx, 285);
      ctx.lineTo(cx - 76, 220);
      ctx.closePath();
      ctx.fill();

      // Crisp crimson tactical seam piping
      ctx.strokeStyle = '#e01e37';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(cx - 110, 45);
      ctx.lineTo(cx - 75, 225);
      ctx.lineTo(cx - 52, 430);
      ctx.moveTo(cx + 110, 45);
      ctx.lineTo(cx + 75, 225);
      ctx.lineTo(cx + 52, 430);
      ctx.stroke();

      // Segmented abdominal armor ribs
      ctx.strokeStyle = '#101319';
      ctx.lineWidth = 6;
      for (const ry of [285, 335, 385]) {
        ctx.beginPath();
        ctx.moveTo(cx - 44, ry);
        ctx.lineTo(cx, ry + 16);
        ctx.lineTo(cx + 44, ry);
        ctx.stroke();
      }
    });
  } else if (skinId === 'aero-striker') {
    // Crimson + cobalt + silver armor plates with glowing cyan Y-energy seams matching Reference 3
    drawFrontBack((cx, isFront) => {
      // Red sculpted upper torso armor
      ctx.fillStyle = '#d4262d';
      ctx.beginPath();
      ctx.moveTo(cx - 112, 10);
      ctx.lineTo(cx + 112, 10);
      ctx.lineTo(cx + 88, 225);
      ctx.lineTo(cx, 275);
      ctx.lineTo(cx - 88, 225);
      ctx.closePath();
      ctx.fill();

      // Crisp silver-white hip/waist armor trim
      ctx.fillStyle = '#dce5f0';
      ctx.fillRect(cx - 120, 430, 240, 26);

      // Glowing cyan-white energy lines on albedo & emissive map!
      const drawGlowPath = (c: CanvasRenderingContext2D, stroke: string, width: number) => {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.lineCap = 'round';
        c.beginPath();
        if (isFront) {
          c.moveTo(cx, 48);
          c.lineTo(cx, 190);
          c.moveTo(cx, 190);
          c.lineTo(cx - 66, 245);
          c.moveTo(cx, 190);
          c.lineTo(cx + 66, 245);
          c.moveTo(cx - 48, 270);
          c.lineTo(cx - 34, 415);
          c.moveTo(cx + 48, 270);
          c.lineTo(cx + 34, 415);
        } else {
          c.moveTo(cx - 56, 95);
          c.lineTo(cx - 18, 175);
          c.lineTo(cx - 58, 255);
          c.moveTo(cx + 56, 95);
          c.lineTo(cx + 18, 175);
          c.lineTo(cx + 58, 255);
          c.moveTo(cx, 220);
          c.lineTo(cx, 410);
        }
        c.stroke();
      };
      drawGlowPath(ctx, '#b8f4ff', 10);
      drawGlowPath(ectx, '#7be8ff', 14);
    });
  } else if (skinId === 'eclipse-pulse') {
    // Glossy obsidian kinetic armor with glowing electric-cyan energy veins matching Reference 4
    drawFrontBack((cx, isFront) => {
      ctx.fillStyle = '#1b2230';
      ctx.beginPath();
      ctx.moveTo(cx - 105, 35);
      ctx.lineTo(cx + 105, 35);
      ctx.lineTo(cx + 80, 240);
      ctx.lineTo(cx, 300);
      ctx.lineTo(cx - 80, 240);
      ctx.closePath();
      ctx.fill();

      const drawPulseVeins = (c: CanvasRenderingContext2D, stroke: string, width: number) => {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.lineCap = 'round';
        c.beginPath();
        if (isFront) {
          // Central chest core vertical pulse bar
          c.moveTo(cx, 95);
          c.lineTo(cx, 185);
          // Shoulder & pec kinetic arcs
          c.moveTo(cx - 98, 72);
          c.lineTo(cx - 52, 165);
          c.lineTo(cx - 84, 245);
          c.moveTo(cx + 98, 72);
          c.lineTo(cx + 52, 165);
          c.lineTo(cx + 84, 245);
          // Ab energy channels
          c.moveTo(cx - 52, 265);
          c.lineTo(cx - 28, 415);
          c.moveTo(cx + 52, 265);
          c.lineTo(cx + 28, 415);
        } else {
          // Iconic glowing cyan back X/wing veins + spine core
          c.moveTo(cx - 82, 90);
          c.lineTo(cx - 26, 185);
          c.lineTo(cx - 64, 295);
          c.moveTo(cx + 82, 90);
          c.lineTo(cx + 26, 185);
          c.lineTo(cx + 64, 295);
          c.moveTo(cx, 200);
          c.lineTo(cx, 390);
        }
        c.stroke();
      };
      drawPulseVeins(ctx, '#67f2ff', 9);
      drawPulseVeins(ectx, '#2ee6ff', 15);
    });
  } else {
    // Solar Apex Armor: Obsidian + brushed-gold nanotech armor plating & glowing amber ribs matching Reference 5
    drawFrontBack((cx) => {
      // Gold collarbone & side rib armor accents
      ctx.fillStyle = '#e2b44b';
      ctx.beginPath();
      ctx.moveTo(cx - 115, 24);
      ctx.lineTo(cx - 32, 85);
      ctx.lineTo(cx - 75, 118);
      ctx.lineTo(cx - 122, 65);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx + 115, 24);
      ctx.lineTo(cx + 32, 85);
      ctx.lineTo(cx + 75, 118);
      ctx.lineTo(cx + 122, 65);
      ctx.closePath();
      ctx.fill();

      // Gold oblique waist plates & belt
      ctx.fillRect(cx - 110, 428, 220, 28);

      // Radiant golden-amber energy seams on ribs
      const drawGoldSeams = (c: CanvasRenderingContext2D, stroke: string, width: number) => {
        c.strokeStyle = stroke;
        c.lineWidth = width;
        c.beginPath();
        c.moveTo(cx - 62, 245);
        c.lineTo(cx - 38, 395);
        c.moveTo(cx + 62, 245);
        c.lineTo(cx + 38, 395);
        c.stroke();
      };
      drawGoldSeams(ctx, '#ffe285', 8);
      drawGoldSeams(ectx, '#ffcf5c', 13);
    });
  }

  // --- Limb Texture (256x256 with athletic/tactical side racing stripes & glowing energy veins) ---
  const lCanvas = document.createElement('canvas');
  lCanvas.width = 256;
  lCanvas.height = 256;
  const lctx = lCanvas.getContext('2d')!;

  const leCanvas = document.createElement('canvas');
  leCanvas.width = 256;
  leCanvas.height = 256;
  const lectx = leCanvas.getContext('2d')!;
  lectx.fillStyle = '#000000';
  lectx.fillRect(0, 0, 256, 256);

  lctx.fillStyle = skinId === 'skyline-runner' ? '#123886' : skin.secondaryColor;
  lctx.fillRect(0, 0, 256, 256);

  if (skinId === 'skyline-runner') {
    // Deep cobalt-blue micro-textured athletic weave + sleek crimson-red webbed outer strip
    lctx.strokeStyle = 'rgba(255,255,255,0.06)';
    lctx.lineWidth = 1;
    for (let i = 0; i < 256; i += 8) {
      lctx.beginPath();
      lctx.moveTo(0, i);
      lctx.lineTo(256, i);
      lctx.stroke();
      lctx.beginPath();
      lctx.moveTo(i, 0);
      lctx.lineTo(i, 256);
      lctx.stroke();
    }
    lctx.fillStyle = '#d91d2a';
    lctx.fillRect(96, 0, 64, 256);
    drawScallopedWebGrid(lctx, 96, 0, 64, 256, 16, 22, 1.9);
    lctx.fillStyle = '#11131a';
    lctx.fillRect(94, 0, 3.5, 256);
    lctx.fillRect(158, 0, 3.5, 256);
  } else if (skinId === 'shadow-vector') {
    lctx.fillStyle = '#e01e37';
    lctx.fillRect(120, 0, 14, 256);
    lctx.fillStyle = '#2d333f';
    lctx.fillRect(52, 0, 38, 256);
  } else if (skinId === 'aero-striker') {
    lctx.fillStyle = '#dce5f0';
    lctx.fillRect(104, 18, 48, 210);
    lctx.fillStyle = '#b8f4ff';
    lctx.fillRect(123, 0, 10, 256);
    lectx.fillStyle = '#7be8ff';
    lectx.fillRect(121, 0, 14, 256);
  } else if (skinId === 'eclipse-pulse') {
    lctx.fillStyle = '#67f2ff';
    lctx.fillRect(121, 0, 12, 256);
    lectx.fillStyle = '#2ee6ff';
    lectx.fillRect(118, 0, 18, 256);
  } else {
    // Solar Apex: brushed gold outer stripe + warm amber glow accent
    lctx.fillStyle = '#e2b44b';
    lctx.fillRect(98, 12, 58, 224);
    lctx.fillStyle = '#ffe285';
    lctx.fillRect(124, 30, 8, 190);
    lectx.fillStyle = '#ffcf5c';
    lectx.fillRect(122, 30, 12, 190);
  }

  let headMap: THREE.CanvasTexture | null = null;
  let webAccentMap: THREE.CanvasTexture | null = null;

  if (skinId === 'skyline-runner') {
    // Radial Spider-Man Mask Texture (512x512, u=0.5 is exact front nose bridge!)
    const hCanvas = document.createElement('canvas');
    hCanvas.width = 512;
    hCanvas.height = 512;
    const hctx = hCanvas.getContext('2d')!;
    const hGrad = hctx.createLinearGradient(0, 0, 0, 512);
    hGrad.addColorStop(0, '#e3202d');
    hGrad.addColorStop(0.55, '#cc1824');
    hGrad.addColorStop(1, '#a9121d');
    hctx.fillStyle = hGrad;
    hctx.fillRect(0, 0, 512, 512);

    // Scalloped horizontal web rings across the sculpted cranium & jawline
    drawScallopedWebGrid(hctx, 0, 0, 512, 512, 32, 36, 2.4);

    // Extra radial web spokes emanating from the nose bridge (cx=256, cy=246)
    hctx.strokeStyle = '#111218';
    hctx.lineWidth = 2.4;
    const noseX = 256;
    const noseY = 246;
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      hctx.beginPath();
      hctx.moveTo(noseX, noseY);
      hctx.lineTo(noseX + Math.cos(ang) * 260, noseY + Math.sin(ang) * 260);
      hctx.stroke();
    }
    headMap = new THREE.CanvasTexture(hCanvas);
    headMap.colorSpace = THREE.SRGBColorSpace;

    // Crimson-red webbed fabric map for gloves, gauntlets, boots & lower shins
    const wCanvas = document.createElement('canvas');
    wCanvas.width = 256;
    wCanvas.height = 256;
    const wctx = wCanvas.getContext('2d')!;
    const wGrad = wctx.createLinearGradient(0, 0, 0, 256);
    wGrad.addColorStop(0, '#e3202d');
    wGrad.addColorStop(0.5, '#cc1824');
    wGrad.addColorStop(1, '#ab131e');
    wctx.fillStyle = wGrad;
    wctx.fillRect(0, 0, 256, 256);
    drawScallopedWebGrid(wctx, 0, 0, 256, 256, 26, 26, 2.3);
    webAccentMap = new THREE.CanvasTexture(wCanvas);
    webAccentMap.colorSpace = THREE.SRGBColorSpace;
    webAccentMap.wrapS = THREE.RepeatWrapping;
    webAccentMap.wrapT = THREE.RepeatWrapping;
    webAccentMap.repeat.set(2, 2);
  }

  const torsoMap = new THREE.CanvasTexture(tCanvas);
  torsoMap.colorSpace = THREE.SRGBColorSpace;
  const torsoEmissive = new THREE.CanvasTexture(teCanvas);
  const limbMap = new THREE.CanvasTexture(lCanvas);
  limbMap.colorSpace = THREE.SRGBColorSpace;
  const limbEmissive = new THREE.CanvasTexture(leCanvas);

  return { torsoMap, torsoEmissive, limbMap, limbEmissive, headMap, webAccentMap };
}

interface AnatomicalSlice {
  y: number;
  rx: number;
  rzFront: number;
  rzBack: number;
  zOffset?: number;
  frontRidge?: number;
  pecSplit?: number;
}

/**
 * Builds a smooth, asymmetric, organically contoured anatomical loft mesh with seamless UV wrapping
 * (u = 0.5 is exact Front +Z, u = 0 / 1 is exact Back -Z, v = 0..1 bottom-to-top).
 * Eliminates robotic cylinders and disconnected spheres while keeping vertex counts ultra-light for 60 FPS!
 */
function createAnatomicalLoft(
  slices: AnatomicalSlice[],
  radialSegments = 22,
): THREE.BufferGeometry {
  const ringCount = slices.length;
  const cols = radialSegments + 1;
  const positions = new Float32Array(ringCount * cols * 3);
  const uvs = new Float32Array(ringCount * cols * 2);
  const indices: number[] = [];

  const yMin = slices[0].y;
  const yMax = slices[ringCount - 1].y;
  const ySpan = Math.max(0.0001, yMax - yMin);

  for (let r = 0; r < ringCount; r++) {
    const s = slices[r];
    const v = (s.y - yMin) / ySpan;
    const zOff = s.zOffset ?? 0;
    const frontRidge = s.frontRidge ?? 0;
    const pecSplit = s.pecSplit ?? 0;

    for (let c = 0; c <= radialSegments; c++) {
      const u = c / radialSegments;
      // u = 0 -> back (-Z), u = 0.25 -> left (-X), u = 0.5 -> front (+Z), u = 0.75 -> right (+X)
      const angle = (u - 0.5) * Math.PI * 2;
      const sinA = Math.sin(angle); // +1 right (+X), -1 left (-X)
      const cosA = Math.cos(angle); // +1 front (+Z), -1 back (-Z)

      let x = sinA * s.rx;
      const rz = cosA >= 0 ? s.rzFront : s.rzBack;
      let z = cosA * rz + zOff;

      // Subtle brow/nose/chin crest along front face centerline
      if (frontRidge !== 0 && cosA > 0) {
        z += Math.pow(cosA, 5) * frontRidge;
      }

      // Subtle pectoral / sternum athletic contour on chest front
      if (pecSplit !== 0 && cosA > 0.2) {
        const chestLobe = Math.sin(Math.abs(sinA) * Math.PI) * cosA;
        const sternumDip = Math.pow(cosA, 8) * 0.55;
        z += (chestLobe - sternumDip) * pecSplit;
      }

      // Slightly square-off outer athletic deltoid/lat profile subtly where rx is wide
      if (Math.abs(sinA) > 0.75 && cosA > -0.3) {
        x *= 1.0 + 0.015 * Math.abs(sinA);
      }

      const idx = r * cols + c;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = s.y;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let c = 0; c < radialSegments; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted V-tapered athletic human torso: seamless trapezius slope, broad sculpted chest/pecs,
 * flared lats, narrow athletic waist, and clean hip blend.
 */
function createSculptedTorsoGeometry(): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -0.02, rx: 0.148, rzFront: 0.106, rzBack: 0.114 }, // blends into pelvis
      { y: 0.05, rx: 0.144, rzFront: 0.104, rzBack: 0.104 }, // narrow athletic waist
      { y: 0.14, rx: 0.156, rzFront: 0.114, rzBack: 0.110 }, // lower abs / obliques
      { y: 0.25, rx: 0.184, rzFront: 0.128, rzBack: 0.124 }, // ribcage / lats flare
      { y: 0.36, rx: 0.218, rzFront: 0.146, rzBack: 0.136, pecSplit: 0.016 }, // lower pecs / lats
      { y: 0.44, rx: 0.232, rzFront: 0.144, rzBack: 0.136, pecSplit: 0.012 }, // broad athletic chest
      { y: 0.505, rx: 0.212, rzFront: 0.122, rzBack: 0.124 }, // clavicle / deltoid blend
      { y: 0.555, rx: 0.138, rzFront: 0.090, rzBack: 0.098 }, // muscular trapezius slope
      { y: 0.59, rx: 0.082, rzFront: 0.074, rzBack: 0.078 }, // collar base
    ],
    24,
  );
}

/**
 * Sculpted anatomical pelvis & glute block that seamlessly wraps the upper thigh sockets (zero gap!).
 */
function createSculptedPelvisGeometry(): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -0.115, rx: 0.068, rzFront: 0.076, rzBack: 0.082 }, // inner crotch base
      { y: -0.068, rx: 0.178, rzFront: 0.118, rzBack: 0.136 }, // sculpted glutes & hip socket wrap
      { y: -0.01, rx: 0.172, rzFront: 0.115, rzBack: 0.128 }, // upper hip / iliac crest
      { y: 0.055, rx: 0.150, rzFront: 0.106, rzBack: 0.108 }, // belt waist junction
    ],
    20,
  );
}

/**
 * Muscular anatomical neck connecting trapezius/collar seamlessly into the base of the skull.
 */
function createAnatomicalNeckGeometry(): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: 0.0, rx: 0.092, rzFront: 0.082, rzBack: 0.088 },
      { y: 0.05, rx: 0.068, rzFront: 0.066, rzBack: 0.070 },
      { y: 0.115, rx: 0.062, rzFront: 0.062, rzBack: 0.068 },
      { y: 0.155, rx: 0.066, rzFront: 0.064, rzBack: 0.074 },
    ],
    16,
  );
}

/**
 * Anatomically sculpted human head & cowl (NOT a round sphere!):
 * Elongated cranium, distinct occiput skull curve in back, contoured brow ridge & cheekbones,
 * and a strong forward-tapered athletic jawline/chin matching both reference sheets!
 */
function createSculptedHumanHeadGeometry(): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -0.138, rx: 0.012, rzFront: 0.074, rzBack: 0.008, zOffset: 0.018 }, // chin tip
      { y: -0.122, rx: 0.048, rzFront: 0.108, rzBack: 0.044, zOffset: 0.012, frontRidge: 0.008 }, // defined jawline / chin
      { y: -0.088, rx: 0.074, rzFront: 0.116, rzBack: 0.068, zOffset: 0.006, frontRidge: 0.008 }, // lower jaw / jaw angle
      { y: -0.042, rx: 0.090, rzFront: 0.124, rzBack: 0.086, zOffset: 0.004, frontRidge: 0.012 }, // cheekbones / nose tip
      { y: 0.006, rx: 0.098, rzFront: 0.122, rzBack: 0.108, zOffset: 0.0, frontRidge: 0.007 }, // eye sockets / upper cheek
      { y: 0.048, rx: 0.102, rzFront: 0.128, rzBack: 0.124, zOffset: -0.004, frontRidge: 0.008 }, // strong brow ridge & back skull
      { y: 0.094, rx: 0.098, rzFront: 0.114, rzBack: 0.128, zOffset: -0.008 }, // forehead & occiput
      { y: 0.132, rx: 0.074, rzFront: 0.084, rzBack: 0.098, zOffset: -0.008 }, // upper cranium
      { y: 0.154, rx: 0.012, rzFront: 0.014, rzBack: 0.014, zOffset: -0.006 }, // crown top
    ],
    24,
  );
}

/**
 * Curved faceplate / visor / visor-strip shell conforming flush to the exact sculpted human head front.
 */
function createContouredHeadShell(
  yMin: number,
  yMax: number,
  angleHalfSpan: number,
  radialOffset: number,
): THREE.BufferGeometry {
  const headRef: Array<{ y: number; rx: number; rzFront: number; zOffset: number; ridge: number }> = [
    { y: -0.122, rx: 0.048, rzFront: 0.108, zOffset: 0.012, ridge: 0.008 },
    { y: -0.088, rx: 0.074, rzFront: 0.116, zOffset: 0.006, ridge: 0.008 },
    { y: -0.042, rx: 0.090, rzFront: 0.124, zOffset: 0.004, ridge: 0.012 },
    { y: 0.006, rx: 0.098, rzFront: 0.122, zOffset: 0.0, ridge: 0.007 },
    { y: 0.048, rx: 0.102, rzFront: 0.128, zOffset: -0.004, ridge: 0.008 },
    { y: 0.094, rx: 0.098, rzFront: 0.114, zOffset: -0.008, ridge: 0.0 },
  ];

  const sample = (y: number) => {
    for (let i = 0; i < headRef.length - 1; i++) {
      const a = headRef[i];
      const b = headRef[i + 1];
      if (y >= a.y && y <= b.y) {
        const t = (y - a.y) / (b.y - a.y);
        return {
          rx: a.rx + (b.rx - a.rx) * t,
          rz: a.rzFront + (b.rzFront - a.rzFront) * t,
          zOff: a.zOffset + (b.zOffset - a.zOffset) * t,
          ridge: a.ridge + (b.ridge - a.ridge) * t,
        };
      }
    }
    const edge = y < headRef[0].y ? headRef[0] : headRef[headRef.length - 1];
    return { rx: edge.rx, rz: edge.rzFront, zOff: edge.zOffset, ridge: edge.ridge };
  };

  const rows = 8;
  const cols = 16;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const y = yMin + (yMax - yMin) * v;
    const s = sample(y);
    // Slightly narrower toward bottom chin for athletic faceplate taper
    const widthTaper = 0.86 + 0.14 * Math.sin(v * Math.PI * 0.85);

    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const angle = (u * 2 - 1) * angleHalfSpan * widthTaper;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const x = sinA * (s.rx + radialOffset);
      const z = cosA * (s.rz + radialOffset) + s.zOff + Math.pow(Math.max(0, cosA), 5) * s.ridge;
      positions.push(x, y, z);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = (r + 1) * stride + c;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Integrated teardrop deltoid + sculpted bicep/tricep upper arm (blends seamlessly into shoulder socket!).
 */
function createSculptedUpperArmGeometry(length: number): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -length, rx: 0.044, rzFront: 0.048, rzBack: 0.046 }, // elbow
      { y: -length * 0.68, rx: 0.052, rzFront: 0.060, rzBack: 0.056 }, // lower bicep / tricep
      { y: -length * 0.34, rx: 0.058, rzFront: 0.066, rzBack: 0.064 }, // peak bicep / tricep
      { y: -length * 0.04, rx: 0.068, rzFront: 0.072, rzBack: 0.072 }, // deltoid belly
      { y: 0.036, rx: 0.062, rzFront: 0.064, rzBack: 0.064 }, // smooth shoulder slope
      { y: 0.066, rx: 0.022, rzFront: 0.022, rzBack: 0.022 }, // rounded cap tucked into clavicle
    ],
    16,
  );
}

/**
 * Sculpted athletic forearm (muscular upper brachioradialis tapering smoothly to slim wrist).
 */
function createSculptedForearmGeometry(length: number): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -length, rx: 0.036, rzFront: 0.032, rzBack: 0.032 }, // slim athletic wrist
      { y: -length * 0.62, rx: 0.044, rzFront: 0.044, rzBack: 0.044 }, // mid forearm
      { y: -length * 0.24, rx: 0.053, rzFront: 0.057, rzBack: 0.055 }, // upper forearm muscle belly
      { y: 0.0, rx: 0.046, rzFront: 0.050, rzBack: 0.048 }, // elbow junction
      { y: 0.028, rx: 0.032, rzFront: 0.034, rzBack: 0.034 }, // smooth elbow cap
    ],
    14,
  );
}

/**
 * Sculpted anatomical thigh: rounded hip cap nestled inside pelvis (zero disc gap!),
 * defined front quadricep & rear hamstring curve tapering down into the knee.
 */
function createSculptedThighGeometry(length: number): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -length, rx: 0.062, rzFront: 0.066, rzBack: 0.062 }, // knee joint
      { y: -length * 0.72, rx: 0.074, rzFront: 0.082, rzBack: 0.076 }, // lower quad sweep
      { y: -length * 0.36, rx: 0.090, rzFront: 0.100, rzBack: 0.094 }, // mid athletic thigh
      { y: -length * 0.06, rx: 0.096, rzFront: 0.100, rzBack: 0.102 }, // upper thigh / hip
      { y: 0.055, rx: 0.086, rzFront: 0.088, rzBack: 0.090 }, // smooth hip joint blend
      { y: 0.078, rx: 0.025, rzFront: 0.025, rzBack: 0.025 }, // cap hidden inside pelvis
    ],
    18,
  );
}

/**
 * Sculpted anatomical shin & calf: sleek front tibia crest + distinct rear gastrocnemius calf muscle
 * tapering cleanly down to a slim athletic Achilles / ankle (matches Side Profile guide!).
 */
function createSculptedShinGeometry(length: number): THREE.BufferGeometry {
  return createAnatomicalLoft(
    [
      { y: -length, rx: 0.042, rzFront: 0.046, rzBack: 0.044 }, // slim ankle
      { y: -length * 0.76, rx: 0.046, rzFront: 0.050, rzBack: 0.054 }, // lower Achilles taper
      { y: -length * 0.44, rx: 0.064, rzFront: 0.062, rzBack: 0.080 }, // mid calf
      { y: -length * 0.24, rx: 0.068, rzFront: 0.062, rzBack: 0.086 }, // athletic gastrocnemius bulge!
      { y: -length * 0.04, rx: 0.062, rzFront: 0.066, rzBack: 0.064 }, // upper shin / knee
      { y: 0.032, rx: 0.046, rzFront: 0.048, rzBack: 0.046 }, // rounded knee blend cap
    ],
    16,
  );
}

/**
 * Anatomical contoured shin greave matching the sculpted calf & tibia contour (+0.0055 clearance)
 * so armored skins hug the lower leg cleanly with ZERO Z-fighting on the back of the calf!
 */
function createShinGreaveGeometry(length: number): THREE.BufferGeometry {
  const o = 0.0055;
  return createAnatomicalLoft(
    [
      { y: -length * 0.96, rx: 0.043 + o, rzFront: 0.047 + o, rzBack: 0.045 + o },
      { y: -length * 0.76, rx: 0.046 + o, rzFront: 0.050 + o, rzBack: 0.054 + o },
      { y: -length * 0.44, rx: 0.064 + o, rzFront: 0.063 + o, rzBack: 0.080 + o },
      { y: -length * 0.24, rx: 0.068 + o, rzFront: 0.063 + o, rzBack: 0.086 + o },
      { y: -length * 0.14, rx: 0.064 + o, rzFront: 0.065 + o, rzBack: 0.074 + o },
    ],
    16,
  );
}

/**
 * Cylindrically curves a centered emblem geometry along Z so wingtips hug the sculpted torso flush
 * in Front, 3/4, Side Profile, and Back views.
 */
function wrapEmblemToTorso(geo: THREE.BufferGeometry, curvature = 1.45): void {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setZ(i, z - x * x * curvature);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

/**
 * Creates a sculpted 3D geometric chest/back emblem (wing crest or chevron) matching the reference sheets.
 */
function createWingCrestGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.095);
  s.lineTo(0.032, -0.025);
  s.lineTo(0.145, 0.048);
  s.lineTo(0.115, 0.068);
  s.lineTo(0.042, 0.028);
  s.lineTo(0.026, 0.064);
  s.lineTo(0, 0.042);
  s.lineTo(-0.026, 0.064);
  s.lineTo(-0.042, 0.028);
  s.lineTo(-0.115, 0.068);
  s.lineTo(-0.145, 0.048);
  s.lineTo(-0.032, -0.025);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.010,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.0025,
    bevelSegments: 2,
  });
  geo.center();
  wrapEmblemToTorso(geo, 1.45);
  return geo;
}

function createChevronEmblemGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.065);
  s.lineTo(0.095, 0.038);
  s.lineTo(0.072, 0.052);
  s.lineTo(0, -0.018);
  s.lineTo(-0.072, 0.052);
  s.lineTo(-0.095, 0.038);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.010,
    bevelEnabled: false,
  });
  geo.center();
  wrapEmblemToTorso(geo, 1.45);
  return geo;
}

/**
 * Creates a sleek beveled athletic knee shield hugging the sculpted knee contour cleanly.
 */
function createKneeShieldGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0.062);
  s.lineTo(0.042, 0.034);
  s.lineTo(0.036, -0.036);
  s.lineTo(0, -0.058);
  s.lineTo(-0.036, -0.036);
  s.lineTo(-0.042, 0.034);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * Creates a contoured athletic sneaker/boot silhouette (rounded toe box, sloped vamp, sleek heel)
 * while guaranteeing an EXACT flat sole bottom at local y = -0.080 (world soleBottomY === 0.000!).
 */
function createAthleticBootUpperGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.072, -0.052);
  s.lineTo(0.148, -0.052);
  s.quadraticCurveTo(0.168, -0.035, 0.152, -0.012);
  s.quadraticCurveTo(0.095, 0.006, 0.042, 0.028);
  s.lineTo(0.022, 0.046);
  s.lineTo(-0.056, 0.042);
  s.quadraticCurveTo(-0.078, 0.0, -0.072, -0.052);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.096,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.009,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.048);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createAthleticSoleGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.080, -0.080);
  s.lineTo(0.164, -0.080);
  s.quadraticCurveTo(0.174, -0.068, 0.158, -0.048);
  s.lineTo(-0.076, -0.048);
  s.quadraticCurveTo(-0.086, -0.064, -0.080, -0.080);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.112,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -0.056);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an anatomically proportioned, articulated 3D athletic superhero rig matching all 5 reference
 * suits & the Front 3/4 / Side Profile / Back anatomy guides:
 * - Sculpted human head & jawline (NOT a sphere), blended V-tapered torso & deltoids, muscular quads & calves.
 * - Relaxed outward A-pose arms (~15° outward + ~17° elbow flex + relaxed gloved hands beside outer thighs).
 * - Shoulder-width athletic leg stance (~7° subtle knee flex, 9° toe-out, EXACT soleBottomY === 0.000!).
 * - Alive idle breathing loop (chest rise, micro shoulder/arm sway, subtle natural head glance).
 */
export function createSpiderManRig(initialSkinId: SkinId = DEFAULT_SKIN_ID): SpiderManRig {
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  modelRoot.scale.setScalar(HERO_SCALE);
  root.add(modelRoot);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let activeTextures: SuitTextureBundle = createSuitTextures(initialSkinId);
  let currentSkinId: SkinId = initialSkinId;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared PBR Materials dynamically updated by setSkin()
  const torsoMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: activeTextures.torsoMap,
      emissiveMap: activeTextures.torsoEmissive,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
      roughness: 0.5,
      metalness: 0.12,
    }),
  );

  const limbMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: activeTextures.limbMap,
      emissiveMap: activeTextures.limbEmissive,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
      roughness: 0.52,
      metalness: 0.12,
    }),
  );

  const primaryMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#d9262e',
      roughness: 0.42,
      metalness: 0.14,
    }),
  );

  const headMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: activeTextures.headMap,
      roughness: 0.44,
      metalness: 0.12,
    }),
  );

  const secondaryMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1e468a',
      roughness: 0.56,
      metalness: 0.1,
    }),
  );

  const armorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#64b2f0',
      roughness: 0.3,
      metalness: 0.45,
    }),
  );

  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#181d26',
      roughness: 0.48,
      metalness: 0.35,
    }),
  );

  const soleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#eceff4',
      roughness: 0.72,
      metalness: 0.05,
    }),
  );

  const visorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0d131f',
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
      roughness: 0.12,
      metalness: 0.85,
    }),
  );

  const lensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#e2f6ff'),
      emissiveIntensity: 0.55,
      roughness: 0.15,
      metalness: 0.25,
    }),
  );

  const lensRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#e01e37',
      roughness: 0.3,
      metalness: 0.25,
    }),
  );

  const emblemMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#161b24',
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
      roughness: 0.28,
      metalness: 0.45,
    }),
  );

  // --- EXACT GROUNDING RIG HIERARCHY ---
  // Idle stance: hipsY = 0.955, hipOffset = -0.04, thigh = 0.43, shin = 0.41, soleBottom = -0.080.
  // With subtle athletic knee flex (hipX = -0.065, kneeX = +0.13) & shoulder-width splay (hipZ = ±0.092),
  // ankle counter-rotates (ankleX = -0.065, ankleZ = ∓0.092) so flat boot soles sit at EXACT y = 0.000!
  const hips = new THREE.Group();
  hips.position.y = 0.953;
  modelRoot.add(hips);

  // Sculpted Athletic Pelvis & Belt (wraps upper thighs seamlessly!)
  const pelvis = new THREE.Mesh(trackGeo(createSculptedPelvisGeometry()), secondaryMat);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const beltMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.152, 0.156, 0.048, 20)),
    armorMat,
  );
  beltMesh.scale.set(1.02, 1, 0.74);
  beltMesh.position.y = 0.052;
  hips.add(beltMesh);

  // Utility Belt Pouches (Shadow Vector!)
  const utilityBeltGroup = new THREE.Group();
  const pouchGeo = trackGeo(new THREE.BoxGeometry(0.050, 0.054, 0.038));
  const pouchPositions: Array<[number, number, number]> = [
    [-0.125, 0.052, 0.102],
    [0.125, 0.052, 0.102],
    [-0.162, 0.052, 0.008],
    [0.162, 0.052, 0.008],
    [-0.112, 0.052, -0.105],
    [0.112, 0.052, -0.105],
  ];
  for (const [px, py, pz] of pouchPositions) {
    const pouch = new THREE.Mesh(pouchGeo, trimMat);
    pouch.position.set(px, py, pz);
    utilityBeltGroup.add(pouch);
  }
  const buckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.062, 0.056, 0.032)), armorMat);
  buckle.position.set(0, 0.052, 0.118);
  utilityBeltGroup.add(buckle);
  hips.add(utilityBeltGroup);

  // --- Torso Pivot (moves gently for breathing while hips & boots stay 100% locked to ground!) ---
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.055;
  hips.add(torsoPivot);

  const torsoMesh = new THREE.Mesh(trackGeo(createSculptedTorsoGeometry()), torsoMat);
  torsoMesh.castShadow = true;
  torsoPivot.add(torsoMesh);

  // Sleek Low-Profile Contoured Armor Plates (hugs V-taper chest cleanly for armored suits!)
  const heavyArmorGroup = new THREE.Group();
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0.008, 0.042);
  pecShape.lineTo(0.102, 0.056);
  pecShape.lineTo(0.122, -0.014);
  pecShape.lineTo(0.044, -0.052);
  pecShape.lineTo(0.008, -0.028);
  pecShape.closePath();
  const pecPlateGeo = trackGeo(
    new THREE.ExtrudeGeometry(pecShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 2,
    }),
  );
  pecPlateGeo.center();
  for (const side of [-1, 1]) {
    const pec = new THREE.Mesh(pecPlateGeo, armorMat);
    pec.position.set(side * 0.088, 0.41, 0.145);
    pec.scale.set(side, 1, 1);
    pec.rotation.y = side * -0.3;
    pec.rotation.x = -0.12;
    heavyArmorGroup.add(pec);
  }
  const dorsalPlate = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.038, 0.024, 0.22, 8)),
    armorMat,
  );
  dorsalPlate.scale.set(1.15, 1, 0.4);
  dorsalPlate.position.set(0, 0.34, -0.136);
  heavyArmorGroup.add(dorsalPlate);
  torsoPivot.add(heavyArmorGroup);

  // Crisp 3D Sculpted Front & Back Emblems (Chevron & Wing Crest flush on chest/back)
  const chevronGeo = trackGeo(createChevronEmblemGeometry());
  const wingCrestGeo = trackGeo(createWingCrestGeometry());

  const frontChevron = new THREE.Mesh(chevronGeo, emblemMat);
  frontChevron.position.set(0, 0.405, 0.150);
  const backChevronA = new THREE.Mesh(chevronGeo, emblemMat);
  backChevronA.position.set(0, 0.43, -0.140);
  backChevronA.rotation.y = Math.PI;
  const backChevronB = new THREE.Mesh(chevronGeo, emblemMat);
  backChevronB.position.set(0, 0.365, -0.140);
  backChevronB.rotation.y = Math.PI;
  backChevronB.scale.setScalar(0.85);
  const chevronGroup = new THREE.Group();
  chevronGroup.add(frontChevron, backChevronA, backChevronB);
  torsoPivot.add(chevronGroup);

  const frontWing = new THREE.Mesh(wingCrestGeo, emblemMat);
  frontWing.position.set(0, 0.408, 0.146);
  frontWing.rotation.x = -0.09;
  frontWing.scale.set(1.0, 1.0, 1.0);
  const backWing = new THREE.Mesh(wingCrestGeo, emblemMat);
  backWing.position.set(0, 0.408, -0.139);
  backWing.rotation.y = Math.PI;
  backWing.rotation.x = -0.06;
  backWing.scale.set(1.04, 1.04, 1.0);
  const wingGroup = new THREE.Group();
  wingGroup.add(frontWing, backWing);
  torsoPivot.add(wingGroup);

  // Muscular Neck & Anatomically Sculpted Human Head / Cowl
  const neck = new THREE.Mesh(trackGeo(createAnatomicalNeckGeometry()), trimMat);
  neck.position.set(0, 0.562, 0.004);
  neck.rotation.x = 0.07; // Subtle natural human forward cervical posture
  torsoPivot.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.742, 0.014);
  torsoPivot.add(headPivot);

  const headMesh = new THREE.Mesh(trackGeo(createSculptedHumanHeadGeometry()), headMat);
  headMesh.castShadow = true;
  headPivot.add(headMesh);

  // Contoured Brushed-Gold Faceplate Shell (Solar Apex — hugs brow-to-chin human head curve flush!)
  const faceplateMesh = new THREE.Mesh(
    trackGeo(createContouredHeadShell(-0.116, 0.076, 0.72, 0.004)),
    armorMat,
  );
  headPivot.add(faceplateMesh);

  // Visor Variant 1: Flush Contoured Dark Aero Visor (reserved for visor skins)
  const fullVisorGroup = new THREE.Group();
  const visorShell = new THREE.Mesh(
    trackGeo(createContouredHeadShell(-0.016, 0.056, 0.92, 0.0055)),
    visorMat,
  );
  fullVisorGroup.add(visorShell);
  headPivot.add(fullVisorGroup);

  // Visor Variant 2: Large Expressive Angled Spider-Man Eye Lenses with Thick Frames
  // (Classic white w/ black rim on default suit, Shadow Vector red-rimmed, Eclipse cyan, Solar gold!)
  const lensesGroup = new THREE.Group();
  const lensShape = new THREE.Shape();
  lensShape.moveTo(0.008, -0.015);
  lensShape.quadraticCurveTo(0.036, 0.018, 0.078, 0.038);
  lensShape.quadraticCurveTo(0.078, -0.010, 0.064, -0.025);
  lensShape.quadraticCurveTo(0.034, -0.038, 0.008, -0.015);
  lensShape.closePath();
  const lensGeo = trackGeo(new THREE.ShapeGeometry(lensShape));
  for (const side of [-1, 1]) {
    const rim = new THREE.Mesh(lensGeo, lensRimMat);
    rim.position.set(side * 0.005, 0.022, 0.132);
    rim.scale.set(side * 1.18, 1.16, 1);
    rim.rotation.y = side * 0.34;
    rim.rotation.x = -0.05;
    lensesGroup.add(rim);

    const inner = new THREE.Mesh(lensGeo, lensMat);
    inner.position.set(side * 0.008, 0.022, 0.1355);
    inner.scale.set(side * 0.88, 0.84, 1);
    inner.rotation.y = side * 0.34;
    inner.rotation.x = -0.05;
    lensesGroup.add(inner);
  }
  headPivot.add(lensesGroup);

  // Visor Variant 3: Flush Curved Glowing Horizontal Visor Strip (Aero Striker)
  const visorStripGroup = new THREE.Group();
  const stripShell = new THREE.Mesh(
    trackGeo(createContouredHeadShell(0.014, 0.044, 0.88, 0.0065)),
    lensMat,
  );
  visorStripGroup.add(stripShell);
  headPivot.add(visorStripGroup);

  // --- Articulated Athletic Arms (Smooth Blended Deltoids — ZERO Disconnected Shoulder Spheres!) ---
  const upperArmGeo = trackGeo(createSculptedUpperArmGeometry(0.30));
  const forearmGeo = trackGeo(createSculptedForearmGeometry(0.28));
  const pauldronGeo = trackGeo(
    new THREE.SphereGeometry(0.072, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.36),
  );
  const gauntletGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.044, 0.135, 14));
  const palmGeo = trackGeo(new THREE.BoxGeometry(0.044, 0.068, 0.064));
  const curledFingersGeo = trackGeo(new THREE.BoxGeometry(0.040, 0.054, 0.052));
  const thumbGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.015, 0.048, 8));

  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    // Nestled cleanly inside the clavicle/trapezius transition so deltoid blends seamlessly!
    shoulder.position.set(side * 0.226, 0.478, -0.006);
    torsoPivot.add(shoulder);

    // Slim flush shoulder armor cap (ONLY shown on heavy armored suits — hugs deltoid without bulging!)
    const pauldron = new THREE.Mesh(pauldronGeo, armorMat);
    pauldron.position.set(side * 0.012, 0.012, 0);
    pauldron.scale.set(1.04, 0.72, 1.06);
    pauldron.rotation.z = side * -0.52;
    shoulder.add(pauldron);

    const upperArm = new THREE.Mesh(upperArmGeo, limbMat);
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.30;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(forearmGeo, limbMat);
    forearm.castShadow = true;
    elbow.add(forearm);

    const gauntlet = new THREE.Mesh(gauntletGeo, primaryMat);
    gauntlet.position.y = -0.195;
    elbow.add(gauntlet);

    const wristBand = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.044, 0.042, 0.032, 14)),
      armorMat,
    );
    wristBand.position.y = -0.258;
    elbow.add(wristBand);

    // Sculpted relaxed gloved hand / ready fist positioned naturally beside outer thigh!
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -0.306, 0.006);
    const palm = new THREE.Mesh(palmGeo, primaryMat);
    handGroup.add(palm);
    const fingers = new THREE.Mesh(curledFingersGeo, primaryMat);
    fingers.position.set(side * -0.010, -0.048, 0.006);
    fingers.rotation.z = side * -0.28; // Natural gentle finger curl inward toward thigh!
    handGroup.add(fingers);
    const thumb = new THREE.Mesh(thumbGeo, primaryMat);
    thumb.position.set(side * -0.018, -0.018, 0.034);
    thumb.rotation.x = 0.42;
    thumb.rotation.z = side * -0.3;
    handGroup.add(thumb);
    elbow.add(handGroup);

    const handTip = new THREE.Object3D();
    handTip.position.set(0, -0.365, 0.02);
    elbow.add(handTip);

    return { shoulder, elbow, handTip, pauldron };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // --- Articulated Athletic Legs (Sculpted Quads + Calves + Flush Grounding!) ---
  const thighGeo = trackGeo(createSculptedThighGeometry(0.43));
  const kneeGuardGeo = trackGeo(createKneeShieldGeometry());
  const shinGeo = trackGeo(createSculptedShinGeometry(0.41));
  const shinArmorGeo = trackGeo(createShinGreaveGeometry(0.41));
  const bootUpperGeo = trackGeo(createAthleticBootUpperGeometry());
  const bootSoleGeo = trackGeo(createAthleticSoleGeometry());

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    // Hip socket tucked cleanly inside pelvis; outward splay creates natural shoulder-width stance!
    hip.position.set(side * 0.098, -0.04, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(thighGeo, limbMat);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.43;
    hip.add(knee);

    const kneeGuard = new THREE.Mesh(kneeGuardGeo, armorMat);
    kneeGuard.position.set(0, 0.004, 0.066);
    knee.add(kneeGuard);

    const shin = new THREE.Mesh(shinGeo, limbMat);
    shin.castShadow = true;
    knee.add(shin);

    const shinArmor = new THREE.Mesh(shinArmorGeo, primaryMat);
    knee.add(shinArmor);

    const ankle = new THREE.Group();
    ankle.position.y = -0.41;
    knee.add(ankle);

    const bootUpper = new THREE.Mesh(bootUpperGeo, primaryMat);
    bootUpper.castShadow = true;
    ankle.add(bootUpper);

    // Flat athletic sole bottom sits at EXACT ankle local y = -0.080 -> world soleBottomY === 0.000m FLUSH!
    const bootSole = new THREE.Mesh(bootSoleGeo, soleMat);
    ankle.add(bootSole);

    return { hip, knee, ankle, shinArmor };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  /**
   * Hot-swaps all suit textures, PBR metallics, visor/lenses, emblems, utility belt & armor plating
   * across all 5 progressive skins instantaneously!
   */
  const applySkin = (skinId: SkinId): void => {
    const skin = getSkinById(skinId);
    currentSkinId = skin.id;

    const prev = activeTextures;
    activeTextures = createSuitTextures(skin.id);
    torsoMat.map = activeTextures.torsoMap;
    torsoMat.emissiveMap = activeTextures.torsoEmissive;
    torsoMat.emissive.set(skin.emissiveColor);
    torsoMat.emissiveIntensity = skin.emissiveIntensity;
    torsoMat.roughness = skin.suitRoughness;
    torsoMat.metalness = skin.suitMetalness;
    torsoMat.needsUpdate = true;

    limbMat.map = activeTextures.limbMap;
    limbMat.emissiveMap = activeTextures.limbEmissive;
    limbMat.emissive.set(skin.emissiveColor);
    limbMat.emissiveIntensity = skin.emissiveIntensity;
    limbMat.roughness = skin.suitRoughness;
    limbMat.metalness = skin.suitMetalness;
    limbMat.needsUpdate = true;

    prev.torsoMap.dispose();
    prev.torsoEmissive.dispose();
    prev.limbMap.dispose();
    prev.limbEmissive.dispose();
    prev.headMap?.dispose();
    prev.webAccentMap?.dispose();

    const isClassicSpider = skin.id === 'skyline-runner';

    primaryMat.map = activeTextures.webAccentMap;
    primaryMat.color.set(isClassicSpider ? '#ffffff' : skin.primaryColor);
    primaryMat.roughness = skin.id === 'eclipse-pulse' ? 0.28 : isClassicSpider ? 0.44 : skin.armorRoughness;
    primaryMat.metalness = skin.id === 'eclipse-pulse' ? 0.52 : isClassicSpider ? 0.12 : skin.armorMetalness;
    primaryMat.needsUpdate = true;

    headMat.map = activeTextures.headMap;
    headMat.color.set(isClassicSpider ? '#ffffff' : skin.primaryColor);
    headMat.roughness = isClassicSpider ? 0.44 : primaryMat.roughness;
    headMat.metalness = isClassicSpider ? 0.12 : primaryMat.metalness;
    headMat.needsUpdate = true;

    secondaryMat.color.set(isClassicSpider ? '#123886' : skin.secondaryColor);
    secondaryMat.roughness = skin.suitRoughness;
    secondaryMat.metalness = skin.suitMetalness;

    armorMat.color.set(isClassicSpider ? '#cc1824' : skin.accentColor);
    armorMat.roughness = skin.armorRoughness;
    armorMat.metalness = skin.armorMetalness;

    trimMat.color.set(isClassicSpider ? '#cc1824' : skin.trimColor);
    beltMesh.visible = !isClassicSpider;

    if (isClassicSpider) {
      soleMat.color.set('#b81420');
      leftLeg.shinArmor.visible = true;
      rightLeg.shinArmor.visible = true;
    } else if (skin.id === 'shadow-vector') {
      soleMat.color.set('#e01e37');
      leftLeg.shinArmor.visible = true;
      rightLeg.shinArmor.visible = true;
    } else if (skin.id === 'aero-striker') {
      soleMat.color.set('#263244');
      leftLeg.shinArmor.visible = true;
      rightLeg.shinArmor.visible = true;
    } else if (skin.id === 'eclipse-pulse') {
      soleMat.color.set('#1e2633');
      leftLeg.shinArmor.visible = true;
      rightLeg.shinArmor.visible = true;
      leftLeg.shinArmor.material = armorMat;
      rightLeg.shinArmor.material = armorMat;
    } else {
      soleMat.color.set('#c9932c');
      leftLeg.shinArmor.visible = true;
      rightLeg.shinArmor.visible = true;
      leftLeg.shinArmor.material = armorMat;
      rightLeg.shinArmor.material = armorMat;
    }

    if (skin.id !== 'eclipse-pulse' && skin.id !== 'solar-apex') {
      leftLeg.shinArmor.material = primaryMat;
      rightLeg.shinArmor.material = primaryMat;
    }

    // Flush helmet visor / lenses style per skin
    fullVisorGroup.visible = false;
    lensesGroup.visible =
      isClassicSpider ||
      skin.id === 'shadow-vector' ||
      skin.id === 'eclipse-pulse' ||
      skin.id === 'solar-apex';
    visorStripGroup.visible = skin.id === 'aero-striker';
    faceplateMesh.visible = skin.id === 'solar-apex';

    if (isClassicSpider) {
      lensMat.color.set('#ffffff');
      lensMat.emissive.set('#e8f4ff');
      lensMat.emissiveIntensity = 0.35;
      lensRimMat.color.set('#0b0d14');
    } else if (skin.id === 'shadow-vector') {
      lensMat.color.set('#f8fafc');
      lensMat.emissive.set('#ffffff');
      lensMat.emissiveIntensity = 0.55;
      lensRimMat.color.set('#e01e37');
    } else if (skin.id === 'eclipse-pulse') {
      lensMat.color.set('#8cf7ff');
      lensMat.emissive.set('#2ee6ff');
      lensMat.emissiveIntensity = 2.4;
      lensRimMat.color.set('#0c121c');
    } else if (skin.id === 'aero-striker') {
      lensMat.color.set('#d8fbff');
      lensMat.emissive.set('#7be8ff');
      lensMat.emissiveIntensity = 2.2;
    } else if (skin.id === 'solar-apex') {
      lensMat.color.set('#fff6c2');
      lensMat.emissive.set('#ffd25a');
      lensMat.emissiveIntensity = 2.6;
      lensRimMat.color.set('#1a1d24');
    }

    // Sculpted 3D Chest & Back Emblems per skin (classic spider emblems are crisp on torsoMap)
    chevronGroup.visible = false;
    wingGroup.visible = skin.id === 'shadow-vector' || skin.id === 'solar-apex';
    if (isClassicSpider) {
      emblemMat.color.set('#141820');
      emblemMat.emissive.set('#000000');
      emblemMat.emissiveIntensity = 0;
    } else if (skin.id === 'shadow-vector') {
      emblemMat.color.set('#e01e37');
      emblemMat.emissive.set('#ff2b44');
      emblemMat.emissiveIntensity = 0.3;
    } else if (skin.id === 'solar-apex') {
      emblemMat.color.set('#ffe484');
      emblemMat.emissive.set('#ffca45');
      emblemMat.emissiveIntensity = 2.4;
    }

    utilityBeltGroup.visible = skin.hasUtilityBelt;
    heavyArmorGroup.visible = skin.hasHeavyArmorPlates;
    leftArm.pauldron.visible = skin.hasHeavyArmorPlates;
    rightArm.pauldron.visible = skin.hasHeavyArmorPlates;
  };

  applySkin(initialSkinId);

  // Initialize natural heroic ready A-pose immediately so Frame 0 is never stiff/vertical!
  leftArm.shoulder.rotation.set(0.06, 0, -0.25);
  rightArm.shoulder.rotation.set(0.06, 0, 0.25);
  leftArm.elbow.rotation.set(-0.34, 0, 0.12);
  rightArm.elbow.rotation.set(-0.34, 0, -0.12);
  leftLeg.hip.rotation.set(-0.07, 0, -0.118);
  rightLeg.hip.rotation.set(-0.07, 0, 0.118);
  leftLeg.knee.rotation.set(0.14, 0, 0);
  rightLeg.knee.rotation.set(0.14, 0, 0);
  leftLeg.ankle.rotation.set(-0.07, -0.15, 0.118);
  rightLeg.ankle.rotation.set(-0.07, 0.15, -0.118);

  const damp = (curr: number, target: number, rate: number, dt: number): number =>
    curr + (target - curr) * (1 - Math.exp(-rate * dt));

  const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };

  // --- Stateful Procedural Character Animation Machine (Idle Fidgets + Acrobatic Landing) ---
  type IdleFidgetType =
    | 'none'
    | 'weightShift'
    | 'skylineScan'
    | 'adjustMask'
    | 'checkWebShooter'
    | 'shoulderRoll';

  const FIDGET_POOL: Exclude<IdleFidgetType, 'none'>[] = [
    'weightShift',
    'skylineScan',
    'adjustMask',
    'checkWebShooter',
    'shoulderRoll',
  ];

  let idleElapsed = 0;
  let nextFidgetAt = 5.4 + Math.random() * 3.2; // 5.0–9.0s natural interval
  let activeFidget: IdleFidgetType = 'none';
  let lastFidget: IdleFidgetType = 'none';
  let fidgetTime = 0;
  let fidgetDuration = 3.2;
  let fidgetSide: -1 | 1 = 1;

  let wasGrounded = true;
  let prevVelY = 0;
  let landingCrouchTimer = 0;
  let landingCrouchStrength = 0;

  const updatePose = (state: PlayerSimState, simTime: number, dt: number): void => {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    root.position.set(state.pos.x, state.pos.y, state.pos.z);

    // Detect rooftop / ground landing impact for acrobatic crouch recovery
    if (state.grounded && !wasGrounded && !state.inWater && prevVelY < -6.5) {
      landingCrouchStrength = Math.min(1, Math.max(0.28, (-prevVelY - 6) / 34));
      landingCrouchTimer = 0.26 + landingCrouchStrength * 0.22;
    }
    if (!state.grounded) {
      landingCrouchTimer = 0;
    } else if (landingCrouchTimer > 0) {
      landingCrouchTimer = Math.max(0, landingCrouchTimer - safeDt);
    }
    wasGrounded = state.grounded;
    prevVelY = state.vel.y;

    // Squash & stretch anchored cleanly at sole y = 0 so feet NEVER sink underground!
    const sy = state.squashY;
    const sxz = 1 / Math.sqrt(Math.max(0.65, sy));
    modelRoot.scale.set(HERO_SCALE * sxz, HERO_SCALE * sy, HERO_SCALE * sxz);

    // Independent character facing (`state.characterYaw`) — stays planted during 360° idle camera orbit!
    let targetYaw = state.characterYaw;
    if (state.wallClimbing) {
      targetYaw =
        state.wallRunMode === 'horizontal'
          ? Math.atan2(state.vel.x, state.vel.z)
          : Math.atan2(-state.wallNormal.x, -state.wallNormal.z);
    }

    let diff = targetYaw - root.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    root.rotation.y += diff * (1 - Math.exp(-15 * safeDt));

    const speedH = Math.hypot(state.vel.x, state.vel.z);
    const isStandingIdle =
      state.grounded &&
      !state.swinging &&
      !state.wallClimbing &&
      !state.inWater &&
      state.knockbackTimer <= 0 &&
      state.trainCarryTimer <= 0 &&
      speedH <= 1.2;

    // Idle fidget scheduler: triggers a random natural fidget every 5-9 seconds of standing idle,
    // and cancels smoothly back to movement/action the instant the player moves!
    if (isStandingIdle && landingCrouchTimer <= 0) {
      idleElapsed += safeDt;
      if (activeFidget === 'none') {
        if (idleElapsed >= nextFidgetAt) {
          const candidates = FIDGET_POOL.filter((f) => f !== lastFidget);
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          activeFidget = pick;
          lastFidget = pick;
          fidgetTime = 0;
          fidgetSide = Math.random() < 0.5 ? -1 : 1;
          fidgetDuration =
            pick === 'skylineScan'
              ? 3.7
              : pick === 'weightShift'
                ? 3.4
                : pick === 'checkWebShooter'
                  ? 3.3
                  : pick === 'adjustMask'
                    ? 3.0
                    : 2.8;
        }
      } else {
        fidgetTime += safeDt;
        if (fidgetTime >= fidgetDuration) {
          activeFidget = 'none';
          fidgetTime = 0;
          idleElapsed = 0;
          nextFidgetAt = 5.0 + Math.random() * 4.0; // Next fidget in 5-9 seconds
        }
      }
    } else {
      activeFidget = 'none';
      fidgetTime = 0;
      idleElapsed = 0;
      nextFidgetAt = 5.0 + Math.random() * 4.0;
    }

    // Right-handed Z rotation sign for downward-hanging limbs (-Y):
    // Left side (-X): NEGATIVE Z tilts OUTWARD away from torso!
    // Right side (+X): POSITIVE Z tilts OUTWARD away from torso!
    let bodyPitch = 0;
    let bodyRoll = 0;
    let hipsX = 0;
    let hipsY = 0.952;
    let torsoY = 0.055;
    let torsoPitch = 0;
    let torsoYaw = 0;
    let torsoRoll = 0;
    let torsoBreathScale = 1.0;

    // Natural heroic ready A-pose defaults (~14.5° outward arm clearance + ~19.5° elbow bend + relaxed forearm curve)
    let lShoulderX = 0.06;
    let rShoulderX = 0.06;
    let lShoulderZ = -0.25;
    let rShoulderZ = 0.25;
    let lElbowX = -0.34;
    let rElbowX = -0.34;
    let lElbowZ = 0.12;
    let rElbowZ = -0.12;

    // Shoulder-width athletic leg stance (~8° natural knee flex, flat horizontal soles at minY = 0.000!)
    let lHipX = -0.07;
    let rHipX = -0.07;
    let lHipZ = -0.118;
    let rHipZ = 0.118;
    let lKneeX = 0.14;
    let rKneeX = 0.14;
    let lAnkleX = -0.07;
    let rAnkleX = -0.07;
    let lAnkleZ = 0.118;
    let rAnkleZ = -0.118;
    let lAnkleY = -0.15;
    let rAnkleY = 0.15;

    let headPitch = 0;
    let headYaw = 0;
    let headRoll = 0;

    if (state.trainCarryTimer > 0) {
      // Stage 1 Unblocked Metro Train Impact: pinned/struggling strictly outside the front cab nose!
      const jitter = Math.sin(simTime * 46);
      const flail = Math.cos(simTime * 22);
      bodyPitch = -0.32 + jitter * 0.08;
      bodyRoll = flail * 0.22;
      hipsY = 0.88 + Math.abs(jitter) * 0.05;
      torsoPitch = -0.18;
      lShoulderX = -1.78 + flail * 0.35;
      rShoulderX = -1.78 - flail * 0.35;
      lShoulderZ = -0.42;
      rShoulderZ = 0.42;
      lElbowX = -0.42 + jitter * 0.14;
      rElbowX = -0.42 - jitter * 0.14;
      lElbowZ = 0.1;
      rElbowZ = -0.1;
      lHipX = -0.82 + flail * 0.22;
      rHipX = -0.62 - flail * 0.22;
      lHipZ = -0.14;
      rHipZ = 0.14;
      lKneeX = 1.18 + jitter * 0.16;
      rKneeX = 0.96 - jitter * 0.16;
      lAnkleX = 0.25;
      rAnkleX = 0.25;
      lAnkleZ = 0;
      rAnkleZ = 0;
      headPitch = -0.28 + jitter * 0.1;
    } else if (state.knockbackTimer > 0) {
      const t = state.knockbackTimer;
      bodyPitch = -0.95 - Math.sin(t * 14) * 0.55;
      bodyRoll = Math.cos(t * 12) * 0.65;
      hipsY = 0.96;
      lShoulderX = -1.6;
      rShoulderX = -1.1;
      lShoulderZ = -0.7;
      rShoulderZ = 0.7;
      lElbowX = -0.8;
      rElbowX = -0.8;
      lElbowZ = 0;
      rElbowZ = 0;
      lHipX = -0.95;
      rHipX = -0.55;
      lHipZ = -0.06;
      rHipZ = 0.06;
      lKneeX = 1.25;
      rKneeX = 0.85;
      lAnkleX = 0;
      rAnkleX = 0;
      lAnkleZ = 0;
      rAnkleZ = 0;
    } else if (state.meleeAnimTimer > 0 && state.meleeComboStep > 0) {
      // Dynamic 3-Hit Martial Arts Melee Combo + Aerial Uppercut!
      const step = state.meleeComboStep;
      const p = 1 - Math.min(1, state.meleeAnimTimer / 0.34);
      const snap = Math.sin(p * Math.PI);
      if (step === 1) {
        // Left Jab
        bodyPitch = 0.22 * snap;
        torsoYaw = -0.62 * snap;
        hipsY = 0.89;
        lShoulderX = -1.78 * snap;
        lShoulderZ = -0.15;
        lElbowX = -0.12;
        rShoulderX = -0.55;
        rShoulderZ = 0.38;
        rElbowX = -1.45;
        lHipX = -0.35;
        rHipX = 0.25;
        lKneeX = 0.55;
        rKneeX = 0.35;
        headYaw = 0.45 * snap;
      } else if (step === 2) {
        // Heavy Right Cross / Hook
        bodyPitch = 0.26 * snap;
        torsoYaw = 0.78 * snap;
        hipsY = 0.87;
        rShoulderX = -1.65 * snap;
        rShoulderZ = 0.42 * snap;
        rElbowX = -0.68 * snap;
        lShoulderX = -0.45;
        lShoulderZ = -0.45;
        lElbowX = -1.5;
        lHipX = 0.22;
        rHipX = -0.42;
        lKneeX = 0.35;
        rKneeX = 0.62;
        headYaw = -0.5 * snap;
      } else if (step === 3) {
        // Acrobatic Spinning Roundhouse Kick Finisher!
        bodyPitch = -0.22 * snap;
        bodyRoll = -0.55 * snap;
        torsoYaw = 1.15 * snap;
        hipsY = 0.96;
        rHipX = -1.68 * snap;
        rHipZ = 0.48 * snap;
        rKneeX = 0.14;
        lHipX = 0.12;
        lKneeX = 0.28;
        lShoulderX = -0.75;
        lShoulderZ = -0.82;
        rShoulderX = 0.65;
        rShoulderZ = 0.72;
        lElbowX = -0.85;
        rElbowX = -0.85;
        headYaw = -0.65 * snap;
      } else {
        // Aerial Uppercut Smash!
        bodyPitch = -0.28 * snap;
        torsoYaw = 0.58 * snap;
        hipsY = 1.02;
        rShoulderX = -2.65 * snap;
        rShoulderZ = 0.2;
        rElbowX = -0.35;
        lShoulderX = 0.6;
        lShoulderZ = -0.55;
        lElbowX = -0.95;
        lHipX = -0.95;
        rHipX = -0.28;
        lKneeX = 1.38;
        rKneeX = 0.65;
        headPitch = -0.32;
      }
    } else if (state.webShootAnimTimer > 0) {
      // Crisp Right-Click Web-Shooter Blast Thrust!
      const p = 1 - Math.min(1, state.webShootAnimTimer / 0.28);
      const snap = Math.sin(p * Math.PI);
      bodyPitch = 0.14 * snap;
      torsoYaw = -0.34 * snap;
      hipsY = state.grounded ? 0.9 : 0.96;
      rShoulderX = -1.62;
      rShoulderZ = 0.12;
      rElbowX = -0.08;
      lShoulderX = 0.42;
      lShoulderZ = -0.45;
      lElbowX = -0.88;
      lHipX = -0.32;
      rHipX = 0.18;
      lKneeX = 0.52;
      rKneeX = 0.34;
      headYaw = 0.24 * snap;
    } else if (state.wallClinging) {
      // Iconic Spider-Man Wall-Cling Crouch: palms & soles stuck firmly flat against building facade!
      const breath = Math.sin(simTime * 2.4) * 0.025;
      bodyPitch = 0.26 + breath;
      hipsY = 0.86;
      torsoPitch = 0.12;
      lShoulderX = -1.95;
      rShoulderX = -1.95;
      lShoulderZ = -0.58;
      rShoulderZ = 0.58;
      lElbowX = -0.78;
      rElbowX = -0.78;
      lElbowZ = 0.28;
      rElbowZ = -0.28;
      lHipX = -1.16;
      rHipX = -1.16;
      lHipZ = -0.42;
      rHipZ = 0.42;
      lKneeX = 1.64;
      rKneeX = 1.64;
      lAnkleX = -0.42;
      rAnkleX = -0.42;
      headPitch = -0.44;
    } else if (state.stoppingActive) {
      // HEROIC TRAIN / VEHICLE STOPPING BRACE OR FORWARD PUSHING STANCE (Hold Left Click [+ W/Up]!)
      const strain = state.stoppingIntensity;
      const tremor = strain > 0.05 ? Math.sin(simTime * 52) * 0.025 * strain : 0;
      if (state.pushingActive) {
        // Powerful forward-leaning superhero heave driving legs forward!
        const heave = Math.sin(simTime * 10.5);
        bodyPitch = 0.48 + tremor;
        bodyRoll = heave * 0.05;
        hipsY = 0.78 + Math.abs(heave) * 0.03;
        torsoPitch = 0.14;
        lShoulderX = -1.72;
        rShoulderX = -1.72;
        lShoulderZ = -0.18;
        rShoulderZ = 0.18;
        lElbowX = -0.22;
        rElbowX = -0.22;
        lHipX = -0.35 + heave * 0.48;
        rHipX = -0.35 - heave * 0.48;
        lHipZ = -0.14;
        rHipZ = 0.14;
        lKneeX = 0.82 + Math.max(0, -heave) * 0.45;
        rKneeX = 0.82 + Math.max(0, heave) * 0.45;
        lAnkleX = -0.35;
        rAnkleX = -0.35;
        headPitch = -0.28;
      } else {
        bodyPitch = -0.14 - strain * 0.12 + tremor;
        bodyRoll = tremor * 0.8;
        hipsY = 0.79 - strain * 0.06;
        torsoPitch = 0.16 + strain * 0.08;

        // Both arms & gloved palms thrust straight forward to absorb oncoming Metro train / bus impact
        lShoulderX = -1.52 + tremor * 1.4;
        rShoulderX = -1.52 - tremor * 1.4;
        lShoulderZ = -0.14;
        rShoulderZ = 0.14;
        lElbowX = -0.16 - strain * 0.12;
        rElbowX = -0.16 - strain * 0.12;
        lElbowZ = 0.08;
        rElbowZ = -0.08;

        // Wide, power-planted split leg stance gripping viaduct/asphalt
        lHipX = -0.58 - strain * 0.12;
        rHipX = 0.34 + strain * 0.10;
        lHipZ = -0.16;
        rHipZ = 0.16;
        lKneeX = 0.96 + strain * 0.18;
        rKneeX = 0.44 + strain * 0.12;
        lAnkleX = -0.38;
        rAnkleX = -0.52;
        lAnkleZ = 0.16;
        rAnkleZ = -0.16;
        lAnkleY = -0.18;
        rAnkleY = 0.24;
        headPitch = 0.10;
      }
    } else if (state.inWater) {
      const swim = Math.sin(simTime * 4.6);
      bodyPitch = 0.25 + swim * 0.08;
      hipsY = 0.96;
      lShoulderX = -1.35 + swim * 0.55;
      rShoulderX = -1.35 - swim * 0.55;
      lShoulderZ = -0.45;
      rShoulderZ = 0.45;
      lElbowX = -0.55;
      rElbowX = -0.55;
      lElbowZ = 0;
      rElbowZ = 0;
      lHipX = swim * 0.48;
      rHipX = -swim * 0.48;
      lHipZ = -0.05;
      rHipZ = 0.05;
      lKneeX = 0.45 + Math.max(0, swim) * 0.45;
      rKneeX = 0.45 + Math.max(0, -swim) * 0.45;
      lAnkleX = 0.2;
      rAnkleX = 0.2;
      lAnkleZ = 0;
      rAnkleZ = 0;
      headPitch = -0.28;
    } else if (state.swinging && state.anchor) {
      // Fluid pendulum poses responsive to vertical velocity (upswing tuck vs bottom whip) & A/D banking
      const isRight = state.anchor.side >= 0;
      const climbNorm = THREE.MathUtils.clamp(state.vel.y / 28, -1, 1);
      const climbPitch = THREE.MathUtils.clamp(-state.vel.y * 0.017, -0.46, 0.62);
      bodyPitch = 0.30 + climbPitch;
      bodyRoll = THREE.MathUtils.clamp(
        -state.steerBank * 0.48 + (isRight ? -0.15 : 0.15),
        -0.62,
        0.62,
      );
      torsoYaw = (isRight ? -0.22 : 0.22) - state.steerBank * 0.16;
      hipsY = 0.98;
      lElbowZ = 0;
      rElbowZ = 0;

      const trailArmSwing = 0.38 + Math.max(0, -climbNorm) * 0.35;
      if (isRight) {
        rShoulderX = -2.88 + climbNorm * 0.14;
        rShoulderZ = 0.14;
        rElbowX = -0.14;
        lShoulderX = trailArmSwing;
        lShoulderZ = -0.56 - state.steerBank * 0.14;
        lElbowX = -0.82;
      } else {
        lShoulderX = -2.88 + climbNorm * 0.14;
        lShoulderZ = -0.14;
        lElbowX = -0.14;
        rShoulderX = trailArmSwing;
        rShoulderZ = 0.56 - state.steerBank * 0.14;
        rElbowX = -0.82;
      }
      // Heroic asymmetric pendulum leg tuck (deeper tuck on upswing, stretched whip at bottom of arc)
      const tuck = 0.85 + Math.max(0, climbNorm) * 0.42;
      lHipX = isRight ? -0.92 * tuck : -0.34 * tuck;
      rHipX = isRight ? -0.34 * tuck : -0.92 * tuck;
      lHipZ = -0.06;
      rHipZ = 0.06;
      lKneeX = isRight ? 1.42 * Math.min(1.15, tuck) : 0.62;
      rKneeX = isRight ? 0.62 : 1.42 * Math.min(1.15, tuck);
      lAnkleX = 0.18;
      rAnkleX = 0.18;
      lAnkleZ = 0;
      rAnkleZ = 0;
      headPitch = -0.26 - climbNorm * 0.12;
      headYaw = -state.steerBank * 0.22;
    } else if (state.diving) {
      bodyPitch = 1.28;
      bodyRoll = -state.steerBank * 0.52;
      torsoYaw = -state.steerBank * 0.18;
      lShoulderX = 0.72;
      rShoulderX = 0.72;
      lShoulderZ = -0.38;
      rShoulderZ = 0.38;
      lElbowX = -0.35;
      rElbowX = -0.35;
      lElbowZ = 0;
      rElbowZ = 0;
      lHipX = 0.16;
      rHipX = 0.24;
      lHipZ = -0.04;
      rHipZ = 0.04;
      lKneeX = 0.28;
      rKneeX = 0.4;
      lAnkleX = 0.25;
      rAnkleX = 0.25;
      lAnkleZ = 0;
      rAnkleZ = 0;
      headPitch = -0.6;
      headYaw = -state.steerBank * 0.24;
    } else if (state.wallClimbing) {
      const s = Math.sin(state.stridePhase * 1.45);
      lElbowZ = 0;
      rElbowZ = 0;
      lHipZ = -0.04;
      rHipZ = 0.04;
      lAnkleX = 0;
      rAnkleX = 0;
      lAnkleZ = 0;
      rAnkleZ = 0;
      if (state.wallRunMode === 'horizontal') {
        bodyPitch = 0.32;
        bodyRoll = 0.58;
        torsoYaw = -s * 0.16;
        hipsY = 0.92 + Math.abs(s) * 0.05;
        lShoulderX = s * 1.1;
        rShoulderX = -s * 1.1;
        lElbowX = -0.95;
        rElbowX = -0.95;
        lHipX = -s * 1.0;
        rHipX = s * 1.0;
        lKneeX = Math.max(0.25, s * 1.15);
        rKneeX = Math.max(0.25, -s * 1.15);
      } else {
        bodyPitch = 0.56;
        hipsY = 0.92;
        torsoYaw = s * 0.14;
        lShoulderX = -1.6 + s * 0.85;
        rShoulderX = -1.6 - s * 0.85;
        lElbowX = -0.85;
        rElbowX = -0.85;
        lHipX = -0.85 - s * 0.7;
        rHipX = -0.85 + s * 0.7;
        lKneeX = 1.15 + s * 0.4;
        rKneeX = 1.15 - s * 0.4;
        headPitch = -0.35;
      }
    } else if (state.grounded) {
      if (speedH > 1.2) {
        // Expressive athletic walk -> run -> full sprint with smooth arm pump, knee drive & torso counter-twist
        const speedNorm = THREE.MathUtils.clamp((speedH - 1.2) / 26, 0.25, 1.25);
        const stride = Math.sin(state.stridePhase);
        const strideCos = Math.cos(state.stridePhase);
        const sprintBoost = state.sprinting ? 1.22 : 1.0;
        const amp = Math.min(1.22, (0.48 + speedNorm * 0.58) * sprintBoost);

        bodyPitch = 0.12 + Math.min(0.32, speedH * 0.0105);
        torsoYaw = -stride * 0.15 * Math.min(1.1, speedNorm);
        bodyRoll = stride * 0.045;
        hipsY = 0.935 + Math.abs(stride) * 0.048 * Math.min(1, speedNorm);

        lHipX = -stride * 0.94 * amp;
        rHipX = stride * 0.94 * amp;
        lHipZ = -0.032;
        rHipZ = 0.032;
        // High heel-kick recovery on trailing leg, crisp knee lift on lead leg
        lKneeX = Math.max(0.10, (stride > 0 ? stride * 1.22 : -strideCos * 0.35) * Math.min(1.15, amp));
        rKneeX = Math.max(0.10, (stride < 0 ? -stride * 1.22 : strideCos * 0.35) * Math.min(1.15, amp));

        lShoulderX = stride * 0.98 * amp;
        rShoulderX = -stride * 0.98 * amp;
        lShoulderZ = -0.18;
        rShoulderZ = 0.18;
        lElbowX = -0.88 - Math.max(0, -stride) * 0.48 * Math.min(1.1, amp);
        rElbowX = -0.88 - Math.max(0, stride) * 0.48 * Math.min(1.1, amp);
        lElbowZ = 0.08;
        rElbowZ = -0.08;

        lAnkleX = stride * 0.24;
        rAnkleX = -stride * 0.24;
        lAnkleZ = 0;
        rAnkleZ = 0;
        lAnkleY = 0;
        rAnkleY = 0;
        headPitch = -bodyPitch * 0.55;
      } else {
        // NATURAL HUMAN HEROIC READY IDLE POSE + CONTINUOUS BREATHING + 5–9s IDLE FIDGETS
        // Soles stay 100% planted & flush at minY = 0.000!
        const breath = Math.sin(simTime * 2.1);
        const breathChest = Math.sin(simTime * 2.1 - 0.35);
        const slowSway = Math.sin(simTime * 0.78);
        const glance = Math.sin(simTime * 0.54) * 0.10 + Math.sin(simTime * 1.18) * 0.03;

        bodyPitch = 0.02 + breath * 0.006;
        bodyRoll = slowSway * 0.014;
        hipsY = 0.952;
        torsoY = 0.055 + breath * 0.0085;
        torsoBreathScale = 1.0 + breathChest * 0.017;

        // Relaxed ~14.5° outward A-pose arms + ~19.5° soft elbow bend + subtle breathing lift
        lShoulderX = 0.06 - breath * 0.028;
        rShoulderX = 0.06 - breath * 0.028;
        lShoulderZ = -0.25 - breath * 0.026;
        rShoulderZ = 0.25 + breath * 0.026;
        lElbowX = -0.34 - breath * 0.032;
        rElbowX = -0.34 - breath * 0.032;
        lElbowZ = 0.12;
        rElbowZ = -0.12;

        // Shoulder-width athletic leg stance, subtle 8° knee flex, flat soles at y = 0
        lHipX = -0.07;
        rHipX = -0.07;
        lHipZ = -0.118;
        rHipZ = 0.118;
        lKneeX = 0.14;
        rKneeX = 0.14;
        lAnkleX = -0.07;
        rAnkleX = -0.07;
        lAnkleZ = 0.118;
        rAnkleZ = -0.118;
        lAnkleY = -0.15;
        rAnkleY = 0.15;

        headPitch = -0.02 + breath * 0.018;
        headYaw = glance;
        headRoll = Math.sin(simTime * 0.44) * 0.032;

        // Apply active random idle fidget smoothly blended in & out
        if (activeFidget !== 'none') {
          const p = Math.min(1, fidgetTime / fidgetDuration);
          const env = smoothstep(0.0, 0.18, p) * (1 - smoothstep(0.80, 1.0, p));

          if (activeFidget === 'weightShift') {
            // 1. Shift weight smoothly onto one leg (contrapposto stance, both soles planted!)
            const shift = env * fidgetSide;
            hipsX += shift * 0.036;
            hipsY -= env * 0.008;
            torsoRoll -= shift * 0.065;
            torsoYaw += shift * 0.05;
            if (fidgetSide > 0) {
              // Weight on right leg, left knee relaxes slightly
              lHipX -= env * 0.08;
              lKneeX += env * 0.16;
              lAnkleX -= env * 0.08;
              rHipX += env * 0.03;
              rKneeX -= env * 0.06;
              rAnkleX += env * 0.03;
              lShoulderZ -= env * 0.06;
              rShoulderZ -= env * 0.03;
              lElbowX -= env * 0.12;
            } else {
              rHipX -= env * 0.08;
              rKneeX += env * 0.16;
              rAnkleX -= env * 0.08;
              lHipX += env * 0.03;
              lKneeX -= env * 0.06;
              lAnkleX += env * 0.03;
              rShoulderZ += env * 0.06;
              lShoulderZ += env * 0.03;
              rElbowX -= env * 0.12;
            }
            headRoll += shift * 0.06;
            headYaw -= shift * 0.14;
          } else if (activeFidget === 'skylineScan') {
            // 2. Scan the Dhaka city skyline left -> right with subtle upper-body follow-through
            const scanWave = Math.sin(p * Math.PI * 2) * fidgetSide;
            headYaw = scanWave * 0.56 * env + glance * (1 - env);
            headPitch -= env * 0.15;
            headRoll = -scanWave * 0.06 * env;
            torsoYaw += scanWave * 0.18 * env;
            lShoulderX += scanWave * 0.07 * env;
            rShoulderX -= scanWave * 0.07 * env;
          } else if (activeFidget === 'adjustMask') {
            // 3A. Raise one hand lightly to adjust the mask / lightly scratch head/neck
            const tap = Math.sin(p * Math.PI * 4.5) * 0.08 * smoothstep(0.24, 0.36, p) * (1 - smoothstep(0.68, 0.80, p));
            if (fidgetSide > 0) {
              rShoulderX = THREE.MathUtils.lerp(rShoulderX, -1.52 + tap, env);
              rShoulderZ = THREE.MathUtils.lerp(rShoulderZ, 0.42, env);
              rElbowX = THREE.MathUtils.lerp(rElbowX, -1.76 - tap * 1.2, env);
              rElbowZ = THREE.MathUtils.lerp(rElbowZ, -0.34, env);
              headYaw = THREE.MathUtils.lerp(headYaw, -0.18, env);
              headRoll = THREE.MathUtils.lerp(headRoll, -0.11, env);
            } else {
              lShoulderX = THREE.MathUtils.lerp(lShoulderX, -1.52 + tap, env);
              lShoulderZ = THREE.MathUtils.lerp(lShoulderZ, -0.42, env);
              lElbowX = THREE.MathUtils.lerp(lElbowX, -1.76 - tap * 1.2, env);
              lElbowZ = THREE.MathUtils.lerp(lElbowZ, 0.34, env);
              headYaw = THREE.MathUtils.lerp(headYaw, 0.18, env);
              headRoll = THREE.MathUtils.lerp(headRoll, 0.11, env);
            }
            headPitch = THREE.MathUtils.lerp(headPitch, 0.06, env);
            torsoYaw += fidgetSide * -0.07 * env;
          } else if (activeFidget === 'checkWebShooter') {
            // 3B. Raise wrist web-shooter in front of chest and inspect / adjust nozzle
            const inspectTap = Math.sin(p * Math.PI * 4) * 0.06 * smoothstep(0.25, 0.38, p) * (1 - smoothstep(0.66, 0.78, p));
            lShoulderX = THREE.MathUtils.lerp(lShoulderX, -0.82, env);
            lShoulderZ = THREE.MathUtils.lerp(lShoulderZ, -0.15, env);
            lElbowX = THREE.MathUtils.lerp(lElbowX, -1.36, env);
            lElbowZ = THREE.MathUtils.lerp(lElbowZ, 0.44, env);

            rShoulderX = THREE.MathUtils.lerp(rShoulderX, -0.78 + inspectTap, env);
            rShoulderZ = THREE.MathUtils.lerp(rShoulderZ, 0.16, env);
            rElbowX = THREE.MathUtils.lerp(rElbowX, -1.42 - inspectTap, env);
            rElbowZ = THREE.MathUtils.lerp(rElbowZ, -0.46, env);

            headPitch = THREE.MathUtils.lerp(headPitch, 0.34, env);
            headYaw = THREE.MathUtils.lerp(headYaw, 0.10, env);
            torsoPitch += 0.06 * env;
          } else if (activeFidget === 'shoulderRoll') {
            // 4. Athletic shoulder roll / loosen-up stretch ready for action
            const rollAng = p * Math.PI * 2;
            const lift = Math.sin(rollAng) * env;
            const back = (1 - Math.cos(rollAng)) * 0.5 * env;
            torsoY += Math.max(0, lift) * 0.015;
            torsoPitch -= back * 0.07;
            lShoulderX += back * 0.20 - lift * 0.08;
            rShoulderX += back * 0.20 - lift * 0.08;
            lShoulderZ -= env * 0.09 + Math.max(0, lift) * 0.06;
            rShoulderZ += env * 0.09 + Math.max(0, lift) * 0.06;
            lElbowX -= back * 0.24;
            rElbowX -= back * 0.24;
            headRoll += Math.sin(rollAng) * 0.12 * env;
          }
        }
      }

      // Acrobatic superhero landing crouch overlay when hitting rooftops/ground
      if (landingCrouchTimer > 0) {
        const crouchEnv = Math.sin(
          Math.min(1, landingCrouchTimer / (0.26 + landingCrouchStrength * 0.22)) * Math.PI,
        ) * landingCrouchStrength;
        hipsY -= crouchEnv * 0.24;
        bodyPitch += crouchEnv * 0.52;
        lHipX -= crouchEnv * 0.72;
        rHipX -= crouchEnv * 0.58;
        lKneeX += crouchEnv * 1.18;
        rKneeX += crouchEnv * 0.96;
        lAnkleX -= crouchEnv * 0.46;
        rAnkleX -= crouchEnv * 0.38;
        lShoulderX = THREE.MathUtils.lerp(lShoulderX, -0.55, crouchEnv);
        rShoulderX = THREE.MathUtils.lerp(rShoulderX, 0.65, crouchEnv);
        lShoulderZ = THREE.MathUtils.lerp(lShoulderZ, -0.45, crouchEnv);
        rShoulderZ = THREE.MathUtils.lerp(rShoulderZ, 0.55, crouchEnv);
        lElbowX = THREE.MathUtils.lerp(lElbowX, -0.42, crouchEnv);
        rElbowX = THREE.MathUtils.lerp(rElbowX, -0.82, crouchEnv);
        headPitch -= crouchEnv * 0.36;
      }
    } else {
      // Expressive Spider-Man Airborne Poses (matching Reference Images 2, 3 & 4):
      // Web-Zip shooter thrust -> Iconic wide crouched mid-air leap -> Agile split aerial glide + A/D Banking
      const trickSpin = state.trickTimer > 0 ? Math.sin(state.trickTimer * Math.PI * 2.4) * 0.78 : 0;
      const isWebZipping = state.zipCooldown > 0.36;
      const rising = state.vel.y > 3.5;

      bodyPitch = (isWebZipping ? 0.42 : rising ? 0.24 : 0.28) + trickSpin;
      bodyRoll = -state.steerBank * 0.46;
      torsoYaw = -state.steerBank * 0.22 + (isWebZipping ? -0.28 : rising ? 0.14 : -0.08);

      if (isWebZipping) {
        // Classic Spider-Man web-shooter thrust pose (Reference Image 2!)
        rShoulderX = -1.68;
        rShoulderZ = 0.16;
        rElbowX = -0.14;
        lShoulderX = 0.58;
        lShoulderZ = -0.62;
        lElbowX = -0.92;
        lHipX = -1.16;
        rHipX = -0.52;
        lHipZ = -0.22;
        rHipZ = 0.22;
        lKneeX = 1.62;
        rKneeX = 1.05;
        headPitch = -0.24;
      } else if (rising) {
        // Iconic wide crouched Spider-Man mid-air leap (Reference Image 3!)
        lShoulderX = -1.24;
        rShoulderX = -1.24;
        lShoulderZ = -1.08;
        rShoulderZ = 1.08;
        lElbowX = -0.46;
        rElbowX = -0.46;
        lHipX = -1.18;
        rHipX = -1.12;
        lHipZ = -0.36;
        rHipZ = 0.36;
        lKneeX = 1.66;
        rKneeX = 1.58;
        headPitch = -0.16;
      } else {
        // Dynamic asymmetric aerial split glide / ready-to-swing pose (Reference Image 4!)
        lShoulderX = -1.18;
        rShoulderX = -0.62;
        lShoulderZ = -0.82 - state.steerBank * 0.16;
        rShoulderZ = 0.76 - state.steerBank * 0.16;
        lElbowX = -0.58;
        rElbowX = -0.78;
        lHipX = -1.04;
        rHipX = -0.26;
        lHipZ = -0.24;
        rHipZ = 0.14;
        lKneeX = 1.54;
        rKneeX = 0.68;
        headPitch = 0.12;
      }
      lElbowZ = 0;
      rElbowZ = 0;
      lAnkleX = 0.24;
      rAnkleX = 0.24;
      lAnkleZ = 0;
      rAnkleZ = 0;
      headYaw = -state.steerBank * 0.25;
    }

    hips.position.x = damp(hips.position.x, hipsX, 12, safeDt);
    hips.position.y = damp(hips.position.y, hipsY, 18, safeDt);
    torsoPivot.position.y = damp(torsoPivot.position.y, torsoY, 16, safeDt);
    torsoPivot.rotation.x = damp(torsoPivot.rotation.x, torsoPitch, 14, safeDt);
    torsoPivot.rotation.y = damp(torsoPivot.rotation.y, torsoYaw, 12, safeDt);
    torsoPivot.rotation.z = damp(torsoPivot.rotation.z, torsoRoll, 12, safeDt);

    const curBreath = damp(torsoMesh.scale.z, torsoBreathScale, 12, safeDt);
    torsoMesh.scale.set(1 + (curBreath - 1) * 0.55, 1, curBreath);

    hips.rotation.x = damp(hips.rotation.x, bodyPitch, 14, safeDt);
    hips.rotation.z = damp(hips.rotation.z, bodyRoll, 12, safeDt);

    headPivot.rotation.x = damp(headPivot.rotation.x, headPitch, 12, safeDt);
    headPivot.rotation.y = damp(headPivot.rotation.y, headYaw, 9, safeDt);
    headPivot.rotation.z = damp(headPivot.rotation.z, headRoll, 9, safeDt);

    leftArm.shoulder.rotation.x = damp(leftArm.shoulder.rotation.x, lShoulderX, 15, safeDt);
    rightArm.shoulder.rotation.x = damp(rightArm.shoulder.rotation.x, rShoulderX, 15, safeDt);
    leftArm.shoulder.rotation.z = damp(leftArm.shoulder.rotation.z, lShoulderZ, 15, safeDt);
    rightArm.shoulder.rotation.z = damp(rightArm.shoulder.rotation.z, rShoulderZ, 15, safeDt);
    leftArm.elbow.rotation.x = damp(leftArm.elbow.rotation.x, lElbowX, 15, safeDt);
    rightArm.elbow.rotation.x = damp(rightArm.elbow.rotation.x, rElbowX, 15, safeDt);
    leftArm.elbow.rotation.z = damp(leftArm.elbow.rotation.z, lElbowZ, 15, safeDt);
    rightArm.elbow.rotation.z = damp(rightArm.elbow.rotation.z, rElbowZ, 15, safeDt);

    leftLeg.hip.rotation.x = damp(leftLeg.hip.rotation.x, lHipX, 16, safeDt);
    rightLeg.hip.rotation.x = damp(rightLeg.hip.rotation.x, rHipX, 16, safeDt);
    leftLeg.hip.rotation.z = damp(leftLeg.hip.rotation.z, lHipZ, 16, safeDt);
    rightLeg.hip.rotation.z = damp(rightLeg.hip.rotation.z, rHipZ, 16, safeDt);
    leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, lKneeX, 16, safeDt);
    rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, rKneeX, 16, safeDt);
    leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, lAnkleX, 16, safeDt);
    rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, rAnkleX, 16, safeDt);
    leftLeg.ankle.rotation.z = damp(leftLeg.ankle.rotation.z, lAnkleZ, 16, safeDt);
    rightLeg.ankle.rotation.z = damp(rightLeg.ankle.rotation.z, rAnkleZ, 16, safeDt);
    leftLeg.ankle.rotation.y = damp(leftLeg.ankle.rotation.y, lAnkleY, 16, safeDt);
    rightLeg.ankle.rotation.y = damp(rightLeg.ankle.rotation.y, rAnkleY, 16, safeDt);
  };

  return {
    root,
    leftHandTip: leftArm.handTip,
    rightHandTip: rightArm.handTip,
    setSkin: applySkin,
    getSkin: () => currentSkinId,
    updatePose,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      activeTextures.torsoMap.dispose();
      activeTextures.torsoEmissive.dispose();
      activeTextures.limbMap.dispose();
      activeTextures.limbEmissive.dispose();
      activeTextures.headMap?.dispose();
      activeTextures.webAccentMap?.dispose();
    },
  };
}
