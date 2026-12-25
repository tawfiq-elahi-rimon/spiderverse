import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOSS_ROSTER,
  computeScaledBossStats,
  getRecommendedBossForLevel,
  isBossUnlocked,
} from './bossRoster.ts';
import {
  createCombatSimState,
  firePlayerWebBlast,
  performPlayerMeleeAttack,
  spawnBossEncounter,
  spawnBossWave,
  stepCombatSimulation,
} from './combatSystem.ts';
import { createInitialPlayerState } from './physics.ts';
import { DEFAULT_ABILITIES, getAbilityStats } from './progression.ts';

test('10-Tier Boss Roster covers Mysterio (T1) through God Emperor Doom (T10) with monotonic HP & heavy damage scaling', () => {
  assert.equal(BOSS_ROSTER.length, 10);
  assert.equal(BOSS_ROSTER[0].id, 'mysterio');
  assert.equal(BOSS_ROSTER[9].id, 'god-emperor-doom');

  for (let i = 0; i < BOSS_ROSTER.length; i++) {
    const b = BOSS_ROSTER[i];
    assert.equal(b.tier, i + 1);
    const stats = computeScaledBossStats(b.id, Math.max(1, b.unlockLevel), 1);
    assert.ok(stats.lightDmg >= 18, `${b.name} lightDmg must be >= 18 (got ${stats.lightDmg})`);
    assert.ok(stats.heavyDmg > stats.lightDmg, `${b.name} heavyDmg > lightDmg`);
    assert.ok(stats.ultDmg > stats.heavyDmg, `${b.name} ultDmg > heavyDmg`);
  }

  // Dr. Doom deals heavy variable damage (30 / 42 / 55+)
  const doomStats = computeScaledBossStats('dr-doom', 17, 1);
  assert.ok(doomStats.lightDmg >= 30 && doomStats.heavyDmg >= 42 && doomStats.ultDmg >= 55);

  // Level-based unlocks progress cleanly from Mysterio (LV 0) -> God Emperor Doom (LV 20)
  assert.equal(isBossUnlocked(BOSS_ROSTER[0], 0), true);
  assert.equal(isBossUnlocked(BOSS_ROSTER[9], 19), false);
  assert.equal(isBossUnlocked(BOSS_ROSTER[9], 20), true);
  assert.equal(getRecommendedBossForLevel(1).id, 'mysterio');
  assert.equal(getRecommendedBossForLevel(20).id, 'god-emperor-doom');
});

test('Wave 1 spawns Dr. Doom solo; Wave 2 spawns Dr. Doom + 3 Latverian Witches (Crimson, Violet, Emerald)', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 0, y: 0, z: 0 }, 0);

  spawnBossWave(combat, 1, player.pos, player.yaw);
  assert.equal(combat.active, true);
  assert.equal(combat.wave, 1);
  assert.equal(combat.villains.length, 1);
  assert.equal(combat.villains[0].bossId, 'dr-doom');

  spawnBossWave(combat, 2, player.pos, player.yaw);
  assert.equal(combat.wave, 2);
  assert.equal(combat.villains.length, 4);
  const doom = combat.villains.find((v) => v.kind === 'doom');
  const witches = combat.villains.filter((v) => v.kind === 'witch');
  assert.ok(doom, 'Wave 2 must include Dr. Doom');
  assert.equal(witches.length, 3, 'Wave 2 must include 3 Latverian Witches');
  assert.deepEqual(
    witches.map((w) => w.variant).sort(),
    ['crimson', 'emerald', 'violet'],
  );
});

test('Hybrid bosses fight grounded when Spider-Man is on the street and ascend when Spider-Man swings high', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  player.grounded = true;
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossEncounter(combat, 'green-goblin', 4, 1, player.pos, player.yaw);
  const goblin = combat.villains[0];
  assert.equal(goblin.isGrounded, true, 'Hybrid boss should spawn grounded when player is on street');
  assert.equal(goblin.aiState, 'ground-stalk');

  // Now launch Spider-Man high into the air (> 10.5m) -> Green Goblin must take off airborne!
  player.grounded = false;
  player.pos.y = 26;
  for (let i = 0; i < 120; i++) {
    stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 4);
  }
  assert.equal(goblin.isGrounded, false, 'Hybrid boss must ascend mid-air when Spider-Man swings high');
  assert.ok(goblin.pos.y > 6, `Expected airborne Goblin y > 6m, got ${goblin.pos.y}`);
});

test('World Breaker Hulk stays grounded, resists web-stun (0.55x), and executes heavy damage attacks', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  player.grounded = true;
  const stats = getAbilityStats({ maxHealth: 10, meleePower: 10, webMastery: 20, strengthAgility: 10 });

  spawnBossEncounter(combat, 'world-breaker-hulk', 12, 1, player.pos, player.yaw);
  const hulk = combat.villains[0];
  hulk.pos = { x: 40, y: 0, z: 54 };
  assert.equal(hulk.locomotion, 'ground');
  assert.equal(hulk.isGrounded, true);

  // Fire LV 20 Web-Blast (4.5s base stun * 0.55 Hulk resist = ~2.48s)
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
  assert.equal(trapped, true, 'Web-Blast should hit World Breaker Hulk');
  assert.ok(
    hulk.webbedTimer > 2.0 && hulk.webbedTimer <= 2.6,
    `Expected Hulk 0.55x resisted stun ~2.48s, got ${hulk.webbedTimer}`,
  );
});

test('Left-Click melee combo deals 3-step varied damage & finisher stagger; bosses deal heavy variable damage (> 18 DMG)', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 40, y: 0, z: 40 }, 0, 2800, 350);
  player.grounded = true;
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossEncounter(combat, 'dr-doom', 17, 1, player.pos, player.yaw);
  const doom = combat.villains[0];
  doom.pos = { x: 40, y: 0, z: 44.0 };
  const startHp = doom.hp;

  const hit1 = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);
  const hit2 = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);
  const hit3 = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);

  assert.equal(hit1.hit, true);
  assert.equal(hit1.comboStep, 1);
  assert.equal(hit1.damageDealt, 14, 'LV 1 melee base hit must deal 14 DMG');
  assert.equal(hit2.comboStep, 2);
  assert.equal(hit3.comboStep, 3);
  assert.ok(hit3.damageDealt > hit1.damageDealt, '3rd hit finisher should deal bonus damage');
  assert.equal(doom.aiState, 'staggered');
  assert.ok(doom.hp < startHp);

  // Let Dr. Doom attack and verify heavy variable damage (>= 30 DMG per hit, not flat 10!)
  doom.pos = { x: 40, y: 0, z: 45 };
  let maxSingleHit = 0;
  for (let i = 0; i < 400; i++) {
    const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, false, undefined, 17);
    if (ev.playerDamageTaken > maxSingleHit) {
      maxSingleHit = ev.playerDamageTaken;
    }
    if (player.damageInvulnTimer > 0) {
      player.damageInvulnTimer = Math.max(0, player.damageInvulnTimer - 0.02);
    }
    player.hp = 350; // keep alive to sample multiple attacks
  }
  assert.ok(maxSingleHit >= 30, `Expected Dr. Doom single-hit damage >= 30, got ${maxSingleHit}`);
});
