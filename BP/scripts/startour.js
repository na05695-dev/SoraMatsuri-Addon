// =============================================================
//  隠しスターめぐり（admin 用）
//   /scriptevent sm:stars           … スター一覧の画面（押すとそこへテレポート）
//   /scriptevent sm:stars list      … チャットに一覧（場所・座標・見つけたか）
//   /scriptevent sm:stars <ID>      … そのスターの近くへテレポート
//   /scriptevent sm:stars tour [ID] … 全部を 5 秒ごとに順番にめぐる（ID から始めることもできる）
//   /scriptevent sm:stars stop      … めぐるのをやめて元の場所へ戻る
//  テレポート先はスターから少し離れた場所。スターに触れればふつうに獲得できる
// =============================================================
import { system } from "@minecraft/server";
import { SECRETS, SECRET_NAMES, foundMask } from "./hubfun.js";
import { session } from "./state.js";
import { msg, actionbar, teleport, getBlock, effect, sound, isAdmin, allPlayers, log, lineOfSight } from "./util.js";

export const TOUR_TICKS = 100; // 5 秒

const isAir = (x, y, z) => {
  const b = getBlock(x, y, z);
  return !b || b.isAir;
};

/** スターが見える立ち位置（スターから 3 マス離れて、目の高さがスターと同じくらい）。壁の中は避ける */
export function viewSpot(p) {
  const feet = p.y - 0.4 - 1.62; // 目の高さ = スターの高さ
  // 横から見られないとき（迷路の中など）は少しずつ高くして、ななめ上から見下ろす
  for (const lift of [0, 1, 2, 3, 4, 6]) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const x = p.x + Math.cos(a) * 3, z = p.z + Math.sin(a) * 3, y = feet + lift;
      if (!isAir(x, y, z) || !isAir(x, y + 1, z) || !isAir(x, y + 1.8, z)) continue;
      // ゆっくり落ちていく途中で、ほかのスターに触れてしまう場所はさける
      if (SECRETS.some((q) => q !== p && Math.abs(q.x - x) < 1.8 && Math.abs(q.z - z) < 1.8 && q.y < y + 2.5 && q.y > y - 12)) continue;
      // 目からスターまでのあいだに壁がないこと
      if (lineOfSight({ x, y: y + 1.62, z }, { x: p.x, y: p.y - 0.4, z: p.z })) return { x, y, z };
    }
  }
  // まわりが全部ふさがっているときはスターの真上から見下ろす
  return { x: p.x, y: p.y + 1.5, z: p.z };
}

export const starLabel = (i) => `§e★#${i} §f${SECRET_NAMES[i] ?? "?"}`;
const coords = (p) => `§7(${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)})`;
const isFound = (pl, i) => !!(foundMask(pl) & (1 << i));

function denyUnlessAdmin(pl) {
  if (isAdmin(pl)) return false;
  msg(pl, "§cこのコマンドは admin タグの人だけ使えます §7(/tag @s add admin)");
  return true;
}

/** ID のスターへテレポート。そのあとは自由に動ける（落ちないよう stay のあいだゆっくり落下） */
export function goStar(pl, i, stay = 0) {
  const p = SECRETS[i];
  if (!p) return false;
  const s = session(pl);
  const spot = viewSpot(p);
  teleport(pl, spot, { x: p.x, y: p.y - 0.4, z: p.z });
  s.starHold = undefined;
  effect(pl, "slow_falling", Math.max(stay, 80) + 10); // クリエイティブなら 2 回ジャンプで飛べる
  sound(pl, "random.orb", 1.4);
  return true;
}

/** 毎 tick。めぐっている途中なら次へ進める */
function tickStarTour(pl, s, now) {
  // 見ているスターは、もう見つけたものでもその人にだけ見せる
  const cur = s.starTour?.i ?? s.starShow?.i;
  if (cur !== undefined && SECRETS[cur] && now % 4 === 0 && (s.starTour || now < s.starShow.until)) {
    const p = SECRETS[cur];
    try {
      pl.spawnParticle("soramatsuri:secret_star", { x: p.x, y: p.y - 0.4, z: p.z });
    } catch {
      /* ignore */
    }
  }
  const t = s.starTour;
  if (!t) return;
  if (now < t.next) {
    const sec = Math.ceil((t.next - now) / 20);
    actionbar(pl, `${starLabel(t.i)} ${isFound(pl, t.i) ? "§a✔" : "§7未発見"}  §8|  §7${t.i + 1}/${SECRETS.length}  §8|  §f次まで ${sec}秒  §8|  §7止める: /scriptevent sm:stars stop`);
    return;
  }
  const i = t.i + 1;
  if (i >= SECRETS.length) return stopTour(pl, true);
  t.i = i;
  t.next = now + TOUR_TICKS;
  goStar(pl, i, TOUR_TICKS);
}

export function startTour(pl, from = 0) {
  if (denyUnlessAdmin(pl)) return;
  const s = session(pl);
  const now = system.currentTick;
  const back = s.starTour?.back ?? { ...pl.location };
  const i = Math.max(0, Math.min(SECRETS.length - 1, from | 0));
  s.starTour = { i, next: now + TOUR_TICKS, back };
  goStar(pl, i, TOUR_TICKS);
  msg(pl, `§e★ 隠しスターめぐり開始 §7(#${i} から 5 秒ごとに次へ。動いてもOK。止める: /scriptevent sm:stars stop)`);
}

export function stopTour(pl, finished = false) {
  const s = session(pl);
  const t = s.starTour;
  s.starTour = undefined;
  s.starHold = undefined;
  if (!t) return msg(pl, "§7いまはめぐっていません");
  teleport(pl, t.back);
  msg(pl, finished ? `§a★ 全 ${SECRETS.length} 個めぐり終わりました。元の場所に戻ります` : "§7スターめぐりをやめました。元の場所に戻ります");
}

export function listStars(pl) {
  if (denyUnlessAdmin(pl)) return;
  const mask = foundMask(pl);
  msg(pl, `§6===== 隠しスター ${SECRETS.length} 個 =====`);
  SECRETS.forEach((p, i) => msg(pl, `${starLabel(i)} ${coords(p)} ${mask & (1 << i) ? "§a✔" : "§8未発見"}`));
}

export function tpStar(pl, i) {
  if (denyUnlessAdmin(pl)) return;
  if (!SECRETS[i]) return msg(pl, `§cID は 0〜${SECRETS.length - 1} です`);
  const s = session(pl);
  s.starTour = undefined;
  goStar(pl, i);
  s.starShow = { i, until: system.currentTick + 80 };
  msg(pl, `${starLabel(i)} ${coords(SECRETS[i])} §7へテレポート`);
}

/** /scriptevent sm:stars の中身 */
export function starCommand(pl, text, openMenu) {
  const [a, b] = text.trim().split(/\s+/);
  if (!a) return isAdmin(pl) ? openMenu(pl) : denyUnlessAdmin(pl);
  if (a === "list") return listStars(pl);
  if (a === "tour" || a === "all") return startTour(pl, b === undefined ? 0 : Number(b));
  if (a === "stop") return isAdmin(pl) ? stopTour(pl) : denyUnlessAdmin(pl);
  if (/^\d+$/.test(a)) return tpStar(pl, Number(a));
  msg(pl, "§7使い方: /scriptevent sm:stars [list | <ID> | tour [ID] | stop]");
}

system.runInterval(() => {
  const now = system.currentTick;
  for (const pl of allPlayers()) {
    const s = session(pl);
    if (!s.starTour && !(s.starShow && now < s.starShow.until)) continue;
    if (s.mode !== "hub") {
      // 試合に行った等で途中で抜けた
      s.starTour = undefined;
      s.starHold = undefined;
      continue;
    }
    try {
      tickStarTour(pl, s, now);
    } catch (e) {
      log("startour", e);
    }
  }
}, 1);
