import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOSS_ROSTER,
  MAX_ACTIVE_PROJECTILES,
  MAX_ACTIVE_SUMMONS_FINAL_WAVE,
  MAX_ACTIVE_SUMMONS_PER_BOSS,
  TELEPORT_ALLOWED_BOSS_IDS,
  canBossTeleport,
  computeScaledBossStats,
  getBossForGauntletStage,
  isBossUnlocked,
} from './bossRoster.ts';
import {
  createCombatSimState,
  firePlayerWebBlast,
  getFocusedBossEntity,
  performPlayerMeleeAttack,
  spawnBossEncounter,
  spawnBossWave,
  spawnFinalGauntletWave,
  spawnNextGauntletStage,
  stepCombatSimulation,
} from './combatSystem.ts';
import { createInitialPlayerState } from './physics.ts';
import { DEFAULT_ABILITIES, getAbilityStats } from './progression.ts';

test('10-Tier Boss Roster has exact Difficulty 10..100, 4 attacks each, strict flight/ground rules, and monotonic scaling', () => {
  assert.equal(BOSS_ROSTER.length, 10);
  const expectedDifficulties = [10, 18, 23, 35, 48, 62, 72, 82, 90, 100];
  const expectedIds = [
    'mysterio',
    'green-goblin',
    'red-skull',
    'ultron',
    'hela',
    'world-breaker-hulk',
    'thanos',
    'scarlet-witch',
    'dr-doom',
    'god-emperor-doom',
  ];

  const expectedLv1Primary = [15, 21, 23, 27, 31, 35, 39, 43, 47, 52];

  for (let i = 0; i < BOSS_ROSTER.length; i++) {
    const b = BOSS_ROSTER[i];
    assert.equal(b.id, expectedIds[i]);
    assert.equal(b.tier, i + 1);
    assert.equal(b.difficulty, expectedDifficulties[i]);
    assert.equal(b.moves.length, 4, `${b.name} must have exactly 4 attacks`);
    assert.ok(b.visualColorLabel.length > 0);
    const lv1Stats = computeScaledBossStats(b.id, 1, 1, false);
    assert.equal(
      lv1Stats.primaryDmg,
      expectedLv1Primary[i],
      `${b.name} LV 1 primaryDmg must equal ${expectedLv1Primary[i]}`,
    );
    assert.ok(lv1Stats.heavyDmg > lv1Stats.lightDmg, `${b.name} heavyDmg > lightDmg`);
    assert.ok(lv1Stats.ultDmg > lv1Stats.heavyDmg, `${b.name} ultDmg > heavyDmg`);
    assert.equal(isBossUnlocked(b, 0), true, `${b.name} must be accessible at LV 0 in universal gauntlet`);
    assert.equal(isBossUnlocked(b, 1), true, `${b.name} must be accessible at LV 1 in universal gauntlet`);
  }

  // Strict flight / ground / super-jump / teleport rules
  const byId = Object.fromEntries(BOSS_ROSTER.map((b) => [b.id, b]));
  assert.equal(byId['red-skull'].flight.canFly, false);
  assert.equal(byId['red-skull'].flight.canTeleport, false);
  assert.equal(byId['world-breaker-hulk'].flight.canFly, false);
  assert.equal(byId['world-breaker-hulk'].flight.canSuperJump, true);
  assert.equal(byId['world-breaker-hulk'].flight.canTeleport, false);
  assert.equal(byId['thanos'].flight.canFly, false);
  assert.equal(byId['thanos'].flight.canTeleport, false);
  assert.equal(byId['mysterio'].flight.canFly, true);
  assert.equal(byId['green-goblin'].flight.canFly, true);
  assert.equal(byId['ultron'].flight.canFly, true);
  assert.equal(byId['hela'].flight.canFly, true);
  assert.equal(byId['scarlet-witch'].flight.canFly, true);
  assert.equal(byId['dr-doom'].flight.canFly, true);
  assert.equal(byId['god-emperor-doom'].flight.canFly, true);

  // Strict 3-boss teleportation whitelist
  assert.deepEqual([...TELEPORT_ALLOWED_BOSS_IDS].sort(), [
    'dr-doom',
    'god-emperor-doom',
    'scarlet-witch',
  ]);
  for (const b of BOSS_ROSTER) {
    const allowed =
      b.id === 'scarlet-witch' || b.id === 'dr-doom' || b.id === 'god-emperor-doom';
    assert.equal(canBossTeleport(b.id), allowed, `canBossTeleport mismatch for ${b.id}`);
    assert.equal(b.flight.canTeleport, allowed, `flight.canTeleport mismatch for ${b.id}`);
  }
  assert.equal(getBossForGauntletStage(1)?.id, 'mysterio');
  assert.equal(getBossForGauntletStage(10)?.id, 'god-emperor-doom');
});

test('T1 Mysterio spawns illusion clones & attack drones, illusion clones pop in 1 hit, and respects summon cap', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  player.grounded = true;
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossEncounter(combat, 'mysterio', 2, 1, player.pos, player.yaw);
  const mysterio = combat.villains[0];
  mysterio.cooldowns.secondary = 0;
  mysterio.cooldowns.ultimate = 0;
  mysterio.aiTimer = 0.05;

  let sawDecoy = false;
  let sawDroneOrSmoke = false;
  for (let i = 0; i < 320; i++) {
    stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 2);
    const activeSummons = combat.villains.filter((v) => v.alive && (v.isDecoy || v.isMinion)).length;
    assert.ok(activeSummons <= MAX_ACTIVE_SUMMONS_PER_BOSS, `Summon cap exceeded: ${activeSummons}`);
    assert.ok(combat.projectiles.length <= MAX_ACTIVE_PROJECTILES);
    if (combat.villains.some((v) => v.alive && v.isDecoy)) sawDecoy = true;
    if (
      combat.villains.some((v) => v.alive && v.kind === 'drone') ||
      combat.projectiles.some((p) => p.kind === 'smoke')
    ) {
      sawDroneOrSmoke = true;
    }
    player.hp = 350;
  }
  assert.equal(sawDecoy, true, 'Mysterio must summon illusion clones');
  assert.equal(sawDroneOrSmoke, true, 'Mysterio must deploy smoke screens or attack drones');

  const decoy = combat.villains.find((v) => v.alive && v.isDecoy);
  if (decoy) {
    player.pos = { x: decoy.pos.x, y: decoy.pos.y, z: decoy.pos.z - 2.5 };
    const hit = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);
    assert.equal(hit.hit, true);
    assert.equal(hit.wasDecoy, true);
    assert.equal(hit.targetDefeated, true, 'Illusion clone must shatter in 1 hit');
  }
});

test('T2 Green Goblin fights grounded when hero is low and ascends on glider when hero swings high', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  player.grounded = true;
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossEncounter(combat, 'green-goblin', 4, 1, player.pos, player.yaw);
  const goblin = combat.villains[0];
  assert.equal(goblin.isGrounded, true);
  assert.equal(goblin.usesGliderWhenAirborne, true);

  player.grounded = false;
  player.pos.y = 26;
  for (let i = 0; i < 140; i++) {
    stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 4);
    player.hp = 350;
  }
  assert.equal(goblin.isGrounded, false, 'Green Goblin must fly on glider when player swings high');
  assert.ok(goblin.pos.y > 6);
});

test('T3 Red Skull stays strictly grounded even when Spider-Man flies high, and parries melee during Tactical Counterattack', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 28, z: 40 }, 0, 2800, 350);
  player.grounded = false;
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossEncounter(combat, 'red-skull', 6, 1, player.pos, player.yaw);
  const skull = combat.villains[0];
  for (let i = 0; i < 120; i++) {
    stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 6);
    assert.equal(skull.isGrounded, true, 'Red Skull must stay strictly ground-only');
    player.hp = 350;
  }

  // Test Red Skull Tactical Counterattack parry
  player.pos = { x: skull.pos.x, y: 0, z: skull.pos.z - 3.0 };
  player.grounded = true;
  player.damageInvulnTimer = 0;
  skull.aiState = 'counter-stance';
  skull.counterStanceTimer = 1.2;
  const hpBefore = player.hp;
  const counterRes = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);
  assert.equal(counterRes.wasCountered, true, 'Red Skull counter stance must parry close melee');
  assert.ok(player.hp < hpBefore, 'Red Skull counter must damage Spider-Man');
});

test('T4 Ultron self-repair can be interrupted by Web-Trap and executes 1-time Consciousness Transfer into live drone', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  const stats = getAbilityStats({ maxHealth: 10, meleePower: 10, webMastery: 12, strengthAgility: 10 });

  spawnBossEncounter(combat, 'ultron', 8, 1, player.pos, player.yaw);
  const ultron = combat.villains[0];
  ultron.pos = { x: 40, y: 0, z: 54 };
  ultron.aiState = 'self-repair';
  ultron.aiTimer = 2.0;

  const fired = firePlayerWebBlast(combat, player, 0, 0, stats.webCooldownSec);
  assert.equal(fired, true);
  let interrupted = false;
  for (let i = 0; i < 40; i++) {
    stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 8);
    if (ultron.repairInterrupted) {
      interrupted = true;
      break;
    }
  }
  assert.equal(interrupted, true, 'Right-click Web-Trap must interrupt Ultron Self-Repair');

  // Test 1-time Consciousness Transfer when Ultron drops <= 22% HP while a Sentry Drone is alive
  ultron.webbedTimer = 0;
  ultron.hp = Math.round(ultron.maxHp * 0.15);
  combat.villains = [ultron];
  combat.villains.push({
    ...ultron,
    id: 'drone-transfer-test',
    kind: 'drone',
    isMinion: true,
    name: 'ULTRON SENTRY DRONE',
    pos: { x: 65, y: 8, z: 75 },
    hp: 60,
    maxHp: 60,
    alive: true,
  });
  const ev = stepCombatSimulation(combat, player, 0.02, 5.0, stats, false, undefined, 8);
  assert.equal(ultron.bodyTransferUsed, true, 'Ultron must transfer consciousness into live drone at low HP');
  assert.equal(ultron.pos.x, 65, 'Ultron must relocate to the drone position');
  assert.ok(ultron.hp > Math.round(ultron.maxHp * 0.25), 'Consciousness transfer restores Ultron chassis HP');
  assert.ok(ev.bannerText?.includes('TRANSFER'));
  assert.ok(combat.bossStatusAlert?.includes('CONSCIOUSNESS'));
});

test('T5 Hela enters Enraged <40% HP passive regeneration and summons Undead Asgardian fighters', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossEncounter(combat, 'hela', 10, 1, player.pos, player.yaw);
  const hela = combat.villains[0];
  hela.hp = Math.round(hela.maxHp * 0.30);
  const startLowHp = hela.hp;
  hela.cooldowns.special = 0;
  hela.aiTimer = 0.05;

  let sawUndead = false;
  for (let i = 0; i < 180; i++) {
    stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 10);
    if (combat.villains.some((v) => v.alive && v.kind === 'undead')) sawUndead = true;
    player.hp = 350;
  }
  assert.equal(hela.enraged, true, 'Hela must become Enraged below 40% HP');
  assert.ok(hela.hp > startLowHp, 'Enraged Hela must regenerate HP passively');
  assert.equal(sawUndead, true, 'Hela must summon Undead Asgardian fighters');
});

test('T6 World Breaker Hulk builds Rage on taking damage, stays ground/super-jump only, and resists web-stun (0.50x)', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  player.grounded = true;
  const stats = getAbilityStats({ maxHealth: 10, meleePower: 10, webMastery: 20, strengthAgility: 10 });

  spawnBossEncounter(combat, 'world-breaker-hulk', 12, 1, player.pos, player.yaw);
  const hulk = combat.villains[0];
  hulk.pos = { x: 40, y: 0, z: 44 };
  assert.equal(hulk.canFly, false);
  assert.equal(hulk.canSuperJump, true);

  const rageBefore = hulk.rage;
  performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);
  assert.ok(hulk.rage > rageBefore, 'Hulk Rage Meter must increase when taking melee damage');

  // Fire LV 20 Web-Blast (4.5s base stun * 0.50 Hulk resist = 2.25s)
  hulk.pos = { x: 40, y: 0, z: 54 };
  const fired = firePlayerWebBlast(combat, player, 0, 0, stats.webCooldownSec);
  assert.equal(fired, true);
  let trapped = false;
  for (let i = 0; i < 40; i++) {
    const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 12);
    if (ev.webTrapHitCount > 0) {
      trapped = true;
      break;
    }
  }
  assert.equal(trapped, true);
  assert.ok(
    hulk.webbedTimer > 1.9 && hulk.webbedTimer <= 2.35,
    `Expected Hulk 0.50x resisted stun ~2.25s, got ${hulk.webbedTimer}`,
  );
});

test('T7 Thanos stays strictly grounded and snaps out of Web-Trap early with Titan Web-Break', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  const stats = getAbilityStats({ maxHealth: 10, meleePower: 10, webMastery: 20, strengthAgility: 10 });

  spawnBossEncounter(combat, 'thanos', 14, 1, player.pos, player.yaw);
  const thanos = combat.villains[0];
  assert.equal(thanos.canFly, false);
  assert.equal(thanos.canTeleport, false);
  thanos.pos = { x: 40, y: 0, z: 54 };

  firePlayerWebBlast(combat, player, 0, 0, stats.webCooldownSec);
  let brokeFree = false;
  for (let i = 0; i < 95; i++) {
    const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 14);
    if (ev.bannerText?.includes('SNAPPED')) {
      brokeFree = true;
      break;
    }
  }
  assert.equal(brokeFree, true, 'Thanos must break out of Web-Trap early with Titan Web-Break');
  assert.equal(thanos.webbedTimer, 0);
});

test('T8 Scarlet Witch executes real Telekinetic Lift & Throw on Spider-Man and raises Crimson Force Field', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossEncounter(combat, 'scarlet-witch', 16, 1, player.pos, player.yaw);
  const wanda = combat.villains[0];
  wanda.pos = { x: 40, y: 0, z: 58 };
  wanda.cooldowns.secondary = 0;
  wanda.aiState = 'telekinetic-lift';
  wanda.aiTimer = 1.45;
  wanda.attackFired = false;

  let liftedHigh = false;
  let threwPlayer = false;
  for (let i = 0; i < 120; i++) {
    const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 16);
    if (combat.telekinesisActive && player.pos.y > 4.0) {
      liftedHigh = true;
    }
    if (ev.playerKnockbackVel && ev.playerDamageCause?.includes('Telekinetic')) {
      threwPlayer = true;
      break;
    }
    player.hp = 350;
  }
  assert.equal(liftedHigh, true, 'Scarlet Witch must visibly lift Spider-Man mid-air with Telekinesis');
  assert.equal(threwPlayer, true, 'Scarlet Witch must hurl Spider-Man at the end of Telekinetic Lift');
});

test('T9 Doctor Doom Wave 1 solo & Wave 2 summons 3 Latverian Witches + Doombots and deals heavy damage (>= 30)', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  player.grounded = true;
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossWave(combat, 1, player.pos, player.yaw);
  assert.equal(combat.villains.length, 1);
  assert.equal(combat.villains[0].bossId, 'dr-doom');

  spawnBossWave(combat, 2, player.pos, player.yaw);
  assert.equal(combat.villains.length, 4);
  const witches = combat.villains.filter((v) => v.kind === 'witch');
  assert.equal(witches.length, 3);
  assert.deepEqual(
    witches.map((w) => w.variant).sort(),
    ['crimson', 'emerald', 'violet'],
  );

  // Verify heavy variable damage (>= 30 DMG)
  const doom = combat.villains.find((v) => v.kind === 'doom')!;
  doom.pos = { x: 40, y: 0, z: 45 };
  let maxSingleHit = 0;
  for (let i = 0; i < 360; i++) {
    const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 17);
    if (ev.playerDamageTaken > maxSingleHit) maxSingleHit = ev.playerDamageTaken;
    if (player.damageInvulnTimer > 0) player.damageInvulnTimer = Math.max(0, player.damageInvulnTimer - 0.02);
    player.hp = 350;
  }
  assert.ok(maxSingleHit >= 30, `Expected Dr. Doom heavy hit >= 30, got ${maxSingleHit}`);
});

test('T10 God Emperor Doom activates reversible Battleworld platforms & colliders and cleans up cleanly on defeat', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  const stats = getAbilityStats({ maxHealth: 20, meleePower: 20, webMastery: 20, strengthAgility: 20 });

  spawnBossEncounter(combat, 'god-emperor-doom', 20, 1, player.pos, player.yaw);
  assert.equal(combat.battleworldActive, true, 'God Emperor Doom must activate Battleworld reality shift');
  assert.equal(combat.battleworldPlatforms.length, 5, 'Battleworld must spawn 5 floating cosmic platforms');
  assert.equal(combat.battleworldColliders.length, 5, 'Battleworld platforms must generate solid walkable/swingable colliders');

  // Defeat God Emperor Doom -> Battleworld must cleanly revert!
  const ged = combat.villains[0];
  ged.forceFieldHp = 0;
  ged.forceFieldTimer = 0;
  ged.hp = 0;
  ged.alive = false;

  const ev = stepCombatSimulation(combat, player, 0.02, 1.0, stats, false, undefined, 20);
  assert.equal(ev.bossDefeatedId, 'god-emperor-doom');
  assert.equal(ev.battleworldChanged, true, 'Defeat must signal Battleworld teardown');
  assert.equal(combat.battleworldActive, false, 'Battleworld must revert on boss defeat');
  assert.equal(combat.battleworldPlatforms.length, 0);
  assert.equal(combat.battleworldColliders.length, 0);
});

test('Dynamic Player-Level Scaling (LV 1 -> LV 115) scales damage & HP smoothly with fair soft-cap and 60% Stage 11 HP', () => {
  const mysLv1 = computeScaledBossStats('mysterio', 1, 1, false);
  const mysLv115 = computeScaledBossStats('mysterio', 115, 1, false);
  const gedLv1 = computeScaledBossStats('god-emperor-doom', 1, 1, false);
  const gedLv30 = computeScaledBossStats('god-emperor-doom', 30, 1, false);
  const gedLv115 = computeScaledBossStats('god-emperor-doom', 115, 1, false);
  const gedLv115Final = computeScaledBossStats('god-emperor-doom', 115, 1, true);

  assert.equal(mysLv1.primaryDmg, 15);
  assert.ok(
    mysLv115.primaryDmg >= 50 && mysLv115.primaryDmg <= 54,
    `Expected Mysterio LV 115 primary ~52 DMG, got ${mysLv115.primaryDmg}`,
  );
  assert.equal(gedLv1.primaryDmg, 52);
  assert.ok(
    gedLv115.ultimateDmg >= 130 && gedLv115.ultimateDmg <= 148,
    `Expected God Emperor Doom LV 115 ult soft-capped ~135..148 DMG, got ${gedLv115.ultimateDmg}`,
  );
  // HP continues scaling smoothly beyond LV 30 (no old LV 30 clamp)
  assert.ok(gedLv115.maxHp > gedLv30.maxHp, 'LV 115 boss HP must exceed LV 30 boss HP');
  assert.ok(mysLv115.maxHp > mysLv1.maxHp, 'LV 115 Mysterio HP must exceed LV 1 HP');
  // Stage 11 All-10 Wave applies 60% solo HP
  const ratio = gedLv115Final.maxHp / gedLv115.maxHp;
  assert.ok(
    ratio >= 0.58 && ratio <= 0.62,
    `Expected Stage 11 HP ratio ~0.60, got ${ratio.toFixed(3)}`,
  );
});

test('Universal 11-Stage Gauntlet progresses Mysterio -> ... -> God Emperor Doom -> All-10 Finale -> Stage 1 identically at LV 1 and LV 115', () => {
  for (const playerLevel of [1, 115]) {
    const combat = createCombatSimState(14);
    const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
    const stats = getAbilityStats(DEFAULT_ABILITIES);

    assert.equal(combat.gauntletStage, 1);
    assert.equal(combat.gauntletCycle, 1);

    // Clear Stages 1..10 sequentially
    for (let stage = 1; stage <= 10; stage++) {
      const spawnRes = spawnNextGauntletStage(combat, playerLevel, player.pos, player.yaw);
      assert.ok(spawnRes.bannerText.length > 0);
      assert.equal(spawnRes.stage, stage);
      assert.equal(combat.isFinalAllTenWave, false);
      const expectedBoss = BOSS_ROSTER[stage - 1];
      assert.equal(
        combat.activeBossId,
        expectedBoss.id,
        `LV ${playerLevel} Stage ${stage} must spawn ${expectedBoss.id}`,
      );

      // Defeat every enemy in this stage
      for (const v of combat.villains) {
        v.forceFieldHp = 0;
        v.hp = 0;
        v.alive = false;
      }
      const ev = stepCombatSimulation(combat, player, 0.02, stage * 2, stats, false, undefined, playerLevel);
      assert.equal(ev.bossDefeatedId, expectedBoss.id);
      assert.equal(combat.gauntletStage, stage + 1);
      assert.ok(
        combat.nextSpawnTimer >= 12 && combat.nextSpawnTimer <= 18,
        `Natural pause after Stage ${stage} must be 12..18s, got ${combat.nextSpawnTimer}`,
      );
    }

    // Stage 11: Final All-10 Wave spawns automatically via spawnNextGauntletStage
    const finalRes = spawnNextGauntletStage(combat, playerLevel, player.pos, player.yaw);
    assert.equal(finalRes.isFinalWave, true);
    assert.equal(combat.isFinalAllTenWave, true);
    assert.ok(finalRes.bannerText.includes('FINAL GAUNTLET: ALL 10 VILLAINS IN DHAKA!'));
    const mainBosses = combat.villains.filter((v) => !v.isMinion && !v.isDecoy);
    assert.equal(mainBosses.length, 10, 'Stage 11 must spawn all 10 villains simultaneously');
    assert.equal(new Set(mainBosses.map((v) => v.bossId)).size, 10);

    // Clear all 10 villains -> DHAKA SAVED — GAUNTLET COMPLETE! and loop back to Stage 1
    for (const v of combat.villains) {
      v.forceFieldHp = 0;
      v.hp = 0;
      v.alive = false;
    }
    const clearEv = stepCombatSimulation(combat, player, 0.02, 50, stats, false, undefined, playerLevel);
    assert.equal(clearEv.gauntletCompleted, true);
    assert.ok(clearEv.bannerText?.includes('DHAKA SAVED — GAUNTLET COMPLETE!'));
    assert.equal(clearEv.defeatedBossIdsThisStep.length, 10);
    assert.equal(combat.isFinalAllTenWave, false);
    assert.equal(combat.gauntletStage, 1, 'Gauntlet must reset to Stage 1 (Mysterio) after Stage 11 clear');
    assert.equal(combat.gauntletCycle, 2, 'Gauntlet cycle must increment to 2');
    assert.equal(combat.battleworldActive, false);
  }
});

test('Stage 11 Final All-10 Wave distributes bosses across 55-95m 360° ring, caps summons <= 3, and cleans Battleworld when God Emperor Doom falls', () => {
  const combat = createCombatSimState(14);
  const player = createInitialPlayerState({ x: 50, y: 0, z: 50 }, 0, 2800, 350);
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnFinalGauntletWave(combat, 50, 1, player.pos, player.yaw);
  assert.equal(combat.villains.length, 10);
  assert.equal(combat.battleworldActive, true);

  // Verify 55-95m perimeter ring around Spider-Man
  for (const v of combat.villains) {
    const dist = Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z);
    assert.ok(
      dist >= 54 && dist <= 96,
      `${v.name} spawn radius ${dist.toFixed(1)}m outside 55-95m ring`,
    );
  }

  // Focused boss helper returns a live boss
  const focused = getFocusedBossEntity(combat, player.pos);
  assert.ok(focused !== null && focused.alive);

  // Step 180 ticks to stress summon & projectile caps
  for (let i = 0; i < 180; i++) {
    stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 50);
    const activeSummons = combat.villains.filter((v) => v.alive && (v.isMinion || v.isDecoy)).length;
    assert.ok(
      activeSummons <= MAX_ACTIVE_SUMMONS_FINAL_WAVE,
      `Stage 11 summons exceeded cap (${MAX_ACTIVE_SUMMONS_FINAL_WAVE}): got ${activeSummons}`,
    );
    assert.ok(combat.projectiles.length <= MAX_ACTIVE_PROJECTILES);
    player.hp = 350;
  }

  // Defeating ONLY God Emperor Doom immediately reverts Battleworld while other 9 bosses fight on
  const ged = combat.villains.find((v) => v.bossId === 'god-emperor-doom' && !v.isMinion)!;
  ged.forceFieldHp = 0;
  ged.hp = 0;
  ged.alive = false;
  const ev = stepCombatSimulation(combat, player, 0.02, 10, stats, false, undefined, 50);
  assert.equal(ev.battleworldChanged, true);
  assert.equal(combat.battleworldActive, false);
  assert.equal(combat.isFinalAllTenWave, true, 'Final wave continues while 9 other bosses remain');
});

test('Strict Teleportation Whitelist: non-teleporter bosses NEVER teleport even when Spider-Man is 140m away', () => {
  const nonTeleporters = BOSS_ROSTER.filter((b) => !canBossTeleport(b.id));
  assert.equal(nonTeleporters.length, 7);

  const stats = getAbilityStats(DEFAULT_ABILITIES);
  for (const boss of nonTeleporters) {
    const combat = createCombatSimState(14);
    const player = createInitialPlayerState({ x: 0, y: 0, z: 0 }, 0, 2800, 350);
    spawnBossEncounter(combat, boss.id, 35, 1, player.pos, player.yaw);
    const entity = combat.villains[0];
    assert.equal(entity.canTeleport, false, `${boss.name} must have canTeleport=false`);

    // Move Spider-Man 140m away (well beyond old 95m leash-teleport threshold)
    player.pos = { x: entity.pos.x + 140, y: 12, z: entity.pos.z };
    let prevX = entity.pos.x;
    let prevZ = entity.pos.z;

    for (let i = 0; i < 80; i++) {
      const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 35);
      assert.equal(
        ev.blinkCount,
        0,
        `${boss.name} triggered blinkCount=${ev.blinkCount} despite teleport ban`,
      );
      const stepDist = Math.hypot(entity.pos.x - prevX, entity.pos.z - prevZ);
      assert.ok(
        stepDist < 12,
        `${boss.name} jumped ${stepDist.toFixed(1)}m in 0.02s — illegal teleport detected!`,
      );
      prevX = entity.pos.x;
      prevZ = entity.pos.z;
      player.hp = 350;
    }
  }
});

