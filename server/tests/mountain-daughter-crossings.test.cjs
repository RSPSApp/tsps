// Run after `yarn build`: node --test tests/mountain-daughter-crossings.test.cjs
// Mountain Daughter's crossings, tick for tick as rsprox.com a35486c48f65468fb04055209e28f1aa and
// a9ef97797f5b42799d7db87cf93980b7 (both rev 243, 2026-12-12) show them, and what happens when one is cut short.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "mountain_daughter";

const ROPE = 954, PLANK = 960, POLE = 4494, MUD = 4490, DRAGON_STAFF = 1379; // a plain staff
const MUDDY = { "mountain-daughter:mud-on-tree": true };
const LUMBRIDGE = [3222, 3218];

before(() => h.setup([[2768, 3664], [2768, 3712], [2816, 3664]], { definitions: true }));
after(() => h.teardown());

const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
/** The chat box's messages, without a talk's own lines and the music track a new area announces. */
const messages = (f) => f.messages.filter((m) => m.type === undefined && !/unlocked a new music track/.test(m.text));
const held = (f) => f.player.getMovementQueue().isMovementBlocked();

/** An actor whose exact moves, animation delays and drawn locs are kept, each with its tick. */
function actor(t, at, options = {}) {
  const f = h.actor(t, { stage: 20, at: [...at, 0], done: [], ...options });
  h.tick(f); // placed on the map before the first click
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 20, false);
  f.moves = []; f.locs = []; f.anims = [];
  const move = f.player.setForceMovement.bind(f.player);
  f.player.setForceMovement = (m) => {
    if (m) f.moves.push({ tick: f.tick, from: [m.getStart().getX(), m.getStart().getY()],
      to: [m.getStart().getX() + m.getEnd().getX(), m.getStart().getY() + m.getEnd().getY()], cycles: [m.getSpeed(), m.getReverseSpeed()], dir: m.getDirection() });
    return move(m);
  };
  const animate = f.player.performAnimation.bind(f.player);
  f.player.performAnimation = (a) => { f.anims.push({ tick: f.tick, id: a.getId(), delay: a.getDelay() }); return animate(a); };
  const sender = f.player.getPacketSender(), add = sender.sendObject.bind(sender), del = sender.sendObjectRemoval.bind(sender);
  const at2 = (o) => `${o.getLocation().getX()},${o.getLocation().getY()}`;
  sender.sendObject = (o, ...rest) => { f.locs.push({ tick: f.tick, loc: `${o.getId()}@${at2(o)}` }); return add(o, ...rest); };
  sender.sendObjectRemoval = (o) => { f.locs.push({ tick: f.tick, loc: `none@${at2(o)}` }); return del(o); };
  return f;
}

const use = (f, item, id, [x, y]) => f.connection.dispatch([{ type: "item_on_object", itemId: item,
  slot: f.player.getInventory().getSlotForItemId(item), widgetId: 149 << 16, objectId: id, x, y }]);
const click = (f, id, [x, y], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);

/** Ticks until the crossing's first message, then `ticks` more; returns what happened, each tick counted from there. */
async function timeline(f, start, first, ticks) {
  await start();
  for (let i = 0; i < 20 && !messages(f).some((m) => m.text === first); i++) h.tick(f);
  const zero = messages(f).find((m) => m.text === first)?.tick;
  assert.ok(zero !== undefined, `"${first}" in ${JSON.stringify(messages(f))}`);
  const tiles = [[0, tile(f)]];
  for (let i = f.tick - zero; i < ticks; i++) {
    h.tick(f);
    if (String(tiles.at(-1)[1]) !== String(tile(f))) tiles.push([f.tick - zero, tile(f)]);
  }
  const from = (row) => row.tick - zero;
  return {
    messages: messages(f).filter((m) => m.tick >= zero).map((m) => [from(m), m.text]),
    moves: f.moves.map(({ tick, ...m }) => [tick - zero, m.from, m.to, m.cycles, m.dir]),
    anims: f.anims.filter((a) => a.id > 0).map((a) => [from(a), a.id, a.delay]),
    sounds: f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => [from(c), c.args[0], c.args[2]]),
    locs: f.locs.map((l) => [from(l), l.loc]).filter(([, l]) => /^(58[45]\d|none)@/.test(l)),
    tiles,
  };
}
const NORTH = 0, SOUTH = 2;

test("the rope: tied, climbed a tick later, pulled loose, and gone eight ticks after the climb (a35486c4 t322-t331)", async (t) => {
  const f = actor(t, [2766, 3665], { stage: 0, items: [ROPE] });
  const got = await timeline(f, () => use(f, ROPE, 5842, [2765, 3666]), "You tie the rope around the boulder and prepare to climb down.", 10);
  assert.deepEqual(got.messages, [[0, "You tie the rope around the boulder and prepare to climb down."], [5, "You pull on the rope and miraculously, it comes loose."]]);
  assert.deepEqual(got.moves, [[1, [2766, 3665], [2766, 3663], [60, 250], NORTH]]);
  assert.deepEqual(got.anims, [[0, 1767, 30], [1, 1772, 60]]);
  assert.deepEqual(got.sounds, [[1, 1704, 60]]);
  assert.deepEqual(got.tiles, [[0, [2766, 3665]], [1, [2766, 3663]]]);
  assert.deepEqual(got.locs, [[1, "5843@2765,3666"], [1, "5845@2766,3665"], [1, "5846@2766,3664"],
    [9, "5842@2765,3666"], [9, "5844@2766,3665"], [9, "none@2766,3664"]]);
  assert.equal(f.player.getInventory().getAmount(ROPE), 1);
  assert.equal(held(f), false);
});

test("mud is dug with bare hands, a tick after the crouch (a35486c4 t479-t480)", async (t) => {
  const f = actor(t, [2804, 3661], { stage: 10 });
  const text = "You dig up some mud with your bare hands. Yuck, now they're all sticky.";
  const got = await timeline(f, () => click(f, 5885, [2805, 3661]), text, 3);
  assert.deepEqual(got.messages, [[0, text]]);
  assert.deepEqual(got.anims, [[-1, 1767, 30]]);
  assert.deepEqual(got.sounds, [[-1, 1707, 30]]);
  assert.equal(f.player.getInventory().getAmount(MUD), 1);
});

test("swamp paste does for the mud (Wiki), one of the stack", async (t) => {
  const PASTE = h.core.ItemIdentifiers.SWAMP_PASTE;
  const f = actor(t, [2772, 3678], { stage: 10, items: [PASTE, PASTE] });
  await timeline(f, () => use(f, PASTE, 5848, [2772, 3679]), "Great, now the tree bark isn't slippery anymore!", 1);
  assert.equal(f.player.getInventory().getAmount(PASTE), 1);
  assert.equal(f.player.getAttribute("mountain-daughter:mud-on-tree"), true);
});

test("mud on the tree: live's words (a35486c4 t527)", async (t) => {
  const f = actor(t, [2772, 3678], { stage: 10, items: [MUD] });
  await timeline(f, () => use(f, MUD, 5848, [2772, 3679]), "Great, now the tree bark isn't slippery anymore!", 1);
  assert.equal(f.player.getInventory().getAmount(MUD), 0);
});

test("the tree: up, along the branch and down (a35486c4 t539-t542)", async (t) => {
  const f = actor(t, [2771, 3680], { attributes: MUDDY });
  const first = "You jump up to grab the bark of the tree...";
  const got = await timeline(f, () => click(f, 5848, [2772, 3679], 3), first, 5);
  assert.deepEqual(got.messages, [[0, first], [2, "...crawl along the branch..."], [3, "...and jump down to the little island!"]]);
  assert.deepEqual(got.moves, [[0, [2771, 3680], [2771, 3683], [70, 195], SOUTH]]);
  assert.deepEqual(got.anims, [[0, 1765, 60]]);
  assert.deepEqual(got.sounds, [[0, 1705, 60]]);
  assert.deepEqual(got.tiles, [[0, [2772, 3683]], [2, [2772, 3684]]]);
  assert.equal(held(f), false);
});

test("the rocks: the pole planted and the jump (a35486c4 t555-t557)", async (t) => {
  const f = actor(t, [2773, 3685], { items: [POLE] });
  const first = "You plant your pole into the clump of rocks...";
  const got = await timeline(f, () => use(f, POLE, 5849, [2773, 3688]), first, 4);
  assert.deepEqual(got.messages, [[0, first], [2, "...then successfully jump across!"]]);
  assert.deepEqual(got.moves, [[0, [2773, 3685], [2773, 3690], [30, 90], NORTH]]);
  assert.deepEqual(got.anims, [[0, 1766, 30]]);
  assert.deepEqual(got.sounds, [[0, 1706, 30]]);
  assert.deepEqual(got.tiles, [[0, [2773, 3690]], [2, [2773, 3691]]]);
  const staff = actor(t, [2773, 3685], { items: [DRAGON_STAFF] });
  await timeline(staff, () => use(staff, DRAGON_STAFF, 5849, [2773, 3688]), "You plant your staff into the clump of rocks...", 4);
  assert.deepEqual(tile(staff), [2773, 3691]);
});

test("the plank: laid, walked over a tile a tick, and taken up again (a35486c4 t563-t574)", async (t) => {
  const f = actor(t, [2774, 3691], { items: [PLANK] });
  const first = "You place the plank on the two flat stones...";
  const got = await timeline(f, () => use(f, PLANK, 5850, [2775, 3691]), first, 12);
  assert.deepEqual(got.messages, [[0, first], [6, "...then successfully walk across!"]]);
  assert.deepEqual(got.anims, [[0, 1767, 30], [8, 1767, 30]]);
  assert.deepEqual(got.sounds, [[0, 1771, 30], [8, 1771, 30]]);
  assert.deepEqual(got.tiles, [[0, [2774, 3691]], [2, [2775, 3691]], [3, [2776, 3691]], [4, [2777, 3691]], [5, [2778, 3691]]]);
  assert.deepEqual(got.locs, [[2, "5853@2775,3691"], [2, "5852@2776,3691"], [2, "5854@2777,3691"],
    [11, "5850@2775,3691"], [11, "5851@2777,3691"], [11, "none@2776,3691"]]);
  assert.equal(f.player.getInventory().getAmount(PLANK), 1);
});

test("the flat stones without a plank: in, and a swim to the north shore (a9ef9779 t475-t483)", async (t) => {
  const f = actor(t, [2778, 3691], { stage: 30 });
  const first = "You slip and fall into the water!";
  const got = await timeline(f, async () => {
    await click(f, 5851, [2777, 3691]);
  }, first, 0);
  assert.deepEqual(got.tiles, [[0, [2776, 3691]]]);
  assert.deepEqual(got.sounds, [[0, 1658, 0]]);
  assert.deepEqual(f.player.getSkillAnimation(), [773, 773, 772, 772, 772, 772, -1]);
  for (let i = 1; i <= 8; i++) { h.tick(f); assert.deepEqual(tile(f), [2776, 3691 + i], `tick ${i}`); }
  assert.deepEqual(messages(f).map((m) => m.text), [first, "You only just manage to get to shore!"]);
  assert.equal(f.player.getSkillAnimation(), -1);
  assert.equal(held(f), false);
});

for (const [name, at, stage, line, more, to, move] of [
  ["out of the camp (a35486c4 t897-t900)", [2761, 3660], 20, "Go, outerlander, and do not hurry back.", [], [2761, 3657], [[2761, 3660], [2761, 3657], [30, 94], SOUTH]],
  ["out of the camp before the quest, for a player who came in by the rope", [2761, 3660], 0, "Go, outerlander, and do not hurry back.", [], [2761, 3657], [[2761, 3660], [2761, 3657], [30, 94], SOUTH]],
  ["into the camp (a35486c4 t1213-t1223)", [2761, 3657], 20, "I suppose I might as well let you pass now, since I can't seem to stop you anyway.", ["Just remember that I'm watching you."], [2761, 3660], [[2761, 3657], [2761, 3660], [30, 94], NORTH]],
]) test(`the rockslide ${name}: the guard first, then the climb`, async (t) => {
  const f = actor(t, at, { stage });
  await click(f, 5847, [2760, 3658]);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f).text, line);
  assert.deepEqual(tile(f), at, "nobody climbs while the guard talks");
  for (const next of more) { await h.continueLine(f); assert.equal(h.shown(f).text, next); }
  await h.continueLine(f);
  const closed = f.tick;
  h.ticks(f, 2);
  assert.deepEqual(messages(f).map((m) => [m.tick - closed, m.text]), [[1, "You climb onto the rock..."], [1, "...and step down the other side."]]);
  assert.deepEqual(f.moves.map((m) => [m.from, m.to, m.cycles, m.dir]), [move]);
  assert.deepEqual(f.anims.filter((a) => a.id > 0).map((a) => [a.id, a.delay]), [[839, 30]]);
  assert.deepEqual(tile(f), to);
});

/** Clicks the rockslide and continues every line; the lines said, once the chat has closed and any climb is over. */
async function atRockslide(t, at, options) {
  const f = actor(t, at, options);
  const said = await h.converse(f, async () => {
    await click(f, 5847, [2760, 3658]);
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  });
  h.ticks(f, 15);
  assert.equal(h.shown(f), null);
  return { f, said };
}

test("the rockslide into the camp before the quest: the guard refuses an outerlander", async (t) => {
  const { f, said } = await atRockslide(t, [2761, 3657], { stage: 0, done: [] });
  assert.deepEqual(said, ["Guard: You stay right there, outerlander.", "PLAYER: Why, what's beyond here?",
    "Guard: Our camp, outerlander, and we don't want any trouble there."]);
  assert.deepEqual([tile(f), f.moves, messages(f)], [[2761, 3657], [], []]);
});

test("the rockslide into the camp before the quest: he refuses a Fremennik too, who gives their name", async (t) => {
  const { f, said } = await atRockslide(t, [2761, 3657], { stage: 0, done: ["fremennik_trials"] });
  const asked = { player: f.player, name: null };
  h.PM.emitCustomEvent("fremennik-trials:name", asked);
  assert.ok(asked.name);
  assert.deepEqual(said, ["Guard: You stay right there, outerlander.",
    `PLAYER: Don't worry, I'm not an outerlander, I am ${asked.name}, a Fremennik!`,
    "Guard: I said stay there, outerlander! You are not welcome in our camp."]);
  assert.deepEqual([tile(f), f.moves, messages(f)], [[2761, 3657], [], []]);
});

test("the rockslide at every stage, both ways: only the way in before the quest is refused", async (t) => {
  const IN = [2761, 3660], OUT = [2761, 3657];
  const leave = ["Guard: Go, outerlander, and do not hurry back."];
  const enter = ["Guard: I suppose I might as well let you pass now, since I can't seem to stop you anyway.", "Guard: Just remember that I'm watching you."];
  const after = ["Guard: You may pass freely, outerlander."];
  for (const done of [[], ["fremennik_trials"]]) for (const stage of [0, 10, 20, 30, 40, 50, 60, 70]) {
    const where = `stage ${stage}, ${done.length ? "a Fremennik" : "an outerlander"}`;
    const out = await atRockslide(t, IN, { stage, done });
    assert.deepEqual([out.said, tile(out.f)], [stage === 70 ? after : leave, OUT], `out at ${where}`);
    const into = await atRockslide(t, OUT, { stage, done });
    assert.deepEqual(tile(into.f), stage === 0 ? OUT : IN, `in at ${where}`);
    if (stage > 0) assert.deepEqual(into.said, stage === 70 ? after : enter, `in at ${where}`);
  }
});

test("walking off while the guard talks leaves the rockslide unclimbed", async (t) => {
  const f = actor(t, [2761, 3660]);
  await click(f, 5847, [2760, 3658]);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  f.player.moveTo(new h.core.Location(2763, 3662, 0));
  await h.continueLine(f);
  h.ticks(f, 4);
  assert.deepEqual(tile(f), [2763, 3662]);
  assert.deepEqual(messages(f), []);
});

const CROSSINGS = [
  ["rope", [2766, 3665], ROPE, 5842, [2765, 3666], 5, [2766, 3663]],
  ["tree", [2771, 3680], null, 5848, [2772, 3679], 3, [2772, 3684]],
  ["rocks", [2773, 3685], POLE, 5849, [2773, 3688], 2, [2773, 3691]],
  ["plank", [2774, 3691], PLANK, 5850, [2775, 3691], 11, [2778, 3691]],
  ["fall", [2778, 3691], null, 5851, [2777, 3691], 8, [2776, 3699]],
];
/** The crossing `ticks` ticks after its first message. */
async function midway(t, [name, at, item, id, where], ticks) {
  const f = actor(t, at, { items: item ? [item] : [], attributes: MUDDY });
  await (item ? use(f, item, id, where) : click(f, id, where, name === "tree" ? 3 : 1));
  for (let i = 0; i < 20 && !messages(f).length; i++) h.tick(f);
  assert.ok(messages(f).length, `${name} started`);
  h.ticks(f, ticks);
  return f;
}

for (const crossing of CROSSINGS) {
  const [name, , , , , last, end] = crossing;
  test(`the ${name}, cut short on any of its ticks by a teleport, a death, a cancel or a logout`, async (t) => {
    for (let ticks = 0; ticks < last; ticks++) {
      const away = await midway(t, crossing, ticks), said = messages(away).length;
      away.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
      h.ticks(away, 12);
      assert.deepEqual([tile(away), held(away), messages(away).length], [LUMBRIDGE, false, said], `teleport at ${ticks}`);
      assert.equal(away.player.getForceMovement() ?? null, null);

      const dead = await midway(t, crossing, ticks), heard = messages(dead).length;
      dead.player.setHitpoints(0);
      h.ticks(dead, 1);
      assert.equal(messages(dead).length, heard, `death at ${ticks}`);
      assert.equal(dead.player.getForceMovement() ?? null, null);
      dead.player.setHitpoints(10);

      const cancelled = await midway(t, crossing, ticks);
      h.core.TaskManager.cancelTasks(cancelled.player);
      assert.equal(held(cancelled), false, `cancel at ${ticks}`);
      assert.equal(cancelled.player.getSkillAnimation(), -1);

      const gone = await midway(t, crossing, ticks);
      h.PM.emitPlayerLogout({ player: gone.player, username: gone.player.getUsername() });
      assert.deepEqual(tile(gone), end, `logout at ${ticks}`);
    }
  });
}

test("two players on the plank: it stays until the second is over, and both see it", async (t) => {
  const a = await midway(t, CROSSINGS[3], 3);
  const b = actor(t, [2774, 3691], { items: [PLANK] });
  const planks = (f) => f.locs.map((l) => l.loc).filter((l) => /@277[567],3691$/.test(l));
  await use(b, PLANK, 5850, [2775, 3691]);
  for (let i = 0; i < 25; i++) {
    // `h.tick` runs the tasks of both and the clicks of `a`; these are the clicks of `b`.
    b.connection.processTurnPackets();
    h.core.TaskManager.processWalkTo(b.player.getIndex());
    h.tick(a);
    if (planks(a).includes("none@2776,3691")) break;
  }
  assert.ok(planks(b).includes("5852@2776,3691"));
  assert.equal(planks(a).filter((l) => l === "none@2776,3691").length, 1);
  assert.equal(b.player.getAttribute("agility.obstacle") ?? null, null, "the second is across when the plank goes");
});
