// =============================================================
//  自作 HUD（画面右のサイドパネル）
//  "smhud:" で始まるタイトルを RP の JSON UI (ui/hud_screen.json) が
//  受け取り、通常のタイトルとしては表示せずパネルに保持して表示する。
//  → アクションバーを使わないのでアイテム名の表示と重ならない
// =============================================================
import { system } from "@minecraft/server";
import { HUD_MODE } from "./config.js";
import { announceUntil, actionbar } from "./util.js";
import { themeMark } from "./state.js";
import { ctl, hudMark } from "./controls.js";

const MARK = "smhud:";
const cache = new Map();

export function setHud(player, lines) {
  const text = ctl(player, Array.isArray(lines) ? lines.join("\n") : String(lines));
  if (HUD_MODE === "actionbar") {
    actionbar(player, text);
    return;
  }
  const now = system.currentTick;
  const full = MARK + themeMark(player) + hudMark(player) + text;
  const c = cache.get(player.id);
  if (c && c.text === full && now - c.at < 200) return;
  if ((announceUntil.get(player.id) ?? 0) > now) return;
  try {
    player.onScreenDisplay.setTitle(full, {
      fadeInDuration: 0,
      stayDuration: 1,
      fadeOutDuration: 0,
      subtitle: "",
    });
    cache.set(player.id, { text: full, at: now });
  } catch {
    /* ignore */
  }
}

export function clearHudCache(playerId) {
  cache.delete(playerId);
}

/** HUD 用の区切り線 */
export const LINE = "§8- - - - - - - - - - - -";
