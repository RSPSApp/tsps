// Run after `yarn build`: node --test tests/shades-first-repair-capture.test.cjs
// A player's first repair at Mort'ton's temple against rsprox.com ea2716803db74e4eaff10031ee015b01 (t0-t23) and
// 5da7a0577277491b8173df00b3aa4767 (t18-t29), rev 243, normal worlds. Real packets, real plugins, cache and map; the
// status's numbers are decoded from the frames sent. Their 4-tick refresh is tested in shades-flame-capture.test.cjs.
// After a first repair, and for a kill, what opens the status is the maintainers' reading of rsprox 1846, a Leagues world.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VARP_SMALL = 40, VARP_LARGE = 41, REPAIRED = 343, RESOURCES = 344, SHOWN_SANCTITY = 345;
const POOL = "shades-of-mortton:temple-resources";
/** A full pool, in percent, after one build of the least units. */
const BUILT = (15000 - 7) / 150;
const INSIDE = [3505, 3316], WALL = [3504, 3316], HUD = 171;
const UNLOCKED = "You are now allowed to light the holy fire altar.";
const SANCTITY = "shades-of-mortton:sanctity-tenths";
let core, I, O;

before(async () => {
  h.key = "shades_of_mortton";
  await h.setup([[3506, 3316]]);
  core = h.core;
  I = core.ItemIdentifiers;
  O = core.ObjectIdentifiers;
});
after(() => h.teardown());

/** Every number of the temple status the client is sent, as [tick, varp, value]. */
function watchStatus(f) {
  f.status = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    if (frame[0] === VARP_SMALL || frame[0] === VARP_LARGE) {
      const varp = frame.readUInt16BE(1);
      if (varp >= REPAIRED && varp <= SHOWN_SANCTITY) f.status.push([f.tick, varp, frame[0] === VARP_SMALL ? frame[3] : frame.readInt32BE(3)]);
    }
    return send(frame);
  };
}
function actor(t, stage, at = INSIDE, resources = 100) {
  const f = h.actor(t, { stage, done: ["priest_in_peril"], at: [...at, 0], items: [I.HAMMER] });
  f.player.getSkillManager().setMaxLevels(core.Skill.CRAFTING, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, 99, false);
  f.player.setAttribute(POOL, resources);
  watchStatus(f);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  return f;
}
async function repair(f) {
  await f.connection.dispatch([{ type: "object_option", id: wall(), x: WALL[0], y: WALL[1], clickType: 1 }]);
  h.tick(f);
}
/** Repairs, and waits for the first attempt, 3 ticks on. */
async function build(f) {
  await repair(f);
  h.ticks(f, 3);
}
const huds = (f) => f.calls.filter((c) => c.name === "sendSubInterface" && c.args[1] === HUD).length;
const told = (f) => f.messages.filter((m) => m.text === UNLOCKED).length;
const opened = (f) => f.calls.find((c) => c.name === "sendSubInterface" && c.args[1] === HUD).tick;
/** The repair as the client was last told it. */
const repaired = (f) => f.status.filter(([, varp]) => varp === REPAIRED).at(-1)?.[2] ?? 0;
/** The loc of the wall shows the repair in steps of ten. */
const wall = () => [...Array(11)].map((_, i) => O.BROKEN_WALL + i).find((loc) => core.MapObjects.get(loc, new core.Location(...WALL, 0), null));
/** Others build the temple up until their status shows `percent`; then they step away. */
async function buildTo(t, percent) {
  const others = actor(t, 85);
  h.ticks(others, 6);
  const random = Math.random;
  Math.random = () => 0.82; // 41 units a build
  for (let click = 0; click < 12 && repaired(others) < percent; click++) {
    others.player.setLocation(new core.Location(...INSIDE, 0));
    others.player.setAttribute(POOL, 100);
    await repair(others);
    for (let i = 0; i < 110 && repaired(others) < percent; i++) h.tick(others);
  }
  Math.random = random;
  others.player.setLocation(new core.Location(3506, 3308, 0));
  h.ticks(others, 6);
  return others;
}

test("walking in at stage 50 shows no temple status; the repair does (t20, t26)", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, 50, [3506, 3304]);
  await f.connection.dispatch([{ type: "move", worldX: 3506, worldY: 3308, modifierFlags: 0, run: false }]);
  h.ticks(f, 8);
  assert.equal(f.player.getLocation().getY(), 3308);
  assert.equal(huds(f), 0);
  f.player.setLocation(new core.Location(...INSIDE, 0));
  await repair(f);
  assert.equal(huds(f), 1);
  h.ticks(f, 8);
  assert.equal(huds(f), 1, "once");
});

/** Walks in from outside the temple by a real click. */
async function walkIn(f) {
  f.player.setLocation(new core.Location(3506, 3304, 0));
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "move", worldX: 3506, worldY: 3308, modifierFlags: 0, run: false }]);
  h.ticks(f, 8);
  assert.equal(f.player.getLocation().getY(), 3308);
}

test("after a first repair walking in shows none either; each visit's repair opens it on its first tick (1846 t7857-t7869, t9147-t9152)", async (t) => {
  t.mock.method(Math, "random", () => 0.99);
  for (const stage of [55, 60, 85]) {
    const f = actor(t, stage, [3506, 3304]);
    for (const visit of [1, 2]) {
      await walkIn(f);
      assert.equal(huds(f), visit - 1, `stage ${stage}, visit ${visit}: walked in`);
      f.player.setLocation(new core.Location(...INSIDE, 0));
      const at = f.tick + 1;
      await repair(f);
      assert.deepEqual(f.calls.filter((c) => c.name === "sendSubInterface" && c.args[1] === HUD).map((c) => c.tick).slice(visit - 1), [at], `stage ${stage}, visit ${visit}`);
    }
  }
});

/** The player's last hit kills a Loar shade at `tile`; the tick its remains drop on. */
function kill(f, tile) {
  const shade = h.spawn(f, core.NpcIdentifiers.LOAR_SHADE, [...tile, 0]);
  shade.getCombat().addDamage(f.player, shade.getHitpoints());
  shade.setHitpoints(0);
  const remains = () => core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.LOAR_REMAINS, new core.Location(...tile, 0), null);
  const before = huds(f);
  for (let i = 0; i < 20 && !remains(); i++) {
    assert.equal(huds(f), before, "not before its remains drop");
    h.tick(f);
  }
  assert.ok(remains(), "it drops its remains");
  core.ItemOnGroundManager.deregister(remains());
  return f.tick;
}

test("a shade's death at the temple opens it on the tick its remains drop, before any repair (1846 t7631, t9070)", async (t) => {
  for (const stage of [50, 55, 85]) {
    const f = actor(t, stage, [3506, 3304]);
    await walkIn(f);
    assert.equal(huds(f), 0);
    f.status.length = 0;
    const at = kill(f, [3506, 3310]);
    assert.deepEqual([huds(f), opened(f)], [1, at], `stage ${stage}`);
    assert.deepEqual(f.status, [], "its numbers wait, as after a repair");
    h.tick(f);
    assert.deepEqual(f.status.filter(([, varp]) => varp === SHOWN_SANCTITY), [[at + 1, SHOWN_SANCTITY, 2]], `stage ${stage}`);
    kill(f, [3507, 3310]);
    assert.equal(huds(f), 1, "once a visit");
  }
  for (const [name, stage, from, tile] of [["away from the temple", 85, [3490, 3300], [3491, 3300]], ["before the temple is talked about", 47, [3506, 3308], [3506, 3310]]]) {
    const f = actor(t, stage, from);
    kill(f, tile);
    h.ticks(f, 3);
    assert.equal(huds(f), 0, name);
  }
});

test("the status the repair opens gets no number on that tick, and its first ones a tick later (t20-t21, t26-t27)", async (t) => {
  t.mock.method(Math, "random", () => 0.82);
  const f = actor(t, 50);
  await repair(f);
  const at = opened(f);
  assert.equal(f.tick, at);
  assert.deepEqual(f.status, []);
  h.ticks(f, 10);
  assert.deepEqual([...new Set(f.status.map(([tick]) => tick - at))], [1, 5, 9]);
});

test("a first attempt that fails leaves the quest at stage 50 (t20-t23, t26-t29)", async (t) => {
  const roll = t.mock.method(Math, "random", () => 0.99);
  const f = actor(t, 50);
  await repair(f);
  h.ticks(f, 6);
  assert.deepEqual([huds(f), h.stage(f)], [1, 50]);
  for (const [y, wait] of [[3300, 3], [3308, 6]]) {
    f.player.setLocation(new core.Location(3506, y, 0));
    h.ticks(f, wait);
  }
  assert.equal(huds(f), 1, "walking back in shows none before the first build");
  roll.mock.mockImplementation(() => 0);
  f.player.setLocation(new core.Location(...INSIDE, 0));
  await build(f);
  assert.equal(h.stage(f) >= 55, true, "the first build moves it");
});

test("a first build on the fully repaired temple unlocks the altar under 1% sanctity (t23, t29)", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const others = await buildTo(t, 100);
  assert.equal(repaired(others), 100);
  const waiting = actor(t, 55, [3506, 3308]);
  const f = actor(t, 50);
  assert.equal(f.player.getAttribute(SANCTITY) ?? 0, 0);
  await build(f);
  assert.equal(h.stage(f), 60);
  assert.equal(told(f), 1);
  assert.equal(f.player.getAttribute(SANCTITY), 2.5, "far under the 20% it used to need");
  h.ticks(f, 8);
  assert.equal(told(f), 1, "once");
  assert.equal(h.stage(waiting), 55, "someone who has not built since is not unlocked by another's build");
});

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const use = (id, option) => (f) => f.connection.dispatch([{ type: "inventory_action", itemId: I[id], slot: slotOf(f, I[id]), widgetId: 3214, option }]);
const cast = (spell) => (f) => {
  const { widgetId } = core.CacheDefinitions.getSpellByName(spell);
  return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
};
const HOME = "casts the home teleport";
const TELEPORTS = {
  "casts a teleport": cast("Varrock Teleport"),
  [HOME]: cast("Lumbridge Home Teleport"),
  "breaks a teleport tablet": use("VARROCK_TELEPORT", "Break"),
  "empties the Ectophial": use("ECTOPHIAL", "Empty"),
};
function pack(f) {
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, false);
  for (const [id, n] of [[I.VARROCK_TELEPORT, 1], [I.ECTOPHIAL, 1], [I.LAW_RUNE, 9], [I.AIR_RUNE, 9], [I.FIRE_RUNE, 9]]) f.player.getInventory().adds(id, n);
}
const inside = (f) => f.player.getLocation().equals(new core.Location(...INSIDE, 0));

test("no build lands while a teleport is under way: a spell, the home teleport's long cast, a tablet, and the Ectophial, which only holds movement", async (t) => {
  t.mock.method(Math, "random", () => 0);
  // The attempts come 3 and 7 ticks after the click.
  for (const [name, leave] of Object.entries(TELEPORTS)) for (const [wait, pool] of [[0, 100], [1, 100], [4, BUILT], [5, BUILT]]) {
    const f = actor(t, 85);
    pack(f);
    await repair(f);
    h.ticks(f, wait);
    assert.equal(f.player.getAttribute(POOL), pool);
    await leave(f);
    h.ticks(f, name === HOME ? 26 : 12);
    assert.equal(inside(f), false, name);
    assert.equal(f.player.getAttribute(POOL), pool, `${name}, ${wait} ticks after the click`);
  }
});

// As a click on a tree does (rsprox.com 7feea696aa1a4ec4b9cf37adbb3c06f2 t480, docs/interface-interruption.md).
test("a wall clicked during the home teleport's cast ends the cast and starts the repair", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, 85);
  await TELEPORTS[HOME](f);
  h.ticks(f, 3);
  assert.equal(f.animations.at(-1).id, 4847, "casting");
  await repair(f);
  assert.equal(huds(f), 1);
  h.ticks(f, 3);
  assert.deepEqual([f.animations.some((a) => a.id === 832), f.player.getAttribute(POOL)], [true, BUILT]);
  h.ticks(f, 23);
  assert.equal(inside(f), true, "it never lands");
});

// Someone builds below full repair and is gone when another player's build fills it, inside the next 4 ticks.
const GONE = {
  ...TELEPORTS,
  "walks off": (f) => f.connection.dispatch([{ type: "move", worldX: 3505, worldY: 3315, modifierFlags: 0, run: false }]),
  dies: (f) => f.player.setHitpoints(0),
  "logs out": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    core.TaskManager.cancelTasks(f.player);
    core.World.getPlayers().remove(f.player);
  },
};
for (const [name, leave] of Object.entries(GONE)) {
  test(`a player who builds and then ${name} is not unlocked by another's build that fills the temple`, async (t) => {
    t.mock.method(Math, "random", () => 0.82); // 41 units a build, of the 50 for 1%
    const other = await buildTo(t, 100);
    // An idle temple loses 1% every 100 ticks: at 99% one build each fills it.
    for (let i = 0; i < 700 && repaired(other) > 99; i++) h.tick(other);
    assert.equal(repaired(other), 99);
    const f = actor(t, 50);
    pack(f);
    await build(f);
    assert.equal(h.stage(f), 55);
    await leave(f);
    if (name !== "logs out") h.tick(f);
    other.player.setLocation(new core.Location(...INSIDE, 0));
    other.player.setAttribute(POOL, 1);
    await repair(other);
    h.ticks(other, 8);
    if (name !== "logs out") h.ticks(f, 4);
    assert.equal(repaired(other), 100);
    assert.deepEqual([h.stage(f), told(f)], [55, 0]);
  });
}

test("below full repair a build does not unlock it", async (t) => {
  const f = actor(t, 55);
  // The shared repair falls by 1% a minute once nobody has built for a minute.
  h.ticks(f, 830);
  assert.ok(repaired(f) < 96, "the temple has decayed");
  t.mock.method(Math, "random", () => 0);
  f.player.setAttribute(POOL, 1);
  await repair(f);
  h.ticks(f, 8);
  assert.equal(h.stage(f), 55);
  assert.equal(told(f), 0);
});
