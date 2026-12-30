import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getGraphicsConfig } from './graphicsConfig';
import {
  COLOR_GRADE_SHADER,
  computeKineticFov,
  computeMotionBlurStrength,
  computeSpeedVignetteStrength,
  dampFov,
  FOV_BASE,
  FOV_HIGH_SPEED_MAX,
  FOV_LOW_QUALITY_MAX,
  FOV_TITLE,
  getColorGradeConfig,
  getFilmicExposureForMood,
  getSelectiveBloomConfig,
  MOTION_BLUR_ABSOLUTE_CAP,
  MOTION_BLUR_KICK_DURATION_SEC,
  MOTION_BLUR_MAX_KMH,
  MOTION_BLUR_MAX_STRENGTH,
  MOTION_BLUR_MIN_KMH,
  MOTION_BLUR_VIGNETTE_MAX,
  RADIAL_MOTION_BLUR_SHADER,
  resolvePostPassRouting,
  shouldUpdateFovProjection,
} from './postProcessing';

describe('AAA Pillar #11 — Velocity Radial Motion Blur & Dynamic Kinetic FOV', () => {
  it('returns strictly zero motion blur below 105 km/h, when disabled, or outside playing phase', () => {
    assert.equal(computeMotionBlurStrength(0, 'playing', true, 0), 0);
    assert.equal(computeMotionBlurStrength(104.9, 'playing', true, 0.25), 0);
    assert.equal(computeMotionBlurStrength(380, 'title', true, 0.25), 0);
    assert.equal(computeMotionBlurStrength(380, 'paused', true, 0.25), 0);
    assert.equal(computeMotionBlurStrength(380, 'gameover', true, 0.25), 0);
    assert.equal(computeMotionBlurStrength(450, 'playing', false, 0.25), 0);
  });

  it('smoothly eases radial motion blur strength from 105 to 450 km/h up to ~0.022 and applies dive/swing kick', () => {
    const s120 = computeMotionBlurStrength(120, 'playing', true, 0);
    const s240 = computeMotionBlurStrength(240, 'playing', true, 0);
    const s450 = computeMotionBlurStrength(MOTION_BLUR_MAX_KMH, 'playing', true, 0);

    assert.ok(s120 > 0 && s120 < s240, `Expected 120 km/h (${s120}) < 240 km/h (${s240})`);
    assert.ok(s240 < s450, `Expected 240 km/h (${s240}) < 450 km/h (${s450})`);
    assert.ok(
      Math.abs(s450 - MOTION_BLUR_MAX_STRENGTH) < 1e-6,
      `Expected 450 km/h base strength ${s450} to equal ${MOTION_BLUR_MAX_STRENGTH}`,
    );

    const s240Kick = computeMotionBlurStrength(240, 'playing', true, MOTION_BLUR_KICK_DURATION_SEC);
    const s450Kick = computeMotionBlurStrength(
      MOTION_BLUR_MAX_KMH,
      'playing',
      true,
      MOTION_BLUR_KICK_DURATION_SEC,
    );
    assert.ok(s240Kick > s240, 'Expected kick timer to boost motion blur at 240 km/h');
    assert.ok(
      s450Kick > s450 && s450Kick <= MOTION_BLUR_ABSOLUTE_CAP + 1e-9,
      `Expected kicked max blur (${s450Kick}) to exceed base and stay <= ${MOTION_BLUR_ABSOLUTE_CAP}`,
    );
  });

  it('computes subtle outer-edge speed-rush vignette (~6-9% max) only during high-speed play', () => {
    assert.equal(computeSpeedVignetteStrength(90, 'playing', true), 0);
    assert.equal(computeSpeedVignetteStrength(400, 'paused', true), 0);
    assert.equal(computeSpeedVignetteStrength(400, 'playing', false), 0);
    const vMid = computeSpeedVignetteStrength(260, 'playing', true);
    const vMax = computeSpeedVignetteStrength(MOTION_BLUR_MAX_KMH, 'playing', true);
    assert.ok(vMid > 0 && vMid < vMax);
    assert.ok(Math.abs(vMax - MOTION_BLUR_VIGNETTE_MAX) < 1e-6);
    assert.ok(vMax >= 0.06 && vMax <= 0.1, `Expected subtle 6-10% max vignette, got ${vMax}`);
  });

  it('computes dynamic kinetic FOV across Title, Paused, Walking, High-Speed Swing, Dive, and Low quality', () => {
    assert.equal(computeKineticFov(300, true, 'high', 'title'), FOV_TITLE);
    assert.equal(computeKineticFov(350, true, 'high', 'paused'), FOV_BASE);
    assert.equal(computeKineticFov(350, true, 'high', 'gameover'), FOV_BASE);
    assert.equal(computeKineticFov(0, false, 'high', 'playing'), FOV_BASE);
    assert.equal(computeKineticFov(60, false, 'high', 'playing'), FOV_BASE);

    const fovHighMax = computeKineticFov(450, false, 'high', 'playing');
    const fovHighDive = computeKineticFov(450, true, 'high', 'playing');
    const fovMedMax = computeKineticFov(450, false, 'medium', 'playing');
    const fovLowMax = computeKineticFov(450, true, 'low', 'playing');

    assert.equal(fovHighMax, FOV_HIGH_SPEED_MAX);
    assert.equal(fovMedMax, FOV_HIGH_SPEED_MAX);
    assert.ok(fovHighDive >= 78 && fovHighDive <= 82, `Expected dive FOV 78-82, got ${fovHighDive}`);
    assert.ok(
      fovLowMax > FOV_BASE && fovLowMax <= FOV_LOW_QUALITY_MAX,
      `Expected subtle Low quality FOV <= ${FOV_LOW_QUALITY_MAX}, got ${fovLowMax}`,
    );
  });

  it('damps FOV frame-rate-independently and gates projection matrix updates cleanly', () => {
    let f60 = FOV_BASE;
    for (let i = 0; i < 60; i++) f60 = dampFov(f60, 80, 1 / 60);
    let f30 = FOV_BASE;
    for (let i = 0; i < 30; i++) f30 = dampFov(f30, 80, 1 / 30);
    assert.ok(Math.abs(f60 - f30) < 1e-6, `Expected framerate-independent damping (${f60} vs ${f30})`);

    assert.equal(dampFov(78, FOV_BASE, 0.016, true), FOV_BASE);
    assert.equal(shouldUpdateFovProjection(62.0, 62.005), false);
    assert.equal(shouldUpdateFovProjection(62.0, 62.02), true);
  });

  it('radial motion blur GLSL shader preserves razor-sharp center (~20%) and uses 8 radial taps', () => {
    const frag = RADIAL_MOTION_BLUR_SHADER.fragmentShader;
    assert.ok(
      frag.includes('smoothstep(0.18, 0.85, dist)'),
      'Shader must mask center ~20% with smoothstep(0.18, 0.85, dist)',
    );
    const tapMatches = frag.match(/accum\s*\+=\s*texture2D/g) ?? [];
    assert.equal(tapMatches.length, 8, `Expected exactly 8 weighted radial taps, found ${tapMatches.length}`);
    assert.ok(frag.includes('uVignetteStrength'), 'Shader must apply subtle outer-edge speed vignette');
    assert.ok(MOTION_BLUR_MIN_KMH === 105);
  });
});

describe('AAA Pillar #12 — ACES Filmic Exposure, Selective Bloom & Cinematic Color Grading', () => {
  it('calibrates ACES Filmic exposure per Time-of-Day mood (Day 1.05, Sunset 1.12, Night 0.96)', () => {
    assert.equal(getFilmicExposureForMood('day'), 1.05);
    assert.equal(getFilmicExposureForMood('sunset'), 1.12);
    assert.equal(getFilmicExposureForMood('night'), 0.96);
    assert.ok(getFilmicExposureForMood('battleworld') > 1.0);
  });

  it('enforces high-threshold selective UnrealBloomPass parameters so daylight concrete never blows out', () => {
    const day = getSelectiveBloomConfig('day');
    const sunset = getSelectiveBloomConfig('sunset');
    const night = getSelectiveBloomConfig('night');

    assert.equal(day.threshold, 0.88);
    assert.equal(day.strength, 0.28);
    assert.equal(day.radius, 0.45);

    assert.equal(sunset.threshold, 0.88);
    assert.equal(sunset.strength, 0.36);
    assert.equal(sunset.radius, 0.45);

    assert.equal(night.threshold, 0.78);
    assert.equal(night.strength, 0.42);
    assert.equal(night.radius, 0.45);
  });

  it('defines Time-of-Day split-toning, S-curve contrast, saturation, and ~8% optical lens vignette', () => {
    const day = getColorGradeConfig('day');
    const sunset = getColorGradeConfig('sunset');
    const night = getColorGradeConfig('night');

    assert.equal(day.contrast, 1.06);
    assert.equal(day.saturation, 1.08);
    assert.deepEqual(day.highlightTint, [1.03, 1.01, 0.97]);
    assert.deepEqual(day.shadowTint, [0.96, 0.99, 1.04]);
    assert.equal(day.vignetteStrength, 0.08);

    assert.equal(sunset.contrast, 1.1);
    assert.equal(sunset.saturation, 1.12);
    assert.deepEqual(sunset.highlightTint, [1.08, 0.99, 0.88]);
    assert.deepEqual(sunset.shadowTint, [0.94, 0.95, 1.07]);
    assert.equal(sunset.vignetteStrength, 0.08);

    assert.equal(night.contrast, 1.12);
    assert.equal(night.saturation, 1.1);
    assert.deepEqual(night.highlightTint, [1.06, 1.0, 0.94]);
    assert.deepEqual(night.shadowTint, [0.91, 0.95, 1.08]);
    assert.equal(night.vignetteStrength, 0.08);
  });

  it('routes EffectComposer passes strictly per High / Medium / Low quality tier', () => {
    const highIdle = resolvePostPassRouting(getGraphicsConfig('high'), false);
    assert.deepEqual(highIdle, {
      useComposer: true,
      bloomEnabled: true,
      motionBlurEnabled: false,
      colorGradeEnabled: true,
    });

    const highFast = resolvePostPassRouting(getGraphicsConfig('high'), true);
    assert.deepEqual(highFast, {
      useComposer: true,
      bloomEnabled: true,
      motionBlurEnabled: true,
      colorGradeEnabled: true,
    });

    const medFast = resolvePostPassRouting(getGraphicsConfig('medium'), true);
    assert.deepEqual(medFast, {
      useComposer: true,
      bloomEnabled: false,
      motionBlurEnabled: false,
      colorGradeEnabled: true,
    });

    const lowFast = resolvePostPassRouting(getGraphicsConfig('low'), true);
    assert.deepEqual(lowFast, {
      useComposer: false,
      bloomEnabled: false,
      motionBlurEnabled: false,
      colorGradeEnabled: false,
    });
  });

  it('ColorGradePass GLSL shader preserves HDR roll-off and applies optical lens vignette', () => {
    const frag = COLOR_GRADE_SHADER.fragmentShader;
    assert.ok(frag.includes('uShadowTint'), 'ColorGradePass must apply shadow split-toning');
    assert.ok(frag.includes('uHighlightTint'), 'ColorGradePass must apply highlight split-toning');
    assert.ok(frag.includes('uContrast'), 'ColorGradePass must apply filmic contrast');
    assert.ok(frag.includes('uSaturation'), 'ColorGradePass must apply clean saturation');
    assert.ok(
      frag.includes('smoothstep(0.55, 1.15, distFromCenter)'),
      'ColorGradePass must apply gentle optical lens vignette',
    );
  });
});
