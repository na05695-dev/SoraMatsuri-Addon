// =============================================================
//  そらまつり ミニゲーム  共通設定
// =============================================================

// マップを作り直したいときは数字を上げる（次回起動時に全マップ再建築）
export const MAP_VERSION = 11;

// ワールドのゲームルール（天候・時間・Mobスポーン等）をミニゲーム向けに設定する
export const APPLY_GAMERULES = true;

// HUD の表示方式: "custom" = 自作サイドパネル(RPのJSON UI) / "actionbar" = アクションバー
export const HUD_MODE = "custom";

// ---------- HUB ----------
export const HUB = {
  center: { x: 0, y: 100, z: 0 },
  floorY: 99,
  radius: 100, // 外壁までの半径（間取りは hublayout.js）
  spawn: { x: 0.5, y: 100, z: 14.5 }, // 広場の南の「スポーン台」（maps.js で建築）
  look: { x: 0.5, y: 101, z: 0.5 },
  // ticking area は 1 つ 100 チャンクまでなので 3 つに分ける（6x16, 6x16, 4x16 チャンク）
  areas: [[-128, -128, -33, 127], [-32, -128, 63, 127], [64, -128, 127, 127]],
  bound: 122, // アスレチックを含めた Hub の広さ（外壁より上ではここまで出られる）
};
/** Hub（アスレチック込み）を作り直すときに上げる */
export const HUB_VERSION = 7;

// ハブの床に置くゲームパッド（上に乗るとメニューが開く）。広場を四角くかこむ 12 個＋四すみ 3 個
export const PADS = [
  { id: "spleef", x: 21, z: -12, icon: 5, label: "§f§lスプリーフ\n§r§7乗ってスタート" },
  { id: "blockdrop", x: 21, z: 0, icon: 12, label: "§6§lメテオフォール\n§r§7乗ってスタート" },
  { id: "color", x: 21, z: 12, icon: 6, label: "§d§lおぼえてカラー\n§r§7乗ってスタート" },
  { id: "paint", x: 12, z: 21, icon: 7, label: "§a§lペイントバトル\n§r§7乗ってスタート" },
  { id: "tag", x: 0, z: 21, icon: 0, label: "§6§lコイン強奪 鬼ごっこ\n§r§7乗ってスタート" },
  { id: "koth", x: -12, z: 21, icon: 3, label: "§e§lキング・オブ・ザ・ヒル\n§r§7乗ってスタート" },
  { id: "sumo", x: -21, z: 12, icon: 4, label: "§c§lノックバック相撲\n§r§7乗ってスタート" },
  { id: "murder", x: -21, z: 0, icon: 13, label: "§5§l怪盗をさがせ！\n§r§7乗ってスタート" },
  { id: "snowball", x: -21, z: -12, icon: 9, label: "§b§l雪合戦\n§r§7乗ってスタート" },
  { id: "hide", x: -12, z: -21, icon: 11, label: "§2§l缶けり\n§r§7乗ってスタート" },
  { id: "char", x: 0, z: -21, icon: 14, label: "§d§lキャラクター選択\n§r§7乗って選ぶ" },
  { id: "cosmetic", x: 12, z: -21, icon: 1, label: "§e§lペット / 乗り物\n§r§7乗って選ぶ" },
  // 四すみ（追加したゲーム）
  { id: "daruma", x: 19, z: 19, icon: 15, label: "§c§lだるまさんがころんだ\n§r§7乗ってスタート" },
  { id: "chairs", x: -19, z: 19, icon: 16, label: "§e§lいす取りゲーム\n§r§7乗ってスタート" },
  { id: "bomb", x: -19, z: -19, icon: 17, label: "§4§lばくだんリレー\n§r§7乗ってスタート" },
];

// ---------- マップ ----------
// 1つのマップ = 1つの試合会場。同じゲームでもマップが違えば同時に遊べる
const BD = (i, id, name, palette, shape, rs, gap = 12) => {
  const center = { x: 1000 + i * 300, y: 100, z: 2000 };
  const layers = rs.map((r, k) => ({ y: 100 - k * gap, r }));
  return { id, name, center, shape, palette, layers, killY: layers[layers.length - 1].y - 10, half: rs[0] + 8 };
};
const TG = (i, id, name, theme, half = 56) => ({ id, name, center: { x: 1000 + i * 300, y: 100, z: 2600 }, floorY: 99, half, theme });
const MM = (i, id, name, theme, grid = 5) => ({ id, name, center: { x: 1000 + i * 300, y: 100, z: 3200 }, floorY: 99, half: grid * 8, grid, theme });
// 追加したゲームのマップ（ゲームごとに z の列を変える）
const ROW = { spleef: 3800, color: 4400, paint: 5000, koth: 5600, sumo: 6200, snowball: 6800, hide: 7400, daruma: 8000, chairs: 8600, bomb: 9200 };
/** 空に浮かぶ床のアリーナ（メテオフォール と同じ形・色の仕組み） */
const AR = (type) => (i, id, name, palette, shape, rs, gap = 7, extra = {}) => {
  const center = { x: 1000 + i * 300, y: 100, z: ROW[type] };
  const layers = rs.map((r, k) => ({ y: 100 - k * gap, r }));
  return { id, name, center, floorY: 100, shape, palette, layers, killY: layers[layers.length - 1].y - 10, half: rs[0] + 8, ...extra };
};
const SF = (i, id, name, theme, half = 26) => ({ id, name, center: { x: 1000 + i * 300, y: 100, z: ROW.snowball }, floorY: 99, half, theme });
const HS = (i, id, name, theme, half = 56) => ({ id, name, center: { x: 1000 + i * 300, y: 100, z: ROW.hide }, floorY: 99, half, theme });
const SP = AR("spleef"), CP = AR("color"), PT = AR("paint"), KH = AR("koth"), SM = AR("sumo"), CH = AR("chairs"), BM = AR("bomb");
/** だるまさんがころんだ: 長いコース（len=スタートからゴールまで / w=道の半分の幅） */
const DM = (i, id, name, theme, len = 96, w = 9) => ({ id, name, center: { x: 1000 + i * 300, y: 100, z: ROW.daruma }, floorY: 99, len, w, half: Math.ceil(len / 2) + 20, theme });

export const MAPS = {
  blockdrop: [
    BD(0, "bd_sky", "スカイリング", "sky", "circle", [30, 27, 24, 21]),
    BD(1, "bd_candy", "キャンディタワー", "candy", "square", [26, 24, 22, 20, 18], 10),
    BD(2, "bd_lava", "マグマアイランド", "lava", "hex", [29, 26, 23, 20]),
    BD(3, "bd_ocean", "海底神殿", "ocean", "flower", [30, 27, 24]),
    BD(4, "bd_forest", "きのこの森", "forest", "ring", [30, 27, 24, 21]),
    BD(5, "bd_space", "宇宙ステーション", "space", "cross", [30, 28, 26, 24], 11),
    BD(6, "bd_desert", "砂漠のオアシス", "desert", "star", [31, 28, 25]),
    BD(7, "bd_disco", "ネオンディスコ", "disco", "diamond", [27, 25, 23, 21, 19], 10),
    BD(8, "bd_star", "スターダスト", "sky", "star", [30, 27, 24, 21]),
    BD(9, "bd_volcano", "火山の花", "lava", "flower", [30, 27, 24]),
    BD(10, "bd_reef", "サンゴ礁", "ocean", "hex", [29, 26, 23, 20]),
    BD(11, "bd_dance", "ダンスリング", "disco", "ring", [29, 26, 23, 20], 10),
  ],
  tag: [
    TG(0, "tag_town", "ネオンタウン", "town"),
    TG(1, "tag_ruins", "ジャングル遺跡", "ruins"),
    TG(2, "tag_harbor", "港町マリーナ", "harbor"),
    TG(3, "tag_snow", "雪の村", "snow"),
    TG(4, "tag_candy", "おかしの国", "candy"),
    TG(5, "tag_desert", "砂漠のピラミッド", "desert"),
    TG(6, "tag_nether", "ネザー城下町", "nether"),
    TG(7, "tag_downtown", "ダウンタウン", "town"),
    TG(8, "tag_temple", "失われた神殿", "ruins"),
    TG(9, "tag_bay", "ベイサイド", "harbor"),
  ],
  murder: [
    MM(0, "mm_mansion", "月影の洋館", "mansion"),
    MM(1, "mm_lodge", "雪山ロッジ", "lodge"),
    MM(2, "mm_academy", "魔法学園", "academy", 6),
    MM(3, "mm_hotel", "グランドホテル", "hotel"),
    MM(4, "mm_inn", "和風旅館", "inn"),
    MM(5, "mm_lab", "秘密研究所", "lab", 6),
    MM(6, "mm_castle", "古城", "castle"),
    MM(7, "mm_manor", "霧の屋敷", "mansion", 6),
    MM(8, "mm_resort", "リゾートホテル", "hotel", 6),
    MM(9, "mm_school", "夜の学校", "academy"),
  ],
  spleef: [
    SP(0, "sp_igloo", "雪原のイグルー", "sky", "circle", [20, 18, 16]),
    SP(1, "sp_candy", "わたあめ雲", "candy", "flower", [20, 18, 16]),
    SP(2, "sp_volcano", "火山の火口", "lava", "hex", [21, 19, 17]),
    SP(3, "sp_glacier", "氷河のリンク", "ocean", "octagon", [20, 18, 16]),
    SP(4, "sp_forest", "森のきりかぶ", "forest", "circle", [19, 17, 15]),
    SP(5, "sp_moon", "月面クレーター", "space", "star", [21, 19, 17]),
    SP(6, "sp_disco", "ディスコフロア", "disco", "box", [16, 15, 14]),
    SP(7, "sp_desert", "砂丘のオアシス", "desert", "rounded", [20, 18, 16]),
    SP(8, "sp_space", "星くずリング", "space", "ring", [21, 19, 17]),
  ],
  color: [
    CP(0, "cp_classic", "クラシック", "sky", "box", [14], 7, { cell: 3 }),
    CP(1, "cp_candy", "キャンディランド", "candy", "rounded", [15], 7, { cell: 3 }),
    CP(2, "cp_ocean", "海のステージ", "ocean", "circle", [16], 7, { cell: 3 }),
    CP(3, "cp_space", "スペースダンス", "space", "octagon", [15], 7, { cell: 2 }),
    CP(4, "cp_jungle", "ジャングル", "forest", "plus", [17], 7, { cell: 3 }),
    CP(5, "cp_neon", "ネオンクラブ", "disco", "box", [12], 7, { cell: 2 }),
    CP(6, "cp_desert", "砂漠の神殿", "desert", "hex", [16], 7, { cell: 3 }),
    CP(7, "cp_flower", "お花畑", "forest", "flower", [16], 7, { cell: 2 }),
    CP(8, "cp_lava", "マグマのタイル", "lava", "diamond", [14], 7, { cell: 3 }),
  ],
  paint: [
    PT(0, "pt_plaza", "白い広場", "sky", "box", [16]),
    PT(1, "pt_candy", "おかしの床", "candy", "circle", [18]),
    PT(2, "pt_donut", "ドーナツ", "ocean", "ring", [18]),
    PT(3, "pt_cross", "十字路", "space", "cross", [19]),
    PT(4, "pt_flower", "花の床", "forest", "flower", [19]),
    PT(5, "pt_star", "スター", "desert", "star", [19]),
    PT(6, "pt_neon", "ネオン", "disco", "diamond", [15]),
    PT(7, "pt_lava", "マグマ広場", "lava", "octagon", [17]),
    PT(8, "pt_plus", "プラス広場", "sky", "plus", [18]),
  ],
  koth: [
    KH(0, "kh_sky", "天空の丘", "sky", "circle", [16]),
    KH(1, "kh_volcano", "火山の頂", "lava", "hex", [17]),
    KH(2, "kh_cake", "ケーキの山", "candy", "octagon", [16]),
    KH(3, "kh_temple", "砂漠のピラミッド", "desert", "box", [15]),
    KH(4, "kh_moon", "月の丘", "space", "star", [18]),
    KH(5, "kh_forest", "森の丘", "forest", "flower", [17]),
    KH(6, "kh_ocean", "サンゴの丘", "ocean", "circle", [16]),
    KH(7, "kh_disco", "ネオンの丘", "disco", "rounded", [15]),
  ],
  sumo: [
    SM(0, "sm_dohyo", "土俵", "desert", "circle", [9]),
    SM(1, "sm_ice", "氷の土俵", "ocean", "circle", [10]),
    SM(2, "sm_lava", "マグマの土俵", "lava", "hex", [10]),
    SM(3, "sm_candy", "キャンディ土俵", "candy", "flower", [11]),
    SM(4, "sm_space", "宇宙の土俵", "space", "octagon", [10]),
    SM(5, "sm_disco", "ディスコ土俵", "disco", "diamond", [9]),
    SM(6, "sm_stump", "きりかぶ土俵", "forest", "circle", [8]),
    SM(7, "sm_sky", "雲の土俵", "sky", "circle", [10]),
    SM(8, "sm_star", "星の土俵", "desert", "star", [11]),
  ],
  snowball: [
    SF(0, "sb_snow", "雪の砦", "snow"),
    SF(1, "sb_candy", "おかしの城", "candy"),
    SF(2, "sb_beach", "ビーチ", "beach"),
    SF(3, "sb_forest", "森の陣地", "forest"),
    SF(4, "sb_nether", "ネザー要塞", "nether"),
    SF(5, "sb_castle", "お城の中庭", "castle"),
  ],
  hide: [
    HS(0, "hs_town", "缶けりタウン", "town"),
    HS(1, "hs_harbor", "港の倉庫街", "harbor"),
    HS(2, "hs_snow", "雪の村", "snow"),
    HS(3, "hs_candy", "おかしの国", "candy"),
    HS(4, "hs_ruins", "ジャングル遺跡", "ruins"),
    HS(5, "hs_desert", "砂漠の遺跡", "desert"),
    HS(6, "hs_nether", "ネザーの街", "nether"),
  ],
  daruma: [
    DM(0, "dm_shrine", "神社の参道", "shrine"),
    DM(1, "dm_snow", "雪の小道", "snow", 100),
    DM(2, "dm_beach", "夏の砂浜", "beach", 88, 10),
    DM(3, "dm_candy", "おかしの道", "candy"),
    DM(4, "dm_night", "夜店の通り", "night", 104, 8),
    DM(5, "dm_neon", "ネオンストリート", "neon", 110),
  ],
  chairs: [
    CH(0, "ch_party", "パーティ会場", "disco", "circle", [13]),
    CH(1, "ch_garden", "お庭", "forest", "flower", [14]),
    CH(2, "ch_cafe", "おかしカフェ", "candy", "rounded", [12]),
    CH(3, "ch_beach", "ビーチ", "desert", "octagon", [13]),
    CH(4, "ch_space", "宇宙ステーション", "space", "hex", [13]),
    CH(5, "ch_sky", "雲の上", "sky", "circle", [14]),
  ],
  bomb: [
    BM(0, "bm_mine", "鉱山", "lava", "octagon", [13]),
    BM(1, "bm_snow", "雪原", "ocean", "circle", [14]),
    BM(2, "bm_candy", "おもちゃ箱", "candy", "box", [12]),
    BM(3, "bm_forest", "森の広場", "forest", "flower", [15]),
    BM(4, "bm_moon", "月面基地", "space", "plus", [14]),
    BM(5, "bm_disco", "ディスコ", "disco", "diamond", [13]),
  ],
};
/** すべてのマップ（id で引ける） */
export const MAP_BY_ID = Object.fromEntries(Object.entries(MAPS).flatMap(([type, l]) => l.map((m) => [m.id, { ...m, type }])));
/** 旧バージョンで使っていた ticking area 名（起動時に片付ける） */
export const OLD_AREAS = ["sm_bd_sky", "sm_bd_candy", "sm_tag_town", "sm_tag_ruins", "sm_mm_mansion", "sm_mm_lodge"];

export const GAME_INFO = {
  blockdrop: { name: "§6§lMETEOR FALL§r", short: "§6メテオフォール", min: 2, max: 16, icon: "icon_blockdrop" },
  tag: { name: "§6§lコイン強奪 鬼ごっこ§r", short: "§6鬼ごっこ", min: 3, max: 16, icon: "icon_tag" },
  murder: { name: "§5§l怪盗をさがせ！§r", short: "§5怪盗さがし", min: 3, max: 12, icon: "icon_murder" },
  spleef: { name: "§f§lSPLEEF§r", short: "§fSPLEEF", min: 2, max: 12, icon: "icon_spleef" },
  color: { name: "§d§lMEMORY COLOR§r", short: "§dおぼえてカラー", min: 2, max: 16, icon: "icon_color" },
  paint: { name: "§a§lPAINT BATTLE§r", short: "§aペイント", min: 2, max: 11, icon: "icon_paint" },
  koth: { name: "§e§lKING OF THE HILL§r", short: "§eKOTH", min: 2, max: 12, icon: "icon_koth" },
  sumo: { name: "§c§lKNOCKBACK SUMO§r", short: "§c相撲", min: 2, max: 10, icon: "icon_sumo" },
  snowball: { name: "§b§l雪合戦§r", short: "§b雪合戦", min: 2, max: 16, icon: "icon_snowball" },
  hide: { name: "§2§l缶けり§r", short: "§2缶けり", min: 3, max: 16, icon: "icon_hide" },
  daruma: { name: "§c§lだるまさんがころんだ§r", short: "§cだるまさん", min: 2, max: 16, icon: "icon_daruma" },
  chairs: { name: "§e§lいす取りゲーム§r", short: "§eいす取り", min: 3, max: 16, icon: "icon_chairs" },
  bomb: { name: "§4§lばくだんリレー§r", short: "§4ばくだん", min: 3, max: 14, icon: "icon_bomb" },
};
/** 床だけのアリーナを使うゲーム（メテオフォール と同じ見せ方） */
export const ARENA_TYPES = ["blockdrop", "spleef", "color", "paint", "koth", "sumo", "chairs", "bomb"];

/** だるまさんがころんだ のコースの位置（建築とゲームで共通） */
export function darumaGeom(m) {
  const c = m.center, F = m.floorY;
  const startZ = c.z - Math.floor(m.len / 2), goalZ = c.z + Math.floor(m.len / 2);
  return { cx: c.x, F, w: m.w, startZ, goalZ, statueZ: goalZ + 12, lamp: { x1: c.x - 3, x2: c.x + 3, y1: F + 11, y2: F + 12, z: goalZ + 7 } };
}

/** マップの観戦地点と範囲 */
export function mapView(type, m) {
  const c = m.center;
  const h = m.half;
  if (ARENA_TYPES.includes(type)) return { spec: { x: c.x + 0.5, y: c.y + 14, z: c.z - h + 2 }, look: { x: c.x, y: c.y, z: c.z }, yMin: m.killY - 20, yMax: c.y + 40 };
  if (type === "snowball") return { spec: { x: c.x - h + 2.5, y: c.y + 14, z: c.z + 0.5 }, look: { x: c.x, y: c.y, z: c.z }, yMin: c.y - 10, yMax: c.y + 40 };
  if (type === "daruma") return { spec: { x: c.x - m.w - 5.5, y: c.y + 10, z: c.z + 0.5 }, look: { x: c.x, y: c.y, z: c.z }, yMin: c.y - 12, yMax: c.y + 40 };
  if (type === "tag" || type === "hide") return { spec: { x: c.x + 0.5, y: c.y + 24, z: c.z - h + 4 }, look: { x: c.x, y: c.y, z: c.z }, yMin: c.y - 10, yMax: c.y + 45 };
  return { spec: { x: c.x + 0.5, y: c.y + 3, z: c.z + 0.5 }, look: { x: c.x, y: c.y, z: c.z + 5 }, yMin: c.y - 8, yMax: c.y + 30 };
}

// ---------- キャラクター ----------
export const CHARS = {
  blaze: {
    name: "ブレイズ", color: "§c", skin: 0, icon: "textures/ui/sm/char_blaze",
    particle: "minecraft:basic_flame_particle",
    desc: "炎のように駆け抜けるスピードスター。",
    ability: "§eスピードI§7 が常に付く（メテオフォール / 鬼ごっこ）",
  },
  frost: {
    name: "フロスト", color: "§b", skin: 1, icon: "textures/ui/sm/char_frost",
    particle: "minecraft:blue_flame_particle",
    desc: "氷の上を跳ねる身軽な少女。",
    ability: "§e跳躍力II§7 が常に付く（メテオフォール / 鬼ごっこ）",
  },
  shadow: {
    name: "シャドウ", color: "§5", skin: 2, icon: "textures/ui/sm/char_shadow",
    particle: "minecraft:basic_smoke_particle",
    desc: "影に溶け込む忍者。",
    ability: "§e開始15秒 透明化§7 ＋ 鬼ごっこで§e煙幕§7を1個持って開始",
  },
  goldie: {
    name: "ゴールディ", color: "§6", skin: 3, icon: "textures/ui/sm/char_goldie",
    particle: "minecraft:villager_happy",
    desc: "お宝に目がないトレジャーハンター。",
    ability: "§eコイン/金§7 を拾うと 25% でボーナス +1",
  },
  stone: {
    name: "ストーン", color: "§7", skin: 4, icon: "textures/ui/sm/char_stone",
    particle: "minecraft:endrod",
    desc: "どっしり構える岩の戦士。",
    ability: "メテオフォール で§e雲パッド§7を1個 / 鬼の硬直時間が§e半分",
  },
};
export const DEFAULT_CHAR = "blaze";

// ---------- ペット / 乗り物 ----------
export const PETS = [
  { id: "slime", name: "§aミニスライム", variant: 0, fly: false, icon: "pet_slime" },
  { id: "bee", name: "§eハチ", variant: 1, fly: true, icon: "pet_bee" },
  { id: "penguin", name: "§fペンギン", variant: 2, fly: false, icon: "pet_penguin" },
  { id: "ghost", name: "§7ゴースト", variant: 3, fly: true, icon: "pet_ghost" },
  { id: "dragon", name: "§5ミニドラゴン", variant: 4, fly: true, icon: "pet_dragon" },
  { id: "robot", name: "§bロボット", variant: 5, fly: false, icon: "pet_robot" },
  { id: "cat", name: "§6ねこ", variant: 6, fly: false, icon: "pet_cat" },
  { id: "bunny", name: "§fうさぎ", variant: 7, fly: false, icon: "pet_bunny" },
  { id: "chick", name: "§eひよこ", variant: 8, fly: false, icon: "pet_chick" },
  { id: "owl", name: "§6フクロウ", variant: 9, fly: true, icon: "pet_owl" },
];
// model: soramatsuri:pet の variant（乗り物の見た目）/ h: 座る面の高さ(px, 大きさ1倍のとき)
export const VEHICLES = [
  { id: "kart", name: "§cゴーカート", model: 10, h: 5, icon: "veh_kart", desc: "地面を走る定番" },
  { id: "hover", name: "§bホバーボード", model: 11, h: 5.5, icon: "veh_hover", desc: "ふわふわ浮く板" },
  { id: "ufo", name: "§aミニUFO", model: 12, h: 9, icon: "veh_ufo", desc: "空飛ぶ円盤" },
  { id: "duck", name: "§eおふろアヒル", model: 13, h: 8, icon: "veh_duck", desc: "ぷかぷかアヒル" },
  { id: "rocket", name: "§cロケット", model: 14, h: 8, icon: "veh_rocket", desc: "火をふくロケット" },
  { id: "carpet", name: "§d魔法のじゅうたん", model: 15, h: 4, icon: "veh_carpet", desc: "空飛ぶじゅうたん" },
  { id: "cloud", name: "§fくも", model: 16, h: 8, icon: "veh_cloud", desc: "もこもこの雲" },
  { id: "broom", name: "§5魔法のほうき", model: 17, h: 6.6, icon: "veh_broom", desc: "魔女のほうき" },
];
export const VEHICLE_SCALE = 1.6;
// 乗り物のスピード（設定で 1～5 を選ぶ。3 がふつう）
export const VEHICLE_SPEEDS = [
  { name: "とてもゆっくり", move: 0.12 },
  { name: "ゆっくり", move: 0.17 },
  { name: "ふつう", move: 0.23 },
  { name: "はやい", move: 0.3 },
  { name: "とてもはやい", move: 0.4 },
];

// ---------- 拾い物 (soramatsuri:pickup の variant) ----------
export const PICK = {
  coin: 0, bigcoin: 1, bow: 2, gold: 3, feather: 4, sugar: 5, ink: 6, slime: 7,
  membrane: 8, snowball: 9, oni: 10, star: 11, icon_bd: 12, icon_knife: 13, icon_char: 14,
  icon_daruma: 15, icon_chairs: 16, icon_bomb: 17,
};

/** UI テーマ（RP/textures/ui/sm/th/<id>_*.png と対応。tools/gen_ui_v4.py で生成） */
export const UI_THEMES = [
  { id: "royal", name: "§d§lロイヤル", desc: "紫と金のクラシック" },
  { id: "honey", name: "§6§lマリーゴールド", desc: "あたたかい山吹色" },
  { id: "ocean", name: "§b§lオーシャン", desc: "深い海の青" },
  { id: "sakura", name: "§d§lサクラ", desc: "やさしい桜色" },
  { id: "neon", name: "§a§lネオン", desc: "黒地に光るネオン" },
  { id: "sunset", name: "§c§lサンセット", desc: "夕焼けのオレンジ" },
  { id: "mint", name: "§3§lミント", desc: "さわやかなミント" },
  { id: "midnight", name: "§7§lミッドナイト", desc: "落ち着いた夜の銀色" },
];

export const BOT_NAMES = [
  "Haru", "Sora", "Riku", "Yui", "Mio", "Ren", "Kai", "Nana",
  "Taku", "Emi", "Sho", "Aoi", "Rin", "Yuto", "Koko", "Gin",
];

export const DIFFICULTY = [
  { name: "§aかんたん", speed: 0.82, aim: 0.4, react: 1.6 },
  { name: "§eふつう", speed: 1.0, aim: 0.62, react: 1.0 },
  { name: "§cむずかしい", speed: 1.13, aim: 0.82, react: 0.6 },
  { name: "§6超難しい", speed: 1.23, aim: 0.9, react: 0.45 },
  { name: "§4超超むずかしい", speed: 1.32, aim: 0.95, react: 0.33 },
  { name: "§5§l超超超難しい", speed: 1.42, aim: 1.0, react: 0.24 },
];

// ---------- ブロック (新旧 ID のフォールバック付き) ----------
const c = (color) => [`minecraft:${color}_concrete`, "minecraft:stone"];
export const B = {
  air: ["minecraft:air"],
  barrier: ["minecraft:barrier"],
  quartz: ["minecraft:smooth_quartz", "minecraft:quartz_block"],
  quartzBricks: ["minecraft:quartz_bricks", "minecraft:quartz_block"],
  seaLantern: ["minecraft:sea_lantern"],
  glowstone: ["minecraft:glowstone"],
  shroomlight: ["minecraft:shroomlight", "minecraft:glowstone"],
  glass: ["minecraft:glass"],
  lbGlass: ["minecraft:light_blue_stained_glass", "minecraft:glass"],
  whiteGlass: ["minecraft:white_stained_glass", "minecraft:glass"],
  pinkGlass: ["minecraft:pink_stained_glass", "minecraft:glass"],
  stone: ["minecraft:stone"],
  andesite: ["minecraft:andesite", "minecraft:stone"],
  cobble: ["minecraft:cobblestone"],
  mossy: ["minecraft:mossy_cobblestone", "minecraft:cobblestone"],
  stoneBricks: ["minecraft:stone_bricks", "minecraft:stonebrick"],
  mossyBricks: ["minecraft:mossy_stone_bricks", "minecraft:stone_bricks", "minecraft:stonebrick"],
  crackedBricks: ["minecraft:cracked_stone_bricks", "minecraft:stone_bricks", "minecraft:stonebrick"],
  chiseledBricks: ["minecraft:chiseled_stone_bricks", "minecraft:stone_bricks", "minecraft:stonebrick"],
  bricks: ["minecraft:brick_block", "minecraft:bricks"],
  smoothStone: ["minecraft:smooth_stone", "minecraft:stone"],
  grass: ["minecraft:grass_block", "minecraft:grass"],
  dirt: ["minecraft:dirt"],
  coarseDirt: ["minecraft:coarse_dirt", "minecraft:dirt"],
  path: ["minecraft:grass_path", "minecraft:dirt_path", "minecraft:dirt"],
  sand: ["minecraft:sand"],
  oakLog: ["minecraft:oak_log", "minecraft:log"],
  spruceLog: ["minecraft:spruce_log", "minecraft:log"],
  jungleLog: ["minecraft:jungle_log", "minecraft:log"],
  darkOakLog: ["minecraft:dark_oak_log", "minecraft:log2"],
  oakLeaves: ["minecraft:oak_leaves", "minecraft:leaves"],
  jungleLeaves: ["minecraft:jungle_leaves", "minecraft:leaves"],
  spruceLeaves: ["minecraft:spruce_leaves", "minecraft:leaves"],
  oakPlanks: ["minecraft:oak_planks", "minecraft:planks"],
  sprucePlanks: ["minecraft:spruce_planks", "minecraft:planks"],
  darkOakPlanks: ["minecraft:dark_oak_planks", "minecraft:planks"],
  birchPlanks: ["minecraft:birch_planks", "minecraft:planks"],
  bookshelf: ["minecraft:bookshelf"],
  hay: ["minecraft:hay_block"],
  gold: ["minecraft:gold_block"],
  prismarine: ["minecraft:prismarine_bricks", "minecraft:prismarine"],
  lantern: ["minecraft:lantern", "minecraft:glowstone"],
  web: ["minecraft:web", "minecraft:cobweb"],
  poppy: ["minecraft:poppy", "minecraft:red_flower"],
  dandelion: ["minecraft:dandelion", "minecraft:yellow_flower"],
  cobbleWall: ["minecraft:cobblestone_wall"],
  oakFence: ["minecraft:oak_fence", "minecraft:fence"],
  snow: ["minecraft:snow"],
  packedIce: ["minecraft:packed_ice"],
  moss: ["minecraft:moss_block", "minecraft:grass_block"],
  vine: ["minecraft:vine"],
  melon: ["minecraft:melon_block", "minecraft:pumpkin"],
  white: c("white"), lightBlue: c("light_blue"), cyan: c("cyan"), blue: c("blue"),
  lime: c("lime"), green: c("green"), yellow: c("yellow"), orange: c("orange"),
  red: c("red"), pink: c("pink"), magenta: c("magenta"), purple: c("purple"),
  black: c("black"), gray: c("gray"), lightGray: c("light_gray"), brown: c("brown"),
  redCarpet: ["minecraft:red_carpet", "minecraft:air"],
  whiteCarpet: ["minecraft:white_carpet", "minecraft:air"],
  limeCarpet: ["minecraft:lime_carpet", "minecraft:air"],
  purpleCarpet: ["minecraft:purple_carpet", "minecraft:air"],
  greenCarpet: ["minecraft:green_carpet", "minecraft:air"],
  blueCarpet: ["minecraft:blue_carpet", "minecraft:air"],
  brownCarpet: ["minecraft:brown_carpet", "minecraft:air"],
  whiteWool: ["minecraft:white_wool", "minecraft:wool"],
  redWool: ["minecraft:red_wool", "minecraft:wool"],
  blueWool: ["minecraft:blue_wool", "minecraft:wool"],
  blackWool: ["minecraft:black_wool", "minecraft:wool"],
  greenWool: ["minecraft:green_wool", "minecraft:wool"],
  yellowWool: ["minecraft:yellow_wool", "minecraft:wool"],
  pinkWool: ["minecraft:pink_wool", "minecraft:wool"],
  sandstone: ["minecraft:sandstone"],
  cutSandstone: ["minecraft:cut_sandstone", "minecraft:sandstone"],
  chiseledSandstone: ["minecraft:chiseled_sandstone", "minecraft:sandstone"],
  smoothSandstone: ["minecraft:smooth_sandstone", "minecraft:sandstone"],
  redSand: ["minecraft:red_sand", "minecraft:sand"],
  redSandstone: ["minecraft:red_sandstone", "minecraft:sandstone"],
  terracotta: ["minecraft:hardened_clay", "minecraft:terracotta", "minecraft:brick_block"],
  orangeTerracotta: ["minecraft:orange_terracotta", "minecraft:hardened_clay"],
  whiteTerracotta: ["minecraft:white_terracotta", "minecraft:hardened_clay"],
  netherBricks: ["minecraft:nether_brick", "minecraft:nether_bricks", "minecraft:brick_block"],
  redNetherBricks: ["minecraft:red_nether_brick", "minecraft:red_nether_bricks", "minecraft:nether_brick"],
  netherrack: ["minecraft:netherrack", "minecraft:red_concrete"],
  blackstone: ["minecraft:polished_blackstone_bricks", "minecraft:blackstone", "minecraft:black_concrete"],
  crimsonPlanks: ["minecraft:crimson_planks", "minecraft:dark_oak_planks"],
  warpedPlanks: ["minecraft:warped_planks", "minecraft:prismarine"],
  crimsonStem: ["minecraft:crimson_stem", "minecraft:dark_oak_log"],
  warpedWart: ["minecraft:warped_wart_block", "minecraft:cyan_concrete"],
  netherWart: ["minecraft:nether_wart_block", "minecraft:red_concrete"],
  endStone: ["minecraft:end_bricks", "minecraft:end_stone", "minecraft:sandstone"],
  purpur: ["minecraft:purpur_block", "minecraft:purple_concrete"],
  obsidian: ["minecraft:obsidian"],
  ice: ["minecraft:packed_ice"],
  blueIce: ["minecraft:blue_ice", "minecraft:packed_ice"],
  snowBlock: ["minecraft:snow"],
  birchLog: ["minecraft:birch_log", "minecraft:log"],
  birchLeaves: ["minecraft:birch_leaves", "minecraft:leaves"],
  cherryLeaves: ["minecraft:cherry_leaves", "minecraft:pink_wool"],
  cherryPlanks: ["minecraft:cherry_planks", "minecraft:birch_planks"],
  cherryLog: ["minecraft:cherry_log", "minecraft:birch_log"],
  acaciaPlanks: ["minecraft:acacia_planks", "minecraft:planks"],
  junglePlanks: ["minecraft:jungle_planks", "minecraft:planks"],
  bambooPlanks: ["minecraft:bamboo_planks", "minecraft:birch_planks"],
  deepslateBricks: ["minecraft:deepslate_bricks", "minecraft:stone_bricks"],
  deepslateTiles: ["minecraft:deepslate_tiles", "minecraft:stone_bricks"],
  polishedDeepslate: ["minecraft:polished_deepslate", "minecraft:smooth_stone"],
  copper: ["minecraft:cut_copper", "minecraft:copper_block", "minecraft:orange_concrete"],
  oxCopper: ["minecraft:oxidized_cut_copper", "minecraft:oxidized_copper", "minecraft:cyan_concrete"],
  iron: ["minecraft:iron_block"],
  diamond: ["minecraft:diamond_block"],
  emerald: ["minecraft:emerald_block"],
  lapis: ["minecraft:lapis_block"],
  redstoneLamp: ["minecraft:redstone_lamp", "minecraft:glowstone"],
  froglight: ["minecraft:pearlescent_froglight", "minecraft:sea_lantern"],
  ochreLight: ["minecraft:ochre_froglight", "minecraft:glowstone"],
  verdantLight: ["minecraft:verdant_froglight", "minecraft:sea_lantern"],
  endRod: ["minecraft:end_rod", "minecraft:glowstone"],
  mushroomRed: ["minecraft:red_mushroom_block", "minecraft:red_concrete"],
  mushroomStem: ["minecraft:mushroom_stem", "minecraft:white_concrete"],
  water: ["minecraft:water"],
  mudBricks: ["minecraft:mud_bricks", "minecraft:bricks"],
  calcite: ["minecraft:calcite", "minecraft:white_concrete"],
  amethyst: ["minecraft:amethyst_block", "minecraft:purple_concrete"],
  tinted: ["minecraft:tinted_glass", "minecraft:black_stained_glass", "minecraft:glass"],
  blackGlass: ["minecraft:black_stained_glass", "minecraft:glass"],
  cyanGlass: ["minecraft:cyan_stained_glass", "minecraft:glass"],
  purpleGlass: ["minecraft:purple_stained_glass", "minecraft:glass"],
  orangeGlass: ["minecraft:orange_stained_glass", "minecraft:glass"],
  yellowGlass: ["minecraft:yellow_stained_glass", "minecraft:glass"],
  limeGlass: ["minecraft:lime_stained_glass", "minecraft:glass"],
  redGlass: ["minecraft:red_stained_glass", "minecraft:glass"],
  yellowCarpet: ["minecraft:yellow_carpet", "minecraft:air"],
  cyanCarpet: ["minecraft:cyan_carpet", "minecraft:air"],
  blackCarpet: ["minecraft:black_carpet", "minecraft:air"],
  grayCarpet: ["minecraft:gray_carpet", "minecraft:air"],
  pinkCarpet: ["minecraft:pink_carpet", "minecraft:air"],
  orangeCarpet: ["minecraft:orange_carpet", "minecraft:air"],
  lightBlueCarpet: ["minecraft:light_blue_carpet", "minecraft:air"],
  spruceFence: ["minecraft:spruce_fence", "minecraft:oak_fence", "minecraft:fence"],
  netherFence: ["minecraft:nether_brick_fence", "minecraft:oak_fence", "minecraft:fence"],
  ironBars: ["minecraft:iron_bars"],
  chain: ["minecraft:chain", "minecraft:iron_bars"],
  soulLantern: ["minecraft:soul_lantern", "minecraft:lantern"],
  cake: ["minecraft:cake", "minecraft:pink_wool"],
  pumpkin: ["minecraft:carved_pumpkin", "minecraft:pumpkin"],
  jackOLantern: ["minecraft:lit_pumpkin", "minecraft:jack_o_lantern", "minecraft:glowstone"],
  barrel: ["minecraft:barrel", "minecraft:oak_planks"],
  craftingTable: ["minecraft:crafting_table"],
  furnace: ["minecraft:furnace"],
  anvil: ["minecraft:anvil"],
  loom: ["minecraft:loom", "minecraft:oak_planks"],
  cauldron: ["minecraft:cauldron", "minecraft:stone"],
  enchanting: ["minecraft:enchanting_table", "minecraft:obsidian"],
  brewing: ["minecraft:brewing_stand", "minecraft:lantern"],
  flowerPot: ["minecraft:flower_pot", "minecraft:air"],
  bell: ["minecraft:bell", "minecraft:gold_block"],
  campfire: ["minecraft:campfire", "minecraft:shroomlight"],
  slime: ["minecraft:slime", "minecraft:lime_concrete"],
  cryingObsidian: ["minecraft:crying_obsidian", "minecraft:obsidian"],
  speedTile: ["minecraft:light_blue_glazed_terracotta", "minecraft:light_blue_concrete"],
  grate: ["minecraft:copper_grate", "minecraft:deepslate_tiles", "minecraft:stone_bricks"],
  observer: ["minecraft:observer", "minecraft:black_concrete"],
};
