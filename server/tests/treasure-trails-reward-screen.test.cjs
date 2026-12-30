const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const Json = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Screen = require("../plugins/treasuretrails/CasketRewardScreen.plugin");
const Caskets = require("../plugins/treasuretrails/trails/Caskets.TreasureTrails");
const Beginner = require("../plugins/treasuretrails/beginner/Rewards.BeginnerTreasureTrails");
const Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
let core, index = 1400;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins")); core = PM.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3222, 3218); PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(index++); p.setUsername("cluesave" + index); p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0));
  t.after(() => { core.TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  return p;
}
function open(p, tier = "easy") {
  const id = tier === "beginner" ? 23245 : Runtime.data(byName.get(tier)).casket;
  const item = new core.Item(id); p.getInventory().setItem(0, item);
  const old = Math.random;
  try { Math.random = () => 0; return (tier === "beginner" ? Beginner : Caskets).open({ player: p, itemId: id, slot: 0, item }); }
  finally { Math.random = old; }
}
function totals(items) {
  const out = {};
  for (const { id, amount } of items) out[id] = (out[id] ?? 0) + amount;
  return out;
}
function bag(p) { return totals(p.getInventory().getValidItems().map(item => ({ id: item.getId(), amount: item.getAmount() }))); }
function reload(t, p) {
  const codec = new Json.JsonPlayerPersistence();
  const encoded = JSON.stringify(PlayerSave.fromPlayer(p), codec.replacer.bind(codec));
  const restored = actor(t);
  codec.hydratePlayerSave(JSON.parse(encoded, codec.reviver.bind(codec))).applyToPlayer(restored);
  return restored;
}
test("all six tiers display owed items without inventory credit; closing transfers once", t => {
  for (const tier of ["beginner", "easy", "medium", "hard", "elite", "master"]) {
    const p = actor(t); assert.equal(open(p, tier), true);
    assert.deepEqual(bag(p), {}, tier + ": bag is unchanged while the screen is open");
    const pending = p.getAttribute(Screen.PENDING_ATTRIBUTE);
    assert.ok(pending.length > 0, tier);
    const key = Runtime.completedAttribute({name:tier});
    assert.equal(p.getAttribute(key), 1, "completion still happens at opening");
    assert.equal(p.getInterfaceId(), 73);
    const expected = totals(pending);
    p.getPacketSender().sendInterfaceRemoval();
    assert.deepEqual(bag(p), expected, tier);
    Screen.closed({ player: p, interfaceId: 73 }); Screen.settle({ player: p });
    assert.deepEqual(bag(p), expected, "repeated close cannot duplicate");
  }
});
test("autosaved pending rewards survive the actual JSON codec and login exactly once", t => {
  const p = actor(t); open(p); const expected = totals(p.getAttribute(Screen.PENDING_ATTRIBUTE));
  const restored = reload(t, p);
  assert.deepEqual(bag(restored), {}); assert.deepEqual(totals(restored.getAttribute(Screen.PENDING_ATTRIBUTE)), expected);
  PM.emitPlayerLogin({ player: restored, username: restored.getUsername(), isNewAccount: false });
  assert.deepEqual(bag(restored), expected); assert.deepEqual(restored.getAttribute(Screen.PENDING_ATTRIBUTE), []);
  const twice = reload(t, restored); PM.emitPlayerLogin({ player: twice, username: twice.getUsername(), isNewAccount: false });
  assert.deepEqual(bag(twice), expected, "cleared obligation does not return after reload");
});
test("replacement modal preserves the same one-time transfer", t => {
  const p = actor(t); open(p); const expected = totals(p.getAttribute(Screen.PENDING_ATTRIBUTE)); p.getPacketSender().sendInterface(12);
  assert.deepEqual(bag(p), expected); const restored = reload(t, p); Screen.settle({ player: restored }); assert.deepEqual(bag(restored), expected, "reload");
});
test("logout with a full bag keeps the owed rewards saved instead of dropping them unattended", t => {
  const p = actor(t); open(p); const expected = totals(p.getAttribute(Screen.PENDING_ATTRIBUTE));
  for (let i = 0; i < 28; i++) p.getInventory().setItem(i, new core.Item(core.ItemIdentifiers.RAKE));
  const drops = []; t.mock.method(core.ItemOnGroundManager, "registers", (_player, item) => drops.push(item));
  const queue = core.World.getRemovePlayerQueue(); queue.push(p);
  try { p.getPacketSender().sendInterfaceRemoval(); PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
  finally { queue.splice(queue.indexOf(p), 1); }
  assert.deepEqual(drops, [], "nothing is dropped while the owner leaves");
  assert.deepEqual(totals(p.getAttribute(Screen.PENDING_ATTRIBUTE)), expected);
  const restored = reload(t, p); restored.getInventory().resetItems();
  PM.emitPlayerLogin({ player: restored, username: restored.getUsername(), isNewAccount: false });
  assert.deepEqual(bag(restored), expected, "login delivers exactly once");
  assert.deepEqual(restored.getAttribute(Screen.PENDING_ATTRIBUTE), []);
});
test("unrelated closes do not grant; repeated opening conserves both reward obligations", t => {
  const p = actor(t); open(p); const first = p.getAttribute(Screen.PENDING_ATTRIBUTE);
  Screen.closed({ player:p, interfaceId:12 }); assert.deepEqual(bag(p), {});
  open(p); const both = p.getAttribute(Screen.PENDING_ATTRIBUTE);
  assert.equal(both.length, first.length * 2); p.getPacketSender().sendInterfaceRemoval(); assert.deepEqual(bag(p), totals(both));
});
test("full inventory and saturated stack deliver exact overflow once through forceAdd", t => {
  const p = actor(t), inv = p.getInventory(), id = core.ItemIdentifiers.COINS;
  inv.setItem(0, new core.Item(id, 2147483646));
  for (let i = 1; i < 28; i++) inv.setItem(i, new core.Item(core.ItemIdentifiers.RAKE));
  const manager = core.ItemOnGroundManager;
  assert.ok(manager, "ground manager is exposed by the production API");
  const drops = [];
  t.mock.method(manager, "registers", (_player,item) => drops.push(item));
  Screen.queue(p, [{creditId:id,amount:5,stackable:true},{creditId:core.ItemIdentifiers.SPADE,amount:2,stackable:false}]);
  Screen.settle({player:p}); Screen.settle({player:p});
  assert.equal(inv.getAmount(id), 2147483647);
  assert.deepEqual(totals(drops.map(i=>({id:i.getId(),amount:i.getAmount()}))), {[id]:4,[core.ItemIdentifiers.SPADE]:2});
  assert.deepEqual(p.getAttribute(Screen.PENDING_ATTRIBUTE), []);
});

test("a real won-Mimic checkpoint uses the shared screen close and saved obligation", t => {
  const p = actor(t);
  const State = require("../plugins/bosses/mimic/State.Mimic");
  const Reward = require("../plugins/bosses/mimic/Reward.Mimic");
  const item = new core.Item(core.ItemIdentifiers.MIMIC);
  p.getInventory().setItem(0,item); State.initialize(item,"elite",4);
  const won=State.ensure(p,item); State.defeat(p,item,won.id);
  const old=Math.random;try{Math.random=()=>0.1;Reward.openMimic({player:p,item,slot:0});}finally{Math.random=old;}
  assert.deepEqual(bag(p), {});
  const owed=totals(p.getAttribute(Screen.PENDING_ATTRIBUTE));assert.ok(Object.keys(owed).length);
  p.getPacketSender().sendInterfaceRemoval();assert.deepEqual(bag(p),owed);
  const restored=reload(t,p);Screen.settle({player:restored});assert.deepEqual(bag(restored),owed);
});

/** A player with a casket in slot 3 (and a Mimic in slot 0), opened by the client's own click. */
function heldMimic(t, tierName, { amount = 1, mimic = true } = {}) {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const p = actor(t), inv = p.getInventory(), casket = Runtime.data(byName.get(tierName)).casket;
  p.needsPlacement = false;
  const client = new ClientConnection(p.getSession().getChannel?.() ?? { isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  client.player = p;
  if (mimic) inv.setItem(0, new core.Item(core.ItemIdentifiers.MIMIC));
  inv.setItem(3, new core.Item(casket, amount));
  const op = [2, 3, 4, 6, 7].find(candidate => ItemActionPacketListener.resolveInventoryWidgetAction(casket, candidate)?.option === "Open");
  assert.ok(op, "the cache gives the casket Open");
  const send = async packet => { await client.dispatch([packet]); client.processTurnPackets(); };
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  return {
    p, inv, casket, completed: () => p.getAttribute(Runtime.completedAttribute(byName.get(tierName))) ?? 0,
    click: () => send({ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot: 3, itemId: casket }),
    box: () => p.getDialogueManager().getCurrent()?.getText?.(),
    next: () => send({ type: "dialogue_continue", widgetId: (229 << 16) | 2, childIndex: -1 }),
    menu: () => MultiChatboxPrompt.getPending(p),
    choose: option => send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option }),
  };
}
const MIMIC_WARNING = "You already have a Mimic, and cannot be given another one. Do you wish to open the casket anyway?";

test("an elite or master casket warns a player who carries a Mimic; Yes opens it, No keeps it", async t => {
  for (const tier of ["elite", "master"]) {
    const f = heldMimic(t, tier);
    await f.click();
    assert.equal(f.box()?.replace(/<br>/g, " "), MIMIC_WARNING, tier);
    assert.equal(f.completed(), 0, "nothing opens before the answer");
    await f.next();
    assert.deepEqual(f.menu(), { title: "Do you wish to open the casket anyway?", options: ["Yes.", "No."] });
    await f.choose(2);
    assert.equal(f.menu(), null);
    assert.equal(f.inv.getAmount(f.casket), 1, "No keeps the casket");
    assert.equal(f.completed(), 0);
    await f.click(); await f.next(); await f.choose(1);
    assert.equal(f.completed(), 1, "Yes opens it");
    assert.equal(f.inv.getAmount(f.casket), 0);
    assert.equal(f.p.getInterfaceId(), 73, "on the reward screen");
    assert.equal(f.inv.getAmount(core.ItemIdentifiers.MIMIC), 1, "and gives no second Mimic");
    await f.choose(1);
    assert.equal(f.completed(), 1, "the answer counts once");
  }
});

test("no warning for the lower tiers or without a Mimic", async t => {
  for (const [tier, mimic] of [["easy", true], ["medium", true], ["hard", true], ["elite", false], ["master", false]]) {
    const f = heldMimic(t, tier, { mimic });
    await f.click();
    assert.equal(f.box(), undefined, tier);
    assert.equal(f.completed(), 1, `${tier} opens at once`);
  }
});

test("a casket that left its slot while the question was open is not opened; a stack loses one", async t => {
  const gone = heldMimic(t, "elite");
  await gone.click(); await gone.next();
  gone.inv.setItem(3, new core.Item(-1, 0));
  await gone.choose(1);
  assert.equal(gone.completed(), 0, "dropped");
  const swapped = heldMimic(t, "elite");
  await swapped.click(); await swapped.next();
  swapped.inv.setItem(3, new core.Item(swapped.casket, 1));
  await swapped.choose(1);
  assert.equal(swapped.completed(), 0, "another casket in the slot was not the one asked about");
  assert.equal(swapped.inv.getAmount(swapped.casket), 1);
  const stack = heldMimic(t, "elite", { amount: 5 });
  await stack.click(); await stack.next(); await stack.choose(1);
  assert.equal(stack.completed(), 1);
  assert.equal(stack.inv.getAmount(stack.casket), 4);
});

const CASKET_TIERS = ['easy', 'medium', 'hard', 'elite', 'master'];
function completionFixture(t, name, { amount = 1, final = true, full = true, auxiliary = false } = {}) {
  const p = actor(t), tier = byName.get(name), data = Runtime.data(tier), inv = p.getInventory();
  const step = auxiliary ? data.steps.find(step => step.challenge?.itemId) : data.rollable[0];
  assert.ok(step, name + ': source step exists');
  const state = { version: 1, token: `stack-${p.getUsername()}`, revision: 0,
    length: tier.length[0], completed: final ? tier.length[0] - 1 : 0, row: step.row };
  const clue = new core.Item(step.itemId, 1).setMetaValue(Runtime.metaKey(tier), state);
  inv.setItem(7, clue);
  if (amount) inv.setItem(13, new core.Item(data.casket, amount));
  if (auxiliary) inv.setItem(14, new core.Item(step.challenge.itemId, 1).setMetaValue(Runtime.metaKey(tier), state));
  if (full) for (let slot = 0; slot < inv.capacity(); slot++) if (inv.get(slot).getId() < 0) inv.setItem(slot, new core.Item(4151, 1));
  return { p, inv, tier, clue, casket: data.casket, trail: Runtime.stateOf(p, 7) };
}
const inventoryState = inv => inv.getItems().map(item => [item.getId(), item.getAmount(), item.getMeta()]);

test('casket completion uses the real stack-aware inventory in a full bag for all five tiers', t => {
  for (const name of CASKET_TIERS) {
    const { p, inv, clue, casket, trail } = completionFixture(t, name);
    assert.equal(core.ItemDefinition.forId(casket).isStackable(), true, name + ': production-loaded cache definition');
    assert.equal(inv.getFreeSlots(), 0);
    const fillers = inv.getAmount(4151);
    assert.equal(Runtime.advance(p, trail, Math.random, {}, false), true);
    const stacks = inv.getValidItems().filter(item => item.getId() === casket);
    assert.equal(stacks.length, 1, name + ': completion joins the existing stack');
    assert.equal(stacks[0].getAmount(), 2);
    assert.equal(inv.get(7).getId(), -1, 'the exact clue slot is released');
    assert.equal(inv.getAmount(4151), fillers, 'unrelated full-bag items are preserved');
    assert.equal(inv.getFreeSlots(), 1);
    assert.equal(Runtime.advance(p, trail, Math.random, {}, false), false, 'stale completion cannot credit twice');
    assert.equal(stacks[0].getAmount(), 2);
    assert.equal(Number(p.getAttribute(Runtime.completedAttribute(trail.tier))) || 0, 0,
      'completion counters/reward rolls still belong to casket opening');
  }
});

test('casket completion refuses overflow without changing clue, trail or auxiliary state, then retries', t => {
  const MAX = 2147483647;
  for (const name of CASKET_TIERS) {
    const f = completionFixture(t, name, { amount: MAX });
    const before = inventoryState(f.inv);
    assert.equal(Runtime.advance(f.p, f.trail, Math.random, {}, false), false, name);
    assert.strictEqual(f.inv.get(7), f.clue, 'the exact clue object remains');
    assert.deepEqual(inventoryState(f.inv), before, 'no item or metadata is lost at the stack limit');
    assert.equal(Runtime.stillHeld(f.p, f.trail).state.token, f.trail.state.token);
    f.inv.get(13).setAmount(MAX - 1);
    assert.equal(Runtime.advance(f.p, f.trail, Math.random, {}, false), true, 'same final step remains retryable');
    assert.equal(f.inv.get(13).getAmount(), MAX);
    assert.equal(f.inv.getValidItems().filter(item => item.getId() === f.casket).length, 1);
  }
  const f = completionFixture(t, 'hard', { amount: MAX, auxiliary: true });
  const auxiliary = f.inv.get(14), before = inventoryState(f.inv);
  assert.equal(Runtime.advance(f.p, f.trail, Math.random, {}, false), false);
  assert.strictEqual(f.inv.get(14), auxiliary, 'refusal happens before challenge-scroll cleanup');
  assert.deepEqual(inventoryState(f.inv), before);
});

test('opening a trails casket plays jingle 193 as the reward interface opens', t => {
  for (const tier of ["easy", "medium", "hard", "elite", "master"]) {
    const p = actor(t);
    const played = [];
    const sender = p.getPacketSender();
    const original = sender.sendJingle.bind(sender);
    sender.sendJingle = (jingle) => { played.push(jingle); return original(jingle); };
    try {
      assert.equal(open(p, tier), true, tier);
    } finally {
      sender.sendJingle = original;
    }
    assert.deepEqual(played, [193], tier + ": jingle 193 exactly once");
    assert.equal(p.getInterfaceId(), 73, tier);
  }
});

test('first casket placement and nonfinal clue progression keep their existing exact slot behavior', t => {
  for (const name of CASKET_TIERS) {
    const first = completionFixture(t, name, { amount: 0 });
    assert.equal(Runtime.advance(first.p, first.trail, Math.random, {}, false), true);
    assert.equal(first.inv.get(7).getId(), first.casket);
    assert.equal(first.inv.get(7).getAmount(), 1);
    const next = completionFixture(t, name, { final: false });
    assert.equal(Runtime.advance(next.p, next.trail, () => 0, {}, false), true);
    const continued = Runtime.stateOf(next.p, 7);
    assert.equal(continued.state.token, next.trail.state.token);
    assert.equal(continued.state.completed, 1);
    assert.equal(continued.state.revision, 1);
    assert.equal(next.inv.get(13).getAmount(), 1, 'nonfinal steps do not add a casket');
  }
});
