// Lighting logs on the ground: which stack burns, for whom, and whose ashes are left. Real players, packets, plugins, cache and map.
// From server/: node --test tests/ground-log-owners.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
// The groups made here go with this file's own player saves, which are deleted after it.
const saves = path.dirname(process.env.PLAYER_SAVE_DATABASE_PATH);
process.env.TSPS_GROUPS_FILE = path.join(saves, "groups.json");
process.env.TSPS_GROUP_IRONMAN_FILE = path.join(saves, "group-ironman.json");

const TILE = [3230, 3464, 0];
/** Recording 1613 (rev 225) ticks 265-283: an Ironman's Take, Light and tinderbox on another player's willow logs. */
const REFUSED = "You're an Ironman, so you can't take items that other players have dropped.";
const WILLOW_XP = 90;
let core, I;

before(async () => {
  await h.setup([[TILE[0], TILE[1]]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function player(t, mode = null) {
  const f = h.actor(t, { at: TILE });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  f.player.setLocation(new core.Location(...TILE));
  f.player.getInventory().resetItems();
  f.player.getInventory().adds(I.TINDERBOX, 1);
  for (const set of ["setMaxLevels", "setCurrentLevel"]) f.player.getSkillManager()[set](core.Skill.FIREMAKING, 99, false);
  if (mode) h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode });
  t.after(() => { for (const stack of core.ItemOnGroundManager.ownedBy(f.player.getUsername())) core.ItemOnGroundManager.deregister(stack); });
  // The roll to light always succeeds.
  if (!Math.random.mock) t.mock.method(Math, "random", () => 0);
  f.messages.length = 0;
  return f;
}
const slot = (f, id) => f.player.getInventory().getSlotForItemId(id);
const xp = (f) => f.player.getSkillManager().getExperience(core.Skill.FIREMAKING);
const logs = () => core.World.getItems().filter((stack) => stack.getItem().getId() === I.WILLOW_LOGS && !stack.isPendingRemoval());
const owners = () => logs().map((stack) => stack.getOwner());
const fires = () => core.ObjectManager.objectsAt(new core.Location(...TILE)).filter((object) => object.getId() === core.ObjectIdentifiers.FIRE_23);
const said = (f) => f.messages.map((message) => message.text);

/** Drops a willow log with its own Drop click, and waits until everybody sees it unless `hidden`. */
async function drop(f, { hidden = false } = {}) {
  f.player.getInventory().adds(I.WILLOW_LOGS, 1);
  const before = logs().length;
  await h.dispatch(f, { type: "inventory_action", slot: slot(f, I.WILLOW_LOGS), itemId: I.WILLOW_LOGS, widgetId: 149 << 16, option: "Drop" });
  assert.equal(logs().length, before + 1, "dropped");
  const stack = logs().at(-1);
  for (let i = 0; !hidden && i < 101; i++) {
    core.World.processCycle++;
    core.ItemOnGroundManager.process();
  }
  return stack;
}

const WAYS = {
  Light: (f) => h.dispatch(f, { type: "ground_item_action", itemId: I.WILLOW_LOGS, x: TILE[0], y: TILE[1], optionIndex: 4 }),
  "a tinderbox": (f) => h.dispatch(f, { type: "item_on_ground", itemId: I.TINDERBOX, slot: slot(f, I.TINDERBOX), widgetId: 149 << 16,
    groundItemId: I.WILLOW_LOGS, x: TILE[0], y: TILE[1] }),
};
/** Uses `way` and waits out the lighting; what it earned. */
async function light(f, way) {
  const from = xp(f);
  await WAYS[way](f);
  h.ticks(f, 8);
  return xp(f) - from;
}
/** Burns them down: only taken away, their time would run on and end a later test's fire on the tile. */
function clearFires() {
  for (const fire of fires()) h.PM.emitCustomEvent("firemaking:burn-out", { object: fire });
}

for (const way of Object.keys(WAYS)) {
  test(`${way}: every kind of Ironman is refused another player's logs, and another player is not`, async (t) => {
    t.after(clearFires);
    const owner = player(t);
    const stack = await drop(owner);
    for (const mode of ["ironman", "hardcore", "ultimate", "group", "group-hardcore", "group-unranked"]) {
      const iron = player(t, mode);
      assert.deepEqual([await light(iron, way), said(iron), logs().includes(stack), fires().length], [0, [REFUSED], true, 0], mode);
    }
    const other = player(t);
    assert.equal(await light(other, way), WILLOW_XP, "an ordinary player burns it");
    assert.deepEqual([logs().includes(stack), fires().length], [false, 1]);
  });

  test(`${way}: on a tile with two players' logs, a player's own burn`, async (t) => {
    t.after(clearFires);
    const owner = player(t);
    const theirs = await drop(owner);
    for (const mode of ["ironman", "group", null]) {
      const f = player(t, mode);
      const own = await drop(f, { hidden: true });
      assert.equal(await light(f, way), WILLOW_XP, mode ?? "ordinary");
      assert.deepEqual([logs().includes(own), logs().includes(theirs)], [false, true], mode ?? "ordinary");
      clearFires();
    }
  });

  test(`${way}: logs nobody else can see yet stay unlit`, async (t) => {
    t.after(clearFires);
    const owner = player(t);
    const stack = await drop(owner, { hidden: true });
    for (const mode of ["ironman", null]) {
      const f = player(t, mode);
      assert.deepEqual([await light(f, way), logs().includes(stack), fires().length], [0, true, 0], mode ?? "ordinary");
    }
    assert.equal(await light(owner, way), WILLOW_XP, "their owner burns them");
  });

  test(`${way}: a Group Ironman burns a group mate's logs`, async (t) => {
    t.after(clearFires);
    const leader = player(t, "group");
    const mate = player(t, "group");
    const command = async (f, text) => { await h.dispatch(f, { type: "chat", messageType: "public", text: `::group ${text}` }); h.ticks(f, 2); };
    await command(leader, "create");
    await command(leader, `invite ${mate.player.getUsername()}`);
    await command(mate, `accept ${leader.player.getUsername()}`);
    const group = { player: mate.player, other: leader.player.getUsername() };
    h.PM.emitCustomEvent("grouping:same-group", group);
    assert.deepEqual([group.same, group.ironman], [true, true]);
    const stack = await drop(leader);
    mate.messages.length = 0;
    assert.deepEqual([await light(mate, way), logs().includes(stack)], [WILLOW_XP, false]);
  });
}

test("a log lit from the inventory burns, not another player's under it", async (t) => {
  t.after(clearFires);
  const owner = player(t);
  const theirs = await drop(owner);
  for (const mode of ["ironman", null]) {
    const f = player(t, mode);
    f.player.getInventory().adds(I.WILLOW_LOGS, 1);
    const from = xp(f);
    await h.dispatch(f, { type: "inventory_use_on", itemId: I.TINDERBOX, slot: slot(f, I.TINDERBOX), target: { kind: "inventory", slot: slot(f, I.WILLOW_LOGS) } });
    assert.deepEqual(owners().sort(), [owner.player.getUsername(), f.player.getUsername()].sort(), "put down beside theirs");
    h.ticks(f, 8);
    assert.deepEqual([xp(f) - from, logs()], [WILLOW_XP, [theirs]], mode ?? "ordinary");
    clearFires();
  }
});

test("Light: of two players' logs on a tile, the ones clicked burn", async (t) => {
  t.after(clearFires);
  for (const clicked of [0, 1]) {
    const stacks = [await drop(player(t)), await drop(player(t))];
    const f = player(t);
    const from = xp(f);
    await h.dispatch(f, { type: "ground_item_action", itemId: I.WILLOW_LOGS, x: TILE[0], y: TILE[1], stackId: stacks[clicked].getId(), optionIndex: 4 });
    h.ticks(f, 8);
    assert.deepEqual([xp(f) - from, logs()], [WILLOW_XP, [stacks[1 - clicked]]], `stack ${clicked + 1}`);
    core.ItemOnGroundManager.deregister(stacks[1 - clicked]);
    clearFires();
  }
});

test("the lighting ends when somebody takes the logs, though others lie there", async (t) => {
  t.after(clearFires);
  const first = player(t);
  const second = player(t);
  const taken = await drop(first);
  const left = await drop(second);
  const f = player(t);
  const from = xp(f);
  await h.dispatch(f, { type: "ground_item_action", itemId: I.WILLOW_LOGS, x: TILE[0], y: TILE[1], stackId: taken.getId(), optionIndex: 4 });
  core.ItemOnGroundManager.deregister(taken);
  h.ticks(f, 8);
  assert.deepEqual([xp(f) - from, logs(), fires().length], [0, [left], 0]);
});

/** The ashes of these players. */
const ashes = (...players) => core.World.getItems().filter((stack) => stack.getItem().getId() === I.ASHES && !stack.isPendingRemoval()
  && players.some((f) => f.player.getUsername() === stack.getOwner()));
/** Lights a log from the inventory on the tile and lets the fire burn out. */
async function burn(f) {
  f.player.setLocation(new core.Location(...TILE));
  f.player.getInventory().adds(I.WILLOW_LOGS, 1);
  await h.dispatch(f, { type: "inventory_use_on", itemId: I.TINDERBOX, slot: slot(f, I.TINDERBOX), target: { kind: "inventory", slot: slot(f, I.WILLOW_LOGS) } });
  h.ticks(f, 8);
  assert.equal(fires().length, 1, said(f).join(" | "));
  clearFires();
  assert.equal(fires().length, 0, "and burns out");
}

test("a fire leaves its player ashes to take, also where another player's lie", async (t) => {
  t.after(clearFires);
  const owner = player(t);
  await burn(owner);
  const [theirs] = ashes(owner);
  assert.deepEqual(ashes(owner).map((stack) => stack.getOwner()), [owner.player.getUsername()]);
  for (let i = 0; i < 101; i++) {
    core.World.processCycle++;
    core.ItemOnGroundManager.process();
  }
  for (const mode of ["ironman", null]) {
    const f = player(t, mode);
    assert.ok(core.ItemOnGroundManager.canSee(f.player, theirs), "everybody sees the first player's by now");
    await burn(f);
    await burn(f);
    assert.deepEqual(ashes(owner, f).map((stack) => stack.getOwner()), [owner.player.getUsername(), f.player.getUsername()], "one of their own, however often they light a fire there");
    await h.dispatch(f, { type: "ground_item_action", itemId: I.ASHES, x: TILE[0], y: TILE[1], option: "Take" });
    h.ticks(f, 4);
    assert.deepEqual([f.player.getInventory().getAmount(I.ASHES), ashes(owner, f)], [1, [theirs]], mode ?? "ordinary");
  }
});

test("a fire's ashes lie where it burnt, wherever its player has gone since", async (t) => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  const { Boundary } = require("../dist/game/model/Boundary");
  t.after(clearFires);
  const room = () => {
    const area = new PrivateArea([new Boundary(TILE[0] - 5, TILE[0] + 5, TILE[1] - 5, TILE[1] + 5, TILE[2])]);
    t.after(() => area.destroy());
    return area;
  };
  const kindle = async (f) => {
    f.player.getInventory().adds(I.WILLOW_LOGS, 1);
    await h.dispatch(f, { type: "inventory_use_on", itemId: I.TINDERBOX, slot: slot(f, I.TINDERBOX), target: { kind: "inventory", slot: slot(f, I.WILLOW_LOGS) } });
    h.ticks(f, 8);
    const fire = core.World.getObjects().find((object) => object.getId() === core.ObjectIdentifiers.FIRE_23 && object.getPrivateArea() === f.player.getPrivateArea());
    assert.ok(fire, said(f).join(" | "));
    return fire;
  };
  const burnOut = (fire) => h.PM.emitCustomEvent("firemaking:burn-out", { object: fire });

  const outside = player(t);
  const inTheWorld = await kindle(outside);
  room().enter(outside.player);
  burnOut(inTheWorld);
  assert.deepEqual(ashes(outside).map((stack) => stack.getPrivateArea()), [null], "lit in the world, its player in an instance");

  for (const closed of [false, true]) {
    const f = player(t);
    const area = room();
    if (!closed) area.enter(player(t).player); // Somebody who stays keeps it open.
    area.enter(f.player);
    const fire = await kindle(f);
    assert.equal(fire.getPrivateArea(), area);
    area.leave(f.player, false);
    assert.equal(area.isDestroyed(), closed);
    burnOut(fire);
    assert.deepEqual(ashes(f).map((stack) => stack.getPrivateArea()), closed ? [] : [area], closed ? "none from a closed instance" : "in the instance it burnt in");
  }
});
