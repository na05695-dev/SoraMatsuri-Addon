// =============================================================
//  いす取りゲーム
//  ・音楽が鳴っているあいだは 床のふちの「歩く輪」を歩きまわる（真ん中に入ると押し戻される）
//  ・音楽が止まると 床のどこかに「いす」（光るブロック）が人数より少なく出てくる
//  ・いすの上に先に乗った人のもの。乗れなかった人はアウト
//  ・殴ると相手を押せる（いすを取られる前に押しのけろ！）
//  ・最後の1人になったら勝ち
// =============================================================
import { ArenaGame } from "./arena.js";
import { B, MAPS } from "../config.js";
import { steer, stop } from "../bots.js";
import { fmtTime, randInt, giveItem, makeItem, teleport, particle, title, sound, pick } from "../util.js";

const SONGS = [
  [0.7, 0.8, 0.9, 1.05, 0.9, 0.8, 0.7, 0.6],
  [1.0, 1.2, 1.0, 0.8, 1.0, 1.2, 1.4, 1.2],
  [0.6, 0.75, 0.9, 0.75, 0.6, 0.9, 1.2, 0.9],
];

export class Chairs extends ArenaGame {
  rulesText() {
    return [
      "§e§lいす取りゲーム §r§7- 音楽が止まったら いすに乗れ！",
      "",
      "§f・音楽が鳴っている間は §eふちの輪§f をぐるぐる歩く（真ん中は立入禁止）",
      "§f・音楽が止まると §6光るいす§f が出てくる。人数より少ない！",
      "§f・いすの上に先に乗った人のもの。座れなかった人はアウト",
      "§f・殴ると相手を押せる。押しのけて いすを奪おう",
      "§f・最後の1人になったら勝ち",
      "",
      `§7マップ: ${MAPS.chairs.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  get R() {
    return this.map.layers[0].r;
  }
  /** 音楽中に入ってはいけない真ん中の半径 */
  get inner() {
    return Math.max(3, this.R - 5);
  }

  /** 床の模様: 外側の歩く輪を明るく */
  tileIds(dx, dz, d, a, li) {
    const base = super.tileIds(dx, dz, d, a, li);
    const R = this.map.layers[0].r, inner = Math.max(3, R - 5);
    if (d > inner + 0.5) return Math.floor((a + Math.PI) / (Math.PI / 8)) % 2 ? B.white : B.yellow;
    return base;
  }

  begin() {
    this.runT = 0;
    this.count = 60;
    this.order = [];
    this.chairs = [];
    this.round = 0;
    this.TIME = this.gameTime(300);
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.returnPoint());
    const all = this.parts.filter((p) => !p.left);
    this.startCount = all.length;
    for (const p of all) {
      p.data = { seat: null, rounds: 0, pushes: 0 };
      p.mem = { dir: Math.random() < 0.5 ? 1 : -1 };
    }
    this.placeRing(all, this.R - 2);
    for (const p of all) {
      const e = this.ent(p);
      if (!e || p.isBot) continue;
      this.giveLeave(e);
      giveItem(e, 0, makeItem("minecraft:stick", "§eおしのけ棒"));
      this.charEffects(p, this.TIME + 200);
    }
    this.titleAll("§e§lいす取りゲーム", `§7${this.map.name} — 音楽が止まったら いすへ！`, 50);
    this.startMusic();
  }

  startMusic() {
    this.round++;
    this.phase = "music";
    this.removeChairs();
    this.phaseT = randInt(100, 220);
    this.song = pick(SONGS);
    for (const p of this.aliveParts) p.data.seat = null;
    // 2 ラウンド目からは全員を輪の上に並べ直す（いすの上にいた人も同じ条件から）
    if (this.round > 1) this.placeRing(this.aliveParts, this.R - 2);
  }

  removeChairs() {
    for (const c of this.chairs) this.setTile(c.t, c.t.ids);
    this.chairs = [];
  }

  startScramble() {
    this.phase = "scramble";
    this.phaseT = 100;
    const alive = this.aliveParts.length;
    const n = Math.max(1, alive - (alive > 9 ? 2 : 1));
    // いすは真ん中のエリアにばらばらに出す（近すぎない）
    const cand = [...this.layout.values()].filter((t) => t.li === 0 && t.d <= this.inner - 1);
    const chosen = [];
    for (let tries = 0; chosen.length < n && tries < 400; tries++) {
      const t = pick(cand);
      if (chosen.some((c) => Math.hypot(c.x - t.x, c.z - t.z) < 2.5)) continue;
      chosen.push(t);
    }
    this.chairs = chosen.map((t) => ({ t, owner: null }));
    for (const c of this.chairs) {
      this.setTile(c.t, B.gold);
      particle("minecraft:totem_particle", { x: c.t.x + 0.5, y: c.t.y + 1.2, z: c.t.z + 0.5 });
    }
    this.titleAll("§6§l♪ ストップ！", `§fいすは §e${this.chairs.length}個 §7— 光る金ブロックに乗れ！`, 30);
    this.soundAll("note.bell", 0.6, 1);
    for (const p of this.aliveParts) if (p.isBot) p.mem.delay = Math.round(randInt(3, 12) * this.diff.react);
  }

  seat(p, c) {
    c.owner = p;
    p.data.seat = c;
    this.setTile(c.t, B.lime);
    const e = this.ent(p);
    if (e) {
      teleport(e, { x: c.t.x + 0.5, y: c.t.y + 1, z: c.t.z + 0.5 });
      if (p.isBot) stop(e);
    }
    this.title2(p, "§a§l座れた！", "§7セーフ", 20);
    this.sound2(p, "random.orb", 1.4);
  }

  judge() {
    const out = this.aliveParts.filter((p) => !p.data.seat);
    for (const p of this.aliveParts) if (p.data.seat) p.data.rounds++;
    for (const p of out) {
      this.order.push(p);
      this.tellAll(`§c✖ ${this.displayName(p)} §7は座れなかった…`);
      this.eliminate(p, "§c§l座れなかった！", `§7${this.aliveParts.length}位 §8| 真上を見続けると Hub へ`);
    }
    if (!out.length) this.tellAll("§7だれもアウトにならなかった！");
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || this.count >= 0) return;
    if (v.data.seat) return; // 座った人は動かせない
    a.data.pushes++;
    this.push(v, attacker.location, 0.8, 0.3);
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    const c = this.map.center;
    const speed = 0.2 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    if (this.phase === "music") {
      // 輪の上をぐるぐる
      const a = Math.atan2(loc.z - c.z - 0.5, loc.x - c.x - 0.5) + m.dir * 0.35;
      const r = this.R - 2;
      steer(e, m, { x: c.x + 0.5 + Math.cos(a) * r, z: c.z + 0.5 + Math.sin(a) * r }, speed * 0.7, { direct: true, arrive: 0.2 });
      return;
    }
    if (p.data.seat) return stop(e);
    if (m.delay > 0) {
      m.delay--;
      return stop(e);
    }
    let best = null, bd = 99;
    for (const ch of this.chairs) {
      if (ch.owner) continue;
      const d = Math.hypot(ch.t.x + 0.5 - loc.x, ch.t.z + 0.5 - loc.z);
      // 弱い Bot はたまに遠いいすを選ぶ
      const w = d * (1 + (1 - this.diff.aim) * Math.random() * 0.8);
      if (w < bd) [best, bd] = [ch, w];
    }
    if (!best) return stop(e);
    steer(e, m, { x: best.t.x + 0.5, z: best.t.z + 0.5 }, speed, { direct: true, arrive: 0.1 });
    // 近くのライバルを押す
    const t = this.nearestOther(p, 2.2);
    if (t && !t.p.data.seat && this.runT >= (m.hitAt ?? 0) && Math.random() < 0.15 + this.diff.aim * 0.25) {
      m.hitAt = this.runT + Math.round(randInt(12, 24) * this.diff.react);
      p.data.pushes++;
      this.push(t.p, loc, 0.7, 0.3);
    }
  }

  tick() {
    if (!this.countdown("§7輪の上に立って…")) return;
    this.runT++;
    this.phaseT--;
    const c = this.map.center;
    if (this.phase === "music") {
      if (this.runT % 5 === 0) {
        const note = this.song[(this.runT / 5) % this.song.length];
        this.soundAll("note.harp", note, 0.7);
        if (this.runT % 10 === 0) this.soundAll("note.bd", 1, 0.5);
      }
      if (this.phaseT <= 0) this.startScramble();
    } else if (this.phase === "scramble") {
      for (const ch of this.chairs) {
        if (ch.owner) continue;
        for (const p of this.aliveParts) {
          if (p.data.seat) continue;
          const l = this.ent(p).location;
          if (Math.floor(l.x) === ch.t.x && Math.floor(l.z) === ch.t.z && Math.abs(l.y - (ch.t.y + 1)) < 1.2) {
            this.seat(p, ch);
            break;
          }
        }
      }
      if (this.runT % 20 === 0) {
        for (const p of this.aliveParts) if (!p.data.seat && !p.isBot) title(this.ent(p), "", `§cあと ${Math.ceil(this.phaseT / 20)}秒！ §7金ブロックへ`, 15);
      }
      const free = this.chairs.filter((ch) => !ch.owner).length;
      if (this.phaseT <= 0 || free === 0) {
        this.judge();
        this.phase = "pause";
        this.phaseT = 40;
      }
    } else if (this.phase === "pause" && this.phaseT <= 0) {
      if (this.aliveParts.length > 1) this.startMusic();
    }

    for (const p of this.aliveParts) {
      const e = this.ent(p);
      const l = e.location;
      if (l.y < this.map.layers[0].y - 3) {
        teleport(e, this.returnPoint());
        continue;
      }
      if (p.data.seat) {
        // 座った人はいすの上で固定
        const s = p.data.seat.t;
        if (Math.hypot(l.x - s.x - 0.5, l.z - s.z - 0.5) > 0.6) teleport(e, { x: s.x + 0.5, y: s.y + 1, z: s.z + 0.5 });
      } else if (this.phase === "music") {
        const d = Math.hypot(l.x - c.x - 0.5, l.z - c.z - 0.5);
        // 真ん中に入った人は輪へ押し戻す（Bot は自分で輪へ戻るので押さない）
        if (d < this.inner - 0.5 && !p.isBot && this.runT % 8 === 0) {
          this.push(p, { x: c.x + 0.5, y: l.y, z: c.z + 0.5 }, 0.45, 0.1);
          this.title2(p, "", "§c真ん中には入れない！ §7輪の上を歩こう", 10);
        }
      }
      if (p.isBot) this.botThink(p);
    }

    const alive = this.aliveParts;
    if (alive.length <= 1 || this.runT >= this.TIME) {
      const ranking = [...alive.sort((a, b) => b.data.rounds - a.data.rounds), ...[...this.order].reverse()];
      const lines = ranking.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §7座れた ${p.data.rounds}回`);
      const w = alive.length === 1 ? alive[0] : null;
      this.removeChairs();
      this.finish(w ? `§6${this.displayName(w)}` : "§e時間切れ", w ? "§fが最後のいすを取った！" : "§7引き分け", lines, w ? [w] : []);
    }
  }

  hud(p) {
    return [
      `§fラウンド §e${this.round} §7| 残り §e${fmtTime((this.TIME - this.runT) / 20)}`,
      this.phase === "music" ? "§d§l♪ 音楽中… 輪を歩こう" : this.phase === "scramble" ? `§6§lいすへ急げ！ §7(のこり ${this.chairs.filter((c) => !c.owner).length}個)` : "§7つぎのラウンドへ…",
      p.data.seat ? "§a座れた！" : "§7まだ座っていない",
      `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`,
    ];
  }

  specHud() {
    return [`§fラウンド §e${this.round}`, `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`];
  }

  cleanup() {
    this.removeChairs();
    super.cleanup();
  }
}
