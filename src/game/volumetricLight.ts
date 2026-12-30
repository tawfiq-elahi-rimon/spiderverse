import * as THREE from 'three';
import type { SkyEnvironmentMode } from './skyEnvironment';
import type { GraphicsQuality } from './types';

export interface VolumetricMoodProfile {
  mode: SkyEnvironmentMode;
  sunbeamIntensity: number;
  sunbeamColor: number;
  metroIntensity: number;
  metroColor: number;
  aircraftIntensity: number;
  aircraftColor: number;
  heliIntensity: number;
  heliColor: number;
  trafficIntensity: number;
  trafficColor: number;
}

export interface VolumetricQualityFlags {
  sunbeams: boolean;
  metro: boolean;
  aircraft: boolean;
  helicopter: boolean;
  traffic: boolean;
}

export interface VolumetricBeamMaterialOptions {
  color: number;
  opacity?: number;
  intensity?: number;
  edgePower?: number;
  lengthPower?: number;
  sourceFade?: number;
  nearFadeStart?: number;
  nearFadeEnd?: number;
  isSunbeam?: boolean;
  depthTest?: boolean;
  axis?: 'z' | 'negY';
}

export interface SunbeamClusterSystem {
  group: THREE.Group;
  shafts: THREE.Mesh[];
  update: (
    playerPos: THREE.Vector3 | { x: number; y: number; z: number },
    cameraPos: THREE.Vector3,
    cameraForward: THREE.Vector3,
    sunDir: THREE.Vector3,
    dt: number,
  ) => void;
  applyMood: (mode: SkyEnvironmentMode) => void;
  applyQuality: (quality: GraphicsQuality) => void;
  getEffectiveIntensity: () => number;
  dispose: () => void;
}

/**
 * Returns deterministic Time-of-Day volumetric light intensities & tints:
 * - Night: headlight, aircraft landing & helicopter searchlight cones brightest (~1.0); sunbeams off (0.0)
 * - Sunset: rich golden-amber god rays (~0.85) + warm glowing headlight cones (~0.65)
 * - Day: crisp subtle atmospheric sunbeams (~0.45) + subtle landing/MRT-6 headlight beams (~0.25)
 */
export function getVolumetricMoodProfile(mode: SkyEnvironmentMode): VolumetricMoodProfile {
  if (mode === 'night') {
    return {
      mode,
      sunbeamIntensity: 0.0,
      sunbeamColor: 0x93c5fd,
      metroIntensity: 1.0,
      metroColor: 0xfff3d4,
      aircraftIntensity: 1.0,
      aircraftColor: 0xffefc8,
      heliIntensity: 0.96,
      heliColor: 0xe6f2ff,
      trafficIntensity: 0.95,
      trafficColor: 0xffebb8,
    };
  }
  if (mode === 'sunset') {
    return {
      mode,
      sunbeamIntensity: 0.85,
      sunbeamColor: 0xffb85c,
      metroIntensity: 0.68,
      metroColor: 0xffe9be,
      aircraftIntensity: 0.72,
      aircraftColor: 0xffe5b0,
      heliIntensity: 0.65,
      heliColor: 0xfff1d6,
      trafficIntensity: 0.65,
      trafficColor: 0xffe19c,
    };
  }
  if (mode === 'battleworld') {
    return {
      mode,
      sunbeamIntensity: 0.72,
      sunbeamColor: 0xfde68a,
      metroIntensity: 0.45,
      metroColor: 0xfff7dc,
      aircraftIntensity: 0.48,
      aircraftColor: 0xfff4d0,
      heliIntensity: 0.0,
      heliColor: 0xfff7dc,
      trafficIntensity: 0.35,
      trafficColor: 0xffebb8,
    };
  }
  // Vibrant Dhaka Day
  return {
    mode: 'day',
    sunbeamIntensity: 0.45,
    sunbeamColor: 0xfff1cf,
    metroIntensity: 0.26,
    metroColor: 0xfff9e8,
    aircraftIntensity: 0.28,
    aircraftColor: 0xfff5d6,
    heliIntensity: 0.0,
    heliColor: 0xf0f7ff,
    trafficIntensity: 0.0,
    trafficColor: 0xfff2cc,
  };
}

/**
 * Maps AAA Graphics Quality Presets to exact volumetric beam visibility tiers:
 * - High: Full sunbeam god rays + MRT-6 Metro, airplane, helicopter, and nearby car cones
 * - Medium: MRT-6 Metro & airplane landing cones active; sunbeams, car cones & heli searchlights disabled
 * - Low: All volumetric light meshes hidden (0 ms cost)
 */
export function getVolumetricQualityFlags(quality: GraphicsQuality): VolumetricQualityFlags {
  if (quality === 'high') {
    return {
      sunbeams: true,
      metro: true,
      aircraft: true,
      helicopter: true,
      traffic: true,
    };
  }
  if (quality === 'medium') {
    return {
      sunbeams: false,
      metro: true,
      aircraft: true,
      helicopter: false,
      traffic: false,
    };
  }
  return {
    sunbeams: false,
    metro: false,
    aircraft: false,
    helicopter: false,
    traffic: false,
  };
}

/**
 * Smooth camera-alignment factor [0.22 .. 1.0] for diagonal sunbeam god rays:
 * strongest when looking toward or across the sun, softly fading when looking straight away.
 */
export function computeSunbeamViewFactor(
  camForward: { x: number; y: number; z: number },
  sunDir: { x: number; y: number; z: number },
): number {
  const cfLen = Math.hypot(camForward.x, camForward.y, camForward.z);
  const sdLen = Math.hypot(sunDir.x, sunDir.y, sunDir.z);
  if (cfLen < 1e-5 || sdLen < 1e-5) return 0.65;
  const dot =
    (camForward.x * sunDir.x + camForward.y * sunDir.y + camForward.z * sunDir.z) /
    (cfLen * sdLen);
  // Map dot in [-1, 1] -> smooth atmospheric response that remains rich across-sun (dot ~ 0)
  const toward = Math.max(0, Math.min(1, (dot + 0.55) / 1.45));
  const smooth = toward * toward * (3 - 2 * toward);
  return 0.22 + smooth * 0.78;
}

const VOLUMETRIC_BEAM_VERTEX = /* glsl */ `
  uniform vec3 uBeamAxis;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldAxis;
  varying vec3 vWorldPos;
  varying float vCamDist;

  void main() {
    vUv = uv;
    vec4 localPos = vec4(position, 1.0);
    vec3 localNormal = normal;
    vec3 localAxis = uBeamAxis;
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
      localNormal = mat3(instanceMatrix) * localNormal;
      localAxis = mat3(instanceMatrix) * localAxis;
    #endif
    vec4 worldPos = modelMatrix * localPos;
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
    vWorldAxis = normalize(mat3(modelMatrix) * localAxis);
    vCamDist = length(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const VOLUMETRIC_BEAM_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uOpacity;
  uniform float uEdgePower;
  uniform float uLengthPower;
  uniform float uSourceFade;
  uniform float uNearFadeStart;
  uniform float uNearFadeEnd;
  uniform float uIsSunbeam;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldAxis;
  varying vec3 vWorldPos;
  varying float vCamDist;

  void main() {
    if (uIntensity <= 0.001) discard;

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 n = normalize(vWorldNormal);
    vec3 axis = normalize(vWorldAxis);

    // Project viewDir perpendicular to the beam axis so Fresnel remains luminous from ANY camera angle
    // (broadside, down-the-road, or looking into sunset) while silhouette edges stay strictly 0.0
    vec3 viewPerp = viewDir - axis * dot(viewDir, axis);
    float perpLen = max(0.28, length(viewPerp));
    float ndotv = abs(dot(n, viewDir));
    float ndotvNorm = clamp(ndotv / perpLen, 0.0, 1.0);
    float fresnel = pow(ndotvNorm, uEdgePower);

    // Smooth longitudinal attenuation: brightest near light source (vUv.y = 0), dissolving to 0 at far tip (vUv.y = 1)
    float lengthFade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), uLengthPower);
    float sourceSoft = smoothstep(0.0, uSourceFade, vUv.y);

    // Extra soft atmospheric fade at upper sky end & ground skirt for diagonal sunbeam shafts
    float endSoft = mix(1.0, smoothstep(1.0, 0.72, vUv.y), uIsSunbeam);

    // Prevent harsh near-camera clipping if Spider-Man flies right through a beam
    float nearFade = smoothstep(uNearFadeStart, uNearFadeEnd, vCamDist);

    // Subtle slow atmospheric dust shimmer
    float shimmer = 0.93 + 0.07 * sin(vUv.y * 10.0 - uTime * 0.9 + (vWorldPos.x + vWorldPos.z) * 0.035);

    float alpha = fresnel * lengthFade * sourceSoft * endSoft * nearFade * shimmer * uIntensity * uOpacity;
    if (alpha <= 0.0015) discard;

    // Slight warm core boost near the lamp emitter for headlights
    vec3 col = uColor * (1.0 + (1.0 - uIsSunbeam) * (1.0 - vUv.y) * 0.38);
    // AdditiveBlending multiplies RGB by alpha (SRC_ALPHA, ONE); emit un-premultiplied col so alpha is not squared
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Creates a reusable open-ended tapered cone BufferGeometry for volumetric light beams.
 * - Origin (0, 0, 0) sits exactly at the light source (narrow end, `vUv.y = 0.0`)
 * - Extends along `+Z` (default `'z'`) or `-Y` (`'negY'`) to `length` (wide end, `vUv.y = 1.0`)
 */
export function createVolumetricBeamGeometry(
  sourceRadius: number,
  farRadius: number,
  length: number,
  radialSegments = 20,
  axis: 'z' | 'negY' = 'z',
): THREE.CylinderGeometry {
  // CylinderGeometry(radiusTop, radiusBottom): top has vUv.y = 1, bottom has vUv.y = 0.
  // Placing farRadius on top (+Y, uv.y=1) and sourceRadius on bottom (-Y, uv.y=0),
  // then translating +len/2 puts the narrow source (uv.y=0) at origin extending along +Y.
  const geo = new THREE.CylinderGeometry(farRadius, sourceRadius, length, radialSegments, 1, true);
  geo.translate(0, length * 0.5, 0);
  if (axis === 'z') {
    geo.rotateX(Math.PI * 0.5);
  } else {
    geo.rotateX(Math.PI);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a lightweight additive Fresnel-faded ShaderMaterial for volumetric light cones & sunbeams.
 * Zero extra WebGL lights; depthWrite: false; zero hard edges.
 */
export function createVolumetricBeamMaterial(
  opts: VolumetricBeamMaterialOptions,
): THREE.ShaderMaterial {
  const beamAxis =
    opts.axis === 'negY' ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(0, 0, 1);
  return new THREE.ShaderMaterial({
    uniforms: {
      uBeamAxis: { value: beamAxis },
      uColor: { value: new THREE.Color(opts.color) },
      uIntensity: { value: opts.intensity ?? 1.0 },
      uOpacity: { value: opts.opacity ?? 0.34 },
      uEdgePower: { value: opts.edgePower ?? 1.75 },
      uLengthPower: { value: opts.lengthPower ?? 1.85 },
      uSourceFade: { value: opts.sourceFade ?? 0.045 },
      uNearFadeStart: { value: opts.nearFadeStart ?? 2.2 },
      uNearFadeEnd: { value: opts.nearFadeEnd ?? 10.5 },
      uIsSunbeam: { value: opts.isSunbeam ? 1.0 : 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: VOLUMETRIC_BEAM_VERTEX,
    fragmentShader: VOLUMETRIC_BEAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: opts.depthTest ?? true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
  });
}

interface ShaftSpec {
  offsetX: number;
  offsetZ: number;
  baseY: number;
  scaleR: number;
  scaleLen: number;
  phase: number;
}

const SUNBEAM_SHAFTS: ShaftSpec[] = [
  // 7 staggered atmospheric shafts slicing diagonally between Dhaka skyscrapers & across Begum Rokeya Sarani
  { offsetX: -48, offsetZ: -95, baseY: 162, scaleR: 1.08, scaleLen: 1.05, phase: 0.2 },
  { offsetX: 38, offsetZ: -125, baseY: 170, scaleR: 1.18, scaleLen: 1.12, phase: 1.1 },
  { offsetX: -92, offsetZ: -38, baseY: 158, scaleR: 0.96, scaleLen: 0.98, phase: 2.3 },
  { offsetX: 12, offsetZ: -58, baseY: 166, scaleR: 0.92, scaleLen: 1.0, phase: 3.1 },
  { offsetX: 88, offsetZ: -26, baseY: 160, scaleR: 1.10, scaleLen: 1.06, phase: 4.0 },
  { offsetX: -54, offsetZ: 54, baseY: 158, scaleR: 1.02, scaleLen: 1.02, phase: 4.9 },
  { offsetX: 56, offsetZ: 68, baseY: 166, scaleR: 1.12, scaleLen: 1.06, phase: 5.7 },
];

/**
 * Builds the lightweight 7-shaft atmospheric sunbeam god-ray cluster anchored around Spider-Man's
 * Dhaka neighborhood, oriented parallel to the active sun direction and modulated by camera look angle.
 */
export function createSunbeamCluster(): SunbeamClusterSystem {
  const group = new THREE.Group();
  group.name = 'dhaka-volumetric-sunbeams';

  // Open-ended broad diagonal shaft extending downward along -Y from sky source (uv.y=0) to street haze (uv.y=1)
  const shaftGeo = createVolumetricBeamGeometry(10.0, 28.0, 250, 18, 'negY');
  const shaftMat = createVolumetricBeamMaterial({
    color: 0xffb85c,
    opacity: 0.16,
    intensity: 0.45,
    edgePower: 1.9,
    lengthPower: 1.3,
    sourceFade: 0.16,
    nearFadeStart: 14.0,
    nearFadeEnd: 46.0,
    isSunbeam: true,
    axis: 'negY',
  });

  const shafts: THREE.Mesh[] = [];
  for (let i = 0; i < SUNBEAM_SHAFTS.length; i++) {
    const spec = SUNBEAM_SHAFTS[i];
    const mesh = new THREE.Mesh(shaftGeo, shaftMat);
    mesh.scale.set(spec.scaleR, spec.scaleLen, spec.scaleR);
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    group.add(mesh);
    shafts.push(mesh);
  }

  let currentMode: SkyEnvironmentMode = 'day';
  let currentQuality: GraphicsQuality = 'high';
  let baseIntensity = getVolumetricMoodProfile(currentMode).sunbeamIntensity;
  let effectiveIntensity = baseIntensity;
  let elapsed = 0;

  // Scratch objects (zero GC)
  const _down = new THREE.Vector3(0, -1, 0);
  const _rayDir = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _anchorX = { v: 0 };
  const _anchorZ = { v: 0 };
  let anchorInitialized = false;

  const syncVisibility = () => {
    const flags = getVolumetricQualityFlags(currentQuality);
    const active = flags.sunbeams && baseIntensity > 0.01;
    group.visible = active;
    if (!active) {
      effectiveIntensity = 0;
      shaftMat.uniforms.uIntensity.value = 0;
    }
  };

  const applyMood = (mode: SkyEnvironmentMode): void => {
    currentMode = mode;
    const profile = getVolumetricMoodProfile(mode);
    baseIntensity = profile.sunbeamIntensity;
    shaftMat.uniforms.uColor.value.setHex(profile.sunbeamColor);
    syncVisibility();
  };

  const applyQuality = (quality: GraphicsQuality): void => {
    currentQuality = quality;
    syncVisibility();
  };

  const update: SunbeamClusterSystem['update'] = (
    playerPos,
    _cameraPos,
    cameraForward,
    sunDir,
    dt,
  ) => {
    if (!group.visible) return;

    elapsed += Math.min(Math.max(dt, 0), 0.05);
    shaftMat.uniforms.uTime.value = elapsed;

    // Snap anchor smoothly on a 90m neighborhood grid so shafts stay grounded between Dhaka buildings
    // while following Spider-Man seamlessly across the entire city
    const snapX = Math.round(playerPos.x / 90) * 90;
    const snapZ = Math.round(playerPos.z / 90) * 90;
    if (!anchorInitialized) {
      _anchorX.v = snapX;
      _anchorZ.v = snapZ;
      anchorInitialized = true;
    } else {
      const follow = 1 - Math.exp(-Math.max(0, dt) * 1.6);
      _anchorX.v += (snapX - _anchorX.v) * follow;
      _anchorZ.v += (snapZ - _anchorZ.v) * follow;
    }

    // Light travels from sun toward ground: rayDir = -sunDir (clamped so rays slice at a scenic diagonal)
    const clampedSunY = Math.max(0.24, sunDir.y);
    _rayDir.set(-sunDir.x, -clampedSunY, -sunDir.z).normalize();
    _quat.setFromUnitVectors(_down, _rayDir);

    const viewFactor = computeSunbeamViewFactor(cameraForward, sunDir);
    effectiveIntensity = baseIntensity * viewFactor;
    shaftMat.uniforms.uIntensity.value = effectiveIntensity;

    // Offset shaft top origin slightly toward the sun so diagonal beams land directly through the player's district
    const sunShiftX = sunDir.x * 135;
    const sunShiftZ = sunDir.z * 135;

    for (let i = 0; i < shafts.length; i++) {
      const spec = SUNBEAM_SHAFTS[i];
      const mesh = shafts[i];
      const sway = Math.sin(elapsed * 0.25 + spec.phase) * 3.5;
      mesh.position.set(
        _anchorX.v + spec.offsetX + sunShiftX + sway,
        Math.max(145, playerPos.y + 125, spec.baseY),
        _anchorZ.v + spec.offsetZ + sunShiftZ,
      );
      mesh.quaternion.copy(_quat);
    }
  };

  const dispose = (): void => {
    shaftGeo.dispose();
    shaftMat.dispose();
    group.clear();
  };

  applyMood('day');
  applyQuality('high');

  return {
    group,
    shafts,
    update,
    applyMood,
    applyQuality,
    getEffectiveIntensity: () => effectiveIntensity,
    dispose,
  };
}
