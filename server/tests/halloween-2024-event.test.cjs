// 2024 Halloween event (Pumpkin by numbers): the calendar, the field's lifecycle and the whole event through real
// Players, real inventories and the native dialogue and menu packets.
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
const Progress = require("../plugins/world/seasonal/Progress.PumpkinByNumbers");
const Scene = require("../plugins/world/seasonal/Scene.PumpkinByNumbers");
const Actors = require("../plugins/world/seasonal/Actors.PumpkinByNumbers");
const Cutscene = require("../plugins/world/seasonal/Cutscene.PumpkinByNumbers");
const MapWindow = require("../plugins/world/seasonal/MapWindow.PumpkinByNumbers");
const { VARIANTS, SOURCE } = require("../plugins/world/seasonal/Transcript.PumpkinByNumbers");
const archive = require("../plugins/world/seasonal/data/halloween-2024-archive.json");
const data = require("../plugins/world/seasonal/data/halloween-2024-scene.json");

const { STAGE, ALL, PIXELS, COLOURS, MAP, SEEDS } = Progress;
const EVENT = "halloween-2024", DAY = 86400, CARVED = "hw24_pumpkin_orange_evil";
let core, index = 8200, lifetime = DAY;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  // Play time is owned by PlayerOnlineTimer; answer it deterministically here.
  PM.createApi("HalloweenTest").onCustomEvent("player:lifetime-seconds", request => { request.seconds = lifetime; });
  setWindow(PM, EVENT, true);
});
after(() => PM.emitServerShutdown({}));

const id = symbol => core.CacheDefinitions.getObjId(symbol);
const state = f => Progress.read(f.player);
const holds = (f, symbol) => f.player.getInventory().getAmount(id(symbol));
const give = (f, symbol, amount = 1) => f.player.getInventory().addItem(new core.Item(id(symbol), amount));
const varbit = (f, symbol) => f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(symbol));
const tick = (count = 1) => { for (let n = 0; n < count; n++) core.TaskManager.process(); };
const pixel = at => "hw24_pixel_" + String(at).padStart(2, "0");
const placed = row => core.MapObjects.get(core.CacheDefinitions.getLocId(row.symbol), new core.Location(row.x, row.y, row.z), null);
const object = symbol => archive.objects.find(row => row.symbol === symbol);
const colour = key => COLOURS.findIndex(row => row.key === key);

function fixture(t, progress = {}, at = new core.Location(3043, 3295, 0)) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername("hw24qa" + player.getIndex());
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
/** The update tick is not run here: moves the player a step, as it would. */
function walk(f) {
  f.player.getMovementQueue().process?.();
  f.player.needsPlacement = false;
}
function seeNearbyNpcs(player) {
  player.needsPlacement = false;
  const local = player.getLocalNpcs(), at = player.getLocation();
  for (const npc of core.World.getNpcs()) {
    if (!npc?.isRegistered() || local.includes(npc) || npc.getLocation().getZ() !== at.getZ() || !at.isWithinDistance(npc.getLocation(), player.getNpcViewDistance())) continue;
    if (npc.getPrivateArea() === player.getPrivateArea()) local.push(npc);
  }
}
/** Continues the open conversation to its end or its menu, and returns the words of every box. */
async function converse(f, quiet = 80) {
  const words = [];
  for (let step = 0, idle = 0; step < 600 && idle < quiet; step++) {
    tick();
    walk(f);
    seeNearbyNpcs(f.player);
    const current = f.player.getDialogueManager().getCurrent();
    if (MultiChatboxPrompt.getPending(f.player)) return words;
    if (!current && !Cutscene.active(f.player)) return words;
    const sender = f.player.getPacketSender();
    if (f.player.getInterfaceId() === core.CacheDefinitions.getInterfaceId("eventscroll")) return words;
    const group = [231, 217, 193, 229, 11].find(value => sender.isChatboxInterface(value)), text = current ? boxText(current) : "";
    if (group === undefined || !text) { idle++; continue; } // A step or a scene is running: nothing to continue yet.
    idle = 0;
    words.push(text);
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
async function talk(f) {
  assert.ok(PM.emitNpcInteraction({ player: f.player, npc: Actors.marika(), clickType: 1, option: 1 }), "the click was handled");
  return converse(f);
}
function clickAt(f, symbol) {
  const row = object(symbol), found = placed(row);
  assert.ok(found, symbol + " is on the map");
  f.player.setLocation(new core.Location(row.x, row.y - 1, 0));
  return PM.emitObjectInteraction({ player: f.player, object: found, objectId: found.getId(), clickType: 1, option: 1,
    location: { x: row.x, y: row.y, z: 0 }, handled: false });
}
async function click(f, symbol) {
  assert.ok(clickAt(f, symbol), symbol + " was handled");
  return converse(f);
}
/** Picks a row of the open "What would you like to …?" menu. */
function pick(f, row, amount = 1) {
  const menu = f.player.getCreationMenu();
  assert.ok(menu, "a menu is open");
  menu.execute(menu.getItems()[row], amount);
  tick(2);
}
function use(f, symbol, target) {
  const row = object(target), found = placed(row), inventory = f.player.getInventory(), slot = inventory.getSlotForItemId(id(symbol));
  PM.emitItemOnObject({ player: f.player, object: found, definition: found.getDefinition(), objectId: found.getId(), item: inventory.get(slot),
    itemId: id(symbol), itemSlot: slot, interfaceType: 149, location: { x: row.x, y: row.y, z: 0 }, handled: false });
}

test("the event is off unless the server's owner turns it on", () => {
  const row = require("../plugins/world/data/events.json").find(({ key }) => key === EVENT);
  assert.equal(row.enabled, false);
});

test("the whole event runs through its own dialogue, once per account", async t => {
  lifetime = DAY;
  const f = fixture(t);
  await talk(f);
  await choose(f, 1);
  assert.equal(state(f).stage, STAGE.MET, "asked to help");
  const agreed = await choose(f, 1);
  assert.equal(state(f).stage, STAGE.HARVESTING, agreed.join(" / "));
  assert.equal(holds(f, MAP), 1);
  assert.match(f.messages[0], /You've started the Halloween event: .*Pumpkin by numbers/);
  await choose(f, 4);

  for (let at = 0; at < PIXELS.length; at++) {
    assert.equal(varbit(f, pixel(at)), COLOURS.length + colour(PIXELS[at].wrong) + 1);
    assert.ok(clickAt(f, pixel(at)));
    tick(data.harvest.harvested);
    assert.equal(f.messages.at(-1), `You harvest a pumpkin. (${at + 1}/16)`);
    assert.equal(varbit(f, pixel(at)), 0);
    tick(data.harvest.shownAfter);
    if (at === 7) assert.equal(varbit(f, "hw24_main"), 17, "the bin shows half full");
  }
  assert.equal(varbit(f, "hw24_main"), STAGE.HARVESTED);
  assert.deepEqual(await converse(f), [SOURCE.variants[VARIANTS.HARVESTED][0].text]);

  await click(f, "hw24_storage_bin");
  assert.equal(f.player.getCreationMenu(), null, "she has a plan first");
  await talk(f);
  assert.equal(state(f).stage, STAGE.CARVING);
  await choose(f, 4);
  clickAt(f, "hw24_storage_bin");
  pick(f, 3);
  assert.equal(holds(f, "hw24_pumpkin_orange"), 1);
  clickAt(f, "hw24_carving_table_multi");
  pick(f, 1);
  assert.equal(holds(f, CARVED), 1);
  assert.equal(state(f).stage, STAGE.CARVED);
  use(f, CARVED, "hw24_scarecrow_multi");
  assert.equal(holds(f, CARVED), 0);
  assert.equal(varbit(f, "hw24_scarecrow_head"), 3 * 9 + 2);
  assert.equal(f.messages.at(-1), "You affix the pumpkin to the scarecrow.");
  const delivered = await converse(f);
  assert.equal(state(f).stage, STAGE.PLANTING, delivered.slice(-3).join(" / "));
  assert.equal(varbit(f, "hw24_crows"), 1);
  assert.equal(holds(f, SEEDS), 1);
  assert.equal(holds(f, MAP), 1);
  assert.equal(Cutscene.active(f.player), false);
  await choose(f, 4);

  for (let at = 0; at < PIXELS.length; at++) {
    clickAt(f, pixel(at));
    pick(f, colour(PIXELS[at].right));
    assert.equal(f.messages.at(-1), `You plant a pumpkin. (${at + 1}/16)`);
    assert.equal(varbit(f, pixel(at)), colour(PIXELS[at].right) + 1);
  }
  assert.equal(state(f).stage, STAGE.PLANTED);
  const grown = await converse(f);
  assert.ok(MultiChatboxPrompt.getPending(f.player), "can you hear this? " + grown.slice(-2).join(" / "));
  assert.equal(varbit(f, pixel(0)), COLOURS.length + colour(PIXELS[0].right) + 1);
  assert.equal(holds(f, MAP) + holds(f, SEEDS), 0);
  assert.equal(state(f).stage, STAGE.REWARDS);

  const reunited = await choose(f, 1);
  assert.equal(state(f).stage, STAGE.COMPLETE, reunited.slice(-3).join(" / "));
  assert.equal(Cutscene.active(f.player), false);
  for (const symbol of data.rewards.items) assert.equal(holds(f, symbol), 1, symbol);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), data.rewards.tradeableAmount, symbol);
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("eventscroll"));
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.match((await converse(f))[0], /You too can look like a scarecrow/);
  await choose(f, 4);

  const total = f.player.getInventory().getValidItems().length;
  await talk(f);
  assert.equal(f.player.getInventory().getValidItems().length, total, "nothing is given twice");
});
