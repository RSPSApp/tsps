// Run after `yarn build`: node --test tests/colossal-pouch-degraded.test.cjs
// A degraded colossal pouch holds less than an intact one (Wiki, Essence pouch: 35 at 85 Runecraft where it holds 40,
// scaled down with the level), less with further use, and it is gone in the end. Real engine: every plugin
// loaded, a real Player, Fill through ItemActionPacketListener.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");

let core, Pouches;
const players = [], tasks = new Set(), errors = [];
let oldSubmit, oldError, oldRandom;
/** What an essence adds to an intact pouch's count: 0 to 3 at random on live, here these in turn, then 1. */
let rolls = [];
before(async () => {
  core = PM.getCoreApi();
  oldSubmit = core.TaskManager.submit;
  oldError = console.error;
  core.TaskManager.submit = function (task, ...args) {
    tasks.add(task);
    return oldSubmit.call(this, task, ...args);
  };
  console.error = (...args) => { errors.push(args.map(String).join(" ")); oldError(...args); };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  assert.equal(require("../dist/game/definition/WorldDefinition").isMembersWorld(), true);
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
  Pouches = require("../plugins/skills/runecrafting/Pouches.Runecrafting");
  oldRandom = core.Misc.getRandom;
  core.Misc.getRandom = (max) => {
    assert.equal(max, 3);
    return rolls.shift() ?? 1;
  };
});
beforeEach(() => { rolls = []; });
after(() => {
  if (oldRandom) core.Misc.getRandom = oldRandom;
  const failures = [];
  const safely = (fn) => { try { fn(); } catch (error) { failures.push(String(error)); } };
  try {
    for (const player of players) safely(() => {
      if (player.isRegistered()) core.World.getPlayers().removes(player);
    });
    safely(() => PM.emitServerShutdown({}));
    for (const task of tasks) safely(() => { if (task.isRunning()) task.stop(); });
    safely(() => core.World.process());
    for (const task of tasks) safely(() => { if (task.isRunning()) task.stop(); });
  } finally {
    if (oldSubmit) core.TaskManager.submit = oldSubmit;
    if (oldError) console.error = oldError;
  }
  assert.deepEqual(failures, [], "native teardown completes");
  assert.deepEqual(errors, [], "no caught plugin errors");
});

let next = 9950;
function actor(level) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  players.push(p);
  p.setUsername("colossal" + next++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  assert.equal(core.RegionManager.blocked(p.getLocation(), null), false);
  assert.equal(core.World.getPlayers().add(p), true);
  p.getSkillManager().setExperiences(core.Skill.RUNECRAFTING, core.SkillManager.getExperienceForLevel(level), false);
  p.getSkillManager().setMaxLevels(core.Skill.RUNECRAFTING, level, false).setCurrentLevel(core.Skill.RUNECRAFTING, level, false);
  assert.equal(p.getSkillManager().getMaxLevel(core.Skill.RUNECRAFTING), level);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.RUNECRAFTING), level);
  assert.equal(core.SkillManager.getLevelForExperience(p.getSkillManager().getExperience(core.Skill.RUNECRAFTING)), level);
  return p;
}

function action(p, item, option) {
  const slot = p.getInventory().getSlotForItemId(item);
  const definition = core.CacheDefinitions.getItem(item);
  const op = definition.inventoryActions.indexOf(option) + 1;
  assert.ok(slot >= 0 && op > 0, `${option} is a carried cache-backed action`);
  assert.equal(ItemActionPacketListener.handleAction(p, Inventory.INTERFACE_ID, item, slot, op), true);
}

/** The player's own essence on the ground under them: apart, theirs alone for good, gone after 200 ticks. */
function spilled(p, essence) {
  const stacks = core.ItemOnGroundManager.ownedBy(p.getUsername()).filter((stack) => stack.getItem().getId() === essence);
  const other = actor(85);
  for (const stack of stacks) {
    assert.equal(stack.getItem().getAmount(), 1);
    assert.equal(stack.getgoesGlobal(), false, "it never turns public");
    assert.equal(stack.getDespawnDelay(), 200);
    assert.equal(stack.getPosition().equals(p.getLocation()), true);
    assert.equal(core.ItemOnGroundManager.canSee(p, stack), true);
    assert.equal(core.ItemOnGroundManager.canSee(other, stack), false);
  }
  return stacks.length;
}

function fill(t, level, degradedPouch) {
  const p = actor(level);
  const pouch = core.CacheDefinitions.getObjId(degradedPouch ? "rcu_pouch_colossal_degrade" : "rcu_pouch_colossal");
  const essence = core.CacheDefinitions.getObjId("blankrune_high");
  p.getInventory().add(new core.Item(pouch, 1), true);
  for (let i = 0; i < 26; i++) p.getInventory().add(new core.Item(essence, 1), true);
  action(p, pouch, "Fill");
  return Pouches._test.states(p).colossal?.amount ?? 0;
}

test("at 25 Runecraft a degraded colossal pouch takes less than the intact one's 8", (t) => {
  assert.equal(fill(t, 25, false), 8, "intact: 8 at 25");
  assert.equal(fill(t, 25, true), 7, "degraded: 35/40 of 8, not 35");
  assert.equal(fill(t, 85, true), 26, "at 85 the degraded pouch still takes all 26 held (its cap is 35)");
});

// The first decay: what the pouch can't hold any more goes to the inventory, and to the ground when that is full. The
// counts are checkpoint seeds and every essence adds 1 here; this does not test retail decay probability.
function boundary({ key = "medium", essenceName = "blankrune_high", type = 2,
  capacity = 6, degradedCapacity = 3, threshold = 400, fillers = 0 } = {}) {
  const p = actor(85), inventory = p.getInventory();
  const obj = (name) => {
    const id = core.CacheDefinitions.getObjId(name);
    assert.ok(Number.isInteger(id) && id >= 0, name);
    return id;
  };
  const pouch = obj(`rcu_pouch_${key}`), degraded = obj(`rcu_pouch_${key}_degrade`);
  const essence = obj(essenceName);
  inventory.add(new core.Item(pouch, 1), true);
  // Reach the stored-essence precondition through Fill, from a prior-use checkpoint.
  p.setAttribute(Pouches.POUCHES_ATTRIBUTE, {
    [key]: { amount: 0, type: 0, decay: threshold - capacity },
  });
  let remaining = capacity - 1;
  while (remaining > 0) {
    const amount = Math.min(remaining, inventory.getFreeSlots());
    assert.ok(amount > 0);
    inventory.add(new core.Item(essence, amount), true);
    assert.equal(inventory.getAmount(essence), amount);
    action(p, pouch, "Fill");
    assert.equal(inventory.getAmount(essence), 0);
    remaining -= amount;
  }
  const state = () => structuredClone(Pouches._test.states(p)[key]);
  assert.deepEqual(state(), { amount: capacity - 1, type, decay: threshold - 1 });
  assert.equal(inventory.getAmount(pouch), 1, "control: the pre-boundary pouch remains intact");
  const filler = core.ItemIdentifiers.BRONZE_AXE;
  inventory.add(new core.Item(filler, fillers), true);
  assert.equal(inventory.getAmount(filler), fillers);
  inventory.add(new core.Item(essence, 1), true);
  assert.equal(inventory.getAmount(essence), 1);
  const xp = p.getSkillManager().getExperience(core.Skill.RUNECRAFTING);
  action(p, pouch, "Fill");
  assert.equal(inventory.getAmount(pouch), 0);
  assert.equal(inventory.getAmount(degraded), 1, "the target fill really degrades the pouch");
  assert.deepEqual(state(), { amount: degradedCapacity, type, decay: threshold });
  assert.equal(p.getSkillManager().getExperience(core.Skill.RUNECRAFTING), xp, "filling gives no XP");
  return { p, inventory, essence, degraded, state, capacity, degradedCapacity };
}

test("degradation returns stored excess when exactly enough inventory slots are available", () => {
  const f = boundary({ fillers: 24 });
  assert.equal(f.inventory.getAmount(f.essence), 3, "all three excess essence return instead of disappearing");
  assert.equal(f.state().amount + f.inventory.getAmount(f.essence), 6, "the boundary conserves essence");
  f.inventory.delete(core.ItemIdentifiers.BRONZE_AXE, 3);
  assert.equal(f.inventory.getFreeSlots(), 3, "make room to empty the remaining three essence");
  action(f.p, f.degraded, "Empty");
  assert.equal(f.inventory.getAmount(f.essence), 6);
  assert.equal(f.state().amount, 0);
  assert.equal(f.state().type, 0);
});

test("a fill from empty leaves the new excess in inventory when the pouch degrades", () => {
  const p = actor(85), inventory = p.getInventory();
  const pouch = core.CacheDefinitions.getObjId("rcu_pouch_medium");
  const degraded = core.CacheDefinitions.getObjId("rcu_pouch_medium_degrade");
  const essence = core.CacheDefinitions.getObjId("blankrune_high");
  inventory.add(new core.Item(pouch, 1), true);
  inventory.add(new core.Item(essence, 6), true);
  p.setAttribute(Pouches.POUCHES_ATTRIBUTE, { medium: { amount: 0, type: 0, decay: 398 } });
  assert.equal(inventory.getAmount(essence), 6);
  action(p, pouch, "Fill");
  assert.equal(inventory.getAmount(degraded), 1);
  assert.deepEqual(Pouches._test.states(p).medium, { amount: 3, type: 2, decay: 402 }, "399, 400: decayed with 2 in it, so the third adds 2");
  assert.equal(inventory.getAmount(essence), 3, "the three essence that do not fit remain in inventory");
});

test("what does not fit in the inventory falls to the ground", () => {
  const f = boundary({ fillers: 25 });
  assert.equal(f.inventory.getFreeSlots(), 0);
  assert.equal(f.inventory.getAmount(f.essence), 2, "two of the three fit");
  assert.equal(spilled(f.p, f.essence), 1);
  assert.equal(f.state().amount, 3);
});

for (const config of [
  { key: "medium", essenceName: "blankrune", type: 1, capacity: 6, degradedCapacity: 3, threshold: 400 },
  { key: "large", essenceName: "blankrune_high", type: 2, capacity: 9, degradedCapacity: 7, threshold: 400 },
  { key: "giant", essenceName: "blankrune_daeyalt", type: 3, capacity: 12, degradedCapacity: 9, threshold: 200 },
  { key: "colossal", essenceName: "blankrune_high", type: 2, capacity: 40, degradedCapacity: 35, threshold: 320 },
]) {
  test(`${config.key} pouch returns excess of its original essence kind`, () => {
    const f = boundary(config);
    assert.equal(f.inventory.getAmount(f.essence), config.capacity - config.degradedCapacity);
    const total = f.state().amount + f.inventory.getAmount(f.essence);
    assert.equal(total, config.capacity);
    action(f.p, f.degraded, "Empty");
    assert.equal(f.state().amount + f.inventory.getAmount(f.essence), total, "partial or complete empty conserves the returned essence");
  });
}

const obj = (name) => core.CacheDefinitions.getObjId(name);
const whole = (key) => obj(`rcu_pouch_${key}`);
const worn = (key) => obj(`rcu_pouch_${key}_degrade`);

/** An actor at 85 with the `key` pouch (decayed unless `intact`) in `slot`, its count, and `carried` pure essence. */
function using(key, count, carried, { held = 0, intact = false, slot = 0, fillers = 0 } = {}) {
  const p = actor(85), inventory = p.getInventory();
  const pouch = intact ? whole(key) : worn(key), essence = obj("blankrune_high");
  inventory.setItem(slot, new core.Item(pouch, 1));
  if (fillers > 0) inventory.add(new core.Item(core.ItemIdentifiers.BRONZE_AXE, fillers), true);
  if (carried > 0) inventory.add(new core.Item(essence, carried), true);
  p.setAttribute(Pouches.POUCHES_ATTRIBUTE, { [key]: { amount: held, type: held ? 2 : 0, decay: count } });
  const messages = [];
  const send = p.getPacketSender().sendMessage.bind(p.getPacketSender());
  p.getPacketSender().sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const slots = () => inventory.getItems().map((item) => item.getId());
  return { p, inventory, pouch, essence, messages, slots, state: () => ({ ...Pouches._test.states(p)[key] }) };
}
const DECAYED = "Your pouch has decayed through use.";
const GONE = "Your pouch has decayed completely and falls apart.";

test("the count moves as live's does, essence by essence", () => {
  // rsprox 243/975766 tick 3115: 195, 198, 201 (decayed, two in it), 203, 206, 210, 215, 221, 228, 236.
  let f = using("giant", 195, 12, { intact: true });
  rolls = [3, 3];
  action(f.p, f.pouch, "Fill");
  assert.deepEqual(f.state(), { amount: 9, type: 2, decay: 236 });
  assert.equal(f.inventory.getAmount(f.essence), 3);
  assert.deepEqual(f.messages, [DECAYED]);
  // Tick 3484: 272 to 300 with the eighth essence, and it holds 8 from then on.
  f = using("giant", 272, 9);
  action(f.p, f.pouch, "Fill");
  assert.deepEqual(f.state(), { amount: 8, type: 2, decay: 300 });
  assert.equal(f.inventory.getAmount(f.essence), 1);
  assert.deepEqual(f.messages, [DECAYED]);
  // 243/921788 tick 5007: 395, 397, 399, 400, 403, 407, 412, 418.
  f = using("large", 395, 9, { intact: true });
  rolls = [2, 2, 1];
  action(f.p, f.pouch, "Fill");
  assert.deepEqual(f.state(), { amount: 7, type: 2, decay: 418 });
  // Tick 7463: 586 to 601 with the sixth essence, which it doesn't take: 5 from then on.
  f = using("large", 586, 7);
  action(f.p, f.pouch, "Fill");
  assert.deepEqual(f.state(), { amount: 5, type: 2, decay: 601 });
  assert.equal(f.inventory.getAmount(f.essence), 2);
  assert.deepEqual(f.messages, [DECAYED]);
});

// Wiki, Essence pouch, the table under Degrading: [the count, what the pouch holds from then on].
for (const [key, steps] of Object.entries({
  large: [[600, 5], [800, 3]],
  giant: [[300, 8], [400, 7], [600, 6], [800, 5], [1000, 3]],
  colossal: [[565, 30], [745, 25], [870, 20], [950, 15], [995, 10], [1015, 5]],
})) {
  test(`a decayed ${key} pouch holds less and less as it is used on`, () => {
    for (const [at, holds] of steps) {
      const f = using(key, at - 1, 1, { held: 1 });
      action(f.p, f.pouch, "Fill");
      assert.deepEqual(f.messages, [DECAYED], `${at}: the line at each step`);
      assert.equal(f.state().amount, 2);
      f.inventory.add(new core.Item(f.essence, 26), true);
      action(f.p, f.pouch, "Fill");
      const free = f.inventory.getFreeSlots();
      if (holds > 28 && free > 0) { f.inventory.add(new core.Item(f.essence, free), true); action(f.p, f.pouch, "Fill"); }
      assert.equal(f.state().amount, holds, `${at}: it holds ${holds}`);
      assert.deepEqual(f.messages, [DECAYED], "one step");
    }
  });
}

for (const [key, last, holds] of [["medium", 800, 3], ["large", 1000, 3], ["giant", 1200, 3], ["colossal", 1020, 5]]) {
  const wear = key === "colossal" ? 1 : holds - 1;
  test(`the ${key} pouch is gone at its last step, and its essence comes back`, () => {
    let f = using(key, last - wear - 1, 1, { held: holds - 1 });
    action(f.p, f.pouch, "Fill");
    assert.equal(f.inventory.getAmount(f.pouch), 1, "one short of it the pouch is still there");
    assert.equal(f.state().amount, holds);
    f = using(key, last - wear, 1, { held: holds - 1 });
    action(f.p, f.pouch, "Fill");
    assert.equal(f.inventory.getAmount(f.pouch), 0, "the pouch is gone");
    assert.equal(f.inventory.getAmount(f.essence), holds, "its essence is in the inventory");
    assert.equal(spilled(f.p, f.essence), 0);
    assert.deepEqual(f.state(), { amount: 0, type: 0, decay: 0 }, "a pouch had later starts unworn");
    assert.deepEqual(f.messages, [GONE]);
    f = using(key, last - wear, 1, { held: holds - 1, fillers: 26 });
    assert.equal(f.inventory.getFreeSlots(), 0);
    action(f.p, f.pouch, "Fill");
    assert.equal(f.inventory.getAmount(f.essence), 2, "the pouch's slot and the essence's own");
    assert.equal(spilled(f.p, f.essence), holds - 2, "the rest is on the ground, none is lost");
  });
}

test("one Fill does not wear a colossal pouch past the step it has reached", () => {
  // All 10 it held before would take it past 1,020 at once; from 1,015 it takes only 5.
  const f = using("colossal", 1012, 10);
  action(f.p, f.pouch, "Fill");
  assert.equal(f.inventory.getAmount(f.pouch), 1);
  assert.deepEqual(f.state(), { amount: 5, type: 2, decay: 1017 });
  assert.equal(f.inventory.getAmount(f.essence), 5);
  assert.deepEqual(f.messages, [DECAYED]);
});

test("with a full pack the spare essence of a step falls to the ground, the player's own", () => {
  // rsprox 243/920861 tick 5490: a large pouch with 8 in slot 4 goes 398 to 401 and holds 7; one essence on the ground.
  let f = using("large", 398, 1, { held: 8, intact: true, slot: 4, fillers: 26 });
  assert.equal(f.inventory.getFreeSlots(), 0);
  rolls = [3];
  action(f.p, f.pouch, "Fill");
  assert.deepEqual(f.state(), { amount: 7, type: 2, decay: 401 });
  assert.equal(f.slots()[4], worn("large"));
  assert.equal(f.inventory.getAmount(f.essence), 1);
  assert.equal(spilled(f.p, f.essence), 1);
  f = using("colossal", 564, 1, { held: 34, fillers: 26 });
  action(f.p, f.pouch, "Fill");
  assert.equal(f.state().amount, 30);
  assert.equal(f.inventory.getAmount(f.essence), 1);
  assert.equal(spilled(f.p, f.essence), 4);
});

test("a pouch keeps its slot when it decays, wears on and is repaired", () => {
  let f = using("giant", 199, 1, { intact: true, slot: 3 });
  action(f.p, f.pouch, "Fill");
  assert.equal(f.slots()[3], worn("giant"));
  f = using("giant", 299, 1, { held: 1, slot: 3 });
  action(f.p, f.pouch, "Fill");
  assert.deepEqual(f.messages, [DECAYED]);
  assert.equal(f.slots()[3], worn("giant"));
  PM.emitCustomEvent("runecrafting:repair-pouches", { player: f.p, banked: false, repaired: 0 });
  assert.equal(f.slots()[3], whole("giant"));
  assert.equal(f.inventory.getAmount(worn("giant")), 0);
});

test("the bank's Fill wears a pouch by the same rules, in its own slot", () => {
  const f = using("giant", 195, 12, { intact: true, slot: 5 });
  rolls = [3, 3];
  const event = { player: f.p, op: 9, slot: 5, item: f.inventory.forSlot(5), depositBox: true, handled: false };
  PM.emitCustomEvent(core.Bank.INVENTORY_OP_EVENT, event);
  assert.equal(event.handled, true);
  assert.deepEqual(f.state(), { amount: 9, type: 2, decay: 236 });
  assert.equal(f.slots()[5], worn("giant"));
  assert.deepEqual(f.messages, [DECAYED]);
});

for (const [key, first, last] of [["medium", 400, 800], ["large", 400, 1000], ["giant", 200, 1200], ["colossal", 320, 1020]]) {
  test(`a new ${key} pouch does not take over the wear of an earlier one`, () => {
    for (const count of [first, last - 1]) {
      const f = using(key, count, 1, { intact: true });
      action(f.p, f.pouch, "Fill");
      assert.equal(f.inventory.getAmount(f.pouch), 1, `${count}: still there and intact`);
      assert.deepEqual(f.state(), { amount: 1, type: 2, decay: 1 });
      assert.deepEqual(f.messages, []);
    }
    // Both carried: neither is lost.
    const f = using(key, last - 1, 1);
    f.inventory.add(new core.Item(whole(key), 1), true);
    action(f.p, f.pouch, "Fill");
    assert.equal(f.inventory.getAmount(whole(key)), 1);
    assert.equal(f.inventory.getAmount(worn(key)), 1);
    assert.deepEqual(f.messages, []);
  });
}

// Before the later steps every pouch counted one an essence, a Fill at a time, and stopped at 270, 261, 120 or 320.
for (const [key, first, steps, holds, size] of [["medium", 270, 400, 3, 6], ["large", 261, 400, 7, 9], ["giant", 120, 200, 9, 12], ["colossal", 320, 320, 35, 40]]) {
  test(`an old save's ${key} pouch is not lost and holds no less on the first Fill`, () => {
    for (const count of [0, undefined, first, first + size - 1]) {
      const f = using(key, count, 26);
      action(f.p, f.pouch, "Fill");
      assert.equal(f.inventory.getAmount(f.pouch), 1);
      assert.equal(f.state().amount, Math.min(26, holds));
      assert.ok(f.state().decay >= steps);
      assert.deepEqual(f.messages, [], "no further step");
    }
    const f = using(key, first - 1, 1, { intact: true });
    rolls = [3];
    action(f.p, f.pouch, "Fill");
    assert.equal(f.state().amount, 1);
    assert.equal(f.inventory.getAmount(whole(key)), key === "colossal" ? 0 : 1, "the colossal pouch's scale is the same");
  });
}

test("a repair starts the pouch over", () => {
  const f = using("colossal", 1019, 0);
  PM.emitCustomEvent("runecrafting:repair-pouches", { player: f.p, banked: false, repaired: 0 });
  assert.equal(f.state().decay, 0);
  f.inventory.add(new core.Item(f.essence, 26), true);
  action(f.p, whole("colossal"), "Fill");
  assert.equal(f.state().amount, 26);
  assert.equal(f.inventory.getAmount(whole("colossal")), 1);
});
