// Run after `yarn build`: node --test tests/dt2-finale-bandit.test.cjs
//
// Desert Treasure II after the quest (dt2/Finale.DesertTreasureII.js): the Mysterious Bandit in the
// Ancient Vault (rsprox 2337, 3168; Wiki: Mysterious Bandit, Ancient lamp) and Azzanadra's ring of
// visibility branch, which counts a banked ring as brought (rsprox 1703 t18005).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const BANDIT = 12347;
const VISIBLE_VARBIT = 15151, MET_VARBIT = 15143;
const RING_NOT_BROUGHT = "5SaTEj", RING_BROUGHT = "ZicU9h";

const { decodeShopOpen } = require("./helpers/shop-open-packet.cjs");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
});

/** The finale unit with its hooks recorded, and a quest whose completion the test sets. */
function finale() {
  const hooks = { variant: [], condition: [], events: new Map(), areas: [], bank: [] };
  const api = new Proxy({
    core,
    persistAttribute() {},
    onNpcDialogueVariant: (fn) => hooks.variant.push(fn),
    onNpcDialogueCondition: (fn) => hooks.condition.push(fn),
    onCustomEvent(name, fn) { if (!hooks.events.has(name)) hooks.events.set(name, []); hooks.events.get(name).push(fn); },
    registerArea: (area) => hooks.areas.push(area),
    onCanBankItem: (fn) => hooks.bank.push(fn),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const state = { complete: true };
  const attrs = Object.fromEntries(["FINAL_CELL_ACTIVE", "FINAL_CELL_OPEN", "FINAL_CELL_GEAR", "FINAL_CELL_CHEST",
    "FINAL_CELL_GATE_OPENED", "FINAL_FIGURE_STARTED", "FINAL_FIGURE_DEFEATED", "FINAL_ROOM", "FINAL_WIGHTS_STARTED",
    "FINAL_WIGHTS_COMPLETE", "FINAL_AFTERMATH_PROGRESS"].map((key) => [key, `test:${key}`]));
  attrs.REWARD_LAMP_USED = "desert-treasure-ii:reward-lamp-used";
  require("../plugins/quests/dt2/Finale.DesertTreasureII")(api, {
    I: core.ItemIdentifiers, N: core.NpcIdentifiers, S: { FINALE: 1, COMPLETE: 2 }, PAGE: "Desert Treasure II - The Fallen Empire",
    attrs, quest: () => ({ isComplete: () => state.complete }), spawned: () => new WeakMap(), stage: () => 2,
    syncNativeProgress() {}, statement() {}, talk() {}, startTranscript() {},
  });
  const ask = (list, event) => list.map((fn) => fn(event)).find((answer) => answer !== null && answer !== undefined) ?? null;
  return {
    state, attrs, hooks,
    variant: (player) => ask(hooks.variant, { player, npcId: BANDIT }),
    condition: (player, stepId, npcId = BANDIT) => ask(hooks.condition, { player, npcId, stepId }),
    emit: (name, event) => (hooks.events.get(name) ?? []).forEach((fn) => fn(event)),
  };
}

let next = 4400;
function player() {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bandit" + p.getIndex());
  return p;
}

test("his first talk plays until its menu opens, then the standard one; met is saved and sent", () => {
  const f = finale();
  const p = player();
  assert.equal(f.variant(p), "first-time-speaking");
  const line = { player: p, npcId: BANDIT, text: "Indeed." };
  f.emit("npc-dialogue:line", line);
  assert.equal(typeof line.after, "function");
  line.after();
  assert.equal(f.variant(p), "standard-dialogue");
  assert.equal(p.getPacketSender().getVarbit(MET_VARBIT), 1);
});

test("he is shown from the first vault visit after the quest, not before it", () => {
  const f = finale();
  const p = player();
  const [vault] = f.hooks.areas;
  f.state.complete = false;
  vault.postEnter(p);
  assert.equal(p.getPacketSender().getVarbit(VISIBLE_VARBIT), 0);
  f.state.complete = true;
  vault.postEnter(p);
  assert.equal(p.getPacketSender().getVarbit(VISIBLE_VARBIT), 1);
});

test("lamps not used and not held are owed, and he hands them over", () => {
  const f = finale();
  const p = player();
  p.setAttribute("desert-treasure-ii:reward-lamps-used", 1);
  p.setAttribute(f.attrs.REWARD_LAMP_USED, true);
  assert.equal(f.condition(p, "czT0FW"), true);
  f.emit("npc-dialogue:action", { player: p, npcId: BANDIT, stepId: "9A4bvb" });
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ANCIENT_LAMP), 2);
  assert.equal(f.condition(p, "czT0FW"), false);
  // A save from before the count (a lamp used, none counted) is owed nothing.
  const legacy = player();
  legacy.setAttribute(f.attrs.REWARD_LAMP_USED, true);
  assert.equal(f.condition(legacy, "UUYlO3"), false);
});

test("banked lamps are held, not owed, and the lamp can't be banked (Wiki: Bankable: No)", () => {
  const f = finale();
  const p = player();
  p.getBank(0).add(new core.Item(core.ItemIdentifiers.ANCIENT_LAMP, 3), false);
  assert.equal(f.condition(p, "czT0FW"), false, "three banked lamps leave none owed");
  f.emit("npc-dialogue:action", { player: p, npcId: BANDIT, stepId: "9A4bvb" });
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ANCIENT_LAMP), 0);
  const messages = [];
  p.sendMessage = (text) => messages.push(text);
  const event = { player: p, item: new core.Item(core.ItemIdentifiers.ANCIENT_LAMP, 1), allow: true };
  f.hooks.bank.forEach((fn) => fn(event));
  assert.equal(event.allow, false);
  assert.deepEqual(messages, ["The lamp cannot be placed in the bank."]);
  const other = { player: p, item: new core.Item(core.ItemIdentifiers.LOGS, 1), allow: true };
  f.hooks.bank.forEach((fn) => fn(other));
  assert.equal(other.allow, true);
});

test("owed lamps are counted, not inferred: a lamp lost on death isn't owed, a destroyed one is", () => {
  const f = finale();
  const p = player();
  // Completion with room for all three: none owed.
  p.setAttribute("desert-treasure-ii:reward-lamps-owed", 0);
  p.setAttribute("desert-treasure-ii:reward-lamps-counted", true);
  // Three lamps carried into a death and left in the grave (no longer in the pack or bank).
  assert.equal(f.condition(p, "czT0FW"), false, "lamps in a grave or Death's Office are not owed");
  f.emit("npc-dialogue:action", { player: p, npcId: BANDIT, stepId: "9A4bvb" });
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ANCIENT_LAMP), 0);
  // Wiki (Ancient lamp): "You can get another from the Ancient Vault." after Destroy.
  f.emit("destroy-item:destroyed", { player: p, itemId: core.ItemIdentifiers.ANCIENT_LAMP, amount: 1 });
  assert.equal(f.condition(p, "czT0FW"), true);
  f.emit("npc-dialogue:action", { player: p, npcId: BANDIT, stepId: "9A4bvb" });
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ANCIENT_LAMP), 1);
  assert.equal(f.condition(p, "czT0FW"), false, "handed out once");
  f.emit("destroy-item:destroyed", { player: p, itemId: core.ItemIdentifiers.LOGS, amount: 1 });
  assert.equal(f.condition(p, "czT0FW"), false, "other items don't count");
  // Used lamps cap what destroying can owe.
  p.setAttribute("desert-treasure-ii:reward-lamps-used", 3);
  f.emit("destroy-item:destroyed", { player: p, itemId: core.ItemIdentifiers.ANCIENT_LAMP, amount: 1 });
  assert.equal(f.condition(p, "czT0FW"), false);
});

test("an older completion destroying a lamp before the count exists owes it once", () => {
  const f = finale();
  const p = player();
  const LAMP = core.ItemIdentifiers.ANCIENT_LAMP;
  p.getInventory().adds(LAMP, 3);
  // DestroyItem deletes the lamp, then emits the event.
  p.getInventory().deleteNumber(LAMP, 1);
  f.emit("destroy-item:destroyed", { player: p, itemId: LAMP, amount: 1 });
  assert.equal(p.getAttribute("desert-treasure-ii:reward-lamps-owed"), 1);
  f.emit("npc-dialogue:action", { player: p, npcId: BANDIT, stepId: "9A4bvb" });
  assert.equal(p.getInventory().getAmount(LAMP), 3, "the destroyed lamp comes back once");
});

test("a quiet bank check refuses the lamp without a message", () => {
  const f = finale();
  const p = player();
  const messages = [];
  p.sendMessage = (text) => messages.push(text);
  const event = { player: p, item: new core.Item(core.ItemIdentifiers.ANCIENT_LAMP, 1), allow: true, quiet: true };
  f.hooks.bank.forEach((fn) => fn(event));
  assert.equal(event.allow, false);
  assert.deepEqual(messages, []);
});

test("'Azzanadra offered me a ring...' shows only when completion had no room for the ring, and he hands it over", () => {
  const f = finale();
  const p = player();
  assert.equal(f.condition(p, "Aq6SKx"), false, "a ring received at completion leaves the option hidden");
  p.setAttribute("desert-treasure-ii:ring-owed", true);
  assert.equal(f.condition(p, "Aq6SKx"), true);
  const handout = { player: p, npcId: BANDIT, stepId: "rD9gb-", kind: "message", handled: false };
  f.emit("npc-dialogue:action", handout);
  assert.equal(handout.handled, false, "the transcript's own line still shows");
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.RING_OF_SHADOWS_UNCHARGED_), 1);
  assert.equal(f.condition(p, "Aq6SKx"), false, "handed over once");
});

test("'I need another ring.' opens his ring shop under dt2_vault_shop, where one ring always stands", (t) => {
  const f = finale();
  const p = player();
  const { ShopManager, ItemIdentifiers: I, Item } = core;
  const packets = [], scripts = [];
  t.mock.method(p.getSession(), "sendClientPacket", (packet) => packets.push(Buffer.from(packet)) > 0);
  const sender = p.getPacketSender(), script = sender.sendInterfaceScript;
  t.mock.method(sender, "sendInterfaceScript", function (id, args, ...rest) { scripts.push([id, args]); return script.call(this, id, args, ...rest); });
  const stock = () => packets.map((packet) => { try { return decodeShopOpen(packet); } catch { return null; } })
    .filter((shop) => shop?.stock?.some((entry) => entry.itemId === I.RING_OF_SHADOWS_UNCHARGED_)).at(-1);

  const action = { player: p, npcId: BANDIT, stepId: "zNvs5S" };
  f.emit("npc-dialogue:action", action);
  action.wait();
  t.after(() => ShopManager.close(p));
  // rsprox 232/03168 t13638: shop_main_init dt2_vault_shop, no Buy 50, one uncharged ring.
  assert.deepEqual(scripts.find(([id]) => id === 1074)[1], [core.CacheDefinitions.getInventoryId("dt2_vault_shop"), "Mysterious Bandit", -1, 0, 0]);
  assert.equal(stock().inventoryId, 816);
  assert.deepEqual(stock().stock.map(({ itemId, quantity }) => [itemId, quantity]), [[I.RING_OF_SHADOWS_UNCHARGED_, 1]]);

  p.getInventory().add(new Item(I.COINS, 160_000), false);
  for (const rings of [1, 2]) { // 03168 t13994: still one after a purchase
    ShopManager.handleWidgetAction(p, { groupId: 300, childId: 16, buttonNum: 2, slot: 1, itemId: I.RING_OF_SHADOWS_UNCHARGED_ });
    assert.equal(p.getInventory().getAmount(I.RING_OF_SHADOWS_UNCHARGED_), rings);
    assert.equal(p.getInventory().getAmount(I.COINS), 160_000 - rings * 75_000);
    assert.equal(stock().stock[0].quantity, 1);
  }
});

test("an owed ring keeps his first talk, keeps a slot from the lamps, and a full pack ends the chat", () => {
  const f = finale();
  const p = player();
  const line = { player: p, npcId: BANDIT, text: "Indeed." };
  f.emit("npc-dialogue:line", line);
  line.after();
  p.setAttribute("desert-treasure-ii:ring-owed", true);
  assert.equal(f.variant(p), "first-time-speaking", "only his first talk offers the ring");
  const inventory = p.getInventory();
  while ((inventory.getFreeSlots?.() ?? 0) > 1) inventory.adds(core.ItemIdentifiers.LOGS, 1);
  p.setAttribute(f.attrs.REWARD_LAMP_USED, false);
  f.emit("npc-dialogue:action", { player: p, npcId: BANDIT, stepId: "v4Qwiy" });
  assert.equal(inventory.getAmount(core.ItemIdentifiers.ANCIENT_LAMP), 0, "the last slot is the ring's");
  inventory.adds(core.ItemIdentifiers.LOGS, 1);
  const refused = { player: p, npcId: BANDIT, stepId: "rD9gb-", kind: "message", handled: false };
  f.emit("npc-dialogue:action", refused);
  assert.equal(refused.end, true);
  assert.equal(f.condition(p, "Aq6SKx"), true, "still owed");
});

test("Azzanadra counts a banked ring of visibility as brought", () => {
  const f = finale();
  const p = player();
  assert.equal(f.condition(p, RING_BROUGHT, 12307), false);
  assert.equal(f.condition(p, RING_NOT_BROUGHT, 12307), true);
  p.getBank(0).add(new core.Item(core.ItemIdentifiers.RING_OF_VISIBILITY, 1), false);
  assert.equal(f.condition(p, RING_BROUGHT, 12307), true);
  assert.equal(f.condition(p, RING_NOT_BROUGHT, 12307), false);
});
