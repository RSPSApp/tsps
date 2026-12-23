// Run after `yarn build`: node --test tests/troll-stronghold-prison-door.test.cjs
//
// The Troll Stronghold's prison door, against the four public rsprox.com recordings of the quest
// (docs/quests/troll-stronghold/README.md): ddea51bff7a64971af5b0ad9cd810bb4 t972, eccb0e8991794333b2b680e655c7bfc1
// t1077, 13e499ba511e42998cd4ae7c54da083c t8011, 6246aaf50a0b49e09046af97d38ae021 t22744. Real packets, every plugin.
// In all four the step through is on the tick the leaf opens; ours is one tick later (shared door code).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");

const DOOR = { id: 3780, at: [2848, 10107], face: 0, leaf: [3781, 2847, 10107, 1] };
const OUTSIDE = [2847, 10107, 1], INSIDE = [2848, 10107, 1];
const INVISWALL = 38848;
const UNLOCK_SOUNDS = [1631, 62];
const UNLOCKED = "troll-stronghold:prison-door-unlocked";
const QUEST_VARP = 317;
let core, KEY;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([DOOR.at], { definitions: true });
  core = h.core;
  KEY = core.ItemIdentifiers.PRISON_KEY;
});
after(() => h.teardown());

/** A tick in World's order: the player steps before the walk to a loc looks for its arrival. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().beginCycle();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const click = (f) => f.connection.dispatch([{ type: "object_option", id: DOOR.id, x: DOOR.at[0], y: DOOR.at[1], clickType: 1 }]);
const sounds = (f) => f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick: when, args }) => [when, args[0]]);
const stages = (f) => f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === QUEST_VARP).map(({ tick: when, args }) => [when, args[1]]);
const lines = (f) => f.messages.map(({ tick: when, text }) => [when, text]);
const walls = ([x, y]) => (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 1)) ?? [])
  .filter((object) => object.getType() === 0).map((object) => [object.getId(), object.getFace()]);

function actor(t, options = {}) {
  const f = h.actor(t, { stage: 20, at: OUTSIDE, items: [KEY], done: ["death_plateau"], ...options });
  tick(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = f.messages.length = 0;
  t.after(() => tick(f, 4)); // the door shuts before the next test
  return f;
}

const keys = (f) => f.player.getInventory().getAmount(KEY);
/** Whether a Troll General killed now would leave a prison key. */
function generalDropsKey(f) {
  const context = { handledItemIds: new Set() };
  h.PM.emitCustomEvent("npc-drops:context", { player: f.player, npc: null, npcId: core.NpcIdentifiers.TROLL_GENERAL, context });
  return !context.handledItemIds.has(KEY);
}
/** The player's save, read back from its file format by a new login at `where`. */
function relogin(t, f, where) {
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const next = actor(t, { stage: 0, items: [], done: [], at: where });
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(next.player);
  next.player.moveTo(new core.Location(...where));
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  tick(next, 6);
  next.calls.length = next.messages.length = 0;
  return next;
}

test("unlocking it: the line, the key gone, the next stage, both sounds, one ordinary step, and shut two ticks later", async (t) => {
  const f = actor(t);
  const slot = f.player.getInventory().getSlotForItemId(KEY);
  assert.equal(keys(f), 1);
  await click(f);
  tick(f);
  const when = f.tick;
  assert.deepEqual(lines(f), [[when, "You unlock the prison door."]]);
  assert.deepEqual(stages(f), [[when, 30]]);
  assert.deepEqual(sounds(f), UNLOCK_SOUNDS.map((id) => [when, id]));
  assert.deepEqual(walls(DOOR.at), [[INVISWALL, 0]]);
  assert.deepEqual(walls(DOOR.leaf.slice(1)), [[3781, 1]]);
  assert.equal(keys(f), 0, "the key is used up on this tick");
  assert.equal(f.player.getInventory().getItems()[slot].getId(), -1, "its slot is empty");
  tick(f);
  assert.deepEqual(at(f), INSIDE);
  assert.equal(f.player.getForceMovement() ?? null, null, "no forced movement");
  tick(f);
  assert.deepEqual(walls(DOOR.at), [[DOOR.id, 0]]);
  assert.deepEqual(walls(DOOR.leaf.slice(1)), []);
});

test("back out, and in again without the key: no line and no stage", async (t) => {
  const f = actor(t, { stage: 30, at: INSIDE, items: [], attributes: { [UNLOCKED]: true } });
  await click(f);
  tick(f, 5);
  assert.deepEqual(at(f), OUTSIDE);
  await click(f);
  tick(f, 5);
  assert.deepEqual(at(f), INSIDE);
  assert.deepEqual([lines(f), stages(f)], [[], []]);
});

// Inferred: no public recording comes back to the door during the quest.
test("the key used up, the player gets out and back in, also after a logout, and is owed no second key", async (t) => {
  const f = actor(t);
  await click(f);
  tick(f, 5);
  assert.deepEqual([at(f), keys(f)], [INSIDE, 0]);
  await click(f);
  tick(f, 5);
  assert.deepEqual(at(f), OUTSIDE);
  await click(f);
  tick(f, 5);
  assert.deepEqual(at(f), INSIDE);
  const next = relogin(t, f, OUTSIDE);
  assert.deepEqual([h.stage(next), keys(next), generalDropsKey(next)], [30, 0, false]);
  await click(next);
  tick(next, 5);
  assert.deepEqual([at(next), lines(next), stages(next)], [INSIDE, [], []]);
});

// main moved the quest to 30 with the general's death, so a save can be there with the door locked and the key lost.
test("a locked-out save at stage 30 without the key can get another from a general", async (t) => {
  const f = actor(t, { stage: 30, items: [] });
  assert.equal(generalDropsKey(f), true);
  f.player.getInventory().adds(KEY, 1);
  await click(f);
  tick(f, 5);
  assert.deepEqual([at(f), h.stage(f), keys(f), generalDropsKey(f)], [INSIDE, 30, 0, false]);
});

test("without the key it stays shut", async (t) => {
  const f = actor(t, { items: [] });
  await click(f);
  tick(f, 4);
  assert.deepEqual(lines(f).map(([, text]) => text), ["You need a key to unlock this door."]);
  assert.deepEqual([at(f), h.stage(f), sounds(f)], [OUTSIDE, 20, []]);
});

// The key used to bring stage 30 by itself; such a save unlocks the door as before.
test("a save already at stage 30 with the door locked", async (t) => {
  const f = actor(t, { stage: 30 });
  await click(f);
  tick(f, 4);
  assert.deepEqual(lines(f).map(([, text]) => text), ["You unlock the prison door."]);
  assert.deepEqual([at(f), h.stage(f), keys(f)], [INSIDE, 30, 0]);
});

test("unlocking it later never takes the quest back", async (t) => {
  for (const stage of [40, 45, 50]) {
    const f = actor(t, { stage });
    await click(f);
    tick(f, 5);
    assert.equal(h.stage(f), stage);
  }
});

test("walking off before the door leaves it locked", async (t) => {
  const f = actor(t, { at: [2843, 10107, 1] });
  await click(f);
  tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 2842, worldY: 10107, modifierFlags: 0, run: false }]);
  tick(f, 8);
  assert.deepEqual([lines(f), h.stage(f), keys(f)], [[], 20, 1]);
  assert.deepEqual(walls(DOOR.at), [[DOOR.id, 0]]);
});

test("being moved away as it opens: the player isn't pulled through", async (t) => {
  const f = actor(t);
  await click(f);
  tick(f);
  assert.deepEqual(walls(DOOR.at), [[INVISWALL, 0]]);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  tick(f, 4);
  assert.deepEqual(at(f), [3222, 3218, 0]);
  assert.deepEqual(walls(DOOR.at), [[DOOR.id, 0]]);
});

test("two clicks in one tick unlock it once", async (t) => {
  const f = actor(t, { items: [KEY, KEY] });
  await click(f);
  await click(f);
  tick(f, 5);
  assert.equal(lines(f).length, 1);
  assert.equal(stages(f).length, 1);
  assert.equal(keys(f), 1, "one key used, not two");
  assert.deepEqual(at(f), INSIDE);
});
