// =============================================================
//  そらまつり ミニゲーム  エントリーポイント
// =============================================================
import { world, system } from "@minecraft/server";
import { APPLY_GAMERULES, HUB, PADS, CHARS, PICK, PETS, MAP_BY_ID, MAPS } from "./config.js";
const MAPS_TOTAL = Object.values(MAPS).reduce((n, a) => n + a.length, 0);
import { session, getCharId, getPetId, getDoubleJump } from "./state.js";
import { AREAS, SPOTS, L } from "./hublayout.js";
import { sendToHub, hubEffects, ITEMS, giveHubItems, giveParkourItems, applyHubNameTag } from "./hub.js";
import { setHud, LINE } from "./hud.js";
import { manager } from "./manager.js";
import {
  mainMenu, gameMenu, charMenu, profile, leaveConfirm, csMenu, partyMenu, friendMenu, petMenu, vehicleMenu,
  cosmeticMenu, playerActionMenu, openUiForTest, rulesAccepted, rulesScreen,
} from "./ui.js";
import { buildHubOnly, hubUpToDate, setupTickingAreas, tickMapBuilder, onMapBuilt, invalidateMaps, unbuiltMaps, setExtraBuilder } from "./maps.js";
import { spawnPickup } from "./pickups.js";
import { tickParkour, parkourLine, hubAmbience, quitParkour } from "./parkour.js";
import { hubFunGlobal, hubFunPlayer, hubFunLines } from "./hubfun.js";
import { trickTexts } from "./hubtricks.js";
import { islandAt, islandTexts } from "./hubislands.js";
import { migrateWorld, migratePlayer } from "./migrate.js";
import { isJailed, setSendHome, canModerate } from "./moderation.js";
import { starCommand } from "./startour.js";
import { levelLine, setLevelUpHook } from "./progress.js";
import { tickPets, tickVehicles, tickVehicleFlight, despawnPet, despawnVehicle, cleanStrayCosmetics, spawnVehicle } from "./cosmetics.js";
import { getParty, partyInvite, friendRequest, announceLogin } from "./social.js";
import { roomStatusLine } from "./rooms.js";
import * as build from "./builder.js";
import {
  dim, cmd, valid, allPlayers, teleport, particle, msg, later, log, isLoaded, effect, heldItem, clearInventory, sound, isAdmin, setGameMode, actionbar } from "./util.js";

let mapsReady = false;
let texts = [];
let icons = [];
let tick = 0;
let hubCounter = 0;
/** Hub にいる人の前回の admin 状態（タグを付け外ししたらすぐゲームモードを切り替える） */
const adminWas = new Map();
const KIND_BY_VARIANT = Object.fromEntries(Object.entries(PICK).map(([k, v]) => [v, k]));

// ---------- 浮かぶ文字とパッドのアイコン ----------
function textDefs() {
  const { x: cx, y, z: cz } = HUB.center;
  const defs = [
    { loc: { x: cx + 0.5, y: y + 8, z: cz + 0.5 }, text: "§6§l★ MINIGAME HUB ★\n§r§fパッドに乗る or コンパスでゲームを選択" },
    { loc: { x: HUB.spawn.x, y: y + 4.2, z: HUB.spawn.z }, text: "§b§lSPAWN\n§r§7ようこそ！ 外側にはトリックがいっぱい" },
    ...trickTexts(),
    ...islandTexts(),
    { loc: { x: cx + L.trackMid, y: y + 3, z: cz + 0.5 }, text: "§c§lレーストラック\n§r§7乗り物(サドル)で一周してみよう" },
    ...Object.values(AREAS).map((a) => ({ loc: { x: a.x + 0.5, y: y + (a === AREAS.tower ? 20 : a === AREAS.stage ? 10.5 : 4), z: a.z + 0.5 }, text: `§l${a.name}` })),
    ...Object.values(SPOTS).map((a) => ({ loc: { x: a.x + 0.5, y: y + (a === SPOTS.lighthouse ? 27 : a === SPOTS.wheel ? 18 : a === SPOTS.crystal ? 8.5 : a === SPOTS.onsen ? 7.5 : 5), z: a.z + 0.5 }, text: `§l${a.name}` })),
  ];
  for (const p of PADS) defs.push({ loc: { x: cx + p.x + 0.5, y: y + 3.6, z: cz + p.z + 0.5 }, text: p.label });
  return defs;
}

function ensureHubDecor() {
  if (!mapsReady || !isLoaded(HUB.center.x, HUB.center.y, HUB.center.z)) return;
  if (!(texts.length && texts.every((t) => valid(t)))) {
    try {
      for (const e of dim().getEntities({ type: "soramatsuri:text" })) e.remove();
    } catch {
      /* ignore */
    }
    texts = [];
    for (const d of textDefs()) {
      try {
        const e = dim().spawnEntity("soramatsuri:text", d.loc);
        e.nameTag = d.text;
        texts.push(e);
      } catch {
        /* ignore */
      }
    }
  }
  if (!(icons.length && icons.every((t) => valid(t)))) {
    try {
      for (const e of dim().getEntities({ type: "soramatsuri:pickup", tags: ["sm:hubicon"] })) e.remove();
    } catch {
      /* ignore */
    }
    icons = [];
    for (const p of PADS) {
      const e = spawnPickup(KIND_BY_VARIANT[p.icon] ?? "star", { x: HUB.center.x + p.x + 0.5, y: HUB.center.y + 6.9, z: HUB.center.z + p.z + 0.5 });
      if (e) {
        e.addTag("sm:hubicon");
        icons.push(e);
      }
    }
  }
}

// ---------- 初期化 ----------
function init() {
  const d = dim();
  migrateWorld();
  for (const pl of allPlayers()) migratePlayer(pl);
  if (APPLY_GAMERULES) {
    for (const c of [
      "gamerule keepinventory true",
      "gamerule doimmediaterespawn true",
      "gamerule domobspawning false",
      "gamerule dodaylightcycle false",
      "gamerule doweathercycle false",
      "gamerule showdeathmessages false",
      "gamerule mobgriefing false",
      "gamerule pvp true",
      "gamerule sendcommandfeedback false", // 「ゲームモードを〜にしました」などを出さない
      "gamerule commandblockoutput false",
      "gamerule tntexplodes false",
      "gamerule dofiretick false",
      "gamerule showtags false",
      "time set 6000",
      "weather clear",
      `setworldspawn ${Math.floor(HUB.spawn.x)} ${HUB.spawn.y} ${Math.floor(HUB.spawn.z)}`,
    ]) cmd(d, c);
  }
  setupTickingAreas();
  if (!hubUpToDate()) {
    log("building hub...");
    buildHubOnly(onMapsReady);
  } else {
    onMapsReady();
  }
  // /reload 等でスクリプトだけ再起動した場合も全員をリセット
  for (const pl of allPlayers()) sendToHub(pl, { silent: true, keepRoom: false });
  cleanStrayCosmetics();
}

function onMapsReady() {
  mapsReady = true;
  const left = unbuiltMaps().length;
  if (left) world.sendMessage(`§7[そらまつり] §eマップ ${left}個 §7を裏で建築中… 完成したものから遊べます`);
  later(20, () => {
    ensureHubDecor();
    for (const pl of allPlayers()) if (session(pl).mode === "hub") teleport(pl, HUB.spawn, HUB.look);
  });
}

// 観戦者が見られるよう、メテオフォール の床もマップと一緒に作っておく
for (const t of ["blockdrop", "spleef", "color", "paint", "koth", "sumo", "chairs", "bomb"]) {
  setExtraBuilder(t, (m) => {
    const g = manager.instance(m.id);
    if (g && g.state === "idle") g.prepare(() => {});
  });
}

// 1 つずつチャットに出すとうるさいので、途中経過は HUD に出して、全部できたときだけ知らせる
onMapBuilt(() => {
  if (!unbuiltMaps().length) world.sendMessage("§7[そらまつり] §a✔ 全マップ完成！ §7どのマップでも遊べます");
});
setLevelUpHook((pl) => {
  if (session(pl).mode === "hub") applyHubNameTag(pl);
});

later(40, () => {
  try {
    init();
  } catch (e) {
    // 起動に失敗したときはチャットに出す（コンテンツログを開かなくても原因がわかるように）
    log("init failed", e, e?.stack);
    world.sendMessage(`§c[そらまつり] 起動エラー: ${e}\n§7${String(e?.stack ?? "").slice(0, 300)}`);
  }
});

// ---------- 参加 / 離脱 ----------
world.afterEvents.playerSpawn.subscribe((ev) => {
  const player = ev.player;
  if (ev.initialSpawn) {
    migratePlayer(player);
    // 再参加・初参加: タグ・アイテム・場所をすべてリセットして Hub へ
    later(10, () => {
      if (!valid(player)) return;
      sendToHub(player, { keepRoom: false });
      msg(player, "§b§l☁ そらまつりへようこそ！ §r§7コンパスかパッドでゲームを選んでね");
      announceLogin(player);
      // 初参加（またはルールが更新された）ときはルール画面を出す
      if (!rulesAccepted(player)) later(40, () => valid(player) && !rulesAccepted(player) && rulesScreen(player, true));
    });
  } else {
    later(2, () => valid(player) && manager.handleRespawn(player));
  }
});

world.afterEvents.playerLeave.subscribe((ev) => {
  manager.handleLeave(ev.playerId);
  despawnPet(ev.playerId);
  despawnVehicle(ev.playerId);
});

// ---------- アスレチック中の持ち物 ----------
/** タイマーが動いている間は「やめる」アイテムだけ、それ以外は Hub のアイテム */
function syncHubItems(pl, s, admin = false) {
  const want = s.pk ? "pk" : "hub";
  if ((s.items ?? "hub") === want) return;
  s.items = want;
  try {
    if (want === "pk") giveParkourItems(pl, admin);
    else {
      if (!admin) clearInventory(pl);
      giveHubItems(pl);
    }
  } catch (e) {
    log("items", e);
  }
}

// ---------- アイテム使用 ----------
const HUB_ITEMS = {
  [ITEMS.menu]: mainMenu,
  [ITEMS.char]: charMenu,
  [ITEMS.cs]: csMenu,
  [ITEMS.party]: partyMenu,
  [ITEMS.friend]: friendMenu,
  [ITEMS.pet]: petMenu,
  [ITEMS.vehicle]: cosmeticMenu,
  [ITEMS.profile]: profile,
};
world.afterEvents.itemUse.subscribe((ev) => {
  const player = ev.source;
  const item = ev.itemStack;
  if (!player || player.typeId !== "minecraft:player" || !item) return;
  const s = session(player);
  if (s.mode === "hub") {
    if (item.typeId === ITEMS.pkQuit) {
      quitParkour(player, s);
      syncHubItems(player, s);
      return;
    }
    if (s.pk) return; // アスレチック中はメニューを開かない
    HUB_ITEMS[item.typeId]?.(player);
    return;
  }
  if (s.mode === "play") {
    if (item.typeId === ITEMS.leave) {
      leaveConfirm(player);
      return;
    }
    const g = manager.instance(s.game);
    if (g && g.state === "running") g.onItemUse(player, item);
  }
});

// ---------- 攻撃・飛び道具 ----------
world.afterEvents.entityHitEntity.subscribe((ev) => {
  const a = ev.damagingEntity, v = ev.hitEntity;
  if (!a || !v) return;
  // Hub: パーティ/フレンドのアイテムでプレイヤーを叩くと招待/申請
  if (a.typeId === "minecraft:player" && v.typeId === "minecraft:player" && session(a).mode === "hub" && session(v).mode === "hub") {
    const held = heldItem(a)?.typeId;
    if (held === ITEMS.menu) playerActionMenu(a, v);
    else if (held === ITEMS.party) {
      partyInvite(a, v);
    } else if (held === ITEMS.friend) friendRequest(a, v);
    return;
  }
  for (const g of manager.instances.values()) {
    if (g.state !== "running") continue;
    if (g.partOf(a) || g.partOf(v)) {
      try {
        g.onHit(a, v);
      } catch (e) {
        log("onHit", e);
      }
    }
  }
});

world.afterEvents.projectileHitEntity.subscribe((ev) => {
  let hit;
  try {
    hit = ev.getEntityHit()?.entity;
  } catch {
    return;
  }
  const src = ev.source;
  if (!hit || !src) return;
  for (const g of manager.instances.values()) {
    if (g.state !== "running" || !g.partOf(src)) continue;
    try {
      g.onProjectileHit(src, ev.projectile, hit);
    } catch (e) {
      log("onProjectileHit", e);
    }
  }
});

world.afterEvents.projectileHitBlock.subscribe((ev) => {
  for (const g of manager.instances.values()) {
    if (g.state !== "running") continue;
    try {
      g.onProjectileHitBlock(ev.projectile, ev);
    } catch {
      /* ignore */
    }
  }
});

// 床を殴る（スプリーフ）
world.afterEvents.entityHitBlock?.subscribe((ev) => {
  const pl = ev.damagingEntity;
  if (!pl || pl.typeId !== "minecraft:player" || session(pl).mode !== "play") return;
  const g = manager.instance(session(pl).game);
  if (!g || g.state !== "running" || !g.onHitBlock) return;
  try {
    g.onHitBlock(pl, ev.hitBlock);
  } catch {
    /* ignore */
  }
});

// ---------- 管理コマンド (/scriptevent) ----------
setSendHome((p) => manager.quit(p, true));

system.afterEvents.scriptEventReceive.subscribe((ev) => {
  // マップの作り直し・全員リセットは admin だけ
  if ((ev.id === "sm:rebuild" || ev.id === "sm:reset") && !canModerate(ev)) {
    if (ev.sourceEntity?.typeId === "minecraft:player") msg(ev.sourceEntity, "§cこのコマンドは admin タグの人だけ使えます");
    return;
  }
  if (ev.id === "sm:rebuild") {
    mapsReady = false;
    invalidateMaps();
    world.setDynamicProperty("sm:mapver", 0);
    buildHubOnly(onMapsReady);
    world.sendMessage("§eマップを再建築します…");
  } else if (ev.id === "sm:reset") {
    manager.resetAll();
  } else if (ev.id === "sm:hub" && ev.sourceEntity?.typeId === "minecraft:player") {
    manager.quit(ev.sourceEntity, true);
  } else if (ev.id === "sm:veh" && ev.sourceEntity?.typeId === "minecraft:player") {
    // /scriptevent sm:veh <乗り物の id>（kart, hover, ufo, duck, rocket, carpet, cloud, broom）
    spawnVehicle(ev.sourceEntity, ev.message.trim());
  } else if (ev.id === "sm:ui" && ev.sourceEntity?.typeId === "minecraft:player") {
    // /scriptevent sm:ui [settings|code|menu]（メニューの見た目の確認用）
    openUiForTest(ev.sourceEntity, ev.message.trim());
  } else if (ev.id === "sm:stars" && ev.sourceEntity?.typeId === "minecraft:player") {
    // /scriptevent sm:stars [list | <ID> | tour [ID] | stop]（admin 用の隠しスター一覧・テレポート）
    starCommand(ev.sourceEntity, ev.message ?? "", (p) => openUiForTest(p, "stars"));
  }
});

// ---------- 毎 tick ----------
// いつでも昼（だれかが時間やゲームルールを変えても 10 秒ごとに戻す）
system.runInterval(() => {
  if (!APPLY_GAMERULES) return;
  try {
    const t = world.getTimeOfDay();
    if (Math.abs(t - 6000) > 100) {
      cmd(dim(), "gamerule dodaylightcycle false");
      world.setTimeOfDay(6000);
    }
  } catch {
    cmd(dim(), "gamerule dodaylightcycle false");
    cmd(dim(), "time set 6000");
  }
}, 200);

system.runInterval(() => {
  tick++;
  try {
    manager.tick();
  } catch (e) {
    log("manager.tick", e, e?.stack);
  }
  if (!mapsReady) return;
  try {
    tickDoubleJump(tick);
  } catch (e) {
    if (tick % 200 === 0) log("djump", e);
  }
  try {
    tickPets(allPlayers().filter((p) => session(p).mode === "hub"), tick);
    tickVehicleFlight();
  } catch (e) {
    if (tick % 200 === 0) log("pets", e);
  }
}, 1);

// ---------- Hub の二段ジャンプ（空中でもう一度ジャンプ） ----------
function tickDoubleJump(t) {
  for (const pl of allPlayers()) {
    const s = session(pl);
    if (s.mode !== "hub") continue;
    let j = false, ground = true;
    try {
      j = !!pl.isJumping;
      ground = !!pl.isOnGround;
    } catch {
      continue;
    }
    if (ground) {
      s.djUsed = false;
      s.airT = 0;
    } else s.airT = (s.airT ?? 0) + 1;
    // アスレチックのタイム計測中・乗り物の上では使えない
    // admin はクリエイティブの飛行（ジャンプ 2 回）とぶつかるので使わない
    const blocked = (s.pk) || isRiding(pl) || !getDoubleJump(pl) || isAdmin(pl);
    if (j && !s.djWas && !ground && !s.djUsed && s.airT > 3 && !blocked) {
      s.djUsed = true;
      let v = { x: 0, z: 0 };
      try {
        v = pl.getViewDirection();
      } catch {
        /* ignore */
      }
      const h = Math.hypot(v.x, v.z) || 1;
      try {
        pl.applyKnockback(v.x / h, v.z / h, 0.7, 0.62);
      } catch {
        /* ignore */
      }
      sound(pl, "mob.bat.takeoff", 1.3, 0.5);
      particle("minecraft:knockback_roar_particle", pl.location);
    }
    s.djWas = j;
  }
  void t;
}

function isRiding(pl) {
  try {
    return !!pl.getComponent("minecraft:riding")?.entityRidingOn;
  } catch {
    return false;
  }
}

function hubHud(pl) {
  const ch = CHARS[getCharId(pl)];
  const pet = PETS.find((p) => p.id === getPetId(pl));
  const party = getParty(pl);
  const lines = ["§6§l★ MINIGAME HUB ★", LINE, levelLine(pl), `§fキャラ ${ch.color}${ch.name}`];
  if (pet) lines.push(`§fペット ${pet.name}`);
  if (party) lines.push(`§eパーティ ${party.members.length}人${party.leader === pl.id ? " §6♛" : ""}`);
  const rs = roomStatusLine(pl);
  if (rs) lines.push(LINE, rs);
  const pk = parkourLine(session(pl), hubCounter);
  lines.push(LINE, ...hubFunLines(pl, session(pl), hubCounter));
  if (pk) lines.push(pk);
  const left = unbuiltMaps().length;
  if (left) lines.push(LINE, `§eマップ建築中 §f${MAPS_TOTAL - left}/${MAPS_TOTAL}`);
  lines.push(LINE, `§7オンライン ${allPlayers().length}人`);
  lines.push(LINE, "§c§l荒らしを見つけたら", "§fこのワールドの管理者に伝えるか", "§fメニューの「荒らしを通報」から報告してね");
  return lines;
}

// ---------- Hub の処理 ----------
system.runInterval(() => {
  const now = (hubCounter += 5);
  for (const pl of allPlayers()) {
    const s = session(pl);
    if (s.mode !== "hub" || isJailed(pl)) continue;
    const loc = pl.location;

    if (!mapsReady) {
      effect(pl, "slow_falling", 40, 0);
      effect(pl, "resistance", 40, 255);
      if (loc.y < HUB.center.y - 1) teleport(pl, { ...HUB.spawn, y: HUB.spawn.y + 2 });
      setHud(pl, ["§e§lマップを生成中…", `§7残り ${build.pending()} 操作`]);
      continue;
    }

    // アスレチック（落ちたらチェックポイントへ戻す）
    let inPk = false;
    try {
      inPk = tickParkour(pl, s, now);
    } catch (e) {
      if (now % 200 === 0) log("parkour", e);
    }
    const admin = isAdmin(pl);
    const was = adminWas.get(pl.id);
    if (was !== undefined && was !== admin) {
      setGameMode(pl, admin ? "creative" : "adventure");
      s.items = "none"; // 下の syncHubItems で持ち物を配り直す（OFF のときは片付けてから）
      actionbar(pl, admin ? "§a管理者モード ON（Hub で自由に建築・移動できます）" : "§7管理者モード OFF");
    }
    adminWas.set(pl.id, admin);
    syncHubItems(pl, s, admin);
    try {
      hubFunPlayer(pl, s, now, isRiding(pl));
    } catch (e) {
      if (now % 200 === 0) log("hubfun", e);
    }
    // 落下・はみ出し防止（乗り物は cosmetics 側で戻す）。外壁より上なら外の浮島まで行ける
    const dx = loc.x - HUB.center.x, dz = loc.z - HUB.center.z;
    const lim = loc.y > HUB.floorY + 7.5 || inPk ? HUB.bound : HUB.radius - 0.5;
    const onIsle = !!islandAt(loc); // 外の島と橋の上は OK
    if (!admin && !inPk && !isRiding(pl) && (loc.y < HUB.floorY - 6 || (!onIsle && Math.hypot(dx, dz) > lim) || loc.y > HUB.floorY + 70)) {
      teleport(pl, HUB.spawn, HUB.look);
    }

    // パッド判定
    let onPad = null;
    if (!isRiding(pl)) {
      for (const p of PADS) {
        const px = HUB.center.x + p.x + 0.5, pz = HUB.center.z + p.z + 0.5;
        if (Math.abs(loc.x - px) <= 2.6 && Math.abs(loc.z - pz) <= 2.6 && loc.y < HUB.floorY + 3) onPad = p.id;
      }
    }
    if (onPad && s.onPad !== onPad && !s.formOpen) {
      if (onPad === "char") charMenu(pl);
      else if (onPad === "cosmetic") cosmeticMenu(pl, "pad");
      else gameMenu(pl, onPad, "pad");
    }
    s.onPad = onPad;

    if (now % 20 === 0) setHud(pl, hubHud(pl));
    if (now % 10 === 0) particle(CHARS[getCharId(pl)].particle, { x: loc.x, y: loc.y + 0.2, z: loc.z });
    if (now % 600 === 0) hubEffects(pl);
  }
  if (mapsReady && now % 20 === 0) {
    tickVehicles((pid) => {
      const p = world.getEntity(pid);
      return !!p && session(p).mode === "hub";
    });
  }
  if (mapsReady && now % 20 === 0) {
    try {
      tickMapBuilder();
    } catch (e) {
      log("mapBuilder", e, e?.stack);
    }
  }
  if (mapsReady) {
    hubAmbience(now);
    try {
      hubFunGlobal(now, allPlayers().some((p) => session(p).mode === "hub"));
    } catch (e) {
      if (now % 200 === 0) log("hubfun global", e);
    }
  }
  if (now % 200 === 0) ensureHubDecor();
  if (now % 1200 === 0) cleanStrayCosmetics();
}, 5);

log("SoraMatsuri MiniGames loaded");
