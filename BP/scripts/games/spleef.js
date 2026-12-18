// =============================================================
//  SPLEEF（雪玉スプリーフ）
//  雪玉を当てた床ブロックが消える。床を殴っても壊せる。
//  何層もある床の、一番下から落ちたら脱落。最後の 1 人が勝ち。
// =============================================================
import { ArenaGame } from "./arena.js";
import { B, MAPS } from "../config.js";
import { steer } from "../bots.js";
import { particle, fmtTime, rand, randInt, dist2, norm2, giveItem, makeItem, pick } from "../util.js";

const SNOW = "minecraft:snowball";

export class Spleef extends ArenaGame {
  tileIds(dx, dz, d, a, li) {
    const th = SPLEEF_FLOOR[this.map.palette] ?? SPLEEF_FLOOR.sky;
    return th(dx, dz, d, li);
  }

  rulesText() {
    return [
      "§f§lSPLEEF §r§7- 足元を消して相手を落とせ！",
      "",
      "§f・§b雪玉§fを床に当てると、そのブロックが消える",
      "§f・床を§e殴って§fも壊せる（すぐ消える）",
      "§f・雪玉は2秒ごとに自動で補充",
      "§f・相手に雪玉を当てるとふっとばせる",
      "§f・床は何層もある。一番下から落ちたら脱落",
      "§f・2分たつと §c§lサドンデス§r§f: 床がランダムに崩れていく",
      "",
      `§7マップ: ${MAPS.spleef.map((m) => `${m.name}(${m.layers.length}層)`).join(" / ")}`,
    ].join("\n");
  }

  begin() {
    this.intact = new Set(this.layout.keys());
    this.runT = 0;
    this.count = 60;
    this.order = [];
    this.TIME = this.gameTime(240);
    this.SUDDEN = Math.min(20 * 120, Math.floor(this.TIME / 2));
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.returnPoint());
    const all = this.parts.filter((p) => !p.left);
    this.startCount = all.length;
    this.placeRing(all, Math.max(4, this.map.layers[0].r - 5));
    for (const p of all) {
      p.mem = { think: 0, throwAt: randInt(40, 80) };
      const e = this.ent(p);
      if (!e || p.isBot) continue;
      this.giveLeave(e);
      giveItem(e, 0, makeItem(SNOW, "§b雪玉 §7(床に投げる)", [], null, 16));
      this.charEffects(p, this.TIME + 200);
    }
    this.titleAll("§f§lSPLEEF", `§7${this.map.name} — 雪玉で床を消せ！`, 50);
  }

  breakTile(k, fx = true) {
    if (!this.intact.has(k)) return false;
    this.intact.delete(k);
    const t = this.layout.get(k);
    this.setTile(t, B.air);
    if (fx) particle("minecraft:snowflake_particle", { x: t.x + 0.5, y: t.y + 0.8, z: t.z + 0.5 });
    return true;
  }

  onProjectileHitBlock(projectile, ev) {
    if (this.count >= 0 || !this.partOf(ev?.source)) return;
    let b;
    try {
      b = ev?.getBlockHit?.()?.block;
    } catch {
      b = undefined;
    }
    let loc = b?.location;
    if (!loc) {
      try {
        const l = projectile.location;
        loc = { x: Math.floor(l.x), y: Math.floor(l.y - 0.2), z: Math.floor(l.z) };
      } catch {
        return;
      }
    }
    if (Math.abs(loc.x - this.map.center.x) > this.map.half || Math.abs(loc.z - this.map.center.z) > this.map.half) return;
    this.breakTile(this.key(loc.x, loc.y, loc.z));
  }

  onHitBlock(player, block) {
    const p = this.byId.get(player.id);
    if (!p || !p.alive || this.count >= 0) return;
    const l = block.location;
    this.breakTile(this.key(l.x, l.y, l.z));
  }

  onProjectileHit(source, projectile, hit) {
    const v = this.partOf(hit);
    if (!v || !v.alive || !source) return;
    this.push(v, source.location, 0.8, 0.3);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || this.count >= 0) return;
    this.push(v, attacker.location, 0.5, 0.25);
  }

  // ---------- Bot ----------
  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    const L = this.layerBelow(loc.y + 0.2);
    const speed = 0.19 * this.diff.speed * (p.charId === "blaze" ? 1.1 : 1);
    m.think = (m.think ?? 0) - 1;
    const tk = m.target ? this.key(Math.floor(m.target.x), L.y, Math.floor(m.target.z)) : null;
    if (m.think <= 0 || !m.target || dist2(loc, m.target) < 0.8 || (tk && !this.intact.has(tk))) {
      m.think = Math.round(randInt(8, 18) * this.diff.react);
      let best = null, bs = -1e9;
      for (let i = 0; i < 14; i++) {
        const tx = Math.floor(loc.x) + randInt(-6, 6), tz = Math.floor(loc.z) + randInt(-6, 6);
        if (!this.intact.has(this.key(tx, L.y, tz))) continue;
        let n = 0;
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (this.intact.has(this.key(tx + dx, L.y, tz + dz))) n++;
        const score = n * 2 + rand(0, 3);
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
    // 雪玉を投げる: 近くの相手の足元をねらう
    if (this.runT >= m.throwAt) {
      m.throwAt = this.runT + Math.round(randInt(22, 40) * this.diff.react);
      const t = this.nearestOther(p, 16);
      if (!t) return;
      const tl = this.ent(t.p).location;
      let tx = Math.floor(tl.x), tz = Math.floor(tl.z);
      if (Math.random() > this.diff.aim) {
        tx += pick([-2, -1, 1, 2]);
        tz += pick([-2, -1, 1, 2]);
      }
      const ty = Math.floor(tl.y - 0.3);
      this.trail(loc, { x: tx + 0.5, y: ty + 0.5, z: tz + 0.5 });
      this.breakTile(this.key(tx, ty, tz));
    }
  }

  tick() {
    if (!this.countdown("§7雪玉を構えて…")) return;
    this.runT++;
    if (this.runT === this.SUDDEN) {
      this.titleAll("§c§lSUDDEN DEATH", "§7床が崩れはじめた！", 50);
      this.soundAll("mob.wither.spawn", 1.2, 0.5);
    }
    if (this.runT >= this.SUDDEN && this.runT % 4 === 0) {
      const keys = [...this.intact];
      for (let i = 0; i < 3 && keys.length; i++) this.breakTile(pick(keys), false);
    }
    for (const p of this.aliveParts) {
      const e = this.ent(p);
      const loc = e.location;
      if (loc.y < this.map.killY) {
        this.order.push(p);
        this.tellAll(`§7☠ ${this.displayName(p)} §7が落下！ §8(残り${this.aliveParts.length - 1}人)`);
        this.eliminate(p, "§c§l落下…", `§7${this.aliveParts.length}位 §8| 真上を見続けると Hub へ`);
        this.soundAll("random.glass", 0.8, 0.6);
        continue;
      }
      if (p.isBot) this.botThink(p);
      else if (this.runT % 40 === 0) this.refill(e, SNOW, "§b雪玉 §7(床に投げる)");
    }
    const alive = this.aliveParts;
    if (alive.length <= 1 || this.runT >= this.TIME) {
      const ranking = [...alive, ...[...this.order].reverse()];
      const lines = ranking.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)}`);
      const w = alive.length === 1 ? alive[0] : null;
      this.finish(w ? `§6${this.displayName(w)}` : "§e引き分け", w ? "§fの勝利！" : "§7時間切れ — 生存者全員の勝利", lines, alive);
    }
  }

  hud(p) {
    const e = this.ent(p);
    const L = e ? this.layerBelow(e.location.y + 0.2) : this.map.layers[0];
    return [
      `§f残り時間 §e${fmtTime((this.TIME - Math.max(0, this.runT)) / 20)}`,
      `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`,
      `§f現在の層 §b${this.map.layers.indexOf(L) + 1}§7/${this.map.layers.length}`,
      this.runT >= this.SUDDEN ? "§c§lSUDDEN DEATH" : `§7サドンデスまで ${fmtTime((this.SUDDEN - this.runT) / 20)}`,
    ];
  }

  specHud() {
    return [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`, `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`];
  }
}

/** スプリーフの床の色（層ごと） */
const SPLEEF_FLOOR = {
  sky: (dx, dz, d, li) => [B.snowBlock, B.lightBlue, B.white][li % 3],
  candy: (dx, dz, d, li) => ((dx + dz + 200) % 4 < 2 ? [B.pink, B.lime, B.yellow][li % 3] : B.white),
  lava: (dx, dz, d, li) => (li === 0 ? (d < 3 ? B.yellow : B.orange) : li === 1 ? B.red : B.netherBricks),
  ocean: (dx, dz, d, li) => [B.packedIce, B.cyan, B.prismarine][li % 3],
  forest: (dx, dz, d, li) => [(dx + dz) & 1 ? B.lime : B.green, B.moss, B.brown][li % 3],
  space: (dx, dz, d, li) => [B.endStone, B.purpur, B.black][li % 3],
  desert: (dx, dz, d, li) => [B.smoothSandstone, B.orangeTerracotta, B.yellow][li % 3],
  disco: (dx, dz, d, li) => [B.magenta, B.cyan, B.yellow, B.lime][(Math.floor((dx + 99) / 2) + Math.floor((dz + 99) / 2) + li) % 4],
};
