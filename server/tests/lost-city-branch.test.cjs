// Run after `yarn build`: node --test tests/lost-city-branch.test.cjs
// Lost City: cutting the Dramen tree, against nine rsprox.com recordings (normal worlds). Each of their 19 clicks gives
// one branch, two ticks after the swing: 577cff7c t2599-2613 (four in a row), f6804888 t1149-1162 (four), f4478f73
// t930-943 (three, with the busy varbit on the tick between). Real packets, real plugins, cache and map, real world ticks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TREE = { type: "object_option", id: 1292, x: 2860, y: 9734, clickType: 1 };
const BESIDE = [2859, 9734, 0];
const LINE = "You cut a branch from the Dramen tree.";
const SWING = 879; // human_woodcutting_bronze_axe
const BUSY = 12393;
let core;

before(async () => {
  h.key = "lost_city";
  await h.setup([[2860, 9734]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** The real world tick: the shared harness looks for an arrival before it steps the player, which Player.process does not. */
h.tick = (f) => {
  f.tick++;
  core.World.process();
};

function actor(t, stage = 3, { level = 36, at = BESIDE } = {}) {
  const f = h.actor(t, { stage, at, done: [], items: [core.ItemIdentifiers.BRONZE_AXE] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(core.Skill.WOODCUTTING, level);
  skills.setCurrentLevel(core.Skill.WOODCUTTING, level, false);
  h.ticks(f, 4); // a fresh login is busy for its first ticks
  return f;
}
const click = (f) => f.connection.dispatch([TREE]);
const branches = (f) => f.player.getInventory().getAmount(core.ItemIdentifiers.DRAMEN_BRANCH);
const cuts = (f) => f.messages.filter(({ text }) => text === LINE).map(({ tick }) => tick);
const swings = (f) => f.animations.filter(({ id }) => id === SWING).map(({ tick }) => tick);
const busy = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === BUSY).map(({ tick, args }) => [tick, args[1]]);

/** Every roll that can miss does, every bird's nest falls and a felling axe skips its log: a chance left in the cut shows at once. */
const worstLuck = (t) => {
  const real = Math.random;
  t.mock.method(Math, "random", () => {
    const { stack } = new Error();
    if (/maybeDropBirdNest|fellingChop/.test(stack)) return 0;
    return stack.includes("rollLog") ? 0.999999 : real();
  });
};

test("each click cuts one branch two ticks after the swing, right after the last one too", async (t) => {
  worstLuck(t);
  const f = actor(t);
  for (let n = 1; n <= 4; n++) {
    await click(f);
    for (let i = 0; i < 6 && cuts(f).length < n; i++) h.tick(f);
    assert.equal(cuts(f).length, n);
    assert.equal(branches(f), n);
    const swing = swings(f).filter((tick) => tick < cuts(f).at(-1)).at(-1);
    assert.equal(cuts(f).at(-1) - swing, 2);
    assert.deepEqual(busy(f).slice(-2), [[swing + 1, 1], [swing + 2, 0]]);
    assert.equal(h.stage(f), 4, "the first branch moves the quest on");
  }
  h.ticks(f, 10);
  assert.equal(branches(f), 4, "then the player stops");
});

test("a dragon felling axe with a Forester's ration cuts one too: the quest moves on only with a branch", async (t) => {
  worstLuck(t);
  const { DRAGON_FELLING_AXE, FORESTERS_RATION, BRONZE_AXE } = core.ItemIdentifiers;
  const f = actor(t, 3, { level: 61 });
  const inventory = f.player.getInventory();
  inventory.deleteNumber(BRONZE_AXE, 1);
  inventory.adds(DRAGON_FELLING_AXE, 1);
  inventory.adds(FORESTERS_RATION, 1);
  await click(f);
  h.ticks(f, 6);
  assert.equal(branches(f), 1);
  assert.equal(cuts(f).length, 1);
  assert.equal(h.stage(f), 4);
  assert.equal(inventory.getAmount(FORESTERS_RATION), 0, "the ration is used, as on any tree");
});

test("clicking the tree again meanwhile neither delays the branch nor adds one", async (t) => {
  worstLuck(t);
  const f = actor(t);
  await f.connection.dispatch([TREE, TREE]);
  h.tick(f);
  await click(f);
  for (let i = 0; i < 6; i++) h.tick(f);
  assert.equal(branches(f), 1);
  assert.equal(cuts(f)[0] - swings(f)[0], 2);
});

test("a branch does not come to a player who left, and the busy varbit goes down again", async (t) => {
  const leave = {
    moved: (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    death: (f) => { f.player.setHitpoints(0); },
    "axe gone": (f) => f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_AXE, 1),
  };
  for (const name of Object.keys(leave)) {
    const f = actor(t);
    await click(f);
    for (let i = 0; i < 6 && !swings(f).length; i++) h.tick(f);
    h.tick(f);
    assert.deepEqual(busy(f), [[f.tick, 1]], name);
    await leave[name](f);
    h.ticks(f, 6);
    assert.equal(branches(f), 0, name);
    assert.equal(h.stage(f), 3, name);
    assert.equal(busy(f).at(-1)[1], 0, name);
  }
  // A walk click acts on the tick after it, so one sent with the swing stops the cut and a later one comes after the branch.
  const step = { type: "move", worldX: 2859, worldY: 9731, modifierFlags: 0, run: false };
  for (const [wait, expected] of [[0, 0], [1, 1]]) {
    const f = actor(t);
    await click(f);
    for (let i = 0; i < 6 && !swings(f).length; i++) h.tick(f);
    h.ticks(f, wait);
    await f.connection.dispatch([step]);
    h.ticks(f, 6);
    assert.equal(branches(f), expected);
    assert.notEqual(busy(f).at(-1)?.[1], 1);
  }
  // An item click sent with the swing stops the cut as well; a tick later it acts after the branch.
  const I = core.ItemIdentifiers;
  for (const [itemId, option] of [
    [I.LOBSTER, "Eat"], [I.KNIFE, "Drop"], [I.AMULET_OF_STRENGTH, "Wear"], [I.VARROCK_TELEPORT, "Break"], [I.ECTOPHIAL, "Empty"],
  ]) for (const [wait, expected] of [[0, 0], [1, 1]]) {
    const f = actor(t);
    const inventory = f.player.getInventory();
    inventory.adds(itemId, 1);
    f.player.setHitpoints(5);
    await click(f);
    for (let i = 0; i < 6 && !swings(f).length; i++) h.tick(f);
    h.ticks(f, wait);
    await f.connection.dispatch([{ type: "inventory_action", slot: inventory.getSlotForItemId(itemId), itemId, widgetId: 3214, option }]);
    h.ticks(f, 10);
    const name = `${option}, ${wait} ticks after the swing`;
    assert.ok(!inventory.contains(itemId) || f.player.getLocation().getX() !== BESIDE[0], `${name}: the item click acts`);
    assert.equal(branches(f), expected, name);
    assert.equal(h.stage(f), 3 + expected, name);
    assert.notEqual(busy(f).at(-1)?.[1], 1, name);
  }
  // A teleport cast meanwhile stops the cut, though the player still stands at the tree when the branch is due.
  const cast = actor(t);
  await click(cast);
  for (let i = 0; i < 6 && !swings(cast).length; i++) h.tick(cast);
  h.tick(cast);
  core.TeleportHandler.teleport(cast.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false);
  h.ticks(cast, 8);
  assert.equal(branches(cast), 0);
  assert.equal(h.stage(cast), 3);
  assert.equal(cast.player.getLocation().getX(), 3222);
  assert.equal(busy(cast).at(-1)[1], 0);

  const f = actor(t);
  await click(f);
  for (let i = 0; i < 6 && !swings(f).length; i++) h.tick(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
  h.ticks(f, 4);
  assert.equal(branches(f), 0, "logout");
  f.player.setRegistered(true);
});

test("the level and a free slot are still needed", async (t) => {
  const low = actor(t, 3, { level: 35 });
  await click(low);
  h.ticks(low, 6);
  assert.equal(branches(low), 0);
  const full = actor(t);
  while (!full.player.getInventory().isFull()) full.player.getInventory().add(new core.Item(core.ItemIdentifiers.KNIFE, 1), false);
  await click(full);
  h.ticks(full, 6);
  assert.equal(branches(full), 0);
  assert.deepEqual(busy(full), []);
});

// 577cff7c t2623-2624 (knife first), f4478f73 t967-973 (branch first).
for (const [from, to] of [[7, 19], [19, 7]]) {
  test(`carving slots ${from} on ${to} keeps earlier and later Dramen branches`, async t => {
    const I = core.ItemIdentifiers;
    const items = Array(28).fill(I.LOGS);
    items[7] = I.KNIFE;
    items[18] = items[19] = items[20] = I.DRAMEN_BRANCH;
    const f = h.actor(t, { stage: 4, at: BESIDE, done: [], items });
    f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
    const skills = f.player.getSkillManager();
    skills.setMaxLevels(core.Skill.CRAFTING, 31);
    skills.setCurrentLevel(core.Skill.CRAFTING, 31, false);
    h.ticks(f, 4);
    await h.dispatch(f, { type: "inventory_use_on", slot: from, itemId: items[from],
      target: { kind: "inventory", slot: to, itemId: items[to] } });
    assert.equal(h.stage(f), 5);
    const expected = items.slice();
    expected[19] = I.DRAMEN_STAFF;
    assert.deepEqual(f.player.getInventory().getItems().map(item => item.getId()), expected);
  });
}
