// =============================================================
//  前の版のセーブデータを引き継ぐ（キーの頭を "hv:" → "sm:" に変えたため）
//  ワールドとプレイヤーの dynamic property を新しい名前へコピーして、古いほうは消す
// =============================================================
import { world } from "@minecraft/server";

const OLD = "hv:";
const NEW = "sm:";

function moveProps(holder) {
  let ids = [];
  try {
    ids = holder.getDynamicPropertyIds?.() ?? [];
  } catch {
    return;
  }
  for (const id of ids) {
    if (!id.startsWith(OLD)) continue;
    try {
      const nid = NEW + id.slice(OLD.length);
      if (holder.getDynamicProperty(nid) === undefined) holder.setDynamicProperty(nid, holder.getDynamicProperty(id));
      holder.setDynamicProperty(id, undefined);
    } catch {
      /* ignore */
    }
  }
}

/** 古いタグ（hv:〜）も消す */
function dropOldTags(entity) {
  try {
    for (const t of entity.getTags()) if (t.startsWith(OLD)) entity.removeTag(t);
  } catch {
    /* ignore */
  }
}

export function migrateWorld() {
  moveProps(world);
}
export function migratePlayer(player) {
  moveProps(player);
  dropOldTags(player);
}
