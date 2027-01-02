import * as THREE from 'three';
import {
  expandBoundingBox,
  getChunkCenter,
  getChunkCoord,
  getChunkKey,
  type SpatialChunk,
} from './chunkStreaming';
import {
  AGARGAON_LAKE,
  ALL_METRO_STATIONS,
  DHAKA_LEVEL0_RADIUS_M,
  TEJGAON_RUNWAY,
  getCorridorCenterX,
  getCorridorTangentYaw,
  getUnlockedStations,
  worldToLatLng,
} from './courses';
import type { SkyPreset } from './courses';
import type { GraphicsQualityConfig } from './graphicsConfig';
import {
  createDhakaPbrTextureSet,
  getTargetAnisotropy,
  type DhakaPbrTextureSet,
} from './pbrTextures';
import { applyFoliageSubsurfaceScattering } from './subsurfaceRim';
import type { SkyEnvironmentMode } from './skyEnvironment';
import {
  AVIATION_BEACON_HEX,
  BEACON_UPDATE_INTERVAL_S,
  FACADE_ARCHETYPE_SPECS,
  ROOFTOP_CROWN_PALETTE,
  computeAviationBeaconPulse,
  computeFacadeEmissiveIntensity,
  getDistantSilhouetteColorHex,
  getFacadeAnisotropy,
  isNightSkylineAccentVisible,
  selectFacadeSlotForBuilding,
  shouldHaveRooftopCrown,
} from './skylineLighting';
import {
  createBegumRokeyaRoadTexture,
  createBoundaryWallTexture,
  createDhakaBillboardTexture,
  createFacadeTextureSet,
  createMetroDestinationLedTexture,
  createMetroStationSignTexture,
  createShopfrontTexture,
  createStationPortalSignTexture,
  createStreetTexture,
  createTerracottaBrickTexture,
  createZebraCrossingTexture,
} from './textures';
import type {
  BuildingBox,
  Checkpoint,
  GraphicsQuality,
  LiveTrainMapPoint,
  MetroStation,
  TrainCollider,
} from './types';
import {
  createVolumetricBeamGeometry,
  createVolumetricBeamMaterial,
  getVolumetricMoodProfile,
  getVolumetricQualityFlags,
} from './volumetricLight';

import {
  createLandmarkTower,
  LANDMARK_TOTAL_HEIGHT,
  LANDMARK_X,
  LANDMARK_Z,
} from './landmarkTower';

export interface TrainPositionSample {
  x: number;
  y: number;
  z: number;
  speed: number;
}

export interface CityVisuals {
  group: THREE.Group;
  chunks: SpatialChunk[];
  pbr: DhakaPbrTextureSet;
  updateMetroTrains: (dt: number, simTime: number, playerZ?: number) => void;
  getTrainWorldPositions: () => TrainPositionSample[];
  getTrainColliders: () => TrainCollider[];
  getLiveTrainMapPoints: () => LiveTrainMapPoint[];
  applyTrainBraking: (
    trainId: string,
    decel: number,
    dt: number,
    holdStopped?: boolean,
    pushVelZ?: number,
  ) => { stoppedNow: boolean; speed: number };
  setBoundaryIntensity: (alpha: number, simTime: number) => void;
  setUnlockedRadius: (radiusM: number, playerLevel: number) => void;
  applyLightingMood: (preset: SkyPreset) => void;
  setVolumetricMood: (mode: SkyEnvironmentMode) => void;
  applyGraphicsConfig: (cfg: GraphicsQualityConfig) => void;
  dispose: () => void;
}

interface AutonomousTrainState {
  id: string;
  mesh: THREE.Group;
  shadowMeshes: THREE.Mesh[];
  castingShadow: boolean;
  coreLoopOnly: boolean;
  trackOffset: number; // -2.6m West (Northbound), +2.6m East (Southbound)
  z: number;
  dir: -1 | 1; // -1 = Northbound, +1 = Southbound
  speed: number;
  maxSpeed: number;
  dwellTimer: number;
  heroHoldTimer: number;
  heroBrakedThisFrame: boolean;
  heroPushVelZ: number;
  stopRewarded: boolean;
  lastStationId: string;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Freezes transform matrices on static world meshes for strict 60 FPS CPU savings.
 */
function freezeStatic(obj: THREE.Object3D): void {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
  for (let i = 0; i < obj.children.length; i++) {
    freezeStatic(obj.children[i]);
  }
}

/**
 * Creates a clean arched roof cross-section geometry matching Dhaka MRT-6's curved tubular truss canopy.
 */
function createArchedStationRoofGeometry(width: number, archHeight: number, length: number): THREE.ExtrudeGeometry {
  const halfW = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.quadraticCurveTo(0, archHeight * 2.0, halfW, 0);
  shape.lineTo(halfW, -0.55);
  shape.quadraticCurveTo(0, archHeight * 2.0 - 0.85, -halfW, -0.55);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 14,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

/**
 * Creates a curved dark-green corrugated roof canopy for MRT-6 sidewalk entrance staircases.
 */
function createCurvedStairCanopyGeometry(width: number, length: number): THREE.ExtrudeGeometry {
  const halfW = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.quadraticCurveTo(0, 1.85, halfW, 0);
  shape.lineTo(halfW, -0.26);
  shape.quadraticCurveTo(0, 1.52, -halfW, -0.26);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

/**
 * Builds the Version 2.0 3D Dhaka cityscape centered on Shewrapara Metro Station:
 * - Multi-lane Begum Rokeya Sarani & East-West avenues with yellow curbs, dashed lanes & zebra crossings
 * - Agargaon / Taltola Lake & park greenery + Old Tejgaon Airport concrete runway
 * - Authentic elevated MRT-6 box-girder viaduct, flared-capital median piers, concrete sleepers,
 *   steel rails, and overhead steel catenary gantries & wires
 * - Multi-level MRT-6 stations with curved white tubular steel-truss arched roofs, skylights,
 *   terracotta-brick concourses, bilingual fascia signs, and curved dark-green entrance staircases
 * - 3 autonomous 6-coach Dhaka Metro Rail trains with smooth station deceleration & ~5s dwell stops
 * - Colorful Dhaka residential/commercial buildings, water tanks, shopfronts, trees, streetlights
 * - Drifting low-poly white clouds & atmospheric distant silhouette ring beyond unlocked radius
 */
export function buildCityScene(
  buildings: BuildingBox[],
  maxAnisotropy: number,
): CityVisuals {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const cityTextures: THREE.Texture[] = [];
  const pbrSurfaceBindings: Array<{
    mat: THREE.MeshStandardMaterial;
    normalMap: THREE.Texture;
    roughnessMap?: THREE.Texture;
    fallbackRoughness: number;
  }> = [];
  const contactAoMeshes: THREE.Object3D[] = [];

  const initialAniso = Math.min(8, Math.max(1, maxAnisotropy));
  const initialFacadeAniso = getFacadeAnisotropy('high', maxAnisotropy);
  const pbr = createDhakaPbrTextureSet(initialAniso);
  disposables.push(pbr);
  let currentPbrEnabled = true;
  let currentAoIntensity = 0.8;
  let currentContactAoEnabled = true;
  let currentAnisotropy = initialAniso;
  let currentFacadeAnisotropy = initialFacadeAniso;
  const facadeTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    cityTextures.push(t);
    return t;
  };
  const trackFacadeTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    facadeTextures.push(t);
    return t;
  };
  const bindNormal = (
    mat: THREE.MeshStandardMaterial,
    normalMap: THREE.Texture,
    roughnessMap?: THREE.Texture,
    fallbackRoughness = mat.roughness,
  ): THREE.MeshStandardMaterial => {
    if (roughnessMap) {
      mat.roughnessMap = roughnessMap;
      mat.roughness = 1.0;
    }
    pbrSurfaceBindings.push({ mat, normalMap, roughnessMap, fallbackRoughness });
    return mat;
  };

  const staticGroup = new THREE.Group();
  group.add(staticGroup);

  // --- GTA-Style 280m × 280m Spatial Chunk Accumulator (centered on Shewrapara 0, 0) ---
  interface ChunkBuildRecord {
    key: string;
    gx: number;
    gz: number;
    centerX: number;
    centerZ: number;
    bounds: THREE.Box3;
    group: THREE.Group;
    buildings: BuildingBox[];
    shadowCasters: THREE.Object3D[];
  }
  const chunkMap = new Map<string, ChunkBuildRecord>();
  const tmpBoundPt = new THREE.Vector3();

  const getOrCreateChunk = (worldX: number, worldZ: number): ChunkBuildRecord => {
    const gx = getChunkCoord(worldX);
    const gz = getChunkCoord(worldZ);
    const key = getChunkKey(gx, gz);
    let rec = chunkMap.get(key);
    if (!rec) {
      rec = {
        key,
        gx,
        gz,
        centerX: getChunkCenter(gx),
        centerZ: getChunkCenter(gz),
        bounds: new THREE.Box3(),
        group: new THREE.Group(),
        buildings: [],
        shadowCasters: [],
      };
      rec.group.name = `dhaka-chunk-${key}`;
      chunkMap.set(key, rec);
    }
    return rec;
  };

  const expandChunkBounds = (
    chunk: ChunkBuildRecord,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): void => {
    tmpBoundPt.set(minX, minY, minZ);
    chunk.bounds.expandByPoint(tmpBoundPt);
    tmpBoundPt.set(maxX, maxY, maxZ);
    chunk.bounds.expandByPoint(tmpBoundPt);
  };

  // Partition every solid collider (buildings, stations, piers) into its owning 280m chunk
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const ch = getOrCreateChunk(b.x, b.z);
    ch.buildings.push(b);
    const hw = b.width * 0.5 + 1.5;
    const hd = b.depth * 0.5 + 1.5;
    expandChunkBounds(ch, b.x - hw, b.baseY ?? 0, b.z - hd, b.x + hw, b.height + 6, b.z + hd);
  }

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  const landmarkChunk = getOrCreateChunk(LANDMARK_X, LANDMARK_Z);
  expandChunkBounds(
    landmarkChunk,
    LANDMARK_X - 24, 0, LANDMARK_Z - 24,
    LANDMARK_X + 24, LANDMARK_TOTAL_HEIGHT, LANDMARK_Z + 24,
  );
  const landmark = createLandmarkTower((mesh) => landmarkChunk.shadowCasters.push(mesh));
  landmarkChunk.group.add(landmark.group);
  disposables.push(landmark);

  // --- 1. Wide Dhaka Ground Plane (always visible global backdrop) ---
  const streetTex = trackTex(createStreetTexture(maxAnisotropy));
  streetTex.repeat.set(160, 160);
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: streetTex,
      roughness: 0.92,
      metalness: 0.03,
      envMapIntensity: 0.25,
    }),
  );
  const groundDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(11800, 72)),
    groundMat,
  );
  groundDisc.rotation.x = -Math.PI / 2;
  groundDisc.position.y = -0.06;
  groundDisc.receiveShadow = true;
  staticGroup.add(groundDisc);

  // --- 2. Core Materials (Viaduct, Terracotta, Arched Steel, MRT Livery) with Procedural PBR Maps ---
  const roadTex = trackTex(createBegumRokeyaRoadTexture(initialAniso));
  const roadAsphaltNormal = pbr.cloneRepeat(pbr.asphaltNormal, 4, 16);
  const roadMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        map: roadTex,
        normalMap: roadAsphaltNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.72,
        metalness: 0.05,
        envMapIntensity: 0.38,
      }),
    ),
    roadAsphaltNormal,
    pbr.roadRoughness,
    0.72,
  );
  const zebraTex = trackTex(createZebraCrossingTexture(initialAniso));
  const zebraMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: zebraTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  // Zero-lag architectural & contact AO materials (no extra WebGL lights, zero z-fighting via polygonOffset)
  const viaductAoMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: pbr.stripAoMap,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  );
  const contactAoMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: pbr.radialAoMap,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  );
  const aoDiscGeo = trackGeo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

  const viaductConcreteAlbedo = pbr.cloneRepeat(pbr.concreteAlbedo, 1, 10);
  const viaductConcreteNormal = pbr.cloneRepeat(pbr.concreteNormal, 1, 10);
  const viaductConcreteRoughness = pbr.cloneRepeat(pbr.concreteRoughness, 1, 10);
  const concreteViaductMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe6e4de,
        map: viaductConcreteAlbedo,
        normalMap: viaductConcreteNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.85,
        metalness: 0.04,
        envMapIntensity: 0.35,
      }),
    ),
    viaductConcreteNormal,
    viaductConcreteRoughness,
    0.85,
  );
  const pierConcreteAlbedo = pbr.cloneRepeat(pbr.concreteAlbedo, 2, 2);
  const pierConcreteNormal = pbr.cloneRepeat(pbr.concreteNormal, 2, 2);
  const pierConcreteRoughness = pbr.cloneRepeat(pbr.concreteRoughness, 2, 2);
  const pierConcreteMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2dfd8,
        map: pierConcreteAlbedo,
        normalMap: pierConcreteNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.86,
        metalness: 0.04,
        envMapIntensity: 0.35,
      }),
    ),
    pierConcreteNormal,
    pierConcreteRoughness,
    0.86,
  );
  const sleeperMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa6a8ae,
        map: pbr.concreteAlbedo,
        normalMap: pbr.concreteNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.90,
        envMapIntensity: 0.30,
      }),
    ),
    pbr.concreteNormal,
    pbr.concreteRoughness,
    0.90,
  );
  const darkConcreteMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x82858e,
        map: viaductConcreteAlbedo,
        normalMap: viaductConcreteNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.88,
        envMapIntensity: 0.32,
      }),
    ),
    viaductConcreteNormal,
    viaductConcreteRoughness,
    0.88,
  );
  const railSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.36, metalness: 0.72, envMapIntensity: 1.05 }),
  );
  const catenarySteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9aa4b0, roughness: 0.40, metalness: 0.65, envMapIntensity: 1.0 }),
  );
  const stairGreenRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x155c3c, roughness: 0.46, metalness: 0.22, envMapIntensity: 0.6 }),
  );
  const metroWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.28, metalness: 0.2, envMapIntensity: 0.85 }),
  );
  const skylightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x93c5e8,
      emissive: 0x385e7a,
      emissiveIntensity: 0.15,
      roughness: 0.14,
      metalness: 0.45,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 0.82,
    }),
  );
  const terracottaTex = trackTex(createTerracottaBrickTexture(initialAniso));
  const terracottaMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: terracottaTex,
      roughness: 0.88,
      metalness: 0.03,
      envMapIntensity: 0.30,
    }),
  );
  const sidewalkAlbedo = pbr.cloneRepeat(pbr.concreteAlbedo, 1, 18);
  const sidewalkNormal = pbr.cloneRepeat(pbr.concreteNormal, 1, 18);
  const sidewalkRoughness = pbr.cloneRepeat(pbr.concreteRoughness, 1, 18);
  const sidewalkMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc8c5be,
        map: sidewalkAlbedo,
        normalMap: sidewalkNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.88,
        envMapIntensity: 0.32,
      }),
    ),
    sidewalkNormal,
    sidewalkRoughness,
    0.88,
  );
  const medianGrassAlbedo = pbr.cloneRepeat(pbr.grassAlbedo, 1, 18);
  const medianGrassNormal = pbr.cloneRepeat(pbr.grassNormal, 1, 18);
  const medianMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa2be94,
        map: medianGrassAlbedo,
        normalMap: medianGrassNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.15,
      }),
    ),
    medianGrassNormal,
  );

  // --- 3. Multi-Lane Begum Rokeya Sarani + Elevated MRT-6 Viaduct (Chunked per 280m Sector) ---
  const segStep = 140;
  const roadSegGeo = trackGeo(new THREE.PlaneGeometry(36, segStep + 6));
  const viaductAoGeo = trackGeo(new THREE.PlaneGeometry(18.5, segStep + 4));
  const sidewalkGeo = trackGeo(new THREE.BoxGeometry(4.4, 0.34, segStep + 4));
  const medianGeo = trackGeo(new THREE.BoxGeometry(3.0, 0.44, segStep + 2));
  const deckGeo = trackGeo(new THREE.BoxGeometry(11.8, 1.9, segStep + 4));
  const deckUnderFlangeGeo = trackGeo(new THREE.BoxGeometry(7.8, 0.8, segStep + 4));
  const parapetGeo = trackGeo(new THREE.BoxGeometry(0.55, 1.35, segStep + 4));
  const railGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.24, segStep + 4));
  const wireGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.08, segStep + 4));

  for (let z = -4200; z < 4620; z += segStep) {
    const zMid = z + segStep * 0.5;
    const x0 = getCorridorCenterX(z);
    const x1 = getCorridorCenterX(z + segStep);
    const xMid = (x0 + x1) * 0.5;
    const segLen = Math.hypot(x1 - x0, segStep);
    const segYaw = Math.atan2(x1 - x0, segStep);
    const scaleZ = segLen / segStep;

    const ch = getOrCreateChunk(xMid, zMid);
    const halfSegX = Math.abs(x1 - x0) * 0.5 + 24;
    const halfSegZ = segStep * 0.5 + 6;
    expandChunkBounds(ch, xMid - halfSegX, 0, zMid - halfSegZ, xMid + halfSegX, 21.5, zMid + halfSegZ);

    const roadMesh = new THREE.Mesh(roadSegGeo, roadMat);
    roadMesh.rotation.order = 'YXZ';
    roadMesh.rotation.y = segYaw;
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.scale.set(1, scaleZ, 1);
    roadMesh.position.set(xMid, 0.04, zMid);
    roadMesh.receiveShadow = true;
    ch.group.add(roadMesh);

    const segGrp = new THREE.Group();
    segGrp.position.set(xMid, 0, zMid);
    segGrp.rotation.y = segYaw;
    segGrp.scale.set(1, 1, scaleZ);

    // Soft feathered under-viaduct ambient occlusion shadow strip along Begum Rokeya Sarani
    const viaductAoStrip = new THREE.Mesh(viaductAoGeo, viaductAoMat);
    viaductAoStrip.rotation.x = -Math.PI / 2;
    viaductAoStrip.position.set(0, 0.056, 0);
    contactAoMeshes.push(viaductAoStrip);
    segGrp.add(viaductAoStrip);

    const swL = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    swL.position.set(-20.0, 0.17, 0);
    swL.receiveShadow = true;
    const swR = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    swR.position.set(20.0, 0.17, 0);
    swR.receiveShadow = true;
    const med = new THREE.Mesh(medianGeo, medianMat);
    med.position.set(0, 0.22, 0);
    med.receiveShadow = true;
    segGrp.add(swL, swR, med);

    // Signature tapered box-girder MRT-6 viaduct (top surface at Y = 14.2m)
    const deck = new THREE.Mesh(deckGeo, concreteViaductMat);
    deck.position.set(0, 13.25, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    segGrp.add(deck);

    const underFlange = new THREE.Mesh(deckUnderFlangeGeo, darkConcreteMat);
    underFlange.position.set(0, 12.1, 0);
    underFlange.castShadow = true;
    underFlange.receiveShadow = true;
    segGrp.add(underFlange);

    // Viaduct concrete noise-barrier parapet walls
    const paraL = new THREE.Mesh(parapetGeo, concreteViaductMat);
    paraL.position.set(-5.7, 14.8, 0);
    paraL.castShadow = true;
    paraL.receiveShadow = true;
    const paraR = new THREE.Mesh(parapetGeo, concreteViaductMat);
    paraR.position.set(5.7, 14.8, 0);
    paraR.castShadow = true;
    paraR.receiveShadow = true;
    segGrp.add(paraL, paraR);

    // Twin steel rail pairs
    for (const rx of [-3.35, -1.85, 1.85, 3.35]) {
      const rail = new THREE.Mesh(railGeo, railSteelMat);
      rail.position.set(rx, 14.34, 0);
      segGrp.add(rail);
    }

    // Overhead catenary power wires above both tracks
    for (const wx of [-2.6, 2.6]) {
      const wire = new THREE.Mesh(wireGeo, railSteelMat);
      wire.position.set(wx, 19.65, 0);
      segGrp.add(wire);
    }

    ch.group.add(segGrp);
  }

  // --- 4. Chunked Instanced Concrete Cross Sleepers + Overhead Steel Catenary Gantries ---
  const sleeperZStart = -2500;
  const sleeperZEnd = 3000;
  const sleeperStep = 7.5;
  const sleeperGeo = trackGeo(new THREE.BoxGeometry(9.6, 0.16, 0.65));
  const sleepersByChunk = new Map<string, Array<{ x: number; z: number; yaw: number }>>();
  for (let z = sleeperZStart; z < sleeperZEnd; z += sleeperStep) {
    const cx = getCorridorCenterX(z);
    const yaw = getCorridorTangentYaw(z);
    const ch = getOrCreateChunk(cx, z);
    let list = sleepersByChunk.get(ch.key);
    if (!list) {
      list = [];
      sleepersByChunk.set(ch.key, list);
    }
    list.push({ x: cx, z, yaw });
  }
  sleepersByChunk.forEach((list, key) => {
    const ch = chunkMap.get(key);
    if (!ch || list.length === 0) return;
    const im = new THREE.InstancedMesh(sleeperGeo, sleeperMat, list.length);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      dummy.position.set(s.x, 14.24, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    ch.group.add(im);
  });

  // Overhead steel catenary portal gantries (every 64m outside station roofs, chunked)
  const gantryPostGeo = trackGeo(new THREE.BoxGeometry(0.32, 6.2, 0.32));
  const gantryBeamGeo = trackGeo(new THREE.BoxGeometry(11.6, 0.34, 0.34));
  const gantriesByChunk = new Map<string, Array<{ cx: number; z: number; yaw: number }>>();
  for (let z = -3400; z <= 3600; z += 64) {
    const insideStation = ALL_METRO_STATIONS.some((st) => Math.abs(z - st.z) < 62);
    if (insideStation) continue;
    const cx = getCorridorCenterX(z);
    const yaw = getCorridorTangentYaw(z);
    const ch = getOrCreateChunk(cx, z);
    let list = gantriesByChunk.get(ch.key);
    if (!list) {
      list = [];
      gantriesByChunk.set(ch.key, list);
    }
    list.push({ cx, z, yaw });
  }
  gantriesByChunk.forEach((list, key) => {
    const ch = chunkMap.get(key);
    if (!ch || list.length === 0) return;
    const postIm = new THREE.InstancedMesh(gantryPostGeo, catenarySteelMat, list.length * 2);
    const beamIm = new THREE.InstancedMesh(gantryBeamGeo, catenarySteelMat, list.length);
    let gpIdx = 0;
    for (let idx = 0; idx < list.length; idx++) {
      const g = list[idx];
      const cosY = Math.cos(g.yaw);
      const sinY = Math.sin(g.yaw);
      for (const side of [-5.55, 5.55]) {
        dummy.position.set(g.cx + cosY * side, 17.5, g.z - sinY * side);
        dummy.rotation.set(0, g.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postIm.setMatrixAt(gpIdx++, dummy.matrix);
      }
      dummy.position.set(g.cx, 20.55, g.z);
      dummy.rotation.set(0, g.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      beamIm.setMatrixAt(idx, dummy.matrix);
    }
    postIm.castShadow = true;
    beamIm.castShadow = true;
    postIm.instanceMatrix.needsUpdate = true;
    beamIm.instanceMatrix.needsUpdate = true;
    postIm.computeBoundingSphere();
    beamIm.computeBoundingSphere();
    ch.group.add(postIm, beamIm);
  });

  // --- 5. East-West Dhaka Arterial Roads & Crisp Zebra Crossings ---
  const ewRoadGeo = trackGeo(new THREE.PlaneGeometry(3600, 22));
  const ewAsphaltAlbedo = pbr.cloneRepeat(pbr.asphaltAlbedo, 160, 1.4);
  const ewAsphaltNormal = pbr.cloneRepeat(pbr.asphaltNormal, 160, 1.4);
  const ewAsphaltRoughness = pbr.cloneRepeat(pbr.asphaltRoughness, 160, 1.4);
  const ewRoadMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd0d4dc,
        map: ewAsphaltAlbedo,
        normalMap: ewAsphaltNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.74,
        metalness: 0.05,
        envMapIntensity: 0.38,
      }),
    ),
    ewAsphaltNormal,
    ewAsphaltRoughness,
    0.74,
  );
  const zebraGeo = trackGeo(new THREE.PlaneGeometry(34, 6.4));
  const ewZCoords = [-1820, -900, 75, 1460, 2760];
  for (const ez of ewZCoords) {
    const cross = new THREE.Mesh(ewRoadGeo, ewRoadMat);
    cross.rotation.x = -Math.PI / 2;
    cross.position.set(0, 0.02, ez);
    cross.receiveShadow = true;
    staticGroup.add(cross);

    // Crisp white zebra crossing across Begum Rokeya Sarani (chunked)
    const cx = getCorridorCenterX(ez);
    const yaw = getCorridorTangentYaw(ez);
    const ch = getOrCreateChunk(cx, ez);
    const zebra = new THREE.Mesh(zebraGeo, zebraMat);
    zebra.rotation.order = 'YXZ';
    zebra.rotation.y = yaw;
    zebra.rotation.x = -Math.PI / 2;
    zebra.position.set(cx, 0.075, ez);
    ch.group.add(zebra);
  }

  // --- 6. Agargaon / Taltola Lake & Park Greenery (East) + Old Tejgaon Airport Runway (East) ---
  const parkGrassAlbedo = pbr.cloneRepeat(pbr.grassAlbedo, 28, 28);
  const parkGrassNormal = pbr.cloneRepeat(pbr.grassNormal, 28, 28);
  const parkGrassMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa2be94,
        map: parkGrassAlbedo,
        normalMap: parkGrassNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.15,
      }),
    ),
    parkGrassNormal,
  );
  const lakeBedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0b2a34, roughness: 0.95, envMapIntensity: 0.1 }));

  const lakeChunk = getOrCreateChunk(AGARGAON_LAKE.centerX, AGARGAON_LAKE.centerZ);
  expandChunkBounds(
    lakeChunk,
    AGARGAON_LAKE.centerX - (AGARGAON_LAKE.radiusX + 60),
    -7,
    AGARGAON_LAKE.centerZ - (AGARGAON_LAKE.radiusZ + 60),
    AGARGAON_LAKE.centerX + (AGARGAON_LAKE.radiusX + 60),
    8,
    AGARGAON_LAKE.centerZ + (AGARGAON_LAKE.radiusZ + 60),
  );

  const lakePark = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(AGARGAON_LAKE.radiusX + 55, 42)),
    parkGrassMat,
  );
  lakePark.rotation.x = -Math.PI / 2;
  lakePark.scale.set(1, (AGARGAON_LAKE.radiusZ + 55) / (AGARGAON_LAKE.radiusX + 55), 1);
  lakePark.position.set(AGARGAON_LAKE.centerX, 0.03, AGARGAON_LAKE.centerZ);
  lakePark.receiveShadow = true;
  lakeChunk.group.add(lakePark);

  // Submerged dark lakebed so sinking underwater looks realistic
  const lakeBed = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(AGARGAON_LAKE.radiusX, 36)),
    lakeBedMat,
  );
  lakeBed.rotation.x = -Math.PI / 2;
  lakeBed.scale.set(1, AGARGAON_LAKE.radiusZ / AGARGAON_LAKE.radiusX, 1);
  lakeBed.position.set(AGARGAON_LAKE.centerX, -6.5, AGARGAON_LAKE.centerZ);
  lakeChunk.group.add(lakeBed);

  // Note: Agargaon Lake's real-time Fresnel planar reflection water surface is owned by PlanarWaterSystem in SwingverseEngine.ts

  // Old Tejgaon Airport Concrete Runway Strip (chunked with full runway bounds)
  const airfieldChunk = getOrCreateChunk(TEJGAON_RUNWAY.centerX, TEJGAON_RUNWAY.centerZ);
  const runwayExtent = Math.max(TEJGAON_RUNWAY.width, TEJGAON_RUNWAY.length) * 0.55;
  expandChunkBounds(
    airfieldChunk,
    TEJGAON_RUNWAY.centerX - runwayExtent,
    0,
    TEJGAON_RUNWAY.centerZ - runwayExtent,
    TEJGAON_RUNWAY.centerX + runwayExtent,
    18,
    TEJGAON_RUNWAY.centerZ + runwayExtent,
  );

  const airfieldGrp = new THREE.Group();
  airfieldGrp.position.set(TEJGAON_RUNWAY.centerX, 0.05, TEJGAON_RUNWAY.centerZ);
  airfieldGrp.rotation.y = TEJGAON_RUNWAY.rotationY;

  const airfieldGrassAlbedo = pbr.cloneRepeat(pbr.grassAlbedo, 22, 62);
  const airfieldGrassNormal = pbr.cloneRepeat(pbr.grassNormal, 22, 62);
  const airfieldGrassMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa2be94,
        map: airfieldGrassAlbedo,
        normalMap: airfieldGrassNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.15,
      }),
    ),
    airfieldGrassNormal,
  );
  const grassField = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(TEJGAON_RUNWAY.width, TEJGAON_RUNWAY.length)),
    airfieldGrassMat,
  );
  grassField.rotation.x = -Math.PI / 2;
  grassField.receiveShadow = true;
  airfieldGrp.add(grassField);

  const runwayAlbedo = pbr.cloneRepeat(pbr.runwayAlbedo, 1, 22);
  const runwayNormal = pbr.cloneRepeat(pbr.runwayNormal, 3, 66);
  const runwayRoughness = pbr.cloneRepeat(pbr.runwayRoughness, 1, 22);
  const runwayMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8dce4,
        map: runwayAlbedo,
        normalMap: runwayNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.76,
        metalness: 0.04,
        envMapIntensity: 0.38,
      }),
    ),
    runwayNormal,
    runwayRoughness,
    0.76,
  );
  const runwayStrip = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(58, TEJGAON_RUNWAY.length - 120)),
    runwayMat,
  );
  runwayStrip.rotation.x = -Math.PI / 2;
  runwayStrip.position.y = 0.04;
  runwayStrip.receiveShadow = true;
  airfieldGrp.add(runwayStrip);

  const stripeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const stripeGeo = trackGeo(new THREE.PlaneGeometry(3.2, 44));
  for (let rz = -560; rz <= 560; rz += 92) {
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.08, rz);
    airfieldGrp.add(stripe);
  }
  airfieldChunk.group.add(airfieldGrp);

  // --- 7. Flared-Capital Median MRT-6 Concrete Piers (Chunked InstancedMesh) ---
  const pierBoxes = buildings.filter((b) => b.style === 'metroPier');
  const pierColGeo = trackGeo(new THREE.CylinderGeometry(1.18, 1.45, 9.6, 8));
  const pierFlareGeo = trackGeo(new THREE.CylinderGeometry(3.2, 1.35, 2.3, 8));
  const pierCapGeo = trackGeo(new THREE.BoxGeometry(10.8, 1.2, 2.8));

  const piersByChunk = new Map<string, BuildingBox[]>();
  for (let i = 0; i < pierBoxes.length; i++) {
    const p = pierBoxes[i];
    const ch = getOrCreateChunk(p.x, p.z);
    let list = piersByChunk.get(ch.key);
    if (!list) {
      list = [];
      piersByChunk.set(ch.key, list);
    }
    list.push(p);
  }
  piersByChunk.forEach((list, key) => {
    const ch = chunkMap.get(key);
    if (!ch || list.length === 0) return;
    const pierColMesh = new THREE.InstancedMesh(pierColGeo, pierConcreteMat, list.length);
    const pierFlareMesh = new THREE.InstancedMesh(pierFlareGeo, pierConcreteMat, list.length);
    const pierCapMesh = new THREE.InstancedMesh(pierCapGeo, pierConcreteMat, list.length);
    pierColMesh.castShadow = true;
    pierColMesh.receiveShadow = true;
    pierFlareMesh.castShadow = true;
    pierFlareMesh.receiveShadow = true;
    pierCapMesh.castShadow = true;
    pierCapMesh.receiveShadow = true;
    // Soft radial contact-AO rings around every viaduct pillar base (median collar + road halo)
    const pierAoMesh = new THREE.InstancedMesh(aoDiscGeo, contactAoMat, list.length * 2);

    let aoIdx = 0;
    for (let idx = 0; idx < list.length; idx++) {
      const p = list[idx];
      const yaw = getCorridorTangentYaw(p.z);
      dummy.position.set(p.x, 4.8, p.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pierColMesh.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 10.65, p.z);
      dummy.scale.set(1.45, 1, 0.72);
      dummy.updateMatrix();
      pierFlareMesh.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 12.15, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pierCapMesh.setMatrixAt(idx, dummy.matrix);

      // Median-top contact collar right around the 1.45m column base
      dummy.position.set(p.x, 0.452, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(5.4, 1, 5.4);
      dummy.updateMatrix();
      pierAoMesh.setMatrixAt(aoIdx++, dummy.matrix);

      // Wider ground-level halo under the pier column & median
      dummy.position.set(p.x, 0.060, p.z);
      dummy.scale.set(9.2, 1, 9.2);
      dummy.updateMatrix();
      pierAoMesh.setMatrixAt(aoIdx++, dummy.matrix);
    }
    pierColMesh.instanceMatrix.needsUpdate = true;
    pierFlareMesh.instanceMatrix.needsUpdate = true;
    pierCapMesh.instanceMatrix.needsUpdate = true;
    pierAoMesh.instanceMatrix.needsUpdate = true;
    pierColMesh.computeBoundingSphere();
    pierFlareMesh.computeBoundingSphere();
    pierCapMesh.computeBoundingSphere();
    pierAoMesh.computeBoundingSphere();
    contactAoMeshes.push(pierAoMesh);
    ch.group.add(pierColMesh, pierFlareMesh, pierCapMesh, pierAoMesh);
  });

  // --- 8. Hollow, Walkable Open Dhaka Metro Rail (MRT-6) Stations (Matching Reference 2!) ---
  // Open terracotta-brick concourse portals with `MRT-06 | Station Name` signboards, twin escalators,
  // raised concrete passenger platforms with yellow tactile safety edges & low glass barriers,
  // instanced Dhaka commuters, and sweeping open white tubular steel-truss arched roof canopies!
  const detailedStations = ALL_METRO_STATIONS.filter((st) => st.unlockLevel <= 5);
  const concourseFloorGeo = trackGeo(new THREE.BoxGeometry(21.6, 1.0, 102));
  const concourseSideWallGeo = trackGeo(new THREE.BoxGeometry(0.8, 4.4, 100));
  const portalBottomBeamGeo = trackGeo(new THREE.BoxGeometry(21.6, 1.4, 1.1));
  const portalTopBeamGeo = trackGeo(new THREE.BoxGeometry(21.6, 1.1, 1.1));
  const portalSidePierGeo = trackGeo(new THREE.BoxGeometry(2.7, 4.6, 1.2));
  const portalInnerColGeo = trackGeo(new THREE.BoxGeometry(0.95, 4.6, 0.95));
  const platformSlabGeo = trackGeo(new THREE.BoxGeometry(5.5, 1.55, 104));
  const platformYellowEdgeGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.04, 103.6));
  const platformBarrierGlassGeo = trackGeo(new THREE.BoxGeometry(0.12, 1.18, 7.6));
  const platformBarrierPostGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.28, 0.18));
  const outerCurbGeo = trackGeo(new THREE.BoxGeometry(0.65, 1.05, 104));
  const outerGlassWallGeo = trackGeo(new THREE.BoxGeometry(0.16, 3.2, 102));
  const escalatorRampGeo = trackGeo(new THREE.BoxGeometry(2.05, 0.42, 9.6));
  const escalatorTreadGeo = trackGeo(new THREE.BoxGeometry(1.55, 0.12, 9.4));
  const escalatorRailGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.95, 9.5));

  const stationRoofArchGeo = trackGeo(createArchedStationRoofGeometry(25.2, 3.05, 110));
  const stationTrussUpperGeo = trackGeo(createArchedStationRoofGeometry(24.6, 2.9, 0.34));
  const stationTrussLowerGeo = trackGeo(createArchedStationRoofGeometry(23.6, 2.25, 0.28));
  const trussStrutGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 1.35, 6));
  const trussPurlinGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.2, 108));
  const canopyColumnGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 7.1, 8));
  const canopyBraceGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 3.1, 6));
  const stationSkylightGeo = trackGeo(new THREE.BoxGeometry(5.8, 0.18, 96));
  const stationPillarGeo = trackGeo(new THREE.CylinderGeometry(0.75, 0.98, 8.8, 8));
  const stairBodyGeo = trackGeo(new THREE.BoxGeometry(4.6, 9.2, 20));
  const stairCanopyGeo = trackGeo(createCurvedStairCanopyGeometry(5.4, 21.6));
  const signGeo = trackGeo(new THREE.PlaneGeometry(26, 5.2));
  const portalSignGeo = trackGeo(new THREE.PlaneGeometry(11.6, 2.2));

  const platformConcreteAlbedo = pbr.cloneRepeat(pbr.concreteAlbedo, 1, 8);
  const platformConcreteNormal = pbr.cloneRepeat(pbr.concreteNormal, 1, 8);
  const platformConcreteRoughness = pbr.cloneRepeat(pbr.concreteRoughness, 1, 8);
  const platformDeckMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xebe8e1,
        map: platformConcreteAlbedo,
        normalMap: platformConcreteNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.86,
        metalness: 0.03,
        envMapIntensity: 0.35,
      }),
    ),
    platformConcreteNormal,
    platformConcreteRoughness,
    0.86,
  );
  const yellowTactileMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.52, metalness: 0.05, envMapIntensity: 0.35 }),
  );
  const escalatorSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.34, metalness: 0.68, envMapIntensity: 1.05 }),
  );
  const escalatorTreadMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.78, metalness: 0.25, envMapIntensity: 0.35 }),
  );
  const whiteTrussMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xeef3f8, roughness: 0.32, metalness: 0.28, envMapIntensity: 0.9 }),
  );
  const stationGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7cb3d4,
      emissive: 0xffd28c,
      emissiveIntensity: 0.12,
      roughness: 0.18,
      metalness: 0.42,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 0.46,
    }),
  );

  // Collect commuter positions across all detailed stations for 3 ultra-fast InstancedMeshes
  const commuterSpots: Array<{ x: number; y: number; z: number; yaw: number; shirtHex: number }> = [];
  const shirtPalette = [0x1d4ed8, 0xdc2626, 0x059669, 0xd97706, 0x7c3aed, 0x0f766e, 0xe11d48, 0x334155];
  const commuterRand = seeded(450606);

  for (const st of detailedStations) {
    const stGroup = new THREE.Group();
    stGroup.position.set(st.x, 0, st.z);
    stGroup.rotation.y = st.corridorYaw;
    const cosY = Math.cos(st.corridorYaw);
    const sinY = Math.sin(st.corridorYaw);

    // 1. Walkable Lower Concourse Deck (top flush at Y = 9.4m) + Open Terracotta Side Walls
    const concourseFloor = new THREE.Mesh(concourseFloorGeo, concreteViaductMat);
    concourseFloor.position.set(0, 8.9, 0);
    concourseFloor.castShadow = true;
    concourseFloor.receiveShadow = true;
    stGroup.add(concourseFloor);

    const sideWallL = new THREE.Mesh(concourseSideWallGeo, terracottaMat);
    sideWallL.position.set(-10.55, 11.6, 0);
    sideWallL.castShadow = true;
    sideWallL.receiveShadow = true;
    const sideWallR = new THREE.Mesh(concourseSideWallGeo, terracottaMat);
    sideWallR.position.set(10.55, 11.6, 0);
    sideWallR.castShadow = true;
    sideWallR.receiveShadow = true;
    stGroup.add(sideWallL, sideWallR);

    // Open Terracotta-Brick Portal Frames at North (-50.5) & South (+50.5) Ends + MRT-06 Header Signboard!
    const portalSignTex = trackTex(createStationPortalSignTexture(st.name, st.bnName, maxAnisotropy));
    const portalSignMat = trackMat(new THREE.MeshBasicMaterial({ map: portalSignTex }));

    for (const endSign of [-1, 1]) {
      const pz = endSign * 50.4;
      const bottomBeam = new THREE.Mesh(portalBottomBeamGeo, terracottaMat);
      bottomBeam.position.set(0, 9.7, pz);
      const topBeam = new THREE.Mesh(portalTopBeamGeo, terracottaMat);
      topBeam.position.set(0, 13.75, pz);
      const pierL = new THREE.Mesh(portalSidePierGeo, terracottaMat);
      pierL.position.set(-9.45, 11.7, pz);
      const pierR = new THREE.Mesh(portalSidePierGeo, terracottaMat);
      pierR.position.set(9.45, 11.7, pz);
      const colL = new THREE.Mesh(portalInnerColGeo, terracottaMat);
      colL.position.set(-4.35, 11.7, pz);
      const colR = new THREE.Mesh(portalInnerColGeo, terracottaMat);
      colR.position.set(4.35, 11.7, pz);
      stGroup.add(bottomBeam, topBeam, pierL, pierR, colL, colR);

      // Iconic front/rear `MRT-06 | Shewrapara • শেওড়াপাড়া` portal signboard (proud by +0.62m -> zero z-fighting!)
      const pSign = new THREE.Mesh(portalSignGeo, portalSignMat);
      pSign.position.set(0, 12.85, pz + endSign * 0.62);
      if (endSign < 0) pSign.rotation.y = Math.PI;
      stGroup.add(pSign);
    }

    // Twin Silver-Steel Escalators rising from lower concourse (y = 9.4m) to West & East platforms (y = 15.15m)
    for (const escEnd of [-1, 1]) {
      for (const side of [-1, 1]) {
        const escGroup = new THREE.Group();
        escGroup.position.set(side * 6.9, 12.15, escEnd * 39.5);
        escGroup.rotation.x = escEnd * 0.56;

        const ramp = new THREE.Mesh(escalatorRampGeo, escalatorSteelMat);
        const tread = new THREE.Mesh(escalatorTreadGeo, escalatorTreadMat);
        tread.position.y = 0.24;
        const railL = new THREE.Mesh(escalatorRailGeo, stationGlassMat);
        railL.position.set(-0.96, 0.55, 0);
        const railR = new THREE.Mesh(escalatorRailGeo, stationGlassMat);
        railR.position.set(0.96, 0.55, 0);
        escGroup.add(ramp, tread, railL, railR);
        stGroup.add(escGroup);
      }
    }

    // 2. Raised West & East Concrete Passenger Platforms (top flush at Y = 15.15m, open track trough between!)
    for (const side of [-1, 1]) {
      const plat = new THREE.Mesh(platformSlabGeo, platformDeckMat);
      plat.position.set(side * 7.75, 14.375, 0);
      plat.receiveShadow = true;
      stGroup.add(plat);

      // Bright yellow tactile safety edge stripe atop inner platform edge (y = 15.17 -> zero z-fighting!)
      const edgeStripe = new THREE.Mesh(platformYellowEdgeGeo, yellowTactileMat);
      edgeStripe.position.set(side * 5.22, 15.17, 0);
      stGroup.add(edgeStripe);

      // Low modern platform glass barriers with boarding gaps along inner platform edge
      for (let bz = -42; bz <= 42; bz += 14) {
        const barrier = new THREE.Mesh(platformBarrierGlassGeo, stationGlassMat);
        barrier.position.set(side * 5.06, 15.78, bz);
        const postA = new THREE.Mesh(platformBarrierPostGeo, darkConcreteMat);
        postA.position.set(side * 5.06, 15.80, bz - 3.85);
        const postB = new THREE.Mesh(platformBarrierPostGeo, darkConcreteMat);
        postB.position.set(side * 5.06, 15.80, bz + 3.85);
        stGroup.add(barrier, postA, postB);
      }

      // Outer concrete curb + open-ended glass perimeter screen
      const curb = new THREE.Mesh(outerCurbGeo, concreteViaductMat);
      curb.position.set(side * 10.75, 15.65, 0);
      const outerGlass = new THREE.Mesh(outerGlassWallGeo, stationGlassMat);
      outerGlass.position.set(side * 10.95, 17.75, 0);
      stGroup.add(curb, outerGlass);
    }

    // 3. Sweeping Open White Tubular Steel-Truss Arched Canopy (Y = 22.0..25.35m, open North/South gables!)
    const roofArch = new THREE.Mesh(stationRoofArchGeo, metroWhiteMat);
    roofArch.position.y = 22.35;
    roofArch.castShadow = true;
    roofArch.receiveShadow = true;
    stGroup.add(roofArch);

    // Central tinted skylight spine cleanly above roof peak (zero coplanar overlap!)
    const skylight = new THREE.Mesh(stationSkylightGeo, skylightMat);
    skylight.position.set(0, 25.48, 0);
    stGroup.add(skylight);

    // Open white tubular steel-truss arch ribs + lower chord + diagonal truss struts (matching Reference 2!)
    for (let rz = -48; rz <= 48; rz += 12) {
      const upperRib = new THREE.Mesh(stationTrussUpperGeo, whiteTrussMat);
      upperRib.position.set(0, 22.05, rz);
      const lowerRib = new THREE.Mesh(stationTrussLowerGeo, whiteTrussMat);
      lowerRib.position.set(0, 21.15, rz);
      stGroup.add(upperRib, lowerRib);

      // Crisscrossing diagonal white steel truss struts across the arch span
      for (let sx = -9.2; sx <= 9.2; sx += 2.3) {
        const archFrac = 1 - (sx / 12.2) * (sx / 12.2);
        const strut = new THREE.Mesh(trussStrutGeo, whiteTrussMat);
        strut.position.set(sx, 21.35 + archFrac * 2.5, rz);
        strut.rotation.z = sx < 0 ? 0.58 : -0.58;
        stGroup.add(strut);
      }

      // Outer platform Y-support columns holding up the arched canopy
      if (Math.abs(rz) % 24 === 0) {
        for (const side of [-1, 1]) {
          const col = new THREE.Mesh(canopyColumnGeo, whiteTrussMat);
          col.position.set(side * 10.35, 18.65, rz);
          const brace = new THREE.Mesh(canopyBraceGeo, whiteTrussMat);
          brace.position.set(side * 9.55, 20.65, rz);
          brace.rotation.z = side * 0.55;
          stGroup.add(col, brace);
        }
      }
    }

    // Longitudinal white steel purlins linking the open truss arches
    for (const px of [-9.4, -5.2, 0, 5.2, 9.4]) {
      const archFrac = 1 - (px / 12.2) * (px / 12.2);
      const purlin = new THREE.Mesh(trussPurlinGeo, whiteTrussMat);
      purlin.position.set(px, 21.85 + archFrac * 2.85, 0);
      stGroup.add(purlin);
    }

    // 4. Support Columns Under the Station Concourse (centered in road median & outer curb piers)
    for (let pz = -42; pz <= 42; pz += 21) {
      const centerCol = new THREE.Mesh(stationPillarGeo, concreteViaductMat);
      centerCol.position.set(0, 4.4, pz);
      stGroup.add(centerCol);
    }

    // Street-level sidewalk entrance staircases with curved dark-green canopies
    for (const side of [-1, 1]) {
      const stairX = side * 19.6;
      const stair = new THREE.Mesh(stairBodyGeo, terracottaMat);
      stair.position.set(stairX, 4.6, 14);
      stGroup.add(stair);

      const bridge = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(8.5, 2.6, 7.2)),
        concreteViaductMat,
      );
      bridge.position.set(side * 14.5, 10.7, 14);
      stGroup.add(bridge);

      const stairCanopy = new THREE.Mesh(stairCanopyGeo, stairGreenRoofMat);
      stairCanopy.position.set(stairX, 9.35, 14);
      stGroup.add(stairCanopy);
    }

    // Bilingual MRT-6 Side Fascia Signboards on West & East outer concourse facades
    const signTex = trackTex(createMetroStationSignTexture(st.name, st.bnName, maxAnisotropy));
    const signMat = trackMat(new THREE.MeshBasicMaterial({ map: signTex }));

    const signWest = new THREE.Mesh(signGeo, signMat);
    signWest.position.set(-11.12, 11.9, 0);
    signWest.rotation.y = -Math.PI / 2;
    stGroup.add(signWest);

    const signEast = new THREE.Mesh(signGeo, signMat);
    signEast.position.set(11.12, 11.9, 0);
    signEast.rotation.y = Math.PI / 2;
    stGroup.add(signEast);

    // Populate stylized waiting Dhaka commuters on both platforms & inside concourse
    for (let ci = 0; ci < 18; ci++) {
      const side = ci % 2 === 0 ? -1 : 1;
      const onConcourse = ci >= 14;
      const lx = onConcourse ? (commuterRand() - 0.5) * 14 : side * (6.2 + commuterRand() * 2.8);
      const lz = onConcourse ? (commuterRand() > 0.5 ? 45.5 : -45.5) : (commuterRand() - 0.5) * 78;
      const wy = onConcourse ? 9.4 : 15.15;
      commuterSpots.push({
        x: st.x + lx * cosY + lz * sinY,
        y: wy,
        z: st.z - lx * sinY + lz * cosY,
        yaw: st.corridorYaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5) + (commuterRand() - 0.5) * 0.5,
        shirtHex: shirtPalette[Math.floor(commuterRand() * shirtPalette.length)],
      });
    }

    const stChunk = getOrCreateChunk(st.x, st.z);
    expandChunkBounds(stChunk, st.x - 62, 0, st.z - 62, st.x + 62, 27.5, st.z + 62);
    stChunk.group.add(stGroup);
  }

  // Batched Chunked InstancedMesh Dhaka Metro Commuters
  if (commuterSpots.length > 0) {
    const commHeadGeo = trackGeo(new THREE.SphereGeometry(0.18, 7, 6));
    const commTorsoGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.66, 0.28));
    const commLegsGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.78, 0.24));
    const commSkinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc98f65, roughness: 0.78 }));
    const commShirtMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.74 }));
    const commPantsMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.84 }));

    const commutersByChunk = new Map<string, typeof commuterSpots>();
    for (let i = 0; i < commuterSpots.length; i++) {
      const c = commuterSpots[i];
      const ch = getOrCreateChunk(c.x, c.z);
      let list = commutersByChunk.get(ch.key);
      if (!list) {
        list = [];
        commutersByChunk.set(ch.key, list);
      }
      list.push(c);
    }

    commutersByChunk.forEach((list, key) => {
      const ch = chunkMap.get(key);
      if (!ch || list.length === 0) return;
      const commHeads = new THREE.InstancedMesh(commHeadGeo, commSkinMat, list.length);
      const commTorsos = new THREE.InstancedMesh(commTorsoGeo, commShirtMat, list.length);
      const commLegs = new THREE.InstancedMesh(commLegsGeo, commPantsMat, list.length);

      for (let idx = 0; idx < list.length; idx++) {
        const c = list[idx];
        dummy.rotation.set(0, c.yaw, 0);
        dummy.scale.set(1, 1, 1);

        dummy.position.set(c.x, c.y + 0.39, c.z);
        dummy.updateMatrix();
        commLegs.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(c.x, c.y + 1.11, c.z);
        dummy.updateMatrix();
        commTorsos.setMatrixAt(idx, dummy.matrix);
        colorTmp.setHex(c.shirtHex);
        commTorsos.setColorAt(idx, colorTmp);

        dummy.position.set(c.x, c.y + 1.62, c.z);
        dummy.updateMatrix();
        commHeads.setMatrixAt(idx, dummy.matrix);
      }
      commHeads.instanceMatrix.needsUpdate = true;
      commTorsos.instanceMatrix.needsUpdate = true;
      if (commTorsos.instanceColor) commTorsos.instanceColor.needsUpdate = true;
      commLegs.instanceMatrix.needsUpdate = true;
      commHeads.computeBoundingSphere();
      commTorsos.computeBoundingSphere();
      commLegs.computeBoundingSphere();
      ch.group.add(commHeads, commTorsos, commLegs);
    });
  }

  // --- 9. Authentic High-Speed Autonomous 6-Coach Dhaka Metro Rail Trains (MRT-6, AAA Brushed Stainless Steel PBR!) ---
  const createBrushedSteelTrainTexture = (aniso: number): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#eef3f7');
    grad.addColorStop(0.28, '#dbe2e9');
    grad.addColorStop(0.55, '#cfd8e1');
    grad.addColorStop(0.84, '#bfc9d3');
    grad.addColorStop(1, '#a9b4bf');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle horizontal brushed stainless-steel grain & panel seams
    const rng = seeded(60619);
    for (let y = 0; y < 256; y += 2) {
      const a = 0.025 + rng() * 0.04;
      ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(38,48,60,${a})`;
      ctx.fillRect(0, y, 512, 1);
    }
    ctx.strokeStyle = 'rgba(42,52,64,0.22)';
    ctx.lineWidth = 2;
    for (let x = 64; x < 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    // Crisp lower stainless-steel beltline crease
    ctx.fillStyle = 'rgba(42,52,64,0.16)';
    ctx.fillRect(0, 178, 512, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    ctx.fillRect(0, 181, 512, 2);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(4, aniso);
    return tex;
  };

  const createMetroWindowInteriorTexture = (aniso: number): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    // Warm overhead cabin ceiling light fading down toward seats
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#fff7dc');
    grad.addColorStop(0.25, '#ffe6ad');
    grad.addColorStop(0.68, '#d4a668');
    grad.addColorStop(1, '#6f5132');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    // Subtle interior stainless grab-poles & passenger silhouettes
    ctx.fillStyle = 'rgba(35,28,22,0.42)';
    ctx.fillRect(78, 12, 6, 116);
    ctx.fillRect(172, 12, 6, 116);
    ctx.fillStyle = 'rgba(32,26,22,0.52)';
    ctx.beginPath();
    ctx.arc(118, 66, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(102, 80, 32, 48);
    ctx.beginPath();
    ctx.arc(205, 70, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(190, 84, 30, 44);
    // Crisp dark rubber window bezel frame
    ctx.strokeStyle = '#121820';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(4, aniso);
    return tex;
  };

  const createTrackLightSpillTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, 'rgba(255, 206, 128, 0.0)');
    grad.addColorStop(0.22, 'rgba(255, 214, 142, 0.55)');
    grad.addColorStop(0.36, 'rgba(255, 224, 168, 0.22)');
    grad.addColorStop(0.5, 'rgba(255, 224, 168, 0.05)');
    grad.addColorStop(0.64, 'rgba(255, 224, 168, 0.22)');
    grad.addColorStop(0.78, 'rgba(255, 214, 142, 0.55)');
    grad.addColorStop(1, 'rgba(255, 206, 128, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);
    // Subtle window-bay banding along length
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < 128; y += 16) {
      ctx.fillRect(0, y, 256, 5);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 6);
    tex.generateMipmaps = true;
    return tex;
  };

  const trainSteelTex = trackTex(createBrushedSteelTrainTexture(maxAnisotropy));
  const trainWinInteriorTex = trackTex(createMetroWindowInteriorTexture(maxAnisotropy));
  const trackLightSpillTex = trackTex(createTrackLightSpillTexture());

  const trainWinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x13222e,
      emissive: 0xffe4ad,
      emissiveMap: trainWinInteriorTex,
      emissiveIntensity: 0.0, // Dark reflective tinted glass in Daytime; warm glowing cabin at Night!
      roughness: 0.12,
      metalness: 0.68,
      envMapIntensity: 1.32,
    }),
  );
  const cabGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x223846,
      emissive: 0x1d3b47,
      emissiveIntensity: 0.08,
      roughness: 0.09,
      metalness: 0.45,
      envMapIntensity: 1.25,
      transparent: true,
      opacity: 0.56,
    }),
  );
  // Brushed Stainless Steel Coach Fuselage matching Daytime & Nighttime MRT-6 Reference Images!
  const trainWhiteBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6ebf0,
      map: trainSteelTex,
      roughness: 0.26,
      metalness: 0.45,
      envMapIntensity: 1.22,
    }),
  );
  // Clean crisp white front/rear cab mask lower nose
  const trainCabWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f7fa,
      roughness: 0.22,
      metalness: 0.18,
      envMapIntensity: 1.08,
    }),
  );
  const trainRoofCrownMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5df, roughness: 0.34, metalness: 0.38, envMapIntensity: 1.0 }),
  );
  const trainHvacMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb2bcc7, roughness: 0.36, metalness: 0.46, envMapIntensity: 1.0 }),
  );
  const trainEmeraldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x006a4e, roughness: 0.24, metalness: 0.18, envMapIntensity: 1.05 }),
  );
  const trainCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd9262e, roughness: 0.24, metalness: 0.16, envMapIntensity: 1.05 }),
  );
  const trainBlackTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x141820, roughness: 0.88, metalness: 0.08, envMapIntensity: 0.25 }),
  );
  const pantographMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c6670, roughness: 0.35, metalness: 0.72, envMapIntensity: 1.0 }),
  );
  const trackLightSpillMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: trackLightSpillTex,
      color: 0xffd28a,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const driverShirtMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.72 }),
  );
  const driverSkinMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd9a074, roughness: 0.78 }),
  );
  const trainHeadlightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfffce6 }));
  const trainTaillightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff2836 }));
  const ledMotijheelTex = trackTex(
    createMetroDestinationLedTexture('মতিঝিল · MRT-6', 'MOTIJHEEL · LINE 6', maxAnisotropy),
  );
  const ledUttaraTex = trackTex(
    createMetroDestinationLedTexture('উত্তরা উত্তর · MRT-6', 'UTTARA NORTH · LINE 6', maxAnisotropy),
  );
  const ledMotijheelMat = trackMat(new THREE.MeshBasicMaterial({ map: ledMotijheelTex }));
  const ledUttaraMat = trackMat(new THREE.MeshBasicMaterial({ map: ledUttaraTex }));

  const TRAIN_NUM_CARS = 6;
  const TRAIN_CAR_LEN = 17.2;
  const TRAIN_HALF_LEN = (TRAIN_NUM_CARS * TRAIN_CAR_LEN) * 0.5;

  // Shared volumetric twin headlight beam geometry & Fresnel shader material for all MRT-6 trains (0 extra lights!)
  const metroBeamGeo = trackGeo(createVolumetricBeamGeometry(0.24, 2.55, 38, 18, 'z'));
  const metroBeamMat = trackMat(
    createVolumetricBeamMaterial({
      color: 0xffe9be,
      opacity: 0.46,
      intensity: 0.26,
      edgePower: 1.55,
      lengthPower: 1.65,
      sourceFade: 0.02,
      nearFadeStart: 1.0,
      nearFadeEnd: 4.5,
    }),
  );
  const metroBeamMeshes: THREE.Mesh[] = [];
  const trainLightSpillMeshes: THREE.Mesh[] = [];
  const trackLightSpillGeo = trackGeo(new THREE.PlaneGeometry(5.8, TRAIN_HALF_LEN * 2.02));
  trackLightSpillGeo.rotateX(-Math.PI / 2);

  // Shared rooftop pantograph geometries (mounted on cars 2 & 5 like Reference Images 1 & 2!)
  const pantoBaseGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.14, 1.15));
  const pantoArmGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.08, 1.75));
  const pantoShoeGeo = trackGeo(new THREE.BoxGeometry(1.68, 0.07, 0.14));

  const buildAuthentic6CoachMetroTrain = (
    initialDir: -1 | 1,
  ): { train: THREE.Group; shadowMeshes: THREE.Mesh[] } => {
    const train = new THREE.Group();
    const numCars = TRAIN_NUM_CARS;
    const carLen = TRAIN_CAR_LEN;

    // Non-overlapping vertical stack: Bogie [0..0.50] -> Red Skirt [0.50..0.90] -> White Body [0.90..3.24]
    // -> Emerald Roof Band [3.24..3.68] -> Roof Crown [3.68..3.82] -> Twin HVAC Units [3.82..4.14]
    // ZERO coplanar faces anywhere -> ZERO roof z-fighting or flickering!
    const bogieGeo = trackGeo(new THREE.BoxGeometry(2.44, 0.50, carLen - 1.1));
    const redLowerSkirtGeo = trackGeo(new THREE.BoxGeometry(3.00, 0.40, carLen - 0.5));
    const carBodyGeo = trackGeo(new THREE.BoxGeometry(2.98, 2.34, carLen - 0.5));
    const greenTopBandGeo = trackGeo(new THREE.BoxGeometry(3.02, 0.44, carLen - 0.5));
    const roofCrownGeo = trackGeo(new THREE.BoxGeometry(2.84, 0.14, carLen - 0.65));
    const couplerGeo = trackGeo(new THREE.BoxGeometry(2.54, 2.86, 0.56));
    const roofAcGeo = trackGeo(new THREE.BoxGeometry(1.94, 0.32, 4.2));
    const roofAcLouverGeo = trackGeo(new THREE.BoxGeometry(1.52, 0.04, 3.4));

    // Side windows & doors cleanly proud along X normals (>= 0.015m separation per layer)
    const sideWindowGeo = trackGeo(new THREE.BoxGeometry(3.01, 0.92, 2.52));
    const doorFrameRedGeo = trackGeo(new THREE.BoxGeometry(3.02, 2.06, 1.56));
    const doorPanelWhiteGeo = trackGeo(new THREE.BoxGeometry(3.04, 1.92, 1.34));
    const doorGlassGeo = trackGeo(new THREE.BoxGeometry(3.06, 0.86, 0.46));
    const doorCenterSeamGeo = trackGeo(new THREE.BoxGeometry(3.076, 2.00, 0.055));

    for (let c = 0; c < numCars; c++) {
      const cz = (c - (numCars - 1) * 0.5) * carLen;

      // 1. Undercarriage bogie [0.00..0.50]
      const bogie = new THREE.Mesh(bogieGeo, railSteelMat);
      bogie.position.set(0, 0.25, cz);
      train.add(bogie);

      // 2. Crimson lower skirt [0.50..0.90]
      const redSkirt = new THREE.Mesh(redLowerSkirtGeo, trainCrimsonMat);
      redSkirt.position.set(0, 0.70, cz);
      train.add(redSkirt);

      // 3. Smooth white stainless coach shell [0.90..3.24]
      const body = new THREE.Mesh(carBodyGeo, trainWhiteBodyMat);
      body.position.set(0, 2.07, cz);
      train.add(body);

      // 4. Clean emerald-green upper roof band [3.24..3.68] (ZERO overlap with white shell!)
      const greenTop = new THREE.Mesh(greenTopBandGeo, trainEmeraldMat);
      greenTop.position.set(0, 3.46, cz);
      train.add(greenTop);

      // 5. Light-gray roof crown [3.68..3.82]
      const crown = new THREE.Mesh(roofCrownGeo, trainRoofCrownMat);
      crown.position.set(0, 3.75, cz);
      train.add(crown);

      // 6. Twin evenly spaced gray rooftop HVAC units per coach [3.82..4.14] (Reference 1 & 2!)
      for (const acOffset of [-3.9, 3.9]) {
        const ac = new THREE.Mesh(roofAcGeo, trainHvacMat);
        ac.position.set(0, 3.98, cz + acOffset);
        const louver = new THREE.Mesh(roofAcLouverGeo, darkConcreteMat);
        louver.position.set(0, 4.16, cz + acOffset);
        train.add(ac, louver);
      }

      // Rooftop scissor pantographs on cars 2 & 5 contacting overhead catenary wire!
      if (c === 1 || c === 4) {
        const pBase = new THREE.Mesh(pantoBaseGeo, pantographMetalMat);
        pBase.position.set(0, 3.88, cz);
        const pLowerL = new THREE.Mesh(pantoArmGeo, pantographMetalMat);
        pLowerL.position.set(-0.34, 4.25, cz - 0.35);
        pLowerL.rotation.x = 0.46;
        const pLowerR = new THREE.Mesh(pantoArmGeo, pantographMetalMat);
        pLowerR.position.set(0.34, 4.25, cz - 0.35);
        pLowerR.rotation.x = 0.46;
        const pUpperL = new THREE.Mesh(pantoArmGeo, pantographMetalMat);
        pUpperL.position.set(-0.28, 4.78, cz - 0.32);
        pUpperL.rotation.x = -0.46;
        const pUpperR = new THREE.Mesh(pantoArmGeo, pantographMetalMat);
        pUpperR.position.set(0.28, 4.78, cz - 0.32);
        pUpperR.rotation.x = -0.46;
        const pShoe = new THREE.Mesh(pantoShoeGeo, pantographMetalMat);
        pShoe.position.set(0, 5.14, cz + 0.22);
        train.add(pBase, pLowerL, pLowerR, pUpperL, pUpperR, pShoe);
      }

      // Articulated black gangway bellow between coaches
      if (c < numCars - 1) {
        const coupler = new THREE.Mesh(couplerGeo, trainBlackTrimMat);
        coupler.position.set(0, 1.98, cz + carLen * 0.5);
        train.add(coupler);
      }

      // Crisp tinted side cabin windows between doors
      for (const wz of [-6.4, -2.35, 2.35, 6.4]) {
        const win = new THREE.Mesh(sideWindowGeo, trainWinMat);
        win.position.set(0, 2.36, cz + wz);
        train.add(win);
      }

      // Signature vertical crimson-red double-door outlines (3 double doors per coach!)
      for (const dz of [-4.5, 0, 4.5]) {
        const doorOutline = new THREE.Mesh(doorFrameRedGeo, trainCrimsonMat);
        doorOutline.position.set(0, 1.95, cz + dz);
        train.add(doorOutline);

        const doorInner = new THREE.Mesh(doorPanelWhiteGeo, trainWhiteBodyMat);
        doorInner.position.set(0, 1.95, cz + dz);
        train.add(doorInner);

        const doorGlassL = new THREE.Mesh(doorGlassGeo, trainWinMat);
        doorGlassL.position.set(0, 2.30, cz + dz - 0.31);
        const doorGlassR = new THREE.Mesh(doorGlassGeo, trainWinMat);
        doorGlassR.position.set(0, 2.30, cz + dz + 0.31);
        const doorSeam = new THREE.Mesh(doorCenterSeamGeo, trainBlackTrimMat);
        doorSeam.position.set(0, 1.95, cz + dz);
        train.add(doorGlassL, doorGlassR, doorSeam);
      }
    }

    // Authentic Dhaka MRT-6 Front & Rear Cab Faces (non-overlapping vertical stack matching Reference 1!)
    const halfTrainLen = TRAIN_HALF_LEN;
    const greenUpperFrameGeo = trackGeo(new THREE.BoxGeometry(3.02, 1.88, 0.44));
    const whiteLowerNoseGeo = trackGeo(new THREE.BoxGeometry(3.00, 1.04, 0.44));
    const redFrontBumperGeo = trackGeo(new THREE.BoxGeometry(3.02, 0.42, 0.48));
    const cabInteriorGeo = trackGeo(new THREE.BoxGeometry(2.50, 1.12, 0.68));
    const windshieldGlassGeo = trackGeo(new THREE.PlaneGeometry(2.44, 1.08));
    const windshieldMullionGeo = trackGeo(new THREE.BoxGeometry(0.08, 1.10, 0.06));
    const wiperGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.80, 0.04));
    const couplerBoxGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.40, 0.48));
    const greenRingEmblemGeo = trackGeo(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 20));
    const redInnerEmblemGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 18));
    const roundLampGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 14));
    const ledBoardGeo = trackGeo(new THREE.PlaneGeometry(1.62, 0.36));
    const driverHeadGeo = trackGeo(new THREE.SphereGeometry(0.16, 10, 8));
    const driverCapGeo = trackGeo(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 10));
    const driverTorsoGeo = trackGeo(new THREE.BoxGeometry(0.40, 0.46, 0.24));

    for (const endSign of [1, -1]) {
      const endZ = endSign * halfTrainLen;

      // Stacked cleanly without overlap: red bumper [0.42..0.84] -> white nose [0.84..1.88] -> green cab [1.88..3.76]
      const upperFrame = new THREE.Mesh(greenUpperFrameGeo, trainEmeraldMat);
      upperFrame.position.set(0, 2.82, endZ - endSign * 0.02);
      train.add(upperFrame);

      const lowerNose = new THREE.Mesh(whiteLowerNoseGeo, trainCabWhiteMat);
      lowerNose.position.set(0, 1.36, endZ - endSign * 0.02);
      train.add(lowerNose);

      const bumper = new THREE.Mesh(redFrontBumperGeo, trainCrimsonMat);
      bumper.position.set(0, 0.63, endZ + endSign * 0.01);
      train.add(bumper);

      // Recessed dark cab interior + visible Dhaka Metro driver silhouette
      const cabInterior = new THREE.Mesh(cabInteriorGeo, trainBlackTrimMat);
      cabInterior.position.set(0, 2.48, endZ - endSign * 0.16);
      train.add(cabInterior);

      if (endSign > 0) {
        const dTorso = new THREE.Mesh(driverTorsoGeo, driverShirtMat);
        dTorso.position.set(0.48, 2.24, endZ - 0.16);
        const dHead = new THREE.Mesh(driverHeadGeo, driverSkinMat);
        dHead.position.set(0.48, 2.60, endZ - 0.14);
        const dCap = new THREE.Mesh(driverCapGeo, trainBlackTrimMat);
        dCap.position.set(0.48, 2.73, endZ - 0.14);
        train.add(dTorso, dHead, dCap);
      }

      // Translucent front windshield glass + center divider + twin angled black wipers (proud at +0.21..+0.25)
      const glass = new THREE.Mesh(windshieldGlassGeo, cabGlassMat);
      glass.position.set(0, 2.50, endZ + endSign * 0.215);
      if (endSign < 0) glass.rotation.y = Math.PI;
      train.add(glass);

      const mullion = new THREE.Mesh(windshieldMullionGeo, trainBlackTrimMat);
      mullion.position.set(0, 2.50, endZ + endSign * 0.235);
      train.add(mullion);

      for (const wx of [-0.58, 0.58]) {
        const wiper = new THREE.Mesh(wiperGeo, trainBlackTrimMat);
        wiper.position.set(wx, 2.36, endZ + endSign * 0.255);
        wiper.rotation.z = wx < 0 ? -0.34 : 0.34;
        train.add(wiper);
      }

      // Illuminated bilingual LED destination board above windshield
      const ledMat =
        (endSign > 0 ? initialDir : -initialDir) > 0 ? ledMotijheelMat : ledUttaraMat;
      const ledBoard = new THREE.Mesh(ledBoardGeo, ledMat);
      ledBoard.position.set(0, 3.36, endZ + endSign * 0.22);
      if (endSign < 0) ledBoard.rotation.y = Math.PI;
      train.add(ledBoard);

      // Dark center front bumper / coupler block
      const couplerBox = new THREE.Mesh(couplerBoxGeo, trainBlackTrimMat);
      couplerBox.position.set(0, 0.54, endZ + endSign * 0.24);
      train.add(couplerBox);

      // Iconic Bangladesh red-circle-in-green-circle emblem centered between round headlights
      const greenRing = new THREE.Mesh(greenRingEmblemGeo, trainEmeraldMat);
      greenRing.rotation.x = Math.PI / 2;
      greenRing.position.set(0, 1.36, endZ + endSign * 0.215);
      const redCore = new THREE.Mesh(redInnerEmblemGeo, trainCrimsonMat);
      redCore.rotation.x = Math.PI / 2;
      redCore.position.set(0, 1.36, endZ + endSign * 0.24);
      train.add(greenRing, redCore);

      // Round glowing white headlights (front) / crimson taillights (rear)
      const lampMat = endSign > 0 ? trainHeadlightMat : trainTaillightMat;
      for (const lx of [-0.94, 0.94]) {
        const lamp = new THREE.Mesh(roundLampGeo, lampMat);
        lamp.rotation.x = Math.PI / 2;
        lamp.position.set(lx, 1.36, endZ + endSign * 0.215);
        train.add(lamp);

        // Twin glowing volumetric headlight cones projecting ~35m down the elevated MRT-6 viaduct tracks
        if (endSign > 0) {
          const beam = new THREE.Mesh(metroBeamGeo, metroBeamMat);
          beam.position.set(lx, 1.36, endZ + 0.24);
          beam.rotation.x = 0.045;
          beam.renderOrder = 9;
          beam.frustumCulled = false;
          train.add(beam);
          metroBeamMeshes.push(beam);
        }
      }
    }

    // Nighttime subtle warm track-bed light spill alongside cars (0 PointLights!)
    const lightSpill = new THREE.Mesh(trackLightSpillGeo, trackLightSpillMat);
    lightSpill.position.set(0, 0.06, 0);
    lightSpill.renderOrder = 3;
    lightSpill.visible = false;
    train.add(lightSpill);
    trainLightSpillMeshes.push(lightSpill);

    const shadowMeshes: THREE.Mesh[] = [];
    train.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial && !mat.transparent) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        shadowMeshes.push(obj);
      }
    });

    return { train, shadowMeshes };
  };

  let activeStations: MetroStation[] = getUnlockedStations(0);
  const builtNb1 = buildAuthentic6CoachMetroTrain(-1);
  const builtSb1 = buildAuthentic6CoachMetroTrain(1);
  const builtNb2 = buildAuthentic6CoachMetroTrain(-1);

  // 3 high-frequency 6-car MRT-6 trains spaced across central Mirpur 10 <-> Shewrapara <-> Agargaon <-> Bijoy Sarani
  // so an authentic train passes the central viaduct every ~20–25 seconds!
  const trainStates: AutonomousTrainState[] = [
    {
      id: 'mrt6-nb-1',
      mesh: builtNb1.train,
      shadowMeshes: builtNb1.shadowMeshes,
      castingShadow: true,
      coreLoopOnly: true,
      trackOffset: -2.6, // West track (Northbound toward Uttara North)
      z: 145,
      dir: -1,
      speed: 28,
      maxSpeed: 40, // Realistic high-speed MRT-6 cruising (~85 km/h thrill!)
      dwellTimer: 0,
      heroHoldTimer: 0,
      heroBrakedThisFrame: false,
      heroPushVelZ: 0,
      stopRewarded: false,
      lastStationId: '',
    },
    {
      id: 'mrt6-sb-1',
      mesh: builtSb1.train,
      shadowMeshes: builtSb1.shadowMeshes,
      castingShadow: true,
      coreLoopOnly: true,
      trackOffset: 2.6, // East track (Southbound toward Motijheel)
      z: -190,
      dir: 1,
      speed: 32,
      maxSpeed: 41,
      dwellTimer: 0,
      heroHoldTimer: 0,
      heroBrakedThisFrame: false,
      heroPushVelZ: 0,
      stopRewarded: false,
      lastStationId: '',
    },
    {
      id: 'mrt6-nb-2',
      mesh: builtNb2.train,
      shadowMeshes: builtNb2.shadowMeshes,
      castingShadow: true,
      coreLoopOnly: false,
      trackOffset: -2.6, // Second Northbound express near Agargaon
      z: 690,
      dir: -1,
      speed: 35,
      maxSpeed: 40,
      dwellTimer: 0,
      heroHoldTimer: 0,
      heroBrakedThisFrame: false,
      heroPushVelZ: 0,
      stopRewarded: false,
      lastStationId: '',
    },
  ];
  for (const t of trainStates) {
    group.add(t.mesh);
  }

  // Pre-allocated samples & colliders arrays for zero-GC 60 FPS checks
  const trainSamples: TrainPositionSample[] = trainStates.map(() => ({ x: 0, y: 14.35, z: 0, speed: 0 }));
  const trainColliders: TrainCollider[] = trainStates.map((t) => ({
    id: t.id,
    x: 0,
    y: 14.32,
    z: t.z,
    halfW: 1.65,
    height: 4.18,
    halfL: TRAIN_HALF_LEN + 0.35,
    vx: 0,
    vz: 0,
    speed: t.speed,
    dir: t.dir,
    dirX: 0,
    dirZ: t.dir,
  }));
  const liveTrainMapPoints: LiveTrainMapPoint[] = trainStates.map((t) => ({
    id: t.id,
    lat: 23.7909,
    lng: 90.3755,
    dir: t.dir,
    speedKmh: 0,
    label: t.dir > 0 ? 'মেট্রো (মতিঝিলমুখী)' : 'মেট্রো (উত্তরামুখী)',
  }));

  const applyTrainBraking = (
    trainId: string,
    decel: number,
    dt: number,
    holdStopped = true,
    pushVelZ = 0,
  ): { stoppedNow: boolean; speed: number } => {
    for (let i = 0; i < trainStates.length; i++) {
      const tr = trainStates[i];
      if (tr.id !== trainId) continue;
      tr.heroBrakedThisFrame = true;
      tr.speed = Math.max(0, tr.speed - decel * dt);
      if (tr.speed <= 0.35) {
        tr.speed = 0;
        if (holdStopped) {
          // Continuously refresh 3.0s post-release wait timer so train stays at 0 km/h
          // indefinitely as long as Left Click remains held!
          tr.heroHoldTimer = 3.0;
        }
        if (Math.abs(pushVelZ) > 0.1) {
          tr.heroPushVelZ = pushVelZ;
        }
        const stoppedNow = !tr.stopRewarded;
        tr.stopRewarded = true;
        return { stoppedNow, speed: 0 };
      }
      return { stoppedNow: false, speed: tr.speed };
    }
    return { stoppedNow: false, speed: 0 };
  };

  const updateMetroTrains = (dt: number, simTime: number, playerZ = 0): void => {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    metroBeamMat.uniforms.uTime.value = simTime;
    const fullMinStZ = activeStations[0]?.z ?? -1945;
    const fullMaxStZ = activeStations[activeStations.length - 1]?.z ?? 2725;

    for (let i = 0; i < trainStates.length; i++) {
      const tr = trainStates[i];
      // Core trains patrol Mirpur 10 (-960) <-> Shewrapara (0) <-> Agargaon (+680) <-> Bijoy Sarani (+1040)
      // ensuring reliable ~20–25s train frequency in the central playable corridor!
      const minStZ = tr.coreLoopOnly ? Math.max(fullMinStZ, -960) : fullMinStZ;
      const maxStZ = tr.coreLoopOnly ? Math.min(fullMaxStZ, 1040) : fullMaxStZ;

      if (tr.heroBrakedThisFrame) {
        // Actively braced or pushed by player: stay cleanly at 0 km/h when stopped, push along track if W held, or decelerate smoothly
        if (Math.abs(tr.heroPushVelZ) > 0.1) {
          tr.speed = 0;
          tr.z += tr.heroPushVelZ * safeDt;
        } else if (tr.speed > 0.05) {
          tr.z += tr.dir * tr.speed * safeDt;
        } else {
          tr.speed = 0;
        }
      } else if (tr.heroHoldTimer > 0) {
        // Post-release ~3s wait timer after player lets go of Left Click or steps off tracks
        tr.heroHoldTimer = Math.max(0, tr.heroHoldTimer - safeDt);
        tr.speed = 0;
      } else if (tr.dwellTimer > 0) {
        tr.dwellTimer = Math.max(0, tr.dwellTimer - safeDt);
        tr.speed = 0;
      } else {
        // Find nearest upcoming unlocked station in current travel direction
        let distToNextStation = Infinity;
        let nextStation: MetroStation | null = null;
        for (let s = 0; s < activeStations.length; s++) {
          const st = activeStations[s];
          if (st.z < minStZ - 10 || st.z > maxStZ + 10) continue;
          if (st.id === tr.lastStationId) continue;
          const dz = (st.z - tr.z) * tr.dir;
          if (dz >= -8 && dz < distToNextStation) {
            distToNextStation = dz;
            nextStation = st;
          }
        }

        if (nextStation && distToNextStation < 145) {
          const brakeTarget = Math.max(3.0, (distToNextStation / 145) * tr.maxSpeed);
          tr.speed += (brakeTarget - tr.speed) * Math.min(1, safeDt * 4.6);
          if (distToNextStation <= 4.5) {
            tr.z = nextStation.z;
            tr.speed = 0;
            tr.dwellTimer = 3.2;
            tr.lastStationId = nextStation.id;
            if (tr.dir < 0 && nextStation.z <= minStZ + 10) {
              tr.dir = 1;
              tr.trackOffset = 2.6;
            } else if (tr.dir > 0 && nextStation.z >= maxStZ - 10) {
              tr.dir = -1;
              tr.trackOffset = -2.6;
            }
          }
        } else {
          tr.speed = Math.min(tr.maxSpeed, tr.speed + 18.0 * safeDt);
          if (tr.speed > 12) {
            tr.stopRewarded = false;
          }
        }

        tr.z += tr.dir * tr.speed * safeDt;
      }

      tr.heroBrakedThisFrame = false;
      tr.heroPushVelZ = 0;

      // Clamp cleanly within active corridor
      if (tr.z < minStZ - 20) {
        tr.z = minStZ;
        tr.dir = 1;
        tr.trackOffset = 2.6;
        tr.lastStationId = '';
      } else if (tr.z > maxStZ + 20) {
        tr.z = maxStZ;
        tr.dir = -1;
        tr.trackOffset = -2.6;
        tr.lastStationId = '';
      }

      // 60 FPS shadow-distance guard: disable shadow casting on distant trains beyond 220m!
      const shouldCastShadow = Math.abs(tr.z - playerZ) <= 220;
      if (shouldCastShadow !== tr.castingShadow) {
        tr.castingShadow = shouldCastShadow;
        for (let m = 0; m < tr.shadowMeshes.length; m++) {
          tr.shadowMeshes[m].castShadow = shouldCastShadow;
        }
      }

      const cx = getCorridorCenterX(tr.z);
      const yaw = getCorridorTangentYaw(tr.z);
      const tx = cx + tr.trackOffset;
      tr.mesh.position.set(tx, 14.32, tr.z);
      tr.mesh.rotation.y = tr.dir > 0 ? yaw : yaw + Math.PI;

      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const vx = sinY * tr.dir * tr.speed;
      const vz = cosY * tr.dir * tr.speed;

      trainSamples[i].x = tx;
      trainSamples[i].y = 16.5;
      trainSamples[i].z = tr.z;
      trainSamples[i].speed = tr.speed;

      const col = trainColliders[i];
      col.x = tx;
      col.y = 14.32;
      col.z = tr.z;
      col.vx = vx;
      col.vz = vz;
      col.speed = tr.speed;
      col.dir = tr.dir;
      col.dirX = sinY * tr.dir;
      col.dirZ = cosY * tr.dir;

      const gps = worldToLatLng(tx, tr.z);
      const mp = liveTrainMapPoints[i];
      mp.lat = gps.lat;
      mp.lng = gps.lng;
      mp.dir = tr.dir;
      mp.speedKmh = Math.round(tr.speed * 2.15); // Scaled to realistic 75-90 km/h Dhaka Metro readout
      mp.label = tr.dir > 0 ? 'মেট্রো (মতিঝিল)' : 'মেট্রো (উত্তরা)';
    }

    // Gentle cloud drift
    cloudGroup.position.x = Math.sin(simTime * 0.015) * 90;
    cloudGroup.position.z = ((simTime * 2.8) % 900) - 450;

    // Animated Agargaon Lake shimmering water-ripple normal map scroll (zero per-frame GC)
    if (currentPbrEnabled) {
      pbr.waterNormal.offset.x = (pbr.waterNormal.offset.x + safeDt * 0.018) % 1;
      pbr.waterNormal.offset.y = (pbr.waterNormal.offset.y + safeDt * 0.012) % 1;
    }

    // Throttled (~15 Hz) zero-GC night skyline accent sync & aviation warning beacon pulse (skipped completely in Daytime!)
    if ((aviationBeaconMesh && aviationBeaconMesh.visible) || (rooftopCrownMesh && rooftopCrownMesh.visible)) {
      beaconAccumS += safeDt;
      if (beaconAccumS >= BEACON_UPDATE_INTERVAL_S) {
        beaconAccumS = beaconAccumS % BEACON_UPDATE_INTERVAL_S;
        syncNightAccentsWithChunks();
        if (aviationBeaconMesh && aviationBeaconMesh.visible) {
          const nBeacons = beaconPhases.length;
          const modeScale = currentMetroVolumetricMode === 'sunset' ? 0.72 : 1.0;
          for (let bIdx = 0; bIdx < nBeacons; bIdx++) {
            if (beaconVisState[bIdx] === 0) continue;
            const pulse = computeAviationBeaconPulse(simTime, beaconPhases[bIdx]) * modeScale;
            beaconColorTmp.setRGB(
              beaconBaseColor.r * (0.24 + pulse * 1.48),
              beaconBaseColor.g * (0.16 + pulse * 0.92),
              beaconBaseColor.b * (0.16 + pulse * 0.92),
            );
            aviationBeaconMesh.setColorAt(bIdx, beaconColorTmp);
          }
          if (aviationBeaconMesh.instanceColor) {
            aviationBeaconMesh.instanceColor.needsUpdate = true;
          }
        }
      }
    }
  };

  // --- 10. Authentic Dhaka Buildings (Chunked Batched InstancedMesh — Single Source of Truth with Colliders!) ---
  const facadeMaterials: THREE.MeshStandardMaterial[] = [];
  const facadePbrRefs: Array<{
    normalMap: THREE.Texture;
    roughnessMap: THREE.Texture;
    metalnessMap: THREE.Texture;
    aoMap: THREE.Texture;
    isGlass: boolean;
  }> = [];
  for (let i = 0; i < FACADE_ARCHETYPE_SPECS.length; i++) {
    const spec = FACADE_ARCHETYPE_SPECS[i];
    const texSet = createFacadeTextureSet(i, initialFacadeAniso);
    trackFacadeTex(texSet.map);
    trackFacadeTex(texSet.emissiveMap);
    trackFacadeTex(texSet.normalMap);
    trackFacadeTex(texSet.bumpMap);
    trackFacadeTex(texSet.roughnessMap);
    trackFacadeTex(texSet.metalnessMap);
    trackFacadeTex(texSet.aoMap);
    const isGlass = spec.isGlassCurtainWall;
    facadePbrRefs.push({
      normalMap: texSet.normalMap,
      roughnessMap: texSet.roughnessMap,
      metalnessMap: texSet.metalnessMap,
      aoMap: texSet.aoMap,
      isGlass,
    });
    facadeMaterials.push(
      trackMat(
        new THREE.MeshStandardMaterial({
          map: texSet.map,
          emissive: new THREE.Color(0xffffff),
          emissiveMap: texSet.emissiveMap,
          emissiveIntensity: 0.0,
          normalMap: texSet.normalMap,
          normalScale: new THREE.Vector2(isGlass ? 0.35 : 0.55, isGlass ? 0.35 : 0.55),
          roughnessMap: texSet.roughnessMap,
          roughness: 1.0,
          metalnessMap: texSet.metalnessMap,
          metalness: 1.0,
          aoMap: texSet.aoMap,
          aoMapIntensity: currentAoIntensity,
          vertexColors: true,
          envMapIntensity: isGlass ? 1.15 : 0.72,
        }),
      ),
    );
  }

  const roofAlbedo = pbr.cloneRepeat(pbr.rooftopAlbedo, 2, 2);
  const roofNormal = pbr.cloneRepeat(pbr.rooftopNormal, 2, 2);
  const roofRoughness = pbr.cloneRepeat(pbr.rooftopRoughness, 2, 2);
  const roofMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8d3ca,
        map: roofAlbedo,
        normalMap: roofNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.90,
        metalness: 0.03,
        envMapIntensity: 0.35,
      }),
    ),
    roofNormal,
    roofRoughness,
    0.90,
  );
  const curbMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc8c2b8,
        map: pbr.concreteAlbedo,
        normalMap: pbr.concreteNormal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.86,
        metalness: 0.03,
        envMapIntensity: 0.35,
      }),
    ),
    pbr.concreteNormal,
    pbr.concreteRoughness,
    0.86,
  );
  const ledgeMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd2ccc2,
        map: pbr.concreteAlbedo,
        normalMap: pbr.concreteNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.85,
        metalness: 0.04,
        envMapIntensity: 0.35,
      }),
    ),
    pbr.concreteNormal,
    pbr.concreteRoughness,
    0.85,
  );
  const shopMaterials: THREE.MeshBasicMaterial[] = [];
  for (let s = 0; s < 6; s++) {
    const stex = trackTex(createShopfrontTexture(s, initialAniso));
    shopMaterials.push(trackMat(new THREE.MeshBasicMaterial({ map: stex })));
  }

  // Reusable BoxGeometries with pre-scaled side-wall V UVs, uv1 for aoMap, and subtle
  // ground-contact AO vertex shading along the bottom ~5-8m of every Dhaka skyscraper
  const createTiledBoxGeo = (vRepeat: number): THREE.BoxGeometry => {
    const geo = new THREE.BoxGeometry(1, 1, 1, 1, 16, 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const normal = geo.attributes.normal as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const count = pos.count;
    const colors = new Float32Array(count * 3);
    const aoBand = 0.095; // Bottom ~9.5% of building height (~5-8m on typical Dhaka towers)
    for (let i = 0; i < count; i++) {
      const ny = normal.getY(i);
      const isSideWall = Math.abs(ny) < 0.5;
      if (isSideWall) {
        uv.setY(i, uv.getY(i) * vRepeat);
      }
      const yNorm = pos.getY(i) + 0.5; // 0 at street contact, 1 at rooftop
      let shade = 1.0;
      if (isSideWall && yNorm < aoBand) {
        const t = Math.max(0, yNorm / aoBand);
        const smooth = t * t * (3 - 2 * t);
        shade = 0.58 + 0.42 * smooth;
      }
      colors[i * 3] = shade;
      colors[i * 3 + 1] = shade;
      colors[i * 3 + 2] = Math.min(1.0, shade + (1 - shade) * 0.06);
    }
    uv.needsUpdate = true;
    geo.setAttribute('uv1', uv);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return trackGeo(geo);
  };

  const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const tierGeos = [
    createTiledBoxGeo(1.5), // < 85m (14-24 stories)
    createTiledBoxGeo(3.0), // 85m - 135m (24-38 stories)
    createTiledBoxGeo(4.5), // 135m - 190m (38-54 stories)
    createTiledBoxGeo(6.0), // 190m - 260m (54-72 stories)
  ];
  const shopSignGeo = trackGeo(new THREE.PlaneGeometry(1, 3.8));

  const regularBuildings = buildings.filter(
    (b) => b.style !== 'metroStation' && b.style !== 'metroPier',
  ).filter((b) => !b.landmark || b.id === 'shewrapara-spawn-plaza');

  // Per-chunk architectural instance collectors
  interface ChunkPropAccumulator {
    buildingBuckets: BuildingBox[][][];
    curbs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }>;
    ledges: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }>;
    blackTanks: Array<{ x: number; y: number; z: number; s: number }>;
    blueTanks: Array<{ x: number; y: number; z: number; s: number }>;
    stairHouses: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }>;
    acUnits: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }>;
    antennas: Array<{ x: number; y: number; z: number; h: number }>;
    trees: Array<{ x: number; z: number; groundY: number; scale: number; rot: number; canopyScaleY: number; canopyScaleXZ: number; canopyY: number }>;
    lamps: Array<{ x: number; z: number; side: number }>;
    stalls: Array<{ x: number; z: number; cartRot: number; umbRot: number; colorHex: number }>;
  }

  const chunkProps = new Map<string, ChunkPropAccumulator>();
  const getChunkPropAcc = (key: string): ChunkPropAccumulator => {
    let acc = chunkProps.get(key);
    if (!acc) {
      acc = {
        buildingBuckets: Array.from({ length: 6 }, () =>
          Array.from({ length: 4 }, () => []),
        ),
        curbs: [],
        ledges: [],
        blackTanks: [],
        blueTanks: [],
        stairHouses: [],
        acUnits: [],
        antennas: [],
        trees: [],
        lamps: [],
        stalls: [],
      };
      chunkProps.set(key, acc);
    }
    return acc;
  };

  const crownBars: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    colorHex: string;
    chunkGroup: THREE.Group;
  }> = [];
  const beaconTips: Array<{ x: number; y: number; z: number; phase: number; chunkGroup: THREE.Group }> = [];

  for (let i = 0; i < regularBuildings.length; i++) {
    const b = regularBuildings[i];
    // Drawn by the landmark model. Kept in the list so later buildings keep their index.
    if (b.landmark) continue;
    const ch = getOrCreateChunk(b.x, b.z);
    const acc = getChunkPropAcc(ch.key);
    const matIdx = selectFacadeSlotForBuilding(b, i);
    const tierIdx = b.height < 85 ? 0 : b.height < 135 ? 1 : b.height < 190 ? 2 : 3;
    acc.buildingBuckets[matIdx][tierIdx].push(b);

    const curbThick = 0.62;
    const curbH = b.style === 'glassTower' ? 1.15 : 0.92;
    const curbY = b.height + curbH * 0.5;
    const halfW = b.width * 0.5 - curbThick * 0.5;
    const halfD = b.depth * 0.5 - curbThick * 0.5;
    acc.curbs.push(
      { x: b.x, y: curbY, z: b.z - halfD, sx: b.width, sy: curbH, sz: curbThick },
      { x: b.x, y: curbY, z: b.z + halfD, sx: b.width, sy: curbH, sz: curbThick },
      { x: b.x - halfW, y: curbY, z: b.z, sx: curbThick, sy: curbH, sz: Math.max(1, b.depth - curbThick * 2) },
      { x: b.x + halfW, y: curbY, z: b.z, sx: curbThick, sy: curbH, sz: Math.max(1, b.depth - curbThick * 2) },
    );

    if (shouldHaveRooftopCrown(b, i)) {
      const crownColor = ROOFTOP_CROWN_PALETTE[(i * 7 + matIdx * 3) % ROOFTOP_CROWN_PALETTE.length];
      const bandH = 1.18;
      const bandT = 0.85;
      const crownBandY = b.height + curbH + bandH * 0.45;
      const cHalfW = b.width * 0.5 + 0.14;
      const cHalfD = b.depth * 0.5 + 0.14;
      crownBars.push(
        { x: b.x, y: crownBandY, z: b.z - cHalfD, sx: b.width + 0.72, sy: bandH, sz: bandT, colorHex: crownColor, chunkGroup: ch.group },
        { x: b.x, y: crownBandY, z: b.z + cHalfD, sx: b.width + 0.72, sy: bandH, sz: bandT, colorHex: crownColor, chunkGroup: ch.group },
        { x: b.x - cHalfW, y: crownBandY, z: b.z, sx: bandT, sy: bandH, sz: b.depth + 0.72, colorHex: crownColor, chunkGroup: ch.group },
        { x: b.x + cHalfW, y: crownBandY, z: b.z, sx: bandT, sy: bandH, sz: b.depth + 0.72, colorHex: crownColor, chunkGroup: ch.group },
      );
      if (b.height >= 150) {
        beaconTips.push({
          x: b.x + (i % 4 === 0 ? 1 : -1) * (b.width * 0.44),
          y: b.height + curbH + bandH + 1.1,
          z: b.z + (i % 3 === 0 ? 1 : -1) * (b.depth * 0.44),
          phase: (i * 1.37) % (Math.PI * 2),
          chunkGroup: ch.group,
        });
      }
    }

    if (b.height >= 70) {
      acc.ledges.push({
        x: b.x,
        y: b.height - 0.5,
        z: b.z,
        sx: b.width + 0.72,
        sy: 0.72,
        sz: b.depth + 0.72,
      });
    }
    if (b.height >= 125) {
      const midY = Math.round(b.height * (0.48 + (i % 3) * 0.06));
      acc.ledges.push({
        x: b.x,
        y: midY,
        z: b.z,
        sx: b.width + 0.64,
        sy: 0.85,
        sz: b.depth + 0.64,
      });
    }

    if (b.hasWaterTank) {
      const tx = b.x + (i % 2 === 0 ? 1 : -1) * (b.width * 0.26);
      const tz = b.z + (i % 3 === 0 ? 1 : -1) * (b.depth * 0.24);
      if (i % 3 === 0) {
        acc.blueTanks.push({ x: tx, y: b.height + 1.1, z: tz, s: 1.0 + (i % 2) * 0.25 });
      } else {
        acc.blackTanks.push({ x: tx, y: b.height + 1.1, z: tz, s: 1.0 + (i % 3) * 0.18 });
      }
    }

    if (b.hasRoofHouse) {
      acc.stairHouses.push({
        x: b.x - (i % 2 === 0 ? 1 : -1) * (b.width * 0.2),
        y: b.height + 1.65,
        z: b.z,
        w: Math.min(7.5, b.width * 0.34),
        h: 3.3,
        d: Math.min(7.0, b.depth * 0.32),
      });
    }

    if (b.id !== 'shewrapara-spawn-plaza' && (b.style !== 'residential' || i % 3 === 0)) {
      const ax = b.x + (i % 2 === 0 ? -1 : 1) * (b.width * 0.22);
      const az = b.z + (i % 2 === 0 ? 1 : -1) * (b.depth * 0.22);
      acc.acUnits.push({
        x: ax,
        y: b.height + 0.65,
        z: az,
        sx: 2.2 + (i % 3) * 0.55,
        sy: 1.3,
        sz: 1.7 + (i % 2) * 0.45,
      });
    }

    if (b.id !== 'shewrapara-spawn-plaza' && b.height >= 145 && i % 3 === 0) {
      const antH = 7 + (i % 4) * 3.5;
      const antX = b.x + (i % 2 === 0 ? 1 : -1) * (b.width * 0.18);
      const antZ = b.z - (i % 2 === 0 ? 1 : -1) * (b.depth * 0.18);
      acc.antennas.push({
        x: antX,
        y: b.height,
        z: antZ,
        h: antH,
      });
      beaconTips.push({
        x: antX,
        y: b.height + antH + 0.65,
        z: antZ,
        phase: ((i * 2.13) + antH * 0.4) % (Math.PI * 2),
        chunkGroup: ch.group,
      });
      expandChunkBounds(ch, b.x - 1, b.height, b.z - 1, b.x + 1, b.height + antH + 1, b.z + 1);
    }

    if (b.hasShopfront) {
      const corridorX = getCorridorCenterX(b.z);
      const faceEast = b.x < corridorX;
      const sign = new THREE.Mesh(shopSignGeo, shopMaterials[b.shopIndex % shopMaterials.length]);
      sign.scale.set(Math.min(20, b.depth * 0.86), 1, 1);
      sign.position.set(
        b.x + (faceEast ? b.width * 0.5 + 0.15 : -b.width * 0.5 - 0.15),
        2.9,
        b.z,
      );
      sign.rotation.y = faceEast ? Math.PI / 2 : -Math.PI / 2;
      ch.group.add(sign);
    }
  }

  // --- 11. Collect Lush Dhaka Street & Park Trees, Streetlamps & Sidewalk Stalls per Chunk ---
  const rand = seeded(903755);
  const treeCount = 340;
  let tIdx = 0;
  for (let z = -2300; z <= 2850 && tIdx < treeCount - 60; z += 44) {
    const nearStation = detailedStations.some((st) => Math.abs(z - st.z) < 65);
    if (nearStation) continue;
    const cx = getCorridorCenterX(z);
    for (const side of [-1, 1]) {
      const tx = cx + side * (21.0 + rand() * 1.4);
      const tz = z + (rand() - 0.5) * 8;
      const scale = 0.85 + rand() * 0.55;
      const rot = rand() * Math.PI;
      const ch = getOrCreateChunk(tx, tz);
      expandChunkBounds(ch, tx - 5, 0, tz - 5, tx + 5, 10 * scale, tz + 5);
      getChunkPropAcc(ch.key).trees.push({
        x: tx,
        z: tz,
        groundY: 0.352,
        scale,
        rot,
        canopyScaleXZ: scale * 1.18,
        canopyScaleY: scale * 0.92,
        canopyY: 5.4 * scale,
      });
      tIdx++;
    }
  }
  for (let i = 0; i < 48 && tIdx < treeCount; i++) {
    const ang = (i / 48) * Math.PI * 2;
    const tx = AGARGAON_LAKE.centerX + Math.cos(ang) * (AGARGAON_LAKE.radiusX + 26 + rand() * 22);
    const tz = AGARGAON_LAKE.centerZ + Math.sin(ang) * (AGARGAON_LAKE.radiusZ + 26 + rand() * 22);
    const scale = 1.0 + rand() * 0.65;
    const rot = rand() * Math.PI;
    const ch = getOrCreateChunk(tx, tz);
    expandChunkBounds(ch, tx - 6, 0, tz - 6, tx + 6, 11 * scale, tz + 6);
    getChunkPropAcc(ch.key).trees.push({
      x: tx,
      z: tz,
      groundY: 0.055,
      scale,
      rot,
      canopyScaleXZ: scale * 1.25,
      canopyScaleY: scale * 0.95,
      canopyY: 5.6 * scale,
    });
    tIdx++;
  }

  const lampCount = 190;
  let lIdx = 0;
  for (let z = -2300; z <= 2850 && lIdx < lampCount - 2; z += 56) {
    const cx = getCorridorCenterX(z);
    for (const side of [-1, 1]) {
      const lx = cx + side * 18.6;
      const ch = getOrCreateChunk(lx, z);
      getChunkPropAcc(ch.key).lamps.push({ x: lx, z, side });
      lIdx++;
    }
  }

  const stallCount = 80;
  const umbrellaColors = [0x9333ea, 0x2563eb, 0x16a34a, 0xdc2626, 0xea580c, 0x0ea5e9];
  let uIdx = 0;
  for (let z = -1900; z <= 2200 && uIdx < stallCount; z += 92) {
    const nearStation = detailedStations.some((st) => Math.abs(z - st.z) < 62);
    if (nearStation) continue;
    const cx = getCorridorCenterX(z);
    const side = uIdx % 2 === 0 ? -1 : 1;
    const sx = cx + side * 20.6;
    const sz = z + (rand() - 0.5) * 14;
    const ch = getOrCreateChunk(sx, sz);
    getChunkPropAcc(ch.key).stalls.push({
      x: sx,
      z: sz,
      cartRot: rand() * 0.4,
      umbRot: rand() * Math.PI,
      colorHex: umbrellaColors[uIdx % umbrellaColors.length],
    });
    uIdx++;
  }

  // Shared geometries & materials for chunked rooftop props, trees, lamps, stalls
  const tankGeo = trackGeo(new THREE.CylinderGeometry(1.05, 1.1, 2.2, 10));
  const blackTankMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.62, metalness: 0.08 }));
  const blueTankMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x235e96, roughness: 0.58, metalness: 0.08 }));
  const stairHouseMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd6cfc5,
        map: pbr.concreteAlbedo,
        normalMap: pbr.concreteNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.88,
        metalness: 0.03,
        envMapIntensity: 0.35,
      }),
    ),
    pbr.concreteNormal,
    pbr.concreteRoughness,
    0.88,
  );
  const acUnitMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7b828a, roughness: 0.65, metalness: 0.32, envMapIntensity: 0.7 }));
  const antennaMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x565d68, roughness: 0.45, metalness: 0.72, envMapIntensity: 1.0 }));
  const antennaGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.22, 1, 6));
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 4.2, 6));
  const canopyGeo = trackGeo(new THREE.DodecahedronGeometry(3.4, 1));
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x573e2e, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.15 }));
  const canopyNormal = pbr.cloneRepeat(pbr.grassNormal, 3, 3);
  const canopyMat = bindNormal(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x226832,
        normalMap: canopyNormal,
        normalScale: new THREE.Vector2(0.72, 0.72),
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.16,
      }),
    ),
    canopyNormal,
    undefined,
    0.86,
  );
  applyFoliageSubsurfaceScattering(canopyMat);
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.2, 9.5, 6));
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.55, 8, 6));
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x464e59, roughness: 0.5, metalness: 0.6, envMapIntensity: 0.9 }));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff0c4 }));
  const umbrellaGeo = trackGeo(new THREE.ConeGeometry(1.75, 0.85, 8));
  const stallCartGeo = trackGeo(new THREE.BoxGeometry(1.4, 1.05, 2.0));
  const umbrellaMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }));
  const stallCartMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4b3c, roughness: 0.88 }));

  // Shared 6-face material arrays per facade palette
  const facadeMatArrays = facadeMaterials.map((wallMat) => [
    wallMat,
    wallMat,
    roofMat,
    roofMat,
    wallMat,
    wallMat,
  ]);

  // Build chunk-local InstancedMeshes for every populated 280m sector
  const toneRand = seeded(48271);
  chunkProps.forEach((acc, key) => {
    const ch = chunkMap.get(key);
    if (!ch) return;

    // 1. Buildings per (material, heightTier)
    for (let mIdx = 0; mIdx < 6; mIdx++) {
      const matArray = facadeMatArrays[mIdx];
      for (let tIdxB = 0; tIdxB < 4; tIdxB++) {
        const list = acc.buildingBuckets[mIdx][tIdxB];
        if (list.length === 0) continue;

        const im = new THREE.InstancedMesh(tierGeos[tIdxB], matArray, list.length);
        im.castShadow = true;
        im.receiveShadow = true;

        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          dummy.position.set(b.x, b.height * 0.5, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.width, b.height, b.depth);
          dummy.updateMatrix();
          im.setMatrixAt(i, dummy.matrix);

          const lum = 0.91 + toneRand() * 0.13;
          const warmth = (toneRand() - 0.5) * 0.04;
          colorTmp.setRGB(
            Math.min(1.06, lum + warmth),
            lum,
            Math.min(1.06, lum - warmth * 0.8),
          );
          im.setColorAt(i, colorTmp);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        ch.shadowCasters.push(im);
        ch.group.add(im);
      }
    }

    // 2. Rooftop Hollow Perimeter Parapet Walls
    if (acc.curbs.length > 0) {
      const curbIm = new THREE.InstancedMesh(unitBoxGeo, curbMat, acc.curbs.length);
      curbIm.castShadow = true;
      curbIm.receiveShadow = true;
      for (let i = 0; i < acc.curbs.length; i++) {
        const c = acc.curbs[i];
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        curbIm.setMatrixAt(i, dummy.matrix);
      }
      curbIm.instanceMatrix.needsUpdate = true;
      curbIm.computeBoundingSphere();
      ch.shadowCasters.push(curbIm);
      ch.group.add(curbIm);
    }

    // 3. Architectural Cornice Ledges
    if (acc.ledges.length > 0) {
      const ledgeIm = new THREE.InstancedMesh(unitBoxGeo, ledgeMat, acc.ledges.length);
      for (let i = 0; i < acc.ledges.length; i++) {
        const l = acc.ledges[i];
        dummy.position.set(l.x, l.y, l.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(l.sx, l.sy, l.sz);
        dummy.updateMatrix();
        ledgeIm.setMatrixAt(i, dummy.matrix);
      }
      ledgeIm.instanceMatrix.needsUpdate = true;
      ledgeIm.computeBoundingSphere();
      ch.group.add(ledgeIm);
    }

    // 4. Rooftop Water Tanks, Stairhouses, AC Units & Antennas
    if (acc.blackTanks.length > 0) {
      const im = new THREE.InstancedMesh(tankGeo, blackTankMat, acc.blackTanks.length);
      im.castShadow = true;
      im.receiveShadow = true;
      for (let idx = 0; idx < acc.blackTanks.length; idx++) {
        const t = acc.blackTanks[idx];
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(t.s, t.s, t.s);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      ch.group.add(im);
    }
    if (acc.blueTanks.length > 0) {
      const im = new THREE.InstancedMesh(tankGeo, blueTankMat, acc.blueTanks.length);
      im.castShadow = true;
      im.receiveShadow = true;
      for (let idx = 0; idx < acc.blueTanks.length; idx++) {
        const t = acc.blueTanks[idx];
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(t.s, t.s, t.s);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      ch.group.add(im);
    }
    if (acc.stairHouses.length > 0) {
      const im = new THREE.InstancedMesh(unitBoxGeo, stairHouseMat, acc.stairHouses.length);
      im.castShadow = true;
      im.receiveShadow = true;
      for (let idx = 0; idx < acc.stairHouses.length; idx++) {
        const s = acc.stairHouses[idx];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s.w, s.h, s.d);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      ch.group.add(im);
    }
    if (acc.acUnits.length > 0) {
      const im = new THREE.InstancedMesh(unitBoxGeo, acUnitMat, acc.acUnits.length);
      im.castShadow = true;
      im.receiveShadow = true;
      for (let idx = 0; idx < acc.acUnits.length; idx++) {
        const a = acc.acUnits[idx];
        dummy.position.set(a.x, a.y, a.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(a.sx, a.sy, a.sz);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      ch.group.add(im);
    }
    if (acc.antennas.length > 0) {
      const im = new THREE.InstancedMesh(antennaGeo, antennaMat, acc.antennas.length);
      for (let idx = 0; idx < acc.antennas.length; idx++) {
        const a = acc.antennas[idx];
        dummy.position.set(a.x, a.y + a.h * 0.5, a.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, a.h, 1);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      ch.group.add(im);
    }

    // 5. Trees + Soft Feathered Under-Tree Contact AO Discs
    if (acc.trees.length > 0) {
      const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, acc.trees.length);
      const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, acc.trees.length);
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      canopyMesh.castShadow = true;
      canopyMesh.receiveShadow = true;
      const treeAoMesh = new THREE.InstancedMesh(aoDiscGeo, contactAoMat, acc.trees.length);
      for (let idx = 0; idx < acc.trees.length; idx++) {
        const tr = acc.trees[idx];
        dummy.position.set(tr.x, 2.1 * tr.scale, tr.z);
        dummy.rotation.set(0, tr.rot, 0);
        dummy.scale.set(tr.scale, tr.scale, tr.scale);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tr.x, tr.canopyY, tr.z);
        dummy.scale.set(tr.canopyScaleXZ, tr.canopyScaleY, tr.canopyScaleXZ);
        dummy.updateMatrix();
        canopyMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tr.x, tr.groundY, tr.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(tr.scale * 7.6, 1, tr.scale * 7.6);
        dummy.updateMatrix();
        treeAoMesh.setMatrixAt(idx, dummy.matrix);
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      canopyMesh.instanceMatrix.needsUpdate = true;
      treeAoMesh.instanceMatrix.needsUpdate = true;
      trunkMesh.computeBoundingSphere();
      canopyMesh.computeBoundingSphere();
      treeAoMesh.computeBoundingSphere();
      ch.shadowCasters.push(trunkMesh, canopyMesh);
      contactAoMeshes.push(treeAoMesh);
      ch.group.add(trunkMesh, canopyMesh, treeAoMesh);
    }

    // 6. Streetlamps
    if (acc.lamps.length > 0) {
      const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, acc.lamps.length);
      const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, acc.lamps.length);
      for (let idx = 0; idx < acc.lamps.length; idx++) {
        const lp = acc.lamps[idx];
        dummy.position.set(lp.x, 4.75, lp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(lp.x - lp.side * 1.2, 9.4, lp.z);
        dummy.updateMatrix();
        bulbMesh.setMatrixAt(idx, dummy.matrix);
      }
      poleMesh.instanceMatrix.needsUpdate = true;
      bulbMesh.instanceMatrix.needsUpdate = true;
      poleMesh.computeBoundingSphere();
      bulbMesh.computeBoundingSphere();
      ch.group.add(poleMesh, bulbMesh);
    }

    // 7. Sidewalk Street Stalls & Umbrellas
    if (acc.stalls.length > 0) {
      const umbrellaMesh = new THREE.InstancedMesh(umbrellaGeo, umbrellaMat, acc.stalls.length);
      const stallCartMesh = new THREE.InstancedMesh(stallCartGeo, stallCartMat, acc.stalls.length);
      for (let idx = 0; idx < acc.stalls.length; idx++) {
        const st = acc.stalls[idx];
        dummy.position.set(st.x, 0.72, st.z);
        dummy.rotation.set(0, st.cartRot, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stallCartMesh.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(st.x, 2.65, st.z);
        dummy.rotation.set(0, st.umbRot, 0);
        dummy.updateMatrix();
        umbrellaMesh.setMatrixAt(idx, dummy.matrix);
        colorTmp.setHex(st.colorHex);
        umbrellaMesh.setColorAt(idx, colorTmp);
      }
      umbrellaMesh.instanceMatrix.needsUpdate = true;
      if (umbrellaMesh.instanceColor) umbrellaMesh.instanceColor.needsUpdate = true;
      stallCartMesh.instanceMatrix.needsUpdate = true;
      umbrellaMesh.computeBoundingSphere();
      stallCartMesh.computeBoundingSphere();
      ch.group.add(umbrellaMesh, stallCartMesh);
    }
  });

  // Crisp Bengali/English Dhaka Billboards along Begum Rokeya Sarani (chunked)
  const billboardGeo = trackGeo(new THREE.PlaneGeometry(18, 6.8));
  const billboardMats: THREE.MeshBasicMaterial[] = [];
  for (let bi = 0; bi < 5; bi++) {
    const bTex = trackTex(createDhakaBillboardTexture(bi, maxAnisotropy));
    billboardMats.push(trackMat(new THREE.MeshBasicMaterial({ map: bTex, side: THREE.DoubleSide })));
  }
  const avenueBuildings = regularBuildings.filter((b) => b.hasShopfront && b.id !== 'shewrapara-spawn-plaza');
  for (let i = 0; i < avenueBuildings.length && i < 36; i += 2) {
    const b = avenueBuildings[i];
    const corridorX = getCorridorCenterX(b.z);
    const faceEast = b.x < corridorX;
    const ch = getOrCreateChunk(b.x, b.z);
    const bb = new THREE.Mesh(billboardGeo, billboardMats[(i / 2) % billboardMats.length]);
    bb.position.set(
      b.x + (faceEast ? b.width * 0.5 + 0.35 : -b.width * 0.5 - 0.35),
      Math.min(b.height - 6, 22 + (i % 3) * 8),
      b.z,
    );
    bb.rotation.y = faceEast ? Math.PI / 2 : -Math.PI / 2;
    ch.group.add(bb);
  }

  // Finalize SpatialChunk list with 15%-expanded frustum culling AABBs & frozen static matrices
  const spatialChunks: SpatialChunk[] = [];
  chunkMap.forEach((rec) => {
    if (rec.bounds.isEmpty()) {
      rec.bounds.set(
        new THREE.Vector3(rec.centerX - 140, 0, rec.centerZ - 140),
        new THREE.Vector3(rec.centerX + 140, 20, rec.centerZ + 140),
      );
    }
    const cullBounds = expandBoundingBox(rec.bounds);
    freezeStatic(rec.group);
    group.add(rec.group);
    spatialChunks.push({
      key: rec.key,
      gx: rec.gx,
      gz: rec.gz,
      centerX: rec.centerX,
      centerZ: rec.centerZ,
      bounds: rec.bounds,
      cullBounds,
      group: rec.group,
      buildings: rec.buildings,
      shadowCasters: rec.shadowCasters,
    });
  });

  // --- 11B. Night-Only Batched Rooftop Crowns (1 InstancedMesh) & Blinking Aviation Beacons (1 InstancedMesh) ---
  const crownMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      fog: true,
      toneMapped: false,
    }),
  );
  const zeroScaleMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const tmpRestoreMat = new THREE.Matrix4();
  const crownMatrices = new Float32Array(crownBars.length * 16);
  const crownVisState = new Uint8Array(crownBars.length);
  let rooftopCrownMesh: THREE.InstancedMesh | null = null;
  if (crownBars.length > 0) {
    rooftopCrownMesh = new THREE.InstancedMesh(unitBoxGeo, crownMat, crownBars.length);
    rooftopCrownMesh.name = 'dhaka-night-rooftop-crowns';
    rooftopCrownMesh.castShadow = false;
    rooftopCrownMesh.receiveShadow = false;
    rooftopCrownMesh.frustumCulled = false;
    rooftopCrownMesh.visible = false;
    for (let i = 0; i < crownBars.length; i++) {
      const cb = crownBars[i];
      dummy.position.set(cb.x, cb.y, cb.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(cb.sx, cb.sy, cb.sz);
      dummy.updateMatrix();
      dummy.matrix.toArray(crownMatrices, i * 16);
      crownVisState[i] = 1;
      rooftopCrownMesh.setMatrixAt(i, dummy.matrix);
      colorTmp.set(cb.colorHex);
      colorTmp.multiplyScalar(1.38);
      rooftopCrownMesh.setColorAt(i, colorTmp);
    }
    rooftopCrownMesh.instanceMatrix.needsUpdate = true;
    if (rooftopCrownMesh.instanceColor) rooftopCrownMesh.instanceColor.needsUpdate = true;
    rooftopCrownMesh.computeBoundingSphere();
    group.add(rooftopCrownMesh);
  }

  const beaconGeo = trackGeo(new THREE.SphereGeometry(1.15, 8, 6));
  const beaconMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      fog: true,
      toneMapped: false,
    }),
  );
  const beaconBaseColor = new THREE.Color(AVIATION_BEACON_HEX);
  const beaconColorTmp = new THREE.Color();
  const beaconPhases: number[] = [];
  const beaconMatrices = new Float32Array(beaconTips.length * 16);
  const beaconVisState = new Uint8Array(beaconTips.length);
  let beaconAccumS = 0;
  let aviationBeaconMesh: THREE.InstancedMesh | null = null;
  if (beaconTips.length > 0) {
    aviationBeaconMesh = new THREE.InstancedMesh(beaconGeo, beaconMat, beaconTips.length);
    aviationBeaconMesh.name = 'dhaka-night-aviation-beacons';
    aviationBeaconMesh.castShadow = false;
    aviationBeaconMesh.receiveShadow = false;
    aviationBeaconMesh.frustumCulled = false;
    aviationBeaconMesh.visible = false;
    for (let i = 0; i < beaconTips.length; i++) {
      const bt = beaconTips[i];
      dummy.position.set(bt.x, bt.y, bt.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      dummy.matrix.toArray(beaconMatrices, i * 16);
      beaconVisState[i] = 1;
      aviationBeaconMesh.setMatrixAt(i, dummy.matrix);
      beaconPhases.push(bt.phase);
      const pulse = computeAviationBeaconPulse(0, bt.phase);
      beaconColorTmp.setRGB(
        beaconBaseColor.r * (0.24 + pulse * 1.48),
        beaconBaseColor.g * (0.16 + pulse * 0.92),
        beaconBaseColor.b * (0.16 + pulse * 0.92),
      );
      aviationBeaconMesh.setColorAt(i, beaconColorTmp);
    }
    aviationBeaconMesh.instanceMatrix.needsUpdate = true;
    if (aviationBeaconMesh.instanceColor) aviationBeaconMesh.instanceColor.needsUpdate = true;
    aviationBeaconMesh.computeBoundingSphere();
    group.add(aviationBeaconMesh);
  }

  // Zero-GC sync keeping batched rooftop crowns & aviation beacons strictly bound to their parent chunk's visibility
  const syncNightAccentsWithChunks = (): void => {
    if (rooftopCrownMesh && rooftopCrownMesh.visible) {
      let crownDirty = false;
      for (let i = 0; i < crownBars.length; i++) {
        const vis = crownBars[i].chunkGroup.visible ? 1 : 0;
        if (vis !== crownVisState[i]) {
          crownVisState[i] = vis;
          if (vis === 1) {
            tmpRestoreMat.fromArray(crownMatrices, i * 16);
            rooftopCrownMesh.setMatrixAt(i, tmpRestoreMat);
          } else {
            rooftopCrownMesh.setMatrixAt(i, zeroScaleMat);
          }
          crownDirty = true;
        }
      }
      if (crownDirty) {
        rooftopCrownMesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (aviationBeaconMesh && aviationBeaconMesh.visible) {
      let beaconDirty = false;
      for (let i = 0; i < beaconTips.length; i++) {
        const vis = beaconTips[i].chunkGroup.visible ? 1 : 0;
        if (vis !== beaconVisState[i]) {
          beaconVisState[i] = vis;
          if (vis === 1) {
            tmpRestoreMat.fromArray(beaconMatrices, i * 16);
            aviationBeaconMesh.setMatrixAt(i, tmpRestoreMat);
          } else {
            aviationBeaconMesh.setMatrixAt(i, zeroScaleMat);
          }
          beaconDirty = true;
        }
      }
      if (beaconDirty) {
        aviationBeaconMesh.instanceMatrix.needsUpdate = true;
      }
    }
  };

  // --- 12. Atmospheric Distant Horizon Silhouettes STRICTLY OUTSIDE Active Playable Boundary ---
  const shadowGroup = new THREE.Group();
  const shadowMax = 420;
  const shadowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(getDistantSilhouetteColorHex('day')),
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.14,
      transparent: false,
    }),
  );
  const shadowMesh = new THREE.InstancedMesh(unitBoxGeo, shadowMat, shadowMax);
  shadowMesh.castShadow = false;
  shadowMesh.receiveShadow = false;
  let shIdx = 0;
  for (let i = 0; i < shadowMax; i++) {
    const angle = (i / shadowMax) * Math.PI * 2 + (rand() - 0.5) * 0.04;
    const rad = DHAKA_LEVEL0_RADIUS_M + 260 + rand() * 2200;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const w = 34 + rand() * 44;
    const d = 34 + rand() * 44;
    const h = 110 + rand() * 145;
    dummy.position.set(x, h * 0.5, z);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    shadowMesh.setMatrixAt(shIdx, dummy.matrix);
    const shade = 0.80 + rand() * 0.34;
    colorTmp.setRGB(shade * 0.96, shade, Math.min(1.16, shade * 1.06));
    shadowMesh.setColorAt(shIdx, colorTmp);
    shIdx++;
  }
  shadowMesh.instanceMatrix.needsUpdate = true;
  if (shadowMesh.instanceColor) shadowMesh.instanceColor.needsUpdate = true;
  shadowMesh.computeBoundingSphere();
  shadowGroup.add(shadowMesh);
  group.add(shadowGroup);

  // --- 13. Legacy Cloud Group (kept hidden now that the Procedural HDRI Sky Dome renders volumetric-style drifting clouds) ---
  const cloudGroup = new THREE.Group();
  cloudGroup.visible = false;
  const cloudPuffGeo = trackGeo(new THREE.DodecahedronGeometry(30, 1));
  const cloudMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      fog: false,
    }),
  );
  const cloudCount = 54;
  const cloudMesh = new THREE.InstancedMesh(cloudPuffGeo, cloudMat, cloudCount);
  let cIdx = 0;
  for (let i = 0; i < 18 && cIdx < cloudCount - 2; i++) {
    const cx = (rand() - 0.5) * 2800;
    const cy = 320 + rand() * 140;
    const cz = (rand() - 0.5) * 2800;
    for (let puff = 0; puff < 3; puff++) {
      dummy.position.set(cx + (puff - 1) * 32, cy + (puff === 1 ? 9 : 0), cz + (rand() - 0.5) * 16);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(1.7 + rand() * 0.6, 0.55 + rand() * 0.25, 1.15 + rand() * 0.4);
      dummy.updateMatrix();
      cloudMesh.setMatrixAt(cIdx++, dummy.matrix);
    }
  }
  cloudMesh.count = cIdx;
  cloudMesh.instanceMatrix.needsUpdate = true;
  cloudGroup.add(cloudMesh);
  group.add(cloudGroup);

  // --- 14. Dynamic Translucent Circular Playable Boundary Ring (resizes with Level 0 -> 20!) ---
  const boundaryTex = trackTex(createBoundaryWallTexture());
  const boundaryMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: boundaryTex,
      transparent: true,
      opacity: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const boundaryWall = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1, 1, 320, 72, 1, true)),
    boundaryMat,
  );
  boundaryWall.position.y = 160;
  boundaryWall.scale.set(DHAKA_LEVEL0_RADIUS_M, 1, DHAKA_LEVEL0_RADIUS_M);
  group.add(boundaryWall);

  // Freeze global static backdrop matrices once for 60 FPS CPU performance
  freezeStatic(staticGroup);

  // Initial train placement
  updateMetroTrains(0.016, 0);

  const setBoundaryIntensity = (alpha: number, simTime: number): void => {
    const clamped = Math.max(0, Math.min(1, alpha));
    const pulse = 0.85 + 0.15 * Math.sin(simTime * 6.0);
    boundaryMat.opacity = 0.04 + clamped * 0.56 * pulse;
    boundaryTex.offset.x = (simTime * 0.014) % 1;
  };

  const setUnlockedRadius = (radiusM: number, playerLevel: number): void => {
    boundaryWall.scale.set(radiusM, 1, radiusM);
    const horizonScale = Math.max(1, radiusM / DHAKA_LEVEL0_RADIUS_M);
    shadowGroup.scale.set(horizonScale, 1, horizonScale);
    activeStations = getUnlockedStations(playerLevel);
  };

  let currentMetroVolumetricMode: SkyEnvironmentMode = 'day';
  let currentMetroVolumetricQuality: GraphicsQuality = 'high';
  const syncMetroVolumetricBeams = (): void => {
    const flags = getVolumetricQualityFlags(currentMetroVolumetricQuality);
    const profile = getVolumetricMoodProfile(currentMetroVolumetricMode);
    const visible = flags.metro && profile.metroIntensity > 0.01;
    metroBeamMat.uniforms.uColor.value.setHex(profile.metroColor);
    metroBeamMat.uniforms.uIntensity.value = visible ? profile.metroIntensity : 0;
    for (let i = 0; i < metroBeamMeshes.length; i++) {
      metroBeamMeshes[i].visible = visible;
    }
  };
  syncMetroVolumetricBeams();

  const setVolumetricMood = (mode: SkyEnvironmentMode): void => {
    currentMetroVolumetricMode = mode;
    syncMetroVolumetricBeams();
    const showNightAccents = isNightSkylineAccentVisible(mode);
    if (rooftopCrownMesh) rooftopCrownMesh.visible = showNightAccents;
    if (aviationBeaconMesh) aviationBeaconMesh.visible = showNightAccents;
    if (showNightAccents) syncNightAccentsWithChunks();
    if (mode === 'battleworld') {
      for (let i = 0; i < facadeMaterials.length; i++) {
        facadeMaterials[i].emissiveIntensity = 0.0;
      }
    }
  };

  const applyLightingMood = (preset: SkyPreset): void => {
    landmark.applySky(preset.id);
    for (let i = 0; i < facadeMaterials.length; i++) {
      facadeMaterials[i].emissiveIntensity = computeFacadeEmissiveIntensity(i, preset.id);
    }
    const showNightAccents = isNightSkylineAccentVisible(preset.id);
    if (rooftopCrownMesh) {
      rooftopCrownMesh.visible = showNightAccents;
      crownMat.color.setScalar(preset.id === 'sunset' ? 0.68 : 1.0);
    }
    if (aviationBeaconMesh) {
      aviationBeaconMesh.visible = showNightAccents;
    }
    if (showNightAccents) syncNightAccentsWithChunks();
    trainWinMat.emissiveIntensity = preset.isNight ? 1.42 : preset.id === 'sunset' ? 0.68 : 0.0;
    const spillOpacity = preset.isNight ? 0.36 : preset.id === 'sunset' ? 0.14 : 0.0;
    trackLightSpillMat.opacity = spillOpacity;
    for (let s = 0; s < trainLightSpillMeshes.length; s++) {
      trainLightSpillMeshes[s].visible = spillOpacity > 0.01;
    }
    stationGlassMat.emissiveIntensity = preset.isNight ? 0.92 : preset.id === 'sunset' ? 0.44 : 0.0;
    bulbMat.color.setHex(preset.isNight ? 0xffe28a : preset.id === 'sunset' ? 0xffd280 : 0xc4ccd4);
    cloudMat.color.setHex(preset.isNight ? 0x1e2c4d : preset.id === 'sunset' ? 0xffcfb3 : 0xffffff);
    cloudMat.opacity = preset.isNight ? 0.25 : 0.88;
    shadowMat.color.set(getDistantSilhouetteColorHex(preset.id));
    setVolumetricMood(preset.id);
  };

  const applyGraphicsConfig = (cfg: GraphicsQualityConfig): void => {
    const targetAniso = getTargetAnisotropy(cfg.quality, maxAnisotropy);
    if (targetAniso !== currentAnisotropy) {
      currentAnisotropy = targetAniso;
      pbr.setAnisotropy(targetAniso);
      for (let i = 0; i < cityTextures.length; i++) {
        const tex = cityTextures[i];
        if (tex.anisotropy !== targetAniso) {
          tex.anisotropy = targetAniso;
          tex.needsUpdate = true;
        }
      }
    }

    const targetFacadeAniso = getFacadeAnisotropy(cfg.quality, maxAnisotropy);
    if (targetFacadeAniso !== currentFacadeAnisotropy) {
      currentFacadeAnisotropy = targetFacadeAniso;
      for (let i = 0; i < facadeTextures.length; i++) {
        const tex = facadeTextures[i];
        if (tex.anisotropy !== targetFacadeAniso) {
          tex.anisotropy = targetFacadeAniso;
          tex.needsUpdate = true;
        }
      }
    }

    if (cfg.enablePBRMaps !== currentPbrEnabled) {
      currentPbrEnabled = cfg.enablePBRMaps;
      for (let i = 0; i < pbrSurfaceBindings.length; i++) {
        const binding = pbrSurfaceBindings[i];
        binding.mat.normalMap = cfg.enablePBRMaps ? binding.normalMap : null;
        if (binding.roughnessMap) {
          binding.mat.roughnessMap = cfg.enablePBRMaps ? binding.roughnessMap : null;
          binding.mat.roughness = cfg.enablePBRMaps ? 1.0 : binding.fallbackRoughness;
        }
        binding.mat.needsUpdate = true;
      }
      for (let i = 0; i < facadeMaterials.length; i++) {
        const mat = facadeMaterials[i];
        const ref = facadePbrRefs[i];
        mat.normalMap = cfg.enablePBRMaps ? ref.normalMap : null;
        mat.roughnessMap = cfg.enablePBRMaps ? ref.roughnessMap : null;
        mat.metalnessMap = cfg.enablePBRMaps ? ref.metalnessMap : null;
        mat.aoMap = cfg.enablePBRMaps ? ref.aoMap : null;
        mat.roughness = cfg.enablePBRMaps ? 1.0 : ref.isGlass ? 0.24 : 0.86;
        mat.metalness = cfg.enablePBRMaps ? 1.0 : ref.isGlass ? 0.44 : 0.06;
        mat.needsUpdate = true;
      }
    }

    if (cfg.aoMapIntensity !== currentAoIntensity) {
      currentAoIntensity = cfg.aoMapIntensity;
      for (let i = 0; i < facadeMaterials.length; i++) {
        facadeMaterials[i].aoMapIntensity = cfg.aoMapIntensity;
      }
    }

    if (cfg.enableContactAO !== currentContactAoEnabled) {
      currentContactAoEnabled = cfg.enableContactAO;
      for (let i = 0; i < contactAoMeshes.length; i++) {
        contactAoMeshes[i].visible = cfg.enableContactAO;
      }
    }

    if (cfg.quality !== currentMetroVolumetricQuality) {
      currentMetroVolumetricQuality = cfg.quality;
      syncMetroVolumetricBeams();
    }
  };

  return {
    group,
    chunks: spatialChunks,
    pbr,
    updateMetroTrains,
    getTrainWorldPositions: () => trainSamples,
    getTrainColliders: () => trainColliders,
    getLiveTrainMapPoints: () => liveTrainMapPoints,
    applyTrainBraking,
    setBoundaryIntensity,
    setUnlockedRadius,
    applyLightingMood,
    setVolumetricMood,
    applyGraphicsConfig,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Builds crisp glowing checkpoint rings for Mirpur 10 <-> Bijoy Sarani Run & custom courses.
 */
export function buildCheckpointBeacons(
  checkpoints: Checkpoint[],
  parent: THREE.Group,
): {
  groups: THREE.Group[];
  dispose: () => void;
} {
  const groups: THREE.Group[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const activeMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.94,
  });
  const upcomingMat = new THREE.MeshBasicMaterial({
    color: 0x38d9a9,
    transparent: true,
    opacity: 0.42,
  });
  disposables.push(activeMat, upcomingMat);

  for (let i = 0; i < checkpoints.length; i++) {
    const cp = checkpoints[i];
    const g = new THREE.Group();
    g.position.set(cp.x, cp.y, cp.z);

    const outerGeo = new THREE.TorusGeometry(cp.radius * 0.68, 0.45, 10, 28);
    const innerGeo = new THREE.TorusGeometry(cp.radius * 0.46, 0.22, 8, 22);
    const coreGeo = new THREE.OctahedronGeometry(1.5, 0);
    disposables.push(outerGeo, innerGeo, coreGeo);

    const outer = new THREE.Mesh(outerGeo, i === 0 ? activeMat : upcomingMat);
    const inner = new THREE.Mesh(innerGeo, i === 0 ? activeMat : upcomingMat);
    inner.rotation.y = Math.PI * 0.25;
    const core = new THREE.Mesh(coreGeo, i === 0 ? activeMat : upcomingMat);

    g.add(outer, inner, core);
    g.userData = { outer, inner, core, activeMat, upcomingMat };
    parent.add(g);
    groups.push(g);
  }

  return {
    groups,
    dispose: () => {
      for (const g of groups) parent.remove(g);
      for (const d of disposables) d.dispose();
    },
  };
}
