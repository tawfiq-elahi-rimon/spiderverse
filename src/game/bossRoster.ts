export {
  BOSS_ROSTER,
  GAUNTLET_FINAL_STAGE,
  GAUNTLET_SOLO_STAGES,
  MAX_ACTIVE_PROJECTILES,
  MAX_ACTIVE_SUMMONS_FINAL_WAVE,
  MAX_ACTIVE_SUMMONS_PER_BOSS,
  TELEPORT_ALLOWED_BOSS_IDS,
  canBossTeleport,
  computeScaledBossStats,
  getBossById,
  getBossForGauntletStage,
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
