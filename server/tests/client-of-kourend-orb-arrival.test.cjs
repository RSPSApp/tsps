// Run after `yarn build`: node --test tests/client-of-kourend-orb-arrival.test.cjs
//
// The mysterious orb activated by the Dark Altar, against public rsprox.com recordings on normal worlds
// (docs/quests/client-of-kourend/README.md). Real packets and world ticks, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { worldTick } = require("./capture-diff.cjs");

const ALTAR_TILE = [1708, 3882, 0]; // where 68af9cfd's player arrives (tick 5263)
const APPROACH = [1712, 3884, 0];
const BUSY = 12393, PROGRESS = 5619;
const SCAN = 2721, SCAN_SOUND = 1900, GLASS_SOUND = 2127;
const STAGE_ORB = 3, STAGE_USED = 4;
const ACTIVATE_OPTION = 2;
let core;

before(async () => {
  h.key = "client_of_kourend";
  await h.setup([ALTAR_TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const orbs = (f) => f.player.getInventory().getAmount(core.ItemIdentifiers.MYSTERIOUS_ORB);
const busy = (f) => f.player.getPacketSender().getVarbit(BUSY);
const ticks = (f, count) => { for (let i = 0; i < count; i++) worldTick(h, f); };
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
function useItem(f, name, option, optionIndex) {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: core.CacheDefinitions.getComponentId("inventory:items"), slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option, optionIndex }]);
}
const activate = (f) => useItem(f, "MYSTERIOUS_ORB", "Activate", ACTIVATE_OPTION);

function actor(t, at) {
  const f = h.actor(t, { stage: STAGE_ORB, at, items: [core.ItemIdentifiers.MYSTERIOUS_ORB], done: ["x_marks_the_spot"] });
  ticks(f, 4);
  t.after(() => ticks(f, 6));
  return f;
}

/** Walks to the tile; returns on the tick of the last step. */
async function arrive(f, tile) {
  await walk(f, tile);
  for (let i = 0; i < 12 && where(f).join() !== tile.join(); i++) worldTick(h, f);
  assert.deepEqual(where(f), tile);
}

/** What the scene sends, in ticks from `from`. */
function scene(f, from) {
  const calls = (name, id) => f.calls.filter((c) => c.name === name && c.args[0] === id && c.tick >= from);
  return {
    busy: calls("sendVarbit", BUSY).map((c) => [c.tick - from, c.args[1]]),
    scan: f.animations.filter((a) => a.id === SCAN && a.tick >= from).map((a) => a.tick - from),
    scanSound: calls("sendSoundEffect", SCAN_SOUND).map((c) => c.tick - from),
    glass: calls("sendSoundEffect", GLASS_SOUND).map((c) => c.tick - from),
    progress: calls("sendVarbit", PROGRESS).map((c) => [c.tick - from, c.args[1]]),
  };
}
const NOTHING = { scan: [], scanSound: [], glass: [], progress: [] };

// 68af9cfd89fc42c7ba5ec91a8eedd215: last step 5263, click and busy 5264, scan 5265, shatter 5267.
test("clicked the tick after the last step, the orb is held up a tick later", async (t) => {
  const f = actor(t, APPROACH);
  await arrive(f, ALTAR_TILE);
  await activate(f);
  const clicked = f.tick + 1; // the tick the click is handled
  ticks(f, 6);
  // Live keeps busy until the chat closes; ours ends it with the scan.
  assert.deepEqual(scene(f, clicked), { busy: [[0, 1], [3, 0]], scan: [1], scanSound: [1], glass: [3], progress: [[3, 5]] });
  assert.equal(h.stage(f), STAGE_USED);
  assert.equal(orbs(f), 0);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BROKEN_GLASS_2), 1);
});

// 5c8ae8c829da478b939bae20312d2231 tick 1793 (last step 1790), fdc9b203a59649b395a57324299c9322 tick 1651 (1649).
test("a player who has stood there a tick or more holds it up at once", async (t) => {
  for (const stood of [1, 2]) {
    const f = actor(t, APPROACH);
    await arrive(f, ALTAR_TILE);
    ticks(f, stood);
    await activate(f);
    const clicked = f.tick + 1;
    ticks(f, 6);
    assert.deepEqual(scene(f, clicked), { busy: [[0, 1], [2, 0]], scan: [0], scanSound: [0], glass: [2], progress: [[2, 5]] }, `${stood}`);
  }
});

test("a second click, in the same tick or later, does nothing", async (t) => {
  for (const walked of [true, false]) {
    const f = actor(t, APPROACH);
    await arrive(f, ALTAR_TILE);
    if (!walked) ticks(f, 3);
    await activate(f);
    await activate(f);
    const clicked = f.tick + 1;
    worldTick(h, f);
    await activate(f);
    ticks(f, 6);
    const delay = walked ? 1 : 0;
    assert.deepEqual(scene(f, clicked), { busy: [[0, 1], [2 + delay, 0]], scan: [delay], scanSound: [delay], glass: [2 + delay], progress: [[2 + delay, 5]] });
  }
});

test("away from the altar the click still answers at once", async (t) => {
  const f = actor(t, [1690, 3882, 0]);
  await activate(f);
  worldTick(h, f);
  assert.match(h.shown(f)?.text ?? "", /doesn't seem to respond/);
  assert.equal(busy(f), 0);
});

// Ours from here: no public recording shows a player leaving between the click and the shatter.
const LEAVE = {
  "being moved": (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
  "a teleport under way": (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "a death": (f) => f.player.setHitpoints(0),
  "the orb gone": (f) => f.player.getInventory().deleteNumber(core.ItemIdentifiers.MYSTERIOUS_ORB, 1),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} in the arrive delay holds nothing up; during the scan nothing shatters; and the player is not left busy`, async (t) => {
    for (const later of [1, 2]) {
      const f = actor(t, APPROACH);
      await arrive(f, ALTAR_TILE);
      await activate(f);
      const clicked = f.tick + 1;
      ticks(f, later);
      assert.equal(busy(f), 1);
      leave(f);
      ticks(f, 8);
      const seen = scene(f, clicked);
      assert.deepEqual([seen.scan, seen.glass, seen.progress], [later === 1 ? [] : [1], NOTHING.glass, NOTHING.progress], `${later}`);
      assert.equal(busy(f), 0, `${later}`);
      assert.equal(h.stage(f), STAGE_ORB);
    }
  });
}

test("a step off and back during the scan changes nothing, and the orb can be used again after a failed try", async (t) => {
  const f = actor(t, APPROACH);
  await arrive(f, ALTAR_TILE);
  await activate(f);
  worldTick(h, f);
  await walk(f, [ALTAR_TILE[0] + 1, ALTAR_TILE[1]]);
  worldTick(h, f);
  await walk(f, ALTAR_TILE);
  ticks(f, 6);
  assert.equal(h.stage(f), STAGE_USED);
  assert.equal(busy(f), 0);

  const g = actor(t, APPROACH);
  await activate(g);
  worldTick(h, g);
  g.player.moveTo(new core.Location(1690, 3882, 0));
  ticks(g, 4);
  assert.equal(h.stage(g), STAGE_ORB);
  g.player.moveTo(new core.Location(...APPROACH));
  ticks(g, 4);
  await activate(g);
  ticks(g, 4);
  assert.equal(h.stage(g), STAGE_USED);
});

const TELEPORTS = {
  "the Varrock Teleport spell": {
    items: [["LAW_RUNE", 1], ["AIR_RUNE", 3], ["FIRE_RUNE", 1]],
    use: (f) => {
      const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
      return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
    },
  },
  "a Varrock teleport tablet": { items: [["VARROCK_TELEPORT", 1]], use: (f) => useItem(f, "VARROCK_TELEPORT", "Break") },
  "an Ectophial": { items: [["ECTOPHIAL", 1]], use: (f) => useItem(f, "ECTOPHIAL", "Empty") },
};
for (const [what, { items, use }] of Object.entries(TELEPORTS)) {
  test(`${what} at any tick: the player gets away, is not left busy, and the orb is whole or used, not both`, async (t) => {
    for (let later = 0; later <= 3; later++) {
      const f = actor(t, APPROACH);
      f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 25);
      f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 25, false);
      for (const [name, amount] of items) f.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], amount), false);
      await arrive(f, ALTAR_TILE);
      await activate(f);
      ticks(f, later);
      await use(f);
      ticks(f, 14);
      assert.notDeepEqual(where(f), ALTAR_TILE, `${later}`);
      assert.equal(busy(f), 0, `${later}`);
      assert.equal(orbs(f), h.stage(f) === STAGE_ORB ? 1 : 0, `${later}`);
    }
  });
}

test("cancelling the player's tasks leaves nobody busy, and a logout runs nothing more", async (t) => {
  const f = actor(t, APPROACH);
  await activate(f);
  worldTick(h, f);
  core.TaskManager.cancelTasks(f.player);
  core.TaskManager.cancelTasks(f.player.getIndex());
  ticks(f, 4);
  assert.equal(busy(f), 0);
  assert.equal(h.stage(f), STAGE_USED);

  const g = actor(t, APPROACH);
  await activate(g);
  worldTick(h, g);
  g.player.setRegistered(false);
  for (let i = 0; i < 4; i++) { core.World.processCycle++; core.TaskManager.process(); }
  assert.equal(h.stage(g), STAGE_ORB);
  g.player.setRegistered(true);
});
