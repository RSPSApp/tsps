// Run after `yarn build`: node --test tests/porcine-of-interest-blockage.test.cjs
//
// Climbing over the blockage in the Sourhog's cave, as the eleven crossings of five public rsprox.com recordings
// show it (docs/quests/a-porcine-of-interest/README.md). Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const [FOUND_CAVE, HAS_GOGGLES, COMPLETE] = [3, 5, 9];
const BLOCKAGE = 40331, BLOCKAGE_AT = [3156, 9704];
const NORTH = [3157, 9705, 0], SOUTH = [3157, 9703, 0];
const BUSY = 12393;
const [CLIMB, CLIMB_DELAY, SOUND, SOUND_DELAY] = [840, 30, 2453, 40];
const DIRECTION = { north: 0, south: 2 };
const GOGGLES = 24942, VARROCK_TABLET = 8007, SOURHOG = 10436;
const VARROCK_RUNES = [[563, 1], [556, 3], [554, 1]];
let core;

before(async () => {
  h.key = "a_porcine_of_interest";
  await h.setup([[3150, 3347], NORTH, [3212, 3424]], { definitions: true });
  core = h.core;
});
after(h.teardown);

const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const busy = (f, T) => f.calls.filter(({ tick, name, args }) => name === "sendVarbit" && args[0] === BUSY && tick >= T).map(({ tick, args }) => [tick - T, args[1]]);
const free = ({ player }) => player.getMovementQueue().isMovementBlocked() === false;

function meet(t, { stage = FOUND_CAVE, from = NORTH, goggles = false, items = [] } = {}) {
  const f = h.actor(t, { stage, at: from, done: [], items });
  const { player } = f;
  if (goggles) player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(GOGGLES, 1));
  for (const skill of [core.Skill.MAGIC, core.Skill.HITPOINTS]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  f.moves = []; f.poses = [];
  const move = player.setForceMovement.bind(player);
  player.setForceMovement = (m) => {
    if (m) f.moves.push([f.tick, [m.getStart().getX(), m.getStart().getY()], [m.getStart().getX() + m.getEnd().getX(), m.getStart().getY() + m.getEnd().getY()], m.getSpeed(), m.getReverseSpeed(), m.getDirection()]);
    return move(m);
  };
  const pose = player.performAnimation.bind(player);
  player.performAnimation = (a) => { f.poses.push([f.tick, a.getId(), a.getDelay()]); return pose(a); };
  for (let i = 0; i < 10 && player.busy(); i++) h.tick(f);
  return f;
}

const click = (f) => f.connection.dispatch([{ type: "object_option", id: BLOCKAGE, x: BLOCKAGE_AT[0], y: BLOCKAGE_AT[1], clickType: 1 }]);

async function until(f, done, ticks = 6) {
  for (let i = 0; i < ticks && !done(); i++) h.tick(f);
  assert.ok(done(), "in time");
}

async function start(f) {
  await click(f);
  await until(f, () => f.moves.length > 0);
  return f.moves[0][0];
}

/** What the climb sends, all on tick T. */
function assertClimb(f, T, from, to, direction) {
  assert.deepEqual(f.moves, [[T, from.slice(0, 2), to.slice(0, 2), 30, 100, DIRECTION[direction]]]);
  assert.deepEqual(f.poses.filter(([, id]) => id === CLIMB), [[T, CLIMB, CLIMB_DELAY]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === SOUND).map(({ tick, args }) => [tick, args[2]]), [[T, SOUND_DELAY]]);
  assert.deepEqual(at(f), to);
}

// South: f63dde9689ae49f994b8686b3d13c38a t6842, 554f05c8cb2a47e583ba6ae4fca47675 t779, 657b862185944d3ca694360fa98f96e1 t562,
// c5626bac1a624b5ba2c357712bce254c t5687, 1c2f1fe142bd49ffa18ac4313701507b t5203. North: 554f05c8 t1196
for (const [direction, from, to] of [["south", NORTH, SOUTH], ["north", SOUTH, NORTH]]) {
  test(`climbing ${direction}: the slide, the sequence and the sound on one tick, and no chat line`, async (t) => {
    const f = meet(t, { from });
    const said = f.messages.length;
    const T = await start(f);
    assertClimb(f, T, from, to, direction);
    h.ticks(f, 4);
    assert.deepEqual([at(f), f.moves.length, free(f)], [to, 1, true]);
    assert.equal(f.messages.length, said);
    assert.deepEqual(busy(f, T), [[1, 1], [3, 0]]); // f63dde96 t6843 and t6845
  });
}

// f63dde96 t7191, c5626bac t6126, 554f05c8 t1130: the click on "Yes" and the climb share a tick
test("with the goggles on the warning comes first, and Yes is the climb", async (t) => {
  const f = meet(t, { stage: HAS_GOGGLES, goggles: true });
  const said = f.messages.length;
  await click(f);
  await until(f, () => h.shown(f));
  for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu");
  assert.deepEqual([at(f), f.moves], [NORTH, []]);
  await h.choose(f, h.shown(f).text.split("|").find((option) => option.startsWith("Yes")));
  assertClimb(f, f.tick, NORTH, SOUTH, "south");
  h.ticks(f, 4);
  assert.deepEqual([f.messages.slice(said).map(({ text }) => text).filter((text) => !text.startsWith(`${f.player.getUsername()}|`)), free(f), h.shown(f)], [[], true, null]);
  assert.equal([...core.World.getNpcs()].filter((npc) => npc?.getId?.() === SOURHOG && npc.getOwner?.() === f.player).length, 1);
});

test("after the quest the blockage is climbed the same way", async (t) => {
  const f = meet(t, { stage: COMPLETE });
  assertClimb(f, await start(f), NORTH, SOUTH, "south");
});

test("a second click, or a walk, during the climb starts nothing", async (t) => {
  const f = meet(t);
  await start(f);
  for (let i = 0; i < 2; i++) {
    await click(f);
    await f.connection.dispatch([{ type: "move", worldX: 3157, worldY: 9700, modifierFlags: 0, run: false }]);
    h.tick(f);
    assert.deepEqual([at(f), f.moves.length], [SOUTH, 1]);
  }
  h.ticks(f, 4);
  assert.deepEqual([at(f), f.moves.length, free(f)], [SOUTH, 1, true]);
  await f.connection.dispatch([{ type: "move", worldX: 3157, worldY: 9702, modifierFlags: 0, run: false }]);
  h.ticks(f, 2);
  assert.notDeepEqual(at(f), SOUTH);
});

test("a player taken away while the warning is up is not brought back by its Yes", async (t) => {
  const f = meet(t, { stage: HAS_GOGGLES, goggles: true });
  await click(f);
  await until(f, () => h.shown(f));
  for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  f.player.setLocation(new core.Location(3212, 3424, 0));
  await h.choose(f, h.shown(f).text.split("|").find((option) => option.startsWith("Yes")));
  h.ticks(f, 5);
  assert.deepEqual([at(f), f.moves], [[3212, 3424, 0], []]);
});

const ATTEMPTS = {
  "a teleport tablet": (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: VARROCK_TABLET, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === VARROCK_TABLET), option: "Break", optionIndex: 1 }]),
  "a teleport spell": (f) => {
    const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
  },
  "a move by anything else": (f) => f.player.moveTo(new core.Location(3212, 3424, 0)),
  "cancelled tasks": (f) => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); },
  "a logout": (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); core.TaskManager.cancelTasks(f.player); },
  "a death": (f) => f.player.setHitpoints(0),
};
for (const [name, attempt] of Object.entries(ATTEMPTS)) {
  test(`${name} during the climb leaves the player off the blockage and free`, async (t) => {
    const f = meet(t, { items: [VARROCK_TABLET] });
    for (const [id, amount] of VARROCK_RUNES) f.player.getInventory().add(new core.Item(id, amount), false);
    await start(f);
    h.tick(f);
    await attempt(f);
    h.ticks(f, 14);
    assert.notEqual(at(f)[1], BLOCKAGE_AT[1]);
    assert.deepEqual([f.moves.length, free(f)], [1, true]);
    assert.equal(busy(f, f.moves[0][0]).at(-1)[1], 0);
    if (name === "a move by anything else") assert.deepEqual(at(f), [3212, 3424, 0]);
  });
}
