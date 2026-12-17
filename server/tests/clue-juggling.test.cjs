// Run after `yarn build`: node --test tests/clue-juggling.test.cjs
// Clue juggling: a dropped clue scroll, challenge scroll or Mimic lies an hour (rsprox 91, 1768: despawn=6100,
// ownership=self, neverturnpublic=true), its timer paused while its owner is logged out (Wiki Guide:Clue Juggling),
// and the steps done are the tier's: a new clue sets them back to 0, on the floor too (normal-world recording, rev 243).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { ItemOnGround, State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
const { DropItemPacketListener } = require("../dist/net/packet/impl/DropItemPacketListener");
const { Wilderness } = require("../dist/game/content/wilderness/Wilderness");
const { Sounds } = require("../dist/game/Sounds");
const Juggling = require("../plugins/treasuretrails/Juggling.ClueCapacity");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const CapacityPlugin = require("../plugins/treasuretrails/ClueCapacity.plugin");
const TrailsPlugin = require("../plugins/treasuretrails/TreasureTrails.plugin");
const Trails = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
const BeginnerPlugin = require("../plugins/treasuretrails/BeginnerTreasureTrails.plugin");
const Beginner = require("../plugins/treasuretrails/beginner/Runtime.BeginnerTreasureTrails");

const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;
const INVENTORY = 3214;
const NAME = "JuggleTest";

/** The unit with its hooks captured, and an event bus the beginner runtime shares. */
function attach() {
  const events = new Map(), hooks = {};
  const api = { core, persistAttribute() {}, onItemDropPolicy: fn => { hooks.drop = fn; },
    onPlayerLogout: fn => { hooks.logout = fn; }, onPlayerLogin: fn => { hooks.login = fn; },
    onCustomEvent: (name, fn) => events.set(name, [...(events.get(name) ?? []), fn]),
    emitCustomEvent: (name, request) => { for (const fn of events.get(name) ?? []) fn(request); } };
  Juggling.attach(api);
  return { api, hooks };
}

function player(items = []) {
  const slots = [...items, ...Array(28 - items.length).fill(null)], attributes = new Map();
  const sender = new Proxy({}, { get: (_, name) => name === "getVarbit" ? () => 0 : () => sender });
  const inventory = { capacity: () => 28, getItems: () => slots, refreshItems() { return inventory; },
    setItem(slot, item) { slots[slot] = item?.getId() === -1 ? null : item; return inventory; } };
  return { slots, attributes, getUsername: () => NAME, getIndex: () => 7, isPlayerBot: () => false, isPlayer: () => true,
    getLocation: () => new Location(3222, 3218, 0), getPrivateArea: () => null, getInventory: () => inventory,
    getPacketSender: () => sender, getHitpoints: () => 99, busy: () => false, getRights: () => null,
    getSkillManager: () => ({ stopSkillable() {} }), sendMessage() {},
    getAttribute: key => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value) };
}

function cycle() {
  World.processCycle = World.getProcessCycle() + 1;
  ItemOnGroundManager.process();
}

function withWorld(fn) {
  const items = World.getItems(), previous = items.splice(0), cycleBefore = World.getProcessCycle();
  const finishedBefore = ItemOnGroundManager.finishedCycle;
  try { World.processCycle = 5000; cycle(); return fn(); }
  finally {
    items.splice(0, items.length, ...previous);
    World.processCycle = cycleBefore; ItemOnGroundManager.finishedCycle = finishedBefore;
  }
}

/** The real drop path with only this unit's drop policy installed. */
function drop(t, hooks, p, slot = 0) {
  t.mock.method(PluginManager, "emitItemDropPolicy", event => { hooks.drop(event); return event.handled === true; });
  t.mock.method(PluginManager, "emitCustomEvent", () => {});
  t.mock.method(Wilderness, "isIn", () => false);
  t.mock.method(Sounds, "sendSound", () => {});
  const id = p.slots[slot].getId();
  DropItemPacketListener.drop(p, id, INVENTORY, slot);
  return World.getItems().find(stack => stack.getItem().getId() === id && stack.getOwner() === NAME);
}

test("a dropped clue scroll, challenge scroll or Mimic lies 6100 ticks, its owner's alone (rsprox 91, 1768)", t => withWorld(() => {
  const { hooks } = attach();
  for (const id of [I.CLUE_SCROLL_BEGINNER_, I.CLUE_SCROLL_MASTER_, I.CHALLENGE_SCROLL_MEDIUM__41, I.MIMIC]) {
    const p = player([new Item(id, 1).setMetaValue("treasure-trails:test", { token: "kept" })]);
    const stack = drop(t, hooks, p);
    assert.ok(stack, `${id} lands`);
    assert.equal(stack.getDespawnDelay(), 6100, `${id}: an hour and a minute`);
    assert.equal(stack.getgoesGlobal(), false, `${id}: never turns public`);
    assert.equal(stack.getState(), State.SEEN_BY_PLAYER);
    assert.deepEqual(stack.getItem().getMetaValue("treasure-trails:test"), { token: "kept" }, "the trail goes with it");
    assert.equal(p.slots[0], null);
  }
  // Scroll boxes keep the ordinary timer (Jagex on "Stackable Clues are here!": "they don't have an hour despawn timer").
  for (const id of [I.SCROLL_BOX_BEGINNER_, I.BONES]) {
    const stack = drop(t, hooks, player([new Item(id, 1)]));
    assert.equal(stack.getDespawnDelay(), ItemOnGroundManager.DESPAWN_DELAY, `${id} keeps the ordinary lifetime`);
  }
}));

test("the juggled clue's timer runs out after 6100 ticks, and stops while its owner is logged out", t => withWorld(() => {
  const { hooks } = attach();
  const p = player([new Item(I.CLUE_SCROLL_BEGINNER_, 1)]);
  const stack = drop(t, hooks, p);
  const added = World.getProcessCycle();
  for (let i = 0; i < 1000; i++) cycle();
  hooks.logout({ player: p });
  for (let i = 0; i < 10000; i++) cycle();
  assert.ok(World.getItems().includes(stack), "logged out, the clue waits");
  hooks.login({ player: p });
  const resumed = World.getProcessCycle();
  while (World.getItems().includes(stack)) cycle();
  // Live counts the drop's own cycle as its first tick: an ordinary stack is gone 299 cycles after it was added.
  assert.equal(World.getProcessCycle() - resumed + 1000, 6099);
  assert.ok(World.getProcessCycle() - added > 16000);
}));

/** The clue plugins as the game loads them, on one event bus, with a real inventory, drop path and ground pickup. */
function game(t) {
  const events = new Map(), actions = new Map(), said = [], hooks = {};
  const emit = (name, request) => { for (const fn of events.get(name) ?? []) fn(request); };
  const target = { core: { ...core, WorldDefinition: { isMembersWorld: () => true } }, emitCustomEvent: emit,
    onCustomEvent: (name, fn) => events.set(name, [...(events.get(name) ?? []), fn]),
    onItemAction: (name, handlers) => actions.set(name, { ...actions.get(name), ...handlers }),
    onItemDropPolicy: fn => { hooks.drop = fn; } };
  const api = new Proxy(target, { get: (object, key) => key in object ? object[key] : () => {} });
  const p = player();
  Object.assign(p, { getAsPlayer: () => p, getEquipment: () => ({ getItems: () => [] }), getBank: () => ({ getItems: () => [] }),
    getSkillManager: () => ({ getCurrentLevel: () => 99, stopSkillable() {}, addExperiences() {} }), isRegistered: () => true,
    getMovementQueue: () => ({ reset() {} }), getLastItemPickup: () => ({ reset() {} }),
    getDialogueManager: () => ({ startDialogues() {} }), sendMessage: message => said.push(message) });
  const inventory = new Inventory(p);
  p.getInventory = () => inventory;
  for (const plugin of [CapacityPlugin, BeginnerPlugin, TrailsPlugin]) plugin.register(api);
  t.mock.method(PluginManager, "emitItemDropPolicy", event => { hooks.drop(event); return event.handled === true; });
  t.mock.method(PluginManager, "emitCustomEvent", emit);
  t.mock.method(PluginManager, "emitGroundItemPickup", () => false);
  t.mock.method(Wilderness, "isIn", () => false);
  t.mock.method(Sounds, "sendSound", () => {});
  const clue = tier => inventory.getItems().findIndex(item => item?.getAmount() > 0 && core.ItemDefinition.forId(item.getId()).getName() === `Clue scroll (${tier})`);
  const act = (slot, option) => {
    const item = inventory.getItems()[slot];
    return actions.get(core.ItemDefinition.forId(item.getId()).getName())[option]({ player: p, slot, item, itemId: item.getId() });
  };
  return { p, inventory, said, clue, emit,
    open(tier, kind = "SCROLL_BOX") {
      const id = I[`${kind}_${tier.toUpperCase()}_`];
      inventory.adds(id, 1);
      act(inventory.getItems().findIndex(item => item?.getId() === id), "Open");
    },
    check(tier) { said.length = 0; act(clue(tier), "Check steps"); return said.at(-1); },
    step(tier) {
      const [trail] = (tier === "beginner" ? Beginner : Trails).trails(p);
      if (tier !== "beginner") return Trails.advance(p, trail);
      // Long enough that this step is not its last.
      trail.item.setMetaValue(Beginner.TRAIL_META, { ...trail.state, length: 3 });
      return Beginner.advance(p, Beginner.trails(p)[0]);
    },
    drop(tier) {
      const slot = clue(tier), before = new Set(World.getItems());
      DropItemPacketListener.drop(p, inventory.getItems()[slot].getId(), INVENTORY, slot);
      return World.getItems().find(stack => !before.has(stack));
    },
    take: stack => ItemOnGroundManager.transferToInventory(p, stack) };
}

const steps = (count, tier) => `You have completed ${count} on this ${tier} clue scroll.`;

// The recording (normal world, rev 243): check 241, drop 251, box 253, check 264, drop 272, take 274, check 276.
for (const tier of ["elite", "beginner"]) {
  test(`${tier}: opening a box sets the new clue and the one on the floor to 0 steps, read or not`, t => withWorld(() => {
    const f = game(t);
    f.open(tier);
    assert.equal(f.check(tier), steps("0 steps", tier));
    assert.equal(f.step(tier), true);
    assert.equal(f.check(tier), steps("1 step", tier));
    const first = f.drop(tier);
    f.open(tier);
    const second = f.drop(tier); // never read or checked: the opening itself resets
    assert.equal(f.take(first), 1);
    assert.equal(f.check(tier), steps("0 steps", tier));
    f.drop(tier);
    assert.equal(f.take(second), 1);
    assert.equal(f.check(tier), steps("0 steps", tier));
  }));
}

test("the box's clue arrives as its step's own item (recording ticks 117, 253)", t => withWorld(() => {
  const f = game(t);
  f.open("elite");
  const [trail] = Trails.trails(f.p);
  assert.equal(trail?.item.getId(), trail?.step.itemId);
}));

test("a new clue taken from the floor resets the tier; a started one does not, nor does another tier's", t => withWorld(() => {
  const f = game(t);
  f.open("elite"); f.step("elite");
  const started = f.drop("elite");
  f.open("hard");
  assert.equal(f.take(started), 1);
  assert.equal(f.check("elite"), steps("1 step", "elite"));
  const again = f.drop("elite");
  const fresh = ItemOnGroundManager.registerLocation(f.p, new Item(I.CLUE_SCROLL_ELITE_, 1), f.p.getLocation(), null);
  assert.equal(f.take(fresh), 1);
  f.drop("elite");
  assert.equal(f.take(again), 1);
  assert.equal(f.check("elite"), steps("0 steps", "elite"));
}));

test("a step counts for the tier's clue on the floor, and a casket sets it back to 0 (Wiki)", t => withWorld(() => {
  const f = game(t);
  f.open("elite");
  const first = f.drop("elite");
  f.open("elite");
  f.step("elite"); f.step("elite");
  const second = f.drop("elite");
  f.take(first);
  assert.equal(f.check("elite"), steps("2 steps", "elite"));
  for (let i = 0; i < 7 && f.clue("elite") >= 0; i++) f.step("elite");
  assert.equal(f.inventory.getAmount(I.REWARD_CASKET_ELITE_), 1);
  f.take(second);
  assert.equal(f.check("elite"), steps("0 steps", "elite"));
}));

test("a clue from a bottle, before scroll boxes are unlocked, resets the tier as it is opened", t => withWorld(() => {
  const f = game(t);
  f.open("elite"); f.step("elite");
  const first = f.drop("elite");
  f.open("elite", "CLUE_BOTTLE");
  assert.ok(f.clue("elite") >= 0);
  f.drop("elite");
  f.take(first);
  assert.equal(f.check("elite"), steps("0 steps", "elite"));
}));
