import * as THREE from 'three';
import { PLAYER_SAFETY_BUBBLE_M } from './chunkStreaming';
import { getCorridorCenterX, getCorridorTangentYaw } from './courses';
import { createRadialAoTexture, type DhakaPbrTextureSet } from './pbrTextures';
import type { SkyEnvironmentMode } from './skyEnvironment';
import type { GraphicsQuality, VehicleCollider } from './types';
import {
  createVolumetricBeamGeometry,
  createVolumetricBeamMaterial,
  getVolumetricMoodProfile,
  getVolumetricQualityFlags,
} from './volumetricLight';

interface MovingVehicle {
  id: string;
  kind: 'bus' | 'cng' | 'car' | 'rickshaw' | 'bike';
  slotIndex: number;
  z: number;
  laneOffset: number; // Left-hand traffic in Bangladesh: West (-X) = Northbound (-Z), East (+X) = Southbound (+Z)
  direction: -1 | 1;
  speed: number;
  baseSpeed: number;
  heroHoldTimer: number;
  heroBrakedThisFrame: boolean;
  heroPushVelZ: number;
  stopRewarded: boolean;
  length: number;
  width: number;
  height: number;
  visuallyCulled: boolean;
}

export interface TrafficCullOptions {
  playerX: number;
  drawRadiusM: number;
  frustum?: THREE.Frustum;
}

export interface DhakaTrafficSystem {
  group: THREE.Group;
  update: (playerZ: number, dt: number, cull?: TrafficCullOptions) => void;
  getActiveVehicleColliders: () => VehicleCollider[];
  applyVehicleBraking: (
    vehicleId: string,
    decel: number,
    dt: number,
    holdStopped?: boolean,
    pushVelZ?: number,
  ) => { stoppedNow: boolean; speed: number };
  setQuality: (quality: GraphicsQuality) => void;
  setLightingMood: (mood: boolean | SkyEnvironmentMode) => void;
  dispose: () => void;
}

const MAX_BUSES = 20;
const MAX_CNGS = 30;
const MAX_CARS = 32;
const MAX_RICKSHAWS = 24;
const MAX_BIKES = 22;
const MAX_PARKED = 36;
const TOTAL_LIT_VEHICLES = MAX_BUSES + MAX_CNGS + MAX_CARS + MAX_BIKES;

/**
 * Builds lively, 60-FPS InstancedMesh Bangladeshi street traffic along Begum Rokeya Sarani:
 * - Colorful Dhaka commuter buses (red, green, orange, blue)
 * - Iconic emerald-green CNG auto-rickshaws
 * - Colorful hooded Dhaka pedal rickshaws along the outer curb lanes
 * - Private sedans & nimble Dhaka motorcycles
 * - Headlights & brake lights that brighten dynamically at Sunset & Night
 */
export function createDhakaTrafficSystem(pbr?: DhakaPbrTextureSet): DhakaTrafficSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const dummy = new THREE.Object3D();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const colorTmp = new THREE.Color();

  // --- 1. Dhaka City Buses ---
  const busGeo = new THREE.BoxGeometry(2.55, 2.95, 10.4);
  const busMat = new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0.22, envMapIntensity: 1.0 });
  const busMesh = new THREE.InstancedMesh(busGeo, busMat, MAX_BUSES);
  const busColors = [0x1c75bc, 0xd93829, 0xe87a24, 0x16804a, 0x2268a8, 0xc92a42];
  for (let i = 0; i < MAX_BUSES; i++) {
    colorTmp.setHex(busColors[i % busColors.length]);
    busMesh.setColorAt(i, colorTmp);
  }
  if (busMesh.instanceColor) busMesh.instanceColor.needsUpdate = true;
  busMesh.castShadow = true;
  busMesh.receiveShadow = true;
  busMesh.frustumCulled = false;
  group.add(busMesh);

  const busWinGeo = new THREE.BoxGeometry(2.62, 1.02, 9.4);
  const busWinMat = new THREE.MeshStandardMaterial({
    color: 0x1d2b3a,
    emissive: 0xffd28a,
    emissiveIntensity: 0.14,
    roughness: 0.16,
    metalness: 0.52,
    envMapIntensity: 1.15,
  });
  const busWinMesh = new THREE.InstancedMesh(busWinGeo, busWinMat, MAX_BUSES);
  busWinMesh.frustumCulled = false;
  group.add(busWinMesh);

  // --- 2. Iconic Dhaka Green CNG Auto-Rickshaws ---
  const cngGeo = new THREE.BoxGeometry(1.48, 1.55, 2.85);
  const cngMat = new THREE.MeshStandardMaterial({ color: 0x16934f, roughness: 0.26, metalness: 0.24, envMapIntensity: 1.0 });
  const cngMesh = new THREE.InstancedMesh(cngGeo, cngMat, MAX_CNGS);
  for (let i = 0; i < MAX_CNGS; i++) {
    colorTmp.setHex(i % 4 === 0 ? 0x1ca35a : 0x128243);
    cngMesh.setColorAt(i, colorTmp);
  }
  if (cngMesh.instanceColor) cngMesh.instanceColor.needsUpdate = true;
  cngMesh.castShadow = true;
  cngMesh.receiveShadow = true;
  cngMesh.frustumCulled = false;
  group.add(cngMesh);

  const cngRoofGeo = new THREE.BoxGeometry(1.52, 0.36, 2.25);
  const cngRoofMat = new THREE.MeshStandardMaterial({ color: 0x1d2622, roughness: 0.88, metalness: 0.04, envMapIntensity: 0.25 });
  const cngRoofMesh = new THREE.InstancedMesh(cngRoofGeo, cngRoofMat, MAX_CNGS);
  cngRoofMesh.castShadow = true;
  cngRoofMesh.receiveShadow = true;
  cngRoofMesh.frustumCulled = false;
  group.add(cngRoofMesh);

  // --- 3. Colorful Hooded Dhaka Pedal Rickshaws (Outer Slow Lanes) ---
  const rickBaseGeo = new THREE.BoxGeometry(1.15, 0.82, 2.15);
  const rickBaseMat = new THREE.MeshStandardMaterial({ color: 0x222730, roughness: 0.86, metalness: 0.08, envMapIntensity: 0.25 });
  const rickBaseMesh = new THREE.InstancedMesh(rickBaseGeo, rickBaseMat, MAX_RICKSHAWS);
  rickBaseMesh.castShadow = true;
  rickBaseMesh.receiveShadow = true;
  rickBaseMesh.frustumCulled = false;
  group.add(rickBaseMesh);

  const rickHoodGeo = new THREE.BoxGeometry(1.22, 0.92, 1.18);
  const rickHoodMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.04, envMapIntensity: 0.35 });
  const rickHoodMesh = new THREE.InstancedMesh(rickHoodGeo, rickHoodMat, MAX_RICKSHAWS);
  const rickColors = [0xe63946, 0xf59e0b, 0x2563eb, 0x10b981, 0xec4899, 0x8b5cf6];
  for (let i = 0; i < MAX_RICKSHAWS; i++) {
    colorTmp.setHex(rickColors[i % rickColors.length]);
    rickHoodMesh.setColorAt(i, colorTmp);
  }
  if (rickHoodMesh.instanceColor) rickHoodMesh.instanceColor.needsUpdate = true;
  rickHoodMesh.castShadow = true;
  rickHoodMesh.receiveShadow = true;
  rickHoodMesh.frustumCulled = false;
  group.add(rickHoodMesh);

  // --- 4. Dhaka Motorcycles ---
  const bikeGeo = new THREE.BoxGeometry(0.68, 1.18, 2.05);
  const bikeMat = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.48, envMapIntensity: 1.0 });
  const bikeMesh = new THREE.InstancedMesh(bikeGeo, bikeMat, MAX_BIKES);
  const bikeColors = [0xdc2626, 0x1e293b, 0x0284c7, 0xf8fafc, 0x111827];
  for (let i = 0; i < MAX_BIKES; i++) {
    colorTmp.setHex(bikeColors[i % bikeColors.length]);
    bikeMesh.setColorAt(i, colorTmp);
  }
  if (bikeMesh.instanceColor) bikeMesh.instanceColor.needsUpdate = true;
  bikeMesh.castShadow = true;
  bikeMesh.receiveShadow = true;
  bikeMesh.frustumCulled = false;
  group.add(bikeMesh);

  // --- 5. Urban Sedans / Private Cars (moving + parked) ---
  const carGeo = new THREE.BoxGeometry(1.88, 1.12, 4.45);
  const carMat = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.46, envMapIntensity: 1.05 });
  const carMesh = new THREE.InstancedMesh(carGeo, carMat, MAX_CARS + MAX_PARKED);
  const carColors = [0xeef2f6, 0xb8c4d0, 0x3b4859, 0x992b32, 0x264873, 0xd4b678, 0x262933];
  for (let i = 0; i < MAX_CARS + MAX_PARKED; i++) {
    colorTmp.setHex(carColors[i % carColors.length]);
    carMesh.setColorAt(i, colorTmp);
  }
  if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
  carMesh.castShadow = true;
  carMesh.receiveShadow = true;
  carMesh.frustumCulled = false;
  group.add(carMesh);

  const carCabinGeo = new THREE.BoxGeometry(1.56, 0.62, 2.25);
  const carCabinMat = new THREE.MeshStandardMaterial({ color: 0x1e2838, roughness: 0.14, metalness: 0.62, envMapIntensity: 1.15 });
  const carCabinMesh = new THREE.InstancedMesh(carCabinGeo, carCabinMat, MAX_CARS + MAX_PARKED);
  carCabinMesh.castShadow = true;
  carCabinMesh.receiveShadow = true;
  carCabinMesh.frustumCulled = false;
  group.add(carCabinMesh);

  // --- 6. Headlights & Red Brake/Taillights ---
  const lightGeo = new THREE.BoxGeometry(1.32, 0.24, 0.16);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff5cc });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a38 });
  const headlightMesh = new THREE.InstancedMesh(lightGeo, headMat, TOTAL_LIT_VEHICLES);
  const taillightMesh = new THREE.InstancedMesh(lightGeo, tailMat, TOTAL_LIT_VEHICLES);
  headlightMesh.frustumCulled = false;
  taillightMesh.frustumCulled = false;
  group.add(headlightMesh, taillightMesh);

  // --- 6b. Instanced Volumetric Headlight Cones (< 180m in Sunset & Night on High quality; 0 extra lights!) ---
  const MAX_HEADLIGHT_BEAM_DIST_SQ = 180 * 180;
  const trafficBeamGeo = createVolumetricBeamGeometry(0.16, 1.75, 14.5, 12, 'z');
  const trafficBeamMat = createVolumetricBeamMaterial({
    color: 0xffe19c,
    opacity: 0.34,
    intensity: 0.0,
    edgePower: 1.6,
    lengthPower: 1.75,
    sourceFade: 0.03,
    nearFadeStart: 1.0,
    nearFadeEnd: 4.5,
  });
  const trafficBeamMesh = new THREE.InstancedMesh(
    trafficBeamGeo,
    trafficBeamMat,
    TOTAL_LIT_VEHICLES * 2,
  );
  trafficBeamMesh.frustumCulled = false;
  trafficBeamMesh.renderOrder = 9;
  trafficBeamMesh.visible = false;
  for (let i = 0; i < TOTAL_LIT_VEHICLES * 2; i++) {
    trafficBeamMesh.setMatrixAt(i, zeroMat);
  }
  trafficBeamMesh.instanceMatrix.needsUpdate = true;
  group.add(trafficBeamMesh);

  // --- 7. Zero-Lag Pooled Under-Vehicle Contact AO Discs (moving + parked) ---
  const TOTAL_AO_SLOTS = MAX_BUSES + MAX_CNGS + MAX_CARS + MAX_RICKSHAWS + MAX_BIKES + MAX_PARKED;
  const ownsAoTex = !pbr;
  const vehicleAoTex = pbr ? pbr.radialAoMap : createRadialAoTexture(64);
  const vehicleAoGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const vehicleAoMat = new THREE.MeshBasicMaterial({
    map: vehicleAoTex,
    transparent: true,
    opacity: 0.80,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const vehicleAoMesh = new THREE.InstancedMesh(vehicleAoGeo, vehicleAoMat, TOTAL_AO_SLOTS);
  vehicleAoMesh.frustumCulled = false;
  group.add(vehicleAoMesh);

  disposables.push(
    busGeo,
    busMat,
    busWinGeo,
    busWinMat,
    cngGeo,
    cngMat,
    cngRoofGeo,
    cngRoofMat,
    rickBaseGeo,
    rickBaseMat,
    rickHoodGeo,
    rickHoodMat,
    bikeGeo,
    bikeMat,
    carGeo,
    carMat,
    carCabinGeo,
    carCabinMat,
    lightGeo,
    headMat,
    tailMat,
    trafficBeamGeo,
    trafficBeamMat,
    vehicleAoGeo,
    vehicleAoMat,
  );
  if (ownsAoTex) disposables.push(vehicleAoTex);

  const vehicles: MovingVehicle[] = [];
  const laneOffsetsWest = [-5.8, -9.8, -13.6]; // Northbound (-Z)
  const laneOffsetsEast = [5.8, 9.8, 13.6]; // Southbound (+Z)
  const initSpan = 960;

  const pushVehicle = (
    v: Omit<
      MovingVehicle,
      'id' | 'baseSpeed' | 'heroHoldTimer' | 'heroBrakedThisFrame' | 'heroPushVelZ' | 'stopRewarded' | 'visuallyCulled'
    >,
  ) => {
    vehicles.push({
      ...v,
      id: `${v.kind}-${v.slotIndex}`,
      baseSpeed: v.speed,
      heroHoldTimer: 0,
      heroBrakedThisFrame: false,
      heroPushVelZ: 0,
      stopRewarded: false,
      visuallyCulled: false,
    });
  };

  for (let i = 0; i < MAX_BUSES; i++) {
    const dir: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const laneIdx = i % 2 === 0 ? 1 : 2;
    pushVehicle({
      kind: 'bus',
      slotIndex: i,
      z: (i / MAX_BUSES - 0.5) * initSpan,
      laneOffset: dir < 0 ? laneOffsetsWest[laneIdx] : laneOffsetsEast[laneIdx],
      direction: dir,
      speed: 10.8 + (i % 4) * 2.1,
      length: 10.4,
      width: 2.55,
      height: 2.95,
    });
  }

  for (let i = 0; i < MAX_CNGS; i++) {
    const dir: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const laneIdx = i % 3;
    pushVehicle({
      kind: 'cng',
      slotIndex: i,
      z: (i / MAX_CNGS - 0.5) * initSpan + 14,
      laneOffset: (dir < 0 ? laneOffsetsWest[laneIdx] : laneOffsetsEast[laneIdx]) + ((i % 3) - 1) * 0.45,
      direction: dir,
      speed: 13.2 + (i % 5) * 1.8,
      length: 2.85,
      width: 1.48,
      height: 1.55,
    });
  }

  for (let i = 0; i < MAX_CARS; i++) {
    const dir: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const laneIdx = i % 2;
    pushVehicle({
      kind: 'car',
      slotIndex: i,
      z: (i / MAX_CARS - 0.5) * initSpan - 9,
      laneOffset: dir < 0 ? laneOffsetsWest[laneIdx] : laneOffsetsEast[laneIdx],
      direction: dir,
      speed: 16.0 + (i % 5) * 2.3,
      length: 4.45,
      width: 1.88,
      height: 1.12,
    });
  }

  for (let i = 0; i < MAX_RICKSHAWS; i++) {
    const dir: -1 | 1 = i % 2 === 0 ? -1 : 1;
    pushVehicle({
      kind: 'rickshaw',
      slotIndex: i,
      z: (i / MAX_RICKSHAWS - 0.5) * initSpan + 22,
      laneOffset: dir < 0 ? -15.4 : 15.4,
      direction: dir,
      speed: 4.6 + (i % 3) * 1.1,
      length: 2.15,
      width: 1.15,
      height: 1.65,
    });
  }

  for (let i = 0; i < MAX_BIKES; i++) {
    const dir: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const laneIdx = i % 2;
    pushVehicle({
      kind: 'bike',
      slotIndex: i,
      z: (i / MAX_BIKES - 0.5) * initSpan - 18,
      laneOffset: (dir < 0 ? laneOffsetsWest[laneIdx] : laneOffsetsEast[laneIdx]) + (i % 2 === 0 ? 1.1 : -1.1),
      direction: dir,
      speed: 18.5 + (i % 4) * 2.4,
      length: 2.05,
      width: 0.68,
      height: 1.18,
    });
  }

  // Static parked roadside vehicles lining Begum Rokeya Sarani curbs (+ contact AO pads)
  for (let i = 0; i < MAX_PARKED; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -1050 + i * 58 + (i % 3) * 7;
    const cx = getCorridorCenterX(z);
    const yaw = getCorridorTangentYaw(z);
    const x = cx + side * 16.9;

    dummy.position.set(x, 0.62, z);
    dummy.rotation.set(0, yaw + (side < 0 ? Math.PI : 0), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    carMesh.setMatrixAt(MAX_CARS + i, dummy.matrix);

    dummy.position.set(x, 1.38, z);
    dummy.updateMatrix();
    carCabinMesh.setMatrixAt(MAX_CARS + i, dummy.matrix);

    dummy.position.set(x, 0.066, z);
    dummy.scale.set(2.8, 1, 5.6);
    dummy.updateMatrix();
    vehicleAoMesh.setMatrixAt(vehicles.length + i, dummy.matrix);
  }

  let activeRatio = 1.0;

  // Pre-allocated collider pool (zero per-frame GC allocations)
  const colliderPool: VehicleCollider[] = vehicles.map((v) => ({
    id: v.id,
    kind: v.kind,
    x: 0,
    y: v.height * 0.5,
    z: v.z,
    halfW: v.width * 0.5,
    halfH: v.height * 0.5,
    halfL: v.length * 0.5,
    vx: 0,
    vz: 0,
    speed: v.speed,
  }));
  const activeColliders: VehicleCollider[] = [];

  const applyVehicleBraking = (
    vehicleId: string,
    decel: number,
    dt: number,
    holdStopped = true,
    pushVelZ = 0,
  ): { stoppedNow: boolean; speed: number } => {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (v.id !== vehicleId) continue;
      v.heroBrakedThisFrame = true;
      v.speed = Math.max(0, v.speed - decel * dt);
      if (v.speed <= 0.35) {
        v.speed = 0;
        if (holdStopped) {
          v.heroHoldTimer = 3.0;
        }
        if (Math.abs(pushVelZ) > 0.1) {
          v.heroPushVelZ = pushVelZ;
        }
        const stoppedNow = !v.stopRewarded;
        v.stopRewarded = true;
        return { stoppedNow, speed: 0 };
      }
      return { stoppedNow: false, speed: v.speed };
    }
    return { stoppedNow: false, speed: 0 };
  };

  let currentQuality: GraphicsQuality = 'high';
  let currentMood: SkyEnvironmentMode = 'day';

  const syncTrafficVolumetricBeams = (): void => {
    const flags = getVolumetricQualityFlags(currentQuality);
    const profile = getVolumetricMoodProfile(currentMood);
    const visible = flags.traffic && profile.trafficIntensity > 0.01;
    trafficBeamMat.uniforms.uColor.value.setHex(profile.trafficColor);
    trafficBeamMat.uniforms.uIntensity.value = visible ? profile.trafficIntensity : 0;
    trafficBeamMesh.visible = visible;
  };

  const setQuality = (quality: GraphicsQuality): void => {
    currentQuality = quality;
    activeRatio = quality === 'high' ? 1.0 : quality === 'medium' ? 0.65 : 0.35;
    vehicleAoMesh.visible = quality !== 'low';
    syncTrafficVolumetricBeams();
  };

  const setLightingMood = (mood: boolean | SkyEnvironmentMode): void => {
    const resolvedMood: SkyEnvironmentMode =
      typeof mood === 'boolean' ? (mood ? 'sunset' : 'day') : mood;
    currentMood = resolvedMood;
    const isNightOrSunset = resolvedMood === 'night' || resolvedMood === 'sunset';
    busWinMat.emissiveIntensity = isNightOrSunset ? 0.65 : 0.1;
    headMat.color.setHex(isNightOrSunset ? 0xfff8d6 : 0xe8e4d4);
    tailMat.color.setHex(isNightOrSunset ? 0xff2634 : 0xb8242e);
    syncTrafficVolumetricBeams();
  };

  const _cullSphere = new THREE.Sphere(new THREE.Vector3(), 6.5);

  const hideVehicleSlot = (
    v: MovingVehicle,
    vehicleIndex: number,
    hasLights: boolean,
    litIdx: number,
  ): void => {
    if (v.kind === 'bus') {
      busMesh.setMatrixAt(v.slotIndex, zeroMat);
      busWinMesh.setMatrixAt(v.slotIndex, zeroMat);
    } else if (v.kind === 'cng') {
      cngMesh.setMatrixAt(v.slotIndex, zeroMat);
      cngRoofMesh.setMatrixAt(v.slotIndex, zeroMat);
    } else if (v.kind === 'rickshaw') {
      rickBaseMesh.setMatrixAt(v.slotIndex, zeroMat);
      rickHoodMesh.setMatrixAt(v.slotIndex, zeroMat);
    } else if (v.kind === 'bike') {
      bikeMesh.setMatrixAt(v.slotIndex, zeroMat);
    } else {
      carMesh.setMatrixAt(v.slotIndex, zeroMat);
      carCabinMesh.setMatrixAt(v.slotIndex, zeroMat);
    }
    vehicleAoMesh.setMatrixAt(vehicleIndex, zeroMat);
    if (hasLights) {
      headlightMesh.setMatrixAt(litIdx, zeroMat);
      taillightMesh.setMatrixAt(litIdx, zeroMat);
      trafficBeamMesh.setMatrixAt(litIdx * 2, zeroMat);
      trafficBeamMesh.setMatrixAt(litIdx * 2 + 1, zeroMat);
    }
  };

  const update = (playerZ: number, dt: number, cull?: TrafficCullOptions): void => {
    const clampedZ = Math.max(-3400, Math.min(3900, playerZ));
    const drawRadiusM = cull ? Math.max(240, cull.drawRadiusM) : 480;
    const halfWindow = Math.min(480, Math.round(drawRadiusM * 0.85));
    const drawRadiusSq = drawRadiusM * drawRadiusM;
    const safetyBubbleSq = PLAYER_SAFETY_BUBBLE_M * PLAYER_SAFETY_BUBBLE_M;
    const playerX = cull ? cull.playerX : getCorridorCenterX(playerZ);
    const frustum = cull?.frustum;
    activeColliders.length = 0;

    let litIdx = 0;
    const maxBusActive = Math.floor(MAX_BUSES * activeRatio);
    const maxCngActive = Math.floor(MAX_CNGS * activeRatio);
    const maxCarActive = Math.floor(MAX_CARS * activeRatio);
    const maxRickActive = Math.floor(MAX_RICKSHAWS * activeRatio);
    const maxBikeActive = Math.floor(MAX_BIKES * activeRatio);

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const active =
        (v.kind === 'bus' && v.slotIndex < maxBusActive) ||
        (v.kind === 'cng' && v.slotIndex < maxCngActive) ||
        (v.kind === 'car' && v.slotIndex < maxCarActive) ||
        (v.kind === 'rickshaw' && v.slotIndex < maxRickActive) ||
        (v.kind === 'bike' && v.slotIndex < maxBikeActive);

      const hasLights = v.kind !== 'rickshaw';

      if (!active) {
        if (!v.visuallyCulled) {
          hideVehicleSlot(v, i, hasLights, litIdx);
          v.visuallyCulled = true;
        }
        if (hasLights) litIdx++;
        continue;
      }

      if (v.heroBrakedThisFrame) {
        // Actively braced or pushed by player: stay stopped at 0, push if W held, or creep down under braking
        if (Math.abs(v.heroPushVelZ) > 0.1) {
          v.speed = 0;
          v.z += v.heroPushVelZ * dt;
        } else if (v.speed <= 0.05) {
          v.speed = 0;
        } else {
          v.z += v.direction * v.speed * dt;
        }
      } else if (v.heroHoldTimer > 0) {
        v.heroHoldTimer = Math.max(0, v.heroHoldTimer - dt);
        v.speed = 0;
      } else {
        if (v.speed < v.baseSpeed) {
          v.speed = Math.min(v.baseSpeed, v.speed + 7.5 * dt);
          if (v.speed > v.baseSpeed * 0.45) {
            v.stopRewarded = false;
          }
        }
        v.z += v.direction * v.speed * dt;
      }
      v.heroBrakedThisFrame = false;
      v.heroPushVelZ = 0;

      if (v.z < clampedZ - halfWindow) v.z += halfWindow * 2;
      if (v.z > clampedZ + halfWindow) v.z -= halfWindow * 2;

      const cx = getCorridorCenterX(v.z);
      const x = cx + v.laneOffset;
      const dxP = x - playerX;
      const dzP = v.z - playerZ;
      const distSqP = dxP * dxP + dzP * dzP;

      // Always update colliders inside safety bubble (and nearby 140m) so stopping/dodging never misses
      const tangentYaw = getCorridorTangentYaw(v.z);
      const heading = v.direction > 0 ? tangentYaw : tangentYaw + Math.PI;
      const sinH = Math.sin(heading);
      const cosH = Math.cos(heading);

      if (distSqP <= 150 * 150) {
        const col = colliderPool[i];
        col.x = x;
        col.y = v.height * 0.5;
        col.z = v.z;
        col.vx = sinH * v.speed;
        col.vz = cosH * v.speed;
        col.speed = v.speed;
        col.dirX = sinH;
        col.dirZ = cosH;
        activeColliders.push(col);
      }

      // Skip visual matrix updates for traffic outside draw radius OR behind camera & > 95m from Spider-Man
      let shouldCullVisual = distSqP > drawRadiusSq;
      if (!shouldCullVisual && frustum && distSqP > safetyBubbleSq) {
        _cullSphere.center.set(x, v.height * 0.5, v.z);
        _cullSphere.radius = Math.max(4.5, v.length * 0.65);
        if (!frustum.intersectsSphere(_cullSphere)) {
          shouldCullVisual = true;
        }
      }

      if (shouldCullVisual) {
        if (!v.visuallyCulled) {
          hideVehicleSlot(v, i, hasLights, litIdx);
          v.visuallyCulled = true;
        }
        if (hasLights) litIdx++;
        continue;
      }
      v.visuallyCulled = false;

      if (v.kind === 'bus') {
        dummy.position.set(x, 1.72, v.z);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        busMesh.setMatrixAt(v.slotIndex, dummy.matrix);

        dummy.position.set(x, 2.25, v.z);
        dummy.updateMatrix();
        busWinMesh.setMatrixAt(v.slotIndex, dummy.matrix);
      } else if (v.kind === 'cng') {
        dummy.position.set(x, 0.92, v.z);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cngMesh.setMatrixAt(v.slotIndex, dummy.matrix);

        dummy.position.set(x, 1.82, v.z);
        dummy.updateMatrix();
        cngRoofMesh.setMatrixAt(v.slotIndex, dummy.matrix);
      } else if (v.kind === 'rickshaw') {
        dummy.position.set(x, 0.56, v.z);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rickBaseMesh.setMatrixAt(v.slotIndex, dummy.matrix);

        dummy.position.set(x - sinH * 0.35, 1.38, v.z - cosH * 0.35);
        dummy.updateMatrix();
        rickHoodMesh.setMatrixAt(v.slotIndex, dummy.matrix);
      } else if (v.kind === 'bike') {
        dummy.position.set(x, 0.72, v.z);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bikeMesh.setMatrixAt(v.slotIndex, dummy.matrix);
      } else {
        dummy.position.set(x, 0.62, v.z);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        carMesh.setMatrixAt(v.slotIndex, dummy.matrix);

        dummy.position.set(x, 1.38, v.z);
        dummy.updateMatrix();
        carCabinMesh.setMatrixAt(v.slotIndex, dummy.matrix);
      }

      // Ground-contact AO shadow disc directly beneath moving vehicle (zero allocations)
      dummy.position.set(x, 0.066, v.z);
      dummy.rotation.set(0, heading, 0);
      dummy.scale.set(v.width * 1.48, 1, v.length * 1.26);
      dummy.updateMatrix();
      vehicleAoMesh.setMatrixAt(i, dummy.matrix);

      if (hasLights) {
        const halfLen = v.length * 0.5 + 0.05;
        const lightY = v.kind === 'bus' ? 0.95 : 0.68;
        const lightScaleX =
          v.kind === 'bus' ? 1.35 : v.kind === 'cng' ? 0.68 : v.kind === 'bike' ? 0.32 : 1.0;

        const frontX = x + sinH * halfLen;
        const frontZ = v.z + cosH * halfLen;
        dummy.position.set(frontX, lightY, frontZ);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.set(lightScaleX, 1, 1);
        dummy.updateMatrix();
        headlightMesh.setMatrixAt(litIdx, dummy.matrix);

        dummy.position.set(x - sinH * halfLen, lightY, v.z - cosH * halfLen);
        dummy.updateMatrix();
        taillightMesh.setMatrixAt(litIdx, dummy.matrix);

        if (trafficBeamMesh.visible) {
          const beamSlotA = litIdx * 2;
          const beamSlotB = beamSlotA + 1;
          if (distSqP <= MAX_HEADLIGHT_BEAM_DIST_SQ) {
            const beamScaleR = v.kind === 'bus' ? 1.15 : v.kind === 'cng' ? 0.84 : v.kind === 'bike' ? 0.78 : 1.0;
            const beamScaleLen = v.kind === 'bus' ? 1.24 : v.kind === 'cng' ? 0.86 : v.kind === 'bike' ? 0.80 : 1.0;
            if (v.kind === 'bike') {
              dummy.position.set(frontX, lightY, frontZ);
              dummy.rotation.set(0.08, heading, 0);
              dummy.scale.set(beamScaleR, beamScaleR, beamScaleLen);
              dummy.updateMatrix();
              trafficBeamMesh.setMatrixAt(beamSlotA, dummy.matrix);
              trafficBeamMesh.setMatrixAt(beamSlotB, zeroMat);
            } else {
              const lateral = v.width * 0.34;
              const rightX = cosH * lateral;
              const rightZ = -sinH * lateral;
              dummy.rotation.set(0.08, heading, 0);
              dummy.scale.set(beamScaleR, beamScaleR, beamScaleLen);

              dummy.position.set(frontX - rightX, lightY, frontZ - rightZ);
              dummy.updateMatrix();
              trafficBeamMesh.setMatrixAt(beamSlotA, dummy.matrix);

              dummy.position.set(frontX + rightX, lightY, frontZ + rightZ);
              dummy.updateMatrix();
              trafficBeamMesh.setMatrixAt(beamSlotB, dummy.matrix);
            }
          } else {
            trafficBeamMesh.setMatrixAt(beamSlotA, zeroMat);
            trafficBeamMesh.setMatrixAt(beamSlotB, zeroMat);
          }
        }
        litIdx++;
      }
    }

    if (trafficBeamMesh.visible) {
      trafficBeamMat.uniforms.uTime.value += Math.min(Math.max(dt, 0), 0.05);
      trafficBeamMesh.instanceMatrix.needsUpdate = true;
    }

    busMesh.instanceMatrix.needsUpdate = true;
    busWinMesh.instanceMatrix.needsUpdate = true;
    cngMesh.instanceMatrix.needsUpdate = true;
    cngRoofMesh.instanceMatrix.needsUpdate = true;
    rickBaseMesh.instanceMatrix.needsUpdate = true;
    rickHoodMesh.instanceMatrix.needsUpdate = true;
    bikeMesh.instanceMatrix.needsUpdate = true;
    carMesh.instanceMatrix.needsUpdate = true;
    carCabinMesh.instanceMatrix.needsUpdate = true;
    headlightMesh.instanceMatrix.needsUpdate = true;
    taillightMesh.instanceMatrix.needsUpdate = true;
    vehicleAoMesh.instanceMatrix.needsUpdate = true;
  };

  update(0, 0);

  return {
    group,
    update,
    getActiveVehicleColliders: () => activeColliders,
    applyVehicleBraking,
    setQuality,
    setLightingMood,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
