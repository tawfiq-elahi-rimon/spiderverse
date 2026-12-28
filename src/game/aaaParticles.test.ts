import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  computeScaledParticleCount,
  computeWindStreakIntensity,
  createAAAParticleSystem,
  createParticleTextureAtlas,
} from './aaaParticles';
import { getGraphicsConfig } from './graphicsConfig';

test('computeScaledParticleCount scales cleanly with High/Medium/Low particleScale presets', () => {
  const high = getGraphicsConfig('high').particleScale;
  const med = getGraphicsConfig('medium').particleScale;
  const low = getGraphicsConfig('low').particleScale;

  assert.equal(high, 1.0);
  assert.equal(med, 0.65);
  assert.equal(low, 0.35);

  const highCount = computeScaledParticleCount(20, high);
  const medCount = computeScaledParticleCount(20, med);
  const lowCount = computeScaledParticleCount(20, low);

  assert.equal(highCount, 20);
  assert.equal(medCount, 13);
  assert.equal(lowCount, 7);
  assert.ok(highCount > medCount && medCount > lowCount);

  assert.equal(computeScaledParticleCount(0, high), 0);
  assert.equal(computeScaledParticleCount(10, 0), 0);
  assert.equal(computeScaledParticleCount(1, low, true), 1);
});

test('computeWindStreakIntensity stays silent at <= 110 km/h and ramps smoothly to 1.0 at 450 km/h', () => {
  assert.equal(computeWindStreakIntensity(0), 0);
  assert.equal(computeWindStreakIntensity(80), 0);
  assert.equal(computeWindStreakIntensity(110), 0);
  const mid = computeWindStreakIntensity(280);
  assert.ok(mid > 0.45 && mid < 0.55, `Expected ~0.5 at 280 km/h, got ${mid}`);
  assert.equal(computeWindStreakIntensity(450), 1);
  assert.equal(computeWindStreakIntensity(600), 1);
});

test('createParticleTextureAtlas creates all 4 distinct particle textures and disposes cleanly', () => {
  const atlas = createParticleTextureAtlas();
  assert.ok(atlas.puff instanceof THREE.Texture);
  assert.ok(atlas.spark instanceof THREE.Texture);
  assert.ok(atlas.streak instanceof THREE.Texture);
  assert.ok(atlas.droplet instanceof THREE.Texture);
  assert.doesNotThrow(() => atlas.dispose());
});

test('AAAParticleSystem activates all 4 pools across kinetic emitters, expires cleanly, and honors particleScale', () => {
  const sys = createAAAParticleSystem(1.0);
  const camPos = new THREE.Vector3(0, 12, -20);

  // 1. High-speed wind streaks (> 110 km/h)
  sys.emitWindStreaks(0, 30, 0, 0, 0, 75, camPos.x, camPos.y, camPos.z, 270, 0.032);
  sys.update(0.016, camPos, 900);
  assert.ok(sys.getStats().activeStreaks > 0, 'Expected active wind streaks above 110 km/h');

  // 2. Braking sparks + dust
  sys.emitBrakingSparks(0, 14.3, 0, 0, -1, 1.4);
  sys.update(0.016, camPos, 900);
  assert.ok(sys.getStats().activeSparks > 0, 'Expected active braking sparks');
  assert.ok(sys.getStats().activePuffs > 0, 'Expected soft dust puffs alongside braking sparks');

  // 3. Agargaon Lake splash + low-skim water spray
  sys.emitWaterSplash(10, 0.08, 10, 1.2);
  sys.emitWaterSkimSpray(10, 0.08, 15, 0, 30, 2.5, 0.05);
  sys.update(0.016, camPos, 900);
  assert.ok(sys.getStats().activeDroplets > 0, 'Expected active water droplets');

  // 4. Web burst, hard landing, combat hit, tire smoke, contrail, rotor downwash, explosion, magic puff
  sys.emitWebBurst(2, 18, 4, true);
  sys.emitHardLandingDust(0, 0.1, 0, 28);
  sys.emitTakeoffDust(0, 0.1, 0, false);
  sys.emitCombatHit(5, 3, 5, true);
  sys.emitTireSmoke(100, 0.4, 200, 0, 1.2, -5, 6);
  sys.emitContrail(50, 260, 100, 1.0);
  sys.emitRotorDownwash(80, 0.1, 80, 6.0, 0.05);
  sys.emitHeliSmoke(80, 40, 80);
  sys.emitHeliSpark(80, 40, 80);
  sys.emitExplosion(80, 2, 80);
  sys.emitMagicPuff(12, 5, 12, '#10b981');
  sys.update(0.016, camPos, 900);
  assert.ok(sys.getStats().totalActive > 30, 'Expected rich combined active particle count');

  // Advance simulation beyond max lifetime (~3.5s) -> all particles expire cleanly to 0
  for (let i = 0; i < 120; i++) {
    sys.update(0.04, camPos, 900);
  }
  assert.equal(sys.getStats().totalActive, 0, 'All particles should expire cleanly back to 0');

  // Verify quality preset scaling reduces emitted particle counts on Low vs High
  sys.setParticleScale(getGraphicsConfig('high').particleScale);
  sys.emitExplosion(0, 2, 0);
  sys.update(0.016, camPos, 900);
  const highBurst = sys.getStats().totalActive;

  for (let i = 0; i < 120; i++) sys.update(0.04, camPos, 900);

  sys.setParticleScale(getGraphicsConfig('low').particleScale);
  assert.equal(sys.getParticleScale(), 0.35);
  sys.emitExplosion(0, 2, 0);
  sys.update(0.016, camPos, 900);
  const lowBurst = sys.getStats().totalActive;

  assert.ok(
    highBurst > lowBurst && lowBurst > 0,
    `Expected highBurst (${highBurst}) > lowBurst (${lowBurst}) > 0`,
  );

  assert.doesNotThrow(() => sys.dispose());
});
