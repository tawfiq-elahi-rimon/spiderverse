import * as THREE from 'three';
import type { BossId } from './types';
import {
  createArcanePalmFlame,
  createDrDoomRig,
  createWebCocoon,
  type VillainRig,
} from './villainModels';

function createQuiltedEmeraldTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b6d49';
  ctx.fillRect(0, 0, 256, 256);

  const step = 32;
  ctx.strokeStyle = '#0e412c';
  ctx.lineWidth = 3;
  for (let y = -256; y < 512; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 256);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(256, y);
    ctx.lineTo(0, y + 256);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(130, 240, 185, 0.24)';
  ctx.lineWidth = 1.5;
  for (let y = -254; y < 512; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = 4;
  return tex;
}

function createHaloRuneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const cx = 128;
  const cy = 128;

  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * 98, cy + Math.sin(a) * 98);
    ctx.rotate(a + Math.PI * 0.5);
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#fde047';
    ctx.fillRect(-3, -7, 6, 14);
    ctx.restore();
  }

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 108, cy + Math.sin(a) * 108);
    ctx.lineTo(cx + Math.cos(a) * 124, cy + Math.sin(a) * 124);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface RigBuilderCtx {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
  hitMaterials: THREE.MeshStandardMaterial[];
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T, flashable?: boolean) => T;
  trackTex: <T extends THREE.Texture>(t: T) => T;
  finalize: (parts: {
    leftArm: THREE.Group;
    rightArm: THREE.Group;
    leftLeg: THREE.Group;
    rightLeg: THREE.Group;
    capePivot: THREE.Group;
    magicFlame: THREE.Group;
    magicFlameRight?: THREE.Group;
    gliderGroup?: THREE.Group;
    haloGroup?: THREE.Group;
    cocoonRadius?: number;
    cocoonHeight?: number;
    cocoonCenterY?: number;
  }) => VillainRig;
}

function createRigCtx(): RigBuilderCtx {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const hitMaterials: THREE.MeshStandardMaterial[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T, flashable = false): T => {
    materials.push(m);
    if (flashable && m instanceof THREE.MeshStandardMaterial) {
      hitMaterials.push(m);
    }
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const finalize: RigBuilderCtx['finalize'] = (parts) => {
    const cocoon = createWebCocoon(
      parts.cocoonRadius ?? 0.82,
      parts.cocoonHeight ?? 2.45,
      parts.cocoonCenterY ?? 1.85,
    );
    bodyGroup.add(cocoon.group);
    geometries.push(...cocoon.geometries);
    materials.push(...cocoon.materials);

    const baseEmissives = hitMaterials.map((m) => m.emissive.clone());

    return {
      root,
      bodyGroup,
      leftArm: parts.leftArm,
      rightArm: parts.rightArm,
      leftLeg: parts.leftLeg,
      rightLeg: parts.rightLeg,
      capePivot: parts.capePivot,
      magicFlame: parts.magicFlame,
      magicFlameRight: parts.magicFlameRight,
      gliderGroup: parts.gliderGroup,
      haloGroup: parts.haloGroup,
      webCocoon: cocoon.group,
      hitMaterials,
      baseEmissives,
      dispose: () => {
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
        for (const t of textures) t.dispose();
      },
    };
  };

  return {
    root,
    bodyGroup,
    geometries,
    materials,
    textures,
    hitMaterials,
    trackGeo,
    trackMat,
    trackTex,
    finalize,
  };
}

function buildHumanoidLeg(
  ctx: RigBuilderCtx,
  side: -1 | 1,
  opts: {
    hipX: number;
    thighMat: THREE.Material;
    shinMat: THREE.Material;
    bootMat: THREE.Material;
    kneeMat?: THREE.Material;
    thickness?: number;
  },
): THREE.Group {
  const k = opts.thickness ?? 1.0;
  const pivot = new THREE.Group();
  pivot.position.set(side * opts.hipX, 1.62, 0);

  const thigh = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(0.19 * k, 0.16 * k, 0.82, 10)),
    opts.thighMat,
  );
  thigh.position.set(0, -0.38, 0);
  pivot.add(thigh);

  const knee = new THREE.Mesh(
    ctx.trackGeo(new THREE.BoxGeometry(0.24 * k, 0.22, 0.25 * k)),
    opts.kneeMat ?? opts.shinMat,
  );
  knee.position.set(0, -0.74, 0.04);
  pivot.add(knee);

  const shin = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(0.165 * k, 0.14 * k, 0.76, 10)),
    opts.shinMat,
  );
  shin.position.set(0, -1.14, 0.01);
  pivot.add(shin);

  const boot = new THREE.Mesh(
    ctx.trackGeo(new THREE.BoxGeometry(0.24 * k, 0.2, 0.44 * k)),
    opts.bootMat,
  );
  boot.position.set(0, -1.52, 0.09);
  pivot.add(boot);

  return pivot;
}

function buildHumanoidArm(
  ctx: RigBuilderCtx,
  side: -1 | 1,
  opts: {
    shoulderX: number;
    shoulderY: number;
    pauldronMat?: THREE.Material;
    upperMat: THREE.Material;
    forearmMat: THREE.Material;
    handMat: THREE.Material;
    thickness?: number;
    pauldronScale?: number;
  },
): THREE.Group {
  const k = opts.thickness ?? 1.0;
  const pivot = new THREE.Group();
  pivot.position.set(side * opts.shoulderX, opts.shoulderY, 0);

  if (opts.pauldronMat) {
    const ps = opts.pauldronScale ?? 1.0;
    const pauldron = new THREE.Mesh(
      ctx.trackGeo(new THREE.SphereGeometry(0.23 * k * ps, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65)),
      opts.pauldronMat,
    );
    pauldron.scale.set(1.12, 0.92, 1.08);
    pivot.add(pauldron);
  }

  const upper = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(0.145 * k, 0.13 * k, 0.66, 10)),
    opts.upperMat,
  );
  upper.position.set(0, -0.35, 0);
  pivot.add(upper);

  const forearm = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(0.15 * k, 0.125 * k, 0.62, 10)),
    opts.forearmMat,
  );
  forearm.position.set(0, -0.92, 0.07);
  forearm.rotation.x = -0.2;
  pivot.add(forearm);

  const hand = new THREE.Mesh(
    ctx.trackGeo(new THREE.BoxGeometry(0.16 * k, 0.2, 0.17 * k)),
    opts.handMat,
  );
  hand.position.set(0, -1.28, 0.14);
  pivot.add(hand);

  return pivot;
}

function createMysterioRig(): VillainRig {
  const ctx = createRigCtx();
  const quiltedTex = ctx.trackTex(createQuiltedEmeraldTexture());

  const suitMat = ctx.trackMat(
    new THREE.MeshStandardMaterial({ map: quiltedTex, roughness: 0.56, metalness: 0.18 }),
    true,
  );
  const purpleMat = ctx.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b21a8, roughness: 0.72, metalness: 0.1, side: THREE.DoubleSide }),
    true,
  );
  const goldMat = ctx.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd4a438, roughness: 0.28, metalness: 0.86 }),
    true,
  );
  const glassDomeMat = ctx.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa7f3d0,
      emissive: 0x10b981,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.18,
      transparent: true,
      opacity: 0.52,
    }),
  );
  const mistCoreMat = ctx.trackMat(
    new THREE.MeshBasicMaterial({ color: 0x34f5b2, transparent: true, opacity: 0.88 }),
  );
  const mistSwirlMat = ctx.trackMat(
    new THREE.MeshBasicMaterial({ color: 0x99ffe0, transparent: true, opacity: 0.75 }),
  );

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.28, thighMat: suitMat, shinMat: purpleMat, bootMat: purpleMat, kneeMat: goldMat });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.28, thighMat: suitMat, shinMat: purpleMat, bootMat: purpleMat, kneeMat: goldMat });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.55, 0.42, 1.24, 12)), suitMat);
  torso.position.set(0, 2.3, 0);
  torso.scale.set(1.04, 1, 0.76);
  ctx.bodyGroup.add(torso);

  const belt = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.18, 12)), goldMat);
  belt.position.set(0, 1.7, 0);
  belt.scale.set(1.04, 1, 0.8);
  ctx.bodyGroup.add(belt);

  const collar = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.52, 0.15, 8, 16)), purpleMat);
  collar.position.set(0, 2.9, -0.02);
  collar.rotation.x = Math.PI * 0.5;
  ctx.bodyGroup.add(collar);

  for (const side of [-1, 1]) {
    const clasp = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.22, 0.2, 0.08)), goldMat);
    clasp.position.set(side * 0.42, 2.84, 0.34);
    ctx.bodyGroup.add(clasp);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.36, 0.02);
  ctx.bodyGroup.add(headGroup);

  const neckRing = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.16, 16)), goldMat);
  neckRing.position.set(0, -0.34, 0);
  headGroup.add(neckRing);

  const dome = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.45, 18, 14)), glassDomeMat);
  headGroup.add(dome);

  const mistSpin = new THREE.Group();
  headGroup.add(mistSpin);
  const mistCore = new THREE.Mesh(ctx.trackGeo(new THREE.DodecahedronGeometry(0.24, 1)), mistCoreMat);
  mistSpin.add(mistCore);
  for (let i = 0; i < 3; i++) {
    const wisp = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.27, 0.045, 6, 12)), mistSwirlMat);
    wisp.rotation.set(i * 0.9, i * 1.1, 0.4);
    mistSpin.add(wisp);
  }

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.9, -0.3);
  ctx.bodyGroup.add(capePivot);
  const cape = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.72, 2.6, 0.07)), purpleMat);
  cape.position.set(0, -1.28, -0.1);
  cape.rotation.x = 0.12;
  capePivot.add(cape);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.68, shoulderY: 2.74, pauldronMat: goldMat, upperMat: suitMat, forearmMat: purpleMat, handMat: purpleMat, pauldronScale: 1.15 });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.68, shoulderY: 2.74, pauldronMat: goldMat, upperMat: suitMat, forearmMat: purpleMat, handMat: purpleMat, pauldronScale: 1.15 });
  leftArm.rotation.z = -0.18;
  rightArm.rotation.z = 0.18;
  ctx.bodyGroup.add(leftArm, rightArm);

  const palmFlame = createArcanePalmFlame(0x22ff99);
  palmFlame.group.position.set(0, -1.34, 0.28);
  leftArm.add(palmFlame.group);
  ctx.geometries.push(...palmFlame.geometries);
  ctx.materials.push(...palmFlame.materials);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: palmFlame.group, haloGroup: mistSpin });
}

function createGreenGoblinRig(): VillainRig {
  const ctx = createRigCtx();

  const emeraldArmorMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x2e8b3c, roughness: 0.26, metalness: 0.78 }), true);
  const darkUnderMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x1e2422, roughness: 0.75, metalness: 0.2 }));
  const violetMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x582c83, roughness: 0.66, metalness: 0.14, side: THREE.DoubleSide }), true);
  const gliderSteelMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.3, metalness: 0.88 }));
  const yellowEyeMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xffd024 }));
  const bombCoreMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xff7b00 }));
  const bombGlowMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xffc83b, transparent: true, opacity: 0.55 }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.28, thighMat: emeraldArmorMat, shinMat: violetMat, bootMat: emeraldArmorMat, kneeMat: emeraldArmorMat });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.28, thighMat: emeraldArmorMat, shinMat: violetMat, bootMat: emeraldArmorMat, kneeMat: emeraldArmorMat });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.54, 0.4, 1.22, 8)), emeraldArmorMat);
  torso.position.set(0, 2.3, 0);
  torso.scale.set(1.06, 1, 0.78);
  ctx.bodyGroup.add(torso);

  const chestPlate = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.76, 0.56, 0.44)), emeraldArmorMat);
  chestPlate.position.set(0, 2.52, 0.12);
  ctx.bodyGroup.add(chestPlate);

  const belt = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.18, 12)), violetMat);
  belt.position.set(0, 1.72, 0);
  ctx.bodyGroup.add(belt);
  for (const side of [-1, 1]) {
    const pouch = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.18, 0.22, 0.22)), violetMat);
    pouch.position.set(side * 0.44, 1.72, 0.12);
    ctx.bodyGroup.add(pouch);
  }

  const cowl = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.48, 0.14, 8, 14)), violetMat);
  cowl.position.set(0, 2.9, 0);
  cowl.rotation.x = Math.PI * 0.5;
  ctx.bodyGroup.add(cowl);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.24, 0.04);
  ctx.bodyGroup.add(headGroup);

  const mask = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.22, 0.16, 0.48, 8)), emeraldArmorMat);
  headGroup.add(mask);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.1, 0.042, 0.05)), yellowEyeMat);
    eye.position.set(side * 0.085, 0.04, 0.2);
    eye.rotation.z = side * -0.28;
    headGroup.add(eye);
  }

  const hood = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.42, 0.82, 9)), violetMat);
  hood.position.set(0, 0.16, -0.08);
  hood.rotation.x = -0.32;
  headGroup.add(hood);

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.86, -0.28);
  ctx.bodyGroup.add(capePivot);
  const scarf = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.64, 0.95, 0.06)), violetMat);
  scarf.position.set(0, -0.45, -0.06);
  scarf.rotation.x = 0.22;
  capePivot.add(scarf);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.66, shoulderY: 2.74, pauldronMat: emeraldArmorMat, upperMat: darkUnderMat, forearmMat: emeraldArmorMat, handMat: emeraldArmorMat });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.66, shoulderY: 2.74, pauldronMat: emeraldArmorMat, upperMat: darkUnderMat, forearmMat: emeraldArmorMat, handMat: emeraldArmorMat });
  leftArm.rotation.z = -0.18;
  rightArm.rotation.z = 0.18;
  ctx.bodyGroup.add(leftArm, rightArm);

  const pumpkinGroup = new THREE.Group();
  pumpkinGroup.position.set(0, -1.36, 0.24);
  const bombCore = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.18, 12, 10)), bombCoreMat);
  const bombHalo = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.27, 10, 8)), bombGlowMat);
  pumpkinGroup.add(bombCore, bombHalo);
  rightArm.add(pumpkinGroup);

  const gliderGroup = new THREE.Group();
  gliderGroup.position.set(0, -0.08, 0.04);
  const gliderBody = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.8, 0.16, 1.05)), gliderSteelMat);
  gliderGroup.add(gliderBody);
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.45, 0.1, 0.62)), gliderSteelMat);
    wing.position.set(side * 1.02, 0.04, -0.08);
    wing.rotation.y = side * -0.26;
    wing.rotation.z = side * 0.1;
    gliderGroup.add(wing);

    const wingTip = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.22, 0.55, 4)), emeraldArmorMat);
    wingTip.position.set(side * 1.72, 0.14, -0.22);
    wingTip.rotation.z = side * -Math.PI * 0.5;
    gliderGroup.add(wingTip);

    const thruster = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.35, 8)), bombCoreMat);
    thruster.rotation.x = Math.PI * 0.5;
    thruster.position.set(side * 0.32, -0.04, -0.62);
    gliderGroup.add(thruster);
  }
  gliderGroup.visible = false;
  ctx.bodyGroup.add(gliderGroup);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: pumpkinGroup, gliderGroup });
}

function createRedSkullRig(): VillainRig {
  const ctx = createRigCtx();

  const coatMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.62, metalness: 0.16, side: THREE.DoubleSide }), true);
  const vestMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.52, metalness: 0.24 }), true);
  const skullRedMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xc22026, roughness: 0.42, metalness: 0.12 }), true);
  const leatherBrownMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b352a, roughness: 0.68, metalness: 0.1 }));
  const steelMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.28, metalness: 0.85 }));
  const socketMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x160405, roughness: 0.9 }));
  const eyeGlowMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xff3b3b }));
  const cyanEnergyMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0x22d3ee }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.28, thighMat: coatMat, shinMat: coatMat, bootMat: vestMat, kneeMat: vestMat });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.28, thighMat: coatMat, shinMat: coatMat, bootMat: vestMat, kneeMat: vestMat });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.55, 0.44, 1.26, 10)), vestMat);
  torso.position.set(0, 2.32, 0);
  torso.scale.set(1.04, 1, 0.78);
  ctx.bodyGroup.add(torso);

  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.28, 1.18, 0.44)), coatMat);
    lapel.position.set(side * 0.44, 2.34, 0.04);
    lapel.rotation.z = side * -0.07;
    ctx.bodyGroup.add(lapel);

    const buckle = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.14, 0.08, 0.08)), steelMat);
    buckle.position.set(side * 0.36, 2.86, 0.3);
    ctx.bodyGroup.add(buckle);

    const coatSide = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.32, 1.18, 0.56)), coatMat);
    coatSide.position.set(side * 0.48, 1.05, -0.04);
    coatSide.rotation.z = side * -0.14;
    ctx.bodyGroup.add(coatSide);
  }

  const belt = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.47, 0.47, 0.18, 12)), leatherBrownMat);
  belt.position.set(0, 1.72, 0);
  ctx.bodyGroup.add(belt);
  const beltBuckle = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.18, 0.16, 0.08)), steelMat);
  beltBuckle.position.set(0, 1.72, 0.44);
  ctx.bodyGroup.add(beltBuckle);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.24, 0.04);
  ctx.bodyGroup.add(headGroup);

  const cranium = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.26, 12, 10)), skullRedMat);
  cranium.position.set(0, 0.06, 0);
  cranium.scale.set(0.94, 1.08, 1.02);
  headGroup.add(cranium);

  const jaw = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.28, 0.22, 0.26)), skullRedMat);
  jaw.position.set(0, -0.16, 0.06);
  headGroup.add(jaw);

  for (const side of [-1, 1]) {
    const socket = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.065, 8, 8)), socketMat);
    socket.position.set(side * 0.09, 0.04, 0.21);
    headGroup.add(socket);

    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.028, 6, 6)), eyeGlowMat);
    eye.position.set(side * 0.09, 0.04, 0.26);
    headGroup.add(eye);
  }
  const noseHole = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.05, 0.08, 0.05)), socketMat);
  noseHole.position.set(0, -0.04, 0.24);
  headGroup.add(noseHole);

  const teeth = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.18, 0.07, 0.05)), steelMat);
  teeth.position.set(0, -0.17, 0.19);
  headGroup.add(teeth);

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.86, -0.28);
  ctx.bodyGroup.add(capePivot);
  const coatBack = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.24, 2.38, 0.08)), coatMat);
  coatBack.position.set(0, -1.2, -0.06);
  coatBack.rotation.x = 0.08;
  capePivot.add(coatBack);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.66, shoulderY: 2.74, upperMat: coatMat, forearmMat: coatMat, handMat: vestMat });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.66, shoulderY: 2.74, upperMat: coatMat, forearmMat: coatMat, handMat: vestMat });
  leftArm.rotation.z = -0.16;
  rightArm.rotation.z = 0.16;
  ctx.bodyGroup.add(leftArm, rightArm);

  const pistolGroup = new THREE.Group();
  pistolGroup.position.set(0, -1.32, 0.3);
  const barrel = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.12, 0.14, 0.56)), steelMat);
  barrel.position.set(0, 0, 0.18);
  const muzzle = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.1, 8, 8)), cyanEnergyMat);
  muzzle.position.set(0, 0, 0.5);
  pistolGroup.add(barrel, muzzle);
  rightArm.add(pistolGroup);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: pistolGroup });
}

function createUltronRig(): VillainRig {
  const ctx = createRigCtx();

  const titaniumMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x64707d, roughness: 0.22, metalness: 0.92 }), true);
  const darkJointMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x262d35, roughness: 0.36, metalness: 0.84 }), true);
  const crimsonGlowMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xff2442 }));
  const crimsonCoreMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xffb3be }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.32, thighMat: titaniumMat, shinMat: titaniumMat, bootMat: darkJointMat, kneeMat: darkJointMat, thickness: 1.08 });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.32, thighMat: titaniumMat, shinMat: titaniumMat, bootMat: darkJointMat, kneeMat: darkJointMat, thickness: 1.08 });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.64, 0.42, 1.3, 10)), titaniumMat);
  torso.position.set(0, 2.34, 0);
  torso.scale.set(1.08, 1, 0.8);
  ctx.bodyGroup.add(torso);

  const ribCore = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.46, 0.4, 0.56, 10)), darkJointMat);
  ribCore.position.set(0, 1.88, 0.04);
  ctx.bodyGroup.add(ribCore);

  const reactorRing = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.18, 0.045, 8, 16)), darkJointMat);
  reactorRing.position.set(0, 2.52, 0.46);
  ctx.bodyGroup.add(reactorRing);

  const reactorGlow = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.145, 12, 10)), crimsonGlowMat);
  reactorGlow.position.set(0, 2.52, 0.45);
  ctx.bodyGroup.add(reactorGlow);

  const reactorInner = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.08, 8, 8)), crimsonCoreMat);
  reactorInner.position.set(0, 2.52, 0.52);
  ctx.bodyGroup.add(reactorInner);

  for (const side of [-1, 1]) {
    const vent = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.08)), crimsonGlowMat);
    vent.position.set(side * 0.36, 2.24, 0.38);
    vent.rotation.z = side * 0.35;
    ctx.bodyGroup.add(vent);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.3, 0.03);
  ctx.bodyGroup.add(headGroup);

  const helmet = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.27, 14, 12)), titaniumMat);
  helmet.scale.set(0.92, 1.14, 1.05);
  headGroup.add(helmet);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.11, 0.04, 0.06)), crimsonGlowMat);
    eye.position.set(side * 0.095, 0.04, 0.24);
    eye.rotation.z = side * -0.22;
    headGroup.add(eye);
  }

  const jawGlow = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.18, 0.09, 0.06)), crimsonGlowMat);
  jawGlow.position.set(0, -0.13, 0.23);
  headGroup.add(jawGlow);

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.7, -0.34);
  ctx.bodyGroup.add(capePivot);
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.16, 0.65, 0.26)), darkJointMat);
    fin.position.set(side * 0.28, -0.1, -0.05);
    fin.rotation.z = side * -0.18;
    capePivot.add(fin);
  }

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.78, shoulderY: 2.78, pauldronMat: titaniumMat, upperMat: darkJointMat, forearmMat: titaniumMat, handMat: darkJointMat, thickness: 1.12, pauldronScale: 1.25 });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.78, shoulderY: 2.78, pauldronMat: titaniumMat, upperMat: darkJointMat, forearmMat: titaniumMat, handMat: darkJointMat, thickness: 1.12, pauldronScale: 1.25 });
  leftArm.rotation.z = -0.2;
  rightArm.rotation.z = 0.2;
  ctx.bodyGroup.add(leftArm, rightArm);

  const palmFlame = createArcanePalmFlame(0xff2442);
  palmFlame.group.position.set(0, -1.36, 0.28);
  rightArm.add(palmFlame.group);
  ctx.geometries.push(...palmFlame.geometries);
  ctx.materials.push(...palmFlame.materials);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: palmFlame.group });
}

function createHelaRig(): VillainRig {
  const ctx = createRigCtx();

  const obsidianMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x1b2429, roughness: 0.34, metalness: 0.72, side: THREE.DoubleSide }), true);
  const cloakMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x0f1619, roughness: 0.82, metalness: 0.08, side: THREE.DoubleSide }), true);
  const paleSkinMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xb7c6cc, roughness: 0.52, metalness: 0.06 }), true);
  const emeraldGlowMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0x10ff9c }));
  const emeraldBladeMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0x34f5a8, transparent: true, opacity: 0.92 }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.25, thighMat: obsidianMat, shinMat: obsidianMat, bootMat: obsidianMat, thickness: 0.88 });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.25, thighMat: obsidianMat, shinMat: obsidianMat, bootMat: obsidianMat, thickness: 0.88 });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.46, 0.34, 1.24, 10)), obsidianMat);
  torso.position.set(0, 2.3, 0);
  torso.scale.set(1.0, 1, 0.74);
  ctx.bodyGroup.add(torso);

  for (const gemY of [2.62, 2.24, 1.76]) {
    const gem = new THREE.Mesh(ctx.trackGeo(new THREE.OctahedronGeometry(0.09, 0)), emeraldGlowMat);
    gem.position.set(0, gemY, 0.36);
    gem.scale.set(0.75, 1.25, 0.5);
    ctx.bodyGroup.add(gem);
  }

  const tabard = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.44, 1.24, 0.08)), obsidianMat);
  tabard.position.set(0, 1.08, 0.28);
  ctx.bodyGroup.add(tabard);

  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.24, 0.72, 4)), obsidianMat);
    wing.position.set(side * 0.64, 2.86, 0);
    wing.rotation.z = side * -1.1;
    ctx.bodyGroup.add(wing);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.24, 0.03);
  ctx.bodyGroup.add(headGroup);

  const head = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.22, 12, 10)), paleSkinMat);
  head.scale.set(0.88, 1.12, 0.94);
  headGroup.add(head);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.07, 0.025, 0.04)), emeraldGlowMat);
    eye.position.set(side * 0.075, 0.03, 0.19);
    headGroup.add(eye);

    const branch1 = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.06, 0.96, 5)), obsidianMat);
    branch1.position.set(side * 0.22, 0.56, -0.02);
    branch1.rotation.z = side * -0.35;
    headGroup.add(branch1);

    const branch2 = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.055, 0.9, 5)), obsidianMat);
    branch2.position.set(side * 0.52, 0.48, -0.04);
    branch2.rotation.z = side * -0.78;
    headGroup.add(branch2);

    const branch3 = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.045, 0.65, 5)), obsidianMat);
    branch3.position.set(side * 0.68, 0.22, -0.02);
    branch3.rotation.z = side * -1.18;
    headGroup.add(branch3);
  }
  const crownGem = new THREE.Mesh(ctx.trackGeo(new THREE.OctahedronGeometry(0.075, 0)), emeraldGlowMat);
  crownGem.position.set(0, 0.24, 0.18);
  headGroup.add(crownGem);

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.86, -0.26);
  ctx.bodyGroup.add(capePivot);
  const cloak = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.56, 2.55, 0.06)), cloakMat);
  cloak.position.set(0, -1.26, -0.08);
  cloak.rotation.x = 0.12;
  capePivot.add(cloak);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.58, shoulderY: 2.72, upperMat: obsidianMat, forearmMat: obsidianMat, handMat: paleSkinMat, thickness: 0.85 });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.58, shoulderY: 2.72, upperMat: obsidianMat, forearmMat: obsidianMat, handMat: paleSkinMat, thickness: 0.85 });
  leftArm.rotation.z = -0.18;
  rightArm.rotation.z = 0.2;
  ctx.bodyGroup.add(leftArm, rightArm);

  const swordGroup = new THREE.Group();
  swordGroup.position.set(0, -1.32, 0.22);
  swordGroup.rotation.x = 0.35;
  const hilt = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6)), obsidianMat);
  const guard = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.42, 0.08, 0.08)), obsidianMat);
  guard.position.set(0, 0.18, 0);
  const blade = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.11, 2.1, 4)), emeraldBladeMat);
  blade.position.set(0, 1.24, 0);
  blade.scale.set(1.0, 1.0, 0.28);
  swordGroup.add(hilt, guard, blade);
  rightArm.add(swordGroup);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: swordGroup });
}

function createWorldBreakerHulkRig(): VillainRig {
  const ctx = createRigCtx();

  const skinMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c8f38, roughness: 0.58, metalness: 0.05 }), true);
  const bronzeMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xa66a38, roughness: 0.36, metalness: 0.76 }), true);
  const steelMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.34, metalness: 0.82 }), true);
  const leatherMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b281c, roughness: 0.78, metalness: 0.08, side: THREE.DoubleSide }));
  const eyeGlowMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xd9f99d }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.42, thighMat: skinMat, shinMat: steelMat, bootMat: steelMat, kneeMat: steelMat, thickness: 1.52 });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.42, thighMat: skinMat, shinMat: steelMat, bootMat: steelMat, kneeMat: steelMat, thickness: 1.52 });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.88, 0.64, 1.38, 12)), skinMat);
  torso.position.set(0, 2.38, 0);
  torso.scale.set(1.16, 1, 0.84);
  ctx.bodyGroup.add(torso);

  const strap = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.52, 0.18, 0.14)), leatherMat);
  strap.position.set(0, 2.48, 0.56);
  strap.rotation.z = 0.56;
  ctx.bodyGroup.add(strap);

  const belt = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.7, 0.7, 0.24, 12)), leatherMat);
  belt.position.set(0, 1.72, 0);
  ctx.bodyGroup.add(belt);
  const buckle = new THREE.Mesh(ctx.trackGeo(new THREE.OctahedronGeometry(0.22, 0)), steelMat);
  buckle.position.set(0, 1.72, 0.68);
  buckle.scale.set(1.1, 1.0, 0.45);
  ctx.bodyGroup.add(buckle);

  const kilt = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.72, 0.92, 0.14)), leatherMat);
  kilt.position.set(0, 1.2, 0.54);
  ctx.bodyGroup.add(kilt);
  for (const side of [-1, 1]) {
    const hipPlate = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.32, 0.74, 0.76)), steelMat);
    hipPlate.position.set(side * 0.68, 1.36, 0);
    hipPlate.rotation.z = side * -0.16;
    ctx.bodyGroup.add(hipPlate);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.24, 0.12);
  ctx.bodyGroup.add(headGroup);

  const skull = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.33, 12, 10)), skinMat);
  skull.scale.set(0.98, 1.06, 1.04);
  headGroup.add(skull);

  const jaw = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.46, 0.22, 0.36)), skinMat);
  jaw.position.set(0, -0.18, 0.12);
  headGroup.add(jaw);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.09, 0.032, 0.04)), eyeGlowMat);
    eye.position.set(side * 0.1, 0.04, 0.31);
    headGroup.add(eye);
  }

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.7, -0.5);
  ctx.bodyGroup.add(capePivot);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 1.08, shoulderY: 2.8, upperMat: skinMat, forearmMat: bronzeMat, handMat: skinMat, thickness: 1.56 });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 1.08, shoulderY: 2.8, pauldronMat: bronzeMat, upperMat: skinMat, forearmMat: bronzeMat, handMat: skinMat, thickness: 1.56, pauldronScale: 1.55 });

  for (let i = 0; i < 3; i++) {
    const spike = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.09, 0.38, 6)), steelMat);
    spike.position.set(0.16 + i * 0.12, 0.34 - i * 0.1, 0.08 - i * 0.06);
    spike.rotation.z = -0.35 - i * 0.35;
    rightArm.add(spike);
  }
  for (const arm of [leftArm, rightArm]) {
    const sideDir = arm === leftArm ? -1 : 1;
    for (let s = 0; s < 3; s++) {
      const bSpike = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.065, 0.24, 5)), steelMat);
      bSpike.position.set(sideDir * 0.26, -0.76 - s * 0.16, 0.08);
      bSpike.rotation.z = sideDir * -Math.PI * 0.5;
      arm.add(bSpike);
    }
  }

  leftArm.rotation.z = -0.26;
  rightArm.rotation.z = 0.26;
  ctx.bodyGroup.add(leftArm, rightArm);

  const seismicAura = createArcanePalmFlame(0xf59e0b);
  seismicAura.group.position.set(0, -1.36, 0.22);
  seismicAura.group.scale.setScalar(0.9);
  rightArm.add(seismicAura.group);
  ctx.geometries.push(...seismicAura.geometries);
  ctx.materials.push(...seismicAura.materials);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: seismicAura.group, cocoonRadius: 1.18, cocoonHeight: 2.7, cocoonCenterY: 1.9 });
}

function createThanosRig(): VillainRig {
  const ctx = createRigCtx();

  const purpleSkinMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b4d8a, roughness: 0.5, metalness: 0.08 }), true);
  const goldMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a738, roughness: 0.24, metalness: 0.9 }), true);
  const navyArmorMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x1c2742, roughness: 0.38, metalness: 0.72 }), true);
  const energyGoldMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xfde047 }));
  const energyRingMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.78 }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.36, thighMat: navyArmorMat, shinMat: goldMat, bootMat: navyArmorMat, kneeMat: goldMat, thickness: 1.32 });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.36, thighMat: navyArmorMat, shinMat: goldMat, bootMat: navyArmorMat, kneeMat: goldMat, thickness: 1.32 });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.76, 0.56, 1.34, 12)), navyArmorMat);
  torso.position.set(0, 2.36, 0);
  torso.scale.set(1.12, 1, 0.84);
  ctx.bodyGroup.add(torso);

  const goldBreastplate = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.12, 0.78, 0.52)), goldMat);
  goldBreastplate.position.set(0, 2.54, 0.16);
  ctx.bodyGroup.add(goldBreastplate);

  const belt = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.6, 0.6, 0.24, 12)), goldMat);
  belt.position.set(0, 1.72, 0);
  ctx.bodyGroup.add(belt);

  const tabard = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.56, 0.86, 0.12)), navyArmorMat);
  tabard.position.set(0, 1.24, 0.44);
  ctx.bodyGroup.add(tabard);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.28, 0.06);
  ctx.bodyGroup.add(headGroup);

  const face = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.28, 12, 10)), purpleSkinMat);
  face.scale.set(0.95, 1.1, 1.02);
  headGroup.add(face);

  const helmetTop = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.32, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)), goldMat);
  helmetTop.position.set(0, 0.05, 0);
  headGroup.add(helmetTop);

  const crest = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.12, 0.22, 0.42)), goldMat);
  crest.position.set(0, 0.3, 0.02);
  headGroup.add(crest);

  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.08, 0.32, 0.24)), goldMat);
    cheek.position.set(side * 0.24, -0.06, 0.08);
    headGroup.add(cheek);

    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.085, 0.03, 0.04)), energyGoldMat);
    eye.position.set(side * 0.095, 0.04, 0.27);
    headGroup.add(eye);
  }

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.8, -0.44);
  ctx.bodyGroup.add(capePivot);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.94, shoulderY: 2.8, pauldronMat: goldMat, upperMat: purpleSkinMat, forearmMat: goldMat, handMat: goldMat, thickness: 1.38, pauldronScale: 1.4 });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.94, shoulderY: 2.8, pauldronMat: goldMat, upperMat: purpleSkinMat, forearmMat: navyArmorMat, handMat: purpleSkinMat, thickness: 1.32, pauldronScale: 1.4 });
  leftArm.rotation.z = -0.22;
  rightArm.rotation.z = 0.22;
  ctx.bodyGroup.add(leftArm, rightArm);

  const gauntletGlowGroup = new THREE.Group();
  gauntletGlowGroup.position.set(0, -1.18, 0.14);
  const gauntletShell = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.28, 0.25, 0.68, 10)), goldMat);
  gauntletGlowGroup.add(gauntletShell);
  const stoneColors = [0x38bdf8, 0xfacc15, 0xef4444, 0xa855f7, 0x22c55e];
  for (let i = 0; i < stoneColors.length; i++) {
    const stone = new THREE.Mesh(
      ctx.trackGeo(new THREE.OctahedronGeometry(0.055, 0)),
      ctx.trackMat(new THREE.MeshBasicMaterial({ color: stoneColors[i] })),
    );
    stone.position.set(-0.14 + i * 0.07, -0.22, 0.25);
    gauntletGlowGroup.add(stone);
  }
  const ring1 = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.42, 0.04, 8, 18)), energyRingMat);
  ring1.rotation.x = Math.PI * 0.45;
  const ring2Group = new THREE.Group();
  const ring2 = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.52, 0.03, 8, 18)), energyGoldMat);
  ring2.rotation.y = Math.PI * 0.4;
  ring2Group.add(ring2);
  gauntletGlowGroup.add(ring1, ring2Group);
  leftArm.add(gauntletGlowGroup);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: gauntletGlowGroup, haloGroup: ring2Group, cocoonRadius: 1.05, cocoonHeight: 2.6, cocoonCenterY: 1.9 });
}

function createScarletWitchRig(): VillainRig {
  const ctx = createRigCtx();

  const crimsonMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x881337, roughness: 0.56, metalness: 0.16, side: THREE.DoubleSide }), true);
  const darkCorsetMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x241219, roughness: 0.48, metalness: 0.28 }), true);
  const crownMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x9f1239, roughness: 0.28, metalness: 0.72 }), true);
  const skinMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xf1d0c2, roughness: 0.55, metalness: 0.04 }));
  const hairMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c2c1d, roughness: 0.76, metalness: 0.05 }));
  const rubyGlowMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xff1e56 }));
  const rubyRingMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xff5c8a, transparent: true, opacity: 0.85 }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.24, thighMat: darkCorsetMat, shinMat: darkCorsetMat, bootMat: crimsonMat, thickness: 0.84 });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.24, thighMat: darkCorsetMat, shinMat: darkCorsetMat, bootMat: crimsonMat, thickness: 0.84 });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.45, 0.34, 1.22, 10)), crimsonMat);
  torso.position.set(0, 2.3, 0);
  torso.scale.set(1.0, 1, 0.74);
  ctx.bodyGroup.add(torso);

  const corsetPanel = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.44, 0.82, 0.4)), darkCorsetMat);
  corsetPanel.position.set(0, 2.22, 0.08);
  ctx.bodyGroup.add(corsetPanel);

  for (const side of [-1, 1]) {
    const skirtPanel = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.42, 1.38, 0.44)), crimsonMat);
    skirtPanel.position.set(side * 0.4, 1.12, -0.02);
    skirtPanel.rotation.z = side * -0.14;
    ctx.bodyGroup.add(skirtPanel);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.22, 0.04);
  ctx.bodyGroup.add(headGroup);

  const head = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.21, 12, 10)), skinMat);
  head.scale.set(0.9, 1.08, 0.94);
  headGroup.add(head);

  const hairBack = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.72, 10)), hairMat);
  hairBack.position.set(0, -0.14, -0.12);
  headGroup.add(hairBack);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.068, 0.025, 0.04)), rubyGlowMat);
    eye.position.set(side * 0.072, 0.03, 0.19);
    headGroup.add(eye);

    const crownHorn = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.065, 0.42, 4)), crownMat);
    crownHorn.position.set(side * 0.14, 0.25, 0.14);
    crownHorn.rotation.z = side * -0.28;
    headGroup.add(crownHorn);
  }
  const crownBand = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.32, 0.08, 0.08)), crownMat);
  crownBand.position.set(0, 0.12, 0.19);
  headGroup.add(crownBand);

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.86, -0.24);
  ctx.bodyGroup.add(capePivot);
  const cloak = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.58, 2.52, 0.06)), crimsonMat);
  cloak.position.set(0, -1.24, -0.1);
  cloak.rotation.x = 0.12;
  capePivot.add(cloak);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.56, shoulderY: 2.72, upperMat: crimsonMat, forearmMat: darkCorsetMat, handMat: skinMat, thickness: 0.82 });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.56, shoulderY: 2.72, upperMat: crimsonMat, forearmMat: darkCorsetMat, handMat: skinMat, thickness: 0.82 });
  leftArm.rotation.z = -0.2;
  rightArm.rotation.z = 0.2;
  ctx.bodyGroup.add(leftArm, rightArm);

  const buildChaosHand = (): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(0, -1.32, 0.22);
    const orb = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.16, 10, 8)), rubyGlowMat);
    const r1 = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.32, 0.032, 6, 16)), rubyRingMat);
    r1.rotation.x = Math.PI * 0.42;
    const r2 = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.42, 0.024, 6, 16)), rubyGlowMat);
    r2.rotation.y = Math.PI * 0.35;
    g.add(orb, r1, r2);
    return g;
  };
  const leftChaos = buildChaosHand();
  const rightChaos = buildChaosHand();
  leftArm.add(leftChaos);
  rightArm.add(rightChaos);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: leftChaos, magicFlameRight: rightChaos });
}

function createGodEmperorDoomRig(): VillainRig {
  const ctx = createRigCtx();
  const haloTex = ctx.trackTex(createHaloRuneTexture());

  const whiteCloakMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.62, metalness: 0.08, side: THREE.DoubleSide }), true);
  const silverArmorMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xd8dfe6, roughness: 0.2, metalness: 0.9 }), true);
  const goldTrimMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.22, metalness: 0.92 }), true);
  const eyeGlowMat = ctx.trackMat(new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  const haloMat = ctx.trackMat(new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0.94, side: THREE.DoubleSide, depthWrite: false }));

  const leftLeg = buildHumanoidLeg(ctx, -1, { hipX: 0.32, thighMat: silverArmorMat, shinMat: silverArmorMat, bootMat: goldTrimMat, kneeMat: goldTrimMat, thickness: 1.08 });
  const rightLeg = buildHumanoidLeg(ctx, 1, { hipX: 0.32, thighMat: silverArmorMat, shinMat: silverArmorMat, bootMat: goldTrimMat, kneeMat: goldTrimMat, thickness: 1.08 });
  ctx.bodyGroup.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.6, 0.44, 1.28, 12)), silverArmorMat);
  torso.position.set(0, 2.34, 0);
  torso.scale.set(1.06, 1, 0.8);
  ctx.bodyGroup.add(torso);

  const goldChevron = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.84, 0.24, 0.48)), goldTrimMat);
  goldChevron.position.set(0, 2.6, 0.14);
  ctx.bodyGroup.add(goldChevron);

  const belt = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.49, 0.49, 0.22, 12)), goldTrimMat);
  belt.position.set(0, 1.72, 0);
  ctx.bodyGroup.add(belt);

  const tabard = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.62, 1.18, 0.1)), whiteCloakMat);
  tabard.position.set(0, 1.1, 0.36);
  ctx.bodyGroup.add(tabard);
  const tabardTrim = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.68, 0.08, 0.12)), goldTrimMat);
  tabardTrim.position.set(0, 0.54, 0.36);
  ctx.bodyGroup.add(tabardTrim);

  const mantle = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.58, 0.2, 10, 18)), whiteCloakMat);
  mantle.position.set(0, 2.94, -0.02);
  mantle.rotation.x = Math.PI * 0.5;
  ctx.bodyGroup.add(mantle);

  for (const side of [-1, 1]) {
    const clasp = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 14)), goldTrimMat);
    clasp.rotation.x = Math.PI * 0.5;
    clasp.position.set(side * 0.44, 2.86, 0.36);
    ctx.bodyGroup.add(clasp);

    const wing = new THREE.Mesh(ctx.trackGeo(new THREE.ConeGeometry(0.22, 0.68, 4)), goldTrimMat);
    wing.position.set(side * 0.86, 3.0, -0.02);
    wing.rotation.z = side * -0.92;
    ctx.bodyGroup.add(wing);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.3, 0.05);
  ctx.bodyGroup.add(headGroup);

  const mask = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.24, 0.2, 0.52, 10)), silverArmorMat);
  headGroup.add(mask);

  const goldBrow = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.38, 0.1, 0.22)), goldTrimMat);
  goldBrow.position.set(0, 0.13, 0.17);
  headGroup.add(goldBrow);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.08, 0.028, 0.04)), eyeGlowMat);
    eye.position.set(side * 0.09, 0.05, 0.24);
    eye.rotation.z = side * -0.14;
    headGroup.add(eye);
  }

  const hood = new THREE.Mesh(ctx.trackGeo(new THREE.SphereGeometry(0.46, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.72)), whiteCloakMat);
  hood.position.set(0, 0.08, -0.05);
  hood.scale.set(1.06, 1.18, 1.18);
  headGroup.add(hood);

  const hoodGoldTrim = new THREE.Mesh(ctx.trackGeo(new THREE.TorusGeometry(0.37, 0.045, 8, 16, Math.PI * 1.35)), goldTrimMat);
  hoodGoldTrim.position.set(0, 0.06, 0.21);
  hoodGoldTrim.rotation.z = -Math.PI * 0.175;
  hoodGoldTrim.scale.set(1.02, 1.24, 1);
  headGroup.add(hoodGoldTrim);

  const haloGroup = new THREE.Group();
  haloGroup.position.set(0, 0.16, -0.34);
  const haloDisc = new THREE.Mesh(ctx.trackGeo(new THREE.PlaneGeometry(1.75, 1.75)), haloMat);
  haloGroup.add(haloDisc);
  headGroup.add(haloGroup);

  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.94, -0.34);
  ctx.bodyGroup.add(capePivot);
  const capeMain = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.9, 2.8, 0.08)), whiteCloakMat);
  capeMain.position.set(0, -1.38, -0.12);
  capeMain.rotation.x = 0.12;
  capePivot.add(capeMain);

  const capeGoldHem = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.96, 0.14, 0.1)), goldTrimMat);
  capeGoldHem.position.set(0, -2.74, -0.28);
  capePivot.add(capeGoldHem);

  const leftArm = buildHumanoidArm(ctx, -1, { shoulderX: 0.76, shoulderY: 2.78, pauldronMat: goldTrimMat, upperMat: silverArmorMat, forearmMat: goldTrimMat, handMat: silverArmorMat, thickness: 1.08, pauldronScale: 1.25 });
  const rightArm = buildHumanoidArm(ctx, 1, { shoulderX: 0.76, shoulderY: 2.78, pauldronMat: goldTrimMat, upperMat: silverArmorMat, forearmMat: goldTrimMat, handMat: silverArmorMat, thickness: 1.08, pauldronScale: 1.25 });
  leftArm.rotation.z = -0.2;
  rightArm.rotation.z = 0.2;
  ctx.bodyGroup.add(leftArm, rightArm);

  const leftFlame = createArcanePalmFlame(0xfde047);
  leftFlame.group.position.set(0, -1.4, 0.3);
  leftArm.add(leftFlame.group);
  ctx.geometries.push(...leftFlame.geometries);
  ctx.materials.push(...leftFlame.materials);

  const rightFlame = createArcanePalmFlame(0xfde047);
  rightFlame.group.position.set(0, -1.4, 0.3);
  rightArm.add(rightFlame.group);
  ctx.geometries.push(...rightFlame.geometries);
  ctx.materials.push(...rightFlame.materials);

  return ctx.finalize({ leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame: leftFlame.group, magicFlameRight: rightFlame.group, haloGroup, cocoonRadius: 0.92, cocoonHeight: 2.65, cocoonCenterY: 1.95 });
}

export function createBossRig(bossId: BossId): VillainRig {
  switch (bossId) {
    case 'mysterio':
      return createMysterioRig();
    case 'green-goblin':
      return createGreenGoblinRig();
    case 'red-skull':
      return createRedSkullRig();
    case 'ultron':
      return createUltronRig();
    case 'hela':
      return createHelaRig();
    case 'world-breaker-hulk':
      return createWorldBreakerHulkRig();
    case 'thanos':
      return createThanosRig();
    case 'scarlet-witch':
      return createScarletWitchRig();
    case 'god-emperor-doom':
      return createGodEmperorDoomRig();
    case 'dr-doom':
    default:
      return createDrDoomRig();
  }
}
