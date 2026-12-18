// =============================================================
//  ゲーム共通クラス（1マップ = 1インスタンス）
// =============================================================
import { CHARS, DIFFICULTY, GAME_INFO, mapView } from "../config.js";
import { session, getCharId, addStat } from "../state.js";
import { addXp } from "../progress.js";
import { clearGameTags, giveLeaveItem } from "../hub.js";
import { setHud, LINE } from "../hud.js";
import { spawnBot, removeBot } from "../bots.js";
import { removePickup } from "../pickups.js";
import { despawnVehicle } from "../cosmetics.js";
import {
  valid, cmd, clearInventory, effect, setGameMode, teleport, title, sound, msg, allPlayers, particle, fmtTime,
} from "../util.js";

export class Game {
  constructor(type, map) {
    const info = GAME_INFO[type];
    this.type = type;
    this.map = map;
    this.id = map.id;
    this.name = info.name;
    this.minTotal = info.min;
    this.maxTotal = info.max;
    this.state = "idle"; // idle | preparing | running | ending
    this.parts = [];
    this.byId = new Map();
    this.diff = DIFFICULTY[1];
    this.endTicks = 0;
    this.ticks = 0;
    this.allowMidJoin = false;
    this.manager = null;
    this.room = null;
    this.timeOverride = 0;
    this.pickups = [];
    this.winners = [];
    const v = mapView(type, map);
    this.specPoint = v.spec;
    this.specLook = v.look;
    this.yMin = v.yMin;
    this.yMax = v.yMax;
  }

  get title() {
    return `${this.name} §7- ${this.map.name}`;
  }
  /** ルールで時間が指定されていればそれを使う */
  gameTime(defSec) {
    return 20 * (this.timeOverride || defSec);
  }

  // ---------- 参加者 ----------
  ent(p) {
    if (!p) return undefined;
    const e = p.isBot ? p.entity : p.player;
    return valid(e) ? e : undefined;
  }
  get realParts() {
    return this.parts.filter((p) => !p.isBot && !p.left);
  }
  get aliveParts() {
    return this.parts.filter((p) => p.alive && !p.left && this.ent(p));
  }
  partOf(entity) {
    if (!entity) return undefined;
    try {
      return this.byId.get(entity.id);
    } catch {
      return undefined;
    }
  }
  charOf(p) {
    return CHARS[p.charId] ?? CHARS.blaze;
  }
  displayName(p) {
    return `${this.charOf(p).color}${p.name}`;
  }

  addPlayer(player) {
    const p = {
      id: player.id, isBot: false, player, entity: undefined, name: player.name,
      charId: getCharId(player), alive: true, left: false, data: {}, mem: {},
    };
    this.parts.push(p);
    this.byId.set(player.id, p);
    despawnVehicle(player); // 乗ったままだとテレポートできないので先に降ろす
    const s = session(player);
    s.mode = "play";
    s.game = this.id;
    clearGameTags(player);
    clearInventory(player);
    cmd(player, "effect @s clear");
    setGameMode(player, "adventure");
    player.addTag("sm:play");
    player.addTag(`sm:g_${this.id}`);
    if (s.room) player.addTag("sm:room");
    this.baseEffects(player);
    return p;
  }

  addBot(name, charId, loc) {
    const e = spawnBot(loc, name, charId);
    if (!e) return undefined;
    const p = {
      id: e.id, isBot: true, player: undefined, entity: e, name: `[BOT]${name}`,
      charId, alive: true, left: false, data: {}, mem: {},
    };
    this.parts.push(p);
    this.byId.set(e.id, p);
    return p;
  }

  baseEffects(player) {
    effect(player, "resistance", 20 * 40, 255);
    effect(player, "saturation", 20 * 40, 255);
  }

  charEffects(p, ticks) {
    const e = this.ent(p);
    if (!e || p.isBot) return;
    if (p.charId === "blaze") effect(e, "speed", ticks, 0);
    if (p.charId === "frost") effect(e, "jump_boost", ticks, 1);
  }

  toSpectator(player) {
    clearInventory(player);
    setGameMode(player, "spectator");
    teleport(player, this.specPoint, this.specLook);
    try {
      player.addTag("sm:dead");
    } catch {
      /* ignore */
    }
  }

  eliminate(p, reasonTitle = "§c脱落！", reasonSub = "") {
    if (!p.alive) return;
    p.alive = false;
    p.outAt = this.ticks;
    const e = this.ent(p);
    if (p.isBot) {
      removeBot(e);
    } else if (e) {
      this.toSpectator(e);
      title(e, reasonTitle, reasonSub || "§7真上を見続けると Hub へ", 50);
      sound(e, "mob.wither.hurt", 0.8, 0.6);
    }
  }

  /** マップの外に出ていないか */
  outOfBounds(loc) {
    const c = this.map.center, h = this.map.half + 6;
    return Math.abs(loc.x - c.x) > h || Math.abs(loc.z - c.z) > h || loc.y < this.yMin || loc.y > this.yMax;
  }
  /** 生存中のプレイヤーが場外に出たときの戻し先 */
  returnPoint() {
    return this.specPoint;
  }
  /** 生存中の場外判定を行うか（メテオフォール は落下が仕様なので false） */
  get checkAliveBounds() {
    return true;
  }

  // ---------- 表示 ----------
  viewers() {
    const list = [];
    for (const p of this.parts) if (!p.isBot && !p.left && valid(p.player)) list.push(p.player);
    for (const pl of allPlayers()) {
      const s = session(pl);
      if (s.mode === "spec" && s.game === this.id) list.push(pl);
    }
    return list;
  }
  tellAll(text) {
    for (const pl of this.viewers()) msg(pl, text);
  }
  titleAll(main, sub = "", stay = 40) {
    for (const pl of this.viewers()) title(pl, main, sub, stay);
  }
  soundAll(id, pitch = 1, vol = 1) {
    for (const pl of this.viewers()) sound(pl, id, pitch, vol);
  }

  reset() {
    this.parts = [];
    this.byId = new Map();
    this.ticks = 0;
    this.endTicks = 0;
    this.winners = [];
    this.room = null;
    this.timeOverride = 0;
  }

  baseTick() {
    this.ticks++;
    if (this.ticks % 200 === 0) {
      for (const p of this.parts) {
        if (p.isBot || p.left || !p.alive) continue;
        const e = this.ent(p);
        if (e) this.baseEffects(e);
      }
    }
    // 勝者のお祝いアニメーション
    if (this.state === "ending" && this.ticks % 8 === 0) {
      for (const w of this.winners) {
        const e = this.ent(w);
        if (!e) continue;
        const l = e.location;
        particle("minecraft:totem_particle", { x: l.x, y: l.y + 2, z: l.z });
        if (this.ticks % 24 === 0) {
          particle("minecraft:huge_explosion_emitter", { x: l.x + (Math.random() - 0.5) * 6, y: l.y + 6, z: l.z + (Math.random() - 0.5) * 6 });
          for (const pl of this.viewers()) sound(pl, "firework.blast", 0.9 + Math.random() * 0.3, 0.5);
        }
        if (w.isBot) {
          try {
            if (e.isOnGround) e.applyImpulse({ x: 0, y: 0.42, z: 0 });
          } catch {
            /* ignore */
          }
        }
      }
    }
  }

  giveLeave(player) {
    giveLeaveItem(player);
  }

  finish(mainTitle, subTitle, lines = [], winners = []) {
    if (this.state !== "running") return;
    this.state = "ending";
    this.endTicks = 20 * 8;
    this.winners = winners;
    for (const p of this.parts) {
      if (p.isBot || p.left) continue;
      const pl = this.ent(p);
      if (!pl) continue;
      addStat(pl, this.type, "plays");
      if (winners.includes(p)) addStat(pl, this.type, "wins");
      addXp(pl, winners.includes(p) ? 105 : 25, winners.includes(p) ? "勝利！" : "試合に参加");
      title(pl, winners.includes(p) ? "§6§l★ 勝利！ ★" : mainTitle, subTitle, 90);
      sound(pl, winners.includes(p) ? "random.totem" : "random.levelup", 1, 0.8);
    }
    const bar = "§8§m                              ";
    this.tellAll(bar);
    this.tellAll(`  ${this.name} §f§l試合終了 §r§7(${this.map.name})`);
    for (const l of lines) this.tellAll(`  ${l}`);
    this.tellAll(bar);
    for (const pl of this.viewers()) if (session(pl).mode === "spec") title(pl, mainTitle, subTitle, 90);
  }

  removePart(p, reason) {
    if (p.left) return;
    const wasAlive = p.alive;
    p.left = true;
    p.alive = false;
    if (this.state === "running") {
      this.tellAll(`§7${this.displayName(p)} §7がゲームから${reason === "quit" ? "退出" : "切断"}しました`);
      try {
        this.onGone(p, wasAlive);
      } catch {
        /* ignore */
      }
    }
  }

  clearPickups() {
    for (const e of this.pickups) removePickup(e);
    this.pickups = [];
  }

  // ---------- サブクラスで上書き ----------
  prepare(done) {
    done();
  }
  begin() {}
  tick() {}
  onGone(p, wasAlive) {}
  onHit(attacker, victim) {}
  onItemUse(player, item) {}
  onProjectileHit(source, projectile, hit) {}
  onProjectileHitBlock(projectile) {}
  onDeath(p) {
    this.eliminate(p, "§c脱落！");
  }
  joinMid(player) {
    return false;
  }
  cleanup() {}
  hud(p) {
    return [];
  }
  specHud() {
    return [`${this.name}`, `§7${this.map.name} を観戦中`];
  }
  rulesText() {
    return "";
  }
  statusText() {
    if (this.state === "idle") return "§a空き";
    if (this.state === "preparing") return "§e準備中";
    if (this.state === "ending") return "§e結果発表中";
    const real = this.realParts.length;
    const bots = this.parts.filter((p) => p.isBot && !p.left).length;
    return `§cプレイ中 §7(${real}人+Bot${bots})`;
  }

  /** HUD を描く（自作サイドパネル） */
  hudFor(player) {
    const p = this.byId.get(player.id);
    if (!p) return;
    const body = p.alive && this.state === "running" ? this.hud(p) : this.specHud();
    const lines = [this.name, `§7${this.map.name}`, LINE, ...body];
    if (!p.alive || this.state !== "running") lines.push(LINE, "§7真上を見続ける", "§7→ Hub へ戻る");
    setHud(player, lines);
  }
  specHudFor(player) {
    const body = this.state === "running" ? this.specHud() : [`§7状態: ${this.statusText()}`];
    setHud(player, [this.name, `§7${this.map.name} §8(観戦)`, LINE, ...body, LINE, "§7真上を見続ける", "§7→ Hub へ戻る"]);
  }
  static fmt(t) {
    return fmtTime(t / 20);
  }
}
