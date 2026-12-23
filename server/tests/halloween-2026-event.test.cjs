// 2026 Halloween event (All Trick, No Treats): the calendar, the scene's lifecycle and the whole event through real
// Players, real inventories and the native dialogue packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { setWindow } = require("./helpers/event-window.cjs");
const Progress = require("../plugins/world/seasonal/Progress.AllTrickNoTreats");
const Scene = require("../plugins/world/seasonal/Scene.AllTrickNoTreats");
const Actors = require("../plugins/world/seasonal/Actors.AllTrickNoTreats");
const Cutscene = require("../plugins/world/seasonal/Cutscene.AllTrickNoTreats");
const archive = require("../plugins/world/seasonal/data/halloween-2026-archive.json");
const data = require("../plugins/world/seasonal/data/halloween-2026-scene.json");

const SOURCE = require("../data/definitions/event-dialogues.json")["2026 Halloween event"].variants;

const { STAGE } = Progress;
const DAY = 86400;
const COSTUME = ["hw06_spooky_head", "hw06_spooky_body", "hw06_spooky_legs"];
let core, index = 7800, lifetime = DAY;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  // Play time is owned by PlayerOnlineTimer; answer it deterministically here.
  PM.createApi("HalloweenTest").onCustomEvent("player:lifetime-seconds", request => { request.seconds = lifetime; });
  setWindow(PM, "halloween-2026", true);
  // The townspeople are ordinary world spawns, which only server startup places.
  const world = PM.createApi("HalloweenTestTown");
  for (const [symbol, x, y] of [["hw18_girl", 2964, 3210], ["hw18_boy", 2963, 3211], ["chemist", 2933, 3210]]) {
    world.spawnNpc({ id: core.CacheDefinitions.getNpcId(symbol), x, y, z: 0, wanderRadius: 0 });
  }
});
after(() => PM.emitServerShutdown({}));

const id = symbol => core.CacheDefinitions.getObjId(symbol);
const state = f => Progress.read(f.player);
const holds = (f, symbol) => f.player.getInventory().getAmount(id(symbol));
const give = (f, symbol, amount = 1) => f.player.getInventory().addItem(new core.Item(id(symbol), amount));
const varbit = (f, symbol) => f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(symbol));
const tick = (count = 1) => { for (let n = 0; n < count; n++) core.TaskManager.process(); };
const lanternObject = row => core.MapObjects.get(core.CacheDefinitions.getLocId(row.symbol), new core.Location(row.x, row.y, row.z), null);

function fixture(t, progress = {}, at = new core.Location(2962, 3210, 0)) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername("hw26qa" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(at);
  player.needsPlacement = false;
  player.setAttribute(Progress.PROGRESS_ATTRIBUTE, { ...Progress.initial(), ...progress });
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [], sounds = [], sender = player.getPacketSender();
  t.mock.method(sender, "sendMessage", message => { messages.push(String(message)); return sender; });
  t.mock.method(sender, "sendSound", sound => { sounds.push(sound); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  PM.emitCustomEvent(Progress.CHANGED, { player });
  return { player, connection, messages, sounds };
}
/** Leaves `free` inventory slots. */
function fill(f, free) {
  while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().addItem(new core.Item(1511, 1));
}
function dress(f, pieces = COSTUME) {
  const slots = [core.Equipment.HEAD_SLOT, core.Equipment.BODY_SLOT, core.Equipment.LEG_SLOT];
  pieces.forEach((symbol, at) => f.player.getEquipment().setItem(slots[at], new core.Item(id(symbol), 1)));
}
/** The player-update tick is not run here: place a moved player and list the NPCs it would send. */
function seeNearbyNpcs(player) {
  player.needsPlacement = false;
  const local = player.getLocalNpcs(), at = player.getLocation();
  for (const npc of core.World.getNpcs()) {
    if (!npc?.isRegistered() || local.includes(npc) || npc.getLocation().getZ() !== at.getZ() || npc.getLocation().getDistance(at) > 15) continue;
    if (npc.getPrivateArea() === player.getPrivateArea()) local.push(npc);
  }
}
/** Continues the open conversation to its end or its menu, and returns the words of every box. */
async function converse(f) {
  const words = [];
  for (let step = 0; step < 80; step++) {
    tick(2);
    seeNearbyNpcs(f.player);
    const current = f.player.getDialogueManager().getCurrent();
    if (!current || MultiChatboxPrompt.getPending(f.player) || f.player.getEnteredAmountAction()) return words;
    const sender = f.player.getPacketSender();
    const group = [231, 217, 193, 229, 11].find(value => sender.isChatboxInterface(value));
    if (group === undefined) continue; // A step is running: nothing to continue yet.
    words.push(boxText(current));
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
  }
  assert.fail("the conversation did not finish: " + words.slice(-4).join(" / "));
}
function boxText(current) {
  const text = current.getText?.() ?? current.text ?? current.lines ?? "";
  return (Array.isArray(text) ? text.join(" ") : String(text)).replace(/<br>/g, " ").replace(/\s+/g, " ");
}
async function choose(f, option) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: option }]);
  f.connection.processTurnPackets();
  return converse(f);
}
async function answer(f, number) {
  const action = f.player.getEnteredAmountAction();
  assert.ok(action, "the Chemist waits for an answer");
  f.player.setEnteredAmountAction(null);
  action.execute(number);
  return converse(f);
}
function standBy(f, npc) {
  const at = npc.getLocation();
  f.player.setLocation(new core.Location(at.getX(), at.getY() - 1, 0));
}
function npcNamed(symbol) {
  return [...core.World.getNpcs()].find(npc => npc?.getId() === core.CacheDefinitions.getNpcId(symbol));
}
async function click(f, npc, clickType = 1) {
  standBy(f, npc);
  assert.ok(PM.emitNpcInteraction({ player: f.player, npc, clickType, option: clickType }), "the click was handled");
  return converse(f);
}
const talk = f => click(f, npcNamed("hw18_girl"));
function treater(role, at) {
  return [...core.World.getNpcs()].find(npc => npc && Actors.part(npc)?.role === role && (at === undefined || Actors.part(npc).index === at));
}
async function feed(f, npc, symbol = Progress.CANDY_ONION) {
  standBy(f, npc);
  const slot = f.player.getInventory().getSlotForItemId(id(symbol));
  const event = { player: f.player, target: npc, definition: npc.getCurrentDefinition(f.player), npcId: npc.getId(), targetIndex: npc.getIndex(),
    item: f.player.getInventory().get(slot), itemId: id(symbol), slot, interfaceId: 149, handled: false };
  PM.emitItemOnNpc(event);
  return converse(f);
}
async function clickObject(f, symbol) {
  const row = archive.objects.find(object => object.symbol === symbol), object = lanternObject(row);
  assert.ok(object, symbol + " is on the map");
  f.player.setLocation(new core.Location(row.x, row.y - 1, 0));
  assert.ok(PM.emitObjectInteraction({ player: f.player, object, objectId: object.getId(), clickType: 1, option: "Interact",
    location: { x: row.x, y: row.y, z: 0 }, handled: false }), symbol + " was handled");
  return converse(f);
}
function combine(f, from, to) {
  const inventory = f.player.getInventory(), a = inventory.getSlotForItemId(id(from)), b = inventory.getSlotForItemId(id(to));
  PM.emitItemOnItem({ player: f.player, usedItem: inventory.get(a), usedItemId: id(from), usedItemSlot: a,
    usedWithItem: inventory.get(b), usedWithItemId: id(to), usedWithItemSlot: b, handled: false });
}
function melt(f, symbol, x, y) {
  const objectId = core.CacheDefinitions.getLocId(symbol), object = core.MapObjects.get(objectId, new core.Location(x, y, 0), null), inventory = f.player.getInventory();
  assert.ok(object, "the cooker is there");
  const slot = inventory.getSlotForItemId(id(Progress.SUGAR));
  PM.emitItemOnObject({ player: f.player, object, definition: object.getDefinition(), objectId, item: inventory.get(slot),
    itemId: id(Progress.SUGAR), itemSlot: slot, interfaceType: 149, location: { x, y, z: 0 }, handled: false });
}

test("Halloween 2026 runs this event and no longer the 2025 one", () => {
  const events = require("../plugins/world/data/events.json");
  const running = time => events.filter(row => row.enabled && row.windows.some(window => Date.parse(window.start) <= time && time < Date.parse(window.end))).map(row => row.key);
  assert.deepEqual(running(Date.parse("2025-10-31T12:00:00Z")), ["halloween-2025"]);
  assert.deepEqual(running(Date.parse("2026-10-20T12:00:00Z")), []);
  assert.deepEqual(running(Date.parse("2026-10-31T12:00:00Z")), ["halloween-2026"]);
  assert.deepEqual(running(Date.parse("2027-10-31T12:00:00Z")), ["halloween-2026"]);
  assert.deepEqual(running(Date.parse("2027-11-19T12:00:00Z")), []);
});

test("closing the window takes the lanterns, trick-or-treaters and event foods away again", () => {
  const cache = core.CacheDefinitions, lantern = archive.objects[0];
  const npcs = () => [...core.World.getNpcs()].filter(npc => npc && Actors.part(npc)).length;
  assert.equal(Scene.active(), true);
  assert.equal(npcs(), data.actors.length + 1);
  assert.ok(lanternObject(lantern));
  assert.equal(cache.getItem(id(Progress.CANDY_ONION)).name, "Candy onion");
  setWindow(PM, "halloween-2026", false);
  try {
    assert.equal(Scene.active(), false);
    assert.equal(npcs(), 0);
    assert.ok(!lanternObject(lantern));
    assert.equal(cache.getArchivedId("halloween-2026", "npc", data.actors[0].symbol), null);
    // The rewards are ordinary items: they outlast the event.
    assert.equal(core.ItemDefinition.forId(id("hw26_reward_cape")).getName(), "Vampyre costume cape");
  } finally {
    setWindow(PM, "halloween-2026", true);
  }
  assert.ok(lanternObject(lantern));
  assert.equal(npcs(), data.actors.length + 1);
});

test("before Angel and Henja ask, nobody can be spooked and nothing smashed", async t => {
  const f = fixture(t);
  await clickObject(f, "hw26_jackolantern_1");
  await click(f, treater("adult"));
  await click(f, treater("child"));
  assert.deepEqual(f.messages, ["That wouldn't be very Halloween-y of me.", SOURCE["before-starting-the-event-attempting-to-spook-an-adult-trick-or-treater"][0].text,
    SOURCE["before-starting-the-event-attempting-to-spook-a-child-trick-or-treater"][0].text]);
  assert.equal(state(f).stage, STAGE.NEW);
  assert.equal(state(f).smashed, 0);
});

test("the whole event runs through its own dialogue, once per account", async t => {
  lifetime = DAY;
  const f = fixture(t);
  const opening = await talk(f);
  assert.ok(opening.length > 5);
  assert.equal(state(f).stage, STAGE.SMASHING);

  for (let n = 1; n <= Progress.LANTERNS; n++) {
    const words = await clickObject(f, "hw26_jackolantern_" + n);
    assert.equal(varbit(f, "hw26_jackolantern_smashed_" + n), 1);
    assert.equal(varbit(f, "hw26_pumpkins_smashed"), n);
    assert.equal(words.length > 0, n === Progress.LANTERNS, "only the last lantern is remarked on");
  }
  assert.deepEqual(f.sounds, Array(Progress.LANTERNS).fill(data.sounds.smash));
  assert.equal(state(f).stage, STAGE.SMASHED);

  await talk(f);
  assert.equal(state(f).stage, STAGE.SPOOKING);
  assert.ok(f.player.getAttribute("holiday-rewards:unlocked").length > 50, "earlier Halloween items open at Diango");

  // Without a costume the child is not frightened.
  assert.equal((await click(f, treater("child", 0))).length, 2);
  assert.equal(state(f).spooked, 0);
  dress(f);
  assert.match((await click(f, treater("adult", 0))).join(" "), /Grow up/);
  assert.equal(state(f).spooked, 0);
  for (let at = 0; at < Progress.TREATERS; at++) {
    const child = treater("child", at);
    await click(f, child);
    if (at === 0) {
      const runner = [...core.World.getNpcs()].find(npc => npc?.getOwner?.() === f.player);
      assert.equal(runner?.getId(), core.CacheDefinitions.getArchivedId("halloween-2026", "npc", "hw26_trickortreater_child_1_running"));
      tick(data.flee.ticks);
      assert.equal(runner.isRegistered(), false, "gone home");
    }
    assert.equal(varbit(f, "hw26_child_tricked_" + (at + 1)), 1);
    assert.equal(child.getCurrentDefinition(f.player).getId(), core.CacheDefinitions.getArchivedId("halloween-2026", "npc", "hw26_trickortreater_child_invisible"));
  }
  assert.equal(state(f).stage, STAGE.SPOOKED);

  await talk(f);
  assert.equal(state(f).stage, STAGE.ONIONS);

  // The Chemist's riddle.
  const chemist = npcNamed("chemist");
  assert.deepEqual(await click(f, chemist), []);
  await choose(f, 1);
  await answer(f, 13);
  assert.equal(state(f).sugared, false);
  await click(f, chemist);
  await choose(f, 1);
  await answer(f, data.riddleAnswer);
  assert.equal(holds(f, Progress.SUGAR), 1);
  assert.equal(state(f).sugared, true);

  await clickObject(f, "hw26_onion_crate");
  combine(f, Progress.SUGAR, Progress.OLD_ONION);
  assert.equal(holds(f, Progress.OLD_ONION), 1, "unmelted sugar does not stick");
  melt(f, "rimmington_poor_range", 2970, 3209);
  assert.equal(holds(f, Progress.SUGAR), 0);
  assert.equal(holds(f, Progress.MOLTEN_SUGAR), 1);

  for (let at = 0; at < Progress.TREATERS; at++) {
    if (at > 0) await clickObject(f, "hw26_onion_crate");
    combine(f, Progress.MOLTEN_SUGAR, Progress.OLD_ONION);
    assert.equal(holds(f, Progress.CANDY_ONION), 1);
    const words = await feed(f, treater("adult", at));
    assert.equal(holds(f, Progress.CANDY_ONION), 0);
    assert.equal(varbit(f, "hw26_adult_tricked_" + (at + 1)), 1);
    assert.ok(words.length > 0);
  }
  assert.equal(holds(f, Progress.MOLTEN_SUGAR), 1, "molten sugar is not used up");
  assert.equal(state(f).stage, STAGE.SICKENED);

  const from = new core.Location(2964, 3209, 0);
  await talk(f);
  assert.equal(Cutscene.active(f.player), false);
  assert.equal(state(f).stage, STAGE.SAVED);
  assert.ok(f.player.getLocation().getDistance(from) < 5, "back where the scene began");

  await talk(f);
  assert.equal(state(f).stage, STAGE.COMPLETE);
  for (const symbol of data.rewards.items) assert.equal(holds(f, symbol), 1, symbol);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 2, symbol);
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("eventscroll"));

  const total = f.player.getInventory().getValidItems().length;
  f.player.getPacketSender().sendInterfaceRemoval();
  await talk(f);
  assert.equal(f.player.getInventory().getValidItems().length, total, "nothing is given twice");
});

test("a costume is any three Halloween items worn", async t => {
  const f = fixture(t, { stage: STAGE.SPOOKING, smashed: Progress.all(Progress.LANTERNS) });
  dress(f, COSTUME.slice(0, 2));
  assert.match((await click(f, treater("child", 2))).join(" "), /not even wearing a full costume/);
  assert.equal(state(f).spooked, 0);
  dress(f);
  await click(f, treater("child", 2));
  assert.equal(state(f).spooked, 1 << 2);
  assert.equal(varbit(f, "hw26_kids_tricked"), 1);
});

test("the Chemist keeps his own conversation, and gives more sugar only to a player without any", async t => {
  const progress = { stage: STAGE.ONIONS, smashed: 255, spooked: 31 };
  const f = fixture(t, progress), chemist = npcNamed("chemist");
  await click(f, chemist);
  assert.ok((await choose(f, 2)).length > 0 || MultiChatboxPrompt.getPending(f.player), "his ordinary words follow 'Something else.'");
  assert.equal(state(f).sugared, false);

  const g = fixture(t, { ...progress, sugared: true });
  fill(g, 0);
  await click(g, chemist);
  await choose(g, 1);
  assert.equal(holds(g, Progress.SUGAR), 0, "no room for it");
  g.player.getInventory().deleteAtSlot(0, 1);
  await click(g, chemist);
  await choose(g, 1);
  assert.equal(holds(g, Progress.SUGAR), 1);
  g.player.getInventory().deleteAtSlot(g.player.getInventory().getSlotForItemId(id(Progress.SUGAR)), 1);
  g.player.getBank(1).setItem(0, new core.Item(id(Progress.MOLTEN_SUGAR), 1));
  await click(g, chemist);
  assert.match((await choose(g, 1)).join(" "), /Don't be so greedy/, "melted and banked still counts");
  assert.equal(holds(g, Progress.SUGAR), 0);
});

test("a chat with Angel changes nothing in the Chemist's own conversation, nor does he hand out the rewards", async t => {
  const f = fixture(t, { stage: STAGE.SMASHING }), inventory = f.player.getInventory();
  for (const item of ["IMP_REPELLENT", "BUTTERFLY_JAR"]) inventory.addItem(new core.Item(core.ItemIdentifiers[item], 1));
  await talk(f);
  await click(f, npcNamed("chemist"));
  assert.match((await choose(f, 3)).join(" "), /As it happens, I do/, "he sees the repellent and the jar");
  f.player.closeInterruptibleInterfaces();

  const g = fixture(t, { stage: STAGE.SAVED, smashed: 255, spooked: 31, sickened: 31, sugared: true });
  fill(g, 0);
  await talk(g);
  g.player.getInventory().resetItems();
  for (const option of [1, 2, 3, 4]) {
    await click(g, npcNamed("chemist"));
    if ((MultiChatboxPrompt.getPending(g.player)?.options.length ?? 0) >= option) await choose(g, option);
    g.player.closeInterruptibleInterfaces();
  }
  tick(5);
  assert.equal(state(g).stage, STAGE.SAVED);
  assert.equal(holds(g, data.rewards.items[0]), 0);
});

test("a restyled Halloween item is still part of a costume", async t => {
  const f = fixture(t, { stage: STAGE.SPOOKING, smashed: 255 });
  dress(f, ["hw23_reward_spiderhat02", ...COSTUME.slice(1)]);
  await click(f, treater("child", 1));
  assert.equal(state(f).spooked, 1 << 1);
});

const LAST_LINE = /can't see any more candy-hungry adults/;
/** The fifth adult takes an onion; stops while they are being sick, before the line that follows. */
async function feedLastAdult(t) {
  const f = fixture(t, { stage: STAGE.ONIONS, smashed: 255, spooked: 31, sickened: 0b01111, sugared: true });
  give(f, Progress.CANDY_ONION);
  const npc = treater("adult", 4), slot = f.player.getInventory().getSlotForItemId(id(Progress.CANDY_ONION));
  standBy(f, npc);
  seeNearbyNpcs(f.player);
  PM.emitItemOnNpc({ player: f.player, target: npc, definition: npc.getCurrentDefinition(f.player), npcId: npc.getId(), targetIndex: npc.getIndex(),
    item: f.player.getInventory().get(slot), itemId: id(Progress.CANDY_ONION), slot, interfaceId: 149, handled: false });
  const sender = f.player.getPacketSender(), box = () => [231, 217, 193, 229, 11].find(value => sender.isChatboxInterface(value));
  for (let step = 0; step < 20 && state(f).stage === STAGE.ONIONS; step++) {
    if (box() !== undefined) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (box() << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
    tick(1);
  }
  assert.equal(state(f).stage, STAGE.SICKENED);
  return { f, box };
}

test("the last adult's line waits for a bank opened meanwhile, and is dropped if it stays open", async t => {
  for (const closes of [true, false]) {
    const { f, box } = await feedLastAdult(t);
    f.player.getBank(0).open();
    const bank = f.player.getInterfaceId();
    tick(closes ? 14 : 40);
    assert.equal(f.player.getInterfaceId(), bank, "the bank stays open");
    assert.equal(box(), undefined, "nothing is said over it");
    f.player.getPacketSender().sendInterfaceRemoval();
    tick(2);
    if (closes) assert.match(boxText(f.player.getDialogueManager().getCurrent()), LAST_LINE);
    else assert.equal(box(), undefined);
  }
});

test("the last adult's line does not take over a menu or a number box", async t => {
  const menu = (await feedLastAdult(t)).f;
  await click(menu, npcNamed("chemist"));
  const options = MultiChatboxPrompt.getPending(menu.player)?.options;
  assert.ok(options?.length, "the Chemist asks what they want");
  tick(14);
  assert.deepEqual(MultiChatboxPrompt.getPending(menu.player)?.options, options);
  assert.ok(menu.player.getPacketSender().getChatboxGroupId() >= 0, "still on screen");

  const { f, box } = await feedLastAdult(t), sender = f.player.getPacketSender();
  f.player.setEnteredAmountAction({ execute() {} });
  sender.sendEnterAmountPrompt("Enter amount:");
  tick(14);
  assert.ok(f.player.getEnteredAmountAction(), "the number box stays");
  assert.equal(box(), undefined);
  f.player.setEnteredAmountAction(null);
  tick(2);
  assert.match(boxText(f.player.getDialogueManager().getCurrent()), LAST_LINE);
});

test("sugar also melts on a fire and on the Chemist's fireplace", t => {
  for (const [symbol, x, y] of [["favour_campfire", 2929, 3220], ["farm_fireplace", 2931, 3207]]) {
    const f = fixture(t, { stage: STAGE.ONIONS, smashed: 255, spooked: 31, sugared: true });
    give(f, Progress.SUGAR);
    melt(f, symbol, x, y);
    assert.equal(holds(f, Progress.MOLTEN_SUGAR), 1, symbol);
    assert.equal(holds(f, Progress.SUGAR), 0, symbol);
  }
});

test("the event's trick-or-treaters have the Wiki's examine texts", t => {
  const f = fixture(t, { stage: STAGE.SPOOKING });
  const read = [];
  t.mock.method(f.player.getPacketSender(), "sendTypedMessage", (type, text) => { read.push(text); return f.player.getPacketSender(); });
  for (const role of ["child", "adult"]) {
    const npc = treater(role, 0), event = { player: f.player, npc, npcId: npc.getCurrentDefinition(f.player).getId(), handled: false };
    PM.emitCustomEvent("world:npc-examine", event);
    assert.equal(event.handled, true, role);
  }
  assert.deepEqual(read, ["They're on the hunt for candy.", "They're a bit old for all this, really."]);
});

test("the crate refuses a full inventory and the dog refuses an onion", async t => {
  const f = fixture(t, { stage: STAGE.ONIONS, smashed: 255, spooked: 31, sugared: true });
  give(f, Progress.CANDY_ONION);
  fill(f, 0);
  assert.deepEqual(await clickObject(f, "hw26_onion_crate"), ["Your inventory is too full to hold any more onions."], "in a text box");
  assert.equal(holds(f, Progress.OLD_ONION), 0);
  assert.deepEqual(f.messages, []);
  await feed(f, treater("dog"));
  assert.equal(holds(f, Progress.CANDY_ONION), 1);
});

test("a full inventory keeps the rewards back, and an account under a day old gets the tradeables later", async t => {
  lifetime = DAY - 1;
  t.after(() => { lifetime = DAY; });
  const f = fixture(t, { stage: STAGE.SAVED, smashed: 255, spooked: 31, sickened: 31, sugared: true });
  fill(f, 1);
  const NO_ROOM = count => `You need <col=ff0000>${count}</col> more free inventory slots to receive your Halloween event rewards.`;
  assert.equal((await talk(f)).at(-1), NO_ROOM(3), "in a text box");
  assert.deepEqual(f.messages, []);
  assert.equal(state(f).stage, STAGE.SAVED);
  assert.equal(holds(f, data.rewards.items[0]), 0);

  f.player.getInventory().resetItems();
  await talk(f);
  assert.equal(state(f).stage, STAGE.COMPLETE);
  assert.equal(state(f).tradeableClaimed, false);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 0, symbol);
  f.player.getPacketSender().sendInterfaceRemoval();
  await talk(f);
  assert.equal(holds(f, data.rewards.tradeables[0]), 0, "still too new");

  lifetime = DAY;
  fill(f, 2);
  assert.deepEqual(await talk(f), ["Thanks again for your help! You're such a nice stranger.", NO_ROOM(2)]);
  assert.equal(holds(f, data.rewards.tradeables[0]), 0, "all of them or none");
  f.player.getInventory().resetItems();
  await talk(f);
  await talk(f);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 2, symbol);
  assert.deepEqual(f.player.getAttribute("events:completions"), ["halloween-2026", "halloween-2026-tradeables"]);
});

test("logging out of or dying in the window scene leaves the player where they should be", async t => {
  const home = new core.Location(2964, 3209, 0), progress = { stage: STAGE.SICKENED, smashed: 255, spooked: 31, sickened: 31 };
  for (const ticks of [1, 6]) {
    const f = fixture(t, progress, home);
    let resumed = false;
    assert.equal(Cutscene.start(f.player, () => { resumed = true; }), true);
    tick(ticks);
    PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.equal(Cutscene.active(f.player), false);
    assert.ok(f.player.getLocation().equals(home), "saved outside the scene");

    const g = fixture(t, progress, home), respawn = new core.Location(3221, 3219, 0);
    Cutscene.start(g.player, () => { resumed = true; });
    tick(ticks);
    g.player.needsPlacement = false;
    g.player.moveTo(respawn);
    core.AreaManager.process(g.player);
    tick(30);
    assert.equal(Cutscene.active(g.player), false);
    assert.ok(g.player.getLocation().equals(respawn), "still at the respawn");
    assert.equal(resumed, false);
    assert.equal(state(g).stage, STAGE.SICKENED);
  }
});

test("the event foods go from a grave and Death's Office too", t => {
  const Storage = require("../plugins/world/gravestones/Storage.Gravestones");
  const f = fixture(t, { stage: STAGE.ONIONS, sugared: true }, new core.Location(3222, 3218, 0));
  const onion = id(Progress.CANDY_ONION), logs = 1511;
  t.mock.method(core.World, "getPlayers", () => [f.player]);
  PM.emitPlayerDeathDrops({ player: f.player, killer: null, location: f.player.getLocation().clone(), items: [],
    untradeables: [new core.Item(onion, 1), new core.Item(logs, 1)] });
  Storage.setOffice(f.player, [{ id: onion, amount: 1 }, { id: logs, amount: 2 }]);
  const held = records => records.filter(Boolean).map(entry => entry.id);
  assert.deepEqual(held(Storage.grave(f.player).items).sort(), [onion, logs].sort());
  setWindow(PM, "halloween-2026", false);
  try {
    assert.deepEqual(held(Storage.grave(f.player).items), [logs]);
    assert.deepEqual(held(Storage.office(f.player)), [logs]);
  } finally {
    setWindow(PM, "halloween-2026", true);
  }
});

test("the event foods go with the event, from the inventory and the bank, but not in a restart", t => {
  const f = fixture(t, { stage: STAGE.ONIONS, sugared: true }), bank = f.player.getBank(0), logs = new core.Item(1511, 5);
  const stock = () => {
    give(f, Progress.MOLTEN_SUGAR);
    give(f, Progress.CANDY_ONION);
    bank.setItem(0, new core.Item(id(Progress.OLD_ONION), 3)).setItem(1, logs.clone()).setItem(2, new core.Item(id(Progress.SUGAR), 0));
  };
  t.mock.method(core.World, "getPlayers", () => [f.player]);
  const foods = [Progress.SUGAR, Progress.MOLTEN_SUGAR, Progress.OLD_ONION, Progress.CANDY_ONION].map(id);
  const left = () => [...f.player.getInventory().getItems(), ...bank.getItems()].filter(item => item && foods.includes(item.getId())).length;
  stock();
  try {
    PM.emitCustomEvent("events:active", { key: "halloween-2026", active: false, shutdown: true });
    assert.equal(left(), 4, "a restart keeps them");
    PM.emitCustomEvent("events:active", { key: "halloween-2026", active: true });
    setWindow(PM, "halloween-2026", false);
    assert.equal(left(), 0);
    assert.equal(bank.getItems()[0].getId(), 1511, "the bank closes up");
    assert.equal(bank.getAmount(1511), 5);
    stock();
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(left(), 0, "a save from the event loses them at login");
  } finally {
    setWindow(PM, "halloween-2026", true);
  }
});

test("Destroy takes an onion at once and asks about the sugar and the costume", t => {
  const f = fixture(t, { stage: STAGE.ONIONS, sugared: true });
  const destroy = symbol => {
    const slot = f.player.getInventory().getSlotForItemId(id(symbol)), item = f.player.getInventory().getItems()[slot];
    PM.emitItemDropPolicy({ player: f.player, interfaceId: 149, item, itemId: id(symbol), slot, dropToGround: false, handled: false });
    return f.player.getPacketSender().isChatboxInterface(584);
  };
  for (const symbol of [Progress.OLD_ONION, Progress.CANDY_ONION]) {
    give(f, symbol);
    assert.equal(destroy(symbol), false);
    assert.equal(holds(f, symbol), 0);
  }
  for (const symbol of [Progress.SUGAR, "hw26_reward_cape"]) {
    give(f, symbol);
    assert.equal(destroy(symbol), true);
    assert.equal(holds(f, symbol), 1);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
});

test("a frightened child gets away even from a corner", async t => {
  const f = fixture(t, { stage: STAGE.SPOOKING, smashed: 255 }), corner = new core.Location(2962, 3208, 0), child = treater("child", 3);
  dress(f);
  child.moveTo(corner);
  // Walls stand north and west of the corner; the player comes from the south-east.
  f.player.setLocation(new core.Location(2963, 3207, 0));
  PM.emitNpcInteraction({ player: f.player, npc: child, clickType: 1, option: 1 });
  await converse(f);
  const runner = [...core.World.getNpcs()].find(npc => npc?.getOwner?.() === f.player);
  assert.ok(runner, "the player sees the child run");
  assert.ok(runner.getMovementQueue().getDestination().getDistance(f.player.getLocation()) >= data.flee.tiles, "there is a way out");
});

test("the lanterns and the crate are placed objects, which a client without the event's map also gets", () => {
  for (const row of archive.objects) {
    const object = lanternObject(row);
    assert.ok(core.World.getObjects().includes(object), row.symbol);
    assert.equal(object.getType(), row.shape);
    assert.equal(Scene.symbolOf(object), row.symbol);
  }
});

test("the window scene shows every lantern, and a puddle for each adult", t => {
  const f = fixture(t, { stage: STAGE.SICKENED, smashed: 255, spooked: 31, sickened: 31 }, new core.Location(2964, 3209, 0));
  const inScene = () => core.World.getObjects().filter(object => object.getPrivateArea()?.getPlayers?.().includes(f.player)).map(object => object.getId()).sort();
  assert.equal(Cutscene.start(f.player, () => {}), true);
  tick(4);
  const locs = [...archive.objects.map(row => row.symbol), ...data.cutscene.puddles.map(() => "hw26_vomit_puddle")];
  assert.deepEqual(inScene(), locs.map(symbol => core.CacheDefinitions.getLocId(symbol)).sort());
  tick(30);
  assert.equal(Cutscene.active(f.player), false);
  assert.deepEqual(inScene(), []);
});
