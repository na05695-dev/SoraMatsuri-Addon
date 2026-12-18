// =============================================================
//  だるまさんがころんだ
//  ・ランプが緑で「だ・る・ま・さ・ん・が・こ・ろ・ん・だ」と言っているあいだだけ進める
//  ・言い終わってランプが赤（だるまが見ている）のときに動いたら スタートへ戻される
//  ・言う速さは毎回ちがう！ 早口のときもある
//  ・殴ると相手を押せる（赤のときに押されて動いてもアウト）
//  ・ゴールに着いた順に順位が決まる。3人ゴール or 時間切れで終了
// =============================================================
import { Game } from "./base.js";
import { B, MAPS, darumaGeom } from "../config.js";
import { steer, stop, knock } from "../bots.js";
import { fmtTime, randInt, teleport, title, sound, particle, setBlock, norm2, safeSpot, actionbar } from "../util.js";

const CHANT = ["だ", "る", "ま", "さ", "ん", "が", "こ", "ろ", "ん", "だ"];
const GRACE = 6; // 赤になってから判定を始めるまでの猶予（tick）
const MOVE_TOL = 0.22;

export class Daruma extends Game {
  constructor(type, map) {
    super(type, map);
    this.g = darumaGeom(map);
  }

  rulesText() {
    return [
      "§c§lだるまさんがころんだ §r§7- 見られているときは動くな！",
      "",
      "§f・ランプが§a緑§fのあいだ（だるまさんが…と言っている間）だけ進める",
      "§f・言い終わると§c赤§f: だるまが見ている！",
      "  §fこのとき§c動いたらスタートへ戻される",
      "§f・言う速さは毎回ちがう。早口に注意！",
      "§f・殴ると相手を押せる。赤のときに押されて動いてもアウト",
      "§f・ゴールに着いた順に順位が決まる",
      "§f・3人ゴールするか、時間切れで終了（残りは進んだ距離で順位）",
      "",
      `§7マップ: ${MAPS.daruma.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  startSpot(i, n) {
    const { cx, w, startZ, F } = this.g;
    const span = 2 * w - 2;
    const x = n > 1 ? cx - w + 1 + (span * i) / (n - 1) : cx;
    return { x: Math.floor(x) + 0.5, y: F + 1, z: startZ - 2 + 0.5 };
  }
  returnPoint(p) {
    const n = this.parts.length || 1;
    const i = p ? Math.max(0, this.parts.indexOf(p)) : 0;
    return safeSpot(this.startSpot(i % 16, Math.min(16, n)), 6);
  }
  get checkAliveBounds() {
    return true;
  }

  setLamp(ids) {
    const L = this.g.lamp;
    for (let x = L.x1; x <= L.x2; x++) for (let y = L.y1; y <= L.y2; y++) setBlock(x, y, L.z, ids);
  }

  prepare(done) {
    this.setLamp(B.yellow);
    done();
  }

  begin() {
    this.runT = 0;
    this.TIME = this.gameTime(180);
    this.finished = [];
    this.phase = "ready";
    this.phaseT = 60;
    this.round = 0;
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.startSpot(0, 1));
    const all = this.parts.filter((p) => !p.left);
    this.startCount = all.length;
    this.goalCount = Math.max(1, Math.min(3, all.length - 1));
    all.forEach((p, i) => {
      p.data = { done: false, place: 0, caught: 0, best: 0 };
      p.mem = {};
      const e = this.ent(p);
      if (!e) return;
      teleport(e, safeSpot(this.startSpot(i, all.length), 6), { x: this.g.cx + 0.5, y: this.g.F + 1, z: this.g.goalZ });
      if (p.isBot) return;
      this.giveLeave(e);
      this.charEffects(p, this.TIME + 200);
    });
    this.setLamp(B.yellow);
    this.titleAll("§c§lだるまさんがころんだ", `§7${this.map.name} — 見られているときは動くな！`, 50);
  }

  progress(p) {
    const e = this.ent(p);
    if (!e) return 0;
    const { startZ, goalZ } = this.g;
    return Math.max(0, Math.min(1, (e.location.z - startZ) / (goalZ - startZ)));
  }

  startChant() {
    this.round++;
    this.phase = "chant";
    // だんだん早口になる。ときどき とても早口 / とてもゆっくり
    const base = Math.max(24, 60 - this.round * 2);
    const r = Math.random();
    this.chantLen = r < 0.15 ? randInt(18, 26) : r < 0.3 ? randInt(base + 20, base + 50) : randInt(base - 10, base + 15);
    this.phaseT = this.chantLen;
    this.shown = -1;
    this.setLamp(B.lime);
    for (const p of this.parts) if (p.isBot && p.data && !p.data.done) {
      // Bot がどのくらい早めに止まるか（むずかしいほどギリギリ）
      p.mem.margin = Math.round(randInt(3, 10) * this.diff.react + 2);
      // ときどき止まるのが遅れて見つかる（むずかしいほど少ない）
      p.mem.overrun = Math.random() < Math.max(0.05, 0.3 - this.diff.aim * 0.3) ? randInt(GRACE + 2, GRACE + 8) : 0;
    }
  }

  startLook() {
    this.phase = "look";
    this.phaseT = randInt(40, 70);
    this.lookT = 0;
    this.snap = new Map();
    this.setLamp(B.red);
    this.titleAll("§c§l👀 ころんだ！", "§7動いたらスタートへ…", 20);
    this.soundAll("mob.zombie.unfect", 1.2, 0.6);
    for (const p of this.parts) if (p.isBot && p.alive && !p.mem.overrun && this.ent(p)) stop(this.ent(p));
  }

  caught(p) {
    p.data.caught++;
    const e = this.ent(p);
    if (!e) return;
    particle("minecraft:villager_angry", { ...e.location, y: e.location.y + 2 });
    const i = Math.max(0, this.parts.indexOf(p));
    teleport(e, safeSpot(this.startSpot(i % 16, Math.min(16, this.parts.length)), 6), { x: this.g.cx + 0.5, y: this.g.F + 1, z: this.g.goalZ });
    if (!p.isBot) {
      title(e, "§c§l動いた！", "§7スタートからやり直し", 30);
      sound(e, "note.bass", 0.5);
    }
    this.tellAll(`§c👀 ${this.displayName(p)} §7が動いてスタートへ戻された！`);
  }

  reachGoal(p) {
    p.data.done = true;
    this.finished.push(p);
    p.data.place = this.finished.length;
    const e = this.ent(p);
    if (e) {
      teleport(e, { x: this.g.cx + 0.5 + randInt(-this.g.w + 2, this.g.w - 2), y: this.g.F + 1, z: this.g.goalZ + 4.5 });
      particle("minecraft:totem_particle", e.location);
      if (p.isBot) stop(e);
      else {
        title(e, `§6§l${p.data.place}位でゴール！`, "§7あとはみんなを見守ろう", 50);
        sound(e, "random.levelup", 1.3);
      }
    }
    this.tellAll(`§6🏁 ${this.displayName(p)} §7が §e${p.data.place}位 §7でゴール！`);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || a.data.done || v.data.done || this.phase === "ready") return;
    const e = this.ent(v);
    if (!e) return;
    const n = norm2(e.location.x - attacker.location.x, e.location.z - attacker.location.z);
    if (v.isBot) knock(e, n.x, n.z, 0.6, 0.2);
    else {
      try {
        e.applyKnockback(n.x, n.z, 0.9, 0.2);
      } catch {
        /* ignore */
      }
    }
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const late = this.phase === "look" && this.lookT < (m.overrun ?? 0);
    if (this.phase !== "chant" && !late) return stop(e);
    if (this.phase === "chant" && !m.overrun && this.phaseT <= m.margin) return stop(e);
    const loc = e.location;
    const speed = 0.2 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    m.lane = m.lane ?? loc.x;
    steer(e, m, { x: m.lane, z: this.g.goalZ + 3 }, speed, { direct: true, arrive: 0.2 });
  }

  tick() {
    this.runT++;
    this.phaseT--;
    if (this.phase === "ready") {
      if (this.phaseT % 20 === 0 && this.phaseT > 0) {
        this.titleAll(`§e${this.phaseT / 20}`, "§7よーい…", 15);
        this.soundAll("note.pling", 1);
      }
      if (this.phaseT <= 0) this.startChant();
    } else if (this.phase === "chant") {
      const k = Math.min(CHANT.length, Math.floor(((this.chantLen - this.phaseT) / this.chantLen) * CHANT.length) + 1);
      if (k !== this.shown) {
        this.shown = k;
        const said = CHANT.slice(0, k).join("");
        for (const pl of this.viewers()) {
          title(pl, `§a§l${said}`, "§7いまのうちに進め！", 12);
          sound(pl, "note.harp", 0.8 + k * 0.08, 0.6);
        }
      }
      if (this.phaseT <= 0) this.startLook();
    } else if (this.phase === "look") {
      this.lookT++;
      if (this.lookT === GRACE) {
        for (const p of this.aliveParts) if (!p.data.done) this.snap.set(p.id, { ...this.ent(p).location });
      } else if (this.lookT > GRACE) {
        for (const p of this.aliveParts) {
          if (p.data.done) continue;
          const s = this.snap.get(p.id);
          const l = this.ent(p).location;
          if (!s) continue;
          if (Math.hypot(l.x - s.x, l.z - s.z) > MOVE_TOL || l.y - s.y > 0.45) {
            this.caught(p);
            this.snap.delete(p.id);
          }
        }
      }
      if (this.phaseT <= 0) this.startChant();
    }

    for (const p of this.aliveParts) {
      const e = this.ent(p);
      const l = e.location;
      if (!p.data.done) {
        p.data.best = Math.max(p.data.best, this.progress(p));
        if (l.z >= this.g.goalZ) this.reachGoal(p);
        else if (l.y < this.g.F - 3) teleport(e, this.returnPoint(p));
        else if (p.isBot) this.botThink(p);
        if (!p.isBot && this.phase === "chant" && this.runT % 10 === 0) actionbar(e, `§fゴールまで §e${Math.max(0, Math.round(this.g.goalZ - l.z))}m`);
      }
    }

    const active = this.aliveParts.filter((p) => !p.data.done);
    if (this.finished.length >= this.goalCount || !active.length || this.runT >= this.TIME) this.end();
  }

  end() {
    this.setLamp(B.yellow);
    const rest = this.parts.filter((p) => !p.left && p.data && !p.data.done).sort((a, b) => this.progress(b) - this.progress(a));
    const ranking = [...this.finished, ...rest];
    const lines = ranking.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §7${p.data.done ? "ゴール" : `${Math.round(this.progress(p) * 100)}%`} (戻された ${p.data.caught}回)`);
    const w = this.finished[0] ?? null;
    this.finish(w ? `§6${this.displayName(w)}` : "§e時間切れ", w ? "§fが1番にゴール！" : "§7だれもゴールできなかった", lines, w ? [w] : []);
  }

  hud(p) {
    const lamp = this.phase === "chant" ? "§a§l● 進め！" : this.phase === "look" ? "§c§l● 動くな！" : "§e● よーい";
    return [
      `§f残り時間 §e${fmtTime((this.TIME - this.runT) / 20)}`,
      lamp,
      p.data.done ? `§6§l${p.data.place}位でゴール！` : `§f進んだ距離 §e${Math.round(this.progress(p) * 100)}%`,
      `§fゴール §a${this.finished.length}§7/${this.goalCount}人 §8| §f戻された §c${p.data.caught}回`,
    ];
  }

  specHud() {
    return [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`, `§fゴール §a${this.finished.length}§7/${this.goalCount}人`];
  }

  cleanup() {
    this.setLamp(B.lime);
    super.cleanup();
  }
}
