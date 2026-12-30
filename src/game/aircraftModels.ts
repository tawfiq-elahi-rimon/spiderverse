import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createVolumetricBeamGeometry, createVolumetricBeamMaterial } from './volumetricLight';

/**
 * Stylized low-poly aircraft. Model space: nose toward +Z, +Y up, +X is the pilot's left.
 * The origin is on the ground under the main wheels, so position.y = runway height puts
 * the tires exactly on the runway and pitch rotates about the main gear.
 */

export type AircraftKind = 'wideBody' | 'narrowBody' | 'businessJet' | 'turboprop';

export interface HitBox {
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
}

interface AircraftSpec {
  length: number;
  radius: number;
  /** Height of the fuselage centerline above the ground. */
  axisY: number;
  halfSpan: number;
  highWing: boolean;
  finHeight: number;
  engineRadius: number;
  approachSpeed: number;
  white: number;
  accent: number;
  trim: number;
}

export const AIRCRAFT_SPECS: Record<AircraftKind, AircraftSpec> = {
  wideBody: {
    length: 40, radius: 2.5, axisY: 5.0, halfSpan: 19, highWing: false, finHeight: 8,
    engineRadius: 1.35, approachSpeed: 68, white: 0xf5f7fa, accent: 0x1d4ed8, trim: 0x1e3a8a,
  },
  narrowBody: {
    length: 28, radius: 1.8, axisY: 3.7, halfSpan: 14, highWing: false, finHeight: 5.6,
    engineRadius: 0.95, approachSpeed: 64, white: 0xf5f7fa, accent: 0x0d9488, trim: 0x2563eb,
  },
  businessJet: {
    length: 15, radius: 1.0, axisY: 2.2, halfSpan: 7, highWing: false, finHeight: 3.2,
    engineRadius: 0.55, approachSpeed: 58, white: 0xf8fafc, accent: 0x2b2f36, trim: 0xd4a017,
  },
  turboprop: {
    length: 11, radius: 0.85, axisY: 2.0, halfSpan: 7.5, highWing: true, finHeight: 2.4,
    engineRadius: 0, approachSpeed: 46, white: 0xf8fafc, accent: 0xb91c1c, trim: 0xf59e0b,
  },
};

/**
 * Walkable top surface in model space. Values are interpolated from the centerline
 * (|x| = xMin) out to |x| = xMax, which lets one shape describe a swept, dihedral wing.
 */
export interface Deck {
  xMin: number;
  xMax: number;
  y: number;
  ySlope: number;
  zBack: [number, number];
  zFront: [number, number];
}

export interface AircraftModel {
  decks: Deck[];
  kind: AircraftKind;
  root: THREE.Group;
  gear: THREE.Object3D;
  propeller: THREE.Object3D | null;
  strobe: THREE.Object3D;
  lights: THREE.Object3D;
  landingBeam: THREE.Mesh;
  hitBoxes: HitBox[];
  setOpacity: (opacity: number) => void;
}

type Paint = 'white' | 'accent' | 'trim' | 'metal' | 'dark' | 'glass' | 'rubber';
type Parts = Record<Paint, THREE.BufferGeometry[]>;

const emptyParts = (): Parts => ({
  white: [],
  accent: [],
  trim: [],
  metal: [],
  dark: [],
  glass: [],
  rubber: [],
});

/** Flat lifting surface from an (x, z) outline, with optional dihedral. */
function planform(points: [number, number][], thickness: number, y: number, dihedral = 0) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.rotateX(Math.PI / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, pos.getY(i) + thickness / 2 + y + Math.abs(pos.getX(i)) * dihedral);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Vertical fin from a (z, y) outline. */
function fin(points: [number, number][], thickness: number) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.rotateY(-Math.PI / 2);
  geo.translate(thickness / 2, 0, 0);
  return geo;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/** Cylinder whose axis runs along Z. `front` is the radius at the nose end. */
function tube(front: number, back: number, len: number, x: number, y: number, z: number, open = false) {
  return new THREE.CylinderGeometry(front, back, len, 12, 1, open)
    .rotateX(Math.PI / 2)
    .translate(x, y, z);
}

export function createAircraftModel(
  kind: AircraftKind,
  sharedLandingBeamMat?: THREE.ShaderMaterial,
): AircraftModel {
  const spec = AIRCRAFT_SPECS[kind];
  const { length: L, radius: R, axisY: Y, halfSpan: S } = spec;
  const parts = emptyParts();
  const gearParts = emptyParts();

  // Fuselage: [z / length, radius / R], tail to nose
  const profile: [number, number][] = [
    [-0.54, 0.08], [-0.44, 0.38], [-0.32, 0.78], [-0.2, 0.98], [0, 1],
    [0.28, 1], [0.36, 0.9], [0.42, 0.62], [0.45, 0.32], [0.46, 0.02],
  ];
  const lathe = (from: number, to: number, phiStart: number, phiLength: number, grow = 1) => {
    const pts = profile.slice(from, to + 1).map(([z, r]) => new THREE.Vector2(r * R * grow, z * L));
    const geo = new THREE.LatheGeometry(pts, 14, phiStart, phiLength);
    geo.rotateX(Math.PI / 2);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      // Upswept tail cone keeps the tail clear of the runway during flare and rotation
      const t = Math.max(0, (-0.2 * L - pos.getZ(i)) / (0.34 * L));
      pos.setY(i, pos.getY(i) + Y + t * R * 0.7);
    }
    return geo;
  };
  // Tail cone in livery color, then white upper body over a colored belly
  parts.accent.push(lathe(0, 2, 0, Math.PI * 2));
  parts.white.push(lathe(2, 9, Math.PI * 0.32, Math.PI * 1.36));
  parts.accent.push(lathe(2, 9, -Math.PI * 0.32, Math.PI * 0.64));
  // Cockpit windshield wrapped over the top of the nose (glossy glass)
  parts.glass.push(lathe(6, 7, Math.PI * 0.68, Math.PI * 0.64, 1.025));

  // Passenger windows and accent stripe
  const step = Math.max(0.75, R * 0.55);
  for (let z = -0.18 * L; z <= 0.27 * L; z += step) {
    for (const side of [-1, 1]) {
      parts.glass.push(box(0.08, R * 0.2, step * 0.45, side * R * 0.965, Y + R * 0.25, z));
    }
  }
  for (const side of [-1, 1]) {
    parts.trim.push(box(0.08, R * 0.1, L * 0.5, side * R * 0.995, Y - R * 0.04, L * 0.04));
  }

  // Main wing
  const wingY = spec.highWing ? Y + R * 0.9 : Y - R * 0.5;
  const sweep = spec.highWing ? 0.01 : 0.2;
  const dihedral = spec.highWing ? 0.01 : 0.07;
  const wingThick = R * 0.16;
  parts.white.push(
    planform(
      [
        [0, 0.14 * L],
        [S, (0.14 - sweep) * L],
        [S, (0.085 - sweep) * L],
        [0, -0.08 * L],
        [-S, (0.085 - sweep) * L],
        [-S, (0.14 - sweep) * L],
      ],
      wingThick,
      wingY,
      dihedral,
    ),
  );
  if (spec.highWing) {
    // Wing struts
    for (const side of [-1, 1]) {
      const len = Math.hypot(S * 0.42, wingY - Y + R * 0.5);
      const strut = new THREE.BoxGeometry(len, 0.1, 0.2);
      strut.rotateZ(side * Math.atan2(wingY - Y + R * 0.5, S * 0.42));
      strut.translate(side * (R * 0.6 + S * 0.2), (wingY + Y - R * 0.5) / 2, 0.02 * L);
      parts.metal.push(strut);
    }
  }

  // Tail: business jet carries a T-tail on top of the fin
  const tTail = kind === 'businessJet';
  const finBase = Y + R * 0.9;
  parts.accent.push(
    fin(
      [
        [-0.29 * L, finBase],
        [-0.47 * L, finBase + spec.finHeight],
        [-0.55 * L, finBase + spec.finHeight],
        [-0.5 * L, finBase],
      ],
      R * 0.14,
    ),
  );
  const tpY = tTail ? finBase + spec.finHeight : Y + R * 0.55;
  const tpS = S * 0.38;
  const tpLead = tTail ? -0.43 * L : -0.36 * L;
  parts.white.push(
    planform(
      [
        [0, tpLead],
        [tpS, tpLead - 0.1 * L],
        [tpS, tpLead - 0.14 * L],
        [0, tpLead - 0.12 * L],
        [-tpS, tpLead - 0.14 * L],
        [-tpS, tpLead - 0.1 * L],
      ],
      R * 0.1,
      tpY,
    ),
  );

  // Engines
  const er = spec.engineRadius;
  const engineBoxes: HitBox[] = [];
  if (er > 0) {
    const rear = kind === 'businessJet';
    for (const side of [-1, 1]) {
      const x = side * (rear ? R + er * 1.15 : S * 0.32);
      const y = rear ? Y + R * 0.35 : wingY - er - 0.1 + S * 0.32 * dihedral;
      const z = rear ? -0.27 * L : 0.09 * L;
      const len = er * 2.7;
      parts.accent.push(tube(er, er * 0.72, len, x, y, z, true));
      parts.metal.push(new THREE.TorusGeometry(er * 0.93, er * 0.11, 6, 14).translate(x, y, z + len / 2));
      parts.dark.push(new THREE.CircleGeometry(er * 0.9, 12).translate(x, y, z + len * 0.4));
      parts.metal.push(tube(er * 0.12, er * 0.45, er, x, y, z - len * 0.5));
      if (rear) parts.white.push(box(er * 1.2, er * 0.25, er * 1.4, side * (R + er * 0.2), y, z));
      else parts.white.push(box(er * 0.2, er * 0.8, len * 0.7, x, y + er, z - len * 0.2));
      engineBoxes.push({ cx: x, cy: y, cz: z, hx: er, hy: er, hz: len / 2 });
    }
  }

  // Landing gear
  const wheelR = Math.max(0.32, R * 0.3);
  const track = spec.highWing ? R * 1.5 : R * 1.15;
  const addLeg = (x: number, z: number, wheels: number) => {
    const top = Y - R * 0.7;
    gearParts.metal.push(
      new THREE.CylinderGeometry(wheelR * 0.22, wheelR * 0.22, top - wheelR, 6)
        .translate(x, (top + wheelR) / 2, z),
    );
    for (let i = 0; i < wheels; i++) {
      const wz = z + (i - (wheels - 1) / 2) * wheelR * 2.15;
      for (const side of [-1, 1]) {
        gearParts.rubber.push(
          new THREE.CylinderGeometry(wheelR, wheelR, wheelR * 0.55, 12)
            .rotateZ(Math.PI / 2)
            .translate(x + side * wheelR * 0.55, wheelR, wz),
        );
      }
    }
  };
  addLeg(-track, 0, kind === 'wideBody' ? 2 : 1);
  addLeg(track, 0, kind === 'wideBody' ? 2 : 1);
  addLeg(0, 0.32 * L, 1);

  // Materials are per aircraft so one plane can fade without touching the others
  const std = (color: number, roughness: number, metalness: number, envMapIntensity: number) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity, side: THREE.DoubleSide });
  const materials: Record<Paint, THREE.MeshStandardMaterial> = {
    white: std(spec.white, 0.24, 0.22, 1.1),
    accent: std(spec.accent, 0.24, 0.26, 1.1),
    trim: std(spec.trim, 0.26, 0.34, 1.1),
    metal: std(0x9aa4b2, 0.36, 0.68, 1.15),
    dark: std(0x111827, 0.45, 0.48, 0.6),
    glass: std(0x0f1a2a, 0.12, 0.55, 1.2),
    rubber: std(0x14171d, 0.92, 0.02, 0.2),
  };

  const build = (source: Parts) => {
    const group = new THREE.Group();
    for (const paint of Object.keys(source) as Paint[]) {
      const list = source[paint];
      if (list.length === 0) continue;
      const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = mergeGeometries(flat);
      for (const g of new Set([...list, ...flat])) g.dispose();
      const mesh = new THREE.Mesh(merged, materials[paint]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  };

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.add(build(parts));
  const gear = build(gearParts);
  root.add(gear);

  // Spinning nose propeller
  let propeller: THREE.Object3D | null = null;
  if (kind === 'turboprop') {
    const prop = emptyParts();
    prop.dark.push(box(0.22, 3.0, 0.08, 0, 0, 0), box(3.0, 0.22, 0.08, 0, 0, 0));
    prop.trim.push(new THREE.ConeGeometry(0.3, 0.6, 10).rotateX(Math.PI / 2).translate(0, 0, 0.3));
    propeller = build(prop);
    propeller.position.set(0, Y, 0.46 * L + 0.05);
    root.add(propeller);
  }

  // Emissive-only navigation lights (no extra WebGL lights)
  const bulbGeo = new THREE.SphereGeometry(Math.max(0.2, R * 0.17), 8, 6);
  const lights = new THREE.Group();
  const strobe = new THREE.Group();
  const tipY = wingY + S * dihedral;
  const tipZ = (0.11 - sweep) * L;
  const bulb = (parent: THREE.Group, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(bulbGeo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
  };
  const red = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const green = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const warm = new THREE.MeshBasicMaterial({ color: 0xffe3a3 });
  bulb(lights, red, S, tipY, tipZ);
  bulb(lights, green, -S, tipY, tipZ);
  bulb(lights, warm, 0, Y - R * 0.7, 0.4 * L);
  bulb(strobe, white, S, tipY, tipZ - 0.03 * L);
  bulb(strobe, white, -S, tipY, tipZ - 0.03 * L);
  bulb(strobe, white, 0, finBase + spec.finHeight + 0.2, -0.52 * L);
  lights.add(strobe);
  root.add(lights);

  // Volumetric nose landing-light beam (enabled only during approach/rollout/takeoff & gear-down climb)
  const beamGeo = createVolumetricBeamGeometry(
    Math.max(0.24, R * 0.18),
    Math.max(2.6, R * 2.1),
    Math.max(26, R * 20),
    16,
    'z',
  );
  const beamMat =
    sharedLandingBeamMat ??
    createVolumetricBeamMaterial({
      color: 0xffe5b0,
      opacity: 0.44,
      intensity: 0.28,
      edgePower: 1.7,
      lengthPower: 1.8,
      sourceFade: 0.035,
      nearFadeStart: 3.0,
      nearFadeEnd: 12.0,
    });
  const landingBeam = new THREE.Mesh(beamGeo, beamMat);
  landingBeam.position.set(0, Y - R * 0.7, 0.4 * L + 0.12);
  landingBeam.rotation.x = 0.20;
  landingBeam.renderOrder = 9;
  landingBeam.frustumCulled = false;
  landingBeam.visible = false;
  root.add(landingBeam);

  const hitBoxes: HitBox[] = [
    { cx: 0, cy: Y, cz: -0.04 * L, hx: R, hy: R, hz: 0.5 * L },
    { cx: 0, cy: tipY * 0.5 + wingY * 0.5, cz: (0.03 - sweep / 2) * L, hx: S, hy: S * dihedral * 0.5 + wingThick, hz: (0.11 + sweep / 2) * L },
    { cx: 0, cy: finBase + spec.finHeight / 2, cz: -0.42 * L, hx: R * 0.14, hy: spec.finHeight / 2, hz: 0.1 * L },
    { cx: 0, cy: tpY, cz: tpLead - 0.07 * L, hx: tpS, hy: R * 0.15, hz: 0.07 * L },
    ...engineBoxes,
  ];

  const decks: Deck[] = [
    // Top of the fuselage
    { xMin: 0, xMax: R * 0.95, y: Y + R, ySlope: 0, zBack: [-0.22 * L, -0.22 * L], zFront: [0.34 * L, 0.34 * L] },
    // Both wings (mirrored through |x|)
    {
      xMin: 0,
      xMax: S,
      y: wingY + wingThick,
      ySlope: dihedral,
      zBack: [-0.08 * L, (0.085 - sweep) * L],
      zFront: [0.14 * L, (0.14 - sweep) * L],
    },
  ];

  const setOpacity = (opacity: number) => {
    const transparent = opacity < 1;
    for (const mat of Object.values(materials)) {
      if (mat.transparent !== transparent) {
        mat.transparent = transparent;
        mat.needsUpdate = true;
      }
      mat.opacity = opacity;
    }
    lights.visible = opacity > 0.5;
  };

  return { kind, root, gear, propeller, strobe, lights, landingBeam, hitBoxes, decks, setOpacity };
}
