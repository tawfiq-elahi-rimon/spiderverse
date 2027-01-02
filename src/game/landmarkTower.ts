import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BuildingBox, SkyPresetId } from './types';

/** The Blender-built NYC skyscraper that stands on the Shewrapara spawn plot. */
export const LANDMARK_URL = '/assets/models/nyc_skyscraper.glb';
export const LANDMARK_X = -44;
export const LANDMARK_Z = 78;
/** Top of the antenna mast, used to keep the owning chunk from being culled early. */
export const LANDMARK_TOTAL_HEIGHT = 211;

/**
 * Solid boxes matching the model's setbacks. The first entry is the walkable top roof
 * (exactly 182 m, the height the hero has always spawned at).
 */
export function createLandmarkColliders(): BuildingBox[] {
  const box = (
    id: string,
    width: number,
    depth: number,
    baseY: number,
    height: number,
    offsetX = 0,
  ): BuildingBox => ({
    id,
    x: LANDMARK_X + offsetX,
    z: LANDMARK_Z,
    width,
    depth,
    baseY,
    height,
    landmark: true,
    style: 'commercial',
    paletteIndex: 0,
    hasWaterTank: false,
    hasRoofHouse: false,
    hasShopfront: false,
    shopIndex: 0,
    unlockLevel: 0,
    neighborhood: 'shewrapara',
  });
  return [
    box('shewrapara-spawn-plaza', 20, 20, 156.91, 182),
    box('shewrapara-spawn-plaza-podium', 36, 36, 0, 16.52),
    box('shewrapara-spawn-plaza-tier1', 30, 30, 16.52, 115.62),
    box('shewrapara-spawn-plaza-tier2', 26, 26, 115.62, 156.91),
    box('shewrapara-spawn-plaza-penthouse', 7.5, 10.4, 182, 187.5, -2.25),
  ];
}

export interface LandmarkTower {
  group: THREE.Group;
  applySky: (skyId: SkyPresetId) => void;
  dispose: () => void;
}

export function createLandmarkTower(onMesh: (mesh: THREE.Mesh) => void): LandmarkTower {
  const group = new THREE.Group();
  group.name = 'nyc-skyscraper-landmark';
  group.position.set(LANDMARK_X, 0, LANDMARK_Z);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const geometries: THREE.BufferGeometry[] = [];
  let sky: SkyPresetId = 'day';
  let disposed = false;

  const applySky = (skyId: SkyPresetId): void => {
    sky = skyId;
    const glow = skyId === 'night' ? 1 : skyId === 'sunset' ? 0.4 : 0;
    const azure = materials.get('SKY_Glass_Azure');
    if (azure) {
      azure.emissive.setHex(0xffc877);
      azure.emissiveIntensity = 0.55 * glow;
    }
    const warm = materials.get('SKY_Light_Warm');
    if (warm) warm.emissiveIntensity = 0.6 + 1.6 * glow;
  };

  // Node test runs have no window and nothing to fetch the file from.
  if (typeof window !== 'undefined') {
    new GLTFLoader().load(
      LANDMARK_URL,
      (gltf) => {
        const meshes: THREE.Mesh[] = [];
        gltf.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
        });
        for (const mesh of meshes) {
          const mat = mesh.material as THREE.MeshStandardMaterial;
          materials.set(mat.name, mat);
          geometries.push(mesh.geometry);
        }
        if (disposed) {
          geometries.forEach((g) => g.dispose());
          materials.forEach((m) => m.dispose());
          return;
        }
        for (const mesh of meshes) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          onMesh(mesh);
        }
        group.add(gltf.scene);
        applySky(sky);
      },
      undefined,
      (err) => console.error('Could not load the skyscraper model', err),
    );
  }

  return {
    group,
    applySky,
    dispose: () => {
      disposed = true;
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
