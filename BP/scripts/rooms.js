// =============================================================
//  ルーム = 「リアル対戦ロビー」と「プライベートルーム」
//
//  lobby : Hub の「リアル対戦を作成」で作る公開ルーム。
//          2人そろうと自動でカウントダウン → 開始。終わってもルームは残り、
//          次の試合も同じルールで続けられる。誰かが作っていると、他の人の
//          メニューには「このルールで参加する」が出る。
//  cs    : コードで入れるプライベートルーム。
//          ホストがルール設定・招待・キック・ホスト譲渡・開始を行う。
//          招待された人 or 参加コードを知っている人だけが入れる（公開設定も可）。
// =============================================================
import { world } from "@minecraft/server";
import { GAME_INFO, MAPS, DIFFICULTY } from "./config.js";
import { session } from "./state.js";
import { isLeader, getParty, partyMembersOnline } from "./social.js";
import { msg, sound, valid, actionbar } from "./util.js";

/** @type {Map<string, any>} */
export const rooms = new Map();
let M = null; // manager（循環 import を避けるため後から注入）
let onInvite = null;
let rid = 1;
const LOBBY_COUNTDOWN = 15;
const LOBBY_ALONE = 30;

export function bindManager(m) {
  M = m;
}
export function setInviteHandler(fn) {
  onInvite = fn;
}

const P = (id) => world.getEntity(id);

function newCode() {
  const ch = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    let c = "";
    for (let i = 0; i < 5; i++) c += ch[Math.floor(Math.random() * ch.length)];
    if (![...rooms.values()].some((r) => r.code === c)) return c;
  }
}

export function roomOf(player) {
  const id = session(player).room;
  return id ? rooms.get(id) : undefined;
}
export function findByCode(code) {
  const c = String(code ?? "").trim().toUpperCase();
  return [...rooms.values()].find((r) => r.code === c);
}
export function roomMembers(room) {
  return room.members.map(P).filter((p) => valid(p));
}
export function roomTell(room, text) {
  for (const p of roomMembers(room)) msg(p, `§b[${room.kind === "cs" ? `ルーム ${room.code}` : "ルーム"}] §r${text}`);
}
export function mapName(type, mapId) {
  if (!mapId || mapId === "random") return "ランダム";
  return MAPS[type].find((m) => m.id === mapId)?.name ?? "ランダム";
}

export function rulesText(room) {
  const r = room.rules;
  const t = r.time ? `${Math.round(r.time / 60)}分` : "標準";
  return `§fマップ: §e${mapName(room.type, r.map)} §8| §fBot: §e${r.bots}体(${DIFFICULTY[r.diff]?.name ?? ""}§e) §8| §f時間: §e${t} §8| §f自動Bot: ${r.fill === false ? "§cオフ" : "§aオン"}`;
}

export function roomLabel(room) {
  const host = P(room.host)?.name ?? "?";
  const kind = room.kind === "cs" ? `§bルーム §f${room.code}` : "§aロビー";
  return `${kind} §7(${host}) ${GAME_INFO[room.type].short} §f${room.members.length}/${GAME_INFO[room.type].max}`;
}

function addMember(room, player) {
  if (!room.members.includes(player.id)) room.members.push(player.id);
  session(player).room = room.id;
  try {
    player.addTag("sm:room");
  } catch {
    /* ignore */
  }
}

/**
 * パーティのリーダーについていく。
 * 別のゲームで遊んでいる・観戦しているメンバーも抜けさせて連れていく（リーダーがいる試合は除く）。
 * 戻り値: いっしょに連れていけるメンバー（Hub にいる状態）
 */
export function gatherParty(leader) {
  if (!isLeader(leader)) return [];
  const out = [];
  const lead = session(leader);
  for (const m of partyMembersOnline(leader)) {
    const s = session(m);
    if ((s.mode === "play" || s.mode === "spec") && !(lead.mode === s.mode && lead.game && lead.game === s.game)) {
      M.quit(m, true);
      msg(m, `§eパーティのリーダー（${leader.name}）についていきます！`);
    }
    if (session(m).mode === "hub") out.push(m);
  }
  return out;
}

/** パーティメンバーではない / リーダーなら OK */
export function canActAlone(player) {
  if (getParty(player) && !isLeader(player)) {
    msg(player, "§cパーティのメンバーは単独で参加できません。リーダーが参加するとみんなで移動します。");
    sound(player, "note.bass", 0.6);
    return false;
  }
  return true;
}

export function createRoom(host, kind, type, rules, isPublic = true) {
  if (!canActAlone(host)) return undefined;
  leaveRoom(host, true);
  const room = {
    id: `r${rid++}`, code: newCode(), kind, type, host: host.id, members: [],
    rules: { map: "random", bots: 0, diff: 1, time: 0, fill: true, ...rules }, isPublic,
    invited: new Set(), countdown: -1, instanceId: null,
  };
  rooms.set(room.id, room);
  addMember(room, host);
  for (const m of gatherParty(host)) {
    leaveRoom(m, true);
    addMember(room, m);
  }
  if (kind === "cs") {
    msg(host, `§b§lプライベートルームを作成しました！ §r§f参加コード: §e§l${room.code}`);
    msg(host, "§7メニュー → プライベートルーム から 招待 / ルール変更 / 開始 ができます");
  } else {
    msg(host, `§a${GAME_INFO[type].name} §aのリアル対戦ロビーを作成しました。2人以上で自動開始します。`);
  }
  sound(host, "random.levelup", 1.3, 0.7);
  return room;
}

/** ルームに参加（force: 招待/コード確認済み） */
export function joinRoom(player, room, force = false) {
  if (!rooms.has(room.id)) return false;
  if (!canActAlone(player)) return false;
  if (room.kind === "cs" && !room.isPublic && !force && !room.invited.has(player.id)) {
    msg(player, "§cこのプライベートルームは招待制です");
    return false;
  }
  const others = isLeader(player) ? partyMembersOnline(player).filter((m) => roomOf(m) !== room).length : 0;
  if (room.members.length + 1 + others > GAME_INFO[room.type].max) {
    msg(player, "§c満員です");
    return false;
  }
  const extra = gatherParty(player);
  for (const pl of [player, ...extra]) {
    if (roomOf(pl) === room) continue;
    leaveRoom(pl, true);
    addMember(room, pl);
    room.invited.delete(pl.id);
    roomTell(room, `§a${pl.name} が参加しました §7(${room.members.length}人)`);
    sound(pl, "random.orb", 1.2);
    // 試合中のルームに後から入った場合
    if (room.instanceId) {
      const g = M.instance(room.instanceId);
      if (g && g.state === "running" && g.allowMidJoin) g.joinMid(pl);
      else msg(pl, "§7このルームは試合中です。終わり次第、次の試合に参加します。");
    }
  }
  return true;
}

export function leaveRoom(player, silent = false) {
  const id = typeof player === "string" ? player : player.id;
  const s = typeof player === "string" ? undefined : session(player);
  const room = s ? roomOf(player) : [...rooms.values()].find((r) => r.members.includes(id));
  if (!room) return;
  room.members = room.members.filter((m) => m !== id);
  if (s) s.room = null;
  const pl = typeof player === "string" ? P(id) : player;
  try {
    pl?.removeTag("sm:room");
  } catch {
    /* ignore */
  }
  if (!silent && pl) msg(pl, "§7ルームから抜けました");
  if (room.members.length === 0) {
    rooms.delete(room.id);
    return;
  }
  if (room.host === id) {
    room.host = room.members[0];
    roomTell(room, `§e${P(room.host)?.name ?? "?"} が新しいホストになりました`);
  } else roomTell(room, `§7${pl?.name ?? "?"} が抜けました`);
}

export function disbandRoom(room) {
  for (const p of roomMembers(room)) {
    session(p).room = null;
    try {
      p.removeTag("sm:room");
    } catch {
      /* ignore */
    }
    msg(p, "§7ルームは解散しました");
  }
  rooms.delete(room.id);
}

export function kickFromRoom(host, targetId) {
  const room = roomOf(host);
  if (!room || room.host !== host.id || targetId === host.id) return;
  const t = P(targetId);
  if (t) {
    msg(t, "§cルームからキックされました");
    leaveRoom(t, true);
  } else room.members = room.members.filter((m) => m !== targetId);
  roomTell(room, `§7${t?.name ?? "?"} をキックしました`);
}

export function transferHost(host, targetId) {
  const room = roomOf(host);
  if (!room || room.host !== host.id || !room.members.includes(targetId)) return;
  room.host = targetId;
  roomTell(room, `§e${P(targetId)?.name ?? "?"} が新しいホストになりました`);
}

export function inviteToRoom(host, target) {
  const room = roomOf(host);
  if (!room) return;
  room.invited.add(target.id);
  msg(host, `§b${target.name} §7を招待しました`);
  msg(target, `§b§l${host.name} §r§bから ${GAME_INFO[room.type].name} §bのプライベートルームに招待されました！ §7(コード ${room.code})`);
  sound(target, "random.orb", 1.5);
  onInvite?.(target, room, host);
}

export function invitesFor(player) {
  return [...rooms.values()].filter((r) => r.invited.has(player.id));
}

/** 試合開始。成功で true */
export function startRoom(room, by) {
  if (room.instanceId) {
    if (by) msg(by, "§cすでに試合中です");
    return false;
  }
  const players = roomMembers(room).filter((p) => ["hub", "spec"].includes(session(p).mode));
  if (!players.length) return false;
  const need = GAME_INFO[room.type].min;
  if (room.rules.fill === false && players.length + room.rules.bots < need) {
    const m = `§c人数が足りません（あと${need - players.length - room.rules.bots}人）。§7ルールで「自動でBotを追加」をオンにすると始められます`;
    if (by) msg(by, m);
    else roomTell(room, m);
    return false;
  }
  const g = M.freeInstance(room.type, room.rules.map);
  if (!g) {
    roomTell(room, "§c空いているマップがありません。少し待ってから開始してください。");
    return false;
  }
  room.countdown = -1;
  room.instanceId = g.id;
  M.launch(g, players, room.rules.bots, room.rules.diff, { room, time: room.rules.time, fill: room.rules.fill !== false });
  return true;
}

export function onGameClosed(g) {
  for (const room of rooms.values()) {
    if (room.instanceId !== g.id) continue;
    room.instanceId = null;
    roomTell(room, room.kind === "cs" ? "§7試合終了！ ホストは次の試合を開始できます" : "§7試合終了！ 2人以上いれば次の試合が始まります");
  }
}

/** 20 tick ごと */
export function tickRooms() {
  for (const room of [...rooms.values()]) {
    room.members = room.members.filter((id) => valid(P(id)));
    if (!room.members.length) {
      rooms.delete(room.id);
      continue;
    }
    if (!room.members.includes(room.host)) room.host = room.members[0];
    if (room.kind !== "lobby" || room.instanceId) continue;
    const ready = roomMembers(room).filter((p) => session(p).mode === "hub");
    const fill = room.rules.fill !== false;
    const need = fill ? 1 : Math.max(2, GAME_INFO[room.type].min - room.rules.bots);
    if (ready.length < need) {
      if (room.countdown >= 0) roomTell(room, "§c人数が足りなくなったのでカウントダウンを中止しました");
      room.countdown = -1;
      continue;
    }
    if (room.countdown < 0) {
      // 自動Botオンで1人だけのときは少し長めに待ってから Bot で埋めて開始
      room.countdown = fill && ready.length < 2 ? LOBBY_ALONE : LOBBY_COUNTDOWN;
      if (fill && ready.length < 2) roomTell(room, `§7${LOBBY_ALONE}秒だれも来なければ、Bot を追加して開始します`);
    } else if (ready.length >= 2 && room.countdown > LOBBY_COUNTDOWN) room.countdown = LOBBY_COUNTDOWN;
    room.countdown--;
    if (room.countdown <= 5 && room.countdown > 0) {
      for (const p of ready) {
        actionbar(p, `§e§l${room.countdown} §r§7秒で ${GAME_INFO[room.type].name} §7が始まります`);
        sound(p, "note.pling", 1 + (5 - room.countdown) * 0.1);
      }
    }
    if (room.countdown <= 0 && !startRoom(room)) room.countdown = 5;
  }
}

/** Hub メニュー用: そのゲームで参加できる公開ルーム */
export function publicRooms(type) {
  return [...rooms.values()].filter((r) => r.type === type && (r.kind === "lobby" || r.isPublic));
}
export function allPublicCS() {
  return [...rooms.values()].filter((r) => r.kind === "cs" && r.isPublic);
}

export function onRoomPlayerLeave(playerId) {
  leaveRoom(playerId, true);
  for (const r of rooms.values()) r.invited.delete(playerId);
}

export function roomStatusLine(player) {
  const room = roomOf(player);
  if (!room) return null;
  let st;
  if (room.instanceId) st = "§c試合中";
  else if (room.kind === "cs") st = room.host === player.id ? "§eあなたが開始できます" : "§7ホストの開始待ち";
  else if (room.countdown >= 0) st = `§a開始まで ${room.countdown}秒`;
  else st = "§7あと1人で開始";
  return `${room.kind === "cs" ? `§bルーム §f${room.code}` : "§aロビー"} ${GAME_INFO[room.type].short}\n§f${room.members.length}人 ${st}`;
}
