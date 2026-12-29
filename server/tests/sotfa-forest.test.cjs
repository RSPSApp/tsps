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
  const f = { p, spawned, varbits: new Map(), messages: [], boxes: [], sounds: [] };
  const dialogues = p.getDialogueManager();
  const start = dialogues.startDialogues.bind(dialogues);
  t.mock.method(dialogues, "startDialogues", (chain, ...rest) => { f.boxes.push(...chain.getDialogues().values()); return start(chain, ...rest); });
  t.mock.method(sender, "sendVarbit", (id, value) => { f.varbits.set(id, value); return sender; });
  t.mock.method(sender, "sendMessage", (m) => { f.messages.push(m); return sender; });
  t.mock.method(sender, "sendSoundEffect", (id, loops, delay) => { f.sounds.push([id, loops, delay]); return sender; });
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

/** The box that showed this text (a messagebox, or an objectbox with its item). */
const boxed = (f, text) => f.boxes.find((d) => d.getText?.() === text);

/** The player's copy of the forest and a source tile in it. */
const copy = (f) => f.p.getArea();
const inCopy = (f, x, y) => { const a = copy(f); return new core.Location(x - a.sourceX + a.getBaseX(), y - a.sourceY + a.getBaseY(), 0); };

/** A click as ObjectActionPacketListener sends it: `location` is plain numbers, not a Location. */
function click(f, object, clickType = 1, option) {
  const at = object.getLocation();
  const event = { player: f.p, object, definition: core.ObjectDefinition.forPlayer(object.getId(), f.p) ?? undefined,
    objectId: object.getId(), location: { x: at.getX(), y: at.getY(), z: at.getZ() }, clickType, option, handled: false };
  event.result = PM.emitObjectInteraction(event);
  return event;
}

const useDoor = (f, x, y) => click(f, new core.GameObject(DOOR_ID, inCopy(f, x, y), 10, 0), 1, "enter");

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
  assert.equal(f.varbits.get(IN_FOREST), 1, "in_sotfa_forest_instance holds through the ambush (0 only at the hideout, 21573)");
  assert.deepEqual(tile(f), [2991, 7828]);
  assert.equal(f.p.getAttribute(FOREST), null);
});

// ---------------------------------------------------------------- the tree maze (rsprox 4288, ticks 19719-19982)

const BRONZE_AXE = 1351;
const wait = (n = 5) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
const locAt = (f, x, y, ids) => core.MapObjects.getObjectsAt(inCopy(f, x, y), copy(f)).find((o) => ids.includes(o.getId()));
const interact = (f, object, clickType = 1) => click(f, object, clickType).result;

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
  const full = boxed(f, "You don't have enough room for the axe.");
  assert.ok(full instanceof core.StatementDialogue, "a messagebox, as at 19723");
  assert.ok(!f.messages.includes("You don't have enough room for the axe."), "not a chat line");
  assert.equal(inv.contains(BRONZE_AXE), false);
  assert.ok(locAt(f, 2960, 7890, [61961]), "the stump still holds its axe");
  inv.delete(1265, 1);
  interact(f, locAt(f, 2960, 7890, [61961]));
  const took = boxed(f, "You take an axe from the stump.");
  assert.ok(took instanceof core.ItemStatementDialogue, "an objectbox, as at 19729");
  assert.equal(took.getItemId(), BRONZE_AXE, "showing the axe");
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
  assert.ok(f.sounds.some(([id]) => id === 11987), `wedge sound 11987, got ${JSON.stringify(f.sounds)}`); // Blood_moon_rises_p2 t211
  const chopped = locAt(f, 2965, 7896, [61956]);
  assert.ok(chopped, "the loc is now the chopped one");
  interact(f, chopped);
  wait();
  assert.ok(f.messages.includes("The tree has already been chopped from this direction. It now needs cutting from a different angle."));
  f.p.moveTo(inCopy(f, 2964, 7896)); // west of it
  interact(f, chopped);
  wait();
  assert.ok(f.messages.includes("You manage to cut down the tree."));
  assert.ok(f.sounds.some(([id]) => id === 11986), `fell sound 11986, got ${JSON.stringify(f.sounds)}`); // Blood_moon_rises_p2 t219
  const stump = locAt(f, 2965, 7896, [61957]);
  assert.ok(stump, "felled: a stump");
  f.p.moveTo(inCopy(f, 2964, 7896));
  interact(f, stump);
  assert.deepEqual(tile(f), [2967, 7896], "three tiles across, as in the recording");
  assert.ok(f.sounds.some(([id, , delay]) => id === 2453 && delay === 10), `climb sound 2453 delay 10, got ${JSON.stringify(f.sounds)}`); // Blood_moon_rises_p2 t224
});

/** One game tick in the server's order: tasks, the player's hits, their step, then the area (Player.process). */
function turn(f, to) {
  World.processCycle++;
  core.TaskManager.process();
  f.p.getCombat().getHitQueue().process(World.processCycle);
  if (to) f.p.moveTo(inCopy(f, ...to));
  AreaManager.process(f.p);
}

test("an odd tree swings the tick after the player ends a tick next to it, and the 6 lands with the swing", (t) => {
  // rsprox 4288: the tree at (2977,7902) swung (14277, the player's parry 4177, a hit of 6, all one tick) at
  // 19843/19848/19853 with the player west of it, 20121 (south-west) and 20212/20219/20435 (north-east), each the
  // tick after the step; at 20212 and 20435 the player had already run on out of reach.
  const f = maze(t);
  const anims = [];
  t.mock.method(f.p, "performAnimation", (a) => anims.push([World.processCycle, a.getId()]));
  f.p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 99);
  const hp = () => f.p.getHitpoints();
  const full = hp();
  turn(f, [2976, 7902]); // west of it
  const arrived = World.processCycle;
  assert.equal(hp(), full, "not on the tick the player arrives");
  turn(f);
  assert.equal(hp(), full - 6, "the next tick");
  assert.deepEqual(anims, [[arrived + 1, 4177]], "the parry on the same tick as the hit");
  for (let i = 0; i < 4; i++) turn(f);
  assert.equal(hp(), full - 6, "nothing for four ticks");
  turn(f);
  assert.equal(hp(), full - 12, "again five ticks after the first");
  turn(f, [2976, 7906]); // three tiles north: out of reach
  for (let i = 0; i < 8; i++) turn(f);
  assert.equal(hp(), full - 12, "out of reach");
  turn(f, [2979, 7904]); // diagonal to its north-east corner, then straight on out of reach (20211 -> 20212)
  turn(f, [2981, 7903]);
  assert.equal(hp(), full - 18, "hit on the next tick although the player ran on");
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
  const box = boxed(f, "You find a disgusting, mouldy diary buried within the<br>tree as you cut it.");
  assert.ok(box instanceof core.ItemStatementDialogue, "an objectbox, as at 19982");
  assert.equal(box.getItemId(), 33795, "showing the rotten diary");
});

test("dying in the forest wakes the player at the start of their section with everything they carried", (t) => {
  // The Wiki (Vampyrium): "respawn at predetermined checkpoints with all your items kept". No recording shows it.
  const f = cave(t);
  const old = copy(f);
  f.p.getInventory().adds(385, 3);
  const items = f.p.getInventory().getItems().filter(Boolean).map((i) => i.getId()).sort();
  f.p.moveTo(inCopy(f, 2910, 7910));
  f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0);
  f.p.appendDeath();
  assert.notEqual(f.p.isDying, true, "no death task: no grave, no trip home");
  assert.notEqual(copy(f), old, "a fresh copy");
  assert.deepEqual(tile(f), [2904, 7916], "section 3's arrival");
  assert.equal(f.p.getAttribute(FOREST).section, 3);
  assert.equal(f.varbits.get(SECTION), 3);
  assert.equal(f.varbits.get(IN_FOREST), 1);
  assert.equal(f.p.getHitpoints(), f.p.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
  assert.deepEqual(f.p.getInventory().getItems().filter(Boolean).map((i) => i.getId()).sort(), items, "items kept");
  assert.equal(beasts(f).filter((n) => n.isRegistered?.()).length, 3, "the section starts again");
  click(f, new core.GameObject(61992, inCopy(f, 2928, 7892), 10, 1)).result;
  assert.equal(f.varbits.get(SECTION), 4, "and the way on still works");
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

const where = (f) => { const at = copy(f).toSource(f.p.getLocation()); return [at.getX(), at.getY()]; };

test("a caught runner is knocked three tiles back, a walker stays put (p2 8013, 8961)", (t) => {
  // The recorded run: thrown from 2907,7916 to 2904,7916 (p2 line 8013), with the beast a step further east.
  const f = cave(t);
  tickScene(f, 1);
  beasts(f)[0].moveTo(inCopy(f, 2908, 7915));
  f.p.moveTo(inCopy(f, 2905, 7916));
  f.p.moveTo(inCopy(f, 2907, 7916)); // two tiles in one tick, into reach: a run
  tickScene(f, 1);
  assert.deepEqual(where(f), [2904, 7916], "running into reach knocks three tiles back (knockback_50)");

  const g = cave(t);
  tickScene(g, 1);
  const gat = copy(g).toSource(beasts(g)[0].getLocation());
  g.p.moveTo(inCopy(g, gat.getX() - 2, gat.getY()));
  tickScene(g, 1); // observed two tiles off; the beast steps in, no hit yet
  const beforeWalk = [copy(g).toSource(g.p.getLocation()).getX(), copy(g).toSource(g.p.getLocation()).getY()];
  g.p.moveTo(inCopy(g, beforeWalk[0] + 1, beforeWalk[1])); // one tile in one tick: a walk
  tickScene(g, 1);
  assert.deepEqual([copy(g).toSource(g.p.getLocation()).getX(), copy(g).toSource(g.p.getLocation()).getY()],
    [beforeWalk[0] + 1, beforeWalk[1]], "walking into reach (knockback_30) does not move the player");
});

test("a knockback into the forest's walls stops on the last open tile", (t) => {
  // The review's case: running east from 2904,7914 to 2906,7914 under the first beast (2907,7915); three tiles back
  // would be 2903,7914, which the instance's map blocks, so the throw stops on 2904,7914.
  const f = cave(t);
  tickScene(f, 1);
  assert.equal(copy(f).toSource(beasts(f)[0].getLocation()).getX(), 2907);
  assert.equal(core.RegionManager.blocked(inCopy(f, 2903, 7914), copy(f)), true, "2903,7914 is a wall");
  f.p.moveTo(inCopy(f, 2904, 7914));
  f.p.moveTo(inCopy(f, 2906, 7914));
  tickScene(f, 1);
  assert.deepEqual(where(f), [2904, 7914]);
});

test("a beast that hears the player warns in red: running is 'quick movements', walking up is 'moving' (p2 7985, 8961)", (t) => {
  const f = cave(t);
  const quick = "<col=ff3045>A nearby maxilla beast hears your quick movements...</col>";
  const moving = "<col=ff3045>A nearby maxilla beast hears you moving...</col>";
  const beast = beasts(f)[0];
  const at = copy(f).toSource(beast.getLocation());
  tickScene(f, 1);
  f.p.moveTo(inCopy(f, at.getX() - 5, at.getY()));
  tickScene(f, 1);
  f.p.moveTo(inCopy(f, at.getX() - 3, at.getY())); // a run: two tiles in a tick
  tickScene(f, 1);
  assert.equal(f.messages.filter((m) => m === quick).length, 1, "once as the beast starts after the player");
  f.p.moveTo(inCopy(f, at.getX() - 3, at.getY() + 5));
  tickScene(f, 2);
  const walkFrom = copy(f).toSource(beasts(f)[0].getLocation());
  f.p.moveTo(inCopy(f, walkFrom.getX() - 3, walkFrom.getY()));
  tickScene(f, 2); // the second tick stands still, so the beast stops listening
  f.p.moveTo(inCopy(f, walkFrom.getX() - 2, walkFrom.getY())); // a walk: one tile
  tickScene(f, 1);
  assert.ok(f.messages.includes(moving));
});

test("the cave entrance and exit carry the player through sections 4 and 5", (t) => {
  const f = cave(t);
  f.p.setAttribute(FOREST, { ...f.p.getAttribute(FOREST), section: 3 });
  assert.equal(click(f, new core.GameObject(61992, inCopy(f, 2928, 7892), 10, 1)).result, true);
  assert.equal(f.varbits.get(SECTION), 4);
  assert.deepEqual(tile(f), [2997, 7848]);
  assert.ok(f.messages.includes("You enter the cave..."));
  assert.equal(beasts(f).filter((n) => n.isRegistered?.()).length, 0, "the beasts stay behind");
  click(f, new core.GameObject(61995, inCopy(f, 2993, 7866), 0, 3)).result;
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
  const rope = boxed(f, "You fashion a length of rope from the dead serpents.");
  assert.ok(rope instanceof core.ItemStatementDialogue, "an objectbox, as at 21111");
  assert.equal(rope.getItemId(), 33792, "showing the rope");
  assert.equal(count(f, 33791), 0);
  const body = locAt(f, 3041, 7895, [61951]);
  assert.ok(body, "the tree's body is in the copy");
  PM.emitItemOnObject?.({ player: f.p, object: body, objectId: 61951, itemId: 33792, location: body.getLocation() });
  assert.ok(f.messages.includes("You tie the rope to the tree..."));
  const tied = locAt(f, 3040, 7894, [61949]);
  assert.ok(tied, "the bare tree is now the tied one");
  f.p.moveTo(inCopy(f, 3040, 7898));
  const anims = [];
  const perform = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, "performAnimation", (a, ...rest) => { anims.push(a?.getId?.()); return perform(a, ...rest); });
  interact(f, tied);
  assert.deepEqual(tile(f), [3040, 7890]);
  assert.ok(anims.includes(751), "human_ropeswing_long (21144)");
  assert.ok(!f.messages.includes("You swing across the gap..."), "the line follows the landing by a tick (21144 -> 21145)");
  wait(1);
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
  click(f, new core.GameObject(61995, inCopy(f, 2993, 7866), 0, 3)).result;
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

const SPINE = 33790;
const spines = (f) => f.p.getInventory().getAmount(SPINE);
const wield = (f, id, amount) => f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, amount));
const wielded = (f) => f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId?.() ?? -1;

test("the Dead venator gives fifty spines each time with its message, and says so when the bag is full", (t) => {
  const f = nylocas(t);
  const venator = locAt(f, 2903, 7836, [61970]);
  assert.ok(venator, "the Dead venator is in the copy");
  const harvested = "You harvest some spines from the dead venator. They look like they could do some damage when thrown around.";
  for (const total of [50, 100]) {
    assert.equal(click(f, venator, 1, "harvest-from").handled, true);
    assert.equal(spines(f), total);
  }
  assert.equal(f.messages.filter((m) => m === harvested).length, 2, "p2 9858: one line a harvest");
  f.p.getInventory().deleteNumber(SPINE, 100);
  for (let i = 0; i < 28; i++) f.p.getInventory().adds(BRONZE_AXE, 1);
  click(f, venator, 1, "harvest-from");
  assert.equal(spines(f), 0);
  assert.ok(f.messages.includes("You don't have enough inventory space."));
});

test("no spine leaves the nest, in the bag or in the hand (21002 -> 21004)", (t) => {
  const f = nylocas(t);
  f.p.getInventory().adds(SPINE, 48);
  wield(f, SPINE, 30);
  useDoor(f, 2912, 7852);
  assert.deepEqual([spines(f), wielded(f)], [48, SPINE], "a refused door takes nothing");
  tickScene(f, 100);
  for (const npc of ny(f, [16234, 16235, 16236, 16237])) kill(f, npc);
  useDoor(f, 2912, 7852);
  assert.equal(f.varbits.get(SECTION), 6);
  assert.deepEqual([spines(f), wielded(f)], [0, -1]);
});

test("leaving the nest keeps any other weapon in the hand", (t) => {
  const f = nylocas(t);
  wield(f, BRONZE_AXE, 1);
  tickScene(f, 100);
  for (const npc of ny(f, [16234, 16235, 16236, 16237])) kill(f, npc);
  useDoor(f, 2912, 7852);
  assert.equal(wielded(f), BRONZE_AXE);
});

// ---------------------------------------------------------------- follow-up (#8586): exits, the axe stump, 15604

const kill = (f, npc) => { PM.emitNpcDeath({ npc, killer: f.p }); PM.removeNpc(npc); };

test("the vyres' exit waits until all four are dead", (t) => {
  const f = flee(t);
  useDoor(f, 2951, 7821);
  const vyres = () => f.spawned.filter((n) => n.getId() >= 16229 && n.getId() <= 16232 && n.isRegistered?.());
  useDoor(f, 2960, 7864);
  assert.equal(f.varbits.get(SECTION), 1, "not past two living vyres");
  assert.ok(f.messages.includes("The vyres block your way. You'll have to fight them off first."));
  kill(f, vyres()[0]);
  assert.equal(vyres().length, 3, "the first death brought the other two");
  for (const npc of vyres().slice(0, 2)) kill(f, npc);
  useDoor(f, 2960, 7864);
  assert.equal(f.varbits.get(SECTION), 1, "not past the last one");
  kill(f, vyres()[0]);
  useDoor(f, 2960, 7864);
  assert.equal(f.varbits.get(SECTION), 2, "through once all four are down");
});

test("the nylocas' exit waits until every wave has come and died", (t) => {
  const f = nylocas(t);
  const all = () => f.spawned.filter((n) => [16234, 16235, 16236, 16237].includes(n.getId()) && n.isRegistered?.());
  useDoor(f, 2912, 7852);
  assert.equal(f.varbits.get(SECTION), 5, "not before the waves");
  assert.ok(f.messages.includes("The nylocas swarm around you. You'll have to fight them off first."));
  tickScene(f, 60);
  for (const npc of all()) kill(f, npc);
  useDoor(f, 2912, 7852);
  assert.equal(f.varbits.get(SECTION), 5, "not while waves are still to come (the last at +96)");
  tickScene(f, 40);
  for (const npc of all()) kill(f, npc);
  useDoor(f, 2912, 7852);
  assert.equal(f.varbits.get(SECTION), 6, "through once all twenty are down");
});

test("the stump's axe comes back 149 ticks after it is taken (19729 -> 19878)", (t) => {
  const f = maze(t);
  interact(f, locAt(f, 2960, 7890, [61961]));
  assert.ok(locAt(f, 2960, 7890, [61962]), "empty once taken");
  tickScene(f, 148);
  assert.ok(locAt(f, 2960, 7890, [61962]), "still empty at +148");
  tickScene(f, 1);
  assert.ok(locAt(f, 2960, 7890, [61961]), "an axe again at +149");
});

test("in_sotfa_forest_instance holds through the ambush and clears as the hideout loads (21573)", (t) => {
  const f = flee(t);
  f.p.setAttribute(FOREST, { ...f.p.getAttribute(FOREST), section: 6 });
  useDoor(f, 3041, 7885);
  assert.equal(f.varbits.get(IN_FOREST), 1);
  PM.emitCustomEvent("npc-dialogue:action", { player: f.p, stepId: "0I1l4O" });
  assert.equal(f.varbits.get(IN_FOREST), 0);
});

test("forest kills drop nothing: the vyres' Vampyre dust only comes after the quest (the Wiki)", (t) => {
  const f = flee(t);
  useDoor(f, 2951, 7821);
  const vyres = f.spawned.filter((n) => n.getId() === 16229 || n.getId() === 16230);
  assert.equal(vyres.length, 2);
  for (const npc of vyres) { npc.setHitpoints(0); PM.emitNpcDeath({ npc, npcId: npc.getId(), killer: f.p, damagers: [] }); }
  wait(5);
  const dropped = core.World.getItems().filter((i) => i.getOwner?.() === f.p.getUsername() && i.getItem().getId() === 3325);
  assert.equal(dropped.length, 0, "no Vampyre dust");
});
