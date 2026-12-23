// Run after `yarn build`: node --test tests/mycelium-pool.test.cjs
// Fossil Island's mycelium pool (plugins/areas/MyceliumPool.plugin.js; rsprox 231/00711, 227/01862; Wiki: Mycelium
// pool). Every plugin is loaded, and a real Player on the island's own map sends the client's packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("mycelium-pool");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { GameConstants } = require("../dist/game/GameConstants");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const HOPPER = { id: 30973, x: 3689, y: 3881 };
const GATE = { id: 31436, x: 3689, y: 3887 };
const RINSING = { id: 31437, x: 3688, y: 3890 };
const POOL = 613;
const OVERLAY = 606;
const INVENTORY = 149 << 16;
const BUTTON = { small: 4, medium: 7, large: 10, plant: 13, unidentified: 16, rare: 19, calcite: 23, pyrophosphite: 28 };
const [CONTENTS, PROGRESS] = [2014, 2015];

// What Math.random gives, and what each roll then says: [a step of], [an unpoked fossil dissolves], [minerals used], [a fossil bobs up].
const QUIET = 0.9; //    13 ticks, no,  no,  no
const BOBS = 0.5; //     12 ticks, no,  no,  yes (bobber 5)
const USES = 0.3; //     11 ticks, no,  yes, yes (bobber 3)
const DISSOLVES = 0.1; // 10 ticks, yes, yes, yes (bobber 1)
const STEP_TICKS = { [QUIET]: 13, [BOBS]: 12, [USES]: 11, [DISSOLVES]: 10 };

const FINISHED = "The chemical process in the pool has finished and you should now transfer the contents to the rinsing pool.";
const BUBBLE = "The pool begins to bubble.";
const DISSOLVED = "One of your fossils dissolves away as it was exposed to the air for too long.";

let core;
let C;
let nextIndex = 1650;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  C = core.CacheDefinitions;
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(HOPPER.x, HOPPER.y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const obj = (name) => C.getObjId(name);
const plain = (line) => String(line).replace(/<br>/g, " ");

/** A player by the hopper with `items` ([gameval, amount?]), and the island's own bobbers around the pool. */
function visit(t, { items = [], name, at = [3689, 3880], saved, random = QUIET } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(name ?? `mycel${player.getIndex()}`);
  if (saved) saved.applyToPlayer(player);
  player.setRegistered(true);
  player.setLocation(new core.Location(at[0], at[1], 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;

  const bobbers = SPAWNS.filter((spawn) => spawn.id >= C.getNpcId("fossil_pool_bobber_1") && spawn.id <= C.getNpcId("fossil_pool_bobber_8"))
    .sort((a, b) => a.id - b.id).map((spawn) => core.NPC.create(spawn.id, new core.Location(spawn.x, spawn.y, 0)));
  assert.equal(bobbers.length, 8, "the eight bobbers are spawned around the pool");
  for (const npc of bobbers) core.World.getNpcs().add(npc);

  const sender = player.getPacketSender();
  const f = { player, connection, sender, bobbers, random, messages: [], spam: [], scripts: [], animations: [] };
  const realRandom = Math.random;
  t.mock.method(Math, "random", () => f.random ?? realRandom());
  const keep = (target, method, note) => {
    const original = target[method].bind(target);
    t.mock.method(target, method, (...args) => { note(...args); return original(...args); });
  };
  keep(sender, "sendMessage", (line) => f.messages.push(plain(line)));
  keep(sender, "sendTypedMessage", (type, line) => type === core.ChatType.SPAM && f.spam.push(line));
  keep(sender, "sendInterfaceScript", (id, args) => [CONTENTS, PROGRESS].includes(id) && f.scripts.push([id, ...args]));
  keep(player, "performAnimation", (animation) => f.animations.push(animation.getId()));

  for (const [name, amount = 1] of items) player.getInventory().add(new core.Item(obj(name), amount), false);
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  let out = false;
  f.logout = () => {
    if (out) return;
    out = true;
    player.closeInterruptibleInterfaces();
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    for (const npc of bobbers) core.World.getNpcs().remove(npc);
  };
  t.after(f.logout);

  f.turn = (count = 1) => {
    for (let n = 0; n < count; n++) {
      player.resetUpdating();
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      connection.processTurnPackets();
      const queue = player.getMovementQueue();
      queue.beginCycle();
      queue.processEntityPursuit();
      if (queue.hasPendingWork()) queue.process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
  };
  f.varbit = (name) => sender.getVarbit(C.getVarbitId(`fossil_pool_${name}`));
  f.has = (name) => player.getInventory().getAmount(obj(name));
  f.open = (group) => sender.isSubInterfaceOpen(group);
  f.box = () => plain(player.getDialogueManager().getCurrent()?.getText?.() ?? "");
  /** The client's answer to an option box, counted from one. */
  f.choose = async (option) => {
    await connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: option }]);
    connection.processTurnPackets();
  };
  /** The client's click on a loc, with the ticks the walk there takes. */
  f.loc = async (loc, clickType, turns = 12) => {
    await connection.dispatch([{ type: "object_option", id: loc.id, x: loc.x, y: loc.y, clickType }]);
    f.turn(turns);
  };
  f.press = async (button, times = 1) => {
    const childId = BUTTON[button];
    for (let n = 0; n < times; n++) {
      await connection.dispatch([{ type: "widget_action", widgetId: (POOL << 16) | childId, groupId: POOL, childId, opId: 1, buttonNum: 1, slot: -1, itemId: -1 }]);
      connection.processTurnPackets();
    }
  };
  f.useOnHopper = async (name) => {
    const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === obj(name));
    assert.ok(slot >= 0, `${name} is carried`);
    await connection.dispatch([{ type: "item_on_object", objectId: HOPPER.id, x: HOPPER.x, y: HOPPER.y, itemId: obj(name), slot, widgetId: INVENTORY }]);
    f.turn(2);
  };
  f.poke = async (bobber, turns = 14) => {
    const npc = bobbers[bobber - 1];
    await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: npc.getCurrentDefinition(player).getActions().indexOf("Poke") + 1 }]);
    for (let n = 0; n < turns && f.varbit("bob") !== 0; n++) f.turn();
  };
  /** Runs to the next step: the roll of the wait before it was made with `rolled`. */
  f.step = (rolled = f.random) => f.turn(STEP_TICKS[rolled]);
  /** Opens the hopper and adds these, by button. */
  f.fill = async (contents) => {
    await f.loc(HOPPER, 1, 3);
    assert.equal(f.open(POOL), true, "Use opens the pool's interface");
    for (const [button, times] of Object.entries(contents)) await f.press(button, times);
  };
  return f;
}

const running = { items: [["fossil_small_1", 2], ["fossil_medium_3"], ["fossil_calcite", 20], ["fossil_pyrophosphite", 20]] };
const items = (...list) => list.flatMap(([name, amount = 1]) => (/calcite|pyro/.test(name) ? [[name, amount]] : Array.from({ length: amount }, () => [name])));
const visitRunning = async (t, { random = QUIET, minerals = 10, ...more } = {}) => {
  const f = visit(t, { items: items(...running.items), random, ...more });
  await f.fill({ small: 2, medium: 1, calcite: minerals, pyrophosphite: minerals });
  assert.equal(f.messages.at(-1), BUBBLE);
  return f;
};

test("Use opens the contents and the progress bar, and each button adds one item", async (t) => {
  const f = visit(t, { items: items(["fossil_small_2", 2], ["fossil_large_unid"], ["fossil_rare_4"], ["fossil_plant_1"], ["fossil_calcite", 2], ["fossil_pyrophosphite", 1]) });
  await f.loc(HOPPER, 1, 3);
  assert.equal(f.open(POOL), true);
  assert.equal(f.open(OVERLAY), true);
  assert.equal(f.sender.getSubInterfaceAt(C.getComponentId("toplevel_osrs_stretch:sidemodal"))?.groupId, POOL);
  assert.deepEqual(f.scripts, [[CONTENTS, 0, 0, 0, 0, 0, 0], [PROGRESS, 0]]);

  f.scripts.length = 0;
  await f.press("small");
  assert.equal(f.has("fossil_small_2"), 1);
  assert.equal(f.varbit("iterations"), 10);
  assert.deepEqual(f.scripts, [[CONTENTS, 1, 0, 0, 0, 0, 0], [PROGRESS, 0]], "the bar gets the count from before the item (711)");
  await f.press("unidentified");
  assert.equal(f.has("fossil_large_unid"), 0, "an unidentified fossil goes in as its own size");
  await f.press("rare");
  await f.press("calcite");
  await f.press("pyrophosphite");
  assert.deepEqual(f.scripts.at(-2), [CONTENTS, 1, 0, 1, 1, 1, 1]);
  assert.deepEqual(f.scripts.at(-1), [PROGRESS, 10]);
  assert.equal(f.has("fossil_calcite"), 1);
  assert.deepEqual(f.spam, ["You add the crystal of calcite to the pool.", "You add the crystal of pyrophosphite to the pool."]);
  assert.deepEqual(new Set(f.animations), new Set([C.getSeqId("human_pickupfloor")]));

  f.scripts.length = 0;
  await f.press("plant");
  assert.equal(f.has("fossil_plant_1"), 0);
  assert.equal(f.messages.at(-1), "The fossil dissolves entirely as it enters the pool.");
  assert.deepEqual(f.scripts, [], "a plant fossil adds nothing");
  await f.press("medium");
  assert.equal(f.messages.at(-1), "You don't have any of those to add to the pool.");
  await f.press("pyrophosphite");
  assert.equal(f.messages.at(-1), "You don't have any of that to add.");
});

test("a size's button takes an unidentified fossil of that size too (rsprox 711 tick 11819)", async (t) => {
  const f = visit(t, { items: items(["fossil_medium_unid", 2], ["fossil_small_unid"], ["fossil_rare_unid"], ["fossil_large_unid"], ["fossil_large_3"]) });
  await f.loc(HOPPER, 1, 3);
  await f.press("medium");
  assert.equal(f.has("fossil_medium_unid"), 1);
  assert.deepEqual(f.scripts.at(-2), [CONTENTS, 0, 1, 0, 0, 0, 0]);
  await f.press("small");
  await f.press("rare");
  await f.press("large");
  await f.press("large");
  assert.deepEqual(f.scripts.at(-2), [CONTENTS, 1, 1, 2, 1, 0, 0]);
  for (const name of ["fossil_small_unid", "fossil_rare_unid", "fossil_large_unid", "fossil_large_3"]) assert.equal(f.has(name), 0, name);
  await f.press("large");
  assert.equal(f.messages.at(-1), "You don't have any of those to add to the pool.");
  assert.equal(f.has("fossil_medium_unid"), 1, "another size stays carried");
});

test("a button takes the lowest numbered fossil first, whatever its slot (rsprox 1862 ticks 9021-9054)", async (t) => {
  const f = visit(t, { items: items(["fossil_rare_unid"], ["fossil_rare_5"], ["fossil_medium_unid"], ["fossil_rare_6"], ["fossil_rare_2"], ["fossil_small_unid"], ["fossil_rare_1"]) });
  await f.loc(HOPPER, 1, 3);
  for (const name of ["fossil_rare_1", "fossil_rare_2", "fossil_rare_5", "fossil_rare_6", "fossil_rare_unid"]) {
    assert.equal(f.has(name), 1, name);
    await f.press("rare");
    assert.equal(f.has(name), 0, name);
  }
  assert.deepEqual(f.scripts.at(-2), [CONTENTS, 0, 0, 0, 5, 0, 0]);
  await f.press("unidentified");
  assert.deepEqual([f.has("fossil_small_unid"), f.has("fossil_medium_unid")], [0, 1], "ours: the smallest size first");
});

test("the pool takes 10 of each mineral and 28 fossils, and leaves the rest carried", async (t) => {
  const f = visit(t, { items: items(["fossil_calcite", 12], ["fossil_pyrophosphite", 12], ["fossil_small_1", 26]) });
  await f.fill({ calcite: 11, pyrophosphite: 11 });
  assert.deepEqual(f.messages, ["The pool is already quite saturated with calcium.", "The pool is already quite saturated with phosphate."]);
  assert.equal(f.has("fossil_calcite"), 2);
  assert.equal(f.has("fossil_pyrophosphite"), 2);
  await f.press("small", 26);
  f.player.getInventory().add(new core.Item(obj("fossil_medium_1"), 1), false);
  f.player.getInventory().add(new core.Item(obj("fossil_medium_1"), 1), false);
  f.player.getInventory().add(new core.Item(obj("fossil_medium_1"), 1), false);
  await f.press("medium", 3);
  assert.equal(f.has("fossil_small_1"), 0);
  assert.equal(f.has("fossil_medium_1"), 1, "the 29th stays");
  assert.deepEqual(f.scripts.filter(([id]) => id === CONTENTS).at(-1), [CONTENTS, 26, 2, 0, 0, 10, 10]);
});

test("an item used on the hopper goes in, and other items don't (Wiki)", async (t) => {
  const f = visit(t, { items: items(["fossil_medium_2"], ["fossil_calcite", 3], ["pot_empty"]) });
  await f.useOnHopper("fossil_medium_2");
  await f.useOnHopper("fossil_calcite");
  assert.equal(f.has("fossil_medium_2"), 0);
  assert.equal(f.has("fossil_calcite"), 2);
  assert.equal(f.open(POOL), false);
  await f.useOnHopper("pot_empty");
  assert.equal(f.has("pot_empty"), 1);
  await f.loc(HOPPER, 1, 3);
  assert.deepEqual(f.scripts[0], [CONTENTS, 0, 1, 0, 0, 1, 0]);
});

test("a whole process: ten steps, the box, the gate, and every bone at once", async (t) => {
  const f = await visitRunning(t);
  assert.equal(f.varbit("iterations"), 10);
  f.turn(12);
  assert.equal(f.varbit("iterations"), 10);
  f.turn();
  assert.equal(f.varbit("iterations"), 9, "a step of 13 ticks");
  for (let left = 8; left >= 0; left--) {
    f.step();
    assert.equal(f.varbit("iterations"), left);
  }
  assert.equal(f.varbit("finished"), 1);
  assert.equal(f.messages.at(-1), FINISHED);
  assert.equal(f.open(POOL), false);
  assert.equal(f.open(OVERLAY), false);
  f.turn();
  assert.equal(f.box(), FINISHED, "the box is a tick after the line");

  await f.loc(RINSING, 1);
  assert.equal(f.messages.at(-1), "You need to move the finished bones into the rinsing pool first.");
  await f.loc(HOPPER, 1);
  assert.equal(f.open(POOL), false, "nothing goes in until the bones are taken");
  assert.equal(f.box(), FINISHED);
  await f.loc(GATE, 1);
  assert.equal(f.varbit("rinsed"), 1);
  assert.equal(f.box(), "You open the sluice, allowing the contents of the pool to drain into the rinsing pool.");
  assert.equal(f.animations.at(-1), C.getSeqId("human_pickuptable"));
  await f.loc(HOPPER, 1);
  assert.equal(f.box(), "The rinsing pool must be empty before you start a new process.");
  f.player.getInventory().add(new core.Item(obj("fossil_small_1"), 1), false);
  await f.useOnHopper("fossil_small_1");
  assert.equal(f.has("fossil_small_1"), 1, "nor by using it on the hopper");

  const filler = f.player.getInventory().getFreeSlots() - 2;
  for (let n = 0; n < filler; n++) f.player.getInventory().add(new core.Item(obj("pot_empty"), 1), false);
  await f.loc(RINSING, 1);
  assert.equal(f.messages.at(-1), "You need 3 free spaces in your inventory to take those.");
  assert.equal(f.has("fossil_enriched_bone_small"), 0, "all or none");
  assert.equal(f.varbit("rinsed"), 1);
  f.player.getInventory().deleteNumber(obj("pot_empty"), 1);
  await f.loc(RINSING, 1);
  assert.equal(f.has("fossil_enriched_bone_small"), 2);
  assert.equal(f.has("fossil_enriched_bone_medium"), 1);
  for (const name of ["iterations", "finished", "rinsed", "bob", "bob_previous"]) assert.equal(f.varbit(name), 0, name);

  await f.loc(RINSING, 1);
  assert.equal(f.has("fossil_enriched_bone_small"), 2, "the bones come out once");
  assert.equal(f.box(), "You need to finish the chemical reaction in the main pool before you can take anything from this pool.");
  await f.loc(HOPPER, 1);
  assert.deepEqual(f.scripts.filter(([id]) => id === CONTENTS).at(-1), [CONTENTS, 0, 0, 0, 0, 0, 0], "the leftover minerals are gone (Wiki)");
});

const connectionClicks = async (f, loc, times) => {
  await f.connection.dispatch(Array.from({ length: times }, () => ({ type: "object_option", id: loc.id, x: loc.x, y: loc.y, clickType: 1 })));
  f.turn(12);
};
const FLUSH = ["Flush the pool and lose all the contents.", "Leave it alone."];
const contents = (f) => f.scripts.filter(([id]) => id === CONTENTS).at(-1).slice(1);

test("the gate of an unfinished pool asks, and leaving it alone keeps what is in it (rsprox 711 tick 10525)", async (t) => {
  const f = await visitRunning(t);
  await f.loc(GATE, 1);
  const question = f.player.getDialogueManager().getCurrent();
  assert.equal(question.getTitle(), "<col=ff0000>The process has not finished!</col>");
  assert.deepEqual(question.getOptions(), FLUSH);
  await f.choose(2);
  assert.equal(f.box(), "You don't need to do that at the moment.");
  assert.equal(f.varbit("rinsed"), 0);
  await f.loc(HOPPER, 1);
  assert.deepEqual(contents(f), [2, 1, 0, 0, 10, 10]);
});

test("flushing empties the pool and stops the process (rsprox 711 tick 10611)", async (t) => {
  const f = await visitRunning(t, { random: BOBS });
  f.step();
  assert.equal(f.varbit("bob"), 5);
  await f.loc(GATE, 1);
  await f.choose(1);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "no box follows");
  for (const name of ["iterations", "bob", "bob_previous", "finished", "rinsed"]) assert.equal(f.varbit(name), 0, name);
  const said = f.spam.length;
  f.turn(30);
  assert.equal(f.spam.length, said);
  assert.equal(f.varbit("finished"), 0);
  await f.loc(HOPPER, 1);
  assert.deepEqual(contents(f), [0, 0, 0, 0, 0, 0]);
});

test("a process that finishes behind the question keeps its bones", async (t) => {
  const f = await visitRunning(t);
  while (f.varbit("iterations") > 2) f.turn();
  await f.loc(GATE, 1);
  assert.deepEqual(f.player.getDialogueManager().getCurrent().getOptions(), FLUSH);
  while (f.varbit("finished") === 0) f.turn();
  f.turn(2);
  await f.choose(1);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "the question closes");
  assert.equal(f.varbit("finished"), 1);
  await f.loc(GATE, 1);
  await connectionClicks(f, RINSING, 2);
  assert.equal(f.has("fossil_enriched_bone_small"), 2, "two clicks in one tick take them once");
  assert.equal(f.has("fossil_enriched_bone_medium"), 1);
});

test("a fossil that bobs up is poked from the edge, and doesn't dissolve", async (t) => {
  const f = await visitRunning(t, { random: BOBS });
  f.step();
  assert.equal(f.varbit("bob"), 5);
  assert.deepEqual(f.spam.at(-1), "A fossil bobs to the surface and begins to degrade.");
  const shown = () => f.bobbers.map((npc, n) => (npc.getCurrentDefinition(f.player)?.getName() === "Bobbing fossil" ? n + 1 : 0)).filter(Boolean);
  assert.deepEqual(shown(), [5], "only this player's bobber shows");
  const said = f.messages.length;
  await f.poke(5);
  assert.equal(f.varbit("bob"), 0);
  assert.equal(f.varbit("hit_bobber"), 1);
  assert.equal(f.varbit("bob_previous"), 5);
  assert.deepEqual(shown(), []);
  assert.equal(f.open(POOL), false, "the walk closes the interface");
  assert.equal(f.messages.length, said, "a poke says nothing");

  f.random = DISSOLVES;
  while (f.varbit("hit_bobber") === 1) f.turn();
  assert.equal(f.messages.includes(DISSOLVED), false, "a poked fossil is safe");
  assert.equal(f.varbit("bob"), 1);
  f.step(DISSOLVES);
  assert.equal(f.messages.at(-1), DISSOLVED);
  assert.equal(f.varbit("degraded_small") + f.varbit("degraded_medium"), 1);
});

test("each bobber can be reached and poked", async (t) => {
  const f = await visitRunning(t);
  const pool = f.player.getAttribute("mycelium-pool:state");
  for (let bobber = 1; bobber <= 8; bobber++) {
    pool.bob = bobber;
    f.sender.sendVarbit(C.getVarbitId("fossil_pool_bob"), bobber);
    pool.ticks = 100;
    await f.poke(bobber, 30);
    assert.equal(f.varbit("bob"), 0, `bobber ${bobber}`);
    assert.equal(f.varbit("bob_previous"), bobber);
  }
});

test("a poke that gets there after the fossil moved to another spot still sinks it (rsprox 711 tick 21003)", async (t) => {
  const f = await visitRunning(t);
  const pool = f.player.getAttribute("mycelium-pool:state");
  const bobUp = (bobber) => {
    pool.bob = bobber;
    pool.ticks = 100;
    f.sender.sendVarbit(C.getVarbitId("fossil_pool_bob"), bobber);
  };
  bobUp(2);
  await f.connection.dispatch([{ type: "npc_option", index: f.bobbers[1].getIndex(), clickType: 1 }]);
  f.turn();
  bobUp(7);
  const said = f.messages.length;
  f.turn(12);
  assert.equal(f.varbit("bob"), 0);
  assert.equal(f.varbit("bob_previous"), 7);
  assert.equal(f.messages.length, said);
});

test("dissolved fossils give no bones", async (t) => {
  const f = await visitRunning(t, { random: BOBS });
  f.step();
  f.random = DISSOLVES;
  f.turn(STEP_TICKS[BOBS]);
  assert.equal(f.varbit("degraded_small"), 1);
  f.random = QUIET;
  f.turn(STEP_TICKS[DISSOLVES]);
  while (f.varbit("finished") === 0) f.turn();
  await f.loc(GATE, 1);
  await f.loc(RINSING, 1);
  assert.equal(f.has("fossil_enriched_bone_small"), 1);
  assert.equal(f.has("fossil_enriched_bone_medium"), 1);
  assert.equal(f.varbit("degraded_small"), 0);
});

test("below 3 of a mineral the process waits, and more of it carries on from there", async (t) => {
  const f = await visitRunning(t, { random: USES, minerals: 3 });
  f.step();
  assert.equal(f.varbit("iterations"), 9);
  assert.equal(f.varbit("bob"), 3);
  f.step();
  assert.equal(f.varbit("iterations"), 9, "the process waits");
  assert.equal(f.varbit("bob"), 0, "and the fossil that was up is not lost");
  f.turn(60);
  assert.equal(f.varbit("iterations"), 9);
  assert.equal(f.messages.includes(DISSOLVED), false);
  f.random = QUIET;
  await f.press("calcite");
  assert.equal(f.messages.filter((line) => line === BUBBLE).length, 1);
  await f.press("pyrophosphite");
  assert.equal(f.messages.filter((line) => line === BUBBLE).length, 2);
  assert.equal(f.varbit("iterations"), 10, "what is added sets it back, to 10 at most (Wiki)");
  f.step();
  assert.equal(f.varbit("iterations"), 9);
});

test("adding while it runs sets it back one step and doesn't restart the step", async (t) => {
  const f = await visitRunning(t);
  f.step();
  f.step();
  f.turn(5);
  f.player.getInventory().add(new core.Item(obj("fossil_large_1"), 1), false);
  await f.press("large");
  assert.equal(f.varbit("iterations"), 9);
  assert.equal(f.messages.filter((line) => line === BUBBLE).length, 1);
  f.turn(8);
  assert.equal(f.varbit("iterations"), 8);
});

test("the overlay goes 11 tiles from the pool, and the process goes on without it", async (t) => {
  const f = await visitRunning(t);
  for (const [x, y, open] of [[3679, 3880, true], [3699, 3880, true], [3687, 3893, true], [3689, 3873, true], [3694, 3873, false]]) {
    f.player.setLocation(new core.Location(x, y, 0));
    f.turn();
    assert.equal(f.open(OVERLAY), open, `${x}, ${y}`);
  }
  const left = f.varbit("iterations");
  f.step();
  assert.equal(f.varbit("iterations"), left - 1);
});

test("a save and a new login keep the pool as it was, the running step's ticks too", async (t) => {
  const f = await visitRunning(t, { random: BOBS, name: "mycelsave" });
  f.step();
  f.turn(4);
  const before = JSON.stringify(f.player.getAttribute("mycelium-pool:state"));
  f.logout();
  f.turn(50);
  assert.equal(JSON.stringify(f.player.getAttribute("mycelium-pool:state")), before, "nothing runs while logged out");
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  persistence.save(f.player, "logout");
  await persistence.flush();

  t.mock.restoreAll();
  const again = visit(t, { saved: persistence.load("mycelsave"), name: "mycelsave", random: QUIET });
  assert.equal(JSON.stringify(again.player.getAttribute("mycelium-pool:state")), before);
  assert.equal(again.varbit("iterations"), 9);
  assert.equal(again.varbit("bob"), 5);
  again.turn(7);
  assert.equal(again.varbit("iterations"), 9);
  again.turn();
  assert.equal(again.varbit("iterations"), 8, "the 12-tick step ends after its last 8");
  while (again.varbit("finished") === 0) again.turn();
  await again.loc(GATE, 1);
  await again.loc(RINSING, 1);
  assert.equal(again.has("fossil_enriched_bone_small"), 2);
  assert.equal(again.has("fossil_enriched_bone_medium"), 1);
});

test("dying doesn't empty the pool, and the process goes on", async (t) => {
  const f = await visitRunning(t);
  f.random = null; // the respawn rolls until it finds a tile, which one fixed roll never does
  f.player.appendDeath();
  f.turn(STEP_TICKS[QUIET]);
  assert.notEqual(f.player.getLocation().getX(), 3689, "respawned elsewhere");
  assert.equal(f.varbit("iterations"), 9);
  assert.deepEqual(f.player.getAttribute("mycelium-pool:state").added, { small: 2, medium: 1, large: 0, rare: 0 });
});
