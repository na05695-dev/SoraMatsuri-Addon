// =============================================================
//  怪盗をさがせ！（PHANTOM THIEF）― オリジナルルール
//  役職: 怪盗 1 / 探偵 1 / 招待客
//  ・怪盗は「ねむりのステッキ」で殴った人を眠らせる（だれも死なない）
//  ・眠った人は、起きている仲間がそばに2秒いると目をさます
//  ・招待客は館のメダルを集める。みんなで10枚ごとに怪盗が5秒光る
//  ・探偵は手錠で怪盗をタッチすれば逮捕＝招待客チームの勝ち
//    人違いだと探偵は10秒動けなくなり、手錠も20秒使えない
//  ・怪盗は右クリックで煙玉（まわりの目をくらませて加速、15秒CT）
//  ・全員が同時に眠ったら怪盗の勝ち。時間切れ＝警察到着で招待客の勝ち
//  （内部IDは互換のため murder のまま）
// =============================================================
import { addXp } from "../progress.js";
import { Game } from "./base.js";
import { MAPS } from "../config.js";
import { steer, flee, stop } from "../bots.js";
import { addStat } from "../state.js";
import { spawnPickup, removePickup } from "../pickups.js";
import { ctl } from "../controls.js";
import {
  dim, valid, effect, teleport, title, sound, particle, fmtTime, randomSpot, makeItem, giveItem,
  dist, dist2, lineOfSight, heldItem, shuffle, relDir, actionbar, safeSpot,
} from "../util.js";

const GRACE = 20 * 10;
const WAND = "minecraft:blaze_rod";
const CUFFS = "minecraft:lead";
const SLEEP_CD = 60;
const SMOKE_CD = 20 * 15;
const WAKE_T = 40;
const MEDAL_GOAL = 10;

const ROLE_NAME = { thief: "§5§l怪盗", detective: "§b§l探偵", guest: "§a§l招待客" };

export class Murder extends Game {
  constructor(type, map) {
    super(type, map);
  }

  rulesText() {
    return [
      "§5§l怪盗をさがせ！ §r§7- だれも死なない推理ゲーム",
      "",
      "§5§l怪盗 §r§7(1人)",
      "§f・10秒後に§dねむりのステッキ§f。殴った人を眠らせる",
      "§f・{USE}で§8煙玉§f: まわりの目をくらませて加速(15秒CT)",
      "§f・全員を同時に眠らせたら勝ち",
      "§b§l探偵 §r§7(1人)",
      "§f・§e手錠§fで怪盗をタッチすれば逮捕！",
      "§f・§c人違いだと10秒動けない§f＋手錠が20秒使えない",
      "§a§l招待客",
      "§f・眠った仲間のそばに§e2秒§fいると起こせる",
      "§f・館の§6メダル§fを集めよう。みんなで§e10枚§fごとに怪盗が光る",
      "",
      "§f・残り1分で§e警察が近づく§f: 怪盗の方角が表示される",
      "§f・時間切れ(4分)で警察到着 → 招待客チームの勝ち",
      "",
      `§7マップ: ${MAPS.murder.map((m) => `${m.name}(${m.grid * m.grid}部屋)`).join(" / ")}`,
    ].join("\n");
  }

  spot() {
    const { x: cx, z: cz } = this.map.center;
    const H = this.map.half - 1;
    return randomSpot(cx - H, cz - H, cx + H, cz + H, this.map.floorY, 80) ?? safeSpot({ x: cx + 0.5, y: this.map.floorY + 1, z: cz + 2.5 }, 12);
  }
  returnPoint() {
    return this.spot();
  }

  begin() {
    this.runT = 0;
    this.TIME = this.gameTime(240);
    this.POLICE = this.TIME - 20 * 60;
    this.medals = 0;
    this.winner = null;
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.spot());
    const all = shuffle(this.parts.filter((p) => !p.left));
    all.forEach((p, i) => {
      p.data = {
        role: i === 0 ? "thief" : i === 1 ? "detective" : "guest",
        medals: 0, sleeps: 0, wakes: 0, asleep: false, wakeT: 0, immune: 0,
        wandAt: 0, smokeAt: 0, cuffAt: 0, stunUntil: 0, arrested: false,
      };
      p.mem = { knows: false };
      const e = this.ent(p);
      if (!e) return;
      teleport(e, this.spot());
      p.mem.tag = e.nameTag;
      if (p.isBot) return;
      this.giveLeave(e);
      e.nameTag = `§f${p.name}`;
      p.mem.tag = e.nameTag;
      const r = p.data.role;
      if (r === "thief") title(e, ROLE_NAME.thief, "§7みんなを眠らせろ。10秒後にステッキを入手", 80);
      if (r === "detective") {
        title(e, ROLE_NAME.detective, "§7怪盗を見つけて手錠でタッチ！", 80);
        this.giveCuffs(e);
      }
      if (r === "guest") title(e, ROLE_NAME.guest, "§7メダルを集めて、眠った仲間を起こそう", 80);
      sound(e, "note.chime", 0.8, 0.6);
    });
    for (let i = 0; i < 8; i++) this.spawnMedal();
  }

  giveCuffs(player) {
    giveItem(player, 1, makeItem(CUFFS, "§b探偵の手錠 §7(怪盗を殴る)", [], "inventory"));
  }

  thief() {
    return this.parts.find((p) => p.data?.role === "thief");
  }
  detective() {
    return this.parts.find((p) => p.data?.role === "detective" && !p.left);
  }
  armed(p) {
    return p.data.role === "thief" && this.runT >= GRACE;
  }
  /** 起きている招待客側の人 */
  awake() {
    return this.aliveParts.filter((p) => p.data.role !== "thief" && !p.data.asleep);
  }
  sleepers() {
    return this.aliveParts.filter((p) => p.data.asleep);
  }
  stunned(p) {
    return p.data.stunUntil > this.runT;
  }

  // ---------- 眠らせる / 起こす ----------
  sleep(victim, thief) {
    const d = victim.data;
    if (d.asleep || d.role === "thief" || d.immune > this.runT || thief.data.wandAt > this.runT) return;
    d.asleep = true;
    d.wakeT = 0;
    thief.data.sleeps++;
    thief.data.wandAt = this.runT + SLEEP_CD;
    const e = this.ent(victim);
    if (e) {
      d.sleepAt = { ...e.location };
      e.nameTag = `§8💤 ${victim.name}`;
      particle("minecraft:basic_smoke_particle", { ...e.location, y: e.location.y + 1.5 });
      if (victim.isBot) stop(e);
      else {
        effect(e, "slowness", 20 * 600, 255);
        effect(e, "darkness", 40, 0);
        title(e, "§8§l💤 眠らされた…", "§7仲間がそばに来ると目をさます", 60);
      }
      // 見ていた Bot は怪盗に気づく
      const loc = e.location;
      for (const q of this.aliveParts) {
        if (!q.isBot || q === thief || q.data.asleep) continue;
        const qe = this.ent(q);
        if (dist(qe.location, loc) < 14 && lineOfSight({ ...qe.location, y: qe.location.y + 1.6 }, { ...loc, y: loc.y + 1 })) q.mem.knows = true;
      }
    }
    this.tellAll(`§8💤 ${this.displayName(victim)} §7が眠らされた… §8(起きている人 ${this.awake().length})`);
    this.soundAll("mob.cat.purr", 0.8, 0.6);
  }

  wake(p, by) {
    const d = p.data;
    d.asleep = false;
    d.wakeT = 0;
    d.immune = this.runT + 100;
    if (by) by.data.wakes++;
    const e = this.ent(p);
    if (!e) return;
    e.nameTag = p.mem.tag ?? `§f${p.name}`;
    particle("minecraft:villager_happy", { ...e.location, y: e.location.y + 1 });
    if (!p.isBot) {
      try {
        e.removeEffect("slowness");
      } catch {
        /* ignore */
      }
      title(e, "§a§l目がさめた！", "§75秒間は眠らされない", 30);
      sound(e, "random.levelup", 1.4);
    }
    if (by && !by.isBot) {
      const be = this.ent(by);
      if (be) sound(be, "random.orb", 1.2);
    }
    this.tellAll(`§a☀ ${this.displayName(p)} §7が目をさました！${by ? ` §8(${by.name} が起こした)` : ""}`);
  }

  updateSleepers() {
    const helpers = this.awake();
    for (const p of this.sleepers()) {
      const e = this.ent(p);
      if (!e) continue;
      // 動けないように（プレイヤー）
      if (!p.isBot && p.data.sleepAt && this.runT % 5 === 0 && dist2(e.location, p.data.sleepAt) > 0.5) teleport(e, p.data.sleepAt);
      if (p.isBot) stop(e);
      if (this.runT % 30 === 0) particle("minecraft:basic_smoke_particle", { ...e.location, y: e.location.y + 2 });
      const by = helpers.find((q) => !this.stunned(q) && dist2(this.ent(q).location, e.location) < 1.9 && Math.abs(this.ent(q).location.y - e.location.y) < 1.5);
      if (by) p.data.wakeT++;
      else p.data.wakeT = Math.max(0, p.data.wakeT - 2);
      if (by && this.runT % 5 === 0) {
        const pct = Math.min(100, Math.round((p.data.wakeT / WAKE_T) * 100));
        for (const q of [p, by]) if (!q.isBot) actionbar(this.ent(q), `§e起こしています… §f${pct}%`);
      }
      if (p.data.wakeT >= WAKE_T) this.wake(p, by);
    }
  }

  // ---------- 逮捕 ----------
  arrest(det, target) {
    if (det.data.cuffAt > this.runT || this.stunned(det) || det.data.asleep) return;
    if (target.data.role === "thief") {
      target.data.arrested = true;
      det.data.hero = true;
      this.winner = "guest";
      const te = this.ent(target);
      if (te) particle("minecraft:totem_particle", te.location);
      this.tellAll(`§b§l逮捕！ §r${this.displayName(det)} §7が怪盗 ${this.displayName(target)} §7をつかまえた！`);
      return;
    }
    det.data.cuffAt = this.runT + 20 * 20;
    det.data.stunUntil = this.runT + 20 * 10;
    const e = this.ent(det);
    if (e) {
      particle("minecraft:villager_angry", { ...e.location, y: e.location.y + 2 });
      if (det.isBot) stop(e);
      else {
        effect(e, "slowness", 20 * 10, 5);
        effect(e, "blindness", 20 * 3, 0);
        title(e, "§c§l人違い！", "§710秒動けない / 手錠は20秒使えない", 50);
      }
    }
    this.tellAll(`§c${this.displayName(det)} §7は人違いで ${this.displayName(target)} §7に手錠をかけようとした…`);
    this.soundAll("note.bass", 0.7, 0.5);
  }

  // ---------- 煙玉 ----------
  smoke(p) {
    const e = this.ent(p);
    if (!e || p.data.smokeAt > this.runT) return false;
    p.data.smokeAt = this.runT + SMOKE_CD;
    const l = e.location;
    for (let i = 0; i < 6; i++) particle("minecraft:large_explosion", { x: l.x + Math.random() * 3 - 1.5, y: l.y + 1, z: l.z + Math.random() * 3 - 1.5 });
    for (const q of this.awake()) {
      const qe = this.ent(q);
      if (dist(qe.location, l) > 6) continue;
      if (q.isBot) {
        q.mem.blindUntil = this.runT + 50;
        stop(qe);
      } else effect(qe, "blindness", 60, 0);
    }
    if (p.isBot) p.mem.boostUntil = this.runT + 60;
    else effect(e, "speed", 60, 2);
    for (const pl of this.viewers()) if (dist(pl.location, l) < 16) sound(pl, "random.fizz", 1, 0.6);
    return true;
  }

  // ---------- メダル ----------
  spawnMedal() {
    this.pickups = this.pickups.filter((g) => valid(g));
    if (this.pickups.length >= 12) return;
    const s = this.spot();
    const g = spawnPickup("gold", { x: s.x, y: s.y + 0.4, z: s.z }, "§6メダル");
    if (g) this.pickups.push(g);
  }

  addMedal(p) {
    const e = this.ent(p);
    if (p.data.role === "thief") {
      // 怪盗が拾うと消えるだけ（3枚ごとに少し加速）
      p.data.medals++;
      if (p.data.medals % 3 === 0) {
        if (p.isBot) p.mem.boostUntil = this.runT + 80;
        else if (e) effect(e, "speed", 80, 0);
      }
      if (e && !p.isBot) sound(e, "random.orb", 0.8, 0.5);
      return;
    }
    p.data.medals++;
    this.medals++;
    if (e && !p.isBot) sound(e, "random.orb", 1.3, 0.6);
    if (this.medals % MEDAL_GOAL === 0) this.reveal("§e§lメダルが10枚集まった！", 100);
  }

  /** 怪盗を光らせる */
  reveal(msg, ticks) {
    const t = this.thief();
    const te = t && t.alive ? this.ent(t) : undefined;
    if (!te) return;
    effect(te, "glowing", ticks, 0);
    for (let y = 0; y < 8; y += 1) particle("minecraft:villager_happy", { x: te.location.x, y: te.location.y + 2 + y, z: te.location.z });
    this.titleAll(msg, `§7怪盗が${Math.round(ticks / 20)}秒間光る！`, 40);
    this.soundAll("note.bell", 1.2);
    for (const q of this.aliveParts) {
      if (!q.isBot || q === t || q.data.asleep) continue;
      const qe = this.ent(q);
      if (dist(qe.location, te.location) < 26 && Math.random() < 0.4 + this.diff.aim * 0.5) q.mem.knows = true;
    }
  }

  // ---------- イベント ----------
  onItemUse(player, item) {
    const p = this.byId.get(player.id);
    if (!p || !p.alive || item.typeId !== WAND || !this.armed(p)) return;
    if (!this.smoke(p)) {
      sound(player, "note.bass", 0.5, 0.5);
      actionbar(player, `§7煙玉まで ${Math.ceil((p.data.smokeAt - this.runT) / 20)}秒`);
    }
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || !a.alive || !v.alive || a.data.asleep) return;
    const held = a.isBot ? null : heldItem(attacker)?.typeId;
    if (a.data.role === "thief" && this.armed(a) && (a.isBot || held === WAND)) this.sleep(v, a);
    else if (a.data.role === "detective" && (a.isBot || held === CUFFS)) this.arrest(a, v);
  }

  onGone(p, wasAlive) {
    if (!p.data) return;
    if (p.data.role === "thief") {
      this.winner = "guest";
      this.tellAll("§7怪盗がにげだした…");
    } else if (p.data.role === "detective") {
      // 新しい探偵を選ぶ
      const next = this.awake().find((q) => q !== p);
      if (next) {
        next.data.role = "detective";
        const e = this.ent(next);
        if (e && !next.isBot) {
          this.giveCuffs(e);
          title(e, "§b§l探偵をひきついだ！", "§7手錠で怪盗をつかまえろ", 50);
        }
        this.tellAll("§b探偵がいなくなったので、だれかが手錠を受けついだ…");
      }
    }
    void wasAlive;
  }

  // ---------- Bot AI ----------
  botThink(p) {
    const e = this.ent(p);
    const loc = e.location;
    const m = p.mem;
    if (p.data.asleep || this.stunned(p) || (m.blindUntil ?? 0) > this.runT) return stop(e);
    let speed = 0.2 * this.diff.speed;
    if ((m.boostUntil ?? 0) > this.runT) speed *= 1.3;
    const th = this.thief();
    const te = th && th.alive ? this.ent(th) : undefined;

    if (p.data.role === "thief") {
      if (this.runT < GRACE + 40) {
        if (!m.wander || dist2(m.wander, loc) < 1.5) m.wander = this.spot();
        steer(e, m, m.wander, speed * 0.8);
        return;
      }
      // 気づいている探偵からは逃げる（近ければ煙玉）
      const det = this.detective();
      const de = det && det.alive && !det.data.asleep && !this.stunned(det) ? this.ent(det) : undefined;
      if (de && det.mem.knows && dist(de.location, loc) < 9) {
        if (dist(de.location, loc) < 5) this.smoke(p);
        flee(e, m, de.location, speed * 1.1);
        return;
      }
      if (!m.target || !m.target.alive || m.target.data.asleep || this.runT % 40 === 0) {
        let best, bs = 1e9;
        for (const q of this.awake()) {
          if (q.data.immune > this.runT) continue;
          const ql = this.ent(q).location;
          let crowd = 0;
          for (const o of this.awake()) if (o !== q && dist(this.ent(o).location, ql) < 7) crowd++;
          const s = dist(ql, loc) + crowd * 10 + (q.data.role === "detective" ? 8 : 0);
          if (s < bs) [best, bs] = [q, s];
        }
        m.target = best;
      }
      if (!m.target) return;
      const tl = this.ent(m.target)?.location;
      if (!tl) return;
      steer(e, m, tl, speed * 1.06, { arrive: 0.2 });
      if (dist(tl, loc) < 1.8) this.sleep(m.target, p);
      return;
    }

    // 怪盗を見かけたら気づく
    if (te && !m.knows && this.armed(th)) {
      const ml = te.location;
      const d = dist(ml, loc);
      if (d < 6 && lineOfSight({ ...loc, y: loc.y + 1.6 }, { ...ml, y: ml.y + 1.6 })) {
        m.seeT = (m.seeT ?? 0) + 1;
        if (m.seeT > 30 * this.diff.react) m.knows = true;
      }
    }
    if (te && m.knows) {
      const d = dist(te.location, loc);
      if (p.data.role === "detective" && p.data.cuffAt <= this.runT) {
        steer(e, m, te.location, speed * 1.05, { arrive: 0.2 });
        if (d < 1.8) this.arrest(p, th);
        return;
      }
      if (d < 9) {
        flee(e, m, te.location, speed * 1.1);
        return;
      }
    }
    // 眠っている仲間を起こしに行く（怪盗がそばにいなければ）
    let sl, sd = 26;
    for (const q of this.sleepers()) {
      const ql = this.ent(q).location;
      const d = dist(ql, loc);
      if (d < sd && (!te || dist(te.location, ql) > 7)) [sl, sd] = [ql, d];
    }
    if (sl) {
      steer(e, m, sl, speed, { arrive: 0.4 });
      if (sd < 1.2) stop(e);
      return;
    }
    if (!m.gold || !valid(m.gold) || this.runT % 40 === 0) {
      let bg, bd = 48;
      for (const g of this.pickups) {
        if (!valid(g)) continue;
        const d = dist2(g.location, loc);
        if (d < bd) [bg, bd] = [g, d];
      }
      m.gold = bg;
      if (!bg && (!m.wander || dist2(m.wander, loc) < 1.5)) m.wander = this.spot();
    }
    steer(e, m, m.gold && valid(m.gold) ? m.gold.location : m.wander, speed * 0.9);
  }

  // ---------- メイン ----------
  tick() {
    this.runT++;
    const t = this.runT;
    const th = this.thief();

    if (t === GRACE && th) {
      const me = this.ent(th);
      if (me && !th.isBot) {
        giveItem(me, 1, makeItem(WAND, ctl(me, "§dねむりのステッキ §7(殴る / {USE}で煙玉)"), [], "inventory"));
        title(me, "§d§lステッキを手に入れた", "§7殴ると眠らせる / {USE}で煙玉", 40);
        sound(me, "mob.evocation_illager.prepare_attack", 1, 0.8);
      }
      this.tellAll("§5怪盗が動き出した…");
      this.soundAll("ambient.weather.thunder", 1, 0.4);
    }
    if (t === this.POLICE) {
      this.titleAll("§e§l警察が近づいてきた！", "§7のこり1分。怪盗の方角が表示される", 50);
      this.soundAll("note.pling", 1.4, 0.4);
    }
    if (t > this.POLICE && (t - this.POLICE) % 300 === 0) this.reveal("§e§lサイレンの光！", 40);
    if (t % 50 === 0) this.spawnMedal();

    for (const p of this.aliveParts) {
      const e = this.ent(p);
      if (!valid(e)) continue;
      const loc = e.location;
      const here = { x: loc.x, y: loc.y + 0.6, z: loc.z };
      if (!p.data.asleep) {
        for (const g of this.pickups) {
          if (valid(g) && dist(g.location, here) < 1.6) {
            removePickup(g);
            this.addMedal(p);
            break;
          }
        }
      }
      if (!p.isBot) {
        if (t % 20 === 0 && p.data.role !== "thief" && !p.data.asleep && th && th.alive && this.armed(th)) {
          const me = this.ent(th);
          if (me) {
            const d = dist(me.location, loc);
            if (d < 10) sound(e, "note.bass", d < 5 ? 0.5 : 0.7, d < 5 ? 1 : 0.6);
          }
        }
      } else this.botThink(p);
    }
    this.updateSleepers();

    if (this.winner === "guest" || (th && !th.alive)) this.end("guest");
    else if (this.awake().length === 0 && t > GRACE) this.end("thief");
    else if (t >= this.TIME) this.end("guest", true);
  }

  end(side, timeUp = false) {
    if (this.state !== "running") return;
    const th = this.thief();
    const det = this.detective();
    const hero = this.parts.find((p) => p.data?.hero);
    const winners = side === "thief"
      ? this.parts.filter((p) => p.data?.role === "thief")
      : this.parts.filter((p) => p.data?.role !== "thief" && !p.left && p.data);
    const helper = this.parts.filter((p) => p.data && !p.left).sort((a, b) => b.data.wakes - a.data.wakes)[0];
    const lines = [
      side === "thief" ? "§5§l怪盗の勝利 §r§7(全員眠った)" : timeUp ? "§a§l警察到着！ 招待客チームの勝利" : "§a§l逮捕！ 招待客チームの勝利",
      `§5怪盗: §f${th ? this.displayName(th) : "-"} §7(眠らせた数 ${th?.data.sleeps ?? 0})`,
      `§b探偵: §f${det ? this.displayName(det) : "-"}`,
      `§6メダル: §f${this.medals}枚`,
    ];
    if (hero) lines.push(`§e名探偵: §f${this.displayName(hero)}`);
    if (helper && helper.data.wakes > 0) lines.push(`§a起こした数 1位: §f${this.displayName(helper)} §7(${helper.data.wakes}回)`);
    for (const p of this.parts) {
      if (!p.isBot && !p.left && p.data?.role === "thief" && valid(p.player)) {
        addStat(p.player, this.type, "kills", p.data.sleeps);
        addXp(p.player, 10 * (p.data.sleeps ?? 0), `眠らせた ×${p.data.sleeps ?? 0}`);
      }
    }
    for (const p of this.parts) {
      const e = this.ent(p);
      if (e && p.data?.asleep) e.nameTag = p.mem.tag ?? e.nameTag;
    }
    this.finish(side === "thief" ? "§5§l怪盗の勝利" : "§a§l招待客チームの勝利", `§7怪盗は ${th ? this.displayName(th) : "?"} §7だった`, lines, winners);
  }

  hud(p) {
    const d = p.data;
    const lines = [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)} §8| §f起きている ${this.awake().length}`];
    if (d.role === "thief") {
      lines.push(ROLE_NAME.thief);
      lines.push(this.runT < GRACE ? `§7ステッキまで ${Math.ceil((GRACE - this.runT) / 20)}秒`
        : d.smokeAt > this.runT ? `§7煙玉 §c${Math.ceil((d.smokeAt - this.runT) / 20)}秒` : "§a煙玉OK §7({USE})");
      lines.push(`§d眠らせた ${d.sleeps}人`);
    } else {
      lines.push(d.asleep ? "§8§l💤 眠っている…" : d.role === "detective" ? ROLE_NAME.detective : ROLE_NAME.guest);
      if (d.role === "detective") lines.push(this.stunned(p) ? "§c人違いで動けない…" : d.cuffAt > this.runT ? `§7手錠 §c${Math.ceil((d.cuffAt - this.runT) / 20)}秒` : "§a手錠OK");
      lines.push(`§6メダル §f${this.medals % MEDAL_GOAL}/${MEDAL_GOAL} §7(みんなで)`);
      const th = this.thief();
      if (th && th.alive && this.armed(th) && !d.asleep) {
        const me = this.ent(th), pe = this.ent(p);
        if (me && pe) {
          const dd = dist(me.location, pe.location);
          if (this.runT >= this.POLICE) lines.push(`§e警察無線: §5怪盗は${relDir(pe, me.location)} ${Math.round(dd)}m`);
          else if (dd < 5) lines.push("§5§l!! すぐ近くに気配…！");
          else if (dd < 10) lines.push("§5! 足音が聞こえる…");
        }
      }
    }
    const zz = this.sleepers().length;
    if (zz) lines.push(`§8💤 眠っている人 ${zz}人`);
    return lines;
  }

  specHud() {
    const th = this.thief();
    const det = this.detective();
    return [
      `§f残り §e${fmtTime((this.TIME - this.runT) / 20)} §8| §f起きている ${this.awake().length}`,
      `§5怪盗: ${th ? this.displayName(th) : "-"}`,
      `§b探偵: ${det ? this.displayName(det) : "-"}`,
    ];
  }

  cleanup() {
    for (const p of this.parts) {
      const e = this.ent(p);
      if (!e || p.isBot || !p.data?.asleep) continue;
      try {
        e.removeEffect("slowness");
      } catch {
        /* ignore */
      }
    }
    try {
      const c = this.map.center;
      for (const it of dim().getEntities({ type: "minecraft:item", location: { x: c.x, y: c.y, z: c.z }, maxDistance: this.map.half + 10 })) it.remove();
    } catch {
      /* ignore */
    }
  }
}
