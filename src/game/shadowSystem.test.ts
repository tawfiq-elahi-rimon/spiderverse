import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GRAPHICS_PRESETS } from './graphicsConfig';
import {
  applyShadowQualityToLight,
  computeShadowDiscState,
  computeTexelSnappedShadowPose,
} from './shadowSystem';

test('GRAPHICS_PRESETS defines calibrated PCFSoftShadowMap parameters for high, medium, and low', () => {
  const { high, medium, low } = GRAPHICS_PRESETS;

  assert.equal(high.enableSoftShadows, true);
  assert.equal(high.shadowMapSize, 2048);
  assert.equal(high.shadowFrustumHalfSize, 130);
  assert.equal(high.shadowCameraNear, 10);
  assert.equal(high.shadowCameraFar, 650);
  assert.equal(high.shadowBias, -0.0005);
  assert.equal(high.shadowNormalBias, 0.04);
  assert.equal(high.shadowRadius, 2.5);

  assert.equal(medium.enableSoftShadows, true);
  assert.equal(medium.shadowMapSize, 1024);
  assert.equal(medium.shadowFrustumHalfSize, 95);
  assert.equal(medium.shadowCameraNear, 10);
  assert.equal(medium.shadowCameraFar, 550);
  assert.equal(medium.shadowBias, -0.0006);
  assert.equal(medium.shadowNormalBias, 0.05);
  assert.equal(medium.shadowRadius, 2.0);

  assert.equal(low.enableSoftShadows, false);
  assert.equal(low.shadowMapSize, 0);
  assert.equal(low.shadowFrustumHalfSize, 0);
});

test('computeTexelSnappedShadowPose eliminates sub-texel shimmer and steps in exact texel multiples', () => {
  const sunDir = new THREE.Vector3(0.45, 0.72, -0.52).normalize();
  const frustumHalfSize = 130;
  const shadowMapSize = 2048;
  const lightDist = 286;

  const targetA = new THREE.Vector3();
  const lightA = new THREE.Vector3();
  const { worldUnitsPerTexel } = computeTexelSnappedShadowPose(
    120,
    40,
    -85,
    sunDir,
    frustumHalfSize,
    shadowMapSize,
    lightDist,
    targetA,
    lightA,
  );

  assert.ok(Math.abs(worldUnitsPerTexel - (260 / 2048)) < 1e-9);

  // Build exact light-space basis to perturb strictly inside the same texel along lightRight & lightUp
  const lightDir = sunDir.clone().normalize();
  const lightRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), lightDir).normalize();
  const lightUp = new THREE.Vector3().crossVectors(lightDir, lightRight).normalize();

  const targetSnapped = new THREE.Vector3();
  const lightSnapped = new THREE.Vector3();
  computeTexelSnappedShadowPose(
    targetA.x,
    targetA.y,
    targetA.z,
    sunDir,
    frustumHalfSize,
    shadowMapSize,
    lightDist,
    targetSnapped,
    lightSnapped,
  );

  // Sub-texel jitter (< 0.35 texel in both right and up axes) must produce the EXACT same light-space target
  const jitterFocus = targetSnapped
    .clone()
    .addScaledVector(lightRight, worldUnitsPerTexel * 0.32)
    .addScaledVector(lightUp, -worldUnitsPerTexel * 0.28);

  const targetJitter = new THREE.Vector3();
  const lightJitter = new THREE.Vector3();
  computeTexelSnappedShadowPose(
    jitterFocus.x,
    jitterFocus.y,
    jitterFocus.z,
    sunDir,
    frustumHalfSize,
    shadowMapSize,
    lightDist,
    targetJitter,
    lightJitter,
  );

  assert.ok(
    targetJitter.distanceTo(targetSnapped) < 1e-6,
    `Expected sub-texel jitter to snap identically, got delta=${targetJitter.distanceTo(targetSnapped)}`,
  );
  assert.ok(lightJitter.distanceTo(lightSnapped) < 1e-6);

  // Moving by exactly 3 texels along lightRight must shift target by exactly 3 * worldUnitsPerTexel
  const steppedFocus = targetSnapped.clone().addScaledVector(lightRight, worldUnitsPerTexel * 3);
  const targetStepped = new THREE.Vector3();
  const lightStepped = new THREE.Vector3();
  computeTexelSnappedShadowPose(
    steppedFocus.x,
    steppedFocus.y,
    steppedFocus.z,
    sunDir,
    frustumHalfSize,
    shadowMapSize,
    lightDist,
    targetStepped,
    lightStepped,
  );

  assert.ok(
    Math.abs(targetStepped.distanceTo(targetSnapped) - 3 * worldUnitsPerTexel) < 1e-6,
    'Target must advance in exact integer multiples of worldUnitsPerTexel',
  );

  // Verify light position is lightDist away from target along sunDir
  const actualOffset = lightStepped.clone().sub(targetStepped);
  assert.ok(Math.abs(actualOffset.length() - lightDist) < 1e-5);
  assert.ok(actualOffset.normalize().dot(lightDir) > 0.999999);
});

test('computeTexelSnappedShadowPose clamps very low sun elevation to keep sunset shadows inside depth frustum', () => {
  const lowSunsetDir = new THREE.Vector3(-0.95, 0.05, 0.3);
  const target = new THREE.Vector3();
  const lightPos = new THREE.Vector3();

  computeTexelSnappedShadowPose(0, 10, 0, lowSunsetDir, 130, 2048, 286, target, lightPos);

  const dir = lightPos.clone().sub(target).normalize();
  assert.ok(dir.y >= 0.21, `Expected clamped sun elevation >= 0.21, got ${dir.y}`);
});

test('computeShadowDiscState hides disc when grounded/low under active soft shadows and restores it on Low quality', () => {
  // Active soft shadows (High / Medium): hidden when grounded or <= 8m
  assert.equal(computeShadowDiscState(true, true, 0).visible, false);
  assert.equal(computeShadowDiscState(true, false, 4).visible, false);
  assert.equal(computeShadowDiscState(true, false, 8).visible, false);

  // Smooth fade-in between 8m and 12m
  const fadeState = computeShadowDiscState(true, false, 10);
  assert.equal(fadeState.visible, true);
  assert.ok(fadeState.opacity > 0.05 && fadeState.opacity < 0.24);

  // Faint landing-spot indicator above 12m
  const highAirState = computeShadowDiscState(true, false, 50);
  assert.equal(highAirState.visible, true);
  assert.ok(highAirState.opacity >= 0.08 && highAirState.opacity <= 0.24);

  // Low quality (real soft shadows disabled): fallback disc is active on ground and fades out > 36m
  const lowGround = computeShadowDiscState(false, true, 0);
  assert.equal(lowGround.visible, true);
  assert.equal(lowGround.opacity, 0.56);

  const lowHighAir = computeShadowDiscState(false, false, 45);
  assert.equal(lowHighAir.visible, false);
});

test('applyShadowQualityToLight configures shadow map tiers and disposes stale shadow map when resizing', () => {
  let disposedCount = 0;
  const fakeRenderer = {
    shadowMap: {
      enabled: false,
      type: THREE.BasicShadowMap,
      needsUpdate: false,
    },
  } as unknown as THREE.WebGLRenderer;

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
  keyLight.shadow.map = {
    dispose: () => {
      disposedCount += 1;
    },
  } as unknown as THREE.WebGLRenderTarget;

  // High preset on real GPU -> 2048x2048 with 130m frustum
  const highRes = applyShadowQualityToLight(fakeRenderer, keyLight, GRAPHICS_PRESETS.high, false);
  assert.equal(highRes.shadowsActive, true);
  assert.equal(highRes.effectiveMapSize, 2048);
  assert.equal(highRes.frustumHalfSize, 130);
  assert.equal(fakeRenderer.shadowMap.enabled, true);
  assert.equal(fakeRenderer.shadowMap.type, THREE.PCFShadowMap);
  assert.equal(keyLight.castShadow, true);
  assert.equal(keyLight.shadow.mapSize.width, 2048);
  assert.equal(keyLight.shadow.camera.right, 130);
  assert.equal(keyLight.shadow.camera.far, 650);
  assert.equal(disposedCount, 1);
  assert.equal(keyLight.shadow.map, null);

  // High preset on software WebGL -> capped at 512 & 75m frustum so CPU SwiftShader stays responsive
  const swRes = applyShadowQualityToLight(fakeRenderer, keyLight, GRAPHICS_PRESETS.high, true);
  assert.equal(swRes.shadowsActive, true);
  assert.equal(swRes.effectiveMapSize, 512);
  assert.equal(swRes.frustumHalfSize, 75);

  // Low preset -> disables shadows cleanly
  const lowRes = applyShadowQualityToLight(fakeRenderer, keyLight, GRAPHICS_PRESETS.low, false);
  assert.equal(lowRes.shadowsActive, false);
  assert.equal(fakeRenderer.shadowMap.enabled, false);
  assert.equal(keyLight.castShadow, false);
});
