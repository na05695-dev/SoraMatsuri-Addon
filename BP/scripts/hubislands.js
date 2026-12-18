// =============================================================
//  Hub の外の 4 つの島（外壁の門から橋でつながっている）
//   ・おまつり島   : 打ち上げ花火台 / 太鼓 / くじ引き / スピードロード / やぐらジャンプ
//   ・ジャンプの島 : ボヨンボヨン広場 / ジップライン / 上昇気流の塔 / スキージャンプ台
//   ・ふしぎの島   : 色かわり床 / ワープの扉 / 反重力ドーム / 氷のスケートリンク
//   ・スカイ遊園地 : ロケット発射台 / 大ブランコ / メリーゴーランド / 巨大トランポリン
//  島は試合のマップと同じように、裏で 1 つずつ建築する（ticking area を一時的に借りる）
// =============================================================
import * as build from "./builder.js";
import { B } from "./config.js";
import { CX, CZ, F, L, rad } from "./hublayout.js";
import { effect, sound, particle, title, actionbar, teleport, perm, getBlock, pick } from "./util.js";

/** 島の中心までの距離と島の半径 */
export const ISLE_D = 178;
export const ISLE_R = 36;
const BRIDGE_IN = L.rr - 3; // 橋は外壁の少し内側から
const BRIDGE_OUT = ISLE_D - ISLE_R + 2;
const BRIDGE_W = 2; // 道の半分の幅

const DEFS = [
  { id: "fes", deg: 90, name: "§c§lおまつり島", sub: "花火・太鼓・くじ引き・やぐら", floor: [B.oakPlanks, B.birchPlanks], rim: B.redNetherBricks, plaza: B.redWool, accent: B.red },
  { id: "jump", deg: 135, name: "§a§lジャンプの島", sub: "ボヨンボヨン・ジップライン・上昇気流", floor: [B.grass, B.moss], rim: B.oakLog, plaza: B.lime, accent: B.lime },
  { id: "myst", deg: 270, name: "§d§lふしぎの島", sub: "色かわり床・ワープの扉・反重力", floor: [B.purpur, B.endStone], rim: B.obsidian, plaza: B.purple, accent: B.magenta },
  { id: "park", deg: 315, name: "§b§lスカイ遊園地", sub: "ロケット・ブランコ・メリーゴーランド", floor: [B.white, B.lightBlue], rim: B.quartzBricks, plaza: B.cyan, accent: B.lightBlue },
];

/** 島ごとの座標の変換（u = 横方向, v = Hub から外へ向かう方向。v<0 が橋の側） */
function frameOf(deg) {
  const a = rad(deg);
  const r = { x: Math.cos(a), z: Math.sin(a) };
  const t = { x: -Math.sin(a), z: Math.cos(a) };
  const c = { x: CX + Math.round(r.x * ISLE_D), z: CZ + Math.round(r.z * ISLE_D) };
  const at = (u, v) => ({ x: Math.round(c.x + t.x * u + r.x * v), z: Math.round(c.z + t.z * u + r.z * v) });
  const atf = (u, v) => ({ x: c.x + 0.5 + t.x * u + r.x * v, z: c.z + 0.5 + t.z * u + r.z * v });
  const local = (x, z) => {
    const dx = x - c.x - 0.5, dz = z - c.z - 0.5;
    return { u: dx * t.x + dz * t.z, v: dx * r.x + dz * r.z };
  };
  return { r, t, c, at, atf, local };
}

export const ISLANDS = DEFS.map((d) => {
  const f = frameOf(d.deg);
  // 建築用の範囲（橋の付け根から島の外側まで）
  const zc = { x: CX + Math.round(f.r.x * 160), z: CZ + Math.round(f.r.z * 160) };
  return { ...d, f, center: { x: f.c.x, y: F + 1, z: f.c.z }, zone: { id: `isle_${d.id}`, name: d.name, center: { x: zc.x, y: F + 1, z: zc.z }, floorY: F, half: 62 } };
});
/** 建築の範囲（maps.js の順次建築で使う） */
export const ISLAND_ZONES = Object.fromEntries(ISLANDS.map((i) => [i.zone.id, { ...i.zone, type: "isle", isle: i.id }]));

// ---------- トリックの位置（u, v） ----------
const T = {
  fes: { fw: [-18, -8], taiko: [18, -8], lot: [-15, 16], tower: [15, 19], pad: [15, 10], road: 27 },
  jump: { bounce: [-16, -6], zipA: [17, -12], zipPad: [17, -20], zipB: [-8, 25], updraft: [-15, 16], ski: [16, 14] },
  myst: { color: [-16, -5], doors: [16, -5], dome: [-14, 18], ice: [15, 18] },
  park: { rocket: [-16, -6], swing: [17, -6], merry: [-14, 18], tramp: [15, 18] },
};
const ROCKET_H = 58;
/** 太鼓とワープの扉の位置（建築と動きで共通） */
const taikoPts = (f) => [0, 1, 2, 3, 4].map((k) => f.at(T.fes.taiko[0] - 6 + k * 3, T.fes.taiko[1] + (k % 2 ? 2 : 0)));
const doorPts = (f) => [[-5, -5], [5, -5], [5, 5], [-5, 5]].map(([du, dv]) => f.at(T.myst.doors[0] + du, T.myst.doors[1] + dv));
const ZIP_TOP = F + 18;
const UPDRAFT_TOP = F + 30;
const SWING = { pivot: 12, len: 10.5 };

/** 地点が島の上か橋の上か（Hub の外に出た判定に使う） */
export function islandAt(loc) {
  for (const I of ISLANDS) {
    const l = I.f.local(loc.x, loc.z);
    if (Math.hypot(l.u, l.v) < ISLE_R - 0.3) return I;
    const rr = ISLE_D + l.v; // Hub の中心からの距離
    if (Math.abs(l.u) <= BRIDGE_W + 0.6 && rr >= BRIDGE_IN && rr <= BRIDGE_OUT + 1) return I;
  }
  return null;
}

// =============================================================
//  建築
// =============================================================
function discAt(cx, y, cz, r, fn) {
  const n = Math.ceil(r);
  for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
    const d = Math.hypot(dx, dz);
    if (d > r + 0.45) continue;
    const ids = typeof fn === "function" ? fn(dx, dz, d) : fn;
    if (ids) build.set(cx + dx, y, cz + dz, ids);
  }
}
/** 円を横一列の fill で埋める（大きい円用） */
function discFill(cx, y1, y2, cz, r, ids) {
  for (let dz = -Math.floor(r); dz <= Math.floor(r); dz++) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - dz * dz)));
    build.fill(cx - w, y1, cz + dz, cx + w, y2, cz + dz, ids);
  }
}

/** 外壁の門（Hub の建築の最後にも呼ぶ。Hub を作り直しても門がふさがらないように） */
export function carveIslandGates() {
  for (const I of ISLANDS) {
    const f = I.f;
    for (let rr = L.track[1] + 0.5; rr <= L.rr + 3; rr += 0.5) {
      for (let u = -BRIDGE_W - 1; u <= BRIDGE_W + 1; u += 0.5) {
        const p = f.at(u, rr - ISLE_D);
        build.fill(p.x, F + 1, p.z, p.x, F + 8, p.z, B.air);
        build.set(p.x, F, p.z, Math.abs(u) <= BRIDGE_W ? (Math.round(rr) % 2 ? B.white : B.lightGray) : B.quartzBricks);
      }
    }
    // 門の柱とアーチ
    for (const s of [-1, 1]) {
      const p = f.at(s * (BRIDGE_W + 2), L.rr - ISLE_D);
      build.fill(p.x, F, p.z, p.x, F + 7, p.z, I.rim);
      build.set(p.x, F + 8, p.z, B.seaLantern);
    }
    for (let u = -BRIDGE_W - 2; u <= BRIDGE_W + 2; u += 0.5) {
      const p = f.at(u, L.rr - ISLE_D);
      build.set(p.x, F + 7, p.z, I.rim);
    }
  }
}

/** 島 1 つの建築（maps.js から呼ぶ） */
export function buildIsland(id) {
  const I = ISLANDS.find((q) => q.id === id || q.zone.id === id);
  if (!I) return;
  const { f } = I;
  const { x: cx, z: cz } = f.c;
  const R = ISLE_R;
  discFill(cx, F - 16, F + 64, cz, R + 4, B.air);
  // 島の下の岩（だんだん細く）と雲
  for (let dy = 1; dy <= 14; dy++) discFill(cx, F - dy, F - dy, cz, Math.max(2, R - 1 - dy * dy * 0.18), dy < 3 ? B.dirt : B.stone);
  for (let dz = -(R + 6); dz <= R + 6; dz++) {
    const wo = Math.floor(Math.sqrt(Math.max(0, (R + 6) ** 2 - dz * dz)));
    const wi = Math.abs(dz) < R - 4 ? Math.ceil(Math.sqrt((R - 4) ** 2 - dz * dz)) : -1;
    if (wi < 0) build.fill(cx - wo, F - 8, cz + dz, cx + wo, F - 8, cz + dz, B.whiteWool);
    else if (wo >= wi) {
      build.fill(cx - wo, F - 8, cz + dz, cx - wi, F - 8, cz + dz, B.whiteWool);
      build.fill(cx + wi, F - 8, cz + dz, cx + wo, F - 8, cz + dz, B.whiteWool);
    }
  }
  // 床
  discAt(cx, F, cz, R, (dx, dz, d) => {
    if (d > R - 1.2) return I.rim;
    if (d < 5) return d < 1.5 ? B.seaLantern : I.plaza;
    return I.floor[(Math.floor(d / 3) + (Math.floor(Math.atan2(dz, dx) / (Math.PI / 8)) & 1)) % 2];
  });
  // ふちの柵と見えない壁（橋の所は空ける）
  discAt(cx, F + 1, cz, R, (dx, dz, d) => {
    if (d <= R - 1.2) return null;
    const l = f.local(cx + dx, cz + dz);
    if (l.v < 0 && Math.abs(l.u) <= BRIDGE_W + 0.6) return null;
    build.fill(cx + dx, F + 2, cz + dz, cx + dx, F + 7, cz + dz, B.barrier);
    return (dx + dz) % 6 === 0 ? B.lantern : B.oakFence;
  });
  // 橋（板・手すり・街灯）
  for (let rr = BRIDGE_IN; rr <= BRIDGE_OUT + 1; rr += 0.5) {
    const v = rr - ISLE_D;
    for (let u = -BRIDGE_W - 1; u <= BRIDGE_W + 1; u += 0.5) {
      const p = f.at(u, v);
      const edge = Math.abs(u) > BRIDGE_W;
      if (Math.hypot(u, v) < R - 1.5) continue;
      if (rr > L.rr + 3) {
        build.set(p.x, F, p.z, edge ? I.rim : Math.round(rr) % 4 === 0 ? I.accent : B.sprucePlanks);
        build.set(p.x, F - 1, p.z, B.stone);
        if (edge) {
          build.set(p.x, F + 1, p.z, Math.round(rr) % 8 === 0 ? B.lantern : B.oakFence);
          build.fill(p.x, F + 2, p.z, p.x, F + 6, p.z, B.barrier);
        }
      }
    }
  }
  // 橋の下の雲
  for (let rr = L.rr + 2; rr <= BRIDGE_OUT; rr += 1) {
    for (let u = -9; u <= 9; u++) {
      const p = f.at(u, rr - ISLE_D);
      build.set(p.x, F - 8, p.z, B.whiteWool);
    }
  }
  // 真ん中の飾り（噴水）
  discAt(cx, F + 1, cz, 3, (dx, dz, d) => (d > 2.4 ? I.rim : null));
  build.fill(cx, F + 1, cz, cx, F + 4, cz, B.seaLantern);
  build.set(cx, F + 5, cz, B.glowstone);
  // 島の上の木（すき間に）
  for (const [u, v] of [[-28, 4], [28, 4], [0, 30], [-24, 22], [24, -20], [-24, -20], [0, -18]]) {
    const p = f.at(u, v);
    if (Math.hypot(u, v) > R - 4) continue;
    build.fill(p.x, F + 1, p.z, p.x, F + 4, p.z, B.oakLog);
    build.fill(p.x - 2, F + 4, p.z - 2, p.x + 2, F + 5, p.z + 2, I.id === "myst" ? B.purpleGlass : I.id === "fes" ? B.cherryLeaves : B.oakLeaves);
    build.fill(p.x - 1, F + 6, p.z - 1, p.x + 1, F + 6, p.z + 1, I.id === "myst" ? B.purpleGlass : I.id === "fes" ? B.cherryLeaves : B.oakLeaves);
  }
  BUILD[I.id](I);
}

const BUILD = {
  fes(I) {
    const f = I.f, t = T.fes;
    // 打ち上げ花火台
    { const c = f.at(...t.fw); discAt(c.x, F, c.z, 3, (dx, dz, d) => (d > 2.2 ? B.black : d < 1.2 ? B.redstoneLamp : B.orange)); }
    // 太鼓（5 つ）
    for (const c of taikoPts(f)) discAt(c.x, F, c.z, 1.2, (dx, dz, d) => (d < 0.5 ? B.whiteWool : B.redWool));
    // くじ引き屋台（テント＋金の台）
    { const c = f.at(...t.lot);
      discAt(c.x, F, c.z, 1.5, () => B.gold);
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) build.fill(c.x + dx, F + 1, c.z + dz, c.x + dx, F + 4, c.z + dz, B.oakFence);
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) build.set(c.x + dx, F + 5, c.z + dz, (dx + 3) % 2 ? B.redWool : B.whiteWool);
      build.set(c.x, F + 4, c.z, B.lantern); }
    // やぐら（台に乗ると てっぺんへ）
    { const c = f.at(...t.tower);
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) build.fill(c.x + dx, F + 1, c.z + dz, c.x + dx, F + 8, c.z + dz, B.darkOakLog);
      build.fill(c.x - 3, F + 9, c.z - 3, c.x + 3, F + 9, c.z + 3, B.sprucePlanks);
      for (let dx = -3; dx <= 3; dx++) for (const dz of [-3, 3]) { build.set(c.x + dx, F + 10, c.z + dz, dx % 2 ? B.redWool : B.oakFence); build.set(c.x + dz, F + 10, c.z + dx, dx % 2 ? B.redWool : B.oakFence); }
      build.set(c.x, F + 9, c.z, B.redstoneLamp);
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) build.set(c.x + dx, F + 11, c.z + dz, B.lantern);
      const p = f.at(...t.pad);
      discAt(p.x, F, p.z, 1.5, (dx, dz, d) => (d < 0.6 ? B.slime : B.lime)); }
    // スピードロード（島の奥を横切る道）
    for (let u = -18; u <= 18; u++) for (let w = -1; w <= 1; w++) { const p = f.at(u, t.road + w); build.set(p.x, F, p.z, B.speedTile); }
  },
  jump(I) {
    const f = I.f, t = T.jump;
    // ボヨンボヨン広場: スライムの台 7 つ
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const c = f.at(t.bounce[0] + Math.cos(a) * 6, t.bounce[1] + Math.sin(a) * 6);
      discAt(c.x, F, c.z, 1.2, () => B.slime);
    }
    { const c = f.at(...t.bounce); discAt(c.x, F, c.z, 1.2, () => B.slime); }
    // ジップライン: 塔（台に乗ると上へ）とロープ
    { const a = f.at(...t.zipA);
      for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) build.fill(a.x + dx, F + 1, a.z + dz, a.x + dx, ZIP_TOP - 1, a.z + dz, B.iron);
      build.fill(a.x - 2, ZIP_TOP - 1, a.z - 2, a.x + 2, ZIP_TOP - 1, a.z + 2, B.smoothStone);
      build.set(a.x, ZIP_TOP - 1, a.z, B.lime);
      for (let dx = -2; dx <= 2; dx++) for (const dz of [-2, 2]) { build.set(a.x + dx, ZIP_TOP, a.z + dz, B.ironBars); build.set(a.x + dz, ZIP_TOP, a.z + dx, B.ironBars); }
      build.set(a.x, ZIP_TOP + 4, a.z, B.iron);
      const p = f.at(...t.zipPad);
      discAt(p.x, F, p.z, 1.5, (dx, dz, d) => (d < 0.6 ? B.slime : B.yellow));
      const b = f.at(...t.zipB);
      discAt(b.x, F, b.z, 2.5, () => B.yellow);
      build.fill(b.x, F + 1, b.z, b.x, F + 6, b.z, B.iron);
      // ロープ（鎖）
      const A = { x: a.x + 0.5, y: ZIP_TOP + 3, z: a.z + 0.5 }, Bp = { x: b.x + 0.5, y: F + 6, z: b.z + 0.5 };
      const n = Math.ceil(Math.hypot(Bp.x - A.x, Bp.z - A.z) * 1.4);
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        build.set(Math.floor(A.x + (Bp.x - A.x) * u), Math.floor(A.y + (Bp.y - A.y) * u - 3 * u * (1 - u)), Math.floor(A.z + (Bp.z - A.z) * u), B.chain);
      } }
    // 上昇気流の塔: 床の送風機と上の島
    { const c = f.at(...t.updraft);
      discAt(c.x, F, c.z, 2, (dx, dz, d) => (d < 1.2 ? B.grate : B.iron));
      discAt(c.x, UPDRAFT_TOP, c.z, 5, (dx, dz, d) => (d < 1.6 ? null : d > 4.2 ? B.moss : B.grass));
      discAt(c.x, UPDRAFT_TOP - 1, c.z, 4.4, (dx, dz, d) => (d < 1.6 ? null : B.dirt));
      for (const [dx, dz] of [[3, 2], [-3, -2]]) { build.fill(c.x + dx, UPDRAFT_TOP + 1, c.z + dz, c.x + dx, UPDRAFT_TOP + 3, c.z + dz, B.birchLog); build.fill(c.x + dx - 1, UPDRAFT_TOP + 3, c.z + dz - 1, c.x + dx + 1, UPDRAFT_TOP + 4, c.z + dz + 1, B.birchLeaves); } }
    // スキージャンプ台: 雪の坂（1 段ずつ上がる）と発射台
    { for (let k = 0; k < 9; k++) {
        for (let w = -2; w <= 2; w++) {
          const p = f.at(t.ski[0] + w, t.ski[1] + 10 - k);
          build.fill(p.x, F + 1, p.z, p.x, F + Math.floor(k / 1) , p.z, B.snowBlock);
        }
      }
      const top = f.at(t.ski[0], t.ski[1] + 2);
      for (let w = -2; w <= 2; w++) { const p = f.at(t.ski[0] + w, t.ski[1] + 2); build.set(p.x, F + 8, p.z, B.blueIce); }
      build.set(top.x, F + 8, top.z, B.lightBlue); }
  },
  myst(I) {
    const f = I.f, t = T.myst;
    // 色かわり床 11x11
    for (let u = -5; u <= 5; u++) for (let v = -5; v <= 5; v++) { const p = f.at(t.color[0] + u, t.color[1] + v); build.set(p.x, F, p.z, B.white); }
    // ワープの扉: 四すみの門
    for (const c of doorPts(f)) {
      build.fill(c.x - 1, F + 1, c.z, c.x - 1, F + 3, c.z, B.purpur);
      build.fill(c.x + 1, F + 1, c.z, c.x + 1, F + 3, c.z, B.purpur);
      build.fill(c.x - 1, F + 4, c.z, c.x + 1, F + 4, c.z, B.purpleGlass);
      build.set(c.x, F, c.z, B.cryingObsidian);
    }
    // 反重力ドーム
    { const c = f.at(...t.dome), Rd = 7;
      discAt(c.x, F, c.z, Rd, (dx, dz, d) => (d > Rd - 0.8 ? B.purpur : (dx + dz) & 1 ? B.black : B.purple));
      for (let dy = 1; dy <= Rd; dy++) discAt(c.x, F + dy, c.z, Rd, (dx, dz, d) => { const r3 = Math.hypot(d, dy); return r3 <= Rd + 0.5 && r3 > Rd - 0.6 ? (dy % 2 ? B.purpleGlass : B.cyanGlass) : null; });
      const door = f.atf(t.dome[0], t.dome[1] - Rd);
      for (let w = -1; w <= 1; w++) for (let k = 0; k < 3; k++) { const p = f.at(t.dome[0] + w, t.dome[1] - Rd + k); build.fill(p.x, F + 1, p.z, p.x, F + 3, p.z, B.air); }
      void door; }
    // 氷のスケートリンク
    { const c = f.at(...t.ice);
      discAt(c.x, F, c.z, 7, (dx, dz, d) => (d > 6.2 ? B.packedIce : B.blueIce));
      discAt(c.x, F + 1, c.z, 7, (dx, dz, d) => (d > 6.4 && (dx * 3 + dz) % 4 !== 0 ? B.whiteGlass : null)); }
  },
  park(I) {
    const f = I.f, t = T.park;
    // ロケット発射台
    { const c = f.at(...t.rocket);
      discAt(c.x, F, c.z, 3.5, (dx, dz, d) => (d > 2.6 ? B.iron : d < 1.2 ? B.red : B.white));
      for (const [dx, dz] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) build.fill(c.x + dx, F + 1, c.z + dz, c.x + dx, F + 2, c.z + dz, B.red); }
    // 大ブランコ
    { const c = f.at(...t.swing);
      for (const s of [-3, 3]) { const p = f.at(t.swing[0] + s, t.swing[1]); build.fill(p.x, F + 1, p.z, p.x, F + SWING.pivot, p.z, B.darkOakLog); }
      for (let s = -3; s <= 3; s++) { const p = f.at(t.swing[0] + s, t.swing[1]); build.set(p.x, F + SWING.pivot + 1, p.z, B.darkOakLog); }
      for (let k = -6; k <= 6; k++) { const p = f.at(t.swing[0], t.swing[1] + k); build.set(p.x, F, p.z, B.yellow); }
      build.set(c.x, F, c.z, B.gold); }
    // メリーゴーランド
    { const c = f.at(...t.merry);
      discAt(c.x, F + 1, c.z, 6, (dx, dz, d) => (d > 5.2 ? B.gold : Math.floor(Math.atan2(dz, dx) / (Math.PI / 6)) & 1 ? B.pink : B.white));
      build.fill(c.x, F + 2, c.z, c.x, F + 6, c.z, B.gold);
      discAt(c.x, F + 7, c.z, 6, (dx, dz, d) => (Math.floor(Math.atan2(dz, dx) / (Math.PI / 6)) & 1 ? B.redWool : B.whiteWool));
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; const x = c.x + Math.round(Math.cos(a) * 4), z = c.z + Math.round(Math.sin(a) * 4); build.fill(x, F + 4, z, x, F + 6, z, B.chain); } }
    // 巨大トランポリン
    { const c = f.at(...t.tramp);
      discAt(c.x, F, c.z, 6, (dx, dz, d) => (d > 5.2 ? B.blue : B.slime)); }
  },
};

/** 入口に浮かべる案内の文字（Hub 側なので常に読み込まれている） */
export function islandTexts() {
  return ISLANDS.map((I) => {
    const p = I.f.atf(0, L.rr - 8 - ISLE_D);
    return { loc: { x: p.x, y: F + 5, z: p.z }, text: `${I.name} §r§f→\n§7${I.sub}` };
  });
}

// =============================================================
//  動き（hubtricks.js の毎 tick から呼ぶ）
// =============================================================
const colorTiles = new Map(); // "x,z" -> 戻す tick
const COLORS = [B.red, B.orange, B.yellow, B.lime, B.lightBlue, B.blue, B.purple, B.magenta, B.pink, B.cyan];

function setAt(x, y, z, ids) {
  const b = getBlock(x, y, z), p = perm(ids);
  if (!b || !p) return;
  try {
    b.setPermutation(p.perm);
  } catch {
    /* ignore */
  }
}
function knock(pl, x, z, h, v) {
  try {
    pl.applyKnockback(x, z, h, v);
  } catch {
    /* ignore */
  }
}
function near(f, loc, uv, r) {
  const l = f.local(loc.x, loc.z);
  return Math.hypot(l.u - uv[0], l.v - uv[1]) < r;
}
function hint(pl, s, key, text, tick) {
  if (s.isleHint === key && tick < (s.isleHintAt ?? 0)) return;
  s.isleHint = key;
  s.isleHintAt = tick + 100;
  actionbar(pl, text);
}

/**
 * @param fly (pl, s, path, T, opts) 道すじに沿って飛ばす（hubtricks の flyPath）
 */
export function tickIslands(pl, s, tick, ground, fly) {
  const loc = pl.location;
  const I = islandAt(loc) ?? ISLANDS.find((q) => Math.hypot(loc.x - q.f.c.x, loc.z - q.f.c.z) < ISLE_R + 8);
  if (!I) {
    s.isleIn = null;
    return;
  }
  const f = I.f;
  const onIsle = Math.hypot(loc.x - f.c.x - 0.5, loc.z - f.c.z - 0.5) < ISLE_R;
  if (onIsle && s.isleIn !== I.id) {
    s.isleIn = I.id;
    title(pl, I.name, `§7${I.sub}`, 40);
    sound(pl, "random.levelup", 1.2, 0.6);
  } else if (!onIsle) s.isleIn = null;
  if (!onIsle && loc.y < F + 2) return;
  const ready = (s.isleCd ?? 0) <= tick;
  const cd = (n) => (s.isleCd = tick + n);
  const lp = f.local(loc.x, loc.z);
  TICK[I.id](pl, s, { f, loc, lp, tick, ground, ready, cd, fly });
}

const TICK = {
  fes(pl, s, c) {
    const t = T.fes, { f, loc, tick, ground, ready, cd, fly } = c;
    // 打ち上げ花火台
    if (near(f, loc, t.fw, 3.2)) hint(pl, s, "fw", "§6打ち上げ花火台 §7— 真ん中に乗ると空へ！", tick);
    if (ready && ground && near(f, loc, t.fw, 1.3) && loc.y < F + 1.5) {
      knock(pl, 0, 0, 0, 2.4);
      sound(pl, "firework.launch", 1);
      s.fwAt = tick + 22;
      cd(40);
    }
    if (s.fwAt && tick >= s.fwAt) {
      s.fwAt = 0;
      for (let k = 0; k < 6; k++) particle("minecraft:huge_explosion_emitter", { x: loc.x + (Math.random() - 0.5) * 6, y: loc.y + 2 + Math.random() * 3, z: loc.z + (Math.random() - 0.5) * 6 });
      particle("minecraft:totem_particle", loc);
      sound(pl, "firework.blast", 1, 1);
      sound(pl, "firework.twinkle", 1, 0.8);
      effect(pl, "slow_falling", 120, 0);
    }
    // 太鼓
    if (near(f, loc, t.taiko, 9)) {
      hint(pl, s, "taiko", "§c太鼓 §7— 白いところを踏むと音が鳴る", tick);
      const i = taikoPts(f).findIndex((p) => Math.abs(loc.x - p.x - 0.5) < 1 && Math.abs(loc.z - p.z - 0.5) < 1);
      if (i >= 0 && s.taiko !== i) {
        sound(pl, "note.bd", 0.6 + i * 0.15, 1);
        sound(pl, "note.snare", 0.8 + i * 0.1, 0.5);
        particle("minecraft:villager_happy", { x: loc.x, y: loc.y + 0.5, z: loc.z });
      }
      s.taiko = i;
    }
    // くじ引き
    if (near(f, loc, t.lot, 4)) hint(pl, s, "lot", "§eくじ引き §7— 金の台に乗ると 1 回ひける（20秒に1回）", tick);
    if (ground && near(f, loc, t.lot, 1.4) && (s.lotAt ?? 0) <= tick) {
      s.lotAt = tick + 400;
      const r = Math.random();
      if (r < 0.08) {
        title(pl, "§6§l★ 大当たり！ ★", "§eスーパージャンプ＆スピード 30秒", 40);
        effect(pl, "jump_boost", 600, 3);
        effect(pl, "speed", 600, 2);
        particle("minecraft:totem_particle", loc);
        sound(pl, "random.levelup", 1.4);
      } else if (r < 0.35) {
        title(pl, "§a§l当たり！", "§fスピードアップ 20秒", 30);
        effect(pl, "speed", 400, 1);
        sound(pl, "random.orb", 1.2);
      } else if (r < 0.6) {
        title(pl, "§b§l当たり！", "§fふわふわ 10秒", 30);
        effect(pl, "levitation", 60, 0);
        effect(pl, "slow_falling", 200, 0);
        sound(pl, "random.orb", 1.2);
      } else {
        title(pl, "§7はずれ…", "§820秒後にまたひけるよ", 30);
        sound(pl, "note.bass", 0.7);
      }
    }
    // スピードロード
    if (Math.abs(c.lp.v - t.road) <= 1.5 && Math.abs(c.lp.u) <= 18.5 && loc.y < F + 2) {
      effect(pl, "speed", 40, 3);
      if (tick % 4 === 0) particle("minecraft:basic_flame_particle", loc);
      hint(pl, s, "road", "§bスピードロード §7— 走るとすごく速い！", tick);
    }
    // やぐらジャンプ
    if (near(f, loc, t.pad, 3)) hint(pl, s, "tower", "§cやぐら §7— 緑の台に乗ると てっぺんへジャンプ", tick);
    if (ready && ground && near(f, loc, t.pad, 1.3) && loc.y < F + 1.5) {
      const a = { ...loc }, b = f.atf(...t.tower);
      fly(pl, s, (u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (F + 10 - a.y) * u + 4 * 6 * u * (1 - u), z: a.z + (b.z - a.z) * u }), 30, { trail: "minecraft:villager_happy", cd: 20 });
      sound(pl, "mob.slime.big", 1.2);
      cd(40);
    }
  },
  jump(pl, s, c) {
    const t = T.jump, { f, loc, tick, ground, ready, cd, fly } = c;
    // ボヨンボヨン
    if (near(f, loc, t.bounce, 8)) {
      hint(pl, s, "bounce", "§aボヨンボヨン広場 §7— スライムに乗ると はねる！", tick);
      const b = getBlock(Math.floor(loc.x), Math.floor(loc.y - 0.5), Math.floor(loc.z));
      let onSlime = false;
      try {
        onSlime = b?.typeId === "minecraft:slime";
      } catch {
        /* ignore */
      }
      if (onSlime && ground && (s.bounceAt ?? 0) <= tick) {
        s.bounceAt = tick + 6;
        const r = pl.getViewDirection?.() ?? { x: 0, z: 0 };
        const h = Math.hypot(r.x, r.z) || 1;
        knock(pl, r.x / h, r.z / h, 0.55, 1.5);
        sound(pl, "mob.slime.big", 1 + Math.random() * 0.3);
      }
    }
    // ジップライン
    if (near(f, loc, t.zipPad, 3)) hint(pl, s, "zip", "§eジップライン §7— 黄色の台で塔の上へ。上の緑に乗ると すべりおりる", tick);
    if (ready && ground && near(f, loc, t.zipPad, 1.3) && loc.y < F + 1.5) {
      const a = { ...loc }, b = f.atf(...t.zipA);
      fly(pl, s, (u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (ZIP_TOP - a.y) * u + 4 * 5 * u * (1 - u), z: a.z + (b.z - a.z) * u }), 34, { trail: "minecraft:villager_happy", cd: 10 });
      sound(pl, "mob.slime.big", 1.2);
      cd(40);
    }
    if (ready && ground && near(f, loc, t.zipA, 1.3) && loc.y > ZIP_TOP - 1 && loc.y < ZIP_TOP + 1.5) {
      const A = f.atf(...t.zipA), Bp = f.atf(...t.zipB);
      const y0 = ZIP_TOP + 0.2, y1 = F + 3;
      fly(pl, s, (u) => ({ x: A.x + (Bp.x - A.x) * u, y: y0 + (y1 - y0) * u - 3 * u * (1 - u), z: A.z + (Bp.z - A.z) * u }), 90, { trail: "minecraft:endrod", cd: 20 });
      title(pl, "§e§lジップライン！", "", 20);
      sound(pl, "random.bow", 0.7);
      cd(60);
    }
    // 上昇気流
    {
      const cc = f.atf(...t.updraft);
      const d = Math.hypot(loc.x - cc.x, loc.z - cc.z);
      if (d < 4) hint(pl, s, "updraft", "§b上昇気流 §7— 送風機の上に立つと 空の島まで上がる", tick);
      if (d < 1.6 && loc.y < UPDRAFT_TOP - 3) {
        if (tick % 4 === 0) effect(pl, "levitation", 8, 9);
        if (tick % 5 === 0) particle("minecraft:endrod", { x: loc.x, y: loc.y + 0.5, z: loc.z });
      } else if (d < 2.4 && loc.y >= UPDRAFT_TOP - 3 && loc.y < UPDRAFT_TOP + 0.5) {
        try {
          pl.removeEffect("levitation");
        } catch {
          /* ignore */
        }
        teleport(pl, { x: cc.x + 3, y: UPDRAFT_TOP + 1, z: cc.z });
        title(pl, "§b§l空の島", "§7飛び降りるとゆっくり落ちるよ", 30);
      }
      if (d < 9 && loc.y > F + 4 && loc.y < UPDRAFT_TOP && !ground && tick % 5 === 0) effect(pl, "slow_falling", 20, 0);
      if (tick % 10 === 0) for (let y = 2; y < UPDRAFT_TOP - F; y += 5) particle("minecraft:endrod", { x: cc.x, y: F + y + ((tick / 10) % 5), z: cc.z });
    }
    // スキージャンプ
    if (near(f, loc, t.ski, 10)) hint(pl, s, "ski", "§fスキージャンプ台 §7— 坂を上って 水色の台から大ジャンプ", tick);
    if (ready && ground && near(f, loc, [t.ski[0], t.ski[1] + 2], 1.6) && loc.y > F + 8.5 && loc.y < F + 10) {
      // 島の中心のほうへ飛ぶ
      const dir = { x: f.c.x + 0.5 - loc.x, z: f.c.z + 0.5 - loc.z };
      const h = Math.hypot(dir.x, dir.z) || 1;
      knock(pl, dir.x / h, dir.z / h, 2.2, 0.9);
      effect(pl, "slow_falling", 60, 0);
      sound(pl, "random.explode", 1.6, 0.4);
      title(pl, "§f§lジャンプ！", "", 15);
      cd(40);
    }
  },
  myst(pl, s, c) {
    const t = T.myst, { f, loc, lp, tick, ground, ready, cd } = c;
    // 色かわり床
    if (Math.abs(lp.u - t.color[0]) <= 5.5 && Math.abs(lp.v - t.color[1]) <= 5.5 && loc.y < F + 2) {
      hint(pl, s, "color", "§d色かわり床 §7— 歩くと床の色が変わる", tick);
      const x = Math.floor(loc.x), z = Math.floor(loc.z), k = `${x},${z}`;
      if (s.colorAt !== k) {
        s.colorAt = k;
        setAt(x, F, z, pick(COLORS));
        colorTiles.set(k, tick + 300);
        sound(pl, "note.chime", 0.6 + Math.random(), 0.4);
      }
    }
    // ワープの扉
    if (near(f, loc, t.doors, 9)) hint(pl, s, "doors", "§5ワープの扉 §7— 扉をくぐると どこかの扉へ…", tick);
    if (ready) {
      const pts = doorPts(f);
      const i = pts.findIndex((p) => Math.abs(loc.x - p.x - 0.5) < 0.7 && Math.abs(loc.z - p.z - 0.5) < 0.7 && loc.y < F + 3);
      if (i >= 0) {
        const others = pts.filter((_, j) => j !== i);
        const d = pick(others);
        const cc = f.atf(...t.doors);
        const n = Math.hypot(cc.x - d.x - 0.5, cc.z - d.z - 0.5) || 1;
        teleport(pl, { x: d.x + 0.5 + ((cc.x - d.x - 0.5) / n) * 1.5, y: F + 1, z: d.z + 0.5 + ((cc.z - d.z - 0.5) / n) * 1.5 });
        sound(pl, "mob.endermen.portal", 1.2);
        particle("minecraft:endrod", loc);
        cd(30);
      }
    }
    // 反重力ドーム（{SNEAK}でしゃがむと下りる）
    {
      const cc = f.atf(...t.dome);
      const d = Math.hypot(loc.x - cc.x, loc.z - cc.z);
      if (d < 9) hint(pl, s, "dome", "§d反重力ドーム §7— 中に入るとふわふわ浮く（{SNEAK}でしゃがむと下りる）", tick);
      if (d < 6.2 && loc.y < F + 7 && tick % 5 === 0) {
        if (pl.isSneaking) effect(pl, "slow_falling", 20, 0);
        else effect(pl, "levitation", 12, 0);
        if (tick % 10 === 0) particle("minecraft:endrod", { x: loc.x, y: loc.y, z: loc.z });
      }
    }
    // 氷のリンク
    if (near(f, loc, t.ice, 6.3) && loc.y < F + 2) {
      hint(pl, s, "ice", "§b氷のスケートリンク §7— つるつるすべる！", tick);
      if (tick % 10 === 0) effect(pl, "speed", 30, 1);
    }
    void ground;
  },
  park(pl, s, c) {
    const t = T.park, { f, loc, tick, ground, ready, cd, fly } = c;
    // ロケット
    if (near(f, loc, t.rocket, 4)) hint(pl, s, "rocket", "§cロケット発射台 §7— 赤い真ん中に 2 秒立つと 発射！", tick);
    if (ready && ground && near(f, loc, t.rocket, 1.3) && loc.y < F + 1.5) {
      s.rocketT = (s.rocketT ?? 0) + 1;
      if (s.rocketT % 20 === 1) {
        const n = 3 - Math.floor(s.rocketT / 20);
        if (n > 0) {
          title(pl, `§c§l${n}`, "§7発射まで…", 15);
          sound(pl, "note.pling", 1);
        }
      }
      if (s.rocketT >= 60) {
        s.rocketT = 0;
        const a = { ...loc };
        fly(pl, s, (u) => ({ x: a.x, y: a.y + ROCKET_H * (u * u * (3 - 2 * u)), z: a.z }), 60, {
          trail: "minecraft:basic_flame_particle", cd: 20,
          end: (p) => {
            effect(p, "slow_falling", 600, 0);
            particle("minecraft:huge_explosion_emitter", p.location);
            sound(p, "firework.blast", 1);
            title(p, "§b§l宇宙だ～！", "§7ゆっくり落ちていくよ", 40);
          },
        });
        title(pl, "§c§l発射！", "", 20);
        sound(pl, "random.explode", 1.3, 0.8);
        cd(80);
      }
    } else s.rocketT = 0;
    // 大ブランコ
    if (near(f, loc, t.swing, 4)) hint(pl, s, "swing", "§e大ブランコ §7— 金のブロックに乗ると こぎ出す", tick);
    if (ready && ground && near(f, loc, t.swing, 0.9) && loc.y < F + 1.5) {
      const P = f.atf(...t.swing), py = F + SWING.pivot, Lr = SWING.len;
      fly(pl, s, (u) => {
        const th = 1.25 * Math.sin(Math.PI * 2 * 2.5 * u) * (1 - 0.45 * u);
        const along = Math.sin(th) * Lr;
        return { x: P.x + f.r.x * along, y: py - Math.cos(th) * Lr, z: P.z + f.r.z * along };
      }, 220, { trail: null, cd: 40 });
      title(pl, "§e§lブランコ！", "", 15);
      cd(60);
    }
    // メリーゴーランド
    {
      const cc = f.atf(...t.merry);
      const dx = loc.x - cc.x, dz = loc.z - cc.z, d = Math.hypot(dx, dz);
      if (d < 7.5) hint(pl, s, "merry", "§dメリーゴーランド §7— 乗るとぐるぐる回る", tick);
      if (d > 0.8 && d < 5.6 && loc.y >= F + 1.9 && loc.y < F + 3 && tick % 2 === 0) {
        // 円のまわりの向き（反時計回り）＋少し内向き
        const tx = -dz / d, tz = dx / d;
        knock(pl, tx - (dx / d) * 0.15, tz - (dz / d) * 0.15, 0.22 + d * 0.025, 0);
        if (tick % 20 === 0) sound(pl, "note.bell", 0.8 + ((tick / 20) % 5) * 0.1, 0.4);
      }
    }
    // 巨大トランポリン（続けてはねるほど高く）
    if (near(f, loc, t.tramp, 5.4) && loc.y < F + 1.6) {
      hint(pl, s, "tramp", "§9巨大トランポリン §7— 続けてはねるほど高く！", tick);
      if (ground && (s.trampAt ?? 0) <= tick) {
        s.combo = tick - (s.trampLast ?? 0) < 60 ? Math.min(5, (s.combo ?? 0) + 1) : 0;
        s.trampLast = tick;
        s.trampAt = tick + 5;
        knock(pl, 0, 0, 0, 1.1 + s.combo * 0.35);
        sound(pl, "mob.slime.big", 0.8 + s.combo * 0.12);
        if (s.combo >= 4) particle("minecraft:totem_particle", loc);
      }
    }
    void ready;
  },
};

/** 色かわり床を元に戻す（hubtricks の interval から 20 tick ごと） */
export function tickIslandWorld(tick) {
  for (const [k, at] of colorTiles) {
    if (tick < at) continue;
    colorTiles.delete(k);
    const [x, z] = k.split(",").map(Number);
    setAt(x, F, z, B.white);
  }
}
