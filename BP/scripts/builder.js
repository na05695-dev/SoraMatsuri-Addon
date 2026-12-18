// =============================================================
//  ブロック建築キュー
//  ・fill はコマンド、模様付きブロックは setPermutation
//  ・チャンク未ロードの場所は読み込まれるまで待つ
//  ・1 tick あたりの処理量を制限してラグを防ぐ
// =============================================================
import { system } from "@minecraft/server";
import { dim, perm, getBlock, log } from "./util.js";

// 通常キュー（マップの裏建築）と優先キュー（試合準備）
const normalQ = { q: [], h: 0, stall: 0 };
const urgentQ = { q: [], h: 0, stall: 0 };
let target = normalQ;
let cur = normalQ;

/** fn の中で積んだ建築を優先キューに入れる（試合の準備など） */
export function urgent(fn) {
  const prev = target;
  target = urgentQ;
  try {
    fn();
  } finally {
    target = prev;
  }
}

const MAX_FILL_VOLUME = 32768;

export function fill(x1, y1, z1, x2, y2, z2, ids, mode = "") {
  target.q.push({
    t: "f",
    a: { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) },
    b: { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) },
    ids,
    mode,
  });
}

export function set(x, y, z, ids) {
  target.q.push({ t: "s", x, y, z, ids });
}

/** キューがここまで進んだら fn を実行 */
export function after(fn) {
  target.q.push({ t: "c", fn });
}

export function busy() {
  return normalQ.q.length - normalQ.h + urgentQ.q.length - urgentQ.h > 0;
}

export function pending() {
  return normalQ.q.length - normalQ.h;
}

function loaded(op) {
  if (op.t === "s") return !!getBlock(op.x, op.y, op.z);
  const { a, b } = op;
  const mx = Math.floor((a.x + b.x) / 2);
  const mz = Math.floor((a.z + b.z) / 2);
  return !!getBlock(a.x, a.y, a.z) && !!getBlock(b.x, b.y, b.z) && !!getBlock(mx, a.y, mz) &&
    !!getBlock(a.x, a.y, b.z) && !!getBlock(b.x, a.y, a.z);
}

function runFill(op) {
  const { a, b } = op;
  const vol = (b.x - a.x + 1) * (b.y - a.y + 1) * (b.z - a.z + 1);
  if (vol > MAX_FILL_VOLUME) {
    // 分割して先頭に戻す
    const parts = [];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    if (dx >= dz && dx >= dy) {
      const m = Math.floor((a.x + b.x) / 2);
      parts.push({ ...op, a: { ...a }, b: { ...b, x: m } }, { ...op, a: { ...a, x: m + 1 }, b: { ...b } });
    } else if (dz >= dy) {
      const m = Math.floor((a.z + b.z) / 2);
      parts.push({ ...op, a: { ...a }, b: { ...b, z: m } }, { ...op, a: { ...a, z: m + 1 }, b: { ...b } });
    } else {
      const m = Math.floor((a.y + b.y) / 2);
      parts.push({ ...op, a: { ...a }, b: { ...b, y: m } }, { ...op, a: { ...a, y: m + 1 }, b: { ...b } });
    }
    cur.q.splice(cur.h, 0, ...parts);
    return 0;
  }
  const p = perm(op.ids);
  if (!p) return 1;
  try {
    dim().runCommand(`fill ${a.x} ${a.y} ${a.z} ${b.x} ${b.y} ${b.z} ${p.id} ${op.mode}`.trim());
  } catch (e) {
    // 一部が未ロードなどで失敗した場合も先へ進む（無限ループ防止）
  }
  return 40;
}

function runSet(op) {
  const p = perm(op.ids);
  if (!p) return 1;
  const b = getBlock(op.x, op.y, op.z);
  if (b) {
    try {
      b.setPermutation(p.perm);
    } catch {
      /* ignore */
    }
  }
  return 1;
}

function runQueue(Q, budget) {
  cur = Q;
  while (Q.h < Q.q.length && budget > 0) {
    const op = Q.q[Q.h];
    if (op.t === "c") {
      Q.h++;
      try {
        op.fn();
      } catch (e) {
        log("builder callback error", e, e?.stack);
      }
      continue;
    }
    if (!loaded(op)) {
      Q.stall++;
      if (Q.stall > 20 * 40) {
        // 40 秒待っても読み込まれない → スキップ
        log("builder: skip unloaded op", JSON.stringify(op.a ?? op));
        Q.h++;
        Q.stall = 0;
      }
      break;
    }
    Q.stall = 0;
    Q.h++;
    budget -= op.t === "f" ? runFill(op) : runSet(op);
  }
  if (Q.h > 2000 || Q.h >= Q.q.length) {
    Q.q.splice(0, Q.h);
    Q.h = 0;
  }
  return budget;
}

system.runInterval(() => {
  const left = runQueue(urgentQ, 900);
  if (urgentQ.h < urgentQ.q.length && urgentQ.stall === 0) return; // 優先キューが終わるまで待つ
  runQueue(normalQ, Math.max(300, left));
}, 1);
