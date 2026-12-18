// =============================================================
//  Hub のトリック（スクリプトで動くしかけ）
//   ・大砲      : 赤い台に乗ると、Hub の反対側の大砲まで放物線を描いて飛んでいく
//   ・月面ドーム : 中ではふわふわ大ジャンプ
//   ・ワープゲート: 輪をくぐると、もう一つのゲートへ
//   ・的当て    : 台に乗ると 30 秒チャレンジ（雪玉で的をねらう。動く的は 3 点）
//   ・空中庭園   : 光の柱に入ると空の島まで上がる。島から飛び降りるとゆっくり落ちる
//   ・ピアノの床 : 歩くと鍵盤の音が鳴る
//   ・トランポリン: 真ん中のスライムに乗ると真上に大ジャンプ
// =============================================================
import { world, system } from "@minecraft/server";
import * as build from "./builder.js";
import { B, HUB } from "./config.js";
import { session } from "./state.js";
import { giveHubItems } from "./hub.js";
import { tickIslands, tickIslandWorld } from "./hubislands.js";
import { CX, CZ, F, TRICKS, SKY_Y, AREAS, rad } from "./hublayout.js";
import {
  allPlayers, teleport, effect, sound, particle, title, actionbar, makeItem, giveItem, takeAll, perm, getBlock, valid, msg,
} from "./util.js";

const TARGET = ["minecraft:target", "minecraft:hay_block"];
/** 的当ての雪玉を入れるスロット（0/4/8 は Hub のメニュー・乗り物・プロフィール） */
const RANGE_SLOT = 2;

/** ステーションの向き: t = 接線方向（時計回り）, r = 外向き */
function frame(st) {
  const a = rad(st.deg);
  const r = { x: Math.cos(a), z: Math.sin(a) };
  const t = { x: -Math.sin(a), z: Math.cos(a) };
  const at = (ti, ri) => ({ x: Math.round(st.x + t.x * ti + r.x * ri), z: Math.round(st.z + t.z * ti + r.z * ri) });
  const local = (x, z) => {
    const dx = x - st.x - 0.5, dz = z - st.z - 0.5;
    return { t: dx * t.x + dz * t.z, r: dx * r.x + dz * r.z };
  };
  return { r, t, at, local };
}

function disc(x, y, z, rr, ids) {
  const n = Math.ceil(rr);
  for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
    const d = Math.hypot(dx, dz);
    if (d > rr + 0.45) continue;
    const v = typeof ids === "function" ? ids(dx, dz, d) : ids;
    if (v) build.set(x + dx, y, z + dz, v);
  }
}

// ---------- 的当ての的（固定 5 つ＋動く的 1 つ） ----------
const RANGE = (() => {
  const f = frame(TRICKS.range);
  const fixed = [[7, -3, 2], [9, 2, 4], [11, -1, 6], [13, 3, 3], [15, -2, 5]].map(([ti, ri, h]) => ({ ...f.at(ti, ri), y: F + h }));
  const rail = [];
  for (let k = -4; k <= 4; k++) rail.push({ ...f.at(12, k), y: F + 8 });
  return { f, fixed, rail, booth: f.at(0, 0) };
})();

// =============================================================
//  建築（Hub の建築の最後に呼ぶ）
// =============================================================
export function buildHubTricks() {
  // ---- 大砲 ----
  for (const st of [TRICKS.cannonA, TRICKS.cannonB]) {
    const f = frame(st);
    disc(st.x, F, st.z, 4.5, (dx, dz, d) => (d > 3.5 ? B.black : B.gray));
    // 台（乗ると発射）
    for (let ti = -1; ti <= 1; ti++) for (let ri = -1; ri <= 1; ri++) {
      const p = f.at(ti, ri);
      build.set(p.x, F, p.z, B.red);
    }
    const c = f.at(0, 0);
    build.set(c.x, F, c.z, B.redstoneLamp);
    // 砲身（外側に置いた斜めの筒。飛ぶ方向＝広場の向こうを向く飾り）
    for (let k = 0; k < 5; k++) {
      const p = f.at(0, 4 - k * 0.5);
      build.fill(p.x, F + 1 + k, p.z, p.x, F + 1 + k, p.z, B.black);
    }
    { const p = f.at(0, 4); build.set(p.x, F + 1, p.z, B.black); }
    for (const side of [-2, 2]) {
      const p = f.at(side, 3);
      build.fill(p.x, F + 1, p.z, p.x, F + 2, p.z, B.iron);
    }
  }
  // ---- 月面ドーム ----
  {
    const st = TRICKS.moon, R = 8;
    disc(st.x, F, st.z, R, (dx, dz, d) => ((dx * 7 + dz * 3) % 11 === 0 ? B.smoothStone : B.endStone));
    for (let dy = 1; dy <= R; dy++) {
      disc(st.x, F + dy, st.z, R, (dx, dz, d) => {
        const r3 = Math.hypot(d, dy);
        return r3 <= R + 0.5 && r3 > R - 0.6 ? (dy % 3 ? B.whiteGlass : B.lbGlass) : null;
      });
    }
    // 入口（広場側）
    const f = frame(st);
    for (let ti = -1; ti <= 1; ti++) for (const ri of [-R, -R + 1, -R + 2]) {
      const p = f.at(ti, ri);
      build.fill(p.x, F + 1, p.z, p.x, F + 3, p.z, B.air);
    }
    for (const [dx, dz] of [[3, 2], [-2, -4], [-4, 3]]) disc(st.x + dx, F, st.z + dz, 1.5, () => B.black);
    build.set(st.x, F + R + 1, st.z, B.froglight);
  }
  // ---- ワープゲート（縦の輪） ----
  for (const st of [TRICKS.portalA, TRICKS.portalB]) {
    const f = frame(st);
    disc(st.x, F, st.z, 4.5, (dx, dz, d) => (d > 3.6 ? B.purpur : B.obsidian));
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      const ti = Math.cos(a) * 2.6, h = 2.6 + Math.sin(a) * 2.6;
      const p = f.at(ti, 0);
      build.set(p.x, F + Math.round(h), p.z, k % 5 ? B.purpleGlass : B.cryingObsidian); // 下の端は床に埋める（くぐれる）
    }
  }
  // ---- 的当て ----
  {
    const st = TRICKS.range, f = RANGE.f;
    disc(st.x, F, st.z, 3, (dx, dz, d) => (d > 2.2 ? B.orange : B.yellow));
    build.set(RANGE.booth.x, F, RANGE.booth.z, B.seaLantern);
    for (const t of RANGE.fixed) {
      build.fill(t.x, F + 1, t.z, t.x, t.y - 1, t.z, B.oakFence);
      build.set(t.x, t.y, t.z, TARGET);
    }
    // 動く的のレール
    for (const p of RANGE.rail) build.set(p.x, p.y - 1, p.z, B.ironBars);
    const a = RANGE.rail[0], b = RANGE.rail[RANGE.rail.length - 1];
    build.fill(a.x, F + 1, a.z, a.x, F + 7, a.z, B.iron);
    build.fill(b.x, F + 1, b.z, b.x, F + 7, b.z, B.iron);
    void f;
  }
  // ---- 空中庭園（光の柱で上がる） ----
  {
    const st = TRICKS.sky;
    disc(st.x, F, st.z, 2.5, (dx, dz, d) => (d > 1.6 ? B.lbGlass : B.seaLantern));
    const Y = SKY_Y;
    disc(st.x, Y, st.z, 9, (dx, dz, d) => (d > 8.2 ? B.moss : B.grass));
    disc(st.x, Y - 1, st.z, 8.4, () => B.dirt);
    for (let k = 2; k <= 6; k++) disc(st.x, Y - k, st.z, Math.max(0.6, 8 - k * 1.5), () => B.stone);
    // 柱が通るところは空けておく（島の下のでっぱりも残さない）
    build.fill(st.x - 1, Y - 9, st.z - 1, st.x + 1, Y, st.z + 1, B.air);
    disc(st.x, Y, st.z, 1.5, () => B.lbGlass);
    for (const [dx, dz] of [[5, 3], [-5, -3], [3, -5]]) {
      build.fill(st.x + dx, Y + 1, st.z + dz, st.x + dx, Y + 4, st.z + dz, B.cherryLog);
      build.fill(st.x + dx - 2, Y + 4, st.z + dz - 2, st.x + dx + 2, Y + 5, st.z + dz + 2, B.cherryLeaves);
      build.fill(st.x + dx - 1, Y + 6, st.z + dz - 1, st.x + dx + 1, Y + 6, st.z + dz + 1, B.cherryLeaves);
    }
    for (const [dx, dz] of [[-6, 2], [2, 6], [6, -2], [-3, 5]]) build.set(st.x + dx, Y + 1, st.z + dz, B.poppy);
    for (const [dx, dz] of [[0, 7], [0, -7], [7, 0], [-7, 0]]) {
      build.fill(st.x + dx, Y + 1, st.z + dz, st.x + dx, Y + 2, st.z + dz, B.oakFence);
      build.set(st.x + dx, Y + 3, st.z + dz, B.lantern);
    }
  }
  // ---- ピアノの床 ----
  {
    const f = frame(TRICKS.piano);
    for (let k = 0; k < 15; k++) {
      for (let w = 0; w < 2; w++) {
        for (let ri = -2; ri <= 2; ri++) {
          const p = f.at(-15 + k * 2 + w, ri);
          build.set(p.x, F, p.z, ri === -2 ? B.black : k % 2 ? B.lightGray : B.white);
        }
      }
    }
  }
}

// =============================================================
//  動き（毎 tick）  ※トランポリンはしゃがむと止まれる
// =============================================================
const PIANO = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24].map((s) => 2 ** ((s - 12) / 12));
let tick = 0;
let mover = 0;

function onGround(pl) {
  try {
    return pl.isOnGround;
  } catch {
    return false;
  }
}

function startFlight(pl, s, from, to) {
  const a = { x: pl.location.x, y: pl.location.y, z: pl.location.z };
  const H = 46;
  flyPath(pl, s, (u) => ({ x: a.x + (to.x - a.x) * u, y: a.y + (to.y - a.y) * u + 4 * H * u * (1 - u), z: a.z + (to.z - a.z) * u }), 70);
  sound(pl, "random.explode", 1.2, 0.8);
  particle("minecraft:huge_explosion_emitter", pl.location);
  title(pl, "§c§l発射！", "", 20);
  void from;
}

/**
 * 決まった道すじ path(u) (u=0→1) を T tick かけて飛ぶ。
 * 速度（ノックバック）で動かすので、飛んでいる間も自由に視点を動かせる。
 * 道すじから大きくずれたときだけ、向きを変えないテレポートで戻す。
 */
export function flyPath(pl, s, path, T, opts = {}) {
  s.fly = { path, T, t: 0, trail: opts.trail ?? "minecraft:basic_flame_particle", end: opts.end ?? null, cd: opts.cd ?? 60 };
}

function tickFlight(pl, s) {
  const f = s.fly;
  if (!f.path) {
    s.fly = null;
    return;
  }
  f.t++;
  const u = Math.min(1, f.t / f.T);
  const want = f.path(u);
  const next = f.path(Math.min(1, (f.t + 1) / f.T));
  const cur = pl.location;
  const err = Math.hypot(want.x - cur.x, want.y - cur.y, want.z - cur.z);
  if (err > 2.5) teleport(pl, want); // 向きはそのまま（視点は動かせる）
  const from = err > 2.5 ? want : cur;
  const vx = next.x - from.x, vy = next.y - from.y, vz = next.z - from.z;
  const h = Math.hypot(vx, vz);
  try {
    if (u < 1) pl.applyKnockback(h > 1e-4 ? vx / h : 0, h > 1e-4 ? vz / h : 0, h, vy);
  } catch {
    /* ignore */
  }
  if (f.trail && f.t % 3 === 0) particle(f.trail, cur);
  if (u >= 1) {
    s.fly = null;
    s.trickCd = tick + f.cd;
    teleport(pl, f.path(1)); // 着地点でぴたっと止める（向きはそのまま）
    effect(pl, "slow_falling", 30, 0);
    sound(pl, "random.pop", 0.8);
    f.end?.(pl, s);
  }
}

function landingOf(st) {
  const f = frame(st);
  const p = f.at(0, -6);
  return { x: p.x + 0.5, y: F + 1, z: p.z + 0.5 };
}

function rangeTargets() {
  const m = RANGE.rail[Math.abs(((mover + 8) % 16) - 8)];
  return [...RANGE.fixed.map((t) => ({ ...t, pts: 1 })), { ...m, pts: 3 }];
}

function endRange(pl, s, why) {
  const r = s.range;
  s.range = null;
  s.rangeWait = true; // 一度台から降りるまで次は始めない
  takeAll(pl, "minecraft:snowball");
  if (!s.pk) giveHubItems(pl); // 念のため Hub のアイテム（乗り物など）を配り直す
  let best = 0;
  try {
    best = pl.getDynamicProperty("sm:range_best") ?? 0;
  } catch {
    /* ignore */
  }
  const rec = r.score > best;
  if (rec) pl.setDynamicProperty("sm:range_best", r.score);
  title(pl, `§e§l${r.score}点`, `${why} ${rec ? "§6★自己ベスト！" : `§7(ベスト ${best}点)`}`, 50);
  sound(pl, rec ? "random.levelup" : "note.pling", 1);
  if (rec && r.score >= 10) msg(pl, `§e[的当て] §fベスト更新 §e${r.score}点！`);
}

function tickPlayer(pl, s) {
  if (s.fly) return tickFlight(pl, s);
  const loc = pl.location;
  const ground = onGround(pl);
  const ready = (s.trickCd ?? 0) <= tick;
  let riding = false;
  try {
    riding = !!pl.getComponent("minecraft:riding")?.entityRidingOn;
  } catch {
    /* ignore */
  }
  if (riding) return;

  // Hub の外の島
  tickIslands(pl, s, tick, ground, flyPath);
  if (s.fly) return;

  // 大砲
  if (ready && ground && !s.pk) {
    for (const [a, b] of [[TRICKS.cannonA, TRICKS.cannonB], [TRICKS.cannonB, TRICKS.cannonA]]) {
      const l = frame(a).local(loc.x, loc.z);
      if (Math.abs(l.t) <= 1.6 && Math.abs(l.r) <= 1.6 && loc.y < F + 1.5) {
        startFlight(pl, s, a, landingOf(b));
        return;
      }
    }
  }
  // ワープゲート（輪の真ん中をくぐる）
  if (ready) {
    for (const [a, b] of [[TRICKS.portalA, TRICKS.portalB], [TRICKS.portalB, TRICKS.portalA]]) {
      const l = frame(a).local(loc.x, loc.z);
      if (Math.abs(l.t) <= 1.8 && Math.abs(l.r) <= 0.7 && loc.y < F + 4.5) {
        const dst = landingOf(b);
        teleport(pl, dst, { x: CX + 0.5, y: F + 1, z: CZ + 0.5 });
        s.trickCd = tick + 40;
        sound(pl, "mob.endermen.portal", 1.1);
        for (let k = 0; k < 6; k++) particle("minecraft:endrod", { x: dst.x + Math.random() - 0.5, y: dst.y + k * 0.4, z: dst.z + Math.random() - 0.5 });
        return;
      }
    }
  }
  // 月面ドーム
  if (tick % 10 === 0) {
    const m = TRICKS.moon;
    if (Math.hypot(loc.x - m.x - 0.5, loc.z - m.z - 0.5) < 7.2 && loc.y < F + 9) {
      effect(pl, "jump_boost", 30, 3);
      effect(pl, "slow_falling", 30, 0);
    }
  }
  // 空中庭園エレベーター
  {
    const st = TRICKS.sky;
    const d = Math.hypot(loc.x - st.x - 0.5, loc.z - st.z - 0.5);
    if (d < 1.7 && loc.y < SKY_Y - 5) {
      if (tick % 4 === 0) effect(pl, "levitation", 8, 9);
      if (tick % 6 === 0) particle("minecraft:endrod", { x: loc.x, y: loc.y + 0.5, z: loc.z });
    } else if (d < 2.5 && loc.y >= SKY_Y - 5 && loc.y < SKY_Y) {
      try {
        pl.removeEffect("levitation");
      } catch {
        /* ignore */
      }
      teleport(pl, { x: st.x + 0.5 + 3, y: SKY_Y + 1, z: st.z + 0.5 }, { x: CX, y: SKY_Y, z: CZ });
      title(pl, "§b§l空中庭園", "§7飛び降りるとゆっくり落ちるよ", 40);
      sound(pl, "random.levelup", 1.5);
    }
    // 島から飛び降りた → ゆっくり落下
    if (d < 16 && loc.y > F + 4 && loc.y < SKY_Y && !ground && tick % 5 === 0) {
      let vy = 0;
      try {
        vy = pl.getVelocity().y;
      } catch {
        /* ignore */
      }
      if (vy < -0.3) effect(pl, "slow_falling", 40, 0);
    }
  }
  // トランポリン（真ん中のスライム 7x7 で真上に大ジャンプ）
  {
    const t = AREAS.trampoline;
    let sneak = false;
    try {
      sneak = pl.isSneaking;
    } catch {
      /* ignore */
    }
    if (ready && ground && !sneak && Math.abs(loc.x - t.x - 0.5) <= 3.4 && Math.abs(loc.z - t.z - 0.5) <= 3.4 && loc.y < F + 1.3) {
      try {
        pl.applyKnockback(0, 1, 0, 2.6);
      } catch {
        /* ignore */
      }
      s.trickCd = tick + 12;
      sound(pl, "mob.slime.big", 0.6);
      particle("minecraft:knockback_roar_particle", loc);
    }
  }
  // ピアノの床
  {
    const l = frame(TRICKS.piano).local(loc.x, loc.z);
    let key = null;
    if (ground && Math.abs(l.r) <= 2.5 && l.t >= -15 && l.t < 15 && loc.y < F + 1.5) key = Math.min(14, Math.floor((l.t + 15) / 2));
    if (key !== null && key !== s.pianoKey) {
      for (const p of allPlayers()) {
        if (Math.hypot(p.location.x - loc.x, p.location.z - loc.z) < 24) sound(p, "note.harp", PIANO[key], 1);
      }
      particle("minecraft:note_particle", { x: loc.x, y: loc.y + 2.1, z: loc.z });
    }
    s.pianoKey = key;
  }
  // 的当て
  {
    const b = RANGE.booth;
    const inBooth = Math.abs(loc.x - b.x - 0.5) <= 1.6 && Math.abs(loc.z - b.z - 0.5) <= 1.6 && loc.y < F + 2;
    if (!inBooth) s.rangeWait = false;
    if (!s.range && inBooth && ready && !s.rangeWait) {
      s.range = { score: 0, until: tick + 20 * 30 };
      takeAll(pl, "minecraft:snowball");
      giveItem(pl, RANGE_SLOT, makeItem("minecraft:snowball", "§e的当ての雪玉 §7(的に投げる)", [], null, 16));
      title(pl, "§e§l的当てチャレンジ", "§730秒で的をねらえ！ §6動く的は3点", 40);
      sound(pl, "note.pling", 1.2);
    } else if (s.range) {
      const far = Math.hypot(loc.x - b.x - 0.5, loc.z - b.z - 0.5) > 5;
      if (tick >= s.range.until) endRange(pl, s, "§7時間切れ！");
      else if (far) endRange(pl, s, "§7台から離れたので終了");
      else {
        if (tick % 10 === 0) actionbar(pl, `§e的当て §f${s.range.score}点 §7| 残り ${Math.ceil((s.range.until - tick) / 20)}秒`);
        if (tick % 40 === 0 && takeAll(pl, "minecraft:snowball") >= 0) giveItem(pl, RANGE_SLOT, makeItem("minecraft:snowball", "§e的当ての雪玉 §7(的に投げる)", [], null, 16));
      }
    }
  }
}

/** Hub を出る（ゲームに行く）ときの後片付け */
export function resetTricks(pl) {
  const s = session(pl);
  s.fly = null;
  if (s.range) {
    s.range = null;
    takeAll(pl, "minecraft:snowball");
  }
}

function moveTarget() {
  const prev = RANGE.rail[Math.abs(((mover + 8) % 16) - 8)];
  mover++;
  const next = RANGE.rail[Math.abs(((mover + 8) % 16) - 8)];
  const a = getBlock(prev.x, prev.y, prev.z), b = getBlock(next.x, next.y, next.z);
  try {
    if (a && perm(B.air)) a.setPermutation(perm(B.air).perm);
    if (b && perm(TARGET)) b.setPermutation(perm(TARGET).perm);
  } catch {
    /* ignore */
  }
}

system.runInterval(() => {
  tick++;
  let anyone = false;
  for (const pl of allPlayers()) {
    const s = session(pl);
    if (s.mode !== "hub" || s.jailed) {
      if (s.fly || s.range) resetTricks(pl);
      continue;
    }
    anyone = true;
    try {
      tickPlayer(pl, s);
    } catch {
      /* ignore */
    }
  }
  if (anyone && tick % 10 === 0) moveTarget();
  if (anyone && tick % 20 === 0) tickIslandWorld(tick);
  if (anyone && tick % 20 === 0) {
    // 光の柱・ゲートの演出
    const st = TRICKS.sky;
    for (let y = 1; y < SKY_Y - F - 4; y += 4) particle("minecraft:endrod", { x: st.x + 0.5, y: F + y + ((tick / 20) % 4), z: st.z + 0.5 });
    for (const p of [TRICKS.portalA, TRICKS.portalB]) particle("minecraft:endrod", { x: p.x + 0.5, y: F + 3.6, z: p.z + 0.5 });
  }
}, 1);

// 的当て: 雪玉が的に当たった
world.afterEvents.projectileHitBlock.subscribe((ev) => {
  const pl = ev.source;
  if (!pl || pl.typeId !== "minecraft:player" || !valid(pl)) return;
  const s = session(pl);
  if (s.mode !== "hub" || !s.range) return;
  let loc;
  try {
    loc = ev.getBlockHit().block.location;
  } catch {
    return;
  }
  const t = rangeTargets().find((q) => q.x === loc.x && q.y === loc.y && q.z === loc.z);
  if (!t) return;
  s.range.score += t.pts;
  sound(pl, t.pts > 1 ? "random.levelup" : "random.orb", 1.4);
  particle("minecraft:totem_particle", { x: loc.x + 0.5, y: loc.y + 0.8, z: loc.z + 0.5 });
  actionbar(pl, `§a命中！ §e+${t.pts} §7(${s.range.score}点)`);
});

/** Hub に浮かぶ文字 */
export function trickTexts() {
  return Object.values(TRICKS).map((t) => ({ loc: { x: t.x + 0.5, y: F + (t === TRICKS.moon ? 10.5 : t === TRICKS.sky ? 5 : 6.5), z: t.z + 0.5 }, text: `§l${t.name}` }))
    .concat([{ loc: { x: TRICKS.sky.x + 0.5, y: SKY_Y + 4, z: TRICKS.sky.z + 0.5 }, text: "§b§l空中庭園\n§r§7飛び降りるとゆっくり落ちる" }]);
}
void HUB;
