import * as THREE from 'three';
import type { Deck, HitBox } from './aircraftModels';
import { PHYSICS } from './physics';
import type { PlayerSimState, SwingAnchor, Vec3 } from './types';

/** Riding, web-swinging and solid contact for every aircraft in the sky or on the ground. */

export interface Airframe {
  id: string;
  kind: 'plane' | 'heli';
  root: THREE.Object3D;
  hitBoxes: HitBox[];
  decks: Deck[];
}

interface Tracked extends Airframe {
  now: THREE.Matrix4;
  prev: THREE.Matrix4;
  inverse: THREE.Matrix4;
  prevInverse: THREE.Matrix4;
  active: boolean;
  /** True when the airframe moved continuously since last frame (no spawn or teleport). */
  continuous: boolean;
  velocity: THREE.Vector3;
}

export interface AirframeContacts {
  /** Call before the aircraft move. */
  capture: () => void;
  /** Call after the aircraft move, with their scene parents up to date. */
  commit: (dt: number) => void;
  /** Moves a rider or swinger along with their aircraft. Call before the physics step. */
  carry: (player: PlayerSimState) => void;
  /** Landing, standing and push-out. Call after the physics step. */
  resolve: (player: PlayerSimState) => void;
  findAirAnchor: (pos: Vec3, yaw: number, pitch: number) => SwingAnchor | null;
  ridingId: () => string | null;
  reset: () => void;
}

const SWING_RANGE = 130;

export function createAirframeContacts(frames: Airframe[]): AirframeContacts {
  const tracked: Tracked[] = frames.map((f) => ({
    ...f,
    now: new THREE.Matrix4(),
    prev: new THREE.Matrix4(),
    inverse: new THREE.Matrix4(),
    prevInverse: new THREE.Matrix4(),
    active: false,
    continuous: false,
    velocity: new THREE.Vector3(),
  }));
  const byId = new Map(tracked.map((t) => [t.id, t]));
  let riding: Tracked | null = null;
  let hanging: Tracked | null = null;
  const anchorLocal = new THREE.Vector3();
  const prevPlayer = new THREE.Vector3();
  let hasPrevPlayer = false;

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const push = new THREE.Vector3();
  const r = PHYSICS.playerRadius;
  const height = PHYSICS.playerHeight;

  const visible = (o: THREE.Object3D) => o.visible;

  const capture = () => {
    for (const t of tracked) {
      t.active = visible(t.root);
      t.prev.copy(t.now);
      t.prevInverse.copy(t.inverse);
    }
  };

  const commit = (dt: number) => {
    for (const t of tracked) {
      const was = t.active;
      t.active = visible(t.root);
      t.root.updateWorldMatrix(true, false);
      t.now.copy(t.root.matrixWorld);
      t.inverse.copy(t.now).invert();
      a.setFromMatrixPosition(t.now);
      b.setFromMatrixPosition(t.prev);
      t.continuous = was && t.active && a.distanceTo(b) < 12;
      if (t.continuous && dt > 0) t.velocity.copy(a).sub(b).divideScalar(dt);
      else t.velocity.set(0, 0, 0);
    }
  };

  const release = (player: PlayerSimState, from: Tracked) => {
    player.vel.x += from.velocity.x;
    player.vel.y += Math.max(0, from.velocity.y);
    player.vel.z += from.velocity.z;
  };

  /** Re-expresses a world point after the airframe has moved. */
  const follow = (t: Tracked, point: Vec3) => {
    a.set(point.x, point.y, point.z).applyMatrix4(t.prevInverse).applyMatrix4(t.now);
    point.x = a.x;
    point.y = a.y;
    point.z = a.z;
  };

  const carry = (player: PlayerSimState) => {
    if (hanging) {
      if (!player.swinging || player.anchor?.buildingId !== `air:${hanging.id}`) {
        // The physics step let go last frame: keep the aircraft's momentum
        release(player, hanging);
        hanging = null;
      } else if (!hanging.continuous) {
        player.swinging = false;
        player.anchor = null;
        hanging = null;
      } else {
        follow(hanging, player.pos);
        a.copy(anchorLocal).applyMatrix4(hanging.now);
        player.anchor.point.x = a.x;
        player.anchor.point.y = a.y;
        player.anchor.point.z = a.z;
      }
    }
    if (riding) {
      if (!riding.continuous) {
        riding = null;
        player.grounded = false;
      } else {
        follow(riding, player.pos);
      }
    }
  };

  /** Deck height at a model-space point, or null when off the deck. */
  const deckHeight = (t: Tracked, x: number, z: number, margin: number): number | null => {
    let best: number | null = null;
    const ax = Math.abs(x);
    for (const d of t.decks) {
      if (ax < d.xMin - margin || ax > d.xMax + margin) continue;
      const k = THREE.MathUtils.clamp((ax - d.xMin) / (d.xMax - d.xMin), 0, 1);
      if (z < THREE.MathUtils.lerp(d.zBack[0], d.zBack[1], k) - margin) continue;
      if (z > THREE.MathUtils.lerp(d.zFront[0], d.zFront[1], k) + margin) continue;
      const y = d.y + ax * d.ySlope;
      if (best === null || y > best) best = y;
    }
    return best;
  };

  const standOn = (player: PlayerSimState, t: Tracked, local: THREE.Vector3, deckY: number) => {
    b.set(local.x, deckY, local.z).applyMatrix4(t.now);
    player.pos.x = b.x;
    player.pos.y = b.y;
    player.pos.z = b.z;
    if (riding !== t) {
      // Landing: keep only the motion relative to the aircraft
      player.vel.x -= t.velocity.x;
      player.vel.z -= t.velocity.z;
      const rel = Math.hypot(player.vel.x, player.vel.z);
      if (rel > 8) {
        player.vel.x *= 8 / rel;
        player.vel.z *= 8 / rel;
      }
      player.trickTimer = 0;
      player.knockbackTimer = 0;
      riding = t;
    }
    player.vel.y = 0;
    player.grounded = true;
    player.diving = false;
    player.wallClimbing = false;
  };

  const land = (player: PlayerSimState) => {
    if (riding) {
      const t = riding;
      c.set(player.pos.x, player.pos.y, player.pos.z).applyMatrix4(t.inverse);
      const y = deckHeight(t, c.x, c.z, 0.35);
      if (!player.swinging && player.vel.y <= 1 && y !== null) {
        standOn(player, t, c, y);
        return;
      }
      release(player, t);
      player.grounded = false;
      riding = null;
      return;
    }
    if (player.swinging || !hasPrevPlayer) return;
    for (const t of tracked) {
      if (!t.active || !t.continuous) continue;
      a.copy(prevPlayer).applyMatrix4(t.prevInverse);
      c.set(player.pos.x, player.pos.y, player.pos.z).applyMatrix4(t.inverse);
      if (c.y > a.y + 0.01) continue; // only when coming down relative to the deck
      const y = deckHeight(t, c.x, c.z, 0.2);
      if (y === null || a.y < y - 0.6 || c.y > y + 0.15) continue;
      standOn(player, t, c, y);
      return;
    }
  };

  /** Shallowest way out of the first hit box holding the player, in model space. */
  const findPush = (t: Tracked, p: THREE.Vector3): boolean => {
    const deck = deckHeight(t, p.x, p.z, 0.2);
    for (const box of t.hitBoxes) {
      // Standing on or above a deck: only things sticking up past it (the fin) still block
      if (deck !== null && p.y >= deck - 0.35 && box.cy + box.hy <= deck + 0.6) continue;
      const dx = p.x - box.cx;
      const dy = p.y + height / 2 - box.cy;
      const dz = p.z - box.cz;
      const ox = box.hx + r - Math.abs(dx);
      const oy = box.hy + height / 2 - Math.abs(dy);
      const oz = box.hz + r - Math.abs(dz);
      if (ox <= 0 || oy <= 0 || oz <= 0) continue;
      // Helicopter cabins have no roof to stand on (rotor), so they always shed sideways
      const canY = dy < 0 ? p.y > 6 : t.kind === 'plane';
      if (canY && oy <= ox && oy <= oz) push.set(0, Math.sign(dy) * oy || oy, 0);
      else if (ox <= oz) push.set(Math.sign(dx || 1) * (ox + 0.02), 0, 0);
      else push.set(0, 0, Math.sign(dz || 1) * (oz + 0.02));
      return true;
    }
    return false;
  };

  const collide = (player: PlayerSimState) => {
    for (const t of tracked) {
      if (!t.active || t === riding || t === hanging) continue;
      c.set(player.pos.x, player.pos.y, player.pos.z).applyMatrix4(t.inverse);
      let steps = 1;
      if (hasPrevPlayer && t.continuous) {
        a.copy(prevPlayer).applyMatrix4(t.prevInverse);
        const travel = a.distanceTo(c);
        // Sweep, so a fast dive cannot tunnel through the hull
        if (travel > 1.2 && travel < 30) steps = Math.min(20, Math.ceil(travel / 1.2));
      }
      let found = false;
      for (let i = 1; i <= steps && !found; i++) {
        if (steps === 1) b.copy(c);
        else b.lerpVectors(a, c, i / steps);
        found = findPush(t, b);
      }
      if (!found) continue;
      b.add(push);
      for (let i = 0; i < 4 && findPush(t, b); i++) b.add(push);
      b.applyMatrix4(t.now);
      player.pos.x = b.x;
      player.pos.y = Math.max(0, b.y);
      player.pos.z = b.z;

      const speed = t.velocity.length();
      push.transformDirection(t.now);
      if (speed > 3) {
        const keep = Math.min(16, speed * 0.25) / speed;
        player.vel.x = push.x * 18 + t.velocity.x * keep;
        player.vel.y = push.y < -0.5 ? -8 : Math.max(9, push.y * 16);
        player.vel.z = push.z * 18 + t.velocity.z * keep;
        player.grounded = false;
        player.swinging = false;
        player.anchor = null;
        player.wallClinging = false;
        player.wallClimbing = false;
        player.knockbackTimer = 0.45;
        player.knockbackStrength = 0.6;
        player.cameraTrauma = Math.min(1, player.cameraTrauma + 0.3);
      } else {
        // Parked or hovering: just a solid surface
        const into = player.vel.x * push.x + player.vel.y * push.y + player.vel.z * push.z;
        if (into < 0) {
          player.vel.x -= push.x * into;
          player.vel.y -= push.y * into;
          player.vel.z -= push.z * into;
        }
      }
    }
  };

  const resolve = (player: PlayerSimState) => {
    // A new web line onto an aircraft: remember where on the airframe it stuck
    const id = player.swinging && player.anchor?.buildingId.startsWith('air:') ? player.anchor.buildingId.slice(4) : null;
    if (id && hanging?.id !== id) {
      const t = byId.get(id) ?? null;
      if (t && player.anchor) {
        hanging = t;
        anchorLocal.set(player.anchor.point.x, player.anchor.point.y, player.anchor.point.z).applyMatrix4(t.inverse);
      }
    }
    land(player);
    collide(player);
    prevPlayer.set(player.pos.x, player.pos.y, player.pos.z);
    hasPrevPlayer = true;
  };

  const findAirAnchor = (pos: Vec3, yaw: number, pitch: number): SwingAnchor | null => {
    const cp = Math.cos(-pitch);
    const dirX = Math.sin(yaw) * cp;
    const dirY = Math.sin(-pitch);
    const dirZ = Math.cos(yaw) * cp;
    let best: SwingAnchor | null = null;
    let bestScore = -Infinity;
    for (const t of tracked) {
      if (!t.active || t === riding) continue;
      // Closest point along the belly to the player
      const main = t.hitBoxes[0];
      c.set(pos.x, pos.y, pos.z).applyMatrix4(t.inverse);
      c.set(0, main.cy - main.hy * 0.6, THREE.MathUtils.clamp(c.z, main.cz - main.hz * 0.6, main.cz + main.hz * 0.6));
      c.applyMatrix4(t.now);
      const dx = c.x - pos.x;
      const dy = c.y - pos.y;
      const dz = c.z - pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dy < 5 || dist > SWING_RANGE) continue;
      const aim = (dx * dirX + dy * dirY + dz * dirZ) / dist;
      // Either aimed at, or close overhead
      if (aim < 0.6 && !(dist < 55 && dy > dist * 0.5)) continue;
      const score = aim * 2 - dist / SWING_RANGE;
      if (score > bestScore) {
        bestScore = score;
        best = {
          point: { x: c.x, y: c.y, z: c.z },
          buildingId: `air:${t.id}`,
          length: Math.max(14, dist * 0.92),
          side: dx * Math.cos(yaw) - dz * Math.sin(yaw) > 0 ? -1 : 1,
        };
      }
    }
    return best;
  };

  return {
    capture,
    commit,
    carry,
    resolve,
    findAirAnchor,
    ridingId: () => riding?.id ?? null,
    reset: () => {
      riding = null;
      hanging = null;
      hasPrevPlayer = false;
    },
  };
}
