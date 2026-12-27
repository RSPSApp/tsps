// Run after `yarn build`: node --test tests/curse-of-arrav-tunnels.test.cjs
//
// The Curse of Arrav under Trollweiss Mountain: the way in, the rubble maze, the tablets and the cellar's stairs.
// Real plugins, map and packets, and everybody walks.
//
// Sources: a rev 243 recording (ticks 9806-10437) for the layout, the messages, the timing, the varbit and the xp;
// Quest Helper 06da90f, RubbleSolverOne to Four, for a route through it; Wiki for the tablets' words.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Tunnels = require("../plugins/quests/coa/Tunnels.CurseOfArrav")._test;

const COA = 11479;
const DONE = ["defender_of_varrock", "troll_romance"];
const PICKAXE = 11920; // dragon pickaxe
const SHARK = 385;
const CAVE = 50583, CAVE_AT = [2808, 3860];
const EXIT = 50585, EXIT_AT = [2755, 10258];
const STAIRS = 50508, STAIRS_AT = [2811, 10267];
const STAIRS_DOWN = 50509, STAIRS_DOWN_AT = [2854, 3868];
const MOUNTAIN = [2807, 3862, 0];
const [ONE, TWO, THREE, COLLAPSE, FIXED, FALLEN] = [50587, 50598, 50603, 50604, 50586, 50605];
const SIDE = { N: [0, 1], E: [1, 0], S: [0, -1], W: [-1, 0] };
const SWING = "You swing your pick at the rubble.";
const CLEARED = "You manage to clear some of the rubble.";
const COLLAPSED = "You manage to clear the rubble, but doing so causes more to cave in to the east.";
const SAME_SIDE = "You have already mined this rubble as much as you can from this side.";
const IMPOSSIBLE = "This rubble does not seem possible to clear.";

/** Quest Helper's route: tile, the side it is mined from, and the loc there before it. */
const ROUTE = [
  [22, [[2764, 10266, "S", TWO], [2775, 10258, "S", ONE], [2764, 10266, "E", 50589], [2764, 10267, "S", ONE]]],
  [24, [[2766, 10279, "W", THREE], [2766, 10280, "W", ONE], [2767, 10281, "W", TWO], [2766, 10279, "N", 50602], [2766, 10278, "W", TWO],
    [2766, 10278, "S", 50590], [2766, 10279, "S", 50594], [2767, 10278, "W", ONE], [2767, 10279, "S", TWO], [2767, 10279, "W", 50589],
    [2768, 10279, "W", ONE], [2768, 10280, "S", COLLAPSE], [2768, 10281, "S", ONE], [2769, 10281, "W", TWO], [2767, 10281, "E", 50590],
    [2767, 10282, "S", ONE], [2769, 10281, "N", 50590], [2770, 10281, "W", ONE]]],
  [26, [[2787, 10267, "W", THREE], [2787, 10266, "W", COLLAPSE], [2787, 10267, "S", 50602], [2789, 10286, "W", ONE], [2789, 10285, "N", THREE],
    [2789, 10285, "W", 50599], [2789, 10283, "W", TWO], [2789, 10284, "W", COLLAPSE], [2789, 10285, "S", 50594], [2790, 10285, "W", ONE],
    [2791, 10285, "W", TWO], [2789, 10283, "N", 50590], [2790, 10283, "W", ONE], [2791, 10283, "W", TWO], [2790, 10282, "N", ONE],
    [2791, 10282, "W", COLLAPSE], [2791, 10283, "S", 50590], [2791, 10285, "S", 50590], [2792, 10285, "S", TWO], [2792, 10285, "W", 50589],
    [2793, 10285, "W", ONE]]],
  [28, [[2788, 10267, "N", TWO], [2787, 10267, "N", 50597], [2788, 10267, "W", 50588], [2803, 10264, "S", COLLAPSE], [2803, 10265, "S", TWO],
    [2803, 10267, "N", ONE], [2803, 10266, "N", THREE], [2804, 10266, "N", TWO], [2802, 10266, "W", TWO], [2801, 10265, "N", ONE],
    [2802, 10265, "W", ONE], [2803, 10265, "W", 50589], [2802, 10266, "S", 50590], [2804, 10265, "W", TWO], [2803, 10266, "S", 50599],
    [2803, 10266, "W", 50593], [2804, 10266, "W", 50588], [2804, 10265, "N", 50590], [2805, 10265, "W", ONE], [2806, 10265, "W", ONE]]],
];

before(async () => {
  h.key = "curse_of_arrav";
  h.tick = h.worldTick;
  await h.setup([[2807, 3859], [2811, 10266], [2757, 10258], [2850, 3871], [3505, 3037]], { definitions: true });
});
after(h.teardown);

const varbit = (f, id = COA) => f.player.getPacketSender().getVarbit(id);
const area = (f) => f.player.getPrivateArea();
const inCopy = (f) => area(f) != null; // compared as this: the area itself is far too large to print
/** Where the player stands, by the map's own tiles, in a copy or not. */
const where = (f) => {
  const at = f.player.getLocation(), copy = area(f);
  const source = copy?.toSource?.(at) ?? at;
  return [source.getX(), source.getY(), source.getZ()];
};
const real = (f, [x, y]) => {
  const at = area(f)?.sourceTile?.(x, y, 0);
  return at ? [at.getX(), at.getY()] : [x, y];
};
const texts = (f, from = 0) => f.messages.slice(from).map((message) => String(message.text));
const xp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.MINING);
const has = (f, id) => f.player.getInventory().getAmount(id);
const actor = (t, stage, at = MOUNTAIN, items = [PICKAXE], attributes = {}) => {
  const f = h.actor(t, { stage, at, items, attributes, done: DONE });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, 88);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.MINING, 88, false);
  return f;
};
/** The rubble standing on a tile of the player's copy. */
function rubble(f, [x, y]) {
  const [rx, ry] = real(f, [x, y]);
  return area(f)?.getObjects().find((object) => object.getLocation().getX() === rx && object.getLocation().getY() === ry)?.getId() ?? null;
}
const click = async (f, id, at, ticks = 8) => {
  const [x, y] = real(f, at);
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
  h.ticks(f, ticks);
};
/** Walks to a tile and asserts the way there is open. */
async function walk(f, [x, y]) {
  const [worldX, worldY] = real(f, [x, y]);
  // A long way round takes more than one click, as a route has only so many turns.
  for (let clicks = 0; clicks < 4 && (where(f)[0] !== x || where(f)[1] !== y); clicks++) {
    await h.dispatch(f, { type: "move", worldX, worldY, modifierFlags: 0 });
    for (let i = 0; i < 80 && f.player.getMovementQueue().size() > 0; i++) h.tick(f);
    h.tick(f);
  }
  assert.deepEqual(where(f).slice(0, 2), [x, y], "walked there");
}
/** Mines one piece from one side, until something is said about it. */
async function mine(f, [x, y], side) {
  const [dx, dy] = SIDE[side];
  await walk(f, [x + dx, y + dy]);
  const from = f.messages.length;
  await click(f, rubble(f, [x, y]), [x, y], 0);
  for (let i = 0; i < 20 && !texts(f, from).some((text) => text !== SWING); i++) h.tick(f);
  return texts(f, from);
}
async function enter(f) {
  await click(f, CAVE, CAVE_AT, 10);
  assert.ok(inCopy(f), "in a copy of the tunnels");
}
async function clear(f, stage) {
  for (const [x, y, side, id] of ROUTE.find(([at]) => at === stage)[1]) {
    assert.equal(rubble(f, [x, y]), id, `${x},${y} before it is mined from ${side}`);
    const said = await mine(f, [x, y], side);
    assert.deepEqual(said, [SWING, id === COLLAPSE ? COLLAPSED : CLEARED], `${x},${y} from ${side}`);
  }
}

test("through the maze by Quest Helper's route, each roadblock sent as it is cleared", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, 18);
  assert.equal(varbit(f), 20, "the cave is open");
  await enter(f);
  assert.deepEqual([where(f), varbit(f), h.stage(f)], [[2757, 10259, 0], 22, 22]);
  assert.equal(area(f).isMulti(f.player), true);
  const start = xp(f);
  let mined = 0;
  for (const [stage, steps] of ROUTE) {
    assert.equal(varbit(f), stage);
    await clear(f, stage);
    mined += steps.length;
  }
  assert.deepEqual([varbit(f), h.stage(f)], [30, 29], "the stairs");
  assert.equal(xp(f) - start, 12 * mined, "12 Mining xp a layer");
  assert.equal(rubble(f, [2768, 10282]), TWO, "what is off the way can be left");

  await click(f, STAIRS, STAIRS_AT, 0);
  for (let i = 0; i < 60 && area(f); i++) h.tick(f);
  h.ticks(f, 3);
  assert.deepEqual([where(f), inCopy(f), varbit(f), h.stage(f)], [[2856, 3868, 0], false, 32, 30], "in the fort, by Arrav");
});

test("the copy holds the recorded rubble, and nobody passes it unmined", async (t) => {
  const f = actor(t, 18);
  await enter(f);
  const placed = area(f).getObjects().map((object) => {
    const at = area(f).toSource(object.getLocation());
    return `${object.getId()}@${at.getX()},${at.getY()},${object.getFace()}`;
  });
  assert.equal(new Set(placed).size, placed.length);
  const count = (id) => placed.filter((entry) => entry.startsWith(`${id}@`)).length;
  assert.deepEqual([count(ONE), count(TWO), count(THREE), count(COLLAPSE), count(FIXED)], [18, 15, 4, 5, 19]);
  for (const one of ["50586@2763,10266,3", "50586@2776,10258,1", "50604@2768,10280,0", "50603@2789,10285,0", "50586@2804,10263,3"]) {
    assert.ok(placed.includes(one), one);
  }
  // The floor's free tiles from the entrance: the cellar is not among them, nor any roadblock's far end.
  const seen = new Set(), queue = [[2757, 10259]];
  while (queue.length) {
    const [x, y] = queue.pop();
    if (seen.has(`${x},${y}`)) continue;
    seen.add(`${x},${y}`);
    const from = area(f).sourceTile(x, y, 0);
    for (const [dx, dy] of Object.values(SIDE)) {
      const to = area(f).sourceTile(x + dx, y + dy, 0);
      if (h.core.RegionManager.canMovestart(from, to, 1, 1, area(f))) queue.push([x + dx, y + dy]);
    }
  }
  assert.ok(seen.size > 20, `${seen.size} tiles`);
  for (const at of ["2771,10281", "2794,10285", "2807,10265", "2811,10266"]) assert.ok(!seen.has(at), at);
});

test("one mining takes a layer off, once from each side; the swings and the clearing on their ticks", async (t) => {
  const random = t.mock.method(Math, "random", () => 0);
  const f = actor(t, 18);
  await enter(f);
  await walk(f, [2764, 10265]);
  const from = f.messages.length, xpBefore = xp(f);
  f.animations.length = 0;
  await click(f, TWO, [2764, 10266], 8);
  const [swing, cleared] = f.messages.slice(from);
  assert.deepEqual([swing.text, cleared.text, cleared.tick - swing.tick], [SWING, CLEARED, 2], "9820 to 9822");
  assert.equal(xp(f) - xpBefore, 12);
  assert.equal(rubble(f, [2764, 10266]), 50589, "mined from the south");
  assert.deepEqual(f.animations.map(({ id }) => id), [7139, -1]);

  const again = f.messages.length;
  f.animations.length = 0;
  await click(f, 50589, [2764, 10266], 6);
  assert.deepEqual(texts(f, again), [SAME_SIDE]);
  assert.ok(!f.animations.some(({ id }) => id === 7139), "without a swing");
  assert.equal(rubble(f, [2764, 10266]), 50589);

  // A first swing that misses: another one at once, and the rubble gives three ticks later.
  random.mock.mockImplementation(() => 0.99);
  await walk(f, [2775, 10257]);
  const miss = f.messages.length;
  f.animations.length = 0;
  await click(f, ONE, [2775, 10258], 10);
  const [first, second] = f.messages.slice(miss);
  assert.deepEqual([first.text, second.text, second.tick - first.tick], [SWING, CLEARED, 4]);
  assert.deepEqual(f.animations.map(({ id }) => id), [7139, 7139, -1]);
  assert.equal(rubble(f, [2775, 10258]), null);
});

test("rubble that can't be mined, and none without a pickaxe", async (t) => {
  const f = actor(t, 18);
  await enter(f);
  const before = xp(f);
  await walk(f, [2774, 10257]);
  const from = f.messages.length;
  await click(f, FIXED, [2774, 10258], 8);
  assert.deepEqual(texts(f, from), [IMPOSSIBLE]);
  assert.deepEqual([rubble(f, [2774, 10258]), xp(f)], [FIXED, before]);

  const bare = actor(t, 18, MOUNTAIN, []);
  await enter(bare);
  await walk(bare, [2775, 10257]);
  const none = bare.messages.length;
  await click(bare, ONE, [2775, 10258], 8);
  assert.match(texts(bare, none).join("|"), /^You need a pickaxe/);
  assert.equal(rubble(bare, [2775, 10258]), ONE);
});

test("the rubble that caves in to the east can't be cleared", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, 24);
  await enter(f);
  for (const [x, y, side] of ROUTE[1][1].slice(0, 12)) await mine(f, [x, y], side);
  assert.deepEqual([rubble(f, [2768, 10280]), rubble(f, [2769, 10280])], [null, FALLEN]);
  await walk(f, [2768, 10280]);
  const from = f.messages.length;
  await click(f, FALLEN, [2769, 10280], 8);
  assert.deepEqual(texts(f, from), [IMPOSSIBLE]);
  assert.equal(rubble(f, [2769, 10280]), FALLEN);
});

test("walking off, a second click and leaving stop the mining", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, 18);
  await enter(f);
  await walk(f, [2764, 10265]);
  const start = xp(f);
  await click(f, TWO, [2764, 10266], 1);
  await walk(f, [2762, 10262]);
  h.ticks(f, 8);
  assert.deepEqual([rubble(f, [2764, 10266]), xp(f)], [TWO, start]);

  await walk(f, [2764, 10265]);
  await click(f, TWO, [2764, 10266], 0);
  await click(f, TWO, [2764, 10266], 10);
  assert.deepEqual([rubble(f, [2764, 10266]), xp(f) - start], [50589, 12], "one layer for two clicks");

  await walk(f, [2775, 10257]);
  await click(f, ONE, [2775, 10258], 0);
  f.player.moveTo(new h.core.Location(3222, 3222, 0));
  h.ticks(f, 8);
  assert.deepEqual([inCopy(f), xp(f) - start, h.stage(f)], [false, 12, 22], "nothing is mined from Lumbridge");
});

test("the tablets lie in the copy and can be read", async (t) => {
  for (const { item, at, group, text } of Tunnels.TABLETS) {
    const f = actor(t, 20);
    await enter(f);
    f.player.moveTo(area(f).sourceTile(at[0], at[1], 0));
    h.ticks(f, 2);
    const [x, y] = real(f, at);
    await h.dispatch(f, { type: "ground_item_action", itemId: item, x, y, clickType: 3 });
    h.ticks(f, 4);
    assert.equal(has(f, item), 1, String(item));
    await h.dispatch(f, { type: "inventory_action", itemId: item, slot: f.player.getInventory().getSlotForItemId(item), widgetId: 149 << 16, option: "Read", optionIndex: 1 });
    h.ticks(f, 1);
    const shown = f.calls.filter((call) => call.name === "sendString" && call.args[0] === text);
    assert.deepEqual(shown.map((call) => call.args[1]), [h.core.CacheDefinitions.getComponentId(`${group}:text`)]);
    assert.equal(f.player.getInterfaceId(), h.core.CacheDefinitions.getInterfaceId(group));
    const close = h.core.CacheDefinitions.getComponentId(`${group}:close`);
    await f.connection.dispatch([{ type: "widget_action", widgetId: close, groupId: close >>> 16, childId: close & 0xffff, slot: -1, itemId: -1, buttonNum: 1 }]);
    h.ticks(f, 2);
    assert.ok(f.player.getInterfaceId() <= 0, `closed, not ${f.player.getInterfaceId()}`);
  }
});

test("coming back: the cleared roadblocks stay clear and the one at hand starts again", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, 18);
  await enter(f);
  await clear(f, 22);
  await mine(f, [2766, 10279], "W");
  assert.equal(rubble(f, [2766, 10279]), 50602);
  await click(f, EXIT, EXIT_AT, 0);
  for (let i = 0; i < 60 && area(f); i++) h.tick(f);
  h.ticks(f, 2);
  assert.deepEqual([where(f), h.stage(f), varbit(f)], [[2807, 3859, 0], 24, 24], "out on the mountain");
  await enter(f);
  assert.deepEqual([rubble(f, [2764, 10266]), rubble(f, [2764, 10267]), rubble(f, [2775, 10258])], [null, null, null]);
  assert.equal(rubble(f, [2766, 10279]), THREE);
  await walk(f, [2765, 10279]);
});

test("logging out, dying and teleporting leave the tunnels, with the stage kept", async (t) => {
  const f = actor(t, 26);
  await enter(f);
  const left = area(f);
  f.player.onLogout();
  const saved = f.player.getLocation();
  assert.deepEqual([saved.getX(), saved.getY(), left.isDestroyed(), h.stage(f)], [2807, 3859, true, 26], "saved outside the cave");

  // A server that stopped with the player inside: the save has a tile of a copy that is gone.
  const stopped = actor(t, 26, [8200, 1610, 0], [PICKAXE], { "curse-of-arrav:tunnels-exit": [2807, 3859, 0] });
  h.PM.emitPlayerLogin({ player: stopped.player, username: stopped.player.getUsername() });
  assert.deepEqual(where(stopped), [2807, 3859, 0]);

  const teleport = actor(t, 26);
  await enter(teleport);
  const copy = area(teleport);
  teleport.player.moveTo(new h.core.Location(3222, 3222, 0));
  h.ticks(teleport, 2);
  assert.deepEqual([where(teleport), inCopy(teleport), copy.isDestroyed()], [[3222, 3222, 0], false, true]);
  assert.equal(h.core.ItemOnGroundManager.ownedBy(teleport.player.getUsername()).length, 0, "the tablets went with it");

  const dead = actor(t, 26);
  await enter(dead);
  dead.player.setHitpoints(0);
  for (let i = 0; i < 30 && area(dead); i++) h.tick(dead);
  h.ticks(dead, 3);
  assert.deepEqual([inCopy(dead), h.stage(dead)], [false, 26]);
  assert.ok(where(dead)[1] < 9000, `respawned, at ${where(dead)}`);

  const leaving = actor(t, 18);
  await click(leaving, CAVE, CAVE_AT, 1);
  leaving.player.moveTo(new h.core.Location(3222, 3222, 0));
  h.ticks(leaving, 10);
  assert.deepEqual([where(leaving), h.stage(leaving)], [[3222, 3222, 0], 18], "taken away in the fade");
  assert.equal(leaving.player.getMovementQueue().isMovementBlocked(), false);
});

test("a save from before there was rubble keeps its place, and so does every later one", async (t) => {
  for (const stage of [20, 29, 30, 34, 42]) {
    const f = actor(t, stage);
    const sent = varbit(f);
    await enter(f);
    assert.deepEqual([h.stage(f), varbit(f), area(f).getObjects().length], [stage, sent, 0], `nothing left to mine at ${stage}`);
    f.player.moveTo(area(f).sourceTile(2810, 10266, 0));
    await click(f, STAIRS, STAIRS_AT, 9);
    assert.deepEqual([where(f), inCopy(f), h.stage(f)], [[2856, 3868, 0], false, Math.max(30, stage)]);
  }
  // Logged out in the cellar itself, which was the plain map then.
  const cellar = actor(t, 20, [2810, 10266, 0]);
  await click(cellar, STAIRS, STAIRS_AT, 9);
  assert.deepEqual([where(cellar), h.stage(cellar), varbit(cellar)], [[2856, 3868, 0], 30, 32]);
});

test("up and down the fort's stairs and out by the cave, during the quest and after it", async (t) => {
  for (const [stage, copy] of [[34, true], [58, false]]) {
    const f = actor(t, stage, [2856, 3868, 0]);
    await click(f, STAIRS_DOWN, STAIRS_DOWN_AT, 9);
    assert.deepEqual([where(f), inCopy(f)], [[2811, 10266, 0], copy], `down at ${stage}`);
    await walk(f, [2796, 10285]);
    await walk(f, [2772, 10281]);
    await click(f, EXIT, EXIT_AT, 0);
    for (let i = 0; i < 80 && where(f)[1] > 9000; i++) h.tick(f);
    h.ticks(f, 2);
    assert.deepEqual([where(f), inCopy(f), h.stage(f)], [[2807, 3859, 0], false, stage], `out at ${stage}`);
  }
  const done = actor(t, 58);
  await click(done, CAVE, CAVE_AT, 10);
  assert.deepEqual([where(done), inCopy(done)], [[2757, 10259, 0], false], "the plain tunnels, with their zombies");
});

test("the cave stays shut before Elias has seen the jar", async (t) => {
  for (const stage of [0, 16]) {
    const f = actor(t, stage);
    await click(f, CAVE, CAVE_AT, 10);
    assert.deepEqual([where(f)[1] < 9000, h.stage(f)], [true, stage]);
  }
});
