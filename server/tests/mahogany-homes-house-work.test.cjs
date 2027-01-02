// Run after `yarn build`: node --test tests/mahogany-homes-house-work.test.cjs
// Repair, Remove and Build in a Mahogany Homes client's house on live's ticks. Norman's Beginner contract, his house and
// the tiles are those of rsprox.com 28de9193dfed4dd2a12a85b7b14b3ca4 t556-622 (revision 242, normal world 465).
// Real map, packets and walks; each tick runs in the world's order.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { send, readyToTeleport, AWAY } = require("./helpers/tears-of-guthix-interrupts.cjs");

h.tick = h.worldTick;
before(() => h.setup([[47, 52], [50, 50]]));
after(h.teardown);

const HOME = "falador_south", CONTRACT = "construction:contract", BUSY = 12393;
const REMOVE = 2, REPAIR = 3, BUILD = 4;
const BROKEN = 1, REPAIRED = 2, OLD = 3, EMPTY = 4, BUILT = 5;
const ASSIGNED = { 1: BROKEN, 2: BROKEN, 3: OLD, 4: OLD, 6: OLD, 7: OLD }; // t543
const THROW_AWAY = 3685, HAMMER = 3676;
const TILES = { 1: [3039, 3346], 2: [3035, 3346], 3: [3036, 3342] };
const BESIDE = { 2: [3035, 3345, 0], 3: [3036, 3344, 0] };
const DONE = /Norman seems happy with your work\. Talk to him for your reward\./;

const house = () => require("../plugins/skills/construction/MahoganyHomes.Construction").HOMES.find(({ key }) => key === HOME);
const loc = (spot) => house().hotspots.find(({ index }) => index === spot).loc;
const click = (spot, clickType) => ({ type: "object_option", id: loc(spot), x: TILES[spot][0], y: TILES[spot][1], clickType });
const planks = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.PLANK);
const state = (f, spot) => f.player.getAttribute(CONTRACT).states[spot];
const busy = (f) => f.player.getPacketSender().getVarbit(BUSY);
const xp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.CONSTRUCTION);
const done = (f) => f.messages.filter(({ text }) => DONE.test(text));

function worker(t, at, states = ASSIGNED, count = 10) {
  const f = h.actor(t, { at }), { Item, ItemIdentifiers: I, Skill } = h.core;
  f.player.setNeedsPlacement(false);
  f.player.setAttribute(CONTRACT, { home: HOME, tier: 0, states: { ...states } });
  f.player.getSkillManager().setMaxLevels(Skill.CONSTRUCTION, 50, false).setCurrentLevel(Skill.CONSTRUCTION, 50, false)
    .setExperiences(Skill.CONSTRUCTION, h.core.SkillManager?.getExperienceForLevel?.(50) ?? 101333, false);
  for (const id of [I.HAMMER, I.SAW]) f.player.getInventory().add(new Item(id, 1), false);
  for (let i = 0; i < count; i++) f.player.getInventory().add(new Item(I.PLANK, 1), false);
  h.ticks(f, 2); // the displays of the house they stand in
  return f;
}

/** Sends the clicks and ticks on until `until` is true, noting each tick's step, busy and hotspot state. */
async function play(f, clicks, spot, until, limit = 15) {
  const log = [], start = f.tick, tile = () => f.player.getLocation().toString();
  await f.connection.dispatch(clicks);
  for (let i = 0; i < limit; i++) {
    const from = tile();
    h.tick(f);
    log.push({ tick: f.tick, stepped: tile() !== from, busy: busy(f), state: state(f, spot) });
    if (until(log.at(-1), log)) break;
  }
  return { log, start, lastStep: log.filter(({ stepped }) => stepped).at(-1)?.tick ?? null };
}
/** The click's own tick is the first after it was sent. */
async function work(f, spot, clickType) {
  const was = state(f, spot), { log, start, lastStep } = await play(f, [click(spot, clickType)], spot, ({ state: now }) => now !== was);
  const at = log.find(({ state: now }) => now !== was)?.tick;
  assert.ok(at, `hotspot ${spot}: the work was done`);
  return { at, lastStep, clicked: start + 1, sent: log.at(-1) };
}
const animation = (f, tick) => f.animations.filter((entry) => entry.tick === tick).map(({ id }) => id);

test("a player who walks up works two ticks after the last step, and a Repair is busy for that tick", async (t) => {
  const f = worker(t, [3037, 3346, 0]);
  const before = { planks: planks(f), xp: xp(f) };
  const repair = await work(f, 2, REPAIR); // t558: step 559, work 561, busy off 562
  assert.equal(repair.at - repair.lastStep, 2);
  assert.equal(repair.sent.state, REPAIRED);
  assert.deepEqual(animation(f, repair.at), [HAMMER]);
  assert.equal(repair.sent.busy, 1);
  assert.equal(planks(f), before.planks - 1);
  assert.ok(xp(f) > before.xp, "the experience comes with the work");
  h.tick(f);
  assert.equal(busy(f), 0);

  const remove = await work(f, 3, REMOVE); // t566: step 566, work 568
  assert.equal(remove.at - remove.lastStep, 2);
  assert.equal(remove.sent.state, EMPTY);
  assert.deepEqual(animation(f, remove.at), [THROW_AWAY]);
  assert.equal(remove.sent.busy, 0);
});

test("a player beside the piece works on the click, and is never busy", async (t) => {
  // t570 Build; rsprox.com 3ca3abf64f524e96952343fffbe5f215 t20352 Repair, t20382 Build.
  const builder = worker(t, BESIDE[3], { ...ASSIGNED, 3: EMPTY });
  const build = await work(builder, 3, BUILD);
  assert.equal(build.lastStep, null);
  assert.equal(build.at, build.clicked);
  assert.equal(build.sent.state, BUILT);
  assert.equal(build.sent.busy, 0);

  const mender = worker(t, BESIDE[2]);
  const repair = await work(mender, 2, REPAIR);
  assert.equal(repair.at, repair.clicked);
  assert.equal(repair.sent.busy, 0);
});

test("a Build walked up to waits as the others do and is not busy", async (t) => {
  const f = worker(t, BESIDE[2], { ...ASSIGNED, 3: EMPTY });
  const build = await work(f, 3, BUILD);
  assert.equal(build.at - build.lastStep, 2);
  assert.equal(build.sent.busy, 0);
});

test("the client's line comes once, a tick after the last job", async (t) => {
  // Build t621-622; Repair, with busy, 3ca3abf64f524e96952343fffbe5f215 t20408-20409.
  for (const [spot, option, left, from] of [[3, BUILD, EMPTY, BESIDE[3]], [2, REPAIR, BROKEN, [3037, 3346, 0]]]) {
    const f = worker(t, from, { 1: REPAIRED, 2: REPAIRED, 3: BUILT, [spot]: left });
    const last = await work(f, spot, option);
    assert.equal(done(f).length, 0, "not in the tick of the work");
    h.ticks(f, 6);
    assert.deepEqual(done(f).map(({ tick }) => tick), [last.at + 1]);
    assert.equal(/reward\. <\/col>$/.test(done(f)[0].text), option === BUILD, "live's space before the colour ends, after a Build only");
    assert.equal(busy(f), 0);
  }
  const f = worker(t, BESIDE[3], { ...ASSIGNED, 3: EMPTY });
  await work(f, 3, BUILD);
  h.ticks(f, 6);
  assert.equal(done(f).length, 0, "nor while work is left");
});

test("Remove clicked twice removes once and builds nothing", async (t) => {
  for (const from of [BESIDE[3], BESIDE[2]]) { // beside it, and walked up to
    const f = worker(t, from);
    const had = planks(f);
    await play(f, [click(3, REMOVE), click(3, REMOVE)], 3, () => false, 8);
    assert.equal(state(f, 3), EMPTY);
    assert.equal(planks(f), had);
  }
  // A double click that reaches the server over two ticks: the second finds the empty space, which has no Remove.
  const late = worker(t, BESIDE[3]);
  const held = planks(late);
  await play(late, [click(3, REMOVE)], 3, () => false, 1);
  await play(late, [click(3, REMOVE)], 3, () => false, 4);
  assert.equal(state(late, 3), EMPTY, "the second Remove, a tick later, builds nothing");
  assert.equal(planks(late), held);
  const f = worker(t, BESIDE[2]);
  const had = planks(f);
  await play(f, [click(2, REPAIR), click(2, REPAIR)], 2, () => false, 4);
  assert.equal(state(f, 2), REPAIRED);
  assert.equal(planks(f), had - 1, "a Repair twice takes one plank");
});

/** Walks up to the Repair and stops in the tick between the arrival's own and the work. */
async function waiting(t, count) {
  const f = worker(t, [3037, 3346, 0], ASSIGNED, count);
  await play(f, [click(2, REPAIR)], 2, ({ stepped }, log) => !stepped && log.some((entry) => entry.stepped));
  assert.equal(state(f, 2), BROKEN, "the work is still to come");
  return f;
}

test("a player taken away before the work does none of it and pays nothing", async (t) => {
  const { core } = h;
  const exits = {
    ...AWAY,
    "a forced move": (f) => f.player.setForceMovement(new core.ForceMovement(f.player.getLocation().clone(), new core.Location(1, 0, 0), 0, 150, 1, 819)),
    "a logout": (f) => { f.player.onLogout(); f.player.setRegistered(false); },
  };
  for (const [name, leave] of Object.entries(exits)) {
    const f = await waiting(t, 10);
    const had = planks(f);
    if (/teleport/.test(name)) readyToTeleport(f);
    await leave(f);
    if (name === "a logout") { core.World.processCycle++; core.TaskManager.process(); } else h.ticks(f, name === "a forced move" ? 2 : 1);
    assert.equal(state(f, 2), BROKEN, name);
    assert.equal(planks(f), had, name);
    assert.equal(busy(f) === 1 && !f.player.isTeleportingReturn(), false, `${name}: not held busy`);
  }
});

test("the plank is asked for again at the work", async (t) => {
  const f = await waiting(t, 1);
  f.player.getInventory().delete(h.core.ItemIdentifiers.PLANK, 1);
  const before = xp(f);
  h.ticks(f, 3);
  assert.equal(state(f, 2), BROKEN);
  assert.equal(xp(f), before);
  assert.equal(f.messages.at(-1).text, "You need a plank to repair that.");
});

test("busy that something else holds, or has taken since, is left alone", async (t) => {
  const held = worker(t, [3037, 3346, 0]);
  held.player.getPacketSender().sendVarbit(BUSY, 1);
  await work(held, 2, REPAIR);
  h.ticks(held, 3);
  assert.equal(busy(held), 1, "set before the Repair");

  const taken = worker(t, [3037, 3346, 0]);
  await work(taken, 2, REPAIR);
  taken.player.getPacketSender().sendVarbit(BUSY, 1);
  h.ticks(taken, 3);
  assert.equal(busy(taken), 1, "taken in the tick of the Repair");
});

test("without the tools or the planks the click is refused at once, as before", async (t) => {
  const f = worker(t, BESIDE[2], ASSIGNED, 0);
  await play(f, [click(2, REPAIR)], 2, () => false, 1);
  assert.equal(f.messages.at(-1).text, "You need a plank to repair that.");
  f.player.getInventory().delete(h.core.ItemIdentifiers.SAW, 1);
  await play(f, [click(2, REPAIR)], 2, () => false, 1);
  assert.equal(f.messages.at(-1).text, "You need a hammer and a saw to do that.");
  assert.equal(state(f, 2), BROKEN);
});
