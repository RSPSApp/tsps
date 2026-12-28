// Run after `yarn build`: node --test tests/halloween-2024-field.test.cjs
// Marika's field (2024 Halloween event) in the running world: players in it, the packets their client sends, whole World
// ticks. The recording's ticks are those of rsprox.net 1686 (docs/halloween-2024-source.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("halloween-2024-field");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { setWindow } = require("./helpers/event-window.cjs");
const Progress = require("../plugins/world/seasonal/Progress.PumpkinByNumbers");
const Actors = require("../plugins/world/seasonal/Actors.PumpkinByNumbers");
const Cutscene = require("../plugins/world/seasonal/Cutscene.PumpkinByNumbers");
const MapWindow = require("../plugins/world/seasonal/MapWindow.PumpkinByNumbers");
const archive = require("../plugins/world/seasonal/data/halloween-2024-archive.json");

const { STAGE, ALL, PIXELS, COLOURS, MAP, SEEDS } = Progress;
const EVENT = "halloween-2024", HEAD = "hw24_pumpkin_orange_evil", INVENTORY = 149 << 16, FLOATER = (161 << 16) | 18, MENU = 270 << 16;
const EQUIPMENT_STATS = { type: "widget_action", widgetId: (387 << 16) | 1, groupId: 387, childId: 1, buttonNum: 1, simple: true };
const OPTIONS = (219 << 16) | 1, BOXES = [231, 217, 193, 229, 11];
const VARROCK_TAB = 8007;
let core, next = 1;
const failed = [], report = console.error;

before(async () => {
  console.error = (...line) => { if (String(line[0]).startsWith("[tasks]")) failed.push(line.join(" ")); report(...line); };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const x of [3008, 3072]) for (const y of [3200, 3264, 3328]) core.RegionManager.loadMapFiles(x, y);
  core.RegionManager.loadMapFiles(3213, 3424);
  PM.createApi("HalloweenFieldTest").onCustomEvent("player:lifetime-seconds", request => { request.seconds = 86400; });
  setWindow(PM, EVENT, true);
});
after(() => {
  PM.emitServerShutdown({});
  console.error = report;
  assert.deepEqual(failed, [], "no step of the event fails");
});

const id = symbol => core.CacheDefinitions.getObjId(symbol);
const state = f => Progress.read(f.player);
const give = (f, item, amount = 1) => f.player.getInventory().addItem(new core.Item(typeof item === "number" ? item : id(item), amount));
const slotOf = (f, itemId) => f.player.getInventory().getSlotForItemId(itemId);
const tick = (count = 1) => { for (let n = 0; n < count; n++) core.World.process(); };
const at = f => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const pixel = index => "hw24_pixel_" + String(index).padStart(2, "0");
const seedOf = index => COLOURS.findIndex(({ key }) => key === PIXELS[index].right);
const face = npc => {
  const [here, there] = [npc.getLocation(), npc.getPositionToFace()];
  return [Math.sign(there.getX() - here.getX()), Math.sign(there.getY() - here.getY())];
};
const EAST = [1, 0], SOUTH = [0, -1];
const beside = f => Math.max(Math.abs(at(f)[0] - 3043), Math.abs(at(f)[1] - 3296)) <= 1;

/** Somebody in the world, whose packets wait for their turn as a client's do. */
function join(t, progress, [x, y], run = true) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel)), messages = [];
  player.setUsername("hw24field" + next++);
  player.setAttribute("bot-skip-persistence", true);
  player.setAttribute(Progress.PROGRESS_ATTRIBUTE, { ...Progress.initial(), ...progress });
  player.setLocation(new core.Location(x, y, 0));
  assert.equal(core.World.getPlayers().add(player), true);
  player.needsPlacement = false;
  player.setRunning(run);
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  const sender = player.getPacketSender(), scripts = [], sendMessage = sender.sendMessage.bind(sender), sendScript = sender.sendInterfaceScript.bind(sender);
  t.mock.method(sender, "sendMessage", message => { messages.push(String(message)); return sendMessage(message); });
  const sendTypedMessage = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, message, from) => { if (type === core.ChatType.ENGINE) messages.push(`engine: ${message}`); return sendTypedMessage(type, message, from); });
  t.mock.method(sender, "sendInterfaceScript", (script, args, ...rest) => { scripts.push([script, args]); return sendScript(script, args, ...rest); });
  t.after(() => logOut({ player }));
  PM.emitCustomEvent(Progress.CHANGED, { player });
  tick();
  return { player, connection, messages, scripts };
}
function logOut({ player }) {
  if (core.World.getPlayers().get(player.getIndex()) !== player) return;
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  core.World.getPlayers().remove(player);
}
const send = (f, packet) => f.connection.dispatch([packet]);
/** The group in the chatbox: 270 is the "What would you like to …?" menu. */
const chat = f => f.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568)?.groupId;
const walk = (f, [x, y]) => send(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: true });
const clickItem = (f, item, option) => send(f, { type: "inventory_action", widgetId: INVENTORY, slot: slotOf(f, item), itemId: item, option });
const talkTo = (f, npc = Actors.marika()) => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
function place(symbol) {
  const { x, y } = archive.objects.find(row => row.symbol === symbol);
  return { id: core.CacheDefinitions.getLocId(symbol), x, y };
}
const clickObject = (f, symbol) => send(f, { type: "object_option", ...place(symbol), clickType: 1 });
function useOnObject(f, item, symbol) {
  const { id: objectId, x, y } = place(symbol);
  return send(f, { type: "item_on_object", objectId, x, y, itemId: id(item), slot: slotOf(f, id(item)), widgetId: INVENTORY });
}
const pick = (f, row, amount = 1) => send(f, { type: "dialogue_continue", widgetId: MENU | (15 + row), childIndex: amount });
/** The line in the chatbox, "" while there is none. */
function line(f) {
  const box = BOXES.some(group => f.player.getPacketSender().isChatboxInterface(group)), current = box ? f.player.getDialogueManager().getCurrent() : null;
  const text = current?.getText?.() ?? current?.text ?? current?.lines ?? "";
  return (Array.isArray(text) ? text.join(" ") : String(text)).replace(/<br>/g, " ").replace(/\s+/g, " ");
}
const asked = f => MultiChatboxPrompt.getPending(f.player);
async function goOn(f) {
  const group = BOXES.find(value => f.player.getPacketSender().isChatboxInterface(value));
  if (group !== undefined && line(f)) await send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
}
/** Ticks until `done`, reading on whatever is said if `reading`. Returns the ticks it took. */
async function until(f, done, { reading = false, most = 200 } = {}) {
  for (let n = 0; n < most; n++) {
    if (done()) return n;
    if (reading) await goOn(f);
    tick();
  }
  assert.fail(`nothing came of it: at ${at(f)}, stage ${state(f).stage}, "${line(f)}", ${f.messages.at(-1)}`);
}
const closeWindows = f => send(f, { type: "interface_close" });
const openMap = async f => { await clickItem(f, id(MAP), "Look-at"); tick(); };

test("the picture map lies beside the field: its reader walks, harvests and talks with it open, and its button closes it", async t => {
  const f = await join(t, { stage: STAGE.HARVESTING }, [3051, 3292]), sender = f.player.getPacketSender();
  give(f, MAP);
  await openMap(f);
  const mount = sender.getSubInterfaceAt(FLOATER);
  assert.deepEqual([mount?.groupId, mount?.type], [MapWindow.GROUP_ID, 1], "live's slot, as an overlay");
  assert.equal(f.player.busy(), false);

  await walk(f, [3051, 3290]);
  tick(2);
  assert.deepEqual(at(f), [3051, 3290]);
  assert.equal(MapWindow.isOpen(f.player), true, "while walking");
  await clickObject(f, pixel(2));
  await until(f, () => f.messages.includes("You harvest a pumpkin. (1/16)"));
  assert.equal(MapWindow.isOpen(f.player), true, "while harvesting");
  await talkTo(f);
  await until(f, () => line(f));
  assert.equal(MapWindow.isOpen(f.player), true, "while talking");

  // A click on the map closes the chat, live tick 220; its button closes the map alone, tick 237.
  await openMap(f);
  assert.deepEqual([line(f), MapWindow.isOpen(f.player)], ["", true]);
  await send(f, { type: "widget_action", widgetId: MapWindow.CLOSE, groupId: MapWindow.GROUP_ID, childId: MapWindow.CLOSE & 65535, slot: -1, buttonNum: 1 });
  tick();
  assert.equal(MapWindow.isOpen(f.player), false);
  assert.equal(sender.getSubInterfaceAt(FLOATER), undefined);
});

test("the map closes with the event, for a scene, and is not there after a new login", async t => {
  const f = await join(t, { stage: STAGE.HARVESTING }, [3051, 3292]), g = await join(t, { stage: STAGE.PETE, harvested: ALL, head: 1 }, [3044, 3296]);
  for (const one of [f, g]) {
    give(one, MAP);
    await openMap(one);
    assert.equal(MapWindow.isOpen(one.player), true);
  }
  await talkTo(g);
  await until(g, () => Cutscene.active(g.player), { reading: true });
  assert.equal(MapWindow.isOpen(g.player), false, "a scene");
  assert.equal(MapWindow.isOpen(f.player), true, "of somebody else");
  setWindow(PM, EVENT, false);
  try {
    assert.equal(MapWindow.isOpen(f.player), false, "the event's end");
    assert.equal(f.player.getPacketSender().getSubInterfaceAt(FLOATER), undefined);
  } finally { setWindow(PM, EVENT, true); }
  const h = await join(t, { stage: STAGE.HARVESTING }, [3051, 3292]);
  give(h, MAP);
  await openMap(h);
  PM.emitPlayerLogout({ player: h.player, username: h.player.getUsername() });
  core.World.getPlayers().remove(h.player);
  const again = await join(t, state(h), [3051, 3292]);
  give(again, MAP);
  PM.emitPlayerLogin({ player: again.player, username: again.player.getUsername() });
  tick(2);
  assert.equal(MapWindow.isOpen(again.player), false, "a new login");
  await openMap(again);
  assert.equal(MapWindow.isOpen(again.player), true, "which can open it again");
});

test("Marika looks along her field and the dog south, also to somebody who arrives, and turns back after a talk", async t => {
  const marika = Actors.marika(), dog = [...core.World.getNpcs()].find(npc => npc && Actors.part(npc) === "dog");
  assert.deepEqual(face(dog), SOUTH);
  for (const [npc, way] of [[marika, EAST], [dog, SOUTH]]) {
    const direction = npc.getFace().getDirection();
    assert.deepEqual([direction.getX(), direction.getY()], way, "what an arriving client is told");
    const f = await join(t, { stage: STAGE.CARVING, harvested: ALL }, npc === marika ? [3044, 3295] : [3035, 3295]);
    await talkTo(f, npc);
    await until(f, () => npc === dog ? f.messages.length : line(f));
    await walk(f, npc === marika ? [3044, 3300] : [3032, 3292]);
    tick(6);
    assert.equal(npc.getInteractingMobile(), null);
    assert.deepEqual(face(npc), way, "after the talk");
  }
});

test("Marika faces the patch of whoever throws, and her field again after the last throw and the last seed", async t => {
  const marika = Actors.marika(), f = await join(t, { stage: STAGE.HARVESTING, harvested: ALL & ~0b11 }, [3048, 3289]);
  await clickObject(f, pixel(0));
  await until(f, () => f.messages.length);
  tick(30);
  assert.deepEqual(face(marika), [1, -1], "live leaves her so between two throws, for 33 ticks at the longest");
  await clickObject(f, pixel(1));
  await until(f, () => line(f));
  assert.notDeepEqual(face(marika), EAST);
  tick(2);
  assert.deepEqual(face(marika), EAST, "live ticks 456 and 458");

  const g = await join(t, { stage: STAGE.PLANTING, harvested: ALL, planted: ALL & ~1, head: 1 }, [3048, 3289]);
  give(g, SEEDS);
  marika.setPositionToFace(new core.Location(3043, 3300, 0));
  await clickObject(g, pixel(0));
  await until(g, () => g.player.getCreationMenu());
  await pick(g, seedOf(0));
  await until(g, () => line(g));
  tick();
  assert.deepEqual(face(marika), EAST, "live ticks 798 and 799");
});

test("the bin gives one pumpkin at a time until the event is done, then as many as fit", async t => {
  // Script 2046's arguments: the menu's mode, its title and rows, the most one can take, the items, the amount it opens on.
  for (const [stage, most, taken] of [[STAGE.CARVING, 1, 1], [STAGE.CARVED, 1, 1], [STAGE.PLANTING, 1, 1], [STAGE.COMPLETE, 28, 28]]) {
    const f = await join(t, { stage, harvested: ALL, planted: stage === STAGE.COMPLETE ? ALL : 0, head: 1, tradeableClaimed: true }, [3044, 3298]);
    await clickObject(f, "hw24_storage_bin");
    await until(f, () => f.player.getCreationMenu());
    const [, args] = f.scripts.findLast(([script]) => script === 2046);
    assert.equal(args[2], most, `offered at stage ${stage}`);
    await pick(f, 3, 28);
    tick();
    assert.equal(f.player.getInventory().getAmount(id("hw24_pumpkin_orange")), taken, `taken at stage ${stage}`);
  }
});

test("a menu whose player has been moved away, or has died, gives, carves and plants nothing", async t => {
  const bench = archive.objects.find(row => /table/.test(row.symbol)).symbol, carving = { stage: STAGE.CARVING, harvested: ALL };
  for (const [what, progress, from, item, symbol, row] of [["the bin", carving, [3044, 3298], null, "hw24_storage_bin", 3],
    ["the carving table", carving, [3044, 3298], "hw24_pumpkin_orange", bench, 0],
    ["a patch", { stage: STAGE.PLANTING, harvested: ALL, planted: ALL & ~1, head: 1 }, [3048, 3289], SEEDS, pixel(0), seedOf(0)]]) {
    for (const [how, leave] of [["moved away", f => f.player.moveTo(new core.Location(3213, 3424, 0))], ["dead", f => f.player.setHitpoints(0)]]) {
      const f = await join(t, progress, from);
      if (item) give(f, item);
      await clickObject(f, symbol);
      await until(f, () => f.player.getCreationMenu());
      const has = () => [state(f), f.player.getInventory().getValidItems().map(held => [held.getId(), held.getAmount()])], before = JSON.stringify(has());
      leave(f);
      await pick(f, row);
      tick(3);
      assert.equal(JSON.stringify(has()), before, `${what}, ${how}`);
    }
  }
});

test("the event's end closes its menus, and nothing picked from one counts then or when the event opens again", async t => {
  const bench = archive.objects.find(row => /table/.test(row.symbol)).symbol, carving = { stage: STAGE.CARVING, harvested: ALL };
  t.after(() => setWindow(PM, EVENT, true));
  for (const [what, progress, from, item, symbol, row] of [["the bin", carving, [3044, 3298], null, "hw24_storage_bin", 3],
    ["the carving table", carving, [3044, 3298], "hw24_pumpkin_orange", bench, 0],
    ["a patch", { stage: STAGE.PLANTING, harvested: ALL, planted: ALL & ~1, head: 1 }, [3048, 3289], SEEDS, pixel(0), seedOf(0)]]) {
    for (const again of [false, true]) {
      const f = await join(t, progress, from);
      if (item) give(f, item);
      await clickObject(f, symbol);
      await until(f, () => f.player.getCreationMenu());
      const menu = f.player.getCreationMenu();
      assert.equal(chat(f), 270, what);
      setWindow(PM, EVENT, false);
      assert.equal(chat(f), undefined, `${what} is closed`);
      assert.ok(!f.player.getCreationMenu(), `${what} is no longer the player's menu`);
      if (again) setWindow(PM, EVENT, true);
      if (again && item) give(f, item); // The end took it.
      const has = () => JSON.stringify([state(f), f.player.getInventory().getValidItems().map(held => [held.getId(), held.getAmount()])]), before = has();
      await pick(f, row);
      menu.execute(menu.getItems()[row], 1); // An answer that was under way.
      tick(3);
      assert.equal(has(), before, `${what}, ${again ? "open again" : "over"}`);
      setWindow(PM, EVENT, true);
    }
  }
});

test("the event's end leaves other menus and conversations open", async t => {
  t.after(() => setWindow(PM, EVENT, true));
  const carving = { stage: STAGE.CARVING, harvested: ALL }, f = await join(t, carving, [3044, 3298]), g = await join(t, carving, [3044, 3298]), picked = [];
  const other = new core.CreationMenu("What would you like to make?", [1511], { execute(itemId) { picked.push(itemId); } }, {});
  for (const one of [f, g]) {
    await clickObject(one, "hw24_storage_bin");
    await until(one, () => one.player.getCreationMenu());
  }
  f.player.getPacketSender().sendCreationMenu(other);
  g.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Something else.")));
  tick();
  const box = chat(g);
  assert.notEqual(box, 270, "the box has taken the menu's place");
  setWindow(PM, EVENT, false);
  assert.equal(f.player.getCreationMenu(), other);
  assert.equal(chat(f), 270);
  await pick(f, 0);
  tick();
  assert.deepEqual(picked, [1511]);
  assert.deepEqual([line(g), chat(g)], ["Something else.", box]);
});

test("a harvest under way as the event ends does not count when it opens again", async t => {
  t.after(() => setWindow(PM, EVENT, true));
  const { x, y } = place(pixel(0)), before = { stage: STAGE.HARVESTING };
  for (let wait = 1; wait <= 4; wait++) {
    const f = await join(t, before, [x, y - 1]);
    await clickObject(f, pixel(0));
    tick(wait);
    const harvested = state(f).harvested;
    setWindow(PM, EVENT, false);
    setWindow(PM, EVENT, true);
    tick(12);
    assert.equal(state(f).harvested, harvested, `ended after ${wait} ticks`);
    assert.equal(f.messages.filter(message => /harvest/i.test(message)).length, harvested ? 1 : 0, `ended after ${wait} ticks`);
  }
});

/** Affixes the first head (live tick 543), or plants the last seed (tick 798). */
const affixing = { progress: { stage: STAGE.CARVED, harvested: ALL }, from: [3045, 3291], items: [HEAD], told: /^Brilliant! Now it's all about waiting/, reached: STAGE.PLANTING,
  begin: async f => {
    await useOnObject(f, HEAD, "hw24_scarecrow_multi");
    await until(f, () => f.messages.includes("You affix the pumpkin to the scarecrow."));
  } };
const planting = { progress: { stage: STAGE.PLANTING, harvested: ALL, planted: ALL & ~1, head: 1 }, from: [3048, 3289], items: [SEEDS, MAP],
  told: /^Perfect! First, you won't need those seeds/, reached: STAGE.COMPLETE,
  begin: async f => {
    await clickObject(f, pixel(0));
    await until(f, () => f.player.getCreationMenu());
    await pick(f, seedOf(0));
    await until(f, () => /^Great, that's the last of them/.test(line(f)));
    await goOn(f);
  } };
async function enter(t, { progress, from, items }, run) {
  const f = await join(t, progress, from, run);
  for (const item of items) give(f, item);
  return f;
}

test("the player walks to Marika on the tick after the scarecrow has its head, and she speaks on that of their last step", async t => {
  // The recording's player is two tiles off, runs, and hears her on the next tick (543 and 544).
  const near = { ...affixing, from: [3045, 3293] };
  for (const [name, part, run, ticks] of [["two tiles off, running", near, true, 1], ["two tiles off, walking", near, false, 2],
    ["the scarecrow's other side", affixing, true], ["the last seed", planting, true]]) {
    const f = await enter(t, part, run);
    await part.begin(f);
    if (part !== planting) assert.deepEqual(at(f), part.from, name + ": not on the same tick");
    let stepped = 0, was = String(at(f));
    const spoke = await until(f, () => {
      if (String(at(f)) !== was) stepped++;
      was = String(at(f));
      return part.told.test(line(f));
    });
    assert.equal(beside(f), true, name);
    assert.ok(stepped > 0, name + ": control, a way to go");
    assert.equal(spoke, stepped, name + ": a tick for every step, and none more");
    if (ticks) assert.equal(spoke, ticks, name);
  }
});

const LEAVING = {
  "walks off": f => walk(f, [3030, 3305]),
  "teleports off": async f => { give(f, VARROCK_TAB); await clickItem(f, VARROCK_TAB, "Break"); },
  "opens a bank": f => { f.player.getBank(f.player.getCurrentBankTab()).open(); },
  "opens another window": f => send(f, EQUIPMENT_STATS),
};
/** Reads on, answers Marika's questions and closes the scroll: what somebody does who stays to hear her out. */
async function hear(f) {
  if (asked(f)) await send(f, { type: "dialogue_continue", widgetId: OPTIONS, childIndex: 1 });
  else if (f.player.getInterfaceId() === core.CacheDefinitions.getInterfaceId("eventscroll")) await closeWindows(f);
  else await goOn(f);
}
/** Each of them comes back to Marika, talks to her and hears her out, side by side. */
async function comeBack(rows) {
  const done = ({ f, reached }) => state(f).stage >= reached && !Cutscene.active(f.player) && !f.player.getPrivateArea();
  for (let n = 0; n < 400 && !rows.every(done); n++) {
    for (const row of rows) {
      const { f } = row;
      if (done(row) || Cutscene.active(f.player) || line(f) || asked(f)) { await hear(f); continue; }
      if (f.player.isTeleportingReturn() || (row.next ?? 0) > n) continue;
      row.next = n + (beside(f) ? 8 : 2);
      await closeWindows(f);
      if (beside(f)) await talkTo(f); else f.player.moveTo(new core.Location(3044, 3296, 0));
    }
    tick();
  }
  for (const row of rows) {
    const { f, label } = row;
    assert.ok(done(row), `${label}: stage ${state(f).stage}, at ${at(f)}, "${line(f)}"`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, label);
  }
}

test("a player who leaves on the way back to Marika is not spoken to wherever they get to, and hears it when they come back", async t => {
  const rows = [];
  for (const [name, part] of Object.entries({ affixing, planting })) for (const [way, leave] of Object.entries(LEAVING)) {
    const f = await enter(t, part), label = `${name}: ${way}`;
    await part.begin(f);
    if (part === planting) tick(); // The click that reads on is this turn's.
    assert.equal(line(f), "", label + ": control, still on the way");
    const { stage } = state(f);
    await leave(f);
    rows.push({ f, label, stage, reached: part.reached });
    for (let n = 0; n < 4; n++) check(rows);
  }
  function check() {
    tick();
    for (const { f, label, stage } of rows) {
      assert.equal(line(f), "", `${label}: spoken to at ${at(f)}`);
      assert.equal(Cutscene.active(f.player), false, label);
      assert.equal(state(f).stage, stage, label);
    }
  }
  for (let n = 0; n < 40; n++) check();
  await comeBack(rows);
});

test("a player who teleports off after the last throw is not called over from there", async t => {
  const f = await join(t, { stage: STAGE.HARVESTING, harvested: ALL & ~1 }, [3048, 3289]);
  await clickObject(f, pixel(0));
  await until(f, () => f.messages.length);
  f.player.moveTo(new core.Location(3213, 3424, 0));
  const thrown = [], sender = f.player.getPacketSender(), sendProjectile = sender.sendProjectile.bind(sender);
  t.mock.method(sender, "sendProjectile", (...args) => { thrown.push(args); return sendProjectile(...args); });
  for (let n = 0; n < 12; n++) {
    tick();
    assert.equal(line(f), "");
  }
  assert.deepEqual(thrown, []);
  assert.equal(state(f).stage, STAGE.HARVESTED, "all sixteen count");
  await comeBack([{ f, label: "all harvested", reached: STAGE.CARVING }]);
});

test("whoever leaves in a pause of the talks and scenes is not spoken to away from Marika, and she tells the rest later", async t => {
  // One player for every tick from the talk's first click on, each leaving on theirs, all of them side by side.
  const TICKS = 80, ways = Object.keys(LEAVING), rows = [];
  for (const [name, progress, items, reached] of [
    ["from the head on", { stage: STAGE.HEAD, harvested: ALL, head: 1 }, [], STAGE.PLANTING],
    ["from the last seed on", { stage: STAGE.PLANTED, harvested: ALL, planted: ALL, head: 1 }, [SEEDS, MAP], STAGE.COMPLETE],
  ]) for (let leaves = 0; leaves < TICKS; leaves++) {
    const f = await enter(t, { progress, from: [3044, 3296], items }), way = ways[leaves % ways.length];
    rows.push({ f, leaves, way, reached, label: `${name}: ${way} at ${leaves}` });
  }
  for (const { f } of rows) await talkTo(f);
  for (let now = 0; now < TICKS + 30; now++) {
    for (const row of rows) {
      const { f, leaves, way, label } = row;
      if (now === leaves) {
        row.pause = !line(f) && !asked(f);
        row.over = state(f).stage >= row.reached;
        await LEAVING[way](f);
      } else if (now < leaves || f.player.isTeleportingReturn()) await hear(f); // Off already, and still reading on.
      else if (now > leaves + 1 && line(f) && !f.player.getPrivateArea()) assert.ok(beside(f), `${label}: spoken to at ${at(f)}, tick ${now}`);
    }
    tick();
  }
  assert.ok(rows.filter(({ pause, over }) => pause && !over).length > 20, "control: many of them leave in a pause");
  assert.ok(rows.filter(({ over }) => over).length > 2, "control: up to the end of both talks");
  await comeBack(rows);
});

test("a talk whose player is moved away or dead, or whose Marika is gone, does nothing more from any of its lines", async t => {
  const MOST = 14, reopen = () => { for (const open of [false, true]) { setWindow(PM, EVENT, open); tick(); } };
  /** Reads on past the check the server makes of the dead before a talk hears of their click. */
  const readOn = f => {
    const talk = f.player.getDialogueManager(), group = BOXES.find(value => f.player.getPacketSender().isChatboxInterface(value));
    if (asked(f)) MultiChatboxPrompt.handleInterfaceActionClick({ player: f.player, buttonId: OPTIONS, groupId: OPTIONS >>> 16, action: 1 });
    else if (group !== undefined && line(f)) talk.handleResume((group << 16) | 5, -1);
  };
  const has = f => JSON.stringify([state(f), f.player.getInventory().getValidItems().map(held => [held.getId(), held.getAmount()])]);
  t.after(reopen);
  for (const [how, disturb] of Object.entries({
    undisturbed() {},
    "moved away": f => f.player.moveTo(new core.Location(3213, 3424, 0)),
    dead: f => f.player.setHitpoints(0),
    "without Marika": () => Actors.marika()?.isRegistered() && core.World.getNpcs().remove(Actors.marika()),
  })) {
    // One player for every line of every talk, side by side; each reads up to theirs and waits there.
    let rows = [];
    for (const stage of Object.values(STAGE)) for (let lines = 0; lines < MOST; lines++) {
      const f = await join(t, { stage, harvested: stage > STAGE.HARVESTING ? ALL : 0, planted: stage > STAGE.PLANTING ? ALL : 0, head: stage >= STAGE.HEAD ? 1 : 0 }, [3044, 3296]);
      if (stage === STAGE.PLANTED) for (const item of [SEEDS, MAP]) give(f, item);
      rows.push({ f, stage, lines });
    }
    /** Those whose talk goes on, without a scene yet; the others log out. */
    const reading = ({ f }) => {
      const reads = Boolean(line(f) || asked(f)) && !f.player.getPrivateArea();
      if (!reads) logOut(f);
      return reads;
    };
    for (const { f } of rows) await talkTo(f);
    tick(3);
    for (let n = 0; n < MOST; n++) {
      rows = rows.filter(reading);
      for (const { f, lines } of rows) if (n < lines) await hear(f);
      tick();
    }
    rows = rows.filter(reading);
    for (const row of rows) Object.assign(row, { before: has(row.f), said: line(row.f) || "her question" });
    for (const { f } of rows) disturb(f);
    for (let n = 0; n < 9; n++) {
      for (const row of rows) {
        readOn(row.f);
        row.did ||= Cutscene.active(row.f.player) || has(row.f) !== row.before;
      }
      if (n > 2) tick(); // The first clicks come on the same tick; the dead are not at their respawn before the last.
    }
    if (how === "undisturbed") assert.ok(rows.filter(({ did }) => did).length > 60, "control: from most lines something follows");
    else for (const { did, stage, said } of rows) assert.equal(did, false, `${how} at stage ${stage}, "${said}"`);
    if (how === "without Marika") reopen();
    for (const { f } of rows) logOut(f);
  }
});

test("a player who dies on any tick of a talk or its scenes wakes up at the respawn, hears nothing there, and can come back", async t => {
  const rows = [];
  for (const [name, stage, ticks, reached] of [["the crows", STAGE.HEAD, 70, STAGE.PLANTING], ["the cat", STAGE.REWARDS, 100, STAGE.COMPLETE]]) for (let dies = 0; dies < ticks; dies++) {
    const f = await join(t, { stage, harvested: ALL, planted: stage > STAGE.PLANTING ? ALL : 0, head: 1 }, [3044, 3296]);
    rows.push({ f, dies, reached, label: `${name}: dies at ${dies}` });
  }
  for (const { f } of rows) await talkTo(f);
  for (let now = 0; now < 115; now++) {
    for (const row of rows) {
      const { f, dies, reached, label } = row, alive = f.player.getHitpoints() > 0;
      if (now === dies) {
        row.scene = Cutscene.active(f.player);
        f.player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(200, core.HitMask.RED)]);
      }
      if (!alive && !row.dead) Object.assign(row, { dead: true, heardAll: state(f).stage >= reached });
      if (row.heardAll) continue; // Death himself sees whoever loses the rewards.
      if (row.dead && alive) {
        assert.ok(at(f)[0] > 3100 && !f.player.getPrivateArea(), `${label}: taken to ${at(f)}`);
        assert.equal(line(f), "", label);
        row.woke = true;
      }
      await hear(f);
    }
    tick();
  }
  const cut = rows.filter(({ heardAll }) => !heardAll);
  assert.ok(cut.filter(({ scene }) => scene).length > 80, "control: many of them in a scene");
  for (const { f, woke, label } of cut) {
    assert.equal(woke, true, label);
    assert.equal(Cutscene.active(f.player), false, label);
  }
  await comeBack(cut);
});

test("Marika's words after the scroll wait for a player who does something else instead of closing it", async t => {
  const scroll = core.CacheDefinitions.getInterfaceId("eventscroll"), rows = [];
  for (const [way, leave] of Object.entries(LEAVING)) {
    const f = await enter(t, { progress: { stage: STAGE.READY, harvested: ALL, planted: ALL, head: 1 }, from: [3044, 3296], items: [] });
    await talkTo(f);
    await until(f, () => f.player.getInterfaceId() === scroll, { reading: true });
    tick(2);
    assert.equal(line(f), "", way);
    await leave(f);
    rows.push({ f, way });
  }
  for (let n = 0; n < 12; n++) {
    tick();
    for (const { f, way } of rows) if (f.player.getInterfaceId() !== scroll) assert.equal(line(f), "", way);
  }
  const stayed = await enter(t, { progress: { stage: STAGE.READY, harvested: ALL, planted: ALL, head: 1 }, from: [3044, 3296], items: [] });
  await talkTo(stayed);
  await until(stayed, () => stayed.player.getInterfaceId() === scroll, { reading: true });
  await closeWindows(stayed);
  await until(stayed, () => /^You too can look like a scarecrow/.test(line(stayed)));
});

test("pumpkins, map and seeds left lying on the ground go with the event; nothing else does", async t => {
  const f = await join(t, { stage: STAGE.CARVING, harvested: ALL }, [3046, 3299]), LOGS = 1511;
  for (const item of [HEAD, "hw24_pumpkin_red"]) {
    give(f, item);
    await clickItem(f, id(item), "Drop");
    tick();
  }
  give(f, LOGS);
  await clickItem(f, LOGS, "Drop");
  tick();
  const lying = () => core.World.getItems().filter(ground => ground.getOwner() === f.player.getUsername() && !ground.isPendingRemoval()).map(ground => ground.getItem().getId()).sort();
  const all = [id(HEAD), id("hw24_pumpkin_red"), LOGS].sort();
  assert.deepEqual(lying(), all);
  try {
    PM.emitCustomEvent("events:active", { key: EVENT, active: false, shutdown: true });
    assert.deepEqual(lying(), all, "a restart is not the event's end");
    PM.emitCustomEvent("events:active", { key: EVENT, active: true });
    setWindow(PM, EVENT, false);
    tick(2);
    assert.deepEqual(lying(), [LOGS]);
  } finally { setWindow(PM, EVENT, true); }
});

test("an onion is not for the dog", async t => {
  const dog = [...core.World.getNpcs()].find(npc => npc && Actors.part(npc) === "dog"), LOGS = 1511;
  const f = await join(t, {}, [3036, 3295]);
  const use = async itemId => {
    give(f, itemId);
    f.messages.length = 0;
    await send(f, { type: "item_on_npc", targetIndex: dog.getIndex(), itemId, slot: slotOf(f, itemId), widgetId: INVENTORY });
    tick(3);
    return f.messages;
  };
  assert.deepEqual(await use(id("onion")), ["I don't think people would be very happy if I did that."]);
  assert.equal(f.player.getInventory().getAmount(id("onion")), 1);
  assert.deepEqual(await use(LOGS), ["engine: Nothing interesting happens."]);
});
