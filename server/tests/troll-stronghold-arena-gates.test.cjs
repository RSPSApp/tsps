// Run after `yarn build`: node --test tests/troll-stronghold-arena-gates.test.cjs
//
// Dad's arena: its gates, and the line he calls out as the entrance opens, against the four public rsprox.com
// recordings of the quest (docs/quests/troll-stronghold/README.md). Real packets, every plugin, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const CHALLENGED_VARBIT = 4;
const CHALLENGED = "troll-stronghold:dad-challenged";
const CHALLENGE = "No human pass through arena without defeating Dad!";
const GATE_SOUND = 71;
const INVISWALL = 38848;
const LUMBRIDGE = [3222, 3218, 0];
// closed loc, its tile and face; open leaf, its tile and face; the tiles either side
const ENTRANCES = [
  { id: 3782, at: [2897, 3618], face: 0, leaf: [3784, 2896, 3618, 3], outside: [2896, 3618, 0], inside: [2897, 3618, 0] }, // 13e499ba t7426, 6246aaf5 t22021
  { id: 3783, at: [2897, 3619], face: 0, leaf: [3784, 2896, 3619, 1], outside: [2896, 3619, 0], inside: [2897, 3619, 0] }, // ddea51bf t506, eccb0e89 t467
];
const EXITS = [
  { id: 3785, at: [2916, 3629], face: 3, leaf: [3787, 2916, 3628, 0], outside: [2916, 3628, 0], inside: [2916, 3629, 0] }, // ddea51bf t647, eccb0e89 t640, 13e499ba t7519, 6246aaf5 t22185
  { id: 3786, at: [2917, 3629], face: 3, leaf: [3787, 2917, 3628, 2], outside: [2917, 3628, 0], inside: [2917, 3629, 0] }, // inferred
];
let core;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([[2897, 3618], [2911, 3612], [2916, 3629]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** A tick in World's order: the player steps before the walk to a loc looks for its arrival. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().beginCycle();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    h.PM.updatePlayerZones(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const click = (f, { id, at: [x, y] }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const move = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const varbits = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === CHALLENGED_VARBIT).map(({ tick: when, args }) => [when, args[1]]);
const sounds = (f) => f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick: when, args }) => [when, args[0]]);
/** The wall locs on a tile, as [id, face]. */
const walls = ([x, y]) => (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? [])
  .filter((object) => object.getType() === 0).map((object) => [object.getId(), object.getFace()]);

function actor(t, stage, from, options = {}) {
  const f = h.actor(t, { stage, at: from, done: ["death_plateau"], ...options });
  h.spawn(f, core.NpcIdentifiers.DAD, [2911, 3612, 0]);
  tick(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = 0;
  t.after(() => tick(f, 4)); // the gate shuts before the next test
  return f;
}
/** Until the gate stands open; returns that tick. */
function opened(f, gate) {
  for (let i = 0; i < 8; i++) {
    if (walls(gate.leaf.slice(1)).some(([id]) => id === gate.leaf[0])) return f.tick;
    tick(f);
  }
  assert.fail("the gate never opened");
}

function assertGate(f, gate, other, when) {
  const [leafId, leafX, leafY, leafFace] = gate.leaf;
  assert.deepEqual(walls(gate.at), [[INVISWALL, gate.face]], "a blocker stands in the doorway");
  assert.deepEqual(walls([leafX, leafY]), [[leafId, leafFace]]);
  assert.deepEqual(walls(other.at), [[other.id, other.face]], "the other leaf stays shut");
  assert.deepEqual(sounds(f), [[when, GATE_SOUND]]);
  tick(f);
  assert.deepEqual(at(f), gate.inside, "one ordinary step"); // live's lands with the leaf; ours a tick later
  assert.equal(f.player.getForceMovement() ?? null, null);
  tick(f);
  assert.deepEqual(walls(gate.at), [[gate.id, gate.face]], "shut again two ticks after it opened");
  assert.deepEqual(walls([leafX, leafY]), []);
}

for (const [i, gate] of ENTRANCES.entries()) {
  test(`the entrance, leaf ${gate.id}: Dad calls out as it opens`, async (t) => {
    const f = actor(t, 10, [2894, gate.at[1], 0]);
    await click(f, gate);
    const when = opened(f, gate);
    assert.deepEqual(at(f), gate.outside);
    assert.deepEqual(h.shown(f), { who: "Dad", text: CHALLENGE, npcId: core.NpcIdentifiers.DAD });
    assert.deepEqual(varbits(f), [[when, 1]]);
    assertGate(f, gate, ENTRANCES[1 - i], when);
    assert.equal(h.shown(f).text, CHALLENGE, "the step doesn't close it");
    await h.continueLine(f);
    tick(f, 5);
    assert.equal(h.shown(f), null, "and nothing follows it");
  });
}

for (const [i, gate] of EXITS.entries()) {
  test(`the exit, leaf ${gate.id}`, async (t) => {
    const f = actor(t, 20, [gate.at[0], 3626, 0]);
    await click(f, gate);
    const when = opened(f, gate);
    assert.equal(h.shown(f), null);
    assertGate(f, gate, EXITS[1 - i], when);
  });
}

test("a player who has beaten Dad walks in without the line", async (t) => {
  const f = actor(t, 20, [2894, 3618, 0]);
  await click(f, ENTRANCES[0]);
  opened(f, ENTRANCES[0]);
  tick(f, 4);
  assert.deepEqual(at(f), ENTRANCES[0].inside);
  assert.equal(h.shown(f), null);
});

// Inferred: the recordings show stage 10 only.
test("a player who has not started the quest hears the line, without the varbit", async (t) => {
  const f = actor(t, 0, [2894, 3618, 0]);
  await click(f, ENTRANCES[0]);
  opened(f, ENTRANCES[0]);
  assert.equal(h.shown(f).text, CHALLENGE);
  tick(f, 4);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(varbits(f).map(([, sent]) => sent), [0]);
});

test("Dad's Talk-to keeps his whole challenge", async (t) => {
  const f = actor(t, 10, [2910, 3614, 0]);
  await h.talk(f, f.npcs[0]);
  assert.equal(h.shown(f).text, CHALLENGE);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "What tiny human do in troll arena? Dad challenge human to fight!");
});

test("the varbit at login: on for who was challenged or has beaten Dad", (t) => {
  for (const [stage, attributes, value] of [[10, {}, 0], [10, { [CHALLENGED]: true }, 1], [20, {}, 1], [50, {}, 1]]) {
    const f = actor(t, stage, [2894, 3618, 0], { attributes });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(varbits(f).map(([, sent]) => sent), [value], `stage ${stage}`);
  }
});

test("walking off before the gate: it stays shut and he says nothing", async (t) => {
  const f = actor(t, 10, [2890, 3618, 0]);
  await click(f, ENTRANCES[0]);
  tick(f);
  await move(f, [2889, 3619]);
  tick(f, 8);
  assert.deepEqual([h.shown(f), varbits(f), sounds(f)], [null, [], []]);
  assert.deepEqual(walls(ENTRANCES[0].at), [[3782, 0]]);
});

const LEAVE = {
  "a teleport": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "a death": (f) => f.player.appendDeath(),
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    core.TaskManager.cancelTasks(f.player.getIndex());
  },
};
for (const [what, leave] of Object.entries(LEAVE)) {
  test(`${what} as the gate opens: the gate shuts, and the player isn't pulled back`, async (t) => {
    const f = actor(t, 10, [2894, 3618, 0]);
    await click(f, ENTRANCES[0]);
    opened(f, ENTRANCES[0]);
    leave(f);
    tick(f, 12);
    assert.deepEqual(walls(ENTRANCES[0].at), [[3782, 0]]);
    if (what === "being moved" || what === "a teleport") assert.deepEqual(at(f), LUMBRIDGE);
    if (what === "a teleport" || what === "a death") assert.equal(h.shown(f), null, "the line is gone");
  });
}

test("two clicks in one tick open it once", async (t) => {
  const f = actor(t, 10, [2894, 3618, 0]);
  await click(f, ENTRANCES[0]);
  await click(f, ENTRANCES[0]);
  tick(f, 8);
  assert.equal(sounds(f).length, 1);
  assert.equal(varbits(f).length, 1);
  assert.deepEqual(at(f), ENTRANCES[0].inside);
});
