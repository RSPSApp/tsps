// Run after `yarn build`: node --test tests/death-plateau-scouting.test.cjs
//
// Checking the secret path, as five public rsprox.com recordings on normal worlds show it
// (docs/quests/death-plateau/README.md): the two messages and the player's line come on the tick after the step to
// x 2864 or 2865, and the player runs on. Real packets, every plugin; each tick runs World.process's order, with the
// player's own process() (movement before areas).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MESSAGES = ["You can see that there are no trolls on the secret path.", "You should go and speak to Denulth."];
const LINE = "I think this is far enough, I can see Death Plateau";
let I;

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2850, 3609], [2870, 3609]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

function actor(t, at, { stage = 77, items = [I.SECRET_WAY_MAP] } = {}) {
  const f = h.actor(t, { stage, items, at, done: [] });
  f.player.setRunning(true);
  // Off the path until the login has settled (the actor is busy for its first ticks).
  const start = f.player.getLocation().clone();
  f.player.setLocation(new h.core.Location(2850, 3609, 0));
  for (let i = 0; i < 10 && (i < 2 || f.player.busy()); i++) tick(f);
  assert.equal(f.player.busy(), false);
  f.player.setLocation(start);
  return f;
}
/** One tick; the player's tile after it. */
function tick(f) {
  const { core } = h;
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  f.player.process();
  f.player.needsPlacement = false; // as the client's next update would
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
  const { x, y } = f.player.getLocation();
  return `${x},${y}`;
}
const run = (f, x, y = 3609) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const told = (f) => f.messages.filter(({ text }) => MESSAGES.includes(text));
const line = (f) => h.shown(f)?.text.startsWith(LINE) === true;

// Start tile, where the click goes, the tile of the step in, and where the player is when told.
for (const [name, from, to, step, there] of [
  ["105a3ef2f012432689795ce221c7ac21, in on tick 11250, told on 11251", 2858, 2868, "2864,3609", "2866,3609"],
  ["3fcb0403010546d3b54fd899e04a13cc, in on tick 3740, told on 3741", 2859, 2869, "2865,3609", "2867,3609"],
  ["dd5606754e6e443e95fc6a6ff5bd0e10, in on tick 6339, told on 6340", 2859, 2865, "2865,3609", "2865,3609"],
]) {
  test(`${name}: told a tick after the step in, and the player runs on`, async (t) => {
    const f = actor(t, [from, 3609, 0]);
    await run(f, to);
    let tiles = [];
    for (let i = 0; i < 10 && tiles.at(-1) !== step; i++) tiles.push(tick(f));
    assert.equal(tiles.at(-1), step, tiles.join(" "));
    assert.deepEqual([told(f).length, h.shown(f), h.stage(f)], [0, null, 77], "nothing on the step's own tick");
    assert.equal(tick(f), there);
    assert.deepEqual(told(f).map(({ text, tick: at }) => [text, at]), MESSAGES.map((text) => [text, f.tick]));
    assert.equal(line(f), true, "the player's line with them");
    assert.equal(h.stage(f), 78);
    for (let i = 0; i < 4; i++) tick(f);
    assert.equal(f.player.getLocation().getX(), to, "the run goes on to where it was clicked");
    assert.equal(line(f), true, "with the line still up");
    assert.equal(told(f).length, 2, "told once");
  });
}

/** A player who took the step in on this tick, and has been told nothing yet. */
async function stepIn(t) {
  const f = actor(t, [2862, 3609, 0]);
  await run(f, 2866);
  assert.equal(tick(f), "2864,3609");
  assert.equal(told(f).length, 0);
  return f;
}
/** Back to the path with the map (a death may take it), and in again. */
async function walkInAgain(f) {
  if (f.player.getInventory().getAmount(I.SECRET_WAY_MAP) === 0) f.player.getInventory().adds(I.SECRET_WAY_MAP, 1);
  f.player.moveTo(new h.core.Location(2862, 3609, 0));
  for (let i = 0; i < 10 && (i < 2 || f.player.busy()); i++) tick(f);
  await run(f, 2866);
  for (let i = 0; i < 4; i++) tick(f);
}

test("a player who dies on the step's tick is told nothing, dying or respawned, and can check the path again", async (t) => {
  const f = await stepIn(t);
  f.player.appendDeath();
  let dying = 0;
  for (let i = 0; i < 12 && f.player.isDyingReturn(); i++) {
    const at = tick(f);
    if (f.player.isDyingReturn()) { dying++; assert.equal(at, "2864,3609", "still on the path"); }
    assert.deepEqual([told(f).length, line(f), h.stage(f)], [0, false, 77], `tick ${i + 1} of the death`);
  }
  assert.ok(dying >= 3, `the death plays on the path: ${dying} ticks`);
  assert.equal(f.player.isDyingReturn(), false);
  for (let i = 0; i < 4; i++) tick(f);
  assert.ok(f.player.getLocation().getY() < 3400, "respawned elsewhere");
  assert.deepEqual([told(f).length, line(f), h.stage(f)], [0, false, 77]);
  await walkInAgain(f);
  assert.deepEqual([told(f).length, h.stage(f)], [2, 78], "checked again");
});

test("a teleport begun on the step's tick: told once on the next, still on the path, and the teleport goes on", async (t) => {
  const f = await stepIn(t);
  h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false);
  assert.equal(tick(f), "2864,3609");
  assert.deepEqual([told(f).length, h.stage(f)], [2, 78]);
  for (let i = 0; i < 8; i++) tick(f);
  assert.ok(f.player.getLocation().getY() < 3400, "landed");
  assert.equal(told(f).length, 2);
});

test("a player moved away before the next tick is told nothing, and can check the path again", async (t) => {
  const f = await stepIn(t);
  f.player.moveTo(new h.core.Location(2820, 3555, 0));
  for (let i = 0; i < 4; i++) tick(f);
  assert.deepEqual([told(f).length, h.stage(f)], [0, 77]);
  await walkInAgain(f);
  assert.deepEqual([told(f).length, h.stage(f)], [2, 78], "checked again");
});

test("a logout on the step's tick tells nothing", async (t) => {
  const f = await stepIn(t);
  h.core.World.getPlayers().remove(f.player);
  f.player.onRemove();
  // Gone from the world: its own process() runs no more, only what is still queued.
  for (let i = 0; i < 4; i++) { h.core.World.processCycle++; h.core.TaskManager.process(); }
  assert.deepEqual([told(f).length, h.stage(f)], [0, 77]);
});

test("stepping back out at once and in again tells once", async (t) => {
  const f = actor(t, [2862, 3609, 0]);
  await run(f, 2864);
  assert.equal(tick(f), "2864,3609");
  await run(f, 2862);
  assert.equal(tick(f), "2862,3609");
  tick(f);
  assert.equal(told(f).length, 0, "out again before the tick it is told on");
  await run(f, 2864);
  for (let i = 0; i < 4; i++) tick(f);
  assert.deepEqual([told(f).length, h.stage(f)], [2, 78]);
});

test("without the map, or after it, the path tells nothing", async (t) => {
  for (const options of [{ items: [] }, { stage: 73 }, { stage: 78 }, { stage: 80 }]) {
    const f = actor(t, [2862, 3609, 0], options);
    const { stage = 77 } = options;
    await run(f, 2866);
    for (let i = 0; i < 6; i++) tick(f);
    assert.deepEqual([told(f).length, h.stage(f)], [0, stage], JSON.stringify(options));
  }
});

test("a player who logs in on the path is told once, a tick after their first", (t) => {
  const f = actor(t, [2866, 3609, 0]);
  tick(f);
  assert.equal(told(f).length, 0);
  for (let i = 0; i < 4; i++) tick(f);
  assert.deepEqual([told(f).length, h.stage(f)], [2, 78]);
});
