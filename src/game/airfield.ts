import * as THREE from 'three';
import { TEJGAON_RUNWAY } from './courses';
import type { GraphicsQualityConfig } from './graphicsConfig';
import { createRadialAoTexture, type DhakaPbrTextureSet } from './pbrTextures';

/** Apron, taxiway links, parking stands and helipads east of the runway (runway-local space). */

export const HELIPADS = [-230, -150, -70, 10].map((z) => ({ x: 215, z }));
export const PAD_Y = 0.14;
export const PARKING_STANDS = [
  { x: 118, z: -205 },
  { x: 118, z: -110 },
  { x: 118, z: -30 },
];

export function runwayToWorld(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const c = Math.cos(TEJGAON_RUNWAY.rotationY);
  const s = Math.sin(TEJGAON_RUNWAY.rotationY);
  return out.set(TEJGAON_RUNWAY.centerX + x * c + z * s, y, TEJGAON_RUNWAY.centerZ - x * s + z * c);
}

export function createAirfield(pbr?: DhakaPbrTextureSet): {
  group: THREE.Group;
  applyGraphicsConfig: (cfg: GraphicsQualityConfig) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.position.set(TEJGAON_RUNWAY.centerX, 0, TEJGAON_RUNWAY.centerZ);
  group.rotation.y = TEJGAON_RUNWAY.rotationY;
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(r: T) => {
    disposables.push(r);
    return r;
  };

  const apronAlbedo = pbr ? pbr.cloneRepeat(pbr.concreteAlbedo, 6, 15) : null;
  const apronNormal = pbr ? pbr.cloneRepeat(pbr.concreteNormal, 6, 15) : null;
  const apronRoughness = pbr ? pbr.cloneRepeat(pbr.concreteRoughness, 6, 15) : null;
  const padAlbedo = pbr ? pbr.cloneRepeat(pbr.concreteAlbedo, 2, 2) : null;
  const padNormal = pbr ? pbr.cloneRepeat(pbr.concreteNormal, 2, 2) : null;
  const padRoughness = pbr ? pbr.cloneRepeat(pbr.concreteRoughness, 2, 2) : null;

  const concrete = track(
    new THREE.MeshStandardMaterial({
      color: apronAlbedo ? 0xb4b8c0 : 0x8b909a,
      map: apronAlbedo,
      normalMap: apronNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: apronRoughness,
      roughness: apronRoughness ? 1.0 : 0.86,
      metalness: 0.03,
      envMapIntensity: 0.35,
    }),
  );
  const padMat = track(
    new THREE.MeshStandardMaterial({
      color: padAlbedo ? 0x8e939c : 0x6b7079,
      map: padAlbedo,
      normalMap: padNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: padRoughness,
      roughness: padRoughness ? 1.0 : 0.82,
      metalness: 0.04,
      envMapIntensity: 0.35,
    }),
  );
  const yellow = track(
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const white = track(
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const unit = track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

  const slab = (
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    receiveShadow = false,
  ) => {
    const mesh = new THREE.Mesh(unit, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, 1, d);
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
  };

  slab(concrete, 118, 0.085, -110, 110, 280, true);
  // Taxiway links from the runway edge (x = 29) to the apron
  for (const z of [-225, 0]) {
    slab(concrete, 46, 0.088, z, 36, 18, true);
    slab(yellow, 62, 0.11, z, 70, 0.6);
  }
  slab(yellow, 76, 0.11, -112, 0.6, 226);
  for (const stand of PARKING_STANDS) {
    slab(yellow, stand.x - 20, 0.11, stand.z, 44, 0.6);
    slab(yellow, stand.x + 14, 0.11, stand.z, 1, 14);
  }

  const disc = track(new THREE.CircleGeometry(15, 32).rotateX(-Math.PI / 2));
  const outer = track(new THREE.RingGeometry(12.6, 13.8, 40).rotateX(-Math.PI / 2));
  const inner = track(new THREE.RingGeometry(11.4, 11.9, 40).rotateX(-Math.PI / 2));
  for (const pad of HELIPADS) {
    for (const [geo, mat, y] of [
      [disc, padMat, PAD_Y - 0.04],
      [outer, yellow, PAD_Y],
      [inner, white, PAD_Y],
    ] as const) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pad.x, y, pad.z);
      if (mat === padMat) mesh.receiveShadow = true;
      group.add(mesh);
    }
    slab(white, pad.x - 3.4, PAD_Y, pad.z, 1.6, 11);
    slab(white, pad.x + 3.4, PAD_Y, pad.z, 1.6, 11);
    slab(white, pad.x, PAD_Y + 0.002, pad.z, 5.4, 1.6);
  }

  // Zero-lag feathered contact AO shadow pads beneath parked wideBody, turboprop & 2 helicopters
  const aoTex = pbr ? pbr.radialAoMap : track(createRadialAoTexture(64));
  const aoMat = track(
    new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    }),
  );
  const contactAoGroup = new THREE.Group();
  const addAoPad = (x: number, y: number, z: number, w: number, d: number) => {
    const mesh = new THREE.Mesh(unit, aoMat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, 1, d);
    contactAoGroup.add(mesh);
  };
  // Stand 0: parked wideBody (facing -X -> fuselage along X, swept wingspan along Z)
  addAoPad(PARKING_STANDS[0].x + 2, 0.118, PARKING_STANDS[0].z, 44, 12.5);
  addAoPad(PARKING_STANDS[0].x - 1, 0.119, PARKING_STANDS[0].z, 16, 40);
  // Stand 2: parked turboprop
  addAoPad(PARKING_STANDS[2].x + 0.5, 0.118, PARKING_STANDS[2].z, 13.5, 5.4);
  addAoPad(PARKING_STANDS[2].x - 0.5, 0.119, PARKING_STANDS[2].z, 5.8, 16.5);
  // Helipads 1 & 3: permanently parked helicopters
  for (const padIdx of [1, 3]) {
    const pad = HELIPADS[padIdx];
    addAoPad(pad.x + 1.5, PAD_Y + 0.012, pad.z, 11.5, 8.8);
  }
  group.add(contactAoGroup);

  let currentPbrEnabled = true;
  let currentContactAoEnabled = true;
  const applyGraphicsConfig = (cfg: GraphicsQualityConfig) => {
    if (cfg.enablePBRMaps !== currentPbrEnabled) {
      currentPbrEnabled = cfg.enablePBRMaps;
      concrete.normalMap = cfg.enablePBRMaps ? apronNormal : null;
      concrete.roughnessMap = cfg.enablePBRMaps ? apronRoughness : null;
      concrete.roughness = cfg.enablePBRMaps && apronRoughness ? 1.0 : 0.86;
      concrete.needsUpdate = true;
      padMat.normalMap = cfg.enablePBRMaps ? padNormal : null;
      padMat.roughnessMap = cfg.enablePBRMaps ? padRoughness : null;
      padMat.roughness = cfg.enablePBRMaps && padRoughness ? 1.0 : 0.82;
      padMat.needsUpdate = true;
    }
    if (cfg.enableContactAO !== currentContactAoEnabled) {
      currentContactAoEnabled = cfg.enableContactAO;
      contactAoGroup.visible = cfg.enableContactAO;
    }
  };

  return { group, applyGraphicsConfig, dispose: () => disposables.forEach((d) => d.dispose()) };
}
