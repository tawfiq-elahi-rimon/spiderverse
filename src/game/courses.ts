import type {
  BuildingBox,
  Checkpoint,
  CourseDefinition,
  CourseId,
  LatLng,
  MetroStation,
  SkyPresetId,
} from './types';

import { createLandmarkColliders } from './landmarkTower';

export interface SkyPreset {
  id: SkyPresetId;
  name: string;
  zenith: string;
  midSky: string;
  horizon: string;
  sunCore: string;
  sunHalo: string;
  fogColor: string;
  fogDensity: number;
  keyLightColor: number;
  keyLightIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  rimLightColor: number;
  sunElevation: number;
  sunAzimuth: number;
  isNight: boolean;
  windowGlow: number;
}

/**
 * Clean Day / Sunset / Night Dhaka atmospheric presets matching metrorailgame.vercel.app's crisp daylight
 * plus cinematic Dhaka Sunset and illuminated Dhaka Night modes.
 */
export const SKY_PRESETS: Record<SkyPresetId, SkyPreset> = {
  day: {
    id: 'day',
    name: 'Day',
    zenith: '#1e6ec7',
    midSky: '#5faae8',
    horizon: '#9cb8d1',
    sunCore: '#fffef5',
    sunHalo: '#ffefc4',
    fogColor: '#7892ad',
    fogDensity: 0.00028,
    keyLightColor: 0xfff4e0,
    keyLightIntensity: 2.4,
    hemiSkyColor: 0x87c5ff,
    hemiGroundColor: 0x5c574f,
    hemiIntensity: 1.25,
    rimLightColor: 0xd9ecff,
    sunElevation: 0.62,
    sunAzimuth: 0.58,
    isNight: false,
    windowGlow: 0.0,
  },
  sunset: {
    id: 'sunset',
    name: 'Sunset',
    zenith: '#1c2b59',
    midSky: '#b0546e',
    horizon: '#ff9d4d',
    sunCore: '#fff9e6',
    sunHalo: '#ffba52',
    fogColor: '#d68c5e',
    fogDensity: 0.00038,
    keyLightColor: 0xff9e4a,
    keyLightIntensity: 2.6,
    hemiSkyColor: 0x6b7db8,
    hemiGroundColor: 0x6e442c,
    hemiIntensity: 1.15,
    rimLightColor: 0xff9e66,
    sunElevation: 0.18,
    sunAzimuth: 0.24,
    isNight: false,
    windowGlow: 0.48,
  },
  night: {
    id: 'night',
    name: 'Night',
    zenith: '#040814',
    midSky: '#0b1730',
    horizon: '#16243e',
    sunCore: '#eef5ff',
    sunHalo: '#6d90d6',
    fogColor: '#081020',
    fogDensity: 0.00042,
    keyLightColor: 0x9ab8ff,
    keyLightIntensity: 1.0,
    hemiSkyColor: 0x1d2b4f,
    hemiGroundColor: 0x2a2433,
    hemiIntensity: 0.9,
    rimLightColor: 0x5c8cff,
    sunElevation: 0.34,
    sunAzimuth: 0.22,
    isNight: true,
    windowGlow: 1.45,
  },
};

export const SKY_PRESET_ORDER: SkyPresetId[] = ['day', 'sunset', 'night'];

// Exact geographic center: Shewrapara Metro Station, Begum Rokeya Sarani
export const DHAKA_CENTER: LatLng = {
  lat: 23.7909,
  lng: 90.3755,
};

export const DHAKA_LEVEL0_RADIUS_M = 2800;

const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LNG = 111320 * Math.cos((DHAKA_CENTER.lat * Math.PI) / 180);

export function worldToLatLng(x: number, z: number): LatLng {
  return {
    lat: DHAKA_CENTER.lat + -z / METERS_PER_DEG_LAT,
    lng: DHAKA_CENTER.lng + x / METERS_PER_DEG_LNG,
  };
}

export function latLngToWorld(lat: number, lng: number): { x: number; z: number } {
  return {
    x: (lng - DHAKA_CENTER.lng) * METERS_PER_DEG_LNG,
    z: -(lat - DHAKA_CENTER.lat) * METERS_PER_DEG_LAT,
  };
}

/**
 * Complete Dhaka Metro Rail (MRT Line 6) Stations ordered North -> South with real GPS & Level Unlock milestones.
 * Level 0: Mirpur 10 <-> Kazipara <-> Shewrapara <-> Agargaon <-> Bijoy Sarani
 * Level 5: +Mirpur 11 (N) & +Farmgate (S)
 * Level 10: +Pallabi (N) & +Karwan Bazar (S)
 * Level 15: +Uttara South (N) & +Shahbagh (S)
 * Level 20: +Uttara Center / Uttara North (N) & +Dhaka University / Motijheel (S)
 */
const RAW_STATIONS: Array<{
  id: string;
  name: string;
  bnName: string;
  lat: number;
  lng: number;
  unlockLevel: number;
}> = [
  { id: 'uttara-north', name: 'Uttara North', bnName: 'উত্তরা উত্তর', lat: 23.8691, lng: 90.3674, unlockLevel: 20 },
  { id: 'uttara-center', name: 'Uttara Center', bnName: 'উত্তরা সেন্টার', lat: 23.8595, lng: 90.3651, unlockLevel: 20 },
  { id: 'uttara-south', name: 'Uttara South', bnName: 'উত্তরা দক্ষিণ', lat: 23.8458, lng: 90.3631, unlockLevel: 15 },
  { id: 'pallabi', name: 'Pallabi', bnName: 'পল্লবী', lat: 23.8261, lng: 90.3642, unlockLevel: 10 },
  { id: 'mirpur-11', name: 'Mirpur 11', bnName: 'মিরপুর ১১', lat: 23.8186, lng: 90.3652, unlockLevel: 5 },
  { id: 'mirpur-10', name: 'Mirpur 10', bnName: 'মিরপুর ১০', lat: 23.8084, lng: 90.3682, unlockLevel: 0 },
  { id: 'kazipara', name: 'Kazipara', bnName: 'কাজীপাড়া', lat: 23.7996, lng: 90.372, unlockLevel: 0 },
  { id: 'shewrapara', name: 'Shewrapara', bnName: 'শেওড়াপাড়া', lat: 23.7909, lng: 90.3755, unlockLevel: 0 },
  { id: 'agargaon', name: 'Agargaon', bnName: 'আগারগাঁও', lat: 23.7785, lng: 90.3801, unlockLevel: 0 },
  { id: 'bijoy-sarani', name: 'Bijoy Sarani', bnName: 'বিজয় সরণি', lat: 23.7664, lng: 90.3763, unlockLevel: 0 },
  { id: 'farmgate', name: 'Farmgate', bnName: 'ফার্মগেট', lat: 23.7574, lng: 90.3895, unlockLevel: 5 },
  { id: 'karwan-bazar', name: 'Karwan Bazar', bnName: 'কারওয়ান বাজার', lat: 23.7511, lng: 90.3929, unlockLevel: 10 },
  { id: 'shahbagh', name: 'Shahbagh', bnName: 'শাহবাগ', lat: 23.7393, lng: 90.3958, unlockLevel: 15 },
  { id: 'dhaka-university', name: 'Dhaka University', bnName: 'ঢাকা বিশ্ববিদ্যালয়', lat: 23.7327, lng: 90.3955, unlockLevel: 20 },
  { id: 'motijheel', name: 'Motijheel', bnName: 'মতিঝিল', lat: 23.7322, lng: 90.4173, unlockLevel: 20 },
];

export const ALL_METRO_STATIONS: MetroStation[] = RAW_STATIONS.map((s, idx, arr) => {
  const w = latLngToWorld(s.lat, s.lng);
  const prev = arr[Math.max(0, idx - 1)];
  const next = arr[Math.min(arr.length - 1, idx + 1)];
  const wp = latLngToWorld(prev.lat, prev.lng);
  const wn = latLngToWorld(next.lat, next.lng);
  const corridorYaw = Math.atan2(wn.x - wp.x, wn.z - wp.z);
  return {
    id: s.id,
    name: s.name,
    bnName: s.bnName,
    lat: s.lat,
    lng: s.lng,
    x: Math.round(w.x),
    z: Math.round(w.z),
    deckY: 14.2,
    roofY: 24.5,
    corridorYaw,
    unlockLevel: s.unlockLevel,
  };
});

// Core Level 0 Stations (Mirpur 10 <-> Bijoy Sarani)
export const METRO_STATIONS: MetroStation[] = ALL_METRO_STATIONS.filter((s) => s.unlockLevel === 0);

export function getUnlockedStations(level: number): MetroStation[] {
  return ALL_METRO_STATIONS.filter((s) => s.unlockLevel <= level);
}

/**
 * Evaluates the Begum Rokeya Sarani / MRT Line 6 centerline X coordinate for any Z along the corridor.
 */
export function getCorridorCenterX(z: number): number {
  const stations = ALL_METRO_STATIONS;
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    if (z >= a.z && z <= b.z) {
      const t = (z - a.z) / Math.max(1, b.z - a.z);
      return a.x + (b.x - a.x) * t;
    }
  }
  if (z < stations[0].z) return stations[0].x;
  return stations[stations.length - 1].x;
}

export function getCorridorTangentYaw(z: number): number {
  const x0 = getCorridorCenterX(z - 12);
  const x1 = getCorridorCenterX(z + 12);
  return Math.atan2(x1 - x0, 24);
}

// East-side Landmark 1: Old Tejgaon Airport Open Green & Concrete Runway Strip
export const TEJGAON_RUNWAY = {
  centerX: 980,
  centerZ: 1520,
  width: 520,
  length: 1460,
  rotationY: 0.14,
};

// East-side Landmark 2: Agargaon / Taltola Lake & Park Greenery (aligned with Google Maps!)
export const AGARGAON_LAKE = {
  centerX: 620,
  centerZ: 880,
  radiusX: 220,
  radiusZ: 280,
};

export function isInsideTejgaonRunway(x: number, z: number): boolean {
  const dx = x - TEJGAON_RUNWAY.centerX;
  const dz = z - TEJGAON_RUNWAY.centerZ;
  return Math.abs(dx) < TEJGAON_RUNWAY.width * 0.54 && Math.abs(dz) < TEJGAON_RUNWAY.length * 0.52;
}

export function isInsideAgargaonLake(x: number, z: number): boolean {
  const nx = (x - AGARGAON_LAKE.centerX) / AGARGAON_LAKE.radiusX;
  const nz = (z - AGARGAON_LAKE.centerZ) / AGARGAON_LAKE.radiusZ;
  return nx * nx + nz * nz <= 1.15;
}

/**
 * Exact water surface check for Agargaon / Taltola Lake (excludes surrounding grassy park rim).
 */
export function isInsideWater(x: number, z: number): boolean {
  const nx = (x - AGARGAON_LAKE.centerX) / AGARGAON_LAKE.radiusX;
  const nz = (z - AGARGAON_LAKE.centerZ) / AGARGAON_LAKE.radiusZ;
  return nx * nx + nz * nz <= 1.0;
}

export function getDhakaNeighborhoodName(x: number, z: number): string {
  if (isInsideTejgaonRunway(x, z)) return 'OLD TEJGAON AIRFIELD';
  if (isInsideAgargaonLake(x, z)) return 'AGARGAON LAKE & PARK';

  let nearest = ALL_METRO_STATIONS[7];
  let bestDist = Infinity;
  for (const st of ALL_METRO_STATIONS) {
    const d = Math.hypot(x - st.x, z - st.z);
    if (d < bestDist) {
      bestDist = d;
      nearest = st;
    }
  }
  if (bestDist < 480) {
    return `${nearest.name.toUpperCase()} · BEGUM ROKEYA SARANI`;
  }

  // Authentic West & East Dhaka neighborhoods around Shewrapara
  if (x < -140 && x > -950 && z > -550 && z < 450) return 'WEST SHEWRAPARA · পীরেরবাগ';
  if (x <= -950 && z < 450) return 'MONIPUR · PIRERBAGH';
  if (x < -300 && z >= 450 && z < 1650) return 'KALYANPUR · SHYAMOLI';
  if (x > 260 && z < 480 && z > -1200) return 'KAFRUL · IBRAHIMPUR';
  if (x > 350 && z >= 480) return 'TEJGAON · AGARGAON EAST';
  return `${nearest.name.toUpperCase()} SECTOR`;
}

// Deterministic Mulberry32 PRNG
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cachedDhakaBuildings: BuildingBox[] | null = null;

/**
 * Generates towering 50–72 story Dhaka mega-skyscrapers (160m–248m) along Begum Rokeya Sarani
 * and full 360° East–West neighborhoods (West Shewrapara, Pirerbagh, Monipur, Kalyanpur,
 * Ibrahimpur, Kafrul, Tejgaon) while keeping the elevated MRT-6 viaduct & arched stations
 * at authentic street-overpass elevation far below.
 */
export function generateCityBuildings(): BuildingBox[] {
  if (cachedDhakaBuildings) return cachedDhakaBuildings;

  const rand = mulberry32(19712027);
  const buildings: BuildingBox[] = [];

  // 1. Soaring 60-Story Shewrapara Skyscraper Rooftop Overlook directly facing Begum Rokeya Sarani & MRT-6!
  buildings.push({
    id: 'shewrapara-spawn-plaza',
    x: -44,
    z: 78,
    width: 30,
    depth: 32,
    height: 182,
    style: 'commercial',
    paletteIndex: 0,
    hasWaterTank: false,
    hasRoofHouse: false,
    hasShopfront: true,
    shopIndex: 0,
    unlockLevel: 0,
    neighborhood: 'shewrapara',
  });

  // 2. Hollow, Walkable Open MRT-6 Stations (corridor-aligned platforms, concourse, outer walls & overhead canopy)
  //    Leaves the twin track corridor, raised passenger platforms, and North/South portals 100% open & walkable!
  for (const st of ALL_METRO_STATIONS) {
    if (st.unlockLevel > 10) continue;
    const neighborhood: BuildingBox['neighborhood'] =
      st.id === 'mirpur-10'
        ? 'mirpur10'
        : st.id === 'kazipara'
          ? 'kazipara'
          : st.id === 'agargaon'
            ? 'agargaon'
            : st.id === 'bijoy-sarani'
              ? 'bijoySarani'
              : 'shewrapara';
    const cosY = Math.cos(st.corridorYaw);
    const sinY = Math.sin(st.corridorYaw);
    const addStationPart = (
      suffix: string,
      localX: number,
      localZ: number,
      width: number,
      depth: number,
      baseY: number,
      height: number,
    ) => {
      buildings.push({
        id: `station-${st.id}-${suffix}`,
        x: st.x + localX * cosY + localZ * sinY,
        z: st.z - localX * sinY + localZ * cosY,
        width,
        depth,
        baseY,
        height,
        rotY: st.corridorYaw,
        style: 'metroStation',
        paletteIndex: 5,
        hasWaterTank: false,
        hasRoofHouse: false,
        hasShopfront: false,
        shopIndex: 0,
        unlockLevel: st.unlockLevel,
        neighborhood,
      });
    };

    // Walkable lower terracotta concourse deck (y = 9.4m, generous 4.2m headroom under platform deck)
    addStationPart('concourse', 0, 0, 21.6, 102, 8.2, 9.4);
    // Raised West & East concrete passenger platforms (y = 15.15m, clean 0.95m step-up from 14.2m tracks!)
    addStationPart('platform-w', -7.75, 0, 5.5, 104, 13.6, 15.15);
    addStationPart('platform-e', 7.75, 0, 5.5, 104, 13.6, 15.15);
    // Separate West & East outer side walls (North & South ends remain completely open!)
    addStationPart('wall-w', -10.95, 0, 0.85, 104, 14.2, 19.6);
    addStationPart('wall-e', 10.95, 0, 0.85, 104, 14.2, 19.6);
    // Overhead arched white canopy roof (y = 22.0..24.6m -> 7.8m open track headroom + landable & swingable roof!)
    addStationPart('roof', 0, 0, 24.8, 110, 22.0, 24.6);
  }

  // 3. Elevated MRT-6 Concrete Flared Median Piers (every 60m along the corridor, swing-anchorable!)
  let pierIdx = 0;
  for (let z = -3950; z <= 4500; z += 60) {
    const nearStation = ALL_METRO_STATIONS.some((st) => Math.abs(z - st.z) < 68);
    if (nearStation) continue;
    const cx = getCorridorCenterX(z);
    const dist = Math.hypot(cx, z);
    buildings.push({
      id: `mrt-pier-${pierIdx++}`,
      x: Math.round(cx),
      z,
      width: 4.5,
      depth: 4.5,
      height: 15.2,
      style: 'metroPier',
      paletteIndex: 5,
      hasWaterTank: false,
      hasRoofHouse: false,
      hasShopfront: false,
      shopIndex: 0,
      unlockLevel: dist <= 2800 ? 0 : dist <= 4100 ? 5 : 10,
      neighborhood: 'shewrapara',
    });
  }

  // Clean setback check: NEVER clip Begum Rokeya Sarani roadway, MRT-6 station entrance stairs, Agargaon Lake, or Tejgaon Runway!
  const overlapsReserved = (x: number, z: number, w: number, d: number): boolean => {
    if (isInsideTejgaonRunway(x, z)) return true;
    if (isInsideAgargaonLake(x, z)) return true;

    const cx = getCorridorCenterX(z);
    const nearStation = ALL_METRO_STATIONS.some((st) => Math.abs(z - st.z) < 76);
    const roadHalfClearance = nearStation ? 35 : 26;
    if (Math.abs(x - cx) < roadHalfClearance + w * 0.5) return true;

    // Keep all East-West arterial avenues clear (-1820, -900, 75, 160, 1460, 2760)
    if (Math.abs(z - -1820) < 14 + d * 0.5) return true;
    if (Math.abs(z - -900) < 14 + d * 0.5) return true;
    if (Math.abs(z - 75) < 14 + d * 0.5) return true;
    if (Math.abs(z - 160) < 15 + d * 0.5) return true;
    if (Math.abs(z - 1460) < 14 + d * 0.5) return true;
    if (Math.abs(z - 2760) < 14 + d * 0.5) return true;

    // Keep spawn skyscraper plaza & dramatic frontal vista corridor clear
    if (Math.abs(x - -44) < 22 + w * 0.5 && Math.abs(z - 78) < 24 + d * 0.5) return true;
    return false;
  };

  // Spatial hash grid for O(1) overlap rejection while generating 1,000+ solid Dhaka buildings
  const cellSize = 90;
  const spatialCells = new Map<string, BuildingBox[]>();
  const registerSpatial = (b: BuildingBox): void => {
    const minCx = Math.floor((b.x - b.width * 0.5 - 12) / cellSize);
    const maxCx = Math.floor((b.x + b.width * 0.5 + 12) / cellSize);
    const minCz = Math.floor((b.z - b.depth * 0.5 - 12) / cellSize);
    const maxCz = Math.floor((b.z + b.depth * 0.5 + 12) / cellSize);
    for (let gx = minCx; gx <= maxCx; gx++) {
      for (let gz = minCz; gz <= maxCz; gz++) {
        const key = `${gx},${gz}`;
        let list = spatialCells.get(key);
        if (!list) {
          list = [];
          spatialCells.set(key, list);
        }
        list.push(b);
      }
    }
  };
  for (let i = 0; i < buildings.length; i++) {
    registerSpatial(buildings[i]);
  }

  const overlapsExisting = (x: number, z: number, w: number, d: number, pad = 9): boolean => {
    const minCx = Math.floor((x - w * 0.5 - pad) / cellSize);
    const maxCx = Math.floor((x + w * 0.5 + pad) / cellSize);
    const minCz = Math.floor((z - d * 0.5 - pad) / cellSize);
    const maxCz = Math.floor((z + d * 0.5 + pad) / cellSize);
    for (let gx = minCx; gx <= maxCx; gx++) {
      for (let gz = minCz; gz <= maxCz; gz++) {
        const list = spatialCells.get(`${gx},${gz}`);
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const o = list[j];
          if (
            Math.abs(x - o.x) < (w + o.width) * 0.5 + pad &&
            Math.abs(z - o.z) < (d + o.depth) * 0.5 + pad
          ) {
            return true;
          }
        }
      }
    }
    return false;
  };

  // 4. Towering 44–72 Story Begum Rokeya Sarani Mega-Skyscrapers (West & East sides)
  let bIdx = 0;
  for (let z = -2650; z <= 2750; z += 48) {
    const cx = getCorridorCenterX(z);
    const nearStation = ALL_METRO_STATIONS.some((st) => Math.abs(z - st.z) < 76);
    for (const side of [-1, 1] as const) {
      const w = 22 + rand() * 14;
      const d = 24 + rand() * 14;
      const setback = nearStation ? 44 : 36;
      const x = cx + side * (setback + w * 0.45 + (rand() - 0.5) * 4);
      const bz = z + (rand() - 0.5) * 6;

      if (!overlapsReserved(x, bz, w, d) && !overlapsExisting(x, bz, w, d, 7)) {
        const nearHub = METRO_STATIONS.some((st) => Math.hypot(x - st.x, bz - st.z) < 380);
        // Varied skyline heights: 48-70 stories near hubs (168m-245m), 38-62 stories along avenues
        const stories = nearHub ? 48 + Math.floor(rand() * 23) : 38 + Math.floor(rand() * 25);
        const height = Math.round(stories * 3.5);
        const styleRoll = rand();
        const style: BuildingBox['style'] =
          stories >= 58 && styleRoll < 0.44
            ? 'glassTower'
            : styleRoll < 0.72
              ? 'commercial'
              : 'residential';

        const b: BuildingBox = {
          id: `dhaka-ave-${bIdx++}`,
          x: Math.round(x),
          z: Math.round(bz),
          width: Math.round(w),
          depth: Math.round(d),
          height,
          style,
          paletteIndex: Math.floor(rand() * 5),
          hasWaterTank: style !== 'glassTower' && rand() < 0.65,
          hasRoofHouse: rand() < 0.62,
          hasShopfront: true,
          shopIndex: Math.floor(rand() * 6),
          unlockLevel: 0,
          neighborhood:
            bz < -1300
              ? 'mirpur10'
              : bz < -450
                ? 'kazipara'
                : bz < 700
                  ? 'shewrapara'
                  : bz < 2000
                    ? 'agargaon'
                    : 'bijoySarani',
        };
        buildings.push(b);
        registerSpatial(b);
      }
    }
  }

  // 5. Dense, Complete 360° Dhaka Neighborhood City Blocks (Single Source of Truth for Visuals + Physics!)
  // Replaces all former ghost/shadow-only placeholders inside the 2.8km playable circle with real, solid,
  // swing-anchorable & wall-runnable buildings — equally rich across West Shewrapara, Pirerbagh, Monipur,
  // Kalyanpur, Kafrul, Ibrahimpur, Agargaon East & Tejgaon.
  const classifyNeighborhood = (x: number, z: number): BuildingBox['neighborhood'] => {
    const cx = getCorridorCenterX(z);
    if (x < cx) {
      if (z > 480) return 'kalyanpur';
      if (x < -950) return 'monipur';
      if (x < -420) return 'pirerbagh';
      return 'westShewrapara';
    }
    if (z > 700) return 'tejgaon';
    if (z < -1300) return 'mirpur10';
    if (z < -450) return 'kazipara';
    return 'ibrahimpur';
  };

  const tryPlaceNeighborhoodBuilding = (
    x: number,
    z: number,
    w: number,
    d: number,
    stories: number,
    neighborhood: BuildingBox['neighborhood'],
    pad = 9,
  ): boolean => {
    if (Math.hypot(x, z) > DHAKA_LEVEL0_RADIUS_M - 55) return false;
    if (overlapsReserved(x, z, w, d)) return false;
    if (overlapsExisting(x, z, w, d, pad)) return false;

    const styleRoll = rand();
    const style: BuildingBox['style'] =
      stories >= 54 && styleRoll < 0.36
        ? 'glassTower'
        : styleRoll < 0.58
          ? 'commercial'
          : 'residential';

    const b: BuildingBox = {
      id: `dhaka-360-${bIdx++}`,
      x: Math.round(x),
      z: Math.round(z),
      width: Math.round(w),
      depth: Math.round(d),
      height: Math.round(stories * 3.5),
      style,
      paletteIndex: Math.floor(rand() * 5),
      hasWaterTank: style !== 'glassTower' && rand() < 0.68,
      hasRoofHouse: rand() < 0.56,
      hasShopfront: false,
      shopIndex: Math.floor(rand() * 6),
      unlockLevel: 0,
      neighborhood,
    };
    buildings.push(b);
    registerSpatial(b);
    return true;
  };

  // 5A. Inner & Mid-Ring Structured Dhaka City Blocks (guarantees dense, grounded blocks immediately
  //     West of Shewrapara Metro Station — West Shewrapara, Pirerbagh, Monipur, Kalyanpur — and East!)
  const innerStep = 86;
  for (let gx = -1650; gx <= 1650; gx += innerStep) {
    for (let gz = -1650; gz <= 1650; gz += innerStep) {
      const dist = Math.hypot(gx, gz);
      if (dist > 1680) continue;
      // Leave occasional inner courtyard / lane breathing room (~12% open pockets) for natural Dhaka urban rhythm
      if (rand() < 0.12) continue;

      const x = gx + (rand() - 0.5) * 24;
      const z = gz + (rand() - 0.5) * 24;
      const cx = getCorridorCenterX(z);
      const distFromAve = Math.abs(x - cx);
      if (distFromAve < 74) continue; // Handled by Begum Rokeya Sarani avenue towers

      // Organic footprint & height variation across each block (mix of mid-rise & tall high-rises)
      const w = 19 + rand() * 19;
      const d = 19 + rand() * 19;
      const tallBias = dist < 900 ? 1.0 : 0.85;
      const heightRoll = rand();
      const stories =
        heightRoll < 0.22
          ? Math.floor((18 + rand() * 16) * tallBias) // 18-34 story mid-rise apartment blocks
          : heightRoll < 0.72
            ? Math.floor((34 + rand() * 20) * tallBias) // 34-54 story Dhaka high-rises
            : Math.floor((52 + rand() * 18) * tallBias); // 52-70 story landmark towers

      tryPlaceNeighborhoodBuilding(x, z, w, d, Math.max(14, stories), classifyNeighborhood(x, z), 9);
    }
  }

  // 5B. Outer Playable Ring Structured Fill (1.65 km -> 2.74 km across all 360° quadrants)
  //     Ensures complete, solid, collidable cityscape all the way to the Level 0 boundary ring!
  const outerStep = 148;
  for (let gx = -2680; gx <= 2680; gx += outerStep) {
    for (let gz = -2680; gz <= 2680; gz += outerStep) {
      const dist = Math.hypot(gx, gz);
      if (dist < 1560 || dist > DHAKA_LEVEL0_RADIUS_M - 70) continue;
      if (rand() < 0.16) continue;

      const x = gx + (rand() - 0.5) * 42;
      const z = gz + (rand() - 0.5) * 42;
      const cx = getCorridorCenterX(z);
      if (Math.abs(x - cx) < 74) continue;

      const w = 22 + rand() * 20;
      const d = 22 + rand() * 20;
      const heightRoll = rand();
      const stories =
        heightRoll < 0.3
          ? 20 + Math.floor(rand() * 16)
          : heightRoll < 0.8
            ? 34 + Math.floor(rand() * 18)
            : 48 + Math.floor(rand() * 16);

      tryPlaceNeighborhoodBuilding(x, z, w, d, stories, classifyNeighborhood(x, z), 11);
    }
  }

  // Swap the spawn plot for the NYC skyscraper only after generation, so the rest of the
  // city is laid out exactly as before. Slot 0 keeps other buildings' indices unchanged.
  const [roof, ...tiers] = createLandmarkColliders();
  buildings[0] = roof;
  buildings.push(...tiers);

  cachedDhakaBuildings = buildings;
  return buildings;
}

// Spawn squarely on the 182m Shewrapara Skyscraper rooftop near the northeast edge overlooking Begum Rokeya Sarani!
const SHEWRAPARA_START_POS = { x: -37, y: 182, z: 71 };
const SHEWRAPARA_START_YAW = Math.PI - 0.36; // Facing NNE across Begum Rokeya Sarani & Shewrapara Metro Station

export const BUILTIN_COURSES: Record<Exclude<CourseId, 'custom'>, CourseDefinition> = {
  freeroam: {
    id: 'freeroam',
    name: 'Free Roam (Open Dhaka)',
    subtitle: 'Full 360° circular Dhaka skyscrapers centered on Shewrapara Metro Station',
    startPos: SHEWRAPARA_START_POS,
    startYaw: SHEWRAPARA_START_YAW,
    parTimeSec: 0,
    checkpoints: [],
  },
  metroRun: {
    id: 'metroRun',
    name: 'Mirpur 10 ↔ Bijoy Sarani Run',
    subtitle: 'Swing through 60-story Dhaka skyscraper canyons above MRT Line 6',
    startPos: SHEWRAPARA_START_POS,
    startYaw: SHEWRAPARA_START_YAW,
    parTimeSec: 135,
    checkpoints: [
      { id: 1, x: 0, y: 112, z: -20, radius: 22, label: 'Shewrapara Sky Canyon' },
      { id: 2, x: -168, y: 92, z: -480, radius: 22, label: 'West Shewrapara' },
      { id: 3, x: -356, y: 84, z: -967, radius: 24, label: 'Kazipara Metro' },
      { id: 4, x: -550, y: 96, z: -1460, radius: 22, label: 'Mirpur Approach' },
      { id: 5, x: -744, y: 88, z: -1946, radius: 24, label: 'Mirpur 10 Turnaround' },
      { id: 6, x: -356, y: 105, z: -967, radius: 24, label: 'Kazipara Express' },
      { id: 7, x: 0, y: 92, z: 0, radius: 24, label: 'Shewrapara Flyover' },
      { id: 8, x: 240, y: 86, z: 700, radius: 22, label: 'Agargaon Lake Edge' },
      { id: 9, x: 469, y: 82, z: 1379, radius: 24, label: 'Agargaon Metro' },
      { id: 10, x: 270, y: 90, z: 2060, radius: 22, label: 'Tejgaon Airfield' },
      { id: 11, x: 82, y: 88, z: 2724, radius: 24, label: 'Bijoy Sarani Finish' },
    ],
  },
};

export function createCustomCourse(checkpoints: Checkpoint[]): CourseDefinition {
  const first = checkpoints[0];
  return {
    id: 'custom',
    name: 'Custom Dhaka Course',
    subtitle: `${checkpoints.length} custom gates across Dhaka`,
    startPos: SHEWRAPARA_START_POS,
    startYaw: first
      ? Math.atan2(first.x - SHEWRAPARA_START_POS.x, first.z - SHEWRAPARA_START_POS.z)
      : SHEWRAPARA_START_YAW,
    parTimeSec: Math.max(25, checkpoints.length * 6),
    checkpoints,
  };
}

export function formatRaceTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped * 10) % 10);
  const mStr = mins < 10 ? `0${mins}` : `${mins}`;
  const sStr = secs < 10 ? `0${secs}` : `${secs}`;
  return `${mStr}:${sStr}.${tenths}`;
}

export const BEST_TIMES_STORAGE_KEY = 'spiderverse_dhaka_best_times_v1';

export function loadBestTimes(): Partial<Record<CourseId, number>> {
  try {
    const raw = localStorage.getItem(BEST_TIMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function saveBestTime(courseId: CourseId, timeSec: number): { best: number; isNewRecord: boolean } {
  const existing = loadBestTimes();
  const prev = existing[courseId];
  const isNewRecord = prev === undefined || timeSec < prev;
  const best = isNewRecord ? timeSec : prev;
  if (isNewRecord) {
    try {
      localStorage.setItem(BEST_TIMES_STORAGE_KEY, JSON.stringify({ ...existing, [courseId]: best }));
    } catch {
      // ignore quota errors
    }
  }
  return { best, isNewRecord };
}
