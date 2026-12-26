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
const { unlockLine, unlockSaid } = require("./helpers/holiday-unlock-lines.cjs");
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
const seq = symbol => core.CacheDefinitions.getSeqId(symbol);
/** What the player or an NPC was last made to play. */
const playedSeq = mobile => mobile.getAnimation()?.getId() ?? null;
const runners = f => [...core.World.getNpcs()].filter(npc => npc?.isRegistered() && npc.getOwner?.() === f.player);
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
  const messages = [], sounds = [], delays = [], sender = player.getPacketSender();
  t.mock.method(sender, "sendMessage", message => { messages.push(String(message)); return sender; });
  t.mock.method(sender, "sendSound", (sound, _volume, delay) => { sounds.push(sound); delays.push(delay); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  PM.emitCustomEvent(Progress.CHANGED, { player });
  return { player, connection, messages, sounds, delays };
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
    if (!npc?.isRegistered() || local.includes(npc) || npc.getLocation().getZ() !== at.getZ() || !at.isWithinDistance(npc.getLocation(), player.getNpcViewDistance())) continue;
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
  f.fed = PM.emitItemOnNpc(event);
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

// rsprox 241/900136 t219: the items Angel and Henja's request unlocks at Diango, in live's order.
const UNLOCKED_ITEMS = [
  "Grim reaper gloves", "Grim reaper bottoms", "Grim reaper top", "Spooky chair", "Spooky pumpkin lantern",
  "Halloween scarecrow", "Scarecrow shirt", "Beige pumpkin (disgusted)", "Spider hat", "Cobweb cape", "Halloween wig",
  "Witch cape", "Witch boots", "Witch robes", "Witch top", "Witch hat", "Treat cauldron", "Haunted wine bottle",
  "Ugly halloween jumper (orange)", "Saucepan", "Magical pumpkin", "Headless head", "Spookier boots",
  "Spookier gloves", "Spookier skirt", "Spookier robe", "Spookier hood", "Skeleton lantern", "Pumpkin lantern",
  "Spooky boots", "Spooky gloves", "Spooky skirt", "Spooky robe", "Spooky hood", "Eek", "Clown shoes",
  "Clown trousers", "Clown bow tie", "Clown gown", "Clown mask", "Jonas mask", "Hunting knife", "Banshee robe",
  "Banshee top", "Banshee mask", "Gravedigger gloves", "Gravedigger boots", "Gravedigger leggings", "Gravedigger top",
  "Gravedigger mask", "Anti-panties", "Grim reaper hood", "Black h'ween mask", "Skeleton mask", "Skeleton shirt",
  "Skeleton leggings", "Skeleton gloves", "Skeleton boots", "Jack lantern mask", "Zombie head", "Scythe",
];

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

  const before = f.messages.length;
  await talk(f);
  assert.equal(state(f).stage, STAGE.SPOOKING);
  assert.deepEqual(f.messages.slice(before, before + UNLOCKED_ITEMS.length), UNLOCKED_ITEMS.map(unlockLine));
  assert.equal(f.messages[before + UNLOCKED_ITEMS.length], "You've unlocked an emote: <col=ef1020>Scared</col>", "the emotes follow the items");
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
  assert.equal(state(f).stage, STAGE.RIDDLE);

  // The Chemist's riddle.
  const chemist = npcNamed("chemist");
  assert.deepEqual(await click(f, chemist), []);
  await choose(f, 1);
  await answer(f, 13);
  assert.equal(state(f).stage, STAGE.RIDDLE);
  await click(f, chemist);
  await choose(f, 1);
  await answer(f, data.riddle.answer);
  assert.equal(holds(f, Progress.SUGAR), 1);
  assert.equal(state(f).stage, STAGE.ONIONS);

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
  tick(data.cutscene.ticks.end);
  seeNearbyNpcs(f.player);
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
  assert.equal(unlockSaid(f.messages).length, UNLOCKED_ITEMS.length, "the event's own four are received, not unlocked");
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
  const progress = { stage: STAGE.RIDDLE, smashed: 255, spooked: 31 };
  const f = fixture(t, progress), chemist = npcNamed("chemist");
  await click(f, chemist);
  assert.ok((await choose(f, 2)).length > 0 || MultiChatboxPrompt.getPending(f.player), "his ordinary words follow 'Something else.'");
  assert.equal(state(f).stage, STAGE.RIDDLE);

  const g = fixture(t, { ...progress, stage: STAGE.ONIONS });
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

  const g = fixture(t, { stage: STAGE.SAVED, smashed: 255, spooked: 31, sickened: 31 });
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
  const f = fixture(t, { stage: STAGE.ONIONS, smashed: 255, spooked: 31, sickened: 0b01111 });
  give(f, Progress.CANDY_ONION);
  const npc = treater("adult", 4), slot = f.player.getInventory().getSlotForItemId(id(Progress.CANDY_ONION));
  standBy(f, npc);
  seeNearbyNpcs(f.player);
  PM.emitItemOnNpc({ player: f.player, target: npc, definition: npc.getCurrentDefinition(f.player), npcId: npc.getId(), targetIndex: npc.getIndex(),
    item: f.player.getInventory().get(slot), itemId: id(Progress.CANDY_ONION), slot, interfaceId: 149, handled: false });
  const sender = f.player.getPacketSender(), box = () => [231, 217, 193, 229, 11].find(value => sender.isChatboxInterface(value));
  for (let step = 0; step < 20 && state(f).stage === STAGE.ONIONS; step++) {
    if (step > 0) tick(1);
    if (box() !== undefined) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (box() << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
  }
  assert.equal(state(f).stage, STAGE.SICKENED);
  return { f, box };
}

test("the last adult's line follows a tick after the onion", async t => {
  const { f, box } = await feedLastAdult(t);
  assert.equal(box(), undefined);
  tick(1);
  assert.match(boxText(f.player.getDialogueManager().getCurrent()), LAST_LINE);
  assert.equal(runners(f).length, 1, "the adult is still being sick");
});

test("the last adult's line gives way to whatever the player opened in that tick", async t => {
  const openings = {
    bank: f => { f.player.getBank(0).open(); return () => f.player.getInterfaceId(); },
    trade: f => { f.player.getPacketSender().sendInterface(335); return () => f.player.getInterfaceId(); },
    "number box": f => {
      f.player.setEnteredAmountAction({ execute() {} });
      f.player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
      return () => f.player.getEnteredAmountAction();
    },
    menu: f => {
      core.PluginManager.emitNpcInteraction({ player: f.player, npc: npcNamed("chemist"), clickType: 1, option: 1 });
      return () => MultiChatboxPrompt.getPending(f.player)?.options.join();
    },
  };
  for (const [name, open] of Object.entries(openings)) {
    const { f, box } = await feedLastAdult(t), seen = open(f);
    seeNearbyNpcs(f.player);
    // The Chemist's menu follows a line of his own.
    const before = seen(), chat = box(), saying = boxText(f.player.getDialogueManager().getCurrent() ?? {});
    tick(14);
    assert.equal(seen(), before, name + " stays");
    assert.equal(box(), chat, name);
    assert.equal(boxText(f.player.getDialogueManager().getCurrent() ?? {}), saying, name);
    assert.doesNotMatch(saying, LAST_LINE);
    assert.equal(state(f).stage, STAGE.SICKENED, name + ": the step is done all the same");
    f.player.closeInterruptibleInterfaces();
    tick(5);
    assert.equal(box(), undefined, name + ": it does not come later");
  }
});

test("sugar also melts on a fire and on the Chemist's fireplace", t => {
  for (const [symbol, x, y] of [["favour_campfire", 2929, 3220], ["farm_fireplace", 2931, 3207]]) {
    const f = fixture(t, { stage: STAGE.ONIONS, smashed: 255, spooked: 31 });
    give(f, Progress.SUGAR);
    melt(f, symbol, x, y);
    assert.equal(holds(f, Progress.MOLTEN_SUGAR), 1, symbol);
    assert.equal(holds(f, Progress.SUGAR), 0, symbol);
    assert.equal(playedSeq(f.player), 897, symbol);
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
  const f = fixture(t, { stage: STAGE.ONIONS, smashed: 255, spooked: 31 });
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
  const f = fixture(t, { stage: STAGE.SAVED, smashed: 255, spooked: 31, sickened: 31 });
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

test("the event foods go from a grave and Death's Office too", t => {
  const Storage = require("../plugins/world/gravestones/Storage.Gravestones");
  const f = fixture(t, { stage: STAGE.ONIONS }, new core.Location(3222, 3218, 0));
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
  const f = fixture(t, { stage: STAGE.ONIONS }), bank = f.player.getBank(0), logs = new core.Item(1511, 5);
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
  const f = fixture(t, { stage: STAGE.ONIONS });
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

test("the lanterns and the crate are placed objects, which a client without the event's map also gets", () => {
  for (const row of archive.objects) {
    const object = lanternObject(row);
    assert.ok(core.World.getObjects().includes(object), row.symbol);
    assert.equal(object.getType(), row.shape);
    assert.equal(Scene.symbolOf(object), row.symbol);
  }
});

/* The recording the source document names: its stages, ticks, animations, sounds and views. */

test("the stages are live's", async t => {
  assert.deepEqual(STAGE, { NEW: 0, SMASHING: 5, SMASHED: 10, SPOOKING: 15, SPOOKED: 20, RIDDLE: 25, ONIONS: 30, SICKENED: 35, SAVED: 40, COMPLETE: 45 });
  // The right answer is the step, whether or not there is room for the sugar.
  const f = fixture(t, { stage: STAGE.RIDDLE, smashed: 255, spooked: 31 }), chemist = npcNamed("chemist"), prompts = [];
  const sender = f.player.getPacketSender(), ask = sender.sendEnterAmountPrompt.bind(sender);
  t.mock.method(sender, "sendEnterAmountPrompt", text => { prompts.push(text); return ask(text); });
  fill(f, 0);
  await click(f, chemist);
  await choose(f, 1);
  assert.deepEqual(prompts, ["What is your answer?"]);
  assert.equal(varbit(f, "hw26_main"), 25);
  await answer(f, 92);
  assert.equal(varbit(f, "hw26_main"), 30);
  assert.equal(holds(f, Progress.SUGAR), 0);
  f.player.getInventory().deleteAtSlot(0, 1);
  await click(f, chemist);
  await choose(f, 1);
  assert.equal(prompts.length, 1, "the riddle is not asked again");
  assert.equal(holds(f, Progress.SUGAR), 1);
});

test("each lantern is kicked, sounds and stomps 22 cycles later and breaks after a tick", t => {
  const f = fixture(t, { stage: STAGE.SMASHING }), sender = f.player.getPacketSender(), effects = [];
  t.mock.method(sender, "sendGraphic", (graphic, at) => { effects.push([graphic.id, graphic.delay, at.getX(), at.getY(), at.getZ()]); return sender; });
  const rows = archive.objects.filter(object => object.symbol.startsWith("hw26_jackolantern_"));
  assert.equal(rows.length, Progress.LANTERNS);
  for (const [done, row] of rows.entries()) {
    const object = lanternObject(row), broken = row.symbol.replace("lantern_", "lantern_smashed_");
    f.player.setLocation(new core.Location(row.x, row.y - 1, 0));
    for (const list of [f.sounds, f.delays, effects]) list.length = 0;
    const kick = () => PM.emitObjectInteraction({ player: f.player, object, objectId: object.getId(), clickType: 1, option: "Smash",
      location: { x: row.x, y: row.y, z: 0 }, handled: false });
    kick();
    assert.equal(playedSeq(f.player), 423);
    assert.deepEqual([f.sounds, f.delays], [[4393], [22]]);
    assert.deepEqual(effects, [[873, 22, row.x, row.y, 0]]);
    assert.equal(varbit(f, broken), 0);
    kick();
    tick(1);
    assert.equal(varbit(f, broken), 1);
    tick(1);
    assert.equal(varbit(f, "hw26_pumpkins_smashed"), done + 1, "two kicks break it once");
    kick();
    assert.deepEqual([f.sounds.length, effects.length], [2, 2], "a broken one is not kicked");
  }
});

test("the player's animations at the crate, the range and with each shout", async t => {
  const f = fixture(t, { stage: STAGE.ONIONS, smashed: 255, spooked: 31 });
  await clickObject(f, "hw26_onion_crate");
  assert.equal(playedSeq(f.player), 832);
  assert.deepEqual(f.sounds, [2582]);
  give(f, Progress.SUGAR);
  melt(f, "rimmington_poor_range", 2970, 3209);
  assert.equal(playedSeq(f.player), 897);
  for (const npc of [treater("child", 1), treater("adult", 1)]) {
    const g = fixture(t, { stage: STAGE.SPOOKING, smashed: 255 });
    standBy(g, npc);
    PM.emitNpcInteraction({ player: g.player, npc, clickType: 1, option: 1 });
    assert.equal(playedSeq(g.player), 10503);
    await converse(g);
  }
});

/** The tick table of the copy an onion or a fright leaves behind: { at: tick, ...what it was last made to do }. */
function follow(npc, ticks) {
  const rows = [];
  for (let at = 0; at <= ticks; at++) {
    if (at > 0) tick(1);
    const fade = npc.getTransparency();
    rows.push({ at, there: npc.isRegistered(), seq: playedSeq(npc), spotanim: npc.getGraphic()?.getId() ?? null, delay: npc.getGraphic()?.getDelay() ?? null,
      fade: fade && [fade.from, fade.to, fade.startCycles, fade.endCycles] });
  }
  return rows;
}

test("a frightened child is pushed four or five tiles away, running, and fades out", async t => {
  const f = fixture(t, { stage: STAGE.SPOOKING, smashed: 255 });
  dress(f);
  for (let at = 0; at < Progress.TREATERS; at++) {
    const child = treater("child", at), stood = child.getLocation().clone();
    standBy(f, child);
    PM.emitNpcInteraction({ player: f.player, npc: child, clickType: 1, option: 1 });
    seeNearbyNpcs(f.player);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
    const [runner] = runners(f), move = runner.getExactMove(), to = runner.getLocation();
    assert.deepEqual([move.fromX, move.fromY], [stood.getX(), stood.getY()]);
    assert.deepEqual([move.startCycles, move.endCycles], [0, 60]);
    const tiles = Math.max(Math.abs(to.getX() - stood.getX()), Math.abs(to.getY() - stood.getY()));
    assert.ok(tiles === 4 || tiles === 5, `${tiles} tiles`);
    assert.ok(to.getDistance(f.player.getLocation()) > stood.getDistance(f.player.getLocation()), "away from the player");
    const rows = follow(runner, 4);
    assert.deepEqual(rows[0], { at: 0, there: true, seq: 10410, spotanim: null, delay: null, fade: [0, 255, 60, 120] });
    assert.deepEqual(rows.map(row => row.there), [true, true, true, true, false]);
    await converse(f);
  }
});

test("a child in a corner takes the nearest clear way, and one of the shouts is the recording's", async t => {
  const f = fixture(t, { stage: STAGE.SPOOKING, smashed: 255 }), child = treater("child", 3), heard = [];
  const home = child.getLocation().clone();
  dress(f);
  t.after(() => child.moveTo(home));
  child.moveTo(new core.Location(2962, 3208, 0));
  // Walls stand north and west of the corner; the player comes from the south-east.
  f.player.setLocation(new core.Location(2963, 3207, 0));
  t.mock.method(Math, "random", () => 0.999);
  const say = t.mock.method(child.constructor.prototype, "forceChat", function (text) { heard.push(text); return this; });
  PM.emitNpcInteraction({ player: f.player, npc: child, clickType: 1, option: 1 });
  await converse(f);
  say.mock.restore();
  assert.deepEqual(heard, ["Don't let it get me!"]);
  const [runner] = runners(f);
  assert.ok(runner.getLocation().getDistance(new core.Location(2962, 3208, 0)) >= 4, "there is a way out");
});

test("an adult eats at once, is sick three ticks later and is gone after eleven", async t => {
  const { f } = await feedLastAdult(t), [adult] = runners(f), rows = follow(adult, 11);
  const eating = { there: true, seq: 829, spotanim: null, delay: null, fade: null };
  const sick = { there: true, seq: 14155, spotanim: 3841, delay: 32, fade: [0, 255, 180, 240] };
  assert.deepEqual(rows, [0, 1, 2].map(at => ({ at, ...eating })).concat([3, 4, 5, 6, 7, 8, 9, 10].map(at => ({ at, ...sick })), { at: 11, ...sick, there: false }));
});

/** Everything the window scene shows, by its tick from the fade, on the square's own tiles. */
function watch(t, f) {
  const seen = [], sender = f.player.getPacketSender(), camera = {};
  let at = 0;
  const tile = (x, y) => { const spot = f.player.getPrivateArea().toSource(new core.Location(x, y, 0)); return [spot.getX(), spot.getY()]; };
  for (const [method, key] of [["sendCameraMoveTo", "from"], ["sendCameraLookAt", "at"]]) {
    t.mock.method(sender, method, (x, y, height, { rate, rate2 }) => {
      camera[key] = [...tile(x, y), height, rate, rate2];
      if (key === "at") seen.push([at, "camera", camera.from, camera.at.slice(0, 3)]);
      return sender;
    });
  }
  const mount = sender.mountSubInterface.bind(sender);
  t.mock.method(sender, "mountSubInterface", (...args) => {
    const [script] = args[3]?.postScripts ?? [];
    if (script?.scriptId === 948) seen.push([at, script.args[1] === 255 ? "fade out" : "fade in"]);
    return mount(...args);
  });
  const animate = f.player.performAnimation.bind(f.player);
  t.mock.method(f.player, "performAnimation", animation => { seen.push([at, "seq", animation.getId()]); return animate(animation); });
  return { seen, next() { at++; tick(1); seeNearbyNpcs(f.player); }, note(...row) { seen.push([at, ...row]); }, now: () => at, tile };
}
/** Talks to Angel up to the tick the screen starts to fade. */
async function openWindow(t, before = () => {}) {
  const home = new core.Location(2964, 3209, 0), f = fixture(t, { stage: STAGE.SICKENED, smashed: 255, spooked: 31, sickened: 31 }, home);
  const angel = npcNamed("hw18_girl"), scene = watch(t, f);
  before(f);
  PM.emitNpcInteraction({ player: f.player, npc: angel, clickType: 1, option: 1 });
  for (let step = 0; step < 10 && !Cutscene.active(f.player); step++) {
    seeNearbyNpcs(f.player);
    const group = [231, 217].find(value => f.player.getPacketSender().isChatboxInterface(value));
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
  }
  assert.equal(Cutscene.active(f.player), true);
  return { f, home, scene, said: () => boxText(f.player.getDialogueManager().getCurrent() ?? {}) };
}

test("the window scene plays the recording's shots, places and lines on its ticks", async t => {
  const { f, home, scene, said } = await openWindow(t), { seen } = scene;
  const inScene = () => core.World.getObjects().filter(object => object.getPrivateArea()?.getPlayers?.().includes(f.player)).map(object => object.getId()).sort();
  const lanterns = archive.objects.map(row => core.CacheDefinitions.getLocId(row.symbol)), PUDDLE = 45571;
  const place = mobile => scene.tile(mobile.getLocation().getX(), mobile.getLocation().getY());
  const cast = {}, viewDistance = f.player.getNpcViewDistance();
  let line = "";
  while (scene.now() < 26) {
    scene.next();
    for (const actor of runners(f)) actor.getMovementQueue().process();
    if (said() !== line) { line = said(); seen.push([scene.now(), "line", line]); }
    const now = scene.now();
    if (now >= 2 && now < 26) {
      assert.deepEqual(place(f.player), [2984, 3213], "out of every view, at " + now);
      const sent = f.player.getLocalNpcs().filter(actor => runners(f).includes(actor));
      assert.equal(sent.length, 2, "both are near enough to be sent, at " + now);
      cast[now] = ["hw18_girl", "hw18_boy"].map(symbol => place(runners(f).find(actor => actor.getId() === core.CacheDefinitions.getNpcId(symbol))));
      assert.deepEqual(inScene(), [...lanterns, ...(now < 16 ? [] : [PUDDLE])].sort(), "every lantern, and one puddle from its view on, at " + now);
    }
    if (now === 16) {
      const puddle = core.World.getObjects().find(object => object.getId() === PUDDLE).getLocation();
      assert.deepEqual(scene.tile(puddle.getX(), puddle.getY()), [2960, 3211]);
    }
    assert.equal(state(f).stage, now < 20 ? 35 : 40);
  }
  const NAME = f.player.getUsername(), fast = [232, 100];
  assert.deepEqual(seen, [
    [0, "fade out"],
    [3, "camera", [2970, 3211, 300, ...fast], [2955, 3211, 100]],
    [4, "camera", [2967, 3211, 300, 2, 2], [2955, 3211, 100]],
    [4, "fade in"],
    [7, "line", `They're all gone! ${NAME}, you've saved our Halloween!`],
    [12, "camera", [2956, 3210, 300, ...fast], [2955, 3206, 1]],
    [12, "line", ""],
    [16, "camera", [2958, 3209, 200, ...fast], [2960, 3211, 1]],
    [20, "camera", [2963, 3210, 300, ...fast], [2968, 3210, 300]],
    [20, "camera", [2965, 3210, 300, 1, 1], [2968, 3210, 300]],
    [20, "seq", 857],
    [20, "line", "Yeah..."],
    [24, "fade out"],
    [24, "line", ""],
    [26, "fade in"],
  ]);
  assert.equal(Cutscene.active(f.player), false);
  assert.ok(f.player.getLocation().equals(home));
  assert.equal(f.player.getNpcViewDistance(), viewDistance);
  assert.deepEqual(inScene(), []);
  assert.equal(runners(f).length, 0);
  // Angel takes a step a tick to the window; Henja waits.
  const at = tick => [[Math.max(2963, 2967 - tick), 3211], [2964, 3210]];
  assert.deepEqual(cast, Object.fromEntries(Object.keys(cast).map(tick => [tick, at(Number(tick))])));
});

test("reading on early closes the line and leaves the window scene its ticks", async t => {
  const { f, home, scene, said } = await openWindow(t);
  while (scene.now() < 26) {
    scene.next();
    const group = [231, 217].find(value => f.player.getPacketSender().isChatboxInterface(value));
    if (group !== undefined) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    f.connection.processTurnPackets();
    assert.equal(said(), "");
    assert.equal(Cutscene.active(f.player), scene.now() < 26);
  }
  assert.equal(state(f).stage, STAGE.SAVED);
  assert.ok(f.player.getLocation().equals(home));
});

test("nobody else sees the player during the window scene", async t => {
  const { f, home, scene } = await openWindow(t), other = fixture(t).player;
  t.mock.method(core.World, "getNearbyPlayersForUpdate", () => [f.player, other]);
  const seenFrom = at => {
    other.setLocation(at);
    other.getLocalPlayers().length = 0;
    core.World.updateLocalPlayers(other);
    return other.getLocalPlayers().includes(f.player);
  };
  assert.equal(seenFrom(home), true, "before it");
  while (scene.now() < 2) scene.next();
  for (; scene.now() < 26; scene.next()) {
    // On the tile the copy shows them at, and on the copy's own.
    for (const at of [new core.Location(2984, 3213, 0), f.player.getLocation(), home]) assert.equal(seenFrom(at), false, "at " + scene.now());
    assert.equal(f.player.isUntargetable(), true);
  }
  assert.equal(seenFrom(home), true, "after it");
});

test("every way out of the window scene works on each of its ticks", async t => {
  const respawn = new core.Location(3221, 3219, 0);
  const move = f => { f.player.needsPlacement = false; f.player.moveTo(respawn); core.AreaManager.process(f.player); };
  const ways = {
    logout: f => { PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); },
    kick: f => { for (const left of ["emitPlayerDisconnect", "emitPlayerLogout"]) PM[left]({ player: f.player, username: f.player.getUsername() }); },
    death: move,
    "the event's end": () => { setWindow(PM, "halloween-2026", false); setWindow(PM, "halloween-2026", true); },
  };
  for (const [way, leave] of Object.entries(ways)) for (let at = 0; at < 26; at++) {
    const label = `${way} at ${at}`, { f, home, scene, said } = await openWindow(t);
    while (scene.now() < at) scene.next();
    leave(f);
    if (way !== "death" || at >= 2) assert.equal(Cutscene.active(f.player), false, label);
    const spot = way === "death" ? respawn : home;
    assert.ok(f.player.getLocation().equals(spot), label + ": saved where they should be");
    tick(30);
    assert.equal(Cutscene.active(f.player), false, label);
    assert.ok(f.player.getLocation().equals(spot), label);
    assert.equal(f.player.getPrivateArea(), null, label);
    assert.equal(f.player.getNpcViewDistance(), 15, label + ": NPCs are seen as far as before");
    if (way !== "logout" && way !== "kick") {
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, label);
      assert.equal(f.player.isUntargetable(), false, label);
      assert.equal(varbit(f, "cutscene_status"), 0, label);
    }
    assert.equal(said(), "", label);
    assert.equal(runners(f).length, 0, label);
    // Done with the last line; before it the scene plays again.
    assert.equal(state(f).stage, at < 20 ? STAGE.SICKENED : STAGE.SAVED, label);
  }
});

test("the end of the event says and shows what live does", async t => {
  const f = fixture(t, { stage: STAGE.SAVED, smashed: 255, spooked: 31, sickened: 31 }), sender = f.player.getPacketSender(), sent = {};
  const part = uid => core.CacheDefinitions.getComponentId("eventscroll:event_title") === uid ? "title"
    : core.CacheDefinitions.getComponentId("eventscroll:event_model") === uid ? "model" : "typeModel";
  t.mock.method(sender, "sendJingle", jingle => { sent.jingle = jingle; return sender; });
  t.mock.method(sender, "sendInterfaceColour", (uid, colour) => { sent[part(uid)] = colour; return sender; });
  t.mock.method(sender, "sendItemOnInterfaces", (uid, item, amount) => { sent[part(uid)] = [item, amount]; return sender; });
  await talk(f);
  const red = text => `<col=ef1020>${text}</col>`;
  assert.deepEqual(f.messages.filter(message => !message.startsWith("You have unlocked a new music track")), [
    ...["Vampyre costume top", "Vampyre costume bottom", "Vampyre monocle", "Vampyre costume cape"].map(name => "You've received a holiday item: " + red(name)),
    "You've completed the Halloween event: <col=081190>All trick, no treats</col>",
    red("All current and previous Halloween event rewards have been unlocked at Diango in Draynor village."),
  ]);
  // 245924 packed as RGB555.
  assert.deepEqual(sent, { jingle: 152, title: 4 << 10 | 11 << 5 | 4, model: [id("hw26_candy_onion"), 400], typeModel: [24325, 600] });
});

test("an adult takes a candy onion only while the onions are handed out", async t => {
  for (const [stage, taken] of [[STAGE.SPOOKING, false], [STAGE.ONIONS, true]]) {
    const f = fixture(t, { stage, smashed: 255, spooked: 31 });
    give(f, Progress.CANDY_ONION);
    const words = await feed(f, treater("adult", 0));
    assert.deepEqual([f.fed, words.length > 0, holds(f, Progress.CANDY_ONION)], [taken, taken, taken ? 0 : 1]);
  }
});
