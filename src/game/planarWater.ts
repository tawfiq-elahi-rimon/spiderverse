import * as THREE from 'three';
import { AGARGAON_LAKE } from './courses';
import type { GraphicsQualityConfig } from './graphicsConfig';
import type { SkyEnvironmentMode } from './skyEnvironment';

export const PLANAR_WATER_MAX_DISTANCE_M = 750;
export const PLANAR_WATER_SURFACE_Y = 0.08;

export interface WaterMoodPalette {
  deepColor: string;
  shallowColor: string;
  skyFallbackHorizon: string;
  skyFallbackZenith: string;
  sunSpecColor: string;
  sunSpecIntensity: number;
  reflectionStrength: number;
  pbrColor: string;
  pbrEnvIntensity: number;
}

export interface PlanarWaterStats {
  reflectionRenderedThisFrame: boolean;
  cameraDistanceM: number;
  inRange: boolean;
  inFrustum: boolean;
  planarEnabled: boolean;
}

export interface PlanarWaterSystem {
  mesh: THREE.Mesh;
  boundingSphere: THREE.Sphere;
  applyGraphicsConfig: (cfg: GraphicsQualityConfig) => void;
  applySkyMode: (mode: SkyEnvironmentMode, sunDir: THREE.Vector3, fogColorHex: string, fogNear: number, fogFar: number) => void;
  update: (dt: number, sunDir: THREE.Vector3, fogColorHex: string, fogNear: number, fogFar: number) => void;
  renderReflection: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
    frustum: THREE.Frustum,
    skyDome?: THREE.Object3D,
  ) => boolean;
  getStats: () => PlanarWaterStats;
  dispose: () => void;
}

/**
 * Returns physically tuned tropical water colors & specular highlight mood
 * synchronized with Day, Sunset, Night, and Battleworld sky presets.
 */
export function getWaterMoodPalette(mode: SkyEnvironmentMode): WaterMoodPalette {
  if (mode === 'sunset') {
    return {
      deepColor: '#132d3a',
      shallowColor: '#255a60',
      skyFallbackHorizon: '#ff9d4a',
      skyFallbackZenith: '#323768',
      sunSpecColor: '#ffd28a',
      sunSpecIntensity: 2.35,
      reflectionStrength: 0.94,
      pbrColor: '#1a4958',
      pbrEnvIntensity: 1.35,
    };
  }
  if (mode === 'night') {
    return {
      deepColor: '#061522',
      shallowColor: '#0d2e3d',
      skyFallbackHorizon: '#243052',
      skyFallbackZenith: '#070c1c',
      sunSpecColor: '#b7d4ff',
      sunSpecIntensity: 1.45,
      reflectionStrength: 0.96,
      pbrColor: '#0a2538',
      pbrEnvIntensity: 1.15,
    };
  }
  if (mode === 'battleworld') {
    return {
      deepColor: '#162938',
      shallowColor: '#2e5964',
      skyFallbackHorizon: '#fff1c1',
      skyFallbackZenith: '#3e335c',
      sunSpecColor: '#fef08a',
      sunSpecIntensity: 2.0,
      reflectionStrength: 0.92,
      pbrColor: '#1f4a5a',
      pbrEnvIntensity: 1.25,
    };
  }
  // Vibrant Dhaka Afternoon ('day')
  return {
    deepColor: '#0a3d4a',
    shallowColor: '#1d7e7a',
    skyFallbackHorizon: '#d8eefb',
    skyFallbackZenith: '#2576cc',
    sunSpecColor: '#fff9e6',
    sunSpecIntensity: 1.95,
    reflectionStrength: 0.92,
    pbrColor: '#146d82',
    pbrEnvIntensity: 1.25,
  };
}

/**
 * Pure 60 FPS gate deciding whether to run the planar reflection render pass this frame:
 * ONLY on High (`enablePlanarReflections === true`), ONLY above water surface,
 * ONLY within `maxDistanceM` (750m) of Agargaon Lake center, AND ONLY when inside camera frustum.
 */
export function shouldRenderPlanarReflection(
  enablePlanarReflections: boolean,
  cameraPos: THREE.Vector3,
  frustum: THREE.Frustum,
  lakeCenter: THREE.Vector3,
  lakeBoundingSphere: THREE.Sphere,
  maxDistanceM = PLANAR_WATER_MAX_DISTANCE_M,
): boolean {
  if (!enablePlanarReflections) return false;
  if (cameraPos.y <= lakeCenter.y + 0.04) return false;

  const dx = cameraPos.x - lakeCenter.x;
  const dy = cameraPos.y - lakeCenter.y;
  const dz = cameraPos.z - lakeCenter.z;
  if (dx * dx + dy * dy + dz * dz > maxDistanceM * maxDistanceM) return false;

  return frustum.intersectsSphere(lakeBoundingSphere);
}

// Module-level scratch math objects for ZERO per-frame GC allocations
const _reflectorPos = new THREE.Vector3();
const _cameraWorldPos = new THREE.Vector3();
const _rotationMatrix = new THREE.Matrix4();
const _lookAtPos = new THREE.Vector3();
const _clipPlane = new THREE.Plane();
const _view = new THREE.Vector3();
const _target = new THREE.Vector3();
const _q = new THREE.Vector4();
const _normal = new THREE.Vector3(0, 1, 0);
const _clipVec = new THREE.Vector4();
const _savedDomePos = new THREE.Vector3();

/**
 * Computes the mirrored virtual reflection camera pose, Lengyel oblique near-plane clip matrix,
 * and projective UV textureMatrix for a horizontal water plane at `waterY`.
 * Zero per-frame allocations.
 */
export function updatePlanarReflectionCamera(
  mainCamera: THREE.PerspectiveCamera,
  waterCenterX: number,
  waterY: number,
  waterCenterZ: number,
  virtualCamera: THREE.PerspectiveCamera,
  textureMatrix: THREE.Matrix4,
  clipBias = 0.003,
): boolean {
  _reflectorPos.set(waterCenterX, waterY, waterCenterZ);
  _cameraWorldPos.setFromMatrixPosition(mainCamera.matrixWorld);
  _normal.set(0, 1, 0);

  _view.subVectors(_reflectorPos, _cameraWorldPos);
  // Skip if camera is below or coplanar with the water plane
  if (_view.dot(_normal) > -0.02) {
    return false;
  }

  _view.reflect(_normal).negate();
  _view.add(_reflectorPos);

  _rotationMatrix.extractRotation(mainCamera.matrixWorld);

  _lookAtPos.set(0, 0, -1);
  _lookAtPos.applyMatrix4(_rotationMatrix);
  _lookAtPos.add(_cameraWorldPos);

  _target.subVectors(_reflectorPos, _lookAtPos);
  _target.reflect(_normal).negate();
  _target.add(_reflectorPos);

  virtualCamera.position.copy(_view);
  virtualCamera.up.set(0, 1, 0);
  virtualCamera.up.applyMatrix4(_rotationMatrix);
  virtualCamera.up.reflect(_normal);
  virtualCamera.lookAt(_target);

  virtualCamera.fov = mainCamera.fov;
  virtualCamera.aspect = mainCamera.aspect;
  virtualCamera.near = mainCamera.near;
  virtualCamera.far = mainCamera.far;
  virtualCamera.updateMatrixWorld();
  virtualCamera.projectionMatrix.copy(mainCamera.projectionMatrix);

  // Projective texture matrix mapping world position -> [0, 1] planar reflection UV
  textureMatrix.set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0,
  );
  textureMatrix.multiply(virtualCamera.projectionMatrix);
  textureMatrix.multiply(virtualCamera.matrixWorldInverse);

  // Eric Lengyel oblique near-plane clipping so underwater geometry never leaks into reflections
  _clipPlane.setFromNormalAndCoplanarPoint(_normal, _reflectorPos);
  _clipPlane.applyMatrix4(virtualCamera.matrixWorldInverse);

  _clipVec.set(_clipPlane.normal.x, _clipPlane.normal.y, _clipPlane.normal.z, _clipPlane.constant);
  const proj = virtualCamera.projectionMatrix;
  const e = proj.elements;

  _q.x = (Math.sign(_clipVec.x) + e[8]) / e[0];
  _q.y = (Math.sign(_clipVec.y) + e[9]) / e[5];
  _q.z = -1.0;
  _q.w = (1.0 + e[10]) / e[14];

  const scale = 2.0 / _clipVec.dot(_q);
  _clipVec.multiplyScalar(scale);

  e[2] = _clipVec.x;
  e[6] = _clipVec.y;
  e[10] = _clipVec.z + 1.0 - clipBias;
  e[14] = _clipVec.w;

  return true;
}

const PLANAR_WATER_VERTEX_SHADER = /* glsl */ `
  uniform mat4 uTextureMatrix;

  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vLocalRadial;

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vReflectCoord = uTextureMatrix * worldPosition;
    // CircleGeometry(1, segs) lies in local XY with radius 1.0 -> length(position.xy) is exact [0..1] radial shoreline factor
    vLocalRadial = position.xy;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const PLANAR_WATER_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uReflectMap;
  uniform sampler2D uNormalMap;
  uniform float uTime;
  uniform float uDistortionScale;
  uniform float uHasReflection;
  uniform float uReflectionStrength;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyHorizonColor;
  uniform vec3 uSkyZenithColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunSpecColor;
  uniform float uSunSpecIntensity;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;

  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vLocalRadial;

  vec3 sampleRippleNormal(vec2 worldXZ, float t) {
    // Dual cross-drifting procedural water normal layers for organic wind chop
    vec2 uv1 = worldXZ * 0.0145 + vec2(t * 0.017, t * 0.011);
    vec2 uv2 = worldXZ * 0.0265 + vec2(-t * 0.013, t * 0.019);

    vec3 n1 = texture2D(uNormalMap, uv1).rgb * 2.0 - 1.0;
    vec3 n2 = texture2D(uNormalMap, uv2).rgb * 2.0 - 1.0;

    // Convert tangent-space (x, y, z-up) to world-space (x, y-up, z)
    vec3 wn1 = vec3(n1.x, n1.z, n1.y);
    vec3 wn2 = vec3(n2.x, n2.z, n2.y);

    // Blend softly so ripples distort skyline reflections gently without noisy aliasing
    vec3 blended = normalize(vec3(
      (wn1.x * 0.58 + wn2.x * 0.42) * 0.44,
      1.0,
      (wn1.z * 0.58 + wn2.z * 0.42) * 0.44
    ));
    return blended;
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorldPos;
    float camDist = length(viewVec);
    vec3 V = viewVec / max(camDist, 0.0001);

    // Gently reduce micro-ripple frequency strength at far distance to prevent shimmer
    float distRippleFade = 1.0 - smoothstep(140.0, 620.0, camDist) * 0.45;
    vec3 N = sampleRippleNormal(vWorldPos.xz, uTime);
    N = normalize(mix(vec3(0.0, 1.0, 0.0), N, distRippleFade));

    // Normalized radial perimeter factor (0 = lake center, 1 = grassy bank shoreline)
    float radialDist = clamp(length(vLocalRadial), 0.0, 1.0);
    float shallowMask = smoothstep(0.70, 1.0, radialDist);
    float shorelineFade = 1.0 - smoothstep(0.955, 1.0, radialDist);

    // Perturbed projective UV lookup for planar mirror reflection
    vec2 projUv = vReflectCoord.xy / max(vReflectCoord.w, 0.0001);
    float edgeDamp = 1.0 - shallowMask * 0.52;
    vec2 uvOffset = vec2(N.x, N.z) * (uDistortionScale * edgeDamp);
    vec2 reflectUv = clamp(projUv + uvOffset, vec2(0.002), vec2(0.998));

    vec3 planarSample = texture2D(uReflectMap, reflectUv).rgb;

    // Smooth analytic sky fallback when >750m away (zero reflection render pass cost)
    vec3 R = reflect(-V, N);
    float skyUp = clamp(R.y, 0.0, 1.0);
    vec3 fallbackSky = mix(uSkyHorizonColor, uSkyZenithColor, pow(skyUp, 0.58));
    vec3 reflColor = mix(fallbackSky, planarSample, uHasReflection);

    // Physically inspired Schlick Fresnel blend:
    // - Grazing angles -> 75-90% crisp mirror reflection of Dhaka skyline, trees & sky
    // - Steep downward angles -> rich deep emerald-teal water with subtle shoreline shallows
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float schlick = 0.05 + 0.95 * pow(1.0 - NdotV, 3.8);
    float fresnel = clamp(schlick * uReflectionStrength, 0.14, 0.90);
    // Slightly reveal shallow emerald water right along the grassy shore edge
    fresnel *= (1.0 - shallowMask * 0.28);

    // Base water body color (deep center transitioning to shallow jade-teal shoreline)
    vec3 waterBody = mix(uDeepColor, uShallowColor, shallowMask * 0.85);
    // Subtle diffuse sunlit scatter inside shallow tropical water
    vec3 L = normalize(uSunDir);
    float sunHeight = clamp(L.y, 0.05, 1.0);
    waterBody *= (0.72 + 0.42 * sunHeight);

    vec3 col = mix(waterBody, reflColor, fresnel);

    // Dual-lobe specular sun/moon sparkle trail aligned to active DirectionalLight
    vec3 H = normalize(L + V);
    float NdotH = max(dot(N, H), 0.0);
    float tightSparkle = pow(NdotH, 240.0) * 1.65;
    float broadGlint = pow(NdotH, 34.0) * 0.26;
    float sunAbove = smoothstep(-0.04, 0.14, L.y);
    col += uSunSpecColor * (tightSparkle + broadGlint) * uSunSpecIntensity * sunAbove * (1.0 - shallowMask * 0.35);

    // Subtle sunlit shore foam/meniscus whisper along the very rim
    float rippleWave = sin(radialDist * 55.0 - uTime * 2.1 + N.x * 6.0) * 0.5 + 0.5;
    float foam = smoothstep(0.92, 0.99, radialDist) * rippleWave * 0.12 * (0.45 + 0.55 * sunHeight);
    col = mix(col, mix(uShallowColor * 1.45, vec3(0.92, 0.96, 0.98), 0.45), foam);

    // Match scene linear atmospheric horizon fog identically
    float fogFactor = smoothstep(uFogNear, uFogFar, camDist);
    col = mix(col, uFogColor, fogFactor);

    // Slight translucency at steep downward angles & shore edge so lakebed reads naturally
    float alpha = mix(0.86, 0.98, fresnel) * mix(1.0, 0.78, shallowMask) * max(0.35, shorelineFade);

    gl_FragColor = vec4(col, alpha);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Creates the real-time planar mirror reflection water system for Agargaon Lake.
 * - High quality: half-res planar reflection RenderTarget (512x512, 256x256 on CPU software GL)
 *   gated strictly to <= 750m camera distance AND frustum visibility (0.0 ms when away!).
 * - Medium / Low quality: zero extra render pass, sleek PMREM + scrolling normal PBR water.
 */
export function createPlanarWaterSystem(
  waterNormal: THREE.DataTexture,
  isSoftwareGl: boolean,
  supportsHalfFloat: boolean,
): PlanarWaterSystem {
  const rtSize = isSoftwareGl ? 256 : 512;
  const renderTarget = new THREE.WebGLRenderTarget(rtSize, rtSize, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: supportsHalfFloat && !isSoftwareGl ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
  });
  renderTarget.texture.generateMipmaps = false;

  const virtualCamera = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();

  // Dedicated scrolling normal clone for the Medium/Low PBR fallback material
  const pbrNormal = waterNormal.clone();
  pbrNormal.wrapS = THREE.RepeatWrapping;
  pbrNormal.wrapT = THREE.RepeatWrapping;
  pbrNormal.repeat.set(16, 20);
  pbrNormal.needsUpdate = true;

  const initialPalette = getWaterMoodPalette('day');

  const planarMat = new THREE.ShaderMaterial({
    uniforms: {
      uReflectMap: { value: renderTarget.texture },
      uNormalMap: { value: waterNormal },
      uTextureMatrix: { value: textureMatrix },
      uTime: { value: 0 },
      uDistortionScale: { value: 0.032 },
      uHasReflection: { value: 0.0 },
      uReflectionStrength: { value: initialPalette.reflectionStrength },
      uDeepColor: { value: new THREE.Color(initialPalette.deepColor) },
      uShallowColor: { value: new THREE.Color(initialPalette.shallowColor) },
      uSkyHorizonColor: { value: new THREE.Color(initialPalette.skyFallbackHorizon) },
      uSkyZenithColor: { value: new THREE.Color(initialPalette.skyFallbackZenith) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
      uSunSpecColor: { value: new THREE.Color(initialPalette.sunSpecColor) },
      uSunSpecIntensity: { value: initialPalette.sunSpecIntensity },
      uFogColor: { value: new THREE.Color('#c8e4f7') },
      uFogNear: { value: 400 },
      uFogFar: { value: 1100 },
    },
    vertexShader: PLANAR_WATER_VERTEX_SHADER,
    fragmentShader: PLANAR_WATER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  // Zero-overhead Medium / Low PBR water material using cached scene.environment PMREM + scrolling normal ripples
  const fallbackPbrMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialPalette.pbrColor),
    normalMap: pbrNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.16,
    metalness: 0.34,
    envMapIntensity: initialPalette.pbrEnvIntensity,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });

  // Unit circle scaled to exact AGARGAON_LAKE elliptical radii so local position.xy has radius [0..1]
  const geo = new THREE.CircleGeometry(1, 64);
  const mesh: THREE.Mesh<THREE.CircleGeometry, THREE.Material> = new THREE.Mesh<
    THREE.CircleGeometry,
    THREE.Material
  >(geo, planarMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.scale.set(AGARGAON_LAKE.radiusX, AGARGAON_LAKE.radiusZ, 1);
  mesh.position.set(AGARGAON_LAKE.centerX, PLANAR_WATER_SURFACE_Y, AGARGAON_LAKE.centerZ);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.name = 'agargaon-planar-water';

  const lakeCenter = new THREE.Vector3(
    AGARGAON_LAKE.centerX,
    PLANAR_WATER_SURFACE_Y,
    AGARGAON_LAKE.centerZ,
  );
  const boundingRadius = Math.max(AGARGAON_LAKE.radiusX, AGARGAON_LAKE.radiusZ) + 12;
  const boundingSphere = new THREE.Sphere(lakeCenter.clone(), boundingRadius);

  let planarEnabled = true;
  let simTime = 0;
  const stats: PlanarWaterStats = {
    reflectionRenderedThisFrame: false,
    cameraDistanceM: Infinity,
    inRange: false,
    inFrustum: false,
    planarEnabled: true,
  };

  const applyGraphicsConfig = (cfg: GraphicsQualityConfig): void => {
    planarEnabled = cfg.enablePlanarReflections;
    stats.planarEnabled = planarEnabled;
    if (planarEnabled) {
      if (mesh.material !== planarMat) {
        mesh.material = planarMat;
      }
    } else {
      planarMat.uniforms.uHasReflection.value = 0.0;
      if (mesh.material !== fallbackPbrMat) {
        mesh.material = fallbackPbrMat;
      }
      fallbackPbrMat.normalMap = cfg.enablePBRMaps ? pbrNormal : null;
      fallbackPbrMat.roughness = cfg.enablePBRMaps ? 0.16 : 0.34;
      fallbackPbrMat.metalness = cfg.enablePBRMaps ? 0.36 : 0.12;
      fallbackPbrMat.needsUpdate = true;
    }
  };

  const applySkyMode = (
    mode: SkyEnvironmentMode,
    sunDir: THREE.Vector3,
    fogColorHex: string,
    fogNear: number,
    fogFar: number,
  ): void => {
    const pal = getWaterMoodPalette(mode);
    planarMat.uniforms.uDeepColor.value.set(pal.deepColor);
    planarMat.uniforms.uShallowColor.value.set(pal.shallowColor);
    planarMat.uniforms.uSkyHorizonColor.value.set(pal.skyFallbackHorizon);
    planarMat.uniforms.uSkyZenithColor.value.set(pal.skyFallbackZenith);
    planarMat.uniforms.uSunSpecColor.value.set(pal.sunSpecColor);
    planarMat.uniforms.uSunSpecIntensity.value = pal.sunSpecIntensity;
    planarMat.uniforms.uReflectionStrength.value = pal.reflectionStrength;
    planarMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    planarMat.uniforms.uFogColor.value.set(fogColorHex);
    planarMat.uniforms.uFogNear.value = fogNear;
    planarMat.uniforms.uFogFar.value = fogFar;

    fallbackPbrMat.color.set(pal.pbrColor);
    fallbackPbrMat.envMapIntensity = pal.pbrEnvIntensity;
  };

  const update = (
    dt: number,
    sunDir: THREE.Vector3,
    fogColorHex: string,
    fogNear: number,
    fogFar: number,
  ): void => {
    simTime += dt;
    planarMat.uniforms.uTime.value = simTime;
    planarMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    planarMat.uniforms.uFogColor.value.set(fogColorHex);
    planarMat.uniforms.uFogNear.value = fogNear;
    planarMat.uniforms.uFogFar.value = fogFar;

    // Gentle live ripple scroll for Medium/Low PBR water too
    if (!planarEnabled && fallbackPbrMat.normalMap) {
      pbrNormal.offset.set((simTime * 0.018) % 1, (simTime * 0.012) % 1);
    }
  };

  const renderReflection = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
    frustum: THREE.Frustum,
    skyDome?: THREE.Object3D,
  ): boolean => {
    const dist = mainCamera.position.distanceTo(lakeCenter);
    const inRange = dist <= PLANAR_WATER_MAX_DISTANCE_M && mainCamera.position.y > PLANAR_WATER_SURFACE_Y + 0.04;
    const inFrustum = inRange && frustum.intersectsSphere(boundingSphere);

    stats.cameraDistanceM = dist;
    stats.inRange = inRange;
    stats.inFrustum = inFrustum;
    stats.planarEnabled = planarEnabled;

    if (
      !shouldRenderPlanarReflection(
        planarEnabled,
        mainCamera.position,
        frustum,
        lakeCenter,
        boundingSphere,
        PLANAR_WATER_MAX_DISTANCE_M,
      )
    ) {
      stats.reflectionRenderedThisFrame = false;
      planarMat.uniforms.uHasReflection.value = 0.0;
      return false;
    }

    const validCam = updatePlanarReflectionCamera(
      mainCamera,
      lakeCenter.x,
      lakeCenter.y,
      lakeCenter.z,
      virtualCamera,
      textureMatrix,
      0.003,
    );
    if (!validCam) {
      stats.reflectionRenderedThisFrame = false;
      planarMat.uniforms.uHasReflection.value = 0.0;
      return false;
    }

    // Hide water mesh itself during reflection pass to prevent recursive mirror artifacts
    const prevVisible = mesh.visible;
    mesh.visible = false;

    // Center sky dome on virtual reflection camera so horizon glow & clouds reflect at exact elevation
    if (skyDome) {
      _savedDomePos.copy(skyDome.position);
      skyDome.position.copy(virtualCamera.position);
      skyDome.updateMatrixWorld();
    }

    // Save renderer state & pause shadow map updates during the reflection sub-pass
    const prevRenderTarget = renderer.getRenderTarget();
    const prevXrEnabled = renderer.xr.enabled;
    const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;

    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(renderTarget);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, virtualCamera);

    // Restore renderer, sky dome & water mesh visibility cleanly
    renderer.xr.enabled = prevXrEnabled;
    renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
    renderer.setRenderTarget(prevRenderTarget);

    if (skyDome) {
      skyDome.position.copy(_savedDomePos);
      skyDome.updateMatrixWorld();
    }
    mesh.visible = prevVisible;

    planarMat.uniforms.uHasReflection.value = 1.0;
    stats.reflectionRenderedThisFrame = true;
    return true;
  };

  const dispose = (): void => {
    renderTarget.dispose();
    geo.dispose();
    planarMat.dispose();
    fallbackPbrMat.dispose();
    pbrNormal.dispose();
  };

  return {
    mesh,
    boundingSphere,
    applyGraphicsConfig,
    applySkyMode,
    update,
    renderReflection,
    getStats: () => stats,
    dispose,
  };
}
