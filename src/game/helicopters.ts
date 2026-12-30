import * as THREE from 'three';
import { HELIPADS, PAD_Y, runwayToWorld } from './airfield';
import type { AviationFx } from './aviationFx';
import { TEJGAON_RUNWAY } from './courses';
import { createHelicopterModel, type HelicopterLivery, type HelicopterModel } from './helicopterModel';
import type { GraphicsQualityConfig } from './graphicsConfig';
import type { SkyEnvironmentMode } from './skyEnvironment';
import type { Skyline } from './skyline';
import {
  createVolumetricBeamMaterial,
  getVolumetricMoodProfile,
  getVolumetricQualityFlags,
} from './volumetricLight';

export type HeliState =
  | 'parked' | 'cruise' | 'approach' | 'hover' | 'descend' | 'onPad' | 'liftoff'
  | 'webbed' | 'crashing' | 'destroyed';

/** States in which the helicopter is off the ground and can be web-trapped. */
const AIRBORNE: ReadonlySet<HeliState> = new Set(['cruise', 'approach', 'hover', 'descend', 'liftoff']);

export interface Helicopter {
  model: HelicopterModel;
  state: HeliState;
  timer: number;
  /** World position of the point between the skids. */
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  rpm: number;
  target: THREE.Vector3;
  pad: number;
}

export interface HelicopterFleet {
  group: THREE.Group;
  units: Helicopter[];
  update: (dt: number) => void;
  /** Picks a web-trap target along the aim direction, with generous assist. */
  findWebTarget: (from: THREE.Vector3, dir: THREE.Vector3) => Helicopter | null;
  webTrap: (heli: Helicopter) => boolean;
  /** World positions of impacts since the last call. */
  takeExplosions: () => THREE.Vector3[];
  setVolumetricMood: (mode: SkyEnvironmentMode) => void;
  applyGraphicsConfig: (cfg: GraphicsQualityConfig) => void;
}

const WEB_RANGE = 140;
const CITY_CENTER = { x: 350, z: 800 };
const CITY_RADIUS = 1000;

export function createHelicopterFleet(
  skyline: Skyline,
  fx: AviationFx,
  rng: () => number = Math.random,
): HelicopterFleet {
  const group = new THREE.Group();
  const explosions: THREE.Vector3[] = [];
  let landingTimer = 8;
  let clock = 0;
  const tmp = new THREE.Vector3();

  const newWaypoint = (h: Helicopter) => {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * CITY_RADIUS;
    h.target.set(CITY_CENTER.x + Math.cos(a) * r, 85 + rng() * 105, CITY_CENTER.z + Math.sin(a) * r);
  };

  const searchlightMat = createVolumetricBeamMaterial({
    color: 0xfff1d6,
    opacity: 0.34,
    intensity: 0.0,
    edgePower: 1.85,
    lengthPower: 1.65,
    sourceFade: 0.04,
    nearFadeStart: 2.5,
    nearFadeEnd: 10.0,
    axis: 'negY',
  });
  let searchlightEnabledByQuality = true;
  let searchlightIntensity = 0;

  const make = (livery: HelicopterLivery): Helicopter => {
    const model = createHelicopterModel(livery, searchlightMat);
    group.add(model.root);
    return {
      model, state: 'cruise', timer: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      yaw: 0, pitch: 0, roll: 0, rpm: 1, target: new THREE.Vector3(), pad: -1,
    };
  };

  const spawnInSky = (h: Helicopter) => {
    newWaypoint(h);
    h.pos.copy(h.target);
    h.pos.y = Math.max(h.pos.y, skyline.clearanceAt(h.pos.x, h.pos.z) + 25);
    newWaypoint(h);
    h.yaw = Math.atan2(h.target.x - h.pos.x, h.target.z - h.pos.z);
    h.vel.set(0, 0, 0);
    h.state = 'cruise';
    h.rpm = 1;
    h.pitch = 0;
    h.roll = 0;
    h.pad = -1;
    h.model.webWrap.visible = false;
    h.model.root.visible = true;
  };

  const flying = (['silver', 'rescue', 'navy'] as const).map(make);
  flying.forEach(spawnInSky);

  // Two permanently parked machines on pads 1 and 3; pads 0 and 2 stay free for visitors
  const parked = [
    { livery: 'silver' as const, pad: 1 },
    { livery: 'rescue' as const, pad: 3 },
  ].map(({ livery, pad }) => {
    const h = make(livery);
    runwayToWorld(HELIPADS[pad].x, PAD_Y, HELIPADS[pad].z, h.pos);
    h.yaw = TEJGAON_RUNWAY.rotationY - Math.PI / 2;
    h.state = 'parked';
    h.pad = pad;
    h.rpm = 0.08;
    return h;
  });

  const units = [...flying, ...parked];
  const padFree = (pad: number) => !units.some((h) => h.pad === pad && h.state !== 'destroyed');

  /** Height needed to clear every roof along the next few seconds of flight. */
  const safeAltitude = (h: Helicopter, dirX: number, dirZ: number) => {
    let roof = 0;
    for (let d = 0; d <= 240; d += 30) {
      roof = Math.max(roof, skyline.clearanceAt(h.pos.x + dirX * d, h.pos.z + dirZ * d));
    }
    return roof > 0 ? roof + 20 : 0;
  };

  const flyTo = (h: Helicopter, dt: number, altitude: number, maxSpeed: number) => {
    const dx = h.target.x - h.pos.x;
    const dz = h.target.z - h.pos.z;
    const dist = Math.hypot(dx, dz);
    const want = dist > 0.01 ? Math.atan2(dx, dz) : h.yaw;
    const turn = Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw));
    // Tight turns near the target, so the machine does not orbit the pad
    const rate = dist < 160 ? 3 : 0.7;
    h.yaw += THREE.MathUtils.clamp(turn, -rate * dt, rate * dt);
    const align = dist < 160 ? Math.max(0, Math.cos(turn)) : 1;
    const speed = Math.min(maxSpeed, dist * 0.45) * align;
    const dirX = Math.sin(h.yaw);
    const dirZ = Math.cos(h.yaw);
    h.pos.x += dirX * speed * dt;
    h.pos.z += dirZ * speed * dt;
    const goal = Math.max(altitude, safeAltitude(h, dirX, dirZ));
    h.pos.y += THREE.MathUtils.clamp(goal - h.pos.y, -16 * dt, 40 * dt);
    h.pitch += (speed * 0.005 - h.pitch) * Math.min(1, dt * 2);
    h.roll += (THREE.MathUtils.clamp(-turn * 0.4, -0.25, 0.25) - h.roll) * Math.min(1, dt * 2);
    return dist;
  };

  const settle = (h: Helicopter, dt: number) => {
    h.pitch += (0 - h.pitch) * Math.min(1, dt * 3);
    h.roll += (0 - h.roll) * Math.min(1, dt * 3);
  };

  const dispatchLanding = () => {
    if (flying.some((h) => ['approach', 'hover', 'descend', 'onPad', 'liftoff'].includes(h.state))) return false;
    const pad = [0, 2].find(padFree);
    const h = flying.find((u) => u.state === 'cruise');
    if (pad === undefined || !h) return false;
    h.pad = pad;
    h.state = 'approach';
    runwayToWorld(HELIPADS[pad].x, PAD_Y, HELIPADS[pad].z, h.target);
    return true;
  };

  const crash = (h: Helicopter) => {
    h.state = 'destroyed';
    h.pad = -1;
    h.timer = 18 + rng() * 10;
    h.model.root.visible = false;
    fx.explode(h.pos.x, h.pos.y, h.pos.z);
    explosions.push(h.pos.clone());
  };

  const step = (h: Helicopter, dt: number) => {
    switch (h.state) {
      case 'cruise':
        h.rpm = 1;
        if (flyTo(h, dt, h.target.y, 30) < 70) newWaypoint(h);
        break;
      case 'approach': {
        const dist = flyTo(h, dt, PAD_Y + 38, 30);
        if (dist < 1.5) {
          h.state = 'hover';
          h.timer = 2;
        }
        break;
      }
      case 'hover':
        settle(h, dt);
        h.pos.x += (h.target.x - h.pos.x) * Math.min(1, dt * 2);
        h.pos.z += (h.target.z - h.pos.z) * Math.min(1, dt * 2);
        h.timer -= dt;
        if (h.timer <= 0) h.state = 'descend';
        break;
      case 'descend': {
        settle(h, dt);
        const height = h.pos.y - PAD_Y;
        h.pos.y = Math.max(PAD_Y, h.pos.y - THREE.MathUtils.clamp(height * 0.5, 1.2, 8) * dt);
        if (h.pos.y <= PAD_Y) {
          h.state = 'onPad';
          h.timer = 9;
        }
        break;
      }
      case 'onPad':
        h.timer -= dt;
        // Throttle down, idle, then spool back up
        h.rpm = h.timer > 3 ? Math.max(0.25, h.rpm - dt * 0.3) : Math.min(1, h.rpm + dt * 0.3);
        if (h.timer <= 0) h.state = 'liftoff';
        break;
      case 'liftoff':
        h.rpm = 1;
        h.pos.y += 9 * dt;
        h.pitch = Math.min(0.14, h.pitch + dt * 0.05);
        if (h.pos.y > 45) {
          h.state = 'cruise';
          h.pad = -1;
          newWaypoint(h);
        }
        break;
      case 'webbed':
        h.timer -= dt;
        // Jerky stall
        h.rpm = Math.max(0.05, h.timer * (0.55 + Math.random() * 0.45));
        h.roll = Math.sin(clock * 23) * 0.12;
        h.pos.addScaledVector(h.vel, dt);
        h.vel.multiplyScalar(Math.max(0, 1 - dt));
        fx.spark(h.pos.x, h.pos.y + 4, h.pos.z);
        if (h.timer <= 0) {
          h.state = 'crashing';
          h.timer = 0;
        }
        break;
      case 'crashing':
        h.timer += dt;
        h.rpm = 0.05;
        h.vel.y -= 22 * dt;
        h.pos.addScaledVector(h.vel, dt);
        h.yaw += (2 + h.timer * 3) * dt;
        h.pitch = Math.min(0.6, h.pitch + dt * 0.4);
        h.roll = Math.sin(h.timer * 5) * 0.5;
        fx.smoke(h.pos.x, h.pos.y + 3, h.pos.z);
        if (Math.random() < 0.6) fx.spark(h.pos.x, h.pos.y + 3, h.pos.z);
        if (h.pos.y <= 0.1 || h.timer > 12 || skyline.isInside(h.pos.x, h.pos.y + 1, h.pos.z)) {
          h.pos.y = Math.max(0.1, h.pos.y);
          crash(h);
        }
        break;
      case 'destroyed':
        h.timer -= dt;
        if (h.timer <= 0) {
          if (parked.includes(h)) {
            // A wrecked pad machine is replaced by a fresh one in the sky later
            parked.splice(parked.indexOf(h), 1);
            flying.push(h);
          }
          spawnInSky(h);
        }
        break;
      case 'parked':
        break;
    }
  };

  const update = (dt: number) => {
    clock += dt;
    landingTimer -= dt;
    if (landingTimer <= 0 && dispatchLanding()) landingTimer = 25 + rng() * 20;
    const strobeOn = (clock + 0.5) % 1.1 < 0.09;
    searchlightMat.uniforms.uTime.value = clock;
    const beamAllowed = searchlightEnabledByQuality && searchlightIntensity > 0.01;
    for (let idx = 0; idx < units.length; idx++) {
      const h = units[idx];
      if (h.state !== 'webbed' && h.state !== 'crashing') {
        tmp.copy(h.pos);
        step(h, dt);
        if ((h.state as HeliState) !== 'webbed' && dt > 0) h.vel.copy(h.pos).sub(tmp).divideScalar(dt);
      } else {
        step(h, dt);
      }
      const { root, mainRotor, tailRotor, strobe, searchlight } = h.model;
      root.position.copy(h.pos);
      root.rotation.set(h.pitch, h.yaw, h.roll);
      mainRotor.rotation.y += dt * 34 * h.rpm;
      tailRotor.rotation.x += dt * 48 * h.rpm;
      strobe.visible = strobeOn;

      const beamOn = beamAllowed && AIRBORNE.has(h.state);
      searchlight.visible = beamOn;
      if (beamOn) {
        searchlight.rotation.y = Math.sin(clock * 0.85 + idx * 2.15) * 0.30;
      }

      // Circular ground rotor downwash dust under low-hovering/spooling helicopters (< 18m)
      if (
        dt > 0 &&
        h.state !== 'destroyed' &&
        h.state !== 'parked' &&
        h.rpm > 0.35
      ) {
        const groundHeight = h.pos.y - PAD_Y;
        if (groundHeight >= -0.4 && groundHeight < 18) {
          fx.downwash(h.pos.x, PAD_Y, h.pos.z, Math.max(0.6, groundHeight), dt);
        }
      }
    }
  };

  const findWebTarget = (from: THREE.Vector3, dir: THREE.Vector3): Helicopter | null => {
    let best: Helicopter | null = null;
    let bestScore = 0.82;
    for (const h of units) {
      if (!AIRBORNE.has(h.state)) continue;
      tmp.set(h.pos.x, h.pos.y + 3, h.pos.z).sub(from);
      const dist = tmp.length();
      if (dist > WEB_RANGE || dist < 0.1) continue;
      // Anything very close is fair game even when not aimed at squarely
      const score = dist < 30 ? 1 + (30 - dist) / 30 : tmp.dot(dir) / dist;
      if (score > bestScore) {
        best = h;
        bestScore = score;
      }
    }
    return best;
  };

  const webTrap = (h: Helicopter): boolean => {
    if (!AIRBORNE.has(h.state)) return false;
    h.state = 'webbed';
    h.timer = 1.4;
    h.pad = -1;
    h.model.webWrap.visible = true;
    return true;
  };

  const syncSearchlights = () => {
    const beamAllowed = searchlightEnabledByQuality && searchlightIntensity > 0.01;
    searchlightMat.uniforms.uIntensity.value = beamAllowed ? searchlightIntensity : 0;
    for (const h of units) {
      h.model.searchlight.visible = beamAllowed && AIRBORNE.has(h.state);
    }
  };

  const setVolumetricMood = (mode: SkyEnvironmentMode) => {
    const profile = getVolumetricMoodProfile(mode);
    searchlightIntensity = profile.heliIntensity;
    searchlightMat.uniforms.uColor.value.setHex(profile.heliColor);
    syncSearchlights();
  };

  const applyGraphicsConfig = (cfg: GraphicsQualityConfig) => {
    searchlightEnabledByQuality = getVolumetricQualityFlags(cfg.quality).helicopter;
    syncSearchlights();
  };

  update(0);

  const none: THREE.Vector3[] = [];
  const takeExplosions = () => (explosions.length ? explosions.splice(0) : none);

  return {
    group,
    units,
    update,
    findWebTarget,
    webTrap,
    takeExplosions,
    setVolumetricMood,
    applyGraphicsConfig,
  };
}
