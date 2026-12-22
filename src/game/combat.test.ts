import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCombatSimState,
  firePlayerWebBlast,
  performPlayerMeleeAttack,
  spawnBossWave,
  stepCombatSimulation,
} from './combatSystem.ts';
import { createInitialPlayerState } from './physics.ts';
import { DEFAULT_ABILITIES, getAbilityStats } from './progression.ts';

test('Wave 1 spawns Dr. Doom solo; Wave 2 spawns Dr. Doom + 3 Latverian Witches (Crimson, Violet, Emerald)', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 0, y: 15, z: 0 }, 0);

  spawnBossWave(combat, 1, player.pos, player.yaw);
  assert.equal(combat.active, true);
  assert.equal(combat.wave, 1);
  assert.equal(combat.villains.length, 1);
  assert.equal(combat.villains[0].kind, 'doom');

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

test('Left-Click melee combo deals 3-step varied damage & finisher stagger; Right-Click Web-Blast traps and stuns boss', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 0, y: 15, z: 0 }, 0);
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossWave(combat, 1, player.pos, player.yaw);
  const doom = combat.villains[0];
  // Move player within melee striking range of Dr. Doom
  doom.pos = { x: 0, y: 15.5, z: 4.0 };
  const startHp = doom.hp;

  // 3-hit melee combo
  const hit1 = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);
  const hit2 = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);
  const hit3 = performPlayerMeleeAttack(combat, player, 0, stats.meleeDamage, stats.meleeStaggerSec);

  assert.equal(hit1.hit, true);
  assert.equal(hit1.comboStep, 1);
  assert.equal(hit2.hit, true);
  assert.equal(hit2.comboStep, 2);
  assert.equal(hit3.hit, true);
  assert.equal(hit3.comboStep, 3);
  assert.ok(hit3.damageDealt > hit1.damageDealt, '3rd hit finisher should deal bonus damage');
  assert.equal(doom.aiState, 'staggered', 'Finisher hit should stagger Dr. Doom');
  assert.ok(doom.hp < startHp, 'Melee combo must reduce Dr. Doom HP');

  // Right-Click Web-Blast launches white projectile and traps Dr. Doom (WEBBED!)
  doom.pos = { x: 0, y: 15.5, z: 16.0 };
  doom.aiState = 'charge-fireball';
  const fired = firePlayerWebBlast(combat, player, 0, 0, stats.webCooldownSec);
  assert.equal(fired, true, 'Web-Blast should fire when off cooldown');

  let trapped = false;
  for (let i = 0; i < 40; i++) {
    const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, true);
    if (ev.webTrapHitCount > 0) {
      trapped = true;
      break;
    }
  }
  assert.equal(trapped, true, 'Web-Blast projectile should hit and trap Dr. Doom');
  assert.ok(doom.webbedTimer >= 2.2, `Expected Dr. Doom webbedTimer >= 2.2s, got ${doom.webbedTimer}`);
  assert.equal(doom.attackChargeNorm, 0, 'Web-Trap must interrupt charging magic attack');
});

test('Dr. Doom executes varied non-repetitive AI states and fires green magic that deals gradual HP damage', () => {
  const combat = createCombatSimState(16);
  const player = createInitialPlayerState({ x: 0, y: 15, z: 0 }, 0);
  const stats = getAbilityStats(DEFAULT_ABILITIES);

  spawnBossWave(combat, 1, player.pos, player.yaw);
  const doom = combat.villains[0];
  doom.pos = { x: 0, y: 17, z: 18 };

  const observedStates = new Set<string>();
  let totalCastCount = 0;
  let totalPlayerDamage = 0;

  for (let i = 0; i < 450; i++) {
    const ev = stepCombatSimulation(combat, player, 0.02, i * 0.02, stats, true);
    observedStates.add(doom.aiState);
    totalCastCount += ev.arcaneCastCount;
    totalPlayerDamage += ev.playerDamageTaken;
    if (player.damageInvulnTimer > 0) {
      player.damageInvulnTimer = Math.max(0, player.damageInvulnTimer - 0.02);
    }
  }

  assert.ok(
    observedStates.size >= 3,
    `Expected varied AI states (>= 3), observed: ${Array.from(observedStates).join(', ')}`,
  );
  assert.ok(totalCastCount >= 2, `Expected Dr. Doom to cast green magic attacks, got ${totalCastCount}`);
  assert.ok(
    totalPlayerDamage > 0 && player.hp > 0,
    `Expected gradual magic damage without instant 1-shot: dmg=${totalPlayerDamage}, hp=${player.hp}`,
  );
});
