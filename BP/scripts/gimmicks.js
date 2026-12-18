// =============================================================
//  マップの仕掛け
//   鬼ごっこ : ジャンプパッド / ワープゲート / スピードパッド
//   怪盗さがし : 監視カメラ（中央のモニター台に乗ると各部屋のカメラ映像）
//              隠し通路（怪盗だけ、スニークで別の部屋の通路へ移動）
//  位置はマップの形から決まるので、建築とゲーム中の判定で同じ関数を使う
// =============================================================
import * as build from "./builder.js";
import { B } from "./config.js";
import { cmd, effect, particle, sound, teleport, actionbar, valid } from "./util.js";

const cache = new Map();

/** マップの仕掛け一覧 */
export function gimmicksFor(m) {
  if (cache.has(m.id)) return cache.get(m.id);
  const list = [];
  const { x: cx, z: cz } = m.center;
  const F = m.floorY ?? m.center.y - 1;
  const H = m.half;
  const add = (g) => list.push(g);
  if (m.id.startsWith("tag_") && m.theme !== "ruins" && m.theme !== "desert") {
    const CELL = 18, ROAD = 5, N = 5;
    const start = -Math.floor((N * CELL + (N - 1) * ROAD) / 2);
    const cells = [];
    for (let i = 0; i < N; i++) cells.push(start + i * (CELL + ROAD));
    const roads = cells.slice(0, -1).map((c) => c + CELL + Math.floor(ROAD / 2));
    roads.forEach((a, i) => roads.forEach((b, j) => {
      if ((i + j) % 2 === 0) add({ kind: "jump", x: cx + a, y: F, z: cz + b });
    }));
    add({ kind: "warp", x: cx + roads[0], y: F, z: cz - H + 2, to: 1 });
    add({ kind: "warp", x: cx + roads[3], y: F, z: cz + H - 2, to: 0 });
    add({ kind: "warp", x: cx - H + 2, y: F, z: cz + roads[0], to: 3 });
    add({ kind: "warp", x: cx + H - 2, y: F, z: cz + roads[3], to: 2 });
    // ワープ同士の index を list 内の位置に直す
    const w = list.filter((g) => g.kind === "warp");
    w.forEach((g) => (g.pair = w[g.to]));
    const mid = (c) => c + Math.floor(CELL / 2);
    add({ kind: "speed", x: cx + roads[1], y: F, z: cz + mid(cells[0]) });
    add({ kind: "speed", x: cx + roads[2], y: F, z: cz + mid(cells[4]) });
    add({ kind: "speed", x: cx + mid(cells[0]), y: F, z: cz + roads[2] });
    add({ kind: "speed", x: cx + mid(cells[4]), y: F, z: cz + roads[1] });
  } else if (m.id.startsWith("tag_")) {
    for (const [dx, dz] of [[16, 0], [-16, 0], [0, 16], [0, -16]]) add({ kind: "jump", x: cx + dx, y: F, z: cz + dz });
    const T = H - 12;
    const ws = [[1, 1], [-1, -1], [1, -1], [-1, 1]].map(([sx, sz]) => ({ kind: "warp", x: cx + sx * T + 3, y: F, z: cz + sz * T + 3 }));
    ws[0].pair = ws[1];
    ws[1].pair = ws[0];
    ws[2].pair = ws[3];
    ws[3].pair = ws[2];
    ws.forEach(add);
    for (const [dx, dz] of [[30, 6], [-30, -6], [6, -30], [-6, 30]]) add({ kind: "speed", x: cx + dx, y: F, z: cz + dz });
  } else if (m.id.startsWith("mm_")) {
    const g = m.grid, TOP = F + 7, mid = Math.floor(g / 2);
    const room = (i, j) => ({ x: cx - H + 8 + i * 16, z: cz - H + 8 + j * 16 });
    const cams = [[0, 0], [g - 1, g - 1], [0, g - 1], [g - 1, 0], [mid, 0], [0, mid], [g - 1, mid], [mid, g - 1]].map(([i, j], k) => {
      const r = room(i, j);
      return { kind: "camera", n: k + 1, x: r.x + 6, y: TOP - 1, z: r.z + 6, view: { x: r.x + 5.5, y: F + 5.6, z: r.z + 5.5 }, look: { x: r.x - 1, y: F + 1, z: r.z - 1 } };
    });
    add({ kind: "monitor", x: cx + 2, y: F, z: cz, cams });
    cams.forEach(add);
    const vp = [[[0, 0], [g - 1, g - 1]], [[0, g - 1], [g - 1, 0]], [[mid, 0], [mid, g - 1]], [[0, mid], [g - 1, mid]]];
    for (const [a, b] of vp) {
      const ra = room(...a), rb = room(...b);
      const va = { kind: "vent", x: ra.x - 5, y: F, z: ra.z - 5 };
      const vb = { kind: "vent", x: rb.x - 5, y: F, z: rb.z - 5 };
      va.pair = vb;
      vb.pair = va;
      add(va);
      add(vb);
    }
  }
  cache.set(m.id, list);
  return list;
}

/** 仕掛けのブロックを置く（各マップの建築の最後に呼ぶ） */
export function buildGimmicks(m) {
  for (const g of gimmicksFor(m)) {
    const { x, y, z } = g;
    if (g.kind === "jump") {
      build.set(x, y, z, B.slime);
      build.fill(x, y + 1, z, x, y + 3, z, B.air);
    } else if (g.kind === "warp") {
      build.set(x, y, z, B.cryingObsidian);
      build.fill(x, y + 1, z, x, y + 2, z, B.air);
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        build.fill(x + dx, y + 1, z + dz, x + dx, y + 2, z + dz, B.purpur);
        build.set(x + dx, y + 3, z + dz, B.endRod);
      }
    } else if (g.kind === "speed") {
      build.set(x, y, z, B.speedTile);
      build.fill(x, y + 1, z, x, y + 2, z, B.air);
    } else if (g.kind === "monitor") {
      build.set(x, y, z, B.verdantLight);
      build.set(x + 1, y + 1, z, B.black);
      build.set(x + 1, y + 2, z, B.cyanGlass);
    } else if (g.kind === "camera") {
      build.set(x, y, z, B.observer);
    } else if (g.kind === "vent") {
      build.set(x, y, z, B.grate);
      build.fill(x, y + 1, z, x, y + 2, z, B.air);
    }
  }
}

// =============================================================
//  ゲーム中の判定（試合中のインスタンスごとに 2 tick ごと）
// =============================================================
const onTile = (loc, g) => Math.floor(loc.x) === g.x && Math.floor(loc.z) === g.z && loc.y >= g.y + 0.7 && loc.y < g.y + 1.6;

export function tickGimmicks(game, t) {
  const list = gimmicksFor(game.map);
  if (!list.length) return;
  game.gimCd ??= new Map();
  game.cams ??= new Map();
  const cd = game.gimCd;
  // 目印のパーティクル
  if (t % 20 === 0) {
    for (const g of list) {
      const p = { x: g.x + 0.5, y: g.y + 1.2, z: g.z + 0.5 };
      if (g.kind === "jump") particle("minecraft:villager_happy", p);
      else if (g.kind === "warp") particle("minecraft:endrod", { ...p, y: p.y + 0.6 });
      else if (g.kind === "speed") particle("minecraft:blue_flame_particle", p);
    }
  }
  const watching = new Set();
  for (const part of game.aliveParts) {
    const e = game.ent(part);
    if (!e) continue;
    const loc = e.location;
    const ready = (cd.get(part.id) ?? 0) <= t;
    for (const g of list) {
      if (!onTile(loc, g)) continue;
      if (g.kind === "monitor" && !part.isBot) {
        watching.add(part.id);
        runCamera(game, part, e, g, t);
        continue;
      }
      if (!ready) continue;
      if (g.kind === "jump") {
        jumpPad(part, e);
        cd.set(part.id, t + 20);
      } else if (g.kind === "speed") {
        effect(e, "speed", 60, 2);
        part.mem.boostUntil = (game.runT ?? 0) + 60;
        sound(e, "random.orb", 1.6);
        cd.set(part.id, t + 40);
      } else if (g.kind === "warp" && g.pair) {
        const to = g.pair;
        const c = game.map.center;
        const n = Math.hypot(c.x - to.x, c.z - to.z) || 1;
        teleport(e, { x: to.x + 0.5 + ((c.x - to.x) / n) * 1.6, y: to.y + 1.05, z: to.z + 0.5 + ((c.z - to.z) / n) * 1.6 });
        particle("minecraft:huge_explosion_emitter", loc);
        sound(e, "mob.endermen.portal", 1.1);
        cd.set(part.id, t + 60);
      } else if (g.kind === "vent" && g.pair && part.data.role === "thief") {
        let sneak = false;
        try {
          sneak = part.isBot ? Math.random() < 0.02 : e.isSneaking;
        } catch {
          /* ignore */
        }
        if (!sneak) {
          if (!part.isBot && t % 20 === 0) actionbar(e, "§8[ベント] §7{SNEAK}（しゃがむ）で別の部屋のベントへ移動");
          continue;
        }
        teleport(e, { x: g.pair.x + 0.5, y: g.pair.y + 1.05, z: g.pair.z + 0.5 });
        sound(e, "random.door_close", 0.6);
        if (!part.isBot) actionbar(e, "§8ベントで移動した…");
        cd.set(part.id, t + 100);
      }
    }
  }
  // カメラから降りた人を元に戻す
  for (const id of [...game.cams.keys()]) {
    if (watching.has(id)) continue;
    const part = game.byId?.get(id);
    const e = part ? game.ent(part) : undefined;
    stopCamera(game, id, e);
  }
}

function jumpPad(part, e) {
  let v = { x: 0, z: 0 };
  try {
    v = part.isBot ? e.getVelocity() : e.getViewDirection();
  } catch {
    /* ignore */
  }
  const n = Math.hypot(v.x, v.z) || 1;
  if (part.isBot) {
    try {
      e.applyImpulse({ x: (v.x / n) * 0.45, y: 1.05, z: (v.z / n) * 0.45 });
    } catch {
      /* ignore */
    }
  } else {
    try {
      e.applyKnockback(v.x / n, v.z / n, 0.9, 1.0);
    } catch {
      /* ignore */
    }
  }
  sound(e, "mob.slime.big", 1.3);
  particle("minecraft:villager_happy", e.location);
}

function runCamera(game, part, e, g, t) {
  let st = game.cams.get(part.id);
  if (!st) {
    st = { i: -1, next: t };
    game.cams.set(part.id, st);
    sound(e, "random.click", 0.8);
  }
  if (t < st.next) return;
  st.i = (st.i + 1) % g.cams.length;
  st.next = t + 70;
  const c = g.cams[st.i];
  const f = (n) => n.toFixed(2);
  cmd(e, `camera @s set minecraft:free ease 0.35 in_out_sine pos ${f(c.view.x)} ${f(c.view.y)} ${f(c.view.z)} facing ${f(c.look.x)} ${f(c.look.y)} ${f(c.look.z)}`);
  actionbar(e, `§b§l監視カメラ ${c.n}/${g.cams.length} §r§7— モニター台から降りると戻る`);
}

export function stopCamera(game, id, e) {
  game.cams?.delete(id);
  if (valid(e)) cmd(e, "camera @s clear");
}

/** 試合終了時などに全員のカメラを戻す */
export function clearAllCameras(game) {
  for (const id of [...(game.cams?.keys() ?? [])]) {
    const part = game.byId?.get(id);
    stopCamera(game, id, part ? game.ent(part) : undefined);
  }
}
