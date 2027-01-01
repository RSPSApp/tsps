// Run after `yarn build`: node --test tests/brimhaven-agility-arena-store.test.cjs
// Pirate Jackie's Agility Arena Store with all plugins, the real cache and real widget packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const ROOT = path.resolve(__dirname, "..");
const JACKIE = { x: 2811, y: 3192 };
/** The cache's stock order (omnishop row agilityarena_rewards_newshop). */
const ENTRY = { XP: 0, TOADFLAX: 1, SNAPDRAGON: 2, RECOLOUR: 3, HOOK: 4, AMYLASE: 5 };
let core, Store, Items;
let actorIndex = 300;

before(async () => {
  await CachePipeline.initialize(ROOT);
  PluginManager.loadFromDirectory(path.join(ROOT, "plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(JACKIE.x, JACKIE.y);
  Store = require("../plugins/minigames/brimhavenagilityarena/Store.BrimhavenAgilityArena");
  Items = core.ItemIdentifiers;
  PluginManager.emitServerStartup({});
});

function channel() {
  return {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
}

function shopper(t, inventory = []) {
  const transport = channel();
  const p = new Player(new PlayerSession(transport));
  p.setUsername("jackieqa" + actorIndex);
  p.setIndex(actorIndex++);
  p.setRegistered(true);
  t.after(() => p.setRegistered(false));
  p.setLocation(new core.Location(JACKIE.x - 1, JACKIE.y, 0));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (text) => {
    messages.push(text);
    return p.getPacketSender();
  });
  for (const [id, amount] of inventory) p.getInventory().add(new core.Item(id, amount), false);
  const npc = core.NPC.create(core.NpcIdentifiers.PIRATE_JACKIE_THE_FRUIT, new core.Location(JACKIE.x, JACKIE.y, 0));
  const connection = new ClientConnection(transport);
  connection.player = p;
  const trade = () => PluginManager.emitNpcInteraction({
    player: p, npc, definition: npc.getDefinition(), option: "Trade", clickType: 3, handled: false,
  });
  async function buy(entry, op = 2) {
    const uid = core.CacheDefinitions.getComponentId("omnishop_main:list");
    await connection.dispatch([{
      type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 65535, slot: entry * 12, buttonNum: op,
    }]);
    connection.processTurnPackets();
  }
  return {
    p, npc, messages, trade, buy, connection,
    amount: (id) => p.getInventory().getAmount(id),
    // The stored total keeps tenths; getExperience shows whole experience.
    xp: () => p.getSkillManager().skills.experience[core.Skill.AGILITY.getIndex()],
  };
}

const obj = (name) => core.CacheDefinitions.getObjId(name);

test("Trade opens the cache's Agility Arena Store, not the generic shop", (t) => {
  const f = shopper(t);
  assert.equal(f.trade(), true);
  assert.equal(f.p.getInterfaceId(), 819, "omnishop_main");
  assert.equal(f.p.getAttribute("omnishop:shop"), core.CacheDefinitions.getDbRowId(Store.STORE));
});

test("a ticket buys 345 Agility XP, 10% more with Karamja gloves 2 or better", async (t) => {
  const plain = shopper(t, [[Items.AGILITY_ARENA_TICKET_3, 3]]);
  plain.trade();
  const before = plain.xp();
  await plain.buy(ENTRY.XP);
  assert.equal(plain.amount(Items.AGILITY_ARENA_TICKET_3), 2);
  const gained = plain.xp() - before;
  assert.equal(gained, Math.floor(345 * GameConstants.EXPERIENCE_MULTIPLIER * 10) / 10);
  const contents = plain.p.getInventory().getItems().filter(item => item?.getId() > 0);
  assert.deepEqual(contents.map(item => item.getId()), [Items.AGILITY_ARENA_TICKET_3], "only the remaining tickets");

  const gloved = shopper(t, [[Items.AGILITY_ARENA_TICKET_3, 1]]);
  gloved.p.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(Items.KARAMJA_GLOVES_2, 1));
  gloved.trade();
  const start = gloved.xp();
  await gloved.buy(ENTRY.XP);
  assert.equal(gloved.amount(Items.AGILITY_ARENA_TICKET_3), 0);
  assert.equal(gloved.xp() - start, Math.floor(379.5 * GameConstants.EXPERIENCE_MULTIPLIER * 10) / 10);
});

test("Buy 10 on Agility XP spends the tickets held, then refuses the rest (rsprox 75)", async (t) => {
  const f = shopper(t, [[Items.AGILITY_ARENA_TICKET_3, 3]]);
  f.trade();
  const before = f.xp();
  await f.buy(ENTRY.XP, 4);
  assert.equal(f.amount(Items.AGILITY_ARENA_TICKET_3), 0);
  assert.equal(f.xp() - before, 3 * Math.floor(345 * GameConstants.EXPERIENCE_MULTIPLIER * 10) / 10);
  assert.ok(f.messages.includes("You don't have enough Agility Arena Tickets."), f.messages.join(" | "));
});

test("Agility XP keeps the tickets when the experience can't land (issue 7941)", async (t) => {
  const f = shopper(t, [[Items.AGILITY_ARENA_TICKET_3, 3]]);
  f.trade();
  f.p.setAttribute("skills:xp-locked", true);
  const before = f.xp();
  await f.buy(ENTRY.XP, 3);
  assert.equal(f.amount(Items.AGILITY_ARENA_TICKET_3), 3);
  assert.equal(f.xp(), before);
  assert.ok(f.messages.includes("You cannot gain experience in that skill right now."), f.messages.join(" | "));
});

/** A shopper whose inventory is full: these items, then bronze daggers. */
function fullShopper(t, inventory) {
  const f = shopper(t, inventory);
  while (f.p.getInventory().getFreeSlots()) f.p.getInventory().add(new core.Item(obj("bronze_dagger"), 1), false);
  f.trade();
  return f;
}

test("Agility XP needs no free inventory slot", async (t) => {
  const xp = Math.floor(345 * GameConstants.EXPERIENCE_MULTIPLIER * 10) / 10;
  for (const [op, spent] of [[2, 1], [3, 3]]) {
    const f = fullShopper(t, [[Items.AGILITY_ARENA_TICKET_3, 3]]);
    const before = f.xp();
    await f.buy(ENTRY.XP, op);
    assert.equal(f.amount(Items.AGILITY_ARENA_TICKET_3), 3 - spent, `op ${op}`);
    assert.equal(f.xp() - before, spent * xp, `op ${op}`);
    assert.ok(!f.messages.includes("You don't have enough inventory space."), f.messages.join(" | "));
  }
});

test("the herbs still need inventory space", async (t) => {
  // The voucher stack outlives the payment, so its slot doesn't free up for the herb.
  const f = fullShopper(t, [[Items.BRIMHAVEN_VOUCHER, 6]]);
  await f.buy(ENTRY.TOADFLAX);
  assert.equal(f.amount(Items.BRIMHAVEN_VOUCHER), 6);
  assert.ok(f.messages.includes("You don't have enough inventory space."), f.messages.join(" | "));
});

test("Buy 5 on the herbs still buys five", async (t) => {
  const f = shopper(t, [[Items.BRIMHAVEN_VOUCHER, 15]]);
  f.trade();
  await f.buy(ENTRY.TOADFLAX, 3);
  assert.equal(f.amount(Items.BRIMHAVEN_VOUCHER), 0);
  assert.equal(f.amount(core.ItemDefinition.forId(obj("toadflax")).getNoteId()), 5);
});

test("the info panel texts are the captured ones", () => {
  const text = (stock) => {
    const request = { shop: Store.STORE, stock, description: "" };
    Store.describe(request);
    return request.description;
  };
  assert.equal(text("agility_arena_shop_stock_1"), "Grants a flat amount of Agility experience.");
  assert.equal(text("agility_arena_shop_stock_4"), "Recolours your Graceful set to be in the Brimhaven colour scheme.");
  assert.equal(text("agility_arena_shop_stock_5"), "You should see the shark...");
});

test("other shops' multiplier-0 rows still buy one unit an order", () => {
  const request = { shop: "tithe_shop_data", stock: "tithe_shop_autoweed_toggle", single: true };
  Store.units(request);
  assert.equal(request.single, true);
});

test("without a ticket the XP row refuses and pays nothing", async (t) => {
  const f = shopper(t);
  f.trade();
  const before = f.xp();
  await f.buy(ENTRY.XP);
  assert.equal(f.xp(), before);
  assert.ok(f.messages.includes("You don't have enough Agility Arena Tickets."), f.messages.join(" | "));
});

test("vouchers buy the herbs noted at the Wiki's prices", async (t) => {
  const f = shopper(t, [[Items.BRIMHAVEN_VOUCHER, 13]]);
  f.trade();
  const bought = [];
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => {
    if (name === "omnishop:bought") bought.push([payload.shop, payload.itemId]);
    return emit(name, payload);
  });
  await f.buy(ENTRY.TOADFLAX);
  await f.buy(ENTRY.SNAPDRAGON);
  // Pirate Jackie's snapdragon is what the league's "Buy a Snapdragon From Pirate Jackie the Fruit" reads (rsprox 1102).
  assert.deepEqual(bought.map(([shop]) => shop), ["agilityarena_rewards_newshop", "agilityarena_rewards_newshop"]);
  assert.equal(f.amount(Items.BRIMHAVEN_VOUCHER), 0, "3 + 10 vouchers");
  assert.equal(f.amount(core.ItemDefinition.forId(obj("toadflax")).getNoteId()), 1);
  assert.equal(f.amount(core.ItemDefinition.forId(obj("snapdragon")).getNoteId()), 1);
});

test("the recolour takes 250 vouchers and the whole outfit, and hands back the Agility Arena one", async (t) => {
  const pieces = ["hood", "cape", "top", "legs", "gloves", "boots"];
  const f = shopper(t, [[Items.BRIMHAVEN_VOUCHER, 260], ...pieces.map((piece) => [obj(`graceful_${piece}`), 1])]);
  f.trade();
  await f.buy(ENTRY.RECOLOUR);
  assert.equal(f.amount(Items.BRIMHAVEN_VOUCHER), 10);
  for (const piece of pieces) {
    assert.equal(f.amount(obj(`graceful_${piece}`)), 0, piece);
    assert.equal(f.amount(obj(`graceful_${piece}_skillcapecolour`)), 1, `${piece} recoloured`);
  }
  assert.equal(f.amount(Items.GRACEFUL_RECOLOUR), 0, "no dummy item");
});

test("the recolour refuses an incomplete outfit", async (t) => {
  const f = shopper(t, [[Items.BRIMHAVEN_VOUCHER, 250], [obj("graceful_hood"), 1]]);
  f.trade();
  await f.buy(ENTRY.RECOLOUR);
  assert.equal(f.amount(Items.BRIMHAVEN_VOUCHER), 250);
  assert.equal(f.amount(obj("graceful_hood")), 1);
  assert.equal(f.amount(obj("graceful_hood_skillcapecolour")), 0);
});

test("the old-or-new shop question needs both tickets", (t) => {
  const definition = core.NpcDefinition.forId(core.NpcIdentifiers.PIRATE_JACKIE_THE_FRUIT);
  const text = "If the player has both old and new tickets:";
  const ask = (inventory) => Store.answerCondition({ definition, text, player: shopper(t, inventory).p });
  assert.equal(ask([[Items.AGILITY_ARENA_TICKET_3, 1]]), false);
  assert.equal(ask([[Items.AGILITY_ARENA_TICKET, 1]]), false);
  assert.equal(ask([[Items.AGILITY_ARENA_TICKET, 1], [Items.AGILITY_ARENA_TICKET_3, 1]]), true);
  assert.equal(Store.answerCondition({ definition, text: "Otherwise:", player: shopper(t).p }), null);
});

test("the transcript's new-shop step opens the store a tick later", (t) => {
  const f = shopper(t);
  const request = { player: f.p, action: "open_shop", target: "Agility Arena Store", handled: false };
  Store.openFromDialogue(request);
  assert.equal(request.handled, true);
  assert.equal(request.end, true);
  for (let i = 0; i < 2; i++) core.TaskManager.process();
  assert.equal(f.p.getInterfaceId(), 819);
});

test("discontinued tickets used on Jackie start her conversion and become vouchers 1:1", (t) => {
  const f = shopper(t, [[Items.AGILITY_ARENA_TICKET, 7], [Items.BRIMHAVEN_VOUCHER, 2]]);
  let started = null;
  t.mock.method(PluginManager, "emitCustomEvent", function (name, payload) {
    if (name === "npc-dialogue:start") started = payload;
  });
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), npcId: f.npc.getId(), itemId: Items.AGILITY_ARENA_TICKET, item: new core.Item(Items.AGILITY_ARENA_TICKET, 7), handled: false };
  Store.useOldTicket(event);
  t.mock.restoreAll();
  assert.equal(event.handled, true);
  assert.ok(started, "the transcript variant starts");
  assert.equal(started.variant, "using-a-discontinued-agility-arena-ticket-on-pirate-jackie-the-fruit");
  const steps = started.select([{ type: "choice", options: [{ text: "Convert [number] tickets to vouchers" }] }]);
  assert.equal(steps[0].options[0].text, "Convert 7 tickets to vouchers");

  Store.convert({ player: f.p, kind: "message", stepId: "DTDJGP", handled: false });
  assert.equal(f.amount(Items.AGILITY_ARENA_TICKET), 0);
  assert.equal(f.amount(Items.BRIMHAVEN_VOUCHER), 9);
});

test("a recoloured graceful piece used on Jackie asks, and Yes reverts that piece for free (Wiki transcript)", (t) => {
  const hood = obj("graceful_hood_skillcapecolour");
  const cape = obj("graceful_cape_skillcapecolour");
  const f = shopper(t, [[hood, 1], [cape, 1]]);
  let started = null;
  t.mock.method(PluginManager, "emitCustomEvent", function (name, payload) {
    if (name === "npc-dialogue:start") started = payload;
  });
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), npcId: f.npc.getId(), itemId: hood, item: f.p.getInventory().getItems()[0], slot: 0, handled: false };
  Store.useGraceful(event);
  t.mock.restoreAll();
  assert.equal(event.handled, true);
  assert.ok(started, "the transcript variant starts");
  assert.equal(started.variant, "using-agility-arena-graceful-outfit-pieces-on-her");

  const yes = { player: f.p, kind: "message", stepId: "PWdp-n", playing: { page: "Pirate Jackie the Fruit", variant: "using-agility-arena-graceful-outfit-pieces-on-her" }, handled: false };
  Store.revertGraceful(yes);
  assert.deepEqual(yes.box, { items: [hood, obj("graceful_hood")] }, "the transcript's two-item box");
  assert.equal(f.amount(hood), 0, "the recoloured hood is gone");
  assert.equal(f.amount(obj("graceful_hood")), 1, "the default hood is back");
  assert.equal(f.amount(cape), 1, "the other recoloured piece is untouched");
});

test("Yes reverts the exact piece used, in its slot, with an identical piece present and after a move", (t) => {
  const hood = obj("graceful_hood_skillcapecolour");
  const cape = obj("graceful_cape_skillcapecolour");
  const f = shopper(t, [[hood, 1], [cape, 1], [hood, 1]]);
  const inventory = f.p.getInventory();
  const used = inventory.getItems()[2];
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), npcId: f.npc.getId(), itemId: hood, item: used, slot: 2, handled: false };
  Store.useGraceful(event);
  assert.equal(event.handled, true);
  // The player moves the used piece to slot 5 before answering.
  inventory.setItem(5, used);
  inventory.setItem(2, new core.Item(-1, 0));
  inventory.refreshItems();
  const yes = { player: f.p, kind: "message", stepId: "PWdp-n", handled: false };
  Store.revertGraceful(yes);
  const at = (slot) => inventory.getItems()[slot]?.getId();
  assert.equal(at(5), obj("graceful_hood"), "the used piece reverts in the slot it moved to");
  assert.equal(at(0), hood, "the identical recoloured hood in slot 0 stays recoloured");
  assert.equal(at(1), cape, "the cape is untouched");
  assert.deepEqual(yes.box, { items: [hood, obj("graceful_hood")] });
});

test("answering Not right now clears the pending piece, so a later PWdp-n cannot revert it", (t) => {
  const hood = obj("graceful_hood_skillcapecolour");
  const f = shopper(t, [[hood, 1]]);
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), npcId: f.npc.getId(), itemId: hood, item: f.p.getInventory().getItems()[0], slot: 0, handled: false };
  Store.useGraceful(event);
  assert.equal(event.handled, true);
  // The No branch's missing step in the dump (type "missing", no kind), then a stray Yes step.
  Store.revertGraceful({ player: f.p, stepId: "plEr7_", handled: false });
  Store.revertGraceful({ player: f.p, kind: "message", stepId: "PWdp-n", handled: false });
  assert.equal(f.amount(hood), 1, "the recoloured hood stays");
  assert.equal(f.amount(obj("graceful_hood")), 0, "nothing was reverted");
});

test("closing the chatbox (Escape) clears the pending piece a tick later", (t) => {
  const hood = obj("graceful_hood_skillcapecolour");
  const f = shopper(t, [[hood, 1]]);
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), npcId: f.npc.getId(), itemId: hood, item: f.p.getInventory().getItems()[0], slot: 0, handled: false };
  Store.useGraceful(event);
  assert.equal(event.handled, true);
  // Escape: the chatbox closes (which itself emits interface:closed), then the deferred tick runs.
  f.p.getPacketSender().sendInterfaceRemoval();
  Store.revertClosed({ player: f.p, interfaceId: 162 });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  Store.revertGraceful({ player: f.p, kind: "message", stepId: "PWdp-n", handled: false });
  assert.equal(f.amount(hood), 1, "the recoloured hood stays");
  assert.equal(f.amount(obj("graceful_hood")), 0, "nothing was reverted");
});

test("a PWdp-n from another playing variant does not revert the pending piece", (t) => {
  const hood = obj("graceful_hood_skillcapecolour");
  const f = shopper(t, [[hood, 1]]);
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), npcId: f.npc.getId(), itemId: hood, item: f.p.getInventory().getItems()[0], slot: 0, handled: false };
  Store.useGraceful(event);
  Store.revertGraceful({ player: f.p, kind: "message", stepId: "PWdp-n", playing: { page: "Pirate Jackie the Fruit", variant: "standard-dialogue" }, handled: false });
  assert.equal(f.amount(hood), 1, "the recoloured hood stays");
});

test("a default graceful piece used on Jackie is left alone", (t) => {
  const f = shopper(t, [[obj("graceful_hood"), 1]]);
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), npcId: f.npc.getId(), itemId: obj("graceful_hood"), slot: 0, handled: false };
  Store.useGraceful(event);
  assert.equal(event.handled, false);
  Store.revertGraceful({ player: f.p, kind: "message", stepId: "PWdp-n", handled: false });
  assert.equal(f.amount(obj("graceful_hood")), 1, "nothing was pending to revert");
});

test("other items on Jackie are left alone", (t) => {
  const f = shopper(t, [[Items.AGILITY_ARENA_TICKET_3, 1]]);
  const event = { player: f.p, target: f.npc, definition: f.npc.getDefinition(), itemId: Items.AGILITY_ARENA_TICKET_3, handled: false };
  Store.useOldTicket(event);
  assert.equal(event.handled, false);
});

test("an Agility XP order reports the tickets it traded at once", async (t) => {
  const orders = [];
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "omnishop:ordered") orders.push([event.stock, event.units]);
    return emit(name, event);
  });
  const f = shopper(t, [[Items.AGILITY_ARENA_TICKET_3, 3]]);
  f.trade();
  await f.buy(ENTRY.XP, 4);
  assert.deepEqual(orders, [[Store.STOCK.XP, 3]]);
});

test("Trailblazer Reloaded's ticket trade task counts the tickets traded this session", async (t) => {
  const awarded = [];
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "league:award-task") awarded.push(event.id);
    return emit(name, event);
  });
  const f = shopper(t, [[Items.AGILITY_ARENA_TICKET_3, 200]]);
  f.p.setAttribute("bot-skip-persistence", true);
  f.p.setProfile("league");
  f.p.setAttribute("league:type", 4);
  f.p.setAttribute("league:areas", [1, 2]); // Misthalin and Karamja
  const done = () => awarded.includes("trade-100-agility-arena-tickets-for-xp");
  const option = 5; // the Buy 50 button
  f.trade();
  await f.buy(ENTRY.XP, option);
  f.p.setLocation(new core.Location(JACKIE.x - 2, JACKIE.y, 0));
  f.trade(); // as after the level-up pop-up closed the store
  await f.buy(ENTRY.XP, option);
  assert.equal(done(), true, "100 across a reopen");
});

const Arena = require("../plugins/minigames/BrimhavenAgilityArena.plugin")._test;
const { OBJECTS } = require("../plugins/minigames/brimhavenagilityarena/Shared.BrimhavenAgilityArena");

function settle() {
  for (let tick = 0; tick < 2; tick++) core.TaskManager.process();
}

function ladder(p, down) {
  const objectId = down ? OBJECTS.ENTRANCE_LADDER : OBJECTS.EXIT_LADDER;
  const object = new core.GameObject(objectId, p.getLocation().clone(), 10, 0, null);
  const request = { player: p, object, objectId, clickType: 1, handled: false };
  PluginManager.emitCustomEvent("ladders:climb", request);
  assert.equal(request.handled, true);
}

function askForStore(p) {
  const request = { player: p, action: "open_shop", target: "Agility Arena Store", handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:action", request);
  assert.ok(request.handled && request.end);
}

function atHut(t) {
  const { p } = shopper(t);
  p.setLocation(new core.Location(Arena.HUT.x, Arena.HUT.y, Arena.HUT.z));
  p.setAttribute(Arena.PAID_ATTRIBUTE, true);
  t.after(() => Arena.clearState(p));
  return p;
}

test("paid ladder lands once after duplicate clicks and the exit spends the fee", t => {
  const p = atHut(t);
  const moves = t.mock.method(p, "moveTo");
  ladder(p, true);
  ladder(p, true);
  settle();
  assert.equal(moves.mock.callCount(), 1);
  assert.ok(Arena.isInArena(p) && Arena.hasSession(p));
  ladder(p, false);
  Arena.advanceCycle(); // The new pillar is still the arena's arrow.
  settle();
  assert.equal(moves.mock.callCount(), 2);
  assert.ok(!Arena.isInArena(p) && !Arena.hasPaid(p));
});

const CLIMB_UP = 828;
const interruptions = {
  "teleport started and cancelled": p => { p.setTeleporting(true); p.setTeleporting(false); },
  "forced move already ended": p => {
    p.setForceMovement(new core.ForceMovement(p.getLocation(), p.getLocation(), 1, 1, 0, -1));
    p.setForceMovement(null);
  },
  "new arrow": p => p.getPacketSender().sendPositionalHint(p.getLocation()),
  "new animation": p => p.performAnimation(new core.Animation(CLIMB_UP), true),
  walk: p => p.getMovementQueue().walkStep(1, 0),
  displacement: p => p.setLocation(p.getLocation().clone().addX(1)),
  logout: p => p.setRegistered(false),
  leaving: p => p.setRemovingNow(),
  disconnect: p => { p.getSession().getChannel().isOpen = () => false; },
  "new busy writer": p => p.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("busy"), 0),
  "replacement modal": p => p.getPacketSender().sendInterface(core.CacheDefinitions.getInterfaceId("teleport_other")),
  "new overlay": p => p.getPacketSender().sendSubInterface(
    core.CacheDefinitions.getComponentId("toplevel_osrs_stretch:overlay_hud"),
    core.CacheDefinitions.getInterfaceId("hosidius_strip_farming"), 1),
  "welcome Play": p => {
    p.getPacketSender().forgetClosedSubInterfaces();
    p.getDialogueManager().refreshCurrent();
    PluginManager.emitCustomEvent("gameframe:ready", { player: p });
  },
};

/** What ends the way in and the shop. A player on the way out is let out all the same. */
const LEAVING = ["logout", "leaving", "disconnect"];

for (const [reason, interrupt] of Object.entries(interruptions)) {
  for (const action of ["entry", "exit", "shop"]) {
    const ends = action !== "exit" && LEAVING.includes(reason);
    test(`${reason} ${ends ? "ends" : "does not stop"} the pending arena ${action}`, t => {
      const p = atHut(t);
      if (action === "exit") p.setLocation(new core.Location(Arena.ENTRY.x, Arena.ENTRY.y, Arena.ENTRY.z));
      if (action === "shop") askForStore(p);
      else ladder(p, action === "entry");
      interrupt(p);
      const location = p.getLocation().clone();
      const mounts = p.getPacketSender().getOpenSubInterfaces();
      settle();
      const shop = p.getAttribute("omnishop:shop") != null;
      if (ends) {
        assert.ok(location.equals(p.getLocation()));
        assert.equal(Arena.hasPaid(p), true);
        assert.deepEqual(p.getPacketSender().getOpenSubInterfaces(), mounts);
        assert.equal(shop, false);
      } else {
        assert.equal(Arena.isInArena(p), action === "entry");
        assert.equal(Arena.hasPaid(p), action !== "exit");
        assert.equal(shop, action === "shop");
      }
    });
  }
}

test("a teleport begun on the ladder keeps the player out of the arena and the fee paid", t => {
  const p = atHut(t);
  ladder(p, true);
  p.setTeleporting(true);
  settle();
  assert.equal(Arena.isInArena(p), false);
  assert.equal(Arena.hasPaid(p), true);
});

test("a climb does not bring back a player who has been moved elsewhere", t => {
  for (const down of [true, false]) {
    const p = atHut(t);
    if (!down) p.setLocation(new core.Location(Arena.ENTRY.x, Arena.ENTRY.y, Arena.ENTRY.z));
    ladder(p, down);
    const elsewhere = new core.Location(JACKIE.x - 1, JACKIE.y + 8, 0);
    p.moveTo(elsewhere);
    settle();
    assert.ok(p.getLocation().equals(elsewhere));
  }
});

test("the fee must still be held when the ladder lands", t => {
  const p = atHut(t);
  ladder(p, true);
  p.setAttribute(Arena.PAID_ATTRIBUTE, null);
  settle();
  assert.equal(Arena.isInArena(p), false);
});

async function tradeThroughDialogue(t, beforeReply) {
  const { p, npc, connection } = shopper(t);
  const request = { player: p, npc, npcId: npc.getId(), handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:start", request);
  assert.ok(request.handled);
  for (let step = 0; step < 4; step++) {
    if (step === 3) beforeReply?.(p);
    const menu = core.MultiChatboxPrompt.getPending(p);
    const group = p.getPacketSender().getChatboxGroupId();
    assert.ok(group >= 0);
    const choice = menu ? menu.options.findIndex(text => text.includes("trade in my tickets")) + 1 : -1;
    if (menu) assert.ok(choice > 0);
    const widgetId = menu ? core.OptionDialogue.OPTIONS_WIDGET_ID : (group << 16) | 5;
    await connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice }]);
    connection.processTurnPackets();
  }
  assert.equal(p.getPacketSender().getChatboxGroupId(), -1);
  return p;
}

test("Jackie's native ticket conversation hands off to the store", async t => {
  const p = await tradeThroughDialogue(t);
  settle();
  assert.equal(p.getAttribute("omnishop:shop"), core.CacheDefinitions.getDbRowId(Store.STORE));
});

test("a new conversation after Jackie's final reply keeps its mount", async t => {
  const p = await tradeThroughDialogue(t);
  core.MultiChatboxPrompt.showPrompt("replacement", p, "Pick", ["First", () => {}, "Second", () => {}]);
  const sender = p.getPacketSender();
  const menu = sender.getOpenSubInterfaces().find(m => m.groupId === sender.getChatboxGroupId());
  assert.ok(menu);
  settle();
  assert.equal(sender.getSubInterfaceAt(menu.targetUid), menu);
  assert.ok(p.getAttribute("omnishop:shop") == null);
  sender.sendInterfaceRemoval();
});

test("walking away before Jackie's final reply does not open the shop", async t => {
  const p = await tradeThroughDialogue(t, player => player.setLocation(player.getLocation().clone().addX(8)));
  settle();
  assert.ok(p.getAttribute("omnishop:shop") == null);
});

test("a stale hand-over line cannot charge the entry fee", t => {
  const { p, amount } = shopper(t, [[Items.COINS, Arena.ENTRY_FEE]]);
  const startedOn = p.getLocation().clone();
  p.setLocation(startedOn.clone().addX(8));
  const request = { player: p, startedOn, kind: "message", stepId: "geqhzb" };
  PluginManager.emitCustomEvent("npc-dialogue:action", request);
  assert.equal(request.end, true);
  assert.equal(amount(Items.COINS), Arena.ENTRY_FEE);
  assert.equal(Arena.hasPaid(p), false);
});

test("the parrot cannot take payment after the player walks away", async t => {
  const { p, amount, connection } = shopper(t, [[Items.COINS, Arena.ENTRY_FEE]]);
  ladder(p, true);
  const group = p.getPacketSender().getChatboxGroupId();
  assert.ok(group >= 0);
  p.setLocation(p.getLocation().clone().addX(8));
  await connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
  connection.processTurnPackets();
  assert.equal(amount(Items.COINS), Arena.ENTRY_FEE);
  assert.equal(Arena.hasPaid(p), false);
});

function openHutLine(p, speaker) {
  if (speaker === "Jackie") {
    p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
      new core.NpcDialogue(0, core.NpcIdentifiers.PIRATE_JACKIE_THE_FRUIT, "Hello there!"),
    ));
  } else {
    new ObjectActionPacketListener().executeAction(p, OBJECTS.ENTRANCE_LADDER, 2809, 3194, 1);
    const queue = p.getMovementQueue();
    for (let tick = 0; tick < 3 && p.getPacketSender().getChatboxGroupId() < 0; tick++) {
      core.TaskManager.process();
      queue.beginCycle();
      queue.processEntityPursuit();
      if (queue.hasPendingWork()) queue.process();
      core.TaskManager.processWalkTo(p.getIndex());
    }
  }
  assert.equal(p.getPacketSender().getChatboxGroupId(), 231);
  return p.getDialogueManager().getCurrent();
}

const continueLine = () => ({ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
const clickLine = () => ({ type: "widget_action", widgetId: 0, groupId: 231, childId: 5, slot: 0, buttonNum: 1 });

for (const reply of [continueLine, clickLine]) {
  for (const delay of [0, 1]) {
    for (const [first, next] of [["parrot", "parrot"], ["parrot", "Jackie"], ["Jackie", "parrot"]]) {
      test(`${reply.name} from ${first} cannot answer a new ${next} line at +${delay}`, async t => {
        const { p, connection, amount } = shopper(t, [[Items.COINS, Arena.ENTRY_FEE]]);
        p.setLocation(new core.Location(2808, 3194, 0));
        const old = openHutLine(p, first);
        await connection.dispatch([reply()]);
        p.getPacketSender().sendInterfaceRemoval();
        const current = openHutLine(p, next);
        assert.notEqual(current, old);
        if (delay) core.TaskManager.process();
        connection.processTurnPackets();
        assert.equal(amount(Items.COINS), Arena.ENTRY_FEE);
        assert.equal(Arena.hasPaid(p), false);
        assert.equal(p.getDialogueManager().getCurrent(), current);
        assert.equal(p.getPacketSender().getChatboxGroupId(), 231);

        await connection.dispatch([continueLine()]);
        connection.processTurnPackets();
        assert.notEqual(p.getDialogueManager().getCurrent(), current);
        assert.equal(Arena.hasPaid(p), next === "parrot");
        assert.equal(amount(Items.COINS), next === "parrot" ? 0 : Arena.ENTRY_FEE);
      });
    }
  }

  test(`Play remounts the parrot and its retired ${reply.name} cannot dismiss Jackie`, async t => {
    const { p, connection, amount } = shopper(t, [[Items.COINS, Arena.ENTRY_FEE]]);
    p.setLocation(new core.Location(2808, 3194, 0));
    openHutLine(p, "parrot");
    interruptions["welcome Play"](p);
    await connection.dispatch([reply()]);
    const jackie = openHutLine(p, "Jackie");
    connection.processTurnPackets();
    assert.equal(p.getDialogueManager().getCurrent(), jackie);
    assert.equal(amount(Items.COINS), Arena.ENTRY_FEE);
  });
}

test("Play rejects the old Continue and a fresh parrot reply takes exactly one fee", async t => {
  const { p, connection, amount } = shopper(t, [[Items.COINS, 2 * Arena.ENTRY_FEE]]);
  p.setLocation(new core.Location(2808, 3194, 0));
  const line = openHutLine(p, "parrot");
  await connection.dispatch([continueLine()]);
  interruptions["welcome Play"](p);
  connection.processTurnPackets();
  assert.equal(amount(Items.COINS), 2 * Arena.ENTRY_FEE);
  for (const [groupId, childId] of [[239, 15], [161, 62]]) {
    await connection.dispatch([{ type: "widget_action", widgetId: 0, groupId, childId, slot: 0, buttonNum: 1 }]);
    connection.processTurnPackets();
    assert.equal(p.getDialogueManager().getCurrent(), line);
  }
  await connection.dispatch([continueLine()]);
  connection.processTurnPackets();
  assert.ok(Arena.hasPaid(p));
  assert.equal(amount(Items.COINS), Arena.ENTRY_FEE);
});

test("a called-off stop leaves the climb and the shop opening going", t => {
  const first = atHut(t), second = atHut(t);
  ladder(first, true);
  askForStore(second);
  PluginManager.emitServerShutdown({});
  settle();
  assert.equal(Arena.isInArena(first), true);
  assert.ok(second.getAttribute("omnishop:shop") != null);
});
