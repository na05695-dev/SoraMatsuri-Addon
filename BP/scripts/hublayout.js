// =============================================================
//  Hub の間取り（建築・アスレチック・隠しスター・レースで共通に使う）
//
//   中心から外へ:
//     0〜30    広場（噴水・12 個のゲームパッド・ジャンプ台・虹のらせん）
//     30〜33   広場をかこむ歩道
//     33〜64   エリア 2 周: 内側 8 つ（池・花畑・ステージ・迷路・桜・トランポリン・キャンプ・展望タワー）
//              外側 8 つ（観覧車・温泉・灯台・かぼちゃ畑・雪だるま広場・クリスタル洞窟・ピクニック・すべり台）
//     66〜82   トリックの輪（大砲・月面ドーム・ワープ・的当て・空中庭園エレベーター・ピアノ床）
//     86〜89.5 木と街灯の帯
//     89.5〜97.5 レーストラック
//     97.5〜100 縁石と外壁
//   島の下は雲海（下の地面が見えないように）
//   外壁の外: アスレチック（浮島めぐり・ネオンの塔）と浮かぶクリスタル
// =============================================================
import { HUB } from "./config.js";

export const CX = HUB.center.x;
export const CZ = HUB.center.z;
export const F = HUB.floorY;

export const L = {
  plaza: 30,
  walk: 33,
  band: [86, 89.5],
  bandMid: 87.75,
  track: [89.5, 97.5],
  trackMid: 93.5,
  rr: HUB.radius,
  /** アスレチック（浮島・ネオン）のスタート地点の半径と、出口のらせん階段の中心の半径 */
  courseStart: 83,
  exitStairs: 88,
  /** エリアの 2 周の半径 */
  inner: 43,
  outer: 58,
};

export const rad = (deg) => (deg * Math.PI) / 180;
/** 角度(度)と半径からブロック座標 */
export const polar = (deg, r) => ({ x: CX + Math.round(Math.cos(rad(deg)) * r), z: CZ + Math.round(Math.sin(rad(deg)) * r) });

/** アスレチックの向き（斜めの道の先） */
export const COURSE_DEG = { isles: 225, neon: 45 };

/** 8 つのエリアの中心（大通りと斜めの道のあいだ） */
export const AREAS = {
  pond: { ...polar(22.5, 43), name: "§b池と橋" },
  garden: { ...polar(67.5, 43), name: "§d花畑" },
  stage: { ...polar(112.5, 43), name: "§eステージ" },
  maze: { ...polar(157.5, 43), name: "§a迷路" },
  cherry: { ...polar(202.5, 43), name: "§d桜の広場" },
  trampoline: { ...polar(247.5, 43), name: "§aトランポリン" },
  camp: { ...polar(292.5, 43), name: "§6キャンプ" },
  tower: { ...polar(337.5, 43), name: "§f展望タワー" },
};

/** 外側の 8 つ（Hub をさらに広げたときに追加） */
export const SPOTS = {
  wheel: { ...polar(22.5, 58), deg: 22.5, name: "§d観覧車" },
  onsen: { ...polar(67.5, 58), deg: 67.5, name: "§c温泉" },
  slide: { ...polar(112.5, 58), deg: 112.5, name: "§eすべり台" },
  lighthouse: { ...polar(157.5, 59), deg: 157.5, name: "§f灯台" },
  pumpkin: { ...polar(202.5, 58), deg: 202.5, name: "§6かぼちゃ畑" },
  snowman: { ...polar(247.5, 58), deg: 247.5, name: "§b雪だるま広場" },
  crystal: { ...polar(292.5, 58), deg: 292.5, name: "§5クリスタル洞窟" },
  picnic: { ...polar(337.5, 58), deg: 337.5, name: "§aピクニック" },
};

/** トリックの輪（hubtricks.js で建築と動きを作る） */
export const TRICKS = {
  cannonA: { ...polar(22.5, 74), deg: 22.5, name: "§c大砲 §7(乗ると向こう岸へ)" },
  moon: { ...polar(67.5, 74), deg: 67.5, name: "§d月面ドーム §7(ふわふわジャンプ)" },
  portalA: { ...polar(112.5, 74), deg: 112.5, name: "§5ワープゲート" },
  range: { ...polar(157.5, 74), deg: 157.5, name: "§e的当て §7(台に乗ると30秒チャレンジ)" },
  cannonB: { ...polar(202.5, 74), deg: 202.5, name: "§c大砲 §7(乗ると向こう岸へ)" },
  sky: { ...polar(247.5, 74), deg: 247.5, name: "§b空中庭園エレベーター" },
  portalB: { ...polar(292.5, 74), deg: 292.5, name: "§5ワープゲート" },
  piano: { ...polar(337.5, 74), deg: 337.5, name: "§fピアノの床 §7(歩くと音が鳴る)" },
};
export const SKY_Y = F + 40; // 空中庭園の床の高さ

/** 木と街灯の帯（スタートラインとアスレチックの出口の近くは空ける） */
export const BAND = (() => {
  const out = [];
  for (let k = 0; k < 36; k++) {
    const deg = 5 + k * 10;
    const near = (a) => Math.abs(((deg - a + 540) % 360) - 180) < 10;
    if (near(0) || near(COURSE_DEG.isles) || near(COURSE_DEG.neon)) continue;
    out.push({ ...polar(deg, L.bandMid), tree: k % 3 === 0, deg });
  }
  return out;
})();

/** 桜の広場の木の位置（中心からのずれ） */
export const CHERRY_TREES = [[-4, -4], [4, -4], [-4, 4], [4, 4]];
