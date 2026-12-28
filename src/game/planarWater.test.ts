import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AGARGAON_LAKE } from './courses';
import { GRAPHICS_PRESETS } from './graphicsConfig';
import {
  PLANAR_WATER_MAX_DISTANCE_M,
  PLANAR_WATER_SURFACE_Y,
  getWaterMoodPalette,
  shouldRenderPlanarReflection,
  updatePlanarReflectionCamera,
} from './planarWater';

function buildFrustumForCamera(cam: THREE.PerspectiveCamera): THREE.Frustum {
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const mat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  return new THREE.Frustum().setFromProjectionMatrix(mat);
}

test('getWaterMoodPalette returns deep tropical colors for Day, Sunset, Night, and Battleworld', () => {
  const day = getWaterMoodPalette('day');
  const sunset = getWaterMoodPalette('sunset');
  const night = getWaterMoodPalette('night');
  const bw = getWaterMoodPalette('battleworld');

  assert.equal(day.deepColor, '#0a3d4a');
  assert.equal(sunset.deepColor, '#132d3a');
  assert.equal(night.deepColor, '#061522');
  assert.ok(bw.reflectionStrength >= 0.85);
  assert.ok(sunset.sunSpecIntensity > day.sunSpecIntensity);
  assert.ok(day.reflectionStrength >= 0.85 && night.reflectionStrength >= 0.85);
});

test('shouldRenderPlanarReflection strictly enforces High quality, 750m distance, above-water, and frustum visibility', () => {
  const lakeCenter = new THREE.Vector3(
    AGARGAON_LAKE.centerX,
    PLANAR_WATER_SURFACE_Y,
    AGARGAON_LAKE.centerZ,
  );
  const lakeSphere = new THREE.Sphere(
    lakeCenter.clone(),
    Math.max(AGARGAON_LAKE.radiusX, AGARGAON_LAKE.radiusZ) + 12,
  );

  // 1. Shoreline camera facing directly across Agargaon Lake (~245m from center)
  const nearCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.4, 2000);
  nearCam.position.set(AGARGAON_LAKE.centerX - AGARGAON_LAKE.radiusX - 18, 12, AGARGAON_LAKE.centerZ);
  nearCam.lookAt(lakeCenter);
  const nearFrustum = buildFrustumForCamera(nearCam);

  assert.equal(
    shouldRenderPlanarReflection(
      GRAPHICS_PRESETS.high.enablePlanarReflections,
      nearCam.position,
      nearFrustum,
      lakeCenter,
      lakeSphere,
    ),
    true,
  );

  // 2. Medium & Low presets MUST skip planar reflection completely (0.0 ms cost)
  assert.equal(
    shouldRenderPlanarReflection(
      GRAPHICS_PRESETS.medium.enablePlanarReflections,
      nearCam.position,
      nearFrustum,
      lakeCenter,
      lakeSphere,
    ),
    false,
  );
  assert.equal(
    shouldRenderPlanarReflection(
      GRAPHICS_PRESETS.low.enablePlanarReflections,
      nearCam.position,
      nearFrustum,
      lakeCenter,
      lakeSphere,
    ),
    false,
  );

  // 3. Within 750m range (just outside bounding sphere), looking AWAY from the lake -> MUST skip!
  const awayCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.4, 2000);
  awayCam.position.set(AGARGAON_LAKE.centerX - lakeSphere.radius - 35, 12, AGARGAON_LAKE.centerZ);
  awayCam.lookAt(AGARGAON_LAKE.centerX - lakeSphere.radius - 400, 12, AGARGAON_LAKE.centerZ);
  const awayFrustum = buildFrustumForCamera(awayCam);

  assert.equal(
    shouldRenderPlanarReflection(true, awayCam.position, awayFrustum, lakeCenter, lakeSphere),
    false,
  );

  // 4. Far away (Shewrapara spawn at (0, 180, 0), > 1000m from lake) even looking toward lake -> MUST skip (> 750m)!
  const farCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.4, 2500);
  farCam.position.set(0, 180, 0);
  farCam.lookAt(lakeCenter);
  const farFrustum = buildFrustumForCamera(farCam);
  assert.ok(farCam.position.distanceTo(lakeCenter) > PLANAR_WATER_MAX_DISTANCE_M);

  assert.equal(
    shouldRenderPlanarReflection(true, farCam.position, farFrustum, lakeCenter, lakeSphere),
    false,
  );

  // 5. Underwater camera (y <= waterY) -> MUST skip inverted reflection!
  const underwaterCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.4, 2000);
  underwaterCam.position.set(lakeCenter.x, -2.0, lakeCenter.z);
  underwaterCam.lookAt(lakeCenter.x + 100, -1, lakeCenter.z);
  const underwaterFrustum = buildFrustumForCamera(underwaterCam);

  assert.equal(
    shouldRenderPlanarReflection(true, underwaterCam.position, underwaterFrustum, lakeCenter, lakeSphere),
    false,
  );
});

test('updatePlanarReflectionCamera mirrors camera across water plane, projects centered water point into [0,1] UV, and applies oblique clip', () => {
  const mainCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.4, 2000);
  mainCam.position.set(400, 18, 880);
  mainCam.lookAt(620, 0.08, 880);
  mainCam.updateMatrixWorld();
  mainCam.updateProjectionMatrix();

  const virtualCam = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();

  const ok = updatePlanarReflectionCamera(
    mainCam,
    AGARGAON_LAKE.centerX,
    PLANAR_WATER_SURFACE_Y,
    AGARGAON_LAKE.centerZ,
    virtualCam,
    textureMatrix,
  );

  assert.equal(ok, true);
  // Mirror height across y = 0.08 -> 2 * 0.08 - 18 = -17.84
  assert.ok(Math.abs(virtualCam.position.x - 400) < 1e-5);
  assert.ok(Math.abs(virtualCam.position.y - (2 * PLANAR_WATER_SURFACE_Y - 18)) < 1e-5);
  assert.ok(Math.abs(virtualCam.position.z - 880) < 1e-5);

  // Water point directly at camera look-at target (620, 0.08, 880) should project right to UV center (0.5, 0.5)
  const projected = new THREE.Vector4(620, PLANAR_WATER_SURFACE_Y, 880, 1).applyMatrix4(textureMatrix);
  const u = projected.x / projected.w;
  const v = projected.y / projected.w;
  assert.ok(Math.abs(u - 0.5) < 0.02, `Expected projected U ~0.5, got ${u}`);
  assert.ok(Math.abs(v - 0.5) < 0.02, `Expected projected V ~0.5, got ${v}`);

  // Oblique clipping modifies projectionMatrix row 2 (elements[2], [6], [10], [14])
  assert.notEqual(virtualCam.projectionMatrix.elements[10], mainCam.projectionMatrix.elements[10]);

  // Camera submerged below water plane returns false
  mainCam.position.set(620, -1.5, 880);
  mainCam.updateMatrixWorld();
  assert.equal(
    updatePlanarReflectionCamera(
      mainCam,
      AGARGAON_LAKE.centerX,
      PLANAR_WATER_SURFACE_Y,
      AGARGAON_LAKE.centerZ,
      virtualCam,
      textureMatrix,
    ),
    false,
  );
});
