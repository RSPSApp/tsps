"use strict";

/** The Path of Glouphrie: the Poison Waste's spirit tree is healed for the player who healed it, not for everyone. */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const TREE = 49598; // the map's tree, which each client draws dying or healed from varbit 15288
const TREE_TILE = [2338, 3110];
const CRYSTAL_CHIME = 28577;

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2339, 3111]], { definitions: true }));
after(() => h.teardown());

const beside = (t, stage) => h.actor(t, { stage, at: [2340, 3108, 0], items: [CRYSTAL_CHIME], done: ["tree_gnome_village"] });
/** What the healing shows its player, by tick. */
function healing(f) {
  const seen = [];
  const note = (...what) => seen.push({ tick: f.tick, what });
  const at = (object) => [object.getLocation().getX(), object.getLocation().getY()];
  const tree = (object) => ["2337,3109", "2338,3110"].includes(at(object).join());
  const sender = f.player.getPacketSender();
  const wrap = (target, name, look) => {
    const real = target[name];
    target[name] = function (...args) { look(...args); return real.apply(this, args); };
  };
  wrap(sender, "sendObject", (object) => { if (tree(object)) note("add", object.getId(), ...at(object)); });
  wrap(sender, "sendObjectRemoval", (object) => { if (tree(object)) note("remove", ...at(object)); });
  wrap(sender, "sendSoundEffect", (id) => { if (id === 7524) note("sound", id); });
  wrap(f.player, "performAnimation", (animation) => { if (animation?.getId?.() === 10433) note("anim", 10433); });
  return seen;
}
const talk = (f, option = 1) => h.converse(f, () => h.clickObject(f, TREE, TREE_TILE, option));

test("a player who has healed the tree does not heal it for the next one", async (t) => {
  beside(t, 40);
  const f = beside(t, 28);
  const { ObjectManager, Location } = h.core;
  assert.deepEqual(ObjectManager.objectsAt(new Location(2339, 3111, 0)).map((object) => object.getId()), [], "no shared copy");
  const first = await talk(f);
  assert.ok(first.some((line) => line.includes("Was that you calling me?")), JSON.stringify(first.slice(0, 3)));
  assert.equal(h.stage(f), 36, "told to use the chime in this talk (rsprox 1694 t3854)");
});

test("asked again before the chime is used, the tree repeats what to do", async (t) => {
  const f = beside(t, 28);
  await talk(f);
  const second = await talk(f);
  assert.deepEqual(await talk(f), second);
  assert.equal(h.stage(f), 36);
});

test("before the quest leads there, the tree has nothing to say", async (t) => {
  const f = beside(t, 2);
  await talk(f);
  assert.ok(f.messages.some(({ text }) => text === "The tree doesn't look very well, or talkative."), JSON.stringify(f.messages));
});

test("the final line after Hazelmere opens the sewer without another tree click", async (t) => {
  const f = beside(t, 36);
  const [x, y] = TREE_TILE;
  const seen = healing(f);
  await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId: CRYSTAL_CHIME, slot: 0, objectId: TREE, x, y });
  for (let i = 0; i < 40 && !h.shown(f); i++) {
    h.tick(f);
    if (!h.shown(f)) assert.equal(h.stage(f), 36, "the quest waits for the tree");
  }
  assert.match(h.shown(f)?.text, /Thank you, tree whisperer/);
  // rsprox 226/1694 t3866-3890: dying tree, chime, the animated tree, the healed one, the quest.
  const from = seen[0].tick;
  assert.deepEqual(seen.map(({ tick, what }) => [tick - from, ...what]), [
    [0, "add", 49593, 2338, 3110],
    [3, "anim", 10433], [3, "sound", 7524],
    [8, "remove", 2338, 3110], [8, "add", 49597, 2337, 3109],
    [19, "remove", 2337, 3109], [19, "add", 49596, 2338, 3110],
    [24, "add", TREE, 2338, 3110],
  ]);
  const { ObjectManager, Location } = h.core;
  assert.equal(ObjectManager.objectsAt(new Location(2338, 3110, 0)).some((object) => [49593, 49596, 49597].includes(object.getId())),
    false, "nobody else's tree changes");
  assert.equal(h.stage(f), 38);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text, /not a bad job/);
  assert.equal(h.stage(f), 38);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text, /the Anima Mundi cries out/);
  assert.equal(h.stage(f), 40);
  await h.continueLine(f);
  assert.ok(!f.messages.some(({ text }) => text === "Nothing interesting happens."));
  f.player.moveTo(new h.core.Location(2321, 3101, 0));
  h.tick(f);
  await h.clickObject(f, 49868, [2322, 3101]);
  assert.equal(h.stage(f), 42, JSON.stringify([f.messages, f.player.getLocation(), h.shown(f), f.player.busy()]));
});

test("the healing's end gives back its own controls and leaves a newer scene's alone", async (t) => {
  const { createQuestScenes } = require("../plugins/quests/QuestScenes");
  for (const newer of [false, true]) {
    const f = beside(t, 36), { player } = f, sender = player.getPacketSender(), [x, y] = TREE_TILE;
    const state = () => [player.getMovementQueue().isMovementBlocked(), player.isUntargetable(), sender.getVarbit(542), sender.getVarbit(6719), sender.getSubInterfaceAt((161 << 16) | 79)?.groupId ?? null];
    await h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId: CRYSTAL_CHIME, slot: 0, objectId: TREE, x, y });
    for (let i = 0; i < 20 && sender.getVarbit(542) === 0; i++) h.tick(f);
    assert.deepEqual(state(), [true, true, 1, 2, null]);
    const other = createQuestScenes({ core: h.core });
    if (newer) other.controls(player, true, true);
    h.ticks(f, 30);
    assert.deepEqual(state(), newer ? [true, true, 1, 2, null] : [false, false, 0, 0, 149]);
    if (newer) other.controls(player, false);
  }
});

test("once healed, the tree offers to take the player travelling", async (t) => {
  const f = beside(t, 38);
  await talk(f);
  assert.equal(h.stage(f), 40);
  const said = await talk(beside(t, 40), 2); // Travel comes first on the healed tree
  assert.ok(said.some((line) => line.includes("Where would you like to go?")), JSON.stringify(said));
});
