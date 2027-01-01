import assert from 'node:assert/strict';
import test from 'node:test';
import { AGARGAON_LAKE } from './courses.ts';
import {
  MRT6_WEB_BARRAGE_STRAND_COUNT,
  WATER_CAMERA_CLEARANCE_M,
  WATER_SURFACE_Y,
  buildWebBarrageAnchorLayout,
  clampCameraAboveWater,
  computeChargeMeterNorm,
  computeLakeBedY,
  computeLakeDepthM,
  computeLakeEdgeDistanceM,
  computeMetroCorridorLoopZ,
  computeSimulationDelta,
  computeWaterMovementInfo,
  computeWetSuitMaterialParams,
  evaluateMeleeChargeRelease,
  getComboStepMultiplier,
  isSimulationFrozen,
  shouldTriggerVillainBlock,
  updateSuitWetness,
} from './gameplayUpgrades.ts';

test('True Pause Freeze Guard clamps dt to exact 0 when paused or blocking modal is open and prevents resume spike', () => {
  assert.equal(computeSimulationDelta(0.016, 'paused', false), 0);
  assert.equal(computeSimulationDelta(0.25, 'paused', false), 0);
  assert.equal(computeSimulationDelta(0.016, 'playing', true), 0);
  assert.equal(isSimulationFrozen('paused', false), true);
  assert.equal(isSimulationFrozen('playing', true), true);
  assert.equal(isSimulationFrozen('playing', false), false);

  // Resume delta after a long 5-second pause must be safely clamped to <= 0.05s
  const resumeDt = computeSimulationDelta(5.0, 'playing', false);
  assert.equal(resumeDt, 0.05);
  assert.equal(computeSimulationDelta(0.016, 'playing', false), 0.016);
});

test('Agargaon Lake bathymetry transitions smoothly from ankle -> knee -> waist (0..8m) to deep swimming (>8m) with camera clamp', () => {
  // Dry land outside lake
  assert.equal(computeLakeEdgeDistanceM(0, 0), 0);
  assert.equal(computeLakeDepthM(0, 0), 0);
  assert.equal(computeWaterMovementInfo(0).mode, 'dry');

  // Shoreline points along West edge of Agargaon Lake
  const westEdgeX = AGARGAON_LAKE.centerX - AGARGAON_LAKE.radiusX;
  const centerZ = AGARGAON_LAKE.centerZ;

  const d1 = computeLakeDepthM(westEdgeX + 1.0, centerZ); // ~1m in -> ankle
  const d4 = computeLakeDepthM(westEdgeX + 4.0, centerZ); // ~4m in -> knee (~0.55m)
  const d8 = computeLakeDepthM(westEdgeX + 8.0, centerZ); // ~8m in -> waist (~1.10m)
  const dDeep = computeLakeDepthM(AGARGAON_LAKE.centerX, centerZ); // center -> deep (2.8m)

  assert.ok(d1 > 0.05 && d1 < 0.25, `Expected ankle depth ~0.14m at 1m in, got ${d1}`);
  assert.ok(d4 > 0.45 && d4 < 0.65, `Expected knee depth ~0.55m at 4m in, got ${d4}`);
  assert.ok(d8 >= 1.05 && d8 <= 1.15, `Expected waist depth ~1.10m at 8m in, got ${d8}`);
  assert.ok(dDeep >= 2.5, `Expected deep lake >= 2.5m at center, got ${dDeep}`);

  // Wading mode has 0.82x movement drag; deep swimming floats at chest level (never dropping to -6.2m!)
  const wadeInfo = computeWaterMovementInfo(d4);
  assert.equal(wadeInfo.mode, 'wading');
  assert.equal(wadeInfo.speedMult, 0.82);

  const swimInfo = computeWaterMovementInfo(dDeep);
  assert.equal(swimInfo.mode, 'swimming');
  assert.ok(
    swimInfo.targetFootY > -1.35 && swimInfo.targetFootY < -0.95,
    `Expected surface swim foot Y ~ -1.15m (head cleanly above 0.08m), got ${swimInfo.targetFootY}`,
  );
  assert.ok(computeLakeBedY(AGARGAON_LAKE.centerX, centerZ) > -3.0);

  // Camera clamp strictly keeps camera >= waterSurfaceY + 0.45m
  assert.equal(
    clampCameraAboveWater(-2.0, true, WATER_SURFACE_Y),
    WATER_SURFACE_Y + WATER_CAMERA_CLEARANCE_M,
  );
  assert.equal(clampCameraAboveWater(4.2, true, WATER_SURFACE_Y), 4.2);
});

test('High-Graphics-Only Wet Suit activates exclusively on High quality, modulates PBR params, and dries in 5-10s', () => {
  // Strictly 0 on Medium & Low
  assert.equal(updateSuitWetness(0, true, 1.5, 10, 'medium', 0.5), 0);
  assert.equal(updateSuitWetness(0.8, true, 1.5, 10, 'low', 0.016), 0);

  // Soaks up on High when entering water
  let wetness = 0;
  for (let i = 0; i < 30; i++) {
    wetness = updateSuitWetness(wetness, true, 1.2, 5, 'high', 0.05);
  }
  assert.ok(wetness > 0.9, `Expected soaked wetness > 0.9 on High, got ${wetness}`);

  // PBR modulation lowers roughness into 0.12-0.20, darkens albedo 0.82-0.88, boosts envMapIntensity +0.45
  const wetParams = computeWetSuitMaterialParams(0.62, 1.0, 1.0);
  assert.ok(wetParams.roughness >= 0.12 && wetParams.roughness <= 0.20);
  assert.ok(wetParams.albedoMult >= 0.82 && wetParams.albedoMult <= 0.88);
  assert.ok(Math.abs(wetParams.envMapIntensity - 1.45) < 0.001);

  // Dries over ~9.5s standing still
  let standingWet = 1.0;
  for (let i = 0; i < 80; i++) {
    standingWet = updateSuitWetness(standingWet, false, 0, 0, 'high', 0.1); // 8.0s elapsed
  }
  assert.ok(standingWet > 0.05, 'Should still be slightly damp at 8.0s standing still');
  for (let i = 0; i < 20; i++) {
    standingWet = updateSuitWetness(standingWet, false, 0, 0, 'high', 0.1); // 10.0s elapsed
  }
  assert.equal(standingWet, 0, 'Should be completely dry by 10.0s standing still');

  // Dries faster (~5.2s) when swinging at 200+ km/h
  let fastWet = 1.0;
  for (let i = 0; i < 55; i++) {
    fastWet = updateSuitWetness(fastWet, false, 0, 220, 'high', 0.1); // 5.5s elapsed
  }
  assert.equal(fastWet, 0, 'High-speed swinging wind should dry suit in ~5.2s');
});

test('4-Hit Martial Arts Combo multipliers, 3.0s Charged Super Power Punch, and Anti-Stunlock Villain Block/Counter rules', () => {
  assert.equal(getComboStepMultiplier(1), 1.0);
  assert.equal(getComboStepMultiplier(2), 1.15);
  assert.equal(getComboStepMultiplier(3), 1.35);
  assert.equal(getComboStepMultiplier(4), 1.6);

  // Quick tap (< 0.25s) does not flash charge bar and yields 1.0x quick-tap
  assert.equal(computeChargeMeterNorm(0.15), 0);
  assert.equal(evaluateMeleeChargeRelease(0.18).tier, 'quick-tap');

  // Partial charge (1.0s - 2.99s) -> 2.0x partial heavy
  assert.ok(computeChargeMeterNorm(1.5) > 0.45 && computeChargeMeterNorm(1.5) < 0.55);
  const partial = evaluateMeleeChargeRelease(1.8);
  assert.equal(partial.tier, 'partial-heavy');
  assert.equal(partial.damageMult, 2.0);
  assert.equal(partial.breaksGuard, false);

  // Full 3.0s charge -> 4.0x Guard-Breaking Super Power Punch + 60ms hitstop
  assert.equal(computeChargeMeterNorm(3.1), 1.0);
  const full = evaluateMeleeChargeRelease(3.0);
  assert.equal(full.tier, 'super-power-punch');
  assert.equal(full.damageMult, 4.0);
  assert.equal(full.breaksGuard, true);
  assert.equal(full.hitstopSec, 0.06);

  // Villain Block & Counter triggers on 3rd-4th rapid hit unless webbed or hit by 3.0s Guard Breaker
  assert.equal(shouldTriggerVillainBlock(2, 0, 1, false, false), false);
  assert.equal(shouldTriggerVillainBlock(4, 0, 1, false, false), true);
  assert.equal(shouldTriggerVillainBlock(3, 0, 6, false, false), true);
  assert.equal(shouldTriggerVillainBlock(4, 0, 6, true, false), false, '3.0s Guard Breaker shatters block');
  assert.equal(shouldTriggerVillainBlock(4, 0, 6, false, true), false, 'Webbed villain cannot block');
  assert.equal(shouldTriggerVillainBlock(4, 1.5, 6, false, false), false, 'Cooldown prevents block spam');
});

test('MRT-6 corridor loop and 16-strand train-stopping web barrage layout produce valid anchors', () => {
  const layout = buildWebBarrageAnchorLayout(MRT6_WEB_BARRAGE_STRAND_COUNT);
  assert.ok(layout.length >= 14 && layout.length <= 18, `Expected 14..18 strands, got ${layout.length}`);
  const leftCount = layout.filter((a) => a.side < 0).length;
  const rightCount = layout.filter((a) => a.side > 0).length;
  assert.equal(leftCount, rightCount, 'Web barrage should fan symmetrically to left & right structures');
  assert.ok(layout.some((a) => a.targetY >= 18.0), 'Should anchor some strands to overhead catenary gantries');
  assert.ok(layout.some((a) => Math.abs(a.lateralX) >= 15.0), 'Should anchor some strands to flanking buildings');

  const wrappedNb = computeMetroCorridorLoopZ(-980, -1, -960, 1040);
  assert.equal(wrappedNb.wrapped, true);
  assert.equal(wrappedNb.z, 1040);
  assert.equal(wrappedNb.trackOffset, -2.6);

  const wrappedSb = computeMetroCorridorLoopZ(1060, 1, -960, 1040);
  assert.equal(wrappedSb.wrapped, true);
  assert.equal(wrappedSb.z, -960);
  assert.equal(wrappedSb.trackOffset, 2.6);
});

test('Live boss combat: rapid combo triggers villain block -> counter-strike, and 3.0s Super Power Punch breaks guard', async () => {
  const { createCombatSimState, performPlayerMeleeAttack, spawnBossEncounter, stepCombatSimulation } =
    await import('./combatSystem.ts');
  const { createInitialPlayerState } = await import('./physics.ts');
  const { getAbilityStats, DEFAULT_ABILITIES } = await import('./progression.ts');

  const player = createInitialPlayerState({ x: 0, y: 0, z: 0 }, 0, 1000, 140);
  const combat = createCombatSimState(0);
  spawnBossEncounter(combat, 'green-goblin', 5, 1, player.pos, player.yaw);
  const boss = combat.villains.find((v) => v.kind === 'doom')!;
  boss.pos.x = 0;
  boss.pos.y = 0;
  boss.pos.z = 3.0;
  boss.isGrounded = true;
  boss.aiState = 'ground-stalk';
  boss.blockCooldownTimer = 0;

  // Hit 1, 2, 3, 4 on Tier 2 boss -> 4th hit triggers defensive block-stance!
  const h1 = performPlayerMeleeAttack(combat, player, 0, 14, 0.35, 0.1);
  assert.equal(h1.hit, true);
  assert.equal(h1.damageDealt, 14);
  assert.equal(h1.wasGuardBlocked, false);

  const h2 = performPlayerMeleeAttack(combat, player, 0, 14, 0.35, 0.1);
  assert.equal(h2.comboStep, 2);
  const h3 = performPlayerMeleeAttack(combat, player, 0, 14, 0.35, 0.1);
  assert.equal(h3.comboStep, 3);
  const h4 = performPlayerMeleeAttack(combat, player, 0, 14, 0.35, 0.1);
  assert.equal(h4.wasGuardBlocked, true, '4th consecutive hit on boss should trigger defensive block-stance');
  assert.equal(boss.aiState, 'block-stance');

  // 3.0s Full Charged Super Power Punch shatters active block-stance with 4.0x Guard Breaker!
  const superHit = performPlayerMeleeAttack(combat, player, 0, 14, 0.35, 3.0);
  assert.equal(superHit.wasGuardBroken, true);
  assert.equal(superHit.chargeTier, 'super-power-punch');
  assert.equal(superHit.damageDealt, 56);
  assert.equal(boss.aiState, 'staggered');

  // Put boss back in block-stance and step simulation -> must automatically transition to counter-strike!
  boss.aiState = 'block-stance';
  boss.aiTimer = 0.05;
  const stats = getAbilityStats(DEFAULT_ABILITIES);
  stepCombatSimulation(combat, player, 0.08, 10, stats, false);
  assert.equal(boss.aiState, 'counter-strike', 'block-stance must flow into telegraphed counter-strike');
});

