import * as THREE from 'three';
import {
  AGARGAON_LAKE,
  ALL_METRO_STATIONS,
  DHAKA_LEVEL0_RADIUS_M,
  TEJGAON_RUNWAY,
  getCorridorCenterX,
  getCorridorTangentYaw,
  getUnlockedStations,
  isInsideAgargaonLake,
  isInsideTejgaonRunway,
  worldToLatLng,
} from './courses';
import type { SkyPreset } from './courses';
import {
  createBegumRokeyaRoadTexture,
  createBoundaryWallTexture,
  createDhakaBillboardTexture,
  createFacadeTextureSet,
  createMetroDestinationLedTexture,
  createMetroStationSignTexture,
  createShopfrontTexture,
  createStreetTexture,
  createTerracottaBrickTexture,
  createZebraCrossingTexture,
} from './textures';
import type {
  BuildingBox,
  Checkpoint,
  LiveTrainMapPoint,
  MetroStation,
  TrainCollider,
} from './types';

export interface TrainPositionSample {
  x: number;
  y: number;
  z: number;
  speed: number;
}

export interface CityVisuals {
  group: THREE.Group;
  updateMetroTrains: (dt: number, simTime: number) => void;
  getTrainWorldPositions: () => TrainPositionSample[];
  getTrainColliders: () => TrainCollider[];
  getLiveTrainMapPoints: () => LiveTrainMapPoint[];
  applyTrainBraking: (
    trainId: string,
    decel: number,
    dt: number,
  ) => { stoppedNow: boolean; speed: number };
  setBoundaryIntensity: (alpha: number, simTime: number) => void;
  setUnlockedRadius: (radiusM: number, playerLevel: number) => void;
  applyLightingMood: (preset: SkyPreset) => void;
  dispose: () => void;
}

interface AutonomousTrainState {
  id: string;
  mesh: THREE.Group;
  trackOffset: number; // -2.6m West (Northbound), +2.6m East (Southbound)
  z: number;
  dir: -1 | 1; // -1 = Northbound, +1 = Southbound
  speed: number;
  maxSpeed: number;
  dwellTimer: number;
  heroHoldTimer: number;
  heroBrakedThisFrame: boolean;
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
    return t;
  };

  const staticGroup = new THREE.Group();
  group.add(staticGroup);

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // --- 1. Wide Dhaka Ground Plane (covers up to Level 20 metropolis smoothly) ---
  const streetTex = trackTex(createStreetTexture(maxAnisotropy));
  streetTex.repeat.set(160, 160);
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: streetTex,
      roughness: 0.92,
      metalness: 0.03,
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

  // --- 2. Core Materials (Viaduct, Terracotta, Arched Steel, MRT Livery) ---
  const roadTex = trackTex(createBegumRokeyaRoadTexture(maxAnisotropy));
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.56,
      metalness: 0.08,
    }),
  );
  const zebraTex = trackTex(createZebraCrossingTexture(maxAnisotropy));
  const zebraMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: zebraTex,
      transparent: true,
      depthWrite: false,
    }),
  );
  const concreteViaductMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd0cec8, roughness: 0.82, metalness: 0.04 }),
  );
  const sleeperMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x87898f, roughness: 0.9 }),
  );
  const darkConcreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x62656e, roughness: 0.88 }),
  );
  const railSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.38, metalness: 0.72 }),
  );
  const catenarySteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9aa4b0, roughness: 0.42, metalness: 0.65 }),
  );
  const metroGreenMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b7d48, roughness: 0.36, metalness: 0.18 }),
  );
  const stairGreenRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x155c3c, roughness: 0.46, metalness: 0.22 }),
  );
  const metroWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.28, metalness: 0.2 }),
  );
  const metroSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd9e1e8, roughness: 0.25, metalness: 0.58 }),
  );
  const metroRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd6242c, roughness: 0.36, metalness: 0.16 }),
  );
  const skylightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x93c5e8,
      emissive: 0x385e7a,
      emissiveIntensity: 0.15,
      roughness: 0.18,
      metalness: 0.45,
      transparent: true,
      opacity: 0.82,
    }),
  );
  const terracottaTex = trackTex(createTerracottaBrickTexture(maxAnisotropy));
  const terracottaMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: terracottaTex,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );
  const sidewalkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xa6a39d, roughness: 0.88 }));
  const medianMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b7a44, roughness: 0.85 }));

  // --- 3. Multi-Lane Begum Rokeya Sarani + Elevated MRT-6 Viaduct (Pallabi -4200 to Karwan Bazar +4600) ---
  const segStep = 140;
  const roadSegGeo = trackGeo(new THREE.PlaneGeometry(36, segStep + 6));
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

    const roadMesh = new THREE.Mesh(roadSegGeo, roadMat);
    roadMesh.rotation.order = 'YXZ';
    roadMesh.rotation.y = segYaw;
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.scale.set(1, scaleZ, 1);
    roadMesh.position.set(xMid, 0.04, zMid);
    roadMesh.receiveShadow = true;
    staticGroup.add(roadMesh);

    const segGrp = new THREE.Group();
    segGrp.position.set(xMid, 0, zMid);
    segGrp.rotation.y = segYaw;
    segGrp.scale.set(1, 1, scaleZ);

    const swL = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    swL.position.set(-20.0, 0.17, 0);
    const swR = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    swR.position.set(20.0, 0.17, 0);
    const med = new THREE.Mesh(medianGeo, medianMat);
    med.position.set(0, 0.22, 0);
    segGrp.add(swL, swR, med);

    // Signature tapered box-girder MRT-6 viaduct (top surface at Y = 14.2m)
    const deck = new THREE.Mesh(deckGeo, concreteViaductMat);
    deck.position.set(0, 13.25, 0);
    deck.castShadow = Math.abs(zMid) < 1200;
    deck.receiveShadow = true;
    segGrp.add(deck);

    const underFlange = new THREE.Mesh(deckUnderFlangeGeo, darkConcreteMat);
    underFlange.position.set(0, 12.1, 0);
    segGrp.add(underFlange);

    // Viaduct concrete noise-barrier parapet walls
    const paraL = new THREE.Mesh(parapetGeo, concreteViaductMat);
    paraL.position.set(-5.7, 14.8, 0);
    const paraR = new THREE.Mesh(parapetGeo, concreteViaductMat);
    paraR.position.set(5.7, 14.8, 0);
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

    staticGroup.add(segGrp);
  }

  // --- 4. Instanced Concrete Cross Sleepers + Overhead Steel Catenary Gantries ---
  const sleeperZStart = -2500;
  const sleeperZEnd = 3000;
  const sleeperStep = 7.5;
  const sleeperCount = Math.ceil((sleeperZEnd - sleeperZStart) / sleeperStep);
  const sleeperGeo = trackGeo(new THREE.BoxGeometry(9.6, 0.16, 0.65));
  const sleeperMesh = new THREE.InstancedMesh(sleeperGeo, sleeperMat, sleeperCount);
  let sIdx = 0;
  for (let z = sleeperZStart; z < sleeperZEnd && sIdx < sleeperCount; z += sleeperStep) {
    const cx = getCorridorCenterX(z);
    const yaw = getCorridorTangentYaw(z);
    dummy.position.set(cx, 14.24, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sleeperMesh.setMatrixAt(sIdx++, dummy.matrix);
  }
  sleeperMesh.count = sIdx;
  sleeperMesh.instanceMatrix.needsUpdate = true;
  staticGroup.add(sleeperMesh);

  // Overhead steel catenary portal gantries (every 64m outside station roofs)
  const gantryZList: number[] = [];
  for (let z = -3400; z <= 3600; z += 64) {
    const insideStation = ALL_METRO_STATIONS.some((st) => Math.abs(z - st.z) < 62);
    if (!insideStation) gantryZList.push(z);
  }
  const gantryPostGeo = trackGeo(new THREE.BoxGeometry(0.32, 6.2, 0.32));
  const gantryBeamGeo = trackGeo(new THREE.BoxGeometry(11.6, 0.34, 0.34));
  const gantryPostMesh = new THREE.InstancedMesh(
    gantryPostGeo,
    catenarySteelMat,
    Math.max(1, gantryZList.length * 2),
  );
  const gantryBeamMesh = new THREE.InstancedMesh(
    gantryBeamGeo,
    catenarySteelMat,
    Math.max(1, gantryZList.length),
  );
  let gpIdx = 0;
  gantryZList.forEach((z, idx) => {
    const cx = getCorridorCenterX(z);
    const yaw = getCorridorTangentYaw(z);
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    // Left & right mast posts mounted on viaduct parapet
    for (const side of [-5.55, 5.55]) {
      dummy.position.set(cx + cosY * side, 17.5, z - sinY * side);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      gantryPostMesh.setMatrixAt(gpIdx++, dummy.matrix);
    }

    // Top crossbeam portal
    dummy.position.set(cx, 20.55, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    gantryBeamMesh.setMatrixAt(idx, dummy.matrix);
  });
  gantryPostMesh.instanceMatrix.needsUpdate = true;
  gantryBeamMesh.instanceMatrix.needsUpdate = true;
  staticGroup.add(gantryPostMesh, gantryBeamMesh);

  // --- 5. East-West Dhaka Arterial Roads & Crisp Zebra Crossings ---
  const ewRoadGeo = trackGeo(new THREE.PlaneGeometry(3600, 22));
  const ewRoadMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x353842, roughness: 0.68, metalness: 0.06 }),
  );
  const zebraGeo = trackGeo(new THREE.PlaneGeometry(34, 6.4));
  const ewZCoords = [-1820, -900, 75, 1460, 2760];
  for (const ez of ewZCoords) {
    const cross = new THREE.Mesh(ewRoadGeo, ewRoadMat);
    cross.rotation.x = -Math.PI / 2;
    cross.position.set(0, 0.02, ez);
    staticGroup.add(cross);

    // Crisp white zebra crossing across Begum Rokeya Sarani
    const cx = getCorridorCenterX(ez);
    const yaw = getCorridorTangentYaw(ez);
    const zebra = new THREE.Mesh(zebraGeo, zebraMat);
    zebra.rotation.order = 'YXZ';
    zebra.rotation.y = yaw;
    zebra.rotation.x = -Math.PI / 2;
    zebra.position.set(cx, 0.075, ez);
    staticGroup.add(zebra);
  }

  // --- 6. Agargaon / Taltola Lake & Park Greenery (East) + Old Tejgaon Airport Runway (East) ---
  const parkGrassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3e7d45, roughness: 0.92 }));
  const lakeBedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0b2a34, roughness: 0.95 }));
  const lakeWaterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d849c,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    }),
  );

  const lakePark = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(AGARGAON_LAKE.radiusX + 55, 42)),
    parkGrassMat,
  );
  lakePark.rotation.x = -Math.PI / 2;
  lakePark.scale.set(1, (AGARGAON_LAKE.radiusZ + 55) / (AGARGAON_LAKE.radiusX + 55), 1);
  lakePark.position.set(AGARGAON_LAKE.centerX, 0.03, AGARGAON_LAKE.centerZ);
  staticGroup.add(lakePark);

  // Submerged dark lakebed so sinking underwater looks realistic
  const lakeBed = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(AGARGAON_LAKE.radiusX, 36)),
    lakeBedMat,
  );
  lakeBed.rotation.x = -Math.PI / 2;
  lakeBed.scale.set(1, AGARGAON_LAKE.radiusZ / AGARGAON_LAKE.radiusX, 1);
  lakeBed.position.set(AGARGAON_LAKE.centerX, -6.5, AGARGAON_LAKE.centerZ);
  staticGroup.add(lakeBed);

  const lakeWater = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(AGARGAON_LAKE.radiusX, 42)),
    lakeWaterMat,
  );
  lakeWater.rotation.x = -Math.PI / 2;
  lakeWater.scale.set(1, AGARGAON_LAKE.radiusZ / AGARGAON_LAKE.radiusX, 1);
  lakeWater.position.set(AGARGAON_LAKE.centerX, 0.08, AGARGAON_LAKE.centerZ);
  staticGroup.add(lakeWater);

  // Old Tejgaon Airport Concrete Runway Strip
  const airfieldGrp = new THREE.Group();
  airfieldGrp.position.set(TEJGAON_RUNWAY.centerX, 0.05, TEJGAON_RUNWAY.centerZ);
  airfieldGrp.rotation.y = TEJGAON_RUNWAY.rotationY;

  const grassField = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(TEJGAON_RUNWAY.width, TEJGAON_RUNWAY.length)),
    parkGrassMat,
  );
  grassField.rotation.x = -Math.PI / 2;
  airfieldGrp.add(grassField);

  const runwayMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x565a63, roughness: 0.76 }));
  const runwayStrip = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(58, TEJGAON_RUNWAY.length - 120)),
    runwayMat,
  );
  runwayStrip.rotation.x = -Math.PI / 2;
  runwayStrip.position.y = 0.04;
  airfieldGrp.add(runwayStrip);

  const stripeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf1f5f9 }));
  const stripeGeo = trackGeo(new THREE.PlaneGeometry(3.2, 44));
  for (let rz = -560; rz <= 560; rz += 92) {
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.08, rz);
    airfieldGrp.add(stripe);
  }
  staticGroup.add(airfieldGrp);

  // --- 7. Flared-Capital Median MRT-6 Concrete Piers (InstancedMesh) ---
  const pierBoxes = buildings.filter((b) => b.style === 'metroPier');
  const pierColGeo = trackGeo(new THREE.CylinderGeometry(1.18, 1.45, 9.6, 8));
  const pierFlareGeo = trackGeo(new THREE.CylinderGeometry(3.2, 1.35, 2.3, 8));
  const pierCapGeo = trackGeo(new THREE.BoxGeometry(10.8, 1.2, 2.8));

  const pierColMesh = new THREE.InstancedMesh(pierColGeo, concreteViaductMat, Math.max(1, pierBoxes.length));
  const pierFlareMesh = new THREE.InstancedMesh(pierFlareGeo, concreteViaductMat, Math.max(1, pierBoxes.length));
  const pierCapMesh = new THREE.InstancedMesh(pierCapGeo, concreteViaductMat, Math.max(1, pierBoxes.length));

  pierBoxes.forEach((p, idx) => {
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
  });
  pierColMesh.instanceMatrix.needsUpdate = true;
  pierFlareMesh.instanceMatrix.needsUpdate = true;
  pierCapMesh.instanceMatrix.needsUpdate = true;
  staticGroup.add(pierColMesh, pierFlareMesh, pierCapMesh);

  // --- 8. Authentic Multi-Level Dhaka Metro Rail (MRT-6) Stations ---
  // Curved white tubular steel-truss arched roof canopies with skylights, terracotta-brick concourses,
  // bilingual fascia signboards, and curved dark-green corrugated-roof sidewalk entrance staircases.
  const detailedStations = ALL_METRO_STATIONS.filter((st) => st.unlockLevel <= 5);
  const stationConcourseGeo = trackGeo(new THREE.BoxGeometry(20.6, 4.8, 104));
  const stationRoofArchGeo = trackGeo(createArchedStationRoofGeometry(24.6, 3.2, 110));
  const stationRibGeo = trackGeo(createArchedStationRoofGeometry(25.1, 3.35, 0.7));
  const stationSkylightGeo = trackGeo(new THREE.BoxGeometry(6.8, 0.25, 96));
  const stationTrimGeo = trackGeo(new THREE.BoxGeometry(24.8, 0.9, 110.4));
  const stationPillarGeo = trackGeo(new THREE.CylinderGeometry(0.65, 0.85, 9.6, 8));
  const stairBodyGeo = trackGeo(new THREE.BoxGeometry(4.8, 9.4, 21));
  const stairCanopyGeo = trackGeo(createCurvedStairCanopyGeometry(5.6, 22.4));
  const signGeo = trackGeo(new THREE.PlaneGeometry(34, 8.2));

  const stationGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff5d6 }));
  const stationGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x355c78,
      emissive: 0xffd28c,
      emissiveIntensity: 0.16,
      roughness: 0.22,
      metalness: 0.55,
    }),
  );

  for (const st of detailedStations) {
    const stGroup = new THREE.Group();
    stGroup.position.set(st.x, 0, st.z);
    stGroup.rotation.y = st.corridorYaw;

    // Terracotta-brick lower concourse hall (Y = 9.4..14.2m)
    const concourse = new THREE.Mesh(stationConcourseGeo, terracottaMat);
    concourse.position.y = 11.8;
    concourse.castShadow = st.unlockLevel === 0;
    concourse.receiveShadow = true;
    stGroup.add(concourse);

    // Illuminated platform screen-door & louver glass band (Y = 14.5..20.5m)
    const platformWallL = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.65, 5.4, 100)),
      stationGlassMat,
    );
    platformWallL.position.set(-10.4, 17.4, 0);
    const platformWallR = platformWallL.clone();
    platformWallR.position.x = 10.4;
    stGroup.add(platformWallL, platformWallR);

    // Warm interior platform ceiling strip
    const glowBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(15.2, 0.38, 96)), stationGlowMat);
    glowBar.position.y = 20.6;
    stGroup.add(glowBar);

    // Emerald-green fascia trim band
    const roofTrim = new THREE.Mesh(stationTrimGeo, metroGreenMat);
    roofTrim.position.y = 20.95;
    stGroup.add(roofTrim);

    // Sweeping curved white arched MRT-6 canopy roof (peak ~24.8m)
    const roofArch = new THREE.Mesh(stationRoofArchGeo, metroWhiteMat);
    roofArch.position.y = 21.45;
    roofArch.castShadow = st.unlockLevel === 0;
    roofArch.receiveShadow = true;
    stGroup.add(roofArch);

    // Tubular steel-truss arched structural ribs across the canopy
    for (let rz = -48; rz <= 48; rz += 16) {
      const rib = new THREE.Mesh(stationRibGeo, catenarySteelMat);
      rib.position.set(0, 21.52, rz);
      stGroup.add(rib);
    }

    // Central tinted skylight spine along roof peak
    const skylight = new THREE.Mesh(stationSkylightGeo, skylightMat);
    skylight.position.set(0, 24.55, 0);
    stGroup.add(skylight);

    // Flared support columns under the station concourse
    for (let pz = -42; pz <= 42; pz += 21) {
      for (const px of [-7.6, 7.6]) {
        const col = new THREE.Mesh(stationPillarGeo, concreteViaductMat);
        col.position.set(px, 4.8, pz);
        stGroup.add(col);
      }
    }

    // Street-level sidewalk entrance staircases with curved dark-green corrugated canopies (zero clipping!)
    for (const side of [-1, 1]) {
      const stairX = side * 19.6;
      const stair = new THREE.Mesh(stairBodyGeo, terracottaMat);
      stair.position.set(stairX, 4.7, 14);
      stGroup.add(stair);

      // Skybridge connector from staircase to concourse
      const bridge = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(8.5, 2.8, 7.5)),
        concreteViaductMat,
      );
      bridge.position.set(side * 14.5, 11.2, 14);
      stGroup.add(bridge);

      // Curved dark-green corrugated canopy over staircase
      const stairCanopy = new THREE.Mesh(stairCanopyGeo, stairGreenRoofMat);
      stairCanopy.position.set(stairX, 9.5, 14);
      stGroup.add(stairCanopy);
    }

    // Crisp Bilingual Bangla / English MRT-6 Fascia Signboards on both West & East sides
    const signTex = trackTex(createMetroStationSignTexture(st.name, st.bnName, maxAnisotropy));
    const signMat = trackMat(new THREE.MeshBasicMaterial({ map: signTex }));

    const signWest = new THREE.Mesh(signGeo, signMat);
    signWest.position.set(-12.55, 18.8, 0);
    signWest.rotation.y = -Math.PI / 2;
    stGroup.add(signWest);

    const signEast = new THREE.Mesh(signGeo, signMat);
    signEast.position.set(12.55, 18.8, 0);
    signEast.rotation.y = Math.PI / 2;
    stGroup.add(signEast);

    staticGroup.add(stGroup);
  }

  // --- 9. Authentic High-Speed Autonomous 6-Coach Dhaka Metro Rail Trains (MRT-6) ---
  const trainWinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x162533,
      emissive: 0xffe3a8,
      emissiveIntensity: 0.22,
      roughness: 0.16,
      metalness: 0.58,
    }),
  );
  const cabGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9bd2e6,
      emissive: 0x264653,
      emissiveIntensity: 0.12,
      roughness: 0.12,
      metalness: 0.35,
      transparent: true,
      opacity: 0.44,
    }),
  );
  const trainWhiteBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf1f4f8, roughness: 0.26, metalness: 0.22 }),
  );
  const trainEmeraldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0a6c3d, roughness: 0.34, metalness: 0.16 }),
  );
  const trainCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcc1d28, roughness: 0.34, metalness: 0.14 }),
  );
  const trainBlackTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x141820, roughness: 0.48, metalness: 0.32 }),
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

  const buildAuthentic6CoachMetroTrain = (initialDir: -1 | 1): THREE.Group => {
    const train = new THREE.Group();
    const numCars = TRAIN_NUM_CARS;
    const carLen = TRAIN_CAR_LEN;

    const carBodyGeo = trackGeo(new THREE.BoxGeometry(2.98, 3.28, carLen - 0.5));
    const couplerGeo = trackGeo(new THREE.BoxGeometry(2.55, 2.85, 0.58));
    const greenTopStripeGeo = trackGeo(new THREE.BoxGeometry(3.04, 0.56, carLen - 0.45));
    const redLowerSkirtGeo = trackGeo(new THREE.BoxGeometry(3.04, 0.46, carLen - 0.45));
    const sideWindowGeo = trackGeo(new THREE.BoxGeometry(3.02, 0.92, 2.55));
    const doorFrameRedGeo = trackGeo(new THREE.BoxGeometry(3.05, 2.08, 1.54));
    const doorPanelWhiteGeo = trackGeo(new THREE.BoxGeometry(3.07, 1.94, 1.32));
    const doorGlassGeo = trackGeo(new THREE.BoxGeometry(3.09, 0.88, 0.46));
    const doorCenterSeamGeo = trackGeo(new THREE.BoxGeometry(3.10, 2.02, 0.06));
    const roofAcGeo = trackGeo(new THREE.BoxGeometry(2.05, 0.34, 4.8));
    const bogieGeo = trackGeo(new THREE.BoxGeometry(2.45, 0.52, carLen - 1.2));

    for (let c = 0; c < numCars; c++) {
      const cz = (c - (numCars - 1) * 0.5) * carLen;

      // Sleek white/stainless-steel coach shell
      const body = new THREE.Mesh(carBodyGeo, trainWhiteBodyMat);
      body.position.set(0, 2.06, cz);
      train.add(body);

      // Articulated black gangway bellow between coaches
      if (c < numCars - 1) {
        const coupler = new THREE.Mesh(couplerGeo, trainBlackTrimMat);
        coupler.position.set(0, 1.96, cz + carLen * 0.5);
        train.add(coupler);
      }

      // Undercarriage bogie skirt
      const bogie = new THREE.Mesh(bogieGeo, railSteelMat);
      bogie.position.set(0, 0.34, cz);
      train.add(bogie);

      // Signature deep emerald-green top roof band
      const greenTop = new THREE.Mesh(greenTopStripeGeo, trainEmeraldMat);
      greenTop.position.set(0, 3.42, cz);
      train.add(greenTop);

      // Bold crimson-red lower skirt stripe
      const redSkirt = new THREE.Mesh(redLowerSkirtGeo, trainCrimsonMat);
      redSkirt.position.set(0, 0.72, cz);
      train.add(redSkirt);

      // Crisp tinted side cabin windows between doors
      for (const wz of [-6.4, -2.35, 2.35, 6.4]) {
        const win = new THREE.Mesh(sideWindowGeo, trainWinMat);
        win.position.set(0, 2.36, cz + wz);
        train.add(win);
      }

      // Signature vertical crimson-red double-door outlines (3 double doors per side per coach!)
      for (const dz of [-4.5, 0, 4.5]) {
        const doorOutline = new THREE.Mesh(doorFrameRedGeo, trainCrimsonMat);
        doorOutline.position.set(0, 1.98, cz + dz);
        train.add(doorOutline);

        const doorInner = new THREE.Mesh(doorPanelWhiteGeo, trainWhiteBodyMat);
        doorInner.position.set(0, 1.98, cz + dz);
        train.add(doorInner);

        const doorGlassL = new THREE.Mesh(doorGlassGeo, trainWinMat);
        doorGlassL.position.set(0, 2.32, cz + dz - 0.31);
        const doorGlassR = new THREE.Mesh(doorGlassGeo, trainWinMat);
        doorGlassR.position.set(0, 2.32, cz + dz + 0.31);
        const doorSeam = new THREE.Mesh(doorCenterSeamGeo, trainBlackTrimMat);
        doorSeam.position.set(0, 1.98, cz + dz);
        train.add(doorGlassL, doorGlassR, doorSeam);
      }

      // Rooftop HVAC units
      const ac = new THREE.Mesh(roofAcGeo, metroSteelMat);
      ac.position.set(0, 3.86, cz);
      train.add(ac);
    }

    // Authentic Dhaka MRT-6 Front & Rear Cab Faces (matching Reference Image 6!)
    const halfTrainLen = TRAIN_HALF_LEN;
    const greenUpperFrameGeo = trackGeo(new THREE.BoxGeometry(3.04, 1.82, 0.38));
    const cabInteriorGeo = trackGeo(new THREE.BoxGeometry(2.52, 1.15, 0.78));
    const windshieldGlassGeo = trackGeo(new THREE.PlaneGeometry(2.42, 1.06));
    const windshieldMullionGeo = trackGeo(new THREE.BoxGeometry(0.08, 1.08, 0.08));
    const wiperGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.78, 0.05));
    const whiteLowerNoseGeo = trackGeo(new THREE.BoxGeometry(3.02, 1.06, 0.36));
    const redFrontBumperGeo = trackGeo(new THREE.BoxGeometry(3.04, 0.44, 0.42));
    const couplerBoxGeo = trackGeo(new THREE.BoxGeometry(0.76, 0.42, 0.46));
    const greenRingEmblemGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 20));
    const redInnerEmblemGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.11, 18));
    const roundLampGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.10, 14));
    const ledBoardGeo = trackGeo(new THREE.PlaneGeometry(1.56, 0.36));
    const driverHeadGeo = trackGeo(new THREE.SphereGeometry(0.16, 10, 8));
    const driverCapGeo = trackGeo(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 10));
    const driverTorsoGeo = trackGeo(new THREE.BoxGeometry(0.40, 0.46, 0.24));

    for (const endSign of [1, -1]) {
      const endZ = endSign * halfTrainLen;

      // Emerald-green upper cab frame surrounding windshield & LED display
      const upperFrame = new THREE.Mesh(greenUpperFrameGeo, trainEmeraldMat);
      upperFrame.position.set(0, 2.78, endZ - endSign * 0.08);
      train.add(upperFrame);

      // Recessed dark cab interior + visible Dhaka Metro driver silhouette
      const cabInterior = new THREE.Mesh(cabInteriorGeo, trainBlackTrimMat);
      cabInterior.position.set(0, 2.46, endZ - endSign * 0.25);
      train.add(cabInterior);

      if (endSign > 0) {
        const dTorso = new THREE.Mesh(driverTorsoGeo, driverShirtMat);
        dTorso.position.set(0.48, 2.22, endZ - 0.26);
        const dHead = new THREE.Mesh(driverHeadGeo, driverSkinMat);
        dHead.position.set(0.48, 2.58, endZ - 0.24);
        const dCap = new THREE.Mesh(driverCapGeo, trainBlackTrimMat);
        dCap.position.set(0.48, 2.71, endZ - 0.24);
        train.add(dTorso, dHead, dCap);
      }

      // Translucent front windshield glass + center divider + twin angled black wiper blades
      const glass = new THREE.Mesh(windshieldGlassGeo, cabGlassMat);
      glass.position.set(0, 2.48, endZ + endSign * 0.13);
      if (endSign < 0) glass.rotation.y = Math.PI;
      train.add(glass);

      const mullion = new THREE.Mesh(windshieldMullionGeo, trainBlackTrimMat);
      mullion.position.set(0, 2.48, endZ + endSign * 0.15);
      train.add(mullion);

      for (const wx of [-0.58, 0.58]) {
        const wiper = new THREE.Mesh(wiperGeo, trainBlackTrimMat);
        wiper.position.set(wx, 2.34, endZ + endSign * 0.17);
        wiper.rotation.z = wx < 0 ? -0.34 : 0.34;
        train.add(wiper);
      }

      // Illuminated bilingual LED destination board above windshield
      const ledMat =
        (endSign > 0 ? initialDir : -initialDir) > 0 ? ledMotijheelMat : ledUttaraMat;
      const ledBoard = new THREE.Mesh(ledBoardGeo, ledMat);
      ledBoard.position.set(0, 3.30, endZ + endSign * 0.13);
      if (endSign < 0) ledBoard.rotation.y = Math.PI;
      train.add(ledBoard);

      // White lower front nose panel + crimson lower skirt + black coupler box
      const lowerNose = new THREE.Mesh(whiteLowerNoseGeo, trainWhiteBodyMat);
      lowerNose.position.set(0, 1.38, endZ - endSign * 0.08);
      train.add(lowerNose);

      const bumper = new THREE.Mesh(redFrontBumperGeo, trainCrimsonMat);
      bumper.position.set(0, 0.72, endZ - endSign * 0.04);
      train.add(bumper);

      const couplerBox = new THREE.Mesh(couplerBoxGeo, trainBlackTrimMat);
      couplerBox.position.set(0, 0.55, endZ + endSign * 0.18);
      train.add(couplerBox);

      // Iconic Bangladesh red-circle-in-green-circle nose emblem centered between round headlights
      const greenRing = new THREE.Mesh(greenRingEmblemGeo, trainEmeraldMat);
      greenRing.rotation.x = Math.PI / 2;
      greenRing.position.set(0, 1.36, endZ + endSign * 0.12);
      const redCore = new THREE.Mesh(redInnerEmblemGeo, trainCrimsonMat);
      redCore.rotation.x = Math.PI / 2;
      redCore.position.set(0, 1.36, endZ + endSign * 0.13);
      train.add(greenRing, redCore);

      // Round glowing white headlights (front) / crimson taillights (rear)
      const lampMat = endSign > 0 ? trainHeadlightMat : trainTaillightMat;
      for (const lx of [-0.94, 0.94]) {
        const lamp = new THREE.Mesh(roundLampGeo, lampMat);
        lamp.rotation.x = Math.PI / 2;
        lamp.position.set(lx, 1.34, endZ + endSign * 0.12);
        train.add(lamp);
      }
    }

    return train;
  };

  let activeStations: MetroStation[] = getUnlockedStations(0);
  const trainStates: AutonomousTrainState[] = [
    {
      id: 'mrt6-nb-1',
      mesh: buildAuthentic6CoachMetroTrain(-1),
      trackOffset: -2.6, // West track (Northbound toward Uttara North)
      z: 145,
      dir: -1,
      speed: 28,
      maxSpeed: 40, // Realistic high-speed MRT-6 cruising (~85 km/h thrill!)
      dwellTimer: 0,
      heroHoldTimer: 0,
      heroBrakedThisFrame: false,
      lastStationId: '',
    },
    {
      id: 'mrt6-sb-1',
      mesh: buildAuthentic6CoachMetroTrain(1),
      trackOffset: 2.6, // East track (Southbound toward Motijheel)
      z: -190,
      dir: 1,
      speed: 32,
      maxSpeed: 41,
      dwellTimer: 0,
      heroHoldTimer: 0,
      heroBrakedThisFrame: false,
      lastStationId: '',
    },
    {
      id: 'mrt6-nb-2',
      mesh: buildAuthentic6CoachMetroTrain(-1),
      trackOffset: -2.6, // Second Northbound express near Agargaon
      z: 1520,
      dir: -1,
      speed: 35,
      maxSpeed: 40,
      dwellTimer: 0,
      heroHoldTimer: 0,
      heroBrakedThisFrame: false,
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
    height: 4.15,
    halfL: TRAIN_HALF_LEN + 0.35,
    vx: 0,
    vz: 0,
    speed: t.speed,
    dir: t.dir,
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
  ): { stoppedNow: boolean; speed: number } => {
    for (let i = 0; i < trainStates.length; i++) {
      const tr = trainStates[i];
      if (tr.id !== trainId) continue;
      const prevSpeed = tr.speed;
      tr.heroBrakedThisFrame = true;
      tr.speed = Math.max(0, tr.speed - decel * dt);
      if (tr.speed <= 0.25) {
        tr.speed = 0;
        tr.heroHoldTimer = Math.max(tr.heroHoldTimer, 3.8);
        return { stoppedNow: prevSpeed > 0.25, speed: 0 };
      }
      return { stoppedNow: false, speed: tr.speed };
    }
    return { stoppedNow: false, speed: 0 };
  };

  const updateMetroTrains = (dt: number, simTime: number): void => {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    const minStZ = activeStations[0]?.z ?? -1945;
    const maxStZ = activeStations[activeStations.length - 1]?.z ?? 2725;

    for (let i = 0; i < trainStates.length; i++) {
      const tr = trainStates[i];

      if (tr.heroHoldTimer > 0) {
        tr.heroHoldTimer = Math.max(0, tr.heroHoldTimer - safeDt);
        tr.speed = 0;
      } else if (tr.heroBrakedThisFrame) {
        // Superhero braking controls speed this frame; advance gently at reduced speed
        tr.z += tr.dir * tr.speed * safeDt;
      } else if (tr.dwellTimer > 0) {
        tr.dwellTimer = Math.max(0, tr.dwellTimer - safeDt);
        tr.speed = 0;
      } else {
        // Find nearest upcoming unlocked station in current travel direction
        let distToNextStation = Infinity;
        let nextStation: MetroStation | null = null;
        for (let s = 0; s < activeStations.length; s++) {
          const st = activeStations[s];
          if (st.id === tr.lastStationId) continue;
          const dz = (st.z - tr.z) * tr.dir;
          if (dz >= -8 && dz < distToNextStation) {
            distToNextStation = dz;
            nextStation = st;
          }
        }

        if (nextStation && distToNextStation < 145) {
          // Smooth realistic Metro braking curve into the arched station platform
          const brakeTarget = Math.max(3.0, (distToNextStation / 145) * tr.maxSpeed);
          tr.speed += (brakeTarget - tr.speed) * Math.min(1, safeDt * 4.6);
          if (distToNextStation <= 4.5) {
            tr.z = nextStation.z;
            tr.speed = 0;
            tr.dwellTimer = 4.4; // Brief ~4.4s Metro station stop
            tr.lastStationId = nextStation.id;
            // Reverse cleanly at terminal unlocked stations
            if (tr.dir < 0 && nextStation.z <= minStZ + 10) {
              tr.dir = 1;
              tr.trackOffset = 2.6;
            } else if (tr.dir > 0 && nextStation.z >= maxStZ - 10) {
              tr.dir = -1;
              tr.trackOffset = -2.6;
            }
          }
        } else {
          // Brisk, realistic electric-traction acceleration up to ~80-90 km/h cruising speed
          tr.speed = Math.min(tr.maxSpeed, tr.speed + 16.5 * safeDt);
        }

        tr.z += tr.dir * tr.speed * safeDt;
      }

      tr.heroBrakedThisFrame = false;

      // Clamp cleanly within active corridor
      if (tr.z < minStZ - 20) {
        tr.z = minStZ;
        tr.dir = 1;
        tr.trackOffset = 2.6;
      } else if (tr.z > maxStZ + 20) {
        tr.z = maxStZ;
        tr.dir = -1;
        tr.trackOffset = -2.6;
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
  };

  // --- 10. Authentic Dhaka Buildings (Batched InstancedMesh — Single Source of Truth with Colliders!) ---
  const facadeMaterials: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 6; i++) {
    const texSet = createFacadeTextureSet(i, maxAnisotropy);
    trackTex(texSet.map);
    trackTex(texSet.emissiveMap);
    trackTex(texSet.bumpMap);
    trackTex(texSet.roughnessMap);
    const isGlass = i === 5;
    facadeMaterials.push(
      trackMat(
        new THREE.MeshStandardMaterial({
          map: texSet.map,
          emissive: new THREE.Color(0xf5b76e),
          emissiveMap: texSet.emissiveMap,
          emissiveIntensity: 0.14, // Dynamically tuned by applyLightingMood(preset)
          bumpMap: texSet.bumpMap,
          bumpScale: isGlass ? 0.14 : 0.32,
          roughnessMap: texSet.roughnessMap,
          roughness: 1.0, // Driven by roughnessMap: concrete ~0.82-0.91, recessed glass ~0.30-0.38
          metalness: isGlass ? 0.34 : 0.04,
        }),
      ),
    );
  }

  const roofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8e8a82, roughness: 0.90, metalness: 0.03 }));
  const curbMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xa9a399, roughness: 0.86, metalness: 0.03 }));
  const ledgeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb4aea4, roughness: 0.85, metalness: 0.04 }));
  const shopMaterials: THREE.MeshBasicMaterial[] = [];
  for (let s = 0; s < 6; s++) {
    const stex = trackTex(createShopfrontTexture(s, maxAnisotropy));
    shopMaterials.push(trackMat(new THREE.MeshBasicMaterial({ map: stex })));
  }

  // Reusable BoxGeometries with pre-scaled side-wall V UVs so 14-to-72 story Dhaka buildings
  // display crisp, non-stretched floor-by-floor windows with ZERO extra materials!
  const createTiledBoxGeo = (vRepeat: number): THREE.BoxGeometry => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    // BoxGeometry faces: 0:+X, 1:-X, 2:+Y(roof), 3:-Y(base), 4:+Z, 5:-Z (4 vertices each)
    for (const faceIdx of [0, 1, 4, 5]) {
      const base = faceIdx * 4;
      for (let k = 0; k < 4; k++) {
        uv.setY(base + k, uv.getY(base + k) * vRepeat);
      }
    }
    uv.needsUpdate = true;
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
  );

  // Bucket every single solid building by (paletteIndex 0..5, heightTier 0..3) for ultra-fast InstancedMesh rendering
  const buildingBuckets: BuildingBox[][][] = Array.from({ length: 6 }, () =>
    Array.from({ length: 4 }, () => []),
  );

  const blackTanks: Array<{ x: number; y: number; z: number; s: number }> = [];
  const blueTanks: Array<{ x: number; y: number; z: number; s: number }> = [];
  const stairHouses: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> = [];
  const acUnits: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  const antennas: Array<{ x: number; y: number; z: number; h: number }> = [];
  const curbTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  const ledgeTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];

  for (let i = 0; i < regularBuildings.length; i++) {
    const b = regularBuildings[i];
    const matIdx = b.style === 'glassTower' ? 5 : b.paletteIndex % 5;
    const tierIdx = b.height < 85 ? 0 : b.height < 135 ? 1 : b.height < 190 ? 2 : 3;
    buildingBuckets[matIdx][tierIdx].push(b);

    // True HOLLOW perimeter rooftop parapet walls (4 thin outer edge walls, leaving interior roof
    // deck 100% open & flat at exact y = b.height — zero boot clipping!)
    const curbThick = 0.62;
    const curbH = b.style === 'glassTower' ? 1.15 : 0.92;
    const curbY = b.height + curbH * 0.5;
    const halfW = b.width * 0.5 - curbThick * 0.5;
    const halfD = b.depth * 0.5 - curbThick * 0.5;
    curbTransforms.push(
      { x: b.x, y: curbY, z: b.z - halfD, sx: b.width, sy: curbH, sz: curbThick },
      { x: b.x, y: curbY, z: b.z + halfD, sx: b.width, sy: curbH, sz: curbThick },
      { x: b.x - halfW, y: curbY, z: b.z, sx: curbThick, sy: curbH, sz: Math.max(1, b.depth - curbThick * 2) },
      { x: b.x + halfW, y: curbY, z: b.z, sx: curbThick, sy: curbH, sz: Math.max(1, b.depth - curbThick * 2) },
    );

    // Subtle architectural floor-band ledges / cornice bands on medium & tall buildings
    if (b.height >= 70) {
      // Upper roof-line cornice collar
      ledgeTransforms.push({
        x: b.x,
        y: b.height - 0.5,
        z: b.z,
        sx: b.width + 0.72,
        sy: 0.72,
        sz: b.depth + 0.72,
      });
    }
    if (b.height >= 125) {
      // Mid-tower mechanical floor belt course
      const midY = Math.round(b.height * (0.48 + (i % 3) * 0.06));
      ledgeTransforms.push({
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
        blueTanks.push({ x: tx, y: b.height + 1.1, z: tz, s: 1.0 + (i % 2) * 0.25 });
      } else {
        blackTanks.push({ x: tx, y: b.height + 1.1, z: tz, s: 1.0 + (i % 3) * 0.18 });
      }
    }

    if (b.hasRoofHouse) {
      stairHouses.push({
        x: b.x - (i % 2 === 0 ? 1 : -1) * (b.width * 0.2),
        y: b.height + 1.65,
        z: b.z,
        w: Math.min(7.5, b.width * 0.34),
        h: 3.3,
        d: Math.min(7.0, b.depth * 0.32),
      });
    }

    // Rooftop AC chiller / HVAC units on commercial & tall buildings (skip spawn overlook rooftop!)
    if (b.id !== 'shewrapara-spawn-plaza' && (b.style !== 'residential' || i % 3 === 0)) {
      const ax = b.x + (i % 2 === 0 ? -1 : 1) * (b.width * 0.22);
      const az = b.z + (i % 2 === 0 ? 1 : -1) * (b.depth * 0.22);
      acUnits.push({
        x: ax,
        y: b.height + 0.65,
        z: az,
        sx: 2.2 + (i % 3) * 0.55,
        sy: 1.3,
        sz: 1.7 + (i % 2) * 0.45,
      });
    }

    // Slim rooftop telecom antennas / lightning spires on tall towers
    if (b.id !== 'shewrapara-spawn-plaza' && b.height >= 145 && i % 3 === 0) {
      antennas.push({
        x: b.x + (i % 2 === 0 ? 1 : -1) * (b.width * 0.18),
        y: b.height,
        z: b.z - (i % 2 === 0 ? 1 : -1) * (b.depth * 0.18),
        h: 7 + (i % 4) * 3.5,
      });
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
      staticGroup.add(sign);
    }
  }

  // Render every solid building via batched InstancedMesh (<= 24 draw calls for 1,000+ buildings!)
  // Subtle per-building tonal variation keeps adjacent facades natural and non-repetitive.
  const toneRand = seeded(48271);
  for (let mIdx = 0; mIdx < 6; mIdx++) {
    const wallMat = facadeMaterials[mIdx];
    const matArray = [wallMat, wallMat, roofMat, roofMat, wallMat, wallMat];
    for (let tIdx = 0; tIdx < 4; tIdx++) {
      const list = buildingBuckets[mIdx][tIdx];
      if (list.length === 0) continue;

      const im = new THREE.InstancedMesh(tierGeos[tIdx], matArray, list.length);
      im.castShadow = true;
      im.receiveShadow = true;

      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        // Exact roof deck top sits at precisely y = b.height (matches AABB collider 1:1!)
        dummy.position.set(b.x, b.height * 0.5, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(b.width, b.height, b.depth);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);

        // Subtle organic plaster/concrete tone shift (0.90..1.05) per building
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
      staticGroup.add(im);
    }
  }

  // Batched Rooftop Hollow Perimeter Parapet Walls (single InstancedMesh draw call!)
  if (curbTransforms.length > 0) {
    const curbIm = new THREE.InstancedMesh(unitBoxGeo, curbMat, curbTransforms.length);
    curbIm.receiveShadow = true;
    for (let i = 0; i < curbTransforms.length; i++) {
      const c = curbTransforms[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(c.sx, c.sy, c.sz);
      dummy.updateMatrix();
      curbIm.setMatrixAt(i, dummy.matrix);
    }
    curbIm.instanceMatrix.needsUpdate = true;
    staticGroup.add(curbIm);
  }

  // Batched Architectural Floor-Band Cornice Ledges
  if (ledgeTransforms.length > 0) {
    const ledgeIm = new THREE.InstancedMesh(unitBoxGeo, ledgeMat, ledgeTransforms.length);
    for (let i = 0; i < ledgeTransforms.length; i++) {
      const l = ledgeTransforms[i];
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(l.sx, l.sy, l.sz);
      dummy.updateMatrix();
      ledgeIm.setMatrixAt(i, dummy.matrix);
    }
    ledgeIm.instanceMatrix.needsUpdate = true;
    staticGroup.add(ledgeIm);
  }

  // Batched Rooftop Water Tanks, Stair/Elevator Penthouse Shafts, AC Units & Telecom Antennas
  const tankGeo = trackGeo(new THREE.CylinderGeometry(1.05, 1.1, 2.2, 10));
  const blackTankMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.62, metalness: 0.08 }));
  const blueTankMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x235e96, roughness: 0.58, metalness: 0.08 }));
  const acUnitMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7b828a, roughness: 0.65, metalness: 0.32 }));
  const antennaMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x565d68, roughness: 0.45, metalness: 0.72 }));

  if (blackTanks.length > 0) {
    const im = new THREE.InstancedMesh(tankGeo, blackTankMat, blackTanks.length);
    blackTanks.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    staticGroup.add(im);
  }
  if (blueTanks.length > 0) {
    const im = new THREE.InstancedMesh(tankGeo, blueTankMat, blueTanks.length);
    blueTanks.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(t.s, t.s, t.s);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    staticGroup.add(im);
  }
  if (stairHouses.length > 0) {
    const shMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xbdb5aa, roughness: 0.88, metalness: 0.03 }));
    const im = new THREE.InstancedMesh(unitBoxGeo, shMat, stairHouses.length);
    stairHouses.forEach((s, idx) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.w, s.h, s.d);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    staticGroup.add(im);
  }
  if (acUnits.length > 0) {
    const im = new THREE.InstancedMesh(unitBoxGeo, acUnitMat, acUnits.length);
    acUnits.forEach((a, idx) => {
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(a.sx, a.sy, a.sz);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    staticGroup.add(im);
  }
  if (antennas.length > 0) {
    const antennaGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.22, 1, 6));
    const im = new THREE.InstancedMesh(antennaGeo, antennaMat, antennas.length);
    antennas.forEach((a, idx) => {
      dummy.position.set(a.x, a.y + a.h * 0.5, a.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, a.h, 1);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    staticGroup.add(im);
  }

  // --- 11. Lush Low-Poly Dhaka Street & Park Trees + Streetlamps (InstancedMesh) ---
  const treeCount = 340;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 4.2, 6));
  const canopyGeo = trackGeo(new THREE.DodecahedronGeometry(3.4, 1));
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x573e2e, roughness: 0.92 }));
  const canopyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2f8540, roughness: 0.82 }));
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);

  const rand = seeded(903755);
  let tIdx = 0;
  // Trees lining Begum Rokeya Sarani sidewalks
  for (let z = -2300; z <= 2850 && tIdx < treeCount - 60; z += 44) {
    const nearStation = detailedStations.some((st) => Math.abs(z - st.z) < 65);
    if (nearStation) continue;
    const cx = getCorridorCenterX(z);
    for (const side of [-1, 1]) {
      const tx = cx + side * (21.0 + rand() * 1.4);
      const tz = z + (rand() - 0.5) * 8;
      const scale = 0.85 + rand() * 0.55;
      dummy.position.set(tx, 2.1 * scale, tz);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(tIdx, dummy.matrix);

      dummy.position.set(tx, 5.4 * scale, tz);
      dummy.scale.set(scale * 1.18, scale * 0.92, scale * 1.18);
      dummy.updateMatrix();
      canopyMesh.setMatrixAt(tIdx, dummy.matrix);
      tIdx++;
    }
  }
  // Trees around Agargaon / Taltola Lake Park
  for (let i = 0; i < 48 && tIdx < treeCount; i++) {
    const ang = (i / 48) * Math.PI * 2;
    const tx = AGARGAON_LAKE.centerX + Math.cos(ang) * (AGARGAON_LAKE.radiusX + 26 + rand() * 22);
    const tz = AGARGAON_LAKE.centerZ + Math.sin(ang) * (AGARGAON_LAKE.radiusZ + 26 + rand() * 22);
    const scale = 1.0 + rand() * 0.65;
    dummy.position.set(tx, 2.1 * scale, tz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(tIdx, dummy.matrix);

    dummy.position.set(tx, 5.6 * scale, tz);
    dummy.scale.set(scale * 1.25, scale * 0.95, scale * 1.25);
    dummy.updateMatrix();
    canopyMesh.setMatrixAt(tIdx, dummy.matrix);
    tIdx++;
  }
  trunkMesh.count = tIdx;
  canopyMesh.count = tIdx;
  trunkMesh.instanceMatrix.needsUpdate = true;
  canopyMesh.instanceMatrix.needsUpdate = true;
  staticGroup.add(trunkMesh, canopyMesh);

  // Streetlamps along Begum Rokeya Sarani
  const lampCount = 190;
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.2, 9.5, 6));
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.55, 8, 6));
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x464e59, roughness: 0.5, metalness: 0.6 }));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff0c4 }));
  const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
  const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, lampCount);

  let lIdx = 0;
  for (let z = -2300; z <= 2850 && lIdx < lampCount - 2; z += 56) {
    const cx = getCorridorCenterX(z);
    for (const side of [-1, 1]) {
      const lx = cx + side * 18.6;
      dummy.position.set(lx, 4.75, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleMesh.setMatrixAt(lIdx, dummy.matrix);

      dummy.position.set(lx - side * 1.2, 9.4, z);
      dummy.updateMatrix();
      bulbMesh.setMatrixAt(lIdx, dummy.matrix);
      lIdx++;
    }
  }
  poleMesh.count = lIdx;
  bulbMesh.count = lIdx;
  poleMesh.instanceMatrix.needsUpdate = true;
  bulbMesh.instanceMatrix.needsUpdate = true;
  staticGroup.add(poleMesh, bulbMesh);

  // Colorful Dhaka Sidewalk Street Stalls & Umbrellas (InstancedMesh, matching Reference Images 6 & 7!)
  const stallCount = 80;
  const umbrellaGeo = trackGeo(new THREE.ConeGeometry(1.75, 0.85, 8));
  const stallCartGeo = trackGeo(new THREE.BoxGeometry(1.4, 1.05, 2.0));
  const umbrellaMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }));
  const stallCartMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4b3c, roughness: 0.88 }));
  const umbrellaMesh = new THREE.InstancedMesh(umbrellaGeo, umbrellaMat, stallCount);
  const stallCartMesh = new THREE.InstancedMesh(stallCartGeo, stallCartMat, stallCount);
  const umbrellaColors = [0x9333ea, 0x2563eb, 0x16a34a, 0xdc2626, 0xea580c, 0x0ea5e9];

  let uIdx = 0;
  for (let z = -1900; z <= 2200 && uIdx < stallCount; z += 92) {
    const nearStation = detailedStations.some((st) => Math.abs(z - st.z) < 62);
    if (nearStation) continue;
    const cx = getCorridorCenterX(z);
    const side = uIdx % 2 === 0 ? -1 : 1;
    const sx = cx + side * 20.6;
    const sz = z + (rand() - 0.5) * 14;
    dummy.position.set(sx, 0.72, sz);
    dummy.rotation.set(0, rand() * 0.4, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stallCartMesh.setMatrixAt(uIdx, dummy.matrix);

    dummy.position.set(sx, 2.65, sz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.updateMatrix();
    umbrellaMesh.setMatrixAt(uIdx, dummy.matrix);
    colorTmp.setHex(umbrellaColors[uIdx % umbrellaColors.length]);
    umbrellaMesh.setColorAt(uIdx, colorTmp);
    uIdx++;
  }
  umbrellaMesh.count = uIdx;
  stallCartMesh.count = uIdx;
  umbrellaMesh.instanceMatrix.needsUpdate = true;
  if (umbrellaMesh.instanceColor) umbrellaMesh.instanceColor.needsUpdate = true;
  stallCartMesh.instanceMatrix.needsUpdate = true;
  staticGroup.add(umbrellaMesh, stallCartMesh);

  // Crisp Bengali/English Dhaka Billboards along Begum Rokeya Sarani (ANWAR CEMENT, Domino's Pizza, bKash, Bashundhara)
  const billboardGeo = trackGeo(new THREE.PlaneGeometry(18, 6.8));
  const billboardMats: THREE.MeshBasicMaterial[] = [];
  for (let bi = 0; bi < 4; bi++) {
    const bTex = trackTex(createDhakaBillboardTexture(bi, maxAnisotropy));
    billboardMats.push(trackMat(new THREE.MeshBasicMaterial({ map: bTex, side: THREE.DoubleSide })));
  }
  const avenueBuildings = regularBuildings.filter((b) => b.hasShopfront && b.id !== 'shewrapara-spawn-plaza');
  for (let i = 0; i < avenueBuildings.length && i < 28; i += 2) {
    const b = avenueBuildings[i];
    const corridorX = getCorridorCenterX(b.z);
    const faceEast = b.x < corridorX;
    const bb = new THREE.Mesh(billboardGeo, billboardMats[(i / 2) % billboardMats.length]);
    bb.position.set(
      b.x + (faceEast ? b.width * 0.5 + 0.35 : -b.width * 0.5 - 0.35),
      Math.min(b.height - 6, 22 + (i % 3) * 8),
      b.z,
    );
    bb.rotation.y = faceEast ? Math.PI / 2 : -Math.PI / 2;
    staticGroup.add(bb);
  }

  // --- 12. Atmospheric Distant Horizon Silhouettes STRICTLY OUTSIDE Active Playable Boundary ---
  // Scaled dynamically with unlockedRadiusM so fog-tinted horizon silhouettes NEVER enter the playable circle!
  const shadowGroup = new THREE.Group();
  const shadowMax = 420;
  const shadowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8ea4ba,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.62,
    }),
  );
  const shadowMesh = new THREE.InstancedMesh(unitBoxGeo, shadowMat, shadowMax);
  let shIdx = 0;
  for (let i = 0; i < shadowMax; i++) {
    const angle = (i / shadowMax) * Math.PI * 2 + (rand() - 0.5) * 0.04;
    // Normalized around DHAKA_LEVEL0_RADIUS_M so scaling shadowGroup keeps all silhouettes outside boundary!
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
    shadowMesh.setMatrixAt(shIdx++, dummy.matrix);
  }
  shadowMesh.instanceMatrix.needsUpdate = true;
  shadowGroup.add(shadowMesh);
  group.add(shadowGroup);

  // --- 13. Drifting Low-Poly Puffy White Clouds (high above the 60–70 story skyline) ---
  const cloudGroup = new THREE.Group();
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

  // Freeze all static world matrices once for 60 FPS CPU performance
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

  const applyLightingMood = (preset: SkyPreset): void => {
    for (let i = 0; i < facadeMaterials.length; i++) {
      facadeMaterials[i].emissiveIntensity = preset.windowGlow * (i === 5 ? 0.88 : 1.0);
    }
    trainWinMat.emissiveIntensity = preset.isNight ? 1.15 : preset.id === 'sunset' ? 0.68 : 0.2;
    stationGlassMat.emissiveIntensity = preset.isNight ? 0.85 : preset.id === 'sunset' ? 0.42 : 0.14;
    bulbMat.color.setHex(preset.isNight ? 0xffe28a : preset.id === 'sunset' ? 0xffd280 : 0xdde3ea);
    cloudMat.color.setHex(preset.isNight ? 0x1e2c4d : preset.id === 'sunset' ? 0xffcfb3 : 0xffffff);
    cloudMat.opacity = preset.isNight ? 0.25 : 0.88;
    shadowMat.color.set(preset.fogColor);
  };

  return {
    group,
    updateMetroTrains,
    getTrainWorldPositions: () => trainSamples,
    getTrainColliders: () => trainColliders,
    getLiveTrainMapPoints: () => liveTrainMapPoints,
    applyTrainBraking,
    setBoundaryIntensity,
    setUnlockedRadius,
    applyLightingMood,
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
