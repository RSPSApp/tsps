// After yarn build, run with node --test tests/mm2-kruk-dungeon-native.test.cjs.
// Stage 65 is after the archer conversation. Clicks, movement and map
// collision go through the real connection, registered plugins and world ticks.
const assert = require("node:assert/strict");
const { after, before, mock, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const WRONG_ROUTE = "Something about this route feels wrong.";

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
      [2653, 9163], [2610, 9195], [2534, 9240], [2714, 2787], [2555, 9152], [2380, 9168],
      [2607, 9268], [2556, 9264], [2430, 9168], [2350, 9240], [2414, 9193], [2416, 9271], [2368, 9263], [2548, 9225]]);
    const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
    assert.equal(new NpcDefinitionLoader().load(), true);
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
  await click(f, 28756, 2599, 9176, "Climb", 16);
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
  let roll = 0.75;
  t.mock.method(Math, "random", () => roll);
  await click(f, 28758, 2517, 9148, "Pass");
  assert.deepEqual(position(f), [2518, 9148, 1]);
  roll = 0.001; // Ordinary failure on a known-good route.
  await click(f, 28758, 2517, 9148, "Pass");
  assert.deepEqual(position(f), [2319, 9147, 1]);
  assert.ok(!said(f).some(m => m.text === WRONG_ROUTE));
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

test("the bronze chest opens on Unlock, gives its key on Search, and the door consumes the key", async (t) => {
  const key = h.core.ItemIdentifiers.BRONZE_KEY_4;
  const tile = new h.core.Location(2653, 9163, 1);
  const f = actor(t, [2652, 9163, 1]);
  const other = actor(t, [2652, 9164, 1]);
  await click(f, 28792, 2653, 9163, "Open");
  assert.equal(f.player.getInventory().getAmount(key), 0);
  assert.equal(h.core.MapObjects.getPrivateArea(f.player, 28793, tile), null);
  await click(f, 28792, 2653, 9163, "Unlock");
  // The open chest is the unlocker's own: the other player still sees the closed one.
  assert.ok(h.core.MapObjects.getPrivateArea(f.player, 28793, tile));
  assert.equal(h.core.MapObjects.getPrivateArea(other.player, 28793, tile), null);
  assert.ok(h.core.MapObjects.get(28792, tile, null));
  await click(f, 28792, 2653, 9163, "Open");
  assert.equal(f.player.getInventory().getAmount(key), 0);
  await click(f, 28793, 2653, 9163, "Search");
  assert.equal(f.player.getInventory().getAmount(key), 1);
  await click(other, 28793, 2653, 9163, "Search");
  assert.equal(other.player.getInventory().getAmount(key), 0);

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

function sounds(f, id) {
  return f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === id).map(c => c.args.slice(1));
}

// Music unlocks are not the obstacle's.
function said(f) {
  return f.messages.filter(m => !m.text.startsWith("You have unlocked a new music track"));
}

function anims(f) {
  return f.animations.map(a => a.id).filter(id => id !== 65535 && id !== -1);
}

function ticks(count) {
  for (let i = 0; i < count; i++) h.core.World.process();
}

// rsprox 241/900138 (rev 241, world 311) has the agility route through Kruk's Dungeon.
test("Enter on the second hole lands on the recorded tile below", async (t) => {
  const f = actor(t, [2572, 9168, 1]);
  await click(f, 28772, 2571, 9168, "Enter");
  assert.deepEqual(position(f), [2380, 9168, 1]);
});

// Each hole, the tile beside it, and where Enter lands: holes 4 and 5 drop into the same cavern.
const HOLES = [
  { hole: [2509, 9159], beside: [2508, 9160], below: [2316, 9158], cavern: "west" },
  { hole: [2571, 9168], beside: [2572, 9168], below: [2380, 9168], cavern: "east" },
  { hole: [2606, 9189], beside: [2607, 9189], below: [2413, 9189], cavern: "middle" },
  { hole: [2607, 9268], beside: [2607, 9269], below: [2414, 9268], cavern: "north" },
  { hole: [2556, 9264], beside: [2555, 9264], below: [2363, 9263], cavern: "north" },
];

async function peek(f, { hole, beside }, option) {
  f.player.moveTo(new h.core.Location(...beside, 1));
  ticks(2);
  const before = f.messages.length;
  await click(f, 28772, ...hole, option, 2);
  const [x, y, z] = position(f);
  assert.ok(z === 1 && Math.max(Math.abs(x - hole[0]), Math.abs(y - hole[1])) <= 1, `still beside the hole: ${[x, y, z]}`);
  return said({ messages: f.messages.slice(before) }).map(m => m.text);
}

test("Look-in counts only the players in the hole's own section, Look-in-all those in every one", async (t) => {
  const f = actor(t, [2572, 9168, 1]);
  const none = "You peek down and see no adventurers inside this section of the caverns.";
  const one = "You peek down and see one adventurer inside this section of the caverns.";
  // Ours: the lines for an empty Look-in-all and for two or more.
  assert.deepEqual(await peek(f, HOLES[1], "Look-in"), [none]);
  assert.deepEqual(await peek(f, HOLES[1], "Look-in-all"), ["You peek down and see no adventurers inside any of the caverns."]);
  const other = actor(t, [2380, 9168, 1]);
  for (const { below, cavern } of HOLES) {
    other.player.moveTo(new h.core.Location(...below, 1));
    ticks(1);
    for (const hole of HOLES) {
      assert.deepEqual(await peek(f, hole, "Look-in"), [hole.cavern === cavern ? one : none], `${hole.hole} with one in the ${cavern}`);
    }
    assert.deepEqual(await peek(f, HOLES[0], "Look-in-all"), ["You peek down and see one adventurer inside one of the caverns."]);
  }
  actor(t, [2316, 9158, 1]);
  assert.deepEqual(await peek(f, HOLES[0], "Look-in"), [one]);
  assert.deepEqual(await peek(f, HOLES[0], "Look-in-all"), ["You peek down and see 2 adventurers inside the caverns."]);
  other.player.moveTo(new h.core.Location(2319, 9147, 1));
  ticks(1);
  assert.deepEqual(await peek(f, HOLES[0], "Look-in"), ["You peek down and see 2 adventurers inside this section of the caverns."]);
});

test("A player in a private area over the same tiles is not below the hole", async (t) => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  const f = actor(t, [2572, 9168, 1]);
  const other = actor(t, [2380, 9168, 1]);
  const area = new PrivateArea([new h.core.Boundary(2379, 2384, 9166, 9172, 1)]);
  area.enter(other.player);
  for (const [option, text] of [["Look-in", "this section"], ["Look-in-all", "any"]]) {
    const lines = await peek(f, HOLES[1], option);
    assert.equal(other.player.getPrivateArea(), area, "still in the private area at the peek");
    assert.deepEqual(position(other), [2380, 9168, 1]);
    assert.deepEqual(lines, [`You peek down and see no adventurers inside ${text} of the caverns.`]);
  }
  area.leave(other.player, false);
  assert.deepEqual(await peek(f, HOLES[1], "Look-in"), ["You peek down and see one adventurer inside this section of the caverns."]);
});

test("Every tile a player can walk to below a hole counts for its section alone", (t) => {
  const { inBoxes, CAVERNS_BELOW } = require("../plugins/quests/monkeymadnessii/Dungeon.MonkeyMadnessII");
  const { Location, RegionManager } = h.core;
  const boxesOf = [...new Set(CAVERNS_BELOW)];
  for (const [index, { below }] of HOLES.entries()) {
    const queue = [below];
    const seen = new Set([below.join(",")]);
    while (queue.length) {
      const [x, y] = queue.pop();
      assert.deepEqual(boxesOf.filter(boxes => inBoxes(boxes, [x, y, 1])), [CAVERNS_BELOW[index]], `${x}, ${y} below hole ${index + 1}`);
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const next = [x + dx, y + dy];
        if (seen.has(next.join(",")) || RegionManager.blocked(new Location(...next, 1), null)
          || !RegionManager.canMove(x, y, ...next, 1, 1, 1, null)) continue;
        seen.add(next.join(","));
        queue.push(next);
      }
    }
    assert.ok(seen.size > 600, `${seen.size} tiles below hole ${index + 1}`);
  }
});

test("Squeeze-through sends the message and squeezes, then lands two tiles past the hole a tick later", async (t) => {
  const f = actor(t, [2554, 9152, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28764, 2555, 9152, "Squeeze-through", 1);
  assert.deepEqual(said(f), [{ tick: 0, text: "You squeeze through the narrow tunnel.", type: h.core.ChatType.SPAM }]);
  assert.deepEqual(anims(f), [746]);
  assert.deepEqual(position(f), [2554, 9152, 1]);
  ticks(1);
  assert.deepEqual(position(f), [2558, 9152, 1]);
  assert.deepEqual(anims(f), [746, 748]);
  ticks(4);
  assert.deepEqual(position(f), [2558, 9152, 1]);
  await click(f, 28764, 2556, 9152, "Squeeze-through");
  assert.deepEqual(position(f), [2554, 9152, 1]);
});

test("Pass dives over the pressure pad as the roof collapses", async (t) => {
  const f = actor(t, [2516, 9148, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28758, 2517, 9148, "Pass", 1);
  assert.deepEqual(position(f), [2518, 9148, 1]);
  assert.deepEqual(anims(f), [1115]);
  assert.deepEqual(sounds(f, 1379), [[1, 20]]);
  ticks(4);
  const collapse = f.calls.filter(c => c.name === "sendGraphic" && c.args[0].id === 271);
  assert.deepEqual(collapse.map(c => [c.args[0].delay ?? 0, c.args[1].getX(), c.args[1].getY()]),
    [[20, 2517, 9148], [0, 2517, 9148], [0, 2517, 9148]]);
});

test("Climb on the wall support moves hand over hand every two ticks", async (t) => {
  const f = actor(t, [2596, 9176, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28756, 2599, 9176, "Climb", 1);
  assert.deepEqual(position(f), [2597, 9176, 1]);
  ticks(3);
  assert.deepEqual(position(f), [2598, 9176, 1]);
  ticks(2);
  assert.deepEqual(position(f), [2599, 9176, 1]);
  ticks(10);
  assert.deepEqual(position(f), [2603, 9176, 1]);
  assert.deepEqual(anims(f), [1121, 1122, 1122, 1122, 1122, 1124]);
  assert.deepEqual([2450, 2459, 2460].map(id => sounds(f, id).length), [1, 4, 1]);
  assert.equal(f.player.getSkillAnimation(), -1);
});

test("Walk-across on the rocky ledge side-steps first, then a tile every two ticks", async (t) => {
  const f = actor(t, [2515, 9135, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28757, 2516, 9135, "Walk-across", 2);
  assert.deepEqual(anims(f), [753]);
  assert.deepEqual(position(f), [2516, 9135, 1]);
  ticks(2);
  assert.deepEqual(position(f), [2517, 9135, 1]);
  ticks(10);
  assert.deepEqual(position(f), [2520, 9135, 1]);
  assert.deepEqual(sounds(f, 2451), [[3, 10], [2, 0], [2, 0], [2, 0], [2, 0]]);
});

test("Walk-on on the log moves a tile every two ticks with the creak", async (t) => {
  const f = actor(t, [2560, 9156, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28763, 2561, 9156, "Walk-on", 2);
  assert.deepEqual(position(f), [2561, 9156, 1]);
  ticks(2);
  assert.deepEqual(position(f), [2562, 9156, 1]);
  ticks(14);
  assert.deepEqual(position(f), [2567, 9156, 1]);
  assert.equal(sounds(f, 2470).length, 7);
});

test("Jump-on lands on the pillar with the spot jump on the click's tick", async (t) => {
  const f = actor(t, [2529, 9140, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28759, 2530, 9140, "Jump-on", 1);
  assert.deepEqual(position(f), [2530, 9140, 1]);
  assert.deepEqual(anims(f), [741]);
  assert.deepEqual(sounds(f, 2462), [[1, 15]]);
});

const agilityXp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.AGILITY);

const BUSY = 12393;

/** Clicks, then plays `count` ticks one at a time: the ticks (1 is the click's) on which the player moved and was paid. */
async function crossing(f, [id, x, y, action], count) {
  const moved = [], paid = [], busy = [];
  let at = position(f).join(), xp = agilityXp(f);
  for (let tick = 1; tick <= count; tick++) {
    if (tick === 1) await click(f, id, x, y, action, 1);
    else ticks(1);
    if (position(f).join() !== at) moved.push(tick);
    if (agilityXp(f) !== xp) paid.push([tick, agilityXp(f) - xp]);
    at = position(f).join();
    xp = agilityXp(f);
    for (const { args } of f.calls.splice(0).filter((c) => c.name === "sendVarbit" && c.args[0] === BUSY)) busy.push([tick, args[1]]);
  }
  return { last: moved.at(-1), paid, busy };
}

// rsprox 241/900138: 5 XP as the player is let go, or a tick before that on the pad. [name, start, click, ticks from the last move to the XP]
for (const [name, at, option, after] of [
  ["wall support", [2596, 9176, 1], [28756, 2599, 9176, "Climb"], 2], // ticks 16-18
  ["rocky ledge", [2515, 9135, 1], [28757, 2516, 9135, "Walk-across"], 2], // tick 34, with the last scrape
  ["pillar", [2529, 9140, 1], [28759, 2530, 9140, "Jump-on"], 2], // ticks 42-44
  ["pressure pad", [2516, 9148, 1], [28758, 2517, 9148, "Pass"], 1], // ticks 105-106
  ["log", [2560, 9156, 1], [28763, 2561, 9156, "Walk-on"], 2], // tick 138, a tick after the last creak
]) {
  test(`crossing the ${name} gives 5 Agility experience once, ${after} tick(s) after the last move`, async (t) => {
    const f = actor(t, at);
    t.mock.method(Math, "random", () => 0.5);
    const { last, paid, busy } = await crossing(f, option, 24);
    assert.deepEqual(paid, [[last + after, 5]]);
    // BUSY goes on once and off as the player is let go: with the experience, or a tick after it on the pad.
    assert.deepEqual(busy.map(([, value]) => value), [1, 0]);
    assert.equal(busy[1][0], last + 2);
  });
}

test("the squeeze gives no Agility experience, and is busy from its start to a tick after the far side", async (t) => {
  const f = actor(t, [2554, 9152, 1]);
  t.mock.method(Math, "random", () => 0.5);
  const { last, paid, busy } = await crossing(f, [28764, 2555, 9152, "Squeeze-through"], 8);
  assert.deepEqual(paid, []);
  assert.deepEqual(busy, [[last - 1, 1], [last + 1, 0]]); // ticks 116-118
  assert.deepEqual(position(f), [2558, 9152, 1]);
});

test("a failed crossing gives no Agility experience", async (t) => {
  const f = actor(t, [2516, 9148, 1]);
  t.mock.method(Math, "random", () => 0.001);
  assert.deepEqual((await crossing(f, [28758, 2517, 9148, "Pass"], 8)).paid, []);
  assert.deepEqual(position(f), [2319, 9147, 1]);
});

test("each jump from pillar to pillar pays, and stepping off one does not", async (t) => {
  const f = actor(t, [2529, 9140, 1]);
  t.mock.method(Math, "random", () => 0.5);
  const start = agilityXp(f);
  await click(f, 28759, 2530, 9140, "Jump-on", 4);
  await click(f, 28759, 2531, 9140, "Jump-on", 4);
  assert.deepEqual(position(f), [2531, 9140, 1]);
  assert.equal(agilityXp(f) - start, 10);
  await click(f, 28759, 2530, 9140, "Jump-on", 4);
  assert.equal(agilityXp(f) - start, 15);
  await input(f, { type: "move", worldX: 2529, worldY: 9140, modifierFlags: 0, run: false }, 6);
  assert.deepEqual(position(f), [2529, 9140, 1]);
  assert.equal(agilityXp(f) - start, 15);
});

/**
 * Plays `count` ticks from a jump onto the pillar at 2530 on tick 1, and does `at[tick]` before each later tick is
 * processed (`jump` clicks the other pillar, `walk` steps off). In the recording (rsprox 241/900138) the experience
 * tick is the jump's third: its click, logged that tick, is handled by the server on the next, so here it is made on tick 4.
 */
async function pillarTimeline(t, at, count, start = [2529, 9140, 1]) {
  const f = actor(t, start);
  t.mock.method(Math, "random", () => 0.5);
  const jumps = [], steps = [], paid = [];
  let tile = position(f).join(), xp = agilityXp(f);
  for (let tick = 1; tick <= count; tick++) {
    const first = tick === 1 ? "jump" : at[tick];
    const x = position(f)[0];
    if (first === "jump") await click(f, 28759, x === 2530 ? 2531 : 2530, 9140, "Jump-on", 1);
    else if (first === "walk") await input(f, { type: "move", worldX: x - 1, worldY: 9140, modifierFlags: 0, run: false }, 1);
    else ticks(1);
    if (position(f).join() !== tile) (first === "walk" ? steps : jumps).push(tick);
    if (agilityXp(f) !== xp) paid.push([tick, agilityXp(f) - xp]);
    tile = position(f).join();
    xp = agilityXp(f);
  }
  return { f, jumps, steps, paid };
}

// rsprox 241/900138 ticks 42-62 and 73-97: the jumps are 4 ticks apart however early the next click comes.
test("clicking the next pillar on every free tick jumps every 4 ticks and pays once per jump", async (t) => {
  const every = Object.fromEntries(Array.from({ length: 26 }, (_, i) => [i + 2, "jump"]));
  const { jumps, paid } = await pillarTimeline(t, every, 26);
  assert.deepEqual(jumps, [1, 5, 9, 13, 17, 21, 25]);
  assert.deepEqual(paid.map(([tick]) => tick), [3, 7, 11, 15, 19, 23]);
  assert.ok(paid.every(([, gained]) => gained === 5));
});

// Recorded: the click logged on the experience tick (56) jumped on 58, as one a tick later (45 -> 46 after 44) does.
for (const [name, click] of [["on the experience tick", 4], ["a tick later", 5]]) {
  test(`one click on the next pillar ${name} jumps on the 4th tick after the last jump`, async (t) => {
    const { jumps, paid } = await pillarTimeline(t, { [click]: "jump" }, 12);
    assert.deepEqual(jumps, [1, 5]);
    assert.deepEqual(paid, [[3, 5], [7, 5]]);
  });
}

test("a walk off the pillar clicked on the experience tick steps on the next tick, as recorded", async (t) => {
  const { jumps, steps, paid } = await pillarTimeline(t, { 4: "walk" }, 8);
  assert.deepEqual(jumps, [1]);
  assert.deepEqual(steps, [4]);
  assert.deepEqual(paid, [[3, 5]]);
});

test("the first jump from the ledge is not delayed", async (t) => {
  const f = actor(t, [2515, 9135, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28757, 2516, 9135, "Walk-across", 14);
  assert.deepEqual(position(f), [2520, 9135, 1]);
  await input(f, { type: "move", worldX: 2529, worldY: 9140, modifierFlags: 0, run: true }, 8);
  assert.deepEqual(position(f), [2529, 9140, 1]);
  const before = agilityXp(f);
  await click(f, 28759, 2530, 9140, "Jump-on", 1);
  assert.deepEqual(position(f), [2530, 9140, 1]);
  ticks(2);
  assert.equal(agilityXp(f) - before, 5);
});

test("a teleport while the next jump waits cancels it", async (t) => {
  const f = actor(t, [2529, 9140, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28759, 2530, 9140, "Jump-on", 3);
  const start = agilityXp(f);
  await click(f, 28759, 2531, 9140, "Jump-on", 1); // on tick 4: waits for tick 5
  assert.deepEqual(position(f), [2530, 9140, 1]);
  f.player.moveTo(new h.core.Location(2529, 9140, 1));
  ticks(8);
  assert.deepEqual(position(f), [2529, 9140, 1]);
  assert.equal(agilityXp(f), start);
});

test("a logout while the next jump waits lands on that pillar and pays once", async (t) => {
  const f = actor(t, [2529, 9140, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28759, 2530, 9140, "Jump-on", 3);
  const start = agilityXp(f);
  await click(f, 28759, 2531, 9140, "Jump-on", 1); // on tick 4: waits for tick 5
  require("../plugins/skills/agility/ObstacleRunner.Agility").completeNow(f.player);
  assert.deepEqual(position(f), [2531, 9140, 1]);
  ticks(8);
  assert.deepEqual(position(f), [2531, 9140, 1]);
  assert.equal(agilityXp(f) - start, 5);
});
test("the jump's pose is not cut off as the player is let go", async (t) => {
  const f = actor(t, [2529, 9140, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28759, 2530, 9140, "Jump-on", 6);
  assert.deepEqual(f.animations.map(a => a.id), [741]);
});

test("the wall support's last pose is not cut off as the player is let go", async (t) => {
  const f = actor(t, [2596, 9176, 1]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28756, 2599, 9176, "Climb", 20);
  assert.deepEqual(position(f), [2603, 9176, 1]);
  assert.deepEqual(f.animations.map(a => a.id), [1121, 1122, 1122, 1122, 1122, 1124]);
});

test("a logout on the ledge lands on the far bank and pays once", async (t) => {
  const f = actor(t, [2515, 9135, 1]);
  t.mock.method(Math, "random", () => 0.5);
  const start = agilityXp(f);
  await click(f, 28757, 2516, 9135, "Walk-across", 4);
  assert.equal(agilityXp(f) - start, 0);
  require("../plugins/skills/agility/ObstacleRunner.Agility").completeNow(f.player);
  assert.deepEqual(position(f), [2520, 9135, 1]);
  ticks(12);
  assert.equal(agilityXp(f) - start, 5);
});

test("a second Unlock adds no second open chest, and the open chest leaves with its unlocker", async (t) => {
  const f = actor(t, [2652, 9163, 1]);
  const owned = () => h.core.World.getObjects().filter(o => o.getOwner?.() === f.player);
  await click(f, 28792, 2653, 9163, "Unlock");
  await click(f, 28792, 2653, 9163, "Unlock");
  assert.deepEqual(owned().map(o => o.getId()), [28793]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(owned(), []);
});

test("the wrong fork always drops the same player, but the other branch can be crossed", async (t) => {
  const f = actor(t, [2516, 9148, 1]);
  const other = actor(t, [2516, 9148, 1]);
  let roll = 0.25;
  t.mock.method(Math, "random", () => roll);
  for (let i = 0; i < 2; i++) {
    await click(f, 28758, 2517, 9148, "Pass");
    assert.deepEqual(position(f), [2319, 9147, 1]);
    assert.equal(said(f).filter(m => m.text === WRONG_ROUTE).length, i + 1);
    roll = 0.75;
    await click(f, 28775, 2316, 9159, "Climb-up", 25);
    if (!i) {
      f.player.moveTo(new h.core.Location(2516, 9148, 1));
      ticks(2);
    }
  }
  f.player.moveTo(new h.core.Location(2513, 9142, 1));
  ticks(2);
  await click(f, 28756, 2513, 9140, "Climb", 15);
  assert.deepEqual(position(f), [2513, 9137, 1]);
  await click(other, 28758, 2517, 9148, "Pass");
  assert.deepEqual(position(other), [2518, 9148, 1]);
  assert.ok(!said(other).some(m => m.text === WRONG_ROUTE));
});

test("passing hole 2 on the far side of the path updates the fall and rope return", async (t) => {
  const f = actor(t, [2508, 9160, 1]);
  f.player.moveTo(new h.core.Location(2574, 9164, 1));
  ticks(2);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, 28758, 2574, 9165, "Pass");
  assert.deepEqual(position(f), [2574, 9166, 1]);
  await input(f, { type: "move", worldX: 2576, worldY: 9168, run: true });
  assert.deepEqual(position(f), [2384, 9169, 1]);
  assert.ok(!said(f).some(m => m.text === WRONG_ROUTE));
  await click(f, 28775, 2378, 9168, "Climb-up", 20);
  assert.deepEqual(position(f), [2572, 9168, 1]);
});

test("crossing the bronze door without visiting the hole sends a failed vine back to hole 3", async (t) => {
  const f = actor(t, [2572, 9168, 1], [h.core.ItemIdentifiers.BRONZE_KEY_4]);
  f.player.moveTo(new h.core.Location(2611, 9195, 1));
  ticks(2);
  await click(f, 28794, 2610, 9195, "Open");
  t.mock.method(Math, "random", () => 0.001);
  await click(f, 28755, 2605, 9195, "Walk on", 12);
  assert.deepEqual(position(f), [2414, 9193, 1]);
  assert.ok(!said(f).some(m => m.text === WRONG_ROUTE));
  await click(f, 28775, 2414, 9188, "Climb-up", 20);
  assert.deepEqual(position(f), [2607, 9189, 1]);
});

test("a failed squeeze back from the northern corridor returns an agility route player to hole 3", async (t) => {
  const f = actor(t, [2589, 9251, 1]);
  let roll = 0.5; // the squeeze at 2589,9252 is the open way of the three
  t.mock.method(Math, "random", () => roll);
  await click(f, 28764, 2589, 9252, "Squeeze-through", 12);
  assert.deepEqual(position(f), [2589, 9254, 1]);
  f.player.moveTo(new h.core.Location(2595, 9265, 1));
  ticks(2);
  await click(f, 28764, 2595, 9266, "Squeeze-through");
  assert.deepEqual(position(f), [2595, 9268, 1], "in the corridor");
  roll = 0.001;
  await click(f, 28764, 2595, 9267, "Squeeze-through");
  assert.deepEqual(position(f), [2414, 9193, 1]);
  await click(f, 28775, 2414, 9188, "Climb-up", 20);
  assert.deepEqual(position(f), [2607, 9189, 1]);
});

test("a player of the tank route, who came past hole 4, returns to it", async (t) => {
  const f = actor(t, [2607, 9270, 1]); // in hole 4's pocket
  f.player.moveTo(new h.core.Location(2595, 9268, 1));
  ticks(2);
  t.mock.method(Math, "random", () => 0.001);
  await click(f, 28764, 2595, 9267, "Squeeze-through");
  assert.deepEqual(position(f), [2416, 9271, 1]);
  await click(f, 28775, 2415, 9267, "Climb-up", 20);
  assert.deepEqual(position(f), [2607, 9269, 1]);
});

// The hole passed last decides where a failed squeeze out of the northern corridor returns (Wiki: "the last hole they
// passed"): hole 3's room, reached by its rope, and hole 4's pocket, reached by its rope, set it as the player stands there.
const LAST_HOLE = "monkey-madness-ii:last-hole";
async function passHole(f, hole) {
  const [at, rope, lands] = hole === 3 ? [[2414, 9193], [2414, 9188], [2607, 9189]] : [[2416, 9271], [2415, 9267], [2607, 9269]];
  f.player.moveTo(new h.core.Location(at[0], at[1], 1));
  ticks(2);
  await click(f, 28775, rope[0], rope[1], "Climb-up", 20);
  assert.deepEqual(position(f), [lands[0], lands[1], 1]);
  ticks(2);
  assert.equal(f.player.getAttribute(LAST_HOLE), hole);
}
/** The squeeze at 2595,9267 fails from the corridor; where the player lands. */
async function failSqueeze(t, f, route) {
  if (route !== undefined) f.player.setAttribute("monkey-madness-ii:agility-route", route);
  f.player.moveTo(new h.core.Location(2595, 9268, 1));
  ticks(2);
  const roll = t.mock.method(Math, "random", () => 0.001);
  await click(f, 28764, 2595, 9267, "Squeeze-through");
  roll.mock.restore();
  return position(f);
}
const HOLE_3_LANDING = [2414, 9193, 1], HOLE_4_LANDING = [2416, 9271, 1];

test("the last hole passed decides the return: Agility route only, tank route only, an old save", async (t) => {
  const agility = actor(t, [2607, 9189, 1]);
  await passHole(agility, 3);
  assert.deepEqual(await failSqueeze(t, agility, { northFloor: 1 }), HOLE_3_LANDING);
  const tank = actor(t, [2607, 9189, 1]);
  await passHole(tank, 4);
  assert.deepEqual(await failSqueeze(t, tank), HOLE_4_LANDING);
  const old = actor(t, [2589, 9251, 1]);
  assert.equal(old.player.getAttribute(LAST_HOLE) ?? 0, 0, "no record");
  assert.deepEqual(await failSqueeze(t, old, { northFloor: 1 }), HOLE_3_LANDING, "a save with only northFloor");
  const neither = actor(t, [2589, 9251, 1]);
  assert.deepEqual(await failSqueeze(t, neither, null), HOLE_4_LANDING, "no route, no record");
});

test("hole 4 passed after hole 3 returns to hole 4, and hole 3 passed after hole 4 returns to hole 3", async (t) => {
  const f = actor(t, [2607, 9189, 1]);
  await passHole(f, 3);
  await passHole(f, 4);
  assert.deepEqual(await failSqueeze(t, f, { northFloor: 1 }), HOLE_4_LANDING);
  await click(f, 28775, 2415, 9267, "Climb-up", 20);
  await passHole(f, 3);
  assert.deepEqual(await failSqueeze(t, f), HOLE_3_LANDING, "also without a recorded branch");
});

test("crossing the last fork both ways after hole 4 still returns to hole 4", async (t) => {
  const f = actor(t, [2589, 9251, 1]);
  f.player.setAttribute("monkey-madness-ii:agility-route", { northFloor: 1 });
  await passHole(f, 4);
  f.player.moveTo(new h.core.Location(2589, 9254, 1));
  ticks(2);
  t.mock.method(Math, "random", () => 0.5); // the squeeze at 2589,9252 is the open way of the three
  await click(f, 28764, 2589, 9252, "Squeeze-through", 12);
  assert.deepEqual(position(f), [2589, 9251, 1]);
  await click(f, 28764, 2589, 9252, "Squeeze-through", 12);
  assert.deepEqual(position(f), [2589, 9254, 1]);
  assert.equal(f.player.getAttribute(LAST_HOLE), 4, "the fork changes nothing");
  mock.restoreAll();
  assert.deepEqual(await failSqueeze(t, f), HOLE_4_LANDING);
});
// Hole 4 is the one hole a player can walk past, so once it was passed it is the last hole passed for every fall in hole
// 3's section and in the corridor, not only the squeeze out of the corridor (Wiki: "the last hole they passed").
const CROSSINGS_AFTER_THE_FORK = [
  ["the squeeze going north", [2595, 9265], (O) => [28764, 2595, 9266, "Squeeze-through"]],
  ["the gap", [2599, 9261], (O) => [O.GAP_43, 2600, 9261, "Jump-across"]],
  ["a pillar", [2600, 9261], (O) => [O.PILLAR_64, 2602, 9261, "Jump-on"]],
];
for (const [start, at, landing] of [
  ["hole 4 passed", [2607, 9270, 1], HOLE_4_LANDING],
  ["hole 3 passed", [2607, 9189, 1], HOLE_3_LANDING],
  ["no hole recorded", [2589, 9254, 1], HOLE_3_LANDING],
]) {
  test(`after the fork with ${start}, a failed crossing returns to hole ${landing === HOLE_4_LANDING ? 4 : 3}`, async (t) => {
    for (const [name, from, click_] of CROSSINGS_AFTER_THE_FORK) {
      const f = actor(t, at);
      f.player.moveTo(new h.core.Location(from[0], from[1], 1));
      ticks(2);
      const [id, x, y, action] = click_(h.core.ObjectIdentifiers);
      const roll = t.mock.method(Math, "random", () => 0.001);
      await click(f, id, x, y, action, 12);
      roll.mock.restore();
      assert.deepEqual(position(f), landing, name);
    }
  });
}

test("back at the entrance the last visit's hole no longer applies", async (t) => {
  const f = actor(t, [2607, 9270, 1]);
  assert.equal(f.player.getAttribute(LAST_HOLE), 4);
  f.player.moveTo(new h.core.Location(2515, 9173, 1)); // the way back to the entrance, also the shortcut's
  ticks(2);
  assert.equal(f.player.getAttribute(LAST_HOLE) ?? 0, 0);
  f.player.moveTo(new h.core.Location(2579, 9194, 1)); // before hole 3's room
  ticks(2);
  assert.equal(f.player.getAttribute(LAST_HOLE) ?? 0, 0, "nothing before the room is passed");
});
test("both reachable first pillars share the route opposite the final ledge", async (t) => {
  const f = actor(t, [2554, 9257, 1]);
  t.mock.method(Math, "random", () => 0.25);
  for (const y of [9256, 9255]) {
    await click(f, 28759, 2554, y, "Jump-on");
    assert.deepEqual(position(f), [2368, 9263, 1]);
    f.player.moveTo(new h.core.Location(2554, 9257, 1));
    ticks(2);
  }
  assert.equal(said(f).filter(m => m.text === WRONG_ROUTE).length, 2);
  await click(f, 28757, 2549, 9258, "Walk-across", 24);
  assert.deepEqual(position(f), [2545, 9258, 1]);
});

test("the final approach returns to hole 5 after passing hole 4", async (t) => {
  const f = actor(t, [2607, 9269, 1]);
  f.player.moveTo(new h.core.Location(2547, 9231, 1));
  ticks(2);
  await input(f, { type: "move", worldX: 2547, worldY: 9230, run: false });
  assert.deepEqual(position(f), [2368, 9263, 1]);
  await click(f, 28775, 2363, 9264, "Climb-up", 20);
  assert.deepEqual(position(f), [2555, 9264, 1]);
});

for (const [x, y, inside] of [[2531, 9227, [2531, 9224, 1]], [2548, 9225, [2543, 9221, 1]]]) {
  test(`Enter at ${x},${y} places the player inside and starts combat after Kruk's dialogue`, async (t) => {
    const f = actor(t, [x, y + 1, 1]);
    await click(f, 28684, x, y, "Enter", 3);
    assert.deepEqual(position(f), inside);
    assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
    const kruk = [...h.core.World.getNpcs()].find(n => n?.getId() === 6805 && n.getOwner() === f.player);
    assert.ok(kruk);
    assert.equal(h.shown(f)?.text, "Stop right there, Kruk!");
    for (let line = 0; line < 3; line++) {
      assert.ok(kruk.getCombat().getTarget() !== f.player);
      await h.continueLine(f);
    }
    assert.equal(h.shown(f), null);
    assert.ok(kruk.getCombat().getTarget() === f.player);
    const clickType = kruk.getCurrentDefinition(f.player).getActions().indexOf("Attack") + 1;
    assert.ok(clickType > 0);
    await input(f, { type: "npc_option", index: kruk.getIndex(), clickType }, 15);
    assert.ok(f.player.getLocation().getDistance(kruk.getLocation()) <= 3);
    assert.ok(f.player.getCombat().getTarget() === kruk);
    assert.equal(h.stage(f), 65);
  });
}

const krukOf = (f) => [...h.core.World.getNpcs()].find(n => n?.getId() === 6805
  && n.isRegistered() && n.getOwner()?.getUsername() === f.player.getUsername());

for (const [[ex, ey], outside, [x, y], inside] of [
  [[2531, 9225], [2531, 9228, 1], [2531, 9227], [2531, 9224, 1]],
  [[2543, 9222], [2548, 9226, 1], [2548, 9225], [2543, 9221, 1]],
  [[2517, 9210], [2515, 9210, 1], [2516, 9210], [2518, 9210, 1]],
]) {
  test(`Exit at ${ex},${ey} ends the fight outside, and Enter brings back a fresh Kruk`, async (t) => {
    const f = actor(t, [2531, 9228, 1]);
    await click(f, 28684, 2531, 9227, "Enter", 3);
    const first = krukOf(f);
    assert.ok(first);
    for (let line = 0; line < 3; line++) await h.continueLine(f);
    first.setHitpoints(50);
    f.player.moveTo(new h.core.Location(...inside));
    ticks(1);
    await click(f, 28685, ex, ey, "Exit", 6);
    assert.deepEqual(position(f), outside);
    assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
    assert.ok(!krukOf(f));
    await click(f, 28684, x, y, "Enter", 3);
    assert.deepEqual(position(f), inside);
    assert.ok(krukOf(f) && krukOf(f) !== first);
    assert.equal(krukOf(f).getHitpoints(), 210);
    assert.equal(h.shown(f)?.text, "Stop right there, Kruk!");
  });
}

test("logging in inside the arena, leaving and entering again brings Kruk back", async (t) => {
  const before = actor(t, [2531, 9228, 1]);
  await click(before, 28684, 2531, 9227, "Enter", 3);
  assert.ok(krukOf(before));
  const at = position(before);
  before.player.onLogout();
  ticks(2);
  assert.ok(!krukOf(before));
  // The next session starts on the saved tile without going through Enter.
  const f = actor(t, at);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.ok(!krukOf(f));
  await click(f, 28685, 2531, 9225, "Exit", 6);
  assert.deepEqual(position(f), [2531, 9228, 1]);
  await click(f, 28684, 2531, 9227, "Enter", 3);
  assert.ok(krukOf(f));
});

test("the rope west of the arena climbs out into Marim", async (t) => {
  const f = actor(t, [2515, 9210, 1], [], 66);
  await click(f, 28775, 2513, 9206, "Climb-up", 15);
  assert.deepEqual(position(f), [2754, 2799, 0]);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
});

test("a player who lost the paw can enter again without Kruk and take another", async (t) => {
  const f = actor(t, [2531, 9228, 1], [], 66);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await click(f, 28684, 2531, 9227, "Enter", 3);
  assert.deepEqual(position(f), [2531, 9224, 1]);
  assert.ok(!krukOf(f));
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getPacketSender().getVarbit(5027), 45, "the client shows the lair's own remains, 28811");
  await click(f, 28811, 2535, 9210, "Take-remains", 20);
  assert.equal(f.player.getInventory().getAmount(19523), 1);
});

const ownNpcs = (f, id) => [...h.core.World.getNpcs()].filter(n => n?.getId() === id && n.isRegistered()
  && n.getOwner()?.getUsername() === f.player.getUsername());

async function enterArena(f) {
  await click(f, 28684, 2531, 9227, "Enter", 3);
  assert.deepEqual(position(f), [2531, 9224, 1]);
  assert.equal(krukOf(f).getHitpoints(), 210);
  for (let line = 0; line < 3; line++) await h.continueLine(f);
  return krukOf(f);
}

/** The world's own logout, the save it makes, and a new Player of that name loaded from it. */
function relog(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const save = PlayerSave.fromPlayer(f.player);
  h.core.World.getRemovePlayerQueue().push(f.player);
  ticks(3);
  assert.equal(f.player.isRegistered(), false);
  const back = actor(t, position(f), [], 0);
  back.player.setUsername(f.player.getUsername());
  save.applyToPlayer(back.player);
  back.player.needsPlacement = false;
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  ticks(2);
  return back;
}

/** A blow from the player that lands on the next tick and kills. */
function lastHit(f, npc) {
  npc.setHitpoints(1);
  h.core.CombatFactory.addPendingHit(new h.core.PendingHit(f.player, npc, h.core.CombatFactory.MELEE_COMBAT,
    { delay: 1, damage: 5, rollAccuracy: false }));
}

for (const way of ["a teleport", "a death"]) {
  test(`Enter after ${way} out of the arena starts a new fight, and leaves another player's alone`, async (t) => {
    const f = actor(t, [2531, 9228, 1]), other = actor(t, [2531, 9228, 1]);
    const first = await enterArena(f), theirs = await enterArena(other);
    first.setHitpoints(50);
    theirs.setHitpoints(60);
    if (way === "a death") {
      f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 1, false);
      h.core.CombatFactory.addPendingHit(new h.core.PendingHit(first, f.player, h.core.CombatFactory.MELEE_COMBAT,
        { delay: 1, damage: 5, rollAccuracy: false }));
      ticks(12);
      assert.ok(f.player.getHitpoints() > 0);
      assert.ok(f.player.getLocation().getDistance(first.getLocation()) > 50, "the player respawned elsewhere");
    }
    f.player.moveTo(new h.core.Location(2531, 9228, 1));
    ticks(2);
    const second = await enterArena(f);
    assert.ok(second !== first);
    assert.equal(first.isRegistered(), false);
    assert.equal(ownNpcs(f, 6805).length, 1);
    assert.ok(krukOf(other) === theirs);
    assert.ok(theirs.getHitpoints() > 50 && theirs.getHitpoints() <= 60, "the same fight: they may have hit back once");
  });
}

test("entering again while Kruk is dying leaves only his remains", async (t) => {
  const f = actor(t, [2531, 9228, 1]);
  const first = await enterArena(f);
  f.player.moveTo(new h.core.Location(2531, 9224, 1));
  ticks(1);
  lastHit(f, first);
  ticks(1);
  await click(f, 28685, 2531, 9225, "Exit", 2);
  await click(f, 28684, 2531, 9227, "Enter", 1);
  assert.equal(h.stage(f), 65);
  assert.equal(ownNpcs(f, 6805).length, 1);
  ticks(12);
  assert.equal(h.stage(f), 66);
  assert.equal(ownNpcs(f, 6805).length, 0);
  assert.equal(f.player.getInventory().getAmount(19523), 1);
});

for (const { name, stage, peaceful, fighter, at, picks } of [
  { name: "Kob", stage: 72, peaceful: 7106, fighter: 7107, at: [2831, 10061, 2],
    picks: ["I know about your deal with the monkeys.", "You won't be around to crush anyone when I'm done with you.", "I accept your challenge."] },
  { name: "Keef", stage: 74, peaceful: 7104, fighter: 7105, at: [2543, 3031, 0],
    picks: ["I know about your deal with the monkeys.", "I offer to spare your life.", "I accept your challenge."] },
]) {
  test(`${name} is there to fight after a logout during his challenge, and once beaten he is not`, async (t) => {
    h.core.RegionManager.loadMapFiles(at[0], at[1]);
    const f = actor(t, [at[0], at[1] - 1, at[2]], [], stage);
    const other = actor(t, [at[0], at[1] - 1, at[2]], [], stage);
    for (const each of [f, other]) {
      const npc = h.spawn(each, peaceful, at);
      const said = await h.converse(each, () => h.talk(each, npc), picks);
      assert.equal(h.stage(each), stage + 1, said.join("\n"));
      h.core.World.getNpcs().remove(npc);
      ticks(2);
    }
    const [first] = ownNpcs(f, fighter), [theirs] = ownNpcs(other, fighter);
    assert.ok(first && theirs);
    let back = relog(t, f);
    assert.equal(first.isRegistered(), false);
    assert.ok(ownNpcs(other, fighter)[0] === theirs, "the other player's fight goes on");
    assert.equal(h.stage(back), stage + 1);
    const again = ownNpcs(back, fighter);
    assert.equal(again.length, 1);
    assert.ok(again[0].getOwner() === back.player);

    const clickType = again[0].getCurrentDefinition(back.player).getActions().indexOf("Attack") + 1;
    await input(back, { type: "npc_option", index: again[0].getIndex(), clickType }, 2);
    assert.ok(back.player.getCombat().getTarget() === again[0]);
    lastHit(back, again[0]);
    ticks(12);
    assert.equal(h.stage(back), stage + 2, `${name} is beaten`);
    back = relog(t, back);
    assert.equal(h.stage(back), stage + 2);
    assert.equal(ownNpcs(back, fighter).length, 0);
  });
}

for (const { name, id, count, stage, items, meet, at } of [
  { name: "the lab's gorillas", id: 7095, count: 3, stage: 83, items: [19525], meet: 7098, at: [2207, 5450, 0] },
  { name: "the Stronghold's gorillas", id: 7097, count: 4, stage: 140, items: [], meet: 7108, at: [2434, 3520, 0] },
]) {
  // Awowogei is the throne object (4771): logging in at these stages spawns no owned mm2_awowogei (6812) stand-in.
  test(`${name} leave with the player who logs out, and only theirs; no Awowogei stand-in is spawned`, async (t) => {
    h.core.RegionManager.loadMapFiles(at[0], at[1]);
    const players = [0, 1].map(() => actor(t, [at[0], at[1] - 1, at[2]], [], stage));
    for (const f of players) {
      for (const item of items) f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(item, 1));
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
      const npc = h.spawn(f, meet, at);
      await input(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 }, 4);
      h.core.World.getNpcs().remove(npc);
      assert.equal(ownNpcs(f, id).length, count);
      assert.equal(ownNpcs(f, 6812).length, 0);
    }
    const [f, other] = players;
    h.core.World.getRemovePlayerQueue().push(f.player);
    ticks(3);
    assert.equal(f.player.isRegistered(), false);
    assert.deepEqual([ownNpcs(f, id).length, ownNpcs(f, 6812).length], [0, 0]);
    assert.deepEqual([ownNpcs(other, id).length, ownNpcs(other, 6812).length], [count, 0]);
  });
}

test("Kruk follows a player who runs across the arena, and keeps fighting", async (t) => {
  const f = actor(t, [2531, 9228, 1]);
  const kruk = await enterArena(f);
  assert.ok(kruk.getCombat().getTarget() === f.player);
  // Runs to the far west of the arena, by the third exit: 17 tiles from where Kruk stands at first.
  await f.connection.dispatch([{ type: "move", worldX: 2518, worldY: 9210, modifierFlags: 0, run: true }]);
  for (let i = 0; i < 40; i++) {
    f.player.getSkillManager().setCurrentLevels(h.core.Skill.HITPOINTS, 99, false);
    ticks(1);
    assert.ok(kruk.getCombat().getTarget() === f.player, `Kruk let go on tick ${i + 1}`);
  }
  assert.deepEqual(position(f), [2518, 9210, 1]);
  assert.ok(kruk.getLocation().getDistance(f.player.getLocation()) <= 2, `Kruk stopped at ${kruk.getLocation()}`);
});

const KRUK_GREEGREE = 19525;
const NINJA_GREEGREE = 4025;
const KRUK_LOOK = 6804;
const RIDER = 7099; // mm2_player_gorilla
const REFUSED = "A magical force prevents you from gripping the monkeybars.";
const worn = (f) => f.player.getEquipment().getItems()[h.core.Equipment.WEAPON_SLOT]?.getId?.();
const formOf = (f) => {
  const request = { player: f.player, form: null };
  h.PM.emitCustomEvent("greegree:form", request);
  return request.form;
};

function hold(f, id) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  assert.ok(slot >= 0);
  const wear = h.core.CacheDefinitions.getItem(id).inventoryActions.indexOf("Hold");
  assert.ok(wear >= 0);
  return input(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot, itemId: id,
    buttonNum: [2, 3, 4, 6, 7][wear] }, 2);
}

async function clear(f) {
  for (let i = 0; i < 6 && h.shown(f); i++) await h.continueLine(f);
}

test("the trapdoor takes the greegree off, and it works again by the monkeybars", async (t) => {
  const f = actor(t, [2714, 2787, 0], [], 83);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.player.getInventory().adds(KRUK_GREEGREE, 1);
  await hold(f, KRUK_GREEGREE);
  assert.equal(formOf(f), "kruk");
  await click(f, 28810, 2714, 2788, "Investigate", 4);
  await h.choose(f, "Yes.");
  ticks(2);
  assert.deepEqual(position(f), [2509, 9169, 1]);
  assert.equal(formOf(f), null);
  await clear(f);
  await hold(f, KRUK_GREEGREE); // still by the entrance
  assert.equal(formOf(f), null);
  await input(f, { type: "move", worldX: 2505, worldY: 9189, modifierFlags: 0, run: true }, 20);
  assert.deepEqual(position(f), [2505, 9189, 1]);
  await click(f, 28724, 2504, 9190, "Swing across", 4);
  assert.deepEqual(position(f), [2504, 9189, 1]);
  assert.ok(said(f).some((m) => m.text === REFUSED));
  await hold(f, KRUK_GREEGREE);
  assert.equal(formOf(f), "kruk");
  await click(f, 28724, 2504, 9190, "Swing across", 22);
  assert.deepEqual(position(f), [2504, 9203, 1]);
  assert.equal(formOf(f), "kruk");
  await click(f, 28727, 2504, 9202, "Swing across", 22);
  assert.deepEqual(position(f), [2504, 9189, 1]);
  // Away from the bars it comes off again.
  await input(f, { type: "move", worldX: 2509, worldY: 9173, modifierFlags: 0, run: true }, 20);
  assert.equal(formOf(f), null);
  assert.ok(worn(f) !== KRUK_GREEGREE);
});

test("another greegree gets no grip on the monkeybars", async (t) => {
  const f = actor(t, [2504, 9189, 1], [NINJA_GREEGREE], 83);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await hold(f, NINJA_GREEGREE);
  assert.equal(formOf(f), "medium-ninja-monkey");
  await click(f, 28724, 2504, 9190, "Swing across", 22);
  assert.deepEqual(position(f), [2504, 9189, 1]);
  assert.ok(said(f).some((m) => m.text === REFUSED));
});

test("Kruk's form goes through the passage, onto the stunted gorilla and against the laboratory's gorillas", async (t) => {
  h.core.RegionManager.loadMapFiles(2207, 5450);
  h.core.RegionManager.loadMapFiles(2207, 5480);
  const f = actor(t, [2504, 9204, 1], [KRUK_GREEGREE], 83);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await hold(f, KRUK_GREEGREE);
  await click(f, 28813, 2510, 9213, "Enter", 15);
  assert.deepEqual(position(f), [2207, 5447, 0]);
  assert.equal(formOf(f), "kruk");
  h.core.World.wakeRegions();
  const [mount] = ownNpcs(f, 7098);
  assert.ok(mount);
  await click(f, 777, 2207, 5461, "Open", 20);
  await input(f, { type: "npc_option", index: mount.getIndex(), clickType: 1 }, 20);
  assert.equal(h.stage(f), 85);
  assert.equal(f.player.getNpcTransformationId(), RIDER);
  assert.equal(ownNpcs(f, 7098).length, 0);
  await clear(f);
  const gorillas = ownNpcs(f, 7095);
  assert.equal(gorillas.length, 3);
  await click(f, 12263, 2207, 5466, "Climb", 10);
  assert.deepEqual([position(f)[1], position(f)[2]], [5469, 0]);
  const clickType = gorillas[0].getCurrentDefinition(f.player).getActions().indexOf("Attack") + 1;
  await input(f, { type: "npc_option", index: gorillas[0].getIndex(), clickType }, 8);
  assert.ok(!said(f).some((m) => /attack as a monkey/.test(m.text)));
  assert.ok(f.player.getCombat().getTarget() === gorillas[0]);
  assert.ok(f.player.getLocation().getDistance(gorillas[0].getLocation()) <= 2, `player at ${position(f)}`);
  assert.ok(gorillas[0].getCombat().getTarget() === f.player, "it was hit, and fights back");
  for (const gorilla of gorillas) {
    lastHit(f, gorilla);
    ticks(8);
  }
  assert.equal(h.stage(f), 90);
  await clear(f);
  await click(f, 25369, 2210, 5480, "Use", 20);
  assert.ok(said(f).some((m) => m.text === "You dismount the stunted gorilla."));
  assert.equal(f.player.getNpcTransformationId(), KRUK_LOOK);
  // Upstairs again and out of the greegree for the sabotage.
  await click(f, 27100, 2209, 5468, "Search", 10);
  await click(f, 12263, 2207, 5466, "Climb", 20);
  assert.deepEqual([position(f)[1], position(f)[2]], [5465, 0]);
  assert.equal(h.core.EquipPacketListener.unequip(f.player, h.core.Equipment.WEAPON_SLOT), true);
  ticks(2);
  assert.equal(formOf(f), null);
  await click(f, 23117, 2207, 5488, "Tamper", 45);
  await clear(f);
  const slotOf = (id) => f.player.getInventory().getSlotForItemId(id);
  const { CHISEL, CHARGED_ONYX, DECONSTRUCTED_ONYX } = h.core.ItemIdentifiers;
  await input(f, { type: "inventory_use_on", slot: slotOf(CHISEL), itemId: CHISEL,
    target: { kind: "inventory", slot: slotOf(CHARGED_ONYX), id: CHARGED_ONYX } }, 4);
  await clear(f);
  await input(f, { type: "item_on_object", widgetId: 149 << 16, objectId: 23117, x: 2207, y: 5488,
    itemId: DECONSTRUCTED_ONYX, slot: slotOf(DECONSTRUCTED_ONYX) }, 10);
  await clear(f);
  assert.equal(h.stage(f), 95);
  await click(f, 28805, 2215, 5479, "Investigate", 25);
  await clear(f);
  assert.equal(h.stage(f), 100);
  await click(f, 28683, 2207, 5445, "Enter", 45);
  assert.deepEqual(position(f), [2510, 9212, 1]);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
});

test("the stunted gorilla leaves with a player who logs out and is there again at login", async (t) => {
  h.core.RegionManager.loadMapFiles(2207, 5450);
  const f = actor(t, [2510, 9212, 1], [], 83);
  await click(f, 28813, 2510, 9213, "Enter", 6);
  const [mount] = ownNpcs(f, 7098);
  assert.ok(mount);
  const back = relog(t, f);
  assert.equal(mount.isRegistered(), false);
  assert.equal(h.stage(back), 83);
  assert.equal(ownNpcs(back, 7098).length, 1);
});

test("after the quest the trapdoor and the passage lead to the hunter area, and its passage back", async (t) => {
  h.core.RegionManager.loadMapFiles(2910, 9120);
  const unfinished = actor(t, [2510, 9212, 1], [], 110);
  await click(unfinished, 28813, 2510, 9213, "Enter", 6);
  assert.deepEqual(position(unfinished), [2510, 9212, 1]);

  const f = actor(t, [2714, 2787, 0], [KRUK_GREEGREE], 195);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await click(f, 28810, 2714, 2788, "Investigate", 4);
  await h.choose(f, "Yes.");
  ticks(2);
  assert.deepEqual(position(f), [2509, 9169, 1]);
  await input(f, { type: "move", worldX: 2505, worldY: 9189, modifierFlags: 0, run: true }, 20);
  await hold(f, KRUK_GREEGREE);
  await click(f, 28724, 2504, 9190, "Swing across", 22);
  await click(f, 28813, 2510, 9213, "Enter", 15);
  assert.deepEqual(position(f), [2911, 9095, 0]);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
  assert.equal(formOf(f), "kruk");
  assert.equal(ownNpcs(f, 7098).length, 0);
  await click(f, 28683, 2911, 9093, "Enter", 6);
  assert.deepEqual(position(f), [2510, 9212, 1]);
});

/** In the laboratory as Kruk, upstairs; from stage 85 on the gorilla. */
async function inLab(t, stage, attributes = {}) {
  h.core.RegionManager.loadMapFiles(2207, 5450);
  h.core.RegionManager.loadMapFiles(2207, 5480);
  const f = actor(t, [2207, 5462, 0], [KRUK_GREEGREE], stage);
  f.player.setAttribute("monkey-madness-ii:lab-gorilla-ride", stage >= 85);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await hold(f, KRUK_GREEGREE);
  await clear(f);
  return f;
}
const boxed = (f, text) => JSON.stringify([f.messages, f.packets]).includes(text);
const onStairs = (f) => click(f, 12263, 2207, 5466, "Climb", 15);

test("the laboratory's stairs, holding area and passage refuse until the gorillas are beaten", async (t) => {
  const onFoot = await inLab(t, 83);
  await onStairs(onFoot);
  assert.ok(boxed(onFoot, "Those creatures will crush me in an instant"));
  assert.equal(position(onFoot)[1] <= 5465, true);

  const f = await inLab(t, 85);
  await click(f, 25369, 2213, 5464, "Use", 20);
  assert.ok(boxed(f, "It wouldn't be wise to get off whilst those creatures are still about!"));
  assert.equal(f.player.getAttribute("monkey-madness-ii:lab-gorilla-ride"), true);
  await clear(f);
  await click(f, 28683, 2207, 5445, "Enter", 45);
  assert.ok(said(f).some((m) => m.text === "You need to dismount the gorilla in a holding area first."));
  assert.ok(position(f)[1] < 5495 && position(f)[0] < 2230);
  await onStairs(f);
  assert.ok(position(f)[1] >= 5469);

  const done = await inLab(t, 90);
  await click(done, 25369, 2213, 5464, "Use", 20);
  assert.ok(said(done).some((m) => m.text === "You dismount the stunted gorilla."));
  await click(done, 28683, 2207, 5445, "Enter", 45);
  assert.deepEqual(position(done), [2510, 9212, 1]);
});

test("after a login the laboratory has only the gorillas still to beat", async (t) => {
  for (const [beaten, left] of [[0, 3], [1, 2], [2, 1]]) {
    const f = await inLab(t, 85, { "quest.monkey_madness_ii.lab-kills": beaten });
    assert.equal(ownNpcs(f, 7095).length, left);
  }
});

test("a beaten laboratory gorilla lets go of the player and walks into its cage", async (t) => {
  const f = await inLab(t, 85);
  await onStairs(f);
  h.core.World.wakeRegions();
  const [gorilla] = ownNpcs(f, 7095);
  gorilla.getCombat().attack(f.player);
  f.player.getCombat().attack(gorilla);
  lastHit(f, gorilla);
  const beaten = () => f.player.getAttribute("quest.monkey_madness_ii.lab-kills");
  for (let i = 0; i < 5 && !beaten(); i++) ticks(1);
  assert.ok(!gorilla.isDyingFunction(), "it does not die");
  assert.equal(beaten(), 1);
  assert.ok(f.player.getCombat().getTarget() === null && gorilla.getCombat().getTarget() === null, "the fight is over");
  const steps = new Set();
  let last = null;
  for (let i = 0; i < 20 && gorilla.isRegistered(); i++) {
    const at = gorilla.getLocation();
    last = [at.getX(), at.getY()];
    steps.add(last.join());
    ticks(1);
  }
  assert.ok(steps.size > 1, "it walks there");
  assert.ok(Math.max(Math.abs(last[0] - 2210), Math.abs(last[1] - 5473)) <= 1, `gone by the cage, from ${last}`);
  assert.equal(ownNpcs(f, 7095).length, 2);
});

for (const way of ["a logout", "a death", "a teleport"]) {
  test(`a gorilla on its way to the cage counts and is gone after ${way}, and the others can still be beaten`, async (t) => {
    for (const before of [0, 2]) {
      let f = await inLab(t, 85, { "quest.monkey_madness_ii.lab-kills": before });
      await onStairs(f);
      h.core.World.wakeRegions();
      const beaten = () => f.player.getAttribute("quest.monkey_madness_ii.lab-kills");
      const [gorilla, ...others] = ownNpcs(f, 7095);
      assert.equal(others.length, 2 - before);
      lastHit(f, gorilla);
      for (let i = 0; i < 5 && beaten() === before; i++) ticks(1);
      assert.equal(beaten(), before + 1);
      assert.ok(gorilla.isRegistered(), "still walking");
      if (way === "a logout") {
        f = relog(t, f);
      } else {
        if (way === "a death") {
          f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 1, false);
          h.core.CombatFactory.addPendingHit(new h.core.PendingHit(others[0] ?? f.player, f.player, h.core.CombatFactory.MELEE_COMBAT,
            { delay: 1, damage: 5, rollAccuracy: false }));
          ticks(12);
          assert.ok(f.player.getHitpoints() > 0);
          assert.ok(position(f)[1] < 5000, `respawned elsewhere: ${position(f)}`);
        }
        f.player.moveTo(new h.core.Location(2510, 9212, 1));
        ticks(2);
        await clear(f);
        await click(f, 28682, 2510, 9213, "Enter", 6);
        await clear(f);
      }
      ticks(21);
      assert.equal(beaten(), before + 1, "it still counts");
      assert.equal(gorilla.isRegistered(), false, "it is gone");
      assert.equal(h.stage(f), before === 2 ? 90 : 85);
      assert.ok(position(f)[1] >= 5441 && position(f)[1] <= 5495, `in the laboratory: ${position(f)}`);
      const left = ownNpcs(f, 7095);
      assert.equal(left.length, 2 - before);
      for (const next of left) {
        const count = beaten();
        lastHit(f, next);
        for (let i = 0; i < 5 && beaten() === count; i++) ticks(1);
        assert.equal(beaten(), count + 1);
      }
      assert.equal(h.stage(f), 90);
    }
  });
}

test("on the gorilla the player fights with its levels, and off it with their own", async (t) => {
  const { AccuracyFormulasDpsCalc: A } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
  const f = await inLab(t, 85);
  ticks(1);
  assert.equal(A.effectiveAttackLevel(f.player), 188);
  assert.equal(A.effectiveDefenseLevel(f.player), 118);
  f.player.moveTo(new h.core.Location(2504, 9204, 1));
  ticks(1);
  assert.ok(A.effectiveAttackLevel(f.player) < 120);
});

/** A player in Kruk's form beside a gorilla of the hunter area, on it unless `climb` is false. */
async function hunter(t, { climb = true } = {}) {
  h.core.RegionManager.loadMapFiles(2910, 9120);
  const f = actor(t, [2902, 9122, 0], [KRUK_GREEGREE, 1963, 1963], 195);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HUNTER, 99, false).setCurrentLevels(h.core.Skill.HUNTER, 99, false);
  f.gorilla = h.spawn(f, 7098, [2901, 9122, 0]);
  await hold(f, KRUK_GREEGREE);
  assert.equal(formOf(f), "kruk");
  if (climb) await climbOn(f);
  return f;
}
const climbOn = (f) => input(f, { type: "npc_option", index: f.gorilla.getIndex(), clickType: 1 }, 3);
const lookOf = (f) => f.player.getNpcTransformationId();
const told = (f, text) => said(f).some((m) => m.text === text);
const setTrap = (f) => click(f, 28824, 2906, 9122, "Set-trap", 12);
const bananas = (f) => f.player.getInventory().getAmount(1963);

test("a maniacal monkey trap is set from the gorilla only, and a holding area lets the player off", async (t) => {
  const f = await hunter(t, { climb: false });
  await setTrap(f);
  assert.ok(told(f, "You need to be riding a stunted demonic gorilla to set this trap."));
  assert.equal(bananas(f), 2);
  await climbOn(f);
  assert.equal(lookOf(f), RIDER);
  assert.equal(f.gorilla.isRegistered(), true);
  assert.ok(told(f, "You utilise your agile abilities and mount the gorilla."));
  await setTrap(f);
  assert.equal(bananas(f), 1);
  assert.equal(lookOf(f), RIDER);
  await click(f, 28683, 2911, 9093, "Enter", 45);
  assert.ok(told(f, "You need to dismount the gorilla in a holding area first."));
  assert.ok(position(f)[0] > 2880);
  await click(f, 25369, 2901, 9120, "Use", 45);
  assert.ok(told(f, "You dismount the stunted gorilla."));
  assert.equal(lookOf(f), KRUK_LOOK);
  assert.equal(formOf(f), "kruk");
  await click(f, 25369, 2901, 9120, "Use", 5);
  assert.ok(told(f, "You have already dismounted the gorilla."));
  await click(f, 28683, 2911, 9093, "Enter", 45);
  assert.deepEqual(position(f), [2510, 9212, 1]);
});

test("a human cannot climb on, and the ride ends with the greegree, a teleport, a death and a logout", async (t) => {
  const f = await hunter(t);
  const off = () => h.core.EquipPacketListener.unequip(f.player, h.core.Equipment.WEAPON_SLOT);
  assert.equal(lookOf(f), RIDER);
  assert.equal(off(), true);
  ticks(2);
  assert.equal(lookOf(f), -1);
  await climbOn(f);
  assert.equal(lookOf(f), -1);
  assert.ok(told(f, "You need to hold the Kruk monkey greegree to climb on the gorilla."));
  await hold(f, KRUK_GREEGREE);
  assert.equal(lookOf(f), KRUK_LOOK);

  const back = async (look, where) => {
    ticks(3);
    assert.equal(lookOf(f), look, where);
    f.player.moveTo(new h.core.Location(2902, 9122, 0));
    ticks(2);
    if (look === -1) {
      await clear(f);
      await hold(f, KRUK_GREEGREE);
    }
    assert.equal(lookOf(f), KRUK_LOOK, `${where}, and back`);
  };
  // To Ape Atoll, where the greegree keeps working, and off it.
  await climbOn(f);
  f.player.moveTo(new h.core.Location(2755, 2785, 0));
  await back(KRUK_LOOK, "Ape Atoll");
  await climbOn(f);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  await back(-1, "Lumbridge");

  await climbOn(f);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 1, false);
  f.player.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(5, h.core.HitMask.RED)]);
  ticks(14);
  assert.ok(f.player.getHitpoints() > 0 && position(f)[1] < 9000, `respawned at ${position(f)}`);
  assert.equal(lookOf(f), -1);

  const g = await hunter(t);
  assert.equal(lookOf(g), RIDER);
  const again = relog(t, g);
  assert.ok(lookOf(again) !== RIDER);
  h.PM.emitCustomEvent("greegree:refresh", { player: again.player });
  assert.ok(lookOf(again) !== RIDER);
});

test("a maniacal monkey walks to the boulder's edge and is caught, or gets away and leaves the boulder free", async (t) => {
  const f = await hunter(t);
  const [TRAP, FULL, TAIL] = [28827, 28830, 19665];
  const boulder = [2916, 9135];
  const shown = (id) => h.core.MapObjects.get(id, new h.core.Location(...boulder, 0)) != null;
  const xp = () => f.player.getSkillManager().getExperience(h.core.Skill.HUNTER);
  let roll = 0.5; // under the 89% at level 99
  t.mock.method(Math, "random", () => roll);
  // The player stands on the tile the monkey comes to, which does not stop it.
  f.player.moveTo(new h.core.Location(2916, 9134, 0));
  ticks(2);

  await click(f, 28824, ...boulder, "Set-trap", 8);
  assert.equal(shown(TRAP), true);
  await click(f, TRAP, ...boulder, "Investigate", 2);
  assert.ok(told(f, "This trap has been baited."));
  await click(f, TRAP, ...boulder, "Dismantle", 6);
  assert.equal(shown(28824), true);

  const monkey = h.spawn(f, 7212, [2915, 9133, 0]);
  await click(f, 28824, ...boulder, "Set-trap", 25);
  assert.equal(shown(FULL), true);
  const before = xp();
  await click(f, FULL, ...boulder, "Check", 6);
  assert.equal(xp() - before, 1000);
  assert.equal(f.player.getInventory().getAmount(TAIL), 1);
  assert.equal(shown(28824), true);

  roll = 0.95;
  ticks(12);
  assert.equal(monkey.isVisible(), true);
  f.player.getInventory().adds(1963, 2);
  await click(f, 28824, ...boulder, "Set-trap", 25);
  assert.equal(bananas(f), 1);
  assert.equal(shown(28824), true);
  await click(f, 28824, ...boulder, "Set-trap", 5);
  assert.equal(bananas(f), 0);
  assert.equal(shown(TRAP), true);
});
