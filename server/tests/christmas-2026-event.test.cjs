// 2026 Christmas event (A Change of Claus): the calendar, the scene's lifecycle and the whole event through real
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
const { unlockLine, unlockLines } = require("./helpers/holiday-unlock-lines.cjs");
const Progress = require("../plugins/world/seasonal/Progress.ChangeOfClaus");
const Scene = require("../plugins/world/seasonal/Scene.ChangeOfClaus");
const Actors = require("../plugins/world/seasonal/Actors.ChangeOfClaus");
const Cutscene = require("../plugins/world/seasonal/Cutscene.ChangeOfClaus");
const Pause = require("../plugins/world/seasonal/Pause.ChangeOfClaus");
const archive = require("../plugins/world/seasonal/data/christmas-2026-archive.json");
const data = require("../plugins/world/seasonal/data/christmas-2026-scene.json");

const { STAGE } = Progress;
const JOLLY = 564390;
const DAY = 86400;
let core, index = 7700, lifetime = DAY;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  // Play time is owned by PlayerOnlineTimer; answer it deterministically here.
  PM.createApi("ChristmasTest").onCustomEvent("player:lifetime-seconds", request => { request.seconds = lifetime; });
  setWindow(PM, "christmas-2026", true);
});
after(() => PM.emitServerShutdown({}));

const id = symbol => core.CacheDefinitions.getObjId(symbol);
const state = f => Progress.read(f.player);
const holds = (f, symbol) => f.player.getInventory().getAmount(id(symbol));
const varbit = (f, symbol) => f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(symbol));
/** Map originals and runtime objects standing on a tile. */
function tileObjects(x, y) {
  return [...(core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? []), ...core.ObjectManager.objectsAt(new core.Location(x, y, 0))]
    .filter(object => object.getLocation().getX() === x && object.getLocation().getY() === y);
}
const tick = (count = 1) => { for (let n = 0; n < count; n++) core.TaskManager.process(); };

function fixture(t, progress = {}, at = new core.Location(3214, 3434, 0)) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername("xmas26qa" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(at);
  player.needsPlacement = false;
  player.setAttribute(Progress.PROGRESS_ATTRIBUTE, { ...Progress.initial(), ...progress });
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  t.mock.method(player.getPacketSender(), "sendMessage", message => { messages.push(String(message)); return player.getPacketSender(); });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  PM.emitCustomEvent(Progress.CHANGED, { player });
  return { player, connection, messages };
}
/** Leaves `free` inventory slots. */
function fill(f, free) {
  while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().addItem(new core.Item(1511, 1));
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
/** Continues the open conversation to its end and returns the words of every box. */
async function converse(f) {
  const words = [];
  for (let step = 0; step < 80; step++) {
    tick(2);
    seeNearbyNpcs(f.player);
    const current = f.player.getDialogueManager().getCurrent();
    if (Pause.active(f.player)) continue;
    if (!current) return words;
    assert.equal(MultiChatboxPrompt.getPending(f.player), null, "this event asks no questions");
    words.push(boxText(f, current));
    await next(f);
  }
  assert.fail("the conversation did not finish: " + words.slice(-4).join(" / "));
}
/** Continues the box on screen. */
async function next(f) {
  const sender = f.player.getPacketSender(), group = [231, 217, 193, 229, 11].find(value => sender.isChatboxInterface(value));
  assert.ok(group, "a box is open");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}
function boxText(f, current) {
  const text = current.getText?.() ?? current.text ?? current.lines ?? "";
  return (Array.isArray(text) ? text.join(" ") : String(text)).replace(/<br>/g, " ").replace(/\s+/g, " ");
}
function address(f, role) {
  const npc = Actors.get(role), at = npc.getLocation();
  f.player.setLocation(new core.Location(at.getX(), at.getY() - 1, 0));
  assert.ok(npc.getCurrentDefinition(f.player), role + " is there for this player");
  assert.ok(PM.emitNpcInteraction({ player: f.player, npc, clickType: 1, option: 1 }), "Talk-to " + role + " was handled");
}
async function talk(f, role) {
  address(f, role);
  return converse(f);
}
async function use(f, symbol, role) {
  put(f, symbol, role);
  return converse(f);
}
function put(f, symbol, role) {
  const target = Actors.get(role), slot = f.player.getInventory().getSlotForItemId(id(symbol));
  const event = { player: f.player, target, definition: target.getCurrentDefinition(f.player), npcId: target.getId(), targetIndex: target.getIndex(),
    item: f.player.getInventory().get(slot), itemId: id(symbol), slot, interfaceId: 149, handled: false };
  PM.emitItemOnNpc(event);
}
function placed(symbol) {
  const row = archive.objects.find(object => object.symbol === symbol);
  return core.ObjectManager.objectsAt(new core.Location(row.x, row.y, row.z)).find(object => Scene.symbolOf(object) === symbol);
}
async function click(f, symbol) {
  press(f, symbol);
  return converse(f);
}
function press(f, symbol) {
  const object = placed(symbol), at = object.getLocation();
  f.player.setLocation(new core.Location(at.getX(), at.getY() - 1, 0));
  assert.ok(PM.emitObjectInteraction({ player: f.player, object, objectId: object.getId(), clickType: 1, option: "Interact",
    location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false }), symbol + " was handled");
}
async function enterCode(f, code) {
  const action = f.player.getEnteredAmountAction();
  assert.ok(action, "the lock waits for a code");
  action.execute(code);
  return converse(f);
}

test("Christmas 2026 runs this event and no longer the 2025 one", () => {
  const events = require("../plugins/world/data/events.json");
  const running = time => events.filter(row => row.enabled && row.windows.some(window => Date.parse(window.start) <= time && time < Date.parse(window.end))).map(row => row.key);
  assert.deepEqual(running(Date.parse("2026-12-15T12:00:00Z")), []);
  assert.deepEqual(running(Date.parse("2026-12-25T12:00:00Z")), ["christmas-2026"]);
  assert.deepEqual(running(Date.parse("2027-01-12T12:00:00Z")), ["christmas-2026"]);
  assert.deepEqual(running(Date.parse("2027-01-14T12:00:00Z")), []);
  assert.deepEqual(running(Date.parse("2025-12-25T12:00:00Z")), ["christmas-2025"]);
});

test("the lock's code spells JOLLY on the event's own dials", () => {
  const cache = core.CacheDefinitions, dataset = cache.getDbRow(data.lock.datasetId);
  const dials = dataset.column(cache.getDbColumn(dataset.tableId, "values"));
  const spelled = data.lock.digits.map((digit, dial) => {
    const row = cache.getDbRow(dials[dial]);
    return row.column(cache.getDbColumn(row.tableId, "string_value"))[digit];
  });
  assert.equal(spelled.join(""), data.lock.code);
  assert.equal(data.lock.code, "JOLLY");
});

test("closing the window takes the snow, NPCs, boxes, food and cache types away again", () => {
  const cache = core.CacheDefinitions;
  // A pile of snow by the south gate, on the event's own map.
  const snow = () => tileObjects(3205, 3412).some(object => cache.getObject(object.getId()).name === "Snow");
  const food = () => core.World.getItems().filter(item => item.isStaticSpawn() && !item.isPendingRemoval()
    && item.getItem().getId() === id("xmas26_chocchip_crunchies")).length;
  const npcs = () => [...core.World.getNpcs()].filter(npc => npc && data.actors.some(row => npc.getId() === cache.getArchivedId("christmas-2026", "npc", row.symbol))).length;
  assert.equal(Scene.active(), true);
  assert.equal(npcs(), data.actors.length);
  assert.equal(food(), 4);
  assert.ok(snow());
  const varbitName = "xmas26_main";
  assert.ok(cache.getVarbitId(varbitName) !== null);
  const box = archive.objects.find(row => row.symbol === "xmas26_present_box_multi");
  setWindow(PM, "christmas-2026", false);
  try {
    assert.equal(Scene.active(), false);
    assert.equal(cache.getArchivedId("christmas-2026", "npc", "xmas26_child_1"), null);
    assert.equal(cache.getVarbitId(varbitName), null);
    assert.equal(food(), 0);
    assert.equal(core.ObjectManager.objectsAt(new core.Location(box.x, box.y, 0)).length, 0);
    assert.ok(!snow());
    // The rewards are ordinary items: they outlast the event.
    assert.equal(core.ItemDefinition.forId(id("xmas26_wrapping_paper")).getName(), "Wrapping paper");
  } finally {
    setWindow(PM, "christmas-2026", true);
  }
  assert.ok(snow());
  assert.equal(npcs(), data.actors.length);
  assert.equal(food(), 4);
});

test("the whole event runs through its own dialogue, once per account", async t => {
  lifetime = DAY;
  const f = fixture(t);
  assert.match((await click(f, "xmas26_decoration_box_multi_1"))[0], /leave these boxes alone/);
  assert.equal(state(f).stage, STAGE.NEW);
  const opening = await talk(f, "start");
  assert.match(opening[0], /only heard of you in stories/);
  assert.equal(state(f).stage, STAGE.DECORATING);
  assert.match((await talk(f, "start"))[1], /harder to reach decorations/);

  assert.deepEqual(await click(f, "xmas26_decoration_box_multi_3_2"), ["You set up the decorations."]);
  assert.equal(varbit(f, "xmas26_decoration_3"), 1);
  assert.ok(!Actors.get("start").getCurrentDefinition(f.player), "Anti-Santa leaves the palace gate");
  assert.match((await talk(f, "decorating"))[1], /some on the ground for you to set up still/);
  await click(f, "xmas26_decoration_box_multi_1");
  await click(f, "xmas26_decoration_box_multi_2");
  assert.match((await click(f, "xmas26_decoration_box_multi_4"))[1], /that's all the decorations/);
  assert.equal(state(f).stage, STAGE.DECORATED);

  const letter = await talk(f, "decorating");
  assert.ok(letter.some(words => words.includes("a letter falls from the sky")));
  assert.ok(!letter.some(words => words.includes("enough space")));
  assert.equal(holds(f, "xmas26_santas_letter"), 1);

  await click(f, "xmas26_present_box_multi");
  await enterCode(f, 111110);
  assert.equal(f.messages.at(-1), "That didn't seem to work.");
  assert.equal(state(f).stage, STAGE.LETTER);
  await click(f, "xmas26_present_box_multi");
  assert.deepEqual(await enterCode(f, JOLLY), ["You take some presents from the box."]);
  for (const n of [1, 2, 3]) assert.equal(holds(f, "xmas26_present_" + n), 1);
  assert.match((await click(f, "xmas26_present_box_multi"))[0], /taken all of the presents/);

  assert.match((await talk(f, "angela"))[0], /can't wait for Santa/);
  assert.match((await talk(f, "felix"))[1], /Yay! Thank you, Santa!/);
  assert.equal(holds(f, "xmas26_present_1"), 0);
  assert.match((await talk(f, "felix"))[1], /toy dog/);
  // Madeline's is the yellow one: the wrong colour is no present for her.
  await use(f, "xmas26_present_3", "madeline");
  assert.equal(holds(f, "xmas26_present_3"), 1);
  await use(f, "xmas26_present_2", "madeline");
  const last = await talk(f, "roland");
  assert.match(last.at(-1), /I should see how Anti-Santa is getting on/);
  assert.ok(f.messages.includes("You have handed out all of the presents. You should find Anti-Santa."));
  assert.equal(state(f).stage, STAGE.DELIVERED);

  assert.ok((await talk(f, "angelaMoo")).some(words => words.includes("Moo! Hahahaha! Moo!")));
  const before = [Actors.get("house").getLocation().getX(), Actors.get("house").getLocation().getY() - 1];
  const house = Actors.get("house");
  f.player.setLocation(new core.Location(before[0], before[1], 0));
  PM.emitNpcInteraction({ player: f.player, npc: house, clickType: 1, option: 1 });
  let watched = false;
  for (let n = 0; n < 200; n++) {
    tick();
    if (state(f).stage !== STAGE.DELIVERED) break;
    seeNearbyNpcs(f.player);
    if (Cutscene.active(f.player)) { watched ||= !!f.player.getPrivateArea(); continue; }
    const sender = f.player.getPacketSender(), group = [231, 217].find(value => sender.isChatboxInterface(value));
    if (group) { await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]); f.connection.processTurnPackets(); }
  }
  assert.ok(watched, "the invasion plays in its own copy of the map");
  assert.equal(state(f).stage, STAGE.INVASION);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], before, "the player is back in the house");
  assert.match((await converse(f)).at(-1), /sprinted off to the square/);

  const plea = await talk(f, "icefiend");
  assert.ok(plea.some(words => words.includes("magic dust")) && plea.some(words => words.includes("at least a year")));
  assert.equal(holds(f, "xmas26_magic_dust"), 1);
  assert.match((await talk(f, "icefiend"))[0], /Gahaha!/);
  assert.match((await talk(f, "square"))[1], /Sprinkle the dust/);
  assert.match((await use(f, "xmas26_magic_dust", "icefiend"))[0], /Wait! No, no, no, no!/);
  assert.ok(!Actors.get("icefiend").getCurrentDefinition(f.player), "the Icefiend is gone for this player");
  await use(f, "xmas26_magic_dust", "crab");
  assert.ok((await use(f, "xmas26_magic_dust", "spider")).some(words => words.includes("Retreat! Retreat!")));
  assert.equal(state(f).stage, STAGE.RETREAT);

  await talk(f, "start");
  assert.equal(state(f).stage, STAGE.COMPLETE);
  for (const symbol of data.rewards.items) assert.equal(holds(f, symbol), 1, symbol);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 2, symbol);
  tick(3);
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("eventscroll"));
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.match((await talk(f, "start"))[1], /Don't expect this from me next year/);
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 2, symbol + " only once");
});

test("a full inventory never loses the letter, the presents, the dust or the rewards", async t => {
  lifetime = DAY;
  const f = fixture(t, { stage: STAGE.DECORATED, decorations: 15 });
  fill(f, 0);
  assert.match((await talk(f, "decorating")).at(-1), /You don't seem to have enough space/);
  assert.equal(state(f).stage, STAGE.LETTER);
  assert.match((await talk(f, "decorating")).at(-1), /You don't seem to have enough space to hold it right now though/);
  f.player.getInventory().deleteAtSlot(0, 1);
  await talk(f, "decorating");
  assert.equal(holds(f, "xmas26_santas_letter"), 1);
  // The letter goes as the box opens, so its slot takes one present.
  await click(f, "xmas26_present_box_multi");
  assert.deepEqual(await enterCode(f, JOLLY), ["You do not have enough space to take more presents."]);
  assert.equal(holds(f, "xmas26_present_1"), 1);
  assert.equal(holds(f, "xmas26_present_2"), 0);
  await click(f, "xmas26_present_box_multi");
  assert.equal(holds(f, "xmas26_present_1"), 1, "a carried present is not given again");

  const g = fixture(t, { stage: STAGE.INVASION, decorations: 15, delivered: 7 });
  fill(g, 0);
  assert.match((await talk(g, "square")).at(-1), /Come back to me when you've made some space/);
  assert.equal(state(g).briefed, true);
  g.player.getInventory().deleteAtSlot(0, 1);
  await talk(g, "square");
  assert.equal(holds(g, "xmas26_magic_dust"), 1);

  const h = fixture(t, { stage: STAGE.RETREAT, decorations: 15, delivered: 7, dusted: 7, briefed: true });
  fill(h, 4);
  assert.match((await talk(h, "start")).at(-1), /7<\/col> more free inventory slots/);
  assert.equal(state(h).stage, STAGE.RETREAT);
  assert.equal(h.player.getInventory().getFreeSlots(), 4, "nothing is given in part");
});

test("a new account finishes without the tradeable rewards and collects them after 24 hours", async t => {
  lifetime = 2.5 * 3600;
  const f = fixture(t, { stage: STAGE.RETREAT, decorations: 15, delivered: 7, dusted: 7, briefed: true });
  assert.match((await talk(f, "start")).at(-1), /play for 22 more hours/);
  assert.equal(state(f).stage, STAGE.COMPLETE);
  assert.equal(holds(f, "xmas26_wrapping_paper"), 1);
  assert.equal(holds(f, "cert_santa_hat"), 0);
  tick(3);
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("eventscroll"));
  f.player.getPacketSender().sendInterfaceRemoval();
  lifetime = DAY;
  fill(f, 2);
  assert.match((await talk(f, "start")).at(-1), /6<\/col> more free inventory slots/);
  f.player.getInventory().resetItems();
  assert.ok((await talk(f, "start")).includes("Here, take these..."));
  for (const symbol of data.rewards.tradeables) assert.equal(holds(f, symbol), 2, symbol);
  assert.ok(!(await talk(f, "start")).includes("Here, take these..."));
  assert.equal(holds(f, "cert_santa_hat"), 2);
});

test("the dust does nothing before Anti-Santa has explained it", async t => {
  const f = fixture(t, { stage: STAGE.INVASION, decorations: 15, delivered: 7 });
  f.player.getInventory().addItem(new core.Item(id("xmas26_magic_dust"), 1));
  await use(f, "xmas26_magic_dust", "spider");
  assert.equal(state(f).dusted, 0);
  assert.ok(Actors.get("spider").getCurrentDefinition(f.player));
});

test("logging out during the invasion saves the player in the house and plays it again", async t => {
  const f = fixture(t, { stage: STAGE.DELIVERED, decorations: 15, delivered: 7 }, new core.Location(3238, 3412, 0));
  let continued = false;
  assert.equal(Cutscene.start({ core, spawnNpc: PM.createApi("ChristmasTest").spawnNpc, removeNpc: PM.createApi("ChristmasTest").removeNpc }, f.player, () => { continued = true; }), true);
  tick(4);
  assert.ok(f.player.getPrivateArea());
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3238, 3412]);
  assert.equal(continued, false);
  assert.equal(state(f).stage, STAGE.DELIVERED);
  assert.equal(Cutscene.active(f.player), false);
});

/** What the player sees of a step: the fades, the minimap and the box that ends it, by the tick after the click. */
function watch(t, f) {
  const sender = f.player.getPacketSender(), seen = [];
  let now = 0;
  const note = text => seen.push(now + " " + text);
  const { mountSubInterface: mount, sendVarbit: varbitOf } = sender;
  t.mock.method(sender, "mountSubInterface", (uid, group, type, options) => {
    const [script] = options?.postScripts ?? [];
    if (script?.scriptId === 948) note(script.args[1] === 255 ? "fade out" : "fade in");
    return mount.call(sender, uid, group, type, options);
  });
  t.mock.method(sender, "sendVarbit", (varbit, value) => { if (varbit === 6719) note("minimap " + value); return varbitOf.call(sender, varbit, value); });
  const boxed = () => { const current = f.player.getDialogueManager().getCurrent(); return current ? boxText(f, current) : ""; };
  return { seen, note, run(ticks, each = () => {}) {
    let shown = boxed();
    for (let n = 0; n < ticks; n++) {
      now++;
      tick();
      const text = boxed();
      if (text && text !== shown) note(text);
      shown = text;
      each();
    }
    return seen;
  } };
}

test("a decoration box goes up behind a fade with the minimap dark, and the message comes two ticks later", async t => {
  const f = fixture(t, { stage: STAGE.DECORATING }), other = fixture(t, { stage: STAGE.DECORATING }), w = watch(t, f);
  press(f, "xmas26_decoration_box_multi_1");
  assert.equal(varbit(f, "xmas26_decoration_1"), 0, "not before the screen is dark");
  press(f, "xmas26_decoration_box_multi_1");
  press(f, "xmas26_decoration_box_multi_2");
  assert.deepEqual([...Actors.get("start").getCurrentDefinition(f.player).getActions()][0], "Talk-to");
  PM.emitNpcInteraction({ player: f.player, npc: Actors.get("start"), clickType: 1, option: 1 });
  let up = 0;
  w.run(6, () => { if (!up && varbit(f, "xmas26_decoration_1")) { up = 1; w.note("box up"); assert.ok(Actors.get("decorating").getCurrentDefinition(f.player)); } });
  assert.deepEqual(w.seen, ["0 fade out", "1 minimap 2", "2 minimap 0", "2 fade in", "2 box up", "4 You set up the decorations."]);
  assert.equal(state(f).decorations, 1, "the clicks in between did nothing");
  assert.equal(state(other).decorations, 0);
  await converse(f);
  assert.equal(Pause.active(f.player), false);
  assert.deepEqual(await click(f, "xmas26_decoration_box_multi_2"), ["You set up the decorations."]);
});

test("the present box opens behind a fade: the letter goes with the code, the presents come with the message", async t => {
  const f = fixture(t, { stage: STAGE.LETTER, decorations: 15 }), w = watch(t, f);
  for (let n = 0; n < 2; n++) f.player.getInventory().addItem(new core.Item(id("xmas26_santas_letter"), 1));
  await click(f, "xmas26_present_box_multi");
  w.seen.length = 0;
  f.player.getEnteredAmountAction().execute(JOLLY);
  assert.equal(holds(f, "xmas26_santas_letter"), 0);
  assert.equal(state(f).stage, STAGE.LETTER);
  let open = false;
  w.run(5, () => {
    if (!open && state(f).stage === STAGE.PRESENTS) { open = true; w.note("open"); assert.equal(holds(f, "xmas26_present_1"), 0); }
  });
  assert.deepEqual(w.seen, ["0 fade out", "2 fade in", "2 open", "4 You take some presents from the box."]);
  assert.equal(holds(f, "xmas26_present_1"), 1);
  assert.ok(Actors.get("presentsBox").getCurrentDefinition(f.player));
});

test("the dust fells a minion among stars, which goes two ticks later, and the last takes the dust along", async t => {
  const f = fixture(t, { stage: STAGE.INVASION, decorations: 15, delivered: 7, briefed: true });
  f.player.getInventory().addItem(new core.Item(id("xmas26_magic_dust"), 1));
  const sparkle = core.CacheDefinitions.getSpotanimId("gublinch_snow_spell");
  // pyrefiend_death, spider_update_death and horror_crab_hide; the player's own is human_pickpocket.
  const falls = { icefiend: 1580, spider: 5329, crab: 1314 }, SPRINKLE = 881, moves = [], sender = f.player.getPacketSender();
  t.mock.method(f.player, "performAnimation", animation => moves.push(["player", animation.getId()]));
  t.mock.method(sender, "sendNpcSpotAnimationSpecific", (npc, graphic) => { moves.push([Actors.role(npc), "stars " + graphic.getId()]); return sender; });
  t.mock.method(sender, "sendNpcAnimationSpecific", (npc, animation) => { moves.push([Actors.role(npc), animation.getId()]); return sender; });
  // Somebody else at the same step, whose minions all stay.
  const other = fixture(t, { stage: STAGE.INVASION, decorations: 15, delivered: 7, briefed: true });
  for (const method of ["sendNpcSpotAnimationSpecific", "sendNpcAnimationSpecific"]) t.mock.method(other.player.getPacketSender(), method, () => assert.fail("the dust is not theirs"));
  const theirs = npc => { const { animation, graphics } = other.player.getSession().createNpcView(npc); return { animation, graphics }; };
  for (const [index, role] of ["icefiend", "spider", "crab"].entries()) {
    const npc = Actors.get(role), before = theirs(npc);
    moves.length = 0;
    put(f, "xmas26_magic_dust", role);
    assert.deepEqual(moves, [], "the minion still speaks");
    await next(f);
    const played = [["player", SPRINKLE], [role, "stars " + sparkle], [role, falls[role]]];
    assert.deepEqual(moves, played);
    put(f, "xmas26_magic_dust", role);
    const w = watch(t, f);
    let gone = false;
    w.run(4, () => { if (!gone && !npc.getCurrentDefinition(f.player)) { gone = true; w.note("gone " + holds(f, "xmas26_magic_dust")); } });
    assert.deepEqual(w.seen.sort(), index < 2 ? ["2 gone 1"] : ["2 From the distance you hear shouting.", "2 gone 0"]);
    assert.deepEqual(moves, played, "a second pinch meanwhile does nothing");
    assert.deepEqual(theirs(npc), before, "nobody else sees any of it");
    assert.ok(npc.getCurrentDefinition(other.player), "and it still stands there for them");
  }
  await converse(f);
  assert.equal(state(f).stage, STAGE.RETREAT);
  assert.equal(f.messages.at(-1), "The minions retreat! You should return to Anti-Santa.");
  assert.ok(Actors.get("start").getCurrentDefinition(f.player), "Anti-Santa waits by the palace gate");
  assert.ok(!Actors.get("square").getCurrentDefinition(f.player));
});

test("leaving in the middle of a step still does it, once, and lets the player go", async t => {
  const steps = {
    box: { from: { stage: STAGE.DECORATING }, begin: f => press(f, "xmas26_decoration_box_multi_1"), done: f => state(f).decorations === 1 },
    presents: { from: { stage: STAGE.LETTER, decorations: 15 }, begin: async f => { await click(f, "xmas26_present_box_multi"); f.player.getEnteredAmountAction().execute(JOLLY); },
      done: f => state(f).stage === STAGE.PRESENTS },
    dust: { from: { stage: STAGE.INVASION, decorations: 15, delivered: 7, dusted: 6, briefed: true },
      begin: async f => { f.player.getInventory().addItem(new core.Item(id("xmas26_magic_dust"), 1)); put(f, "xmas26_magic_dust", "icefiend"); await next(f); },
      done: f => state(f).stage === STAGE.RETREAT && holds(f, "xmas26_magic_dust") === 0 },
  };
  const leave = {
    logout: f => PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
    death: f => PM.emitCustomEvent("player:died", { player: f.player }),
    "the event closing": () => setWindow(PM, "christmas-2026", false),
  };
  for (const [step, { from, begin, done }] of Object.entries(steps)) for (const [way, go] of Object.entries(leave)) for (const ticks of [0, 1, 3]) {
    if (step === "dust" && ticks === 3) continue; // over by then
    const f = fixture(t, from), name = `${step}, ${way} after ${ticks}`;
    await begin(f);
    tick(ticks);
    assert.equal(Pause.active(f.player), true, name);
    try {
      go(f);
      assert.equal(Pause.active(f.player), false, name);
      assert.equal(done(f), true, name);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
      const after = JSON.stringify(state(f));
      tick(6);
      assert.equal(JSON.stringify(state(f)), after, name + ": nothing more happens");
      assert.equal(holds(f, "xmas26_present_1"), 0, name);
    } finally {
      setWindow(PM, "christmas-2026", true);
    }
  }
});

test("the invasion is live's three shots with its cast, and gives the player their view back", async t => {
  const f = fixture(t, { stage: STAGE.DELIVERED, decorations: 15, delivered: 7 }, new core.Location(3238, 3410, 0));
  const sender = f.player.getPacketSender(), w = watch(t, f), cameras = [], view = f.player.getNpcViewDistance();
  let now = 0, over = false;
  const where = (x, y) => { const spot = f.player.getPrivateArea().toSource(new core.Location(x, y, 0)); return [spot.getX(), spot.getY()]; };
  t.mock.method(sender, "sendCameraMoveTo", (x, y, height, rates) => { cameras.push([now, "from", ...where(x, y), height, rates.rate]); return sender; });
  t.mock.method(sender, "sendCameraLookAt", (x, y, height) => { cameras.push([now, "at", ...where(x, y), height]); return sender; });
  const api = PM.createApi("ChristmasTest");
  assert.equal(Cutscene.start({ core, spawnNpc: api.spawnNpc, removeNpc: api.removeNpc }, f.player, () => { over = true; }), true);
  const cast = () => [...core.World.getNpcs()].filter(npc => npc?.isRegistered() && npc.__questSceneOwner === f.player)
    .map(npc => ({ name: npc.getCurrentDefinition(f.player)?.getName() ?? npc.getDefinition().getName(), at: where(npc.getLocation().getX(), npc.getLocation().getY()), npc }));
  const paths = new Map();
  for (now = 1; now <= 30; now++) {
    w.run(1);
    for (const { npc, at } of cast()) { npc.getMovementQueue().process(); if (!paths.has(npc)) paths.set(npc, [at]); }
    for (const { npc, at } of cast()) paths.get(npc)[now] = at;
    if (now === 10) assert.deepEqual([f.player.isAppearanceHidden(), f.player.getNpcViewDistance() >= data.cutscene.npcViewDistance], [true, true]);
  }
  assert.deepEqual(w.seen.filter(text => !text.includes("minimap")), ["0 fade out", "4 fade in", "24 fade out", "30 fade in"]);
  assert.equal(over, true);
  assert.deepEqual([f.player.isAppearanceHidden(), f.player.getNpcViewDistance()], [false, view]);
  assert.deepEqual(cameras.map(row => row.join(" ")), [
    "2 from 3255 3429 700 232", "2 at 3270 3429 0", "12 from 3279 3429 700 232", "12 at 3260 3429 0",
    "18 from 3246 3428 400 232", "18 at 3270 3428 0", "18 from 3260 3428 400 4", "18 at 3270 3428 0",
  ]);
  assert.equal(paths.size, 8);
  // A client draws 25 tiles around the player: the shots' ground and the whole cast are in it.
  const [px, py] = data.cutscene.player, off = ([x, y]) => Math.max(Math.abs(x - px), Math.abs(y - py));
  for (const path of paths.values()) for (const tile of path.slice(2, 30)) assert.ok(off(tile) <= data.cutscene.npcViewDistance, tile.join());
  for (const { from, lookAt } of data.cutscene.shots) assert.ok(off(from) <= 25 && off(lookAt) <= 25, from.join());
  const starts = [...paths.values()];
  for (const path of starts) {
    assert.deepEqual(path[4], path[2], "they wait until the fade is over");
    assert.notDeepEqual(path[5], path[4], "all set off together");
  }
  // Where the videos' shots show them: tick, then the tile each of the eight stands on, in the data's order.
  for (const [at, tiles] of [
    [12, ["3268,3428", "3269,3434", "3271,3431", "3271,3428", "3272,3428", "3270,3430", "3271,3427", "3271,3424"]],
    [13, ["3267,3428", "3268,3434", "3271,3432", "3271,3428", "3271,3427", "3269,3430", "3270,3427", "3271,3423"]],
    [23, ["3257,3428", "3258,3434", "3263,3434", "3261,3428", "3271,3417", "3259,3430", "3260,3427", "3271,3417"]],
  ]) assert.deepEqual(starts.map(path => path[at].join()), tiles, "tick " + at);
});

test("the start and the end of the event say and show what live does", async t => {
  lifetime = DAY;
  const red = text => `<col=ef1020>${text}</col>`, LINK = "<col=081190>A Change of Claus</col>";
  const g = fixture(t);
  await talk(g, "start");
  assert.deepEqual(g.messages, ["You've started the Christmas event: " + LINK]);
  const DONE = { stage: STAGE.RETREAT, decorations: 15, delivered: 7, dusted: 7, briefed: true };
  const received = ["Wrapping paper", "Pyjama top", "Pyjama bottoms"].map(name => "You've received a holiday item: " + red(name));
  const ending = ["You've completed the Christmas event: " + LINK, red("All current and previous Christmas event rewards have been unlocked at Diango in Draynor village.")];
  const lastYear = ["Jad jumper", "Beer belly sweater", "Christmas dinner", "Lovley jubbly bib"].map(unlockLine);
  const { UNLOCKS, COSMETICS } = require("../plugins/world/seasonal/Rewards.ChristmasDinner");
  const older = UNLOCKS.filter(symbol => !COSMETICS.includes(symbol));
  // The videos' player had all but last year's four; somebody new to Christmas events hears of every earlier item.
  for (const [had, unlocks] of [[older, lastYear], [[...UNLOCKS], []], [[...older, "xmas25_contest_jumper"], lastYear.slice(1)],
    [[], [...lastYear, ...unlockLines(core.CacheDefinitions, older)]]]) {
    const f = fixture(t, DONE), sender = f.player.getPacketSender(), sent = {};
    f.player.setAttribute("holiday-rewards:unlocked", had);
    const part = uid => ["event_title", "event_model", "event_type_model"].find(name => core.CacheDefinitions.getComponentId("eventscroll:" + name) === uid);
    t.mock.method(sender, "sendJingle", jingle => { sent.jingle = jingle; return sender; });
    t.mock.method(sender, "sendInterfaceColour", (uid, colour) => { sent[part(uid)] = colour; return sender; });
    t.mock.method(sender, "sendItemOnInterfaces", (uid, item) => { sent[part(uid)] = item; return sender; });
    await talk(f, "start");
    const music = f.messages.filter(message => message.startsWith("You have unlocked a new music track"));
    assert.deepEqual(f.messages, [...received, ...unlocks, ...music, ...ending]);
    assert.ok(music.at(-1).endsWith("All the Trimmings"));
    tick(3);
    // 862332 packed as RGB555.
    assert.deepEqual(sent, { jingle: 297, event_title: 16 << 10 | 4 << 5 | 6,
      event_model: id("xmas26_sleepy_pyjamas_top"), event_type_model: id("santa_hat") });
  }
});

test("Diango gives this year's and every earlier Christmas event's items back", async t => {
  lifetime = DAY;
  const f = fixture(t, { stage: STAGE.RETREAT, decorations: 15, delivered: 7, dusted: 7, briefed: true });
  await talk(f, "start");
  const unlocked = f.player.getAttribute("holiday-rewards:unlocked");
  for (const symbol of [...data.rewards.items, "xmas25_bib", "xmas25_contest_jumper", "xmas24_dog_mask", "xmas_yoyo"]) assert.ok(unlocked.includes(symbol), symbol);
  const used = { player: f.player, completion: "christmas-2026" };
  PM.emitCustomEvent("events:completed", used);
  assert.equal(used.completed, true);
});

test("the event's items read, eat and stay out of the bank", async t => {
  const f = fixture(t);
  const give = symbol => { f.player.getInventory().addItem(new core.Item(id(symbol), 1)); return f.player.getInventory().getSlotForItemId(id(symbol)); };
  const act = (symbol, option) => {
    const slot = give(symbol), item = f.player.getInventory().get(slot);
    const clickType = core.CacheDefinitions.getItem(id(symbol)).inventoryActions.indexOf(option) + 1;
    return PM.emitItemAction({ player: f.player, interfaceId: 3214, item, itemId: id(symbol), slot, clickType, option, handled: false });
  };
  act("xmas26_present_1", "Read-tag");
  assert.equal(f.messages.at(-1), "To a boy in the south of Varrock.");
  const lines = {}, send = f.player.getPacketSender().sendString;
  f.player.getPacketSender().sendString = function (text, uid) { lines[uid] = text; return send.call(this, text, uid); };
  act("xmas26_santas_letter", "Read");
  assert.equal(f.player.getInterfaceId(), core.CacheDefinitions.getInterfaceId("messagescroll"));
  assert.deepEqual(Array.from({ length: 15 }, (_, index) => lines[core.CacheDefinitions.getComponentId("messagescroll:messcroll" + (index + 1))]),
    ["", "", "", ...data.letter.lines, "", "", "", ""]);
  for (const [symbol, allowed] of [["xmas26_magic_dust", false], ["xmas26_present_2", false], ["xmas26_santas_letter", false], ["xmas26_wrapping_paper", true]]) {
    assert.equal(PM.emitCanBankItem(f.player, new core.Item(id(symbol), 1)) !== false, allowed, symbol);
  }
  const food = require("../plugins/items/data/food.json").foods.find(row => row.name === core.ItemDefinition.forId(id("xmas26_chocchip_crunchies")).getName());
  assert.deepEqual([food.heal, food.eatDelay, food.message], [0, 0, "You eat the festive choc chip crunchies. Yum!"]);
});

test("the event's people and boxes have the Wiki's examine texts", async t => {
  const f = fixture(t), cache = core.CacheDefinitions, seen = [];
  t.mock.method(f.player.getPacketSender(), "sendTypedMessage", (type, text) => { seen.push([type, text]); return f.player.getPacketSender(); });
  const examine = async (kind, symbol) => {
    await f.connection.dispatch([{ type: kind === "npc" ? "examine_npc" : "examine_object", id: cache.getArchivedId("christmas-2026", kind, symbol) }], true);
    return seen.pop();
  };
  const { NPC_EXAMINE, LOC_EXAMINE } = core.ChatType;
  for (const [symbol, text] of [["xmas26_anti_santa_coal_sack", "Destroyer of Christmas, a little warmer than usual."],
    ["xmas26_child_2", "A little girl who looks like she wants a Christmas present."], ["xmas26_child_moo", "A little girl who looks like she wants a Christmas present."],
    ["xmas26_minion_icefiend_cutscene", "A fiendish commander of Anti-Santa's minions."]]) assert.deepEqual(await examine("npc", symbol), [NPC_EXAMINE, text]);
  assert.deepEqual(await examine("loc", "xmas26_decoration_box"), [LOC_EXAMINE, "Filled with Christmas decorations."]);
  assert.deepEqual(await examine("loc", "xmas26_present_box_open"), [LOC_EXAMINE, "Filled with Christmas presents."]);
  for (const kind of ["npc", "loc"]) for (const row of archive.bundle.definitions.filter(row => row.kind === kind)) {
    assert.ok(Object.keys(data.examines[kind]).some(name => row.symbol.startsWith(name)), row.symbol);
  }
});

test("a child gets no parcel that isn't theirs", async t => {
  const f = fixture(t, { stage: STAGE.PRESENTS });
  await talk(f, "felix");
  assert.deepEqual(f.messages, ["You don't have a present for Felix"]);
});

test("the inn's Cosy Cat can be petted while the event runs", t => {
  const f = fixture(t), cat = tileObjects(3201, 3424).find(object => /Cosy Cat/.test(core.CacheDefinitions.getObject(object.getId()).name));
  assert.ok(cat, "the event's map has the cat");
  const at = cat.getLocation();
  assert.ok(PM.emitObjectInteraction({ player: f.player, object: cat, objectId: cat.getId(), clickType: 1, option: "Pet",
    location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false }));
  assert.deepEqual(f.messages.slice(-2), ["You pet the cat...", "He lets out a quiet purr."]);
});

test("a login sends the event's varbits after the archive that defines them", t => {
  const f = fixture(t, { stage: STAGE.LETTER, decorations: 15 }), sender = f.player.getPacketSender(), sent = [];
  const main = core.CacheDefinitions.getVarbitId("xmas26_main");
  t.mock.method(sender, "sendContentData", (_source, sets) => { if (sets.some(set => set.key === "definitionArchives")) sent.push("archive"); return sender; });
  const real = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (varbit, value) => { if (varbit === main) sent.push(value); return real(varbit, value); });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.deepEqual(sent, ["archive", STAGE.LETTER]);
});

test("the food in the children's houses comes back, and the plate in Angela's house stays put", t => {
  const f = fixture(t);
  const at = (x, y) => core.World.getItems().find(item => !item.isPendingRemoval() && item.isStaticSpawn() && item.getPosition().getX() === x && item.getPosition().getY() === y);
  const take = groundItem => {
    const event = { player: f.player, groundItem, source: "pickup", itemId: groundItem.getItem().getId(), amount: 1, discard: 0, allow: true, error: null };
    PM.emitCustomEvent("ground-items:take", event);
    if (event.allow) { core.ItemOnGroundManager.deregister(groundItem); core.ItemOnGroundManager.process(); PM.emitCustomEvent("ground-items:taken", { ...event, credited: 1 }); }
    return event.allow;
  };
  assert.equal(take(at(3236, 3413)), false);
  // Telekinetic Grab asks before it spends its runes.
  const grab = groundItem => { const event = { player: f.player, groundItem, allow: true }; PM.emitCustomEvent("magic:can-telekinetic-grab", event); return event.allow; };
  assert.equal(grab(at(3236, 3413)), false);
  assert.equal(grab(at(3189, 3405)), true);
  assert.equal(take(at(3189, 3405)), true);
  assert.equal(at(3189, 3405), undefined);
  tick(data.supplies.respawn - 1);
  assert.equal(at(3189, 3405), undefined);
  tick(2);
  assert.ok(at(3189, 3405));
});

test("the snow and its going leave every wall along the changed squares as it was", () => {
  const regions = new Set(archive.squares.flatMap(({ region }) =>
    [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => region + (dx << 8) + dy))));
  setWindow(PM, "christmas-2026", false);
  for (const region of regions) core.RegionManager.loadMapFiles((region >> 8) * 64, (region & 255) * 64, false);
  const clips = () => {
    const seen = new Map();
    for (const region of regions) for (let x = 0; x < 64; x++) for (let y = 0; y < 64; y++) for (let z = 0; z < 4; z++) {
      const at = [(region >> 8) * 64 + x, (region & 255) * 64 + y, z];
      seen.set(at.join(","), core.RegionManager.getClipping(...at, null));
    }
    return seen;
  };
  const enters = (x, y, dx, dy) => core.RegionManager.canMove(x, y, x + dx, y + dy, 0, 1, 1, null);
  const native = clips();
  try {
    assert.equal(enters(3264, 3401, -1, 0), false, "Roland's east wall");
    setWindow(PM, "christmas-2026", true);
    assert.equal(enters(3264, 3401, -1, 0), false, "Roland's east wall in the snow");
    assert.equal(enters(3240, 3391, 0, 1), false, "the south wall of the houses in the snow");
    setWindow(PM, "christmas-2026", false);
    const after = clips(), changed = [...native].filter(([at, clip]) => after.get(at) !== clip).map(([at]) => at);
    assert.deepEqual(changed, []);
  } finally {
    setWindow(PM, "christmas-2026", true);
  }
});

test("a fire on a box's tile holds up that box, not the event", () => {
  const row = archive.objects.find(object => object.symbol === "xmas26_decoration_box_multi_2");
  setWindow(PM, "christmas-2026", false);
  const fire = new core.GameObject(26185, new core.Location(row.x, row.y, row.z), row.shape, 0, null);
  core.ObjectManager.register(fire, true);
  try {
    setWindow(PM, "christmas-2026", true);
    assert.equal(Scene.active(), true);
    assert.equal(placed(row.symbol), undefined);
    tick(10);
    assert.equal(placed(row.symbol), undefined, "the fire is still burning");
  } finally {
    core.ObjectManager.deregister(fire, true);
  }
  tick(10);
  assert.ok(placed(row.symbol));
  setWindow(PM, "christmas-2026", false);
  tick(10);
  assert.equal(core.ObjectManager.objectsAt(fire.getLocation()).length, 0);
  setWindow(PM, "christmas-2026", true);
});

test("an official client is sent the objects of the squares it can't load, and has its own back afterwards", t => {
  const { NativeClientMap } = require("../dist/game/collision/NativeClientMap");
  const { NATIVE_CLIENT_ATTRIBUTE } = require("../dist/net/protocol/ClientProtocol");
  const { CacheMaps } = require("../dist/game/cache/CacheMaps");
  // The scene around Varrock Square, and the client's own objects in it: one per tile, plane and layer.
  const base = { x: 3168, y: 3384 }, f = fixture(t, {}, new core.Location(3224, 3434, 0)), other = fixture(t);
  const inScene = ({ x, y }) => x >= base.x && x < base.x + 104 && y >= base.y && y < base.y + 104;
  const layer = shape => shape <= 3 ? 0 : shape <= 8 ? 1 : shape < 22 ? 2 : 3;
  const key = object => { const { x, y, z } = object.getLocation(); return [x, y, z, layer(object.getType())].join(); };
  const own = () => new Map(archive.squares.flatMap(({ region }) => NativeClientMap.objectsOf(region, CacheMaps.getRegion(region).objectData))
    .filter(object => inScene(object.getLocation())).map(object => [key(object), object.getId()]));
  const client = own(), sent = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendObject", object => { client.set(key(object), object.getId()); return sender; });
  t.mock.method(sender, "sendObjectRemoval", object => { client.delete(key(object)); return sender; });
  t.mock.method(other.player.getPacketSender(), "sendObject", object => { sent.push(object); return other.player.getPacketSender(); });
  f.player.setAttribute(NATIVE_CLIENT_ATTRIBUTE, true);
  Object.assign(f.player.getSession(), { hasReplayedScene: true, replayedSceneBaseX: base.x, replayedSceneBaseY: base.y });
  // One whose connection is gone is asked first: it stops nobody else's change.
  const gone = fixture(t);
  gone.player.setAttribute(NATIVE_CLIENT_ATTRIBUTE, true);
  t.mock.method(gone.player.getSession(), "getReplayedSceneBase", () => { throw new Error("socket gone"); });
  t.mock.method(core.World, "getPlayers", () => [gone.player, f.player, other.player]);
  t.mock.method(core.World, "forEachNetworkPlayer", visit => [f.player, other.player].forEach(visit));

  const at = (x, y) => new core.Location(x, y, 0), OAK = [3223, 3434], shownAt = ([x, y]) => client.get([x, y, 0, 2].join());
  const clicked = tile => core.MapObjects.getPrivateArea(f.player, shownAt(tile), at(...tile));
  const nativeOak = shownAt(OAK);
  assert.equal(clicked(OAK), null, "the client's own Oak is not on the snowy map");
  core.ObjectManager.onRegionChange(f.player, base.x, base.y);
  assert.notEqual(shownAt(OAK), nativeOak);
  assert.ok(core.ObjectDefinition.forPlayer(clicked(OAK).getId(), f.player).getInteractions().includes("Chop down"));
  // Everything it can click is there for the server, and everything the server blocks it with is shown.
  const cache = core.CacheDefinitions;
  for (const [place, id] of client) {
    const [x, y, z] = place.split(",").map(Number);
    if (z !== 0 || !cache.getObject(id).actions?.some(Boolean)) continue;
    assert.ok(core.MapObjects.get(id, new core.Location(x, y, z), null), cache.getObject(id).name + " at " + place);
  }
  assert.ok(cache.getObject(shownAt([3206, 3422])).actions.includes("Search"), "the STASH unit, not the snowy bush on its tile");
  let solid = 0;
  for (let x = base.x; x < base.x + 104; x++) for (let y = base.y; y < base.y + 104; y++) for (const object of core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? []) {
    if (!archive.squares.some(({ region }) => region === core.RegionManager.regionIdForTile(x, y)) || object.getPrivateArea() || layer(object.getType()) === 3) continue;
    if (cache.getObject(object.getId()).clipType === 0) continue;
    const stack = core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)).filter(each => key(each) === key(object));
    assert.ok(stack.some(each => each.getId() === client.get(key(object))), cache.getObject(object.getId()).name + " at " + key(object));
    solid++;
  }
  assert.ok(solid > 500);

  // A browser client loads the squares themselves and is sent none of this.
  core.ObjectManager.onRegionChange(other.player, base.x, base.y);
  assert.ok(!sent.some(object => key(object) === [...OAK, 0, 2].join()));

  // The square's change reaches a player who is already looking at it, both ways.
  setWindow(PM, "christmas-2026", false);
  assert.equal(shownAt(OAK), nativeOak);
  const native = own();
  assert.deepEqual([...client].filter(([place, id]) => native.get(place) !== id && place.endsWith(",0,2")), []);
  assert.deepEqual([...native.keys()].filter(place => !client.has(place)), []);
  setWindow(PM, "christmas-2026", true);
  assert.notEqual(shownAt(OAK), nativeOak);
  assert.ok(clicked(OAK));
});

test("a tree felled across the change of map comes back as that map's own", t => {
  const { depleteTree } = require("../plugins/skills/Woodcutting.plugin")._test;
  const f = fixture(t), SNOWY = 55914, NATIVE = 1276, at = [3222, 3421];
  const trees = () => tileObjects(...at).filter(object => object.getType() === 10).map(object => object.getId());
  const fell = () => assert.equal(depleteTree(f.player, tileObjects(...at).find(object => object.getType() === 10), { respawnTicks: 5, stumpId: 1342 }), true);
  assert.deepEqual(trees(), [SNOWY]);
  fell();
  setWindow(PM, "christmas-2026", false);
  assert.deepEqual(trees(), [NATIVE]);
  tick(6);
  assert.deepEqual(trees(), [NATIVE]);
  fell();
  setWindow(PM, "christmas-2026", true);
  tick(6);
  assert.deepEqual(trees(), [SNOWY]);
  // And an ordinary felling still regrows.
  fell();
  assert.ok(!trees().includes(SNOWY));
  tick(6);
  assert.deepEqual(trees(), [SNOWY]);
});

test("dying in the invasion, or as it fades in, leaves the player at their respawn", async t => {
  for (const ticks of [1, 6]) {
    const f = fixture(t, { stage: STAGE.DELIVERED, decorations: 15, delivered: 7 }, new core.Location(3238, 3412, 0));
    let resumed = false;
    assert.equal(Cutscene.start(PM.createApi("ChristmasTestScene"), f.player, () => { resumed = true; }), true);
    tick(ticks);
    f.player.needsPlacement = false;
    // The death task's own last step: back to life at the respawn.
    const respawn = new core.Location(3221, 3219, 0);
    f.player.moveTo(respawn);
    core.AreaManager.process(f.player);
    tick(40);
    assert.equal(Cutscene.active(f.player), false);
    assert.ok(f.player.getLocation().equals(respawn), "still at the respawn after dying " + ticks + " ticks in, not at " + f.player.getLocation());
    assert.equal(resumed, false);
    assert.equal(state(f).stage, STAGE.DELIVERED);
  }
});

test("only the dogs' own den gives A Ruff Situation its clue", t => {
  const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");
  const quest = getRegisteredQuests().find(row => row.key === "a_ruff_situation");
  const inspect = (x, y) => {
    const f = fixture(t, {}, new core.Location(x, y - 1, 0));
    quest.setStage(f.player, 25);
    const shown = object => core.ObjectDefinition.forPlayer(object.getId(), f.player);
    const bed = tileObjects(x, y).find(object => shown(object)?.getName() === "Rough bedding");
    PM.emitObjectInteraction({ player: f.player, object: bed, objectId: bed.getId(), definition: shown(bed), clickType: 1, option: "Inspect", location: { x, y, z: 0 }, handled: false });
    // A box, and what it shows once that is continued.
    if (f.player.getDialogueManager().isActive()) f.player.getDialogueManager().advance();
    return f.player.getAttribute("quest.a_ruff_situation.inspected") ?? 0;
  };
  assert.equal(inspect(3219, 3402), 0);
  assert.equal(inspect(3196, 3382), 0);
  assert.notEqual(inspect(3195, 3416), 0);
});
