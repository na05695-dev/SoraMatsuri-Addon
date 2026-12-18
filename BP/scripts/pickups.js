// =============================================================
//  拾い物エンティティ (soramatsuri:pickup)
//  コイン・弓・パワーアップなどを「くるくる回る大きなアイコン」で表示。
//  バニラのアイテムではないので勝手に拾われない → 拾得はすべてスクリプトで判定
// =============================================================
import { PICK } from "./config.js";
import { dim, valid, dist } from "./util.js";

export const PICKUP_TYPE = "soramatsuri:pickup";

export function spawnPickup(kind, loc, label = "") {
  try {
    const e = dim().spawnEntity(PICKUP_TYPE, { x: loc.x, y: loc.y + 0.25, z: loc.z });
    e.triggerEvent(`sm:v${PICK[kind]}`);
    e.addTag("sm:pickup");
    e.addTag(`sm:k_${kind}`);
    e.nameTag = label;
    e.kind = kind;
    return e;
  } catch {
    return undefined;
  }
}

export function kindOf(e) {
  if (e?.kind) return e.kind;
  try {
    const t = e.getTags().find((t) => t.startsWith("sm:k_"));
    return t ? t.slice(5) : undefined;
  } catch {
    return undefined;
  }
}

export function removePickup(e) {
  try {
    if (valid(e)) e.remove();
  } catch {
    /* ignore */
  }
}

/** 拾い物の中で loc に一番近く、range 以内のものを返す */
export function nearestPickup(list, loc, range) {
  let best, bd = range;
  for (const e of list) {
    if (!valid(e)) continue;
    const d = dist(e.location, { x: loc.x, y: loc.y + 0.6, z: loc.z });
    if (d < bd) [best, bd] = [e, d];
  }
  return best;
}

export function allPickups() {
  try {
    return dim().getEntities({ type: PICKUP_TYPE });
  } catch {
    return [];
  }
}
