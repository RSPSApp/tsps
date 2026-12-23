"use strict";

// The crunchies and beer left out for Santa in the children's houses (Wiki item pages: tiles and the 100 tick
// respawn). They belong to the event, so they respawn here rather than from the world's own ground item list.
const { supplies } = require("./data/christmas-2026-scene.json");
const TASK_KEY = "christmas-2026:supplies";
// Wiki, Festive chocchip crunchies: the plate in Angela's house cannot be picked up, by hand or by telegrab.
const FIXED = Object.freeze({ symbol: "xmas26_chocchip_crunchies", x: 3236, y: 3413 });
const placed = new Map();
let open_ = false;

function put(api, symbol, [x, y]) {
  const c = api.core, id = c.CacheDefinitions.getObjId(symbol);
  if (id === null) throw new Error("Missing Christmas 2026 supply " + symbol);
  const item = new c.ItemOnGround(c.GroundItemState.SEEN_BY_EVERYONE, undefined, new c.Location(x, y, 0), new c.Item(id, 1), false, -1, null, true);
  placed.set(c.ItemOnGroundManager.register(item), { symbol, tile: [x, y] });
}
function open(api) {
  if (open_) return;
  open_ = true;
  for (const { symbol, tiles } of supplies.items) for (const tile of tiles) put(api, symbol, tile);
}
function close(api) {
  open_ = false;
  api.core.TaskManager.cancelTasks(TASK_KEY);
  for (const item of placed.keys()) if (!item.isPendingRemoval()) api.core.ItemOnGroundManager.deregister(item);
  placed.clear();
}
/** Answers a take by hand and Telekinetic Grab, which asks before it spends its runes. */
function refuseFixed(event) {
  const row = placed.get(event.groundItem);
  if (row && row.symbol === FIXED.symbol && row.tile[0] === FIXED.x && row.tile[1] === FIXED.y) event.allow = false;
}
function taken(api, event) {
  const row = placed.get(event.groundItem);
  if (!row) return;
  placed.delete(event.groundItem);
  api.core.TaskManager.submit(new api.core.CountdownTask(TASK_KEY, supplies.respawn, () => { if (open_) put(api, row.symbol, row.tile); }));
}

module.exports = { open, close, refuseFixed, taken };
