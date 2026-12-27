// 2024 Halloween event (Pumpkin by numbers): the calendar, the field's lifecycle and the whole event through real
// Players, real inventories and the native dialogue and menu packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("halloween-2024-event");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { setWindow } = require("./helpers/event-window.cjs");
const { unlockLines, unlockSaid } = require("./helpers/holiday-unlock-lines.cjs");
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
let core, index = 8200, lifetime = DAY, discarded = [];
const failed = [], report = console.error;

before(async () => {
  // A task that throws is kept and tried again, so its test may still pass: every one is noted here.
  console.error = (...line) => { if (String(line[0]).startsWith("[tasks]")) failed.push(line.join(" ")); report(...line); };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  // Play time is owned by PlayerOnlineTimer; answer it deterministically here.
  const api = PM.createApi("HalloweenTest");
  api.onCustomEvent("player:lifetime-seconds", request => { request.seconds = lifetime; });
  api.onCustomEvent("gravestones:discard", event => { discarded.push(event); });
  setWindow(PM, EVENT, true);
});
after(() => {
  PM.emitServerShutdown({});
  console.error = report;
  assert.deepEqual(failed, [], "no step of the event fails");
});

const OPTIONS = { hw24_storage_bin: "Withdraw", hw24_carving_table_multi: "Carve-pumpkin" };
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
function freeSlot(f) {
  const inventory = f.player.getInventory();
  inventory.deleteAtSlot(inventory.getSlotForItemId(1511), 1);
}
/** The update tick is not run here: moves the player a step, as it would. */
function walk(f) {
  f.player.getMovementQueue().process?.();
  f.player.needsPlacement = false;
  core.TaskManager.processRemainingWalkTo();
}
function seeNearbyNpcs(player) {
  player.needsPlacement = false;
  const local = player.getLocalNpcs(), at = player.getLocation();
  for (const npc of core.World.getNpcs()) {
    if (!npc?.isRegistered() || local.includes(npc) || npc.getLocation().getZ() !== at.getZ() || !at.isWithinDistance(npc.getLocation(), player.getNpcViewDistance())) continue;
    if (npc.getPrivateArea() === player.getPrivateArea()) local.push(npc);
  }
}
/** Continues the open conversation to its end, its menu or `until`, and returns the words of every box. */
async function converse(f, until = () => false, quiet = 80) {
  const words = [];
  for (let step = 0, idle = 0; step < 600 && idle < quiet; step++) {
    tick();
    walk(f);
    seeNearbyNpcs(f.player);
    const current = f.player.getDialogueManager().getCurrent();
    if (MultiChatboxPrompt.getPending(f.player) || until()) return words;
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
/** Waits for somebody to speak, then hears them out. */
async function listen(f, most = 45) {
  for (let n = 0; n < most && !f.player.getDialogueManager().getCurrent(); n++) {
    tick();
    walk(f);
  }
  return converse(f);
}
async function choose(f, option) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: option }]);
  f.connection.processTurnPackets();
  return converse(f);
}
async function talk(f, until) {
  assert.ok(PM.emitNpcInteraction({ player: f.player, npc: Actors.marika(), clickType: 1, option: 1 }), "the click was handled");
  return converse(f, until);
}
function clickAt(f, symbol) {
  const row = object(symbol), found = placed(row);
  assert.ok(found, symbol + " is on the map");
  f.player.setLocation(new core.Location(row.x, row.y - 1, 0));
  return PM.emitObjectInteraction({ player: f.player, object: found, objectId: found.getId(), clickType: 1, option: OPTIONS[symbol] ?? "Harvest",
    location: { x: row.x, y: row.y, z: 0 }, handled: false });
}
async function click(f, symbol) {
  assert.ok(clickAt(f, symbol), symbol + " was handled");
  return converse(f);
}
const inAnyOrder = list => [...list].sort();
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
  assert.deepEqual(await listen(f), [SOURCE.variants[VARIANTS.HARVESTED][0].text]);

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
  const delivered = await listen(f);
  assert.equal(state(f).stage, STAGE.PLANTING, delivered.slice(-3).join(" / "));
  assert.ok(delivered.includes("On order? To be delivered to you? Is that possible?"), "a stranger to the Gnome Restaurant");
  assert.ok(delivered.includes("Could he make an exception for me? I'd love to have seeds and bank notes delivered straight to me!"), "as recorded");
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
  const grown = await listen(f);
  assert.ok(MultiChatboxPrompt.getPending(f.player), "can you hear this? " + grown.slice(-2).join(" / "));
  assert.ok(grown.includes("Perfect! First, you won't need those seeds anymore. Let me take them back."), "as recorded");
  assert.equal(varbit(f, pixel(0)), COLOURS.length + colour(PIXELS[0].right) + 1);
  assert.equal(holds(f, MAP) + holds(f, SEEDS), 0);
  assert.equal(state(f).stage, STAGE.REWARDS);

  const reunited = await choose(f, 1);
  assert.equal(state(f).stage, STAGE.COMPLETE, reunited.slice(-3).join(" / "));
  const received = f.messages.findIndex(message => message.startsWith("You've received a holiday item: "));
  const earlier = unlockLines(core.CacheDefinitions, require("../plugins/world/seasonal/data/halloween-2025-scene.json").previousRewards
    .filter(symbol => !data.rewards.items.includes(symbol)));
  assert.deepEqual(f.messages.slice(received + data.rewards.items.length).slice(0, earlier.length), earlier, "after the received items");
  assert.deepEqual(unlockSaid(f.messages), earlier);
  assert.ok(f.messages.findIndex(message => message.startsWith("You've completed the Halloween event")) > received + earlier.length);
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

const MARIKA_ON_THIEVES = SOURCE.variants[VARIANTS.THIEF].find(step => step.type === "random").options.map(({ steps }) => steps[0].text);
const reply = (variant, index) => SOURCE.variants[VARIANTS[variant]].find(step => step.type === "random").options[index].steps[0].text;

test("before each step is due, the field refuses it in the event's own words", async t => {
  const f = fixture(t);
  assert.deepEqual(await click(f, pixel(3)), [MARIKA_ON_THIEVES[2]], "one the event moved");
  assert.ok(MARIKA_ON_THIEVES.includes((await click(f, "hw24_pumpkin_plant_beige"))[0]), "any other");
  assert.equal(state(f).harvested, 0);
  assert.deepEqual(await click(f, "hw24_storage_bin"), []);

  const g = fixture(t, { stage: STAGE.HARVESTING, harvested: 1 });
  assert.deepEqual(await click(g, pixel(0)), ["Now is not the time to try and plant anything here."]);
  await click(g, "hw24_carving_table_multi");
  assert.deepEqual(g.messages, ["You don't need to be using this yet."]);

  const h = fixture(t, { stage: STAGE.HARVESTED, harvested: ALL });
  assert.deepEqual(await click(h, "hw24_storage_bin"), ["Wait wait wait! I haven't told you what the plan is!"]);
  assert.equal(h.player.getCreationMenu(), null);

  const i = fixture(t, { stage: STAGE.CARVING, harvested: ALL });
  clickAt(i, "hw24_carving_table_multi");
  give(i, CARVED);
  use(i, CARVED, "hw24_carving_table_multi");
  assert.deepEqual(i.messages, ["You don't have a pumpkin to carve.", "You've already carved this. Now isn't the time to make pumpkin pie."]);
  give(i, "hw24_pumpkin_orange");
  use(i, "hw24_pumpkin_orange", "hw24_scarecrow_multi");
  assert.deepEqual(await converse(i), ["You will need to carve that pumpkin on the pumpkin carving table first."]);
  assert.equal(state(i).stage, STAGE.CARVING);
});

test("a pumpkin is picked once, and only by a player who stays for it", t => {
  const f = fixture(t, { stage: STAGE.HARVESTING });
  clickAt(f, pixel(2));
  tick();
  f.player.setLocation(new core.Location(3050, 3290, 0));
  tick(12);
  assert.equal(state(f).harvested, 0);
  assert.deepEqual(f.messages, []);
  for (let clicks = 0; clicks < 3; clicks++) clickAt(f, pixel(2));
  tick(12);
  assert.equal(Progress.count(state(f).harvested), 1);
  assert.deepEqual(f.messages, ["You harvest a pumpkin. (1/16)"]);
  clickAt(f, pixel(4));
  f.player.setHitpoints(0);
  tick(12);
  assert.equal(Progress.count(state(f).harvested), 1, "not by the dead");
});

test("clicking again on every tick does each thing once", async t => {
  const f = fixture(t, { stage: STAGE.HARVESTING });
  for (const wait of [1, 2, 3]) {
    const index = wait - 1;
    for (let clicks = 0; clicks < 4; clicks++) { clickAt(f, pixel(index)); tick(wait); }
    tick(12);
    assert.equal(Progress.count(state(f).harvested), wait, "clicked every " + wait);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
  assert.deepEqual(f.messages, [1, 2, 3].map(count => `You harvest a pumpkin. (${count}/16)`));

  const g = fixture(t, { stage: STAGE.CARVING, harvested: ALL });
  for (let clicks = 0; clicks < 3; clicks++) { clickAt(g, "hw24_storage_bin"); tick(); }
  pick(g, 3);
  assert.equal(holds(g, "hw24_pumpkin_orange"), 1);
  give(g, "hw24_pumpkin_orange");
  for (let clicks = 0; clicks < 3; clicks++) { clickAt(g, "hw24_carving_table_multi"); tick(); }
  const menu = g.player.getCreationMenu(), faces = menu.getItems();
  for (let clicks = 0; clicks < 3; clicks++) menu.execute(faces[1], 1);
  tick(3);
  assert.deepEqual([holds(g, "hw24_pumpkin_orange"), holds(g, CARVED)], [1, 1], "one carved");

  const h = fixture(t, { stage: STAGE.PLANTING, harvested: ALL, head: 1 });
  give(h, SEEDS);
  for (let clicks = 0; clicks < 3; clicks++) { clickAt(h, pixel(4)); tick(); }
  const seeds = h.player.getCreationMenu(), right = seeds.getItems()[colour(PIXELS[4].right)];
  for (let clicks = 0; clicks < 3; clicks++) seeds.execute(right, 1);
  assert.equal(Progress.count(state(h).planted), 1);
  assert.deepEqual(h.messages, ["You plant a pumpkin. (1/16)"]);
});

test("each player has their own field, and only the one who throws sees the throw", t => {
  const one = fixture(t, { stage: STAGE.HARVESTING }), two = fixture(t, { stage: STAGE.HARVESTING }), shown = [];
  for (const [name, f] of Object.entries({ one, two })) for (const method of ["sendNpcAnimationSpecific", "sendProjectile"]) {
    const sender = f.player.getPacketSender();
    t.mock.method(sender, method, () => { shown.push([name, method]); return sender; });
  }
  t.mock.method(Actors.marika(), "performAnimation", () => assert.fail("Marika throws in this player's field alone"));
  clickAt(one, pixel(5));
  tick(16);
  assert.deepEqual(shown, ["sendProjectile", "sendNpcAnimationSpecific", "sendNpcAnimationSpecific", "sendProjectile"].map(method => ["one", method]));
  assert.equal(varbit(one, pixel(5)), 0);
  assert.equal(varbit(two, pixel(5)), COLOURS.length + colour(PIXELS[5].wrong) + 1);
  assert.equal(state(two).harvested, 0);
});

test("Marika keeps the map and the seeds until there is room for them", async t => {
  const f = fixture(t, { stage: STAGE.STARTED });
  fill(f, 0);
  assert.equal((await talk(f)).at(-1), "You'll need some space to hold it!");
  assert.equal(state(f).stage, STAGE.STARTED);
  freeSlot(f);
  await talk(f);
  assert.equal(state(f).stage, STAGE.HARVESTING);
  assert.equal(holds(f, MAP), 1);

  const g = fixture(t, { stage: STAGE.SEEDS, harvested: ALL, head: 1 });
  fill(g, 1);
  assert.equal((await talk(g)).at(-1), "You'll need some space to hold them!");
  assert.deepEqual([holds(g, MAP), holds(g, SEEDS), state(g).stage], [1, 0, STAGE.SEEDS]);
  freeSlot(g);
  await talk(g);
  assert.deepEqual([holds(g, MAP), holds(g, SEEDS), state(g).stage], [1, 1, STAGE.PLANTING]);
});

test("Marika replaces a lost map or seed packet, but not one in the bank", async t => {
  const f = fixture(t, { stage: STAGE.HARVESTING });
  await talk(f);
  if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 4);
  f.player.getInventory().resetItems();
  f.player.getBank(0).setItem(0, new core.Item(id(MAP), 1));
  await talk(f);
  assert.equal(holds(f, MAP), 0);
  f.player.getBank(0).resetItems();
  const said = await talk(f);
  assert.equal(holds(f, MAP), 1, said.join(" / "));
});

test("the wrong seed is turned down, with the colour and number the patch needs", async t => {
  const f = fixture(t, { stage: STAGE.PLANTING, harvested: ALL, head: 1 }), random = Math.random;
  give(f, SEEDS);
  const wrong = colour("beige"), right = COLOURS.find(({ key }) => key === PIXELS[0].right);
  for (let remark = 0; remark < 5; remark++) {
    clickAt(f, pixel(0));
    try {
      Math.random = () => (remark + 0.5) / 5;
      pick(f, wrong);
    } finally { Math.random = random; }
    const expected = reply("WRONG_SEED", remark).replace("[colour]", remark ? right.name.toLowerCase() : "beige").replace("[x]", colour(right.key) + 1);
    assert.deepEqual(await converse(f), [expected]);
  }
  assert.equal(state(f).planted, 0);

  clickAt(f, pixel(0));
  f.player.getInventory().resetItems();
  pick(f, colour(right.key));
  assert.equal(state(f).planted, 0, "the seeds went while the menu was open");
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual(await click(f, pixel(0)), ["You can't plant seeds if you don't have them."]);
  give(f, SEEDS);
  clickAt(f, pixel(0));
  pick(f, colour(right.key));
  assert.equal(state(f).planted, 1);
  assert.deepEqual(await click(f, pixel(0)), ["Excuse me, please leave that seedling alone!"]);
});

test("carving takes the pumpkin it began with, or nothing", t => {
  const f = fixture(t, { stage: STAGE.CARVING, harvested: ALL }), begin = () => {
    clickAt(f, "hw24_carving_table_multi");
    const menu = f.player.getCreationMenu();
    menu.execute(menu.getItems()[0], 1);
  };
  const total = () => f.player.getInventory().getValidItems().length;
  give(f, "hw24_pumpkin_red");
  begin();
  f.player.getInventory().resetItems();
  tick(3);
  assert.equal(total(), 0, "dropped in between");
  assert.equal(state(f).stage, STAGE.CARVING);
  give(f, "hw24_pumpkin_red");
  give(f, "hw24_pumpkin_white");
  begin();
  tick(3);
  assert.deepEqual([holds(f, "hw24_pumpkin_red_ew"), holds(f, "hw24_pumpkin_white"), total()], [1, 1, 2]);
  assert.equal(state(f).stage, STAGE.CARVED);
});

test("the bin gives no more than fits, and the head can be changed after the event", async t => {
  const f = fixture(t, { stage: STAGE.COMPLETE, harvested: ALL, planted: ALL, head: 1, tradeableClaimed: true });
  fill(f, 3);
  clickAt(f, "hw24_storage_bin");
  pick(f, colour("yellow"), 28);
  assert.equal(holds(f, "hw24_pumpkin_yellow"), 3);
  clickAt(f, "hw24_storage_bin");
  assert.equal(f.messages.at(-1), "You don't have enough inventory space.");
  f.player.getInventory().resetItems();
  give(f, "hw24_pumpkin_red_meh");
  use(f, "hw24_pumpkin_red_meh", "hw24_scarecrow_multi");
  assert.equal(f.messages.at(-1), "You replace the pumpkin on the scarecrow.");
  assert.equal(varbit(f, "hw24_scarecrow_head"), colour("red") * 9 + 9);
  assert.equal(f.player.getInventory().getValidItems().length, 0);
  assert.equal(state(f).stage, STAGE.COMPLETE);
});

test("a full inventory keeps the rewards back, and an account under a day old gets the tradeables later", async t => {
  t.after(() => { lifetime = DAY; });
  const f = fixture(t, { stage: STAGE.READY, harvested: ALL, planted: ALL, head: 1 });
  const noRoom = count => new RegExp(`^You need .*${count}.* free inventory slots? to receive your Halloween event rewards\\.$`);
  lifetime = DAY;
  fill(f, 6);
  assert.match((await talk(f)).at(-1), noRoom(1));
  lifetime = DAY - 1;
  f.player.getInventory().resetItems();
  fill(f, 0);
  assert.match((await talk(f)).at(-1), noRoom(3));
  assert.equal(state(f).stage, STAGE.READY);
  for (const symbol of data.rewards.items) assert.equal(holds(f, symbol), 0, symbol);

  f.player.getInventory().resetItems();
  await talk(f);
  assert.equal(state(f).stage, STAGE.COMPLETE);
  f.player.getPacketSender().sendInterfaceRemoval();
  await converse(f);
  await choose(f, 4);
  for (const symbol of data.rewards.items) assert.equal(holds(f, symbol), 1, symbol);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 0, symbol);
  await talk(f);
  assert.equal(holds(f, data.rewards.tradeables[0]), 0, "still too new");

  lifetime = DAY;
  fill(f, 3);
  assert.match((await talk(f)).at(-1), noRoom(1));
  assert.equal(holds(f, data.rewards.tradeables[0]), 0, "all of them or none");
  f.player.getInventory().resetItems();
  await talk(f);
  await talk(f);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 2, symbol);
  assert.deepEqual(f.player.getAttribute("events:completions"), ["halloween-2024", "halloween-2024-tradeables"]);
});

test("a stack that can't take the tradeables keeps all rewards back, and is what the player is told about", async t => {
  const FULL = 2147483647, [pumpkin, red, , blue] = data.rewards.tradeables;
  const told = names => `You can't carry any more ${names}. Put some away to receive your Halloween event rewards.`;
  const late = { stage: STAGE.COMPLETE, harvested: ALL, planted: ALL, head: 1 };
  for (const [what, progress] of [["on finishing", { ...late, stage: STAGE.READY }], ["afterwards", late]]) {
    for (const [stacks, names] of [[[[pumpkin, FULL]], "noted pumpkins"], [[[blue, FULL - 1]], "noted blue halloween masks"],
      [[[pumpkin, FULL], [red, FULL], [blue, FULL - 1]], "noted pumpkins, noted red halloween masks or noted blue halloween masks"]]) {
      const f = fixture(t, progress);
      for (const [symbol, amount] of stacks) give(f, symbol, amount);
      const has = () => JSON.stringify([state(f), f.player.getInventory().getValidItems().map(item => [item.getId(), item.getAmount()])]), before = has();
      assert.equal((await talk(f)).at(-1), told(names), what);
      assert.equal(has(), before, `${what}: all of them or none`);
      // The stack comes first, then what is still missing in slots.
      fill(f, 0);
      assert.equal((await talk(f)).at(-1), told(names), `${what}, in a full pack`);
      for (const [symbol] of stacks) f.player.getInventory().deleteNumber(id(symbol), 2);
      assert.match((await talk(f)).at(-1), /^You need .* free inventory slots? to receive/, `${what}, in a full pack`);
      f.player.getInventory().deleteNumber(1511, 28);
      await talk(f);
      f.player.getPacketSender().sendInterfaceRemoval();
      for (const [symbol, amount] of stacks) assert.equal(holds(f, symbol), amount, `${what}: ${symbol} is full again`);
      assert.equal(state(f).tradeableClaimed, true, what);
    }
  }
});

test("the event's items go with the event, from the inventory and the bank, but not in a restart", t => {
  const f = fixture(t, { stage: STAGE.PLANTING, harvested: ALL, head: 1 }), bank = f.player.getBank(0);
  const symbols = [MAP, SEEDS, "hw24_pumpkin_red", CARVED], ids = symbols.map(id);
  const stock = () => {
    for (const symbol of symbols) give(f, symbol);
    bank.setItem(0, new core.Item(ids[3], 4)).setItem(1, new core.Item(1511, 5)).setItem(2, new core.Item(ids[0], 0));
  };
  const left = () => [...f.player.getInventory().getItems(), ...bank.getItems()].filter(item => item && ids.includes(item.getId())).length;
  t.mock.method(core.World, "getPlayers", () => [f.player]);
  discarded = [];
  stock();
  give(f, data.rewards.items[0]);
  try {
    PM.emitCustomEvent("events:active", { key: EVENT, active: false, shutdown: true });
    assert.equal(left(), 6, "a restart keeps them");
    assert.deepEqual(discarded, []);
    PM.emitCustomEvent("events:active", { key: EVENT, active: true });
    setWindow(PM, EVENT, false);
    assert.equal(left(), 0);
    assert.ok(discarded.some(event => event.player === f.player && ids.every(itemId => event.itemIds.includes(itemId))), "a grave's too");
    assert.equal(bank.getItems()[0].getId(), 1511, "the bank closes up");
    assert.equal(bank.getAmount(1511), 5);
    assert.equal(holds(f, data.rewards.items[0]), 1, "a reward stays");
    stock();
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(left(), 0, "a save from the event loses them at login");
  } finally {
    setWindow(PM, EVENT, true);
  }
});

test("the picture map opens beside the chat, and closes", async t => {
  const f = fixture(t, { stage: STAGE.HARVESTING });
  give(f, MAP);
  const slot = f.player.getInventory().getSlotForItemId(id(MAP));
  PM.emitItemAction({ player: f.player, item: f.player.getInventory().get(slot), itemId: id(MAP), slot, option: "Look-at", interfaceId: core.CacheDefinitions.getComponentId("inventory:items"), clickType: 1, handled: false });
  assert.equal(MapWindow.isOpen(f.player), true);
  assert.equal(f.player.busy(), false);
  PM.emitInterfaceActionClick({ player: f.player, buttonId: MapWindow.CLOSE, groupId: MapWindow.GROUP_ID, componentId: MapWindow.CLOSE & 65535, action: 1, slot: -1, itemId: -1, handled: false });
  assert.equal(MapWindow.isOpen(f.player), false);
});

test("destroying the seed packet asks first, and says where to get another", t => {
  const f = fixture(t, { stage: STAGE.PLANTING, harvested: ALL, head: 1 }), sender = f.player.getPacketSender(), asked = [];
  t.mock.method(sender, "sendClientScript", (...args) => { asked.push(args); return sender; });
  give(f, SEEDS);
  const slot = f.player.getInventory().getSlotForItemId(id(SEEDS)), item = f.player.getInventory().get(slot);
  PM.emitItemDropPolicy({ player: f.player, interfaceId: 149, item, itemId: item.getId(), slot, dropToGround: true, handled: false });
  assert.deepEqual(asked.map(([, ...args]) => args), [[id(SEEDS), 1, "Are you sure you want to destroy this item?", "You can get another one from Marika."]]);
  assert.equal(holds(f, SEEDS), 1);
});

test("the crows leave the field of a player whose scarecrow they sit on", t => {
  const crow = [...core.World.getNpcs()].find(npc => npc && Actors.part(npc) === "crow");
  const before = fixture(t, { stage: STAGE.HEAD, harvested: ALL, head: 1 }), after = fixture(t, { stage: STAGE.CROWS, harvested: ALL, head: 1 });
  assert.ok(crow.getCurrentDefinition(before.player));
  assert.ok(!crow.getCurrentDefinition(after.player));
});

/** Starts a scene as its conversation would, and counts its ticks. */
function openScene(t, name, stage) {
  const f = fixture(t, { stage, harvested: ALL, head: 1 }, new core.Location(3044, 3296, 0)), over = [];
  assert.equal(Cutscene.start(PM.createApi("HalloweenScene"), f.player, name, { resume: () => over.push("resume"), stop: () => over.push("stop") }), true);
  return { f, over };
}

test("each scene brings its cast to this player alone, and puts the player back beside Marika", t => {
  for (const [name, stage, cast, reached] of [
    ["crows", STAGE.HEAD, ["Crow", "Crow", "Crow", "Crow", "Crow", "Marika"], STAGE.CROWS],
    ["pete", STAGE.PETE, ["Marika", "Postie Pete"], STAGE.SEEDS],
    ["cat", STAGE.REWARDS, ["Ghost Cat", "Marika"], STAGE.REUNITED],
  ]) {
    const { f, over } = openScene(t, name, stage);
    tick(4);
    const actors = [...core.World.getNpcs()].filter(npc => npc?.isRegistered() && npc.__questSceneOwner === f.player);
    assert.deepEqual(inAnyOrder(actors.map(npc => npc.getDefinition().getName())), cast, name);
    assert.ok(f.player.getPrivateArea(), name);
    for (let n = 0; n < 40 && !over.length; n++) tick();
    assert.deepEqual(over, ["resume"], name);
    let back = false;
    Cutscene.leave(f.player, () => { back = true; });
    tick(8);
    assert.equal(back, true, name);
    assert.equal(Cutscene.active(f.player), false, name);
    assert.ok(f.player.getLocation().equals(new core.Location(3044, 3296, 0)), name);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
    assert.equal(state(f).stage, reached, name);
  }
});

test("every way out of a scene leaves the player beside Marika, or at their respawn, and lets them go", t => {
  const respawn = new core.Location(3221, 3219, 0), home = new core.Location(3044, 3296, 0);
  const ways = {
    logout: f => PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
    kick: f => { for (const left of ["emitPlayerDisconnect", "emitPlayerLogout"]) PM[left]({ player: f.player, username: f.player.getUsername() }); },
    death: f => { f.player.needsPlacement = false; f.player.moveTo(respawn); core.AreaManager.process(f.player); },
  };
  const ticks = [0, 1, 2, 3, 6, 13], stages = { crows: STAGE.HEAD, pete: STAGE.PETE, cat: STAGE.REWARDS };
  const open = (way, at) => Object.entries(stages).map(([name, stage]) => ({ way, at, label: `${name}, ${way} at ${at}`, f: openScene(t, name, stage).f }));
  const free = ({ way, label, f }) => {
    assert.equal(Cutscene.active(f.player), false, label);
    assert.ok(f.player.getLocation().equals(way === "death" ? respawn : home), label + ": " + f.player.getLocation());
    assert.equal(f.player.getPrivateArea(), null, label);
    assert.equal([...core.World.getNpcs()].filter(npc => npc?.isRegistered() && npc.__questSceneOwner === f.player).length, 0, label);
    if (way !== "logout" && way !== "kick") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, label);
  };
  // Every player leaves their own scene at their own tick, all of them side by side.
  const scenes = ticks.flatMap(at => Object.keys(ways).flatMap(way => open(way, at)));
  for (let now = 0; now <= ticks.at(-1); now++) {
    for (const { way, at, f } of scenes) if (at === now) ways[way](f);
    tick();
  }
  tick(30);
  scenes.forEach(free);
  // The event's end is everyone's.
  for (const at of ticks) {
    const closed = open("the event's end", at);
    tick(at);
    setWindow(PM, EVENT, false);
    setWindow(PM, EVENT, true);
    tick(30);
    closed.forEach(free);
  }
});

test("the walk back to Marika goes on to her words only beside her", t => {
  const [x, y] = data.affix.walkTo, from = new core.Location(x, y - 4, 0);
  for (const stopped of [false, true]) {
    const f = fixture(t, { stage: STAGE.HEAD }, from), ended = [];
    Actors.lead(PM.createApi("HalloweenWalk"), f.player, [x, y], () => ended.push("there"), () => ended.push("strayed"));
    for (let n = 0; n < 12; n++) {
      tick();
      if (stopped && n === 1) f.player.getMovementQueue().reset();
      walk(f);
    }
    assert.deepEqual(ended, [stopped ? "strayed" : "there"]);
    assert.equal(f.player.getLocation().equals(new core.Location(x, y, 0)), !stopped);
  }
});

test("closing the chat ends a scene, and Marika tells it again", async t => {
  const f = fixture(t, { stage: STAGE.HEAD, harvested: ALL, head: 1 }, new core.Location(3044, 3296, 0));
  f.player.setAttribute("gnome-restaurant:tutorial-aluft", 1);
  const spoken = () => { const current = f.player.getDialogueManager().getCurrent(); return current ? boxText(current) : ""; };
  await talk(f, () => f.player.getPrivateArea() && spoken());
  assert.equal(Cutscene.active(f.player), true);
  f.player.getPacketSender().sendInterfaceRemoval();
  core.AreaManager.process(f.player);
  tick(8);
  walk(f);
  assert.equal(Cutscene.active(f.player), false);
  assert.ok(f.player.getLocation().equals(new core.Location(3044, 3296, 0)));
  assert.ok(state(f).stage < STAGE.SEEDS);
  const told = await talk(f);
  assert.equal(state(f).stage, STAGE.PLANTING, told.slice(-3).join(" / "));
  assert.ok(told.some(text => text.includes("Gianne Aluft's Gnome restaurant")), "a player the Gnome Restaurant has trained");
});

test("what the player hears of the cat depends on their sound and on what they wear", async t => {
  const f = fixture(t, { stage: STAGE.REWARDS, harvested: ALL, planted: ALL, head: 1 }), sender = f.player.getPacketSender();
  const audio = f.player.getAudioSettings(), effects = audio[169];
  await talk(f);
  audio[169] = 0;
  const silent = await choose(f, 1);
  assert.ok(silent.includes("Do you have a mute spell on?"), silent.join(" / "));
  audio[169] = effects;
  sender.sendInterfaceRemoval();
  assert.equal(state(f).stage, STAGE.REWARDS);

  const { Equipment, ItemIdentifiers } = core, CATSPEAK = 4677;
  for (const [legs, cat] of [[null, "MeoOooOoOoOooooOo."], [ItemIdentifiers.MORYTANIA_LEGS_4, "Marika!"]]) {
    const g = fixture(t, { stage: STAGE.REWARDS, harvested: ALL, planted: ALL, head: 1 }), worn = g.player.getEquipment();
    worn.setItem(Equipment.AMULET_SLOT, new core.Item(CATSPEAK, 1));
    if (legs) worn.setItem(Equipment.LEG_SLOT, new core.Item(legs, 1));
    await talk(g);
    const heard = await choose(g, 1);
    assert.ok(heard.includes(cat), heard.join(" / "));
  }
});

test("the seasonal actors have examine texts", t => {
  const f = fixture(t), read = [];
  t.mock.method(f.player.getPacketSender(), "sendTypedMessage", (type, text) => { read.push(text); return f.player.getPacketSender(); });
  for (const [symbol, text] of Object.entries(data.examines)) {
    const event = { player: f.player, npcId: core.CacheDefinitions.getNpcId(symbol), handled: false };
    PM.emitCustomEvent("world:npc-examine", event);
    assert.equal(event.handled, true, symbol);
    assert.equal(read.at(-1), text);
  }
});
