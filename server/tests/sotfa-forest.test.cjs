// Run after `yarn build`: node --test tests/sotfa-forest.test.cjs
//
// The Blood Moon Rises, the Sotfa Forest (docs/sotfa-forest.md, #8586, rsprox 4288): the end of First
// Blood puts the player at the ruined camp instead of straight into Lowerniel's ambush, and the doors carry
// them on section by section. Real quest plugin, real player, real object events; no client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const HUNT = "quest.the_blood_moon_rises.blood-hunt";
const FOREST = "quest.the_blood_moon_rises.sotfa-forest";
const MYQ6 = 15464, IN_FOREST = 15604, SECTION = 15605;
const DOOR_ID = 61047;
let core, next = 9100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2960, 7820);
  core.RegionManager.loadMapFiles(2960, 7856);
});
after(() => PM.emitServerShutdown({}));

function flee(t) {
  const spawned = [];
  const spawn = PM.spawnNpc;
  t.mock.method(PM, "spawnNpc", (...args) => { const npc = spawn.apply(PM, args); if (npc) spawned.push(npc); return npc; });
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("sotfa" + p.getIndex()); p.setRegistered(true);
  p.setLocation(new core.Location(2712, 7840, 0));
  const sender = p.getPacketSender();
  const f = { p, spawned, varbits: new Map(), messages: [] };
  t.mock.method(sender, "sendVarbit", (id, value) => { f.varbits.set(id, value); return sender; });
  t.mock.method(sender, "sendMessage", (m) => { f.messages.push(m); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  f.quest = QuestRuntime.getRegisteredQuests().find((e) => e.key === "the_blood_moon_rises");
  f.quest.setStage(p, 50);
  p.setAttribute(HUNT, { drawbridgeRepaired: true, firstBloodThresholdReached: true, nativeStage: 92 });
  PM.emitCustomEvent("npc-dialogue:action", { player: p, stepId: "OD8Uux" });
  return f;
}

/** The player's copy of the forest and a source tile in it. */
const copy = (f) => f.p.getArea();
const inCopy = (f, x, y) => { const a = copy(f); return new core.Location(x - a.sourceX + a.getBaseX(), y - a.sourceY + a.getBaseY(), 0); };

function useDoor(f, x, y) {
  const object = new core.GameObject(DOOR_ID, inCopy(f, x, y), 10, 0);
  const event = { player: f.p, object, objectId: DOOR_ID, location: object.getLocation(), clickType: 1, option: "Enter" };
  PM.emitObjectInteraction(event);
  return event;
}

const tile = (f) => {
  const area = copy(f);
  if (!area?.toSource) return [f.p.getLocation().getX(), f.p.getLocation().getY()];
  const at = area.toSource(f.p.getLocation());
  return [at.getX(), at.getY()];
};

test("the end of First Blood lands at the ruined camp in the forest, not in the ambush", (t) => {
  const f = flee(t);
  assert.deepEqual(tile(f), [2960, 7820]);
  assert.equal(f.varbits.get(MYQ6), 94);
  assert.equal(f.varbits.get(IN_FOREST), 1);
  assert.equal(f.varbits.get(SECTION), 0);
  assert.equal(f.p.getAttribute(FOREST).section, 0);
  assert.equal(f.p.getAttribute(HUNT).nativeStage, 94);
});

test("the camp door leads to the vyres; the first death brings two more", async (t) => {
  const f = flee(t);
  assert.equal(useDoor(f, 2951, 7821).handled, true);
  assert.deepEqual(tile(f), [2961, 7850]);
  assert.equal(f.varbits.get(SECTION), 1);
  assert.ok(f.messages.includes("You delve deeper into the forest..."));
  const vyres = () => f.spawned.filter((n) => n.getId() >= 16229 && n.getId() <= 16232);
  assert.deepEqual(vyres().map((n) => n.getId()).sort(), [16229, 16230]);
  assert.ok(copy(f)?.toSource, "the player is in a copy of the forest");
  const start = World.processCycle;
  for (let i = 0; i < 40; i++) { World.processCycle++; AreaManager.process(f.p); }
  assert.ok(World.processCycle > start);
  assert.equal(vyres().length, 2, "no more come while both live");
  const first = vyres().find((n) => n.getId() === 16230);
  PM.emitNpcDeath({ npc: first, killer: f.p });
  assert.deepEqual(vyres().map((n) => n.getId()).sort(), [16229, 16230, 16231, 16232], "the first death brings the other two (rsprox 4288, 19619)");
  PM.emitNpcDeath({ npc: vyres().find((n) => n.getId() === 16229), killer: f.p });
  assert.equal(vyres().length, 4, "and only once");
});

test("a door out of turn does nothing", (t) => {
  const f = flee(t);
  useDoor(f, 2960, 7864);
  assert.deepEqual(tile(f), [2960, 7820]);
  assert.equal(f.varbits.get(SECTION), 0);
});

test("the last door ends the section and starts the ambush at quest step 96", (t) => {
  const f = flee(t);
  const state = f.p.getAttribute(FOREST);
  f.p.setAttribute(FOREST, { ...state, section: 6 });
  f.p.moveTo(inCopy(f, 3041, 7884));
  useDoor(f, 3041, 7885);
  assert.equal(f.varbits.get(MYQ6), 96);
  assert.equal(f.varbits.get(SECTION), 0);
  assert.equal(f.varbits.get(IN_FOREST), 0);
  assert.deepEqual(tile(f), [2991, 7828]);
  assert.equal(f.p.getAttribute(FOREST), null);
});

// ---------------------------------------------------------------- the tree maze (rsprox 4288, ticks 19719-19982)

const BRONZE_AXE = 1351;
const wait = (n = 5) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
const locAt = (f, x, y, ids) => core.MapObjects.getObjectsAt(inCopy(f, x, y), copy(f)).find((o) => ids.includes(o.getId()));
const interact = (f, object, clickType = 1) => PM.emitObjectInteraction({ player: f.p, object, objectId: object.getId(), location: object.getLocation(), clickType });

function maze(t) {
  const f = flee(t);
  const state = f.p.getAttribute(FOREST);
  f.p.setAttribute(FOREST, { ...state, section: 1 });
  useDoor(f, 2960, 7864);
  assert.equal(f.varbits.get(SECTION), 2);
  return f;
}

test("the stump gives a bronze axe once, and says so when the bag is full", (t) => {
  const f = maze(t);
  const stump = locAt(f, 2960, 7890, [61961]);
  assert.ok(stump, "the stump is in the copy");
  const inv = f.p.getInventory();
  for (let i = inv.getFreeSlots(); i > 0; i--) inv.adds(1265, 1); // bronze pickaxes: one slot each
  assert.equal(inv.getFreeSlots(), 0, "control: the bag is full");
  interact(f, stump);
  assert.ok(f.messages.includes("You don't have enough room for the axe."));
  assert.equal(inv.contains(BRONZE_AXE), false);
  assert.ok(locAt(f, 2960, 7890, [61961]), "the stump still holds its axe");
  inv.delete(1265, 1);
  interact(f, locAt(f, 2960, 7890, [61961]));
  assert.ok(f.messages.includes("You take an axe from the stump."));
  assert.equal(inv.contains(BRONZE_AXE), true);
  assert.ok(locAt(f, 2960, 7890, [61962]), "the stump is empty now");
});

test("a dense tree is cut from one side, then felled from another, then climbed over", (t) => {
  const f = maze(t);
  f.p.getInventory().adds(BRONZE_AXE, 1);
  const tree = locAt(f, 2965, 7896, [61955]);
  assert.ok(tree, "the tree is in the copy");
  f.p.moveTo(inCopy(f, 2965, 7895)); // south of it
  interact(f, tree);
  wait();
  assert.ok(f.messages.includes("You cut a deep wedge into the tree, but it doesn't fall. It will need cutting from a different angle."));
  const chopped = locAt(f, 2965, 7896, [61956]);
  assert.ok(chopped, "the loc is now the chopped one");
  interact(f, chopped);
  wait();
  assert.ok(f.messages.includes("The tree has already been chopped from this direction. It now needs cutting from a different angle."));
  f.p.moveTo(inCopy(f, 2964, 7896)); // west of it
  interact(f, chopped);
  wait();
  assert.ok(f.messages.includes("You manage to cut down the tree."));
  const stump = locAt(f, 2965, 7896, [61957]);
  assert.ok(stump, "felled: a stump");
  f.p.moveTo(inCopy(f, 2964, 7896));
  interact(f, stump);
  assert.deepEqual(tile(f), [2967, 7896], "three tiles across, as in the recording");
});

test("an odd tree swings for 6 the tick after the player steps next to it, then every 5 ticks", (t) => {
  // rsprox 4288: the tree at (2977,7902) hit at 19843/19848/19853 (player west of it), 20121 (south-west),
  // 20212/20219/20435 (north-east), each the tick after the step; never from two tiles away.
  const f = maze(t);
  const hits = [];
  t.mock.method(f.p.getCombat().getHitQueue(), "addPendingDamage", (list) => { for (const d of list) hits.push(d.getDamage()); });
  f.p.moveTo(inCopy(f, 2976, 7902)); // west of it
  tickScene(f, 1);
  assert.equal(hits.length, 0, "not on the tick the player arrives");
  tickScene(f, 1);
  assert.deepEqual(hits, [6], "the next tick");
  tickScene(f, 4);
  assert.equal(hits.length, 1, "then nothing for four ticks");
  tickScene(f, 1);
  assert.deepEqual(hits, [6, 6], "and again five ticks after the first");
  f.p.moveTo(inCopy(f, 2976, 7905)); // two tiles north of its footprint
  tickScene(f, 8);
  assert.equal(hits.length, 2, "out of reach two tiles away");
  f.p.moveTo(inCopy(f, 2979, 7904)); // diagonal to its north-east corner
  tickScene(f, 1);
  assert.equal(hits.length, 2);
  tickScene(f, 1);
  assert.equal(hits.length, 3, "a step back into reach starts it again");
});

test("the diary tree gives the rotten diary on its first wedge", (t) => {
  const f = maze(t);
  f.p.getInventory().adds(BRONZE_AXE, 1);
  const tree = locAt(f, 2982, 7915, [61955]);
  assert.ok(tree, "the diary tree is in the copy");
  f.p.moveTo(inCopy(f, 2982, 7914));
  interact(f, tree);
  wait();
  assert.equal(f.varbits.get(15606), 1);
  assert.ok(f.messages.includes("You find a disgusting, mouldy diary buried within the tree as you cut it."));
});

// ---------------------------------------------------------------- the maxilla beasts and the cave (ticks 20603-20844)

function cave(t) {
  const f = flee(t);
  f.p.setAttribute(FOREST, { ...f.p.getAttribute(FOREST), section: 2 });
  useDoor(f, 2993, 7924);
  assert.equal(f.varbits.get(SECTION), 3);
  return f;
}
const beasts = (f) => f.spawned.filter((n) => n.getId() === 16233);
const tickScene = (f, n = 1) => { for (let i = 0; i < n; i++) { World.processCycle++; AreaManager.process(f.p); } };

test("the third door leaves three maxilla beasts that patrol and cannot be attacked", (t) => {
  const f = cave(t);
  assert.deepEqual(tile(f), [2904, 7916]);
  assert.equal(beasts(f).length, 3);
  const a = beasts(f)[0];
  const before = copy(f).toSource(a.getLocation()).getX();
  for (let i = 0; i < 6; i++) { tickScene(f, 1); a.getMovementQueue().process(); } // the NPC phase moves what was queued
  assert.notEqual(copy(f).toSource(a.getLocation()).getX(), before, "the patrolling beast walks");
  assert.equal(copy(f).canAttack?.(f.p, a), false, "they cannot be attacked");
});

test("a beast next to the player knocks them down for 30-50, once per cooldown (the Wiki's; never seen in 4288)", (t) => {
  const f = cave(t);
  const hits = [];
  const queue = f.p.getCombat().getHitQueue();
  t.mock.method(queue, "addPendingDamage", (list) => { for (const d of list) hits.push(d.getDamage?.() ?? d.damage); });
  f.p.moveTo(beasts(f)[0].getLocation());
  tickScene(f, 1);
  tickScene(f, 1);
  assert.equal(hits.length, 1, "one hit, then the cooldown");
  assert.ok(hits[0] >= 30 && hits[0] <= 50, `damage ${hits[0]}`);
});

test("the cave entrance and exit carry the player through sections 4 and 5", (t) => {
  const f = cave(t);
  f.p.setAttribute(FOREST, { ...f.p.getAttribute(FOREST), section: 3 });
  assert.equal(PM.emitObjectInteraction({ player: f.p, object: new core.GameObject(61992, inCopy(f, 2928, 7892), 10, 1), objectId: 61992, location: inCopy(f, 2928, 7892), clickType: 1 }), true);
  assert.equal(f.varbits.get(SECTION), 4);
  assert.deepEqual(tile(f), [2997, 7848]);
  assert.ok(f.messages.includes("You enter the cave..."));
  assert.equal(beasts(f).filter((n) => n.isRegistered?.()).length, 0, "the beasts stay behind");
  PM.emitObjectInteraction({ player: f.p, object: new core.GameObject(61995, inCopy(f, 2993, 7866), 0, 3), objectId: 61995, location: inCopy(f, 2993, 7866), clickType: 1 });
  assert.equal(f.varbits.get(SECTION), 5);
  assert.deepEqual(tile(f), [2913, 7835]);
  assert.ok(f.messages.includes("You exit the cave..."));
});

// ---------------------------------------------------------------- ticks, serpents and the swing (ticks 21003-21151)

function serpents(t) {
  const f = flee(t);
  f.p.setAttribute(FOREST, { ...f.p.getAttribute(FOREST), section: 5 });
  useDoor(f, 2912, 7852);
  assert.equal(f.varbits.get(SECTION), 6);
  assert.deepEqual(tile(f), [3032, 7912]);
  return f;
}
const serpentNpcs = (f) => f.spawned.filter((n) => n.getId() === 16238 && n.isRegistered?.());
const count = (f, id) => f.p.getInventory().getItems().filter((i) => i?.getId?.() === id).length;

test("wrangling a blood serpent takes it from the world and puts a dead one in the bag", (t) => {
  const f = serpents(t);
  assert.equal(serpentNpcs(f).length, 3);
  t.mock.method(Math, "random", () => 0); // a grab
  const npc = serpentNpcs(f)[0];
  PM.emitNpcInteraction?.({ player: f.p, npc, npcId: npc.getId(), clickType: 1, definition: npc.getDefinition?.(), option: "Wrangle" });
  assert.equal(count(f, 33791), 0, "the try settles the next tick (rsprox 4288: 21044 pick-up, 21045 grab)");
  wait(1);
  assert.equal(count(f, 33791), 1);
  assert.ok(f.messages.includes("You grab the serpent!"));
  assert.equal(serpentNpcs(f).length, 2);
});

test("a serpent that sees the player coming lashes out and hits for 5 a tick later", (t) => {
  const f = serpents(t);
  t.mock.method(Math, "random", () => 0.99); // a miss
  const hits = [];
  t.mock.method(f.p.getCombat().getHitQueue(), "addPendingDamage", (list) => { for (const d of list) hits.push(d.getDamage()); });
  const npc = serpentNpcs(f)[0];
  PM.emitNpcInteraction?.({ player: f.p, npc, npcId: npc.getId(), clickType: 1, definition: npc.getDefinition?.(), option: "Wrangle" });
  wait(1);
  assert.ok(f.messages.includes("<col=ff3045>The serpent sees you coming and lashes out!</col>"));
  assert.deepEqual(hits, [], "the bite lands the tick after the message (21034 -> 21035)");
  wait(1);
  assert.deepEqual(hits, [5]);
  assert.equal(serpentNpcs(f).length, 3, "it stays");
  assert.equal(count(f, 33791), 0);
});

test("three dead serpents make a rope, which ties to the swing tree and carries the player over", (t) => {
  const f = serpents(t);
  for (let i = 0; i < 3; i++) f.p.getInventory().adds(33791, 1);
  const items = f.p.getInventory().getItems();
  PM.emitItemOnItem({ player: f.p, usedItem: items[0], usedItemId: 33791, usedItemSlot: 0, usedWithItem: items[1], usedWithItemId: 33791, usedWithItemSlot: 1 });
  assert.equal(count(f, 33792), 1, "a rope");
  assert.equal(count(f, 33791), 0);
  const body = locAt(f, 3041, 7895, [61951]);
  assert.ok(body, "the tree's body is in the copy");
  PM.emitItemOnObject?.({ player: f.p, object: body, objectId: 61951, itemId: 33792, location: body.getLocation() });
  assert.ok(f.messages.includes("You tie the rope to the tree..."));
  const tied = locAt(f, 3040, 7894, [61949]);
  assert.ok(tied, "the bare tree is now the tied one");
  f.p.moveTo(inCopy(f, 3040, 7898));
  interact(f, tied);
  assert.deepEqual(tile(f), [3040, 7890]);
  assert.ok(f.messages.includes("You swing across the gap..."));
});

test("after the diary about half the cuts bring a tick, which bites and is plucked", (t) => {
  const f = maze(t);
  f.p.getInventory().adds(BRONZE_AXE, 1);
  f.p.setAttribute(FOREST, { ...f.p.getAttribute(FOREST), diary: true });
  const roll = t.mock.method(Math, "random", () => 0.5); // the other half of the cuts: no tick
  const tree = locAt(f, 2965, 7896, [61955]);
  f.p.moveTo(inCopy(f, 2965, 7895));
  interact(f, tree);
  wait();
  assert.equal(count(f, 33793), 0, "about half the cuts bring none");
  roll.mock.mockImplementation(() => 0.49);
  f.p.moveTo(inCopy(f, 2964, 7896));
  interact(f, locAt(f, 2965, 7896, [61956]));
  wait();
  assert.equal(count(f, 33793), 1);
  assert.ok(f.messages.includes("<col=ff3045>You feel something crawl into your inventory..."));
  const hits = [];
  t.mock.method(f.p.getCombat().getHitQueue(), "addPendingDamage", (list) => hits.push(list.length));
  tickScene(f, 40);
  assert.ok(hits.length >= 1, "it bites");
  PM.emitItemAction?.({ player: f.p, item: f.p.getInventory().getItems().find((i) => i?.getId?.() === 33793), itemId: 33793, slot: f.p.getInventory().getItems().findIndex((i) => i?.getId?.() === 33793), clickType: 5 });
  assert.equal(count(f, 33793), 0);
  assert.ok(f.messages.includes("You pluck the tick from your flesh."));
});

// ---------------------------------------------------------------- spines and nylocas (ticks 20845-20990)

const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");

function nylocas(t) {
  const f = flee(t);
  f.p.setAttribute(FOREST, { ...f.p.getAttribute(FOREST), section: 4 });
  PM.emitObjectInteraction({ player: f.p, object: new core.GameObject(61995, inCopy(f, 2993, 7866), 0, 3), objectId: 61995, location: inCopy(f, 2993, 7866), clickType: 1 });
  assert.equal(f.varbits.get(SECTION), 5);
  return f;
}
const ny = (f, ids) => f.spawned.filter((n) => ids.includes(n.getId()) && n.isRegistered?.());
const landed = (attacker, target, style) => {
  const hit = new PendingHit(attacker, target, style);
  hit.getHits()[0].setDamage(9);
  return target.manipulateHit(hit).getHits()[0].getDamage();
};

test("the spines lie at the arrival and the nylocas come in on the recorded ticks", (t) => {
  const f = nylocas(t);
  assert.deepEqual(tile(f), [2913, 7835]);
  assert.equal(ny(f, [16234, 16235]).length, 0);
  tickScene(f, 12);
  assert.equal(ny(f, [16234, 16235]).length, 1, "the first at +12");
  tickScene(f, 8);
  assert.equal(ny(f, [16234, 16235, 16236, 16237]).length, 4, "four by +20");
  const all = () => f.spawned.filter((n) => [16234, 16235, 16236, 16237].includes(n.getId())).length;
  tickScene(f, 35);
  assert.equal(all(), 8, "eight by +55");
  tickScene(f, 1);
  assert.equal(all(), 12, "four grey ones at once at +56 (20901)");
  tickScene(f, 39);
  assert.equal(all(), 19, "nineteen by +95");
  tickScene(f, 1);
  assert.equal(all(), 20, "the twentieth and last at +96 (20941)");
  tickScene(f, 40);
  assert.equal(all(), 20, "no more come");
});

const form = (n) => n.getId(); // the form it wears (NPC.getId follows the transformation)

test("a nylocas turns into its fighting form the tick after it lands, and only its own style hurts it", (t) => {
  const f = nylocas(t);
  tickScene(f, 12);
  const first = ny(f, [16234])[0];
  assert.ok(first, "the first wave is the incoming melee one (rsprox 4288, 20857)");
  assert.equal(form(first), 16234, "still incoming on the tick it lands");
  tickScene(f, 1);
  assert.equal(form(first), 16236, "fighting the next tick");
  tickScene(f, 9);
  const ranged = ny(f, [16237])[0]; // getId() reports the form it wears
  assert.ok(ranged, "the green ones of +20 have turned by +21");
  assert.equal(landed(f.p, first, core.CombatFactory.MELEE_COMBAT), 9, "melee hurts the grey one");
  assert.equal(landed(f.p, first, core.CombatFactory.RANGED_COMBAT), 0, "ranged does not");
  assert.equal(landed(f.p, ranged, core.CombatFactory.RANGED_COMBAT), 9, "ranged hurts the green one");
  assert.equal(landed(f.p, ranged, core.CombatFactory.MELEE_COMBAT), 0, "melee does not");
});
