// =============================================================
//  Hub へ戻す・完全リセット
//  途中離脱→再参加 / ゲーム終了 / 退出 のすべてでこれを通す
// =============================================================
import { HUB, CHARS } from "./config.js";
import { resetSession, getCharId } from "./state.js";
import { clearHudCache } from "./hud.js";
import { getLevel, levelTag } from "./progress.js";
import { despawnVehicle } from "./cosmetics.js";
import {
  cmd, clearInventory, effect, setGameMode, teleport, makeItem, giveItem, title, sound, isAdmin,
} from "./util.js";

export const ITEMS = {
  menu: "minecraft:compass",
  char: "minecraft:nether_star",
  cs: "minecraft:heart_of_the_sea",
  party: "minecraft:firework_star",
  friend: "minecraft:emerald",
  pet: "minecraft:bone",
  vehicle: "minecraft:saddle",
  profile: "minecraft:book",
  leave: "minecraft:barrier",
  pkQuit: "minecraft:red_dye",
};

/** アスレチック中はこれだけ持たせる */
export function giveParkourItems(player, keep = false) {
  if (!keep) clearInventory(player);
  giveItem(player, 4, makeItem(ITEMS.pkQuit, "§c§lアスレチックをやめる", [], "slot"));
}

/** このアドオンが付けるタグはすべて "sm:" で始まる */
export function clearGameTags(entity) {
  try {
    for (const t of entity.getTags()) if (t.startsWith("sm:")) entity.removeTag(t);
  } catch {
    /* ignore */
  }
}

export function applyHubNameTag(player) {
  try {
    const ch = CHARS[getCharId(player)];
    player.nameTag = `${levelTag(getLevel(player))} ${ch.color}[${ch.name}] §f${player.name}`;
  } catch {
    /* ignore */
  }
}

export function giveHubItems(player) {
  // 説明文(lore)は付けない（画面の表示と重ならないように短く）
  // 3 個だけ: メニュー（ゲーム・キャラ・パーティ・フレンドなど全部）/ ペット・乗り物 / プロフィール
  giveItem(player, 0, makeItem(ITEMS.menu, "§6§lメニュー", [], "slot"));
  giveItem(player, 4, makeItem(ITEMS.vehicle, "§d§lペット・乗り物", [], "slot"));
  giveItem(player, 8, makeItem(ITEMS.profile, "§2§lプロフィール", [], "slot"));
}

/** 退出アイテム（ゲーム中のスロット8） */
export function giveLeaveItem(player) {
  giveItem(player, 8, makeItem(ITEMS.leave, "§c§lHubへ戻る", [], "slot"));
}

export function hubEffects(player) {
  effect(player, "resistance", 20 * 60, 255);
  effect(player, "saturation", 20 * 60, 255);
  effect(player, "weakness", 20 * 60, 255);
}

/**
 * 完全リセットして Hub に送る
 * ・sm: タグ全削除 ・インベントリ全消去 ・エフェクト解除
 * ・アドベンチャー（admin タグの人はクリエイティブ）・Hub へテレポート ・Hub アイテム配布
 * ・ルーム(プライベートルーム/ロビー)の所属だけは keepRoom で残せる
 */
export function sendToHub(player, opts = {}) {
  try {
    despawnVehicle(player);
    // admin はゲームから戻ったときだけ持ち物を消す（Hub で建築に使っているブロックは残す）
    const admin = isAdmin(player);
    const fromGame = player.hasTag("sm:play") || player.hasTag("sm:spec");
    resetSession(player, opts.keepRoom !== false);
    clearHudCache(player.id);
    clearGameTags(player);
    if (!admin || fromGame) clearInventory(player);
    cmd(player, "effect @s clear");
    setGameMode(player, admin ? "creative" : "adventure");
    teleport(player, HUB.spawn, HUB.look);
    player.addTag("sm:hub");
    applyHubNameTag(player);
    giveHubItems(player);
    hubEffects(player);
    if (!opts.silent) {
      title(player, "§6§l★ HUB ★", "§7パッドに乗るか コンパスでゲームを選択", 30);
      sound(player, "random.levelup", 1.4, 0.6);
    }
  } catch {
    /* ignore */
  }
}
