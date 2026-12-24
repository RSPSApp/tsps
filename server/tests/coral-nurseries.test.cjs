// node --test tests/coral-nurseries.test.cjs (the Coral Nurseries under the Great Conch, issue 10094)
// Real packets, the real map, cache and spawns: the steps down and up, Chet and his two patches.
// Facts: Wiki, Coral Nurseries / Chet / Coral nursery (patch) / Transcript:Chet; the landings are the
// Skretzo/shortest-path plugin's (transports.tsv, Coral Nurseries).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const SPAWNS = require("../data/definitions/npc-spawns.json");
h.key = "troubled_tortugans";

const TOP = [3271, 2463, 0], BOTTOM = [3288, 8868, 1];
const DOWN = [57904, [3272, 2463]], UP = [57903, [3284, 8868]];
const CHET = 15061, LEPRECHAUN = 7757;
const UNLOCKED = 18334, WEST = { id: 58711, x: 3294, y: 8860 }, EAST = { id: 58710, x: 3299, y: 8860 };
const HELMET = 7534, APPARATUS = 7535, MEDALLION = 32386, ELKHORN_FRAG = 31511, SEAWEED = 21504, SEED_DIBBER = 5343;
const INVENTORY = 149 << 16;
const GREETED = "troubled-tortugans:chet-greeted";
const GREETING = "Chet: Human. Apparently you helped out with a gryphon problem or something. Reggle says you're now trusted enough to use the coral nurseries.";
const MENU = "Would you look after my coral for me?|Can you sell me something?|I'll come back another time.";
const NO_FRAGS = "You haven't put any frags in that nursery yet. Do so and I might agree to look after it for you.";
const STARTED = 2, COMPLETE = 44;
let Data, Patches, ShopManager;

before(async () => {
  await h.setup([[3271, 2463], [3290, 8864]], { definitions: true });
  Data = require("../plugins/skills/farming/Data.Farming");
  Patches = require("../plugins/skills/farming/Patches.Farming");
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  ShopManager = h.core.ShopManager;
  new ShopDefinitionLoader().load();
  ShopManager.initialize();
});
after(() => h.teardown());

const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const messages = (f) => f.messages.map((m) => m.text);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
function wear(f, ...ids) {
  const { Equipment, Item } = h.core;
  for (const id of ids) {
    const slot = id === HELMET ? Equipment.HEAD_SLOT : id === APPARATUS ? Equipment.CAPE_SLOT : Equipment.AMULET_SLOT;
    f.player.getEquipment().setItem(slot, new Item(id, 1));
  }
}
const click = (f, [id, [x, y]]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
/** Clicks the steps once and runs long enough to arrive and be moved. A new player takes no click for its first ticks. */
async function climb(f, steps) {
  h.ticks(f, 2);
  await click(f, steps);
  h.ticks(f, 12);
}
/** One conversation's lines. The harness records a line only when it differs from the one before, so it starts afresh. */
function lines(f, start, picks) {
  f.said.length = 0;
  return h.converse(f, start, picks);
}
const talk = (f, npc, picks, option = 1) => lines(f, () => h.talk(f, npc, option), picks);
/** Pays by the Pay option `option`: its question is the older option box, whose first answer is "Yes.". */
async function pay(f, npc, option) {
  await h.talk(f, npc, option);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  await h.converse(f, () => {});
}
const below = (t, options = {}) => h.actor(t, { at: BOTTOM, stage: COMPLETE, done: [], farming: 99, ...options });
/** The spawn file's own Chet, so the row is part of what is tested. */
function chet(f) {
  const row = SPAWNS.find((entry) => entry.name === "Chet");
  assert.ok(row, "Chet has a spawn");
  return h.spawn(f, row.id, [row.x, row.y, row.level]);
}
const patchOf = (at) => Data.CACHE.patches.find((p) => p.type === "CORAL" && p.x === at.x && p.y === at.y && p.z === 1);
const plant = (f, at, state) => Object.assign(Patches.stateFor(f.player, patchOf(at)), { crop: "ELKHORN_CORAL", status: "growing", stage: 1, ...state });

test("one click on the steps goes down and one comes back up, with no question", async (t) => {
  for (const gear of [[APPARATUS, HELMET], [MEDALLION]]) {
    const f = h.actor(t, { at: TOP, stage: STARTED, done: [] });
    wear(f, ...gear);
    await climb(f, DOWN);
    assert.deepEqual(tile(f), BOTTOM, `down in ${gear}`);
    assert.equal(h.shown(f), null, "no which-way question");
    await climb(f, UP);
    assert.deepEqual(tile(f), TOP, `up in ${gear}`);
    assert.equal(h.shown(f), null);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  }
});

test("the other tile beside each flight leads to the same landing, and a click on every tick climbs once", async (t) => {
  const f = h.actor(t, { at: [3271, 2464, 0], stage: STARTED, done: [] });
  wear(f, MEDALLION);
  h.ticks(f, 2);
  for (let i = 0; i < 8; i++) {
    await click(f, DOWN);
    await click(f, DOWN);
    h.tick(f);
  }
  assert.deepEqual(tile(f), BOTTOM);
  await f.connection.dispatch([{ type: "move", worldX: 3288, worldY: 8869, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [3288, 8869, 1], "free to walk");
  await climb(f, UP);
  assert.deepEqual(tile(f), TOP);
});

test("both landings can be stood on, and the climb takes the two ticks of the plugin's table", async (t) => {
  for (const [x, y, z] of [TOP, BOTTOM]) assert.equal(h.core.RegionManager.getClipping(x, y, z, null) & 0x200100, 0, `${x},${y},${z}`);
  const f = h.actor(t, { at: TOP, stage: STARTED, done: [] });
  wear(f, MEDALLION);
  h.ticks(f, 2);
  await click(f, DOWN);
  let took = 0;
  while (tile(f)[2] === 0 && took < 10) { h.tick(f); took++; }
  assert.equal(took, 2);
});

test("the steps refuse a player who hasn't started the quest, or has no diving gear", async (t) => {
  const early = h.actor(t, { at: TOP, stage: 0, done: [] });
  wear(early, MEDALLION);
  await climb(early, DOWN);
  assert.deepEqual(tile(early), TOP);
  assert.ok(messages(early).includes("You need to have started Troubled Tortugans to climb down these steps."));
  for (const gear of [[], [APPARATUS], [HELMET]]) {
    const dry = h.actor(t, { at: TOP, stage: STARTED, done: [] });
    wear(dry, ...gear);
    await climb(dry, DOWN);
    assert.deepEqual(tile(dry), TOP, `worn: ${gear}`);
    assert.ok(messages(dry).includes("You cannot go diving without your diving helmet and diving apparatus!"));
  }
  // The way out never asks for anything.
  const inside = h.actor(t, { at: BOTTOM, stage: 0, done: [] });
  await climb(inside, UP);
  assert.deepEqual(tile(inside), TOP);
});

test("the nurseries are walked, never run, and running returns above", async (t) => {
  const f = h.actor(t, { at: TOP, stage: STARTED, done: [] });
  wear(f, MEDALLION);
  h.tick(f);
  assert.equal(f.player.isWalkOnly(), false);
  await climb(f, DOWN);
  assert.equal(f.player.isWalkOnly(), true);
  await climb(f, UP);
  assert.equal(f.player.isWalkOnly(), false);
  // A player who logs in down there walks too.
  const back = below(t);
  h.tick(back);
  assert.equal(back.player.isWalkOnly(), true);
});

test("before the quest is done Chet only talks, and stops the player using either patch", async (t) => {
  const f = below(t, { stage: STARTED, items: [ELKHORN_FRAG] });
  const npc = chet(f);
  assert.equal(varbit(f, UNLOCKED), 0);
  assert.equal(npc.getContentId(f.player), 15062);
  assert.deepEqual(await talk(f, npc), ["Chet: Hello, human. Please be careful around the coral nurseries."]);
  for (const at of [WEST, EAST]) {
    assert.deepEqual(await lines(f, () => h.clickObject(f, at.id, [at.x, at.y], 2)), ["Chet: Leave the coral nurseries alone please."]);
    assert.deepEqual(await lines(f, async () => {
      await h.dispatch(f, { type: "item_on_object", objectId: at.id, x: at.x, y: at.y, itemId: ELKHORN_FRAG, slot: 0, widgetId: INVENTORY });
      h.ticks(f, 12);
    }), ["Chet: Leave the coral nurseries alone please."]);
  }
});

test("the first talk after the quest greets once and makes him the farmer, for good", async (t) => {
  const f = below(t);
  const npc = chet(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f, UNLOCKED), 0, "finishing the quest is not what sets it");
  const first = await talk(f, npc);
  assert.deepEqual(first, [GREETING, `MENU[Select an option]: ${MENU}`]);
  assert.equal(varbit(f, UNLOCKED), 1);
  assert.equal(npc.getContentId(f.player), 15063);
  await h.choose(f, "I'll come back another time.");
  assert.equal(h.shown(f)?.who, "PLAYER");
  await h.continueLine(f);
  assert.deepEqual(await talk(f, npc), [`MENU[Select an option]: ${MENU}`]);
  // The next login sends it again.
  const again = below(t, { attributes: { [GREETED]: true } });
  h.PM.emitPlayerLogin({ player: again.player, username: again.player.getUsername() });
  assert.equal(varbit(again, UNLOCKED), 1);
});

test("his menu looks after either nursery in his own words, and sells farming supplies", async (t) => {
  const f = below(t, { attributes: { [GREETED]: true } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const npc = chet(f);
  for (const which of ["The eastern nursery.", "The western nursery."]) {
    assert.deepEqual(await talk(f, npc, ["Would you look after my coral for me?", which]), [
      `MENU[Select an option]: ${MENU}`,
      "PLAYER: Would you look after my coral for me?",
      "Chet: I suppose. Which nursery were you thinking of?",
      "MENU[Select an option]: The eastern nursery.|The western nursery.",
      `Chet: ${NO_FRAGS}`,
    ]);
  }
  const opened = [];
  const open = ShopManager.open;
  ShopManager.open = (player, id, ...rest) => { opened.push(h.core.ShopDefinition.forId(id)?.getName()); return true; };
  t.after(() => { ShopManager.open = open; });
  const sold = await talk(f, npc, ["Can you sell me something?"]);
  assert.equal(sold.at(-1), "Chet: That depends on whether I have it to sell. What is it that you're looking for?");
  await h.talk(f, npc, 5); // Trade
  assert.deepEqual(opened, ["Farming Supplies", "Farming Supplies"]);
});

test("each question protects the nursery it names, for the coral's payment", async (t) => {
  const f = below(t, { attributes: { [GREETED]: true } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.player.getInventory().add(new h.core.Item(SEAWEED, 5), false);
  const npc = chet(f);
  plant(f, WEST);
  const deal = await talk(f, npc, ["Would you look after my coral for me?", "The western nursery.", "Okay, it's a deal."]);
  assert.ok(deal.includes("Chet: If you like, but I want 5 giant seaweeds for that."), JSON.stringify(deal));
  assert.equal(Patches.stateFor(f.player, patchOf(WEST)).protected, true);
  assert.notEqual(Patches.stateFor(f.player, patchOf(EAST)).protected, true);
  assert.equal(f.player.getInventory().getAmount(SEAWEED), 0);
  assert.equal((await talk(f, npc, ["Would you look after my coral for me?", "The eastern nursery."])).at(-1), `Chet: ${NO_FRAGS}`);
});

test("Pay with nothing planted is answered by Chet, under his own name", async (t) => {
  const f = below(t, { attributes: { [GREETED]: true } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const npc = chet(f);
  for (const pay of [3, 4]) assert.deepEqual(await talk(f, npc, [], pay), [`Chet: ${NO_FRAGS}`]);
});

test("Pay (east) and Pay (west) are about the nursery they name", async (t) => {
  const f = below(t, { attributes: { [GREETED]: true } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.player.getInventory().add(new h.core.Item(SEAWEED, 10), false);
  const npc = chet(f);
  plant(f, EAST);
  assert.deepEqual(await talk(f, npc, [], 4), [`Chet: ${NO_FRAGS}`], "west is empty");
  assert.equal(f.player.getInventory().getAmount(SEAWEED), 10);
  plant(f, WEST);
  await pay(f, npc, 4);
  assert.deepEqual([EAST, WEST].map((at) => !!Patches.stateFor(f.player, patchOf(at)).protected), [false, true]);
  await pay(f, npc, 3);
  assert.deepEqual([EAST, WEST].map((at) => !!Patches.stateFor(f.player, patchOf(at)).protected), [true, true]);
  assert.equal(f.player.getInventory().getAmount(SEAWEED), 0);
});

test("finishing the quest is enough to go down and plant both nurseries, before the first talk", async (t) => {
  const f = h.actor(t, { at: TOP, stage: COMPLETE, done: [], farming: 99, items: [SEED_DIBBER, ELKHORN_FRAG, ELKHORN_FRAG] });
  wear(f, APPARATUS, HELMET);
  await climb(f, DOWN);
  assert.equal(varbit(f, UNLOCKED), 0);
  for (const at of [WEST, EAST]) {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === ELKHORN_FRAG);
    await f.connection.dispatch([{ type: "item_on_object", objectId: at.id, x: at.x, y: at.y, itemId: ELKHORN_FRAG, slot, widgetId: INVENTORY }]);
    h.ticks(f, 25);
    assert.equal(Patches.stateFor(f.player, patchOf(at)).crop, "ELKHORN_CORAL");
  }
  assert.equal(f.player.getInventory().getAmount(ELKHORN_FRAG), 0);
  assert.ok(!f.said.some((line) => /Leave the coral/.test(line.text)));
});

test("a diving Tool Leprechaun stands just north of the two patches", () => {
  const near = SPAWNS.filter((row) => row.id === LEPRECHAUN && row.level === 1 && Math.abs(row.x - 3297) <= 6 && Math.abs(row.y - 8864) <= 6);
  assert.deepEqual(near.map((row) => [row.x, row.y, row.wanderRadius]), [[3294, 8863, 0]]);
  for (const row of [...near, SPAWNS.find((entry) => entry.name === "Chet")])
    assert.equal(h.core.RegionManager.getClipping(row.x, row.y, row.level, null) & 0x200100, 0, `${row.name} on ${row.x},${row.y}`);
});
