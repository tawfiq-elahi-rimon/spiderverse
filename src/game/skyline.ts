import type { BuildingBox } from './types';

/** Coarse lookup of building heights, so aircraft stay above towers and wrecks can hit them. */
const CELL = 60;

export interface Skyline {
  /** Tallest roof near (x, z), with a margin for rotor span. */
  clearanceAt: (x: number, z: number) => number;
  /** True when the point is inside a building. */
  isInside: (x: number, y: number, z: number) => boolean;
}

export function createSkyline(buildings: BuildingBox[]): Skyline {
  const tallest = new Map<number, number>();
  const members = new Map<number, BuildingBox[]>();
  const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);

  for (const b of buildings) {
    const half = Math.hypot(b.width, b.depth) / 2;
    const margin = half + 10;
    for (let i = Math.floor((b.x - margin) / CELL); i <= Math.floor((b.x + margin) / CELL); i++) {
      for (let j = Math.floor((b.z - margin) / CELL); j <= Math.floor((b.z + margin) / CELL); j++) {
        const k = key(i, j);
        tallest.set(k, Math.max(tallest.get(k) ?? 0, b.height));
        const list = members.get(k);
        if (list) list.push(b);
        else members.set(k, [b]);
      }
    }
  }

  return {
    clearanceAt: (x, z) => tallest.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? 0,
    isInside: (x, y, z) => {
      const list = members.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (!list) return false;
      for (const b of list) {
        if (y > b.height || y < (b.baseY ?? 0)) continue;
        const rx = x - b.x;
        const rz = z - b.z;
        const c = Math.cos(b.rotY ?? 0);
        const s = Math.sin(b.rotY ?? 0);
        if (Math.abs(rx * c - rz * s) <= b.width / 2 && Math.abs(rx * s + rz * c) <= b.depth / 2) return true;
      }
      return false;
    },
  };
}
