// =============================================================
//  ゲームマネージャー
//  ・1マップ = 1インスタンス。空いているマップで同時に複数試合OK
//  ・Bot 対戦 / ルーム(ロビー・プライベートルーム) / 観戦
//  ・切断・退出・再参加・場外の後始末
// =============================================================
import { system } from "@minecraft/server";
import { DIFFICULTY, MAPS, GAME_INFO } from "./config.js";
import { sessions, session } from "./state.js";
import { sendToHub, clearGameTags } from "./hub.js";
import { setHud } from "./hud.js";
import { botNames, randomCharId, removeBot, allBotEntities } from "./bots.js";
import { allPickups } from "./pickups.js";
import { despawnVehicle } from "./cosmetics.js";
import { onPartyPlayerLeave } from "./social.js";
import { bindManager, onGameClosed, onRoomPlayerLeave, tickRooms, canActAlone, gatherParty } from "./rooms.js";
import {
  valid, title, sound, msg, actionbar, allPlayers, clearInventory, setGameMode, teleport, log, pick,
} from "./util.js";
import { BlockDrop } from "./games/blockdrop.js";
import { Tag } from "./games/tag.js";
import { Murder } from "./games/murder.js";
import { Spleef } from "./games/spleef.js";
import { ColorParty } from "./games/color.js";
import { Paint } from "./games/paint.js";
import { Koth } from "./games/koth.js";
import { Sumo } from "./games/sumo.js";
import { Snowball } from "./games/snowball.js";
import { Hide } from "./games/hide.js";
import { Daruma } from "./games/daruma.js";
import { Chairs } from "./games/chairs.js";
import { Bomb } from "./games/bomb.js";
import { mapBuilt, requestMap, acquireArea, releaseArea, mapLoaded } from "./maps.js";
import { urgent } from "./builder.js";
import { tickGimmicks, clearAllCameras } from "./gimmicks.js";

const CLASSES = { blockdrop: BlockDrop, tag: Tag, murder: Murder, spleef: Spleef, color: ColorParty, paint: Paint, koth: Koth, sumo: Sumo, snowball: Snowball, hide: Hide, daruma: Daruma, chairs: Chairs, bomb: Bomb };

/** @type {Map<string, import("./games/base.js").Game>} */
export const instances = new Map();
for (const [type, list] of Object.entries(MAPS)) {
  for (const m of list) instances.set(m.id, new CLASSES[type](type, m));
}

export const manager = {
  instances,

  instance(id) {
    return instances.get(id);
  },
  instancesOf(type) {
    return [...instances.values()].filter((g) => g.type === type);
  },
  /** 空いているマップを探す。mapId 指定時はそのマップのみ */
  freeInstance(type, mapId) {
    const list = this.instancesOf(type).filter((g) => g.state === "idle");
    if (mapId && mapId !== "random") {
      const g = list.find((x) => x.id === mapId);
      if (g && !mapBuilt(g.id)) {
        requestMap(g.id);
        return undefined;
      }
      return g;
    }
    const ready = list.filter((g) => mapBuilt(g.id));
    if (!ready.length) for (const g of list) requestMap(g.id);
    return ready.length ? pick(ready) : undefined;
  },

  // ---------- Bot 対戦 ----------
  startBotGame(player, type, botCount, diffIdx, mapId = "random", time = 0) {
    if (!canActAlone(player)) return false;
    const g = this.freeInstance(type, mapId);
    if (!g) {
      const want = mapId && mapId !== "random" ? instances.get(mapId) : undefined;
      if (want && want.state === "idle" && !mapBuilt(want.id)) msg(player, `§e${want.map.name} §7はまだ建築中です。優先して作っているので少し待ってね。`);
      else msg(player, `§c${GAME_INFO[type].name} §cの空いているマップがありません。少し待つか観戦してください。`);
      sound(player, "note.bass", 0.6);
      return false;
    }
    const players = [player];
    // パーティ: 別のゲームにいるメンバーも抜けさせて連れていく
    for (const m of gatherParty(player)) players.push(m);
    this.launch(g, players.slice(0, g.maxTotal), botCount, diffIdx, { time });
    return true;
  },

  // ---------- 観戦 ----------
  spectate(player, gameId) {
    const g = instances.get(gameId);
    if (!g) return;
    if (session(player).mode === "play") this.quit(player, false);
    despawnVehicle(player);
    const s = session(player);
    s.mode = "spec";
    s.game = gameId;
    clearGameTags(player);
    clearInventory(player);
    if (s.room) player.addTag("sm:room");
    player.addTag("sm:spec");
    player.addTag(`sm:spec_${gameId}`);
    setGameMode(player, "spectator");
    teleport(player, g.specPoint, g.specLook);
    title(player, "§b§l観戦モード", `${g.map.name} §7| 真上を見続けると Hub へ`, 60);
    sound(player, "mob.endermen.portal", 1.2, 0.7);
  },

  // ---------- 試合開始 ----------
  launch(g, players, botCount, diffIdx = 1, opts = {}) {
    g.reset();
    g.state = "preparing";
    g.room = opts.room ?? null;
    g.timeOverride = opts.time ?? 0;
    g.diff = DIFFICULTY[diffIdx] ?? DIFFICULTY[1];
    const total = Math.min(g.maxTotal, players.length + botCount);
    // fill: 人数が足りない分を Bot で自動追加（オフなら指定した数だけ）
    const bots = opts.fill === false ? Math.max(0, total - players.length) : Math.max(0, Math.max(g.minTotal, total) - players.length);
    for (const pl of players) {
      g.addPlayer(pl);
      title(pl, g.name, `§7${g.map.name} §8| §7準備中…`, 60);
      sound(pl, "random.click", 1);
    }
    g.pendingBots = botNames(bots).map((n) => ({ name: n, charId: randomCharId() }));
    if (!acquireArea(g.id, "game")) log(`no ticking area for ${g.id}`);
    let waited = 0;
    const go = () => {
      if (g.state !== "preparing") return;
      if (!mapLoaded(g.id) && waited++ < 30) {
        system.runTimeout(go, 10);
        return;
      }
      this.prepareAndBegin(g);
    };
    go();
  },

  prepareAndBegin(g) {
    try {
      urgent(() => g.prepare(() => {
        if (g.state !== "preparing") return;
        if (g.realParts.length === 0) {
          this.close(g);
          return;
        }
        g.state = "running";
        try {
          g.begin();
        } catch (e) {
          log("begin error", e, e?.stack);
        }
      }));
    } catch (e) {
      log("prepare error", e, e?.stack);
      this.close(g);
    }
  },

  close(g) {
    for (const p of g.parts) {
      if (p.isBot) {
        removeBot(p.entity, false);
        continue;
      }
      if (p.left || !valid(p.player)) continue;
      const s = session(p.player);
      if (s.game === g.id && s.mode === "play") sendToHub(p.player);
    }
    try {
      clearAllCameras(g);
      releaseArea(g.id, "game");
      g.clearPickups();
      g.cleanup();
    } catch (e) {
      log("cleanup error", e);
    }
    g.parts = [];
    g.byId = new Map();
    g.state = "idle";
    g.winners = [];
    onGameClosed(g);
  },

  // ---------- 退出 / 切断 ----------
  quit(player, toHub = true) {
    const s = session(player);
    if (s.mode === "play" && s.game) {
      const g = instances.get(s.game);
      const p = g?.byId.get(player.id);
      if (g && p) {
        g.removePart(p, "quit");
        this.checkAbort(g);
      }
    }
    if (toHub) sendToHub(player);
  },

  handleLeave(playerId) {
    sessions.delete(playerId);
    onPartyPlayerLeave(playerId);
    onRoomPlayerLeave(playerId);
    for (const g of instances.values()) {
      const p = g.byId.get(playerId);
      if (p && !p.left) {
        g.removePart(p, "left");
        this.checkAbort(g);
      }
    }
  },

  checkAbort(g) {
    if (g.state === "idle") return;
    const anyReal = g.parts.some((p) => !p.isBot && !p.left && valid(p.player));
    if (!anyReal) {
      log(`abort ${g.id}: no real players`);
      this.close(g);
    }
  },

  handleRespawn(player) {
    const s = session(player);
    if (s.mode === "play" && s.game) {
      const g = instances.get(s.game);
      const p = g?.byId.get(player.id);
      if (g && p && g.state === "running") {
        if (p.alive) g.onDeath(p);
        if (!p.alive) g.toSpectator(player);
        return;
      }
    }
    if (s.mode === "spec" && s.game) {
      const g = instances.get(s.game);
      setGameMode(player, "spectator");
      teleport(player, g.specPoint, g.specLook);
      return;
    }
    sendToHub(player, { silent: true });
  },

  // ---------- 毎 tick ----------
  tick() {
    const now = system.currentTick;
    for (const g of instances.values()) {
      if (g.state === "running" || g.state === "ending") {
        try {
          g.baseTick();
          if (g.state === "running") {
            g.tick();
            if (g.state === "running" && now % 2 === 0) tickGimmicks(g, now);
          }
          if (g.state === "ending" && g.cams?.size) clearAllCameras(g);
        } catch (e) {
          if (now % 100 === 0) log(`tick error ${g.id}`, e, e?.stack);
        }
        if (g.state === "ending" && --g.endTicks <= 0) this.close(g);
      }
    }

    for (const pl of allPlayers()) {
      const s = session(pl);
      if (s.mode === "hub") continue;
      const g = instances.get(s.game);
      if (!g) continue;
      const p = s.mode === "play" ? g.byId.get(pl.id) : undefined;
      const watching = s.mode === "spec" || (p && !p.alive);

      // 場外に出たら戻す（プレイヤー / 観戦者 共通）
      if (now % 10 === 0) {
        const loc = pl.location;
        if (watching && g.outOfBounds(loc)) {
          teleport(pl, g.specPoint, g.specLook);
          actionbar(pl, "§cマップの外には出られません");
        } else if (p && p.alive && g.checkAliveBounds && g.outOfBounds(loc)) {
          teleport(pl, g.returnPoint(p));
          actionbar(pl, "§cマップの外には出られません");
        }
      }

      // 観戦者 / 脱落者: 「真上を見続ける」で Hub へ（スペクテイターはスニークできないので見上げだけ）
      if (!watching) {
        s.sneak = 0;
        continue;
      }
      let pitch = 0;
      try {
        pitch = pl.getRotation().x;
      } catch {
        /* ignore */
      }
      const holding = pitch < -70;
      if (holding) {
        s.sneak++;
        if (s.sneak % 8 === 0 && s.sneak < 40) actionbar(pl, `§eHub へ戻ります… ${"■".repeat(s.sneak / 8)}${"□".repeat(5 - s.sneak / 8)}`);
        if (s.sneak >= 40) {
          s.sneak = 0;
          this.quit(pl, true);
        }
      } else s.sneak = 0;
    }

    if (now % 20 === 0) tickRooms();
    if (now % 5 === 0) this.hud();
    if (now % 100 === 0) this.sweep();
  },

  hud() {
    for (const pl of allPlayers()) {
      const s = session(pl);
      const g = instances.get(s.game);
      if (!g) continue;
      if (s.mode === "play") {
        if (g.state === "running" || g.state === "ending") g.hudFor(pl);
        else if (g.state === "preparing") setHud(pl, [g.name, "§7マップを準備中…"]);
      } else if (s.mode === "spec") g.specHudFor(pl);
    }
  },

  sweep() {
    const live = new Set();
    const livePick = new Set();
    for (const g of instances.values()) {
      for (const p of g.parts) if (p.isBot && p.alive) live.add(p.id);
      for (const e of g.pickups ?? []) if (valid(e)) livePick.add(e.id);
      for (const e of g.extraPickups?.() ?? []) if (valid(e)) livePick.add(e.id);
    }
    for (const b of allBotEntities()) if (!live.has(b.id)) removeBot(b, false);
    for (const e of allPickups()) {
      if (e.hasTag("sm:hubicon")) continue;
      if (!livePick.has(e.id)) {
        try {
          e.remove();
        } catch {
          /* ignore */
        }
      }
    }
    for (const pl of allPlayers()) {
      const s = session(pl);
      if (s.mode === "play") {
        const g = instances.get(s.game);
        if (!g || g.state === "idle" || !g.byId.get(pl.id)) sendToHub(pl, { silent: true });
      }
    }
  },

  resetAll() {
    for (const g of instances.values()) if (g.state !== "idle") this.close(g);
    for (const pl of allPlayers()) sendToHub(pl);
  },

  /** プレイヤーが今どこにいるか（フレンド一覧用） */
  whereIs(player) {
    const s = session(player);
    const g = instances.get(s.game);
    if (s.mode === "play" && g) return `§c${GAME_INFO[g.type].short} §7プレイ中`;
    if (s.mode === "spec" && g) return `§b${GAME_INFO[g.type].short} §7観戦中`;
    return "§aHub";
  },
};

bindManager(manager);
for (const g of instances.values()) g.manager = manager;
