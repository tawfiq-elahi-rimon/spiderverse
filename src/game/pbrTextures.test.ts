import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  canvasHeightDataToNormalTexture,
  createDhakaPbrTextureSet,
  createRadialAoTexture,
  createStripAoTexture,
  getTargetAnisotropy,
  getTargetAoIntensity,
  heightFieldToNormalRgba,
  tileableFbm2D,
  tileableValueNoise2D,
} from './pbrTextures';
import { getGraphicsConfig } from './graphicsConfig';

describe('pbrTextures — procedural noise, tangent-space normals, PBR roughness & AO', () => {
  it('tileableValueNoise2D & tileableFbm2D wrap seamlessly across u=0/1 and v=0/1 boundaries', () => {
    for (let i = 0; i < 16; i++) {
      const t = i / 16;
      const vLeft = tileableValueNoise2D(0, t, 8, 8, 42);
      const vRight = tileableValueNoise2D(1, t, 8, 8, 42);
      assert.ok(Math.abs(vLeft - vRight) < 1e-6, `Horizontal seam mismatch at t=${t}`);

      const fBottom = tileableFbm2D(t, 0, 6, 6, 4, 99);
      const fTop = tileableFbm2D(t, 1, 6, 6, 4, 99);
      assert.ok(Math.abs(fBottom - fTop) < 1e-6, `Vertical FBM seam mismatch at t=${t}`);
      assert.ok(fBottom >= 0 && fBottom <= 1, 'FBM value should stay normalized in [0, 1]');
    }
  });

  it('heightFieldToNormalRgba encodes flat heightfield as (128, 128, 255) and tilts accurately on slopes', () => {
    const w = 16;
    const h = 16;
    const flat = new Float32Array(w * h).fill(0.5);
    const flatRgba = heightFieldToNormalRgba(flat, w, h, 2.0);
    for (let i = 0; i < w * h; i++) {
      assert.equal(flatRgba[i * 4], 128);
      assert.equal(flatRgba[i * 4 + 1], 128);
      assert.equal(flatRgba[i * 4 + 2], 255);
      assert.equal(flatRgba[i * 4 + 3], 255);
    }

    // Sloped ramp rising toward +x in interior should tilt normal toward -x (R < 128, B > 128)
    const ramp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        ramp[y * w + x] = x / (w - 1);
      }
    }
    const rampRgba = heightFieldToNormalRgba(ramp, w, h, 2.5);
    const midIdx = (8 * w + 8) * 4;
    const nx = (rampRgba[midIdx] / 255) * 2 - 1;
    const ny = (rampRgba[midIdx + 1] / 255) * 2 - 1;
    const nz = (rampRgba[midIdx + 2] / 255) * 2 - 1;
    assert.ok(nx < -0.2, `Expected negative nx on +x rising slope, got ${nx}`);
    assert.ok(Math.abs(ny) < 0.05, `Expected ~0 ny on purely horizontal ramp, got ${ny}`);
    assert.ok(nz > 0.2, `Expected positive nz, got ${nz}`);
    const len = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(len - 1) < 0.03, `Expected unit-length normal, got len=${len}`);
  });

  it('canvasHeightDataToNormalTexture sets NoColorSpace, RepeatWrapping, and flipY=true', () => {
    const w = 8;
    const h = 8;
    const imgData = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      imgData[i * 4] = (i % w) * 32;
      imgData[i * 4 + 1] = (i % w) * 32;
      imgData[i * 4 + 2] = (i % w) * 32;
      imgData[i * 4 + 3] = 255;
    }
    const tex = canvasHeightDataToNormalTexture(imgData, w, h, 1.5, 4);
    assert.equal(tex.colorSpace, THREE.NoColorSpace);
    assert.equal(tex.wrapS, THREE.RepeatWrapping);
    assert.equal(tex.wrapT, THREE.RepeatWrapping);
    assert.equal(tex.flipY, true);
    assert.equal(tex.anisotropy, 4);
    tex.dispose();
  });

  it('getTargetAnisotropy & getTargetAoIntensity map High/Medium/Low presets accurately', () => {
    assert.equal(getTargetAnisotropy('high', 16), 8);
    assert.equal(getTargetAnisotropy('medium', 16), 4);
    assert.equal(getTargetAnisotropy('low', 16), 1);
    assert.equal(getTargetAnisotropy('high', 4), 4);
    assert.equal(getTargetAnisotropy('medium', 2), 2);
    assert.equal(getGraphicsConfig('high').textureAnisotropy, 8);
    assert.equal(getGraphicsConfig('medium').textureAnisotropy, 4);
    assert.equal(getGraphicsConfig('low').textureAnisotropy, 1);

    assert.equal(getTargetAoIntensity('high'), 0.8);
    assert.equal(getTargetAoIntensity('medium'), 0.55);
    assert.equal(getTargetAoIntensity('low'), 0.0);
    assert.equal(getGraphicsConfig('high').aoMapIntensity, 0.8);
    assert.equal(getGraphicsConfig('high').enableContactAO, true);
    assert.equal(getGraphicsConfig('medium').aoMapIntensity, 0.55);
    assert.equal(getGraphicsConfig('medium').enableContactAO, true);
    assert.equal(getGraphicsConfig('low').aoMapIntensity, 0.0);
    assert.equal(getGraphicsConfig('low').enableContactAO, false);
  });

  it('radialAoMap & stripAoMap peak softly at center and feather cleanly to zero alpha at outer edges', () => {
    const radial = createRadialAoTexture(64);
    assert.equal(radial.wrapS, THREE.ClampToEdgeWrapping);
    assert.equal(radial.wrapT, THREE.ClampToEdgeWrapping);
    const rData = radial.image.data as Uint8Array;
    const centerAlpha = rData[(32 * 64 + 32) * 4 + 3] / 255;
    const cornerAlpha = rData[3] / 255;
    const edgeAlpha = rData[(32 * 64 + 0) * 4 + 3] / 255;
    assert.ok(centerAlpha > 0.60 && centerAlpha <= 0.90, `Radial center alpha=${centerAlpha}`);
    assert.equal(cornerAlpha, 0, 'Radial corner alpha must be 0 to avoid square edges');
    assert.equal(edgeAlpha, 0, 'Radial outer edge alpha must be 0');
    radial.dispose();

    const strip = createStripAoTexture(64, 16);
    assert.equal(strip.wrapS, THREE.ClampToEdgeWrapping);
    assert.equal(strip.wrapT, THREE.RepeatWrapping);
    const sData = strip.image.data as Uint8Array;
    const stripCenterAlpha = sData[(8 * 64 + 32) * 4 + 3] / 255;
    const stripLeftAlpha = sData[(8 * 64 + 0) * 4 + 3] / 255;
    const stripRightAlpha = sData[(8 * 64 + 63) * 4 + 3] / 255;
    assert.ok(stripCenterAlpha > 0.50 && stripCenterAlpha <= 0.88, `Strip center alpha=${stripCenterAlpha}`);
    assert.equal(stripLeftAlpha, 0, 'Strip left edge alpha must feather to 0');
    assert.equal(stripRightAlpha, 0, 'Strip right edge alpha must feather to 0');
    strip.dispose();
  });

  it('createDhakaPbrTextureSet creates valid tiled albedo/normal/roughness/AO textures, propagates anisotropy, and disposes cleanly', () => {
    const pbr = createDhakaPbrTextureSet(8);

    const albedos = [
      pbr.asphaltAlbedo,
      pbr.runwayAlbedo,
      pbr.concreteAlbedo,
      pbr.grassAlbedo,
      pbr.rooftopAlbedo,
    ];
    const normals = [
      pbr.asphaltNormal,
      pbr.runwayNormal,
      pbr.concreteNormal,
      pbr.grassNormal,
      pbr.rooftopNormal,
      pbr.waterNormal,
    ];
    const roughnessMaps = [
      pbr.asphaltRoughness,
      pbr.roadRoughness,
      pbr.runwayRoughness,
      pbr.concreteRoughness,
      pbr.rooftopRoughness,
    ];

    for (const tex of albedos) {
      assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
      assert.equal(tex.wrapS, THREE.RepeatWrapping);
      assert.equal(tex.wrapT, THREE.RepeatWrapping);
      assert.equal(tex.anisotropy, 8);
    }
    for (const tex of normals) {
      assert.equal(tex.colorSpace, THREE.NoColorSpace);
      assert.equal(tex.wrapS, THREE.RepeatWrapping);
      assert.equal(tex.wrapT, THREE.RepeatWrapping);
      assert.equal(tex.anisotropy, 8);
    }
    for (const tex of roughnessMaps) {
      assert.equal(tex.colorSpace, THREE.NoColorSpace);
      assert.equal(tex.anisotropy, 8);
    }

    // Begum Rokeya Sarani road roughness: tire-track lanes smoother than rough dusty curb shoulders
    const roadData = pbr.roadRoughness.image.data as Uint8Array;
    const rw = pbr.roadRoughness.image.width as number;
    const rh = pbr.roadRoughness.image.height as number;
    let shoulderSum = 0;
    let tireLaneSum = 0;
    const laneX = Math.round(rw * 0.25); // Center of southbound/northbound tire track lane
    const shoulderX = 3; // Outer dusty curb shoulder
    for (let y = 0; y < rh; y++) {
      shoulderSum += roadData[(y * rw + shoulderX) * 4] / 255;
      tireLaneSum += roadData[(y * rw + laneX) * 4] / 255;
    }
    const shoulderAvg = shoulderSum / rh;
    const tireLaneAvg = tireLaneSum / rh;
    assert.ok(shoulderAvg > 0.84, `Expected rough road shoulder (>0.84), got ${shoulderAvg.toFixed(3)}`);
    assert.ok(
      tireLaneAvg < shoulderAvg - 0.18,
      `Expected smoother tire track lane vs shoulder (lane=${tireLaneAvg.toFixed(3)}, shoulder=${shoulderAvg.toFixed(3)})`,
    );

    // Concrete & rooftop roughness stay physically matte (> 0.72 average)
    const concData = pbr.concreteRoughness.image.data as Uint8Array;
    let concSum = 0;
    for (let i = 0; i < concData.length; i += 4) concSum += concData[i] / 255;
    const concAvg = concSum / (concData.length / 4);
    assert.ok(concAvg > 0.74, `Expected matte concrete average roughness >0.74, got ${concAvg.toFixed(3)}`);

    const cloned = pbr.cloneRepeat(pbr.concreteRoughness, 4, 12);
    assert.equal(cloned.repeat.x, 4);
    assert.equal(cloned.repeat.y, 12);
    assert.equal(cloned.colorSpace, THREE.NoColorSpace);

    // Anisotropy propagation across primary + roughness + cloned textures
    pbr.setAnisotropy(4);
    assert.equal(pbr.asphaltAlbedo.anisotropy, 4);
    assert.equal(pbr.roadRoughness.anisotropy, 4);
    assert.equal(pbr.waterNormal.anisotropy, 4);
    assert.equal(cloned.anisotropy, 4);

    pbr.setAnisotropy(1);
    assert.equal(pbr.concreteRoughness.anisotropy, 1);
    assert.equal(cloned.anisotropy, 1);

    pbr.dispose();
  });
});
