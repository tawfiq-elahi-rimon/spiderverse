import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  canvasHeightDataToNormalTexture,
  createDhakaPbrTextureSet,
  getTargetAnisotropy,
  heightFieldToNormalRgba,
  tileableFbm2D,
  tileableValueNoise2D,
} from './pbrTextures';
import { getGraphicsConfig } from './graphicsConfig';

describe('pbrTextures — procedural noise & Sobel tangent-space normal maps', () => {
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

  it('getTargetAnisotropy maps High->8, Medium->4, Low->1 clamped to GPU maxAnisotropy', () => {
    assert.equal(getTargetAnisotropy('high', 16), 8);
    assert.equal(getTargetAnisotropy('medium', 16), 4);
    assert.equal(getTargetAnisotropy('low', 16), 1);
    assert.equal(getTargetAnisotropy('high', 4), 4);
    assert.equal(getTargetAnisotropy('medium', 2), 2);
    assert.equal(getGraphicsConfig('high').textureAnisotropy, 8);
    assert.equal(getGraphicsConfig('medium').textureAnisotropy, 4);
    assert.equal(getGraphicsConfig('low').textureAnisotropy, 1);
  });

  it('createDhakaPbrTextureSet creates valid tiled albedo/normal textures, propagates anisotropy, and disposes cleanly', () => {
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

    const cloned = pbr.cloneRepeat(pbr.concreteNormal, 4, 12);
    assert.equal(cloned.repeat.x, 4);
    assert.equal(cloned.repeat.y, 12);
    assert.equal(cloned.colorSpace, THREE.NoColorSpace);

    // Anisotropy propagation across primary + cloned textures
    pbr.setAnisotropy(4);
    assert.equal(pbr.asphaltAlbedo.anisotropy, 4);
    assert.equal(pbr.waterNormal.anisotropy, 4);
    assert.equal(cloned.anisotropy, 4);

    pbr.setAnisotropy(1);
    assert.equal(pbr.concreteNormal.anisotropy, 1);
    assert.equal(cloned.anisotropy, 1);

    pbr.dispose();
  });
});
