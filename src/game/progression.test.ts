import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_METRO_STATIONS, getUnlockedStations } from './courses.ts';
import {
  ABILITY_UPGRADE_COSTS,
  MAX_ABILITY_LEVEL,
  UNLOCK_MILESTONES,
  addXpAndCoins,
  canPurchaseSkin,
  canUpgradeAbility,
  computeLevelFromXp,
  createProgressFromXp,
  equipSkin,
  getAbilityStats,
  getAbilityUpgradeCost,
  getAvailableSkillPoints,
  getBoundaryLockNotice,
  getNextMilestone,
  getUnlockedRadiusM,
  getXpForNextLevel,
  purchaseSkin,
  upgradeAbility,
} from './progression.ts';
import { HERO_SKINS } from './skins.ts';

test('Level 0 -> 5 -> 10 -> 15 -> 20 XP curve aligns exactly with milestone thresholds', () => {
  assert.equal(computeLevelFromXp(0), 0);
  assert.equal(computeLevelFromXp(499), 4);
  assert.equal(computeLevelFromXp(500), 5);
  assert.equal(computeLevelFromXp(1400), 10);
  assert.equal(computeLevelFromXp(2700), 15);
  assert.equal(computeLevelFromXp(4500), 20);
  assert.ok(getXpForNextLevel(0) > 0);
  assert.ok(getXpForNextLevel(5) > 500);
});

test('Circular Dhaka unlock radius expands monotonically across milestones from 2.80 km to 10.20 km', () => {
  const radii = UNLOCK_MILESTONES.map((m) => getUnlockedRadiusM(m.level));
  assert.deepEqual(radii, [2800, 4100, 5600, 7600, 10200]);

  const p0 = createProgressFromXp(0);
  assert.equal(p0.level, 0);
  assert.equal(p0.unlockedRadiusKm, 2.8);

  const p5 = createProgressFromXp(500);
  assert.equal(p5.level, 5);
  assert.equal(p5.unlockedRadiusKm, 4.1);
});

test('MRT-6 stations unlock symmetrically North & South as Level increases', () => {
  const s0 = getUnlockedStations(0).map((s) => s.id);
  assert.deepEqual(s0, ['mirpur-10', 'kazipara', 'shewrapara', 'agargaon', 'bijoy-sarani']);

  const s5 = getUnlockedStations(5).map((s) => s.id);
  assert.ok(s5.includes('mirpur-11') && s5.includes('farmgate'));
  assert.ok(!s5.includes('pallabi'));

  const s10 = getUnlockedStations(10).map((s) => s.id);
  assert.ok(s10.includes('pallabi') && s10.includes('karwan-bazar'));

  const s15 = getUnlockedStations(15).map((s) => s.id);
  assert.ok(s15.includes('uttara-south') && s15.includes('shahbagh'));

  const s20 = getUnlockedStations(20);
  assert.equal(s20.length, ALL_METRO_STATIONS.length);
});

test('Dynamic boundary lock notice instructs the player on the next milestone', () => {
  assert.equal(getBoundaryLockNotice(0), 'Reach Level 5 to unlock Mirpur 11 & Farmgate!');
  assert.equal(getBoundaryLockNotice(5), 'Reach Level 10 to unlock Pallabi & Karwan Bazar!');
  assert.equal(getBoundaryLockNotice(10), 'Reach Level 15 to unlock Uttara South & Shahbagh!');
  assert.equal(getNextMilestone(20), null);
  assert.match(getBoundaryLockNotice(20), /10\.2 KM/i);
});

test('5-skin Coin Shop enforces exact 0 / 500 / 1000 / 1500 / 2000 coin progression and safe purchasing', () => {
  assert.deepEqual(
    HERO_SKINS.map((s) => [s.id, s.cost]),
    [
      ['skyline-runner', 0],
      ['shadow-vector', 500],
      ['aero-striker', 1000],
      ['eclipse-pulse', 1500],
      ['solar-apex', 2000],
    ],
  );

  let progress = createProgressFromXp(0);
  assert.equal(progress.coins, 0);
  assert.equal(progress.equippedSkinId, 'skyline-runner');
  assert.deepEqual(progress.ownedSkins, ['skyline-runner']);

  // Cannot buy Shadow Vector with 450 coins
  progress = addXpAndCoins(progress, 200, 450);
  assert.equal(canPurchaseSkin(progress, 'shadow-vector'), false);
  const failedBuy = purchaseSkin(progress, 'shadow-vector');
  assert.equal(failedBuy.purchased, false);
  assert.equal(failedBuy.progress.coins, 450);

  // Reach 550 coins -> buy Shadow Vector (500) -> auto-equips with 50 coins left
  progress = addXpAndCoins(progress, 50, 100);
  assert.equal(canPurchaseSkin(progress, 'shadow-vector'), true);
  const bought = purchaseSkin(progress, 'shadow-vector');
  assert.equal(bought.purchased, true);
  assert.equal(bought.progress.coins, 50);
  assert.equal(bought.progress.equippedSkinId, 'shadow-vector');
  assert.ok(bought.progress.ownedSkins.includes('shadow-vector'));

  // Equipping an unowned skin is safely ignored
  const unownedAttempt = equipSkin(bought.progress, 'solar-apex');
  assert.equal(unownedAttempt.equippedSkinId, 'shadow-vector');

  // Re-equipping owned default skin succeeds
  const backToDefault = equipSkin(bought.progress, 'skyline-runner');
  assert.equal(backToDefault.equippedSkinId, 'skyline-runner');
});

test('v6.0 Spider-Man Ability Upgrade system scales smoothly from LV 1 to LV 20 with exact target curves', () => {
  assert.equal(MAX_ABILITY_LEVEL, 20);
  assert.equal(ABILITY_UPGRADE_COSTS.length, 20);

  // Exact LV 1 baseline stats
  const lv1 = getAbilityStats({ maxHealth: 1, meleePower: 1, webMastery: 1, strengthAgility: 1 });
  assert.equal(lv1.maxHp, 100);
  assert.equal(lv1.hpRegenPerSec, 1.5);
  assert.equal(lv1.meleeDamage, 14);
  assert.equal(lv1.meleeStaggerMult, 1.05);
  assert.equal(lv1.webStunSec, 1.5);
  assert.equal(lv1.webCooldownSec, 4.2);
  assert.equal(lv1.swingSpeedMult, 1.02);
  assert.equal(lv1.pushSpeedMs, 8.0);

  // Exact LV 20 max stats
  const lv20 = getAbilityStats({ maxHealth: 20, meleePower: 20, webMastery: 20, strengthAgility: 20 });
  assert.equal(lv20.maxHp, 350);
  assert.equal(lv20.hpRegenPerSec, 10.0);
  assert.equal(lv20.meleeDamage, 74);
  assert.equal(lv20.meleeStaggerMult, 1.68);
  assert.equal(lv20.webStunSec, 4.5);
  assert.equal(lv20.webCooldownSec, 1.3);
  assert.equal(lv20.swingSpeedMult, 1.32);
  assert.equal(lv20.pushSpeedMs, 17.0);

  // Existing v5.0 LV 5 skills migrate cleanly to LV 5 / 20 (NOT capped and NOT OP!)
  const migrated = createProgressFromXp(500, {
    abilities: { maxHealth: 5, meleePower: 5, webMastery: 5, strengthAgility: 5 },
  });
  assert.equal(migrated.abilities.meleePower, 5);
  const lv5Stats = getAbilityStats(migrated.abilities);
  assert.ok(lv5Stats.meleeDamage > 20 && lv5Stats.meleeDamage < 35, `LV 5 meleeDamage should be gradual (~27), got ${lv5Stats.meleeDamage}`);

  // Upgrade Max Health from LV 1 -> LV 20 using Skill Points & verify hard cap at LV 20
  let progress = createProgressFromXp(4500); // Level 20 -> 20 Skill Points
  assert.equal(getAvailableSkillPoints(progress), 20);
  for (let i = 0; i < 19; i++) {
    const res = upgradeAbility(progress, 'maxHealth', true);
    assert.equal(res.upgraded, true);
    assert.equal(res.usedSkillPoint, true);
    progress = res.progress;
  }
  assert.equal(progress.abilities.maxHealth, MAX_ABILITY_LEVEL);
  assert.equal(getAvailableSkillPoints(progress), 1);
  assert.equal(getAbilityStats(progress.abilities).maxHp, 350);

  // Cannot upgrade beyond Max Level 20
  const overMax = upgradeAbility(progress, 'maxHealth', true);
  assert.equal(overMax.upgraded, false);

  // Upgrade Melee Power using Coins (cost from Lv 1->2 via getAbilityUpgradeCost(1))
  const lv1Cost = getAbilityUpgradeCost(1);
  progress = addXpAndCoins(progress, 0, lv1Cost + 100);
  assert.equal(canUpgradeAbility(progress, 'meleePower', false), true);
  const coinUpgrade = upgradeAbility(progress, 'meleePower', false);
  assert.equal(coinUpgrade.upgraded, true);
  assert.equal(coinUpgrade.usedSkillPoint, false);
  assert.equal(coinUpgrade.progress.abilities.meleePower, 2);
  assert.equal(coinUpgrade.progress.coins, 100);
  assert.ok(
    getAbilityStats(coinUpgrade.progress.abilities).meleeDamage > lv1.meleeDamage,
    'Upgraded meleePower must increase meleeDamage',
  );
});


