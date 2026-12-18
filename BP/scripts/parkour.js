// =============================================================
//  Hub のアスレチック（パルクール）＋ 幻想的な飾り
//   1. 虹のらせん   : 噴水のまわりを回りながら空へ（かんたん）
//   2. 浮島めぐり   : 島の外に浮かぶ小島を渡る（ふつう）
//   3. ネオンの塔   : 1 マスの柱を登るらせん（むずかしい）
//  コースの形はここで計算し、建築とゲーム中の判定で同じデータを使う
// =============================================================
import { world } from "@minecraft/server";
import * as build from "./builder.js";
import { B, HUB } from "./config.js";
import { seeded, title, actionbar, sound, particle, teleport, msg } from "./util.js";
import { L, COURSE_DEG } from "./hublayout.js";
import { ISLANDS } from "./hubislands.js";

const { x: CX, z: CZ } = HUB.center;
const F = HUB.floorY;
const RAINBOW = [B.red, B.orange, B.yellow, B.lime, B.lightBlue, B.blue, B.purple, B.magenta];
const P = (a, r) => ({ x: CX + Math.round(Math.cos(a) * r), z: CZ + Math.round(Math.sin(a) * r) });

/** 木の帯に立つらせん階段（F+1〜F+8）→ トラックと外壁の上を通る橋（F+9） */
function exitSteps(angle, color, extra = 0) {
  const out = [];
  const c = P(angle, L.exitStairs);
  for (let k = 0; k < 8; k++) {
    const a = angle + ((k + 1) * Math.PI) / 4; // 最後の段が外側に来る
    out.push({ x: c.x + Math.round(Math.cos(a) * 2), y: F + 1 + k, z: c.z + Math.round(Math.sin(a) * 2), h: 0, ids: color });
  }
  const len = 13 + extra * 2;
  for (let i = 0; i <= len; i++) {
    const p = P(angle, L.track[0] + 2.5 + i);
    out.push({ x: p.x, y: F + 9, z: p.z, h: 0, ids: color, walk: true });
  }
  return out;
}

function makeCourses() {
  const list = [];

  // ---------- 1. 虹のらせん ----------
  {
    const steps = [];
    const cps = [];
    const N = 36;
    for (let i = 0; i < N; i++) {
      const a = (i / 16) * Math.PI * 2;
      const p = P(a, 7.5);
      const cp = i > 0 && i % 12 === 0;
      const s = { x: p.x, y: F + 1 + i, z: p.z, h: cp ? 1 : 0, ids: cp ? B.gold : RAINBOW[i % RAINBOW.length] };
      steps.push(s);
      if (cp) cps.push(s);
    }
    const sp = P(-Math.PI / 6, 7.5);
    list.push({
      id: "rainbow", name: "§d§l虹のらせん", diff: "§aかんたん",
      start: { x: sp.x, y: F, z: sp.z, h: 1 },
      steps, cps,
      finish: { x: CX, y: F + 37, z: CZ, h: 1 },
      goal: { x: CX, y: F + 37, z: CZ, r: 5, kind: "sky" },
    });
  }

  // ---------- 2. 浮島めぐり ----------
  // 島どうしの間隔は「実際の距離」で決める（Hub の大きさが変わっても跳ぶ距離は同じ）
  {
    const a0 = (COURSE_DEG.isles / 180) * Math.PI;
    const steps = exitSteps(a0, B.cherryPlanks);
    const cps = [];
    const rng = seeded(77);
    const R0 = L.rr + 5.5;
    let y = F + 9;
    let ang = a0 - 4.2 / R0; // 橋の先から少し離す
    for (let i = 0; i < 18; i++) {
      const r = R0 + Math.sin(i * 0.9) * 2;
      const p = P(ang, r);
      const cp = i > 0 && i % 6 === 0;
      const up = i % 2 === 1;
      if (up) y += 1;
      const s = { x: p.x, y, z: p.z, h: cp ? 1 : (rng() < 0.5 ? 1 : 0), ids: cp ? B.gold : B.grass, island: true };
      steps.push(s);
      if (cp) cps.push(s);
      // 次の島まで: 中心どうし 4.4（上る跳びは 4.0）→ すき間は 1〜2 マス
      ang -= (i % 2 === 0 ? 4.0 : 4.4) / r;
    }
    // ゴールの島（半径 6）は最後の島から 2 マスくらい先
    const last = steps[steps.length - 1];
    const lr = Math.hypot(last.x - CX, last.z - CZ);
    const end = P(Math.atan2(last.z - CZ, last.x - CX) - 9.5 / lr, lr);
    const sp = P(a0, L.courseStart);
    list.push({
      id: "isles", name: "§a§l浮島めぐり", diff: "§eふつう",
      start: { x: sp.x, y: F, z: sp.z, h: 1 },
      steps, cps,
      finish: { x: end.x, y: y + 1, z: end.z, h: 1 },
      goal: { x: end.x, y: y + 1, z: end.z, r: 6, kind: "garden" },
    });
  }

  // ---------- 3. ネオンの塔 ----------
  {
    const a0 = (COURSE_DEG.neon / 180) * Math.PI;
    const steps = exitSteps(a0, B.purpur, 2);
    const cps = [];
    const tc = P(a0, L.rr + 15);
    const neon = [B.lime, B.magenta, B.lightBlue, B.yellow];
    // 半径 4 の八角形（どの跳びも同じ距離になる）
    const OCT = [[4, 0], [3, 3], [0, 4], [-3, 3], [-4, 0], [-3, -3], [0, -4], [3, -3]];
    const ca = Math.cos(a0 + Math.PI), sa = Math.sin(a0 + Math.PI);
    const k0 = Math.round(((Math.atan2(sa, ca) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
    for (let i = 0; i < 26; i++) {
      const [ox, oz] = OCT[(k0 + i) % 8];
      const x = tc.x + ox, z = tc.z + oz;
      const cp = i > 0 && i % 9 === 0;
      const s = { x, y: F + 10 + i, z, h: cp ? 1 : 0, ids: cp ? B.gold : neon[i % neon.length], pillar: !cp };
      steps.push(s);
      if (cp) cps.push(s);
    }
    list.push({
      id: "neon", name: "§b§lネオンの塔", diff: "§cむずかしい",
      start: { x: P(a0, L.courseStart).x, y: F, z: P(a0, L.courseStart).z, h: 1 },
      steps, cps,
      finish: { x: tc.x, y: F + 36, z: tc.z, h: 1 },
      goal: { x: tc.x, y: F + 36, z: tc.z, r: 3, kind: "neon" },
    });
  }
  return list;
}

export const COURSES = makeCourses();

// =============================================================
//  建築
// =============================================================
function disc(cx, y, cz, r, ids) {
  for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
    for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) {
      if (dx * dx + dz * dz <= r * r + 0.5) build.set(cx + dx, y, cz + dz, ids);
    }
  }
}

function floatingIsland(x, y, z, r, top = B.grass) {
  disc(x, y, z, r, top);
  if (r >= 1) disc(x, y - 1, z, Math.max(0.5, r - 0.6), B.dirt);
  if (r >= 2) disc(x, y - 2, z, Math.max(0.5, r - 1.4), B.stone);
  build.set(x, y - Math.max(1, Math.floor(r)) - 1, z, B.glowstone);
}

function crystal(x, y, z, h = 4) {
  build.fill(x, y, z, x, y + h, z, B.amethyst);
  build.set(x + 1, y + 1, z, B.amethyst);
  build.set(x - 1, y + 2, z, B.amethyst);
  build.set(x, y + 1, z + 1, B.purpleGlass);
  build.set(x, y + h + 1, z, B.endRod);
}

function cherryTree(x, y, z) {
  build.fill(x, y, z, x, y + 4, z, B.cherryLog);
  build.fill(x - 2, y + 4, z - 2, x + 2, y + 5, z + 2, B.cherryLeaves);
  build.fill(x - 1, y + 6, z - 1, x + 1, y + 6, z + 1, B.cherryLeaves);
}

function buildGoal(g) {
  const { x, y, z, r } = g;
  if (g.kind === "sky") {
    disc(x, y - 1, z, r, B.calcite);
    disc(x, y - 1, z, r - 1.5, B.whiteGlass);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = x + Math.round(Math.cos(a) * (r - 0.5)), pz = z + Math.round(Math.sin(a) * (r - 0.5));
      build.set(px, y, pz, B.endRod);
    }
    build.set(x, y - 2, z, B.seaLantern);
  } else if (g.kind === "garden") {
    floatingIsland(x, y - 1, z, r);
    for (let dy = 2; dy <= 5; dy++) disc(x, y - 1 - dy, z, Math.max(0.6, r - dy * 1.2), B.stone);
    cherryTree(x + 3, y, z + 2);
    cherryTree(x - 3, y, z - 2);
    for (const [dx, dz] of [[2, -3], [-2, 3], [4, -1], [-4, 1]]) build.set(x + dx, y, z + dz, B.poppy);
    build.set(x, y, z + 4, B.lantern);
  } else {
    disc(x, y - 1, z, r, B.tinted);
    disc(x, y - 1, z, 1, B.seaLantern);
    for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) build.fill(x + dx, y, z + dz, x + dx, y + 2, z + dz, B.endRod);
    build.fill(x, F + 9, z, x, y - 2, z, B.purpleGlass);
  }
}

export function buildParkour() {
  for (const c of COURSES) {
    for (const s of c.steps) {
      if (s.island) floatingIsland(s.x, s.y, s.z, s.h ? 1.5 : 1, s.ids);
      else if (s.pillar) {
        build.set(s.x, s.y, s.z, s.ids);
        build.fill(s.x, s.y - 3, s.z, s.x, s.y - 1, s.z, B.purpleGlass);
      } else {
        build.fill(s.x - s.h, s.y, s.z - s.h, s.x + s.h, s.y, s.z + s.h, s.ids);
        if (s.h === 0 && !s.walk) build.fill(s.x, s.y, s.z, s.x + 1, s.y, s.z + 1, s.ids); // 2x2 で乗りやすく
      }
    }
    buildGoal(c.goal);
    build.set(c.finish.x, c.finish.y - 1, c.finish.z, B.diamond);
  }
  // 幻想的な飾り: 浮かぶクリスタルの小島・光るきのこ・島の下の光
  const rng = seeded(4242);
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * Math.PI * 2 + rng() * 0.3;
    const deg = ((a * 180) / Math.PI) % 360;
    if ((deg > 120 && deg < 235) || (deg > 32 && deg < 58)) continue; // コースの近くは空けておく
    if (ISLANDS.some((I) => Math.abs(((deg - I.deg + 540) % 360) - 180) < 12)) continue; // 島への橋の近くも
    const r = L.rr + 8 + rng() * 12;
    const x = CX + Math.round(Math.cos(a) * r), z = CZ + Math.round(Math.sin(a) * r);
    const y = F + 4 + Math.floor(rng() * 22);
    floatingIsland(x, y, z, 2 + rng() * 1.5, rng() < 0.5 ? B.moss : B.calcite);
    crystal(x, y + 1, z, 2 + Math.floor(rng() * 4));
  }
}

// =============================================================
//  ゲーム中の判定（Hub の 5 tick ごとの処理から呼ぶ）
// =============================================================
const on = (loc, b) => Math.abs(Math.floor(loc.x) - b.x) <= (b.h ?? 0) && Math.abs(Math.floor(loc.z) - b.z) <= (b.h ?? 0) &&
  Math.floor(loc.y - 0.3) === b.y;

const best = (pl, id) => {
  try {
    const v = pl.getDynamicProperty(`sm:pk:${id}`);
    return typeof v === "number" ? v : 0;
  } catch {
    return 0;
  }
};
const fmt = (ticks) => `${(ticks / 20).toFixed(2)}秒`;
let finishHook = null;
/** ゴールしたときに呼ぶ関数（ランキング用）。戻り値はランキングの順位(0 = 圏外) */
export function setFinishHook(fn) {
  finishHook = fn;
}

/** 最初の足場（らせん階段の 1 段目）に乗っているか */
const onFirst = (loc, c) => {
  const f = c.steps[0];
  return Math.hypot(loc.x - (f.x + 0.5), loc.z - (f.z + 0.5)) < 2.2 && loc.y >= f.y + 0.9 && loc.y < f.y + 2.2;
};

/** 戻り値 true = パルクール中（Hub の落下処理を任せる） */
export function tickParkour(pl, s, now) {
  const loc = pl.location;
  // 最初の足場に乗ったらスタート（準備の床は要らない）。途中で最初の足場に戻ったらタイマーをやり直す
  for (const c of COURSES) {
    if (!onFirst(loc, c)) continue;
    const same = s.pk && s.pk.id === c.id;
    if (!same || s.pk.cp < 0) {
      if (!same) {
        title(pl, c.name, `${c.diff} §7| §a§lGO!`, 30);
        sound(pl, "random.orb", 1.8);
      } else if (now - s.pk.t0 > 20) actionbar(pl, "§eタイマーをリセット §7— ここからスタート");
      s.pk = { id: c.id, cp: -1, t0: now, last: { x: c.steps[0].x + 0.5, y: c.steps[0].y + 1, z: c.steps[0].z + 0.5 } };
      return true;
    }
  }
  if (!s.pk) return false;
  const c = COURSES.find((x) => x.id === s.pk.id);
  c.cps.forEach((cp, i) => {
    if (i > s.pk.cp && on(loc, cp)) {
      s.pk.cp = i;
      s.pk.last = { x: cp.x + 0.5, y: cp.y + 1, z: cp.z + 0.5 };
      sound(pl, "random.levelup", 1.8, 0.6);
      title(pl, "", `§6チェックポイント ${i + 1}/${c.cps.length} §7(${fmt(now - s.pk.t0)})`, 25);
    }
  });
  if (on(loc, c.finish)) {
    const t = now - s.pk.t0;
    const b = best(pl, c.id);
    const record = !b || t < b;
    if (record) pl.setDynamicProperty(`sm:pk:${c.id}`, t);
    const rank = finishHook ? finishHook(c.id, pl.name, t, pl, !b) : 0;
    title(pl, "§6§lGOAL!", `${c.name} §f${fmt(t)}${record ? " §e★自己ベスト！" : ` §7(ベスト ${fmt(b)})`}${rank ? ` §6ランキング${rank}位` : ""}`, 60);
    msg(pl, `§6[パルクール] ${c.name} §fを §e${fmt(t)} §fでクリア！${record ? " §e★自己ベスト更新" : ""}`);
    sound(pl, "random.totem", 1.2, 0.8);
    particle("minecraft:totem_particle", loc);
    s.pk = null;
    return false;
  }
  // Hub の床（外壁の内側）に降りたら、テレポートせずにそのまま終了
  if (loc.y < F + 1.4 && Math.hypot(loc.x - CX, loc.z - CZ) < HUB.radius) {
    s.pk = null;
    actionbar(pl, `§7${c.name} §7をやめました`);
    return false;
  }
  // 島の外の奈落に落ちたときだけ、最後のチェックポイントへ戻す
  if (loc.y < Math.min(s.pk.last.y - 6, F - 1)) {
    teleport(pl, s.pk.last);
    sound(pl, "mob.endermen.portal", 1.3, 0.6);
    actionbar(pl, "§c落ちた！ §7チェックポイントからやり直し");
    return true;
  }
  if (now % 10 === 0) actionbar(pl, `${c.name} §f${fmt(now - s.pk.t0)} §7| CP ${s.pk.cp + 1}/${c.cps.length}`);
  return true;
}

/** そのコースのスタートの手前（床の上・最初の足場から 3 マス以上はなれた所）。踏むまでタイマーは動かない */
export function startFront(c) {
  return { x: c.start.x + 0.5, y: F + 1, z: c.start.z + 0.5 };
}

/** アイテムでやめる: そのコースのスタートの手前へ戻す（Hub の初期位置には飛ばさない） */
export function quitParkour(pl, s) {
  const c = s.pk && COURSES.find((x) => x.id === s.pk.id);
  s.pk = null;
  if (c) {
    const f = c.steps[0];
    teleport(pl, startFront(c), { x: f.x + 0.5, y: f.y + 1.6, z: f.z + 0.5 });
  } else teleport(pl, HUB.spawn, HUB.look);
  sound(pl, "mob.endermen.portal", 1.2, 0.6);
  actionbar(pl, `§7${c ? c.name : "アスレチック"} §7をやめました`);
}

export function parkourLine(s, now) {
  if (!s.pk) return null;
  const c = COURSES.find((x) => x.id === s.pk.id);
  return `§bパルクール ${c.name} §f${fmt(now - s.pk.t0)}`;
}

/** たまに光の粒を舞わせる */
export function hubAmbience(now) {
  if (now % 20) return;
  for (const c of COURSES) particle("minecraft:endrod", { x: c.goal.x + 0.5, y: c.goal.y + 1.5, z: c.goal.z + 0.5 });
  particle("minecraft:endrod", { x: CX + 0.5 + Math.sin(now / 40) * 7, y: F + 4 + ((now / 20) % 30), z: CZ + 0.5 + Math.cos(now / 40) * 7 });
  void world;
}
