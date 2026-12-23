// Run after `yarn build`: node --test tests/troll-stronghold-entrances.test.cjs
//
// Where the pass tunnel and the Troll Stronghold's entrance lead, against the four public rsprox.com recordings of
// the quest (docs/quests/troll-stronghold/README.md). Real packets, every plugin, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const ENTERED_VARBIT = 2;
const ENTERED = "troll-stronghold:entered";
let core, O;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([[2903, 3644], [2907, 3652], [2906, 10017], [2906, 10036], [2839, 3689], [2838, 10089]], { definitions: true });
  core = h.core;
  O = core.ObjectIdentifiers;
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
    f.trail.push(at(f).join());
    f.player.resetUpdating();
  }
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const click = (f, [id, x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const entered = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === ENTERED_VARBIT).map(({ args }) => args[1]);

function actor(t, from, options = {}) {
  const f = h.actor(t, { stage: 20, at: from, done: ["death_plateau"], ...options });
  f.trail = [];
  tick(f, 6); // a fresh login is busy for its first ticks
  f.trail = [];
  f.calls.length = 0;
  return f;
}

/** Clicks the loc and returns where the player is once they have been moved, and the tile they left from. */
async function through(f, loc, clickType) {
  await click(f, loc, clickType);
  for (let i = 0; i < 12; i++) {
    const from = at(f);
    tick(f);
    if (Math.abs(at(f)[1] - from[1]) > 1000) return at(f);
  }
  assert.fail(`never went through ${loc}: ${f.trail.join(" ")}`);
}

// ddea51bf t808, eccb0e89 t811, 13e499ba t7730, 6246aaf5 t22420.
test("the stronghold's entrance: the landing and the varbit, on one tick", async (t) => {
  const f = actor(t, [2840, 3690, 0]);
  assert.deepEqual(await through(f, [O.STRONGHOLD, 2839, 3689]), [2837, 10090, 2]);
  assert.deepEqual(entered(f), [1]);
  assert.equal(f.calls.find(({ name, args }) => name === "sendVarbit" && args[0] === ENTERED_VARBIT).tick, f.tick);
});

test("the varbit is sent again at login, and stays off for who has not been in", (t) => {
  for (const [attributes, value] of [[{ [ENTERED]: true }, 1], [{}, 0]]) {
    const f = actor(t, [2840, 3690, 0], { attributes });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(entered(f), [value]);
  }
});

test("an old save, from before the attribute, that is past the entrance logs in with the varbit on", (t) => {
  for (const [stage, value] of [[0, 0], [10, 0], [20, 0], [30, 1], [40, 1], [45, 1], [50, 1]]) {
    const saved = PlayerSave.fromPlayer(actor(t, [2840, 3690, 0], { stage }).player);
    assert.ok(!JSON.stringify(saved).includes(ENTERED), "the save has no such key");
    const f = actor(t, [2840, 3690, 0], { stage: 0 });
    saved.applyToPlayer(f.player);
    f.calls.length = 0;
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(h.stage(f), stage);
    assert.deepEqual(entered(f), [value], `stage ${stage}`);
  }
});

test("a player who has not started the quest gets the same landing and varbit, and keeps it over a relog", async (t) => {
  const f = actor(t, [2840, 3690, 0], { stage: 0 });
  assert.deepEqual(await through(f, [O.STRONGHOLD, 2839, 3689]), [2837, 10090, 2]);
  const save = PlayerSave.fromPlayer(f.player);
  const back = actor(t, [2840, 3690, 0], { stage: 0 });
  save.applyToPlayer(back.player);
  back.calls.length = 0;
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  assert.deepEqual(entered(back), [1]);
});

// Every recording walks the tunnel without the Fremennik easy task and gets it on the entrance's tick.
test("the Fremennik diary's task comes at the stronghold, not in the tunnel", async (t) => {
  const done = (f) => f.messages.filter(({ text }) => text.includes("completed an easy task in the Fremennik area"));
  const f = actor(t, [2905, 3643, 0]);
  await through(f, [O.CAVE_ENTRANCE_22, 2903, 3644]);
  tick(f, 3);
  assert.deepEqual(done(f), []);
  f.player.moveTo(new core.Location(2840, 3690, 0));
  tick(f, 2);
  await through(f, [O.STRONGHOLD, 2839, 3689]);
  tick(f);
  assert.equal(done(f).length, 1);
});

test("walking off before the entrance leaves the player outside", async (t) => {
  const f = actor(t, [2845, 3693, 0]);
  await click(f, [O.STRONGHOLD, 2839, 3689]);
  tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 2846, worldY: 3694, modifierFlags: 0, run: false }]);
  tick(f, 12);
  assert.equal(at(f)[2], 0);
  assert.ok(at(f)[1] < 4000);
  assert.deepEqual(entered(f), []);
});

test("two clicks in one tick go in once", async (t) => {
  const f = actor(t, [2840, 3690, 0]);
  await click(f, [O.STRONGHOLD, 2839, 3689]);
  await click(f, [O.STRONGHOLD, 2839, 3689]);
  tick(f, 6);
  assert.deepEqual(at(f), [2837, 10090, 2]);
  assert.deepEqual(entered(f), [1]);
});
