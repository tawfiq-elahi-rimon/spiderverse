import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  CHUNK_SIZE_M,
  ChunkStreamer,
  SHADOW_CAST_MAX_RADIUS_M,
  expandBoundingBox,
  getChunkCenter,
  getChunkKey,
  type SpatialChunk,
} from './chunkStreaming';
import { SKY_PRESETS, generateCityBuildings } from './courses';
import { getSkyDomeConfig } from './skyEnvironment';
import {
  AVIATION_BEACON_HEX,
  BEACON_UPDATE_INTERVAL_S,
  FACADE_ARCHETYPE_SPECS,
  ROOFTOP_CROWN_PALETTE,
  computeAtmosphericFogRange,
  computeAviationBeaconPulse,
  computeFacadeEmissiveIntensity,
  getDistantSilhouetteColorHex,
  getFacadeAnisotropy,
  isNightSkylineAccentVisible,
  selectFacadeSlotForBuilding,
  shouldHaveRooftopCrown,
} from './skylineLighting';

test('True Day/Night separation: strictly 0.0 daytime window glow across SKY_PRESETS and all 5 facade archetypes', () => {
  assert.equal(SKY_PRESETS.day.windowGlow, 0.0, 'Daytime SKY_PRESETS.day.windowGlow must be 0.0');
  assert.ok(
    SKY_PRESETS.sunset.windowGlow >= 0.35 && SKY_PRESETS.sunset.windowGlow <= 0.65,
    'Sunset windowGlow must be partial dusk range (0.35-0.65)',
  );
  assert.ok(
    SKY_PRESETS.night.windowGlow >= 1.15 && SKY_PRESETS.night.windowGlow <= 1.75,
    'Night windowGlow must sit cleanly in 1.15-1.75',
  );

  const archetypes = new Set(FACADE_ARCHETYPE_SPECS.map((s) => s.archetype));
  assert.equal(archetypes.size, 5);
  assert.ok(archetypes.has('corporate-office'));
  assert.ok(archetypes.has('mixed-commercial'));
  assert.ok(archetypes.has('tech-accent'));
  assert.ok(archetypes.has('residential-warm'));
  assert.ok(archetypes.has('dark-silhouette'));

  for (const spec of FACADE_ARCHETYPE_SPECS) {
    assert.equal(computeFacadeEmissiveIntensity(spec.slotIndex, 'day'), 0.0);
    assert.equal(computeFacadeEmissiveIntensity(spec.slotIndex, 'battleworld'), 0.0);

    const sunsetGlow = computeFacadeEmissiveIntensity(spec.slotIndex, 'sunset');
    assert.ok(
      sunsetGlow >= 0.35 && sunsetGlow <= 0.65,
      `Slot ${spec.slotIndex} sunset glow=${sunsetGlow} out of [0.35, 0.65]`,
    );

    const nightGlow = computeFacadeEmissiveIntensity(spec.slotIndex, 'night');
    assert.ok(
      nightGlow >= 1.15 && nightGlow <= 1.75,
      `Slot ${spec.slotIndex} night glow=${nightGlow} out of [1.15, 1.75]`,
    );

    for (const glassHex of [spec.dayGlassPrimaryHex, spec.dayGlassSecondaryHex, spec.dayGlassReflectHex]) {
      const c = new THREE.Color(glassHex);
      assert.ok(c.r < 0.35, `Daytime glass ${glassHex} must stay dark/cool, got r=${c.r.toFixed(2)}`);
    }

    assert.ok(spec.glassRoughnessRange[0] >= 0.16 && spec.glassRoughnessRange[1] <= 0.28);
    assert.ok(spec.concreteRoughnessRange[0] >= 0.82 && spec.concreteRoughnessRange[1] <= 0.92);
    assert.ok(spec.glassMetalnessRange[0] >= 0.35 && spec.glassMetalnessRange[1] <= 0.60);
    assert.equal(spec.concreteMetalness, 0.05);
  }
});

test('Deterministic building archetype assignment produces varied Dhaka skyline distribution', () => {
  const buildings = generateCityBuildings().filter(
    (b) => b.style !== 'metroStation' && b.style !== 'metroPier',
  );
  assert.ok(buildings.length > 200);

  const counts = new Map<string, number>();
  let crownedCount = 0;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const slot = selectFacadeSlotForBuilding(b, i);
    assert.equal(selectFacadeSlotForBuilding(b, i), slot);
    const arch = FACADE_ARCHETYPE_SPECS[slot].archetype;
    counts.set(arch, (counts.get(arch) ?? 0) + 1);
    if (shouldHaveRooftopCrown(b, i)) crownedCount++;
  }

  for (const arch of [
    'corporate-office',
    'mixed-commercial',
    'tech-accent',
    'residential-warm',
    'dark-silhouette',
  ]) {
    const share = (counts.get(arch) ?? 0) / buildings.length;
    assert.ok(share >= 0.06, `Archetype ${arch} share too low: ${(share * 100).toFixed(1)}%`);
    assert.ok(share <= 0.45, `Archetype ${arch} dominates skyline: ${(share * 100).toFixed(1)}%`);
  }

  const crownRatio = crownedCount / buildings.length;
  assert.ok(crownRatio >= 0.08 && crownRatio <= 0.30, `Crown ratio=${(crownRatio * 100).toFixed(1)}%`);
});

test('Rooftop crowns and aviation beacons stay strictly hidden in Day and pulse cleanly at ~15 Hz at Night', () => {
  assert.equal(isNightSkylineAccentVisible('day'), false);
  assert.equal(isNightSkylineAccentVisible('battleworld'), false);
  assert.equal(isNightSkylineAccentVisible('sunset'), true);
  assert.equal(isNightSkylineAccentVisible('night'), true);

  assert.equal(ROOFTOP_CROWN_PALETTE.length, 5);
  assert.equal(AVIATION_BEACON_HEX, '#ff2233');
  assert.ok(Math.abs(BEACON_UPDATE_INTERVAL_S - 1 / 15) < 1e-4);

  const samples = [0, 0.5, 1.0, 1.5, 2.0].map((t) => computeAviationBeaconPulse(t, 0.4));
  for (const v of samples) {
    assert.ok(v >= 0.12 - 1e-6 && v <= 1.0 + 1e-6, `Beacon pulse out of bounds: ${v}`);
  }
  assert.ok(Math.max(...samples) - Math.min(...samples) > 0.5);
});

test('Grounded daytime slate-blue fog, deep twilight-midnight night sky & fog, and quality-scaled ranges', () => {
  const dayFog = new THREE.Color(SKY_PRESETS.day.fogColor);
  assert.ok(dayFog.r < 0.55 && dayFog.g < 0.65 && dayFog.b > dayFog.r, 'Day fog should be grounded slate-blue');

  const nightSky = getSkyDomeConfig('night');
  assert.equal(SKY_PRESETS.night.fogColor, '#081020');
  assert.equal(nightSky.zenith, '#040814');
  assert.equal(nightSky.midSky, '#0b1730');
  assert.equal(nightSky.horizon, '#16243e');

  const daySil = new THREE.Color(getDistantSilhouetteColorHex('day'));
  assert.ok(daySil.r < 0.40 && daySil.g < 0.45 && daySil.b < 0.52);

  const dayHigh = computeAtmosphericFogRange('high', 'day');
  assert.equal(dayHigh.near, 320);
  assert.equal(dayHigh.far, 1500);
  assert.ok(dayHigh.cameraFar > dayHigh.far);

  const nightHigh = computeAtmosphericFogRange('high', 'night');
  assert.equal(nightHigh.near, 350);
  assert.equal(nightHigh.far, 1600);
  assert.ok(nightHigh.cameraFar > nightHigh.far);

  const dayMed = computeAtmosphericFogRange('medium', 'day');
  const dayLow = computeAtmosphericFogRange('low', 'day');
  assert.ok(dayHigh.far > dayMed.far && dayMed.far > dayLow.far);

  assert.equal(getFacadeAnisotropy('high', 16), 4);
  assert.equal(getFacadeAnisotropy('medium', 16), 2);
  assert.equal(getFacadeAnisotropy('low', 16), 1);
  assert.equal(getFacadeAnisotropy('high', 2), 2);
});

test('ChunkStreamer dynamically culls dynamic castShadow/receiveShadow on distant skyline chunks beyond 260m', () => {
  assert.equal(SHADOW_CAST_MAX_RADIUS_M, 260);

  const makeShadowChunk = (gz: number): SpatialChunk => {
    const cz = getChunkCenter(gz);
    const half = CHUNK_SIZE_M * 0.5;
    const bounds = new THREE.Box3(
      new THREE.Vector3(-half + 10, 0, cz - half + 10),
      new THREE.Vector3(half - 10, 140, cz + half - 10),
    );
    const mesh = new THREE.Mesh();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return {
      key: getChunkKey(0, gz),
      gx: 0,
      gz,
      centerX: 0,
      centerZ: cz,
      bounds,
      cullBounds: expandBoundingBox(bounds),
      group: new THREE.Group(),
      buildings: [],
      shadowCasters: [mesh],
    };
  };

  const nearChunk = makeShadowChunk(0);
  const midChunk = makeShadowChunk(-1);
  const farChunk = makeShadowChunk(-3);
  const streamer = new ChunkStreamer([nearChunk, midChunk, farChunk]);

  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 2200);
  cam.position.set(0, 30, 20);
  cam.lookAt(0, 30, -500);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const stats = streamer.update(cam, 0, 0, 1150, undefined, true);
  assert.equal(nearChunk.shadowCasters![0].castShadow, true);
  assert.equal(nearChunk.shadowCasters![0].receiveShadow, true);
  assert.equal(midChunk.shadowCasters![0].castShadow, true);
  assert.equal(farChunk.shadowCasters![0].castShadow, false);
  assert.equal(farChunk.shadowCasters![0].receiveShadow, false);
  assert.equal(stats.shadowActiveChunks, 2);

  const lowStats = streamer.update(cam, 0, 0, 560, undefined, false);
  assert.equal(nearChunk.shadowCasters![0].castShadow, false);
  assert.equal(lowStats.shadowActiveChunks, 0);
});
