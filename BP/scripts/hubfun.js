// =============================================================
//  Hub のお楽しみ
//   ・隠しスター 31 個（集めた数はプレイヤーごとに保存。見つけたスターはその人には見えなくなる）
//   ・ジャンプ台（見ている方向へ大ジャンプ）
//   ・レーストラックのラップタイム（乗り物で一周）
//   ・ランキング看板（パルクール 3 コース＋レース、ワールドに保存）
//   ・床の光る輪が虹色に回るライトショー
// =============================================================
import { world, system } from "@minecraft/server";
import { B, HUB } from "./config.js";
import { L, polar, AREAS, BAND } from "./hublayout.js";
import { COURSES, setFinishHook } from "./parkour.js";
import { addXp } from "./progress.js";
import { spawnPickup, removePickup } from "./pickups.js";
import { dim, valid, title, actionbar, sound, particle, msg, perm, getBlock, isLoaded } from "./util.js";

const { x: CX, z: CZ } = HUB.center;
const F = HUB.floorY;
const fmt = (ticks) => `${(ticks / 20).toFixed(2)}秒`;
const course = (id) => COURSES.find((c) => c.id === id);

// ---------- ジャンプ台（花壇の位置） ----------
export const LAUNCH_PADS = [[9, 9], [-9, 9], [9, -9], [-9, -9]].map(([x, z]) => ({ x: CX + x, y: F, z: CZ + z }));

// ---------- 隠しスター ----------
// 位置はブロックの上 1 マス分あけて浮かせる（床や足場に埋まらないように）
function secretSpots() {
  const rb = course("rainbow"), is = course("isles"), ne = course("neon");
  const at = (b, dy = 2) => ({ x: b.x + 0.5, y: b.y + dy, z: b.z + 0.5 });
  const isWalk = is.steps.filter((s) => s.walk);
  const nePill = ne.steps.filter((s) => s.pillar);
  const bandTree = BAND.filter((b) => b.tree)[1] ?? BAND[0];
  const onTrack = (deg) => at({ ...polar(deg, L.trackMid), y: F });
  return [
    at({ x: rb.goal.x + 3, y: rb.goal.y - 1, z: rb.goal.z }),
    at({ x: is.goal.x, y: is.goal.y - 1, z: is.goal.z - 3 }),
    at({ x: ne.goal.x, y: ne.goal.y - 1, z: ne.goal.z + 2 }),
    // ゲームパッドのアーチの上
    at({ x: CX + 21, y: F + 6, z: CZ }),
    at({ x: CX - 21, y: F + 6, z: CZ }),
    at({ x: CX, y: F + 6, z: CZ + 21 }),
    at({ x: CX, y: F + 6, z: CZ - 21 }),
    at({ x: bandTree.x, y: F + 6, z: bandTree.z }),
    onTrack(180),
    at(isWalk[isWalk.length - 1]),
    at(nePill[Math.min(13, nePill.length - 1)]),
    at(rb.cps[1] ?? rb.steps[24]),
    // ---- ここから追加分（順番を変えると保存済みの記録がずれるので、足すときは末尾へ） ----
    at(rb.steps[Math.floor(rb.steps.length * 0.3)]),
    at(rb.steps[Math.floor(rb.steps.length * 0.65)]),
    at(isWalk[Math.floor(isWalk.length / 3)]),
    at(isWalk[Math.floor((isWalk.length * 2) / 3)]),
    at(nePill[Math.min(5, nePill.length - 1)]),
    at(nePill[Math.min(24, nePill.length - 1)]),
    ...[45, 135, 225, 315].map(onTrack),
    at({ x: CX, y: F + 26, z: CZ }),
    at({ x: CX + 20, y: F + 18, z: CZ - 20 }),
    at({ x: CX - 20, y: F + 18, z: CZ + 20 }),
    at({ x: CX + 14, y: F + 7, z: CZ + 14 }),
    at({ x: CX - 14, y: F + 7, z: CZ - 14 }),
    // ---- Hub を広くしたときの追加分 ----
    at({ x: AREAS.tower.x + 1, y: F + 17, z: AREAS.tower.z + 1 }), // 展望タワーのてっぺん
    at({ x: AREAS.maze.x, y: F, z: AREAS.maze.z }), // 迷路のまんなか
    at({ x: AREAS.stage.x, y: F + 8, z: AREAS.stage.z + 3 }), // ステージの屋根
    at({ x: AREAS.cherry.x + 4, y: F + 7, z: AREAS.cherry.z + 4 }), // 桜の木のてっぺん
  ];
}
export const SECRETS = secretSpots();

/** 隠しスターの場所の名前（SECRETS と同じ順番。ID = 配列の番号 = sm:secrets のビット） */
export const SECRET_NAMES = [
  "虹のらせんのゴール横", "浮島めぐりのゴール横", "ネオンの塔のゴール横",
  "ゲームパッドのアーチの上（東）", "ゲームパッドのアーチの上（西）", "ゲームパッドのアーチの上（南）", "ゲームパッドのアーチの上（北）",
  "木と街灯の帯の木の上", "レーストラックの上（西）", "浮島めぐりの最後の足場", "ネオンの塔の柱（14本目）", "虹のらせんのチェックポイント",
  "虹のらせん（30%地点）", "虹のらせん（65%地点）", "浮島めぐり（1/3地点）", "浮島めぐり（2/3地点）",
  "ネオンの塔の柱（6本目）", "ネオンの塔の柱（25本目）",
  "レーストラックの上（南東）", "レーストラックの上（南西）", "レーストラックの上（北西）", "レーストラックの上（北東）",
  "広場の真上・高いところ", "空中（北東寄り）", "空中（南西寄り）", "空中・低め（南東寄り）", "空中・低め（北西寄り）",
  "展望タワーのてっぺん", "迷路のまんなか", "ステージの屋根", "桜の木のてっぺん",
];

export function foundMask(pl) {
  try {
    const v = pl.getDynamicProperty("sm:secrets");
    return typeof v === "number" ? v : 0;
  } catch {
    return 0;
  }
}
const countBits = (m) => {
  let n = 0;
  for (let i = 0; i < SECRETS.length; i++) if (m & (1 << i)) n++;
  return n;
};
export function secretCount(pl) {
  return countBits(foundMask(pl));
}

// ---------- ランキング ----------
const BOARDS = [
  { id: "rainbow", name: "虹のらせん", loc: () => ({ x: course("rainbow").start.x + 0.5, y: F + 4, z: course("rainbow").start.z + 0.5 }) },
  { id: "isles", name: "浮島めぐり", loc: () => ({ x: course("isles").start.x + 0.5, y: F + 4, z: course("isles").start.z + 0.5 }) },
  { id: "neon", name: "ネオンの塔", loc: () => ({ x: course("neon").start.x + 0.5, y: F + 4, z: course("neon").start.z + 0.5 }) },
  { id: "race", name: "レース(1周)", loc: () => ({ x: CX + L.band[0] - 0.5, y: F + 4, z: CZ - 6.5 }) },
];
let boardEnts = [];
let boardsDirty = true;

function readBoard(id) {
  try {
    const v = world.getDynamicProperty(`sm:lb:${id}`);
    return typeof v === "string" ? JSON.parse(v) : [];
  } catch {
    return [];
  }
}
/** タイムを記録して、ランキングに入ったら順位を返す */
export function submitTime(id, name, t) {
  const list = readBoard(id).filter((r) => r.n !== name || r.t <= t);
  if (!list.some((r) => r.n === name)) list.push({ n: name, t });
  list.sort((a, b) => a.t - b.t);
  const top = list.slice(0, 5);
  try {
    world.setDynamicProperty(`sm:lb:${id}`, JSON.stringify(top));
  } catch {
    /* ignore */
  }
  boardsDirty = true;
  const rank = top.findIndex((r) => r.n === name && r.t === t);
  return rank >= 0 ? rank + 1 : 0;
}
function boardText(b) {
  const list = readBoard(b.id);
  const lines = [`§6§l★ ${b.name} ランキング ★`];
  if (!list.length) lines.push("§7まだ記録なし — 1位をねらえ！");
  list.forEach((r, i) => lines.push(`${["§e", "§f", "§6", "§7", "§7"][i]}${i + 1}. ${r.n} §f${fmt(r.t)}`));
  return lines.join("\n§r");
}

// ---------- ライトショー（床の金の輪） ----------
const RING = [];
for (let dx = -11; dx <= 11; dx++) {
  for (let dz = -11; dz <= 11; dz++) {
    const d = Math.hypot(dx, dz);
    if (d < 12 && Math.abs(d - 10) < 0.55) RING.push({ x: CX + dx, z: CZ + dz, a: Math.atan2(dz, dx) });
  }
}
const SHOW = [B.red, B.orange, B.yellow, B.lime, B.lightBlue, B.blue, B.purple, B.magenta];

// =============================================================
//  毎 5 tick（Hub の全体処理）
// =============================================================
export function hubFunGlobal(now, anyoneInHub) {
  if (!anyoneInHub || !isLoaded(CX, F, CZ)) return;
  // 隠しスター・ランキング看板を置く（消えていたら置き直す）
  if (now % 100 === 0) {
    // 昔のスター（エンティティ）が残っていたら片付ける。今はパーティクルで人ごとに見せている
    try {
      for (const e of dim().getEntities({ type: "soramatsuri:pickup", tags: ["sm:secret"] })) e.remove();
    } catch {
      /* ignore */
    }
    if (!(boardEnts.length && boardEnts.every(valid))) {
      try {
        for (const e of dim().getEntities({ type: "soramatsuri:text", tags: ["sm:board"] })) e.remove();
      } catch {
        /* ignore */
      }
      boardEnts = [];
      for (const b of BOARDS) {
        try {
          const e = dim().spawnEntity("soramatsuri:text", b.loc());
          e.addTag("sm:board");
          boardEnts.push(e);
        } catch {
          /* ignore */
        }
      }
      boardsDirty = true;
    }
  }
  if (boardsDirty && boardEnts.length) {
    boardsDirty = false;
    BOARDS.forEach((b, i) => {
      try {
        if (valid(boardEnts[i])) boardEnts[i].nameTag = boardText(b);
      } catch {
        /* ignore */
      }
    });
  }
  // ライトショー
  if (now % 10 === 0) {
    const ph = now / 10;
    for (const r of RING) {
      const k = Math.floor(((r.a + Math.PI) / (Math.PI * 2)) * 16 + ph) % 16;
      const p = perm(SHOW[Math.floor(k / 2)]);
      const b = getBlock(r.x, F, r.z);
      try {
        if (b && p) b.setPermutation(p.perm);
      } catch {
        /* ignore */
      }
    }
  }
  if (now % 20 === 0) for (const p of LAUNCH_PADS) particle("minecraft:villager_happy", { x: p.x + 0.5, y: p.y + 1.3, z: p.z + 0.5 });
}

// =============================================================
//  毎 5 tick（Hub にいるプレイヤーごと）
// =============================================================
export function hubFunPlayer(pl, s, now, riding) {
  const loc = pl.location;
  const bx = Math.floor(loc.x), bz = Math.floor(loc.z);

  // ジャンプ台
  if (!riding && (s.launchAt ?? 0) <= now) {
    for (const p of LAUNCH_PADS) {
      if (Math.abs(bx - p.x) <= 1 && Math.abs(bz - p.z) <= 1 && loc.y < p.y + 1.6) {
        let v = { x: 0, z: 0 };
        try {
          v = pl.getViewDirection();
        } catch {
          /* ignore */
        }
        const h = Math.hypot(v.x, v.z) || 1;
        try {
          pl.applyKnockback(v.x / h, v.z / h, 1.4, 1.45);
        } catch {
          /* ignore */
        }
        sound(pl, "mob.slime.big", 0.8);
        particle("minecraft:knockback_roar_particle", loc);
        s.launchAt = now + 20;
        break;
      }
    }
  }

  // 隠しスター（まだ見つけていないものだけ、その人にだけ見えるパーティクルで出す）
  const mask = foundMask(pl);
  SECRETS.forEach((p, i) => {
    if (mask & (1 << i)) return;
    if (Math.abs(loc.x - p.x) < 48 && Math.abs(loc.z - p.z) < 48 && Math.abs(loc.y - p.y) < 48) drawSecret(pl, p, i, now);
    if (Math.abs(loc.x - p.x) < 1.3 && Math.abs(loc.z - p.z) < 1.3 && loc.y > p.y - 2.2 && loc.y < p.y + 1) {
      const m2 = mask | (1 << i);
      addXp(pl, 25, "隠しスター");
      pl.setDynamicProperty("sm:secrets", m2);
      const n = countBits(m2);
      sound(pl, "random.levelup", 1.6);
      particle("minecraft:totem_particle", loc);
      if (n >= SECRETS.length) {
        title(pl, "§6§l★ コンプリート！ ★", "§e隠しスターを全部見つけた！", 80);
        world.sendMessage(`§6[Hub] §e${pl.name} §fが隠しスターを全部見つけた！ §6★${SECRETS.length}`);
      } else {
        title(pl, "", `§e★ 隠しスター発見！ §f${n}/${SECRETS.length}`, 40);
      }
    }
  });

  // レースのラップタイム（乗り物で外周を 1 周）
  const dx = loc.x - CX, dz = loc.z - CZ, r = Math.hypot(dx, dz);
  if (!riding || r < L.track[0] - 3 || r > L.rr) {
    if (!riding) s.lap = null;
  } else {
    const th = Math.atan2(dz, dx);
    const lap = s.lap;
    if (lap) {
      lap.q.add(Math.floor((th + Math.PI) / (Math.PI / 2)) % 4);
      const crossed = dx > 0 && Math.abs(th) < 0.5 && Math.abs(lap.th) < 0.5 && Math.sign(th) !== Math.sign(lap.th) && th !== 0;
      if (crossed) {
        if (lap.q.size >= 4) {
          const t = now - lap.t0;
          const best = (() => {
            try {
              const v = pl.getDynamicProperty("sm:lap");
              return typeof v === "number" ? v : 0;
            } catch {
              return 0;
            }
          })();
          const rec = !best || t < best;
          if (rec) pl.setDynamicProperty("sm:lap", t);
          const rank = submitTime("race", pl.name, t);
          addXp(pl, 10, "レース1周");
          title(pl, "§c§lLAP!", `§f${fmt(t)}${rec ? " §e★自己ベスト" : ` §7(ベスト ${fmt(best)})`}${rank ? ` §6ランキング${rank}位` : ""}`, 50);
          sound(pl, "random.levelup", 1.2);
        }
        s.lap = { t0: now, q: new Set(), th };
      } else lap.th = th;
    } else if (dx > 0 && Math.abs(th) < 0.5) {
      s.lap = { t0: now, q: new Set(), th };
      actionbar(pl, "§c§lレース スタート！ §7外周を一周してゴールラインへ");
    }
  }
}

function drawSecret(pl, p, i, now) {
  const at = { x: p.x, y: p.y - 0.4 + Math.sin(now / 12 + i) * 0.12, z: p.z };
  try {
    pl.spawnParticle("soramatsuri:secret_star", at);
  } catch {
    /* ignore */
  }
  if ((now + i * 5) % 40 === 0) {
    try {
      pl.spawnParticle("minecraft:villager_happy", { x: at.x, y: at.y + 0.3, z: at.z });
    } catch {
      /* ignore */
    }
  }
}

/** Hub の HUD に足す行 */
export function hubFunLines(pl, s, now) {
  const out = [`§e★ 隠しスター ${secretCount(pl)}/${SECRETS.length}`];
  if (s.lap) out.push(`§cラップ §f${fmt(now - s.lap.t0)}`);
  return out;
}

setFinishHook((id, name, t, pl, first) => {
  addXp(pl, first ? 100 : 30, first ? "アスレチック初クリア！" : "アスレチッククリア");
  return submitTime(id, name, t);
});

export function clearHubFun() {
  try {
    for (const e of dim().getEntities({ type: "soramatsuri:pickup", tags: ["sm:secret"] })) removePickup(e);
  } catch {
    /* ignore */
  }
  void msg;
  void spawnPickup;
}
