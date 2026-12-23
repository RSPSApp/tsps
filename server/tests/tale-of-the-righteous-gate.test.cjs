// Run after `yarn build`: node --test tests/tale-of-the-righteous-gate.test.cjs
//
// The lizardman temple's magic gate, as public rsprox.com recordings on normal worlds show it
// (44d8e050b28d435994838b4c3f8d6dbf ticks 1410-1417 and 1462-1468; docs/quests/tale-of-the-righteous/README.md has the
// others): the player is walked through it, both ways. Real packets, every plugin; what the player's client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GATE = 32507, GATE_TILE = [1171, 9946];
const BUSY_VARBIT = 12393;
const LIZARD_ALIVE = 9, LIZARD_KILLED = 10, ALTAR_SEEN = 11;

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([GATE_TILE], { definitions: true });
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const busy = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === BUSY_VARBIT).map(({ tick, args }) => [tick, args[1]]);
function actor(t, stage, tile) {
  const f = h.actor(t, { stage, at: [...tile, 0], done: ["client_of_kourend"] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const click = (f) => f.connection.dispatch([{ type: "object_option", id: GATE, x: GATE_TILE[0], y: GATE_TILE[1], clickType: 1 }]);
/** The tile on each tick until the player has stood still for three. */
async function watch(f) {
  const path = [];
  for (let i = 0; i < 20; i++) {
    h.tick(f);
    path.push([f.tick, ...at(f)]);
    if (path.length > 6 && path.slice(-3).every(([, x, y]) => x === path.at(-1)[1] && y === path.at(-1)[2])) break;
  }
  return path;
}
/** From the tick the player stands at the gate: one tick still, then a tile a tick, busy from the first to the tick after the last. */
function assertWalk(f, path, x, tiles) {
  const first = path.findIndex(([, , y]) => y === tiles[1]);
  assert.deepEqual(path.slice(first - 2, first + 4).map(([, ...tile]) => tile), [[x, tiles[0]], [x, tiles[0]], ...[1, 2, 3, 3].map((i) => [x, tiles[i]])]);
  assert.deepEqual(busy(f), [[path[first][0], 1], [path[first][0] + 3, 0]]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
}
const SOUTHWARD = [9948, 9947, 9946, 9945], NORTHWARD = [...SOUTHWARD].reverse();

for (const [name, from, x, tiles] of [
  ["south", [1172, 9951], 1172, SOUTHWARD],
  ["back north", [1171, 9942], 1171, NORTHWARD],
]) {
  test(`the player is walked through it, ${name}`, async (t) => {
    for (const stage of [LIZARD_KILLED, ALTAR_SEEN]) {
      const f = actor(t, stage, from);
      await click(f);
      assertWalk(f, await watch(f), x, tiles);
    }
  });
}

test("it stays shut while the lizardman lives", async (t) => {
  const f = actor(t, LIZARD_ALIVE, [1172, 9948]);
  await click(f);
  await watch(f);
  assert.deepEqual([at(f), busy(f)], [[1172, 9948], []]);
});

test("a second click or a walk on the way through changes nothing", async (t) => {
  const f = actor(t, LIZARD_KILLED, [1172, 9948]);
  await click(f);
  for (let i = 0; i < 5 && at(f)[1] === 9948; i++) h.tick(f);
  await click(f);
  await f.connection.dispatch([{ type: "move", worldX: 1172, worldY: 9952, modifierFlags: 0 }]);
  h.ticks(f, 5);
  assert.deepEqual([at(f), busy(f).map(([, value]) => value)], [[1172, 9945], [1, 0]]);
});

test("a teleport, a death or a cancelled task in the gate lets go of the player", async (t) => {
  for (const [how, leave, there] of [
    ["a teleport", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)), [3222, 3218]],
    ["a death", (f) => f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false), null],
    ["a cancelled task", (f) => h.core.TaskManager.cancelTasks(f.player), null],
  ]) {
    const f = actor(t, LIZARD_KILLED, [1172, 9948]);
    await click(f);
    for (let i = 0; i < 5 && at(f)[1] === 9948; i++) h.tick(f);
    leave(f);
    h.ticks(f, 3);
    if (there) assert.deepEqual(at(f), there, how);
    assert.deepEqual([busy(f).at(-1)[1], f.player.getMovementQueue().isMovementBlocked()], [0, false], how);
  }
});
