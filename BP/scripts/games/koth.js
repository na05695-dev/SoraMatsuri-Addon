// =============================================================
//  KING OF THE HILL（キング・オブ・ザ・ヒル）
//  まんなかの丘のてっぺん（金のマス）に 1 人だけで立つとポイント。
//  殴ってライバルを落とそう。先に 40 ポイント or 時間切れで一番多い人の勝ち。
// =============================================================
import { ArenaGame } from "./arena.js";
import * as build from "../builder.js";
import { B, MAPS } from "../config.js";
import { steer } from "../bots.js";
import { fmtTime, randInt, giveItem, makeItem, teleport, particle, actionbar, safeSpot } from "../util.js";

const GOAL = 40;
const HILL = [7.5, 5.5, 3.5]; // 1 段目・2 段目・3 段目の半径
const TOP_R = 1.6; // てっぺんの金のマス

export class Koth extends ArenaGame {
  extraBuild() {
    const { x: cx, z: cz } = this.map.center;
    const y0 = this.map.layers[0].y;
    const mats = HILL_MATS[this.map.palette] ?? HILL_MATS.sky;
    HILL.forEach((r, i) => {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) {
          if (Math.hypot(dx, dz) <= r) build.set(cx + dx, y0 + 1 + i, cz + dz, mats[i]);
        }
      }
    });
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) build.set(cx + dx, y0 + HILL.length, cz + dz, B.gold);
    build.set(cx, y0 + HILL.length - 1, cz, B.seaLantern);
  }

  get hillY() {
    return this.map.layers[0].y + HILL.length;
  }

  rulesText() {
    return [
      "§e§lKING OF THE HILL §r§7- 丘のてっぺんを守りぬけ！",
      "",
      "§f・まんなかの丘のてっぺん（§6金のマス§f）に立つとポイント",
      "§f・1人じめなら §e+2§f/秒。取り合い中は §6いちばん中心に近い人§f だけ +1/秒",
      "§f・殴ると相手を大きくふっとばせる",
      "§f・落ちてもすぐ外側から復活（脱落なし）",
      `§f・先に §e${GOAL}ポイント §fか、時間切れで一番多い人の勝ち`,
      "",
      `§7マップ: ${MAPS.koth.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  begin() {
    this.runT = 0;
    this.count = 60;
    this.TIME = this.gameTime(180);
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.returnPoint());
    const all = this.parts.filter((p) => !p.left);
    for (const p of all) {
      p.data = { pts: 0, falls: 0 };
      p.mem = { think: 0, hitAt: 0 };
    }
    this.placeRing(all, this.map.layers[0].r - 2);
    for (const p of all) {
      const e = this.ent(p);
      if (!e || p.isBot) continue;
      this.giveLeave(e);
      giveItem(e, 0, makeItem("minecraft:stick", "§eノックバック棒 §7(殴ってふっとばす)"));
      this.charEffects(p, this.TIME + 200);
    }
    this.king = null;
    this.titleAll("§e§lKING OF THE HILL", `§7${this.map.name} — てっぺんを取れ！`, 50);
  }

  onTop(e) {
    const c = this.map.center, l = e.location;
    return Math.hypot(l.x - (c.x + 0.5), l.z - (c.z + 0.5)) <= TOP_R && Math.floor(l.y - 0.3) === this.hillY;
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || this.count >= 0) return;
    this.push(v, attacker.location, 1.05, 0.4);
  }

  respawn(p) {
    const e = this.ent(p);
    const a = Math.random() * Math.PI * 2, r = this.map.layers[0].r - 2;
    const c = this.map.center;
    teleport(e, safeSpot({ x: c.x + 0.5 + Math.cos(a) * r, y: this.topY(), z: c.z + 0.5 + Math.sin(a) * r }, 10), { x: c.x + 0.5, y: this.hillY, z: c.z + 0.5 });
    p.data.falls++;
    this.title2(p, "§c落ちた！", "§7もう一度てっぺんへ！", 25);
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    const c = this.map.center;
    const speed = 0.2 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    // てっぺんを目指す（少し散らす）
    if (!m.aim || this.runT % 30 === 0) m.aim = { x: c.x + 0.5 + (Math.random() - 0.5) * 1.6, z: c.z + 0.5 + (Math.random() - 0.5) * 1.6 };
    const d = Math.hypot(loc.x - c.x - 0.5, loc.z - c.z - 0.5);
    const hy = this.map.layers[0].y + 1;
    // 段の手前でジャンプ
    const level = Math.floor(loc.y - 0.3) - hy + 1;
    const next = HILL[Math.max(0, level)] ?? 0;
    const jump = level < HILL.length && d < next + 1.6 && d > next - 0.4;
    steer(e, m, m.aim, speed, { arrive: 0.3, direct: true, jump });
    // 近くのライバルを殴る
    if (this.runT >= m.hitAt) {
      const t = this.nearestOther(p, 2.4);
      if (t) {
        m.hitAt = this.runT + Math.round(randInt(10, 18) * this.diff.react);
        if (Math.random() < 0.4 + this.diff.aim * 0.5) {
          this.push(t.p, loc, 1.0, 0.38);
          this.sound2(t.p, "game.player.hurt", 1);
        }
      }
    }
  }

  tick() {
    if (!this.countdown("§7丘をめざせ…")) return;
    this.runT++;
    const alive = this.aliveParts;
    const top = [];
    for (const p of alive) {
      const e = this.ent(p);
      if (e.location.y < this.map.layers[0].y - 5) {
        this.respawn(p);
        continue;
      }
      if (this.onTop(e)) top.push(p);
      if (p.isBot) this.botThink(p);
    }
    // 1 人じめ → その人。取り合い中 → いちばん中心に近い人（ポイントは半分）
    const c0 = this.map.center;
    const cd = (p) => {
      const l = this.ent(p).location;
      return Math.hypot(l.x - c0.x - 0.5, l.z - c0.z - 0.5);
    };
    const king = top.length ? top.reduce((a, b) => (cd(a) <= cd(b) ? a : b)) : null;
    const solo = top.length === 1;
    if (king !== this.king) {
      this.king = king;
      if (king) this.tellAll(`§6♛ ${this.displayName(king)} §7がてっぺんを取った！`);
    }
    if (this.runT % 4 === 0) {
      const c = this.map.center;
      particle(top.length > 1 ? "minecraft:basic_smoke_particle" : "minecraft:totem_particle", { x: c.x + 0.5, y: this.hillY + 1.2, z: c.z + 0.5 });
    }
    if (king && this.runT % 20 === 0) {
      king.data.pts = Math.min(GOAL, king.data.pts + (solo ? 2 : 1));
      this.sound2(king, "random.orb", 1.2 + king.data.pts / 60);
      const e = this.ent(king);
      if (e && !king.isBot) actionbar(e, `§6♛ キング！ §e${king.data.pts}§7/${GOAL}${solo ? " §a(1人じめ +2)" : " §c(取り合い中 +1)"}`);
      if (king.data.pts >= GOAL) return this.end();
    }
    if (top.length > 1 && this.runT % 20 === 0) for (const p of top) if (!p.isBot && p !== king) actionbar(this.ent(p), "§c取り合い中！ 中心をうばえ！");
    if (this.runT >= this.TIME) this.end();
  }

  ranking() {
    return this.parts.filter((p) => !p.left).sort((a, b) => b.data.pts - a.data.pts);
  }

  end() {
    const r = this.ranking();
    const lines = r.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §6${p.data.pts}pt`);
    const w = r[0] && (!r[1] || r[0].data.pts > r[1].data.pts) ? r[0] : null;
    this.finish(w ? `§6${this.displayName(w)}` : "§e引き分け", w ? "§fがキングに！" : "§7同点", lines, w ? [w] : []);
  }

  hud(p) {
    const r = this.ranking();
    return [
      `§f残り時間 §e${fmtTime((this.TIME - this.runT) / 20)}`,
      `§fあなた §6${p.data.pts}§7/${GOAL}pt §7(${r.indexOf(p) + 1}位)`,
      this.king ? `§6♛ ${this.displayName(this.king)}` : "§7キング: なし",
      ...r.slice(0, 3).map((q, i) => `§7${i + 1}. §f${q.name.replace("[BOT]", "")} §6${q.data.pts}`),
    ];
  }

  specHud() {
    return [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`, ...this.ranking().slice(0, 4).map((q, i) => `§7${i + 1}. §f${q.name} §6${q.data.pts}`)];
  }
}

const HILL_MATS = {
  sky: [B.quartzBricks, B.white, B.lightBlue],
  candy: [B.pink, B.white, B.magenta],
  lava: [B.blackstone, B.netherBricks, B.red],
  ocean: [B.prismarine, B.cyan, B.lightBlue],
  forest: [B.mossy, B.moss, B.lime],
  space: [B.endStone, B.purpur, B.purple],
  desert: [B.cutSandstone, B.smoothSandstone, B.orange],
  disco: [B.black, B.purple, B.magenta],
};
