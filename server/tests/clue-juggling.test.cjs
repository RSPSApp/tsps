// Run after `yarn build`: node --test tests/clue-juggling.test.cjs
// Clue juggling: a dropped clue scroll, challenge scroll or Mimic lies an hour (rsprox 91, 1768: despawn=6100,
// ownership=self, neverturnpublic=true), its timer paused while its owner is logged out (Wiki Guide:Clue Juggling),
// and the steps done are the tier's, shared by every clue of it (rsprox 91 tick 14364).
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
const BeginnerPlugin = require("../plugins/treasuretrails/BeginnerTreasureTrails.plugin");
const Beginner = require("../plugins/treasuretrails/beginner/Runtime.BeginnerTreasureTrails");
const Tiers = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");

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

/** A beginner clue of `NAME`'s on the floor, its trail `completed` of `length` steps. */
function floorClue(completed, length, token) {
  const item = new Item(I.CLUE_SCROLL_BEGINNER_, 1).setMetaValue(Beginner.TRAIL_META,
    { version: 1, token, revision: 1, completed, length, row: Beginner.data().steps[0].row, task: null, hotcold: null, previous: null });
  const stack = new ItemOnGround(State.SEEN_BY_PLAYER, NAME, new Location(3222, 3218, 0), item, false, -1, null);
  stack.setDespawnDelay(Juggling.JUGGLE_DESPAWN_TICKS);
  World.getItems().push(stack);
  return stack;
}

function beginner() {
  const { api } = attach();
  const p = player();
  p.getEquipment = () => ({ getItems: () => [] });
  p.getDialogueManager = () => ({ startDialogues(chain) { for (const d of chain.getDialogues().values()) if (d instanceof core.ActionDialogue) d.send(p); } });
  const inventory = p.getInventory();
  Object.assign(inventory, {
    getFreeSlots: () => p.slots.filter(i => !i).length, isFull: () => !p.slots.includes(null),
    deleteAtSlot(slot, amount) { const item = p.slots[slot]; if (item.getAmount() <= amount) p.slots[slot] = null; else item.setAmount(item.getAmount() - amount); },
    adds(id, amount) { p.slots[p.slots.indexOf(null)] = new Item(id, amount); },
  });
  BeginnerPlugin.register(new Proxy(api, { get: (target, key) => key in target ? target[key] : () => {} }));
  return p;
}

/** A fresh beginner clue in slot `slot`, its trail started as Read starts it, `length` steps long. */
function start(p, length, slot = 0) {
  p.slots[slot] = new Item(I.CLUE_SCROLL_BEGINNER_, 1);
  const random = Math.random;
  // Beginner length: under 0.1 one step, under 0.55 two, else three.
  Math.random = () => ({ 1: 0.05, 2: 0.3, 3: 0.9 })[length];
  try { Beginner.stateOf(p.slots[slot], p); } finally { Math.random = random; }
  return Beginner.trails(p).find(trail => trail.slot === slot);
}

test("a step moves the tier's clues on the floor, short of their own last step", () => withWorld(() => {
  const p = beginner();
  const floor = floorClue(0, 3, "floor"), short = floorClue(0, 2, "short");
  assert.equal(Beginner.advance(p, start(p, 3)), true);
  assert.equal(floor.getItem().getMetaValue(Beginner.TRAIL_META).completed, 1);
  assert.equal(short.getItem().getMetaValue(Beginner.TRAIL_META).completed, 1);
  assert.equal(Beginner.advance(p, Beginner.trails(p)[0]), true);
  assert.equal(floor.getItem().getMetaValue(Beginner.TRAIL_META).completed, 2);
  assert.equal(short.getItem().getMetaValue(Beginner.TRAIL_META).completed, 1, "its next step ends it");
  assert.equal(p.attributes.get(Juggling.stepCountAttribute("beginner")), 2);
}));

// rsprox 91 (Leagues V) ticks 14320-14381: clue C, fresh from a box, has two steps done, is dropped (14356); D, fresh
// from the next box, reads "You have completed 2 steps on this beginner clue scroll." (14364) and gives its casket one
// step later (14381).
test("a new clue starts at the tier's count, and a casket sets every clue of the tier back to 0 (rsprox 91)", () => withWorld(() => {
  const p = beginner();
  const juggled = floorClue(1, 3, "juggled");
  start(p, 3);
  assert.equal(Beginner.trails(p)[0].state.completed, 0);
  Beginner.advance(p, Beginner.trails(p)[0]);
  Beginner.advance(p, Beginner.trails(p)[0]);
  p.slots[0] = null; // C on the floor
  const d = start(p, 3);
  assert.equal(d.state.completed, 2);
  const said = [];
  p.sendMessage = message => said.push(message);
  Beginner.checkSteps({ player: p, slot: d.slot, item: d.item, itemId: d.item.getId() });
  assert.deepEqual(said, ["You have completed 2 steps on this beginner clue scroll."]);
  assert.equal(Beginner.advance(p, d), true);
  assert.equal(p.slots[0].getId(), Beginner.data().casket, "one more step gives the casket");
  assert.equal(juggled.getItem().getMetaValue(Beginner.TRAIL_META).completed, 0, "Wiki: reset to zero on the reward");
  assert.equal(p.attributes.get(Juggling.stepCountAttribute("beginner")), 0);
  p.slots[0] = null;
  assert.equal(start(p, 3).state.completed, 0);
}));

test("the shared count never starts a trail at or past its own end", () => {
  const { api } = attach();
  const p = player();
  p.attributes.set(Juggling.stepCountAttribute("hard"), 9);
  assert.equal(Tiers.sharedSteps(api, p, "hard", 4), 3);
  assert.equal(Tiers.sharedSteps(api, p, "easy", 4), 0);
  assert.equal(Tiers.sharedSteps(api, null, "hard", 4), 0);
});

test("the easy to master runtime shares the count too: a step moves the floor, a new trail starts at it", () => withWorld(() => {
  const { api } = attach();
  const TrailsPlugin = require("../plugins/treasuretrails/TreasureTrails.plugin");
  const Trails = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  const easy = Tiers.byName.get("easy");
  const p = player();
  Object.assign(p, { getEquipment: () => ({ getItems: () => [] }), getSkillManager: () => ({ getCurrentLevel: () => 99 }),
    getDialogueManager: () => ({ startDialogues() {} }), getAsPlayer: () => p });
  TrailsPlugin.register(new Proxy(api, { get: (target, key) => key in target ? target[key] : () => {} }));
  const step = Trails.data(easy).rollable[0];
  const floorItem = new Item(step.itemId, 1).setMetaValue(Trails.metaKey(easy), { version: 1, token: "floor", revision: 0, completed: 0, length: 4, row: step.row });
  const floor = new ItemOnGround(State.SEEN_BY_PLAYER, NAME, new Location(3222, 3218, 0), floorItem, false, -1, null);
  World.getItems().push(floor);
  p.slots[0] = new Item(step.itemId, 1).setMetaValue(Trails.metaKey(easy), { version: 1, token: "held", revision: 0, completed: 0, length: 4, row: step.row });
  assert.equal(Trails.advance(p, Trails.trails(p)[0], () => 0.5, {}, false), true);
  assert.equal(floor.getItem().getMetaValue(Trails.metaKey(easy)).completed, 1);
  assert.equal(p.attributes.get(Juggling.stepCountAttribute("easy")), 1);
  p.slots[0] = new Item(I.CLUE_SCROLL_EASY_, 1);
  assert.equal(Trails.stateOf(p, 0, () => 0.99).state.completed, 1, "a new easy clue starts at the count");
}));
