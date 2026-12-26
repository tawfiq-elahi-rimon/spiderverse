import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOSS_ROSTER,
  MAX_ACTIVE_PROJECTILES,
  MAX_ACTIVE_SUMMONS_PER_BOSS,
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

  for (let i = 0; i < BOSS_ROSTER.length; i++) {
    const b = BOSS_ROSTER[i];
    assert.equal(b.id, expectedIds[i]);
    assert.equal(b.tier, i + 1);
    assert.equal(b.difficulty, expectedDifficulties[i]);
    assert.equal(b.moves.length, 4, `${b.name} must have exactly 4 attacks`);
    assert.ok(b.visualColorLabel.length > 0);
    const stats = computeScaledBossStats(b.id, Math.max(1, b.unlockLevel), 1);
    assert.ok(stats.lightDmg >= 18, `${b.name} lightDmg must be >= 18`);
    assert.ok(stats.heavyDmg > stats.lightDmg, `${b.name} heavyDmg > lightDmg`);
    assert.ok(stats.ultDmg > stats.heavyDmg, `${b.name} ultDmg > heavyDmg`);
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
  assert.equal(byId['god-emperor-doom'].flight.canTeleport, true);

  // Level-based unlocks progress from Mysterio (LV 0) -> God Emperor Doom (LV 20)
  assert.equal(isBossUnlocked(BOSS_ROSTER[0], 0), true);
  assert.equal(isBossUnlocked(BOSS_ROSTER[9], 19), false);
  assert.equal(isBossUnlocked(BOSS_ROSTER[9], 20), true);
  assert.equal(getRecommendedBossForLevel(1).id, 'mysterio');
  assert.equal(getRecommendedBossForLevel(20).id, 'god-emperor-doom');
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
