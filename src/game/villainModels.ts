import * as THREE from 'three';

export type WitchVariant = 'crimson' | 'violet' | 'emerald';

export interface VillainRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  capePivot: THREE.Group;
  magicFlame: THREE.Group;
  magicFlameRight?: THREE.Group;
  gliderGroup?: THREE.Group;
  haloGroup?: THREE.Group;
  shieldMesh?: THREE.Mesh;
  webCocoon: THREE.Group;
  hitMaterials: THREE.MeshStandardMaterial[];
  baseEmissives: THREE.Color[];
  dispose: () => void;
}

function createDoomArmorPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#252a2d';
  ctx.fillRect(0, 0, 256, 256);

  const cols = 6;
  const rows = 6;
  const cellW = 256 / cols;
  const cellH = 256 / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 3;
      const y = r * cellH + 3;
      const w = cellW - 6;
      const h = cellH - 6;

      // Beveled dark riveted steel square tile
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, '#5a6369');
      grad.addColorStop(0.5, '#3d454a');
      grad.addColorStop(1, '#22282b');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = '#7b878f';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Inner engraved diamond emblem (matching Dr. Doom reference tunic)
      const cx = x + w * 0.5;
      const cy = y + h * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx, y + 7);
      ctx.lineTo(x + w - 7, cy);
      ctx.lineTo(cx, y + h - 7);
      ctx.lineTo(x + 7, cy);
      ctx.closePath();
      ctx.strokeStyle = '#9aa6ae';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Corner rivets
      ctx.fillStyle = '#9aa6ae';
      ctx.fillRect(x + 3, y + 3, 2, 2);
      ctx.fillRect(x + w - 5, y + 3, 2, 2);
      ctx.fillRect(x + 3, y + h - 5, 2, 2);
      ctx.fillRect(x + w - 5, y + h - 5, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createChainmailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2c3135';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#8b969e';
  ctx.lineWidth = 1.6;
  for (let y = 4; y < 128; y += 8) {
    const offset = (y / 8) % 2 === 0 ? 0 : 4;
    for (let x = offset; x < 128; x += 8) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createWebCocoon(radius: number, height: number, yCenter: number): {
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
} {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const webMat = new THREE.MeshStandardMaterial({
    color: 0xf4f9ff,
    emissive: 0xd8eeff,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.05,
    transparent: true,
    opacity: 0.92,
  });
  materials.push(webMat);

  const ringCount = 8;
  for (let i = 0; i < ringCount; i++) {
    const t = i / (ringCount - 1);
    const r = radius * (0.85 + Math.sin(t * Math.PI) * 0.28);
    const torusGeo = new THREE.TorusGeometry(r, 0.055, 6, 18);
    geometries.push(torusGeo);
    const ring = new THREE.Mesh(torusGeo, webMat);
    ring.position.y = yCenter + (t - 0.5) * height;
    ring.rotation.x = Math.PI * 0.5 + (i % 2 === 0 ? 0.32 : -0.34);
    ring.rotation.y = i * 0.55;
    group.add(ring);
  }

  // Diagonal criss-cross web bindings
  for (let s = 0; s < 4; s++) {
    const strandGeo = new THREE.CylinderGeometry(0.035, 0.035, height * 1.08, 6);
    geometries.push(strandGeo);
    const strand = new THREE.Mesh(strandGeo, webMat);
    const a = (s / 4) * Math.PI * 2;
    strand.position.set(Math.cos(a) * radius * 0.92, yCenter, Math.sin(a) * radius * 0.92);
    strand.rotation.z = (s % 2 === 0 ? 1 : -1) * 0.22;
    group.add(strand);
  }

  group.visible = false;
  return { group, geometries, materials };
}

export function createArcanePalmFlame(colorHex = 0x22ff66): {
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
} {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const baseColor = new THREE.Color(colorHex);
  const coreColor = baseColor.clone().lerp(new THREE.Color(0xffffff), 0.52);
  const haloColor = baseColor.clone().multiplyScalar(0.85);

  const coreGeo = new THREE.SphereGeometry(0.22, 12, 10);
  const coreMat = new THREE.MeshBasicMaterial({
    color: coreColor,
    transparent: true,
    opacity: 0.96,
  });
  geometries.push(coreGeo);
  materials.push(coreMat);
  group.add(new THREE.Mesh(coreGeo, coreMat));

  const flameGeo = new THREE.ConeGeometry(0.32, 0.92, 8);
  const flameMat = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  geometries.push(flameGeo);
  materials.push(flameMat);

  for (let i = 0; i < 4; i++) {
    const wisp = new THREE.Mesh(flameGeo, flameMat);
    const angle = (i / 4) * Math.PI * 2;
    wisp.position.set(Math.cos(angle) * 0.14, 0.24 + (i % 2) * 0.14, Math.sin(angle) * 0.14);
    wisp.rotation.z = Math.cos(angle) * 0.35;
    wisp.rotation.x = Math.sin(angle) * 0.35;
    wisp.scale.setScalar(0.85 + (i % 2) * 0.28);
    group.add(wisp);
  }

  const haloGeo = new THREE.SphereGeometry(0.56, 12, 10);
  const haloMat = new THREE.MeshBasicMaterial({
    color: haloColor,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  geometries.push(haloGeo);
  materials.push(haloMat);
  group.add(new THREE.Mesh(haloGeo, haloMat));

  return { group, geometries, materials };
}

/**
 * Builds an imposing, authentic 3D Dr. Doom rig (~3.85m scale matching Spider-Man):
 * - Dark emerald hooded cloak, draped collar & articulated flowing cape
 * - Sculpted metallic gunmetal-steel iron mask with brow ridge, glowing eyes & mouth grille
 * - Twin circular silver shoulder clasps + chest chain
 * - Riveted square-plate armor tunic, dark leather belt & D-buckle
 * - Chainmail sleeves, heavy steel gauntlets, armored shin greaves & glowing emerald arcane palm fire
 * Uses 0 extra WebGL lights (pure emissive/additive glow meshes) to preserve strict 60 FPS!
 */
export function createDrDoomRig(): VillainRig {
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

  const plateTex = createDoomArmorPlateTexture();
  const chainTex = createChainmailTexture();
  textures.push(plateTex, chainTex);

  const cloakMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x153123,
      roughness: 0.84,
      metalness: 0.06,
      side: THREE.DoubleSide,
    }),
    true,
  );
  const cloakInnerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0c1d14,
      roughness: 0.9,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  const steelMaskMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9ca7b0,
      roughness: 0.24,
      metalness: 0.88,
    }),
    true,
  );
  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c666e,
      roughness: 0.3,
      metalness: 0.84,
    }),
    true,
  );
  const silverClaspMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4dde4,
      roughness: 0.2,
      metalness: 0.94,
    }),
  );
  const plateTunicMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.42,
      metalness: 0.68,
    }),
    true,
  );
  const chainmailMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: chainTex,
      roughness: 0.38,
      metalness: 0.78,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a1d19,
      roughness: 0.62,
      metalness: 0.14,
    }),
  );
  const eyeSocketMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x080b0a,
      roughness: 0.9,
    }),
  );
  const eyeGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x9effc5,
    }),
  );

  // --- ARTICULATED LEGS & ARMORED GREAVES (Y: 0 -> 1.65) ---
  const buildDoomLeg = (side: -1 | 1): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.31, 1.64, 0);

    const thigh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.21, 0.17, 0.84, 10)), cloakInnerMat);
    thigh.position.set(0, -0.38, 0);
    legPivot.add(thigh);

    const knee = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.24, 0.28)), darkSteelMat);
    knee.position.set(0, -0.74, 0.05);
    legPivot.add(knee);

    const greave = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.15, 0.78, 10)), darkSteelMat);
    greave.position.set(0, -1.14, 0.02);
    legPivot.add(greave);

    const boot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.2, 0.46)), darkSteelMat);
    boot.position.set(0, -1.54, 0.1);
    legPivot.add(boot);

    return legPivot;
  };
  const leftLeg = buildDoomLeg(-1);
  const rightLeg = buildDoomLeg(1);
  bodyGroup.add(leftLeg, rightLeg);

  // --- RIVETED ARMOR TORSO & EMERALD SURCOAT SKIRT (Y: 1.55 -> 2.95) ---
  const torso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.58, 0.44, 1.24, 12)), plateTunicMat);
  torso.position.set(0, 2.34, 0);
  torso.scale.set(1.06, 1, 0.78);
  bodyGroup.add(torso);

  // Emerald fabric side lapels framing the riveted chest armor
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 1.16, 0.44)), cloakMat);
    lapel.position.set(side * 0.49, 2.36, 0.02);
    lapel.rotation.z = side * -0.09;
    bodyGroup.add(lapel);
  }

  // Dark leather waist belt + ornate metallic D-buckle
  const belt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.49, 0.49, 0.22, 14)), leatherMat);
  belt.position.set(0, 1.72, 0);
  belt.scale.set(1.05, 1, 0.82);
  bodyGroup.add(belt);

  const buckle = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.11, 0.032, 8, 14)), silverClaspMat);
  buckle.position.set(-0.16, 1.72, 0.4);
  bodyGroup.add(buckle);

  // Surcoat tabard hanging over thighs
  const frontSkirt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.78, 0.12)), cloakMat);
  frontSkirt.position.set(0, 1.24, 0.34);
  frontSkirt.rotation.x = -0.08;
  bodyGroup.add(frontSkirt);

  const sideSkirtL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.82, 0.56)), cloakMat);
  sideSkirtL.position.set(-0.44, 1.26, 0.04);
  sideSkirtL.rotation.z = 0.14;
  bodyGroup.add(sideSkirtL);

  const sideSkirtR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.82, 0.56)), cloakMat);
  sideSkirtR.position.set(0.44, 1.26, 0.04);
  sideSkirtR.rotation.z = -0.14;
  bodyGroup.add(sideSkirtR);

  // Draped shoulder mantle scarf
  const mantle = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.56, 0.2, 10, 18)), cloakMat);
  mantle.position.set(0, 2.94, -0.02);
  mantle.rotation.x = Math.PI * 0.5;
  mantle.scale.set(1.12, 0.9, 0.88);
  bodyGroup.add(mantle);

  // Twin circular silver shoulder clasps + draped chest chain (Signature Doom Detail!)
  for (const side of [-1, 1]) {
    const clasp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 14)), silverClaspMat);
    clasp.rotation.x = Math.PI * 0.5;
    clasp.position.set(side * 0.42, 2.86, 0.36);
    bodyGroup.add(clasp);

    const claspRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.105, 0.018, 6, 12)), darkSteelMat);
    claspRing.position.set(side * 0.42, 2.86, 0.395);
    bodyGroup.add(claspRing);
  }

  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const cx = -0.36 + t * 0.72;
    const cy = 2.85 - Math.sin(t * Math.PI) * 0.12;
    const link = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.036, 0.011, 5, 8)), silverClaspMat);
    link.position.set(cx, cy, 0.41);
    link.rotation.y = i % 2 === 0 ? 0.3 : 1.3;
    bodyGroup.add(link);
  }

  // --- SCULPTED IRON MASK & DEEP EMERALD HOOD (Y: 3.0 -> 3.85) ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.28, 0.05);
  bodyGroup.add(headGroup);

  // Sculpted angular steel faceplate
  const skull = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.2, 0.52, 10)), steelMaskMat);
  skull.scale.set(0.95, 1, 1.06);
  headGroup.add(skull);

  // Prominent menacing brow plate
  const brow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.11, 0.22)), steelMaskMat);
  brow.position.set(0, 0.13, 0.17);
  brow.rotation.x = 0.18;
  headGroup.add(brow);

  // Sculpted steel nose bridge & jawline
  const nose = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.065, 0.19, 4)), steelMaskMat);
  nose.position.set(0, 0.02, 0.26);
  nose.rotation.x = Math.PI * 0.5;
  headGroup.add(nose);

  const jaw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.24)), steelMaskMat);
  jaw.position.set(0, -0.15, 0.14);
  headGroup.add(jaw);

  // Mouth grille rivets/slits
  for (let s = -1; s <= 1; s++) {
    const slit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.022, 0.04)), eyeSocketMat);
    slit.position.set(0, -0.13 + s * 0.042, 0.26);
    headGroup.add(slit);
  }

  // Dark recessed eyes + intense subtle arcane glint
  for (const side of [-1, 1]) {
    const socket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.055, 0.06)), eyeSocketMat);
    socket.position.set(side * 0.095, 0.055, 0.23);
    socket.rotation.z = side * -0.14;
    headGroup.add(socket);

    const eye = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.065, 0.022, 0.03)), eyeGlowMat);
    eye.position.set(side * 0.095, 0.055, 0.255);
    eye.rotation.z = side * -0.14;
    headGroup.add(eye);
  }

  // Deep pointed emerald cowl hood arching around the iron mask
  const hoodBack = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.46, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.72)),
    cloakMat,
  );
  hoodBack.position.set(0, 0.08, -0.05);
  hoodBack.scale.set(1.06, 1.18, 1.18);
  headGroup.add(hoodBack);

  const hoodRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.36, 0.09, 8, 16, Math.PI * 1.35)), cloakMat);
  hoodRim.position.set(0, 0.06, 0.18);
  hoodRim.rotation.z = -Math.PI * 0.175;
  hoodRim.scale.set(1.02, 1.24, 1);
  headGroup.add(hoodRim);

  // --- ARTICULATED FLOWING CAPE ---
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.94, -0.34);
  bodyGroup.add(capePivot);

  const capeMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.75, 2.75, 0.08)), cloakMat);
  capeMain.position.set(0, -1.36, -0.12);
  capeMain.rotation.x = 0.11;
  capePivot.add(capeMain);

  for (const side of [-1, 1]) {
    const capeWing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 2.65, 0.07)), cloakMat);
    capeWing.position.set(side * 0.96, -1.32, 0.04);
    capeWing.rotation.y = side * -0.38;
    capeWing.rotation.z = side * 0.08;
    capePivot.add(capeWing);
  }

  // --- ARMS: PAULDRONS, CHAINMAIL SLEEVES & HEAVY STEEL GAUNTLETS ---
  const buildArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.72, 2.78, 0);

    const pauldron = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.24, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65)),
      darkSteelMat,
    );
    pauldron.scale.set(1.1, 0.95, 1.1);
    pivot.add(pauldron);

    const upperArm = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.15, 0.135, 0.66, 10)), chainmailMat);
    upperArm.position.set(0, -0.36, 0);
    pivot.add(upperArm);

    const gauntlet = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.165, 0.13, 0.64, 10)), steelMaskMat);
    gauntlet.position.set(0, -0.94, 0.08);
    gauntlet.rotation.x = -0.22;
    pivot.add(gauntlet);

    const hand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.17, 0.22, 0.18)), darkSteelMat);
    hand.position.set(0, -1.32, 0.16);
    pivot.add(hand);

    return pivot;
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  leftArm.rotation.z = -0.18;
  rightArm.rotation.z = 0.18;
  bodyGroup.add(leftArm, rightArm);

  // Glowing emerald arcane flame attached to Dr. Doom's left casting palm (Reference 1 & 2!)
  const palmFlame = createArcanePalmFlame(0x22ff66);
  palmFlame.group.position.set(0, -1.42, 0.34);
  leftArm.add(palmFlame.group);
  geometries.push(...palmFlame.geometries);
  materials.push(...palmFlame.materials);

  // Wrapped white Web-Trap Cocoon (toggled visible when Spider-Man webs Dr. Doom!)
  const cocoon = createWebCocoon(0.86, 2.55, 1.95);
  bodyGroup.add(cocoon.group);
  geometries.push(...cocoon.geometries);
  materials.push(...cocoon.materials);

  const baseEmissives = hitMaterials.map((m) => m.emissive.clone());

  return {
    root,
    bodyGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    capePivot,
    magicFlame: palmFlame.group,
    webCocoon: cocoon.group,
    hitMaterials,
    baseEmissives,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

/**
 * Builds one of Dr. Doom's 3 Latverian Witches (Crimson, Violet, or Emerald robes) matching Reference 4:
 * Tall slender hooded mystics with pale metallic masks, ornate silver clasps, floor-length flowing robes,
 * and glowing emerald arcane fire wisps. 0 extra WebGL lights!
 */
export function createLatverianWitchRig(variant: WitchVariant): VillainRig {
  const palette: Record<WitchVariant, { robe: number; trim: number; flame: number }> = {
    crimson: { robe: 0x7b1a21, trim: 0x451015, flame: 0x22ff66 },
    violet: { robe: 0x4a1d6c, trim: 0x2a0f40, flame: 0x39ff88 },
    emerald: { robe: 0x164c32, trim: 0x0c2b1c, flame: 0x22ff66 },
  };
  const colors = palette[variant];

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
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

  const robeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: colors.robe,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    true,
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: colors.trim,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );
  const maskMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd0d6db,
      roughness: 0.28,
      metalness: 0.72,
    }),
    true,
  );
  const silverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce4ea,
      roughness: 0.22,
      metalness: 0.9,
    }),
  );
  const eyeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x6dffaa,
    }),
  );

  // Flowing floor-length mystical robe skirt (Y: 0.05 -> 2.1)
  const skirt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.74, 2.08, 12)), robeMat);
  skirt.position.set(0, 1.06, 0);
  bodyGroup.add(skirt);

  // Slender sculpted mystic bodice (Y: 2.0 -> 2.8)
  const bodice = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.42, 0.3, 0.84, 10)), robeMat);
  bodice.position.set(0, 2.38, 0);
  bodice.scale.set(1.0, 1, 0.78);
  bodyGroup.add(bodice);

  // Sash waist belt
  const sash = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.35, 0.16, 12)), trimMat);
  sash.position.set(0, 1.98, 0);
  bodyGroup.add(sash);

  // Ornate silver mantle collar & clasps
  const collar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.42, 0.14, 8, 14)), robeMat);
  collar.position.set(0, 2.76, 0);
  collar.rotation.x = Math.PI * 0.5;
  bodyGroup.add(collar);

  for (const side of [-1, 1]) {
    const clasp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.04, 10)), silverMat);
    clasp.rotation.x = Math.PI * 0.5;
    clasp.position.set(side * 0.3, 2.7, 0.28);
    bodyGroup.add(clasp);
  }

  // Pale sculpted metallic mask + pointed mystical hood (Y: 2.85 -> 3.55)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 3.06, 0.04);
  bodyGroup.add(headGroup);

  const face = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.21, 12, 10)), maskMat);
  face.scale.set(0.88, 1.15, 0.92);
  headGroup.add(face);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.065, 0.022, 0.04)), eyeMat);
    eye.position.set(side * 0.072, 0.03, 0.185);
    eye.rotation.z = side * -0.16;
    headGroup.add(eye);
  }

  const hood = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.38, 0.74, 10)), robeMat);
  hood.position.set(0, 0.16, -0.06);
  hood.rotation.x = -0.22;
  headGroup.add(hood);

  // Flowing back cloak panel
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 2.74, -0.26);
  bodyGroup.add(capePivot);

  const cloak = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 2.52, 0.06)), robeMat);
  cloak.position.set(0, -1.25, -0.08);
  cloak.rotation.x = 0.09;
  capePivot.add(cloak);

  // Slender articulated casting arms
  const buildWitchArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.52, 2.62, 0);

    const sleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 0.98, 8)), robeMat);
    sleeve.position.set(0, -0.48, 0.06);
    sleeve.rotation.x = -0.14;
    pivot.add(sleeve);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.085, 8, 8)), maskMat);
    hand.position.set(0, -1.0, 0.15);
    pivot.add(hand);

    return pivot;
  };

  const leftArm = buildWitchArm(-1);
  const rightArm = buildWitchArm(1);
  leftArm.rotation.z = -0.16;
  rightArm.rotation.z = 0.16;
  bodyGroup.add(leftArm, rightArm);

  const palmFlame = createArcanePalmFlame(colors.flame);
  palmFlame.group.position.set(0, -1.08, 0.24);
  palmFlame.group.scale.setScalar(0.74);
  rightArm.add(palmFlame.group);
  geometries.push(...palmFlame.geometries);
  materials.push(...palmFlame.materials);

  const cocoon = createWebCocoon(0.68, 2.2, 1.75);
  bodyGroup.add(cocoon.group);
  geometries.push(...cocoon.geometries);
  materials.push(...cocoon.materials);

  const baseEmissives = hitMaterials.map((m) => m.emissive.clone());

  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  bodyGroup.add(leftLeg, rightLeg);

  // Enable soft shadow casting/receiving on opaque witch robes, mask, and armor (skip FX/web cocoon)
  bodyGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.parent === cocoon.group || obj.parent === palmFlame.group) return;
    const mat = obj.material;
    if (mat instanceof THREE.MeshStandardMaterial && !mat.transparent) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return {
    root,
    bodyGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    capePivot,
    magicFlame: palmFlame.group,
    webCocoon: cocoon.group,
    hitMaterials,
    baseEmissives,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
