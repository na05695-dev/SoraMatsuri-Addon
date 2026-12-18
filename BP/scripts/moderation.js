// =============================================================
//  荒らし対策・BAN・通報
//
//  自動の対策（admin タグの人は対象外）
//   ・ゲームモードの強制: クリエイティブ/サバイバルは即アドベンチャーへ（Hub ではスペクテイターも）
//   ・ブロックの破壊・危ないブロック（チェスト・レバー・コマンドブロック等）の操作を止める
//   ・爆発は全部止める。TNT・エンドクリスタル・ウィザー等の危ないエンティティは出た瞬間に消す
//   ・危ないアイテム（TNT・火打石・バケツ・スポーンエッグ・コマンドブロック等）は持ち物から消す
//     → 3 回やると自動でキック
//   ・Hub に落ちているアイテムは消す（ばらまき防止）
//   ・admin タグが付いた/外れたら、オンラインの admin 全員とログに残す
//
//  手動 BAN（admin タグの人だけ）
//   ・メニュー（コンパス）→「管理メニュー」: BAN（期間・理由）/ キック / フリーズ / TP / Hub へ送る / BAN 解除 / 通報一覧 / ログ
//   ・コマンド: /scriptevent sm:ban <名前> [1h|1d|7d|30d|perm] [理由]
//               /scriptevent sm:unban <名前>   /scriptevent sm:kick <名前> [理由]
//               /scriptevent sm:bans           /scriptevent sm:freeze <名前>
//   ・BAN された人は入った瞬間にキック（キックできないホストは「牢屋」に閉じ込める）
//
//  通報（だれでも）: メニュー →「荒らしを通報」→ オンラインの admin に届く＋記録
// =============================================================
import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { HUB } from "./config.js";
import { session } from "./state.js";
import { getBotNames, setBotNames } from "./bots.js";
import { cmd, dim, msg, allPlayers, isAdmin, valid, teleport, sound, title, container, log, setGameMode } from "./util.js";


const BAN_KEY = "sm:bans";
const LOG_KEY = "sm:modlog";
const REPORT_KEY = "sm:reports";

// ---------- 保存 ----------
function load(key, def) {
  try {
    const v = world.getDynamicProperty(key);
    return typeof v === "string" ? JSON.parse(v) : def;
  } catch {
    return def;
  }
}
function save(key, v) {
  try {
    world.setDynamicProperty(key, JSON.stringify(v));
  } catch (e) {
    log("moderation save", e);
  }
}
const now = () => Date.now();
const lower = (n) => String(n).toLowerCase();

export function getBans() {
  const bans = load(BAN_KEY, {});
  // 期限切れは消す
  let changed = false;
  for (const [k, b] of Object.entries(bans)) {
    if (b.until && b.until < now()) {
      delete bans[k];
      changed = true;
    }
  }
  if (changed) save(BAN_KEY, bans);
  return bans;
}
function banOf(player) {
  const bans = getBans();
  return bans[lower(player.name)] ?? Object.values(bans).find((b) => b.id && b.id === player.id);
}

export function modLog(text) {
  const list = load(LOG_KEY, []);
  list.unshift({ at: now(), text });
  save(LOG_KEY, list.slice(0, 40));
  log("[mod]", text);
}
function tellAdmins(text) {
  for (const p of allPlayers()) if (isAdmin(p)) msg(p, `§c[管理] §r${text}`);
}

const DURATIONS = [
  ["1時間", 3600e3, "1h"],
  ["1日", 86400e3, "1d"],
  ["7日", 7 * 86400e3, "7d"],
  ["30日", 30 * 86400e3, "30d"],
  ["永久", 0, "perm"],
];
function fmtUntil(until) {
  if (!until) return "§c永久";
  const h = Math.max(0, Math.round((until - now()) / 3600e3));
  return h >= 48 ? `§eあと${Math.round(h / 24)}日` : `§eあと${h}時間`;
}
function fmtTime(t) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- BAN / キック ----------
function kickNow(name, reason) {
  const safe = String(name).replace(/"/g, "");
  const why = String(reason || "ルール違反").replace(/[\n\r"]/g, " ").slice(0, 80);
  cmd(dim(), `kick "${safe}" §c${why} §7/ 異議はこのワールドの管理者へ`);
}

export function ban(byName, name, ms, reason) {
  const bans = getBans();
  const target = allPlayers().find((p) => lower(p.name) === lower(name));
  bans[lower(name)] = { name: target?.name ?? name, id: target?.id, by: byName, reason: reason || "荒らし行為", at: now(), until: ms ? now() + ms : 0 };
  save(BAN_KEY, bans);
  modLog(`${byName} が ${name} を BAN（${ms ? DURATIONS.find((d) => d[1] === ms)?.[0] ?? "期間付き" : "永久"}）: ${reason || "荒らし行為"}`);
  tellAdmins(`§f${name} §7を BAN しました（${byName}）`);
  if (target) {
    title(target, "§4§lBAN されました", `§7${reason || "荒らし行為"}`, 60);
    system.runTimeout(() => valid(target) && kickNow(target.name, `BAN: ${reason || "荒らし行為"}`), 10);
  }
}
export function unban(byName, name) {
  const bans = getBans();
  const k = Object.keys(bans).find((n) => n === lower(name));
  if (!k) return false;
  delete bans[k];
  save(BAN_KEY, bans);
  modLog(`${byName} が ${name} の BAN を解除`);
  for (const p of allPlayers()) {
    if (lower(p.name) !== lower(name) || !session(p).jailed) continue;
    session(p).jailed = false;
    sendHome(p);
  }
  return true;
}
export function kick(byName, name, reason) {
  modLog(`${byName} が ${name} をキック: ${reason || "なし"}`);
  kickNow(name, reason || "管理者によるキック");
}

/** BAN されている人が残っていたら（ホストなどキックできない人）牢屋に閉じ込める */
const JAIL = { x: HUB.center.x + 0.5, y: HUB.floorY + 160, z: HUB.center.z + 0.5 };
export function isJailed(player) {
  return !!session(player).jailed;
}
function enforceBan(player) {
  const b = banOf(player);
  if (!b) return false;
  const s = session(player);
  if (!s.jailed) {
    s.jailed = true;
    kickNow(player.name, `BAN: ${b.reason}（${b.until ? fmtUntil(b.until).replace(/§./g, "") : "永久"}）`);
  }
  // キックされなかった場合の牢屋（空中で動けない）
  setGameMode(player, "spectator");
  teleport(player, JAIL);
  try {
    player.onScreenDisplay.setActionBar(`§4BAN されています §7(${b.reason}) §8| 異議はこのワールドの管理者へ`);
  } catch {
    /* ignore */
  }
  return true;
}

// ---------- 自動の対策 ----------
const BAD_ITEMS = new Set([
  "minecraft:tnt", "minecraft:tnt_minecart", "minecraft:flint_and_steel", "minecraft:fire_charge",
  "minecraft:lava_bucket", "minecraft:water_bucket", "minecraft:powder_snow_bucket", "minecraft:bucket",
  "minecraft:end_crystal", "minecraft:respawn_anchor", "minecraft:bed",
  "minecraft:command_block", "minecraft:chain_command_block", "minecraft:repeating_command_block", "minecraft:command_block_minecart",
  "minecraft:structure_block", "minecraft:structure_void", "minecraft:jigsaw", "minecraft:bedrock",
  "minecraft:border_block", "minecraft:allow", "minecraft:deny", "minecraft:moving_block", "minecraft:light_block",
  "minecraft:dragon_egg", "minecraft:wither_skeleton_skull",
  "minecraft:hopper", "minecraft:dispenser", "minecraft:dropper", "minecraft:piston", "minecraft:sticky_piston",
  "minecraft:lava", "minecraft:fire", "minecraft:soul_fire",
]);
// ※ barrier はゲームの「やめる」アイテムなので入れない
const isBadItem = (id) => BAD_ITEMS.has(id) || id.endsWith("_spawn_egg") || id.endsWith("_bed") || id.includes("command_block");

const BAD_ENTITIES = new Set([
  "minecraft:tnt", "minecraft:tnt_minecart", "minecraft:ender_crystal", "minecraft:wither", "minecraft:ender_dragon",
  "minecraft:wither_skull", "minecraft:wither_skull_dangerous", "minecraft:fireball", "minecraft:small_fireball",
  "minecraft:dragon_fireball", "minecraft:lightning_bolt", "minecraft:creeper", "minecraft:ghast", "minecraft:command_block_minecart",
  "minecraft:warden", "minecraft:evocation_fang", "minecraft:lingering_potion", "minecraft:splash_potion",
]);

const BAD_BLOCKS = /chest|barrel|shulker|hopper|dispenser|dropper|furnace|smoker|anvil|lever|button|repeater|comparator|command_block|structure|jigsaw|daylight|frame|lectern|crafter|bed$|respawn_anchor|tnt|cake|flower_pot|jukebox|beacon|brewing|enchanting|loom|grindstone|stonecutter|cartography|smithing|composter|cauldron|campfire|candle|sign/;

const strikes = new Map(); // playerId -> { n, at }
let sendHome = () => {};
/** BAN 解除・「Hub に送り返す」で使う（main.js から渡す） */
export function setSendHome(fn) {
  sendHome = fn;
}
function strike(player, what) {
  const st = strikes.get(player.id) ?? { n: 0, at: 0 };
  if (now() - st.at > 5 * 60e3) st.n = 0;
  st.n++;
  st.at = now();
  strikes.set(player.id, st);
  modLog(`自動: ${player.name} — ${what}（${st.n}回目）`);
  if (st.n >= 3) {
    tellAdmins(`§f${player.name} §7を自動キック（${what} を 3 回）`);
    strikes.delete(player.id);
    kickNow(player.name, "荒らし対策: 禁止されている操作をくり返しました");
  } else {
    msg(player, `§c⚠ ${what} は禁止されています §7(${st.n}/3 — 3回でキック)`);
    sound(player, "note.bass", 0.6);
    if (st.n === 2) tellAdmins(`§f${player.name} §7: ${what}（2回目）`);
  }
}

function scanInventory(player) {
  const c = container(player);
  if (!c) return;
  let found = null;
  for (let i = 0; i < c.size; i++) {
    let it;
    try {
      it = c.getItem(i);
    } catch {
      continue;
    }
    if (it && isBadItem(it.typeId)) {
      found = it.typeId.replace("minecraft:", "");
      try {
        c.setItem(i);
      } catch {
        /* ignore */
      }
    }
  }
  if (found) strike(player, `危ないアイテム（${found}）`);
}

function enforceMode(player, s, quiet) {
  let gm;
  try {
    gm = String(player.getGameMode?.() ?? "").toLowerCase();
  } catch {
    return;
  }
  if (!gm) return;
  const bad = gm === "creative" || gm === "survival" || (gm === "spectator" && s.mode === "hub");
  if (bad) {
    setGameMode(player, "adventure");
    if (gm !== "spectator" && !quiet) strike(player, `ゲームモードの変更（${gm}）`);
  }
  // 観戦中（スペクテイター）は飛ぶのが普通なので、飛行チェックはしない
  if (gm === "spectator") return;
  let flying = false;
  try {
    flying = player.isFlying;
  } catch {
    /* ignore */
  }
  if (flying) setGameMode(player, "adventure");
}

const hubDist = (loc) => Math.hypot(loc.x - HUB.center.x, loc.z - HUB.center.z);
const adminWas = new Map();
const calmUntil = new Map(); // 入った直後・admin が外れた直後はゲームモードの違反に数えない
let t = 0;
system.runInterval(() => {
  t += 10;
  for (const p of allPlayers()) {
    const s = session(p);
    if (t % 20 === 0 || s.jailed) {
      try {
        if (enforceBan(p)) continue;
      } catch {
        /* ignore */
      }
    }
    const admin = isAdmin(p);
    const was = adminWas.get(p.id);
    if (was !== undefined && was !== admin) {
      modLog(`${p.name} の admin タグが ${admin ? "付きました" : "外れました"}`);
      tellAdmins(`§f${p.name} §7の admin タグが ${admin ? "§a付きました" : "§c外れました"}`);
    }
    if (was === undefined || (was && !admin)) calmUntil.set(p.id, t + 200);
    adminWas.set(p.id, admin);
    if (admin) continue;
    try {
      enforceMode(p, s, t < (calmUntil.get(p.id) ?? 0));
      if (t % 20 === 0) scanInventory(p);
    } catch {
      /* ignore */
    }
    // フリーズ中
    if (s.frozen) {
      teleport(p, s.frozen);
      if (t % 40 === 0) p.onScreenDisplay?.setActionBar("§b§l❄ 管理者にフリーズされています");
    }
  }
  // Hub に落ちているアイテム・危ないエンティティを消す
  if (t % 20 === 0) {
    try {
      for (const e of dim().getEntities({ type: "minecraft:item", location: HUB.center, maxDistance: HUB.bound + 6 })) {
        if (hubDist(e.location) < HUB.bound + 6) e.remove();
      }
    } catch {
      /* ignore */
    }
  }
}, 10);

// ---- イベント（無いバージョンでも落ちないように ?. で付ける） ----
const before = world.beforeEvents;
before?.explosion?.subscribe((ev) => {
  ev.cancel = true;
});
before?.playerBreakBlock?.subscribe((ev) => {
  if (isAdmin(ev.player)) return;
  ev.cancel = true;
});
before?.playerPlaceBlock?.subscribe((ev) => {
  if (isAdmin(ev.player)) return;
  ev.cancel = true;
});
before?.playerInteractWithBlock?.subscribe((ev) => {
  const p = ev.player;
  if (isAdmin(p)) return;
  const id = ev.block?.typeId ?? "";
  const item = ev.itemStack?.typeId ?? "";
  if (BAD_BLOCKS.test(id.replace("minecraft:", "")) || (item && isBadItem(item))) {
    ev.cancel = true;
    if (item && isBadItem(item)) system.run(() => valid(p) && strike(p, `危ないアイテムの使用（${item.replace("minecraft:", "")}）`));
  }
});
before?.itemUse?.subscribe((ev) => {
  const p = ev.source;
  if (!p || isAdmin(p)) return;
  if (isBadItem(ev.itemStack?.typeId ?? "")) ev.cancel = true;
});
before?.playerInteractWithEntity?.subscribe((ev) => {
  const p = ev.player;
  if (isAdmin(p)) return;
  const id = ev.target?.typeId ?? "";
  if (/armor_stand|item_frame|painting|minecart|boat|chest_boat|villager|npc/.test(id) && !id.startsWith("soramatsuri:")) ev.cancel = true;
});
world.afterEvents.entitySpawn?.subscribe((ev) => {
  const e = ev.entity;
  try {
    if (e && BAD_ENTITIES.has(e.typeId)) {
      system.run(() => {
        try {
          e.remove();
        } catch {
          /* ignore */
        }
      });
    }
  } catch {
    /* ignore */
  }
});

// チャット連投（このバージョンで chatSend が使えるときだけ）
const chat = new Map();
world.afterEvents.chatSend?.subscribe((ev) => {
  const p = ev.sender;
  if (!p || isAdmin(p)) return;
  const list = (chat.get(p.id) ?? []).filter((x) => now() - x < 6000);
  list.push(now());
  chat.set(p.id, list);
  if (list.length === 6) msg(p, "§c⚠ チャットの連投はやめてね");
  if (list.length >= 10) {
    chat.delete(p.id);
    strike(p, "チャットの連投");
  }
});

world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const p = ev.player;
  system.runTimeout(() => {
    if (!valid(p)) return;
    const b = banOf(p);
    if (b) {
      modLog(`BAN 中の ${p.name} が入ろうとしたのでキック`);
      tellAdmins(`§fBAN 中の ${p.name} §7が入ろうとしました`);
      enforceBan(p);
    }
  }, 5);
});
world.afterEvents.playerLeave.subscribe((ev) => {
  adminWas.delete(ev.playerId);
  calmUntil.delete(ev.playerId);
  strikes.delete(ev.playerId);
  chat.delete(ev.playerId);
});

// ---------- コマンド（admin だけ） ----------
export function canModerate(ev) {
  const src = ev.sourceEntity;
  if (src?.typeId === "minecraft:player") return isAdmin(src);
  return ev.sourceType === "Server";
}
system.afterEvents.scriptEventReceive.subscribe((ev) => {
  if (!["sm:ban", "sm:unban", "sm:kick", "sm:bans", "sm:freeze", "sm:mod"].includes(ev.id)) return;
  const src = ev.sourceEntity?.typeId === "minecraft:player" ? ev.sourceEntity : null;
  const reply = (text) => (src ? msg(src, text) : log(text.replace(/§./g, "")));
  if (!canModerate(ev)) {
    if (src) msg(src, "§cこのコマンドは admin タグの人だけ使えます");
    return;
  }
  const by = src?.name ?? "サーバー";
  const args = (ev.message ?? "").trim().split(/\s+/).filter(Boolean);
  if (ev.id === "sm:mod") {
    if (src) adminMenu(src);
    return;
  }
  if (ev.id === "sm:bans") {
    const bans = Object.values(getBans());
    reply(bans.length ? `§cBAN 一覧 (${bans.length})\n` + bans.map((b) => `§f${b.name} §7${b.reason} ${fmtUntil(b.until)} §8by ${b.by}`).join("\n") : "§7BAN されている人はいません");
    return;
  }
  const name = (args[0] ?? "").replace(/^@/, "").replace(/"/g, "");
  if (!name) return reply("§c名前を入れてね（例: /scriptevent " + ev.id + " Steve）");
  if (ev.id === "sm:ban") {
    let ms = 0, rest = args.slice(1);
    const d = DURATIONS.find((x) => x[2] === rest[0]);
    if (d) {
      ms = d[1];
      rest = rest.slice(1);
    }
    if (src && lower(name) === lower(src.name)) return reply("§c自分は BAN できません");
    ban(by, name, ms, rest.join(" "));
    reply(`§a${name} を BAN しました`);
  } else if (ev.id === "sm:unban") {
    reply(unban(by, name) ? `§a${name} の BAN を解除しました` : `§7${name} は BAN されていません`);
  } else if (ev.id === "sm:kick") {
    kick(by, name, args.slice(1).join(" "));
    reply(`§a${name} をキックしました`);
  } else if (ev.id === "sm:freeze") {
    const p = allPlayers().find((q) => lower(q.name) === lower(name));
    if (!p) return reply("§cその人はオンラインにいません");
    toggleFreeze(by, p);
    reply(`§a${p.name} のフリーズを ${session(p).frozen ? "ON" : "OFF"} にしました`);
  }
});

function toggleFreeze(by, p) {
  const s = session(p);
  s.frozen = s.frozen ? null : { x: p.location.x, y: p.location.y, z: p.location.z };
  modLog(`${by} が ${p.name} のフリーズを ${s.frozen ? "ON" : "OFF"}`);
  msg(p, s.frozen ? "§b❄ 管理者にフリーズされました" : "§aフリーズが解除されました");
}

// ---------- フォーム ----------
async function show(player, form) {
  const s = session(player);
  if (s.formOpen) return { canceled: true };
  s.formOpen = true;
  try {
    for (let i = 0; i < 20; i++) {
      const r = await form.show(player);
      if (r.canceled && r.cancelationReason === "UserBusy") {
        await new Promise((res) => system.runTimeout(res, 10));
        continue;
      }
      return r;
    }
    return { canceled: true };
  } catch {
    return { canceled: true };
  } finally {
    s.formOpen = false;
  }
}
async function pick(player, ttl, body, items) {
  const f = new ActionFormData().title(ttl).body(body);
  for (const [label, icon] of items) f.button(label, icon);
  const r = await show(player, f);
  if (r.canceled || r.selection === undefined) return;
  return items[r.selection]?.[2]?.();
}

/** だれでも: 荒らしを通報 */
export async function reportMenu(player) {
  const list = allPlayers().filter((p) => p.id !== player.id);
  const names = list.map((p) => p.name);
  const f = new ModalFormData().title("§c§l荒らしを通報");
  f.dropdown(`§f荒らしをした人を選んでね\n§7（何をしたかを、このワールドの管理者にも伝えてね）`, names.length ? names : ["（ほかにだれもいません）"], 0);
  f.textField("§f何をしましたか？", "例: 建物をこわした / チャットで暴言", "");
  const r = await show(player, f);
  if (r.canceled || !r.formValues) return;
  const target = names[r.formValues[0]];
  const what = String(r.formValues[1] ?? "").trim().slice(0, 120);
  if (!target) return msg(player, "§7通報できる相手がいません");
  const reports = load(REPORT_KEY, []);
  reports.unshift({ at: now(), from: player.name, target, what: what || "（内容なし）" });
  save(REPORT_KEY, reports.slice(0, 30));
  tellAdmins(`§e通報: §f${target} §7← ${player.name}「${what || "内容なし"}」`);
  msg(player, `§a通報を受け付けました。§7このワールドの管理者にも伝えておくと安心です`);
  sound(player, "random.orb", 1);
}

/** admin だけ: 管理メニュー */
export async function adminMenu(player) {
  if (!isAdmin(player)) return msg(player, "§c管理メニューは admin タグの人だけ使えます");
  const bans = Object.values(getBans());
  const reports = load(REPORT_KEY, []);
  return pick(player, "§c§l管理メニュー", `§7オンライン ${allPlayers().length}人 / BAN ${bans.length}人 / 通報 ${reports.length}件\n `, [
    ["§f§lプレイヤー管理\n§r§7BAN・キック・フリーズ・TP", "textures/ui/FriendsIcon", () => playerList(player)],
    [`§c§lBAN 一覧・解除\n§r§7${bans.length}人`, "textures/ui/ErrorGlyph", () => banList(player)],
    [`§e§l通報一覧\n§r§7${reports.length}件`, "textures/ui/feedIcon", () => reportList(player)],
    ["§7§l操作ログ", "textures/ui/book_edit_default", () => logView(player)],
    ["§b§l名前で BAN\n§r§7オフラインの人も", "textures/ui/hammer_l", () => banByName(player)],
    ["§d§lBot の名前を変える\n§r§7試合に出てくる Bot の名前", "textures/ui/icon_setting", () => botNameForm(player)],
  ]);
}

/** Bot の名前（16 個まで）を変更。空欄は使わない */
async function botNameForm(player) {
  if (!isAdmin(player)) return;
  const cur = getBotNames();
  const f = new ModalFormData().title("§d§lBot の名前を変える");
  for (let i = 0; i < 16; i++) f.textField(`Bot ${i + 1} §8(空欄=使わない / 16文字まで)`, "名前", cur[i] ?? "");
  f.toggle("§c標準の名前に戻す", false);
  const r = await show(player, f);
  if (r.canceled || !r.formValues) return adminMenu(player);
  const vals = r.formValues;
  if (vals[16]) {
    setBotNames(null);
    msg(player, "§aBot の名前を標準に戻しました");
    modLog(`${player.name} が Bot名を標準に戻した`);
    return adminMenu(player);
  }
  const list = [...new Set(vals.slice(0, 16).map((v) => String(v ?? "").replace(/§./g, "").trim().slice(0, 16)).filter(Boolean))];
  if (!list.length) {
    msg(player, "§c名前が1つもありません。変更しませんでした");
    return adminMenu(player);
  }
  setBotNames(list);
  msg(player, `§aBot の名前を変更しました §7(${list.length}個): §f${list.join("§7, §f")}`);
  modLog(`${player.name} が Bot名を変更 (${list.length}個)`);
  return adminMenu(player);
}

async function playerList(player) {
  const list = allPlayers().filter((p) => p.id !== player.id);
  if (!list.length) return pick(player, "§f§lプレイヤー管理", "§7ほかにだれもいません", [["§7戻る", undefined, () => adminMenu(player)]]);
  return pick(player, "§f§lプレイヤー管理", "§7だれを管理しますか？\n ", [
    ...list.map((p) => [`§f${p.name}${isAdmin(p) ? " §c(admin)" : ""}${session(p).frozen ? " §b❄" : ""}\n§r§7${session(p).mode === "hub" ? "Hub" : "ゲーム中"}`, undefined, () => playerActions(player, p)]),
    ["§7戻る", undefined, () => adminMenu(player)],
  ]);
}

async function playerActions(player, target) {
  if (!valid(target)) return playerList(player);
  return pick(player, `§f§l${target.name}`, "§7どうしますか？\n ", [
    ["§4§lBAN する", "textures/ui/hammer_l", () => banForm(player, target.name)],
    ["§c§lキック", "textures/ui/cancel", async () => {
      const f = new ModalFormData().title(`§c${target.name} をキック`).textField("理由", "例: 暴言", "");
      const r = await show(player, f);
      if (r.canceled) return;
      kick(player.name, target.name, String(r.formValues?.[0] ?? ""));
      msg(player, `§a${target.name} をキックしました`);
    }],
    [`§b§lフリーズ ${session(target).frozen ? "解除" : ""}`, "textures/ui/freeze_heart", () => {
      toggleFreeze(player.name, target);
      return playerActions(player, target);
    }],
    ["§a§lその人のところへ TP", "textures/ui/move", () => teleport(player, target.location)],
    ["§e§lHub に送り返す", "textures/ui/icon_recipe_nature", () => {
      if (!valid(target)) return;
      sendHome(target);
      modLog(`${player.name} が ${target.name} を Hub へ送った`);
    }],
    ["§7戻る", undefined, () => playerList(player)],
  ]);
}

async function banForm(player, name) {
  const f = new ModalFormData().title(`§4${name} を BAN`);
  f.dropdown("期間", DURATIONS.map((d) => d[0]), 4);
  f.textField("理由（本人にも表示されます）", "例: 建物を壊した", "");
  const r = await show(player, f);
  if (r.canceled || !r.formValues) return;
  if (lower(name) === lower(player.name)) return msg(player, "§c自分は BAN できません");
  ban(player.name, name, DURATIONS[r.formValues[0]][1], String(r.formValues[1] ?? "").trim());
  msg(player, `§a${name} を BAN しました`);
}

async function banByName(player) {
  const f = new ModalFormData().title("§4名前で BAN").textField("プレイヤー名（正確に）", "Steve", "");
  const r = await show(player, f);
  const name = String(r.formValues?.[0] ?? "").trim().replace(/"/g, "");
  if (r.canceled || !name) return;
  return banForm(player, name);
}

async function banList(player) {
  const bans = Object.values(getBans());
  return pick(player, "§c§lBAN 一覧", bans.length ? "§7押すと解除できます\n " : "§7BAN されている人はいません", [
    ...bans.map((b) => [`§f${b.name} ${fmtUntil(b.until)}\n§r§7${b.reason} §8by ${b.by}`, undefined, () => {
      unban(player.name, b.name);
      msg(player, `§a${b.name} の BAN を解除しました`);
      return banList(player);
    }]),
    ["§7戻る", undefined, () => adminMenu(player)],
  ]);
}

async function reportList(player) {
  const reports = load(REPORT_KEY, []);
  const body = reports.length
    ? reports.slice(0, 15).map((r) => `§8${fmtTime(r.at)} §f${r.target} §7← ${r.from}\n §7「${r.what}」`).join("\n")
    : "§7通報はまだありません";
  return pick(player, "§e§l通報一覧", body + "\n ", [
    ["§c§l全部消す", "textures/ui/trash", () => {
      save(REPORT_KEY, []);
      return adminMenu(player);
    }],
    ["§7戻る", undefined, () => adminMenu(player)],
  ]);
}

async function logView(player) {
  const list = load(LOG_KEY, []);
  const body = list.length ? list.slice(0, 20).map((l) => `§8${fmtTime(l.at)} §7${l.text}`).join("\n") : "§7ログはまだありません";
  return pick(player, "§7§l操作ログ", body + "\n ", [["§7戻る", undefined, () => adminMenu(player)]]);
}
