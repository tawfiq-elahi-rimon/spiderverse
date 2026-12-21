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

test('Metro Rail train supports roof riding, unblocked knockback, and Left-Click superhero stopping power', () => {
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

  // 1. Unblocked collision in front of oncoming high-speed train triggers knockback
  const hitState = createInitialPlayerState({ x: 2.6, y: 14.3, z: 50 }, Math.PI);
  const hitEv = stepPlayerSimulation(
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
  assert.equal(hitEv.trainHit, true, 'Expected unblocked oncoming Metro train to trigger trainHit');
  assert.ok(hitState.knockbackTimer > 0.4, 'Expected knockback recovery timer after train impact');

  // 2. Holding Left Click (stopHeld) in front of oncoming Metro train activates heroic braking!
  const braceState = createInitialPlayerState({ x: 2.6, y: 14.3, z: 58 }, Math.PI);
  const braceEv = stepPlayerSimulation(
    braceState,
    emptyInput({ stopHeld: true }),
    [],
    [],
    -1,
    1.0,
    0.016,
    DHAKA_LEVEL0_RADIUS_M,
    [],
    [train],
  );
  assert.equal(braceState.stoppingActive, true, 'Expected stoppingActive when holding Left Click');
  assert.equal(braceEv.brakingTargetKind, 'train', 'Expected train braking event');
  assert.equal(braceEv.brakingTargetId, 'mrt6-test-1');
  assert.equal(braceEv.trainHit, false, 'Bracing hero should not take unblocked knockback');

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

