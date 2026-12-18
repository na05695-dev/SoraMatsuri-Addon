// プレイヤーごとのセッション状態（メモリ上のみ。再参加時は必ず作り直す）
import { CHARS, DEFAULT_CHAR, UI_THEMES } from "./config.js";

/**
 * mode: hub | play | spec
 * game: 試合中/観戦中のゲームインスタンス ID (マップ ID)
 * room: 参加中のルーム ID（ロビー / プライベートルーム）
 */
export const sessions = new Map();

function fresh() {
  return { mode: "hub", game: null, room: null, onPad: null, sneak: 0, lookUp: 0, formOpen: false };
}

export function session(player) {
  let s = sessions.get(player.id);
  if (!s) {
    s = fresh();
    sessions.set(player.id, s);
  }
  return s;
}

/** ルーム所属は残したまま、場所/モードだけリセット */
export function resetSession(player, keepRoom = true) {
  const old = sessions.get(player.id);
  const s = fresh();
  if (keepRoom && old) s.room = old.room;
  sessions.set(player.id, s);
  return s;
}

function getProp(p, k) {
  try {
    return p.getDynamicProperty(k);
  } catch {
    return undefined;
  }
}
function setProp(p, k, v) {
  try {
    p.setDynamicProperty(k, v);
  } catch {
    /* ignore */
  }
}

export function getCharId(player) {
  const c = getProp(player, "sm:char");
  return typeof c === "string" && CHARS[c] ? c : DEFAULT_CHAR;
}
export function setCharId(player, id) {
  setProp(player, "sm:char", id);
}

export function getPetId(player) {
  const v = getProp(player, "sm:pet");
  return typeof v === "string" ? v : "";
}
export function setPetId(player, id) {
  setProp(player, "sm:pet", id);
}

// ---------- 乗り物のスピード（0～4、2 がふつう） ----------
export function getVehicleSpeed(player) {
  const v = getProp(player, "sm:vspd");
  return typeof v === "number" && v >= 0 && v <= 4 ? v : 2;
}
export function setVehicleSpeed(player, n) {
  setProp(player, "sm:vspd", Math.max(0, Math.min(4, Math.round(n))));
}

// ---------- Hub の二段ジャンプ（初期は ON） ----------
export function getDoubleJump(player) {
  return getProp(player, "sm:djump") !== 0;
}
export function setDoubleJump(player, on) {
  setProp(player, "sm:djump", on ? 1 : 0);
}

// ---------- UI テーマ（プレイヤーごとに保存。ワールドを抜けても残る） ----------
export function getThemeId(player) {
  const v = player ? getProp(player, "sm:theme") : undefined;
  return typeof v === "string" && UI_THEMES.some((t) => t.id === v) ? v : "royal";
}
export function setThemeId(player, id) {
  setProp(player, "sm:theme", id);
}
/** フォームタイトル / HUD に埋める目印（RP の JSON UI がこれを見て色を変える） */
export function themeMark(player) {
  return `smt_${getThemeId(player)}`;
}

// ---------- 戦績 ----------
export function addStat(player, game, key, n = 1) {
  const k = `sm:st:${game}:${key}`;
  const v = getProp(player, k);
  setProp(player, k, (typeof v === "number" ? v : 0) + n);
}
export function maxStat(player, game, key, n) {
  const k = `sm:st:${game}:${key}`;
  const v = getProp(player, k);
  if (typeof v !== "number" || n > v) setProp(player, k, n);
}
export function getStat(player, game, key) {
  const v = getProp(player, `sm:st:${game}:${key}`);
  return typeof v === "number" ? v : 0;
}
