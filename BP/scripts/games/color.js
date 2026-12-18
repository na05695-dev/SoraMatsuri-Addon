// =============================================================
//  MEMORY COLOR（おぼえてカラー）― オリジナルルール
//  ① 床に色の模様が少しだけ見える（おぼえる時間）
//  ② 床がぜんぶ白くなってから、お題の色が発表される
//  ③ 記憶をたよりに、その色だった場所へ移動！
//  ④ 時間切れで お題の色の床だけが残り、ほかは消える
//  （内部IDは互換のため color のまま）
// =============================================================
import { ArenaGame, COLOR_SET } from "./arena.js";
import { B, MAPS } from "../config.js";
import { steer, stop } from "../bots.js";
import { seeded, fmtTime, randInt, pick, giveItem, makeItem, actionbar, particle } from "../util.js";

const NCOL = 8; // 1 ラウンドで使う色の数

export class ColorParty extends ArenaGame {
  tileIds() {
    return B.white;
  }

  rulesText() {
    return [
      "§d§lMEMORY COLOR §r§7- 色の場所をおぼえろ！",
      "",
      "§f① 床に§e色の模様§fが少しだけ見える §7(おぼえる時間)",
      "§f② 床がぜんぶ§f白§fになってから §eお題の色§fが発表される",
      "§f③ §e記憶をたよりに§f、その色だった場所へ移動！",
      "§f④ 時間切れで §aお題の色の床だけ残り§f、ほかは消える",
      "§f・ラウンドが進むほど おぼえる時間が短くなる",
      "§f・殴ると相手を少し押せる",
      "§f・最後の1人 or 20ラウンド生き残った人の勝ち",
      "",
      `§7マップ: ${MAPS.color.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  /** 床の模様: 3x3 などのマスごとに色を割り当てる */
  pattern(round) {
    const rng = seeded(round * 7919 + this.ticks);
    const cols = [...COLOR_SET].sort(() => rng() - 0.5).slice(0, NCOL);
    const cell = this.map.cell ?? 3;
    const kinds = ["grid", "rings", "stripes", "grid", "spiral"];
    const kind = kinds[round % kinds.length];
    const pick2 = new Map();
    for (const t of this.layout.values()) {
      const gx = Math.floor((t.dx + 99) / cell), gz = Math.floor((t.dz + 99) / cell);
      let idx;
      if (kind === "rings") idx = Math.floor(t.d / cell);
      else if (kind === "stripes") idx = gx;
      else if (kind === "spiral") idx = Math.floor(((Math.atan2(t.dz, t.dx) + Math.PI) / (Math.PI * 2)) * NCOL + t.d / cell);
      else idx = gx * 7 + gz * 3;
      const k = `${gx},${gz},${idx}`;
      if (!pick2.has(k)) pick2.set(k, kind === "grid" ? Math.floor(rng() * NCOL) : ((idx % NCOL) + NCOL) % NCOL);
      t.col = cols[pick2.get(k)];
    }
    this.cols = cols;
  }

  paintAll() {
    for (const t of this.layout.values()) this.setTile(t, t.col.ids);
  }

  begin() {
    this.runT = 0;
    this.count = 60;
    this.round = 0;
    this.order = [];
    this.TIME = this.gameTime(300);
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.returnPoint());
    const all = this.parts.filter((p) => !p.left);
    this.startCount = all.length;
    this.placeRing(all, Math.max(3, this.map.layers[0].r - 4));
    for (const p of all) {
      p.mem = {};
      p.data.rounds = 0;
      const e = this.ent(p);
      if (!e || p.isBot) continue;
      this.giveLeave(e);
      this.charEffects(p, this.TIME + 200);
    }
    this.pattern(0);
    this.blankAll();
    this.phase = "wait";
    this.phaseT = 40;
    this.titleAll("§d§lMEMORY COLOR", `§7${this.map.name} — 色の場所をおぼえろ！`, 50);
  }

  plain(c) {
    return c.name.replace(/§./g, "");
  }
  /** 色見本（黒は灰色で縁どり） */
  swatch(c) {
    const code = c.name.match(/§./)?.[0] ?? "§f";
    return c.id === "black" ? "§7[§0■■§7]" : `${code}■■`;
  }

  blankAll() {
    for (const t of this.layout.values()) this.setTile(t, B.white);
  }

  startRound() {
    this.round++;
    this.pattern(this.round);
    this.paintAll();
    this.phase = "show";
    this.showLen = Math.max(24, 90 - this.round * 4);
    this.phaseT = this.showLen;
    this.titleAll("§e§lおぼえて！", `§7ラウンド ${this.round} §8| §f${(this.showLen / 20).toFixed(1)}秒`, Math.min(30, this.showLen));
    this.soundAll("note.chime", 1 + Math.min(0.8, this.round * 0.04));
  }

  hideAndAsk() {
    this.blankAll();
    // お題の色は床に実際にある色から
    const present = this.cols.filter((c) => [...this.layout.values()].some((t) => t.col === c));
    this.target = pick(present.length ? present : this.cols);
    this.phase = "pick";
    this.pickLen = Math.max(40, 110 - this.round * 4);
    this.phaseT = this.pickLen;
    for (const p of this.aliveParts) {
      const e = this.ent(p);
      if (p.isBot) {
        const r = this.diff.react;
        p.mem.goAt = this.pickLen - Math.round(randInt(10, 24) * r);
        p.mem.dest = null;
        continue;
      }
      giveItem(e, 4, makeItem(this.target.item, `§f§lお題: ${this.plain(this.target)}`));
    }
    // 色そのままの文字だと 黒・紺などが背景にとけて読めないので、文字は白にして色見本を横に出す
    this.titleAll(`§f§l「${this.plain(this.target)}」`, `${this.swatch(this.target)} §fどこだったかな？ §e${(this.pickLen / 20).toFixed(1)}秒 ${this.swatch(this.target)}`, Math.min(40, this.pickLen));
    this.soundAll("note.bell", 1 + Math.min(0.8, this.round * 0.04));
  }

  dropFloor() {
    this.phase = "drop";
    this.phaseT = 50;
    for (const t of this.layout.values()) this.setTile(t, t.col === this.target ? t.col.ids : B.air);
    this.soundAll("random.explode", 1.4, 0.4);
  }

  botDest(p, loc) {
    const good = [...this.layout.values()].filter((t) => t.col === this.target);
    if (!good.length) return null;
    // 記憶ちがいをすることもある（ラウンドが進むほど・おぼえる時間が短いほど）
    const wrong = Math.random() > 0.56 + this.diff.aim * 0.42 - this.round * 0.015;
    const list = wrong ? [...this.layout.values()] : good;
    let best = null, bd = 1e9;
    for (const t of list) {
      const d = (t.x + 0.5 - loc.x) ** 2 + (t.z + 0.5 - loc.z) ** 2 + Math.random() * 4;
      if (d < bd) [best, bd] = [t, d];
    }
    return best ? { x: best.x + 0.5, z: best.z + 0.5 } : null;
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive) return;
    this.push(v, attacker.location, 0.45, 0.2);
  }

  tick() {
    if (!this.countdown("§7模様をよく見て…")) return;
    this.runT++;
    this.phaseT--;
    if (this.phase === "wait" && this.phaseT <= 0) this.startRound();
    else if (this.phase === "show") {
      if (this.phaseT % 20 === 0 && this.phaseT > 0) for (const pl of this.viewers()) actionbar(pl, `§eおぼえて！ §f${Math.ceil(this.phaseT / 20)}秒`);
      if (this.phaseT <= 0) this.hideAndAsk();
    } else if (this.phase === "pick") {
      if (this.phaseT % 10 === 0 && this.phaseT > 0) {
        const n = Math.ceil(this.phaseT / 20 * 10) / 10;
        for (const pl of this.viewers()) actionbar(pl, `§f§l${this.plain(this.target)} ${this.swatch(this.target)} §r§fだった場所へ！ §e${n.toFixed(1)}秒`);
        this.soundAll("note.hat", 1.6);
      }
      if (this.phaseT <= 0) this.dropFloor();
    } else if (this.phase === "drop" && this.phaseT <= 0) {
      for (const p of this.aliveParts) p.data.rounds = this.round;
      if (this.round >= 20) return this.end();
      this.phase = "wait";
      this.phaseT = 20;
      this.blankAll();
    }

    for (const p of this.aliveParts) {
      const e = this.ent(p);
      const loc = e.location;
      if (loc.y < this.map.layers[0].y - 4) {
        this.order.push(p);
        this.tellAll(`§7☠ ${this.displayName(p)} §7が落下！ §8(ラウンド${this.round})`);
        this.eliminate(p, "§c§l落下…", `§7ラウンド ${this.round} §8| 真上を見続けると Hub へ`);
        continue;
      }
      if (!p.isBot) continue;
      const m = p.mem;
      if (this.phase === "pick" && this.phaseT <= (m.goAt ?? 0)) {
        if (!m.dest) m.dest = this.botDest(p, loc);
        steer(e, m, m.dest, 0.21 * this.diff.speed, { arrive: 0.35, direct: true });
      } else if (this.phase === "pick" || this.phase === "drop") {
        if (m.dest) steer(e, m, m.dest, 0.21 * this.diff.speed, { arrive: 0.35, direct: true });
        else stop(e);
      } else {
        m.dest = null;
        if (this.runT % 30 === 0) m.wander = this.randomTileSpot((t) => t.d < this.map.layers[0].r - 2);
        steer(e, m, m.wander, 0.12, { arrive: 0.6, direct: true });
      }
    }
    if (this.phase === "drop" && this.phaseT === 49) {
      for (const p of this.aliveParts) {
        const t = this.tileUnder(this.ent(p).location);
        if (t && t.col === this.target) particle("minecraft:villager_happy", { x: t.x + 0.5, y: t.y + 1.2, z: t.z + 0.5 });
      }
    }
    const alive = this.aliveParts;
    if (alive.length <= (this.startCount > 1 ? 1 : 0) || this.runT >= this.TIME) this.end();
  }

  end() {
    const alive = this.aliveParts;
    const ranking = [...alive, ...[...this.order].reverse()];
    const lines = ranking.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §7(ラウンド${p.alive ? this.round : p.data.rounds ?? 0})`);
    const w = alive.length === 1 ? alive[0] : null;
    this.finish(w ? `§6${this.displayName(w)}` : alive.length ? "§a生存者の勝利" : "§e全員落下", w ? "§fの勝利！" : `§7ラウンド ${this.round}`, lines, alive);
  }

  hud() {
    return [
      `§fラウンド §e${this.round}§7/20`,
      this.phase === "pick" ? `§fお題 §l${this.plain(this.target)}§r ${this.swatch(this.target)} §e${(this.phaseT / 20).toFixed(1)}秒` : this.phase === "show" ? `§e§lおぼえて！ §f${(this.phaseT / 20).toFixed(1)}秒` : "§7次の模様を待っています",
      `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`,
      `§f残り時間 §e${fmtTime((this.TIME - this.runT) / 20)}`,
    ];
  }

  specHud() {
    return [`§fラウンド §e${this.round}`, `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`];
  }
}
