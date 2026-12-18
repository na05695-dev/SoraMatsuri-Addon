// =============================================================
//  レベルと XP（プレイヤーごとに保存。ワールドを抜けても残る）
//   試合に参加 +25 / 勝利 +80 / 怪盗で眠らせる +10 / アスレチック初クリア +100（2回目以降 +30）
//   隠しスター +25 / レース1周 +10
// =============================================================
import { world } from "@minecraft/server";
import { title, sound, particle, msg } from "./util.js";

/** レベル L に上がるのに必要な合計 XP（Lv1 = 0, Lv2 = 100, Lv3 = 250, Lv4 = 450 …） */
export const xpForLevel = (L) => 25 * (L - 1) * (L + 2);

export function getXp(pl) {
  try {
    const v = pl.getDynamicProperty("sm:xp");
    return typeof v === "number" ? v : 0;
  } catch {
    return 0;
  }
}
export function levelOf(xp) {
  let L = 1;
  while (xpForLevel(L + 1) <= xp && L < 999) L++;
  return L;
}
export function getLevel(pl) {
  return levelOf(getXp(pl));
}

/** レベルの色（10 ごとに変わる） */
export function levelColor(L) {
  return ["§7", "§a", "§b", "§d", "§6", "§c", "§e"][Math.min(6, Math.floor(L / 10))];
}
export const levelTag = (L) => `${levelColor(L)}Lv.${L}`;

let onLevelUp = null;
/** レベルが上がったときに呼ぶ（名前の表示を直すため） */
export function setLevelUpHook(fn) {
  onLevelUp = fn;
}

export function addXp(pl, n, reason = "") {
  if (!pl || n <= 0) return;
  try {
    const before = getXp(pl);
    const after = before + n;
    pl.setDynamicProperty("sm:xp", after);
    const L0 = levelOf(before), L1 = levelOf(after);
    if (reason) msg(pl, `§b+${n} XP §7${reason}`);
    if (L1 > L0) {
      title(pl, "§b§lLEVEL UP!", `${levelTag(L0)} §f→ ${levelTag(L1)}`, 60);
      sound(pl, "random.levelup", 1.2, 1);
      particle("minecraft:totem_particle", pl.location);
      if (L1 % 5 === 0) world.sendMessage(`§b[そらまつり] §f${pl.name} §fが ${levelTag(L1)} §fになった！`);
      onLevelUp?.(pl);
    }
  } catch {
    /* ignore */
  }
}

/** HUD 用: 「Lv.3 ■■■□□ 120/200」 */
export function levelLine(pl) {
  const xp = getXp(pl), L = levelOf(xp);
  const a = xpForLevel(L), b = xpForLevel(L + 1);
  const k = Math.max(0, Math.min(10, Math.floor(((xp - a) / (b - a)) * 10)));
  return `${levelTag(L)} §a${"|".repeat(k)}§8${"|".repeat(10 - k)} §7${xp - a}/${b - a}`;
}
