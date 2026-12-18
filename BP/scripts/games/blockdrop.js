// =============================================================
//  METEOR FALL（メテオフォール）― オリジナルルール
//  ・床は踏んでも消えない。空から「メテオ」が降ってきて、
//    予告マーク(橙→赤)の場所に穴をあける
//  ・星を拾うと +1点。落ちずに15秒ごとに +1点
//  ・落ちても脱落しない！ 上の層に戻されて -3点
//  ・雲パッド(羽)を使うと、足元に5秒だけ雲の足場が出る
//  ・3分たったときに一番点が多い人の勝ち
//  （内部IDは互換のため blockdrop のまま）
// =============================================================
import { Game } from "./base.js";
import * as build from "../builder.js";
import { B, MAPS } from "../config.js";
import { steer, knock } from "../bots.js";
import { spawnPickup, kindOf, removePickup } from "../pickups.js";
import {
  valid, perm, getBlock, effect, teleport, sound, particle, fmtTime, pick, rand, randInt,
  consumeHeld, makeItem, giveItem, dist, dist2, norm2, title, setBlock, safeSpot,
} from "../util.js";

const WARN = [B.orange, B.red];
const PAD = "minecraft:feather";
const STAR_PTS = 1, FALL_PTS = 3, ALIVE_EVERY = 20 * 15;

export const PALETTES = {
  sky: [
    (dx, dz, d) => [B.white, B.lightBlue, B.cyan][Math.floor(d / 2.5) % 3],
    (dx, dz, d) => (d < 2 ? B.yellow : (Math.floor((dx + 99) / 3) + Math.floor((dz + 99) / 3)) & 1 ? B.lime : B.green),
    (dx, dz, d, a) => (d < 2 ? B.purple : Math.floor(((a + Math.PI) / Math.PI) * 4) % 2 ? B.pink : B.magenta),
  ],
  candy: [
    (dx, dz) => ((dx + dz + 200) % 6 < 3 ? B.pink : B.white),
    (dx, dz) => ((Math.floor((dx + 99) / 2) + Math.floor((dz + 99) / 2)) & 1 ? B.lime : B.yellow),
    (dx, dz, d) => [B.lightBlue, B.white, B.blue][Math.floor(Math.max(Math.abs(dx), Math.abs(dz)) / 2) % 3],
    (dx, dz) => ((dx + 99) % 4 < 2 ? B.orange : B.yellow),
  ],
  lava: [
    (dx, dz, d) => (d < 3 ? B.yellow : [B.orange, B.red, B.orangeTerracotta][Math.floor(d / 3) % 3]),
    (dx, dz, d, a) => (Math.floor(((a + Math.PI) / Math.PI) * 6) % 2 ? B.black : B.netherBricks),
    (dx, dz, d) => (Math.floor(d) % 4 === 0 ? B.orange : B.blackstone),
    (dx, dz) => ((dx + dz + 200) % 4 < 2 ? B.red : B.black),
  ],
  ocean: [
    (dx, dz, d) => (d < 2.5 ? B.seaLantern : [B.prismarine, B.cyan, B.lightBlue][Math.floor(d / 3) % 3]),
    (dx, dz, d, a) => (Math.floor(((a + Math.PI) / Math.PI) * 8) % 2 ? B.blue : B.lightBlue),
    (dx, dz) => ((Math.floor((dx + 99) / 3) + Math.floor((dz + 99) / 3)) & 1 ? B.cyan : B.white),
  ],
  forest: [
    (dx, dz, d) => (Math.floor(d / 2) % 5 === 0 ? B.white : B.mushroomRed),
    (dx, dz) => ((Math.floor((dx + 99) / 4) + Math.floor((dz + 99) / 4)) & 1 ? B.lime : B.green),
    (dx, dz, d) => (Math.floor(d / 3) % 2 ? B.brown : B.mushroomStem),
    (dx, dz, d, a) => (Math.floor(((a + Math.PI) / Math.PI) * 5) % 2 ? B.yellow : B.lime),
  ],
  space: [
    (dx, dz) => (Math.abs(dx) < 2 || Math.abs(dz) < 2 ? B.white : (dx + dz + 200) % 6 < 3 ? B.black : B.gray),
    (dx, dz, d) => [B.purple, B.magenta, B.black][Math.floor(d / 3) % 3],
    (dx, dz) => ((Math.floor((dx + 99) / 2) + Math.floor((dz + 99) / 2)) & 1 ? B.lightBlue : B.white),
    (dx, dz, d) => (Math.floor(d) % 3 === 0 ? B.purpur : B.endStone),
  ],
  desert: [
    (dx, dz, d) => (d < 4 ? B.lightBlue : [B.smoothSandstone, B.yellow, B.cutSandstone][Math.floor(d / 3) % 3]),
    (dx, dz, d, a) => (Math.floor(((a + Math.PI) / Math.PI) * 5) % 2 ? B.orange : B.orangeTerracotta),
    (dx, dz) => ((Math.floor((dx + 99) / 3) + Math.floor((dz + 99) / 3)) & 1 ? B.lime : B.green),
  ],
  disco: [
    (dx, dz) => [B.magenta, B.cyan, B.yellow, B.lime][(Math.floor((dx + 99) / 3) + Math.floor((dz + 99) / 3) * 2) % 4],
    (dx, dz) => ((Math.floor((dx + 99) / 2) + Math.floor((dz + 99) / 2)) & 1 ? B.black : B.white),
    (dx, dz, d) => [B.red, B.orange, B.yellow, B.lime, B.lightBlue, B.purple][Math.floor(d / 2) % 6],
    (dx, dz) => ((dx + 99) % 4 < 2 ? B.pink : B.purple),
    (dx, dz) => ((Math.floor((dx + 99) / 3) + Math.floor((dz + 99) / 3)) & 1 ? B.yellow : B.blue),
  ],
};

/** 形: (dx, dz, d, r, 層番号) → その位置に床を置くか */
export const SHAPES = {
  circle: (dx, dz, d, r) => d <= r + 0.45,
  square: (dx, dz, d, r, li) => Math.abs(dx) + Math.abs(dz) <= r * 1.6 && !(li > 0 && dx % 5 === 0 && dz % 5 === 0 && d > 3),
  hex: (dx, dz, d, r) => {
    const q = Math.abs(dx) * 0.866 + Math.abs(dz) * 0.5;
    return Math.max(q, Math.abs(dz)) <= r * 0.95;
  },
  flower: (dx, dz, d, r) => d <= r * (0.78 + 0.22 * Math.cos(6 * Math.atan2(dz, dx))) + 0.45,
  ring: (dx, dz, d, r, li) => d <= r + 0.45 && d >= (li % 2 ? 3 : 6),
  cross: (dx, dz, d, r) => d <= r + 0.45 && (Math.abs(dx) <= r * 0.45 || Math.abs(dz) <= r * 0.45 || d <= r * 0.62),
  star: (dx, dz, d, r) => d <= r * (0.7 + 0.3 * Math.cos(5 * Math.atan2(dz, dx))) + 0.45 || d <= r * 0.55,
  diamond: (dx, dz, d, r, li) => Math.abs(dx) + Math.abs(dz) <= r * 1.25 && !(li % 2 && (Math.abs(dx) + Math.abs(dz)) % 7 === 0 && d > 4),
  box: (dx, dz, d, r) => Math.abs(dx) <= r && Math.abs(dz) <= r,
  octagon: (dx, dz, d, r) => Math.abs(dx) <= r && Math.abs(dz) <= r && Math.abs(dx) + Math.abs(dz) <= r * 1.45,
  rounded: (dx, dz, d, r) => Math.abs(dx) <= r && Math.abs(dz) <= r && Math.hypot(Math.max(0, Math.abs(dx) - r + 4), Math.max(0, Math.abs(dz) - r + 4)) <= 4.4,
  plus: (dx, dz, d, r) => (Math.abs(dx) <= r * 0.42 || Math.abs(dz) <= r * 0.42) && Math.abs(dx) <= r && Math.abs(dz) <= r || d <= r * 0.55,
};

export class BlockDrop extends Game {
  constructor(type, map) {
    super(type, map);
    this.layout = new Map();
    this.computeLayout();
  }

  get checkAliveBounds() {
    return false;
  }

  computeLayout() {
    const { x: cx, z: cz } = this.map.center;
    const pal = PALETTES[this.map.palette] ?? PALETTES.sky;
    this.map.layers.forEach((L, li) => {
      for (let dx = -L.r; dx <= L.r; dx++) {
        for (let dz = -L.r; dz <= L.r; dz++) {
          const d = Math.hypot(dx, dz);
          if (!(SHAPES[this.map.shape] ?? SHAPES.circle)(dx, dz, d, L.r, li)) continue;
          const ids = pal[li % pal.length](dx, dz, d, Math.atan2(dz, dx));
          const x = cx + dx, z = cz + dz;
          this.layout.set(`${x},${L.y},${z}`, { x, y: L.y, z, li, ids });
        }
      }
    });
  }

  rulesText() {
    return [
      "§6§lMETEOR FALL §r§7- 星を集めて点をかせげ！",
      "",
      "§f・床は踏んでも消えません",
      "§f・空から§cメテオ§fが降ってくる！ 床が §6橙§f→§c赤 §fになったら",
      "  §fそこに落ちて穴があく。近くにいるとふっとばされる",
      "§f・§e星§fを拾うと §e+1点",
      "§f・落ちずに§a15秒§fいるごとに §a+1点",
      "§f・落ちても脱落しない！ 上の層に戻されて §c-3点",
      "§f・§f雲パッド(羽)§7: {USE}で足元に5秒だけ雲の足場",
      "§f・殴ると相手を押せる。メテオの方へ押し出そう",
      "§f・メテオの穴は15秒たつと元にもどる。後半はメテオが増える",
      "§f・時間切れで §e一番点が多い人の勝ち",
      "",
      `§7マップ: ${MAPS.blockdrop.map((m) => `${m.name}(${m.layers.length}層)`).join(" / ")}`,
    ].join("\n");
  }

  /** 床を作り直す（試合前 / 初回） */
  prepare(done) {
    const { x: cx, z: cz } = this.map.center;
    const top = this.map.layers[0].y, bottom = this.map.layers[this.map.layers.length - 1].y;
    const r = this.map.layers[0].r + 1;
    build.fill(cx - r, bottom - 1, cz - r, cx + r, top, cz + r, B.air);
    for (const t of this.layout.values()) build.set(t.x, t.y, t.z, t.ids);
    build.after(done);
  }

  begin() {
    this.intact = new Set(this.layout.keys());
    this.warned = new Map(); // key -> 着弾 tick
    this.meteors = [];
    this.holes = [];
    this.clouds = [];
    this.phase = "count";
    this.count = 60;
    this.runT = 0;
    this.TIME = this.gameTime(180);
    this.RUSH = Math.floor(this.TIME * 0.6);
    const { x: cx, z: cz } = this.map.center;
    const top = this.map.layers[0].y + 1;
    const ring = Math.max(6, this.map.layers[0].r - 7);

    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, { x: cx, y: top + 1, z: cz });
    const all = this.parts.filter((p) => !p.left);
    this.startCount = all.length;
    all.forEach((p, i) => {
      const a = (i / all.length) * Math.PI * 2;
      const loc = { x: cx + 0.5 + Math.cos(a) * ring, y: top, z: cz + 0.5 + Math.sin(a) * ring };
      p.data = { score: 0, stars: 0, falls: 0, safeT: 0, inv: 0 };
      p.mem = { target: null, think: 0 };
      const e = this.ent(p);
      if (!e) return;
      teleport(e, safeSpot(loc, 10), { x: cx + 0.5, y: top, z: cz + 0.5 });
      if (!p.isBot) {
        this.giveLeave(e);
        if (p.charId === "stone") giveItem(e, 1, makeItem(PAD, "§f雲パッド §7(使う)"));
        this.charEffects(p, this.TIME + 200);
      }
    });
    this.titleAll("§6§lMETEOR FALL", `§7${this.map.name} — 星を集めてメテオをよけろ！`, 50);
  }

  returnPoint() {
    const c = this.map.center;
    return safeSpot({ x: c.x + 0.5, y: this.map.layers[0].y + 1, z: c.z + 0.5 }, 14);
  }

  key(x, y, z) {
    return `${x},${y},${z}`;
  }

  setTile(t, ids) {
    const b = getBlock(t.x, t.y, t.z);
    const p = perm(ids);
    if (b && p) {
      try {
        b.setPermutation(p.perm);
      } catch {
        /* ignore */
      }
    }
  }

  layerBelow(y) {
    for (const L of this.map.layers) if (y >= L.y + 0.5) return L;
    return this.map.layers[this.map.layers.length - 1];
  }

  safe(k) {
    return this.intact.has(k) && !this.warned.has(k);
  }
  /** まわり1マスも含めて安全か（Bot 用） */
  safeArea(x, y, z) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (this.warned.has(this.key(x + dx, y, z + dz))) return false;
    return this.intact.has(this.key(x, y, z));
  }

  // ---------- メテオ ----------
  get rush() {
    return this.runT >= this.RUSH;
  }

  dropMeteor(x, z, L, r) {
    const tiles = [];
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (dx * dx + dz * dz > r * r + 1) continue;
        const k = this.key(x + dx, L.y, z + dz);
        if (this.intact.has(k) && !this.warned.has(k)) tiles.push(k);
      }
    }
    if (tiles.length < 2) return;
    const warn = this.rush ? 34 : 48;
    const at = this.runT + warn;
    for (const k of tiles) {
      this.warned.set(k, at);
      this.setTile(this.layout.get(k), WARN[0]);
    }
    this.meteors.push({ x: x + 0.5, y: L.y, z: z + 0.5, r, at, warn, tiles });
  }

  scheduleMeteors() {
    const gap = Math.max(this.rush ? 18 : 28, 56 - Math.floor(this.runT / 100));
    if (this.runT % gap !== 0) return;
    for (const p of this.aliveParts) {
      if (Math.random() > (this.rush ? 0.65 : 0.45)) continue;
      const l = this.ent(p).location;
      const L = this.layerBelow(l.y + 0.2);
      this.dropMeteor(Math.floor(l.x) + randInt(-3, 3), Math.floor(l.z) + randInt(-3, 3), L, this.rush ? randInt(1, 2) : randInt(1, 2));
    }
    const cands = [...this.intact];
    if (cands.length && Math.random() < 0.6) {
      const t = this.layout.get(pick(cands));
      this.dropMeteor(t.x, t.z, this.map.layers[t.li], randInt(1, 2));
    }
  }

  updateMeteors() {
    const keep = [];
    for (const m of this.meteors) {
      const left = m.at - this.runT;
      if (left === Math.floor(m.warn / 2)) for (const k of m.tiles) if (this.warned.has(k)) this.setTile(this.layout.get(k), WARN[1]);
      if (left > 0) {
        if (left % 4 === 0) {
          const h = 2 + (left / m.warn) * 14;
          particle("minecraft:basic_flame_particle", { x: m.x, y: m.y + h, z: m.z });
          particle("minecraft:lava_particle", { x: m.x, y: m.y + h + 0.6, z: m.z });
        }
        keep.push(m);
        continue;
      }
      // 着弾（穴は しばらくすると雲がうめて元にもどる）
      const back = this.runT + (this.rush ? 20 * 25 : 20 * 15);
      for (const k of m.tiles) {
        if (!this.warned.has(k)) continue;
        this.warned.delete(k);
        this.intact.delete(k);
        this.holes.push({ k, at: back });
        this.setTile(this.layout.get(k), B.air);
      }
      const c = { x: m.x, y: m.y + 1, z: m.z };
      particle("minecraft:huge_explosion_emitter", c);
      for (const pl of this.viewers()) if (dist(pl.location, c) < 28) sound(pl, "random.explode", 0.9, 0.7);
      for (const p of this.aliveParts) {
        const e = this.ent(p);
        const l = e.location;
        if (Math.abs(l.y - c.y) < 3 && dist2(l, c) < m.r + 1) this.push(p, c, 0.5);
      }
    }
    this.meteors = keep;
    // 穴の修復
    if (this.runT % 10 === 0 && this.holes.length) {
      const still = [];
      for (const h of this.holes) {
        if (this.runT < h.at) {
          still.push(h);
          continue;
        }
        const t = this.layout.get(h.k);
        this.intact.add(h.k);
        this.setTile(t, t.ids);
        if (Math.random() < 0.15) particle("minecraft:basic_smoke_particle", { x: t.x + 0.5, y: t.y + 1, z: t.z + 0.5 });
      }
      this.holes = still;
    }
  }

  // ---------- 星・雲パッド ----------
  spawnStuff() {
    this.pickups = this.pickups.filter((it) => valid(it));
    if (this.pickups.length >= 7) return;
    const alive = this.aliveParts;
    if (!alive.length) return;
    const e = this.ent(pick(alive));
    const L = this.layerBelow(e.location.y + 0.2);
    let cands = [...this.intact].filter((k) => this.layout.get(k).y === L.y && !this.warned.has(k));
    if (!cands.length) cands = [...this.intact];
    if (!cands.length) return;
    const t = this.layout.get(pick(cands));
    const kind = Math.random() < 0.8 ? "star" : "feather";
    const it = spawnPickup(kind, { x: t.x + 0.5, y: t.y + 1.2, z: t.z + 0.5 }, kind === "star" ? "§e★" : "§f雲パッド");
    if (it) this.pickups.push(it);
  }

  addScore(p, n, why) {
    p.data.score = Math.max(0, p.data.score + n);
    const e = this.ent(p);
    if (e && !p.isBot && why) title(e, "", `${n > 0 ? "§a+" : "§c"}${n}点 §7${why}`, 18);
  }

  grab(p, it) {
    const kind = kindOf(it);
    removePickup(it);
    const e = this.ent(p);
    if (!kind || !e) return;
    if (kind === "star") {
      p.data.stars++;
      this.addScore(p, STAR_PTS, "星ゲット！");
      if (!p.isBot) sound(e, "random.orb", 1.5);
      particle("minecraft:villager_happy", e.location);
      return;
    }
    if (p.isBot) {
      p.mem.pad = true;
      return;
    }
    giveItem(e, null, makeItem(PAD, "§f雲パッド §7(使う)"));
    title(e, "", "§f雲パッド §7を手に入れた！ {USE}で足場", 25);
    sound(e, "random.pop", 1.4);
  }

  cloudPad(p) {
    const e = this.ent(p);
    if (!e) return;
    const l = e.location;
    const y = Math.floor(l.y) - 1;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const x = Math.floor(l.x) + dx, z = Math.floor(l.z) + dz;
        const b = getBlock(x, y, z);
        if (b && b.typeId === "minecraft:air" && setBlock(x, y, z, B.whiteWool)) this.clouds.push({ x, y, z, until: this.runT + 100 });
      }
    }
    if (p.isBot) knock(e, 0, 0, 0, 0.1);
    particle("minecraft:basic_smoke_particle", l);
    sound(e, "mob.phantom.flap", 1.2);
  }

  updateClouds(all = false) {
    const keep = [];
    for (const c of this.clouds) {
      if (!all && this.runT < c.until) {
        keep.push(c);
        continue;
      }
      const b = getBlock(c.x, c.y, c.z);
      if (b && b.typeId.includes("wool")) setBlock(c.x, c.y, c.z, B.air);
    }
    this.clouds = keep;
  }

  push(p, from, power = 0.9) {
    const e = this.ent(p);
    if (!e) return;
    const dx = e.location.x - from.x, dz = e.location.z - from.z;
    if (p.isBot) knock(e, dx, dz, power, 0.35);
    else {
      const n = norm2(dx, dz);
      try {
        e.applyKnockback(n.x, n.z, power * 1.6, 0.35);
      } catch {
        /* ignore */
      }
    }
    particle("minecraft:critical_hit_emitter", e.location);
  }

  onItemUse(player, item) {
    const p = this.byId.get(player.id);
    if (!p || !p.alive || this.phase !== "run" || item.typeId !== PAD) return;
    consumeHeld(player, PAD);
    this.cloudPad(p);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || this.phase !== "run") return;
    this.push(v, attacker.location, 0.7);
  }

  // ---------- 落下 → 復活 ----------
  respawn(p) {
    const e = this.ent(p);
    if (!e) return;
    p.data.falls++;
    p.data.safeT = 0;
    p.data.inv = this.runT + 60;
    this.addScore(p, -FALL_PTS, "落ちた…");
    for (const L of this.map.layers) {
      const cands = [...this.intact].filter((k) => this.layout.get(k).y === L.y && !this.warned.has(k));
      if (cands.length < 6) continue;
      const t = this.layout.get(pick(cands));
      teleport(e, { x: t.x + 0.5, y: t.y + 1.1, z: t.z + 0.5 });
      if (!p.isBot) {
        effect(e, "slow_falling", 40, 0);
        sound(e, "mob.endermen.portal", 1);
      }
      p.mem.target = null;
      return;
    }
    this.noFloor = true;
  }

  // ---------- Bot AI ----------
  botThink(p) {
    const e = this.ent(p);
    if (!e) return;
    const m = p.mem;
    const loc = e.location;
    const L = this.layerBelow(loc.y + 0.2);
    const speed = 0.2 * this.diff.speed * (p.charId === "blaze" ? 1.12 : 1);
    const under = this.key(Math.floor(loc.x), L.y, Math.floor(loc.z));
    if (m.pad && loc.y < L.y + 0.6 && !this.intact.has(under)) {
      m.pad = false;
      this.cloudPad(p);
    }
    m.think = (m.think ?? 0) - 1;
    const tk = m.target ? this.key(Math.floor(m.target.x), L.y, Math.floor(m.target.z)) : null;
    const reached = m.target && dist2(loc, m.target) < 0.8;
    const danger = !this.safeArea(Math.floor(loc.x), L.y, Math.floor(loc.z)) && this.runT % 4 === 0;
    if (danger || m.think <= 0 || !m.target || reached || (tk && !this.safe(tk))) {
      m.think = Math.round(randInt(8, 16) * this.diff.react);
      let best = null, bs = -1e9;
      for (const it of this.pickups) {
        if (!valid(it) || Math.abs(it.location.y - 1.2 - L.y) > 1.5) continue;
        const ik = this.key(Math.floor(it.location.x), L.y, Math.floor(it.location.z));
        if (!this.safe(ik) || !this.safeArea(Math.floor(it.location.x), L.y, Math.floor(it.location.z))) continue;
        const d = dist2(it.location, loc);
        const s = 30 - d * 1.5 + (kindOf(it) === "star" ? 6 : m.pad ? -20 : 2);
        if (d < 14 && s > bs) [best, bs] = [{ x: it.location.x, z: it.location.z }, s];
      }
      for (let i = 0; i < 16; i++) {
        const tx = Math.floor(loc.x) + randInt(-6, 6);
        const tz = Math.floor(loc.z) + randInt(-6, 6);
        if (!this.safeArea(tx, L.y, tz)) continue;
        let n = 0;
        for (let dx = -2; dx <= 2; dx++) {
          for (let dz = -2; dz <= 2; dz++) {
            const k = this.key(tx + dx, L.y, tz + dz);
            if (this.warned.has(k)) n -= 3 * this.diff.aim + 1;
            else if (this.intact.has(k)) n++;
          }
        }
        const d = Math.hypot(tx + 0.5 - loc.x, tz + 0.5 - loc.z);
        const score = n - Math.abs(d - 4) + rand(0, 3);
        if (score > bs) [best, bs] = [{ x: tx + 0.5, z: tz + 0.5 }, score];
      }
      m.target = best;
    }
    let jump = false;
    if (m.target) {
      const n = norm2(m.target.x - loc.x, m.target.z - loc.z);
      const ahead = this.key(Math.floor(loc.x + n.x * 1.1), L.y, Math.floor(loc.z + n.z * 1.1));
      jump = !this.intact.has(ahead) && this.layout.has(ahead);
    }
    steer(e, m, m.target, speed, { jump, arrive: 0.5, direct: true });
  }

  // ---------- メイン ----------
  tick() {
    if (this.phase === "count") {
      if (this.count % 20 === 0) {
        const n = this.count / 20;
        this.titleAll(n > 0 ? `§e${n}` : "§6§lSTART!", n > 0 ? "§7空を見て…" : "§7星を集めろ！", 15);
        this.soundAll(n > 0 ? "note.pling" : "random.levelup", n > 0 ? 1 : 1.5);
      }
      if (--this.count < 0) this.phase = "run";
      return;
    }
    this.runT++;
    if (this.runT === this.RUSH) {
      this.titleAll("§c§lメテオラッシュ！", "§7メテオが増えて大きくなる！", 50);
      this.soundAll("mob.wither.spawn", 1.2, 0.5);
    }
    if (this.runT % 50 === 0) this.spawnStuff();
    this.scheduleMeteors();
    this.updateMeteors();
    this.updateClouds();

    for (const p of this.aliveParts) {
      const e = this.ent(p);
      const loc = e.location;
      if (loc.y < this.map.killY) {
        this.tellAll(`§7☄ ${this.displayName(p)} §7が落ちた！ §c-${FALL_PTS}点`);
        this.respawn(p);
        continue;
      }
      if (++p.data.safeT % ALIVE_EVERY === 0) this.addScore(p, 1, "落ちずにがんばった");
      for (const it of this.pickups) {
        if (valid(it) && dist(it.location, { x: loc.x, y: loc.y + 0.6, z: loc.z }) < 1.6) {
          this.grab(p, it);
          break;
        }
      }
      if (p.isBot) this.botThink(p);
    }

    if (this.runT >= this.TIME || this.noFloor || this.aliveParts.length < Math.min(2, this.startCount)) this.end();
  }

  ranking() {
    return this.parts.filter((p) => !p.left && p.data).sort((a, b) => b.data.score - a.data.score || a.data.falls - b.data.falls);
  }

  end() {
    const rk = this.ranking();
    const top = rk[0]?.data.score ?? 0;
    const winners = rk.filter((p) => p.data.score === top && p.alive);
    const lines = rk.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §7${p.data.score}点 (★${p.data.stars} / 落下${p.data.falls})`);
    const w = winners.length === 1 ? winners[0] : null;
    this.finish(w ? `§6${this.displayName(w)}` : "§e同点", w ? `§fの勝利！ §7(${top}点)` : `§7${top}点で並んだ`, lines, winners);
  }

  hud(p) {
    const left = this.phase === "count" ? this.TIME : this.TIME - this.runT;
    const rk = this.ranking();
    const me = rk.indexOf(p) + 1;
    const lines = [
      `§f残り時間 §e${fmtTime(left / 20)}`,
      `§fあなた §e${p.data.score}点 §7(${me}位)`,
    ];
    rk.slice(0, 3).forEach((q, i) => lines.push(`§7${i + 1}. ${this.displayName(q)} §f${q.data.score}`));
    lines.push(this.rush ? "§c§lメテオラッシュ！" : `§7ラッシュまで ${fmtTime((this.RUSH - this.runT) / 20)}`);
    return lines;
  }

  specHud() {
    const rk = this.ranking();
    return [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`, ...rk.slice(0, 3).map((q, i) => `§7${i + 1}. ${this.displayName(q)} §f${q.data.score}`)];
  }

  cleanup() {
    this.updateClouds(true);
    this.meteors = [];
  }
}
