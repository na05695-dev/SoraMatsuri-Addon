// =============================================================
//  SNOWBALL FIGHT（雪合戦）— 赤チーム vs 青チーム
//  雪玉を 3 回当てると相手をダウン → 自陣から復活、相手チームに 1 点。
//  先に 15 点 or 時間切れで点が多いチームの勝ち。
// =============================================================
import { Game } from "./base.js";
import { MAPS } from "../config.js";
import { steer, setSkin } from "../bots.js";
import {
  fmtTime, randInt, randomSpot, lineOfSight, giveItem, makeItem, countItem, teleport, title, sound, particle, cmd, shuffle, dist, effect, dim,
} from "../util.js";

const SNOW = "minecraft:snowball";
const HP = 3;
const TEAMS = [
  { id: 0, name: "§c赤チーム", col: "§c", wool: "red_wool", skin: 9 },
  { id: 1, name: "§9青チーム", col: "§9", wool: "blue_wool", skin: 10 },
];

export class Snowball extends Game {
  constructor(type, map) {
    super(type, map);
    this.allowMidJoin = false;
  }

  rulesText() {
    return [
      "§b§l雪合戦 §r§7- 赤チーム vs 青チーム",
      "",
      "§f・雪玉は自動で補充される。{USE}で投げよう",
      `§f・相手に§e${HP}回§f当てるとダウン → 自分のチームに1点`,
      "§f・ダウンした人は自陣から復活（2秒間むてき）",
      "§f・壁や雪の砦にかくれながら戦おう",
      "§f・先に§e15点§f（大人数だと 人数×2点）か、時間切れで点が多いチームの勝ち",
      "",
      `§7マップ: ${MAPS.snowball.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  base(team) {
    const c = this.map.center, h = this.map.half - 4;
    return { x: c.x + 0.5 + randInt(-6, 6), y: this.map.floorY + 1, z: c.z + 0.5 + (team === 0 ? -h : h) };
  }
  returnPoint(p) {
    return this.base(p?.data?.team ?? 0);
  }

  begin() {
    this.runT = 0;
    this.TIME = this.gameTime(180);
    this.score = [0, 0];
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.base(0));
    const all = shuffle(this.parts.filter((p) => !p.left));
    this.GOAL = Math.max(15, all.length * 2); // 人数が多いほど目標点も上げる
    // 人間がかたよらないように交互に
    const humans = all.filter((p) => !p.isBot), bots = all.filter((p) => p.isBot);
    [...humans, ...bots].forEach((p, i) => {
      p.data = { team: i % 2, hp: HP, downs: 0, hits: 0, safeUntil: 0 };
      p.mem = { throwAt: randInt(20, 50), think: 0 };
    });
    for (const p of all) this.setup(p, true);
    this.titleAll("§b§l雪合戦", "§7雪玉を当てて相手をダウンさせろ！", 50);
  }

  setup(p, first = false) {
    const e = this.ent(p);
    if (!e) return;
    const T = TEAMS[p.data.team];
    const c = this.map.center;
    teleport(e, this.base(p.data.team), { x: c.x + 0.5, y: this.map.floorY + 1, z: c.z + 0.5 });
    p.data.hp = HP;
    p.data.safeUntil = this.runT + 40;
    if (p.isBot) {
      e.nameTag = `${T.col}[${T.name.slice(2, 3)}] ${p.name.replace("[BOT]", "")}`;
      return;
    }
    e.nameTag = `${T.col}[${T.name.slice(2, 3)}] ${p.name}`;
    if (first) {
      this.giveLeave(e);
      giveItem(e, 0, makeItem(SNOW, "§b雪玉", [], null, 16));
      cmd(e, `replaceitem entity @s slot.armor.head 0 ${T.wool}`);
      this.charEffects(p, this.TIME + 200);
      title(e, T.name, "§7相手チームに雪玉を当てろ！", 50);
    }
    effect(e, "resistance", 40, 255);
  }

  hitBy(a, v) {
    if (!a || !v || !a.alive || !v.alive || a.data.team === v.data.team) return;
    if (this.runT < v.data.safeUntil) return;
    v.data.hp--;
    a.data.hits++;
    const ve = this.ent(v);
    if (ve) particle("minecraft:snowflake_particle", { x: ve.location.x, y: ve.location.y + 1.2, z: ve.location.z });
    this.sound2(a, "random.orb", 1.6);
    this.sound2(v, "game.player.hurt", 1);
    if (v.data.hp > 0) {
      this.title2(v, "", `§c当たった！ §7のこり ${"§c●".repeat(v.data.hp)}`, 15);
      return;
    }
    // ダウン
    this.score[a.data.team]++;
    v.data.downs++;
    this.tellAll(`${this.displayName(a)} §7が ${this.displayName(v)} §7をダウン！ §c${this.score[0]} §7- §9${this.score[1]}`);
    this.title2(v, "§c§lダウン！", "§7自陣から復活", 30);
    this.title2(a, "", `§a§lダウンさせた！ §7(${TEAMS[a.data.team].name}§7 +1)`, 20);
    this.setup(v);
  }

  onProjectileHit(source, projectile, hit) {
    this.hitBy(this.partOf(source), this.partOf(hit));
  }

  title2(p, a, b, t) {
    const e = this.ent(p);
    if (e && !p.isBot) title(e, a, b, t);
  }
  sound2(p, id, pitch) {
    const e = this.ent(p);
    if (e && !p.isBot) sound(e, id, pitch);
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    const c = this.map.center;
    const speed = 0.19 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    // ねらう敵: 味方の Bot がまだねらっていない敵を優先（同じ人に集中しない）
    // 全員ねらわれているときは、ねらっている味方が一番少ない敵。同じなら近い方
    const claims = new Map();
    for (const q of this.aliveParts) {
      if (q === p || !q.isBot || q.data.team !== p.data.team || !q.mem.targetId) continue;
      claims.set(q.mem.targetId, (claims.get(q.mem.targetId) ?? 0) + 1);
    }
    let best = null, bd = 1e9, bs = 1e9;
    for (const q of this.aliveParts) {
      if (q.data.team === p.data.team) continue;
      const d = dist(this.ent(q).location, loc);
      const score = (claims.get(q.id) ?? 0) * 100 + d - (q.id === m.targetId ? 3 : 0);
      if (score < bs) [best, bd, bs] = [q, d, score];
    }
    m.targetId = best?.id;
    m.think--;
    if (m.think <= 0 || !m.goal) {
      m.think = Math.round(randInt(30, 60) * this.diff.react);
      const H = this.map.half - 3;
      // 自陣寄りの前線あたりをうろうろ
      const front = p.data.team === 0 ? -1 : 1;
      const zMin = c.z + (front < 0 ? -H : -4), zMax = c.z + (front < 0 ? 4 : H);
      m.goal = randomSpot(c.x - H, zMin, c.x + H, zMax, this.map.floorY, 20) ?? this.base(p.data.team);
    }
    // 自分の相手が遠いときは、投げられる距離まで近づく
    let goal = m.goal;
    if (best && bd > 18) {
      const tl = this.ent(best).location;
      const k = (bd - 14) / bd;
      goal = { x: loc.x + (tl.x - loc.x) * k, y: tl.y, z: loc.z + (tl.z - loc.z) * k };
    }
    steer(e, m, goal, speed, { arrive: 0.8 });
    if (best && this.runT >= m.throwAt) {
      m.throwAt = this.runT + Math.round(randInt(14, 26) * this.diff.react);
      const tl = this.ent(best).location;
      const eye = { x: loc.x, y: loc.y + 1.5, z: loc.z }, teye = { x: tl.x, y: tl.y + 1.2, z: tl.z };
      if (bd < 22 && lineOfSight(eye, teye)) {
        this.trailTo(loc, tl);
        const chance = Math.min(0.9, this.diff.aim * (1.15 - bd / 40));
        if (Math.random() < chance) this.hitBy(p, best);
      }
    }
  }

  trailTo(from, to) {
    const d = dist(from, to);
    const n = Math.min(16, Math.ceil(d / 1.2));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      particle("minecraft:snowflake_particle", { x: from.x + (to.x - from.x) * t, y: from.y + 1.5 + (to.y - from.y) * t + Math.sin(t * Math.PI) * 0.7, z: from.z + (to.z - from.z) * t });
    }
  }

  tick() {
    this.runT++;
    for (const p of this.aliveParts) {
      const e = this.ent(p);
      if (e.location.y < this.map.floorY - 3) this.setup(p);
      if (p.isBot) this.botThink(p);
      else if (this.runT % 30 === 0 && countItem(e, SNOW) < 16) giveItem(e, null, makeItem(SNOW, "§b雪玉", [], null, 16 - countItem(e, SNOW)));
    }
    if (this.score[0] >= this.GOAL || this.score[1] >= this.GOAL || this.runT >= this.TIME) this.end();
  }

  end() {
    const [r, b] = this.score;
    const w = r === b ? -1 : r > b ? 0 : 1;
    const winners = this.parts.filter((p) => !p.left && p.data.team === w);
    const top = this.parts.filter((p) => !p.left).sort((a, c) => c.data.hits - a.data.hits).slice(0, 3);
    const lines = [`§c赤 ${r} §7- §9${b} 青`, ...top.map((p, i) => `§e${i + 1}. §f${this.displayName(p)} §7当てた数 ${p.data.hits}`)];
    this.finish(w < 0 ? "§e引き分け" : TEAMS[w].name, w < 0 ? `§7${r} - ${b}` : "§fの勝利！", lines, winners);
  }

  hud(p) {
    const T = TEAMS[p.data.team];
    return [
      `§c赤 §f${this.score[0]} §7- §9青 §f${this.score[1]} §7(先に${this.GOAL})`,
      `§fあなた ${T.name}`,
      `§fライフ ${"§c●".repeat(p.data.hp)}${"§8●".repeat(HP - p.data.hp)}`,
      `§f当てた数 §e${p.data.hits} §7| ダウン ${p.data.downs}`,
      `§f残り時間 §e${fmtTime((this.TIME - this.runT) / 20)}`,
    ];
  }

  specHud() {
    return [`§c赤 §f${this.score[0]} §7- §9青 §f${this.score[1]}`, `§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`];
  }

  cleanup() {
    for (const p of this.parts) {
      const e = this.ent(p);
      if (e && !p.isBot) cmd(e, "replaceitem entity @s slot.armor.head 0 air");
    }
    try {
      const c = this.map.center;
      for (const it of dim().getEntities({ type: "minecraft:snowball", location: { x: c.x, y: c.y, z: c.z }, maxDistance: this.map.half + 20 })) it.remove();
    } catch {
      /* ignore */
    }
    void setSkin;
  }
}
