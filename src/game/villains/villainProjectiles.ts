import * as THREE from 'three';
import { getBaseFloorHeight } from '../physics';
import type { AbilityStats } from '../progression';
import type { BuildingBox, PlayerSimState, Vec3 } from '../types';
import { MAX_ACTIVE_PROJECTILES } from './villainRegistry';
import type {
  CombatSimState,
  CombatStepEvents,
  MagicProjectileSim,
} from './types';

/**
 * Resolves the walkable surface height (street, MRT-6 viaduct, Battleworld platform, or rooftop) at (x, z).
 */
export function resolveBossSurfaceY(
  x: number,
  z: number,
  refY: number,
  buildings?: BuildingBox[],
  extraColliders?: BuildingBox[],
): number {
  let surfaceY = Math.max(0, getBaseFloorHeight(x, z, refY));
  const checkList = (list?: BuildingBox[]) => {
    if (!list || list.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.style === 'metroPier') continue;
      const halfW = b.width * 0.5;
      const halfD = b.depth * 0.5;
      if (Math.abs(x - b.x) > halfW + 0.5 || Math.abs(z - b.z) > halfD + 0.5) continue;

      let localX = x - b.x;
      let localZ = z - b.z;
      if (b.rotY) {
        const c = Math.cos(-b.rotY);
        const s = Math.sin(-b.rotY);
        const rx = localX * c - localZ * s;
        const rz = localX * s + localZ * c;
        localX = rx;
        localZ = rz;
      }

      if (Math.abs(localX) <= halfW && Math.abs(localZ) <= halfD) {
        const topY = b.height;
        if (refY >= topY - 4.0 && topY > surfaceY) {
          surfaceY = topY;
        }
      }
    }
  };
  checkList(buildings);
  checkList(extraColliders);
  return surfaceY;
}

/**
 * Strictly caps active projectiles at MAX_ACTIVE_PROJECTILES (<= 40) to preserve 60 FPS.
 */
export function pushProjectile(
  combat: CombatSimState,
  proj: Omit<MagicProjectileSim, 'id'>,
): void {
  if (combat.projectiles.length >= MAX_ACTIVE_PROJECTILES) {
    const idx = combat.projectiles.findIndex((p) => !p.active);
    if (idx >= 0) {
      combat.projectiles[idx] = { ...proj, id: combat.nextProjectileId++ };
      return;
    }
    combat.projectiles.shift();
  }
  combat.projectiles.push({ ...proj, id: combat.nextProjectileId++ });
}

function detonateExplosive(
  combat: CombatSimState,
  p: MagicProjectileSim,
  player: PlayerSimState,
  events: CombatStepEvents,
): void {
  const blastR = p.blastRadius ?? 6.2;
  combat.blinkEvents.push({ pos: { ...p.pos }, color: p.color });

  const dist = Math.hypot(
    p.pos.x - player.pos.x,
    p.pos.y - (player.pos.y + 1.5),
    p.pos.z - player.pos.z,
  );
  if (dist <= blastR && player.damageInvulnTimer <= 0 && player.hp > 0) {
    const falloff = Math.max(0.55, 1 - (dist / blastR) * 0.45);
    const dmg = Math.round(p.damage * falloff);
    player.hp = Math.max(0, player.hp - dmg);
    player.damageInvulnTimer = 0.85;
    player.timeSinceDamage = 0;
    events.playerDamageTaken += dmg;
    events.playerDamageCause = `${p.ownerName}'s Explosive`;
    const hDist = Math.max(0.1, Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z));
    const kb = p.knockbackForce ?? 17.5;
    events.playerKnockbackVel = {
      x: ((player.pos.x - p.pos.x) / hDist) * kb,
      y: 9.5,
      z: ((player.pos.z - p.pos.z) / hDist) * kb,
    };
  }
}

/**
 * Advances all active projectiles, bombs, bouncing grenades, smoke screens, snare rings,
 * shockwave rings, vertical energy pillars, gravity-lift pulses, and Spider-Man Web-Blasts.
 */
export function stepProjectiles(
  combat: CombatSimState,
  player: PlayerSimState,
  dt: number,
  abilityStats: AbilityStats,
  events: CombatStepEvents,
  buildings?: BuildingBox[],
): void {
  for (let i = combat.projectiles.length - 1; i >= 0; i--) {
    const p = combat.projectiles[i];
    if (!p.active) {
      combat.projectiles.splice(i, 1);
      continue;
    }

    p.age += dt;
    if (p.age >= p.maxAge) {
      if (p.visualStyle === 'bomb' || p.visualStyle === 'grenade') {
        detonateExplosive(combat, p, player, events);
      }
      p.active = false;
      combat.projectiles.splice(i, 1);
      continue;
    }

    if (p.kind === 'smoke') {
      const t = p.age / p.maxAge;
      p.radius = 2.0 + Math.min(1, t * 2.2) * (p.maxRadius - 2.0);
      continue;
    }

    if (p.kind === 'shockwave') {
      const t = p.age / p.maxAge;
      p.radius = 2.0 + t * (p.maxRadius - 2.0);
      const hDist = Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
      const yDiff = Math.abs(player.pos.y + 1.4 - p.pos.y);

      if (
        Math.abs(hDist - p.radius) < 2.25 &&
        yDiff < 3.2 &&
        player.damageInvulnTimer <= 0 &&
        player.hp > 0
      ) {
        player.hp = Math.max(0, player.hp - p.damage);
        player.damageInvulnTimer = 0.92;
        player.timeSinceDamage = 0;
        events.playerDamageTaken += p.damage;
        events.playerDamageCause = p.ownerName;
        const nx = (player.pos.x - p.pos.x) / Math.max(0.1, hDist);
        const nz = (player.pos.z - p.pos.z) / Math.max(0.1, hDist);
        const sign = p.pullPlayer ? -1 : 1;
        const kb = p.knockbackForce ?? 17.5;
        events.playerKnockbackVel = { x: nx * kb * sign, y: 9.2, z: nz * kb * sign };
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
      continue;
    }

    if (p.kind === 'pillar' || p.kind === 'gravity-pulse') {
      // Telegraphed for first 0.36s so player can swing/dodge out of the blast zone!
      if (p.age >= 0.36 && player.damageInvulnTimer <= 0 && player.hp > 0) {
        const hDist = Math.hypot(player.pos.x - p.pos.x, player.pos.z - p.pos.z);
        const withinHeight = player.pos.y >= p.pos.y - 1.5 && player.pos.y <= p.pos.y + 20.0;
        if (hDist <= p.radius + 1.0 && withinHeight) {
          player.hp = Math.max(0, player.hp - p.damage);
          player.damageInvulnTimer = 0.92;
          player.timeSinceDamage = 0;
          events.playerDamageTaken += p.damage;
          events.playerDamageCause = p.ownerName;
          events.playerKnockbackVel = {
            x: (player.pos.x - p.pos.x) * 3.5,
            y: p.liftImpulse ?? 14.0,
            z: (player.pos.z - p.pos.z) * 3.5,
          };
          p.active = false;
          combat.projectiles.splice(i, 1);
        }
      }
      continue;
    }

    // Homing guidance (Scarlet Witch chaos orbs)
    if (p.homingStrength && p.homingStrength > 0) {
      const tx = player.pos.x - p.pos.x;
      const ty = player.pos.y + 1.7 - p.pos.y;
      const tz = player.pos.z - p.pos.z;
      const d = Math.max(0.1, Math.hypot(tx, ty, tz));
      const spd = Math.max(14, Math.hypot(p.vel.x, p.vel.y, p.vel.z));
      const k = Math.min(1, p.homingStrength * dt);
      p.vel.x += ((tx / d) * spd - p.vel.x) * k;
      p.vel.y += ((ty / d) * spd - p.vel.y) * k;
      p.vel.z += ((tz / d) * spd - p.vel.z) * k;
    }

    // Gravity arc (Pumpkin Bombs & Hydra Grenades)
    if (p.gravity && p.gravity > 0) {
      p.vel.y -= p.gravity * dt;
    }

    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;

    // Ground/surface bounce or detonation for Pumpkin Bombs & Hydra Grenades
    if (p.visualStyle === 'bomb' || p.visualStyle === 'grenade') {
      const surfY = resolveBossSurfaceY(
        p.pos.x,
        p.pos.z,
        p.pos.y + 1.5,
        buildings,
        combat.battleworldColliders,
      );
      if (p.pos.y <= surfY + 0.35) {
        if (p.bouncesLeft && p.bouncesLeft > 0) {
          p.pos.y = surfY + 0.38;
          p.vel.y = Math.abs(p.vel.y) * 0.56;
          p.vel.x *= 0.72;
          p.vel.z *= 0.72;
          p.bouncesLeft -= 1;
        } else {
          p.pos.y = surfY + 0.4;
          detonateExplosive(combat, p, player, events);
          p.active = false;
          combat.projectiles.splice(i, 1);
          continue;
        }
      }
    }

    if (p.kind === 'web-blast') {
      let hit = false;
      for (let vIdx = 0; vIdx < combat.villains.length; vIdx++) {
        const v = combat.villains[vIdx];
        if (!v.alive) continue;
        const dist = Math.hypot(
          p.pos.x - v.pos.x,
          p.pos.y - (v.pos.y + 1.8 * v.scale),
          p.pos.z - v.pos.z,
        );
        if (dist <= 2.4 + v.scale * 1.15) {
          // Green Goblin actively evades web-shots when gliding airborne (unless already close/staggered)
          if (
            v.bossId === 'green-goblin' &&
            !v.isGrounded &&
            v.webbedTimer <= 0 &&
            v.aiState !== 'staggered' &&
            p.age > 0.14 &&
            Math.sin(p.id * 7.3) > 0.28
          ) {
            v.vel.x += (-p.vel.z / Math.max(1, Math.hypot(p.vel.x, p.vel.z))) * 18;
            v.vel.z += (p.vel.x / Math.max(1, Math.hypot(p.vel.x, p.vel.z))) * 18;
            events.bannerText = 'GREEN GOBLIN DODGED WEB-SHOT!';
            hit = true;
            break;
          }

          // Track player web habit for Ultron's Adaptive Protocol
          if (v.bossId === 'ultron' && v.kind === 'doom') {
            v.recentPlayerWebHits += 1;
          }

          // Force field absorbs initial web-blast (reduces shield HP)
          if (v.forceFieldHp > 0 && v.forceFieldTimer > 0) {
            v.forceFieldHp = Math.max(0, v.forceFieldHp - 28);
            v.hitFlashTimer = 0.2;
            events.webTrapHitCount++;
            events.bannerText =
              v.forceFieldHp <= 0
                ? `${v.name}'S FORCE FIELD SHATTERED!`
                : `${v.name}'S FORCE FIELD ABSORBED WEB!`;
            hit = true;
            break;
          }

          // Interrupt Ultron's self-repair channel cleanly!
          if (v.bossId === 'ultron' && v.aiState === 'self-repair') {
            v.repairInterrupted = true;
            events.bannerText = 'ULTRON SELF-REPAIR INTERRUPTED!';
          }

          // Interrupt Scarlet Witch telekinesis immediately if webbed!
          if (combat.telekinesisActive && combat.telekinesisCasterId === v.id) {
            combat.telekinesisActive = false;
            combat.telekinesisTimer = 0;
            combat.telekinesisCasterId = null;
            events.bannerText = 'TELEKINESIS BROKEN!';
          }

          const stunDuration = Number((abilityStats.webStunSec * v.webResist).toFixed(2));
          v.webbedTimer = Math.max(v.webbedTimer, stunDuration);
          v.attackChargeNorm = 0;
          v.aiState = 'staggered';
          v.aiTimer = 0.4;
          v.hitFlashTimer = 0.28;
          // Thanos starts his Titan Web-Break countdown immediately
          if (v.bossId === 'thanos' && v.kind === 'doom') {
            v.webBreakTimer = Math.min(1.15, stunDuration * 0.55);
          }

          v.hp = Math.max(0, v.hp - (v.isDecoy ? v.hp : p.damage));
          if (v.hp <= 0) {
            v.alive = false;
            if (!v.isDecoy && !v.isMinion) {
              combat.totalVillainsDefeated += 1;
              events.villainsDefeatedThisStep++;
            } else {
              combat.blinkEvents.push({ pos: { ...v.pos }, color: v.energyColor });
              if (!v.isDecoy) {
                combat.totalVillainsDefeated += 1;
                events.villainsDefeatedThisStep++;
              }
            }
          }
          events.webTrapHitCount++;
          if (!events.bannerText) {
            events.bannerText = v.isDecoy
              ? 'ILLUSION CLONE SHATTERED!'
              : `${v.name} WEBBED!`;
          }
          hit = true;
          break;
        }
      }
      if (hit) {
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
    } else {
      // Villain projectile collision with Spider-Man
      const dist = Math.hypot(
        p.pos.x - player.pos.x,
        p.pos.y - (player.pos.y + 1.75),
        p.pos.z - player.pos.z,
      );
      if (dist <= p.radius + 1.4) {
        if (p.visualStyle === 'bomb' || p.visualStyle === 'grenade') {
          detonateExplosive(combat, p, player, events);
        } else if (player.damageInvulnTimer <= 0 && player.hp > 0) {
          player.hp = Math.max(0, player.hp - p.damage);
          player.damageInvulnTimer = 0.82;
          player.timeSinceDamage = 0;
          events.playerDamageTaken += p.damage;
          events.playerDamageCause = `${p.ownerName}'s Attack`;
          if (p.snareSec && p.snareSec > 0) {
            combat.playerSnareTimer = Math.max(combat.playerSnareTimer, p.snareSec);
            events.bannerText = 'CHAOS SNARE — MOVEMENT SLOWED!';
          }
          const vLen = Math.max(0.1, Math.hypot(p.vel.x, p.vel.z));
          const kb = p.knockbackForce ?? 13.5;
          events.playerKnockbackVel = {
            x: (p.vel.x / vLen) * kb,
            y: 6.8,
            z: (p.vel.z / vLen) * kb,
          };
        }
        p.active = false;
        combat.projectiles.splice(i, 1);
      }
    }
  }
}

/**
 * Pooled Three.js VFX renderer for all villain projectiles, beams, necro-blades,
 * shockwaves, pillars, green smoke screens, telekinetic tethers, and web-blasts.
 * Zero extra WebGL lights and zero per-frame allocations!
 */
export class VillainProjectileVisuals {
  public readonly group = new THREE.Group();
  private readonly orbPool: Array<{
    mesh: THREE.Mesh;
    coreMat: THREE.MeshBasicMaterial;
    glowMat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly beamPool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly shockwavePool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly pillarPool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly smokeDomePool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly webBlastPool: THREE.Mesh[] = [];
  private readonly smokePuffs: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    maxAge: number;
  }> = [];
  private readonly tkBeam: THREE.Mesh;
  private readonly tkHalo: THREE.Mesh;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);

  constructor() {
    const orbGeo = new THREE.SphereGeometry(1.0, 12, 10);
    const orbGlowGeo = new THREE.SphereGeometry(1.55, 10, 8);
    this.geometries.push(orbGeo, orbGlowGeo);

    for (let i = 0; i < 24; i++) {
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0x34ff77,
        transparent: true,
        opacity: 0.94,
      });
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0x059669,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      this.materials.push(coreMat, glowMat);

      const m = new THREE.Mesh(orbGeo, coreMat);
      const glow = new THREE.Mesh(orbGlowGeo, glowMat);
      m.add(glow);
      m.visible = false;
      this.group.add(m);
      this.orbPool.push({ mesh: m, coreMat, glowMat });
    }

    // Elongated laser beams & necro-blades
    const beamGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.6, 7);
    beamGeo.rotateX(Math.PI * 0.5);
    this.geometries.push(beamGeo);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff2442,
        transparent: true,
        opacity: 0.92,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(beamGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.beamPool.push({ mesh: m, mat });
    }

    // Expanding shockwave rings
    const ringGeo = new THREE.TorusGeometry(1.0, 0.17, 8, 36);
    ringGeo.rotateX(Math.PI * 0.5);
    this.geometries.push(ringGeo);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(ringGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.shockwavePool.push({ mesh: m, mat });
    }

    // Vertical energy pillars & gravity-lift pulses
    const pillarGeo = new THREE.CylinderGeometry(0.65, 1.05, 19.0, 10, 1, true);
    pillarGeo.translate(0, 9.5, 0);
    this.geometries.push(pillarGeo);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.74,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(pillarGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.pillarPool.push({ mesh: m, mat });
    }

    // Green Smoke Screen domes (Mysterio)
    const domeGeo = new THREE.DodecahedronGeometry(1.0, 1);
    this.geometries.push(domeGeo);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(domeGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.smokeDomePool.push({ mesh: m, mat });
    }

    // Player White Web-Blasts
    const webGeo = new THREE.CylinderGeometry(0.18, 0.34, 2.4, 8);
    webGeo.rotateX(Math.PI * 0.5);
    const webMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
    });
    this.geometries.push(webGeo);
    this.materials.push(webMat);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(webGeo, webMat);
      m.visible = false;
      this.group.add(m);
      this.webBlastPool.push(m);
    }

    // Blink / Explosion / Illusion shatter puffs
    const smokeGeo = new THREE.DodecahedronGeometry(1.4, 0);
    this.geometries.push(smokeGeo);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      });
      this.materials.push(mat);
      const m = new THREE.Mesh(smokeGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.smokePuffs.push({ mesh: m, mat, age: 99, maxAge: 0.65 });
    }

    // Scarlet Witch Telekinetic Lift Beam & Crimson Grip Ring around Spider-Man
    const tkBeamGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.0, 8);
    const tkMat = new THREE.MeshBasicMaterial({
      color: 0xff1e56,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const tkHaloGeo = new THREE.TorusGeometry(1.65, 0.12, 8, 22);
    tkHaloGeo.rotateX(Math.PI * 0.5);
    this.geometries.push(tkBeamGeo, tkHaloGeo);
    this.materials.push(tkMat);

    this.tkBeam = new THREE.Mesh(tkBeamGeo, tkMat);
    this.tkBeam.visible = false;
    this.tkHalo = new THREE.Mesh(tkHaloGeo, tkMat);
    this.tkHalo.visible = false;
    this.group.add(this.tkBeam, this.tkHalo);
  }

  public sync(
    combat: CombatSimState,
    simTime: number,
    dt: number,
    playerPos?: Vec3,
  ): void {
    // 1. Blink / explosion smoke puffs
    for (let b = 0; b < combat.blinkEvents.length; b++) {
      const evt = combat.blinkEvents[b];
      const puff = this.smokePuffs.find((s) => s.age >= s.maxAge) ?? this.smokePuffs[0];
      puff.age = 0;
      puff.mat.color.set(evt.color);
      puff.mesh.position.set(evt.pos.x, evt.pos.y + 1.8, evt.pos.z);
      puff.mesh.scale.setScalar(1.0);
      puff.mesh.visible = true;
    }

    for (let i = 0; i < this.smokePuffs.length; i++) {
      const s = this.smokePuffs[i];
      if (s.age < s.maxAge) {
        s.age += dt;
        const t = Math.min(1, s.age / s.maxAge);
        s.mesh.scale.setScalar(1.0 + t * 2.6);
        s.mesh.rotation.y += dt * 3.5;
        s.mat.opacity = (1 - t) * 0.6;
        if (t >= 1) s.mesh.visible = false;
      }
    }

    // 2. Scarlet Witch Telekinetic Lift Tendril + Grip Halo around Spider-Man
    if (combat.telekinesisActive && playerPos) {
      const caster = combat.villains.find(
        (v) => v.alive && v.id === combat.telekinesisCasterId,
      );
      if (caster) {
        this._v1.set(caster.pos.x, caster.pos.y + 2.2, caster.pos.z);
        this._v2.set(playerPos.x, playerPos.y + 1.8, playerPos.z);
        this._v3.subVectors(this._v2, this._v1);
        const len = this._v3.length();
        if (len > 0.2) {
          this.tkBeam.position.copy(this._v1).addScaledVector(this._v3, 0.5);
          this.tkBeam.scale.set(1, len, 1);
          this.tkBeam.quaternion.setFromUnitVectors(this._up, this._v3.normalize());
          this.tkBeam.visible = true;
        }
        this.tkHalo.position.set(playerPos.x, playerPos.y + 1.8, playerPos.z);
        this.tkHalo.rotation.z = simTime * 4.5;
        this.tkHalo.rotation.x = Math.sin(simTime * 5) * 0.35;
        this.tkHalo.visible = true;
      } else {
        this.tkBeam.visible = false;
        this.tkHalo.visible = false;
      }
    } else {
      this.tkBeam.visible = false;
      this.tkHalo.visible = false;
    }

    // 3. Active Projectiles
    let orbIdx = 0;
    let beamIdx = 0;
    let swIdx = 0;
    let plIdx = 0;
    let smIdx = 0;
    let wbIdx = 0;

    for (let i = 0; i < combat.projectiles.length; i++) {
      const p = combat.projectiles[i];
      if (!p.active) continue;

      if (p.kind === 'smoke') {
        if (smIdx < this.smokeDomePool.length) {
          const slot = this.smokeDomePool[smIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y + 1.5, p.pos.z);
          slot.mesh.scale.set(p.radius, p.radius * 0.62, p.radius);
          slot.mesh.rotation.y = simTime * 0.7 + p.id;
          slot.mat.color.set(p.color);
          slot.mat.opacity = Math.max(0.08, (1 - p.age / p.maxAge) * 0.38);
        }
      } else if (p.kind === 'shockwave') {
        if (swIdx < this.shockwavePool.length) {
          const slot = this.shockwavePool[swIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          slot.mesh.scale.set(p.radius, 1.45, p.radius);
          slot.mat.color.set(p.color);
          slot.mat.opacity = Math.max(0.15, (1 - p.age / p.maxAge) * 0.9);
        }
      } else if (p.kind === 'pillar' || p.kind === 'gravity-pulse') {
        if (plIdx < this.pillarPool.length) {
          const slot = this.pillarPool[plIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          const erupting = p.age >= 0.36;
          const rScale = erupting ? p.radius * 0.96 : 0.45 + (p.age / 0.36) * 0.75;
          const hScale = erupting ? 1.0 : 0.14;
          slot.mesh.scale.set(rScale, hScale, rScale);
          slot.mesh.rotation.y = simTime * 6.5 + p.id;
          slot.mat.color.set(p.color);
          slot.mat.opacity = erupting
            ? Math.max(0.2, (1 - p.age / p.maxAge) * 0.86)
            : 0.46;
        }
      } else if (p.kind === 'web-blast') {
        if (wbIdx < this.webBlastPool.length) {
          const m = this.webBlastPool[wbIdx++];
          m.visible = true;
          m.position.set(p.pos.x, p.pos.y, p.pos.z);
          m.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
        }
      } else if (p.visualStyle === 'beam' || p.visualStyle === 'blade') {
        if (beamIdx < this.beamPool.length) {
          const slot = this.beamPool[beamIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          slot.mesh.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
          slot.mat.color.set(p.color);
          const scaleLen = p.visualStyle === 'beam' ? 1.35 : 0.88;
          slot.mesh.scale.set(p.radius * 0.8, p.radius * 0.8, scaleLen);
        }
      } else {
        if (orbIdx < this.orbPool.length) {
          const slot = this.orbPool[orbIdx++];
          slot.mesh.visible = true;
          slot.mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
          slot.coreMat.color.set(p.color);
          slot.glowMat.color.set(p.color);
          const pulse = p.radius * (0.9 + Math.sin(simTime * 22 + p.id) * 0.14);
          slot.mesh.scale.setScalar(pulse);
        }
      }
    }

    for (let i = orbIdx; i < this.orbPool.length; i++) this.orbPool[i].mesh.visible = false;
    for (let i = beamIdx; i < this.beamPool.length; i++) this.beamPool[i].mesh.visible = false;
    for (let i = swIdx; i < this.shockwavePool.length; i++) this.shockwavePool[i].mesh.visible = false;
    for (let i = plIdx; i < this.pillarPool.length; i++) this.pillarPool[i].mesh.visible = false;
    for (let i = smIdx; i < this.smokeDomePool.length; i++) this.smokeDomePool[i].mesh.visible = false;
    for (let i = wbIdx; i < this.webBlastPool.length; i++) this.webBlastPool[i].visible = false;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
