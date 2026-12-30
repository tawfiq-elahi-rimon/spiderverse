import * as THREE from 'three';
import type { AAAParticleSystem } from './aaaParticles';
import { AIRCRAFT_SPECS, createAircraftModel, type AircraftModel } from './aircraftModels';
import { createAirfield, PARKING_STANDS } from './airfield';
import { createAirframeContacts, type Airframe, type AirframeContacts } from './airframes';
import { createAviationFx } from './aviationFx';
import { TEJGAON_RUNWAY } from './courses';
import { createHelicopterFleet, type HelicopterFleet } from './helicopters';
import { createRunwayTraffic, RUNWAY_Y, type RunwayTraffic } from './runwayTraffic';
import { createSkyline } from './skyline';
import type { GraphicsQualityConfig } from './graphicsConfig';
import type { DhakaPbrTextureSet } from './pbrTextures';
import type { SkyEnvironmentMode } from './skyEnvironment';
import type { BuildingBox, PlayerSimState, Vec3 } from './types';

/** Everything that flies (or is parked) over Dhaka, behind one interface for the engine. */

export interface AviationSoundState {
  planeDist: number;
  heliDist: number;
  heliRpm: number;
  heliStutter: boolean;
}

export interface Aviation {
  group: THREE.Group;
  contacts: AirframeContacts;
  helicopters: HelicopterFleet;
  runway: RunwayTraffic;
  update: (dt: number, focus: Vec3) => void;
  setAirfieldVisible: (visible: boolean) => void;
  setVolumetricMood: (mode: SkyEnvironmentMode) => void;
  applyGraphicsConfig: (cfg: GraphicsQualityConfig) => void;
  soundState: (listener: Vec3) => AviationSoundState;
  /** Gentle shove if the player is close to an explosion. Returns distances of new blasts. */
  applyExplosions: (player: PlayerSimState) => number[];
  dispose: () => void;
}

const CRUISE_SPEED = 55;
const CRUISE_LEG = 1700;

export function createAviation(
  buildings: BuildingBox[],
  rng: () => number = Math.random,
  pbr?: DhakaPbrTextureSet,
  particles?: AAAParticleSystem,
): Aviation {
  const group = new THREE.Group();
  const airfield = createAirfield(pbr);
  const runway = createRunwayTraffic(rng, particles);
  const fx = createAviationFx(particles);
  const helicopters = createHelicopterFleet(createSkyline(buildings), fx, rng);
  group.add(airfield.group, runway.group, helicopters.group, fx.group);

  // Parked airliner and prop plane on stands 1 and 3; stand 2 stays open
  const parked = [
    { model: createAircraftModel('wideBody'), stand: PARKING_STANDS[0] },
    { model: createAircraftModel('turboprop'), stand: PARKING_STANDS[2] },
  ].map(({ model, stand }) => {
    model.root.position.set(stand.x, RUNWAY_Y, stand.z);
    model.root.rotation.y = -Math.PI / 2;
    model.strobe.visible = false;
    airfield.group.add(model.root);
    return model;
  });

  // Two reachable cruising aircraft crossing Dhaka skies (clear of 245m towers, reachable for swinging & riding)
  const businessCruiser = createAircraftModel('businessJet');
  businessCruiser.gear.visible = false;
  group.add(businessCruiser.root);
  let bizCruiseLeft = 0;

  // Keep narrowBody cruiser as the last child of `group` for deterministic test & camera inspection
  const cruiser = createAircraftModel('narrowBody');
  cruiser.gear.visible = false;
  group.add(cruiser.root);
  let cruiseLeft = 0;
  let cruiseClock = 0;
  let contrailAccum = 0;

  const startCruiserLeg = (
    model: AircraftModel,
    focus: Vec3,
    minAlt: number,
    altSpan: number,
    spread: number,
  ): number => {
    const heading = rng() * Math.PI * 2;
    const throughX = focus.x + (rng() - 0.5) * spread;
    const throughZ = focus.z + (rng() - 0.5) * spread;
    model.root.position.set(
      throughX - Math.sin(heading) * CRUISE_LEG * 0.5,
      minAlt + rng() * altSpan,
      throughZ - Math.cos(heading) * CRUISE_LEG * 0.5,
    );
    model.root.rotation.y = heading;
    return CRUISE_LEG;
  };

  const frame = (id: string, kind: Airframe['kind'], m: Pick<AircraftModel, 'root' | 'hitBoxes' | 'decks'>): Airframe => ({
    id, kind, root: m.root, hitBoxes: m.hitBoxes, decks: m.decks,
  });
  const flyingPlanes = [...runway.models, businessCruiser, cruiser];
  const planes = [...runway.models, ...parked, businessCruiser, cruiser];
  const contacts = createAirframeContacts([
    ...planes.map((m, i) => frame(`plane${i}`, 'plane', m)),
    ...helicopters.units.map((h, i) => frame(`heli${i}`, 'heli', h.model)),
  ]);

  const update = (dt: number, focus: Vec3) => {
    contacts.capture();
    runway.update(dt);
    helicopters.update(dt);

    if (bizCruiseLeft <= 0) {
      bizCruiseLeft = startCruiserLeg(businessCruiser, focus, 252, 16, 680);
    }
    const bizMove = CRUISE_SPEED * 1.12 * dt;
    businessCruiser.root.position.x += Math.sin(businessCruiser.root.rotation.y) * bizMove;
    businessCruiser.root.position.z += Math.cos(businessCruiser.root.rotation.y) * bizMove;
    bizCruiseLeft -= bizMove;

    if (cruiseLeft <= 0) {
      cruiseLeft = startCruiserLeg(cruiser, focus, 258, 12, 460);
    }
    const move = CRUISE_SPEED * dt;
    cruiser.root.position.x += Math.sin(cruiser.root.rotation.y) * move;
    cruiser.root.position.z += Math.cos(cruiser.root.rotation.y) * move;
    cruiseLeft -= move;

    cruiseClock += dt;
    cruiser.strobe.visible = cruiseClock % 1.1 < 0.09;
    businessCruiser.strobe.visible = (cruiseClock + 0.55) % 1.1 < 0.09;
    parked[1].propeller?.rotateZ(dt * 1.5);

    // Wispy high-altitude contrails behind cruising Dhaka airliners & business jets
    if (particles && dt > 0) {
      contrailAccum += dt;
      if (contrailAccum >= 0.085) {
        contrailAccum = 0;
        const emitTwinContrail = (m: AircraftModel, scale: number) => {
          const span = AIRCRAFT_SPECS[m.kind].halfSpan * 0.48;
          const yaw = m.root.rotation.y;
          const sinY = Math.sin(yaw);
          const cosY = Math.cos(yaw);
          const bx = m.root.position.x - sinY * 6.5;
          const by = m.root.position.y + 1.2;
          const bz = m.root.position.z - cosY * 6.5;
          particles.emitContrail(bx + cosY * span, by, bz - sinY * span, scale);
          particles.emitContrail(bx - cosY * span, by, bz + sinY * span, scale);
        };
        emitTwinContrail(businessCruiser, 0.9);
        emitTwinContrail(cruiser, 1.15);
      }
    }

    fx.update(dt);
    group.updateMatrixWorld();
    contacts.commit(dt);
  };

  const setAirfieldVisible = (visible: boolean) => {
    airfield.group.visible = visible;
  };

  const world = new THREE.Vector3();
  const soundState = (listener: Vec3): AviationSoundState => {
    let planeDist = Infinity;
    // Parked planes are silent; runway planes and sky cruisers emit 3D distance-attenuated jet/prop roar
    for (const m of flyingPlanes) {
      if (!m.root.visible) continue;
      m.root.getWorldPosition(world);
      planeDist = Math.min(planeDist, Math.hypot(world.x - listener.x, world.y - listener.y, world.z - listener.z));
    }
    let heliDist = Infinity;
    let heliRpm = 0;
    let heliStutter = false;
    for (const h of helicopters.units) {
      if (h.state === 'destroyed') continue;
      const d = Math.hypot(h.pos.x - listener.x, h.pos.y - listener.y, h.pos.z - listener.z);
      if (d >= heliDist) continue;
      heliDist = d;
      heliRpm = h.rpm;
      heliStutter = h.state === 'webbed';
    }
    return { planeDist, heliDist, heliRpm, heliStutter };
  };

  const applyExplosions = (player: PlayerSimState) =>
    helicopters.takeExplosions().map((at) => {
      const dx = player.pos.x - at.x;
      const dy = player.pos.y - at.y;
      const dz = player.pos.z - at.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 24) {
        const flat = Math.max(0.5, Math.hypot(dx, dz));
        const power = 18 * (1 - d / 24);
        player.vel.x += (dx / flat) * power;
        player.vel.z += (dz / flat) * power;
        player.vel.y = Math.max(player.vel.y, power * 0.6);
        player.grounded = false;
        player.cameraTrauma = Math.min(1, player.cameraTrauma + 0.5);
      }
      return d;
    });

  const dispose = () => {
    airfield.dispose();
    fx.dispose();
    const seen = new Set<{ dispose: () => void }>();
    for (const root of [...parked.map((m) => m.root), businessCruiser.root, cruiser.root, helicopters.group]) {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        seen.add(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) seen.add(m);
      });
    }
    seen.forEach((s) => s.dispose());
    runway.dispose();
    group.clear();
  };

  const setVolumetricMood = (mode: SkyEnvironmentMode) => {
    runway.setVolumetricMood(mode);
    helicopters.setVolumetricMood(mode);
  };

  const applyGraphicsConfig = (cfg: GraphicsQualityConfig) => {
    airfield.applyGraphicsConfig(cfg);
    runway.applyGraphicsConfig(cfg);
    helicopters.applyGraphicsConfig(cfg);
  };

  update(0, { x: TEJGAON_RUNWAY.centerX, y: 0, z: TEJGAON_RUNWAY.centerZ });

  return {
    group,
    contacts,
    helicopters,
    runway,
    update,
    setAirfieldVisible,
    setVolumetricMood,
    applyGraphicsConfig,
    soundState,
    applyExplosions,
    dispose,
  };
}
