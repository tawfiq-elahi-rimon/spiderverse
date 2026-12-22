import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILTIN_COURSES,
  DHAKA_CENTER,
  DHAKA_LEVEL0_RADIUS_M,
  METRO_STATIONS,
  generateCityBuildings,
  isInsideWater,
  latLngToWorld,
  worldToLatLng,
} from './courses.ts';
import {
  createInitialPlayerState,
  findBestSwingAnchor,
  getBaseFloorHeight,
  horizontalSpeed,
  stepPlayerSimulation,
} from './physics.ts';
import { getUnlockedRadiusM } from './progression.ts';
import type { InputSnapshot, VehicleCollider } from './types.ts';

function emptyInput(overrides: Partial<InputSnapshot> = {}): InputSnapshot {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    moveAxisX: 0,
    moveAxisZ: 0,
    sprint: false,
    walk: false,
    swingHeld: false,
    swingJustPressed: false,
    swingJustReleased: false,
    jumpHeld: false,
    jumpJustPressed: false,
    diveHeld: false,
    snapCameraJustPressed: false,
    ...overrides,
  };
}

test('Dhaka world <-> GPS coordinate conversion centers accurately on Shewrapara Metro Station', () => {
  const center = worldToLatLng(0, 0);
  assert.ok(Math.abs(center.lat - DHAKA_CENTER.lat) < 1e-6);
  assert.ok(Math.abs(center.lng - DHAKA_CENTER.lng) < 1e-6);

  const mirpur = METRO_STATIONS.find((s) => s.id === 'mirpur-10');
  const bijoy = METRO_STATIONS.find((s) => s.id === 'bijoy-sarani');
  assert.ok(mirpur && bijoy);
  // Mirpur 10 is north of Shewrapara (-Z), Bijoy Sarani is south (+Z)
  assert.ok(mirpur.z < -1500, `Expected Mirpur 10 north (-Z), got ${mirpur.z}`);
  assert.ok(bijoy.z > 2000, `Expected Bijoy Sarani south (+Z), got ${bijoy.z}`);

  // Round-trip accuracy within 1 meter
  const back = latLngToWorld(center.lat, center.lng);
  assert.ok(Math.hypot(back.x, back.z) < 0.01);
});

test('Dynamic circular Dhaka boundary clamps Level 0 inside 2.80km and expands smoothly at Level 5', () => {
  const buildings = generateCityBuildings();
  const level0Radius = getUnlockedRadiusM(0);
  assert.equal(level0Radius, DHAKA_LEVEL0_RADIUS_M);

  const state = createInitialPlayerState({ x: level0Radius - 10, y: 24, z: 0 }, Math.PI / 2, level0Radius);
  state.grounded = false;
  state.vel = { x: 65, y: 0, z: 0 };

  let clamped = false;
  for (let i = 0; i < 30; i++) {
    const ev = stepPlayerSimulation(
      state,
      emptyInput({ forward: true, sprint: true }),
      buildings,
      [],
      -1,
      i * 0.02,
      0.02,
      level0Radius,
    );
    if (ev.boundaryClamped) clamped = true;
    assert.ok(
      Math.hypot(state.pos.x, state.pos.z) <= level0Radius,
      `Player escaped Level 0 Dhaka limit: ${Math.hypot(state.pos.x, state.pos.z)}`,
    );
  }

  assert.equal(clamped, true, 'Expected boundaryClamped event when hitting Level 0 circular limit');
  assert.equal(
    state.nearBoundary,
    state.distanceFromCenter >= level0Radius - 280,
    'nearBoundary should trigger within 280m of unlocked radius',
  );

  // At Level 5 (4.10 km), player at 3.2 km east is freely playable and not near boundary
  const level5Radius = getUnlockedRadiusM(5);
  const expandedState = createInitialPlayerState({ x: 3200, y: 24, z: 0 }, Math.PI / 2, level5Radius);
  expandedState.grounded = false;
  const ev5 = stepPlayerSimulation(
    expandedState,
    emptyInput({ forward: true }),
    buildings,
    [],
    -1,
    0,
    0.02,
    level5Radius,
  );
  assert.equal(ev5.boundaryClamped, false, 'Player at 3.2km should not be clamped at Level 5 (4.1km)');
  assert.equal(expandedState.nearBoundary, false);
});

test('Web-swing pendulum attaches to Dhaka skyscrapers or MRT viaduct and builds tangential speed', () => {
  const buildings = generateCityBuildings();
  const course = BUILTIN_COURSES.freeroam;
  const state = createInitialPlayerState({ x: -16, y: 80, z: 25 }, Math.PI + 0.15);
  state.grounded = false;
  state.vel = { x: -4, y: -12, z: -16 };

  const anchor = findBestSwingAnchor(state.pos, state.vel, state.yaw, buildings);
  assert.ok(anchor !== null, 'Expected a Dhaka skyscraper or MRT anchor along Begum Rokeya Sarani');

  let t = 0;
  const dt = 1 / 60;
  let started = false;
  for (let i = 0; i < 70; i++) {
    const ev = stepPlayerSimulation(
      state,
      emptyInput({
        forward: true,
        swingHeld: true,
        swingJustPressed: i === 0,
      }),
      buildings,
      course.checkpoints,
      -1,
      t,
      dt,
    );
    if (ev.swingStarted) started = true;
    t += dt;
  }

  assert.equal(started, true, 'Expected swing to engage');
  assert.ok(horizontalSpeed(state.vel) > 20, `Expected high swing velocity, got ${horizontalSpeed(state.vel)}`);
});

test('Elevated MRT Line 6 viaduct deck supports landing above while allowing street movement underneath', () => {
  const streetY = getBaseFloorHeight(0, 0, 2);
  const viaductY = getBaseFloorHeight(0, 0, 15);
  assert.equal(streetY, 0, 'Street beneath viaduct should be Y=0');
  assert.ok(viaductY > 13.5, `Elevated MRT deck should be ~14.2m, got ${viaductY}`);
});

test('Vertical and horizontal wall-running engage smoothly against Dhaka building facades', () => {
  const testWall = [
    {
      id: 'wall-test',
      x: 0,
      z: -20,
      width: 40,
      depth: 10,
      height: 180,
      style: 'commercial' as const,
      paletteIndex: 0,
      hasWaterTank: false,
      hasRoofHouse: false,
      hasShopfront: false,
      shopIndex: 0,
      neighborhood: 'shewrapara' as const,
      unlockLevel: 0,
    },
  ];

  // Position Hero touching the south face (z = -15 + radius) facing North (yaw = PI)
  const state = createInitialPlayerState({ x: 0, y: 12, z: -13.9 }, Math.PI);
  state.grounded = false;

  // Press forward directly into wall -> vertical wall-run
  for (let i = 0; i < 12; i++) {
    stepPlayerSimulation(state, emptyInput({ forward: true }), testWall, [], -1, i * 0.016, 0.016);
  }
  assert.equal(state.wallClimbing, true, 'Should engage wall climbing');
  assert.equal(state.wallRunMode, 'vertical', 'Should enter vertical wall-run mode');
  assert.ok(state.pos.y > 14, `Expected upward vertical climb, got y=${state.pos.y}`);

  // Press right (D) along the facade -> horizontal wall-run
  for (let i = 0; i < 12; i++) {
    stepPlayerSimulation(state, emptyInput({ right: true }), testWall, [], -1, (12 + i) * 0.016, 0.016);
  }
  assert.equal(state.wallClimbing, true, 'Should stay attached during horizontal wall-run');
  assert.equal(state.wallRunMode, 'horizontal', 'Should switch to horizontal wall-run mode');
});

test('Mirpur 10 <-> Bijoy Sarani Run triggers checkpoint hit and course completion on final gate', () => {
  const buildings = generateCityBuildings();
  const course = BUILTIN_COURSES.metroRun;
  const lastIdx = course.checkpoints.length - 1;
  const lastCp = course.checkpoints[lastIdx];

  const state = createInitialPlayerState({ x: lastCp.x, y: lastCp.y, z: lastCp.z }, 0);
  const ev = stepPlayerSimulation(
    state,
    emptyInput(),
    buildings,
    course.checkpoints,
    lastIdx,
    52,
    0.016,
  );
  assert.equal(ev.checkpointHit, true);
  assert.equal(ev.courseCompleted, true);
});

test('360-degree camera orbit while standing idle leaves characterYaw unchanged until movement input', () => {
  const buildings = generateCityBuildings();
  const state = createInitialPlayerState({ x: 10, y: 0, z: 10 }, 0);
  state.grounded = true;
  const initialFacing = state.characterYaw;

  // Orbit camera 180 degrees around the idle hero (to look at front face)
  state.yaw += Math.PI;
  for (let i = 0; i < 20; i++) {
    stepPlayerSimulation(state, emptyInput(), buildings, [], -1, i * 0.016, 0.016);
  }
  assert.equal(
    state.characterYaw,
    initialFacing,
    'Orbiting camera while idle must NOT rotate characterYaw',
  );

  // Moving forward should now smoothly rotate characterYaw toward movement direction
  for (let i = 0; i < 25; i++) {
    stepPlayerSimulation(state, emptyInput({ forward: true }), buildings, [], -1, (20 + i) * 0.016, 0.016);
  }
  assert.ok(
    Math.abs(state.characterYaw - initialFacing) > 0.8,
    'Pressing W after camera orbit must turn characterYaw toward new heading',
  );
});

test('A/D keys provide crisp lateral mid-air and web-swing steering with visual banking', () => {
  const stateAir = createInitialPlayerState({ x: 0, y: 90, z: 0 }, Math.PI);
  stateAir.grounded = false;
  stateAir.vel = { x: 0, y: 0, z: -20 };

  for (let i = 0; i < 25; i++) {
    stepPlayerSimulation(stateAir, emptyInput({ right: true }), [], [], -1, i * 0.016, 0.016);
  }
  // Facing North (-Z), right is +X
  assert.ok(stateAir.vel.x > 8, `Expected strong +X air steer, got vx=${stateAir.vel.x}`);
  assert.ok(stateAir.steerBank > 0.3, `Expected positive steerBank on right steer, got ${stateAir.steerBank}`);
});

test('Agargaon Lake triggers realistic water sinking physics and allows SPACE jump escape', () => {
  assert.equal(isInsideWater(620, 880), true, 'Expected center of Agargaon Lake to be water');
  assert.equal(isInsideWater(0, 0), false, 'Expected Begum Rokeya Sarani to be dry land');

  const state = createInitialPlayerState({ x: 620, y: 1.5, z: 880 }, 0);
  state.grounded = false;
  state.vel = { x: 0, y: -6, z: 0 };

  let splashTriggered = false;
  for (let i = 0; i < 45; i++) {
    const ev = stepPlayerSimulation(state, emptyInput(), [], [], -1, i * 0.016, 0.016);
    if (ev.waterSplash) splashTriggered = true;
  }

  assert.equal(splashTriggered, true, 'Expected waterSplash event on lake entry');
  assert.equal(state.inWater, true, 'Expected hero to be submerged in water');
  assert.ok(state.pos.y < -0.5, `Expected hero to sink below water surface, got y=${state.pos.y}`);
  assert.ok(state.pos.y >= -6.3, 'Hero should rest above submerged lakebed floor');

  // Press SPACE to jump cleanly out of the water
  const jumpEv = stepPlayerSimulation(state, emptyInput({ jumpJustPressed: true }), [], [], -1, 1.0, 0.016);
  assert.equal(jumpEv.jumped, true);
  assert.ok(state.vel.y > 20, `Expected upward escape jump velocity > 20, got ${state.vel.y}`);
});

test('Moving Dhaka traffic vehicles deliver realistic speed & mass proportional knockback', () => {
  const testCollision = (vehicle: VehicleCollider) => {
    const state = createInitialPlayerState({ x: 11, y: 0, z: 20 }, 0);
    state.grounded = true;
    const ev = stepPlayerSimulation(state, emptyInput(), [], [], -1, 1.0, 0.016, DHAKA_LEVEL0_RADIUS_M, [
      vehicle,
    ]);
    return { ev, speed: horizontalSpeed(state.vel), state };
  };

  const rickshawHit = testCollision({
    id: 'rickshaw-test-0',
    kind: 'rickshaw',
    x: 11,
    y: 1.0,
    z: 20,
    vx: 0,
    vz: 4.5,
    speed: 4.5,
    halfW: 1.0,
    halfH: 1.1,
    halfL: 1.8,
  });

  const busHit = testCollision({
    id: 'bus-test-0',
    kind: 'bus',
    x: 11,
    y: 1.7,
    z: 20,
    vx: 0,
    vz: 14,
    speed: 14,
    halfW: 1.6,
    halfH: 1.8,
    halfL: 4.8,
  });

  assert.equal(rickshawHit.ev.vehicleHit, true);
  assert.equal(busHit.ev.vehicleHit, true);
  assert.ok(
    busHit.speed > rickshawHit.speed + 5,
    `Expected fast bus (${busHit.speed.toFixed(1)}) to knock hero farther than slow rickshaw (${rickshawHit.speed.toFixed(1)})`,
  );
  assert.ok(busHit.speed <= 26, `Expected knockback speed to remain realistically capped, got ${busHit.speed}`);
  assert.ok(busHit.state.knockbackTimer > 0.3, 'Expected brief knockback recovery timer');
});

test('West of Shewrapara has dense, solid collidable buildings balanced with East side', () => {
  const buildings = generateCityBuildings();
  const regular = buildings.filter((b) => b.style !== 'metroStation' && b.style !== 'metroPier');

  const westBuildings = regular.filter((b) => b.x < -80);
  const eastBuildings = regular.filter((b) => b.x > 80);
  const westShewrapara = regular.filter(
    (b) => b.x < -80 && b.x > -1000 && b.z > -600 && b.z < 600,
  );

  assert.ok(
    westBuildings.length >= 350,
    `Expected dense West-side Dhaka coverage (>= 350 solid buildings), got ${westBuildings.length}`,
  );
  assert.ok(
    eastBuildings.length >= 300,
    `Expected dense East-side Dhaka coverage (>= 300 solid buildings), got ${eastBuildings.length}`,
  );
  assert.ok(
    westShewrapara.length >= 60,
    `Expected dense West Shewrapara / Pirerbagh coverage (>= 60 solid buildings), got ${westShewrapara.length}`,
  );

  // Verify player CANNOT walk through a West Shewrapara building wall (exact AABB collision!)
  const target = westShewrapara[0];
  const state = createInitialPlayerState(
    { x: target.x + target.width * 0.5 + 3.0, y: 0, z: target.z },
    -Math.PI / 2, // Facing West (-X) directly into building
  );
  for (let i = 0; i < 45; i++) {
    stepPlayerSimulation(state, emptyInput({ forward: true }), buildings, [], -1, i * 0.016, 0.016);
  }
  assert.ok(
    state.pos.x >= target.x + target.width * 0.5 + 1.1,
    `Player clipped into West-side building ${target.id}: x=${state.pos.x}, wall=${target.x + target.width * 0.5}`,
  );
});

test('Metro Rail train supports Two-Stage unblocked impact, 2-3s smooth braking, hold-to-keep-stopped, and roof riding', () => {
  const train = {
    id: 'mrt6-test-1',
    x: 2.6,
    y: 14.32,
    z: 0,
    halfW: 1.65,
    height: 4.15,
    halfL: 52,
    vx: 0,
    vz: 38,
    speed: 38,
    dir: 1 as const,
  };

  // 1. Case B: Unblocked oncoming Metro train triggers Stage 1 bumper carry (~1.25s, strictly outside nose) -> Stage 2 upward+sideways knockback
  const hitState = createInitialPlayerState({ x: 2.6, y: 14.3, z: 53.5 }, Math.PI);
  const hitEv1 = stepPlayerSimulation(
    hitState,
    emptyInput(),
    [],
    [],
    -1,
    1.0,
    0.016,
    DHAKA_LEVEL0_RADIUS_M,
    [],
    [train],
  );
  assert.equal(hitEv1.trainCarryHit, true, 'Expected Stage 1 trainCarryHit on unblocked oncoming train impact');
  assert.ok(hitState.trainCarryTimer > 1.0, 'Expected ~1.25s Stage 1 front-bumper carry timer');
  assert.ok(
    hitState.pos.z >= train.z + train.halfL + 1.5,
    `Hero must stay strictly outside train front nose during Stage 1 carry (z=${hitState.pos.z})`,
  );

  // Step through Stage 1 carry until Stage 2 knockback launch fires
  let stage2Fired = false;
  const movingTrain = { ...train };
  for (let i = 0; i < 95; i++) {
    movingTrain.z += movingTrain.vz * 0.016;
    const ev = stepPlayerSimulation(
      hitState,
      emptyInput(),
      [],
      [],
      -1,
      1.0 + (i + 1) * 0.016,
      0.016,
      DHAKA_LEVEL0_RADIUS_M,
      [],
      [movingTrain],
    );
    if (!stage2Fired) {
      assert.ok(
        hitState.pos.z >= movingTrain.z + movingTrain.halfL + 1.4,
        `Hero clipped inside train nose during Stage 1 carry: heroZ=${hitState.pos.z}, noseZ=${movingTrain.z + movingTrain.halfL}`,
      );
    }
    if (ev.trainHit) {
      stage2Fired = true;
      break;
    }
  }
  assert.equal(stage2Fired, true, 'Expected Stage 2 trainHit knockback after Stage 1 carry');
  assert.ok(hitState.knockbackTimer > 0.4, 'Expected knockback recovery timer after Stage 2 launch');
  assert.ok(hitState.vel.y > 12, `Expected Stage 2 upward launch, got vy=${hitState.vel.y}`);
  assert.ok(Math.abs(hitState.vel.x) > 10, `Expected Stage 2 sideways clear launch, got vx=${hitState.vel.x}`);

  // 2. Case A: Holding Left Click brakes smoothly over ~2-3s with strict anti-clipping and holds at 0 km/h while held
  const brakeTrain = { ...train, z: 0, speed: 40, vz: 40 };
  const braceState = createInitialPlayerState({ x: 2.6, y: 14.3, z: 54.5 }, Math.PI);
  let elapsed = 0;
  const dt = 0.02;
  let stoppedAt = -1;
  for (let i = 0; i < 180; i++) {
    brakeTrain.z += brakeTrain.dir * brakeTrain.speed * dt;
    const ev = stepPlayerSimulation(
      braceState,
      emptyInput({ stopHeld: true }),
      [],
      [],
      -1,
      1.0 + elapsed,
      dt,
      DHAKA_LEVEL0_RADIUS_M,
      [],
      [brakeTrain],
    );
    assert.equal(braceState.stoppingActive, true, 'Expected stoppingActive while holding Left Click');
    assert.equal(ev.brakingTargetKind, 'train', 'Expected train braking event');
    assert.equal(ev.brakingTargetId, 'mrt6-test-1');
    assert.equal(ev.trainHit, false, 'Bracing hero should never take unblocked knockback');
    assert.ok(
      braceState.pos.z >= brakeTrain.z + brakeTrain.halfL + 1.7,
      `Bracing hero clipped into front nose: heroZ=${braceState.pos.z}, noseZ=${brakeTrain.z + brakeTrain.halfL}`,
    );

    if (brakeTrain.speed > 0) {
      brakeTrain.speed = Math.max(0, brakeTrain.speed - ev.brakingDecel * dt);
      brakeTrain.vz = brakeTrain.dir * brakeTrain.speed;
      if (brakeTrain.speed === 0) {
        stoppedAt = elapsed;
      }
    } else {
      // Once stopped at 0 km/h while Left Click remains held, brakingHoldStopped MUST stay true!
      assert.equal(ev.brakingHoldStopped, true, 'Held stopped train must emit brakingHoldStopped=true');
      break;
    }
    elapsed += dt;
  }
  assert.ok(
    stoppedAt >= 1.6 && stoppedAt <= 3.3,
    `Expected realistic 2-3s train braking stop duration, got ${stoppedAt.toFixed(2)}s`,
  );

  // 3. Landing on top of the Metro train roof supports standing & riding along!
  const roofState = createInitialPlayerState({ x: 2.6, y: 18.6, z: 10 }, 0);
  roofState.grounded = false;
  roofState.vel.y = -2;
  stepPlayerSimulation(
    roofState,
    emptyInput(),
    [],
    [],
    -1,
    1.0,
    0.016,
    DHAKA_LEVEL0_RADIUS_M,
    [],
    [train],
  );
  assert.equal(roofState.grounded, true, 'Expected hero to land safely on Metro train roof');
  assert.ok(roofState.pos.z > 10.3, `Expected train roof to carry hero forward, got z=${roofState.pos.z}`);
});

test('Open walkable MRT-6 Metro Stations allow passing straight through tracks, standing on platforms, concourse & roof', () => {
  const buildings = generateCityBuildings();
  const shewrapara = METRO_STATIONS.find((s) => s.id === 'shewrapara');
  assert.ok(shewrapara);

  // 1. Walking right down the center track inside Shewrapara station at deck height (y=14.2) is never ejected
  const trackState = createInitialPlayerState({ x: shewrapara.x, y: 14.22, z: shewrapara.z }, Math.PI);
  trackState.grounded = true;
  for (let i = 0; i < 20; i++) {
    stepPlayerSimulation(trackState, emptyInput({ forward: true }), buildings, [], -1, i * 0.016, 0.016);
  }
  assert.ok(
    trackState.pos.y >= 14.1 && trackState.pos.y <= 15.3,
    `Hero should walk freely inside open station track deck, got y=${trackState.pos.y}`,
  );
  assert.ok(
    Math.abs(trackState.pos.x - shewrapara.x) < 10,
    `Hero should not be ejected sideways out of open station, got x=${trackState.pos.x}`,
  );

  // 2. Standing on the raised East passenger platform lands cleanly at y = 15.15m
  const cos = Math.cos(shewrapara.corridorYaw);
  const sin = Math.sin(shewrapara.corridorYaw);
  const platX = shewrapara.x + 7.75 * cos;
  const platZ = shewrapara.z - 7.75 * sin;
  const platState = createInitialPlayerState({ x: platX, y: 15.6, z: platZ }, 0);
  platState.grounded = false;
  platState.vel.y = -4;
  for (let i = 0; i < 15; i++) {
    stepPlayerSimulation(platState, emptyInput(), buildings, [], -1, i * 0.016, 0.016);
  }
  assert.equal(platState.grounded, true, 'Hero should land on raised passenger platform');
  assert.ok(
    Math.abs(platState.pos.y - 15.15) < 0.2,
    `Expected passenger platform elevation ~15.15m, got y=${platState.pos.y}`,
  );

  // 3. Lower concourse floor supports walking underneath the track deck at y = 9.4m
  const concourseState = createInitialPlayerState({ x: shewrapara.x, y: 9.8, z: shewrapara.z }, 0);
  concourseState.grounded = false;
  concourseState.vel.y = -4;
  for (let i = 0; i < 15; i++) {
    stepPlayerSimulation(concourseState, emptyInput(), buildings, [], -1, i * 0.016, 0.016);
  }
  assert.equal(concourseState.grounded, true, 'Hero should stand on lower station concourse floor');
  assert.ok(
    Math.abs(concourseState.pos.y - 9.4) < 0.25,
    `Expected lower concourse elevation ~9.4m, got y=${concourseState.pos.y}`,
  );

  // 4. Overhead arched canopy roof supports landing at y = 24.6m
  const roofState = createInitialPlayerState({ x: shewrapara.x, y: 25.0, z: shewrapara.z }, 0);
  roofState.grounded = false;
  roofState.vel.y = -4;
  for (let i = 0; i < 15; i++) {
    stepPlayerSimulation(roofState, emptyInput(), buildings, [], -1, i * 0.016, 0.016);
  }
  assert.equal(roofState.grounded, true, 'Hero should land cleanly on top of arched station roof');
  assert.ok(
    Math.abs(roofState.pos.y - 24.6) < 0.25,
    `Expected station canopy roof elevation ~24.6m, got y=${roofState.pos.y}`,
  );
});

test('Ground-to-air Web-Swing (E) immediately lifts hero upward off Begum Rokeya Sarani with zero ground dragging', () => {
  const buildings = generateCityBuildings();
  // Standing on Begum Rokeya Sarani street level facing North along the avenue
  const state = createInitialPlayerState({ x: 14, y: 0, z: 240 }, Math.PI);
  state.grounded = true;
  state.vel = { x: 0, y: 0, z: -12 };

  const ev0 = stepPlayerSimulation(
    state,
    emptyInput({ forward: true, swingHeld: true, swingJustPressed: true }),
    buildings,
    [],
    -1,
    0,
    1 / 60,
  );
  assert.equal(ev0.swingStarted, true, 'Expected E from street level to attach immediately');
  assert.equal(state.grounded, false, 'Hero must immediately detach from ground on E swing');
  assert.ok(state.vel.y >= 15.5, `Expected immediate upward lift vel.y >= 15.5, got ${state.vel.y}`);

  // Simulate next 0.45s while holding E: hero must rise well above street level without dragging
  let maxAltitude = state.pos.y;
  for (let i = 1; i <= 28; i++) {
    stepPlayerSimulation(
      state,
      emptyInput({ forward: true, swingHeld: true }),
      buildings,
      [],
      -1,
      i / 60,
      1 / 60,
    );
    if (state.pos.y > maxAltitude) maxAltitude = state.pos.y;
  }
  assert.ok(maxAltitude > 4.5, `Expected hero to swing cleanly into the air (> 4.5m), maxY=${maxAltitude}`);
  assert.ok(state.pos.y > 2.5, `Hero should stay airborne and not drag on asphalt, y=${state.pos.y}`);
});

test('MRT-6 viaduct edges, overhead gantries, vault-zip, and flared pier wall-running work seamlessly', () => {
  const buildings = generateCityBuildings();

  // 1. Looking up from Begum Rokeya Sarani near viaduct finds elevated viaduct/gantry anchor
  const streetPos = { x: 12, y: 1.0, z: 320 };
  const anchor = findBestSwingAnchor(streetPos, { x: 0, y: 0, z: -8 }, Math.PI, buildings, -0.35);
  assert.ok(anchor !== null, 'Expected an elevated anchor when looking up at MRT-6 viaduct');
  assert.ok(anchor.point.y >= 15.0, `Expected elevated viaduct/gantry/building anchor >= 15m, got ${anchor.point.y}`);

  // 2. Pressing SPACE from street while looking up at viaduct launches high enough to vault onto viaduct deck
  const vaultState = createInitialPlayerState({ x: 10.5, y: 0, z: 320 }, Math.PI);
  vaultState.grounded = true;
  const vaultEv = stepPlayerSimulation(
    vaultState,
    emptyInput({ forward: true, jumpJustPressed: true }),
    buildings,
    [],
    -1,
    0,
    1 / 60,
    DHAKA_LEVEL0_RADIUS_M,
    [],
    [],
    -0.35,
  );
  assert.equal(vaultEv.jumped || vaultEv.zipped, true, 'Expected jump/zip launch toward viaduct');
  assert.ok(vaultState.vel.y >= 19.5, `Expected strong street-to-viaduct upward vault vel.y >= 19.5, got ${vaultState.vel.y}`);

  // 3. Running into a flared MRT-6 pier engages vertical wall-running up toward the viaduct!
  const pier = buildings.find((b) => b.style === 'metroPier' && Math.abs(b.z - 320) < 120);
  assert.ok(pier, 'Expected a metroPier near z=320');
  const pierState = createInitialPlayerState(
    { x: pier.x, y: 3.0, z: pier.z + pier.depth * 0.5 + 1.1 },
    Math.PI, // Facing North into south face of pier
  );
  pierState.grounded = false;
  for (let i = 0; i < 14; i++) {
    stepPlayerSimulation(pierState, emptyInput({ forward: true }), buildings, [], -1, i * 0.016, 0.016);
  }
  assert.equal(pierState.wallClimbing, true, 'Expected vertical wall-run to engage on flared MRT-6 pier');
  assert.equal(pierState.wallRunMode, 'vertical', 'Expected vertical wall-run mode on MRT-6 pier');
  assert.ok(pierState.pos.y > 4.8, `Expected hero to climb upward along MRT-6 pier, got y=${pierState.pos.y}`);
});

test('v5.0 Diagonal-corridor Metro Rail stopping (zero clipping/HP loss) and forward pushing (Left Click + W)', () => {
  // Diagonal MRT-6 corridor heading (~-13 deg)
  const dirX = -0.22;
  const dirZ = Math.sqrt(1 - dirX * dirX);
  const train = {
    id: 'mrt6-diag-1',
    x: 0,
    y: 14.32,
    z: 0,
    halfW: 1.65,
    height: 4.15,
    halfL: 52,
    vx: dirX * 36,
    vz: dirZ * 36,
    speed: 36,
    dir: 1 as const,
    dirX,
    dirZ,
  };

  // Position Spider-Man directly ahead of the diagonal nose at 54.8m along (dirX, dirZ)
  const state = createInitialPlayerState(
    { x: dirX * 54.8, y: 14.32, z: dirZ * 54.8 },
    Math.atan2(-dirX, -dirZ),
  );
  const initialHp = state.hp;
  const dt = 0.02;

  // Step 1: Hold Left Click to brake diagonal train to 0 km/h with ZERO HP loss & ZERO nose clipping
  for (let i = 0; i < 190; i++) {
    train.x += dirX * train.speed * dt;
    train.z += dirZ * train.speed * dt;
    const ev = stepPlayerSimulation(
      state,
      emptyInput({ stopHeld: true }),
      [],
      [],
      -1,
      1.0 + i * dt,
      dt,
      DHAKA_LEVEL0_RADIUS_M,
      [],
      [train],
    );
    assert.equal(ev.hpDamageTaken, 0, 'Bracing Hero must take 0 HP damage from Metro train');
    assert.equal(state.hp, initialHp, 'Hero HP must remain full while bracing');
    assert.equal(state.stoppingActive, true);
    const localForward = (state.pos.x - train.x) * dirX + (state.pos.z - train.z) * dirZ;
    assert.ok(
      localForward >= train.halfL + 1.5,
      `Diagonal bracing hero clipped inside nose: localForward=${localForward.toFixed(2)}`,
    );
    train.speed = Math.max(0, train.speed - ev.brakingDecel * dt);
    train.vx = dirX * train.speed;
    train.vz = dirZ * train.speed;
    if (train.speed === 0) break;
  }
  assert.equal(train.speed, 0, 'Expected diagonal Metro train to come to a complete 0 km/h stop');

  // Step 2: While still holding Left Click, press W (forward) to PUSH the stopped Metro train forward!
  const pushEv = stepPlayerSimulation(
    state,
    emptyInput({ stopHeld: true, forward: true }),
    [],
    [],
    -1,
    6.0,
    dt,
    DHAKA_LEVEL0_RADIUS_M,
    [],
    [train],
  );
  assert.equal(state.pushingActive, true, 'Expected pushingActive=true when holding Left Click + W on stopped train');
  assert.ok(
    Math.abs(pushEv.pushVelZ) > 3.0,
    `Expected strong forward train push velocity, got pushVelZ=${pushEv.pushVelZ}`,
  );
});

test('v5.0 Street vehicle stopping, forward pushing (Left Click + W), and gradual unblocked HP damage', () => {
  const bus: VehicleCollider = {
    id: 'bus-push-1',
    kind: 'bus',
    x: 11,
    y: 1.7,
    z: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    halfW: 1.6,
    halfH: 1.8,
    halfL: 4.8,
    dirX: 0,
    dirZ: 1,
  };

  // Pushing a stopped bus forward with Left Click + W
  const pushState = createInitialPlayerState({ x: 11, y: 0, z: 6.5 }, Math.PI);
  pushState.grounded = true;
  const pushEv = stepPlayerSimulation(
    pushState,
    emptyInput({ stopHeld: true, forward: true }),
    [],
    [],
    -1,
    2.0,
    0.016,
    DHAKA_LEVEL0_RADIUS_M,
    [bus],
    [],
  );
  assert.equal(pushState.pushingActive, true, 'Expected pushingActive=true on stopped street bus');
  assert.ok(Math.abs(pushEv.pushVelZ) > 4.0, `Expected non-zero bus pushVelZ, got ${pushEv.pushVelZ}`);

  // Unblocked fast bus impact deals gradual HP damage (5-8 HP, never instant 1-shot)
  const hitBus: VehicleCollider = { ...bus, id: 'bus-hit-1', z: 20, vz: 14, speed: 14 };
  const victimState = createInitialPlayerState({ x: 11, y: 0, z: 20 }, 0);
  victimState.grounded = true;
  const startHp = victimState.hp;
  const hitEv = stepPlayerSimulation(
    victimState,
    emptyInput(),
    [],
    [],
    -1,
    2.0,
    0.016,
    DHAKA_LEVEL0_RADIUS_M,
    [hitBus],
    [],
  );
  assert.equal(hitEv.vehicleHit, true);
  assert.ok(
    hitEv.hpDamageTaken >= 5 && hitEv.hpDamageTaken <= 10,
    `Expected gradual traffic HP damage (5..10), got ${hitEv.hpDamageTaken}`,
  );
  assert.equal(victimState.hp, startHp - hitEv.hpDamageTaken);
  assert.ok(victimState.hp > 85, 'Single vehicle hit must never one-shot Spider-Man');
});

test('v5.0 Building Wall-Clinging (Hold Left Click on any wall) holds zero gravity/sliding and allows SPACE wall-jump', () => {
  const testWall = [
    {
      id: 'cling-tower',
      x: 0,
      z: -20,
      width: 40,
      depth: 10,
      height: 180,
      style: 'commercial' as const,
      paletteIndex: 0,
      hasWaterTank: false,
      hasRoofHouse: false,
      hasShopfront: false,
      shopIndex: 0,
      neighborhood: 'shewrapara' as const,
      unlockLevel: 0,
    },
  ];

  // Spider-Man airborne beside the south face (z = -15) at y = 32m, holding Left Click (stopHeld)
  const state = createInitialPlayerState({ x: 0, y: 32, z: -13.6 }, Math.PI);
  state.grounded = false;
  state.vel = { x: 0, y: -9, z: 0 };

  for (let i = 0; i < 30; i++) {
    stepPlayerSimulation(state, emptyInput({ stopHeld: true }), testWall, [], -1, i * 0.016, 0.016);
  }
  assert.equal(state.wallClinging, true, 'Expected Spider-Man to cling firmly while holding Left Click');
  assert.equal(state.vel.y, 0, 'Wall-clinging hero must have zero downward velocity');
  assert.ok(
    Math.abs(state.pos.y - 32) < 0.25,
    `Wall-clinging hero must not slide down wall, y=${state.pos.y}`,
  );

  // Press SPACE while wall-clinging -> crisp wall-jump off the facade!
  const jumpEv = stepPlayerSimulation(
    state,
    emptyInput({ stopHeld: true, jumpJustPressed: true }),
    testWall,
    [],
    -1,
    0.6,
    0.016,
  );
  assert.equal(jumpEv.jumped, true, 'Expected SPACE while wall-clinging to trigger wall-jump');
  assert.equal(state.wallClinging, false, 'Wall-jump must release wallClinging');
  assert.ok(state.vel.y > 16, `Expected upward wall-jump impulse, got vy=${state.vel.y}`);
  assert.ok(state.vel.z > 8, `Expected outward wall-jump push off south face (+Z), got vz=${state.vel.z}`);
});



