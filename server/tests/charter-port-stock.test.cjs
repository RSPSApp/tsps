// Run after `yarn build`: node --test tests/charter-port-stock.test.cjs
//
// Trader Stan's Trading Post has a separate stock at each port (Wiki: Charter ship, changes of
// 8 September 2016). Real Player, PlayerSession and ClientConnection, every plugin, the cache map
// and shop definitions: Trade is clicked with an npc_option packet and Talk-to is played through
// the real NpcDialogues transcript on real Trader NPCs at two ports, including the Ethically
// Acquired Antiquities crew branch and the historical sailing-alpha Trader Stan branches; the
// stock bought at one leaves the other's whole, and every route at a port shares the same shop.
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { Location } = require("../dist/game/model/Location");
const { Item } = require("../dist/game/model/Item");

const TRADING_POST = 1354, ITEM = 1931; // stock item: 1931, 5 in shops.json 1354
let core;
let next = 1900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[3039, 3192], [2797, 3415], [1737, 3135], [2673, 3144]]) core.RegionManager.loadMapFiles(x, y);
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  assert.equal(new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load(), true);
  core.ShopManager.initialize();
  PM.emitServerStartup({});
});
beforeEach(reload);
after(() => PM.emitServerShutdown({}));

/** A player standing at `playerAt` beside a Trader NPC spawned at `npcAt`. */
function traderActor(t, { playerAt, npcAt, npcId, attributes = {} }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("charterstock" + (next++));
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  for (const [key, value] of Object.entries(attributes)) player.setAttribute(key, value);
  player.setLocation(new Location(...playerAt));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  player.getInventory().add(new Item(core.ItemIdentifiers.COINS, 100000), false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = core.NPC.create(npcId, new Location(...npcAt));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => {
    core.ShopManager.close(player);
    core.World.getNpcs().remove(npc);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  let turns = 0;
  const turn = () => {
    assert.ok(++turns <= 120, "bounded turn budget");
    player.resetUpdating();
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    core.TaskManager.process();
    connection.processTurnPackets();
    const queue = player.getMovementQueue();
    queue.beginCycle?.();
    queue.processEntityPursuit?.();
    if (queue.hasPendingWork?.()) queue.process();
    core.TaskManager.processWalkTo(player.getIndex());
  };
  const openShop = async () => {
    const definition = npc.getCurrentDefinition(player);
    const slot = definition.getActions().indexOf("Trade");
    assert.ok(slot >= 0, "the trader has a Trade option");
    await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: slot + 1 }]);
    for (let i = 0; i < 6 && !core.ShopManager.getOpenShop(player); i++) turn();
    assert.ok(core.ShopManager.getOpenShop(player), "Trade opens Trader Stan's Trading Post");
  };
  const startVariant = (variant) => {
    const request = { player, npc, npcId, variant, exact: true, handled: false };
    PM.emitCustomEvent("npc-dialogue:start", request);
    assert.equal(request.handled, true, `npc-dialogue:start plays ${variant}`);
    turn();
  };
  const talkToShop = async ({ variant = null, picks: expectedPicks = ["Yes, who are you?", "Yes, let's see what you're trading."] } = {}) => {
    if (variant) {
      startVariant(variant);
    } else {
      const definition = npc.getCurrentDefinition(player);
      const slot = definition.getActions().indexOf("Talk-to");
      assert.ok(slot >= 0, "the trader has a Talk-to option");
      await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: slot + 1 }]);
    }
    const picks = [...expectedPicks];
    for (let i = 0; i < 80 && !core.ShopManager.getOpenShop(player); i++) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      if (pending) {
        const label = picks.shift();
        assert.ok(label, `unexpected dialogue menu: ${JSON.stringify(pending.options)}`);
        const index = pending.options.indexOf(label);
        assert.ok(index >= 0, `"${label}" in ${JSON.stringify(pending.options)}`);
        await connection.dispatch([{
          type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1,
        }]);
        turn();
      } else if (player.getDialogueManager().getCurrent?.()) {
        const group = player.getPacketSender().getChatboxGroupId?.() ?? 231;
        const child = group === 229 ? 4 : group === 231 || group === 217 ? 5 : 0;
        await connection.dispatch([{
          type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1,
        }]);
        turn();
      } else {
        turn();
      }
    }
    assert.deepEqual(picks, [], "every expected dialogue menu choice was reached");
    assert.ok(core.ShopManager.getOpenShop(player), "Talk-to's Trading Post choice opens the shop");
  };
  const close = () => { core.ShopManager.close(player); turn(); };
  return { player, npc, connection, turn, openShop, talkToShop, close };
}

/** What ::reload does to the shops. */
function reload() {
  assert.equal(new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load(), true);
  core.ShopManager.reload();
}

/** Buys one pot in the shop the actor has open. */
function buyOne({ player }) {
  const slot = core.ShopManager.getOpenShop(player).stock.findIndex((entry) => entry.itemId === ITEM);
  assert.equal(core.ShopManager.handleWidgetAction(player, {
    groupId: core.ShopManager.MAIN_INTERFACE_ID, childId: 16, buttonNum: 0, option: "Buy 1", slot: slot + 1, itemId: ITEM,
  }), true);
}

const amount = (player) => core.ShopManager.getOpenShop(player).stock.find((entry) => entry.itemId === ITEM)?.amount ?? 0;

test("each port's Trader Stan's Trading Post keeps its own stock", async (t) => {
  const opened = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "shop:opened") opened.push(event.shopId);
    return emit(name, event);
  });
  // Port Sarim's Trader Stan (1328 at 3039,3192) and a Catherby crewmember (1331 at 2797,3415).
  const sarim = traderActor(t, { playerAt: [3038, 3192, 0], npcAt: [3039, 3192, 0], npcId: 1328 });
  const catherby = traderActor(t, { playerAt: [2798, 3415, 0], npcAt: [2797, 3415, 0], npcId: 1331 });

  await sarim.openShop();
  assert.equal(core.ShopManager.getOpenShop(sarim.player).name, "Trader Stan's Trading Post");
  assert.equal(amount(sarim.player), 5, "Port Sarim starts with the base stock");
  buyOne(sarim);
  assert.equal(amount(sarim.player), 4, "one bought at Port Sarim");
  sarim.close();

  await catherby.openShop();
  assert.equal(core.ShopManager.getOpenShop(catherby.player).name, "Trader Stan's Trading Post");
  assert.equal(amount(catherby.player), 5, "Catherby still has its own five");
  catherby.close();

  await sarim.openShop();
  assert.equal(amount(sarim.player), 4, "Port Sarim keeps what was left");
  sarim.close();

  assert.equal(opened.length, 3);
  assert.notEqual(opened[0], opened[1], "the two ports use different shop instances");
  assert.equal(opened[0], opened[2], "a port reuses its own shop");
  assert.ok(opened.every((id) => id !== TRADING_POST), "a recognised port uses a per-port shop, not the global 1354");
});

test("every trader on the map has a port's own Trading Post beside them", (t) => {
  const spawns = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/definitions/npc-spawns.json"), "utf8"));
  const traders = spawns.filter(({ id }) => /^Trader (Stan|crewmember)$/i.test(core.NpcDefinition.forId(id)?.getName?.() ?? ""));
  assert.ok(traders.length > 0);
  const { player } = traderActor(t, { playerAt: [3038, 3192, 0], npcAt: [3039, 3192, 0], npcId: 1328 });
  const opened = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { if (name === "shop:opened") opened.push(event.shopId); return emit(name, event); });
  for (const { x, y, level = 0 } of traders) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    player.setLocation(new Location(x + dx, y + dy, level));
    assert.equal(core.ShopManager.open(player, TRADING_POST), true);
    assert.notEqual(opened.at(-1), TRADING_POST, `beside the trader at ${x},${y}`);
  }
  for (const id of new Set(opened)) assert.equal(core.ShopDefinition.forId(id).getName(), "Trader Stan's Trading Post");
  assert.ok(new Set(opened).size > 1);
});

test("a port's stock comes back on its own, and a reload gives every port a full one", async (t) => {
  const sarim = traderActor(t, { playerAt: [3038, 3192, 0], npcAt: [3039, 3192, 0], npcId: 1328 });
  const catherby = traderActor(t, { playerAt: [2798, 3415, 0], npcAt: [2797, 3415, 0], npcId: 1331 });
  await sarim.openShop();
  buyOne(sarim);
  sarim.close();
  await catherby.openShop();
  buyOne(catherby);
  buyOne(catherby);
  catherby.close();
  for (let tick = 0; tick < 10; tick++) core.ShopManager.restockAll(); // a pot comes back every 10 ticks (shops.json)
  await sarim.openShop();
  assert.equal(amount(sarim.player), 5);
  sarim.close();
  await catherby.openShop();
  assert.equal(amount(catherby.player), 4);
  reload(); // ::reload
  await catherby.openShop();
  assert.equal(amount(catherby.player), 5);
});

test("what a player sells at one port is for sale only there", async (t) => {
  const sarim = traderActor(t, { playerAt: [3038, 3192, 0], npcAt: [3039, 3192, 0], npcId: 1328 });
  const catherby = traderActor(t, { playerAt: [2798, 3415, 0], npcAt: [2797, 3415, 0], npcId: 1331 });
  const CRAB = core.ItemIdentifiers.LOBSTER;
  const sold = (actor) => core.ShopManager.getOpenShop(actor.player).stock.some(({ itemId }) => itemId === CRAB);
  sarim.player.getInventory().add(new Item(CRAB, 1), false);
  await sarim.openShop();
  const slot = sarim.player.getInventory().getItems().findIndex((item) => item?.getId() === CRAB);
  core.ShopManager.handleWidgetAction(sarim.player, { groupId: core.ShopManager.SIDE_INTERFACE_ID, childId: 0, buttonNum: 0, option: "Sell 1", slot });
  assert.equal(sold(sarim), true);
  await catherby.openShop();
  assert.equal(sold(catherby), false);
});

test("away from every port the Trading Post is still the one shop", (t) => {
  const { player } = traderActor(t, { playerAt: [3222, 3218, 0], npcAt: [3223, 3218, 0], npcId: 1331 });
  const opened = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { if (name === "shop:opened") opened.push(event.shopId); return emit(name, event); });
  assert.equal(core.ShopManager.open(player, TRADING_POST), true);
  assert.deepEqual(opened, [TRADING_POST]);
});

test("Talk-to's Trading Post choice opens the port's own shop and shares its stock with Trade", async (t) => {
  const opened = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "shop:opened") opened.push(event.shopId);
    return emit(name, event);
  });
  const sarim = traderActor(t, { playerAt: [3038, 3192, 0], npcAt: [3039, 3192, 0], npcId: 1328 });
  const catherby = traderActor(t, { playerAt: [2798, 3415, 0], npcAt: [2797, 3415, 0], npcId: 1331 });

  await sarim.talkToShop();
  assert.equal(core.ShopManager.getOpenShop(sarim.player).name, "Trader Stan's Trading Post");
  assert.equal(amount(sarim.player), 5, "Port Sarim starts with the base stock");
  buyOne(sarim);
  assert.equal(amount(sarim.player), 4, "one bought through Talk-to");
  sarim.close();

  await sarim.openShop();
  assert.equal(amount(sarim.player), 4, "Trade opens the same port shop Talk-to used");
  sarim.close();

  await catherby.talkToShop();
  assert.equal(amount(catherby.player), 5, "Catherby's dialogue shop still has its own five");
  catherby.close();

  assert.equal(opened.length, 3);
  assert.ok(opened.every((id) => id !== TRADING_POST), "every route avoids the shared core shop 1354");
  assert.equal(opened[0], opened[1], "Talk-to and Trade share one per-port shop");
  assert.notEqual(opened[0], opened[2], "Catherby has its own per-port shop");
});

test("Ethically Acquired Antiquities crew dialogue opens the port's own Trading Post shop", async (t) => {
  const opened = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "shop:opened") opened.push(event.shopId);
    return emit(name, event);
  });
  // Port Sarim's crew branch (EAA stage 16) and the Cothon's (stage 10).
  const sarim = traderActor(t, {
    playerAt: [3038, 3192, 0], npcAt: [3039, 3192, 0], npcId: 1331,
    attributes: { "quest.ethically_acquired_antiquities.stage": 16 },
  });
  const cothon = traderActor(t, {
    playerAt: [1737, 3135, 0], npcAt: [1738, 3135, 0], npcId: 1331,
    attributes: { "quest.ethically_acquired_antiquities.stage": 10 },
  });

  await sarim.talkToShop();
  assert.equal(core.ShopManager.getOpenShop(sarim.player).name, "Trader Stan's Trading Post");
  assert.equal(amount(sarim.player), 5, "Port Sarim starts with the base stock");
  buyOne(sarim);
  assert.equal(amount(sarim.player), 4);
  sarim.close();
  await sarim.openShop();
  assert.equal(amount(sarim.player), 4, "Trade shares the Port Sarim shop the EAA dialogue opened");
  sarim.close();

  await cothon.talkToShop();
  assert.equal(core.ShopManager.getOpenShop(cothon.player).name, "Trader Stan's Trading Post");
  assert.equal(amount(cothon.player), 5, "the Cothon starts with the base stock");
  buyOne(cothon);
  assert.equal(amount(cothon.player), 4);
  cothon.close();
  await cothon.openShop();
  assert.equal(amount(cothon.player), 4, "Trade shares the Cothon shop the EAA dialogue opened");
  cothon.close();

  assert.equal(opened.length, 4);
  assert.ok(opened.every((id) => id !== TRADING_POST), "the EAA dialogue never falls back to core shop 1354");
  assert.equal(opened[0], opened[1]);
  assert.equal(opened[2], opened[3]);
  assert.notEqual(opened[0], opened[2], "the two ports keep separate stock");
});

test("historical sailing-alpha Trader Stan dialogue branches open the port's own shop", async (t) => {
  const opened = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "shop:opened") opened.push(event.shopId);
    return emit(name, event);
  });
  // 9299 is the indexed Trader Stan transcript page (the Port Sarim spawn 1328 lacks an index entry).
  const sarim = traderActor(t, { playerAt: [3038, 3192, 0], npcAt: [3039, 3192, 0], npcId: 9299 });

  await sarim.talkToShop({ variant: "historical-dialogue-sailing-alpha-standard-dialogue" });
  assert.equal(core.ShopManager.getOpenShop(sarim.player).name, "Trader Stan's Trading Post");
  assert.equal(amount(sarim.player), 5);
  buyOne(sarim);
  assert.equal(amount(sarim.player), 4);
  sarim.close();

  await sarim.talkToShop({ variant: "historical-dialogue-sailing-alpha-trade", picks: [] });
  assert.equal(amount(sarim.player), 4, "the historical trade branch shares Port Sarim's stock");
  sarim.close();

  assert.equal(opened.length, 2);
  assert.ok(opened.every((id) => id !== TRADING_POST), "historical branches never fall back to core shop 1354");
  assert.equal(opened[0], opened[1]);
});

test("Trade from the charter map restores chat once before the shop, even from three tiles away", async (t) => {
  const { encodeWidgetOpenSub, encodeWidgetCloseSub, encodeRunClientScript } = require("../dist/net/protocol/ClientProtocol");
  const { player, npc, connection, turn, openShop, close } = traderActor(t, {
    playerAt: [2673, 3147, 0], npcAt: [2673, 3144, 0], npcId: 1330,
  });
  const main = (161 << 16) | 16, side = (161 << 16) | 74;
  const nearby = core.NPC.create(1331, new Location(2674, 3147, 0));
  assert.ok(core.World.getNpcs().add(nearby));
  t.after(() => core.World.getNpcs().remove(nearby));
  const charter = nearby.getCurrentDefinition(player).getActions().indexOf("Charter") + 1;
  await connection.dispatch([{ type: "npc_option", index: nearby.getIndex(), clickType: charter }]);
  for (let i = 0; i < 10 && player.getInterfaceId() !== 72; i++) turn();
  assert.equal(player.getInterfaceId(), 72);
  assert.equal(player.getLocation().getY() - npc.getLocation().getY(), 3);
  const session = player.getSession(), send = session.sendClientPacket.bind(session);
  const frames = [];
  t.mock.method(session, "sendClientPacket", (packet, ...args) => {
    frames.push(packet);
    return send(packet, ...args);
  });
  await openShop();
  const index = packet => frames.findIndex(frame => frame.equals(packet));
  const restore = encodeRunClientScript(2158, []);
  const restored = index(restore);
  assert.ok(restored >= 0, "chat restored");
  for (const uid of [main, side]) {
    const closed = index(encodeWidgetCloseSub(uid));
    assert.ok(closed >= 0 && closed < restored, "map and list closed before restore");
  }
  assert.ok(index(encodeWidgetOpenSub(main, 300, 0)) > restored, "shop follows restore");
  assert.equal(amount(player), 5);
  close();
  await openShop();
  assert.equal(frames.filter(frame => frame.equals(restore)).length, 1);
});
