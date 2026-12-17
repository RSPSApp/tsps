// After yarn build, run with node --test tests/mm2-kruk-dungeon-native.test.cjs.
// Stage 65 is after the archer conversation. Clicks, movement and map
// collision go through the real connection, registered plugins and world ticks.
const assert = require("node:assert/strict");
const { after, before, mock, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => {
  h.key = "monkey_madness_ii";
  const world = require("../dist/game/definition/WorldDefinition");
  const read = world.readWorldConfig;
  const config = mock.method(world, "readWorldConfig", (...args) => {
    const current = read(...args);
    return { ...current, plugins: { ...current.plugins, WorldAdmin: false } };
  });
  try {
    await h.setup([[2517, 9148], [2597, 9176], [2506, 9082], [2316, 9159],
      [2653, 9163], [2610, 9195], [2534, 9240], [2714, 2787]]);
  } finally {
    config.mock.restore();
  }
});
after(() => h.teardown());

function actor(t, at, items = [], stage = 65) {
  const f = h.actor(t, { stage, at, done: [], items });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (const skill of [h.core.Skill.HITPOINTS, h.core.Skill.AGILITY]) {
    f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  // Finish placement before sending the first click.
  for (let i = 0; i < 2; i++) h.core.World.process();
  return f;
}

function position(f) {
  const loc = f.player.getLocation();
  return [loc.getX(), loc.getY(), loc.getZ()];
}

async function input(f, packet, ticks = 8) {
  await f.connection.dispatch([packet]);
  for (let i = 0; i < ticks; i++) h.core.World.process();
}

function click(f, id, x, y, action, ticks) {
  return input(f, { type: "object_option", id, x, y, action }, ticks);
}

test("Pass approaches the pressure pad and crosses from either bank", async (t) => {
  const early = actor(t, [2516, 9148, 1], [], 62);
  await click(early, 28758, 2517, 9148, "Pass");
  assert.deepEqual(position(early), [2516, 9148, 1]);
  const f = actor(t, [2515, 9148, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28758, 2517, 9148, "Pass");
  assert.deepEqual(position(f), [2518, 9148, 1]);
  await click(f, 28758, 2517, 9148, "Pass");
  assert.deepEqual(position(f), [2516, 9148, 1]);
});

test("Climb on a middle section of the wall support reaches the far bank", async (t) => {
  const f = actor(t, [2596, 9176, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28756, 2599, 9176, "Climb", 12);
  assert.deepEqual(position(f), [2603, 9176, 1]);
});

test("Scale changes planes both ways at the first tank route slope", async (t) => {
  const f = actor(t, [2506, 9082, 1]);
  await click(f, 28753, 2506, 9082, "Scale");
  assert.deepEqual(position(f), [2506, 9080, 0]);
  await click(f, 28752, 2506, 9081, "Scale");
  assert.deepEqual(position(f), [2506, 9082, 1]);
});

test("a failed crossing drops the player and the lower rope leads back up", async (t) => {
  const f = actor(t, [2516, 9148, 1]);
  t.mock.method(Math, "random", () => 0.001);
  await click(f, 28758, 2517, 9148, "Pass");
  assert.deepEqual(position(f), [2319, 9147, 1]);
  await click(f, 28775, 2316, 9159, "Climb-up", 25);
  assert.deepEqual(position(f), [2508, 9160, 1]);
});

for (const run of [false, true]) {
  test(run ? "running over a crack still drops the player" : "stepping onto a crack drops the player", async (t) => {
    const f = actor(t, [2512, 9146, 1]);
    await input(f, { type: "move", worldX: 2512, worldY: run ? 9148 : 9147, modifierFlags: 0, run });
    assert.deepEqual(position(f), [2319, 9147, 1]);
  });
}

test("the bronze chest needs Unlock before Open and the door consumes its key", async (t) => {
  const key = h.core.ItemIdentifiers.BRONZE_KEY_4;
  const f = actor(t, [2652, 9163, 1]);
  await click(f, 28792, 2653, 9163, "Open");
  assert.equal(f.player.getInventory().getAmount(key), 0);
  await click(f, 28792, 2653, 9163, "Unlock");
  await click(f, 28792, 2653, 9163, "Open");
  assert.equal(f.player.getInventory().getAmount(key), 1);

  const door = actor(t, [2611, 9195, 1]);
  await click(door, 28794, 2610, 9195, "Open");
  assert.deepEqual(position(door), [2611, 9195, 1]);
  door.player.getInventory().adds(key, 1);
  await click(door, 28794, 2610, 9195, "Open");
  assert.deepEqual(position(door), [2610, 9195, 1]);
  assert.equal(door.player.getInventory().getAmount(key), 0);
});

test("the ladder at the dungeon entrance returns to Ape Atoll", async (t) => {
  const f = actor(t, [2509, 9173, 1]);
  await click(f, 28676, 2510, 9173, "Climb-up");
  assert.deepEqual(position(f), [2714, 2787, 0]);
});

test("players stranded one floor up can also exit by ladder", async (t) => {
  const f = actor(t, [2509, 9173, 2]);
  await click(f, 4772, 2510, 9173, "Climb-up");
  assert.deepEqual(position(f), [2714, 2787, 0]);
});

test("investigating the final wall opens a round trip to the entrance", async (t) => {
  const f = actor(t, [2533, 9240, 1]);
  await click(f, 28798, 2534, 9240, "Investigate");
  assert.ok(f.calls.some(c => c.name === "sendVarbit" && c.args[0] === 5029 && c.args[1] === 1));
  await click(f, 28799, 2534, 9240, "Enter");
  assert.deepEqual(position(f), [2514, 9173, 1]);
  await click(f, 28799, 2515, 9173, "Enter");
  assert.deepEqual(position(f), [2533, 9240, 1]);
});

test("the tank route needs a blade and the sliced web has its own Pass through click", async (t) => {
  const f = actor(t, [2512, 9073, 0]);
  const tile = new h.core.Location(2513, 9073, 0);
  await click(f, 28789, 2513, 9073, "Slash");
  assert.ok(h.core.MapObjects.get(28789, tile, null));
  f.player.getInventory().adds(h.core.ItemIdentifiers.WILDERNESS_SWORD_4, 1);
  await click(f, 28789, 2513, 9073, "Slash");
  assert.ok(h.core.MapObjects.get(28790, tile, null));
  await click(f, 28790, 2513, 9073, "Pass through");
  assert.deepEqual(position(f), [2514, 9073, 0]);
});

test("the two tank doors reject the other route's key", async (t) => {
  const { COMBAT_DAMAGED_KEY, COMBAT_SCRATCHED_KEY } = h.core.ItemIdentifiers;
  for (const [x, y, key, wrong] of [
    [2648, 9185, COMBAT_DAMAGED_KEY, COMBAT_SCRATCHED_KEY],
    [2666, 9189, COMBAT_SCRATCHED_KEY, COMBAT_DAMAGED_KEY],
  ]) {
    const f = actor(t, [x, y, 1], [wrong]);
    await click(f, 28783, x, y, "Open");
    assert.deepEqual(position(f), [x, y, 1]);
    f.player.getInventory().adds(key, 1);
    await click(f, 28783, x, y, "Open");
    assert.deepEqual(position(f), [x, y + 1, 1]);
  }
});

test("the damaged-key door leads to the walkable side of the west slope", async (t) => {
  const f = actor(t, [2648, 9185, 1], [h.core.ItemIdentifiers.COMBAT_DAMAGED_KEY]);
  await click(f, 28783, 2648, 9185, "Open");
  assert.deepEqual(position(f), [2648, 9186, 1]);
  await click(f, 28753, 2645, 9187, "Scale", 12);
  assert.deepEqual(position(f), [2645, 9189, 0]);
});
