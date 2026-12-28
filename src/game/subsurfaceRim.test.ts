import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GRAPHICS_PRESETS } from './graphicsConfig';
import {
  SHARED_SUBSURFACE_UNIFORMS,
  applyCharacterRimGlow,
  applyCharacterRimGlowToGroup,
  applyFoliageSubsurfaceScattering,
  computeHenyeyGreenstein,
  computeSubsurfaceStrength,
  evaluateCharacterRimFactor,
  evaluateFoliageBackScatter,
  getSubsurfaceMoodPalette,
  syncSubsurfaceGraphicsConfig,
  syncSubsurfaceSkyMood,
} from './subsurfaceRim';

test('getSubsurfaceMoodPalette matches Day, Sunset, Night, and Battleworld sun/moon colors', () => {
  const day = getSubsurfaceMoodPalette('day');
  const sunset = getSubsurfaceMoodPalette('sunset');
  const night = getSubsurfaceMoodPalette('night');
  const bw = getSubsurfaceMoodPalette('battleworld');

  assert.equal(day.sunColorHex, '#fff2d6');
  assert.equal(sunset.sunColorHex, '#ff9c42');
  assert.equal(night.sunColorHex, '#7aa8ff');
  assert.equal(bw.sunColorHex, '#fde68a');
  assert.ok(sunset.foliageSssScale > day.foliageSssScale);
  assert.ok(day.foliageSssScale > night.foliageSssScale);
});

test('computeSubsurfaceStrength and syncSubsurfaceGraphicsConfig map High (1.0), Medium (0.65), and Low (0.0)', () => {
  assert.equal(
    computeSubsurfaceStrength('high', GRAPHICS_PRESETS.high.enableSubsurfaceGlow),
    1.0,
  );
  assert.equal(
    computeSubsurfaceStrength('medium', GRAPHICS_PRESETS.medium.enableSubsurfaceGlow),
    0.65,
  );
  assert.equal(
    computeSubsurfaceStrength('low', GRAPHICS_PRESETS.low.enableSubsurfaceGlow),
    0.0,
  );
  assert.equal(computeSubsurfaceStrength('high', false), 0.0);

  syncSubsurfaceGraphicsConfig(GRAPHICS_PRESETS.medium);
  assert.equal(SHARED_SUBSURFACE_UNIFORMS.uSssStrength.value, 0.65);

  syncSubsurfaceGraphicsConfig(GRAPHICS_PRESETS.low);
  assert.equal(SHARED_SUBSURFACE_UNIFORMS.uSssStrength.value, 0.0);

  syncSubsurfaceGraphicsConfig(GRAPHICS_PRESETS.high);
  assert.equal(SHARED_SUBSURFACE_UNIFORMS.uSssStrength.value, 1.0);
});

test('Henyey-Greenstein cloud scattering peaks strongly toward sun and decays smoothly away from sun', () => {
  const forwardPeak = computeHenyeyGreenstein(1.0, 0.72);
  const sideScatter = computeHenyeyGreenstein(0.0, 0.72);
  const backScatter = computeHenyeyGreenstein(-1.0, 0.72);

  assert.ok(forwardPeak > sideScatter * 10);
  assert.ok(sideScatter > backScatter);
  assert.ok(backScatter > 0);
});

test('Foliage backlit scatter and Fresnel character rim follow exact view/sun alignment', () => {
  // Camera looks along -Z toward sun at -Z -> viewDir (frag->cam) is +Z, sunDir is -Z
  const viewDir = new THREE.Vector3(0, 0, 1);
  const backlitSun = new THREE.Vector3(0, 0, -1);
  const frontlitSun = new THREE.Vector3(0, 0, 1);

  assert.ok(evaluateFoliageBackScatter(viewDir, backlitSun) > 0.99);
  assert.equal(evaluateFoliageBackScatter(viewDir, frontlitSun), 0);

  // Center of character facing camera (normal == viewDir) -> zero Fresnel rim (preserves textures)
  const centerNormal = new THREE.Vector3(0, 0, 1);
  const sideEdgeNormal = new THREE.Vector3(1, 0, 0);
  const sideSun = new THREE.Vector3(1, 0.2, 0).normalize();

  assert.equal(evaluateCharacterRimFactor(centerNormal, viewDir, sideSun), 0);
  const edgeRim = evaluateCharacterRimFactor(sideEdgeNormal, viewDir, sideSun);
  assert.ok(edgeRim > 0.85, `Expected strong sun-lit silhouette rim, got ${edgeRim}`);
});

test('applyFoliageSubsurfaceScattering and applyCharacterRimGlowToGroup patch materials safely with shared uniforms', () => {
  const sunDir = new THREE.Vector3(0.3, 0.4, -0.86).normalize();
  syncSubsurfaceSkyMood('sunset', sunDir);
  assert.equal(SHARED_SUBSURFACE_UNIFORMS.uSunColor.value.getHexString(), 'ff9c42');

  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f8540 });
  applyFoliageSubsurfaceScattering(leafMat);
  assert.equal(leafMat.userData.dhakaFoliageSssPatched, true);
  assert.equal(leafMat.customProgramCacheKey(), 'dhaka-foliage-sss-v1');

  // Verify shader injection compiles clean replacement strings with zero missing chunks
  const fakeShader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: '#include <common>\nvoid main() {}',
    fragmentShader: '#include <common>\nvoid main() {\n#include <opaque_fragment>\n}',
  };
  leafMat.onBeforeCompile(fakeShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.strictEqual(fakeShader.uniforms.uSunDir, SHARED_SUBSURFACE_UNIFORMS.uSunDir);
  assert.strictEqual(fakeShader.uniforms.uSunColor, SHARED_SUBSURFACE_UNIFORMS.uSunColor);
  assert.strictEqual(fakeShader.uniforms.uSssStrength, SHARED_SUBSURFACE_UNIFORMS.uSssStrength);
  assert.ok(fakeShader.fragmentShader.includes('uFoliageTint'));
  assert.ok(fakeShader.fragmentShader.includes('#include <opaque_fragment>'));

  // Group traversal patches opaque MeshStandardMaterials once and skips transparent/emissive VFX
  const rigGroup = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x334155 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: 0x22ff88, transparent: true, opacity: 0.3 });
  const glowCoreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x22ff88,
    emissiveIntensity: 2.0,
  });
  const basicVfxMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
  rigGroup.add(
    new THREE.Mesh(geo, armorMat),
    new THREE.Mesh(geo, armorMat), // duplicate material reference -> counted once
    new THREE.Mesh(geo, shieldMat),
    new THREE.Mesh(geo, glowCoreMat),
    new THREE.Mesh(geo, basicVfxMat),
  );

  const patched = applyCharacterRimGlowToGroup(rigGroup, 0.35);
  assert.equal(patched, 1);
  assert.equal(armorMat.userData.dhakaCharRimPatched, true);
  assert.equal(armorMat.customProgramCacheKey(), 'dhaka-char-rim-v1');
  assert.equal(shieldMat.userData.dhakaCharRimPatched, undefined);
  assert.equal(glowCoreMat.userData.dhakaCharRimPatched, undefined);

  // Calling again updates intensity cleanly without double-patching
  applyCharacterRimGlow(armorMat, 0.28);
  assert.equal(armorMat.userData.dhakaRimIntensityUniform.value, 0.28);

  geo.dispose();
  leafMat.dispose();
  armorMat.dispose();
  shieldMat.dispose();
  glowCoreMat.dispose();
  basicVfxMat.dispose();
});
