// =============================================================
//  缶けり（KICK THE CAN）― 昔あそびをアレンジ
//  ・最初の 30 秒でかくれる。鬼は殴って（タッチして）つかまえる
//  ・つかまった人は 缶のまわりの「牢屋」へ
//  ・つかまっていない人が 缶にタッチ（けとばす）と、牢屋の全員がにげだせる
//    缶をけられた鬼は 5 秒ぼうぜん。缶は 10 秒たつと元にもどる
//  ・鬼が缶のそばで見張りすぎると(10秒)、遠くへ飛ばされる
//  ・全員つかまえたら鬼の勝ち。時間切れでだれか残ればかくれる側の勝ち
//  （内部IDは互換のため hide のまま）
// =============================================================
import { Game } from "./base.js";
import { B, MAPS } from "../config.js";
import { steer, flee, stop, setSkin } from "../bots.js";
import {
  fmtTime, randomSpot, lineOfSight, teleport, title, sound, particle, effect, shuffle, dist, dist2, giveItem, makeItem, cmd,
  getBlock, setBlock, actionbar, safeSpot, oniArmor,
} from "../util.js";

const HIDE_T = 20 * 30;
const HINT_EVERY = 20 * 40;

const CAN = ["minecraft:cauldron", "minecraft:iron_block"];
const CAN_BACK = 20 * 10;
const STUN = 20 * 5;
const GUARD_MAX = 20 * 10;

export class Hide extends Game {
  rulesText() {
    return [
      "§2§l缶けり §r§7- つかまった仲間を助けだせ！",
      "",
      "§f・最初の§e30秒§fはかくれる時間（鬼は目かくしで動けない）",
      "§f・鬼に§cタッチ(殴られる)§fされると、缶のまわりの§7牢屋§fへ",
      "§f・つかまっていない人が§6缶にタッチ§fすると…",
      "  §e牢屋の全員がにげだせる！ §f鬼は5秒ぼうぜん",
      "§f・缶は10秒たつと元の場所にもどる",
      "§f・鬼が缶のそばで§c10秒以上見張る§fと遠くへ飛ばされる",
      "§f・40秒ごとに §eヒント§f: かくれている人の場所から光が上がる",
      "§f・全員つかまえたら鬼の勝ち。時間切れでだれか残ればかくれる側の勝ち！",
      "",
      `§7マップ: ${MAPS.hide.map((m) => m.name).join(" / ")}`,
    ].join("\n");
  }

  spot() {
    const { x: cx, z: cz } = this.map.center;
    const H = this.map.half - 3;
    return randomSpot(cx - H, cz - H, cx + H, cz + H, this.map.floorY, 60) ?? safeSpot({ x: cx + 0.5, y: this.map.floorY + 1, z: cz + 8.5 }, 12);
  }
  returnPoint() {
    return this.spot();
  }
  center() {
    return this.can ? { x: this.can.x + 0.5, y: this.can.y, z: this.can.z + 2.5 } : { x: this.map.center.x + 0.5, y: this.map.floorY + 1, z: this.map.center.z + 0.5 };
  }
  canLoc() {
    return { x: this.can.x + 0.5, y: this.can.y, z: this.can.z + 0.5 };
  }

  /** 缶を置ける場所（足元が固くて上2マスが空気）を中央の近くからさがす */
  findCan() {
    const { x: cx, z: cz } = this.map.center;
    const F = this.map.floorY;
    const air = (x, y, z) => getBlock(x, y, z)?.typeId === "minecraft:air";
    for (let r = 6; r < 20; r++) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = cx + Math.round(Math.cos(a) * r), z = cz + Math.round(Math.sin(a) * r);
        const fb = getBlock(x, F, z);
        if (!fb || fb.typeId === "minecraft:air") continue;
        let ok = true;
        for (let dx = -2; dx <= 2 && ok; dx++) for (let dz = -2; dz <= 2 && ok; dz++) if (!air(x + dx, F + 1, z + dz) || !air(x + dx, F + 2, z + dz)) ok = false;
        if (ok) return { x, y: F + 1, z };
      }
    }
    return { x: cx + 6, y: F + 1, z: cz };
  }

  placeCan(on) {
    const c = this.can;
    if (!c) return;
    setBlock(c.x, c.y, c.z, on ? CAN : B.air);
    c.up = on;
  }

  begin() {
    this.runT = 0;
    this.TIME = this.gameTime(240) + HIDE_T;
    this.kicks = 0;
    this.can = this.findCan();
    this.placeCan(true);
    this.canBackAt = 0;
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.spot());
    const all = shuffle(this.parts.filter((p) => !p.left));
    const nSeek = Math.max(1, Math.round(all.length / 4));
    all.forEach((p, i) => {
      p.data = { seeker: i < nSeek, jailed: false, catches: 0, kicks: 0, caught: 0, guardT: 0, stunUntil: 0 };
      p.mem = { think: 0 };
      const e = this.ent(p);
      if (!e) return;
      p.mem.tag = e.nameTag;
      if (p.data.seeker) {
        const a = (i / nSeek) * Math.PI * 2;
        const c = this.center();
        teleport(e, safeSpot({ x: c.x + Math.cos(a) * 2.5, y: c.y, z: c.z + Math.sin(a) * 2.5 }, 8));
        this.makeSeeker(p);
      } else {
        teleport(e, this.spot());
        if (p.isBot) p.mem.hideSpot = this.farSpot();
      }
      if (!p.isBot) {
        this.giveLeave(e);
        this.charEffects(p, this.TIME + 200);
        if (p.data.seeker) {
          effect(e, "blindness", HIDE_T, 0);
          effect(e, "slowness", HIDE_T, 9);
          title(e, "§c§lあなたは鬼！", "§730秒たったら探しに行こう。缶を守れ！", 60);
        } else title(e, "§a§lかくれろ！", "§7つかまった仲間は缶をけって助けよう", 60);
      }
    });
    this.soundAll("note.pling", 0.8);
  }

  /** 鬼から遠い場所 */
  farSpot() {
    const c = this.center();
    let best = null, bd = -1;
    for (let i = 0; i < 8; i++) {
      const s = this.spot();
      const d = dist(s, c) + Math.random() * 10;
      if (d > bd) [best, bd] = [s, d];
    }
    return best;
  }

  makeSeeker(p) {
    const e = this.ent(p);
    if (!e) return;
    if (p.isBot) {
      setSkin(e, 8);
      e.nameTag = `§c§l【鬼】§r §c${p.name.replace("[BOT]", "")}`;
    } else {
      e.nameTag = `§c§l【鬼】§r §c${p.name}`;
      oniArmor(e, true);
      giveItem(e, 0, makeItem("minecraft:stick", "§cタッチ棒 §7(殴ってつかまえる)"));
    }
  }

  jailSpot(i) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    const c = this.canLoc();
    return { x: c.x + Math.cos(a) * 1.8, y: c.y, z: c.z + Math.sin(a) * 1.8 };
  }

  catchHider(seeker, hider) {
    if (!seeker.data.seeker || hider.data.seeker || hider.data.jailed || this.runT < HIDE_T || seeker.data.stunUntil > this.runT) return;
    hider.data.jailed = true;
    hider.data.caught++;
    seeker.data.catches++;
    const he = this.ent(hider);
    if (he) {
      particle("minecraft:huge_explosion_emitter", he.location);
      hider.data.jailAt = this.jailSpot(this.jailed().length);
      teleport(he, hider.data.jailAt, this.canLoc());
      he.nameTag = `§7[牢屋] ${hider.name}`;
      if (hider.isBot) stop(he);
      else title(he, "§c§lつかまった！", "§7仲間が缶をけるのを待とう", 40);
    }
    this.tellAll(`§c${this.displayName(seeker)} §7が ${this.displayName(hider)} §7をつかまえた！ §8(のこり ${this.free().length}人)`);
    this.soundAll("random.door_close", 1, 0.8);
    const se = this.ent(seeker);
    if (se && !seeker.isBot) {
      title(se, "", "§a§lつかまえた！", 20);
      sound(se, "random.levelup", 1.6);
    }
  }

  kickCan(p) {
    this.kicks++;
    p.data.kicks++;
    this.placeCan(false);
    this.canBackAt = this.runT + CAN_BACK;
    const c = this.canLoc();
    particle("minecraft:huge_explosion_emitter", c);
    for (let i = 0; i < 6; i++) particle("minecraft:totem_particle", { x: c.x, y: c.y + i, z: c.z });
    const freed = this.jailed();
    for (const q of freed) {
      q.data.jailed = false;
      const qe = this.ent(q);
      if (!qe) continue;
      qe.nameTag = q.mem.tag ?? qe.nameTag;
      teleport(qe, this.spot());
      if (q.isBot) q.mem.hideSpot = this.farSpot();
      else {
        effect(qe, "speed", 60, 1);
        title(qe, "§e§lにげろ！", "§7缶がけられた！", 30);
      }
    }
    for (const s of this.seekers()) {
      s.data.stunUntil = this.runT + STUN;
      const se = this.ent(s);
      if (!se) continue;
      if (s.isBot) stop(se);
      else {
        effect(se, "slowness", STUN, 9);
        effect(se, "blindness", STUN, 0);
        title(se, "§c§l缶をけられた！", "§75秒ぼうぜん…", 40);
      }
    }
    this.tellAll(`§6§l缶けり！ §r${this.displayName(p)} §7が缶をけった！ ${freed.length ? `§e${freed.length}人がにげだした！` : ""}`);
    this.soundAll("random.anvil_land", 1.6, 0.6);
  }

  hiders() {
    return this.aliveParts.filter((p) => !p.data.seeker);
  }
  free() {
    return this.hiders().filter((p) => !p.data.jailed);
  }
  jailed() {
    return this.hiders().filter((p) => p.data.jailed);
  }
  seekers() {
    return this.aliveParts.filter((p) => p.data.seeker);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v) return;
    this.catchHider(a, v);
  }

  hint() {
    for (const p of this.free()) {
      const l = this.ent(p).location;
      for (let y = 0; y < 12; y += 1.5) particle("minecraft:villager_happy", { x: l.x, y: l.y + y, z: l.z });
      particle("minecraft:totem_particle", { x: l.x, y: l.y + 12, z: l.z });
      if (!p.isBot) {
        title(this.ent(p), "", "§e§lヒント！ §7あなたの場所が光った", 25);
        sound(this.ent(p), "note.bell", 0.8);
      }
    }
    this.lastHint = this.runT;
    this.tellAll("§e✦ ヒント！ §7かくれている人の場所から光が上がった");
  }

  botThink(p) {
    const e = this.ent(p);
    const m = p.mem;
    const loc = e.location;
    let speed = 0.2 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    const can = this.canLoc();
    if (p.data.seeker) {
      if (this.runT < HIDE_T || p.data.stunUntil > this.runT) return stop(e);
      if (this.TIME - this.runT < 20 * 60) speed *= 1.15;
      const dCan = dist2(loc, can);
      // 缶に近づくかくれる人がいたら戻って守る
      if (this.can.up && dCan > 3 && p.data.guardT < GUARD_MAX - 40) {
        const rusher = this.free().find((q) => dist2(this.ent(q).location, can) < 9);
        if (rusher && this.jailed().length) {
          const rl = this.ent(rusher).location;
          steer(e, m, dist2(rl, loc) < 4 ? rl : can, speed * 1.1, { arrive: 0.1 });
          if (dist2(rl, loc) < 1.7) this.catchHider(p, rusher);
          return;
        }
      }
      const recent = this.lastHint !== undefined && this.runT - this.lastHint < 100;
      let best = null, bd = 1e9;
      for (const q of this.free()) {
        const ql = this.ent(q).location;
        const d = dist(ql, loc);
        const sees = d < 6 + 10 * this.diff.aim && lineOfSight({ x: loc.x, y: loc.y + 1.5, z: loc.z }, { x: ql.x, y: ql.y + 1.2, z: ql.z });
        if ((sees || (recent && d < 40) || d < 2.5) && d < bd) [best, bd] = [q, d];
      }
      if (best) {
        const tl = this.ent(best).location;
        steer(e, m, tl, speed * 1.08, { arrive: 0.1 });
        if (bd < 1.7 && Math.abs(tl.y - loc.y) < 1.6) this.catchHider(p, best);
        return;
      }
      if (!m.wander || dist(m.wander, loc) < 1.5 || this.runT % 160 === 0 || (dCan < 6 && p.data.guardT > GUARD_MAX / 2)) m.wander = this.spot();
      steer(e, m, m.wander, speed);
      return;
    }
    if (p.data.jailed) return stop(e);
    // かくれる側
    let danger = null, dd = 1e9;
    for (const q of this.seekers()) {
      if (this.runT < HIDE_T || q.data.stunUntil > this.runT) continue;
      const ql = this.ent(q).location;
      const d = dist(ql, loc);
      if (d < 7 && d < dd && lineOfSight({ x: ql.x, y: ql.y + 1.5, z: ql.z }, { x: loc.x, y: loc.y + 1.2, z: loc.z })) [danger, dd] = [ql, d];
    }
    if (danger) {
      flee(e, m, danger, speed * 1.05);
      m.hideSpot = null;
      m.rescue = false;
      return;
    }
    // 仲間がつかまっていて、鬼が缶から遠ければ 缶をけりに行く
    if (this.runT >= HIDE_T && this.can.up && this.jailed().length && this.runT % 20 === 0) {
      const nearSeeker = Math.min(99, ...this.seekers().map((q) => dist2(this.ent(q).location, can)));
      if (!m.rescue) m.rescue = nearSeeker > 10 * this.diff.react + 4 && dist2(loc, can) < 75 && Math.random() < 0.12 + this.diff.aim * 0.15;
      else if (nearSeeker < 5 && dist2(loc, can) > 6) m.rescue = false;
    }
    if (m.rescue && this.can.up && this.jailed().length) {
      steer(e, m, can, speed * 1.08, { arrive: 0.1 });
      return;
    }
    m.rescue = false;
    if (!m.hideSpot) m.hideSpot = this.farSpot();
    if (dist(m.hideSpot, loc) > 0.8) steer(e, m, m.hideSpot, speed * (this.runT < HIDE_T ? 1 : 0.7), { arrive: 0.6 });
    else stop(e);
  }

  tick() {
    this.runT++;
    const t = this.runT;
    if (t === HIDE_T) {
      this.titleAll("§c§l鬼が動き出した！", "§7見つからないように…", 40);
      this.soundAll("mob.wither.spawn", 1.4, 0.3);
    } else if (t < HIDE_T && t % 20 === 0 && HIDE_T - t <= 100) {
      this.titleAll(`§e${(HIDE_T - t) / 20}`, "§7鬼が来るまで", 15);
      this.soundAll("note.pling", 1);
    }
    if (t > HIDE_T && (t - HIDE_T) % HINT_EVERY === 0) this.hint();
    if (t === this.TIME - 20 * 60) {
      this.titleAll("§c§l残り60秒", "§7鬼が速くなった！", 40);
      for (const p of this.seekers()) if (!p.isBot) effect(this.ent(p), "speed", 20 * 62, 0);
    }
    if (!this.can.up && t >= this.canBackAt) {
      this.placeCan(true);
      this.tellAll("§7缶が元の場所にもどった");
      particle("minecraft:villager_happy", this.canLoc());
    }
    const can = this.canLoc();
    if (this.can.up && t % 10 === 0) particle("minecraft:basic_crit_particle", { x: can.x, y: can.y + 1.3, z: can.z });
    for (const p of this.aliveParts) {
      const e = this.ent(p);
      const l = e.location;
      if (l.y < this.map.floorY - 3) teleport(e, p.data.jailed ? p.data.jailAt : this.spot());
      if (p.data.seeker) {
        if (t % 6 === 0 && t >= HIDE_T) particle("minecraft:basic_flame_particle", { x: l.x, y: l.y + 2.2, z: l.z });
        // 見張りすぎ
        if (t >= HIDE_T && dist2(l, can) < 5) {
          if (++p.data.guardT >= GUARD_MAX) {
            p.data.guardT = 0;
            teleport(e, this.farSpot());
            if (!p.isBot) title(e, "§c§l見張りすぎ！", "§7缶から遠くへ飛ばされた", 30);
            this.tellAll(`§7${this.displayName(p)} §7は缶を見張りすぎて飛ばされた！`);
          } else if (!p.isBot && p.data.guardT % 20 === 0 && p.data.guardT >= GUARD_MAX / 2) {
            actionbar(e, `§c見張りすぎ注意！ §f${Math.ceil((GUARD_MAX - p.data.guardT) / 20)}秒`);
          }
        } else p.data.guardT = Math.max(0, p.data.guardT - 1);
      } else if (p.data.jailed) {
        if (p.data.jailAt && dist2(l, p.data.jailAt) > 1.6) teleport(e, p.data.jailAt, can);
      } else if (t >= HIDE_T && this.can.up && dist2(l, can) < 1.4 && Math.abs(l.y - can.y) < 2) {
        this.kickCan(p);
      }
      if (p.isBot) this.botThink(p);
    }
    if ((t >= HIDE_T && !this.free().length) || t >= this.TIME) this.end();
  }

  end() {
    const left = this.free();
    const seekersWin = left.length === 0;
    const winners = seekersWin ? this.seekers() : left;
    const hero = this.parts.filter((p) => !p.left && p.data && !p.data.seeker).sort((a, b) => b.data.kicks - a.data.kicks)[0];
    const lines = seekersWin
      ? [`§c鬼の勝ち！ §7全員つかまえた`, ...this.seekers().sort((a, b) => b.data.catches - a.data.catches).slice(0, 3).map((p, i) => `§e${i + 1}. §f${this.displayName(p)} §7つかまえた数 ${p.data.catches}`)]
      : [`§a逃げきり: §f${left.map((p) => this.displayName(p)).join("§7, ")}`];
    lines.push(`§6缶がけられた回数: §f${this.kicks}回`);
    if (hero && hero.data.kicks > 0) lines.push(`§e缶けり名人: §f${this.displayName(hero)} §7(${hero.data.kicks}回)`);
    this.finish(seekersWin ? "§c§l鬼の勝利" : "§a§lかくれる側の勝利", seekersWin ? "§7全員つかまった…" : `§7${left.length}人が逃げきった！`, lines, winners);
  }

  hud(p) {
    const t = this.runT;
    const d = p.data;
    return [
      d.seeker ? "§c§lあなたは鬼" : d.jailed ? "§7§lつかまった… §r§7(缶けりを待て)" : "§a§lかくれる側",
      t < HIDE_T ? `§eかくれる時間 §f${Math.ceil((HIDE_T - t) / 20)}秒` : `§f残り時間 §e${fmtTime((this.TIME - t) / 20)}`,
      `§fにげてる §a${this.free().length}人 §7| 牢屋 §c${this.jailed().length}人`,
      this.can.up ? "§6缶: §fある" : `§6缶: §cけられた §7(${Math.ceil((this.canBackAt - t) / 20)}秒でもどる)`,
      t >= HIDE_T ? `§7次のヒントまで ${Math.ceil((HINT_EVERY - ((t - HIDE_T) % HINT_EVERY)) / 20)}秒` : "",
    ].filter(Boolean);
  }

  specHud() {
    return [`§fにげてる §a${this.free().length}人 §7| 牢屋 §c${this.jailed().length}人`, `§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`];
  }

  cleanup() {
    this.placeCan(false);
    for (const p of this.parts) {
      const e = this.ent(p);
      if (e && !p.isBot) cmd(e, "replaceitem entity @s slot.armor.head 0 air");
    }
  }
}
