import * as THREE from 'three';
import { createBossRig as createBaseBossRig } from '../bossModels';
import { applyCharacterRimGlowToGroup } from '../subsurfaceRim';
import type { BossId } from '../types';
import {
  createLatverianWitchRig,
  createWebCocoon,
  type VillainRig,
  type WitchVariant,
} from '../villainModels';
import type { BattleworldPlatform, VillainKind } from './types';

export type { VillainRig, WitchVariant };
export { createLatverianWitchRig };

/**
 * Attaches a translucent hexagonal/faceted energy force field dome to bosses with shield abilities
 * (Scarlet Witch crimson hex shield, Doctor Doom emerald field, God Emperor Doom golden barrier).
 * Zero extra WebGL lights — pure emissive/additive MeshBasicMaterial.
 */
function enableRigShadows(group: THREE.Object3D): void {
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (mat instanceof THREE.MeshStandardMaterial && !mat.transparent) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

export function createBossRig(bossId: BossId): VillainRig {
  const rig = createBaseBossRig(bossId);
  enableRigShadows(rig.bodyGroup);
  applyCharacterRimGlowToGroup(rig.bodyGroup, 0.35);

  if (bossId === 'scarlet-witch' || bossId === 'dr-doom' || bossId === 'god-emperor-doom') {
    const shieldColor =
      bossId === 'scarlet-witch'
        ? 0xff245c
        : bossId === 'dr-doom'
          ? 0x22ff77
          : 0xfde047;
    const shieldGeo = new THREE.IcosahedronGeometry(2.35, 1);
    const shieldMat = new THREE.MeshBasicMaterial({
      color: shieldColor,
      transparent: true,
      opacity: 0.28,
      wireframe: false,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wireGeo = new THREE.IcosahedronGeometry(2.38, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: shieldColor,
      transparent: true,
      opacity: 0.72,
      wireframe: true,
      depthWrite: false,
    });
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    shieldMesh.add(wireMesh);
    shieldMesh.position.set(0, 1.95, 0);
    shieldMesh.visible = false;
    rig.root.add(shieldMesh);
    rig.shieldMesh = shieldMesh;

    const origDispose = rig.dispose;
    rig.dispose = () => {
      shieldGeo.dispose();
      shieldMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      origDispose();
    };
  }

  return rig;
}

function makeSimpleMinionRig(builder: (ctx: {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  hitMats: THREE.MeshStandardMaterial[];
}) => {
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  capePivot: THREE.Group;
  magicFlame: THREE.Group;
  haloGroup?: THREE.Group;
  cocoonR: number;
  cocoonH: number;
  cocoonY: number;
}): VillainRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const hitMats: THREE.MeshStandardMaterial[] = [];

  const parts = builder({ root, bodyGroup, geos, mats, hitMats });
  enableRigShadows(bodyGroup);
  applyCharacterRimGlowToGroup(bodyGroup, 0.32);
  const cocoon = createWebCocoon(parts.cocoonR, parts.cocoonH, parts.cocoonY);
  root.add(cocoon.group);
  geos.push(...cocoon.geometries);
  mats.push(...cocoon.materials);

  const baseEmissives = hitMats.map((m) => m.emissive.clone());
  return {
    root,
    bodyGroup,
    leftArm: parts.leftArm,
    rightArm: parts.rightArm,
    leftLeg: parts.leftLeg,
    rightLeg: parts.rightLeg,
    capePivot: parts.capePivot,
    magicFlame: parts.magicFlame,
    haloGroup: parts.haloGroup,
    webCocoon: cocoon.group,
    hitMaterials: hitMats,
    baseEmissives,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/**
 * Physical Mysterio Illusion Attack Drone or Ultron Sentry Drone (real HP, real weapons, 0 WebGL lights).
 */
export function createCombatDroneRig(style: 'mysterio' | 'ultron'): VillainRig {
  return makeSimpleMinionRig(({ bodyGroup, geos, mats, hitMats }) => {
    const isUltron = style === 'ultron';
    const hullMat = new THREE.MeshStandardMaterial({
      color: isUltron ? 0x3b4454 : 0x1f2937,
      roughness: 0.28,
      metalness: 0.85,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: isUltron ? 0x1e242f : 0x0f766e,
      roughness: 0.35,
      metalness: 0.72,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: isUltron ? 0xff2846 : 0x22ff99,
    });
    mats.push(hullMat, trimMat, glowMat);
    hitMats.push(hullMat, trimMat);

    const coreGeo = new THREE.OctahedronGeometry(0.62, 1);
    const ringGeo = new THREE.TorusGeometry(0.88, 0.08, 6, 16);
    const wingGeo = new THREE.BoxGeometry(1.7, 0.12, 0.36);
    const eyeGeo = new THREE.SphereGeometry(0.22, 10, 8);
    const thrusterGeo = new THREE.ConeGeometry(0.24, 0.55, 8);
    geos.push(coreGeo, ringGeo, wingGeo, eyeGeo, thrusterGeo);

    const hull = new THREE.Mesh(coreGeo, hullMat);
    hull.position.set(0, 1.8, 0);
    hull.scale.set(1.15, 0.78, 1.3);
    bodyGroup.add(hull);

    const haloGroup = new THREE.Group();
    haloGroup.position.set(0, 1.8, 0);
    const rotorRing = new THREE.Mesh(ringGeo, trimMat);
    rotorRing.rotation.x = Math.PI * 0.5;
    haloGroup.add(rotorRing);
    bodyGroup.add(haloGroup);

    const wings = new THREE.Mesh(wingGeo, trimMat);
    wings.position.set(0, 1.82, -0.05);
    bodyGroup.add(wings);

    const eye = new THREE.Mesh(eyeGeo, glowMat);
    eye.position.set(0, 1.8, 0.62);
    bodyGroup.add(eye);

    const thruster = new THREE.Mesh(thrusterGeo, glowMat);
    thruster.position.set(0, 1.2, 0);
    thruster.rotation.x = Math.PI;
    bodyGroup.add(thruster);

    const leftArm = new THREE.Group();
    const rightArm = new THREE.Group();
    const leftLeg = new THREE.Group();
    const rightLeg = new THREE.Group();
    const capePivot = new THREE.Group();
    const magicFlame = new THREE.Group();
    magicFlame.position.set(0, 1.8, 0.75);
    bodyGroup.add(leftArm, rightArm, leftLeg, rightLeg, capePivot, magicFlame);

    return {
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      capePivot,
      magicFlame,
      haloGroup,
      cocoonR: 0.95,
      cocoonH: 1.2,
      cocoonY: 1.8,
    };
  });
}

/**
 * Hela's Skeletal Undead Asgardian Fighter (real physical ground minion with necro-blade).
 */
export function createUndeadAsgardianRig(): VillainRig {
  return makeSimpleMinionRig(({ bodyGroup, geos, mats, hitMats }) => {
    const boneMat = new THREE.MeshStandardMaterial({
      color: 0x3b4846,
      roughness: 0.72,
      metalness: 0.22,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x111820,
      roughness: 0.42,
      metalness: 0.75,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x10ff9c });
    mats.push(boneMat, armorMat, eyeMat);
    hitMats.push(boneMat, armorMat);

    const torsoGeo = new THREE.CylinderGeometry(0.38, 0.28, 1.05, 8);
    const headGeo = new THREE.SphereGeometry(0.22, 10, 8);
    const limbGeo = new THREE.CylinderGeometry(0.11, 0.09, 0.95, 7);
    const bladeGeo = new THREE.BoxGeometry(0.08, 1.15, 0.2);
    const eyeGeo = new THREE.BoxGeometry(0.07, 0.03, 0.04);
    geos.push(torsoGeo, headGeo, limbGeo, bladeGeo, eyeGeo);

    const torso = new THREE.Mesh(torsoGeo, armorMat);
    torso.position.set(0, 1.72, 0);
    bodyGroup.add(torso);

    const head = new THREE.Mesh(headGeo, boneMat);
    head.position.set(0, 2.48, 0);
    bodyGroup.add(head);

    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(s * 0.07, 2.5, 0.2);
      bodyGroup.add(eye);
    }

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.2, 1.15, 0);
    const lLegMesh = new THREE.Mesh(limbGeo, armorMat);
    lLegMesh.position.y = -0.5;
    leftLeg.add(lLegMesh);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.2, 1.15, 0);
    const rLegMesh = new THREE.Mesh(limbGeo, armorMat);
    rLegMesh.position.y = -0.5;
    rightLeg.add(rLegMesh);

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.48, 2.15, 0);
    const lArmMesh = new THREE.Mesh(limbGeo, boneMat);
    lArmMesh.position.y = -0.45;
    leftArm.add(lArmMesh);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.48, 2.15, 0);
    const rArmMesh = new THREE.Mesh(limbGeo, boneMat);
    rArmMesh.position.y = -0.45;
    const sword = new THREE.Mesh(bladeGeo, eyeMat);
    sword.position.set(0, -1.05, 0.35);
    sword.rotation.x = Math.PI * 0.35;
    rightArm.add(rArmMesh, sword);

    const capePivot = new THREE.Group();
    const magicFlame = new THREE.Group();
    bodyGroup.add(leftLeg, rightLeg, leftArm, rightArm, capePivot, magicFlame);

    return {
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      capePivot,
      magicFlame,
      cocoonR: 0.72,
      cocoonH: 2.0,
      cocoonY: 1.4,
    };
  });
}

/**
 * Doctor Doom's Physical Armored Doombot (real enemy with HP bar & green gauntlet beams).
 */
export function createDoombotRig(): VillainRig {
  return makeSimpleMinionRig(({ bodyGroup, geos, mats, hitMats }) => {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x566169,
      roughness: 0.28,
      metalness: 0.88,
    });
    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x14532d,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
    mats.push(steelMat, cloakMat, eyeMat);
    hitMats.push(steelMat, cloakMat);

    const torsoGeo = new THREE.CylinderGeometry(0.46, 0.36, 1.15, 10);
    const headGeo = new THREE.SphereGeometry(0.24, 10, 8);
    const hoodGeo = new THREE.ConeGeometry(0.36, 0.62, 8);
    const limbGeo = new THREE.CylinderGeometry(0.14, 0.12, 1.0, 8);
    const capeGeo = new THREE.PlaneGeometry(0.95, 1.85);
    const eyeGeo = new THREE.BoxGeometry(0.08, 0.03, 0.04);
    geos.push(torsoGeo, headGeo, hoodGeo, limbGeo, capeGeo, eyeGeo);

    const torso = new THREE.Mesh(torsoGeo, steelMat);
    torso.position.set(0, 1.82, 0);
    bodyGroup.add(torso);

    const head = new THREE.Mesh(headGeo, steelMat);
    head.position.set(0, 2.62, 0);
    const hood = new THREE.Mesh(hoodGeo, cloakMat);
    hood.position.set(0, 2.74, -0.04);
    bodyGroup.add(head, hood);

    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(s * 0.08, 2.64, 0.22);
      bodyGroup.add(eye);
    }

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.22, 1.2, 0);
    const ll = new THREE.Mesh(limbGeo, steelMat);
    ll.position.y = -0.55;
    leftLeg.add(ll);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.22, 1.2, 0);
    const rl = new THREE.Mesh(limbGeo, steelMat);
    rl.position.y = -0.55;
    rightLeg.add(rl);

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.56, 2.25, 0);
    const la = new THREE.Mesh(limbGeo, steelMat);
    la.position.y = -0.45;
    leftArm.add(la);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.56, 2.25, 0);
    const ra = new THREE.Mesh(limbGeo, steelMat);
    ra.position.y = -0.45;
    rightArm.add(ra);

    const capePivot = new THREE.Group();
    capePivot.position.set(0, 2.38, -0.32);
    const cape = new THREE.Mesh(capeGeo, cloakMat);
    cape.position.y = -0.92;
    capePivot.add(cape);

    const magicFlame = new THREE.Group();
    const palmOrb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), eyeMat);
    geos.push(palmOrb.geometry);
    magicFlame.add(palmOrb);
    magicFlame.position.set(0, -0.96, 0.14);
    rightArm.add(magicFlame);

    bodyGroup.add(leftLeg, rightLeg, leftArm, rightArm, capePivot);

    return {
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      capePivot,
      magicFlame,
      cocoonR: 0.8,
      cocoonH: 2.1,
      cocoonY: 1.5,
    };
  });
}

export function createVillainRigForEntity(
  kind: VillainKind,
  bossId: BossId,
  variant?: WitchVariant,
): VillainRig {
  if (kind === 'witch') {
    const witchRig = createLatverianWitchRig(variant ?? 'emerald');
    enableRigShadows(witchRig.bodyGroup);
    applyCharacterRimGlowToGroup(witchRig.bodyGroup, 0.33);
    return witchRig;
  }
  if (kind === 'drone') {
    return createCombatDroneRig(bossId === 'ultron' ? 'ultron' : 'mysterio');
  }
  if (kind === 'undead') {
    return createUndeadAsgardianRig();
  }
  if (kind === 'doombot') {
    return createDoombotRig();
  }
  return createBossRig(bossId);
}

/**
 * Renders God Emperor Doom's real interactive floating golden-white Battleworld cosmic platforms
 * and monoliths suspended above Begum Rokeya Sarani (0 extra WebGL lights, 100% reversible).
 */
export class BattleworldVisualSystem {
  public readonly group = new THREE.Group();
  private readonly platformMeshes = new Map<string, THREE.Group>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly slabMat: THREE.MeshStandardMaterial;
  private readonly goldTrimMat: THREE.MeshStandardMaterial;
  private readonly glowEdgeMat: THREE.MeshBasicMaterial;
  private readonly monolithMat: THREE.MeshStandardMaterial;
  private readonly unitBoxGeo: THREE.BoxGeometry;
  private readonly monolithGeo: THREE.CylinderGeometry;

  constructor() {
    this.slabMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.25,
      metalness: 0.35,
    });
    this.goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.22,
      metalness: 0.88,
    });
    this.glowEdgeMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.82,
    });
    this.monolithMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.22,
      metalness: 0.55,
    });
    this.unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.monolithGeo = new THREE.CylinderGeometry(0.65, 1.25, 12.0, 6);
    this.geometries.push(this.unitBoxGeo, this.monolithGeo);
    this.materials.push(this.slabMat, this.goldTrimMat, this.glowEdgeMat, this.monolithMat);
  }

  public sync(active: boolean, platforms: BattleworldPlatform[], simTime: number): void {
    this.group.visible = active && platforms.length > 0;
    if (!this.group.visible) return;

    const seen = new Set<string>();
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      seen.add(p.id);
      let g = this.platformMeshes.get(p.id);
      if (!g) {
        g = new THREE.Group();
        // Top walkable marble-white slab
        const slab = new THREE.Mesh(this.unitBoxGeo, this.slabMat);
        slab.scale.set(p.width, p.thickness, p.depth);
        slab.position.y = -p.thickness * 0.5;
        slab.castShadow = true;
        slab.receiveShadow = true;
        g.add(slab);

        // Golden imperial border rim
        const rim = new THREE.Mesh(this.unitBoxGeo, this.goldTrimMat);
        rim.scale.set(p.width + 0.45, p.thickness * 0.55, p.depth + 0.45);
        rim.position.y = -p.thickness * 0.6;
        rim.castShadow = true;
        rim.receiveShadow = true;
        g.add(rim);

        // Glowing underside golden energy core
        const under = new THREE.Mesh(this.unitBoxGeo, this.glowEdgeMat);
        under.scale.set(p.width * 0.72, 0.22, p.depth * 0.72);
        under.position.y = -p.thickness - 0.14;
        g.add(under);

        // Tall golden-white cosmic monolith pillar on select platforms (great web-swing anchors!)
        if (p.hasMonolith) {
          const mono = new THREE.Mesh(this.monolithGeo, this.monolithMat);
          mono.position.set(p.width * 0.32, 6.0, -p.depth * 0.32);
          mono.castShadow = true;
          mono.receiveShadow = true;
          g.add(mono);

          const crown = new THREE.Mesh(this.unitBoxGeo, this.glowEdgeMat);
          crown.scale.set(1.5, 0.35, 1.5);
          crown.position.set(p.width * 0.32, 12.15, -p.depth * 0.32);
          g.add(crown);
        }

        this.group.add(g);
        this.platformMeshes.set(p.id, g);
      }

      g.position.set(p.x, p.y, p.z);
      g.rotation.y = Math.sin(simTime * 0.35 + p.phase) * 0.04;
    }

    for (const [id, mesh] of this.platformMeshes.entries()) {
      if (!seen.has(id)) {
        this.group.remove(mesh);
        this.platformMeshes.delete(id);
      }
    }
  }

  public dispose(): void {
    for (const g of this.platformMeshes.values()) {
      this.group.remove(g);
    }
    this.platformMeshes.clear();
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
  }
}
