// =============================================================
//  空に浮かぶ「床だけのアリーナ」を使うゲームの共通クラス
//  （スプリーフ / おぼえてカラー / ペイントバトル / キング・オブ・ザ・ヒル / 相撲）
//  map: { center, layers: [{ y, r }], shape, palette, killY, half }
// =============================================================
import { Game } from "./base.js";
import * as build from "../builder.js";
import { B } from "../config.js";
import { knock } from "../bots.js";
import { getBlock, perm, particle, teleport, safeSpot, title, sound, norm2, randInt, pick, valid, dim, countItem, giveItem, makeItem } from "../util.js";
import { SHAPES, PALETTES } from "./blockdrop.js";

export class ArenaGame extends Game {
  constructor(type, map) {
    super(type, map);
    this.layout = new Map();
    this.computeLayout();
  }

  get checkAliveBounds() {
    return false;
  }

  /** 床の色（サブクラスで上書きできる） */
  tileIds(dx, dz, d, a, li) {
    const pal = PALETTES[this.map.palette] ?? PALETTES.sky;
    return pal[li % pal.length](dx, dz, d, a);
  }

  computeLayout() {
    this.layout.clear();
    const { x: cx, z: cz } = this.map.center;
    const shape = SHAPES[this.map.shape] ?? SHAPES.circle;
    this.map.layers.forEach((L, li) => {
      for (let dx = -L.r; dx <= L.r; dx++) {
        for (let dz = -L.r; dz <= L.r; dz++) {
          const d = Math.hypot(dx, dz);
          if (!shape(dx, dz, d, L.r, li)) continue;
          const x = cx + dx, z = cz + dz;
          this.layout.set(this.key(x, L.y, z), { x, y: L.y, z, li, dx, dz, d, ids: this.tileIds(dx, dz, d, Math.atan2(dz, dx), li) });
        }
      }
    });
  }

  key(x, y, z) {
    return `${x},${y},${z}`;
  }

  /** 試合前に床を作り直す */
  prepare(done) {
    const { x: cx, z: cz } = this.map.center;
    const top = this.map.layers[0].y, bottom = this.map.layers[this.map.layers.length - 1].y;
    const r = this.map.layers[0].r + 1;
    build.fill(cx - r, bottom, cz - r, cx + r, top + 6, cz + r, B.air);
    for (const t of this.layout.values()) build.set(t.x, t.y, t.z, t.ids);
    this.extraBuild();
    build.after(done);
  }
  extraBuild() {}

  /** タイルを 1 つ置き換える（すぐ反映） */
  setTile(t, ids) {
    const b = getBlock(t.x, t.y, t.z);
    const p = perm(ids);
    if (!b || !p) return;
    try {
      b.setPermutation(p.perm);
    } catch {
      /* ignore */
    }
  }

  /** 足元のタイル（無ければ undefined） */
  tileUnder(loc) {
    const y = Math.floor(loc.y - 0.3);
    return this.layout.get(this.key(Math.floor(loc.x), y, Math.floor(loc.z)));
  }

  layerBelow(y) {
    for (const L of this.map.layers) if (y >= L.y + 0.5) return L;
    return this.map.layers[this.map.layers.length - 1];
  }

  topY() {
    return this.map.layers[0].y + 1;
  }

  returnPoint() {
    const c = this.map.center;
    return safeSpot({ x: c.x + 0.5, y: this.topY(), z: c.z + 0.5 }, 12);
  }

  /** 全員を輪になるように並べる（床のない所に来たら近くの床へずらす） */
  placeRing(list, ring, y = this.topY()) {
    const { x: cx, z: cz } = this.map.center;
    list.forEach((p, i) => {
      const a = (i / list.length) * Math.PI * 2;
      const e = this.ent(p);
      if (!e) return;
      teleport(e, safeSpot({ x: cx + 0.5 + Math.cos(a) * ring, y, z: cz + 0.5 + Math.sin(a) * ring }, 10), { x: cx + 0.5, y, z: cz + 0.5 });
    });
  }

  /** 残っている床からランダムな場所 */
  randomTileSpot(filter = () => true) {
    const list = [...this.layout.values()].filter((t) => t.li === 0 && filter(t));
    const t = list.length ? pick(list) : null;
    const c = this.map.center;
    return t ? { x: t.x + 0.5, y: t.y + 1, z: t.z + 0.5 } : { x: c.x + 0.5, y: this.topY(), z: c.z + 0.5 };
  }

  /** カウントダウン（3 秒）。終わったら true を返す */
  countdown(sub = "§7準備…") {
    if (this.count === undefined) this.count = 60;
    if (this.count < 0) return true;
    if (this.count % 20 === 0) {
      const n = this.count / 20;
      this.titleAll(n > 0 ? `§e${n}` : "§a§lGO!", n > 0 ? sub : "", 15);
      this.soundAll(n > 0 ? "note.pling" : "random.levelup", n > 0 ? 1 : 1.5);
    }
    this.count--;
    return false;
  }

  /** 相手をふっとばす（Bot と人で処理が違う） */
  push(p, from, power = 0.9, up = 0.35) {
    const e = this.ent(p);
    if (!e) return;
    const dx = e.location.x - from.x, dz = e.location.z - from.z;
    if (p.isBot) knock(e, dx, dz, power, up);
    else {
      const n = norm2(dx, dz);
      try {
        e.applyKnockback(n.x, n.z, power * 1.6, up);
      } catch {
        /* ignore */
      }
    }
    particle("minecraft:critical_hit_emitter", e.location);
  }

  /** Bot が雪玉などを投げたように見せる（パーティクルの線） */
  trail(from, to, id = "minecraft:snowflake_particle") {
    const d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    const n = Math.min(14, Math.ceil(d / 1.2));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      particle(id, { x: from.x + (to.x - from.x) * t, y: from.y + 1.4 + (to.y - from.y) * t + Math.sin(t * Math.PI) * 0.8, z: from.z + (to.z - from.z) * t });
    }
  }

  nearestOther(p, maxD = 99) {
    const e = this.ent(p);
    if (!e) return null;
    let best = null, bd = maxD;
    for (const q of this.aliveParts) {
      if (q === p) continue;
      const qe = this.ent(q);
      if (!qe) continue;
      const d = Math.hypot(qe.location.x - e.location.x, qe.location.z - e.location.z);
      if (d < bd && Math.abs(qe.location.y - e.location.y) < 4) [best, bd] = [q, d];
    }
    return best ? { p: best, d: bd } : null;
  }

  /** 雪玉などの補充 */
  refill(e, id, name, n = 16) {
    if (!e) return;
    const have = countItem(e, id);
    if (have < n) giveItem(e, null, makeItem(id, name, [], null, n - have));
  }

  title2(p, a, b, t = 30) {
    const e = this.ent(p);
    if (e && !p.isBot) title(e, a, b, t);
  }
  sound2(p, id, pitch = 1, vol = 1) {
    const e = this.ent(p);
    if (e && !p.isBot) sound(e, id, pitch, vol);
  }

  cleanup() {
    try {
      const c = this.map.center;
      for (const type of ["minecraft:item", "minecraft:snowball"]) {
        for (const it of dim().getEntities({ type, location: { x: c.x, y: c.y - 10, z: c.z }, maxDistance: this.map.half + 20 })) it.remove();
      }
    } catch {
      /* ignore */
    }
    void valid;
    void randInt;
  }
}

/** 色の名前（おぼえてカラー・ペイントで使う） */
export const COLOR_SET = [
  { id: "red", ids: B.red, name: "§cあか", item: "minecraft:red_concrete", wool: "red_wool" },
  { id: "orange", ids: B.orange, name: "§6オレンジ", item: "minecraft:orange_concrete", wool: "orange_wool" },
  { id: "yellow", ids: B.yellow, name: "§eきいろ", item: "minecraft:yellow_concrete", wool: "yellow_wool" },
  { id: "lime", ids: B.lime, name: "§aきみどり", item: "minecraft:lime_concrete", wool: "lime_wool" },
  { id: "green", ids: B.green, name: "§2みどり", item: "minecraft:green_concrete", wool: "green_wool" },
  { id: "cyan", ids: B.cyan, name: "§3シアン", item: "minecraft:cyan_concrete", wool: "cyan_wool" },
  { id: "lightBlue", ids: B.lightBlue, name: "§bみずいろ", item: "minecraft:light_blue_concrete", wool: "light_blue_wool" },
  { id: "blue", ids: B.blue, name: "§9あお", item: "minecraft:blue_concrete", wool: "blue_wool" },
  { id: "purple", ids: B.purple, name: "§5むらさき", item: "minecraft:purple_concrete", wool: "purple_wool" },
  { id: "magenta", ids: B.magenta, name: "§dマゼンタ", item: "minecraft:magenta_concrete", wool: "magenta_wool" },
  { id: "pink", ids: B.pink, name: "§dピンク", item: "minecraft:pink_concrete", wool: "pink_wool" },
  { id: "black", ids: B.black, name: "§8くろ", item: "minecraft:black_concrete", wool: "black_wool" },
  { id: "brown", ids: B.brown, name: "§6ちゃいろ", item: "minecraft:brown_concrete", wool: "brown_wool" },
];
