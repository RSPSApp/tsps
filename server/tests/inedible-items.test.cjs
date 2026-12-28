// Run after `yarn build`: node --test tests/inedible-items.test.cjs
// What the game says when an item with an Eat or Drink option can't be eaten or drunk. A whole world: every plugin loaded, real
// Players, the native client packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("inedible-items");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const FOOD = require("../plugins/items/data/food.json");

const HOME = [3222, 3218, 0];
const INVENTORY_WIDGET = 149 << 16;
/** The buttons of a pack item's five cache options (ItemActionPacketListener.resolveInventoryWidgetAction). */
const PACK_BUTTONS = [2, 3, 4, 6, 7];
const NOTHING = "Nothing interesting happens.";
const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`eater${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(HOME[0], HOME[1]);
  p.setLocation(new core.Location(...HOME));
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
    p, messages,
    pack: () => pack.getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]),
    /** `packets` in one tick, then the world runs `count` ticks. */
    async send(packets, count = 1) { await connection.dispatch([packets].flat()); ticks(count); },
    option(slot, name) {
      const itemId = pack.getItems()[slot].getId();
      const index = CacheDefinitions.getItem(itemId).inventoryActions.indexOf(name);
      assert.ok(index >= 0, `item ${itemId} has ${name}`);
      return { type: "widget_action", groupId: 149, childId: 0, widgetId: INVENTORY_WIDGET, slot, itemId, buttonNum: PACK_BUTTONS[index] };
    },
    page: () => { const page = p.getDialogueManager().getCurrent(); return page && plain(page.getText?.() ?? page.text); },
  };
  return f;
}

test("an item with an Eat or Drink option that is refused keeps its place and gives its reason", async (t) => {
  assert.equal(FOOD.inedible["Rotten apple"].message, NOTHING);
  for (const [name, { option = "Eat", message, box, says }] of Object.entries(FOOD.inedible)) {
    const id = Object.values(I).find((item) => CacheDefinitions.getItem(item)?.name === name
      && CacheDefinitions.getItem(item).inventoryActions?.includes(option));
    const f = actor(t, [id]);
    f.p.setHitpoints(5);
    await f.send(f.option(0, option));
    assert.deepEqual([f.messages, f.page()], message ? [[message], undefined] : [[], box ?? says], name);
    assert.deepEqual([f.pack(), f.p.getHitpoints()], [[[id, 1]], 5], name);
    if (!message) assert.equal(f.p.getPacketSender().getChatboxGroupId(), box ? 229 : 217, `${name}: a message box or the player's own words`);
  }
});
