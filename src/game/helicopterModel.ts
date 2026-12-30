import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Deck, HitBox } from './aircraftModels';
import { createVolumetricBeamGeometry, createVolumetricBeamMaterial } from './volumetricLight';

/** Stylized light helicopter. Nose toward +Z, origin on the ground between the skids. */
export type HelicopterLivery = 'silver' | 'rescue' | 'navy';

export interface HelicopterModel {
  root: THREE.Group;
  mainRotor: THREE.Group;
  tailRotor: THREE.Group;
  webWrap: THREE.Group;
  strobe: THREE.Object3D;
  searchlight: THREE.Group;
  hitBoxes: HitBox[];
  decks: Deck[];
}

const LIVERY: Record<HelicopterLivery, { body: number; accent: number }> = {
  silver: { body: 0xc3c9d1, accent: 0x6b7280 },
  rescue: { body: 0xf8fafc, accent: 0xdc2626 },
  navy: { body: 0x1e293b, accent: 0xcbd5e1 },
};

function merged(list: THREE.BufferGeometry[], material: THREE.Material): THREE.Mesh {
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const geo = mergeGeometries(flat);
  for (const g of new Set([...list, ...flat])) g.dispose();
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Thin cylinder between two points. */
function rod(a: [number, number, number], b: [number, number, number], radius: number) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const dir = to.clone().sub(from);
  const geo = new THREE.CylinderGeometry(radius, radius, dir.length(), 6);
  geo.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
  );
  const mid = from.add(to).multiplyScalar(0.5);
  return geo.translate(mid.x, mid.y, mid.z);
}

export function createHelicopterModel(
  livery: HelicopterLivery,
  sharedSearchlightMat?: THREE.ShaderMaterial,
): HelicopterModel {
  const paint = LIVERY[livery];
  const std = (color: number, roughness: number, metalness: number, envMapIntensity: number) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity });
  const body = std(paint.body, 0.24, 0.48, 1.1);
  const accent = std(paint.accent, 0.26, 0.38, 1.1);
  const glass = std(0x0b1220, 0.12, 0.62, 1.2);
  const metal = std(0x2d3748, 0.36, 0.65, 1.1);
  const dark = std(0x161c26, 0.90, 0.06, 0.25);

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  const ellipsoid = (rx: number, ry: number, rz: number, y: number, z: number) =>
    new THREE.SphereGeometry(1, 18, 14).scale(rx, ry, rz).translate(0, y, z);

  root.add(
    merged(
      [
        ellipsoid(1.55, 1.55, 3.0, 2.45, 0.4),
        // Turbine housing on the roof
        ellipsoid(0.8, 0.6, 1.6, 3.9, -0.5),
        // Tail boom
        new THREE.CylinderGeometry(0.55, 0.2, 6.4, 10).rotateX(Math.PI / 2).translate(0, 2.85, -5.2),
      ],
      body,
    ),
    merged(
      [
        new THREE.BoxGeometry(3.4, 0.12, 0.7).translate(0, 2.85, -6.6),
        new THREE.BoxGeometry(0.14, 2.3, 0.9).rotateX(-0.45).translate(0, 3.5, -8.4),
        new THREE.BoxGeometry(0.1, 0.7, 0.7).translate(-1.7, 2.85, -6.6),
        new THREE.BoxGeometry(0.1, 0.7, 0.7).translate(1.7, 2.85, -6.6),
        new THREE.BoxGeometry(3.14, 0.22, 2.6).translate(0, 2.05, 0.1),
      ],
      accent,
    ),
  );

  // Wrap-around canopy: a slightly larger shell over the upper nose
  const canopy = new THREE.SphereGeometry(1, 18, 10, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.22, Math.PI * 0.38);
  canopy.scale(1.58, 1.58, 3.05).translate(0, 2.45, 0.4);
  root.add(merged([canopy], glass));

  const skids: THREE.BufferGeometry[] = [];
  const struts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * 2.3;
    skids.push(rod([x, 0.14, -2.2], [x, 0.14, 2.3], 0.14));
    skids.push(rod([x, 0.14, 2.3], [x, 0.55, 2.9], 0.14));
    for (const z of [-1.3, 1.3]) struts.push(rod([x, 0.14, z], [side * 0.9, 1.35, z], 0.11));
  }
  struts.push(rod([0, 0.4, 2.8], [0, 1.3, 2.3], 0.1));
  skids.push(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12).rotateZ(Math.PI / 2).translate(0, 0.4, 2.8));
  struts.push(rod([0, 4.2, 0], [0, 5.0, 0], 0.2));
  struts.push(new THREE.CylinderGeometry(0.3, 0.36, 0.7, 10).rotateX(Math.PI / 2).translate(0, 4.05, -2.1));
  root.add(merged(skids, dark), merged(struts, metal));

  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 5.05, 0);
  const blades: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.4, 0.4, 0.25, 10)];
  for (let i = 0; i < 4; i++) {
    blades.push(new THREE.BoxGeometry(6.6, 0.07, 0.42).translate(3.5, 0, 0).rotateY((i * Math.PI) / 2));
  }
  mainRotor.add(merged(blades, dark));
  root.add(mainRotor);

  // Web cocoon around the hub and blade roots, shown while trapped
  const webMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const strands: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    strands.push(
      new THREE.TorusGeometry(0.75 + (i % 3) * 0.45, 0.06, 5, 16)
        .rotateX(Math.PI / 2 + (i - 2.5) * 0.22)
        .rotateY(i * 1.1),
    );
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const b = a + Math.PI * 0.75;
    strands.push(rod([Math.cos(a) * 3.2, 0.1, Math.sin(a) * 3.2], [Math.cos(b) * 0.8, -0.7, Math.sin(b) * 0.8], 0.05));
  }
  const webWrap = new THREE.Group();
  webWrap.add(merged(strands, webMat));
  webWrap.visible = false;
  mainRotor.add(webWrap);

  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.4, 3.15, -8.5);
  tailRotor.add(
    merged(
      [new THREE.BoxGeometry(0.06, 2.4, 0.22), new THREE.BoxGeometry(0.06, 0.22, 2.4)],
      dark,
    ),
  );
  root.add(tailRotor);

  const bulbGeo = new THREE.SphereGeometry(0.18, 8, 6);
  const strobe = new THREE.Group();
  const bulb = (parent: THREE.Object3D, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color }));
    mesh.position.set(x, y, z);
    parent.add(mesh);
  };
  bulb(root, 0xff2a2a, 1.6, 2.2, 0.4);
  bulb(root, 0x22ff66, -1.6, 2.2, 0.4);
  bulb(strobe, 0xffffff, 0, 4.75, -8.9);
  bulb(strobe, 0xffffff, 0, 0.9, 0);
  root.add(strobe);

  // Downward-angled volumetric patrol searchlight cone mounted under the nose
  const searchlight = new THREE.Group();
  searchlight.position.set(0, 1.25, 2.55);
  const coneGeo = createVolumetricBeamGeometry(0.26, 7.2, 54, 18, 'negY');
  const coneMat =
    sharedSearchlightMat ??
    createVolumetricBeamMaterial({
      color: 0xfff1d6,
      opacity: 0.34,
      intensity: 0.0,
      edgePower: 1.85,
      lengthPower: 1.65,
      sourceFade: 0.04,
      nearFadeStart: 2.5,
      nearFadeEnd: 10.0,
      axis: 'negY',
    });
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.rotation.x = -0.44;
  coneMesh.renderOrder = 9;
  coneMesh.frustumCulled = false;
  searchlight.add(coneMesh);
  searchlight.visible = false;
  root.add(searchlight);

  const hitBoxes: HitBox[] = [
    { cx: 0, cy: 2.6, cz: 0.4, hx: 1.55, hy: 1.8, hz: 3.0 },
    { cx: 0, cy: 3.0, cz: -5.8, hx: 0.5, hy: 1.0, hz: 3.0 },
  ];
  // Riders can stand cleanly either on top of the cabin/mast deck (above the 5.05m rotor disc)
  // or along the twin side skids underneath
  const decks: Deck[] = [
    { xMin: 0, xMax: 2.15, y: 5.22, ySlope: 0, zBack: [-2.4, -2.4], zFront: [2.6, 2.6] },
    { xMin: 1.6, xMax: 3.5, y: 0.28, ySlope: 0, zBack: [-2.3, -2.3], zFront: [2.6, 2.6] },
  ];

  return { root, mainRotor, tailRotor, webWrap, strobe, searchlight, hitBoxes, decks };
}
