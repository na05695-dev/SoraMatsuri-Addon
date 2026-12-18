// =============================================================
//  自作 UI（フォーム）
//  アイコンは RP の textures/ui/sm/*.png（すべて自作テクスチャ）
// =============================================================
import { levelLine } from "./progress.js";
import { system, world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { CHARS, DIFFICULTY, GAME_INFO, MAPS, PETS, VEHICLES, VEHICLE_SPEEDS, UI_THEMES } from "./config.js";
import { session, getCharId, setCharId, getStat, getPetId, setPetId, getThemeId, setThemeId, themeMark, getVehicleSpeed, setVehicleSpeed, getDoubleJump, setDoubleJump } from "./state.js";
import { applyHubNameTag } from "./hub.js";
import { manager } from "./manager.js";
import { clearHudCache } from "./hud.js";
import { mapBuilt } from "./maps.js";
import {
  rooms, roomOf, createRoom, joinRoom, leaveRoom, disbandRoom, kickFromRoom, transferHost, inviteToRoom,
  invitesFor, startRoom, findByCode, publicRooms, allPublicCS, rulesText, roomMembers, roomLabel, mapName,
  canActAlone, setInviteHandler, gatherParty,
} from "./rooms.js";
import {
  getParty, isLeader, partyInvite, pendingPartyInvites, partyAccept, partyDeny, partyLeave, partyKick,
  partyPromote, disbandParty, partyMembersOnline, partyTell, PARTY_MAX, friendsOf, friendRequestsTo,
  friendRequest, friendAccept, friendDeny, friendRemove, friendName,
} from "./social.js";
import { despawnPet, spawnVehicle, despawnVehicle, applyVehicleSpeed } from "./cosmetics.js";
import { title, sound, particle, msg, valid, allPlayers, teleport, isAdmin, actionbar } from "./util.js";
import { SECRETS, foundMask } from "./hubfun.js";
import { starLabel, startTour, stopTour, tpStar } from "./startour.js";
import { reportMenu, adminMenu } from "./moderation.js";
import { ctl, DEVICES, DEVICE_IDS, deviceOf, detectDevice, deviceChosen, setDevice, HUD_SIZES, HUD_POS, hudSize, setHudSize, hudPos, setHudPos } from "./controls.js";

const ICON = (n) => `textures/ui/sm/${n}`;
const TYPES = ["blockdrop", "tag", "murder", "spleef", "color", "paint", "koth", "sumo", "snowball", "hide", "daruma", "chairs", "bomb"];
const GAME_ICON = {
  blockdrop: ICON("icon_blockdrop"), tag: ICON("icon_tag"), murder: ICON("icon_murder"),
  spleef: "textures/items/diamond_shovel", color: ICON("icon_color"), paint: "textures/blocks/wool_colored_lime",
  koth: "textures/items/gold_helmet", sumo: "textures/items/stick", snowball: "textures/items/snowball", hide: ICON("icon_hide"),
  daruma: ICON("icon_daruma"), chairs: ICON("icon_chairs"), bomb: ICON("icon_bomb"),
};
const GAME_SHORT = {
  blockdrop: "§7降ってくるメテオをよけながら星を集めろ！",
  tag: "§7誰も脱落しない！ コインを奪い合う鬼ごっこ",
  murder: "§7だれも死なない推理ゲーム。眠らせる怪盗をつかまえろ",
  spleef: "§7雪玉で床を消して、相手を下に落とせ！",
  color: "§7色の場所をおぼえて、白くなった床から思い出せ！",
  paint: "§7歩いた床が自分の色に。たくさん塗った人の勝ち",
  koth: "§7丘のてっぺんに立ち続けてポイントをためろ",
  sumo: "§7殴るほどよく飛ぶ！ 土俵から押し出せ",
  snowball: "§7赤 vs 青のチーム戦。雪玉を当ててダウンさせろ",
  hide: "§7つかまった仲間は 缶をけって助けだせ！",
  daruma: "§7見られているときは 動いちゃダメ！",
  chairs: "§7音楽が止まったら いすに乗れ！",
  bomb: "§7ばくだんを殴って押しつけろ！",
};
const TIMES = [0, 120, 180, 240, 300, 420];
const TIME_NAMES = ["標準", "2分", "3分", "4分", "5分", "7分"];

const wait = (t) => new Promise((r) => system.runTimeout(r, t));

/** UserBusy（チャット中など）のときはリトライする */
async function show(player, form) {
  const s = session(player);
  if (s.formOpen) return { canceled: true };
  s.formOpen = true;
  try {
    for (let i = 0; i < 20; i++) {
      const r = await form.show(player);
      if (r.canceled && r.cancelationReason === "UserBusy") {
        await wait(10);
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
const header = (text, p) => `${themeMark(p)}§8§l«§r ${text} §8§l»`;
const inHub = (p) => valid(p) && session(p).mode === "hub";
function submit(f, text) {
  try {
    f.submitButton(text);
  } catch {
    /* 古い版では未対応 */
  }
}
/** 選択肢のメニュー。[label, icon, fn] の配列 */
async function menu(player, ttl, body, items) {
  const f = new ActionFormData().title(header(ttl, player)).body(ctl(player, body));
  for (const [label, icon] of items) f.button(ctl(player, label), icon);
  const r = await show(player, f);
  if (r.canceled || r.selection === undefined) return;
  return items[r.selection]?.[2]?.();
}
const others = (player, filter = () => true) => allPlayers().filter((p) => p.id !== player.id && filter(p));

// =============================================================
//  初参加ルール（JSON UI の専用画面: タイトルに "smrules" を入れる）
// =============================================================
const RULES_VER = 1;
const RULES_KEY = "sm:rules_ok";
const SERVER_RULES = [
  "§l☁ そらまつり ミニゲームへようこそ！§r",
  "空に浮かぶ島で、みんなでミニゲームを遊ぶサーバーです。",
  "はじめに、下のルールを読んでね。",
  "",
  "§l§4■ サーバーのルール§r",
  "§l1.§r 荒らし・暴言・いやがらせは禁止",
  "§l2.§r ほかの人のゲームや建築のじゃまをしない",
  "§l3.§r バグを見つけたら悪用しないで報告する",
  "§l4.§r 本名・住所・連絡先など個人情報を書かない",
  "§l5.§r 宣伝・スパム・チャットの連投は禁止",
  "§l6.§r 管理者(admin)の注意にはしたがう",
  "",
  "ルールを守らないと §4キック・BAN§r になることがあります。",
  "荒らしを見つけたら、このワールドの管理者に伝えるか、メニューの「荒らしを通報」からプレイヤーを報告してね。",
  "",
  "§l§2■ 遊び方§r",
  "・Hub の §l乗ってスタート§r のパッドに乗ると、そのゲームのメニューが開く",
  "・手に持っている §lメニュー§r から、全部のゲーム・パーティ・フレンド・設定",
  "・§lBotと遊ぶ§r: すぐに開始。マップ・人数・強さを選べる",
  "・§lリアル対戦§r: 仲間を待って開始（足りない分は Bot で自動追加もできる）",
  "・§lプライベートルーム§r: コードを教えて友だちだけで遊ぶ",
  "・ゲーム中に負けたら、§l真上を見続ける§r と Hub に戻れる",
  "・Hub には アスレチック・トランポリン・隠しスターがあるよ",
  "",
  "§7このルールはメニューの「サーバーのルール」からいつでも読めます。",
].join("\n");

export function rulesAccepted(player) {
  try {
    return Number(player.getDynamicProperty(RULES_KEY) ?? 0) >= RULES_VER;
  } catch {
    return true;
  }
}

/** ルール画面。first=true なら同意するまで（閉じても）また出す */
export async function rulesScreen(player, first = false) {
  for (let tries = 0; tries < 30 && valid(player); tries++) {
    const f = new ActionFormData()
      .title(`smrules${header("§lそらまつり サーバーのルール", player)}`)
      .body(SERVER_RULES)
      .button(first ? "§l✔ ルールを読んで同意する" : "§l✔ 閉じる");
    const r = await show(player, f);
    if (!r.canceled && r.selection === 0) {
      if (first) {
        try {
          player.setDynamicProperty(RULES_KEY, RULES_VER);
        } catch {
          /* ignore */
        }
        title(player, "§a§lありがとう！", "§7さっそく遊ぼう！", 40);
        sound(player, "random.levelup", 1.2);
        // 続けて機種を選んでもらう（操作の説明をその機種のボタンで出すため）
        if (!deviceChosen(player)) await deviceMenu(player, () => true, true);
      }
      return true;
    }
    if (!first) return false;
    // 閉じられたら少し待ってもう一度
    if (r.cancelationReason !== "UserBusy") actionbar(player, "§eルールを読んで「同意する」を押してね");
    await wait(60);
  }
  return false;
}

/** 同意していなければ先にルール画面を出す。同意済みなら true */
async function needRules(player) {
  if (rulesAccepted(player)) return true;
  return rulesScreen(player, true);
}

// =============================================================
//  メインメニュー
// =============================================================
export async function mainMenu(player) {
  if (!inHub(player)) return;
  if (!(await needRules(player))) return;
  const ch = CHARS[getCharId(player)];
  const party = getParty(player);
  const room = roomOf(player);
  const items = TYPES.map((t) => [`${GAME_INFO[t].name}\n§r${typeStatus(t)}`, GAME_ICON[t], () => gameMenu(player, t)]);
  items.push(
    [`§b§lプライベートルーム\n§r${invitesFor(player).length ? "§d招待が届いています！" : "§7作る・招待・コードで参加"}`, ICON("icon_cs"), () => csMenu(player)],
    [`§e§lパーティ\n§r${pendingPartyInvites(player).length ? "§d招待が届いています！" : party ? `§7${party.members.length}人で行動中` : "§7仲間と一緒に遊ぶ"}`, ICON("icon_party"), () => partyMenu(player)],
    [`§a§lフレンド\n§r${friendRequestsTo(player).length ? `§d申請が ${friendRequestsTo(player).length} 件届いています` : "§7申請・オンライン確認"}`, ICON("icon_friend"), () => friendMenu(player)],
    [`§d§lキャラクター\n§r§7いま: ${ch.color}${ch.name}`, ch.icon, () => charMenu(player)],
    ["§f§lペット / §c§l乗り物\n§r§7Hub でおでかけ", ICON("icon_pet"), () => cosmeticMenu(player)],
    ["§a§lプロフィール・戦績", ICON("icon_profile"), () => profile(player)],
    [`§6§lUI テーマ\n§r§7いま: ${UI_THEMES.find((t) => t.id === getThemeId(player))?.name ?? ""}`, `textures/ui/sm/th/${getThemeId(player)}_swatch`, () => themeMenu(player)],
    [`§7§l設定\n§r§7乗り物のスピード・二段ジャンプ`, ICON("icon_settings"), () => settingsMenu(player)],
    ["§f§lサーバーのルール\n§r§7遊び方・禁止されていること", ICON("icon_rules"), () => rulesScreen(player, false).then(() => mainMenu(player))],
  );
  items.push(["§c§l荒らしを通報\n§r§7荒らしをしたプレイヤーを報告", "textures/ui/ErrorGlyph", () => reportMenu(player)]);
  if (isAdmin(player)) items.push(["§4§l管理メニュー §r§c(admin)\n§r§7BAN・キック・フリーズ・通報一覧", "textures/ui/hammer_l", () => adminMenu(player)]);
  // admin だけ: 隠しスターの場所一覧・テレポート
  if (isAdmin(player)) items.push(["§e§l隠しスター §r§c(admin)\n§r§7場所の一覧・テレポート・全部めぐる", "textures/items/nether_star", () => starMenu(player)]);
  const body = `§fようこそ、${ch.color}${player.name}§f！\n` +
    (room ? `§7参加中: ${roomLabel(room)}\n` : "") +
    (party ? `§7パーティ: §e${party.members.length}人 ${isLeader(player) ? "(リーダー)" : ""}\n` : "") + " ";
  return menu(player, "§6§lMINIGAME HUB", body, items);
}

/** 設定（プレイヤーごとに保存。ワールドを抜けても残る）。テーマに合うようボタン式のメニューにしている */
export async function settingsMenu(player, back = () => mainMenu(player)) {
  const dj = getDoubleJump(player);
  const me = () => settingsMenu(player, back);
  return menu(player, "§7§l設定", "§7プレイヤーごとに保存されます\n ", [
    [`§a§l操作の表示（機種）\n§r§7いま: §f${DEVICES[deviceOf(player)].short}`, ICON("icon_settings"), () => deviceMenu(player, me)],
    [`§e§lパネル（HUD）の大きさ\n§r§7いま: §f${HUD_SIZES[hudSize(player)].name}`, ICON("icon_settings"), () => hudSizeMenu(player, me)],
    [`§e§lパネル（HUD）の位置\n§r§7いま: §f画面の${HUD_POS.find((p) => p.id === hudPos(player)).name} §8(押すと切りかえ)`, ICON("icon_settings"), () => {
      setHudPos(player, hudPos(player) === "r" ? "l" : "r");
      clearHudCache(player.id);
      sound(player, "random.click", 1.1);
      return me();
    }],
    [`§c§l乗り物のスピード\n§r§7いま: §f${VEHICLE_SPEEDS[getVehicleSpeed(player)].name}`, ICON("icon_vehicle"), () => speedMenu(player, () => settingsMenu(player, back))],
    [`§b§l二段ジャンプ ${dj ? "§aON" : "§cOFF"}\n§r§7Hub で空中でもう一度ジャンプ`, ICON("icon_settings"), () => {
      setDoubleJump(player, !dj);
      sound(player, "random.click", dj ? 0.8 : 1.2);
      msg(player, `§7二段ジャンプを ${dj ? "§cOFF" : "§aON"} §7にしました`);
      return settingsMenu(player, back);
    }],
    ["§7§l戻る", ICON("icon_back"), back],
  ]);
}

/** 機種の選択。操作の説明（ジャンプ・しゃがむ など）がその機種のボタン名になる */
export async function deviceMenu(player, done, first = false) {
  const cur = deviceChosen(player) ? deviceOf(player) : undefined;
  const guess = detectDevice(player);
  const items = DEVICE_IDS.map((id) => {
    const d = DEVICES[id];
    const mark = id === cur ? " §a✔" : !cur && id === guess ? " §e(たぶんこれ)" : "";
    return [`${id === cur ? "§a§l" : "§f§l"}${d.name}${mark}\n§r§7ジャンプ ${d.JUMP} / しゃがむ ${d.SNEAK} / 使う ${d.USE}`, ICON("icon_settings"), () => {
      setDevice(player, id);
      clearHudCache(player.id);
      sound(player, "random.orb", 1.2);
      msg(player, `§7操作の表示を §f${d.name} §7にしました（メニューの「設定」で変えられます）`);
      return done();
    }];
  });
  if (!first) items.push(["§7§l戻る", ICON("icon_back"), done]);
  const body = (first ? "§f遊んでいる機種を選んでね！\n" : "") +
    "§7ゲームの説明（乗り物の上昇・しゃがむ・アイテムを使う など）を、その機種のボタンで表示します。\n§8※ボタン配置を変えている人は、ゲームの設定に合わせて読みかえてね\n ";
  return menu(player, "§a§l操作の表示（機種）", body, items);
}

/** HUD（右のパネル）の大きさ。マイクラの「UI の大きさ」を大きくしている人は 小 がおすすめ */
async function hudSizeMenu(player, done) {
  const cur = hudSize(player);
  const items = [1, 2, 3, 0].map((i) => [`${i === cur ? "§a§l" : "§f§l"}${HUD_SIZES[i].name}${i === cur ? " §a✔" : ""}\n§r§7${HUD_SIZES[i].desc}`, ICON("icon_settings"), () => {
    setHudSize(player, i);
    clearHudCache(player.id);
    sound(player, "random.click", 1.1);
    return done();
  }]);
  items.push(["§7§l戻る", ICON("icon_back"), done]);
  return menu(player, "§e§lパネル（HUD）の大きさ", "§7マイクラの設定で UI を大きくしている人は「小」がおすすめ\n ", items);
}

async function speedMenu(player, done) {
  const cur = getVehicleSpeed(player);
  const items = VEHICLE_SPEEDS.map((v, i) => [
    `${i === cur ? "§a§l" : "§f§l"}${v.name}${i === cur ? " §a✔" : ""}\n§r§7${i === 2 ? "おすすめ" : i < 2 ? "のんびり走りたい人向け" : "スピード好き向け"}`,
    ICON("icon_vehicle"),
    () => {
      if (i !== cur) {
        setVehicleSpeed(player, i);
        applyVehicleSpeed(player);
        msg(player, `§7乗り物のスピードを §f${v.name} §7にしました`);
        sound(player, "random.orb", 1.2);
      }
      return done();
    },
  ]);
  items.push(["§7§l戻る", ICON("icon_back"), done]);
  return menu(player, "§c§l乗り物のスピード", "§7上昇・下降の速さも一緒に変わります\n ", items);
}

/** UI テーマの選択（ワールドを抜けても保存される） */
async function themeMenu(player) {
  const cur = getThemeId(player);
  const items = UI_THEMES.map((t) => [
    `${t.name}${t.id === cur ? " §a✔" : ""}\n§r§7${t.desc}`,
    `textures/ui/sm/th/${t.id}_swatch`,
    () => {
      setThemeId(player, t.id);
      clearHudCache(player.id);
      sound(player, "random.orb", 1.2);
      msg(player, `§7UI テーマを ${t.name} §7に変更しました`);
      return themeMenu(player);
    },
  ]);
  items.push(["§7もどる", ICON("icon_back"), () => mainMenu(player)]);
  return menu(player, "§6§lUI テーマ", "§7好きな色を選んでね。メニューと右側の HUD に反映されます。\n ", items);
}

function typeStatus(type) {
  const list = manager.instancesOf(type);
  const playing = list.filter((g) => g.state !== "idle").length;
  const lobby = publicRooms(type).length;
  const parts = [];
  parts.push(playing ? `§c${playing}試合中` : "§a空きあり");
  if (lobby) parts.push(`§e参加募集 ${lobby}件`);
  return parts.join(" §7| ");
}

// =============================================================
//  ゲームメニュー
// =============================================================
/** from: "hub"(メインメニューから) / "pad"(Hub の乗ってスタートから)。pad のときの「戻る」は閉じるだけ */
export async function gameMenu(player, type, from = "hub") {
  if (!inHub(player)) return;
  if (!(await needRules(player))) return;
  const info = GAME_INFO[type];
  const lobbies = publicRooms(type).filter((r) => r.members.length < info.max);
  const mine = roomOf(player);
  const maps = manager.instancesOf(type).map((g) => `  §f${g.map.name}: ${g.statusText()}`).join("\n");
  const items = [["§b§lBotと遊ぶ\n§r§7今すぐ開始・マップ/人数/強さを選ぶ", ICON("icon_bot"), () => botMenu(player, type)]];
  if (mine && mine.type === type) {
    items.push(["§7§l参加中のルーム\n§r§7" + (mine.kind === "cs" ? `ルーム ${mine.code}` : "リアル対戦ロビー"), ICON("icon_cs"), () => roomPanel(player)]);
  } else if (lobbies.length) {
    // 誰かがリアル対戦をしている → 「作成」の代わりに「このルールで参加する」
    for (const r of lobbies.slice(0, 3)) {
      items.push([`§a§lこのルールで参加する\n§r§7${mapName(type, r.rules.map)} / Bot${r.rules.bots} / ${r.members.length}人`, ICON("icon_real"), () => joinWithRules(player, r, from)]);
    }
  } else {
    items.push(["§a§lリアル対戦を作成\n§r§7ルールを決めて仲間を待つ", ICON("icon_real"), () => realMenu(player, type)]);
  }
  items.push(
    ["§3§l観戦する\n§r§7マップだけ見る・試合を見る", ICON("icon_spec"), () => specMenu(player, type, from)],
    ["§6§lルール説明\n§r§7遊び方をくわしく", ICON("icon_rules"), () => rules(player, type, from)],
    from === "pad" ? ["§7§l閉じる", ICON("icon_back"), () => {}] : ["§7§l戻る", ICON("icon_back"), () => mainMenu(player)],
  );
  let body = `${GAME_SHORT[type]}\n\n§fマップ:\n${maps}\n§f人数: §7${info.min}～${info.max}人 (Bot込み)\n`;
  if (lobbies.length) body += `\n§eリアル対戦の参加者を募集中！\n§7${rulesText(lobbies[0])}\n`;
  return menu(player, info.name, body + " ", items);
}

async function joinWithRules(player, room, from = "hub") {
  const f = new ActionFormData()
    .title(header(`${GAME_INFO[room.type].name} §r§7参加`, player))
    .body(`${roomLabel(room)}\n\n${rulesText(room)}\n\n§7参加者: §f${roomMembers(room).map((p) => p.name).join("§7, §f")}\n§7${room.instanceId ? "試合中です。途中参加できるゲームならすぐに、そうでなければ次の試合から参加します。" : "2人以上そろうと自動で開始します。"}\n `)
    .button("§a§lこのルールで参加する", ICON("icon_real"))
    .button("§7§l戻る", ICON("icon_back"));
  const r = await show(player, f);
  if (r.canceled) return;
  if (r.selection === 1) return gameMenu(player, room.type, from);
  if (inHub(player)) joinRoom(player, room, true);
}

function mapOptions(type) {
  return ["ランダム §8(完成したマップから)", ...MAPS[type].map((m) => (mapBuilt(m.id) ? m.name : `${m.name} §6(建築中)`))];
}
function mapIdFromIndex(type, i) {
  return i <= 0 ? "random" : MAPS[type][i - 1]?.id ?? "random";
}

async function botMenu(player, type) {
  if (!canActAlone(player)) return;
  const info = GAME_INFO[type];
  const maxBots = info.max - 1;
  const minBots = Math.max(1, info.min - 1);
  const def = Math.min(maxBots, Math.max(minBots, type === "murder" ? 5 : 5));
  const f = new ModalFormData().title(header(`${info.name} §r§7Bot対戦`, player));
  f.dropdown("マップ", mapOptions(type), 0);
  f.slider(`Bot の人数 §8(${minBots}～${maxBots})`, minBots, maxBots, 1, def);
  f.dropdown("Bot の強さ", DIFFICULTY.map((d) => d.name), 1);
  f.dropdown("制限時間", TIME_NAMES, 0);
  submit(f, "§a§lスタート！");
  const r = await show(player, f);
  if (r.canceled || !r.formValues || !inHub(player)) return;
  const [mapI, count, diff, timeI] = r.formValues.map(Number);
  if (manager.startBotGame(player, type, count, diff, mapIdFromIndex(type, mapI), TIMES[timeI] ?? 0) && isLeader(player)) {
    partyTell(getParty(player), "§eリーダーがBot対戦を開始しました。みんなで移動します！");
  }
}

async function ruleForm(player, type, ttl, cur = {}) {
  const info = GAME_INFO[type];
  const f = new ModalFormData().title(header(`${info.name} §r§7${ttl}`, player));
  const mapIdx = cur.map && cur.map !== "random" ? MAPS[type].findIndex((m) => m.id === cur.map) + 1 : 0;
  f.dropdown("マップ", mapOptions(type), mapIdx);
  f.slider("追加する Bot の数", 0, info.max - 2, 1, cur.bots ?? 0);
  f.dropdown("Bot の強さ", DIFFICULTY.map((d) => d.name), cur.diff ?? 1);
  f.dropdown("制限時間", TIME_NAMES, Math.max(0, TIMES.indexOf(cur.time ?? 0)));
  f.toggle(`人数が足りない分は Bot を自動で追加 §8(最低${info.min}人)\n§7オフ: 人がそろうまで始まらない / オン: 1人でも30秒で開始`, cur.fill ?? true);
  return f;
}
function readRules(type, vals) {
  const [mapI, bots, diff, timeI] = vals.slice(0, 4).map(Number);
  return { map: mapIdFromIndex(type, mapI), bots, diff, time: TIMES[timeI] ?? 0, fill: vals[4] === undefined ? true : !!vals[4] };
}

async function realMenu(player, type) {
  if (!canActAlone(player)) return;
  const f = await ruleForm(player, type, "リアル対戦を作成");
  submit(f, "§a§lロビーを作成");
  const r = await show(player, f);
  if (r.canceled || !r.formValues || !inHub(player)) return;
  // 作っている間に誰かが作っていたら、そちらに参加
  const exist = publicRooms(type).find((x) => x.kind === "lobby");
  if (exist) {
    msg(player, "§7ちょうど他の人がロビーを作ったので、そちらに参加します");
    joinRoom(player, exist, true);
    return;
  }
  const room = createRoom(player, "lobby", type, readRules(type, r.formValues), true);
  if (room) world.sendMessage(`§a★ ${player.name} が ${GAME_INFO[type].name} §aのリアル対戦を募集中！ §7(Hub のメニューから「このルールで参加する」)`);
}

async function specMenu(player, type, from = "hub") {
  const list = manager.instancesOf(type);
  const items = list.map((g) => [`§f§l${g.map.name}\n§r${g.statusText()}`, ICON("icon_map"), () => {
    if (!inHub(player)) return;
    manager.spectate(player, g.id);
    for (const m of gatherParty(player)) manager.spectate(m, g.id);
  }]);
  items.push(["§7§l戻る", ICON("icon_back"), () => gameMenu(player, type, from)]);
  return menu(player, `${GAME_INFO[type].name} §r§7観戦`, "§7見たいマップを選んでください。\n§7観戦中は §f真上を見続ける §7と Hub に戻れます。\n ", items);
}

async function rules(player, type, from = "hub") {
  const g = manager.instancesOf(type)[0];
  return menu(player, `${GAME_INFO[type].name} §r§7ルール`, g.rulesText() + "\n ", [
    ["§a§lこのゲームで遊ぶ", GAME_ICON[type], () => botMenu(player, type)],
    ["§7§l戻る", ICON("icon_back"), () => gameMenu(player, type, from)],
  ]);
}

// =============================================================
//  プライベートルーム (/cs)
// =============================================================
export async function csMenu(player) {
  if (!inHub(player)) return;
  if (roomOf(player)) return roomPanel(player);
  const inv = invitesFor(player);
  const pub = allPublicCS();
  const items = [
    ["§b§lプライベートルームを作る\n§r§7ゲームとルールを決めて招待", ICON("icon_cs"), () => csCreate(player)],
    ["§e§lコードで参加\n§r§75文字の参加コードを入力", ICON("icon_code"), () => csJoinCode(player)],
  ];
  for (const r of inv) items.push([`§d§l招待: §r${roomLabel(r)}`, ICON("icon_invite"), () => joinRoom(player, r, true)]);
  for (const r of pub.slice(0, 6)) items.push([`§f公開: ${roomLabel(r)}`, GAME_ICON[r.type], () => joinRoom(player, r, true)]);
  items.push(["§7§l戻る", ICON("icon_back"), () => mainMenu(player)]);
  return menu(player, "§b§lプライベートルーム", "§7自分だけのサーバーを作って、フレンドを招待して遊ぼう。\n§7ホストはルール・開始・キック・ホスト譲渡ができます。\n ", items);
}

async function csCreate(player) {
  const type = await menu(player, "§b§lルーム: ゲームを選ぶ", "§7どのゲームのルームを作りますか？\n ", TYPES.map((t) => [GAME_INFO[t].name, GAME_ICON[t], () => t]));
  if (!type) return;
  const f = await ruleForm(player, type, "プライベートルーム");
  f.toggle("公開サーバーにする §8(オフ=招待とコードのみ)", false);
  submit(f, "§b§l作成");
  const r = await show(player, f);
  if (r.canceled || !r.formValues || !inHub(player)) return;
  const vals = r.formValues;
  createRoom(player, "cs", type, readRules(type, vals.slice(0, 5)), !!vals[5]);
  return roomPanel(player);
}

async function csJoinCode(player) {
  const f = new ModalFormData().title(header("§e§lコードで参加", player));
  f.textField("参加コード", "例: AB3CD", "");
  submit(f, "§a§l参加");
  const r = await show(player, f);
  if (r.canceled || !r.formValues) return;
  const room = findByCode(r.formValues[0]);
  if (!room) {
    msg(player, "§cそのコードのサーバーは見つかりませんでした");
    sound(player, "note.bass", 0.6);
    return;
  }
  joinRoom(player, room, true);
}

/** 参加中ルームの操作パネル */
export async function roomPanel(player) {
  const room = roomOf(player);
  if (!room) return csMenu(player);
  const host = room.host === player.id;
  const members = roomMembers(room);
  const body = `${roomLabel(room)}\n§f参加コード: §e§l${room.code}\n§r${rulesText(room)}\n§f公開: ${room.isPublic ? "§aはい" : "§7いいえ(招待制)"}\n\n§fメンバー:\n` +
    members.map((p) => ` ${p.id === room.host ? "§6★" : "§7-"} §f${p.name} §7${manager.whereIs(p)}`).join("\n") + "\n ";
  const items = [];
  if (host || room.kind === "lobby") {
    if (!room.instanceId) items.push(["§a§l試合を開始\n§r§7今のメンバーで始める", ICON("icon_real"), () => startRoom(room, player)]);
  }
  if (host) {
    items.push(
      ["§b§lプレイヤーを招待\n§r§7オンラインのプレイヤー", ICON("icon_invite"), () => roomInvite(player)],
      ["§e§lルールを変更", ICON("icon_rules"), () => roomRules(player)],
      [`§f§l公開設定: ${room.isPublic ? "§a公開" : "§7招待制"}`, ICON("icon_map"), () => {
        room.isPublic = !room.isPublic;
        return roomPanel(player);
      }],
    );
    if (members.length > 1) {
      items.push(["§c§lメンバーをキック", ICON("icon_leave"), () => pickMember(player, room, "キックする人", (id) => kickFromRoom(player, id))]);
      items.push(["§6§lホストを譲る", ICON("icon_party"), () => pickMember(player, room, "新しいホスト", (id) => transferHost(player, id))]);
    }
    items.push(["§c§lサーバーを解散", ICON("icon_leave"), () => disbandRoom(room)]);
  } else if (room.kind === "cs") {
    items.push(["§b§lフレンドに教える\n§r§7コードをチャットに表示", ICON("icon_code"), () => msg(player, `§b参加コード: §e§l${room.code}`)]);
  }
  items.push(["§7§lルームから抜ける", ICON("icon_back"), () => leaveRoom(player)]);
  items.push(["§7§l閉じる", ICON("icon_back"), () => {}]);
  return menu(player, room.kind === "cs" ? "§b§lプライベートルーム" : "§a§lリアル対戦ロビー", body, items);
}

async function pickMember(player, room, what, fn) {
  const list = roomMembers(room).filter((p) => p.id !== player.id);
  const id = await menu(player, what, "§7選んでください\n ", list.map((p) => [`§f${p.name}`, ICON("icon_friend"), () => p.id]));
  if (id) fn(id);
}

async function roomInvite(player) {
  const room = roomOf(player);
  if (!room) return;
  const fr = new Set(friendsOf(player));
  const list = others(player, (p) => !room.members.includes(p.id)).sort((a, b) => Number(fr.has(b.id)) - Number(fr.has(a.id)));
  if (!list.length) {
    msg(player, "§7招待できるオンラインのプレイヤーがいません");
    return roomPanel(player);
  }
  const t = await menu(player, "§b§l招待する", "§7招待するプレイヤーを選んでください\n ", list.map((p) => [`${fr.has(p.id) ? "§a★ " : "§f"}${p.name}\n§r§7${manager.whereIs(p)}`, ICON("icon_invite"), () => p]));
  if (t && valid(t)) inviteToRoom(player, t);
  return roomPanel(player);
}

async function roomRules(player) {
  const room = roomOf(player);
  if (!room || room.host !== player.id) return;
  const f = await ruleForm(player, room.type, "ルール変更", room.rules);
  submit(f, "§a§l保存");
  const r = await show(player, f);
  if (r.canceled || !r.formValues) return roomPanel(player);
  room.rules = readRules(room.type, r.formValues);
  for (const p of roomMembers(room)) msg(p, `§b[ルーム] §fルールが変更されました: ${rulesText(room)}`);
  return roomPanel(player);
}

/** 招待を受けた人にポップアップ（Hub で手が空いていれば） */
// 招待はフォームを勝手に開かない（操作のじゃまになるので）。チャットと画面下の小さい表示だけ
setInviteHandler((target, room, host) => {
  msg(target, "§7メニュー → プライベートルーム から参加できます");
  actionbar(target, `§bルームの招待: §f${host.name} §7(メニュー → プライベートルーム)`);
});

// =============================================================
//  パーティ
// =============================================================
export async function partyMenu(player) {
  const party = getParty(player);
  const pend = pendingPartyInvites(player);
  const items = [];
  for (const p of pend) {
    const leader = world.getEntity(p.leader);
    items.push([`§d§l招待: ${leader?.name ?? "?"} のパーティ\n§r§7${p.members.length}人`, ICON("icon_invite"), () => partyInvitePopup(player, p)]);
  }
  let body;
  if (!party) {
    body = "§7パーティを組むと、リーダーがゲームに入ったときにメンバー全員が一緒に移動します。\n§7(メンバーは単独ではゲームに入れません)\n\n§fまずはプレイヤーを招待しよう！\n§7ヒント: Hub でメニュー（コンパス）を持ってプレイヤーを叩いても招待できます\n ";
    items.push(["§e§lプレイヤーを招待", ICON("icon_party"), () => partyInviteMenu(player)]);
  } else {
    const lead = party.leader === player.id;
    body = `§eパーティ §7(${party.members.length}/${PARTY_MAX})\n` +
      party.members.map((id) => {
        const p = world.getEntity(id);
        return ` ${id === party.leader ? "§6♛" : "§7-"} §f${p?.name ?? friendName(id)} §7${p ? manager.whereIs(p) : "オフライン"}`;
      }).join("\n") + "\n ";
    if (lead) {
      items.push(
        ["§e§lプレイヤーを招待", ICON("icon_party"), () => partyInviteMenu(player)],
        ["§b§lみんなを呼び寄せる\n§r§7Hub にいるメンバーを自分の所へ", ICON("icon_spec"), () => {
          for (const m of partyMembersOnline(player)) if (inHub(m)) teleport(m, player.location);
          partyTell(party, "§bリーダーがメンバーを呼び寄せました");
        }],
      );
      if (party.members.length > 1) {
        items.push(["§c§lメンバーをキック", ICON("icon_leave"), () => partyPick(player, "キックする人", (id) => partyKick(player, id))]);
        items.push(["§6§lリーダーを譲る", ICON("icon_party"), () => partyPick(player, "新しいリーダー", (id) => partyPromote(player, id))]);
      }
      items.push(["§c§lパーティを解散", ICON("icon_leave"), () => disbandParty(party, "リーダーが解散しました")]);
    } else {
      items.push(["§7§lパーティを抜ける", ICON("icon_leave"), () => partyLeave(player)]);
    }
    items.push(["§f§lパーティにメッセージ", ICON("icon_code"), () => partyChat(player)]);
  }
  items.push(["§7§l閉じる", ICON("icon_back"), () => {}]);
  return menu(player, "§e§lパーティ", body, items);
}

async function partyPick(player, what, fn) {
  const party = getParty(player);
  if (!party) return;
  const list = party.members.filter((id) => id !== player.id);
  const id = await menu(player, what, "§7選んでください\n ", list.map((id) => [`§f${world.getEntity(id)?.name ?? friendName(id)}`, ICON("icon_friend"), () => id]));
  if (id) fn(id);
}

async function partyInviteMenu(player) {
  const fr = new Set(friendsOf(player));
  const list = others(player, (p) => !getParty(p)).sort((a, b) => Number(fr.has(b.id)) - Number(fr.has(a.id)));
  if (!list.length) {
    msg(player, "§7招待できるプレイヤーがいません（全員が別のパーティにいます）");
    return;
  }
  const t = await menu(player, "§e§lパーティに招待", "§7招待するプレイヤーを選んでください\n ", list.map((p) => [`${fr.has(p.id) ? "§a★ " : "§f"}${p.name}\n§r§7${manager.whereIs(p)}`, ICON("icon_invite"), () => p]));
  if (t && valid(t)) partyInvite(player, t);
}

export async function partyInvitePopup(target, party) {
  if (!party || !valid(target) || session(target).formOpen) return;
  const leader = world.getEntity(party.leader);
  const f = new ActionFormData()
    .title(header("§e§lパーティの招待", target))
    .body(`§f${leader?.name ?? "?"} §7のパーティに招待されました。\n§7メンバー: §f${party.members.length}人\n\n§7参加すると、リーダーと一緒にゲームへ移動します。\n `)
    .button("§a§l参加する", ICON("icon_real"))
    .button("§c§l断る", ICON("icon_leave"))
    .button("§7あとで決める", ICON("icon_back"));
  const r = await show(target, f);
  if (r.canceled || r.selection === 2) return;
  if (r.selection === 0) partyAccept(target, party);
  else partyDeny(target, party);
}

async function partyChat(player) {
  const f = new ModalFormData().title(header("§e§lパーティメッセージ", player));
  f.textField("メッセージ", "みんなに送る", "");
  submit(f, "§a§l送信");
  const r = await show(player, f);
  const text = String(r.formValues?.[0] ?? "").trim().slice(0, 120);
  const party = getParty(player);
  if (r.canceled || !text || !party) return;
  for (const id of party.members) {
    const p = world.getEntity(id);
    if (p) msg(p, `§d[パーティ] §e${player.name}§7: §f${text}`);
  }
}

// =============================================================
//  フレンド
// =============================================================
export async function friendMenu(player) {
  const list = friendsOf(player);
  const reqs = friendRequestsTo(player);
  const online = new Map(allPlayers().map((p) => [p.id, p]));
  const sorted = [...list].sort((a, b) => Number(online.has(b)) - Number(online.has(a)));
  const items = [];
  for (const id of reqs) items.push([`§d§l申請: ${friendName(id)}\n§r§7タップで承認/拒否`, ICON("icon_invite"), () => friendRequestMenu(player, id)]);
  items.push(["§a§lフレンドを追加\n§r§7オンラインのプレイヤーに申請", ICON("icon_friend"), () => friendAddMenu(player)]);
  for (const id of sorted.slice(0, 30)) {
    const p = online.get(id);
    items.push([`${p ? "§a●" : "§7●"} §f${friendName(id)}\n§r${p ? manager.whereIs(p) : "§7オフライン"}`, ICON("icon_friend"), () => friendDetail(player, id)]);
  }
  items.push(["§7§l閉じる", ICON("icon_back"), () => {}]);
  const n = sorted.filter((id) => online.has(id)).length;
  return menu(player, "§a§lフレンド", `§fフレンド: §a${list.length}人 §7(オンライン ${n}人)\n§7ヒント: Hub でメニュー（コンパス）を持ってプレイヤーを叩いても申請できます\n `, items);
}

async function friendRequestMenu(player, id) {
  return menu(player, "§d§lフレンド申請", `§f${friendName(id)} §7からフレンド申請が届いています\n `, [
    ["§a§l承認する", ICON("icon_real"), () => friendAccept(player, id)],
    ["§c§l拒否する", ICON("icon_leave"), () => friendDeny(player, id)],
    ["§7§l戻る", ICON("icon_back"), () => friendMenu(player)],
  ]);
}

async function friendAddMenu(player) {
  const mine = new Set(friendsOf(player));
  const list = others(player, (p) => !mine.has(p.id));
  if (!list.length) {
    msg(player, "§7申請できるオンラインのプレイヤーがいません");
    return friendMenu(player);
  }
  const t = await menu(player, "§a§lフレンド申請", "§7申請するプレイヤーを選んでください\n ", list.map((p) => [`§f${p.name}`, ICON("icon_friend"), () => p]));
  if (t && valid(t)) friendRequest(player, t);
}

async function friendDetail(player, id) {
  const p = world.getEntity(id);
  const items = [];
  if (p) {
    items.push(["§e§lパーティに招待", ICON("icon_party"), async () => {
      partyInvite(player, p);
    }]);
    const room = roomOf(p);
    if (room && (room.kind === "lobby" || room.isPublic || room.invited.has(player.id) || room.host === id)) {
      items.push([`§b§lフレンドのルームに参加\n§r§7${roomLabel(room)}`, ICON("icon_cs"), () => inHub(player) && joinRoom(player, room, true)]);
    }
    if (roomOf(player) && roomOf(player).host === player.id) items.push(["§b§l自分のサーバーに招待", ICON("icon_invite"), () => inviteToRoom(player, p)]);
    const s = session(p);
    if (s.mode !== "hub" && s.game) items.push(["§3§l観戦しに行く", ICON("icon_spec"), () => inHub(player) && manager.spectate(player, s.game)]);
    if (inHub(p)) items.push(["§f§l会いに行く\n§r§7Hub でその人の所へ移動", ICON("icon_map"), () => inHub(player) && teleport(player, p.location)]);
  }
  items.push(["§c§lフレンドから削除", ICON("icon_leave"), () => friendRemove(player, id)]);
  items.push(["§7§l戻る", ICON("icon_back"), () => friendMenu(player)]);
  return menu(player, `§a§l${friendName(id)}`, `${p ? `§aオンライン §7| ${manager.whereIs(p)}` : "§7オフライン"}\n `, items);
}

// =============================================================
//  キャラクター
// =============================================================
export async function charMenu(player) {
  if (!inHub(player)) return;
  const cur = getCharId(player);
  const ids = Object.keys(CHARS);
  return menu(player, "§d§lキャラクター選択",
    "§7キャラごとに見た目の色・ハブのエフェクト・ゲーム内の小さな能力が変わります。\n§7(怪盗をさがせ！ では公平のため能力は無効)\n ",
    ids.map((id) => {
      const c = CHARS[id];
      return [`${id === cur ? "§2★ " : ""}${c.color}§l${c.name}\n§r§7${c.desc}`, c.icon, () => charDetail(player, id)];
    }));
}

async function charDetail(player, id) {
  const c = CHARS[id];
  return menu(player, `${c.color}§l${c.name}`, `${c.color}§l${c.name}\n§r§f${c.desc}\n\n§6§l能力§r\n§7${c.ability}\n `, [
    ["§a§lこのキャラにする", c.icon, () => {
      setCharId(player, id);
      applyHubNameTag(player);
      title(player, `${c.color}§l${c.name}`, "§7に決定！", 30);
      sound(player, "random.levelup", 1.2, 0.8);
      for (let i = 0; i < 6; i++) particle(c.particle, { x: player.location.x, y: player.location.y + 0.3 * i, z: player.location.z });
    }],
    ["§7§l戻る", ICON("icon_back"), () => charMenu(player)],
  ]);
}

// =============================================================
//  ペット / 乗り物
// =============================================================
/** Hub でメニュー(コンパス)を持ってプレイヤーを叩いたとき */
export async function playerActionMenu(player, target) {
  if (!valid(target)) return;
  return menu(player, `§e§l${target.name}`, "§7このプレイヤーに…\n ", [
    ["§e§lパーティに招待", ICON("icon_party"), () => {
      if (valid(target)) partyInvite(player, target);
    }],
    ["§a§lフレンド申請", ICON("icon_friend"), () => {
      if (valid(target)) friendRequest(player, target);
    }],
  ]);
}

export async function cosmeticMenu(player, from = "hub") {
  return menu(player, "§f§lペット / 乗り物", "§7Hub の中だけで使えるおしゃれ要素です\n ", [
    ["§f§lペット", ICON("icon_pet"), () => petMenu(player, from)],
    ["§c§l乗り物", ICON("icon_vehicle"), () => vehicleMenu(player, from)],
    from === "pad" ? ["§7§l閉じる", ICON("icon_back"), () => {}] : ["§7§l戻る", ICON("icon_back"), () => mainMenu(player)],
  ]);
}

export async function petMenu(player, from = "hub") {
  if (!inHub(player)) return;
  const cur = getPetId(player);
  const items = PETS.map((p) => [`${p.id === cur ? "§2★ " : ""}${p.name}\n§r§7${p.fly ? "ふわふわ飛ぶ" : "とことこ歩く"}`, ICON(p.icon), () => {
    setPetId(player, p.id);
    title(player, p.name, "§7がついてきます！", 30);
    sound(player, "random.pop", 1.2);
  }]);
  if (cur) items.push(["§7§lペットをしまう", ICON("icon_leave"), () => {
    setPetId(player, "");
    despawnPet(player.id);
  }]);
  items.push(["§7§l戻る", ICON("icon_back"), () => cosmeticMenu(player, from)]);
  return menu(player, "§f§lペット", "§7一緒にお散歩するペットを選ぼう（Hub のみ）\n ", items);
}

export async function vehicleMenu(player, from = "hub") {
  if (!inHub(player)) return;
  const items = VEHICLES.map((v) => [`${v.name}\n§r§7${v.desc}`, ICON(v.icon), () => inHub(player) && spawnVehicle(player, v.id)]);
  items.push([`§7§lスピード設定\n§r§7いま: §f${VEHICLE_SPEEDS[getVehicleSpeed(player)].name}`, ICON("icon_settings"), () => speedMenu(player, () => vehicleMenu(player))]);
  items.push(["§7§l乗り物をしまう", ICON("icon_leave"), () => despawnVehicle(player)]);
  items.push(["§7§l戻る", ICON("icon_back"), () => cosmeticMenu(player, from)]);
  return menu(player, "§c§l乗り物", "§7外周のレーストラックを走ってみよう！\n§7{MOVE} で移動 / 上を向いて {FWD} で上昇・下を向いて {FWD} で下降 / {SNEAK} で降りる\n§7降りると乗り物は消えます（メニューからいつでも出せます）\n ", items);
}

// =============================================================
//  プロフィール
// =============================================================
export async function profile(player) {
  const ch = CHARS[getCharId(player)];
  const g = (id, k) => getStat(player, id, k);
  const body = [
    `${ch.color}§l${player.name} §r§7(キャラ: ${ch.color}${ch.name}§7)`,
    levelLine(player),
    `§7フレンド: §a${friendsOf(player).length}人`,
    "",
    "§6§lメテオフォール",
    `  §f勝利 §e${g("blockdrop", "wins")} §7/ プレイ ${g("blockdrop", "plays")}`,
    "§6§lコイン強奪 鬼ごっこ",
    `  §f優勝 §e${g("tag", "wins")} §7/ プレイ ${g("tag", "plays")} §7| §f最高 §6${g("tag", "best")}枚`,
    "§5§l怪盗をさがせ！",
    `  §f勝利 §e${g("murder", "wins")} §7/ プレイ ${g("murder", "plays")} §7| §f怪盗で眠らせた数 §d${g("murder", "kills")}`,
    "§f§lその他のゲーム §r§7(勝利 / プレイ)",
    ...["spleef", "color", "paint", "koth", "sumo", "snowball", "hide", "daruma", "chairs", "bomb"].map((t) => `  ${GAME_INFO[t].short} §e${g(t, "wins")} §7/ ${g(t, "plays")}`),
    " ",
  ].join("\n");
  return menu(player, "§a§lプロフィール", body, [["§7§l閉じる", ICON("icon_back"), () => {}]]);
}

// =============================================================
//  ゲーム中の退出確認
// =============================================================
export async function leaveConfirm(player) {
  const s = session(player);
  if (s.mode !== "play") return;
  const g = manager.instance(s.game);
  let warn = "§7試合を途中で抜けると、この試合の記録は残りません。";
  if (g?.type === "tag") warn = "§c今抜けると集めたコインはすべて失われます！\n§e逆転要素がたくさんあるので最後まで粘ってみよう！";
  const r = await show(player, new ActionFormData()
    .title(header("§c§lHub へ戻る？", player))
    .body(`${g?.name ?? ""}\n\n${warn}\n `)
    .button("§a§l試合を続ける", ICON("icon_real"))
    .button("§c§lHub へ戻る", ICON("icon_leave")));
  if (r.canceled || r.selection !== 1) return;
  if (session(player).mode === "play") manager.quit(player, true);
}

/** /scriptevent sm:ui で各画面を直接開く（確認用） */
// ---------- 隠しスター一覧（admin 用。/scriptevent sm:stars） ----------
export function starMenu(player) {
  const mask = foundMask(player);
  const touring = !!session(player).starTour;
  const found = SECRETS.filter((_, i) => mask & (1 << i)).length;
  const items = [
    ["§l▶ 全部めぐる\n§r§75秒ごとに次のスターへテレポート（そのあいだ動ける）", ICON("icon_map"), () => startTour(player, 0)],
    ...(touring ? [["§l■ めぐるのをやめる\n§r§7元の場所に戻る", ICON("icon_leave"), () => stopTour(player)]] : []),
    ...SECRETS.map((p, i) => [
      `${starLabel(i)}\n${mask & (1 << i) ? "§2✔ 見つけた" : "§8未発見"} §7(${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)})`,
      mask & (1 << i) ? "textures/items/nether_star" : "textures/items/firework_star",
      () => tpStar(player, i),
    ]),
  ];
  return menu(player, "§e隠しスター", `§f押したスターの近くへテレポートします（スターに触れれば獲得できます）\n§7見つけた数: §e${found}/${SECRETS.length}`, items);
}

export function openUiForTest(player, what) {
  if (what === "stars") return starMenu(player);
  if (what === "settings") return settingsMenu(player);
  if (what === "code") return csJoinCode(player);
  return mainMenu(player);
}
