// =============================================================
//  コイン強奪 鬼ごっこ (COIN HEIST TAG)  ― オリジナルルール
//
//  ・誰も脱落しない 3 分間。最後にコインを一番持っていた人の勝ち
//  ・逃走者はマップのコインを拾う＋3秒ごとに +1 の生存ボーナス
//  ・鬼は逃走者をタッチ(殴る)すると 役割交代 ＋ 相手のコイン30%を強奪
//  ・鬼は4秒ごとに -1 の「鬼税」 → 追いかけないと損
//  ・新しい鬼は数秒硬直、元の鬼に5秒間はタッチ返し禁止
//  ・最下位の逃走者には「逆転ブースト」(スピードUP)
//  ・残り30秒は FEVER : コイン2倍＆鬼が加速
//  ・終了時に鬼だった人はコイン -20%
//  ・途中参加OK（最下位と同じコイン数からスタート）
//  鬼の強調: 頭上に回る「鬼マーク」/ 金の全身装備 / 炎のリング / 赤い名前
// =============================================================
import { Game } from "./base.js";
import { MAPS } from "../config.js";
import { steer, flee, stop, setSkin } from "../bots.js";
import { maxStat } from "../state.js";
import { spawnPickup, kindOf, removePickup } from "../pickups.js";
import { clearDroppedItems } from "../maps.js";
import {
  valid, cmd, effect, teleport, title, sound, particle, fmtTime, pick, randomSpot,
  makeItem, giveItem, consumeHeld, dist, dist2, norm2, msg, shuffle, relDir,
  safeSpot, oniArmor,
} from "../util.js";

const POWER = {
  feather: { item: "minecraft:feather", name: "§bダッシュ", desc: "前方へ素早く飛び出す" },
  sugar: { item: "minecraft:sugar", name: "§fシュガーラッシュ", desc: "5秒間 スピードII" },
  ink: { item: "minecraft:ink_sac", name: "§8煙幕", desc: "周囲7マスの相手陣営を目くらまし" },
};
const ITEM_TO_KIND = Object.fromEntries(Object.entries(POWER).map(([k, v]) => [v.item, k]));

export class Tag extends Game {
  constructor(type, map) {
    super(type, map);
    this.allowMidJoin = true;
    this.markers = new Map();
  }

  rulesText() {
    return [
      "§6§lコイン強奪 鬼ごっこ §r§7- オリジナルルール",
      "",
      "§f・制限時間 §e3分§f(ルームで変更可)。§l誰も脱落しません§r§f！",
      "§f・最後に§6コイン§fを一番持っていた人が優勝",
      "",
      "§a§l逃走者",
      "§f・マップの§6大きなコイン(金色の大コイン=5枚)§fを拾う",
      "§f・逃げているだけで §e3秒ごとに+1",
      "§c§l鬼 §r§7(頭上の鬼マーク・金の全身装備・炎のリング)",
      "§f・逃走者を§c殴ってタッチ§f → 役割交代",
      "§f・タッチした相手のコイン§e30%§fを強奪 ＋ボーナス3枚",
      "§f・鬼でいる間は §c4秒ごとに-1§f(鬼税)",
      "§f・新しい鬼は少し動けない / 元の鬼へのタッチ返しは5秒禁止",
      "",
      "§d§l逆転要素",
      "§f・最下位の逃走者は §b逆転ブースト§f(スピードUP)",
      "§f・残り30秒は §c§lFEVER§r§f: コイン2倍＆鬼が加速",
      "§f・試合終了時に鬼だった人はコイン§c-20%",
      "§f・パワーアップ: §bダッシュ §fシュガー §8煙幕",
      "§f・途中参加OK！ 最下位と同じコインからスタート",
      "",
      `§7マップ: ${MAPS.tag.map((m) => m.name).join(" / ")}`,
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
  extraPickups() {
    return [...this.markers.values()];
  }

  begin() {
    clearDroppedItems(this.map);
    this.runT = 0;
    this.TIME = this.gameTime(180);
    this.FEVER = this.TIME - 20 * 30;
    this.START_FREEZE = 20 * 5;
    for (const pb of this.pendingBots ?? []) this.addBot(pb.name, pb.charId, this.spot());
    const all = this.parts.filter((p) => !p.left);
    const oniCount = Math.max(1, Math.floor(all.length / 4));
    shuffle(all).forEach((p, i) => {
      p.data = { coins: 0, oni: false, frozenUntil: 0, noTag: null, tags: 0, boost: false, blindUntil: 0 };
      p.mem = {};
      const e = this.ent(p);
      if (!e) return;
      teleport(e, this.spot());
      if (!p.isBot) this.setupPlayer(p);
      if (i < oniCount) this.makeOni(p, this.START_FREEZE, true);
      else this.makeRunner(p);
    });
    const c = this.map.center;
    // 鬼は中央付近に輪になって並べる（1か所に重ならないように）
    const onis = this.parts.filter((p) => p.data.oni && this.ent(p));
    onis.forEach((p, i) => {
      const a = (i / Math.max(1, onis.length)) * Math.PI * 2;
      const r = onis.length > 1 ? 3 : 0;
      teleport(this.ent(p), safeSpot({ x: c.x + 0.5 + Math.cos(a) * r, y: this.map.floorY + 1, z: c.z + 7.5 + Math.sin(a) * r }, 10));
    });
    for (let i = 0; i < 10; i++) this.spawnCoin();
    this.titleAll("§6§lコイン強奪 鬼ごっこ", "§7鬼は5秒後に動き出す！", 60);
    this.soundAll("mob.enderdragon.growl", 1.4, 0.4);
  }

  setupPlayer(p) {
    const e = this.ent(p);
    this.giveLeave(e);
    this.charEffects(p, this.TIME + 400);
    if (p.charId === "shadow") {
      effect(e, "invisibility", 20 * 15, 0);
      giveItem(e, 1, makeItem(POWER.ink.item, `${POWER.ink.name} §7(使う)`));
    }
  }

  joinMid(player) {
    if (this.state !== "running") return false;
    if (this.parts.filter((p) => !p.left).length >= this.maxTotal) {
      msg(player, "§c満員のため途中参加できません。観戦はできます。");
      return false;
    }
    const p = this.addPlayer(player);
    const others = this.parts.filter((q) => !q.left && q !== p);
    const minCoins = others.length ? Math.min(...others.map((q) => q.data.coins ?? 0)) : 0;
    p.data = { coins: minCoins, oni: false, frozenUntil: 0, noTag: null, tags: 0, boost: false, blindUntil: 0 };
    teleport(player, this.spot());
    this.setupPlayer(p);
    this.makeRunner(p);
    title(player, "§a§l途中参加！", `§6${minCoins}枚 §7からスタート。逆転を狙え！`, 60);
    this.tellAll(`§a+ ${this.displayName(p)} §aが途中参加しました`);
    return true;
  }

  // ---------- 役割 ----------
  setArmor(e, on) {
    oniArmor(e, on);
  }

  makeOni(p, freeze, silent = false) {
    p.data.oni = true;
    p.data.frozenUntil = this.runT + freeze;
    const e = this.ent(p);
    if (!e) return;
    if (p.isBot) {
      setSkin(e, 8);
      e.nameTag = `§c§l【鬼】§r §c${p.name.replace("[BOT]", "")}`;
    } else {
      e.nameTag = `§c§l【鬼】§r §c${p.name}`;
      this.setArmor(e, true);
      if (freeze > 0) effect(e, "slowness", freeze, 9);
      if (!silent) {
        title(e, "§c§lあなたが鬼！", "§7逃走者を殴ってコインを奪え！", 40);
        sound(e, "mob.wither.ambient", 1.2, 0.7);
      }
    }
    if (!valid(this.markers.get(p.id))) {
      const m = spawnPickup("oni", { x: e.location.x, y: e.location.y + 2.6, z: e.location.z });
      if (m) this.markers.set(p.id, m);
    }
  }

  makeRunner(p) {
    p.data.oni = false;
    p.data.frozenUntil = 0;
    removePickup(this.markers.get(p.id));
    this.markers.delete(p.id);
    const e = this.ent(p);
    if (!e) return;
    if (p.isBot) {
      // 元のキャラのスキンに戻す（イベントが他のスキンを外すので鬼スキンが残らない）
      setSkin(e, this.charOf(p).skin);
      e.nameTag = `§7[BOT] ${this.charOf(p).color}${p.name.replace("[BOT]", "")}`;
    } else {
      e.nameTag = `${this.charOf(p).color}${p.name}`;
      this.setArmor(e, false);
      try {
        e.removeEffect("slowness");
      } catch {
        /* ignore */
      }
    }
  }

  addCoins(p, n, fx = true) {
    if (n <= 0) return;
    let add = n;
    if (this.runT >= this.FEVER) add *= 2;
    if (p.charId === "goldie" && Math.random() < 0.25) add += 1;
    p.data.coins += add;
    const e = this.ent(p);
    if (e && !p.isBot && fx) {
      sound(e, "random.orb", 1.4 + Math.random() * 0.3, 0.6);
      particle("minecraft:villager_happy", e.location);
    }
  }

  doTag(oni, run) {
    if (!oni.data.oni || run.data.oni) return;
    if (this.runT < oni.data.frozenUntil) return;
    if (oni.data.noTag && oni.data.noTag.id === run.id && this.runT < oni.data.noTag.until) return;
    const steal = run.data.coins > 0 ? Math.max(1, Math.ceil(run.data.coins * 0.3)) : 0;
    run.data.coins -= steal;
    oni.data.coins += steal + 3;
    oni.data.tags++;
    const freeze = run.charId === "stone" ? 30 : 60;
    this.makeRunner(oni);
    this.makeOni(run, freeze, true);
    run.data.noTag = { id: oni.id, until: this.runT + 100 };
    const oe = this.ent(oni), re = this.ent(run);
    if (oe && !oni.isBot) {
      effect(oe, "speed", 40, 1);
      title(oe, "§a§lタッチ成功！", `§6+${steal + 3}枚 §7強奪！ 今度は逃げろ！`, 30);
      sound(oe, "random.levelup", 1.6, 0.8);
    }
    if (oe && oni.isBot) oni.mem.boostUntil = this.runT + 40;
    if (re && !run.isBot) {
      title(re, "§c§lタッチされた！", `§c-${steal}枚 §7… あなたが鬼！`, 40);
      sound(re, "mob.zombie.woodbreak", 1, 0.7);
    }
    if (re) particle("minecraft:huge_explosion_emitter", re.location);
    this.tellAll(`§c鬼 ${this.displayName(oni)} §7が ${this.displayName(run)} §7をタッチ！ §6${steal}枚強奪`);
  }

  // ---------- コイン / アイテム ----------
  spawnCoin() {
    this.pickups = this.pickups.filter((c) => valid(c));
    if (this.pickups.filter((c) => ["coin", "bigcoin"].includes(kindOf(c))).length >= 22) return;
    const s = this.spot();
    const big = Math.random() < 0.15;
    const c = spawnPickup(big ? "bigcoin" : "coin", { x: s.x, y: s.y + 0.4, z: s.z }, big ? "§6§l5" : "");
    if (c) this.pickups.push(c);
  }

  spawnPowerup() {
    if (this.pickups.filter((c) => valid(c) && POWER[kindOf(c)]).length >= 4) return;
    const s = this.spot();
    const kind = pick(Object.keys(POWER));
    const it = spawnPickup(kind, { x: s.x, y: s.y + 0.4, z: s.z }, POWER[kind].name);
    if (it) {
      this.pickups.push(it);
      particle("minecraft:totem_particle", s);
    }
  }

  grab(p, it) {
    const kind = kindOf(it);
    removePickup(it);
    if (kind === "coin" || kind === "bigcoin") {
      this.addCoins(p, kind === "bigcoin" ? 5 : 1);
      return;
    }
    if (!POWER[kind]) return;
    if (p.isBot) {
      p.mem.power = kind;
      return;
    }
    const e = this.ent(p);
    giveItem(e, null, makeItem(POWER[kind].item, `${POWER[kind].name} §7(使う)`));
    title(e, "", `${POWER[kind].name} §7: ${POWER[kind].desc}`, 25);
    sound(e, "random.pop", 1.4);
  }

  usePower(p, kind) {
    const e = this.ent(p);
    if (!e) return;
    if (kind === "feather") {
      if (p.isBot) {
        const v = p.mem.lastDir ?? { x: 1, z: 0 };
        try {
          e.applyImpulse({ x: v.x * 1.0, y: 0.35, z: v.z * 1.0 });
        } catch {
          /* ignore */
        }
      } else {
        const v = e.getViewDirection();
        try {
          e.applyKnockback(v.x, v.z, 2.6, 0.4);
        } catch {
          /* ignore */
        }
      }
      sound(e, "mob.enderdragon.flap", 1.4);
    } else if (kind === "sugar") {
      if (p.isBot) p.mem.boostUntil = this.runT + 100;
      else effect(e, "speed", 100, 1);
      sound(e, "random.drink", 1.3);
    } else if (kind === "ink") {
      particle("minecraft:large_explosion", e.location);
      for (const q of this.aliveParts) {
        if (q === p || q.data.oni === p.data.oni) continue;
        const qe = this.ent(q);
        if (dist(qe.location, e.location) > 7) continue;
        if (q.isBot) q.data.blindUntil = this.runT + 60;
        else {
          effect(qe, "blindness", 60, 0);
          effect(qe, "slowness", 60, 1);
          title(qe, "§8§l煙幕！", "§7前が見えない…", 20);
        }
      }
      sound(e, "random.fizz", 0.8);
    }
  }

  onItemUse(player, item) {
    const p = this.byId.get(player.id);
    const kind = ITEM_TO_KIND[item.typeId];
    if (!p || !p.alive || !kind) return;
    consumeHeld(player, item.typeId);
    this.usePower(p, kind);
  }

  onHit(attacker, victim) {
    const a = this.partOf(attacker), v = this.partOf(victim);
    if (!a || !v || a.left || v.left) return;
    if (a.data.oni && !v.data.oni) this.doTag(a, v);
  }

  onGone(p) {
    removePickup(this.markers.get(p.id));
    this.markers.delete(p.id);
    const e = this.ent(p);
    if (e && !p.isBot) this.setArmor(e, false);
    const active = this.parts.filter((q) => !q.left);
    if (p.data?.oni && active.length >= 2 && !active.some((q) => q.data.oni)) {
      const next = pick(active);
      if (next) {
        this.makeOni(next, 40);
        this.tellAll(`§7鬼がいなくなったので ${this.displayName(next)} §7が新しい鬼になりました`);
      }
    }
    if (active.length < 2) this.endGame();
  }

  nearestOni(loc, except) {
    let near, nd = 1e9;
    for (const q of this.aliveParts) {
      if (!q.data.oni || q === except) continue;
      const d = dist(this.ent(q).location, loc);
      if (d < nd) [near, nd] = [q, d];
    }
    return near ? { p: near, d: nd } : null;
  }

  // ---------- Bot AI ----------
  botThink(p) {
    const e = this.ent(p);
    const loc = e.location;
    const m = p.mem;
    let speed = 0.215 * this.diff.speed * (p.charId === "blaze" ? 1.08 : 1);
    if ((m.boostUntil ?? 0) > this.runT || p.data.boost) speed *= 1.18;
    if (this.runT < p.data.frozenUntil) {
      stop(e);
      return;
    }
    if (this.runT < p.data.blindUntil) {
      steer(e, m, { x: loc.x + Math.sin(this.runT / 5) * 3, z: loc.z + Math.cos(this.runT / 7) * 3 }, speed * 0.5);
      return;
    }
    if (p.data.oni) {
      speed *= this.runT >= this.FEVER ? 1.22 : 1.12;
      let best, bd = 1e9;
      for (const q of this.aliveParts) {
        if (q === p || q.data.oni) continue;
        if (p.data.noTag && p.data.noTag.id === q.id && this.runT < p.data.noTag.until) continue;
        const d = dist(this.ent(q).location, loc) + (q.isBot ? 2 : 0);
        if (d < bd) [best, bd] = [q, d];
      }
      if (!best) {
        stop(e);
        return;
      }
      const tl = this.ent(best).location;
      if (!m.aim || this.runT % Math.max(2, Math.round(6 * this.diff.react)) === 0) m.aim = { x: tl.x, z: tl.z };
      const d = dist(tl, loc);
      steer(e, m, d < 3 ? tl : { x: m.aim.x, y: tl.y, z: m.aim.z }, speed, { arrive: 0.1 });
      m.lastDir = norm2(tl.x - loc.x, tl.z - loc.z);
      if (d < 1.7 && Math.abs(tl.y - loc.y) < 1.6) this.doTag(p, best);
      if (m.power && d < 8) {
        this.usePower(p, m.power);
        m.power = null;
      }
      return;
    }
    const near = this.nearestOni(loc);
    if (near && near.d < 8 / this.diff.react ** 0.3) {
      const ol = this.ent(near.p).location;
      flee(e, m, ol, speed * 1.08);
      m.lastDir = norm2(loc.x - ol.x, loc.z - ol.z);
      if (m.power && near.d < 4) {
        this.usePower(p, m.power);
        m.power = null;
      }
      return;
    }
    if (!m.coin || !valid(m.coin) || this.runT % 40 === 0) {
      let bc, bd = 70;
      for (const c of this.pickups) {
        if (!valid(c)) continue;
        const d = dist2(c.location, loc);
        const dd = d + Math.abs(c.location.y - loc.y) * 2;
        if (dd < bd && Math.abs(c.location.y - loc.y) < 14) [bc, bd] = [c, dd];
      }
      m.coin = bc;
      if (!bc && (!m.wander || dist2(m.wander, loc) < 1.5)) m.wander = this.spot();
    }
    steer(e, m, m.coin && valid(m.coin) ? m.coin.location : m.wander, speed);
  }

  // ---------- メイン ----------
  tick() {
    this.runT++;
    const t = this.runT;
    if (t === this.START_FREEZE) {
      this.titleAll("§c§l鬼が動き出した！", "", 30);
      this.soundAll("mob.wither.spawn", 1.5, 0.3);
    }
    if (t === this.FEVER) {
      this.titleAll("§c§lFEVER TIME!", "§6コイン2倍！ §c鬼が加速！", 50);
      this.soundAll("mob.enderdragon.growl", 1.2, 0.6);
      for (const p of this.aliveParts) if (!p.isBot && p.data.oni) effect(this.ent(p), "speed", this.TIME - this.FEVER + 40, 0);
    }
    if (t % 25 === 0) this.spawnCoin();
    if (t % 160 === 0) this.spawnPowerup();

    const alive = this.aliveParts;
    if (t % 60 === 0) for (const p of alive) if (!p.data.oni) this.addCoins(p, 1, false);
    if (t % 80 === 0) for (const p of alive) if (p.data.oni && t > this.START_FREEZE) p.data.coins = Math.max(0, p.data.coins - 1);

    if (t % 20 === 0 && alive.length >= 3) {
      const runners = alive.filter((p) => !p.data.oni);
      const min = Math.min(...alive.map((p) => p.data.coins));
      for (const p of alive) {
        p.data.boost = !p.data.oni && p.data.coins === min && runners.length > 1;
        if (p.data.boost && !p.isBot) effect(this.ent(p), "speed", 25, 0);
      }
    }

    for (const p of alive) {
      const e = this.ent(p);
      const loc = e.location;
      // 拾い物 (近接)
      for (const it of this.pickups) {
        if (valid(it) && dist(it.location, { x: loc.x, y: loc.y + 0.6, z: loc.z }) < 1.7) {
          this.grab(p, it);
          break;
        }
      }
      // 鬼の強調表示: 頭上のマークを追従・炎のリング
      if (p.data.oni) {
        const mk = this.markers.get(p.id);
        if (valid(mk)) teleport(mk, { x: loc.x, y: loc.y + 3.1, z: loc.z });
        else this.markers.set(p.id, spawnPickup("oni", { x: loc.x, y: loc.y + 3.1, z: loc.z }));
        if (t % 3 === 0) {
          const a = (t / 3) % 8 * (Math.PI / 4);
          particle("minecraft:basic_flame_particle", { x: loc.x + Math.cos(a) * 0.8, y: loc.y + 0.2, z: loc.z + Math.sin(a) * 0.8 });
          particle("minecraft:basic_flame_particle", { x: loc.x - Math.cos(a) * 0.8, y: loc.y + 1.0, z: loc.z - Math.sin(a) * 0.8 });
        }
      }
      if (loc.y < this.map.floorY - 3) teleport(e, this.spot());
      if (p.isBot) this.botThink(p);
    }

    if (t >= this.TIME) this.endGame();
  }

  endGame() {
    if (this.state !== "running") return;
    const active = this.parts.filter((p) => !p.left);
    for (const p of active) {
      if (p.data.oni) {
        const lost = Math.floor(p.data.coins * 0.2);
        p.data.coins -= lost;
        if (lost > 0) this.tellAll(`§c${this.displayName(p)} §7は最後に鬼だったので §c-${lost}枚`);
      }
      const e = this.ent(p);
      if (e && !p.isBot) {
        this.setArmor(e, false);
        maxStat(e, this.type, "best", p.data.coins);
      }
    }
    for (const m of this.markers.values()) removePickup(m);
    this.markers.clear();
    const rank = [...active].sort((a, b) => b.data.coins - a.data.coins);
    const top = rank[0]?.data.coins ?? 0;
    const winners = rank.filter((p) => p.data.coins === top);
    const lines = rank.slice(0, 6).map((p, i) => `§e${i + 1}位 §f${this.displayName(p)} §6${p.data.coins}枚 §7(タッチ${p.data.tags}回)`);
    this.finish(winners.length ? `§6${winners.map((w) => this.displayName(w)).join("§f, ")}` : "§e終了", `§f優勝！ §6${top}枚`, lines, winners);
  }

  hud(p) {
    const active = this.parts.filter((q) => !q.left);
    const rank = [...active].sort((a, b) => b.data.coins - a.data.coins);
    const r = rank.indexOf(p) + 1;
    const lines = [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}${this.runT >= this.FEVER ? " §c§lFEVER" : ""}`];
    if (p.data.oni) {
      lines.push(this.runT < p.data.frozenUntil ? `§c§l鬼 §r§7硬直 ${Math.ceil((p.data.frozenUntil - this.runT) / 20)}秒` : "§c§lあなたが鬼！", "§7タッチでコイン強奪 / 鬼税-1");
    } else {
      lines.push(`§a§l逃走者${p.data.boost ? " §b逆転ブースト" : ""}`);
      const e = this.ent(p);
      const n = e ? this.nearestOni(e.location) : null;
      if (n) lines.push(`§c鬼: ${relDir(e, this.ent(n.p).location)} ${Math.round(n.d)}m${n.d < 8 ? " §4§l!!" : ""}`);
    }
    lines.push(`§6● ${p.data.coins}枚 §7(${r}位/${active.length})`, "§8---- ランキング ----");
    rank.slice(0, 5).forEach((q, i) => lines.push(`${q === p ? "§e▶" : "§7"}${i + 1}. ${q.data.oni ? "§c" : "§f"}${q.name.replace("[BOT]", "")} §6${q.data.coins}`));
    return lines;
  }

  specHud() {
    const active = this.parts.filter((q) => !q.left);
    const rank = [...active].sort((a, b) => b.data.coins - a.data.coins).slice(0, 6);
    return [`§f残り §e${fmtTime((this.TIME - this.runT) / 20)}`, ...rank.map((q, i) => `§e${i + 1}. ${q.data.oni ? "§c【鬼】" : "§f"}${q.name.replace("[BOT]", "")} §6${q.data.coins}`)];
  }

  cleanup() {
    clearDroppedItems(this.map);
    for (const m of this.markers.values()) removePickup(m);
    this.markers.clear();
  }
}
