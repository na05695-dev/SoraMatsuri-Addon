// =============================================================
//  ペット / 乗り物（Hub 限定のおしゃれ要素）
// =============================================================
import { system } from "@minecraft/server";
import { PETS, VEHICLES, VEHICLE_SPEEDS, HUB } from "./config.js";
import { getPetId, getVehicleSpeed } from "./state.js";
import { dim, valid, teleport, title, sound, particle, getBlock } from "./util.js";
import { islandAt } from "./hubislands.js";

// ---------- 地形チェック（めり込み防止） ----------
const SOFT = ["air", "carpet", "flower", "torch", "grass", "fern", "button", "lantern", "snow_layer", "sapling", "light_block", "flower_pot", "rail", "pressure_plate", "water", "end_rod", "chain"];
function isSolid(x, y, z) {
  const b = getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
  if (!b) return false;
  try {
    const id = b.typeId;
    return !(id === "minecraft:air" || SOFT.some((k) => id.includes(k)));
  } catch {
    return false;
  }
}
/** (x,z) で y 付近の地面の高さ（ブロックの上面）。見つからなければ undefined */
function groundAt(x, y, z) {
  const by = Math.floor(y);
  for (let yy = by + 2; yy >= by - 5; yy--) {
    if (isSolid(x, yy, z) && !isSolid(x, yy + 1, z) && !isSolid(x, yy + 2, z)) return yy + 1;
  }
  return undefined;
}
/** a→b の線上に固体ブロックがあるか */
function blockedLine(a, b, h = 0.3) {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.max(1, Math.ceil(d / 0.4));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (isSolid(a.x + (b.x - a.x) * t, a.y + h + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) return true;
  }
  return false;
}

const pets = new Map(); // playerId -> entity
const vehicles = new Map(); // playerId -> { e, idle }

// ---------- ペット ----------
export function petDef(id) {
  return PETS.find((p) => p.id === id);
}

function spawnPet(player, def) {
  try {
    const l = player.location;
    const e = dim().spawnEntity("soramatsuri:pet", { x: l.x + 1, y: l.y + (def.fly ? 1.2 : 0), z: l.z + 1 });
    e.triggerEvent(`sm:pet${def.variant}`);
    e.addTag("sm:pet");
    e.owner = player.id;
    particle("minecraft:villager_happy", e.location);
    return e;
  } catch {
    return undefined;
  }
}

export function despawnPet(playerId) {
  const e = pets.get(playerId);
  pets.delete(playerId);
  try {
    if (valid(e)) e.remove();
  } catch {
    /* ignore */
  }
}

/** Hub にいるプレイヤーのペットを追従させる（毎 tick） */
export function tickPets(hubPlayers, t) {
  const alive = new Set();
  for (const pl of hubPlayers) {
    const id = getPetId(pl);
    const def = petDef(id);
    if (!def) {
      despawnPet(pl.id);
      continue;
    }
    alive.add(pl.id);
    let e = pets.get(pl.id);
    if (!valid(e) || e.petKind !== id) {
      despawnPet(pl.id);
      e = spawnPet(pl, def);
      if (!e) continue;
      e.petKind = id;
      pets.set(pl.id, e);
    }
    if (t % 2) continue;
    const pl0 = pl.location;
    let v;
    try {
      v = pl.getViewDirection();
    } catch {
      v = { x: 0, z: 1 };
    }
    const lv = Math.hypot(v.x, v.z) || 1;
    const fx = v.x / lv, fz = v.z / lv;
    // 後ろ斜めの位置について行く
    let target = {
      x: pl0.x - fx * 1.6 - fz * 0.9,
      y: pl0.y,
      z: pl0.z - fz * 1.6 + fx * 0.9,
    };
    // 後ろが壁の中なら、プレイヤーの真後ろ→足元へ寄せる
    if (isSolid(target.x, target.y + 0.3, target.z) || blockedLine(pl0, target)) {
      target = { x: pl0.x - fx * 0.9, y: pl0.y, z: pl0.z - fz * 0.9 };
      if (isSolid(target.x, target.y + 0.3, target.z)) target = { x: pl0.x, y: pl0.y, z: pl0.z };
    }
    const g = groundAt(target.x, target.y + 0.5, target.z);
    const base = g ?? target.y;
    target.y = def.fly ? Math.max(base + 1.0, pl0.y + 1.3) + Math.sin(t / 10) * 0.2 : base + 0.05;
    if (def.fly && isSolid(target.x, target.y + 0.6, target.z)) target.y = base + 0.4;
    const cur = e.location;
    // 遠い / 途中に壁 → 一気に移動（すり抜けて見えない）
    const far = Math.hypot(target.x - cur.x, target.z - cur.z) > 12 || blockedLine(cur, target, 0.4);
    const k = far ? 1 : 0.3;
    const nx = cur.x + (target.x - cur.x) * k;
    const nz = cur.z + (target.z - cur.z) * k;
    let ny = cur.y + (target.y - cur.y) * (far ? 1 : 0.45);
    if (!def.fly) {
      const gy = groundAt(nx, Math.max(ny, cur.y) + 0.5, nz);
      if (gy !== undefined) ny = gy + 0.05; // 地面に沿って歩く（床に埋まらない）
    }
    const moving = Math.hypot(nx - cur.x, nz - cur.z) > 0.03;
    teleport(e, { x: nx, y: ny, z: nz }, moving ? { x: nx + (nx - cur.x) * 5, y: ny, z: nz + (nz - cur.z) * 5 } : { x: pl0.x, y: ny, z: pl0.z });
  }
  for (const id of [...pets.keys()]) if (!alive.has(id)) despawnPet(id);
}

// ---------- 乗り物 ----------
export function vehicleDef(id) {
  return VEHICLES.find((v) => v.id === id);
}

export function spawnVehicle(player, id) {
  const def = vehicleDef(id);
  if (!def) return;
  despawnVehicle(player);
  try {
    const l = player.location;
    const e = dim().spawnEntity("soramatsuri:vehicle", { x: l.x, y: l.y + 0.2, z: l.z });
    e.triggerEvent(`sm:seat${VEHICLES.indexOf(def)}`);
    e.triggerEvent(`sm:spd${getVehicleSpeed(player)}`);
    e.addTag("sm:vehicle");
    // 見た目は別のエンティティ（乗っている座席は透明）。毎 tick 座席の位置へ動かす
    let m;
    try {
      // 見た目はペットと同じエンティティ（ゲーム内で描画が確認できている方）に乗り物の形を出す
      m = dim().spawnEntity("soramatsuri:pet", { x: l.x, y: l.y + 0.2, z: l.z });
      m.triggerEvent(`sm:pet${def.model}`);
      m.addTag("sm:vehicle");
    } catch {
      /* ignore */
    }
    vehicles.set(player.id, { e, m, def, owner: player.id, yaw: player.getRotation?.().y ?? 0 });
    // 少し待ってから乗せる（コンポーネントの反映待ち）
    const ride = () => {
      try {
        e.getComponent("minecraft:rideable")?.addRider(player);
      } catch {
        /* ignore */
      }
    };
    // 出したのと同じ tick に乗せると、クライアントに乗り物が作られる前に「乗った」情報が届き、
    // 乗り物が見えない（空気いすになる）ことがある → 少し待ってから乗せる
    system.runTimeout(ride, 6);
    system.runTimeout(() => {
      try {
        if (valid(e) && !(e.getComponent("minecraft:rideable")?.getRiders()?.length)) ride();
      } catch {
        /* ignore */
      }
    }, 14);
    title(player, def.name, "§7{MOVE}で移動 / §e上を向いて{FWD}で上昇・下を向いて{FWD}で下降 §7/ {SNEAK}で降りる (降りると消えます)", 40);
    sound(player, "random.pop", 0.8);
    particle("minecraft:huge_explosion_emitter", l);
  } catch {
    /* ignore */
  }
}

export function despawnVehicle(player) {
  const id = typeof player === "string" ? player : player.id;
  const v = vehicles.get(id);
  vehicles.delete(id);
  try {
    if (v && valid(v.e)) v.e.remove();
    if (v && valid(v.m)) v.m.remove();
  } catch {
    /* ignore */
  }
}

/** 誰も乗っていない乗り物を片付け、Hub の外に出たら戻す (20tickごと) */
export function tickVehicles(isInHub) {
  for (const [pid, v] of [...vehicles]) {
    if (!valid(v.e)) {
      vehicles.delete(pid);
      continue;
    }
    if (!isInHub(pid)) {
      despawnVehicle(pid);
      continue;
    }
    // 降りたときの片付けは tickVehicleFlight（毎 tick）で行う。ここでは Hub の外に出たときだけ戻す
    const l = v.e.location;
    if ((Math.hypot(l.x - HUB.center.x, l.z - HUB.center.z) > HUB.radius + 2 && !islandAt(l)) || l.y < HUB.floorY - 4) {
      teleport(v.e, HUB.spawn);
    }
  }
}

/** 乗り物の飛行（毎 tick）: 乗っている人の視線の上下で上昇・下降 */
export function tickVehicleFlight() {
  const ceil = HUB.floorY + 30;
  for (const [pid, v] of [...vehicles]) {
    const e = v.e;
    if (!valid(e)) continue;
    let rider;
    try {
      rider = e.getComponent("minecraft:rideable")?.getRiders()?.[0];
    } catch {
      /* ignore */
    }
    // 降りたらすぐ片付ける（乗せる前に消さないよう、一度乗ったか・出してから 3 秒経ったかで判定）
    v.age = (v.age ?? 0) + 1;
    if (rider) {
      v.rode = true;
      v.empty = 0;
    } else if (v.rode || v.age > 60) {
      v.empty = (v.empty ?? 0) + 1;
      if (v.empty > 3) {
        try {
          particle("minecraft:huge_explosion_emitter", e.location);
        } catch {
          /* ignore */
        }
        despawnVehicle(pid);
        continue;
      }
    }
    const l = e.location;
    let vel;
    try {
      vel = e.getVelocity();
    } catch {
      continue;
    }
    let vy = -0.08; // 誰も乗っていなければゆっくり降りる
    let ix = 0, iz = 0;
    if (rider) {
      vy = 0;
      let pitch = 0, dir = { x: 0, z: 0 };
      try {
        pitch = rider.getRotation().x;
        dir = rider.getViewDirection();
      } catch {
        /* ignore */
      }
      // W（前進）を押しているか: 新しい API があれば入力を、無ければ「視線の方向へ進んでいるか」で判定
      let forward = false;
      try {
        const mv = rider.inputInfo?.getMovementVector?.();
        if (mv) forward = mv.y > 0.3;
        else throw 0;
      } catch {
        // 前の tick からの移動量（乗り物の速度はクライアント側で決まるため位置の差で見る）
        const pv = v.prev ?? l;
        const mx = l.x - pv.x, mz = l.z - pv.z;
        const hs = Math.hypot(mx, mz);
        const h = Math.hypot(dir.x, dir.z) || 1;
        v.fwd = hs > 0.04 && (mx * dir.x + mz * dir.z) / (hs * h) > 0.35 ? 4 : Math.max(0, (v.fwd ?? 0) - 1);
        forward = v.fwd > 0;
      }
      if (forward) {
        // 上昇・下降の速さもスピード設定に合わせる
        const f = Math.max(0.45, (VEHICLE_SPEEDS[getVehicleSpeed(rider)]?.move ?? 0.23) / 0.3);
        if (pitch < -20) vy = Math.min(0.4, ((-pitch - 20) / 50) * 0.4 + 0.1) * f;
        else if (pitch > 25) vy = -Math.min(0.45, ((pitch - 25) / 50) * 0.45 + 0.1) * f;
      }
    }
    syncModel(v, e, l, rider);
    v.prev = { x: l.x, y: l.y, z: l.z };
    const g = groundAt(l.x, l.y + 0.5, l.z);
    const onGround = g !== undefined && l.y <= g + 0.06;
    if (onGround && vy < 0) vy = 0;
    if (l.y >= ceil && vy > 0) vy = Math.min(0, ceil - l.y);
    let iy = vy - vel.y;
    if (onGround && vy === 0) iy = 0; // 地面で止まっているときは何もしない
    // 本当に地面へ埋まったときだけ持ち上げる（乗っている間はテレポートしない: 描画が乱れるため）
    if (!rider && g !== undefined && l.y < g - 0.05 && l.y > g - 0.9) {
      teleport(e, { x: l.x, y: g + 0.02, z: l.z });
      iy = 0;
    } else if (rider && g !== undefined && l.y < g - 0.05 && l.y > g - 0.9) {
      iy = Math.max(iy, 0.2);
    }
    // Hub の外に出ないよう押し戻す
    const dx = l.x - HUB.center.x, dz = l.z - HUB.center.z, r = Math.hypot(dx, dz);
    if (r > HUB.radius - 1.5 && !islandAt(l)) {
      ix -= (dx / r) * 0.25;
      iz -= (dz / r) * 0.25;
    }
    if (Math.abs(ix) + Math.abs(iy) + Math.abs(iz) > 0.02) {
      try {
        e.applyImpulse({ x: ix, y: iy, z: iz });
      } catch {
        /* ignore */
      }
    }
  }
}

/** 見た目の乗り物を座席の位置へ（先読みしすぎると乗り物だけ前に出るので、ほんの少しだけ） */
function syncModel(v, e, l, rider) {
  if (!valid(v.m)) return;
  const pv = v.prev ?? l;
  try {
    if (rider) v.yaw = rider.getRotation().y;
  } catch {
    /* ignore */
  }
  const k = 0.35;
  try {
    v.m.teleport({ x: l.x + (l.x - pv.x) * k, y: l.y + (l.y - pv.y) * k, z: l.z + (l.z - pv.z) * k }, { rotation: { x: 0, y: v.yaw ?? 0 } });
  } catch {
    /* ignore */
  }
}

/** 設定でスピードを変えたとき、今乗っている乗り物にもすぐ反映する */
export function applyVehicleSpeed(player) {
  const v = vehicles.get(player.id);
  try {
    if (v && valid(v.e)) v.e.triggerEvent(`sm:spd${getVehicleSpeed(player)}`);
  } catch {
    /* ignore */
  }
}

export function cleanStrayCosmetics() {
  const live = new Set([...pets.values()].filter(valid).map((e) => e.id));
  for (const v of vehicles.values()) {
    if (valid(v.e)) live.add(v.e.id);
    if (valid(v.m)) live.add(v.m.id);
  }
  for (const type of ["soramatsuri:pet", "soramatsuri:vehicle", "soramatsuri:vehicle_model"]) {
    try {
      for (const e of dim().getEntities({ type })) if (!live.has(e.id)) e.remove();
    } catch {
      /* ignore */
    }
  }
}
