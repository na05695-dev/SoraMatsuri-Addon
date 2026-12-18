// =============================================================
//  パーティ / フレンド
//
//  パーティ
//   ・リーダーが招待 → 相手が承認で参加（最大8人、招待は60秒で失効）
//   ・リーダーがゲーム/ルーム/Bot対戦に入るとメンバー全員が一緒に移動
//   ・メンバーは単独でゲームに入れない（抜ければ入れる）
//   ・キック / リーダー譲渡 / 解散 / 呼び寄せ / パーティメッセージ
//   ・リーダーが切断したら次の人がリーダー
//  フレンド（ワールドに永続保存）
//   ・申請 → 承認でフレンド。オンライン状況・居場所が分かる
//   ・フレンドをパーティに招待 / 合流 / 削除
// =============================================================
import { world, system } from "@minecraft/server";
import { msg, sound, valid, allPlayers, actionbar } from "./util.js";

export const PARTY_MAX = 8;

// ---------------- パーティ ----------------
/** @type {Map<string, {id:string, leader:string, members:string[], invites:Map<string,number>}>} */
export const parties = new Map();
const partyOf = new Map(); // playerId -> partyId
let pid = 1;

const P = (id) => world.getEntity(id);
const nameOf = (id) => {
  const p = P(id);
  return p ? p.name : names()[id] ?? "?";
};

export function getParty(player) {
  const id = partyOf.get(typeof player === "string" ? player : player.id);
  return id ? parties.get(id) : undefined;
}
export function isLeader(player) {
  const p = getParty(player);
  return !!p && p.leader === player.id;
}
export function partyTell(party, text, exceptId) {
  for (const id of party.members) {
    if (id === exceptId) continue;
    const pl = P(id);
    if (pl) msg(pl, `§d[パーティ] §r${text}`);
  }
}

function createParty(leader) {
  const party = { id: `p${pid++}`, leader: leader.id, members: [leader.id], invites: new Map() };
  parties.set(party.id, party);
  partyOf.set(leader.id, party.id);
  return party;
}

/** 招待。成功したら true */
export function partyInvite(from, to) {
  if (from.id === to.id) return false;
  let party = getParty(from);
  if (party && party.leader !== from.id) {
    msg(from, "§cパーティに招待できるのはリーダーだけです");
    return false;
  }
  if (getParty(to)) {
    msg(from, `§c${to.name} はすでに別のパーティにいます`);
    return false;
  }
  if (!party) party = createParty(from);
  if (party.members.length >= PARTY_MAX) {
    msg(from, `§cパーティは最大${PARTY_MAX}人です`);
    return false;
  }
  party.invites.set(to.id, system.currentTick + 20 * 60);
  msg(from, `§d${to.name} §7をパーティに招待しました (60秒で失効)`);
  msg(to, `§d§l${from.name} §r§dからパーティの招待が届きました！ §7(メニュー → パーティ で参加 / 60秒で消えます)`);
  actionbar(to, `§dパーティの招待: §f${from.name} §7(メニュー → パーティ)`);
  sound(to, "random.orb", 1.6);
  return true;
}

export function pendingPartyInvites(player) {
  const now = system.currentTick;
  const list = [];
  for (const party of parties.values()) {
    const exp = party.invites.get(player.id);
    if (exp && exp > now) list.push(party);
  }
  return list;
}

export function partyAccept(player, party) {
  const exp = party.invites.get(player.id);
  party.invites.delete(player.id);
  if (!exp || exp < system.currentTick || !parties.has(party.id)) {
    msg(player, "§c招待の期限が切れています");
    return false;
  }
  if (getParty(player)) partyLeave(player, true);
  if (party.members.length >= PARTY_MAX) {
    msg(player, "§cパーティが満員です");
    return false;
  }
  party.members.push(player.id);
  partyOf.set(player.id, party.id);
  partyTell(party, `§a${player.name} がパーティに参加しました §7(${party.members.length}/${PARTY_MAX})`);
  return true;
}

export function partyDeny(player, party) {
  party.invites.delete(player.id);
  const l = P(party.leader);
  if (l) msg(l, `§7${player.name} が招待を断りました`);
}

export function partyLeave(player, silent = false) {
  const id = typeof player === "string" ? player : player.id;
  const party = getParty(id);
  if (!party) return;
  party.members = party.members.filter((m) => m !== id);
  partyOf.delete(id);
  if (!silent) partyTell(party, `§7${nameOf(id)} がパーティを抜けました`);
  if (party.members.length <= 1) {
    disbandParty(party, party.members.length ? "メンバーがいなくなったため" : "");
    return;
  }
  if (party.leader === id) {
    party.leader = party.members[0];
    partyTell(party, `§e${nameOf(party.leader)} が新しいリーダーになりました`);
  }
}

export function partyKick(leader, targetId) {
  const party = getParty(leader);
  if (!party || party.leader !== leader.id || targetId === leader.id) return;
  const t = P(targetId);
  if (t) msg(t, "§cパーティからキックされました");
  partyLeave(targetId, true);
  partyTell(party, `§7${nameOf(targetId)} をキックしました`);
}

export function partyPromote(leader, targetId) {
  const party = getParty(leader);
  if (!party || party.leader !== leader.id || !party.members.includes(targetId)) return;
  party.leader = targetId;
  partyTell(party, `§e${nameOf(targetId)} が新しいリーダーになりました`);
}

export function disbandParty(party, reason = "") {
  for (const id of party.members) {
    partyOf.delete(id);
    const pl = P(id);
    if (pl) msg(pl, `§7パーティは解散しました${reason ? `（${reason}）` : ""}`);
  }
  parties.delete(party.id);
}

/** パーティメンバー（自分以外・オンライン） */
export function partyMembersOnline(player) {
  const party = getParty(player);
  if (!party) return [];
  return party.members.filter((id) => id !== player.id).map(P).filter((p) => valid(p));
}

export function onPartyPlayerLeave(playerId) {
  if (getParty(playerId)) partyLeave(playerId);
  for (const party of parties.values()) party.invites.delete(playerId);
}

// ---------------- フレンド（永続） ----------------
function readJSON(key, def) {
  try {
    const v = world.getDynamicProperty(key);
    return typeof v === "string" ? JSON.parse(v) : def;
  } catch {
    return def;
  }
}
function writeJSON(key, obj) {
  try {
    world.setDynamicProperty(key, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}
const names = () => readJSON("sm:names", {});
const friendsDB = () => readJSON("sm:friends", {});
const requestsDB = () => readJSON("sm:freq", {});

export function rememberName(player) {
  const n = names();
  if (n[player.id] !== player.name) {
    n[player.id] = player.name;
    writeJSON("sm:names", n);
  }
}
export function friendName(id) {
  return nameOf(id);
}
export function friendsOf(player) {
  return friendsDB()[player.id] ?? [];
}
export function isFriend(a, bId) {
  return friendsOf(a).includes(bId);
}
export function friendRequestsTo(player) {
  return requestsDB()[player.id] ?? [];
}

export function friendRequest(from, to) {
  if (from.id === to.id) return;
  if (isFriend(from, to.id)) {
    msg(from, `§7${to.name} はすでにフレンドです`);
    return;
  }
  const req = requestsDB();
  // 相手からも申請が来ていたら即フレンド
  if ((req[from.id] ?? []).includes(to.id)) {
    friendAccept(from, to.id);
    return;
  }
  const list = req[to.id] ?? [];
  if (!list.includes(from.id)) list.push(from.id);
  req[to.id] = list.slice(-20);
  writeJSON("sm:freq", req);
  msg(from, `§a${to.name} §7にフレンド申請を送りました`);
  msg(to, `§a§l${from.name} §r§aからフレンド申請が届きました！ §7(メニュー → フレンド で承認)`);
  actionbar(to, `§aフレンド申請: §f${from.name} §7(メニュー → フレンド)`);
  sound(to, "random.orb", 1.4);
}

export function friendAccept(player, fromId) {
  const req = requestsDB();
  req[player.id] = (req[player.id] ?? []).filter((id) => id !== fromId);
  writeJSON("sm:freq", req);
  const db = friendsDB();
  const a = new Set(db[player.id] ?? []);
  const b = new Set(db[fromId] ?? []);
  a.add(fromId);
  b.add(player.id);
  db[player.id] = [...a].slice(0, 100);
  db[fromId] = [...b].slice(0, 100);
  writeJSON("sm:friends", db);
  msg(player, `§a${nameOf(fromId)} とフレンドになりました！`);
  const f = P(fromId);
  if (f) {
    msg(f, `§a${player.name} がフレンド申請を承認しました！`);
    sound(f, "random.levelup", 1.6, 0.6);
  }
}

export function friendDeny(player, fromId) {
  const req = requestsDB();
  req[player.id] = (req[player.id] ?? []).filter((id) => id !== fromId);
  writeJSON("sm:freq", req);
}

export function friendRemove(player, otherId) {
  const db = friendsDB();
  db[player.id] = (db[player.id] ?? []).filter((id) => id !== otherId);
  db[otherId] = (db[otherId] ?? []).filter((id) => id !== player.id);
  writeJSON("sm:friends", db);
  msg(player, `§7${nameOf(otherId)} をフレンドから削除しました`);
}

/** ログイン時: オンラインのフレンドに通知 */
export function announceLogin(player) {
  rememberName(player);
  const mine = friendsOf(player);
  let online = 0;
  for (const pl of allPlayers()) {
    if (pl.id !== player.id && mine.includes(pl.id)) {
      msg(pl, `§a★ フレンドの ${player.name} がログインしました`);
      online++;
    }
  }
  const req = friendRequestsTo(player).length;
  if (online) msg(player, `§aオンラインのフレンド: ${online}人`);
  if (req) msg(player, `§eフレンド申請が ${req} 件届いています §7(メニュー → フレンド)`);
}
