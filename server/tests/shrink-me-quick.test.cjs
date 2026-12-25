// Run after `yarn build`: node --test tests/shrink-me-quick.test.cjs
// Grim Tales' shrink-me-quick: where it is drunk, a cat that follows, and its vial. A whole world: every plugin loaded, real
// Players, the native client packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("shrink-me-quick");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const BESIDE_HOLE = [2903, 3466, 0];
const IN_THE_HOLE = [2276, 5528, 0];
const DRINK = "You drink the Shrink-Me-Quick potion.";
const BOX = "You drink the potion.";
const VILE = "It smells absolutely vile. You don't want to drink it unless you're somewhere you can make use of it.";
const CAT = "Being mouse-sized with a cat around may not be such a good idea...";
const INVENTORY_WIDGET = 149 << 16;
/** The buttons of a pack item's five cache options (ItemActionPacketListener.resolveInventoryWidgetAction). */
const PACK_BUTTONS = [2, 3, 4, 6, 7];
const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

let core, POTION, VIAL, PET_CAT;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  ({ SHRINK_ME_QUICK: POTION, VIAL, PET_CAT } = core.ItemIdentifiers);
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at, items = [POTION]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`shrinker${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const messages = [];
  const sender = p.getPacketSender();
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const real = sender[name].bind(sender);
    // Not the copy that a page of talk leaves in the chat history (MESBOX, DIALOGUE).
    sender[name] = (...args) => { if (name === "sendMessage" || ![114, 115].includes(args[0])) messages.push(plain(args.at(-1))); return real(...args); };
  }
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  const pack = p.getInventory();
  items.forEach((id, slot) => pack.setItem(slot, new core.Item(id, 1)));
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.getSession().setPlayer(p);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const ticks = (count = 1) => {
    for (let tick = 0; tick < count; tick++) {
      connection.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  };
  ticks(2);
  messages.length = 0;
  const f = {
    p, ticks,
    /** The chat lines since the last call. */
    heard: () => messages.splice(0),
    pack: () => pack.getItems().filter((item) => item?.getId() > 0).map((item) => item.getId()),
    where: () => { const { x, y, z } = p.getLocation(); return [x, y, z]; },
    page: () => { const page = p.getDialogueManager().getCurrent(); return page && plain(page.getText?.() ?? page.text); },
    /** The packet in one tick, then the world runs `count` ticks. */
    async send(packet, count = 1) { await connection.dispatch([packet]); ticks(count); },
    /** The option of the first `itemId` in the pack. */
    option(itemId, name, count) {
      const index = CacheDefinitions.getItem(itemId).inventoryActions.indexOf(name);
      assert.ok(index >= 0, `item ${itemId} has ${name}`);
      return f.send({ type: "widget_action", groupId: 149, childId: 0, widgetId: INVENTORY_WIDGET, slot: f.pack().indexOf(itemId), itemId, buttonNum: PACK_BUTTONS[index] }, count);
    },
    drink: () => f.option(POTION, "Drink"),
    /** Click the box away and wait for what follows. */
    read: () => f.send({ type: "dialogue_continue", widgetId: sender.getChatboxGroupId() << 16, childIndex: -1 }, 6),
    cat: () => [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === p),
  };
  return f;
}

test("on every tile of the room with the mouse hole the potion shrinks the player into it and leaves its vial", async (t) => {
  for (const x of [2901, 2902, 2903]) for (const y of [3466, 3467]) {
    const f = actor(t, [x, y, 0]);
    await f.drink();
    assert.deepEqual([f.heard(), f.page(), f.pack()], [[DRINK], BOX, [POTION]], `at ${x},${y}`);
    await f.read();
    assert.deepEqual([f.where(), f.pack()], [IN_THE_HOLE, [VIAL]], `at ${x},${y}`);
  }
});

test("anywhere else it is refused and kept", async (t) => {
  for (const [place, at] of Object.entries({
    "through the room's north door": [2902, 3468, 0], "through its garden door": [2901, 3465, 0], "in the street": [2899, 3466, 0],
    "upstairs": [2903, 3466, 1], "in the cellar": [2907, 9876, 0], "in Lumbridge": [3222, 3218, 0],
  })) {
    const f = actor(t, at);
    await f.drink();
    assert.deepEqual([f.heard(), f.page(), f.pack(), f.where()], [[VILE], undefined, [POTION], at], place);
  }
});

test("a cat that follows keeps the player from drinking it, a cat in the pack doesn't", async (t) => {
  const f = actor(t, BESIDE_HOLE, [POTION, PET_CAT]);
  await f.option(PET_CAT, "Drop", 3);
  assert.deepEqual(f.pack(), [POTION]);
  f.heard();
  await f.drink();
  assert.deepEqual([f.heard(), f.page(), f.pack(), f.where()], [[CAT], undefined, [POTION], BESIDE_HOLE]);

  const cat = f.cat();
  cat.moveTo(new core.Location(2902, 3466, 0)); // it may have been put down behind the wall
  await f.send({ type: "npc_option", index: cat.getIndex(), clickType: CacheDefinitions.getNpc(cat.getId()).actions.indexOf("Pick-up") + 1 }, 4);
  assert.deepEqual(f.pack(), [POTION, PET_CAT]);
  await f.drink();
  await f.read();
  assert.deepEqual([f.where(), f.pack()], [IN_THE_HOLE, [VIAL, PET_CAT]]);
});

test("nobody who breaks off loses the potion: a cat put down or a step out of the room before the box is read", async (t) => {
  const f = actor(t, BESIDE_HOLE, [POTION, PET_CAT]);
  await f.drink();
  await f.option(PET_CAT, "Drop", 3);
  if (f.page()) await f.read();
  assert.deepEqual([f.pack(), f.where()], [[POTION], BESIDE_HOLE]);

  const g = actor(t, BESIDE_HOLE);
  await g.drink();
  await g.send({ type: "move", worldX: 2901, worldY: 3466, modifierFlags: 0, run: false }, 4);
  assert.deepEqual([g.page(), g.pack()], [undefined, [POTION]]);
});
