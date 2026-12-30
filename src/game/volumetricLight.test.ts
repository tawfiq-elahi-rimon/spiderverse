import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createAircraftModel } from './aircraftModels';
import { createHelicopterModel } from './helicopterModel';
import {
  computeSunbeamViewFactor,
  createSunbeamCluster,
  createVolumetricBeamGeometry,
  createVolumetricBeamMaterial,
  getVolumetricMoodProfile,
  getVolumetricQualityFlags,
} from './volumetricLight';

test('getVolumetricMoodProfile tunes Day, Sunset, Night, and Battleworld intensities accurately', () => {
  const day = getVolumetricMoodProfile('day');
  const sunset = getVolumetricMoodProfile('sunset');
  const night = getVolumetricMoodProfile('night');
  const bw = getVolumetricMoodProfile('battleworld');

  // Night: headlights/landing/searchlights brightest (~1.0), sunbeams off
  assert.equal(night.sunbeamIntensity, 0);
  assert.equal(night.metroIntensity, 1.0);
  assert.equal(night.aircraftIntensity, 1.0);
  assert.ok(night.heliIntensity >= 0.9);
  assert.ok(night.trafficIntensity >= 0.9);

  // Sunset: golden-amber sunbeams strongest + warm glowing headlight cones
  assert.ok(sunset.sunbeamIntensity > day.sunbeamIntensity);
  assert.ok(sunset.metroIntensity > day.metroIntensity && sunset.metroIntensity < night.metroIntensity);
  assert.ok(sunset.trafficIntensity > 0.5 && sunset.trafficIntensity < night.trafficIntensity);
  assert.ok(sunset.heliIntensity > 0.5 && sunset.heliIntensity < night.heliIntensity);

  // Day: crisp subtle sunbeams + subtle metro/aircraft beams, car/heli off
  assert.ok(day.sunbeamIntensity > 0.3 && day.sunbeamIntensity < 0.6);
  assert.ok(day.metroIntensity > 0.15 && day.metroIntensity < 0.4);
  assert.ok(day.aircraftIntensity > 0.15 && day.aircraftIntensity < 0.4);
  assert.equal(day.trafficIntensity, 0);
  assert.equal(day.heliIntensity, 0);

  // Battleworld: warm cosmic shafts enabled
  assert.ok(bw.sunbeamIntensity > 0.5);
});

test('getVolumetricQualityFlags enforces High, Medium, and Low volumetric presets', () => {
  assert.deepEqual(getVolumetricQualityFlags('high'), {
    sunbeams: true,
    metro: true,
    aircraft: true,
    helicopter: true,
    traffic: true,
  });

  assert.deepEqual(getVolumetricQualityFlags('medium'), {
    sunbeams: false,
    metro: true,
    aircraft: true,
    helicopter: false,
    traffic: false,
  });

  assert.deepEqual(getVolumetricQualityFlags('low'), {
    sunbeams: false,
    metro: false,
    aircraft: false,
    helicopter: false,
    traffic: false,
  });
});

test('computeSunbeamViewFactor peaks looking toward sun and softens when looking away', () => {
  const sunDir = { x: 0, y: 0.3, z: -0.95 };
  const toward = computeSunbeamViewFactor({ x: 0, y: 0.25, z: -0.96 }, sunDir);
  const across = computeSunbeamViewFactor({ x: 1, y: 0, z: 0 }, sunDir);
  const away = computeSunbeamViewFactor({ x: 0, y: -0.2, z: 0.98 }, sunDir);

  assert.ok(toward > across, `expected toward (${toward}) > across (${across})`);
  assert.ok(across > away, `expected across (${across}) > away (${away})`);
  assert.ok(away >= 0.2 && toward <= 1.0);
});

test('createVolumetricBeamGeometry anchors narrow source (uv.y=0) at origin and tapers along +Z or -Y', () => {
  const zGeo = createVolumetricBeamGeometry(0.3, 2.5, 35, 16, 'z');
  const zPos = zGeo.getAttribute('position');
  const zUv = zGeo.getAttribute('uv');
  let minZ = Infinity;
  let maxZ = -Infinity;
  let uvAtZero = -1;
  let uvAtTip = -1;
  for (let i = 0; i < zPos.count; i++) {
    const z = zPos.getZ(i);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
    if (Math.abs(z) < 0.01) uvAtZero = zUv.getY(i);
    if (Math.abs(z - 35) < 0.01) uvAtTip = zUv.getY(i);
  }
  assert.ok(Math.abs(minZ) < 1e-4, `expected minZ ~ 0, got ${minZ}`);
  assert.ok(Math.abs(maxZ - 35) < 1e-4, `expected maxZ ~ 35, got ${maxZ}`);
  assert.ok(Math.abs(uvAtZero) < 1e-4, `expected uv.y=0 at source, got ${uvAtZero}`);
  assert.ok(Math.abs(uvAtTip - 1) < 1e-4, `expected uv.y=1 at far tip, got ${uvAtTip}`);
  zGeo.dispose();

  const yGeo = createVolumetricBeamGeometry(1, 8, 50, 12, 'negY');
  const yPos = yGeo.getAttribute('position');
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < yPos.count; i++) {
    const y = yPos.getY(i);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  assert.ok(Math.abs(maxY) < 1e-4);
  assert.ok(Math.abs(minY + 50) < 1e-4);
  yGeo.dispose();
});

test('createVolumetricBeamMaterial uses additive Fresnel shader with depthWrite=false and instancing support', () => {
  const mat = createVolumetricBeamMaterial({ color: 0xffb85c, opacity: 0.3, intensity: 0.8 });
  assert.equal(mat.transparent, true);
  assert.equal(mat.depthWrite, false);
  assert.equal(mat.blending, THREE.AdditiveBlending);
  assert.equal(mat.side, THREE.DoubleSide);
  assert.match(mat.vertexShader, /USE_INSTANCING/);
  assert.match(mat.vertexShader, /uBeamAxis/);
  assert.match(mat.fragmentShader, /pow\(ndotvNorm/);
  mat.dispose();
});

test('createSunbeamCluster toggles cleanly by mood and quality and adds zero WebGL lights', () => {
  const cluster = createSunbeamCluster();
  assert.equal(cluster.shafts.length, 7);
  assert.equal(cluster.group.visible, true);

  let lightCount = 0;
  cluster.group.traverse((obj) => {
    if ((obj as THREE.Light).isLight) lightCount++;
  });
  assert.equal(lightCount, 0);

  const camPos = new THREE.Vector3(0, 35, 0);
  const camFwd = new THREE.Vector3(0, 0.1, -1).normalize();
  const sunDir = new THREE.Vector3(0.4, 0.3, -0.86).normalize();

  cluster.applyMood('sunset');
  cluster.update({ x: 120, y: 30, z: -240 }, camPos, camFwd, sunDir, 0.016);
  assert.equal(cluster.group.visible, true);
  assert.ok(cluster.getEffectiveIntensity() > 0.4);

  // Night turns sunbeams off completely
  cluster.applyMood('night');
  assert.equal(cluster.group.visible, false);
  assert.equal(cluster.getEffectiveIntensity(), 0);

  // Sunset on Medium / Low disables sunbeams completely
  cluster.applyMood('sunset');
  assert.equal(cluster.group.visible, true);
  cluster.applyQuality('medium');
  assert.equal(cluster.group.visible, false);
  cluster.applyQuality('low');
  assert.equal(cluster.group.visible, false);

  cluster.dispose();
});

test('aircraft and helicopter volumetric beams start hidden and add zero WebGL lights', () => {
  const plane = createAircraftModel('wideBody');
  assert.equal(plane.landingBeam.visible, false);
  let planeLights = 0;
  plane.root.traverse((o) => {
    if ((o as THREE.Light).isLight) planeLights++;
  });
  assert.equal(planeLights, 0);

  const heli = createHelicopterModel('rescue');
  assert.equal(heli.searchlight.visible, false);
  let heliLights = 0;
  heli.root.traverse((o) => {
    if ((o as THREE.Light).isLight) heliLights++;
  });
  assert.equal(heliLights, 0);
});
