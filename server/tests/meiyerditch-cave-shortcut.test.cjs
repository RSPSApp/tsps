// Run after `yarn build`: node --test tests/meiyerditch-cave-shortcut.test.cjs
//
// The 93 Agility caves between the tunnel under The Hollows and the Meiyerditch Laboratories, as recorded (rsprox 1632
// ticks 133-152 and 1636 ticks 4739-4760, rev 226, members world). Real plugins, player, cache and map; the caves are
// clicked with object_option packets. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.tick = h.worldTick; // the timings below count from the tick the player arrives on

const FADE_UID = (161 << 16) | 1, FADE = 174;
const BOX_TEXT = (229 << 16) | 3, BOX_CONTINUE = (229 << 16) | 4;
const CLEARED = "meiyerditch-lab:cave-wall-unlocked", CLEARED_VARBIT = 13719;
const TUNNEL = [43759, [3500, 9803], [3500, 9804, 0]];
const WALL = [43840, [3535, 9768], [3536, 9768, 0]];
const EAST = [43762, [3540, 9772], [3539, 9772, 0]];
const DEAD_END = [
  "You nimbly enter the tunnel...", "and continue down it for some time.",
  "You reach a dead end...", "and make your way back up the tunnel.",
];
const LINE = "That's strange, I wonder where this leads? Perhaps I can clear it from the other side.";

before(async () => {
  h.key = "darkness_of_hallowvale";
  await h.setup([[3500, 9803], [3535, 9768], [3543, 9772]], { definitions: true });
});
after(() => h.teardown());

function actor(t, at, { agility = 99, cleared = false, quest = true } = {}) {
  const f = h.actor(t, { at, stage: quest ? h.quest().completionValue : 0, attributes: { [CLEARED]: cleared } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, agility);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, agility, false);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); // sends the wall's saved varbit
  h.ticks(f, 3);
  const sender = f.player.getPacketSender(), close = sender.closeSubInterface;
  sender.closeSubInterface = function (...args) { // the harness doesn't record it
    f.calls.push({ tick: f.tick, name: "closeSubInterface", args });
    return close.apply(this, args);
  };
  const face = f.player.setPositionToFace;
  f.player.setPositionToFace = function (at) {
    if (at) f.faced.push({ tick: f.tick, at: [at.getX(), at.getY()] });
    return face.call(this, at);
  };
  f.faced = [];
  f.calls.length = f.animations.length = f.messages.length = f.said.length = 0;
  return f;
}
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const click = (f, [id, [x, y]]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const busy = (f) => f.player.getAttribute("agility.obstacle") != null;
const fades = (calls) => calls.filter((c) => c.name === "sendSubInterface" && c.args[0] === FADE_UID && c.args[1] === FADE)
  .map((c) => c.args[3].postScripts[0].args);
const strings = (calls, uid) => calls.filter((c) => c.name === "sendString" && c.args[1] === uid).map((c) => c.args[0]);

/** Clicks from a few tiles away; then what each tick sent, by ticks from the player's arrival on `stand`. */
async function fromArrival(f, cave, count) {
  await click(f, cave);
  for (let i = 0; String(tile(f)) !== String(cave[2]); i++) {
    assert.ok(i < 20, `never reached ${cave[2]}`);
    h.tick(f);
  }
  const arrived = f.tick, tiles = { 0: tile(f) };
  for (let i = 1; i <= count; i++) { h.tick(f); tiles[i] = tile(f); }
  const at = (list, n) => list.filter((entry) => entry.tick === arrived + n);
  return { tiles, calls: (n) => at(f.calls, n), animations: (n) => at(f.animations, n).map((a) => a.id),
    faced: (n) => at(f.faced, n).at(-1)?.at };
}

test("the cleared cave: a tick facing it, the crawl and its sound, then the laboratory side (1632)", async (t) => {
  const f = actor(t, [3500, 9808, 0], { cleared: true });
  const run = await fromArrival(f, TUNNEL, 4);
  const sounds = (n) => run.calls(n).filter((c) => c.name === "sendSoundEffect").map((c) => c.args);
  assert.deepEqual([run.animations(1), sounds(1), run.tiles[1]], [[], [], [3500, 9804, 0]]);
  assert.deepEqual([run.animations(2), sounds(2), run.tiles[2]], [[2796], [[2454, 2, 4]], [3500, 9804, 0]]);
  assert.deepEqual(run.tiles[3], [3536, 9768, 0]);
  assert.deepEqual([run.faced(1), run.faced(3)], [[3500, 9803], [3536, 9767]], "the cave, then still south");
  assert.equal(busy(f), false);
  assert.deepEqual(fades(f.calls), []);

  await click(f, EAST);
  h.ticks(f, 8);
  assert.deepEqual(tile(f), [3543, 9772, 0], "and on through the second cave");
});

test("the second cave takes the same tick facing it before the crawl (1632 ticks 149-152)", async (t) => {
  const f = actor(t, [3537, 9770, 0]);
  const run = await fromArrival(f, EAST, 3);
  assert.deepEqual([run.animations(1), run.animations(2)], [[], [2796]]);
  assert.deepEqual(run.faced(1), [3540, 9772]);
  assert.deepEqual([run.tiles[2], run.tiles[3]], [[3539, 9772, 0], [3543, 9772, 0]]);
});

test("the way back from the cleared wall (ours: it mirrors the recorded way)", async (t) => {
  const f = actor(t, WALL[2], { cleared: true });
  await click(f, WALL);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), [3500, 9804, 0]);
  assert.equal(busy(f), false);
});

test("behind the rubble it is a dead end: four boxes three ticks apart in the dark, then the player's line (1636)", async (t) => {
  const f = actor(t, [3500, 9808, 0]);
  const crossings = [], emit = h.PM.emitCustomEvent;
  h.PM.emitCustomEvent = function (name, event) {
    if (name === "agility:obstacle") crossings.push(event);
    return emit.apply(this, arguments);
  };
  t.after(() => { h.PM.emitCustomEvent = emit; });
  const run = await fromArrival(f, TUNNEL, 14);
  assert.deepEqual(run.faced(1), [3500, 9803]);
  assert.deepEqual(fades(run.calls(2)), [[0, 255, 0, 0, 50]]);
  DEAD_END.forEach((text, i) => {
    const calls = run.calls(2 + i * 3);
    assert.deepEqual([strings(calls, BOX_TEXT), strings(calls, BOX_CONTINUE)], [[text], [""]], `+${2 + i * 3}`);
  });
  assert.equal(strings(f.calls, BOX_TEXT).length, 4);
  assert.deepEqual(fades(run.calls(14)), [[0, 0, 0, 255, 50]]);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["PLAYER", LINE]);
  assert.deepEqual(f.animations, [], "no crawl and no reset");
  assert.ok(Object.values(run.tiles).every((at) => String(at) === "3500,9804,0"), "the player stays by the cave");
  assert.deepEqual(crossings, [], "a dead end is no shortcut used");

  const closed = () => f.calls.filter((c) => c.name === "closeSubInterface" && c.args[0] === FADE_UID).length;
  assert.equal(closed(), 0, "the overlay stays while the line is up");
  await h.continueLine(f);
  assert.equal(closed(), 1);
  assert.equal(h.shown(f), null);
  await click(f, TUNNEL);
  h.ticks(f, 3);
  assert.equal(fades(f.calls).length, 3, "it can be tried again");
});

test("walking off the dead end's line takes the overlay down too, as 1636 did", async (t) => {
  const f = actor(t, TUNNEL[2]);
  await click(f, TUNNEL);
  for (let i = 0; !h.shown(f) || busy(f); i++) { assert.ok(i < 20); h.tick(f); }
  await f.connection.dispatch([{ type: "move", worldX: 3500, worldY: 9809, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.equal(f.calls.filter((c) => c.name === "closeSubInterface" && c.args[0] === FADE_UID).length, 1);
  assert.notDeepEqual(tile(f), TUNNEL[2]);
});

test("clicks during the dead end don't start another or move the player", async (t) => {
  const f = actor(t, TUNNEL[2]);
  await click(f, TUNNEL);
  h.ticks(f, 4);
  await click(f, TUNNEL);
  await f.connection.dispatch([{ type: "move", worldX: 3500, worldY: 9809, modifierFlags: 0, run: false }]);
  for (let i = 0; busy(f); i++) { assert.ok(i < 20); h.tick(f); }
  h.ticks(f, 3);
  assert.deepEqual(strings(f.calls, BOX_TEXT), DEAD_END);
  assert.deepEqual(tile(f), TUNNEL[2]);
});

test("a dead end cut short takes the overlay and its box down and leaves the player free", async (t) => {
  const f = actor(t, TUNNEL[2]);
  await click(f, TUNNEL);
  h.ticks(f, 5);
  assert.ok(busy(f));
  f.player.moveTo(new h.core.Location(3500, 9808, 0));
  h.ticks(f, 2);
  assert.equal(busy(f), false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.ok(f.calls.some((c) => c.name === "closeSubInterface" && c.args[0] === FADE_UID));
  assert.notEqual(f.player.getPacketSender().getChatboxGroupId(), 229);
  h.ticks(f, 12);
  assert.equal(h.shown(f), null, "the player's line does not follow");
});

for (const [what, cave, cleared] of [["the cave", TUNNEL, false], ["the cleared cave", TUNNEL, true], ["the cleared wall", WALL, true],
  ["the second cave", EAST, true]]) {
  test(`${what} turns 92 Agility away with the recorded box`, async (t) => {
    const f = actor(t, cave[2], { agility: 92, cleared });
    await click(f, cave);
    h.ticks(f, 4);
    assert.equal(h.shown(f)?.text, "You need an Agility level of 93 to do that.");
    assert.deepEqual([tile(f), fades(f.calls)], [cave[2], []]);
  });
  test(`${what} needs Darkness of Hallowvale (the Wiki)`, async (t) => {
    const f = actor(t, cave[2], { quest: false, cleared });
    await click(f, cave);
    h.ticks(f, 4);
    assert.deepEqual([tile(f), fades(f.calls), f.animations], [cave[2], [], []]);
    assert.ok(f.messages.some((m) => m.text === "You need to complete Darkness of Hallowvale to use this shortcut."));
  });
}

test("the uncleared wall is still the wall's: its rubble, not a dead end", async (t) => {
  const f = actor(t, WALL[2]);
  await h.clickObject(f, WALL[0], WALL[1]);
  assert.match(h.shown(f).text, /^A strange wall which appears to have rubble/);
  assert.deepEqual(fades(f.calls), []);
  assert.equal(f.player.getPacketSender().getVarbit(CLEARED_VARBIT), 0);
});

// The two ends are 36 tiles apart with no way round: an object is only ever used from its own end.
for (const [what, clicked, from, cleared] of [["the uncleared wall", WALL, TUNNEL, false], ["the cleared wall", WALL, TUNNEL, true],
  ["the cave behind the rubble", TUNNEL, WALL, false], ["the cleared cave", TUNNEL, WALL, true]]) {
  test(`${what} can't be reached from the other end`, async (t) => {
    const f = actor(t, from[2], { cleared });
    await click(f, clicked);
    h.ticks(f, 12);
    assert.ok(f.messages.some((m) => m.text === "I can't reach that!"), JSON.stringify(f.messages));
    assert.equal(h.shown(f), null, "neither the rubble's box nor the dead end");
    assert.deepEqual([fades(f.calls), f.animations, busy(f)], [[], [], false]);
    assert.notDeepEqual(tile(f), clicked[2]);
  });
}
