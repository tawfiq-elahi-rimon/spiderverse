import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HELIPADS, PAD_Y, runwayToWorld } from './airfield';
import { createAviation } from './aviation';
import { generateCityBuildings } from './courses';
import { createInitialPlayerState, stepPlayerSimulation } from './physics';
import type { InputSnapshot, PlayerSimState } from './types';

const buildings = generateCityBuildings();
const DT = 1 / 60;

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

const idle = {
  forward: false, backward: false, left: false, right: false, moveAxisX: 0, moveAxisZ: 0,
  sprint: false, walk: false, swingHeld: false, swingJustPressed: false, swingJustReleased: false,
  jumpHeld: false, jumpJustPressed: false, diveHeld: false, stopHeld: false,
  attackJustPressed: false, webShotJustPressed: false, snapCameraJustPressed: false,
} as InputSnapshot;

function frame(
  av: ReturnType<typeof createAviation>,
  player: PlayerSimState,
  input: InputSnapshot = idle,
  airAnchor = input.swingHeld ? av.contacts.findAirAnchor(player.pos, player.yaw, -0.5) : null,
) {
  av.update(DT, player.pos);
  av.contacts.carry(player);
  stepPlayerSimulation(player, input, buildings, [], 0, 0, DT, 10200, [], [], -0.5, { airAnchor });
  av.contacts.resolve(player);
}

test('helipads: two machines stay parked, two pads receive visitors', () => {
  assert.ok(HELIPADS.length >= 3);
  const av = createAviation(buildings, seeded(11));
  const parked = av.helicopters.units.filter((h) => h.state === 'parked');
  assert.equal(parked.length, 2);
  const seen = new Set<string>();
  const landedOn = new Set<number>();
  for (let i = 0; i < 60 * 600; i++) {
    av.update(DT, { x: 0, y: 0, z: 0 });
    const airborne = av.helicopters.units.filter((h) => !['parked', 'onPad', 'destroyed'].includes(h.state));
    assert.ok(airborne.length >= 2 && airborne.length <= 3, `${airborne.length} airborne`);
    for (const h of av.helicopters.units) {
      seen.add(h.state);
      if (h.state === 'onPad') {
        landedOn.add(h.pad);
        const pad = runwayToWorld(HELIPADS[h.pad].x, PAD_Y, HELIPADS[h.pad].z);
        assert.ok(h.pos.distanceTo(pad) < 2);
      }
    }
  }
  for (const state of ['cruise', 'approach', 'hover', 'descend', 'onPad', 'liftoff']) assert.ok(seen.has(state), state);
  assert.ok(landedOn.size > 0 && [...landedOn].every((p) => p === 0 || p === 2));
  av.dispose();
});

test('riding: standing on a flying airliner moves with it, and jumping leaves it', () => {
  const av = createAviation(buildings, seeded(5));
  // The cruiser is the last plane root added to the top-level group
  const cruiser = av.group.children.at(-1)!;
  const top = new THREE.Vector3(0, 3.7 + 1.8 + 1.5, 4).applyMatrix4(cruiser.matrixWorld);
  const player = createInitialPlayerState({ x: top.x, y: top.y, z: top.z }, 0, 10200, 100);
  player.grounded = false;
  // Arriving at the airliner's own speed, as at the end of a good swing
  player.vel.x = Math.sin(cruiser.rotation.y) * 55;
  player.vel.z = Math.cos(cruiser.rotation.y) * 55;
  for (let i = 0; i < 90; i++) frame(av, player);
  assert.ok(av.contacts.ridingId(), 'landed');
  const before = cruiser.worldToLocal(new THREE.Vector3(player.pos.x, player.pos.y, player.pos.z));
  const startX = player.pos.x;
  const startZ = player.pos.z;
  for (let i = 0; i < 180; i++) frame(av, player);
  const after = cruiser.worldToLocal(new THREE.Vector3(player.pos.x, player.pos.y, player.pos.z));
  assert.ok(Math.hypot(player.pos.x - startX, player.pos.z - startZ) > 140, 'carried');
  assert.ok(before.distanceTo(after) < 0.5, 'stays put on the deck');
  assert.equal(player.hp, 100);
  frame(av, player, { ...idle, jumpJustPressed: true, jumpHeld: true });
  frame(av, player);
  assert.equal(av.contacts.ridingId(), null);
  assert.ok(Math.hypot(player.vel.x, player.vel.z) > 40, 'keeps the momentum');
  av.dispose();
});

test('web anchor: follows the flying helicopter while swinging', () => {
  const av = createAviation(buildings, seeded(9));
  const heli = av.helicopters.units[0];
  const player = createInitialPlayerState({ x: heli.pos.x, y: heli.pos.y - 30, z: heli.pos.z - 8 }, 0, 10200, 100);
  player.grounded = false;
  const held = { ...idle, swingHeld: true };
  frame(av, player, { ...held, swingJustPressed: true });
  assert.ok(player.anchor?.buildingId.startsWith('air:heli'), player.anchor?.buildingId);
  for (let i = 0; i < 120; i++) frame(av, player, held);
  assert.ok(player.swinging && player.anchor);
  const a = player.anchor.point;
  assert.ok(Math.hypot(a.x - heli.pos.x, a.z - heli.pos.z) < 4, 'anchor stayed on the helicopter');
  av.dispose();
});

test('web-crash: webbed, falls, explodes, and a replacement arrives', () => {
  const av = createAviation(buildings, seeded(21));
  const heli = av.helicopters.units[0];
  const from = heli.pos.clone().add(new THREE.Vector3(0, -10, -60));
  const dir = heli.pos.clone().sub(from).normalize();
  const target = av.helicopters.findWebTarget(from, dir);
  assert.ok(target);
  assert.equal(av.helicopters.webTrap(target), true);
  assert.equal(av.helicopters.webTrap(target), false);
  assert.ok(target.model.webWrap.visible);
  const player = createInitialPlayerState({ x: 9000, y: 0, z: 9000 }, 0);
  const states = new Set<string>();
  let blasts = 0;
  for (let i = 0; i < 60 * 45; i++) {
    av.update(DT, player.pos);
    states.add(target.state);
    blasts += av.applyExplosions(player).length;
    if (states.has('destroyed') && target.state === 'cruise') break;
  }
  assert.equal(blasts, 1);
  for (const s of ['webbed', 'crashing', 'destroyed', 'cruise']) assert.ok(states.has(s), s);
  assert.ok(!target.model.webWrap.visible && target.model.root.visible);
  assert.equal(player.hp, 100);
  av.dispose();
});

test('effortless top-deck landing on moving plane & helicopter triggers zero knockback and allows walking', () => {
  const av = createAviation(buildings, seeded(31));
  // Drop directly from above onto the moving cruiser without matching its horizontal speed
  const cruiser = av.group.children.at(-1)!;
  const above = new THREE.Vector3(0, 3.7 + 1.8 + 1.2, 2).applyMatrix4(cruiser.matrixWorld);
  const player = createInitialPlayerState({ x: above.x, y: above.y, z: above.z }, cruiser.rotation.y, 10200, 100);
  player.grounded = false;
  player.vel.x = 0;
  player.vel.y = -4;
  player.vel.z = 0;

  for (let i = 0; i < 30; i++) frame(av, player);
  assert.ok(av.contacts.ridingId(), 'effortlessly plants feet on top of moving airliner');
  assert.equal(player.grounded, true);
  assert.equal(player.knockbackTimer, 0, 'zero knockback when landing from above');
  assert.equal(player.hp, 100);

  // Walk forward along the fuselage spine while riding
  const localStart = cruiser.worldToLocal(new THREE.Vector3(player.pos.x, player.pos.y, player.pos.z));
  for (let i = 0; i < 20; i++) frame(av, player, { ...idle, forward: true });
  assert.ok(av.contacts.ridingId(), 'still riding while walking along fuselage');
  const localAfter = cruiser.worldToLocal(new THREE.Vector3(player.pos.x, player.pos.y, player.pos.z));
  assert.ok(localAfter.z > localStart.z + 1.2, 'player walked forward along the fuselage');

  // Landing on a flying helicopter's rotor-clear top deck
  av.contacts.reset();
  const heli = av.helicopters.units[0];
  const heliTop = new THREE.Vector3(0, 5.8, 0).applyMatrix4(heli.model.root.matrixWorld);
  const heliRider = createInitialPlayerState({ x: heliTop.x, y: heliTop.y, z: heliTop.z }, 0, 10200, 100);
  heliRider.grounded = false;
  heliRider.vel.y = -3;
  for (let i = 0; i < 20; i++) frame(av, heliRider);
  assert.ok(av.contacts.ridingId()?.startsWith('heli'), `riding helicopter (${av.contacts.ridingId()})`);
  assert.equal(heliRider.knockbackTimer, 0);
  assert.equal(heliRider.hp, 100);

  // Hiding static airfield props does not stop flying helicopters or cruisers
  av.setAirfieldVisible(false);
  const beforeX = cruiser.position.x;
  const beforeZ = cruiser.position.z;
  av.update(DT * 10, { x: 0, y: 0, z: 0 });
  assert.ok(Math.hypot(cruiser.position.x - beforeX, cruiser.position.z - beforeZ) > 5);
  av.dispose();
});

