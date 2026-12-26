export {
  BOSS_ROSTER,
  MAX_ACTIVE_PROJECTILES,
  MAX_ACTIVE_SUMMONS_PER_BOSS,
  computeScaledBossStats,
  getBossById,
  getRecommendedBossForLevel,
  getUnlockedBosses,
  isBossUnlocked,
  isValidBossId,
} from './villains/villainRegistry';

export type {
  AttackSlot,
  BossDefinition,
  BossFlightProfile,
  BossMoveSpec as BossMoveSummary,
  ScaledBossStats,
} from './villains/types';
