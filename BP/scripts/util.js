import { world, system, BlockPermutation, ItemStack } from "@minecraft/server";
import { ctl } from "./controls.js";
import * as mc from "@minecraft/server";

export const dim = () => world.getDimension("overworld");

/** Entity が有効か (1.x: 関数 / 2.x: プロパティ 両対応) */
export function valid(e) {
  try {
    if (!e) return false;
    return typeof e.isValid === "function" ? e.isValid() : !!e.isValid;
  } catch {
    return false;
  }
}

/** コマンド実行 (失敗しても例外を投げない) */
export function cmd(target, command) {
  try {
    if (typeof target.runCommand === "function") return target.runCommand(command);
    target.runCommandAsync(command);
  } catch {
    /* ignore */
  }
  return undefined;
}

export const log = (...a) => console.warn("[SoraMatsuri]", ...a);

// ---------- ベクトル ----------
export const v3 = (x, y, z) => ({ x, y, z });
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function norm2(x, z) {
  const l = Math.hypot(x, z);
  return l < 1e-6 ? { x: 0, z: 0 } : { x: x / l, z: z / l };
}
export const center = (b) => ({ x: b.x + 0.5, y: b.y, z: b.z + 0.5 });

// ---------- 乱数 ----------
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- 表示 ----------
export function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

/** プレイヤーごとの「お知らせタイトル表示中」期限 (この間 HUD は更新しない) */
export const announceUntil = new Map();

export function title(player, main, sub = "", stay = 40) {
  try {
    announceUntil.set(player.id, system.currentTick + stay + 14);
    player.onScreenDisplay.setTitle(ctl(player, main), {
      subtitle: ctl(player, sub),
      fadeInDuration: 4,
      stayDuration: stay,
      fadeOutDuration: 8,
    });
  } catch {
    /* ignore */
  }
}

export function actionbar(player, text) {
  try {
    player.onScreenDisplay.setActionBar(ctl(player, text));
  } catch {
    /* ignore */
  }
}

export function sound(player, id, pitch = 1, volume = 1) {
  try {
    player.playSound(id, { pitch, volume });
  } catch {
    /* ignore */
  }
}

export function particle(id, loc) {
  try {
    dim().spawnParticle(id, loc);
  } catch {
    /* ignore */
  }
}

export function msg(player, text) {
  try {
    player.sendMessage(ctl(player, text));
  } catch {
    /* ignore */
  }
}

// ---------- ブロック ----------
const permCache = new Map();
/** ID 候補の中から最初に有効なものの BlockPermutation と ID を返す */
export function perm(ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  const key = list.join("|");
  if (permCache.has(key)) return permCache.get(key);
  let res = null;
  for (const id of list) {
    try {
      res = { perm: BlockPermutation.resolve(id), id };
      break;
    } catch {
      /* try next */
    }
  }
  permCache.set(key, res);
  return res;
}

export function getBlock(x, y, z) {
  try {
    return dim().getBlock({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) });
  } catch {
    return undefined;
  }
}

export function setBlock(x, y, z, ids) {
  const p = perm(ids);
  const b = getBlock(x, y, z);
  if (!p || !b) return false;
  try {
    b.setPermutation(p.perm);
    return true;
  } catch {
    return false;
  }
}

const PASSABLE = [
  "air", "water", "carpet", "flower", "poppy", "dandelion", "tulip", "torch", "pressure_plate",
  "tallgrass", "short_grass", "fern", "button", "lever", "rail", "web", "cobweb",
  "lantern", "snow_layer", "sapling", "light_block", "structure_void",
];
export function isPassable(block) {
  if (!block) return true;
  try {
    const id = block.typeId;
    if (id === "minecraft:air") return true;
    for (const p of PASSABLE) if (id.includes(p)) return true;
    return false;
  } catch {
    return true;
  }
}
export function isSolidAt(x, y, z) {
  const b = getBlock(x, y, z);
  if (!b) return false;
  return !isPassable(b);
}
export function isLoaded(x, y, z) {
  return !!getBlock(x, y, z);
}

/** 2点間に視線が通るか (ブロックで遮られないか) */
export function lineOfSight(a, b) {
  const d = dist(a, b);
  const steps = Math.ceil(d / 0.5);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    if (isSolidAt(x, y, z)) return false;
  }
  return true;
}

/** 範囲内で立てる場所を探す (床 floorY の上 2 ブロックが空いている) */
/** loc の近くで「足元がブロック・頭の高さ2マスが空気」の場所をさがす（見つからなければ loc のまま） */
export function safeSpot(loc, r = 8) {
  if (!loc) return loc;
  const bx = Math.floor(loc.x), by = Math.floor(loc.y), bz = Math.floor(loc.z);
  const ok = (x, y, z) => isSolidAt(x, y - 1, z) && !isSolidAt(x, y, z) && !isSolidAt(x, y + 1, z);
  for (let d = 0; d <= r; d++) {
    for (let dx = -d; dx <= d; dx++) {
      for (let dz = -d; dz <= d; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
        for (const dy of [0, 1, -1, 2, -2, 3]) {
          if (!ok(bx + dx, by + dy, bz + dz)) continue;
          return d === 0 ? { x: loc.x, y: by + dy, z: loc.z } : { x: bx + dx + 0.5, y: by + dy, z: bz + dz + 0.5 };
        }
      }
    }
  }
  return loc;
}
export function randomSpot(x1, z1, x2, z2, floorY, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const x = randInt(x1, x2);
    const z = randInt(z1, z2);
    const f = getBlock(x, floorY, z);
    if (!f || isPassable(f)) continue;
    if (isSolidAt(x, floorY + 1, z) || isSolidAt(x, floorY + 2, z)) continue;
    return { x: x + 0.5, y: floorY + 1, z: z + 0.5 };
  }
  return null;
}

// ---------- アイテム ----------
export function makeItem(id, name, lore = [], lock = null, amount = 1) {
  const it = new ItemStack(id, amount);
  if (name) it.nameTag = name;
  if (lore.length) {
    try {
      it.setLore(lore);
    } catch {
      /* ignore */
    }
  }
  if (lock) {
    try {
      it.lockMode = lock; // "slot" | "inventory"
    } catch {
      /* ignore */
    }
    try {
      it.keepOnDeath = true;
    } catch {
      /* ignore */
    }
  }
  return it;
}

export function container(player) {
  try {
    return player.getComponent("minecraft:inventory").container;
  } catch {
    return undefined;
  }
}

export function giveItem(player, slot, item) {
  const c = container(player);
  if (!c) return;
  try {
    if (slot == null) c.addItem(item);
    else c.setItem(slot, item);
  } catch {
    /* ignore */
  }
}

/** インベントリ内の指定アイテム数を数える */
export function countItem(player, typeId) {
  const c = container(player);
  if (!c) return 0;
  let n = 0;
  for (let i = 0; i < c.size; i++) {
    const it = c.getItem(i);
    if (it && it.typeId === typeId) n += it.amount;
  }
  return n;
}

/** インベントリから指定アイテムをすべて消して、消した数を返す */
export function takeAll(player, typeId) {
  const c = container(player);
  if (!c) return 0;
  let n = 0;
  for (let i = 0; i < c.size; i++) {
    const it = c.getItem(i);
    if (it && it.typeId === typeId) {
      n += it.amount;
      c.setItem(i, undefined);
    }
  }
  return n;
}

export function selectedSlot(player) {
  return player.selectedSlotIndex ?? player.selectedSlot ?? 0;
}

export function heldItem(player) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (eq) return eq.getEquipment("Mainhand");
  } catch {
    /* fallthrough */
  }
  const c = container(player);
  return c ? c.getItem(selectedSlot(player)) : undefined;
}

/** 手に持っているアイテムを1つ消費 */
export function consumeHeld(player, typeId) {
  const c = container(player);
  if (!c) return;
  const slot = selectedSlot(player);
  const it = c.getItem(slot);
  if (!it || it.typeId !== typeId) return;
  if (it.amount > 1) {
    it.amount -= 1;
    c.setItem(slot, it);
  } else c.setItem(slot, undefined);
}

/** 鬼の防具（Bot の鬼スキンと同じ見た目。BP/items/oni_*.json）を着せる / 脱がせる */
const ONI_ARMOR = ["head", "chest", "legs", "feet"];
export function oniArmor(e, on) {
  for (const slot of ONI_ARMOR) {
    cmd(e, on
      ? `replaceitem entity @s slot.armor.${slot} 0 soramatsuri:oni_${slot} 1 0 {"item_lock":{"mode":"lock_in_slot"}}`
      : `replaceitem entity @s slot.armor.${slot} 0 air`);
  }
}

export function clearInventory(player) {
  cmd(player, "clear @s");
  const c = container(player);
  if (c) {
    try {
      c.clearAll();
    } catch {
      /* ignore */
    }
  }
}

export function effect(entity, id, ticks, amp = 0, particles = false) {
  try {
    entity.addEffect(id, ticks, { amplifier: amp, showParticles: particles });
  } catch {
    /* ignore */
  }
}

/** ゲームモード変更。API で変えるので「ゲームモードを〜に変更しました」は出ない（古い版だけコマンド） */
export function setGameMode(player, mode) {
  try {
    if (typeof player.setGameMode === "function") {
      const gm = mc.GameMode?.[mode] ?? mc.GameMode?.[mode[0].toUpperCase() + mode.slice(1)] ?? mode;
      if (String(player.getGameMode?.() ?? "").toLowerCase() !== mode) player.setGameMode(gm);
      return;
    }
  } catch {
    /* fall back */
  }
  cmd(player, `gamemode ${mode} @s`);
}

export function teleport(entity, loc, look) {
  try {
    if (look) entity.teleport(loc, { facingLocation: look });
    else entity.teleport(loc);
  } catch {
    /* ignore */
  }
}

export function allPlayers() {
  try {
    return world.getAllPlayers();
  } catch {
    return [];
  }
}

/** 2つの位置の水平方向の相対方角（プレイヤー視点） */
export function relDir(player, target) {
  const v = player.getViewDirection();
  const yawView = Math.atan2(v.z, v.x);
  const l = player.location;
  const yawT = Math.atan2(target.z - l.z, target.x - l.x);
  let a = ((yawT - yawView) * 180) / Math.PI;
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  const names = ["前", "右前", "右", "右後ろ", "後ろ", "左後ろ", "左", "左前"];
  return names[Math.round(((a + 360) % 360) / 45) % 8];
}

/** 決定的な乱数 (マップ生成用) */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function later(ticks, fn) {
  return system.runTimeout(() => {
    try {
      fn();
    } catch (e) {
      log("later error", e, e?.stack);
    }
  }, ticks);
}

/** "admin" タグを持っている人は Hub で何をしてもよい（クリエイティブ・建築・どこへでも行ける） */
export function isAdmin(player) {
  try {
    return player.hasTag("admin");
  } catch {
    return false;
  }
}
