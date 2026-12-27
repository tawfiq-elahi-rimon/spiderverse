import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { TEJGAON_RUNWAY } from './courses';
import { createInitialPlayerState } from './physics';
import { createRunwayTraffic, RUNWAY_Y } from './runwayTraffic';

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

test('aircraft stay on or above the runway, never exceed two, and keep apart', () => {
  const traffic = createRunwayTraffic(seeded(7));
  const phases = new Set<string>();
  const kinds = new Set<string>();
  let minGap = Infinity;
  for (let i = 0; i < 60 * 900; i++) {
    traffic.update(1 / 60);
    const flights = traffic.getActiveFlights();
    assert.ok(flights.length <= 2);
    for (const f of flights) {
      phases.add(f.phase);
      kinds.add(f.kind);
      assert.ok(f.y >= RUNWAY_Y - 1e-6);
      if (['rollout', 'pause', 'turn', 'takeoff'].includes(f.phase)) assert.equal(f.y, RUNWAY_Y);
    }
    if (flights.length === 2) {
      const [a, b] = flights;
      minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
    }
  }
  assert.equal(kinds.size, 4);
  for (const p of ['approach', 'rollout', 'pause', 'turn', 'takeoff', 'climb', 'fade']) assert.ok(phases.has(p), p);
  assert.ok(minGap > 45, `planes came within ${minGap.toFixed(1)} m`);
  traffic.dispose();
});

test('touching a plane pushes the player out without damage', () => {
  const traffic = createRunwayTraffic(seeded(3));
  for (let i = 0; i < 60 * 8; i++) traffic.update(1 / 60);
  const [f] = traffic.getActiveFlights();
  assert.ok(f);
  const at = new THREE.Vector3(f.x, f.y + 2, f.z)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), TEJGAON_RUNWAY.rotationY);
  const player = createInitialPlayerState(
    { x: TEJGAON_RUNWAY.centerX + at.x, y: at.y, z: TEJGAON_RUNWAY.centerZ + at.z },
    0,
  );
  const hp = player.hp;
  assert.equal(traffic.resolvePlayerCollision(player), true);
  assert.equal(player.hp, hp);
  assert.ok(Number.isFinite(player.pos.x + player.pos.y + player.pos.z));
  assert.ok(Math.hypot(player.vel.x, player.vel.z, player.vel.y) > 5);
  assert.equal(traffic.resolvePlayerCollision(player), false);
  traffic.dispose();
});
