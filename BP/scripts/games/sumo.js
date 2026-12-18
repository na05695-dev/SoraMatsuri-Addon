// =============================================================
//  KNOCKBACK SUMO（ノックバック相撲）
//  殴るたびに相手の「ダメージ%」が増え、どんどん遠くへ飛ぶようになる。
//  場外に落ちたらライフ -1（3 つ）。最後まで残った人の勝ち。
//  90 秒たつと土俵のふちが崩れて狭くなる。
// =============================================================
import { ArenaGame } from "./arena.js";
import { B, MAPS } from "../config.js";
import { steer } from "../bots.js";
import { fmtTime, randInt, giveItem, makeItem, teleport, particle, safeSpot } from "../util.js";

const LIVES = 3;

export class Sumo extends ArenaGame {
  rulesText() {
    return [
      "§c§lKNOCKBACK SUMO §r§7- 相手を土俵から落とせ！",
      "",
      "§f・殴ると相手をふっとばせる",
      "§f・殴られるほど §cダメージ%§f が増えて、よく飛ぶようになる",
      `§f・落ちるとライフ -1（全部で ${LIVES}）。復活すると % は 0 に戻る`,
      "§f・90秒たつと土俵のふちが崩れて狭くなる",
      "§f・最後まで残った人の勝ち",
      "",
      `§7マップ: ${MAPS.sumo.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  begin() {
    this.runT = 0;
    this.count = 60;
    this.order = [];
    this.TIME = this.gameTime(180);
    this.SHRINK = Math.min(20 * 90, Math.floor(this.TIME / 2));
    this.shrunk = false;
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.returnPoint());
    const all = this.parts.filter((p) => !p.left);
    this.startCount = all.length;
    for (const p of all) {
      p.data = { lives: LIVES, dmg: 0, ko: 0, lastHit: null };
      p.mem = { hitAt: 0 };
    }
    this.placeRing(all, Math.max(3, this.map.layers[0].r - 3));
    for (const p of all) {
      const e = this.ent(p);
      if (!e) continue;
      this.tagName(p);
      if (p.isBot) continue;
      this.giveLeave(e);
      giveItem(e, 0, makeItem("minecraft:stick", "§cノックバック棒"));
      this.charEffects(p, this.TIME + 200);
    }
    this.titleAll("§c§lKNOCKBACK SUMO", `§7${this.map.name} — 押し出せ！`, 50);
  }

  tagName(p) {
    const e = this.ent(p);
    if (!e) return;
    const col = p.data.dmg < 50 ? "§f" : p.data.dmg < 100 ? "§e" : p.data.dmg < 150 ? "§6" : "§c";
    e.nameTag = `${"§c❤".repeat(p.data.lives)} ${col}${p.data.dmg}%§r\n${this.charOf(p).color}${p.name}`;
  }

  hitBy(a, v, from) {
    v.data.dmg = Math.min(250, v.data.dmg + randInt(8, 13));
    v.data.lastHit = { p: a, at: this.runT };
    const k = 0.55 + v.data.dmg / 110;
    this.push(v, from, k, 0.3 + Math.min(0.25, v.data.dmg / 600));
    this.tagName(v);
    this.sound2(v, "game.player.hurt", 1);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || this.count >= 0) return;
    this.hitBy(a, v, attacker.location);
  }

  shrink() {
    this.shrunk = true;
    const r = this.map.layers[0].r;
    for (const t of this.layout.values()) {
      if (t.d > r - 3) {
        this.setTile(t, B.air);
        particle("minecraft:basic_smoke_particle", { x: t.x + 0.5, y: t.y + 0.6, z: t.z + 0.5 });
      }
    }
    this.titleAll("§c§l土俵が狭くなった！", "", 40);
    this.soundAll("random.explode", 1.1, 0.6);
  }

  fell(p) {
    p.data.lives--;
    const by = p.data.lastHit && this.runT - p.data.lastHit.at < 120 ? p.data.lastHit.p : null;
    if (by) by.data.ko++;
    this.tellAll(`§7☠ ${this.displayName(p)} §7が落ちた${by ? `（${this.displayName(by)}§7 の押し出し）` : ""} §8残りライフ ${p.data.lives}`);
    if (p.data.lives <= 0) {
      this.order.push(p);
      this.eliminate(p, "§c§lOUT！", `§7${this.aliveParts.length}位 §8| 真上を見続けると Hub へ`);
      return;
    }
    p.data.dmg = 0;
    p.data.lastHit = null;
    const c = this.map.center;
    const e = this.ent(p);
    teleport(e, safeSpot({ x: c.x + 0.5, y: this.topY(), z: c.z + 0.5 }, 12));
    this.tagName(p);
    this.title2(p, "§c落ちた！", `§7のこりライフ ${p.data.lives}`, 30);
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    const c = this.map.center;
    const R = this.shrunk ? this.map.layers[0].r - 3 : this.map.layers[0].r;
    const speed = 0.19 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    const dc = Math.hypot(loc.x - c.x - 0.5, loc.z - c.z - 0.5);
    const t = this.nearestOther(p, 40);
    let goal;
    if (dc > R - 2.2) goal = { x: c.x + 0.5, z: c.z + 0.5 }; // ふちから離れる
    else if (t) {
      const tl = this.ent(t.p).location;
      // 相手の「外側」に回り込まないように、相手と中心の間から押しに行く
      goal = { x: tl.x + (c.x + 0.5 - tl.x) * 0.15, z: tl.z + (c.z + 0.5 - tl.z) * 0.15 };
    }
    steer(e, m, goal, speed, { arrive: 0.3, direct: true });
    if (t && t.d < 2.3 && this.runT >= m.hitAt) {
      m.hitAt = this.runT + Math.round(randInt(9, 16) * this.diff.react);
      if (Math.random() < 0.45 + this.diff.aim * 0.45) this.hitBy(p, t.p, loc);
    }
  }

  tick() {
    if (!this.countdown("§7かまえて…")) return;
    this.runT++;
    if (this.runT === this.SHRINK) this.shrink();
    for (const p of this.aliveParts) {
      const e = this.ent(p);
      if (e.location.y < this.map.layers[0].y - 4) {
        this.fell(p);
        continue;
      }
      if (p.isBot) this.botThink(p);
    }
    const alive = this.aliveParts;
    if (alive.length <= 1 || this.runT >= this.TIME) {
      const ranking = [...alive.sort((a, b) => b.data.lives - a.data.lives || a.data.dmg - b.data.dmg), ...[...this.order].reverse()];
      const lines = ranking.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §7KO ${p.data.ko}`);
      const w = ranking[0] && ranking[0].alive ? ranking[0] : null;
      this.finish(w ? `§6${this.displayName(w)}` : "§e引き分け", w ? "§fが横綱に！" : "", lines, w ? [w] : []);
    }
  }

  hud(p) {
    return [
      `§f残り時間 §e${fmtTime((this.TIME - this.runT) / 20)}`,
      `§fライフ ${"§c❤".repeat(p.data.lives)}${"§8❤".repeat(LIVES - p.data.lives)}`,
      `§fダメージ §e${p.data.dmg}%`,
      `§fKO §a${p.data.ko} §7| 生存 §a${this.aliveParts.length}§7/${this.startCount}`,
      this.shrunk ? "§c土俵が狭くなった！" : `§7土俵が狭くなるまで ${fmtTime((this.SHRINK - this.runT) / 20)}`,
    ];
  }

  specHud() {
    return [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`, `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`];
  }
}
