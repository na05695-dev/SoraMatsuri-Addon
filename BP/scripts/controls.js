// =============================================================
//  機種ごとの操作表示 と HUD の大きさ・位置（プレイヤーごとに保存）
//  ・メッセージの {MOVE} {FWD} {JUMP} {SNEAK} {USE} を、その人の機種のボタン名に置きかえる
//    （util.js の title / actionbar / msg と、ui.js のメニュー本文で自動で置きかわる）
//  ・機種は初参加のときに選んでもらう。メニューの「設定」からいつでも変えられる
//  ・ボタン名は各機種の初期設定（ボタン配置を変えている人は違うことがある）
// =============================================================

/** 機種ごとのボタン名（ここを書きかえれば表示が変わる） */
export const DEVICES = {
  pc: { name: "PC（キーボードとマウス）", short: "PC", MOVE: "WASD", FWD: "W", JUMP: "スペース", SNEAK: "Shift", USE: "右クリック" },
  mobile: { name: "スマホ・タブレット", short: "スマホ", MOVE: "移動スティック", FWD: "スティックを前", JUMP: "ジャンプボタン", SNEAK: "しゃがみボタン", USE: "画面タップ" },
  switch: { name: "Nintendo Switch", short: "Switch", MOVE: "左スティック", FWD: "左スティックを前", JUMP: "Ⓐ", SNEAK: "Ⓑ", USE: "ZL" },
  xbox: { name: "Xbox / PC のコントローラー", short: "Xbox", MOVE: "左スティック", FWD: "左スティックを前", JUMP: "Ⓐ", SNEAK: "Ⓑ", USE: "LT" },
  ps: { name: "PlayStation 4 / 5", short: "PS", MOVE: "左スティック", FWD: "左スティックを前", JUMP: "✕", SNEAK: "○", USE: "L2" },
};
export const DEVICE_IDS = Object.keys(DEVICES);
const DEVICE_KEY = "sm:device";

function getProp(e, k) {
  try {
    return e.getDynamicProperty(k);
  } catch {
    return undefined;
  }
}
function setProp(e, k, v) {
  try {
    e.setDynamicProperty(k, v);
  } catch {
    /* ignore */
  }
}

/** 自動判定（API が使えるときだけ）。家庭用ゲーム機はどれかまでは分からないので undefined */
export function detectDevice(player) {
  let mode;
  let plat;
  try {
    mode = player.inputInfo?.lastInputModeUsed;
  } catch {
    /* 古い版 */
  }
  try {
    plat = player.clientSystemInfo?.platformType;
  } catch {
    /* 古い版 */
  }
  if (mode === "Touch" || plat === "Mobile") return "mobile";
  if (plat === "Console") return undefined;
  if (mode === "Gamepad") return "xbox";
  if (plat === "Desktop" || mode === "KeyboardAndMouse") return "pc";
  return undefined;
}

/** 機種を自分で選んだか */
export function deviceChosen(player) {
  return DEVICE_IDS.includes(getProp(player, DEVICE_KEY));
}
export function deviceOf(player) {
  const d = getProp(player, DEVICE_KEY);
  if (DEVICE_IDS.includes(d)) return d;
  return detectDevice(player) ?? "pc";
}
export function setDevice(player, id) {
  if (DEVICE_IDS.includes(id)) setProp(player, DEVICE_KEY, id);
}

const TOKEN = /\{(MOVE|FWD|JUMP|SNEAK|USE)\}/g;
/** 文字の中のボタン記号を、その人の機種のボタン名にする */
export function ctl(player, text) {
  if (typeof text !== "string" || text.indexOf("{") < 0) return text;
  const d = DEVICES[deviceOf(player)] ?? DEVICES.pc;
  return text.replace(TOKEN, (_, k) => d[k]);
}

// ---------- HUD（右のパネル）の大きさと位置 ----------
export const HUD_SIZES = [
  { name: "かくす", desc: "パネルを出さない" },
  { name: "小", desc: "UI を大きくしている人・スマホ向け" },
  { name: "ふつう", desc: "おすすめ" },
  { name: "大", desc: "画面が大きい人向け" },
];
export const HUD_POS = [
  { id: "r", name: "右" },
  { id: "l", name: "左" },
];
const HUD_SIZE_KEY = "sm:hud_size";
const HUD_POS_KEY = "sm:hud_pos";

export function hudSize(player) {
  const v = getProp(player, HUD_SIZE_KEY);
  if (typeof v === "number" && v >= 0 && v < HUD_SIZES.length) return v;
  return deviceOf(player) === "mobile" ? 1 : 2;
}
export function setHudSize(player, v) {
  setProp(player, HUD_SIZE_KEY, v);
}
export function hudPos(player) {
  const v = getProp(player, HUD_POS_KEY);
  return HUD_POS.some((p) => p.id === v) ? v : "r";
}
export function setHudPos(player, v) {
  setProp(player, HUD_POS_KEY, v);
}
/** RP の hud_screen.json が読む印（smhl_r2 など。0 はかくす） */
export function hudMark(player) {
  return `smhl_${hudPos(player)}${hudSize(player)}`;
}
