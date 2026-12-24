// Run after `npx tsc --build`: node --test tests/login-cleanup-bounds.test.cjs
//
// What a login puts right for a player saved inside an activity leaves everyone else alone: a completed quest's
// clean-up keeps ordinary items, and the open ground beside an activity is not part of it.
// Real plugins, cache, collision, Player, PlayerSave and its file format.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const OPEN_GROUND = {
  "the Resource Area's east fence": { from: [3184, 3946, 0], tiles: [[3197, 3944, 0], [3197, 3934, 0], [3197, 3925, 0]] },
  "the hespori's nest": { from: [3497, 3355, 0], tiles: [[3500, 3345, 0], [3510, 3346, 0], [3502, 3370, 0], [3500, 3350, 0]] },
  "the drift net cavern": { from: [3729, 10294, 1], tiles: [[3730, 10285, 1], [3731, 10288, 1], [3748, 10288, 1], [3752, 10291, 1]] },
  "the Tithe Farm": { from: [1804, 3501, 0], tiles: [[1806, 3508, 0], [1820, 3517, 0], [1838, 3512, 0], [1838, 3486, 0]] },
};
/** Saved inside: the login still has its say. */
const INSIDE = {
  "the Resource Area": { tile: [3195, 3924, 0], to: [3184, 3945, 0] },
  "the hespori's nest": { tile: [3508, 3355, 0], to: [3497, 3355, 0] },
  "the drift net cavern": { tile: [3740, 10288, 1], to: [3729, 10294, 1] },
};

before(() => h.setup([[3197, 3934], [3500, 3355], [3740, 10295], [3740, 10230], [1820, 3500], [1820, 3530], [3222, 3218]]));
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const carried = (f) => f.player.getInventory().getItems().filter((item) => item.getId() > 0).map((item) => `${item.getId()}x${item.getAmount()}`);

/** The player's save, read back from its file format by a new login. */
function relogin(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  const next = h.actor(t, { at: [3222, 3218, 0], done: [] });
  save.applyToPlayer(next.player);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  h.ticks(next, 3);
  return next;
}

/** Whether `tile` is walked to from `from`, over the map's own collision. */
function walks(from, tile) {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const seen = new Set([from.slice(0, 2).join()]);
  const queue = [from];
  for (const [x, y] of queue) {
    if (x === tile[0] && y === tile[1]) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${x + dx},${y + dy}`;
      if (seen.has(key) || Math.abs(x + dx - from[0]) > 60 || Math.abs(y + dy - from[1]) > 60) continue;
      if (!RegionManager.canMove(x, y, x + dx, y + dy, from[2], 1, 1, null)) continue;
      seen.add(key);
      queue.push([x + dx, y + dy]);
    }
  }
  return false;
}

test("Icthlarin's Little Helper: sap, salt and linen carried after the quest are the player's", (t) => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [3222, 3218, 0], done: ["ictlharins_little_helper"] });
  for (const id of [I.BUCKET_OF_SAP, I.PILE_OF_SALT, I.LINEN, I.SPHINXS_TOKEN]) f.player.getInventory().adds(id, 1);
  assert.deepEqual(carried(relogin(t, f)), [`${I.BUCKET_OF_SAP}x1`, `${I.PILE_OF_SALT}x1`, `${I.LINEN}x1`], "only the quest's own token goes");
});

for (const [place, { from, tiles }] of Object.entries(OPEN_GROUND)) {
  test(`Beside ${place}, a login moves nobody and takes nothing`, (t) => {
    const own = [[13423, 5], [13420, 1], [1319, 1]]; // Golovanova seeds, Gricoller's fertiliser, a rune 2h sword
    for (const tile of tiles) {
      assert.equal(walks(from, tile), true, `${tile} is open ground`);
      const f = h.actor(t, { at: tile, done: [] });
      for (const [id, amount] of own) f.player.getInventory().adds(id, amount);
      const next = relogin(t, f);
      assert.deepEqual(at(next), tile);
      next.player.moveTo(new h.core.Location(3222, 3218, 0));
      h.ticks(next, 3);
      assert.deepEqual(carried(next), own.map(([id, amount]) => `${id}x${amount}`));
    }
  });
}

for (const [place, { tile, to }] of Object.entries(INSIDE)) {
  test(`Inside ${place}, a login still brings the player out`, (t) => {
    assert.deepEqual(at(relogin(t, h.actor(t, { at: tile, done: [] }))), to);
  });
}

test("Inside the Tithe Farm, a login still starts the farm", (t) => {
  for (const tile of [[1805, 3501, 0], [1807, 3516, 0], [1835, 3487, 0], [1840, 3503, 0]]) {
    const next = relogin(t, h.actor(t, { at: tile, done: [] }));
    assert.deepEqual(at(next), tile);
    assert.ok(next.player.getPrivateArea(), `${tile} is the farm`);
  }
});
