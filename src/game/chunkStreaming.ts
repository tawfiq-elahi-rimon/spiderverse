import * as THREE from 'three';
import type { BuildingBox } from './types';

/** Each Dhaka spatial sector is 280m × 280m, with chunk (0, 0) centered on Shewrapara (0, 0). */
export const CHUNK_SIZE_M = 280;
export const HALF_CHUNK_SIZE_M = CHUNK_SIZE_M * 0.5;

/** Immediate safety bubble around Spider-Man: chunks & colliders inside 95m NEVER cull regardless of camera angle. */
export const PLAYER_SAFETY_BUBBLE_M = 95;

/** Expanded radius for active building physics/web-swing anchor queries (always strictly covers >= 95m). */
export const COLLISION_ACTIVE_RADIUS_M = 240;

/** 15% bounding-box expansion margin prevents edge flicker during rapid 360° camera turns. */
export const FRUSTUM_MARGIN_RATIO = 0.15;

/** Maximum horizontal distance from player where static chunk skyscrapers cast/receive dynamic sun shadows. */
export const SHADOW_CAST_MAX_RADIUS_M = 260;

export interface SpatialChunk {
  key: string;
  gx: number;
  gz: number;
  centerX: number;
  centerZ: number;
  /** Tight world-space AABB encompassing all static geometry in this chunk. */
  bounds: THREE.Box3;
  /** 15%-expanded world-space AABB used for flicker-free frustum intersection tests. */
  cullBounds: THREE.Box3;
  /** Three.js Group containing all static meshes/InstancedMeshes for this sector. */
  group: THREE.Group;
  /** Solid buildings/stations belonging to this sector for fast localized collision & anchor lookup. */
  buildings: BuildingBox[];
  /** Optional list of shadow-casting chunk meshes toggled dynamically beyond 260m for 60 FPS. */
  shadowCasters?: THREE.Object3D[];
  /** Internal cached flag tracking whether shadows are currently enabled on this chunk. */
  _shadowActive?: boolean;
}

export interface StreamingStats {
  totalChunks: number;
  visibleChunks: number;
  culledByDistance: number;
  culledBehindCamera: number;
  keptInSafetyBubble: number;
  shadowActiveChunks: number;
  activeColliderCount: number;
  drawRadiusM: number;
}

/**
 * Maps any world X or Z coordinate to its 280m Dhaka chunk grid index
 * such that chunk (0, 0) spans [-140m, +140m] centered on Shewrapara (0, 0).
 */
export function getChunkCoord(worldCoord: number): number {
  return Math.floor((worldCoord + HALF_CHUNK_SIZE_M) / CHUNK_SIZE_M);
}

export function getChunkKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

export function getChunkCenter(gridIndex: number): number {
  return gridIndex * CHUNK_SIZE_M;
}

/**
 * Expands a world-space Box3 by `marginRatio` (default 15%) in X, Y (top), and Z
 * so fast 360° mouse sweeps never clip tall Dhaka skyscrapers on the screen edges.
 */
export function expandBoundingBox(
  source: THREE.Box3,
  marginRatio = FRUSTUM_MARGIN_RATIO,
  target = new THREE.Box3(),
): THREE.Box3 {
  const sizeX = Math.max(1, source.max.x - source.min.x);
  const sizeY = Math.max(1, source.max.y - source.min.y);
  const sizeZ = Math.max(1, source.max.z - source.min.z);
  const padX = sizeX * marginRatio;
  const padY = sizeY * marginRatio;
  const padZ = sizeZ * marginRatio;
  target.min.set(
    source.min.x - padX,
    Math.min(0, source.min.y - padY * 0.25),
    source.min.z - padZ,
  );
  target.max.set(
    source.max.x + padX,
    source.max.y + padY,
    source.max.z + padZ,
  );
  return target;
}

/**
 * Computes squared horizontal (XZ) distance from point (px, pz) to an axis-aligned
 * Box3's horizontal footprint (0 if the point is inside the footprint).
 */
export function horizontalDistanceSqToBox(px: number, pz: number, box: THREE.Box3): number {
  let dx = 0;
  if (px < box.min.x) dx = box.min.x - px;
  else if (px > box.max.x) dx = px - box.max.x;

  let dz = 0;
  if (pz < box.min.z) dz = box.min.z - pz;
  else if (pz > box.max.z) dz = pz - box.max.z;

  return dx * dx + dz * dz;
}

/**
 * Zero-GC per-frame GTA-style Spatial Chunk Streamer & Behind-Camera Frustum Culler.
 * Pre-allocates all Matrix4, Frustum, and collider buffers once at construction time.
 */
export class ChunkStreamer {
  public readonly chunks: readonly SpatialChunk[];
  /** Reusable frustum updated every frame; shared with traffic culling to avoid recomputation. */
  public readonly frustum = new THREE.Frustum();
  /** Zero-GC reused array holding active local building colliders within the player bubble. */
  public readonly activeColliders: BuildingBox[] = [];

  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly stats: StreamingStats;

  constructor(chunks: readonly SpatialChunk[]) {
    this.chunks = chunks;
    this.stats = {
      totalChunks: chunks.length,
      visibleChunks: chunks.length,
      culledByDistance: 0,
      culledBehindCamera: 0,
      keptInSafetyBubble: 0,
      shadowActiveChunks: 0,
      activeColliderCount: 0,
      drawRadiusM: 1150,
    };
  }

  /**
   * Performs the zero-allocation per-frame visibility, localized collider & 260m shadow culling pass:
   * 1. Extracts the active camera frustum into pre-allocated matrices.
   * 2. Hides chunks strictly outside `drawRadiusM`.
   * 3. For chunks inside `drawRadiusM`, hides any chunk outside the camera frustum
   *    UNLESS it touches the mandatory 95m player safety bubble.
   * 4. Disables castShadow/receiveShadow on distant skyline chunks beyond SHADOW_CAST_MAX_RADIUS_M (260m)
   *    so the shadow map renders ONLY nearby skyscrapers, ground, player, villains & aircraft.
   * 5. Populates `this.activeColliders` in-place with all buildings from chunks
   *    touching `COLLISION_ACTIVE_RADIUS_M` (240m, strictly >= 95m) regardless of
   *    camera orientation, plus any optional `extraColliders` (e.g. Battleworld islands).
   */
  public update(
    camera: THREE.Camera,
    playerX: number,
    playerZ: number,
    drawRadiusM: number,
    extraColliders?: readonly BuildingBox[],
    shadowsEnabled = true,
  ): StreamingStats {
    camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

    const drawRadiusSq = drawRadiusM * drawRadiusM;
    const safetyRadiusSq = PLAYER_SAFETY_BUBBLE_M * PLAYER_SAFETY_BUBBLE_M;
    const colliderRadiusSq = COLLISION_ACTIVE_RADIUS_M * COLLISION_ACTIVE_RADIUS_M;
    const shadowRadiusSq = SHADOW_CAST_MAX_RADIUS_M * SHADOW_CAST_MAX_RADIUS_M;

    let visibleChunks = 0;
    let culledByDistance = 0;
    let culledBehindCamera = 0;
    let keptInSafetyBubble = 0;
    let shadowActiveChunks = 0;

    // Reset active collider array length in-place (zero GC)
    this.activeColliders.length = 0;

    const chunks = this.chunks;
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const distSqToBounds = horizontalDistanceSqToBox(playerX, playerZ, chunk.bounds);

      // Always collect colliders within the 240m active physics & web-swing bubble (covers >= 95m safety bubble)
      if (distSqToBounds <= colliderRadiusSq) {
        const bList = chunk.buildings;
        for (let b = 0; b < bList.length; b++) {
          this.activeColliders.push(bList[b]);
        }
      }

      // Distance-based dynamic shadow culling (> 260m from player disables castShadow/receiveShadow)
      const wantShadow = shadowsEnabled && distSqToBounds <= shadowRadiusSq;
      if (wantShadow) shadowActiveChunks++;
      const casters = chunk.shadowCasters;
      if (casters && casters.length > 0 && chunk._shadowActive !== wantShadow) {
        chunk._shadowActive = wantShadow;
        for (let s = 0; s < casters.length; s++) {
          const obj = casters[s];
          obj.castShadow = wantShadow;
          obj.receiveShadow = wantShadow;
        }
      }

      // Stage 1: Distance-based active window
      if (distSqToBounds > drawRadiusSq) {
        if (chunk.group.visible) chunk.group.visible = false;
        culledByDistance++;
        continue;
      }

      // Stage 2: Mandatory 95m immediate player safety bubble (never cull nearby walls/ground/stations)
      if (distSqToBounds <= safetyRadiusSq) {
        if (!chunk.group.visible) chunk.group.visible = true;
        visibleChunks++;
        keptInSafetyBubble++;
        continue;
      }

      // Stage 3: Strict behind-camera / outside-view frustum culling using 15%-expanded AABB
      if (this.frustum.intersectsBox(chunk.cullBounds)) {
        if (!chunk.group.visible) chunk.group.visible = true;
        visibleChunks++;
      } else {
        if (chunk.group.visible) chunk.group.visible = false;
        culledBehindCamera++;
      }
    }

    if (extraColliders && extraColliders.length > 0) {
      for (let i = 0; i < extraColliders.length; i++) {
        this.activeColliders.push(extraColliders[i]);
      }
    }

    this.stats.totalChunks = chunks.length;
    this.stats.visibleChunks = visibleChunks;
    this.stats.culledByDistance = culledByDistance;
    this.stats.culledBehindCamera = culledBehindCamera;
    this.stats.keptInSafetyBubble = keptInSafetyBubble;
    this.stats.shadowActiveChunks = shadowActiveChunks;
    this.stats.activeColliderCount = this.activeColliders.length;
    this.stats.drawRadiusM = drawRadiusM;

    return this.stats;
  }

  public getStats(): StreamingStats {
    return this.stats;
  }
}
