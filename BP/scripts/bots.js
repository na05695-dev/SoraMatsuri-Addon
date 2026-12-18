// =============================================================
//  Bot : soramatsuri:bot エンティティをスクリプトの物理インパルスで動かす
//  ・A* 経路探索で壁を回り込み、段差(1段)だけをジャンプで登る
//  ・登れないときは段の上へそっと持ち上げる（引っかかり防止）
//  ・壁に向かって無駄にジャンプしない
// =============================================================
import { system, world } from "@minecraft/server";
import { BOT_NAMES, CHARS } from "./config.js";
import { dim, valid, norm2, getBlock, rand, shuffle, pick, particle, teleport } from "./util.js";

export const BOT_TYPE = "soramatsuri:bot";

const NAMES_KEY = "sm:botnames";
/** いま使う Bot の名前一覧（admin が変更できる。未設定なら標準の名前） */
export function getBotNames() {
  try {
    const raw = world.getDynamicProperty(NAMES_KEY);
    const list = raw ? JSON.parse(String(raw)) : null;
    if (Array.isArray(list)) {
      const ok = list.map((s) => String(s).replace(/§./g, "").trim().slice(0, 16)).filter(Boolean);
      if (ok.length) return ok;
    }
  } catch {
    /* ignore */
  }
  return [...BOT_NAMES];
}
export function setBotNames(list) {
  try {
    world.setDynamicProperty(NAMES_KEY, list ? JSON.stringify(list) : undefined);
  } catch {
    /* ignore */
  }
}

/** Bot の名前を n 個用意 */
export function botNames(n) {
  const names = shuffle(getBotNames());
  const out = [];
  for (let i = 0; i < n; i++) out.push(names[i % names.length] + (i >= names.length ? String(i) : ""));
  return out;
}

export function spawnBot(loc, name, charId) {
  try {
    const e = dim().spawnEntity(BOT_TYPE, loc);
    const ch = CHARS[charId];
    setSkin(e, ch ? ch.skin : 5 + Math.floor(Math.random() * 3));
    e.nameTag = `§7[BOT] ${ch ? ch.color : "§f"}${name}`;
    e.addTag("sm:bot");
    return e;
  } catch {
    return undefined;
  }
}

export function setSkin(e, n) {
  try {
    e.triggerEvent(`sm:skin_${n}`);
  } catch {
    /* ignore */
  }
}

export function removeBot(e, fx = true) {
  if (!valid(e)) return;
  try {
    if (fx) particle("minecraft:huge_explosion_emitter", e.location);
  } catch {
    /* ignore */
  }
  try {
    e.remove();
  } catch {
    /* ignore */
  }
}

export function face(e, dx, dz) {
  if (Math.abs(dx) + Math.abs(dz) < 1e-4) return;
  const yaw = (-Math.atan2(dx, dz) * 180) / Math.PI;
  try {
    e.setRotation({ x: 0, y: yaw });
  } catch {
    /* ignore */
  }
}

// =============================================================
//  ブロック情報（キャッシュ付き）
//   0 = 通れる / 1 = 固体(乗れる) / 2 = 高い障害物(フェンス・塀: 乗れない) / 3 = 未ロード
// =============================================================
const PASS = [
  "air", "water", "carpet", "flower", "poppy", "dandelion", "tulip", "torch", "pressure_plate",
  "tallgrass", "short_grass", "fern", "button", "lever", "rail", "web", "cobweb",
  "lantern", "snow_layer", "sapling", "light_block", "structure_void", "flower_pot", "chain", "end_rod",
];
const TALL = ["fence", "_wall", "cobblestone_wall", "_gate", "iron_bars", "pane"];
let cache = new Map();
let cacheAge = 0;

export function clearNavCache() {
  cache = new Map();
}

function blockCode(x, y, z) {
  const k = `${x},${y},${z}`;
  const c = cache.get(k);
  if (c !== undefined) return c;
  const b = getBlock(x, y, z);
  let v = 3;
  if (b) {
    let id = "";
    try {
      id = b.typeId;
    } catch {
      /* ignore */
    }
    if (id === "minecraft:air" || PASS.some((p) => id.includes(p))) v = 0;
    else if (TALL.some((p) => id.includes(p))) v = 2;
    else v = 1;
  }
  if (v !== 3) cache.set(k, v);
  return v;
}
const free = (x, y, z) => blockCode(x, y, z) === 0;
const solid = (x, y, z) => blockCode(x, y, z) === 1;
/** その位置に立てるか（足元が固体、体の2マスが空き） */
export function standable(x, y, z) {
  return solid(x, y - 1, z) && free(x, y, z) && free(x, y + 1, z);
}

// メテオフォール など床が変わるマップでは、毎 tick キャッシュを捨てる
system.runInterval(() => {
  if (++cacheAge >= 1200) {
    cacheAge = 0;
    cache = new Map();
  }
  budget = 2400;
}, 1);

// =============================================================
//  A* 経路探索（1 tick あたりの計算量に上限あり）
// =============================================================
let budget = 2400;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function groundCell(x, y, z) {
  for (let dy = 0; dy >= -3; dy--) if (standable(x, y + dy, z)) return y + dy;
  if (standable(x, y + 1, z)) return y + 1;
  return null;
}

class Heap {
  constructor() {
    this.a = [];
  }
  push(n) {
    const a = this.a;
    a.push(n);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.a.length;
  }
}

/** start / goal: ブロック座標。見つからなければ一番近づけた所までの経路を返す */
export function findPath(start, goal, maxExp = 1400) {
  if (budget < 200) return null;
  const sy = groundCell(start.x, start.y, start.z);
  if (sy === null) return null;
  const gy = groundCell(goal.x, goal.y, goal.z) ?? goal.y;
  const S = { x: start.x, y: sy, z: start.z };
  const G = { x: goal.x, y: gy, z: goal.z };
  const key = (n) => `${n.x},${n.y},${n.z}`;
  const h = (n) => {
    const dx = Math.abs(n.x - G.x), dz = Math.abs(n.z - G.z);
    return Math.max(dx, dz) + 0.41 * Math.min(dx, dz) + Math.abs(n.y - G.y) * 0.5;
  };
  const open = new Heap();
  const best = new Map();
  const from = new Map();
  S.g = 0;
  S.f = h(S);
  open.push(S);
  best.set(key(S), 0);
  let closest = S, ch = h(S), exp = 0;
  while (open.size && exp < maxExp) {
    const n = open.pop();
    const nk = key(n);
    if (n.g > (best.get(nk) ?? 1e9)) continue;
    exp++;
    const hn = h(n);
    if (hn < ch) [closest, ch] = [n, hn];
    if (n.x === G.x && n.z === G.z && Math.abs(n.y - G.y) <= 1) {
      closest = n;
      break;
    }
    for (const [dx, dz] of DIRS) {
      const nx = n.x + dx, nz = n.z + dz;
      const diag = dx !== 0 && dz !== 0;
      // 角を斜めにすり抜けない
      if (diag && !(free(n.x + dx, n.y, n.z) && free(n.x + dx, n.y + 1, n.z) && free(n.x, n.y, n.z + dz) && free(n.x, n.y + 1, n.z + dz))) continue;
      let ny = null, cost = diag ? 1.41 : 1;
      if (standable(nx, n.y, nz)) ny = n.y;
      else if (!diag && solid(nx, n.y, nz) && standable(nx, n.y + 1, nz) && free(n.x, n.y + 2, n.z)) {
        ny = n.y + 1; // 1段登る（ジャンプ）
        cost += 1.2;
      } else if (free(nx, n.y, nz) && free(nx, n.y + 1, nz)) {
        for (let d = 1; d <= 3; d++) {
          if (standable(nx, n.y - d, nz)) {
            ny = n.y - d; // 降りる
            cost += 0.3 * d;
            break;
          }
          if (!free(nx, n.y - d, nz)) break;
        }
      }
      if (ny === null) continue;
      const m = { x: nx, y: ny, z: nz, g: n.g + cost };
      const mk = key(m);
      if (m.g >= (best.get(mk) ?? 1e9)) continue;
      best.set(mk, m.g);
      from.set(mk, n);
      m.f = m.g + h(m) * 1.05;
      open.push(m);
    }
  }
  budget -= exp;
  if (closest === S) return null;
  const path = [];
  for (let n = closest; n && n !== S; n = from.get(key(n))) path.push({ x: n.x, y: n.y, z: n.z });
  return path.reverse();
}

/** 2点間を同じ高さでまっすぐ歩けるか（段差は1段まで） */
export function straightClear(a, b) {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  if (d < 0.01) return true;
  const steps = Math.ceil(d / 0.45);
  let y = Math.floor(a.y + 0.01);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = Math.floor(a.x + (b.x - a.x) * t), z = Math.floor(a.z + (b.z - a.z) * t);
    if (standable(x, y, z)) continue;
    if (solid(x, y, z) && standable(x, y + 1, z)) {
      y++;
      continue;
    }
    if (free(x, y, z) && free(x, y + 1, z) && standable(x, y - 1, z)) {
      y--;
      continue;
    }
    return false;
  }
  return true;
}

// =============================================================
//  移動
// =============================================================
function grounded(e, loc, v) {
  try {
    if (e.isOnGround) return true;
  } catch {
    /* ignore */
  }
  if (Math.abs(v.y) > 0.1) return false;
  const fy = loc.y - Math.floor(loc.y);
  if (fy >= 0.12) return false;
  const b = getBlock(Math.floor(loc.x), Math.floor(loc.y) - 1, Math.floor(loc.z));
  try {
    return !!b && b.typeId !== "minecraft:air" && !PASS.some((p) => b.typeId.includes(p));
  } catch {
    return false;
  }
}

/**
 * 方向 (dx,dz) へ speed (block/tick) で歩かせる。
 * 1段の段差だけジャンプして登る。壁なら止まって false を返す（無駄にジャンプしない）。
 * 【重要】applyImpulse は「速度に加算」なので、目標速度との差分だけを加える。
 */
export function walk(e, dx, dz, speed, opts = {}) {
  if (!valid(e)) return false;
  const n = norm2(dx, dz);
  const loc = e.location;
  let v;
  try {
    v = e.getVelocity();
  } catch {
    return false;
  }
  const mem = opts.mem;
  const onG = grounded(e, loc, v);
  const fy = Math.floor(loc.y + 0.05);
  const ax = Math.floor(loc.x + n.x * 0.7), az = Math.floor(loc.z + n.z * 0.7);
  const cx = Math.floor(loc.x), cz = Math.floor(loc.z);
  const feet = blockCode(ax, fy, az);
  const step = feet === 1 && free(ax, fy + 1, az) && free(ax, fy + 2, az) && free(cx, fy + 2, cz);
  const blocked = (feet === 1 && !step) || feet === 2 || (feet === 0 && !free(ax, fy + 1, az));
  const tx = blocked ? 0 : n.x * speed;
  const tz = blocked ? 0 : n.z * speed;
  let iy = 0;
  if (onG && v.y <= 0.05 && (step || opts.jump)) iy = 0.5 - Math.max(0, v.y);
  if (v.y > 0.8) iy = -v.y; // 異常な上昇は打ち消す
  // 段差で引っかかり続けたら段の上へ持ち上げる
  if (mem) {
    if (step) {
      mem.stepT = (mem.stepT ?? 0) + 1;
      if (mem.stepT === 1) mem.stepY = loc.y;
      if (mem.stepT > 12 && loc.y < (mem.stepY ?? loc.y) + 0.6 && standable(ax, fy + 1, az)) {
        teleport(e, { x: ax + 0.5, y: fy + 1.02, z: az + 0.5 });
        mem.stepT = 0;
        return true;
      }
    } else mem.stepT = 0;
  }
  const clamp = (x) => Math.max(-0.6, Math.min(0.6, x));
  const ix = clamp(tx - v.x), iz = clamp(tz - v.z);
  if (Math.abs(ix) + Math.abs(iz) + Math.abs(iy) > 0.0005) {
    try {
      e.applyImpulse({ x: ix, y: iy, z: iz });
    } catch {
      /* ignore */
    }
  }
  face(e, n.x, n.z);
  return !blocked;
}

export function stop(e) {
  try {
    const v = e.getVelocity();
    const iy = v.y > 0.8 ? -v.y : 0;
    if (Math.abs(v.x) + Math.abs(v.z) + Math.abs(iy) > 0.0005) e.applyImpulse({ x: -v.x, y: iy, z: -v.z });
  } catch {
    /* ignore */
  }
}

/** ノックバック（Bot 用） */
export function knock(e, dx, dz, h = 0.8, v = 0.35) {
  const n = norm2(dx, dz);
  try {
    e.applyImpulse({ x: n.x * h, y: v, z: n.z * h });
  } catch {
    /* ignore */
  }
}

/**
 * 汎用ナビゲーション: target へ向かう。
 *  ・まっすぐ行けるならそのまま
 *  ・壁があれば A* で経路を作って回り込む
 *  ・opts.direct: 経路探索しない（メテオフォール など床が消えるマップ）
 */
export function steer(e, mem, target, speed, opts = {}) {
  if (!valid(e)) return;
  const loc = e.location;
  mem.t = (mem.t ?? 0) + 1;
  if (!target) {
    stop(e);
    return;
  }
  const dx = target.x - loc.x, dz = target.z - loc.z;
  const d = Math.hypot(dx, dz);
  if (d < (opts.arrive ?? 0.4) && Math.abs((target.y ?? loc.y) - loc.y) < 1.5) {
    stop(e);
    return;
  }
  // 進み具合のチェック（詰まり検出）
  if (mem.t % 20 === 0) {
    const moved = mem.last ? Math.hypot(loc.x - mem.last.x, loc.z - mem.last.z) : 9;
    mem.stuck = moved < 0.5 ? (mem.stuck ?? 0) + 1 : 0;
    mem.last = { x: loc.x, z: loc.z };
  }
  if (opts.direct) {
    if (mem.unstuck > 0) {
      mem.unstuck--;
      walk(e, mem.ud.x, mem.ud.z, speed, { mem });
      return;
    }
    const ok = walk(e, dx, dz, speed, { ...opts, mem });
    if (!ok) {
      const side = Math.random() < 0.5 ? 1 : -1;
      mem.unstuck = 8;
      mem.ud = norm2(-dz * side, dx * side);
    }
    return;
  }
  const ty = target.y ?? loc.y;
  // まっすぐ行ける？（5 tick ごとに確認）
  if (mem.t % 5 === 0 || mem.clear === undefined) mem.clear = Math.abs(ty - loc.y) < 1.6 && straightClear(loc, { x: target.x, y: loc.y, z: target.z });
  if (mem.clear && !(mem.stuck >= 2)) {
    mem.path = null;
    walk(e, dx, dz, speed, { ...opts, mem });
    return;
  }
  // 経路を作る / 作り直す
  const goalMoved = mem.pathGoal ? Math.hypot(mem.pathGoal.x - target.x, mem.pathGoal.z - target.z) > 3 : true;
  if (!mem.path || goalMoved || mem.t - (mem.pathT ?? 0) > 60 || mem.stuck >= 2) {
    const p = findPath(
      { x: Math.floor(loc.x), y: Math.floor(loc.y + 0.05), z: Math.floor(loc.z) },
      { x: Math.floor(target.x), y: Math.floor(ty + 0.05), z: Math.floor(target.z) },
    );
    if (p && p.length) {
      mem.path = p;
      mem.pi = 0;
      mem.pathGoal = { x: target.x, z: target.z };
      mem.pathT = mem.t;
      if (mem.stuck >= 2) {
        // それでも動けていない → 次の地点へ少しだけ押し出す
        const w = p[0];
        if (Math.hypot(w.x + 0.5 - loc.x, w.z + 0.5 - loc.z) < 2.2) teleport(e, { x: w.x + 0.5, y: w.y + 0.02, z: w.z + 0.5 });
        mem.stuck = 0;
      }
    } else if (!mem.path) {
      walk(e, dx, dz, speed, { ...opts, mem });
      return;
    }
  }
  // 経路をたどる（先の地点へまっすぐ行けるなら途中を飛ばす）
  const path = mem.path;
  while (mem.pi < path.length) {
    const w = path[mem.pi];
    if (Math.hypot(w.x + 0.5 - loc.x, w.z + 0.5 - loc.z) < 0.55 && Math.abs(w.y - loc.y) < 1.2) mem.pi++;
    else break;
  }
  for (let k = Math.min(path.length - 1, mem.pi + 4); k > mem.pi; k--) {
    const w = path[k];
    if (w.y === Math.floor(loc.y + 0.05) && straightClear(loc, { x: w.x + 0.5, y: loc.y, z: w.z + 0.5 })) {
      mem.pi = k;
      break;
    }
  }
  if (mem.pi >= path.length) {
    mem.path = null;
    walk(e, dx, dz, speed, { ...opts, mem });
    return;
  }
  const w = path[mem.pi];
  walk(e, w.x + 0.5 - loc.x, w.z + 0.5 - loc.z, speed, { ...opts, mem });
}

/** 脅威から離れる。行き止まりにならない方向を選んで経路で逃げる */
export function flee(e, mem, from, speed) {
  const loc = e.location;
  mem.t = (mem.t ?? 0) + 1;
  if (!mem.fleeTo || mem.t % 15 === 0 || Math.hypot(mem.fleeTo.x - loc.x, mem.fleeTo.z - loc.z) < 1.2) {
    let best = null, bs = -1e9;
    const away = norm2(loc.x - from.x, loc.z - from.z);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 5 + (i % 3) * 2;
      const x = loc.x + Math.cos(a) * r, z = loc.z + Math.sin(a) * r;
      const gy = groundCell(Math.floor(x), Math.floor(loc.y + 0.05), Math.floor(z));
      if (gy === null) continue;
      const pt = { x, y: gy, z };
      const score = Math.hypot(x - from.x, z - from.z) * 1.2 + (Math.cos(a) * away.x + Math.sin(a) * away.z) * 3 +
        (straightClear(loc, pt) ? 4 : 0) + rand(0, 1.5);
      if (score > bs) [best, bs] = [pt, score];
    }
    mem.fleeTo = best ?? { x: loc.x + away.x * 6, y: loc.y, z: loc.z + away.z * 6 };
  }
  steer(e, mem, mem.fleeTo, speed, { arrive: 0.8 });
}

export function randomCharId() {
  return pick(Object.keys(CHARS));
}

export function allBotEntities() {
  try {
    return dim().getEntities({ type: BOT_TYPE });
  } catch {
    return [];
  }
}
