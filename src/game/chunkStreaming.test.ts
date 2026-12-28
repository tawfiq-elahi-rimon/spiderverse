import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  CHUNK_SIZE_M,
  COLLISION_ACTIVE_RADIUS_M,
  ChunkStreamer,
  FRUSTUM_MARGIN_RATIO,
  PLAYER_SAFETY_BUBBLE_M,
  expandBoundingBox,
  getChunkCenter,
  getChunkCoord,
  getChunkKey,
  horizontalDistanceSqToBox,
  type SpatialChunk,
} from './chunkStreaming';
import {
  DEFAULT_GRAPHICS_QUALITY,
  GRAPHICS_PRESETS,
  GRAPHICS_QUALITY_STORAGE_KEY,
  computeHorizonFogRange,
  getGraphicsConfig,
  loadGraphicsQuality,
  saveGraphicsQuality,
} from './graphicsConfig';
import type { BuildingBox } from './types';

function makeBuilding(id: string, x: number, z: number, h = 120): BuildingBox {
  return {
    id,
    x,
    z,
    width: 30,
    depth: 30,
    height: h,
    style: 'commercial',
    paletteIndex: 0,
    hasWaterTank: false,
    hasRoofHouse: false,
    hasShopfront: false,
    shopIndex: 0,
    unlockLevel: 0,
    neighborhood: 'shewrapara',
  };
}

function makeTestChunk(gx: number, gz: number, buildings: BuildingBox[] = []): SpatialChunk {
  const cx = getChunkCenter(gx);
  const cz = getChunkCenter(gz);
  const half = CHUNK_SIZE_M * 0.5;
  const bounds = new THREE.Box3(
    new THREE.Vector3(cx - half + 10, 0, cz - half + 10),
    new THREE.Vector3(cx + half - 10, 140, cz + half - 10),
  );
  return {
    key: getChunkKey(gx, gz),
    gx,
    gz,
    centerX: cx,
    centerZ: cz,
    bounds,
    cullBounds: expandBoundingBox(bounds, FRUSTUM_MARGIN_RATIO),
    group: new THREE.Group(),
    buildings,
  };
}

function makePerspectiveCameraAt(
  pos: [number, number, number],
  lookAt: [number, number, number],
  far = 1800,
): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, far);
  cam.position.set(pos[0], pos[1], pos[2]);
  cam.lookAt(lookAt[0], lookAt[1], lookAt[2]);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

test('GRAPHICS_PRESETS define exact High, Medium, and Low AAA specs', () => {
  assert.equal(DEFAULT_GRAPHICS_QUALITY, 'high');

  const high = getGraphicsConfig('high');
  assert.equal(high.maxPixelRatio, 2.0);
  assert.equal(high.chunkDrawRadius, 1150);
  assert.equal(high.enablePBRMaps, true);
  assert.equal(high.enableSoftShadows, true);
  assert.equal(high.enablePlanarReflections, true);
  assert.equal(high.enableSubsurfaceGlow, true);
  assert.equal(high.enableVolumetricLight, true);
  assert.equal(high.enableMotionBlur, true);
  assert.equal(high.enableFilmicColorGrade, true);
  assert.equal(high.particleScale, 1.0);

  const med = getGraphicsConfig('medium');
  assert.equal(med.maxPixelRatio, 1.5);
  assert.equal(med.chunkDrawRadius, 820);
  assert.equal(med.enablePBRMaps, true);
  assert.equal(med.enableSoftShadows, true);
  assert.equal(med.enablePlanarReflections, false);
  assert.equal(med.enableSubsurfaceGlow, true);
  assert.equal(med.enableVolumetricLight, false);
  assert.equal(med.enableMotionBlur, false);
  assert.equal(med.enableFilmicColorGrade, true);
  assert.equal(med.particleScale, 0.65);

  const low = getGraphicsConfig('low');
  assert.equal(low.maxPixelRatio, 1.0);
  assert.equal(low.chunkDrawRadius, 560);
  assert.equal(low.enablePBRMaps, false);
  assert.equal(low.enableSoftShadows, false);
  assert.equal(low.enablePlanarReflections, false);
  assert.equal(low.enableSubsurfaceGlow, false);
  assert.equal(low.enableVolumetricLight, false);
  assert.equal(low.enableMotionBlur, false);
  assert.equal(low.enableFilmicColorGrade, false);
  assert.equal(low.particleScale, 0.35);
});

test('Graphics quality persists and restores cleanly via localStorage', () => {
  const map = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };

  assert.equal(loadGraphicsQuality(mockStorage), 'high');
  saveGraphicsQuality('low', mockStorage);
  assert.equal(map.get(GRAPHICS_QUALITY_STORAGE_KEY), 'low');
  assert.equal(loadGraphicsQuality(mockStorage), 'low');

  saveGraphicsQuality('medium', mockStorage);
  assert.equal(loadGraphicsQuality(mockStorage), 'medium');

  // Invalid stored value safely falls back to high
  map.set(GRAPHICS_QUALITY_STORAGE_KEY, 'ultra-invalid');
  assert.equal(loadGraphicsQuality(mockStorage), 'high');
});

test('Horizon fog completes smoothly before chunkDrawRadius on all presets (zero pop-in)', () => {
  for (const key of ['high', 'medium', 'low'] as const) {
    const cfg = GRAPHICS_PRESETS[key];
    const fog = computeHorizonFogRange(cfg.chunkDrawRadius);
    assert.ok(fog.near > 0 && fog.near < fog.far, `${key}: fog.near < fog.far`);
    assert.ok(fog.far < cfg.chunkDrawRadius, `${key}: fog completes before chunk cutoff`);
    assert.ok(fog.cameraFar > cfg.chunkDrawRadius, `${key}: camera.far exceeds chunk cutoff`);
  }
});

test('280m spatial chunk coordinates center (0, 0) on Shewrapara and expand cullBounds by 15%', () => {
  assert.equal(CHUNK_SIZE_M, 280);
  assert.equal(getChunkCoord(0), 0);
  assert.equal(getChunkCoord(139), 0);
  assert.equal(getChunkCoord(-140), 0);
  assert.equal(getChunkCoord(140), 1);
  assert.equal(getChunkCoord(-141), -1);
  assert.equal(getChunkCenter(0), 0);
  assert.equal(getChunkCenter(2), 560);

  const src = new THREE.Box3(new THREE.Vector3(-100, 0, -100), new THREE.Vector3(100, 100, 100));
  const expanded = expandBoundingBox(src, 0.15);
  assert.equal(expanded.min.x, -130);
  assert.equal(expanded.max.x, 130);
  assert.equal(expanded.max.y, 115);
  assert.equal(expanded.min.z, -130);
  assert.equal(expanded.max.z, 130);
});

test('Distance-based chunk streaming culls sectors beyond preset draw radius and updates as player travels', () => {
  // Build chunks along Begum Rokeya Sarani from Z = -1680m to +1680m (gx = 0, gz = -6..+6)
  const chunks: SpatialChunk[] = [];
  for (let gz = -6; gz <= 6; gz++) {
    chunks.push(makeTestChunk(0, gz, [makeBuilding(`b-${gz}`, 0, gz * CHUNK_SIZE_M)]));
  }
  const streamer = new ChunkStreamer(chunks);

  // Looking North (-Z) from Shewrapara (0, 0) on Low (560m draw radius)
  const camLow = makePerspectiveCameraAt([0, 40, 20], [0, 30, -400]);
  const lowStats = streamer.update(camLow, 0, 0, GRAPHICS_PRESETS.low.chunkDrawRadius);

  // Far north chunk at Z = -1680m (gz = -6) MUST be culled by distance
  const farNorth = chunks.find((c) => c.gz === -6)!;
  const nearNorth = chunks.find((c) => c.gz === -2)!; // center -560, edge -430 <= 560m
  assert.equal(farNorth.group.visible, false);
  assert.equal(nearNorth.group.visible, true);
  assert.ok(lowStats.culledByDistance > 0);

  // Switch to High (1150m draw radius): chunk at gz = -4 (center -1120, edge -990 <= 1150m) becomes visible
  const chunkGzMinus4 = chunks.find((c) => c.gz === -4)!;
  streamer.update(camLow, 0, 0, GRAPHICS_PRESETS.high.chunkDrawRadius);
  assert.equal(chunkGzMinus4.group.visible, true);

  // Travel North to Mirpur 10 (Z = -1400m): farNorth (gz = -6, Z = -1680) streams ON while Shewrapara (gz = 0) streams OFF!
  const camMirpur = makePerspectiveCameraAt([0, 40, -1380], [0, 30, -1800]);
  streamer.update(camMirpur, 0, -1400, GRAPHICS_PRESETS.low.chunkDrawRadius);
  assert.equal(farNorth.group.visible, true);
  const shewrapara = chunks.find((c) => c.gz === 0)!;
  assert.equal(shewrapara.group.visible, false);
});

test('Strict behind-camera frustum culling hides sectors behind camera (>95m) while preserving 95m safety bubble', () => {
  const centerChunk = makeTestChunk(0, 0, [makeBuilding('shewrapara-hub', 0, 0)]);
  const frontChunk = makeTestChunk(0, -2, [makeBuilding('north-tower', 0, -560)]);
  const behindFarChunk = makeTestChunk(0, 2, [makeBuilding('south-far', 0, 560)]);
  // Chunk right behind the player (edge at Z = +150 -> wait, make one explicitly within 95m behind camera!)
  const behindCloseBounds = new THREE.Box3(
    new THREE.Vector3(-40, 0, 35),
    new THREE.Vector3(40, 120, 140),
  );
  const behindCloseChunk: SpatialChunk = {
    key: '0,close-behind',
    gx: 0,
    gz: 1,
    centerX: 0,
    centerZ: 88,
    bounds: behindCloseBounds,
    cullBounds: expandBoundingBox(behindCloseBounds),
    group: new THREE.Group(),
    buildings: [makeBuilding('behind-wall-cling-tower', 0, 60)],
  };

  assert.ok(
    Math.sqrt(horizontalDistanceSqToBox(0, 0, behindCloseChunk.bounds)) <= PLAYER_SAFETY_BUBBLE_M,
  );
  assert.ok(
    Math.sqrt(horizontalDistanceSqToBox(0, 0, behindFarChunk.bounds)) > PLAYER_SAFETY_BUBBLE_M,
  );

  const streamer = new ChunkStreamer([
    centerChunk,
    frontChunk,
    behindCloseChunk,
    behindFarChunk,
  ]);

  // Camera at (0, 25, 0) looking straight North (-Z)
  const camNorth = makePerspectiveCameraAt([0, 25, 0], [0, 25, -400]);
  const stats = streamer.update(camNorth, 0, 0, GRAPHICS_PRESETS.high.chunkDrawRadius);

  // Front chunk visible, center chunk visible, behind-close chunk KEPT VISIBLE by 95m safety bubble,
  // behind-far chunk (>95m behind camera) STRICTLY CULLED!
  assert.equal(frontChunk.group.visible, true);
  assert.equal(centerChunk.group.visible, true);
  assert.equal(behindCloseChunk.group.visible, true);
  assert.equal(behindFarChunk.group.visible, false);
  assert.equal(stats.culledBehindCamera, 1);

  // Mandatory 95m collision safety bubble: behind-close building MUST be in activeColliders even though it's behind camera!
  const activeIds = streamer.activeColliders.map((b) => b.id);
  assert.ok(activeIds.includes('shewrapara-hub'));
  assert.ok(activeIds.includes('behind-wall-cling-tower'));
  // Distant chunks beyond COLLISION_ACTIVE_RADIUS_M (240m) are skipped from per-frame physics collision checks!
  assert.ok(COLLISION_ACTIVE_RADIUS_M >= PLAYER_SAFETY_BUBBLE_M);
  assert.ok(!activeIds.includes('north-tower'));
  assert.ok(!activeIds.includes('south-far'));

  // Turning camera 180° South immediately reveals behindFarChunk and culls frontChunk!
  const camSouth = makePerspectiveCameraAt([0, 25, 0], [0, 25, 400]);
  streamer.update(camSouth, 0, 0, GRAPHICS_PRESETS.high.chunkDrawRadius);
  assert.equal(behindFarChunk.group.visible, true);
  assert.equal(frontChunk.group.visible, false);
});

test('ChunkStreamer merges extra Battleworld colliders cleanly without mutating chunk lists', () => {
  const c0 = makeTestChunk(0, 0, [makeBuilding('b0', 0, 0)]);
  const streamer = new ChunkStreamer([c0]);
  const cam = makePerspectiveCameraAt([0, 25, 20], [0, 25, -200]);
  const bwPlatform = makeBuilding('battleworld-island-1', 15, -30, 60);

  streamer.update(cam, 0, 0, 1150, [bwPlatform]);
  assert.equal(streamer.activeColliders.length, 2);
  assert.ok(streamer.activeColliders.some((b) => b.id === 'battleworld-island-1'));

  // Next frame without Battleworld removes the temporary platform cleanly (zero leak)
  streamer.update(cam, 0, 0, 1150);
  assert.equal(streamer.activeColliders.length, 1);
  assert.equal(c0.buildings.length, 1);
});
