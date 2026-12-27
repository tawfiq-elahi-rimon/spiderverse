import * as THREE from 'three';
import {
  AIRCRAFT_SPECS,
  createAircraftModel,
  type AircraftKind,
  type AircraftModel,
} from './aircraftModels';
import { TEJGAON_RUNWAY } from './courses';

/**
 * Periodic landings and takeoffs on the Old Tejgaon Airport strip.
 *
 * Everything is simulated in runway-local space (x = across, z = along), with the same
 * origin and yaw as the airfield group in cityBuilder.ts. Arrivals and departures both
 * use the +Z end, which has no towers under the flight path.
 */

// Airfield group sits at y = 0.05 and the asphalt at +0.04 inside it (see cityBuilder.ts)
export const RUNWAY_Y = 0.09;
const HALF_LENGTH = (TEJGAON_RUNWAY.length - 120) / 2;

const TOUCHDOWN_Z = HALF_LENGTH - 150;
const ROLLOUT_STOP_Z = -250;
const GLIDE_SLOPE = Math.tan(THREE.MathUtils.degToRad(7));
const FLARE_DIST = 150;
/** Spawn distance that gives about 178 m of altitude on a 7 degree glideslope. */
const APPROACH_DIST = 1525;
const CLIMB_ANGLE = THREE.MathUtils.degToRad(9);
const DESPAWN_Z = 1900;
const TURN_SEC = 3.5;
const TAKEOFF_ACCEL = 5.2;
/** Departures drift this far to +X (away from the towers on -X) to pass arrivals safely. */
const DEPARTURE_OFFSET = 100;
const SPAWN_MIN = 18;
const SPAWN_MAX = 28;
const TAKEOFF_CHANCE = 0.5;
const MAX_SMOKE = 48;
const KINDS: AircraftKind[] = ['wideBody', 'narrowBody', 'businessJet', 'turboprop'];

export type FlightPhase = 'idle' | 'approach' | 'rollout' | 'pause' | 'turn' | 'takeoff' | 'climb' | 'fade';

interface Flight {
  model: AircraftModel;
  phase: FlightPhase;
  timer: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  speed: number;
  willTakeoff: boolean;
}

interface Puff {
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

export interface RunwayTraffic {
  group: THREE.Group;
  update: (dt: number) => void;
  /** The four pooled models, so contact physics and audio can follow them. */
  models: AircraftModel[];
  getActiveFlights: () => { kind: AircraftKind; phase: FlightPhase; x: number; y: number; z: number }[];
  dispose: () => void;
}

/** Altitude above the runway at `dist` meters before touchdown, levelling off in the flare. */
function glideHeight(dist: number): number {
  if (dist >= FLARE_DIST) return (dist - FLARE_DIST / 2) * GLIDE_SLOPE;
  const d = Math.max(0, dist);
  return (d * d * GLIDE_SLOPE) / (2 * FLARE_DIST);
}

export function createRunwayTraffic(rng: () => number = Math.random): RunwayTraffic {
  const group = new THREE.Group();
  group.position.set(TEJGAON_RUNWAY.centerX, 0, TEJGAON_RUNWAY.centerZ);
  group.rotation.y = TEJGAON_RUNWAY.rotationY;

  // One pre-built model per type, reused forever
  const flights: Flight[] = KINDS.map((kind) => {
    const model = createAircraftModel(kind);
    model.root.visible = false;
    group.add(model.root);
    return {
      model, phase: 'idle', timer: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0,
      willTakeoff: false,
    };
  });

  // Pooled tire smoke
  const smokeGeo = new THREE.IcosahedronGeometry(1, 1);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xf1f5f9, transparent: true, opacity: 0.55, depthWrite: false,
  });
  const smoke = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smoke.frustumCulled = false;
  const dummy = new THREE.Object3D();
  dummy.scale.setScalar(0);
  dummy.updateMatrix();
  const puffs: Puff[] = [];
  for (let i = 0; i < MAX_SMOKE; i++) {
    puffs.push({ age: 1, life: 1, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
    smoke.setMatrixAt(i, dummy.matrix);
  }
  group.add(smoke);
  let puffCursor = 0;

  let spawnTimer = 6;
  let clock = 0;
  let lastKind = -1;

  const emitSmoke = (f: Flight) => {
    const track = AIRCRAFT_SPECS[f.model.kind].radius * 1.2;
    for (let i = 0; i < 16; i++) {
      const p = puffs[puffCursor];
      puffCursor = (puffCursor + 1) % MAX_SMOKE;
      const side = i % 2 === 0 ? 1 : -1;
      p.age = 0;
      p.life = 0.8 + rng() * 0.7;
      p.pos.set(f.x + side * track, RUNWAY_Y + 0.4, f.z + rng() * 3);
      p.vel.set((rng() - 0.5) * 5 + side * 1.5, 0.8 + rng() * 2, -rng() * 9);
    }
  };

  const updateSmoke = (dt: number) => {
    let changed = false;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = puffs[i];
      if (p.age >= p.life) continue;
      p.age += dt;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.8));
      const t = Math.min(1, p.age / p.life);
      dummy.position.copy(p.pos);
      dummy.scale.setScalar(t >= 1 ? 0 : (0.5 + t * 2.4) * (1 - t * t));
      dummy.updateMatrix();
      smoke.setMatrixAt(i, dummy.matrix);
      changed = true;
    }
    if (changed) smoke.instanceMatrix.needsUpdate = true;
  };

  /** A new arrival is allowed only when it cannot meet another plane on or over the runway. */
  const runwayIsFree = () => {
    let active = 0;
    for (const f of flights) {
      if (f.phase === 'idle') continue;
      active++;
      // Once the takeoff roll starts it is airborne long before the next arrival gets close
      const departing = f.phase === 'takeoff' || f.phase === 'climb';
      const leaving = !f.willTakeoff && (f.phase === 'pause' || f.phase === 'fade' || (f.phase === 'rollout' && f.z < TOUCHDOWN_Z * 0.6));
      if (!departing && !leaving) return false;
    }
    return active < 2;
  };

  const spawn = () => {
    let idx = Math.floor(rng() * KINDS.length) % KINDS.length;
    for (let i = 0; i < KINDS.length; i++) {
      if (idx !== lastKind && flights[idx].phase === 'idle') break;
      idx = (idx + 1) % KINDS.length;
    }
    const f = flights[idx];
    if (f.phase !== 'idle') return;
    lastKind = idx;
    f.phase = 'approach';
    f.timer = 0;
    f.x = 0;
    f.z = TOUCHDOWN_Z + APPROACH_DIST;
    f.y = RUNWAY_Y + glideHeight(APPROACH_DIST);
    f.yaw = Math.PI;
    f.pitch = 0.035;
    f.speed = AIRCRAFT_SPECS[f.model.kind].approachSpeed;
    f.willTakeoff = rng() < TAKEOFF_CHANCE;
    f.model.setOpacity(1);
    f.model.gear.visible = true;
    f.model.root.visible = true;
  };

  const retire = (f: Flight) => {
    f.phase = 'idle';
    f.model.root.visible = false;
  };

  const stepFlight = (f: Flight, dt: number) => {
    const spec = AIRCRAFT_SPECS[f.model.kind];
    switch (f.phase) {
      case 'approach': {
        const dist = f.z - TOUCHDOWN_Z;
        // Bleed off 10% of speed on short final
        f.speed = spec.approachSpeed * (0.9 + 0.1 * THREE.MathUtils.clamp(dist / 500, 0, 1));
        f.z -= f.speed * dt;
        const next = f.z - TOUCHDOWN_Z;
        f.y = RUNWAY_Y + glideHeight(next);
        const flare = 1 - THREE.MathUtils.clamp(next / FLARE_DIST, 0, 1);
        f.pitch = 0.035 + flare * 0.07;
        if (next <= 0) {
          f.y = RUNWAY_Y;
          f.phase = 'rollout';
          emitSmoke(f);
        }
        break;
      }
      case 'rollout': {
        const decel = spec.approachSpeed ** 2 * 0.81 / (2 * (TOUCHDOWN_Z - ROLLOUT_STOP_Z));
        const remaining = f.z - ROLLOUT_STOP_Z;
        f.speed = Math.max(4, Math.sqrt(Math.max(0, 2 * decel * remaining)));
        f.z = Math.max(ROLLOUT_STOP_Z, f.z - f.speed * dt);
        f.pitch = Math.max(0, f.pitch - dt * 0.06);
        if (f.z <= ROLLOUT_STOP_Z) {
          f.speed = 0;
          f.pitch = 0;
          f.phase = 'pause';
          f.timer = 2;
        }
        break;
      }
      case 'pause':
        f.timer -= dt;
        if (f.timer <= 0) {
          f.phase = f.willTakeoff ? 'turn' : 'fade';
          f.timer = f.willTakeoff ? TURN_SEC : 1.6;
        }
        break;
      case 'turn':
        f.timer -= dt;
        f.yaw = Math.PI * (1 - THREE.MathUtils.smoothstep(1 - f.timer / TURN_SEC, 0, 1));
        if (f.timer <= 0) {
          f.yaw = 0;
          f.phase = 'takeoff';
        }
        break;
      case 'takeoff': {
        f.speed += TAKEOFF_ACCEL * dt;
        f.z += f.speed * dt;
        const rotateAt = spec.approachSpeed;
        if (f.speed > rotateAt - 7) f.pitch = Math.min(0.17, f.pitch + dt * 0.11);
        if (f.speed >= rotateAt) f.phase = 'climb';
        break;
      }
      case 'climb': {
        f.speed = Math.min(spec.approachSpeed * 1.35, f.speed + 3 * dt);
        f.timer = Math.max(0, f.timer) + dt;
        const angle = CLIMB_ANGLE * THREE.MathUtils.smoothstep(f.timer, 0, 2.5);
        const nz = f.z + f.speed * Math.cos(angle) * dt;
        const nx = DEPARTURE_OFFSET * THREE.MathUtils.smoothstep(nz, TOUCHDOWN_Z * 0.5, TOUCHDOWN_Z + 500);
        f.yaw = Math.atan2(nx - f.x, nz - f.z);
        f.x = nx;
        f.z = nz;
        f.y += f.speed * Math.sin(angle) * dt;
        if (f.y > RUNWAY_Y + 35) f.model.gear.visible = false;
        if (f.z > DESPAWN_Z) retire(f);
        break;
      }
      case 'fade':
        f.timer -= dt;
        f.model.setOpacity(Math.max(0, f.timer / 1.6));
        if (f.timer <= 0) retire(f);
        break;
      case 'idle':
        break;
    }
  };

  const applyTransform = (f: Flight) => {
    const root = f.model.root;
    root.position.set(f.x, f.y, f.z);
    root.rotation.set(-f.pitch, f.yaw, 0);
  };

  const update = (dt: number) => {
    clock += dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0 && runwayIsFree()) {
      spawn();
      spawnTimer = SPAWN_MIN + rng() * (SPAWN_MAX - SPAWN_MIN);
    }
    const strobeOn = clock % 1.1 < 0.09;
    for (const f of flights) {
      if (f.phase === 'idle') continue;
      stepFlight(f, dt);
      applyTransform(f);
      f.model.strobe.visible = strobeOn;
      if (f.model.propeller) f.model.propeller.rotation.z += dt * (f.phase === 'pause' ? 14 : 34);
    }
    updateSmoke(dt);
  };

  const getActiveFlights = () =>
    flights
      .filter((f) => f.phase !== 'idle')
      .map((f) => ({ kind: f.model.kind, phase: f.phase, x: f.x, y: f.y, z: f.z }));

  const dispose = () => {
    const seen = new Set<THREE.BufferGeometry | THREE.Material>();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        seen.add(obj.geometry);
        for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) seen.add(m);
      }
    });
    for (const resource of seen) resource.dispose();
    smoke.dispose();
    group.clear();
  };

  return { group, models: flights.map((f) => f.model), update, getActiveFlights, dispose };
}
