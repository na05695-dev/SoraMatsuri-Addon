// =============================================================
//  PAINT BATTLE（ペイントバトル）
//  歩いた床が自分の色に塗られる。時間切れのときに一番多く塗った人の勝ち。
//  ペイント爆弾（雪玉）で一気に塗れる。落ちても少しして復活。
// =============================================================
import { ArenaGame, COLOR_SET } from "./arena.js";
import { B, MAPS } from "../config.js";
import { steer, stop } from "../bots.js";
import { spawnPickup, kindOf, removePickup } from "../pickups.js";
import {
  fmtTime, randInt, dist, dist2, pick, giveItem, makeItem, consumeHeld, effect, teleport, title, sound, particle, valid, shuffle,
} from "../util.js";

const BOMB = "minecraft:snowball";
const COLORS = COLOR_SET.filter((c) => c.id !== "black" && c.id !== "brown");

export class Paint extends ArenaGame {
  tileIds(dx, dz) {
    return (dx + dz) & 1 ? B.white : B.lightGray;
  }

  rulesText() {
    return [
      "§a§lPAINT BATTLE §r§7- 床を自分の色に塗りつぶせ！",
      "",
      "§f・歩いたところが自分の色になる（まわり1マスも）",
      "§f・時間切れのとき、一番たくさん塗った人の勝ち",
      "§f・§bペイント爆弾(雪玉)§f: 当たった場所のまわりを一気に塗る",
      "§f・§eシュガー§f: しばらく足が速くなる",
      "§f・殴ると相手をふっとばせる。落ちても3秒で復活",
      "",
      `§7マップ: ${MAPS.paint.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  begin() {
    this.runT = 0;
    this._tiles = null; // 床は試合ごとに作り直すので Bot 用の一覧も作り直す
    this.count = 60;
    this.owner = new Map(); // tile key -> part
    this.TIME = this.gameTime(150);
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.returnPoint());
    const all = this.parts.filter((p) => !p.left);
    const cols = shuffle(COLORS);
    all.forEach((p, i) => {
      p.data = { col: cols[i % cols.length], score: 0, downUntil: 0 };
      p.mem = { think: 0 };
    });
    this.placeRing(all, Math.max(4, this.map.layers[0].r - 3));
    for (const p of all) {
      const e = this.ent(p);
      if (!e) continue;
      e.nameTag = `${p.data.col.name.slice(0, 2)}${p.name}`;
      if (p.isBot) continue;
      this.giveLeave(e);
      giveItem(e, 4, makeItem(p.data.col.item, `§lあなたの色: ${p.data.col.name}`));
      this.charEffects(p, this.TIME + 200);
      title(e, "§a§lPAINT BATTLE", `§7あなたの色は ${p.data.col.name}`, 50);
    }
  }

  paintAt(p, x, y, z, r = 1) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (dx * dx + dz * dz > r * r + 0.5) continue;
        const k = this.key(x + dx, y, z + dz);
        const t = this.layout.get(k);
        if (!t) continue;
        const old = this.owner.get(k);
        if (old === p) continue;
        if (old) old.data.score--;
        this.owner.set(k, p);
        p.data.score++;
        this.setTile(t, p.data.col.ids);
      }
    }
  }

  spawnPowerup() {
    this.pickups = this.pickups.filter((it) => valid(it));
    if (this.pickups.length >= 4) return;
    const kind = Math.random() < 0.6 ? "snowball" : "sugar";
    const s = this.randomTileSpot();
    const it = spawnPickup(kind, { x: s.x, y: s.y + 0.2, z: s.z }, kind === "snowball" ? "§bペイント爆弾" : "§eシュガー");
    if (it) this.pickups.push(it);
  }

  grab(p, it) {
    const kind = kindOf(it);
    removePickup(it);
    const e = this.ent(p);
    if (!e || !kind) return;
    if (p.isBot) {
      p.mem.power = kind;
      p.mem.powerAt = this.runT + randInt(10, 60);
      return;
    }
    if (kind === "snowball") giveItem(e, null, makeItem(BOMB, "§bペイント爆弾 §7(投げる)", [], null, 2));
    else giveItem(e, null, makeItem("minecraft:sugar", "§eシュガー §7(使う)"));
    sound(e, "random.pop", 1.4);
  }

  usePower(p, kind) {
    const e = this.ent(p);
    if (!e) return;
    if (kind === "sugar") {
      if (p.isBot) p.mem.fastUntil = this.runT + 100;
      else effect(e, "speed", 100, 2);
      sound(e, "random.drink", 1.4);
    } else if (kind === "snowball" && p.isBot) {
      // Bot の爆弾: 前方 6 マス先を塗る
      const l = e.location;
      const t = p.mem.target ?? { x: l.x + randInt(-5, 5), z: l.z + randInt(-5, 5) };
      const y = Math.floor(l.y - 0.3);
      this.trail(l, { x: t.x, y, z: t.z }, "minecraft:villager_happy");
      this.paintAt(p, Math.floor(t.x), y, Math.floor(t.z), 3);
    }
  }

  onItemUse(player, item) {
    const p = this.byId.get(player.id);
    if (!p || !p.alive || item.typeId !== "minecraft:sugar") return;
    consumeHeld(player, item.typeId);
    this.usePower(p, "sugar");
  }

  onProjectileHitBlock(projectile, ev) {
    let src, loc;
    try {
      src = this.partOf(ev?.source);
      loc = ev?.getBlockHit?.()?.block?.location;
      if (!loc) {
        const l = projectile.location;
        loc = { x: Math.floor(l.x), y: Math.floor(l.y - 0.2), z: Math.floor(l.z) };
      }
    } catch {
      return;
    }
    if (!src || !loc) return;
    this.paintAt(src, loc.x, loc.y, loc.z, 3);
    particle("minecraft:huge_explosion_emitter", { x: loc.x + 0.5, y: loc.y + 1, z: loc.z + 0.5 });
  }

  onProjectileHit(source, projectile, hit) {
    const v = this.partOf(hit), a = this.partOf(source);
    if (!v || !a || !v.alive) return;
    this.push(v, source.location, 1.0, 0.35);
    const l = this.ent(v)?.location;
    if (l) this.paintAt(a, Math.floor(l.x), Math.floor(l.y - 0.3), Math.floor(l.z), 2);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || this.count >= 0) return;
    this.push(v, attacker.location, 0.75, 0.3);
  }

  /** 1 段目のタイル一覧と「端のタイル」の印（Bot のねらい用。最初の 1 回だけ作る） */
  botTiles() {
    if (this._tiles) return this._tiles;
    const list = [...this.layout.values()].filter((t) => t.li === 0);
    for (const t of list) t.edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !this.layout.has(this.key(t.x + a, t.y, t.z + b)));
    return (this._tiles = list);
  }

  /** そこを踏むと何マス増えるか（まだ塗られていない所を一番ねらう。相手の色の奪い合いはその次） */
  gainAt(p, t) {
    let g = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx * dx + dz * dz > 1.5) continue;
        const k = this.key(t.x + dx, t.y, t.z + dz);
        if (!this.layout.has(k)) continue;
        const o = this.owner.get(k);
        if (o !== p) g += o ? 0.9 : 1.4;
      }
    }
    return g;
  }

  /** まっすぐ歩いて穴に落ちないか（1 マスずつ床を確かめる） */
  safePath(from, t) {
    const y = t.y;
    const tx = t.x + 0.5, tz = t.z + 0.5;
    const d = Math.hypot(tx - from.x, tz - from.z);
    const n = Math.ceil(d / 0.7);
    for (let i = 1; i < n; i++) {
      const x = from.x + ((tx - from.x) * i) / n, z = from.z + ((tz - from.z) * i) / n;
      if (!this.layout.has(this.key(Math.floor(x), y, Math.floor(z)))) return false;
    }
    return true;
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    // 走る（人の全力ダッシュくらい）。むずかしいほど速い
    let speed = 0.25 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    if ((m.fastUntil ?? 0) > this.runT) speed *= 1.3;
    m.think--;
    const cur = m.tile && this.owner.get(this.key(m.tile.x, m.tile.y, m.tile.z));
    if (m.think <= 0 || !m.target || dist2(loc, m.target) < 0.8 || (cur === p && dist2(loc, m.target) > 4)) {
      m.think = Math.round(randInt(30, 50) * this.diff.react);
      // 近くのパワーアップ
      // 近く（7 マス以内）で、まっすぐ行っても穴に落ちないものだけ（dist2 は 2D の距離）
      const it = this.pickups.find((x) => valid(x) && dist2(x.location, loc) < 7 &&
        this.safePath(loc, { x: Math.floor(x.location.x), y: Math.floor(x.location.y - 1), z: Math.floor(x.location.z) }));
      if (it && !m.power) {
        m.target = { x: it.location.x, z: it.location.z };
        m.tile = null;
      } else {
        const tiles = this.botTiles();
        const careful = this.diff.aim; // 強いほど端も怖がらずに塗りに行く・遠くの空いている所も見つける
        let best = null, bs = -1e9;
        const tries = Math.round(18 + careful * 30);
        for (let i = 0; i < tries; i++) {
          const t = tiles[(Math.random() * tiles.length) | 0];
          const d = Math.hypot(t.x + 0.5 - loc.x, t.z + 0.5 - loc.z);
          if (d < 1.2) continue;
          const g = this.gainAt(p, t);
          if (g <= 0) continue;
          let score = g * 2.2 - d * (0.16 - careful * 0.08) + Math.random() * (2.2 - careful * 1.5);
          if (t.edge) score += careful - 0.5; // 強い Bot ほど端もきっちり塗る
          // ほかの人の近くは取り合いになるので避ける（みんなで真ん中に固まらない）
          for (const q of this.parts) {
            if (q === p || q.left || q.data.downUntil) continue;
            const ql = this.ent(q)?.location;
            if (ql && Math.abs(ql.x - t.x) < 4 && Math.abs(ql.z - t.z) < 4) score -= 2.5;
          }
          if (score > bs && this.safePath(loc, t)) [best, bs] = [t, score];
        }
        if (!best) best = tiles.find((t) => Math.hypot(t.x + 0.5 - loc.x, t.z + 0.5 - loc.z) < 3 && this.safePath(loc, t)) ?? tiles[(Math.random() * tiles.length) | 0];
        m.tile = best;
        m.target = { x: best.x + 0.5, y: best.y + 1, z: best.z + 0.5 };
      }
    }
    // 目的地の手前ではブレーキ（端で勢いあまって落ちない）
    const left = Math.hypot(m.target.x - loc.x, m.target.z - loc.z);
    if (left < 2) speed *= Math.max(0.45, left / 2);
    // この先に床がなければ止まって、次の目的地を考え直す
    let v = { x: 0, z: 0 };
    try {
      v = e.getVelocity();
    } catch {
      /* ignore */
    }
    const y = Math.floor(loc.y - 0.3);
    const ahead = (k) => this.layout.has(this.key(Math.floor(loc.x + v.x * k), y, Math.floor(loc.z + v.z * k)));
    if (this.layout.has(this.key(Math.floor(loc.x), y, Math.floor(loc.z))) && (!ahead(2) || !ahead(4))) {
      stop(e);
      m.think = 0;
      const here = { x: Math.floor(loc.x) + 0.5, z: Math.floor(loc.z) + 0.5 };
      m.target = { x: here.x, y: loc.y, z: here.z };
      m.tile = null;
      steer(e, m, m.target, 0.08, { arrive: 0.2, direct: true });
      return;
    }
    steer(e, m, m.target, speed, { arrive: 0.45, direct: true });
    // 相手が近くにいたら押す
    if (this.runT % 10 === 0) {
      const t = this.nearestOther(p, 2.2);
      if (t && Math.random() < 0.35 * this.diff.aim) this.push(t.p, loc, 0.7, 0.3);
    }
    if (m.power && this.runT >= m.powerAt) {
      this.usePower(p, m.power);
      m.power = null;
    }
  }

  tick() {
    if (!this.countdown("§7スタートで走り出せ！")) return;
    this.runT++;
    if (this.runT % 100 === 0) this.spawnPowerup();
    if (this.runT === this.TIME - 20 * 20) {
      this.titleAll("§c§l残り20秒！", "", 30);
      this.soundAll("note.pling", 0.7);
    }
    for (const p of this.parts) {
      if (p.left) continue;
      const e = this.ent(p);
      if (!e) continue;
      const loc = e.location;
      if (p.data.downUntil) {
        if (this.runT >= p.data.downUntil) {
          p.data.downUntil = 0;
          teleport(e, this.randomTileSpot((t) => t.d < this.map.layers[0].r - 3));
          this.sound2(p, "random.orb", 1.2);
        }
        continue;
      }
      if (loc.y < this.map.layers[0].y - 5) {
        p.data.downUntil = this.runT + 60;
        this.title2(p, "§c落ちた！", "§73秒後に復活", 40);
        if (p.isBot) teleport(e, { x: loc.x, y: this.map.layers[0].y - 6, z: loc.z });
        continue;
      }
      let ground = false;
      try {
        ground = e.isOnGround;
      } catch {
        /* ignore */
      }
      if (ground) {
        const y = Math.floor(loc.y - 0.3);
        if (this.layout.has(this.key(Math.floor(loc.x), y, Math.floor(loc.z)))) this.paintAt(p, Math.floor(loc.x), y, Math.floor(loc.z), 1);
      }
      for (const it of this.pickups) {
        if (valid(it) && dist(it.location, { x: loc.x, y: loc.y + 0.6, z: loc.z }) < 1.6) {
          this.grab(p, it);
          break;
        }
      }
      if (p.isBot) this.botThink(p);
    }
    if (this.runT >= this.TIME) this.end();
  }

  ranking() {
    return this.parts.filter((p) => !p.left).sort((a, b) => b.data.score - a.data.score);
  }

  end() {
    const r = this.ranking();
    const total = this.layout.size;
    const lines = r.slice(0, 6).map((p, i) => `§e${i + 1}位 ${p.data.col.name}■ §f${this.displayName(p)} §7${Math.round((p.data.score / total) * 100)}%`);
    const w = r[0];
    this.finish(w ? `§6${this.displayName(w)}` : "§e引き分け", w ? `§fの勝利！ §7(${Math.round((w.data.score / total) * 100)}%)` : "", lines, w ? [w] : []);
  }

  hud(p) {
    const r = this.ranking();
    const total = this.layout.size;
    return [
      `§f残り時間 §e${fmtTime((this.TIME - this.runT) / 20)}`,
      `§fあなた ${p.data.col.name}■ §f${Math.round((p.data.score / total) * 100)}% §7(${r.indexOf(p) + 1}位)`,
      ...r.slice(0, 3).map((q, i) => `§7${i + 1}. ${q.data.col.name}■ §f${q.name.replace("[BOT]", "")} §7${Math.round((q.data.score / total) * 100)}%`),
    ];
  }

  specHud() {
    const total = this.layout.size;
    return [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`, ...this.ranking().slice(0, 4).map((q, i) => `§7${i + 1}. ${q.data.col.name}■ §f${q.name} §7${Math.round((q.data.score / total) * 100)}%`)];
  }

  cleanup() {
    super.cleanup();
    this.clearPickups();
    void pick;
  }
}
