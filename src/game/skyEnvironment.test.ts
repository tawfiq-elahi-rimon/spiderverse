import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SKY_PRESETS } from './courses';
import { GRAPHICS_PRESETS, computeHorizonFogRange } from './graphicsConfig';
import { computeSunDirection, getSkyDomeConfig } from './skyEnvironment';

test('computeSunDirection returns normalized vectors with expected elevation and azimuth', () => {
  const northHorizon = computeSunDirection(0, 0);
  assert.ok(Math.abs(northHorizon.length() - 1) < 1e-6);
  assert.ok(Math.abs(northHorizon.x) < 1e-6);
  assert.ok(Math.abs(northHorizon.y) < 1e-6);
  assert.ok(Math.abs(northHorizon.z + 1) < 1e-6);

  const zenith = computeSunDirection(Math.PI / 2, 0.7);
  assert.ok(Math.abs(zenith.length() - 1) < 1e-6);
  assert.ok(Math.abs(zenith.y - 1) < 1e-6);

  const out = new THREE.Vector3();
  const res = computeSunDirection(0.42, -0.35, out);
  assert.equal(res, out);
  assert.ok(Math.abs(out.length() - 1) < 1e-6);
});

test('getSkyDomeConfig aligns horizon fog, stars, and sun elevation across Day, Sunset, Night, and Battleworld', () => {
  const day = getSkyDomeConfig('day');
  const sunset = getSkyDomeConfig('sunset');
  const night = getSkyDomeConfig('night');
  const battleworld = getSkyDomeConfig('battleworld');

  // Horizon fog must match SKY_PRESETS exactly so distant chunks dissolve invisibly
  assert.equal(day.fogColor, SKY_PRESETS.day.fogColor);
  assert.equal(sunset.fogColor, SKY_PRESETS.sunset.fogColor);
  assert.equal(night.fogColor, SKY_PRESETS.night.fogColor);
  assert.equal(battleworld.fogColor, '#fef3c7');

  // Sun/moon direction unit vectors & elevation hierarchy: Day high, Night mid, Sunset low golden-hour
  for (const cfg of [day, sunset, night, battleworld]) {
    assert.ok(Math.abs(cfg.sunDirection.length() - 1) < 1e-6);
    assert.ok(cfg.sunDirection.y > 0);
  }
  assert.ok(day.sunDirection.y > night.sunDirection.y);
  assert.ok(night.sunDirection.y > sunset.sunDirection.y);
  assert.ok(sunset.sunDirection.y < 0.25, 'Sunset sun should sit low near the horizon');

  // Stars & atmospheric scatter checks
  assert.equal(day.starIntensity, 0);
  assert.ok(night.starIntensity >= 0.85, 'Night sky should render crisp upper-sky stars');
  assert.ok(sunset.mieIntensity > day.mieIntensity, 'Sunset should exhibit richer golden Mie scatter');
  assert.ok(night.urbanGlowIntensity > day.urbanGlowIntensity, 'Night should include warm Dhaka urban horizon glow');
});

test('SKY_PRESETS lighting rig and night skyscraper window glow match Day/Sunset/Night targets', () => {
  assert.equal(SKY_PRESETS.day.keyLightIntensity, 2.4);
  assert.equal(SKY_PRESETS.sunset.keyLightIntensity, 2.6);
  assert.equal(SKY_PRESETS.night.keyLightIntensity, 1.0);
  assert.ok(SKY_PRESETS.night.windowGlow >= 1.35, 'Night skyscrapers should glow warmly');
  assert.ok(SKY_PRESETS.sunset.windowGlow > SKY_PRESETS.day.windowGlow);
});

test('GRAPHICS_PRESETS cleanly gates PMREM reflections and procedural sky clouds across High/Medium/Low', () => {
  assert.equal(GRAPHICS_PRESETS.high.environmentIntensity, 1.0);
  assert.equal(GRAPHICS_PRESETS.high.enableSkyClouds, true);

  assert.equal(GRAPHICS_PRESETS.medium.environmentIntensity, 0.75);
  assert.equal(GRAPHICS_PRESETS.medium.enableSkyClouds, true);

  assert.equal(GRAPHICS_PRESETS.low.environmentIntensity, 0.0);
  assert.equal(GRAPHICS_PRESETS.low.enableSkyClouds, false);

  // Sky dome radius (0.9 * cameraFar) must always stay strictly inside cameraFar and beyond fog far
  for (const q of ['high', 'medium', 'low'] as const) {
    const { far, cameraFar } = computeHorizonFogRange(GRAPHICS_PRESETS[q].chunkDrawRadius);
    const domeRadius = Math.max(850, Math.round(cameraFar * 0.9));
    assert.ok(domeRadius < cameraFar, `${q} dome radius must stay inside cameraFar`);
    assert.ok(domeRadius > far, `${q} dome radius must sit beyond fog far`);
  }
});
