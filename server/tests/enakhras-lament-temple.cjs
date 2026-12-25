// The temple's own NPC spawns for the Enakhra's Lament tests: the harness loads the map, not data/definitions/npc-spawns.json.
const h = require('./quest-capture-harness.cjs');
const ROWS = require('../data/definitions/npc-spawns.json');

const inTemple = ({ x, y }) => x >= 3070 && x <= 3140 && y >= 9280 && y <= 9345;
const bySurfaceStatue = ({ x, y }) => x === 3191 && y === 2926;
const spawned = [];

/** Spawns the data's rows once for the whole file. */
function spawnTemple() {
  for (const { id, x, y, level } of ROWS.filter((row) => inTemple(row) || bySurfaceStatue(row))) {
    const npc = h.core.NPC.create(id, new h.core.Location(x, y, level));
    h.core.World.getNpcs().add(npc);
    spawned.push(npc);
  }
  return spawned;
}

/** [form, x, y, plane] of every one of them this player sees. */
const seen = (f) => spawned.filter((npc) => npc.isVisibleTo?.(f.player) !== false && npc.getContentId(f.player) !== npc.getId() || npc.getId() === 3568)
  .map((npc) => [npc.getContentId(f.player), npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()])
  .filter(([id]) => id > 0).sort((a, b) => a[0] - b[0]);

/** The world's NPC that shows this form to this player. */
const shownAs = (f, id) => spawned.find((npc) => npc.getContentId(f.player) === id);

module.exports = { spawnTemple, seen, shownAs, spawned };
