// Run after `yarn build`: node --test tests/forgettable-tale-box-room.test.cjs
// Forgettable Tale...: the tunnel box gives square stones (2 green and 2 yellow in the last chasm) with no room
// check, then counts as searched (each colour stacks, so it needs two free slots); on a full inventory the stones were lost and the box only said "searching again",
// so the puzzle could not be finished. Real engine: every plugin loaded, a real Player at the quest's own stage and
// puzzle step, the quest's own object handler.
// The Kelda hops' saved planting time and the Kelda stout's brew time are read whole (a 32-bit cut made them
// finish at once).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
let I;
let QuestRuntime;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  QuestRuntime = require("../plugins/quests/QuestRuntime");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const PUZZLE = "quest.forgettable_tale.puzzle"; // a save from before the junction puzzle
const BOXES = "quest.forgettable_tale.tunnel-boxes";
const FINAL_SEARCH = 4; // in the last chasm, its box not searched

test("a full inventory leaves the final stones in the box, to be searched for again with room", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9050); p.setUsername("tale9050"); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  QuestRuntime.questNamed("Forgettable Tale...").setStage(p, 13);
  p.setAttribute(PUZZLE, FINAL_SEARCH);
  const inv = p.getInventory();
  for (let slot = 0; slot < 27; slot++) inv.setItem(slot, new core.Item(I.LOGS, 1));
  const box = { getId: () => core.ObjectIdentifiers.BOX, getLocation: () => p.getLocation() };
  const search = () => PM.emitObjectInteraction({ player: p, object: box, objectId: core.ObjectIdentifiers.BOX,
    definition: { getActions: () => ["Search"], getName: () => "Box" }, clickType: 1, location: p.getLocation(), handled: false });
  search();
  assert.deepEqual([inv.getAmount(I.SQUARE_STONE_2), inv.getAmount(I.SQUARE_STONE)], [0, 0], "one free slot cannot take both stacks, so neither is given");
  assert.equal(p.getAttribute(BOXES), 0, "the box is not searched yet");
  inv.setItem(26, new core.Item(-1, 0)); // a second free slot: one for each stack
  search();
  assert.deepEqual([inv.getAmount(I.SQUARE_STONE_2), inv.getAmount(I.SQUARE_STONE)], [2, 2]);
  assert.equal(p.getAttribute(BOXES), 1, "and now it is");
});

function talePlayer(t, index) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index); p.setUsername(`tale${index}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  return p;
}

function fillInventory(p, free = 0) {
  const inv = p.getInventory();
  for (let slot = 0; slot < 28 - free; slot++) inv.setItem(slot, new core.Item(I.LOGS, 1));
  return inv;
}

test("harvesting the kelda hops with a full inventory leaves them on the patch", (t) => {
  const p = talePlayer(t, 9051);
  const quest = QuestRuntime.questNamed("Forgettable Tale...");
  quest.setStage(p, 6);
  p.setAttribute("quest.forgettable_tale.farming", 8);
  const inv = fillInventory(p);
  const patchId = core.ObjectIdentifiers.KELDA_HOPS_5; // the grown hops, the only ones with Harvest
  const harvest = () => PM.emitObjectInteraction({ player: p, object: { getId: () => patchId, getLocation: () => p.getLocation() },
    objectId: patchId, definition: { getActions: () => ["Harvest"], getName: () => "Kelda hops" }, clickType: 1,
    location: p.getLocation(), handled: false });
  harvest();
  assert.equal(inv.getAmount(I.KELDA_HOPS), 0);
  assert.equal(p.getAttribute("quest.forgettable_tale.farming"), 8, "the hops stay grown");
  assert.equal(quest.getStage(p), 6, "the quest does not move on");
  inv.setItem(27, new core.Item(-1, 0));
  harvest();
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process(); // the picking
  assert.equal(inv.getAmount(I.KELDA_HOPS), 1);
  assert.equal(quest.getStage(p), 7);
});

test("dialogue hand-outs with a full inventory go to the floor, not nowhere", (t) => {
  const p = talePlayer(t, 9052);
  QuestRuntime.questNamed("Forgettable Tale...").setStage(p, 8);
  p.setAttribute("quest.forgettable_tale.letter", 1); // delivered
  p.setAttribute("quest.forgettable_tale.seeds", 1); // and lost
  const inv = fillInventory(p);
  const registered = [];
  const ground = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager").ItemOnGroundManager;
  const original = ground.registers;
  ground.registers = (player, item) => { registered.push([item.getId(), item.getAmount()]); };
  t.after(() => { ground.registers = original; });
  for (const stepId of ["Z9bb9f", "oKT26B", "QDUHsY", "5-Cvcz"]) {
    PM.emitCustomEvent("npc-dialogue:action", { player: p, npcId: -1, stepId, handled: false });
  }
  assert.deepEqual(registered, [[I.KELDA_STOUT, 1], [I.KELDA_HOPS, 1], [I.MARRENTILL_SEED, 2], [I.KELDA_SEED, 1]]);
  assert.equal(inv.getFreeSlots(), 0);
});

test("the Kelda hops keep their 15 to 20 minutes: the saved planting time is read whole, not cut to 32 bits", (t) => {
  const p = talePlayer(t, 9053);
  QuestRuntime.questNamed("Forgettable Tale...").setStage(p, 6);
  p.setAttribute("quest.forgettable_tale.farming", 4);
  p.setAttribute("quest.forgettable_tale.plant-time", Date.now() - 5 * 60_000);
  const advance = (minutes) => PM.emitCustomEvent("agent:advance-time", { player: p, ms: minutes * 60_000, handledBy: [] });
  advance(1);
  assert.ok(p.getAttribute("quest.forgettable_tale.farming") < 7, "six minutes in, still growing");
  advance(14);
  assert.equal(p.getAttribute("quest.forgettable_tale.farming"), 8, "grown by 20 minutes");
});

test("the Kelda stout is done on the player's third growth tick: the saved brew time is read whole, not cut to 32 bits", (t) => {
  const p = talePlayer(t, 9054);
  QuestRuntime.questNamed("Forgettable Tale...").setStage(p, 7);
  const sender = p.getPacketSender();
  const said = [];
  t.mock.method(sender, "sendMessage", (text) => { said.push(text); return sender; });
  core.ObjectDefinition.init(); // the vat's definitions, as the server's startup loads them
  const clock = { player: p, at: Date.now(), weeds: false };
  PM.emitCustomEvent("farming:growth-clock", clock);
  // Start one minute into a cycle so the old flat 15 minutes can never pass by coincidence.
  const at = clock.nextAt + 60_000;
  t.mock.method(Date, "now", () => at);
  const left = 14 * 60_000;
  // Water, malt and the Kelda hops (Cooking 22) into Brewing's Keldagrim vat (vat value 68).
  p.getSkillManager().setCurrentLevel(core.Skill.COOKING, 22, false);
  for (const [itemId, amount] of [[I.BUCKET_OF_WATER, 2], [I.BARLEY_MALT, 2], [I.KELDA_HOPS, 1]]) {
    for (let slot = 0; slot < amount; slot++) p.getInventory().setItem(slot, new core.Item(itemId, 1));
    useOnVat(p, itemId, 0);
  }
  assert.equal(sender.getVarbit(736), 68, "the Kelda hops are in");
  p.getInventory().setItem(0, new core.Item(I.ALE_YEAST, 1));
  useOnVat(p, I.ALE_YEAST, 0);
  assert.equal(sender.getVarbit(736), 69, "the yeast is in and the stout ferments");
  const advance = (ms) => PM.emitCustomEvent("agent:advance-time", { player: p, ms, handledBy: [] });
  said.length = 0;
  advance(left - 1000);
  assert.notEqual(sender.getVarbit(736), 71, "a second before, still fermenting");
  assert.deepEqual(said, []);
  advance(1000);
  assert.equal(sender.getVarbit(736), 71, "and brewed with it");
  assert.deepEqual(said, ["Perhaps I should have a look and see if my Kelda Stout has brewed..."]);
});

/**
 * `p` uses the item in `slot` on the Keldagrim brewery's vat (loc 11670 at 2917,10194,1), as the client sends it, and
 * waits the tick the use takes.
 */
function useOnVat(p, itemId, slot) {
  const location = new core.Location(2917, 10194, 1);
  const object = { getId: () => 11670, getLocation: () => location, getDefinition: () => core.ObjectDefinition.forId(11670) };
  PM.emitItemOnObject({ player: p, object, definition: core.ObjectDefinition.forPlayer(11670, p) ?? undefined, objectId: 11670,
    item: p.getInventory().getItems()[slot], itemId, itemSlot: slot, interfaceType: 0, location: { x: 2917, y: 10194, z: 1 }, handled: false });
  core.TaskManager.process();
}
