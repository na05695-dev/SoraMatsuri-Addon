// =============================================================
//  マップ自動建築（すべてスクリプトで生成する自作マップ）
//   HUB          : 半径34の浮島 + 外周レーストラック（乗り物用）
//   METEOR FALL: スカイリング / キャンディタワー
//   鬼ごっこ     : ネオンタウン(16区画の街) / ジャングル遺跡
//   怪盗さがし     : 月影の洋館 / 雪山ロッジ（4x4=16部屋＋中央アトリウム）
// =============================================================
import { world, system } from "@minecraft/server";
import * as build from "./builder.js";
import { B, HUB, PADS, MAPS, MAP_VERSION, MAP_BY_ID, OLD_AREAS, HUB_VERSION, darumaGeom } from "./config.js";
import { dim, cmd, log, seeded, isLoaded } from "./util.js";
import { buildGimmicks } from "./gimmicks.js";
import { buildParkour } from "./parkour.js";
import { buildHubTricks } from "./hubtricks.js";
import { CX, CZ, F, L, polar, rad, AREAS, SPOTS, BAND, CHERRY_TREES } from "./hublayout.js";
import { ISLAND_ZONES, buildIsland, carveIslandGates } from "./hubislands.js";
/** 試合のマップ＋Hub の外の島（どちらも同じ仕組みで裏で建築する） */
const ZONE_BY_ID = { ...MAP_BY_ID, ...ISLAND_ZONES };

// ---------- 共通ヘルパー ----------
function disc(cx, y, cz, r, fn) {
  const n = Math.ceil(r); // 半径が小数でも 1 ブロック単位で回す
  for (let dx = -n; dx <= n; dx++) {
    for (let dz = -n; dz <= n; dz++) {
      const d = Math.hypot(dx, dz);
      if (d > r + 0.45) continue;
      const ids = fn(dx, dz, d, Math.atan2(dz, dx));
      if (ids) build.set(cx + dx, y, cz + dz, ids);
    }
  }
}
/** 四角の外周壁 */
function walls(x1, z1, x2, z2, y1, y2, ids) {
  build.fill(x1, y1, z1, x2, y2, z1, ids);
  build.fill(x1, y1, z2, x2, y2, z2, ids);
  build.fill(x1, y1, z1, x1, y2, z2, ids);
  build.fill(x2, y1, z1, x2, y2, z2, ids);
}
const R = (rng, arr) => arr[Math.floor(rng() * arr.length)];

// =============================================================
//  ticking area（ワールド全体で最大10個まで）
//   ・Hub は常に1つ
//   ・各マップは「建築中」か「試合中」のときだけ借りる
// =============================================================
const AREA_MAX = 6; // Hub(2つ) 以外で同時に使う最大数（ユーザーの分も少し残す）
const areaUse = new Map(); // mapId -> Set(reason)
const areaName = (id) => `sm_${id}`;

export function setupTickingAreas() {
  const d = dim();
  for (const n of [...OLD_AREAS, ...Object.keys(ZONE_BY_ID).map(areaName)]) cmd(d, `tickingarea remove ${n}`);
  areaUse.clear();
  cmd(d, "tickingarea remove sm_hub");
  cmd(d, "tickingarea remove sm_hub2");
  cmd(d, "tickingarea remove sm_hub3");
  // remove は同じtick内だとまだ残っていて、同名の add が失敗するので少し後で足す（念のため2回）
  const addHub = () =>
    HUB.areas.forEach(([x1, z1, x2, z2], i) => cmd(dim(), `tickingarea add ${x1} 0 ${z1} ${x2} 0 ${z2} ${i ? `sm_hub${i + 1}` : "sm_hub"} true`));
  system.runTimeout(addHub, 5);
  system.runTimeout(addHub, 60);
}

/** マップの ticking area を借りる。枠が足りなければ false */
/**
 * マップの「常に読み込むエリア」の範囲。Minecraft の上限は 1 エリア 100 チャンクなので、
 * 細長いマップ（だるまさん）は正方形ではなく、実際に建てる範囲だけにする
 */
export function areaBox(m) {
  if (m.type === "daruma") {
    const g = darumaGeom(m);
    return { x1: g.cx - g.w - 12, z1: g.startZ - 12, x2: g.cx + g.w + 12, z2: g.statueZ + 12 };
  }
  const h = m.half + 4;
  return { x1: m.center.x - h, z1: m.center.z - h, x2: m.center.x + h, z2: m.center.z + h };
}
/** その範囲のチャンク数（100 を超えると tickingarea が作れない） */
export function areaChunks(m) {
  const b = areaBox(m);
  const n = (a, c) => Math.floor(c / 16) - Math.floor(a / 16) + 1;
  return n(b.x1, b.x2) * n(b.z1, b.z2);
}

export function acquireArea(id, reason) {
  const m = ZONE_BY_ID[id];
  if (!m) return false;
  let set = areaUse.get(id);
  if (!set) {
    if (areaUse.size >= AREA_MAX) return false;
    set = new Set();
    areaUse.set(id, set);
    const b = areaBox(m);
    if (areaChunks(m) > 100) log(`ticking area too big for ${id}: ${areaChunks(m)} chunks`);
    cmd(dim(), `tickingarea add ${b.x1} 0 ${b.z1} ${b.x2} 0 ${b.z2} ${areaName(id)} true`);
  }
  set.add(reason);
  return true;
}

/** 建築中に支えを失って落ちたブロック（ランタン等）のアイテムを消す */
export function clearDroppedItems(m) {
  try {
    for (const e of dim().getEntities({ type: "minecraft:item", location: m.center, maxDistance: (m.half ?? 60) * 1.5 + 24 })) e.remove();
  } catch {
    /* ignore */
  }
}
export function releaseArea(id, reason) {
  const set = areaUse.get(id);
  if (!set) return;
  set.delete(reason);
  if (set.size) return;
  areaUse.delete(id);
  cmd(dim(), `tickingarea remove ${areaName(id)}`);
}

export function areasInUse() {
  return [...areaUse.keys()];
}

/** マップの中心と四隅が読み込まれているか */
export function mapLoaded(id) {
  const m = ZONE_BY_ID[id];
  if (!m) return false;
  const { x, z } = m.center, y = m.floorY ?? m.center.y;
  const b = areaBox(m);
  const i = 4; // エリアの内側
  return [[x, z], [b.x1 + i, b.z1 + i], [b.x2 - i, b.z2 - i], [b.x1 + i, b.z2 - i], [b.x2 - i, b.z1 + i]].every(([a, c]) => isLoaded(a, y, c));
}

// =============================================================
//  マップの建築状態（マップごとにバージョンを記録）と裏での順次建築
// =============================================================
const builtCache = new Map();
// 個別に直したマップだけ作り直すための追加リビジョン
const MAP_REV = { tag_harbor: 1, tag_snow: 1 };
const mapVer = (id) => MAP_VERSION * 100 + (MAP_REV[id] ?? 0);
export function mapBuilt(id) {
  if (!builtCache.has(id)) {
    const v = world.getDynamicProperty(`sm:mb:${id}`);
    builtCache.set(id, v === mapVer(id) || (v === MAP_VERSION && !MAP_REV[id]));
  }
  return builtCache.get(id);
}
function markBuilt(id, v) {
  builtCache.set(id, v);
  world.setDynamicProperty(`sm:mb:${id}`, v ? mapVer(id) : 0);
}
// 各ゲームの1枚目を先に作り、その後は順番に
const BUILD_ORDER = (() => {
  const lists = Object.values(MAPS);
  const out = Object.keys(ISLAND_ZONES); // Hub の島を先に
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) for (const l of lists) if (l[i]) out.push(l[i].id);
  return out;
})();
const priority = [];
const retryAt = new Map(); // 読み込めなかったマップ → 次に試す tick（その間は他のマップを先に作る）
let current = null;
let onBuilt = null;

export function onMapBuilt(fn) {
  onBuilt = fn;
}
/** プレイヤーが選んだ未完成マップを最優先にする */
export function requestMap(id) {
  if (mapBuilt(id) || current?.id === id || priority.includes(id)) return;
  priority.unshift(id);
}
export function unbuiltMaps() {
  return BUILD_ORDER.filter((id) => !mapBuilt(id));
}
export function buildingMap() {
  return current?.id ?? null;
}
/** 1 つのマップだけ作り直す */
export function rebuildMap(id) {
  if (ZONE_BY_ID[id]) markBuilt(id, false);
}

/** 全マップを作り直す（/scriptevent sm:rebuild） */
export function invalidateMaps() {
  for (const id of BUILD_ORDER) markBuilt(id, false);
}

const extraBuilders = {};
/** マップ建築の最後に追加で積む処理（メテオフォール の床など、ゲーム側の情報が要るもの） */
export function setExtraBuilder(type, fn) {
  extraBuilders[type] = fn;
}
const BUILDERS = {
  blockdrop: (m) => {
    buildBlockDropDecor(m);
    extraBuilders.blockdrop?.(m);
  },
  tag: (m) => (TAG_RUINS[m.theme] ? buildTagRuins(m) : buildTagCity(m)),
  murder: (m) => buildMurder(m),
  hide: (m) => (TAG_RUINS[m.theme] ? buildTagRuins(m) : buildTagCity(m)),
  snowball: (m) => buildSnowField(m),
  daruma: (m) => buildDaruma(m),
  isle: (m) => buildIsland(m.isle),
};
// 床だけのアリーナ: まわりの飾りは メテオフォール と同じ。床はゲーム側が作る
for (const t of ["spleef", "color", "paint", "koth", "sumo", "chairs", "bomb"]) {
  BUILDERS[t] = (m) => {
    buildBlockDropDecor(m);
    extraBuilders[t]?.(m);
  };
}

/** 20 tick ごとに呼ぶ */
export function tickMapBuilder() {
  if (current) {
    if (current.phase === "load") {
      current.wait++;
      if (mapLoaded(current.id)) {
        current.phase = "build";
        const id = current.id;
        const m = ZONE_BY_ID[id];
        log(`building map ${id}`);
        BUILDERS[m.type](m);
        build.after(() => {
          markBuilt(id, true);
          clearDroppedItems(m);
          releaseArea(id, "build");
          current = null;
          log(`map ready ${id}`);
          onBuilt?.(id);
        });
      } else if (current.wait > 45) {
        // 読み込めない → 後回し（同じマップでずっと止まらないよう、しばらく他のマップを先に作る）
        log(`map ${current.id} did not load, retry later`);
        retryAt.set(current.id, system.currentTick + 20 * 60);
        releaseArea(current.id, "build");
        current = null;
      }
    }
    return;
  }
  if (build.pending() > 2000) return;
  const now = system.currentTick;
  const ok = (x) => !mapBuilt(x) && (retryAt.get(x) ?? 0) <= now;
  let id = priority.shift();
  if (id && !ok(id) && !mapBuilt(id)) id = undefined; // 後回し中のものは待つ
  id = id ?? BUILD_ORDER.find(ok);
  if (!id || mapBuilt(id)) return;
  if (!acquireArea(id, "build")) {
    priority.unshift(id);
    return;
  }
  current = { id, phase: "load", wait: 0 };
}

// =============================================================
//  HUB
// =============================================================
const PAD_COLORS = {
  blockdrop: { main: B.lightBlue, rim: B.blue },
  tag: { main: B.orange, rim: B.yellow },
  murder: { main: B.red, rim: B.black },
  char: { main: B.magenta, rim: B.purple },
  cosmetic: { main: B.yellow, rim: B.orange },
  spleef: { main: B.white, rim: B.lightGray },
  color: { main: B.pink, rim: B.magenta },
  paint: { main: B.lime, rim: B.green },
  koth: { main: B.yellow, rim: B.gold },
  sumo: { main: B.red, rim: B.orange },
  snowball: { main: B.lightBlue, rim: B.white },
  hide: { main: B.green, rim: B.brown },
  daruma: { main: B.red, rim: B.white },
  chairs: { main: B.yellow, rim: B.brown },
  bomb: { main: B.black, rim: B.red },
};

/** Hub の建築（重いので generator にして数 tick に分けて計算する） */
function* buildHubGen() {
  // Hub を作り直すと島の橋の根元も消えるので、島も作り直す
  for (const id of Object.keys(ISLAND_ZONES)) markBuilt(id, false);
  const cx = CX, cz = CZ;
  const RR = L.rr;
  const BB = HUB.bound + 2;
  build.fill(cx - BB, F - 14, cz - BB, cx + BB, F + 48, cz + BB, B.air);

  // 浮島の下側（だんだん細くなる岩）。中は横一列ずつの fill で埋める
  const under = [[1, RR - 1], [2, RR - 3], [3, RR - 6], [4, RR - 9], [5, RR - 13], [6, RR - 18], [7, RR - 24], [8, RR - 30], [9, RR - 37], [10, RR - 44], [11, RR - 51], [12, RR - 58], [13, RR - 66], [14, 4]];
  for (const [dy, r] of under) {
    for (let dz = -r; dz <= r; dz++) {
      const w = Math.floor(Math.sqrt(Math.max(0, r * r - dz * dz)) - 2);
      if (w >= 0) build.fill(cx - w, F - dy, cz + dz, cx + w, F - dy, cz + dz, B.stone);
    }
    yield* discRows(cx, F - dy, cz, r, (dx, dz, d) => (d > r - 2.2 ? R(Math.random, [B.stone, B.andesite, B.cobble, B.mossy]) : null));
  }

  // 雲海: 島のまわり（F-8）と島の下（F-20）に雲を敷いて、はるか下の地面が見えないようにする
  //  ・外壁の外に落ちた人は雲に立つ前に Hub へ戻される（main.js の高さ・半径チェック）
  {
    const CR = HUB.bound + 4;
    const ring = (y, r0, r1, id) => {
      for (let dz = -r1; dz <= r1; dz++) {
        const wo = Math.floor(Math.sqrt(Math.max(0, r1 * r1 - dz * dz)));
        const wi = Math.abs(dz) < r0 ? Math.ceil(Math.sqrt(r0 * r0 - dz * dz)) : -1;
        if (wi < 0) build.fill(cx - wo, y, cz + dz, cx + wo, y, cz + dz, id);
        else if (wo >= wi) {
          build.fill(cx - wo, y, cz + dz, cx - wi, y, cz + dz, id);
          build.fill(cx + wi, y, cz + dz, cx + wo, y, cz + dz, id);
        }
      }
    };
    ring(F - 8, RR + 1, CR, B.whiteWool);
    ring(F - 20, 0, RR + 2, B.whiteWool);
    yield;
    const crng = seeded(9001);
    for (let k = 0; k < 160; k++) {
      const a = crng() * Math.PI * 2, r = RR + 6 + crng() * (CR - RR - 10);
      const x = cx + Math.round(Math.cos(a) * r), z = cz + Math.round(Math.sin(a) * r);
      const w = 1 + Math.floor(crng() * 4), d = 1 + Math.floor(crng() * 3);
      build.fill(x - w, F - 7, z - d, x + w, F - 7, z + d, B.snowBlock);
    }
    yield;
  }

  const avenue = (dx, dz) => {
    if (Math.abs(dz) <= 1 && dx > 0) return PAD_COLORS.blockdrop.main;
    if (Math.abs(dx) <= 1 && dz > 0) return PAD_COLORS.tag.main;
    if (Math.abs(dz) <= 1 && dx < 0) return PAD_COLORS.murder.main;
    if (Math.abs(dx) <= 1 && dz < 0) return PAD_COLORS.char.main;
    return null;
  };
  // 斜めの道（幅 3）
  const diagonal = (dx, dz) => Math.abs(Math.abs(dx) - Math.abs(dz)) <= 1;
  // 床
  yield* discRows(cx, F, cz, RR, (dx, dz, d, ang) => {
    const seg = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 96);
    if (d <= 1.5) return B.seaLantern;
    if (d <= 3.5) return B.prismarine;
    if (d < 12 && Math.abs(d - 10) < 0.55) return B.gold;
    if (d >= 12.5 && d <= L.band[1]) {
      const a = avenue(dx, dz);
      if (a) return a;
    }
    if (d <= L.plaza) {
      const a = d < 12.5 ? avenue(dx, dz) : null;
      if (a) return a;
      return (dx + dz) & 1 ? B.quartz : B.quartzBricks;
    }
    if (d <= L.walk) return (seg & 1) ? B.lightGray : B.smoothStone;
    if (d <= L.band[1]) {
      if (diagonal(dx, dz) && d <= L.band[1]) return B.lightGray;
      return (dx * 7 + dz * 3) % 11 === 0 ? B.moss : B.grass;
    }
    if (d <= L.track[1]) {
      // スタートライン（市松）
      if (dx > 0 && Math.abs(dz) <= 1) return (dx + dz) & 1 ? B.white : B.black;
      if (Math.abs(d - L.trackMid) < 0.5 && seg % 2 === 0) return B.white;
      return B.gray;
    }
    return (seg >> 1) % 2 ? B.red : B.white;
  });

  // 外周の手すり＋見えない壁（輪の位置は 1 回だけ計算して使い回す）
  const rim = [];
  yield* discRows(cx, F + 1, cz, RR, (dx, dz, d) => {
    if (d >= RR - 0.8) rim.push([cx + dx, cz + dz]);
    return d >= RR - 0.8 ? B.whiteGlass : null;
  });
  for (const [x, z] of rim) build.fill(x, F + 2, z, x, F + 7, z, B.barrier);
  yield;

  // 中央の噴水
  disc(cx, F + 1, cz, 3, (dx, dz, d) => (d >= 2.5 ? B.prismarine : d > 0.5 ? B.lbGlass : null));
  build.fill(cx, F + 1, cz, cx, F + 5, cz, B.seaLantern);
  build.set(cx, F + 6, cz, B.glowstone);

  // 広場の街灯
  for (let k = 0; k < 8; k++) {
    const p = polar(22.5 + k * 45, 18);
    build.fill(p.x, F + 1, p.z, p.x, F + 3, p.z, B.oakFence);
    build.set(p.x, F + 4, p.z, B.seaLantern);
  }
  for (let k = 0; k < 4; k++) {
    const p = polar(45 + k * 90, 27);
    // 四すみにゲームパッドがある所は街灯を置かない
    if (PADS.some((q) => Math.abs(cx + q.x - p.x) <= 4 && Math.abs(cz + q.z - p.z) <= 4)) continue;
    build.fill(p.x, F + 1, p.z, p.x, F + 3, p.z, B.oakFence);
    build.set(p.x, F + 4, p.z, B.seaLantern);
  }
  // 道ぞいの街灯（8 方向の道の両側）
  for (let k = 0; k < 8; k++) {
    for (const r of [36, 48, 60, 72, 81]) {
      for (const side of [-1, 1]) {
        const deg = k * 45, a = rad(deg);
        const x = cx + Math.round(Math.cos(a) * r - Math.sin(a) * 2.6 * side);
        const z = cz + Math.round(Math.sin(a) * r + Math.cos(a) * 2.6 * side);
        build.fill(x, F + 1, z, x, F + 2, z, B.oakFence);
        build.set(x, F + 3, z, B.lantern);
      }
    }
  }
  // 木と街灯の帯
  for (const b of BAND) {
    if (b.tree) {
      build.fill(b.x - 2, F + 4, b.z - 2, b.x + 2, F + 5, b.z + 2, B.oakLeaves);
      build.fill(b.x - 1, F + 6, b.z - 1, b.x + 1, F + 6, b.z + 1, B.oakLeaves);
      build.fill(b.x, F + 1, b.z, b.x, F + 5, b.z, B.oakLog);
    } else {
      build.fill(b.x, F + 1, b.z, b.x, F + 2, b.z, B.oakFence);
      build.set(b.x, F + 3, b.z, B.lantern);
    }
  }
  // ジャンプ台（見ている方向へ大ジャンプ）
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const x = cx + sx * 9, z = cz + sz * 9;
    build.fill(x - 2, F, z - 2, x + 2, F, z + 2, B.yellow);
    build.fill(x - 1, F, z - 1, x + 1, F, z + 1, B.slime);
    build.set(x, F - 1, z, B.glowstone);
  }

  // ゲームパッドとアーチ
  for (const pad of PADS) {
    const col = PAD_COLORS[pad.id];
    const px = cx + pad.x, pz = cz + pad.z;
    build.fill(px - 3, F, pz - 3, px + 3, F, pz + 3, col.rim);
    build.fill(px - 2, F, pz - 2, px + 2, F, pz + 2, col.main);
    build.set(px, F, pz, B.seaLantern);
    const alongX = Math.abs(pad.x) > Math.abs(pad.z);
    for (const s of [-3, 3]) {
      const x = alongX ? px : px + s;
      const z = alongX ? pz + s : pz;
      build.fill(x, F + 1, z, x, F + 5, z, col.rim);
      build.set(x, F + 6, z, B.seaLantern);
    }
    if (alongX) build.fill(px, F + 6, pz - 2, px, F + 6, pz + 2, col.main);
    else build.fill(px - 2, F + 6, pz, px + 2, F + 6, pz, col.main);
  }

  // スポーン台（ワールドのスポーン地点。広場の南）
  {
    const sx = Math.floor(HUB.spawn.x), sz = Math.floor(HUB.spawn.z);
    build.fill(sx - 3, F, sz - 3, sx + 3, F, sz + 3, B.gold);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) build.set(sx + dx, F, sz + dz, (dx + dz) & 1 ? B.white : B.lightBlue);
    build.set(sx, F, sz, B.seaLantern);
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
      build.fill(sx + dx, F + 1, sz + dz, sx + dx, F + 2, sz + dz, B.quartzBricks);
      build.set(sx + dx, F + 3, sz + dz, B.endRod);
    }
  }

  yield;
  buildHubAreas();
  yield;
  buildHubSpots();
  yield;
  buildHubTricks();
  yield;
  buildParkour();
  carveIslandGates();
}

/** disc と同じだが、1 列ごとに yield して重い計算を分けられる */
function* discRows(cx, y, cz, r, fn) {
  const n = Math.ceil(r);
  for (let dx = -n; dx <= n; dx++) {
    for (let dz = -n; dz <= n; dz++) {
      const d = Math.hypot(dx, dz);
      if (d > r + 0.45) continue;
      const ids = fn(dx, dz, d, Math.atan2(dz, dx));
      if (ids) build.set(cx + dx, y, cz + dz, ids);
    }
    yield;
  }
}

// =============================================================
//  だるまさんがころんだ: まっすぐなコース＋ゴールの奥に大きなだるま
// =============================================================
const DARUMA_THEMES = {
  shrine: { floor: B.path, floor2: B.coarseDirt, edge: B.stoneBricks, post: B.oakFence, light: B.lantern, arch: B.red, ground: B.grass, deco: B.cherryLeaves },
  snow: { floor: B.snowBlock, floor2: B.packedIce, edge: B.sprucePlanks, post: B.spruceFence, light: B.lantern, arch: B.sprucePlanks, ground: B.snowBlock, deco: B.spruceLeaves },
  beach: { floor: B.sand, floor2: B.smoothSandstone, edge: B.cutSandstone, post: B.oakFence, light: B.seaLantern, arch: B.lightBlue, ground: B.sand, deco: B.jungleLeaves },
  candy: { floor: B.pink, floor2: B.white, edge: B.magenta, post: B.oakFence, light: B.shroomlight, arch: B.lime, ground: B.pinkWool, deco: B.cake },
  night: { floor: B.darkOakPlanks, floor2: B.sprucePlanks, edge: B.blackstone, post: B.netherFence, light: B.jackOLantern, arch: B.red, ground: B.moss, deco: B.redWool },
  neon: { floor: B.black, floor2: B.gray, edge: B.purple, post: B.ironBars, light: B.seaLantern, arch: B.cyan, ground: B.blackGlass, deco: B.magenta },
};
export function buildDaruma(m) {
  const P = DARUMA_THEMES[m.theme] ?? DARUMA_THEMES.shrine;
  const g = darumaGeom(m);
  const { cx, F, w, startZ, goalZ } = g;
  const z0 = startZ - 7, z1 = g.statueZ + 6;
  build.fill(cx - w - 8, F - 4, z0 - 2, cx + w + 8, F + 18, z1 + 2, B.air);
  // 地面とコース
  build.fill(cx - w - 6, F - 1, z0, cx + w + 6, F - 1, z1, B.dirt);
  build.fill(cx - w - 6, F, z0, cx + w + 6, F, z1, P.ground);
  for (let z = z0; z <= z1; z++) build.fill(cx - w, F, z, cx + w, F, z, Math.floor((z - z0) / 4) % 2 ? P.floor2 : P.floor);
  build.fill(cx - w - 1, F, z0, cx - w - 1, F, z1, P.edge);
  build.fill(cx + w + 1, F, z0, cx + w + 1, F, z1, P.edge);
  // スタートライン / ゴールライン
  build.fill(cx - w, F, startZ, cx + w, F, startZ, B.white);
  for (let x = cx - w; x <= cx + w; x++) for (const z of [goalZ, goalZ + 1]) build.set(x, F, z, (x + z) & 1 ? B.black : B.white);
  build.fill(cx - w, F, goalZ + 2, cx + w, F, goalZ + 6, B.gold);
  // 見えない壁（横・後ろ・ゴールの奥）とさく
  build.fill(cx - w - 1, F + 1, z0, cx - w - 1, F + 4, goalZ + 6, B.barrier);
  build.fill(cx + w + 1, F + 1, z0, cx + w + 1, F + 4, goalZ + 6, B.barrier);
  build.fill(cx - w - 1, F + 1, z0, cx + w + 1, F + 4, z0, B.barrier);
  build.fill(cx - w - 1, F + 1, goalZ + 7, cx + w + 1, F + 4, goalZ + 7, B.barrier);
  for (let z = z0; z <= goalZ + 6; z += 4) {
    for (const x of [cx - w - 1, cx + w + 1]) {
      build.fill(x, F + 1, z, x, F + 2, z, P.post);
      build.set(x, F + 3, z, P.light);
    }
  }
  // アーチ（鳥居のような門）
  for (let z = startZ + 6; z < goalZ - 2; z += 14) {
    for (const x of [cx - w - 2, cx + w + 2]) build.fill(x, F + 1, z, x, F + 7, z, P.arch);
    build.fill(cx - w - 3, F + 8, z, cx + w + 3, F + 8, z, P.arch);
    build.fill(cx - w - 2, F + 6, z, cx + w + 2, F + 6, z, P.edge);
  }
  // 両わきのかざり
  for (let z = z0 + 2; z < z1 - 2; z += 7) {
    for (const x of [cx - w - 5, cx + w + 5]) {
      build.fill(x, F + 1, z, x, F + 3, z, B.oakLog);
      build.fill(x - 1, F + 4, z - 1, x + 1, F + 5, z + 1, P.deco);
    }
  }
  // だるま（赤い体・白い顔・黒い目）
  const sz = g.statueZ, sy = F + 5;
  for (let dx = -4; dx <= 4; dx++) {
    for (let dy = -4; dy <= 5; dy++) {
      for (let dz = -4; dz <= 4; dz++) {
        const q = (dx / 4.2) ** 2 + (dy / (dy < 0 ? 4.4 : 5.2)) ** 2 + (dz / 4.2) ** 2;
        if (q > 1) continue;
        const face = dz <= -2 && dy >= 0 && dy <= 3 && Math.abs(dx) <= 2;
        build.set(cx + dx, sy + dy, sz + dz, face ? B.whiteWool : B.redWool);
      }
    }
  }
  for (const ex of [-1, 1]) build.set(cx + ex, sy + 2, sz - 4, B.blackWool);
  build.fill(cx - 2, sy + 4, sz - 3, cx + 2, sy + 4, sz - 3, B.gold);
  // 信号ランプ（ゲーム中に 緑/赤 に変わる）
  const L = g.lamp;
  build.fill(L.x1 - 1, L.y1 - 1, L.z + 1, L.x2 + 1, L.y2 + 1, L.z + 1, B.black);
  build.fill(L.x1, L.y1, L.z, L.x2, L.y2, L.z, B.lime);
}

/** まとめて建築（テスト用） */
export function buildHub() {
  for (const _ of buildHubGen()) void _;
}

/**
 * 3x3 の柱のまわりを回るらせん階段（5x5 の外周 16 マスを 1 段ずつ上がる。どの段もとなり合っている）
 * 最後の 3 段の上はてっぺんの床と手すりに穴をあけて、頭をぶつけずに上がれるようにする → carve() で呼ぶ
 */
function spiralStairs(x, z, from, top, idsFn) {
  const ring = [];
  for (let i = -2; i < 2; i++) ring.push([2, i]);
  for (let i = 2; i > -2; i--) ring.push([i, 2]);
  for (let i = 2; i > -2; i--) ring.push([-2, i]);
  for (let i = -2; i < 2; i++) ring.push([i, -2]);
  const n = top - from - 1;
  for (let i = 0; i < n; i++) {
    const [ox, oz] = ring[i % 16];
    build.set(x + ox, from + 1 + i, z + oz, idsFn(i));
  }
  return () => {
    for (let i = Math.max(0, n - 3); i < n; i++) {
      const [ox, oz] = ring[i % 16];
      build.fill(x + ox, top, z + oz, x + ox, top + 1, z + oz, B.air);
    }
  };
}

/** 外側の 8 つのスポット（Hub を広げたぶん） */
function buildHubSpots() {
  // ---- 観覧車（回らないけど登れる） ----
  {
    const { x, z } = SPOTS.wheel;
    const cy = F + 9, R = 7;
    // 足（A 字）
    for (let i = 0; i <= 8; i++) {
      build.set(x - 4 + Math.round(i / 2), F + 1 + i, z - 1, B.iron);
      build.set(x + 4 - Math.round(i / 2), F + 1 + i, z - 1, B.iron);
      build.set(x - 4 + Math.round(i / 2), F + 1 + i, z + 1, B.iron);
      build.set(x + 4 - Math.round(i / 2), F + 1 + i, z + 1, B.iron);
    }
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      build.set(x + Math.round(Math.cos(a) * R), cy + Math.round(Math.sin(a) * R), z, B.whiteGlass);
    }
    const cab = [B.red, B.orange, B.yellow, B.lime, B.lightBlue, B.blue, B.purple, B.magenta];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      for (let t = 1; t < R; t++) build.set(x + Math.round(Math.cos(a) * t), cy + Math.round(Math.sin(a) * t), z, B.ironBars);
      const gx = x + Math.round(Math.cos(a) * R), gy = cy + Math.round(Math.sin(a) * R);
      // ゴンドラ（乗れる床つき）
      build.fill(gx - 1, gy - 2, z - 1, gx + 1, gy - 2, z + 1, cab[k]);
      build.set(gx, gy - 1, z + 1, B.lantern);
    }
    build.set(x, cy, z, B.seaLantern);
  }
  // ---- 温泉 ----
  {
    const { x, z } = SPOTS.onsen;
    disc(x, F, z, 6, (dx, dz, d) => (d > 4.6 ? B.stoneBricks : null));
    disc(x, F, z, 4.6, () => B.water);
    disc(x, F - 1, z, 4.6, () => B.water);
    disc(x, F - 2, z, 4.6, () => B.stone);
    disc(x, F + 1, z, 5.6, (dx, dz, d) => (d > 4.8 && (dx + dz) % 3 ? B.stone : null));
    for (const [dx, dz] of [[-5, 0], [5, 0]]) {
      build.fill(x + dx, F + 1, z + dz, x + dx, F + 4, z + dz, B.darkOakLog);
    }
    build.fill(x - 5, F + 5, z, x + 5, F + 5, z, B.redNetherBricks);
    build.set(x, F + 4, z, B.lantern);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      build.set(x + Math.round(Math.cos(a) * 2.5), F - 2, z + Math.round(Math.sin(a) * 2.5), B.froglight);
    }
  }
  // ---- すべり台（階段で登って氷を滑りおりる） ----
  {
    const { x, z } = SPOTS.slide;
    const H = 8;
    // 階段（西側を北から南へ）
    for (let i = 0; i < H; i++) build.fill(x - 5, F + 1, z - 6 + i, x - 4, F + 1 + i, z - 6 + i, B.quartzBricks);
    build.fill(x - 5, F + 1, z + 2, x - 2, F + H, z + 3, B.quartzBricks);
    // 滑る道（東へ 1 段ずつ下る青氷、両側はガラス）
    for (let i = 0; i < H; i++) {
      const sx = x - 2 + i;
      build.fill(sx, F + 1, z + 2, sx, F + H - 1 - i, z + 3, B.quartzBricks);
      build.fill(sx, F + H - i, z + 2, sx, F + H - i, z + 3, B.blueIce);
      build.set(sx, F + H - i + 1, z + 1, B.lbGlass);
      build.set(sx, F + H - i + 1, z + 4, B.lbGlass);
    }
    build.fill(x + 6, F, z + 1, x + 9, F, z + 4, B.slime);
  }
  // ---- 灯台（まわりのらせん階段で登る） ----
  {
    const { x, z } = SPOTS.lighthouse;
    const TOP = F + 21;
    for (let y = F + 1; y < TOP; y++) build.fill(x - 1, y, z - 1, x + 1, y, z + 1, Math.floor((y - F) / 3) % 2 ? B.red : B.white);
    const carve = spiralStairs(x, z, F, TOP, () => B.stoneBricks);
    disc(x, TOP, z, 3.6, () => B.stoneBricks);
    disc(x, TOP + 1, z, 3.6, (dx, dz, d) => (d > 2.8 ? B.ironBars : null));
    carve();
    build.fill(x, TOP + 1, z, x, TOP + 2, z, B.seaLantern);
    build.set(x, TOP + 3, z, B.glowstone);
    disc(x, TOP + 4, z, 1.5, () => B.red);
  }
  // ---- かぼちゃ畑 ----
  {
    const { x, z } = SPOTS.pumpkin;
    for (let dx = -5; dx <= 5; dx++) {
      for (let dz = -5; dz <= 5; dz++) {
        build.set(x + dx, F, z + dz, dz % 3 === 0 ? B.path : B.coarseDirt);
        if (dz % 3 !== 0 && (dx * 5 + dz * 3) % 4 === 0) build.set(x + dx, F + 1, z + dz, (dx + dz) % 3 ? B.pumpkin : B.jackOLantern);
      }
    }
    // かかし
    build.fill(x, F + 1, z, x, F + 3, z, B.oakFence);
    build.fill(x - 1, F + 3, z, x + 1, F + 3, z, B.hay);
    build.set(x, F + 4, z, B.jackOLantern);
    for (const [dx, dz] of [[-6, -6], [6, 6]]) build.fill(x + dx, F + 1, z + dz, x + dx, F + 2, z + dz, B.hay);
  }
  // ---- 雪だるま広場 ----
  {
    const { x, z } = SPOTS.snowman;
    disc(x, F, z, 6.5, (dx, dz, d) => (d < 2 ? B.packedIce : (dx * 3 + dz) % 5 === 0 ? B.ice : B.snowBlock));
    for (const [dx, dz] of [[-3, -2], [3, 2], [0, 4]]) {
      build.fill(x + dx, F + 1, z + dz, x + dx, F + 2, z + dz, B.snowBlock);
      build.set(x + dx, F + 3, z + dz, B.pumpkin);
    }
    for (const [dx, dz] of [[-5, 3], [5, -3]]) {
      build.fill(x + dx, F + 1, z + dz, x + dx, F + 4, z + dz, B.spruceLog);
      build.fill(x + dx - 1, F + 3, z + dz - 1, x + dx + 1, F + 4, z + dz + 1, B.spruceLeaves);
      build.set(x + dx, F + 5, z + dz, B.snowBlock);
    }
  }
  // ---- クリスタル洞窟（中に入れるドーム） ----
  {
    const { x, z } = SPOTS.crystal;
    const R = 5.5;
    for (let dy = 0; dy <= 6; dy++) {
      disc(x, F + 1 + dy, z, R, (dx, dz, d) => {
        const r3 = Math.hypot(d, dy);
        if (r3 > R + 0.5 || r3 < R - 0.6) return null;
        if (dy <= 2 && Math.abs(dz) <= 1 && dx < 0) return null; // 入口（広場側は西）
        return (dx + dy + dz) % 4 ? B.amethyst : B.calcite;
      });
    }
    // 入口は広場の方へ向ける
    const a = rad(SPOTS.crystal.deg + 180);
    const ex = x + Math.round(Math.cos(a) * R), ez = z + Math.round(Math.sin(a) * R);
    build.fill(ex - 1, F + 1, ez - 1, ex + 1, F + 3, ez + 1, B.air);
    disc(x, F, z, R, () => B.calcite);
    for (const [dx, dz, h] of [[2, 1, 3], [-2, -2, 2], [1, -3, 2], [-1, 3, 3]]) {
      build.fill(x + dx, F + 1, z + dz, x + dx, F + h, z + dz, B.amethyst);
      build.set(x + dx, F + h + 1, z + dz, B.endRod);
    }
    build.set(x, F + 6, z, B.froglight);
  }
  // ---- ピクニック ----
  {
    const { x, z } = SPOTS.picnic;
    for (let dx = -3; dx <= 3; dx++) for (let dz = -2; dz <= 2; dz++) build.set(x + dx, F + 1, z + dz, (dx + dz) & 1 ? B.redCarpet : B.whiteCarpet);
    build.set(x, F + 1, z, B.cake);
    for (const [dx, dz] of [[-5, -4], [5, 4], [-5, 4]]) {
      build.fill(x + dx, F + 1, z + dz, x + dx, F + 4, z + dz, B.oakLog);
      build.fill(x + dx - 2, F + 4, z + dz - 2, x + dx + 2, F + 5, z + dz + 2, B.oakLeaves);
      build.fill(x + dx - 1, F + 6, z + dz - 1, x + dx + 1, F + 6, z + dz + 1, B.oakLeaves);
    }
    build.set(x + 4, F + 1, z - 3, B.barrel);
    build.set(x + 5, F + 1, z - 3, B.barrel);
    build.set(x + 4, F + 2, z - 3, B.lantern);
  }
}

/** 広場とトラックのあいだの 8 つのエリア */
function buildHubAreas() {
  // ---- 池と橋 ----
  {
    const { x, z } = AREAS.pond;
    disc(x, F, z, 6.5, (dx, dz, d) => (d > 5.3 ? B.sand : B.water));
    disc(x, F - 1, z, 5.3, () => B.water);
    disc(x, F - 2, z, 5.3, () => B.sand);
    build.fill(x - 7, F + 1, z, x + 7, F + 1, z, B.sprucePlanks);
    build.fill(x - 7, F + 1, z - 1, x + 7, F + 1, z - 1, B.spruceFence);
    build.fill(x - 7, F + 1, z + 1, x + 7, F + 1, z + 1, B.spruceFence);
    build.fill(x - 7, F + 1, z - 1, x - 7, F + 1, z + 1, B.sprucePlanks);
    build.fill(x + 7, F + 1, z - 1, x + 7, F + 1, z + 1, B.sprucePlanks);
    build.fill(x - 6, F + 2, z, x + 6, F + 2, z, B.air);
    for (const sx of [-4, 0, 4]) build.set(x + sx, F + 2, z - 1, B.lantern);
  }
  // ---- 花畑 ----
  {
    const { x, z } = AREAS.garden;
    const flowers = [B.poppy, B.dandelion];
    for (let dx = -6; dx <= 6; dx++) {
      for (let dz = -6; dz <= 6; dz++) {
        if (Math.abs(dx) <= 1 || Math.abs(dz) <= 1) build.set(x + dx, F, z + dz, B.path);
        else if ((dx + dz) % 2 === 0) build.set(x + dx, F + 1, z + dz, flowers[(Math.abs(dx) + Math.abs(dz * 3)) % 2]);
      }
    }
    // まんなかの小さな噴水
    build.fill(x - 1, F + 1, z - 1, x + 1, F + 1, z + 1, B.quartz);
    build.set(x, F + 1, z, B.water);
    for (const [dx, dz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
      build.fill(x + dx, F + 1, z + dz, x + dx, F + 2, z + dz, B.oakFence);
      build.set(x + dx, F + 3, z + dz, B.lantern);
    }
  }
  // ---- ステージ ----
  {
    const { x, z } = AREAS.stage;
    // ダンスフロア
    const dance = [B.red, B.yellow, B.lime, B.lightBlue, B.magenta];
    for (let dx = -5; dx <= 5; dx++) for (let dz = -6; dz <= -1; dz++) build.set(x + dx, F, z + dz, dance[(Math.abs(dx) + Math.abs(dz)) % dance.length]);
    // 舞台・背景・屋根
    build.fill(x - 5, F + 1, z, x + 5, F + 1, z + 5, B.darkOakPlanks);
    build.fill(x - 5, F + 2, z + 6, x + 5, F + 7, z + 6, B.blackWool);
    for (let dx = -4; dx <= 4; dx += 2) build.set(x + dx, F + 5, z + 6, [B.redGlass, B.yellowGlass, B.limeGlass, B.cyanGlass, B.purpleGlass][(dx + 4) / 2]);
    for (const sx of [-5, 5]) build.fill(x + sx, F + 2, z, x + sx, F + 7, z, B.darkOakLog);
    build.fill(x - 5, F + 8, z, x + 5, F + 8, z + 6, B.darkOakPlanks);
    for (const sx of [-4, -1, 2, 4]) build.set(x + sx, F + 7, z + 1, B.froglight);
  }
  // ---- 迷路（コケの生け垣、まんなかにゴール） ----
  {
    const { x, z } = AREAS.maze;
    const N = 7, H = N; // 7x7 マス → 15x15 ブロック
    build.fill(x - H, F + 1, z - H, x + H, F + 2, z + H, B.moss);
    const rng = seeded(31337);
    const seen = new Set();
    const cell = (i, j) => ({ bx: x - H + 1 + i * 2, bz: z - H + 1 + j * 2 });
    const carve = (bx, bz) => build.fill(bx, F + 1, bz, bx, F + 2, bz, B.air);
    const stack = [[3, 3]];
    seen.add("3,3");
    carve(cell(3, 3).bx, cell(3, 3).bz);
    while (stack.length) {
      const [i, j] = stack[stack.length - 1];
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !seen.has(`${a},${b}`));
      if (!nb.length) {
        stack.pop();
        continue;
      }
      const [a, b] = nb[Math.floor(rng() * nb.length)];
      seen.add(`${a},${b}`);
      const c0 = cell(i, j), c1 = cell(a, b);
      carve((c0.bx + c1.bx) / 2, (c0.bz + c1.bz) / 2);
      carve(c1.bx, c1.bz);
      stack.push([a, b]);
    }
    // 入口（広場側）と出口（外側）
    carve(x + H, z);
    carve(x - H, z);
    build.set(x, F, z, B.gold);
  }
  // ---- 桜の広場 ----
  {
    const { x, z } = AREAS.cherry;
    disc(x, F, z, 6.5, (dx, dz) => ((dx + dz) & 1 ? B.pinkWool : B.moss));
    for (const [dx, dz] of CHERRY_TREES) {
      const tx = x + dx, tz = z + dz;
      build.fill(tx, F + 1, tz, tx, F + 4, tz, B.cherryLog);
      build.fill(tx - 2, F + 5, tz - 2, tx + 2, F + 6, tz + 2, B.cherryLeaves);
      build.fill(tx - 1, F + 7, tz - 1, tx + 1, F + 7, tz + 1, B.cherryLeaves);
      build.fill(tx, F + 5, tz, tx, F + 6, tz, B.cherryLog);
    }
    build.fill(x, F + 1, z, x, F + 2, z, B.oakFence);
    build.set(x, F + 3, z, B.bell);
  }
  // ---- トランポリン（高い台から飛び降りるとよくはねる） ----
  {
    const { x, z } = AREAS.trampoline;
    build.fill(x - 4, F, z - 4, x + 4, F, z + 4, B.yellow);
    build.fill(x - 3, F, z - 3, x + 3, F, z + 3, B.slime);
    build.set(x, F, z, B.redstoneLamp); // 真ん中の目印（乗ると真上にボーン！は hubtricks.js）
    // 飛び込み台（階段で登る）
    const tx = x + 6, tz = z - 4;
    for (let i = 0; i < 6; i++) build.fill(tx, F + 1, tz + i, tx + 1, F + 1 + i, tz + i, B.quartzBricks);
    build.fill(tx - 1, F + 6, tz + 5, tx + 1, F + 6, tz + 7, B.quartzBricks);
    build.fill(x + 3, F + 6, z + 1, x + 4, F + 6, z + 3, B.quartzBricks);
  }
  // ---- キャンプ ----
  {
    const { x, z } = AREAS.camp;
    disc(x, F, z, 6, (dx, dz, d) => (d < 2 ? B.cobble : B.coarseDirt));
    build.set(x, F + 1, z, B.campfire);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      build.set(x + Math.round(Math.cos(a) * 3.5), F + 1, z + Math.round(Math.sin(a) * 3.5), B.spruceLog);
    }
    for (const [dx, dz] of [[-6, 0], [6, 0], [0, -6], [0, 6]]) {
      build.fill(x + dx, F + 1, z + dz, x + dx, F + 2, z + dz, B.spruceFence);
      build.set(x + dx, F + 3, z + dz, B.lantern);
    }
  }
  // ---- 展望タワー（まわりのらせん階段で登る） ----
  {
    const { x, z } = AREAS.tower;
    const TOP = F + 17;
    build.fill(x - 1, F + 1, z - 1, x + 1, TOP - 1, z + 1, B.quartzBricks);
    for (let y = F + 4; y < TOP; y += 4) build.fill(x - 1, y, z - 1, x + 1, y, z + 1, B.seaLantern);
    const carve = spiralStairs(x, z, F, TOP, (i) => [B.lightBlue, B.white][i % 2]);
    disc(x, TOP, z, 3.2, () => B.quartz);
    disc(x, TOP + 1, z, 3.2, (dx, dz, d) => (d > 2.4 ? B.whiteGlass : null));
    // 最後の 3 段の真上は穴をあけて、頭がつかえずに展望台へ上がれるようにする
    carve();
    build.set(x, TOP + 1, z, B.lantern);
  }
  // 下から見える光（トラックの下）
  for (let k = 0; k < 40; k++) {
    const p = polar((k / 40) * 360, L.trackMid);
    build.set(p.x, F - 3 - (k % 3), p.z, k % 2 ? B.shroomlight : B.froglight);
  }
}

// =============================================================
//  METEOR FALL の装飾（床レイヤーは試合ごとに blockdrop.js が作る）
// =============================================================
function mushroom(x, y, z, h, cap = B.mushroomRed, r = 3) {
  build.fill(x, y, z, x, y + h, z, B.mushroomStem);
  disc(x, y + h + 1, z, r, (dx, dz, d) => (d > r - 1.2 || (dx + dz) % 3 ? cap : B.white));
  disc(x, y + h + 2, z, r - 1, () => cap);
}

const BD_DECOR = {
  sky: (x, z, k, m, cy) => {
    build.fill(x, m.killY + 2, z, x, cy + 8, z, k % 2 ? B.lbGlass : B.whiteGlass);
    for (let y = m.killY + 4; y <= cy + 8; y += 5) build.set(x, y, z, B.seaLantern);
    build.set(x, cy + 9, z, B.glowstone);
  },
  candy: (x, z, k, m, cy) => {
    for (let y = m.killY + 2; y <= cy + 4; y++) build.set(x, y, z, (y & 1) ? B.white : B.pink);
    const col = [B.magenta, B.lime, B.lightBlue, B.yellow][k % 4];
    disc(x, cy + 6, z, 2, () => col);
    build.fill(x, cy + 5, z, x, cy + 7, z, col);
    build.set(x, cy + 6, z, B.white);
  },
  lava: (x, z, k, m, cy) => {
    build.fill(x - 1, m.killY + 2, z - 1, x + 1, cy + 4, z + 1, B.obsidian);
    for (let y = m.killY + 5; y <= cy + 4; y += 6) build.fill(x - 1, y, z - 1, x + 1, y, z + 1, B.ochreLight);
    build.fill(x, cy + 5, z, x, cy + 7, z, k % 2 ? B.orange : B.red);
    build.set(x, cy + 8, z, B.shroomlight);
  },
  ocean: (x, z, k, m, cy) => {
    build.fill(x, m.killY + 2, z, x, cy + 6, z, B.prismarine);
    for (let y = m.killY + 3; y <= cy + 6; y += 4) build.set(x, y, z, B.seaLantern);
    disc(x, cy + 7, z, 2, (dx, dz, d) => (d < 1 ? B.seaLantern : B.cyan));
  },
  forest: (x, z, k, m, cy) => {
    if (k % 2) mushroom(x, m.killY + 2, z, cy - m.killY + 1, B.mushroomRed, 3);
    else mushroom(x, m.killY + 2, z, cy - m.killY - 4, B.brown, 4);
  },
  space: (x, z, k, m, cy) => {
    build.fill(x, m.killY + 2, z, x, cy + 8, z, k % 2 ? B.purpur : B.endStone);
    for (let y = m.killY + 4; y <= cy + 8; y += 4) build.set(x, y, z, B.froglight);
    build.fill(x, cy + 9, z, x, cy + 11, z, B.endRod);
    disc(x, cy + 2, z, 2, (dx, dz, d) => (d > 1.5 ? B.blackGlass : null));
  },
  desert: (x, z, k, m, cy) => {
    build.fill(x, m.killY + 2, z, x, cy + 5, z, k % 2 ? B.cutSandstone : B.chiseledSandstone);
    build.set(x, cy + 6, z, B.ochreLight);
    if (k % 2 === 0) {
      // ヤシの木
      build.fill(x, cy + 6, z, x, cy + 10, z, B.jungleLog);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) build.set(x + dx, cy + 10, z + dz, B.jungleLeaves);
      build.set(x, cy + 11, z, B.jungleLeaves);
    }
  },
  disco: (x, z, k, m, cy) => {
    const glass = [B.redGlass, B.orangeGlass, B.yellowGlass, B.limeGlass, B.cyanGlass, B.purpleGlass];
    for (let y = m.killY + 2; y <= cy + 8; y++) build.set(x, y, z, glass[(y + k) % glass.length]);
    build.set(x, cy + 9, z, B.froglight);
  },
};

export function buildBlockDropDecor(m) {
  const { x: cx, y: cy, z: cz } = m.center;
  const h = m.half;
  build.fill(cx - h, m.killY - 4, cz - h, cx + h, cy + 16, cz + h, B.air);
  const r = m.layers[0].r + 4;
  const n = 12;
  const deco = BD_DECOR[m.palette] ?? BD_DECOR.sky;
  for (let k = 0; k < n; k++) {
    const a = (k * Math.PI * 2) / n;
    deco(cx + Math.round(Math.cos(a) * r), cz + Math.round(Math.sin(a) * r), k, m, cy);
  }
  // 一番下に見える「奈落」の目印
  const kr = m.layers[m.layers.length - 1].r + 2;
  const deep = { sky: B.whiteWool, candy: B.pinkWool, lava: B.orange, ocean: B.blue, forest: B.green, space: B.black, desert: B.yellow, disco: B.purple }[m.palette] ?? B.whiteWool;
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 + 0.3;
    const x = cx + Math.round(Math.cos(a) * kr), z = cz + Math.round(Math.sin(a) * kr);
    build.fill(x - 3, m.killY + 3, z - 2, x + 3, m.killY + 4, z + 2, deep);
  }
}

// =============================================================
//  鬼ごっこ：共通パーツ
// =============================================================
function tagFrame(m, floor, wallIds) {
  const { x: cx, z: cz } = m.center;
  const F = m.floorY, H = m.half;
  build.fill(cx - H - 3, F - 6, cz - H - 3, cx + H + 3, F + 34, cz + H + 3, B.air);
  build.fill(cx - H, F - 1, cz - H, cx + H, F - 1, cz + H, B.stone);
  build.fill(cx - H, F, cz - H, cx + H, F, cz + H, floor);
  walls(cx - H, cz - H, cx + H, cz + H, F + 1, F + 3, wallIds);
  walls(cx - H, cz - H, cx + H, cz + H, F + 4, F + 28, B.barrier);
  build.fill(cx - H, F + 29, cz - H, cx + H, F + 29, cz + H, B.barrier);
}

function house(x1, z1, x2, z2, F, h, wall, roof, accent, rooftop = true, floor = B.oakPlanks, light = B.seaLantern) {
  build.fill(x1, F, z1, x2, F + h, z2, wall, "hollow");
  build.fill(x1, F + h, z1, x2, F + h, z2, roof);
  build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, floor);
  const mx = Math.floor((x1 + x2) / 2), mz = Math.floor((z1 + z2) / 2);
  build.set(mx, F + h, mz, light);
  build.fill(mx - 1, F + 1, z1, mx + 1, F + 2, z1, B.air);
  build.fill(mx - 1, F + 1, z2, mx + 1, F + 2, z2, B.air);
  build.fill(x1, F + 1, mz - 1, x1, F + 2, mz + 1, B.air);
  build.fill(x2, F + 1, mz - 1, x2, F + 2, mz + 1, B.air);
  for (let x = x1 + 2; x <= x2 - 2; x += 3) if (Math.abs(x - mx) > 1) {
    build.set(x, F + 2, z1, B.glass);
    build.set(x, F + 2, z2, B.glass);
  }
  build.fill(x1, F + h - 1, z1, x2, F + h - 1, z1, accent);
  build.fill(x1, F + h - 1, z2, x2, F + h - 1, z2, accent);
  if (rooftop) {
    for (let i = 0; i < h; i++) build.fill(x2 + 1, F + 1, z1 + i, x2 + 1, F + i, z1 + i, roof);
    build.fill(x1, F + h + 1, z1, x1, F + h + 1, z2, B.whiteGlass);
  }
}

function tree(x, z, F, log = B.oakLog, leaves = B.oakLeaves, h = 5) {
  build.fill(x - 2, F + h - 1, z - 2, x + 2, F + h, z + 2, leaves);
  build.fill(x - 1, F + h + 1, z - 1, x + 1, F + h + 1, z + 1, leaves);
  build.fill(x, F + 1, z, x, F + h, z, log);
}

function lollipop(x, z, F, col, h = 5) {
  build.fill(x, F + 1, z, x, F + h, z, B.white);
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    if (dx * dx + dy * dy > 5) continue;
    build.set(x + dx, F + h + 2 + dy, z, (dx + dy) & 1 ? col : B.white);
  }
}

// =============================================================
//  鬼ごっこ：街タイプのマップ（テーマごとに素材と区画の種類が変わる）
//  5x5=25 区画（各18x18）＋幅5の道路
// =============================================================
const CITY = {
  town: {
    floor: B.grass, edge: B.stoneBricks, road: B.gray, curb: B.lightGray, line: B.yellow,
    walls: [B.white, B.bricks, B.cyan, B.yellow, B.lightGray, B.quartz, B.orange, B.blue],
    roofs: [B.gray, B.black, B.lightBlue, B.red], accents: [B.magenta, B.cyan, B.lime, B.pink, B.yellow, B.lightBlue, B.orange, B.purple],
    tree: [B.oakLog, B.oakLeaves], light: B.seaLantern, post: B.oakFence, inside: B.oakPlanks,
    kinds: ["house", "tower", "park", "market", "lot", "house", "maze", "house", "playground", "tower", "house", "market"],
  },
  harbor: {
    floor: B.sand, edge: B.sprucePlanks, road: B.sprucePlanks, curb: B.smoothStone, line: B.white,
    walls: [B.white, B.lightBlue, B.blue, B.cyan, B.whiteTerracotta, B.yellow],
    roofs: [B.blue, B.red, B.oxCopper, B.orange], accents: [B.orange, B.yellow, B.red, B.white],
    tree: [B.jungleLog, B.jungleLeaves], light: B.lantern, post: B.spruceFence, inside: B.sprucePlanks,
    kinds: ["house", "containers", "dock", "market", "lighthouse", "house", "containers", "boat", "house", "park", "dock", "playground"],
  },
  snow: {
    floor: B.snowBlock, edge: B.spruceLog, road: B.smoothStone, curb: B.packedIce, line: B.lightBlue,
    walls: [B.sprucePlanks, B.birchPlanks, B.stoneBricks, B.spruceLog, B.white],
    roofs: [B.snowBlock, B.red, B.darkOakPlanks, B.spruceLog], accents: [B.red, B.lightBlue, B.white, B.lime],
    tree: [B.spruceLog, B.spruceLeaves], light: B.lantern, post: B.spruceFence, inside: B.sprucePlanks,
    kinds: ["house", "rink", "park", "house", "market", "tower", "snowfort", "house", "maze", "park", "house", "rink"],
  },
  candy: {
    floor: B.pinkWool, edge: B.white, road: B.white, curb: B.pink, line: B.magenta,
    walls: [B.pink, B.magenta, B.lightBlue, B.yellow, B.white, B.lime],
    roofs: [B.white, B.brown, B.red, B.lightBlue], accents: [B.magenta, B.yellow, B.lime, B.cyan, B.orange],
    tree: null, light: B.froglight, post: B.white, inside: B.white,
    kinds: ["house", "candypark", "tower", "cakes", "house", "maze", "candypark", "playground", "house", "tower", "cakes", "house"],
  },
  nether: {
    floor: B.netherrack, edge: B.blackstone, road: B.blackstone, curb: B.netherBricks, line: B.orange,
    walls: [B.netherBricks, B.redNetherBricks, B.blackstone, B.crimsonPlanks, B.warpedPlanks],
    roofs: [B.netherWart, B.warpedWart, B.black, B.obsidian], accents: [B.orange, B.yellow, B.shroomlight, B.red],
    tree: [B.crimsonStem, B.netherWart], light: B.shroomlight, post: B.netherFence, inside: B.crimsonPlanks,
    kinds: ["house", "tower", "park", "lot", "house", "fortress", "maze", "house", "market", "tower", "fortress", "playground"],
  },
};

function cityKind(kind, P, x1, z1, x2, z2, F, rng) {
  const ac = R(rng, P.accents);
  const mx = Math.floor((x1 + x2) / 2), mz = Math.floor((z1 + z2) / 2);
  const treeAt = (x, z, h = 5) => (P.tree ? tree(x, z, F, P.tree[0], P.tree[1], h) : lollipop(x, z, F, R(rng, P.accents), h));
  switch (kind) {
    case "house": {
      const h = 4 + Math.floor(rng() * 4);
      house(x1 + 2, z1 + 2, x2 - 3, z2 - 4, F, h, R(rng, P.walls), R(rng, P.roofs), ac, true, P.inside, P.light);
      build.fill(x1 + 1, F + 1, z2 - 1, x1 + 3, F + 1, z2 - 1, B.hay);
      break;
    }
    case "tower":
    case "lighthouse": {
      const h = kind === "lighthouse" ? 14 : 12;
      const wall = kind === "lighthouse" ? B.white : R(rng, P.walls);
      build.fill(x1 + 5, F, z1 + 5, x2 - 5, F + h, z2 - 5, wall, "hollow");
      build.fill(x1 + 6, F, z1 + 6, x2 - 6, F, z2 - 6, P.inside);
      for (let y = F + 2; y < F + h; y += 3) {
        build.fill(x1 + 5, y, z1 + 5, x2 - 5, y, z1 + 5, kind === "lighthouse" ? B.red : B.lbGlass);
        build.fill(x1 + 5, y, z2 - 5, x2 - 5, y, z2 - 5, kind === "lighthouse" ? B.red : B.lbGlass);
      }
      build.fill(x1 + 5, F + h, z1 + 5, x2 - 5, F + h, z2 - 5, ac);
      build.fill(mx - 1, F + 1, z1 + 5, mx + 1, F + 2, z1 + 5, B.air);
      const steps = [];
      for (let i = 0; i < 9; i++) steps.push([x1 + 4 + i, z1 + 4]);
      for (let i = 0; i < 9; i++) steps.push([x2 - 4, z1 + 4 + i]);
      steps.forEach(([sx, sz], i) => build.set(sx, F + 1 + Math.floor((i * h) / steps.length), sz, i % 4 === 3 ? ac : B.white));
      build.set(x2 - 4, F + h, z2 - 5, B.white);
      build.set(mx, F + h + 1, mz, kind === "lighthouse" ? B.froglight : P.light);
      break;
    }
    case "park":
      build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, P === CITY.snow ? B.snowBlock : P === CITY.nether ? B.netherWart : B.grass);
      treeAt(x1 + 4, z1 + 4);
      treeAt(x2 - 4, z2 - 4);
      treeAt(x1 + 4, z2 - 4, 4);
      treeAt(x2 - 4, z1 + 4, 6);
      build.fill(mx - 1, F, z1 + 1, mx + 1, F, z2 - 1, B.path);
      for (const z of [z1 + 6, z1 + 11]) build.fill(x2 - 3, F + 1, z, x2 - 1, F + 1, z, P.inside);
      for (let i = 0; i < 7; i++) build.set(x1 + 2 + Math.floor(rng() * 14), F + 1, z1 + 2 + Math.floor(rng() * 14), R(rng, [B.poppy, B.dandelion]));
      break;
    case "market":
    case "cakes":
      for (const [sx, sz] of [[2, 2], [10, 2], [2, 10], [10, 10]]) {
        const ax = x1 + sx, az = z1 + sz;
        if (kind === "cakes") {
          build.fill(ax, F + 1, az, ax + 4, F + 2, az + 4, R(rng, [B.brown, B.white, B.pink]));
          build.fill(ax, F + 3, az, ax + 4, F + 3, az + 4, R(rng, [B.white, B.pink, B.yellow]));
          build.set(ax + 2, F + 4, az + 2, B.cake);
          build.set(ax + 2, F + 5, az + 2, B.air);
          continue;
        }
        for (const [px, pz] of [[0, 0], [4, 0], [0, 4], [4, 4]]) build.fill(ax + px, F + 1, az + pz, ax + px, F + 3, az + pz, P.post);
        build.fill(ax, F + 4, az, ax + 4, F + 4, az + 4, R(rng, [B.redWool, B.whiteWool, B.blueWool, B.greenWool, B.yellowWool]));
        build.fill(ax + 1, F + 1, az + 2, ax + 3, F + 1, az + 2, P.inside);
        build.set(ax + 2, F + 2, az + 2, R(rng, [B.melon, B.hay, B.lantern, B.barrel]));
      }
      break;
    case "lot":
      build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, B.gray);
      for (let i = 0; i < 3; i++) for (const side of [0, 1]) {
        const ax = x1 + 2 + i * 5, az = side ? z2 - 6 : z1 + 2;
        build.fill(ax, F + 1, az, ax + 2, F + 1, az + 4, R(rng, [B.red, B.blue, B.yellow, B.white, B.lime]));
        build.fill(ax, F + 2, az + 1, ax + 2, F + 2, az + 3, B.lbGlass);
      }
      build.fill(x1 + 1, F, mz, x2 - 1, F, mz, B.white);
      break;
    case "maze": {
      // 生け垣（または壁）の迷路。ところどころ低い壁で飛び越えられる
      const wall = P === CITY.candy ? B.pink : P === CITY.nether ? B.netherWart : P === CITY.snow ? B.snowBlock : B.oakLeaves;
      build.fill(x1 + 1, F + 1, z1 + 1, x2 - 1, F + 2, z2 - 1, wall, "hollow");
      build.fill(x1 + 2, F + 1, z1 + 2, x2 - 2, F + 2, z2 - 2, B.air);
      for (let i = x1 + 3; i <= x2 - 3; i += 3) {
        const gap = z1 + 2 + Math.floor(rng() * 13);
        build.fill(i, F + 1, z1 + 2, i, F + (rng() < 0.3 ? 1 : 2), z2 - 2, wall);
        build.fill(i, F + 1, gap, i, F + 2, gap + 1, B.air);
      }
      for (const [x, z] of [[mx, z1 + 1], [mx, z2 - 1], [x1 + 1, mz], [x2 - 1, mz]]) build.fill(x, F + 1, z, x, F + 2, z, B.air);
      build.set(mx, F + 1, mz, P.light);
      break;
    }
    case "playground":
      // パルクールの足場
      build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, B.lightGray);
      for (let i = 0; i < 9; i++) {
        const x = x1 + 2 + Math.floor(rng() * 13), z = z1 + 2 + Math.floor(rng() * 13);
        const hh = 1 + (i % 4);
        build.fill(x, F + 1, z, x + 1, F + hh, z + 1, R(rng, P.accents));
      }
      build.fill(mx - 1, F + 1, mz - 1, mx + 1, F + 5, mz + 1, R(rng, P.walls));
      build.set(mx, F + 6, mz, P.light);
      break;
    case "containers":
      build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, B.smoothStone);
      for (let i = 0; i < 4; i++) {
        const ax = x1 + 2 + (i % 2) * 8, az = z1 + 2 + Math.floor(i / 2) * 8;
        const col = R(rng, [B.red, B.blue, B.orange, B.lime, B.cyan]);
        build.fill(ax, F + 1, az, ax + 5, F + 3, az + 2, col);
        if (rng() < 0.6) build.fill(ax + 1, F + 4, az, ax + 4, F + 6, az + 2, R(rng, [B.red, B.blue, B.yellow]));
        build.fill(ax + 6, F + 1, az, ax + 6, F + 3, az, B.white); // 登れる段
      }
      break;
    case "dock":
      build.fill(x1 + 1, F - 1, z1 + 1, x2 - 1, F - 1, z2 - 1, B.sand);
      build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, B.water);
      build.fill(mx - 1, F, z1 + 1, mx + 1, F, z2 - 1, B.sprucePlanks);
      build.fill(x1 + 1, F, mz - 1, x2 - 1, F, mz + 1, B.sprucePlanks);
      for (const [x, z] of [[mx - 2, z1 + 2], [mx + 2, z2 - 2], [x1 + 2, mz + 2], [x2 - 2, mz - 2]]) {
        build.fill(x, F, z, x, F + 1, z, B.spruceLog);
        build.set(x, F + 2, z, B.lantern);
      }
      break;
    case "boat":
      build.fill(x1 + 1, F - 1, z1 + 1, x2 - 1, F - 1, z2 - 1, B.sand);
      build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, B.water);
      build.fill(x1 + 4, F, z1 + 3, x2 - 4, F + 2, z2 - 3, B.darkOakPlanks, "hollow");
      build.fill(x1 + 5, F + 1, z1 + 4, x2 - 5, F + 2, z2 - 4, B.air);
      build.fill(x1 + 5, F, z1 + 4, x2 - 5, F, z2 - 4, B.sprucePlanks);
      build.fill(mx, F + 1, mz, mx, F + 9, mz, B.spruceLog);
      build.fill(mx - 3, F + 5, mz, mx + 3, F + 8, mz, B.whiteWool);
      build.fill(x1 + 4, F + 1, mz - 1, x1 + 4, F + 1, mz + 1, B.air);
      break;
    case "rink":
      build.fill(x1 + 2, F, z1 + 2, x2 - 2, F, z2 - 2, B.ice);
      build.fill(x1 + 2, F + 1, z1 + 2, x2 - 2, F + 1, z2 - 2, B.whiteWool, "hollow");
      build.fill(x1 + 3, F + 1, z1 + 3, x2 - 3, F + 1, z2 - 3, B.air);
      for (const [x, z] of [[mx, z1 + 2], [mx, z2 - 2], [x1 + 2, mz], [x2 - 2, mz]]) build.set(x, F + 1, z, B.air);
      break;
    case "snowfort":
      build.fill(x1 + 3, F + 1, z1 + 3, x2 - 3, F + 3, z2 - 3, B.snowBlock, "hollow");
      build.fill(x1 + 4, F + 1, z1 + 4, x2 - 4, F + 3, z2 - 4, B.air);
      for (let x = x1 + 3; x <= x2 - 3; x += 2) {
        build.set(x, F + 4, z1 + 3, B.snowBlock);
        build.set(x, F + 4, z2 - 3, B.snowBlock);
      }
      build.fill(mx - 1, F + 1, z1 + 3, mx + 1, F + 2, z1 + 3, B.air);
      build.fill(mx - 1, F + 1, z2 - 3, mx + 1, F + 2, z2 - 3, B.air);
      build.fill(x2 - 2, F + 1, z1 + 5, x2 - 2, F + 1, z1 + 5, B.snowBlock);
      build.fill(x2 - 2, F + 1, z1 + 6, x2 - 2, F + 2, z1 + 6, B.snowBlock);
      build.set(mx, F + 1, mz, B.lantern);
      break;
    case "candypark":
      build.fill(x1 + 1, F, z1 + 1, x2 - 1, F, z2 - 1, B.lime);
      for (const [x, z] of [[x1 + 4, z1 + 4], [x2 - 4, z2 - 4], [x1 + 4, z2 - 4], [x2 - 4, z1 + 4]]) lollipop(x, z, F, R(rng, P.accents), 4 + Math.floor(rng() * 3));
      disc(mx, F + 1, mz, 3, (dx, dz, d) => (d > 2 ? B.brown : B.white));
      build.set(mx, F + 2, mz, B.cake);
      break;
    case "fortress":
      build.fill(x1 + 2, F + 1, z1 + 2, x2 - 2, F + 6, z2 - 2, B.netherBricks, "hollow");
      build.fill(x1 + 3, F + 1, z1 + 3, x2 - 3, F + 5, z2 - 3, B.air);
      build.fill(x1 + 3, F + 6, z1 + 3, x2 - 3, F + 6, z2 - 3, B.air);
      for (const [x, z] of [[mx, z1 + 2], [mx, z2 - 2], [x1 + 2, mz], [x2 - 2, mz]]) build.fill(x - (x === mx ? 1 : 0), F + 1, z - (z === mz ? 1 : 0), x + (x === mx ? 1 : 0), F + 3, z + (z === mz ? 1 : 0), B.air);
      for (let i = 0; i < 6; i++) build.set(x1 + 3 + i, F + 1 + i, z1 + 3, B.redNetherBricks);
      for (const [x, z] of [[x1 + 2, z1 + 2], [x2 - 2, z1 + 2], [x1 + 2, z2 - 2], [x2 - 2, z2 - 2]]) build.set(x, F + 7, z, B.shroomlight);
      break;
    default: {
      // 広場: 段々のステージ
      build.fill(x1 + 2, F, z1 + 2, x2 - 2, F, z2 - 2, B.smoothStone);
      build.fill(x1 + 4, F + 1, z1 + 4, x2 - 4, F + 1, z2 - 4, ac);
      build.fill(x1 + 6, F + 2, z1 + 6, x2 - 6, F + 2, z2 - 6, B.white);
      build.set(mx, F + 3, mz, P.light);
    }
  }
}

export function buildTagCity(m) {
  const P = CITY[m.theme] ?? CITY.town;
  const { x: cx, z: cz } = m.center;
  const F = m.floorY, H = m.half;
  const rng = seeded([...m.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0);
  tagFrame(m, P.floor, P.edge);

  const CELL = 18, ROAD = 5, N = 5;
  const start = -Math.floor((N * CELL + (N - 1) * ROAD) / 2);
  const cells = [];
  for (let i = 0; i < N; i++) cells.push(start + i * (CELL + ROAD));
  const roads = cells.slice(0, -1).map((c) => c + CELL + Math.floor(ROAD / 2));
  // 道路
  for (const o of roads) {
    build.fill(cx + o - 2, F, cz - H + 1, cx + o + 2, F, cz + H - 1, P.curb);
    build.fill(cx - H + 1, F, cz + o - 2, cx + H - 1, F, cz + o + 2, P.curb);
  }
  for (const o of roads) {
    build.fill(cx + o - 1, F, cz - H + 1, cx + o + 1, F, cz + H - 1, P.road);
    build.fill(cx - H + 1, F, cz + o - 1, cx + H - 1, F, cz + o + 1, P.road);
    for (let i = -H + 2; i <= H - 2; i += 4) {
      build.set(cx + o, F, cz + i, P.line);
      build.set(cx + i, F, cz + o, P.line);
    }
  }
  // 区画
  let idx = Math.floor(rng() * P.kinds.length);
  const mid = Math.floor(N / 2);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x1 = cx + cells[i], z1 = cz + cells[j], x2 = x1 + CELL - 1, z2 = z1 + CELL - 1;
      if (i === mid && j === mid) {
        // 中央広場と噴水（鬼のスタート地点）
        const px = Math.floor((x1 + x2) / 2), pz = Math.floor((z1 + z2) / 2);
        disc(px, F, pz, 8, (dx, dz, d) => (d > 7 ? B.white : P.curb));
        disc(px, F + 1, pz, 4, (dx, dz, d) => (d >= 3 ? B.prismarine : d > 0.5 ? B.lbGlass : null));
        // ランタンは積めない（上のが落ちてアイテムになる）ので、柱の上に 1 個だけ
        build.fill(px, F + 1, pz, px, F + 3, pz, P.post);
        build.set(px, F + 4, pz, P.light);
        continue;
      }
      cityKind(P.kinds[idx++ % P.kinds.length], P, x1, z1, x2, z2, F, rng);
    }
  }
  // 街灯
  for (const o of roads) {
    for (let i = -H + 6; i <= H - 6; i += 12) {
      for (const [x, z] of [[cx + o + 3, cz + i], [cx + i, cz + o - 3]]) {
        build.fill(x, F + 1, z, x, F + 3, z, P.post);
        build.set(x, F + 4, z, P.light);
      }
    }
  }
  buildGimmicks(m);
}

// =============================================================
//  鬼ごっこ：遺跡タイプ（ジャングル / 砂漠）
// =============================================================
const TAG_RUINS = {
  ruins: {
    floor: B.grass, edge: B.mossy, patches: [B.moss, B.coarseDirt, B.path, B.mossy], a: B.stoneBricks, b: B.mossyBricks,
    crack: B.crackedBricks, top: B.chiseledBricks, tree: [B.jungleLog, B.jungleLeaves], bush: B.jungleLeaves, light: B.lantern, wall: B.cobbleWall,
  },
  desert: {
    floor: B.sand, edge: B.sandstone, patches: [B.redSand, B.smoothSandstone, B.yellow, B.orangeTerracotta], a: B.sandstone, b: B.cutSandstone,
    crack: B.smoothSandstone, top: B.chiseledSandstone, tree: [B.jungleLog, B.jungleLeaves], bush: B.oakLeaves, light: B.ochreLight, wall: B.sandstone,
  },
};

export function buildTagRuins(m) {
  const P = TAG_RUINS[m.theme] ?? TAG_RUINS.ruins;
  const { x: cx, z: cz } = m.center;
  const F = m.floorY, H = m.half;
  const rng = seeded(m.theme === "desert" ? 4471 : 9917);
  tagFrame(m, P.floor, P.edge);
  const rx = () => cx - H + 3 + Math.floor(rng() * (H * 2 - 6));
  const rz = () => cz - H + 3 + Math.floor(rng() * (H * 2 - 6));
  const nearCenter = (x, z, r) => Math.abs(x - cx) < r && Math.abs(z - cz) < r;

  for (let i = 0; i < 110; i++) {
    const x = rx(), z = rz(), s = 1 + Math.floor(rng() * 3);
    build.fill(x - s, F, z - s, x + s, F, z + s, R(rng, P.patches));
  }
  // 中央の段々ピラミッド（下に十字トンネル）
  const PR = 14;
  for (let i = 0; i < 7; i++) {
    const r = PR - i * 2;
    build.fill(cx - r, F + 1 + i, cz - r, cx + r, F + 1 + i, cz + r, i % 2 ? P.b : P.a);
  }
  build.fill(cx - 1, F + 8, cz - 1, cx + 1, F + 8, cz + 1, P.top);
  build.set(cx, F + 9, cz, B.gold);
  build.set(cx, F + 10, cz, B.seaLantern);
  build.fill(cx - PR, F + 1, cz - 1, cx + PR, F + 2, cz + 1, B.air);
  build.fill(cx - 1, F + 1, cz - PR, cx + 1, F + 2, cz + PR, B.air);
  build.fill(cx - 2, F + 1, cz - 2, cx + 2, F + 2, cz + 2, B.air);
  build.fill(cx - 1, F + 3, cz - 1, cx + 1, F + 3, cz + 1, B.shroomlight);

  // 柱の環（2重）
  for (const [rad, n] of [[22, 16], [38, 24]]) {
    for (let k = 0; k < n; k++) {
      const a = (k * Math.PI * 2) / n;
      const x = cx + Math.round(Math.cos(a) * rad), z = cz + Math.round(Math.sin(a) * rad);
      const h = 2 + Math.floor(rng() * 5);
      build.fill(x, F + 1, z, x, F + h, z, R(rng, [P.a, P.b, P.crack]));
      if (k % 2 === 0) build.set(x, F + h + 1, z, P.top);
    }
  }
  // L字の崩れた壁
  for (let i = 0; i < 26; i++) {
    const x = rx(), z = rz();
    if (nearCenter(x, z, 18)) continue;
    const len = 4 + Math.floor(rng() * 6);
    const ids = R(rng, [P.b, P.crack, P.a]);
    build.fill(x, F + 1, z, x + len, F + 2, z, ids);
    build.fill(x, F + 1, z, x, F + 2, z + len - 1, ids);
    build.set(x + 2, F + 2, z, B.air);
  }
  // 四隅の神殿（屋根に登れる）
  const T = H - 12;
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const tx = cx + sx * T, tz = cz + sz * T;
    build.fill(tx - 6, F, tz - 6, tx + 6, F + 6, tz + 6, P.b, "hollow");
    build.fill(tx - 5, F, tz - 5, tx + 5, F, tz + 5, P.top);
    build.fill(tx - 1, F + 1, tz - 6, tx + 1, F + 3, tz + 6, B.air);
    build.fill(tx - 6, F + 1, tz - 1, tx + 6, F + 3, tz + 1, B.air);
    build.fill(tx - 2, F + 6, tz - 2, tx + 2, F + 6, tz + 2, B.air);
    build.set(tx, F + 1, tz, P.light);
    for (let i = 0; i < 6; i++) build.set(tx + 7, F + 1 + i, tz - 5 + i, P.a);
  }
  // 中間の小さな遺跡（4方向）
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const tx = cx + sx * 30, tz = cz + sz * 30;
    build.fill(tx - 4, F + 1, tz - 4, tx + 4, F + 4, tz + 4, P.a, "hollow");
    build.fill(tx - 3, F + 1, tz - 3, tx + 3, F + 4, tz + 3, B.air);
    build.fill(tx - 1, F + 1, tz - 4, tx + 1, F + 2, tz + 4, B.air);
    build.fill(tx - 4, F + 1, tz - 1, tx + 4, F + 2, tz + 1, B.air);
    build.set(tx, F + 1, tz, P.light);
  }
  // 木と茂み
  for (let i = 0; i < 34; i++) {
    const x = rx(), z = rz();
    if (nearCenter(x, z, 17)) continue;
    tree(x, z, F, P.tree[0], P.tree[1], 5 + Math.floor(rng() * 4));
  }
  for (let i = 0; i < 50; i++) {
    const x = rx(), z = rz();
    if (nearCenter(x, z, 15)) continue;
    build.set(x, F + 1, z, P.bush);
  }
  // 灯り
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6 + 0.2;
    const x = cx + Math.round(Math.cos(a) * 17), z = cz + Math.round(Math.sin(a) * 17);
    build.fill(x, F + 1, z, x, F + 2, z, P.wall);
    build.set(x, F + 3, z, P.light);
  }
  buildGimmicks(m);
}

// =============================================================
//  雪合戦: 左右対称のフィールド（赤陣 = 北 / 青陣 = 南）
// =============================================================
const SNOW_FIELD = {
  snow: { floor: [B.snowBlock, B.snowBlock, B.packedIce], wall: B.packedIce, cover: B.snowBlock, top: B.ice, line: B.lightBlue, light: B.lantern, deco: "spruce" },
  candy: { floor: [B.pink, B.white], wall: B.white, cover: B.pink, top: B.magenta, line: B.magenta, light: B.seaLantern, deco: "lollipop" },
  beach: { floor: [B.sand, B.sand, B.smoothSandstone], wall: B.cutSandstone, cover: B.sandstone, top: B.smoothSandstone, line: B.lightBlue, light: B.seaLantern, deco: "palm" },
  forest: { floor: [B.grass, B.grass, B.moss], wall: B.mossy, cover: B.oakLog, top: B.oakLeaves, line: B.path, light: B.lantern, deco: "oak" },
  nether: { floor: [B.netherrack, B.netherrack, B.blackstone], wall: B.netherBricks, cover: B.blackstone, top: B.redNetherBricks, line: B.orange, light: B.shroomlight, deco: "crimson" },
  castle: { floor: [B.stoneBricks, B.mossyBricks, B.crackedBricks], wall: B.stoneBricks, cover: B.cobble, top: B.chiseledBricks, line: B.gold, light: B.lantern, deco: "banner" },
};

function buildSnowField(m) {
  const T = SNOW_FIELD[m.theme] ?? SNOW_FIELD.snow;
  const { x: cx, z: cz } = m.center;
  const F = m.floorY, H = m.half;
  const rng = seeded([...m.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 5) >>> 0);
  build.fill(cx - H - 4, F - 4, cz - H - 4, cx + H + 4, F + 20, cz + H + 4, B.air);
  build.fill(cx - H, F - 1, cz - H, cx + H, F - 1, cz + H, B.stone);
  for (let dx = -H; dx <= H; dx++) {
    for (let dz = -H; dz <= H; dz++) {
      let ids = T.floor[Math.floor(rng() * T.floor.length)];
      if (dz === 0) ids = T.line;
      if (Math.abs(dz) >= H - 6 && Math.abs(dx) <= 7) ids = dz < 0 ? B.redWool : B.blueWool;
      build.set(cx + dx, F, cz + dz, ids);
    }
  }
  walls(cx - H, cz - H, cx + H, cz + H, F + 1, F + 2, T.wall);
  walls(cx - H, cz - H, cx + H, cz + H, F + 3, F + 12, B.barrier);
  // 遮蔽物（x と z の両方で左右対称に置く）
  const mirror = (fn) => {
    for (const sx of [1, -1]) for (const sz of [1, -1]) fn(sx, sz);
  };
  const pieces = [];
  for (let i = 0; i < 7; i++) {
    const x = 2 + Math.floor(rng() * (H - 6)), z = 3 + Math.floor(rng() * (H - 12));
    const along = rng() < 0.5, len = 2 + Math.floor(rng() * 3), h = rng() < 0.3 ? 1 : 2;
    pieces.push({ x, z, along, len, h });
  }
  for (const pc of pieces) {
    mirror((sx, sz) => {
      const x1 = cx + sx * pc.x, z1 = cz + sz * pc.z;
      const x2 = pc.along ? x1 + sx * pc.len : x1, z2 = pc.along ? z1 : z1 + sz * pc.len;
      build.fill(Math.min(x1, x2), F + 1, Math.min(z1, z2), Math.max(x1, x2), F + pc.h, Math.max(z1, z2), T.cover);
      if (pc.h === 2) build.set(x1, F + 3, z1, T.top);
    });
  }
  // 陣地の前の砦（すき間つき）
  for (const sz of [1, -1]) {
    const z = cz + sz * (H - 9);
    for (let dx = -8; dx <= 8; dx++) {
      if (Math.abs(dx) === 2 || Math.abs(dx) === 6) continue;
      build.fill(cx + dx, F + 1, z, cx + dx, F + 2, z, T.wall);
      if (dx % 2 === 0) build.set(cx + dx, F + 3, z, T.top);
    }
    build.fill(cx - 8, F + 1, z, cx - 8, F + 3, z + sz * 3, T.wall);
    build.fill(cx + 8, F + 1, z, cx + 8, F + 3, z + sz * 3, T.wall);
    build.set(cx, F + 4, z, T.light);
  }
  // まんなかの低い壁
  for (let dx = -H + 3; dx <= H - 3; dx += 6) build.fill(cx + dx, F + 1, cz - 1, cx + dx + 2, F + 1, cz + 1, T.cover);
  // 飾り（外周の角）
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const x = cx + sx * (H - 2), z = cz + sz * (H - 13);
    if (T.deco === "spruce") tree(x, z, F, B.spruceLog, B.spruceLeaves, 5);
    else if (T.deco === "oak") tree(x, z, F, B.oakLog, B.oakLeaves, 5);
    else if (T.deco === "crimson") tree(x, z, F, B.crimsonStem, B.netherWart, 4);
    else if (T.deco === "lollipop") lollipop(x, z, F, sx > 0 ? B.magenta : B.lime);
    else if (T.deco === "palm") {
      build.fill(x, F + 1, z, x, F + 6, z, B.jungleLog);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) build.set(x + dx, F + 6, z + dz, B.jungleLeaves);
    } else {
      build.fill(x, F + 1, z, x, F + 5, z, B.oakFence);
      build.fill(x, F + 3, z, x, F + 5, z, sz < 0 ? B.redWool : B.blueWool);
    }
  }
  for (const sz of [1, -1]) for (const sx of [-H + 1, H - 1]) build.set(cx + sx, F + 3, cz + sz * (H - 1), T.light);
}

// =============================================================
//  怪盗をさがせ！: 4x4 の部屋 + 中央アトリウム
// =============================================================
const THEMES = {
  mansion: {
    floor: B.darkOakPlanks, ceil: B.darkOakPlanks, outer: B.stoneBricks, inner: B.sprucePlanks, post: B.darkOakLog, atrium: B.chiseledBricks, roof: "flat",
    rooms: ["library", "dining", "bedroom", "greenhouse", "ballroom", "study", "kitchen", "entrance", "storage", "bath", "music", "gallery", "chapel", "billiard", "lounge", "cellar", "suite", "garden"],
  },
  lodge: {
    floor: B.sprucePlanks, ceil: B.spruceLog, outer: B.spruceLog, inner: B.birchPlanks, post: B.darkOakLog, atrium: B.spruceLog, roof: "snow", outside: B.snow,
    rooms: ["lounge", "bedroom", "kitchen", "skiroom", "sauna", "dining", "storage", "library", "billiard", "music", "bedroom", "icerink", "entrance", "bath", "greenhouse", "study", "arcade"],
  },
  academy: {
    floor: B.birchPlanks, ceil: B.darkOakPlanks, outer: B.deepslateBricks, inner: B.bookshelf, post: B.purpur, atrium: B.amethyst, roof: "tower",
    rooms: ["classroom", "library", "potion", "observatory", "dining", "bedroom", "classroom", "greenhouse", "music", "gallery", "study", "storage", "chapel", "classroom", "potion", "lounge"],
  },
  hotel: {
    floor: B.whiteTerracotta, ceil: B.quartz, outer: B.quartzBricks, inner: B.whiteTerracotta, post: B.gold, atrium: B.quartz, roof: "flat",
    rooms: ["suite", "pool", "dining", "lobby", "bedroom", "kitchen", "arcade", "suite", "lounge", "gym", "bath", "bedroom", "music", "storage", "garden", "billiard"],
  },
  inn: {
    floor: B.hay, ceil: B.sprucePlanks, outer: B.darkOakLog, inner: B.whiteWool, post: B.darkOakLog, atrium: B.sprucePlanks, roof: "japan", outside: B.cherryLeaves,
    rooms: ["tatami", "onsen", "tatami", "garden", "kitchen", "dining", "tatami", "storage", "bath", "music", "tatami", "lounge", "onsen", "study", "gallery", "arcade"],
  },
  lab: {
    floor: B.white, ceil: B.lightGray, outer: B.iron, inner: B.whiteGlass, post: B.gray, atrium: B.polishedDeepslate, roof: "flat",
    rooms: ["lab", "server", "lab", "storage", "potion", "greenhouse", "dining", "bedroom", "lab", "server", "gym", "kitchen", "study", "lab", "observatory", "storage"],
  },
  castle: {
    floor: B.stoneBricks, ceil: B.darkOakPlanks, outer: B.stoneBricks, inner: B.cobble, post: B.chiseledBricks, atrium: B.redCarpet, roof: "battlement",
    rooms: ["throne", "armory", "dining", "chapel", "library", "bedroom", "kitchen", "cellar", "storage", "throne", "ballroom", "study", "gallery", "armory", "greenhouse", "music"],
  },
};

/** 追加の部屋（furnishRoom に無いもの） */
function furnishExtra(type, s, f, carpet, F, TOP, rng) {
  switch (type) {
    case "suite":
      carpet(B.redCarpet);
      f(-6, 1, -6, -3, 1, -3, B.whiteWool);
      f(-6, 2, -6, -3, 2, -6, B.redWool);
      f(3, 1, 3, 6, 1, 4, B.redWool);
      s(0, 1, 0, B.lantern);
      s(5, 1, -5, B.flowerPot);
      return true;
    case "garden":
      f(-7, 0, -7, 7, 0, 7, B.grass);
      for (const [x, z] of [[-4, -4], [4, 4], [-4, 4], [4, -4]]) f(x, 1, z, x, 2, z, B.oakLeaves);
      f(-1, 1, -1, 1, 1, 1, B.stoneBricks);
      s(0, 2, 0, B.lantern);
      for (let i = 0; i < 6; i++) s(-6 + Math.floor(rng() * 13), 1, -6 + Math.floor(rng() * 13), R(rng, [B.poppy, B.dandelion]));
      return true;
    case "arcade":
      carpet(B.blackCarpet);
      for (let x = -6; x <= 6; x += 3) {
        f(x, 1, -6, x + 1, 2, -6, R(rng, [B.red, B.blue, B.lime, B.purple]));
        s(x, 3, -6, B.froglight);
      }
      f(-2, 1, 2, 2, 1, 4, B.lime);
      s(0, 2, 3, B.redstoneLamp);
      return true;
    case "classroom":
      carpet(B.grayCarpet);
      f(-6, 1, -7, 6, 3, -7, B.green); // 黒板
      for (let x = -5; x <= 5; x += 3) for (let z = -3; z <= 5; z += 3) s(x, 1, z, B.birchPlanks);
      s(0, 1, -5, B.darkOakPlanks);
      return true;
    case "potion":
      carpet(B.purpleCarpet);
      s(0, 1, 0, B.cauldron);
      for (const [x, z] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) s(x, 1, z, B.brewing);
      f(-6, 1, 6, 6, 3, 6, B.bookshelf);
      s(0, 3, 0, B.soulLantern);
      return true;
    case "observatory":
      f(-7, 0, -7, 7, 0, 7, B.blackWool);
      f(-7, TOP - F, -7, 7, TOP - F, 7, B.tinted);
      f(-1, 1, -1, 1, 1, 1, B.iron);
      f(0, 2, 0, 0, 3, 0, B.chain);
      s(0, 4, 0, B.endRod);
      return true;
    case "lobby":
      for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) s(dx, 0, dz, (dx + dz) & 1 ? B.quartz : B.gold);
      f(-3, 1, -6, 3, 1, -5, B.darkOakPlanks);
      s(0, 2, -6, B.bell);
      s(-5, 1, 4, B.flowerPot);
      s(5, 1, 4, B.flowerPot);
      return true;
    case "pool":
      f(-7, 0, -7, 7, 0, 7, B.quartzBricks);
      f(-5, 0, -5, 5, 0, 5, B.lbGlass);
      f(-5, 0, -5, 5, 0, -5, B.cyan);
      s(6, 1, 6, B.lantern);
      return true;
    case "gym":
      carpet(B.blueCarpet);
      for (const x of [-5, 0, 5]) {
        f(x, 1, -5, x, 1, -3, B.iron);
        f(x, 2, -4, x, 2, -4, B.chain);
      }
      f(-5, 1, 4, 5, 1, 4, B.blackWool);
      return true;
    case "tatami":
      for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) s(dx, 0, dz, (Math.floor((dx + 8) / 2) + Math.floor((dz + 8) / 4)) & 1 ? B.hay : B.bambooPlanks);
      f(-1, 1, -1, 1, 1, 1, B.darkOakPlanks);
      for (const [x, z] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) s(x, 1, z, B.lantern);
      return true;
    case "onsen":
      f(-7, 0, -7, 7, 0, 7, B.smoothStone);
      f(-5, 0, -5, 5, 0, 5, B.lbGlass);
      for (let i = -5; i <= 5; i++) {
        s(i, 1, -6, B.mossy);
        s(i, 1, 6, B.mossy);
      }
      s(0, 1, 0, B.froglight);
      return true;
    case "lab":
      f(-7, 0, -7, 7, 0, 7, B.white);
      f(-5, 1, -5, 5, 1, -5, B.iron);
      f(-5, 1, 5, 5, 1, 5, B.iron);
      for (let x = -4; x <= 4; x += 4) s(x, 2, -5, B.limeGlass);
      s(0, 1, 0, B.cauldron);
      s(0, TOP - F - 1, 0, B.froglight);
      return true;
    case "server":
      carpet(B.blackCarpet);
      for (let x = -6; x <= 6; x += 3) {
        f(x, 1, -6, x, 4, -3, B.black);
        f(x, 1, 3, x, 4, 6, B.black);
        s(x, 2, -3, B.verdantLight);
        s(x, 3, 3, B.verdantLight);
      }
      return true;
    case "throne":
      f(-1, 1, -7, 1, 1, 7, B.redCarpet);
      f(-2, 1, -7, 2, 1, -6, B.gold);
      f(-1, 2, -7, 1, 4, -7, B.gold);
      s(0, 2, -6, B.redWool);
      for (const x of [-4, 4]) for (const z of [-3, 3]) f(x, 1, z, x, TOP - F - 1, z, B.chiseledBricks);
      return true;
    case "armory":
      f(-7, 0, -7, 7, 0, 7, B.cobble);
      for (let x = -6; x <= 6; x += 2) s(x, 1, -6, B.anvil);
      f(-6, 1, 6, 6, 2, 6, B.barrel);
      s(0, 1, 0, B.craftingTable);
      s(0, 3, 0, B.lantern);
      return true;
    default:
      return false;
  }
}

function furnishRoom(type, rx, rz, F, TOP, rng) {
  const s = (x, y, z, ids) => build.set(rx + x, F + y, rz + z, ids);
  const f = (x1, y1, z1, x2, y2, z2, ids) => build.fill(rx + x1, F + y1, rz + z1, rx + x2, F + y2, rz + z2, ids);
  const carpet = (ids) => f(-6, 1, -6, 6, 1, 6, ids);
  if (furnishExtra(type, s, f, carpet, F, TOP, rng)) return;
  switch (type) {
    case "library":
      carpet(B.redCarpet);
      for (const dz of [-4, 0, 4]) {
        f(-6, 1, dz, -2, 3, dz, B.bookshelf);
        f(2, 1, dz, 6, 3, dz, B.bookshelf);
      }
      s(0, 1, 0, B.lantern);
      break;
    case "dining":
      carpet(B.whiteCarpet);
      f(-5, 1, -1, 5, 1, 1, B.darkOakPlanks);
      for (let x = -4; x <= 4; x += 2) {
        s(x, 1, -3, B.oakLog);
        s(x, 1, 3, B.oakLog);
      }
      s(-2, 2, 0, B.lantern);
      s(2, 2, 0, B.lantern);
      break;
    case "bedroom":
      carpet(B.purpleCarpet);
      for (const [bx, bz] of [[-6, -6], [4, -6], [-6, 3], [4, 3]]) {
        f(bx, 1, bz, bx + 1, 1, bz + 1, R(rng, [B.redWool, B.blueWool, B.greenWool]));
        f(bx, 1, bz + 2, bx + 1, 1, bz + 2, B.whiteWool);
      }
      s(0, 1, 0, B.lantern);
      break;
    case "greenhouse":
      f(-7, 0, -7, 7, 0, 7, B.grass);
      f(-7, TOP - F, -7, 7, TOP - F, 7, B.glass);
      for (const [bx, bz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) f(bx - 1, 1, bz - 1, bx + 1, 2, bz + 1, B.oakLeaves);
      for (const [fx, fz] of [[0, -2], [2, 0], [-2, 1], [0, 3], [-6, 0], [6, 1]]) s(fx, 1, fz, R(rng, [B.poppy, B.dandelion]));
      break;
    case "ballroom":
      f(-1, 1, -7, 1, 1, 7, B.redCarpet);
      f(-7, 1, -1, 7, 1, 1, B.redCarpet);
      for (const [px, pz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) f(px, 1, pz, px, TOP - F - 1, pz, B.quartz);
      s(0, TOP - F - 1, 0, B.glowstone);
      break;
    case "study":
      carpet(B.redCarpet);
      f(6, 1, -5, 6, 3, 5, B.bookshelf);
      f(-2, 1, -3, 2, 1, -3, B.darkOakLog);
      f(-2, 1, 3, 2, 1, 3, B.darkOakLog);
      s(0, 2, -3, B.lantern);
      break;
    case "kitchen":
      f(-7, 0, -7, 7, 0, 7, B.smoothStone);
      f(-6, 1, 6, 4, 1, 6, B.smoothStone);
      f(-6, 1, -2, -6, 1, 6, B.smoothStone);
      f(2, 1, -4, 4, 1, -3, B.hay);
      s(0, 1, 0, B.melon);
      s(-6, 2, 6, B.lantern);
      break;
    case "entrance":
      for (let dx = -7; dx <= 7; dx++) for (let dz = -7; dz <= 7; dz++) s(dx, 0, dz, (dx + dz) & 1 ? B.black : B.white);
      s(0, 0, 0, B.seaLantern);
      for (const px of [-5, 5]) f(px, 1, 5, px, TOP - F - 1, 5, B.quartz);
      break;
    case "storage":
      f(-5, 1, -5, -4, 2, -4, B.oakPlanks);
      f(3, 1, -5, 4, 1, -4, B.hay);
      f(-5, 1, 3, -4, 1, 4, B.oakPlanks);
      f(3, 1, 3, 4, 2, 4, B.hay);
      f(0, 1, -1, 1, 1, 0, B.oakPlanks);
      for (const [wx, wz] of [[-2, 4], [5, 0], [-4, -1]]) s(wx, 1, wz, B.web);
      break;
    case "bath":
      f(-7, 0, -7, 7, 0, 7, B.quartzBricks);
      f(-4, 1, -4, 4, 1, 4, B.quartz, "hollow");
      f(-3, 1, -3, 3, 1, 3, B.lbGlass);
      s(6, 1, 6, B.lantern);
      break;
    case "music":
      for (let dx = -6; dx <= 6; dx++) s(dx, 1, -6, dx & 1 ? B.blackWool : B.whiteWool);
      f(-2, 1, -1, 2, 1, 1, B.black);
      f(-2, 2, -1, 2, 2, -1, B.black);
      f(-6, 1, 4, 6, 1, 4, B.redCarpet);
      s(5, 1, 0, B.lantern);
      break;
    case "gallery":
      carpet(B.whiteCarpet);
      for (const z of [-7, 7]) for (let x = -5; x <= 5; x += 3) f(x, 2, z === -7 ? -6 : 6, x + 1, 3, z === -7 ? -6 : 6, R(rng, [B.red, B.blue, B.yellow, B.lime, B.magenta]));
      f(-1, 1, -1, 1, 1, 1, B.quartz);
      s(0, 2, 0, B.gold);
      break;
    case "chapel":
      f(-1, 1, -7, 1, 1, 7, B.redCarpet);
      for (let z = -4; z <= 4; z += 2) {
        f(-6, 1, z, -3, 1, z, B.sprucePlanks);
        f(3, 1, z, 6, 1, z, B.sprucePlanks);
      }
      f(-2, 1, -7, 2, 2, -6, B.quartz);
      s(0, 3, -6, B.seaLantern);
      break;
    case "billiard":
      carpet(B.brownCarpet);
      f(-3, 1, -2, 3, 1, 2, B.darkOakPlanks);
      f(-2, 2, -1, 2, 2, 1, B.greenCarpet);
      s(0, TOP - F - 1, 0, B.lantern);
      break;
    case "lounge":
      carpet(B.redCarpet);
      f(-2, 1, -7, 2, 4, -6, B.bricks);
      f(-1, 1, -6, 1, 2, -6, B.air);
      s(0, 1, -6, B.shroomlight);
      f(-5, 1, 2, -3, 1, 4, B.redWool);
      f(3, 1, 2, 5, 1, 4, B.redWool);
      s(0, 1, 3, B.lantern);
      break;
    case "cellar":
      f(-7, 0, -7, 7, 0, 7, B.cobble);
      for (let x = -6; x <= 6; x += 3) f(x, 1, -6, x, 2, -6, B.oakLog);
      for (let x = -6; x <= 6; x += 3) f(x, 1, 6, x, 2, 6, B.oakLog);
      s(3, 3, 3, B.web);
      s(-3, 3, -2, B.web);
      s(0, 1, 0, B.lantern);
      break;
    case "skiroom":
      f(-7, 0, -7, 7, 0, 7, B.whiteWool);
      for (let x = -6; x <= 6; x += 2) f(x, 1, 6, x, 3, 6, R(rng, [B.red, B.blue, B.yellow]));
      f(-6, 1, -6, -4, 1, -4, B.snow);
      s(0, 1, 0, B.lantern);
      break;
    case "sauna":
      f(-7, 0, -7, 7, 0, 7, B.birchPlanks);
      f(-6, 1, -6, 6, 1, -5, B.birchPlanks);
      f(-6, 2, -6, 6, 2, -6, B.birchPlanks);
      f(-1, 1, 1, 1, 1, 3, B.cobble);
      s(0, 2, 2, B.shroomlight);
      break;
    case "icerink":
      f(-6, 0, -6, 6, 0, 6, B.packedIce);
      f(-7, 1, -7, 7, 1, 7, B.whiteWool, "hollow");
      f(-7, 1, -1, -7, 1, 1, B.air);
      f(7, 1, -1, 7, 1, 1, B.air);
      f(-1, 1, -7, 1, 1, -7, B.air);
      f(-1, 1, 7, 1, 1, 7, B.air);
      break;
    default:
      s(0, 1, 0, B.lantern);
  }
}

export function buildMurder(m) {
  const { x: cx, z: cz } = m.center;
  const F = m.floorY, H = m.half, TOP = F + 7;
  const T = THEMES[m.theme] ?? THEMES.mansion;
  const rng = seeded([...m.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 11) >>> 0);
  build.fill(cx - H - 4, F - 4, cz - H - 4, cx + H + 4, F + 22, cz + H + 4, B.air);
  build.fill(cx - H, F - 1, cz - H, cx + H, F - 1, cz + H, B.stone);
  build.fill(cx - H, F, cz - H, cx + H, F, cz + H, T.floor);
  build.fill(cx - H, TOP, cz - H, cx + H, TOP, cz + H, T.ceil);
  for (let x = -H + 4; x <= H - 4; x += 6) for (let z = -H + 4; z <= H - 4; z += 6) build.set(cx + x, TOP, cz + z, B.glowstone);
  // 屋根（外から見た目用）
  if (T.roof === "snow" || T.roof === "japan") {
    const a = T.roof === "snow" ? [B.snow, B.sprucePlanks] : [B.blackstone, B.darkOakPlanks];
    for (let i = 0; i < 7; i++) build.fill(cx - H - 1 + i * 3, TOP + 1 + i, cz - H - 1, cx + H + 1 - i * 3, TOP + 1 + i, cz + H + 1, a[i % 2]);
  } else if (T.roof === "battlement" || T.roof === "tower") {
    walls(cx - H, cz - H, cx + H, cz + H, TOP + 1, TOP + 1, T.outer);
    for (let i = -H; i <= H; i += 2) {
      build.set(cx + i, TOP + 2, cz - H, T.outer);
      build.set(cx + i, TOP + 2, cz + H, T.outer);
      build.set(cx - H, TOP + 2, cz + i, T.outer);
      build.set(cx + H, TOP + 2, cz + i, T.outer);
    }
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const tx = cx + sx * H, tz = cz + sz * H;
      build.fill(tx - 2, F + 1, tz - 2, tx + 2, TOP + 8, tz + 2, T.outer, "hollow");
      build.fill(tx - 2, TOP + 9, tz - 2, tx + 2, TOP + 9, tz + 2, T.roof === "tower" ? B.purple : T.outer);
      build.set(tx, TOP + 10, tz, T.roof === "tower" ? B.amethyst : B.lantern);
    }
  } else {
    build.fill(cx - H, TOP + 1, cz - H, cx + H, TOP + 1, cz + H, T.outer, "hollow");
  }

  // 外壁＋窓
  walls(cx - H, cz - H, cx + H, cz + H, F + 1, TOP - 1, T.outer);
  for (let i = -H + 4; i <= H - 4; i += 6) {
    build.fill(cx + i, F + 2, cz - H, cx + i + 1, F + 4, cz - H, B.glass);
    build.fill(cx + i, F + 2, cz + H, cx + i + 1, F + 4, cz + H, B.glass);
    build.fill(cx - H, F + 2, cz + i, cx - H, F + 4, cz + i + 1, B.glass);
    build.fill(cx + H, F + 2, cz + i, cx + H, F + 4, cz + i + 1, B.glass);
  }
  // 部屋の仕切り（1部屋 16x16）
  const cell = 16;
  const lines = [];
  for (let i = 1; i < m.grid; i++) lines.push(-H + i * cell);
  for (const w of lines) {
    build.fill(cx + w, F + 1, cz - H, cx + w, TOP - 1, cz + H, T.inner);
    build.fill(cx - H, F + 1, cz + w, cx + H, TOP - 1, cz + w, T.inner);
  }
  for (const a of lines) for (const b of lines) build.fill(cx + a, F + 1, cz + b, cx + a, TOP - 1, cz + b, T.post);
  const mids = [];
  for (let i = 0; i < m.grid; i++) mids.push(-H + cell / 2 + i * cell);
  for (const w of lines) {
    for (const c of mids) {
      const wide = rng() < 0.25;
      const hw = wide ? 3 : 1, hh = wide ? 4 : 3;
      build.fill(cx + w, F + 1, cz + c - hw, cx + w, F + hh, cz + c + hw, B.air);
      build.fill(cx + c - hw, F + 1, cz + w, cx + c + hw, F + hh, cz + w, B.air);
    }
  }
  const order = [...T.rooms];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  let k = 0;
  for (const ix of mids) for (const iz of mids) furnishRoom(order[k++ % order.length], cx + ix, cz + iz, F, TOP, rng);

  // 中央アトリウム（観戦の出発点。シャンデリア付き）
  build.fill(cx - 3, F + 1, cz - 3, cx + 3, TOP - 1, cz + 3, B.air);
  build.fill(cx - 3, F, cz - 3, cx + 3, F, cz + 3, T.atrium);
  build.set(cx, F, cz, B.seaLantern);
  build.fill(cx, TOP - 2, cz, cx, TOP - 1, cz, B.chain);
  build.fill(cx - 1, TOP - 3, cz - 1, cx + 1, TOP - 3, cz + 1, B.gold);
  build.set(cx, TOP - 3, cz, B.glowstone);
  for (const [px, pz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) build.fill(cx + px, F + 1, cz + pz, cx + px, TOP - 1, cz + pz, T.post);

  if (T.outside) {
    build.fill(cx - H - 4, F, cz - H - 4, cx + H + 4, F, cz - H - 1, T.outside);
    build.fill(cx - H - 4, F, cz + H + 1, cx + H + 4, F, cz + H + 4, T.outside);
  }
  buildGimmicks(m);
}

// =============================================================
/** Hub だけをすぐ作る（各マップは tickMapBuilder が裏で作る） */
export function buildHubOnly(onDone) {
  // スクリプトが長く止まると Minecraft に止められるので、1 tick あたり 8ms までにして少しずつ計算する
  const it = buildHubGen();
  const step = () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 8) {
      if (it.next().done) {
        build.after(() => {
          world.setDynamicProperty("sm:hubver", HUB_VERSION);
          log("hub built");
          onDone?.();
        });
        return;
      }
    }
    system.runTimeout(step, 1);
  };
  step();
}

export function hubUpToDate() {
  return world.getDynamicProperty("sm:hubver") === HUB_VERSION;
}
