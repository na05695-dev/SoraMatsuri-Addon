// =============================================================
//  ばくだんリレー
//  ・だれかが「ばくだん」を持ってスタート。持っている人は足が速くなる
//  ・ばくだんを持っている人が 他の人を殴ると ばくだんを渡せる
//  ・ばくだんの残り時間は見えない！ 火花が速くなったら危ない
//  ・ばくだんが爆発したとき持っていた人はアウト（まわりの人も吹き飛ぶ）
//  ・最後の1人になったら勝ち
// =============================================================
import { ArenaGame } from "./arena.js";
import { MAPS } from "../config.js";
import { steer, stop } from "../bots.js";
import { randInt, giveItem, makeItem, teleport, particle, title, sound, effect, valid, takeAll } from "../util.js";
import { spawnPickup, removePickup } from "../pickups.js";

const PASS_CD = 12; // 渡したあと、すぐ返されないための時間（tick）

export class Bomb extends ArenaGame {
  constructor(type, map) {
    super(type, map);
    this.markers = new Map();
  }

  rulesText() {
    return [
      "§4§lばくだんリレー §r§7- ばくだんを押しつけろ！",
      "",
      "§f・だれかが §cばくだん§f を持ってスタート",
      "§f・ばくだんを持っている人が 他の人を殴ると 渡せる",
      "§f・ばくだんを持っている人は 足が速くなる",
      "§f・爆発までの時間は §cわからない！§f 火花が速くなったら危ない",
      "§f・爆発したとき持っていた人はアウト",
      "§f・最後の1人になったら勝ち",
      "",
      `§7マップ: ${MAPS.bomb.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  extraPickups() {
    return [...this.markers.values()];
  }

  begin() {
    this.runT = 0;
    this.count = 60;
    this.order = [];
    this.round = 0;
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.returnPoint());
    const all = this.parts.filter((p) => !p.left);
    this.startCount = all.length;
    for (const p of all) {
      p.data = { bomb: false, passes: 0, held: 0, cdUntil: 0, from: null };
      p.mem = { hitAt: 0 };
    }
    this.placeRing(all, Math.max(3, this.map.layers[0].r - 3));
    for (const p of all) {
      const e = this.ent(p);
      if (!e) continue;
      this.tagName(p);
      if (p.isBot) continue;
      this.giveLeave(e);
      this.charEffects(p, 20 * 600);
    }
    this.titleAll("§4§lばくだんリレー", `§7${this.map.name} — ばくだんを押しつけろ！`, 50);
    this.phase = "start";
  }

  tagName(p) {
    const e = this.ent(p);
    if (!e) return;
    const ch = this.charOf(p);
    e.nameTag = p.data.bomb ? `§c§l💣 ばくだん！§r\n${ch.color}${p.name}` : `${ch.color}${p.name}`;
  }

  get holders() {
    return this.aliveParts.filter((p) => p.data.bomb);
  }

  /** 新しいラウンド: 人数に合わせて ばくだんを配る */
  newRound() {
    this.round++;
    const alive = this.aliveParts;
    const n = Math.max(1, Math.min(3, Math.floor(alive.length / 6) + 1));
    // だんだん短くなる。人数が多いほど長め
    this.fuseMax = Math.max(160, randInt(300, 480) - this.round * 15 + alive.length * 6);
    this.fuse = this.fuseMax;
    const pool = [...alive];
    for (let i = 0; i < n && pool.length; i++) {
      const p = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      this.giveBomb(p, null);
    }
    this.titleAll(`§c§lラウンド ${this.round}`, `§7ばくだん ${n}個！ 押しつけろ！`, 30);
    this.soundAll("random.fuse", 1, 1);
    this.phase = "run";
  }

  giveBomb(p, from) {
    p.data.bomb = true;
    p.data.from = from;
    p.data.cdUntil = this.runT + PASS_CD;
    const e = this.ent(p);
    if (!e) return;
    this.tagName(p);
    if (!p.isBot) {
      giveItem(e, 0, makeItem("minecraft:magma_cream", "§c§lばくだん §r§7(殴って渡せ！)"));
      try {
        e.selectedSlotIndex = 0;
      } catch {
        /* ignore */
      }
      effect(e, "speed", 20 * 60, 1);
      title(e, "§c§l💣 ばくだんを持った！", "§7だれかを殴って渡せ！", 25);
      sound(e, "random.fuse", 1.2);
    }
    if (!valid(this.markers.get(p.id))) {
      const m = spawnPickup("icon_bomb", { x: e.location.x, y: e.location.y + 3.1, z: e.location.z });
      if (m) this.markers.set(p.id, m);
    }
  }

  dropBomb(p) {
    p.data.bomb = false;
    removePickup(this.markers.get(p.id));
    this.markers.delete(p.id);
    const e = this.ent(p);
    if (!e) return;
    this.tagName(p);
    if (!p.isBot) {
      takeAll(e, "minecraft:magma_cream");
      try {
        e.removeEffect("speed");
      } catch {
        /* ignore */
      }
      this.charEffects(p, 20 * 600);
    }
  }

  pass(a, v) {
    if (!a.data.bomb || v.data.bomb || this.runT < a.data.cdUntil) return;
    // すぐ渡し返しはできない
    if (a.data.from === v && this.runT < a.data.cdUntil + PASS_CD) return;
    a.data.passes++;
    this.dropBomb(a);
    this.giveBomb(v, a);
    this.push(v, this.ent(a).location, 0.5, 0.25);
    this.title2(a, "§a§l渡した！", "", 15);
    this.sound2(a, "random.orb", 1.3);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || this.phase !== "run") return;
    this.pass(a, v);
  }

  explode() {
    const boom = this.holders;
    for (const p of boom) {
      const e = this.ent(p);
      const l = e ? { ...e.location } : null;
      this.dropBomb(p);
      if (l) {
        particle("minecraft:huge_explosion_emitter", l);
        for (const q of this.aliveParts) {
          if (q === p) continue;
          const qe = this.ent(q);
          if (qe && Math.hypot(qe.location.x - l.x, qe.location.z - l.z) < 4) this.push(q, l, 1.1, 0.45);
        }
      }
      this.order.push(p);
      this.tellAll(`§c💥 ${this.displayName(p)} §7のばくだんが爆発！`);
      this.eliminate(p, "§c§l💥 ドカーン！", `§7${this.aliveParts.length}位 §8| 真上を見続けると Hub へ`);
    }
    this.soundAll("random.explode", 1, 1);
    this.phase = "pause";
    this.pauseT = 60;
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    const c = this.map.center;
    const R = this.map.layers[0].r;
    const speed = 0.19 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1) * (p.data.bomb ? 1.25 : 1);
    const dc = Math.hypot(loc.x - c.x - 0.5, loc.z - c.z - 0.5);
    if (this.phase !== "run") return stop(e);
    if (p.data.bomb) {
      // ばくだんを持っていない一番近い人を追いかける
      let best = null, bd = 99;
      for (const q of this.aliveParts) {
        if (q === p || q.data.bomb) continue;
        const qe = this.ent(q);
        if (!qe) continue;
        const d = Math.hypot(qe.location.x - loc.x, qe.location.z - loc.z) + (q === p.data.from ? 4 : 0);
        if (d < bd) [best, bd] = [q, d];
      }
      if (!best) return stop(e);
      const tl = this.ent(best).location;
      steer(e, m, { x: tl.x, z: tl.z }, speed, { direct: true, arrive: 0.3 });
      if (bd < 2.4 && this.runT >= m.hitAt) {
        m.hitAt = this.runT + Math.round(randInt(4, 10) * this.diff.react);
        if (Math.random() < 0.4 + this.diff.aim * 0.5) this.pass(p, best);
      }
      return;
    }
    // 逃げる: 一番近い ばくだん持ちから離れる（ふちに寄りすぎない）
    let threat = null, td = 99;
    for (const q of this.holders) {
      const qe = this.ent(q);
      if (!qe) continue;
      const d = Math.hypot(qe.location.x - loc.x, qe.location.z - loc.z);
      if (d < td) [threat, td] = [qe.location, d];
    }
    if (!threat || td > 7 + (1 - this.diff.aim) * 4) {
      if (!m.wander || this.runT >= m.wanderAt || Math.hypot(m.wander.x - loc.x, m.wander.z - loc.z) < 1) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * (R - 3);
        m.wander = { x: c.x + 0.5 + Math.cos(a) * r, z: c.z + 0.5 + Math.sin(a) * r };
        m.wanderAt = this.runT + randInt(40, 90);
      }
      return steer(e, m, m.wander, speed * 0.6, { direct: true, arrive: 0.5 });
    }
    let ax = loc.x - threat.x, az = loc.z - threat.z;
    const n = Math.hypot(ax, az) || 1;
    ax /= n;
    az /= n;
    // ふちに近いときは中心方向へ曲がる
    if (dc > R - 4) {
      const cx = (c.x + 0.5 - loc.x) / dc, cz = (c.z + 0.5 - loc.z) / dc;
      ax = ax * 0.3 + cx * 0.7 + -cz * 0.5;
      az = az * 0.3 + cz * 0.7 + cx * 0.5;
    }
    steer(e, m, { x: loc.x + ax * 4, z: loc.z + az * 4 }, speed * (0.85 + this.diff.speed * 0.1), { direct: true, arrive: 0.2 });
  }

  tick() {
    if (!this.countdown("§7ばくだんが配られる…")) return;
    this.runT++;
    if (this.phase === "start") this.newRound();
    else if (this.phase === "run") {
      this.fuse--;
      const left = this.fuse / this.fuseMax;
      const every = left > 0.5 ? 20 : left > 0.25 ? 10 : left > 0.1 ? 5 : 2;
      if (this.runT % every === 0) {
        for (const p of this.holders) {
          const e = this.ent(p);
          if (e) particle("minecraft:lava_particle", { x: e.location.x, y: e.location.y + 2.4, z: e.location.z });
        }
        this.soundAll("note.hat", left > 0.25 ? 1 : 1.6, 0.5);
      }
      if (this.fuse <= 0) this.explode();
      else if (!this.holders.length) {
        // 持っていた人がぬけた
        this.phase = "pause";
        this.pauseT = 20;
      }
    } else if (this.phase === "pause" && --this.pauseT <= 0) {
      if (this.aliveParts.length > 1) this.newRound();
    }

    for (const p of this.aliveParts) {
      const e = this.ent(p);
      const l = e.location;
      if (l.y < this.map.layers[0].y - 3) {
        teleport(e, this.returnPoint());
        continue;
      }
      if (p.data.bomb) {
        p.data.held++;
        const mk = this.markers.get(p.id);
        if (valid(mk)) teleport(mk, { x: l.x, y: l.y + 3.1, z: l.z });
        else {
          const m = spawnPickup("icon_bomb", { x: l.x, y: l.y + 3.1, z: l.z });
          if (m) this.markers.set(p.id, m);
        }
      }
      if (p.isBot) this.botThink(p);
    }

    const alive = this.aliveParts;
    if (alive.length <= 1) {
      const ranking = [...alive, ...[...this.order].reverse()];
      const lines = ranking.slice(0, 5).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §7渡した ${p.data.passes}回`);
      const w = alive[0] ?? null;
      this.finish(w ? `§6${this.displayName(w)}` : "§e引き分け", w ? "§fが最後まで生き残った！" : "", lines, w ? [w] : []);
    }
  }

  hud(p) {
    const left = this.phase === "run" ? this.fuse / this.fuseMax : 1;
    const danger = left > 0.5 ? "§aまだ大丈夫…？" : left > 0.25 ? "§eあやしい…" : "§c§lもうすぐ爆発！";
    return [
      `§fラウンド §e${this.round}`,
      p.data.bomb ? "§c§l💣 ばくだんを持っている！ 殴って渡せ" : "§a持っていない §7— 逃げろ！",
      `§f火花 ${danger}`,
      `§f渡した §e${p.data.passes}回 §7| 生存 §a${this.aliveParts.length}§7/${this.startCount}`,
    ];
  }

  specHud() {
    return [`§fラウンド §e${this.round}`, `§f生存 §a${this.aliveParts.length}§7/${this.startCount}`];
  }

  cleanup() {
    for (const m of this.markers.values()) removePickup(m);
    this.markers.clear();
    super.cleanup();
  }
}
