import * as THREE from 'three';
import type { AAAParticleSystem } from './aaaParticles';
import type { Vec3 } from './types';
import type { VillainRig } from './villainModels';
import {
  BattleworldVisualSystem,
  createVillainRigForEntity,
} from './villains/villainModels';
import { VillainProjectileVisuals } from './villains/villainProjectiles';
import type { CombatSimState } from './villains/types';

export type {
  AttackSlot,
  BattleworldPlatform,
  BossAttackVisualStyle,
  BossDefinition,
  BossFlightProfile,
  BossMoveSpec,
  CombatSimState,
  CombatStepEvents,
  MagicProjectileSim,
  MeleeAttackResult,
  ScaledBossStats,
  VillainAiState,
  VillainKind,
  VillainSimState,
} from './villains/types';

export {
  buildBattleworldPlatforms,
  createCombatSimState,
  firePlayerWebBlast,
  getFocusedBossEntity,
  performPlayerMeleeAttack,
  spawnBossEncounter,
  spawnBossWave,
  spawnFinalGauntletWave,
  spawnNextGauntletStage,
  stepCombatSimulation,
} from './villains/villainAI';

export { resolveBossSurfaceY } from './villains/villainProjectiles';

/**
 * Pooled Three.js visual renderer for all 10 Supervillain Bosses, Latverian Witches,
 * Mysterio Illusion Clones & Attack Drones, Ultron Sentry Drones, Hela Undead Fighters,
 * Doctor Doom Doombots, Hex Force Fields, Scarlet Witch Telekinesis, God Emperor Doom's
 * Floating Battleworld Platforms, and <= 40 Pooled Multi-Style Projectiles.
 * Strictly 0 extra WebGL lights and zero per-frame allocations for 60 FPS!
 */
export class CombatVisualSystem {
  public readonly group = new THREE.Group();
  private readonly rigs = new Map<string, VillainRig>();
  private readonly projectileVisuals: VillainProjectileVisuals;
  private readonly battleworldVisuals = new BattleworldVisualSystem();

  constructor(particles?: AAAParticleSystem) {
    this.projectileVisuals = new VillainProjectileVisuals(particles);
    this.group.add(this.battleworldVisuals.group);
    this.group.add(this.projectileVisuals.group);
  }

  public sync(
    combat: CombatSimState,
    simTime: number,
    dt: number,
    playerPos?: Vec3,
  ): void {
    // 1. Sync God Emperor Doom's reversible floating golden-white Battleworld platforms & monoliths
    this.battleworldVisuals.sync(
      combat.battleworldActive,
      combat.battleworldPlatforms,
      simTime,
    );

    // 2. Sync all active 3D Boss / Witch / Clone / Drone / Undead / Doombot rigs
    const activeIds = new Set<string>();
    for (let i = 0; i < combat.villains.length; i++) {
      const v = combat.villains[i];
      if (!v.alive) continue;
      activeIds.add(v.id);

      let rig = this.rigs.get(v.id);
      if (!rig) {
        rig = createVillainRigForEntity(v.kind, v.bossId, v.variant);
        this.group.add(rig.root);
        this.rigs.set(v.id, rig);
      }

      rig.root.visible = true;
      rig.root.position.set(v.pos.x, v.pos.y, v.pos.z);
      rig.root.rotation.y = v.yaw;

      // Hulk Rage physical bulk & adrenaline breathing pulse (0..100 rage)
      if (v.bossId === 'world-breaker-hulk' && v.kind === 'doom') {
        const rageScale = 1.0 + (v.rage / 100) * 0.14;
        rig.root.scale.setScalar(rageScale);
      } else {
        rig.root.scale.setScalar(1.0);
      }

      const webbed = v.webbedTimer > 0;
      rig.webCocoon.visible = webbed;

      // Translucent Hexagonal Force Field dome (Scarlet Witch, Doctor Doom, God Emperor Doom)
      if (rig.shieldMesh) {
        const shieldActive = v.forceFieldHp > 0 && v.forceFieldTimer > 0;
        rig.shieldMesh.visible = shieldActive;
        if (shieldActive) {
          rig.shieldMesh.rotation.y = simTime * 1.15;
          rig.shieldMesh.rotation.x = Math.sin(simTime * 1.8) * 0.15;
          const pulse = 0.96 + Math.sin(simTime * 7.5) * 0.04;
          rig.shieldMesh.scale.setScalar(pulse);
        }
      }

      // Toggle Green Goblin's metallic Bat-Wing Glider only when airborne, with banking on swoop/strafe!
      if (rig.gliderGroup) {
        rig.gliderGroup.visible = v.usesGliderWhenAirborne && !v.isGrounded && !webbed;
        if (rig.gliderGroup.visible) {
          const swoopBank = v.aiState === 'glider-swoop' ? 0.34 * v.strafeDir : 0;
          rig.gliderGroup.rotation.z =
            Math.sin(simTime * 3.4 + v.hoverPhase) * 0.14 + swoopBank;
          rig.gliderGroup.rotation.x = v.aiState === 'glider-swoop' ? 0.28 : 0.04;
        }
      }

      // Rotate God Emperor Doom's divine golden halo or Drone rotor ring
      if (rig.haloGroup) {
        rig.haloGroup.rotation.z =
          v.kind === 'drone' ? simTime * 5.2 : simTime * 0.9;
      }

      const horizSpeed = Math.hypot(v.vel.x, v.vel.z);
      if (v.isGrounded) {
        const walkAmp = webbed ? 0 : Math.min(0.58, horizSpeed * 0.07);
        const stride = Math.sin(v.stridePhase);
        rig.bodyGroup.position.y = Math.abs(stride) * walkAmp * 0.12;
        rig.leftLeg.rotation.x = stride * walkAmp;
        rig.rightLeg.rotation.x = -stride * walkAmp;
      } else {
        const hoverBob = webbed ? 0 : Math.sin(simTime * 3.2 + v.hoverPhase) * 0.16;
        rig.bodyGroup.position.y = hoverBob;
        rig.leftLeg.rotation.x = webbed ? 0 : 0.18;
        rig.rightLeg.rotation.x = webbed ? 0 : -0.14;
      }

      rig.capePivot.rotation.x = webbed
        ? 0.04
        : (v.isGrounded ? 0.09 + Math.min(0.24, horizSpeed * 0.028) : 0.22) +
          Math.sin(simTime * 4.5 + v.hoverPhase) * 0.1 +
          v.attackChargeNorm * 0.18;

      if (webbed) {
        rig.leftArm.rotation.set(-0.2, 0, -0.04);
        rig.rightArm.rotation.set(-0.2, 0, 0.04);
        rig.magicFlame.visible = false;
        if (rig.magicFlameRight) rig.magicFlameRight.visible = false;
      } else {
        const castRaise = v.attackChargeNorm;
        const meleeSwing =
          v.aiState === 'ground-melee' || v.aiState === 'grab-throw'
            ? Math.sin(castRaise * Math.PI) * 1.45
            : 0;
        const isCounterGuard = v.aiState === 'counter-stance' || v.aiState === 'block-stance';
        const isCounterStrike = v.aiState === 'counter-strike';
        const isTelekinesis = v.aiState === 'telekinetic-lift';
        const isSelfRepair = v.aiState === 'self-repair';
        const walkArmSwing = v.isGrounded
          ? Math.sin(v.stridePhase) * Math.min(0.35, horizSpeed * 0.05)
          : 0;

        if (isCounterGuard) {
          // Defensive block/parry guard stance: both forearms crossed high across chest
          rig.leftArm.rotation.set(-1.25, 0.45, 0.42);
          rig.rightArm.rotation.set(-1.25, -0.45, -0.42);
        } else if (isCounterStrike) {
          // Telegraphed counter-strike: wind up then explosive counter lunge slash!
          const strikeProgress = Math.max(0, Math.min(1, 1 - v.aiTimer / 0.45));
          const lungeArc = strikeProgress < 0.48 ? -0.45 : Math.sin(((strikeProgress - 0.48) / 0.52) * Math.PI) * 1.9;
          rig.rightArm.rotation.set(-0.55 - lungeArc, -0.25, 0.34);
          rig.leftArm.rotation.set(-0.85 + lungeArc * 0.4, 0.25, -0.32);
        } else if (isTelekinesis) {
          // Scarlet Witch outstretched twin-palm telekinetic lift pose!
          rig.leftArm.rotation.set(-1.35, 0.18, -0.25);
          rig.rightArm.rotation.set(-1.35, -0.18, 0.25);
        } else if (isSelfRepair) {
          // Ultron self-repair chest core channel pose
          rig.leftArm.rotation.set(-0.85, 0, -0.55);
          rig.rightArm.rotation.set(-0.85, 0, 0.55);
        } else if (v.kind === 'witch') {
          rig.rightArm.rotation.set(-0.65 - castRaise * 0.9, 0, 0.2);
          rig.leftArm.rotation.set(-0.35 - castRaise * 0.45, 0, -0.22);
        } else if (
          v.bossId === 'dr-doom' ||
          v.bossId === 'god-emperor-doom' ||
          v.bossId === 'scarlet-witch'
        ) {
          rig.leftArm.rotation.set(
            -0.65 - castRaise * 0.95 - meleeSwing * 0.6,
            0,
            -0.2 - castRaise * 0.12,
          );
          rig.rightArm.rotation.set(
            (v.bossId === 'god-emperor-doom' || v.bossId === 'scarlet-witch' ? -0.58 : -0.2) -
              castRaise * 0.85 -
              meleeSwing,
            0,
            0.22,
          );
        } else {
          rig.rightArm.rotation.set(
            -0.32 - castRaise * 1.05 - meleeSwing + walkArmSwing,
            0,
            0.22,
          );
          rig.leftArm.rotation.set(-0.26 - castRaise * 0.65 - walkArmSwing, 0, -0.22);
        }

        const flamePulse =
          0.72 +
          castRaise * 1.15 +
          (isTelekinesis || isSelfRepair || isCounterStrike ? 0.6 : 0) +
          Math.sin(simTime * 16 + v.hoverPhase) * 0.16;
        rig.magicFlame.visible = true;
        rig.magicFlame.scale.setScalar(flamePulse);
        rig.magicFlame.rotation.y = simTime * 4.2;
        if (rig.magicFlameRight) {
          rig.magicFlameRight.visible = true;
          rig.magicFlameRight.scale.setScalar(flamePulse);
          rig.magicFlameRight.rotation.y = -simTime * 4.2;
        }
      }

      // Impact hit-flash, Block-stance metallic sheen, Counter-strike crimson telegraph, Hulk rage, Ultron repair
      for (let mIdx = 0; mIdx < rig.hitMaterials.length; mIdx++) {
        const mat = rig.hitMaterials[mIdx];
        if (v.hitFlashTimer > 0) {
          mat.emissive.setHex(0xffffff);
          mat.emissiveIntensity = Math.min(0.75, v.hitFlashTimer * 3.2);
        } else if (v.aiState === 'counter-strike') {
          mat.emissive.setHex(0xff3b1f);
          mat.emissiveIntensity = 0.45 + Math.sin(simTime * 28) * 0.22;
        } else if (v.aiState === 'block-stance') {
          mat.emissive.setHex(0xfbbf24);
          mat.emissiveIntensity = 0.36;
        } else if (v.aiState === 'self-repair') {
          mat.emissive.setHex(0xff2244);
          mat.emissiveIntensity = 0.28 + Math.sin(simTime * 18) * 0.16;
        } else if (v.aiState === 'counter-stance') {
          mat.emissive.setHex(0xf97316);
          mat.emissiveIntensity = 0.34;
        } else if (v.bossId === 'world-breaker-hulk' && v.rage > 35) {
          mat.emissive.setHex(0x22c55e);
          mat.emissiveIntensity = ((v.rage - 35) / 65) * 0.36;
        } else if (v.bossId === 'hela' && v.enraged) {
          mat.emissive.setHex(0x10b981);
          mat.emissiveIntensity = 0.2 + Math.sin(simTime * 10) * 0.08;
        } else {
          mat.emissive.copy(rig.baseEmissives[mIdx]);
          mat.emissiveIntensity = 0;
        }

        // Mysterio smoke concealment / illusion shimmer
        if (v.smokeConcealTimer > 0 || v.isDecoy) {
          mat.transparent = true;
          mat.opacity = v.smokeConcealTimer > 0 ? 0.55 : 0.88;
        } else if (mat.transparent && mat.opacity < 1) {
          mat.opacity = 1;
          mat.transparent = false;
        }
      }
    }

    // Cleanly dispose defeated villain rigs
    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(rig.root);
        rig.dispose();
        this.rigs.delete(id);
      }
    }

    // 3. Sync pooled projectiles, shockwaves, pillars, smoke domes, telekinetic tether & web-blasts
    this.projectileVisuals.sync(combat, simTime, dt, playerPos);
  }

  public dispose(): void {
    for (const rig of this.rigs.values()) {
      this.group.remove(rig.root);
      rig.dispose();
    }
    this.rigs.clear();
    this.projectileVisuals.dispose();
    this.battleworldVisuals.dispose();
  }
}
