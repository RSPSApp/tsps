// Run after `yarn build`: node --test tests/shades-altar-capture.test.cjs
// The Flamtaer temple's fire altar against rsprox.com ea2716803db74e4eaff10031ee015b01 (t53-t166) and
// 5da7a0577277491b8173df00b3aa4767 (t48-t167), rev 243, normal worlds. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ALTAR = [3506, 3316];
const INSIDE = [3505, 3316];
const WALL = [3504, 3316];
const RESTORED = "The holy fire altar appears sanctified. It can now be lit!";
let core, I, O, builder;

before(async () => {
  h.key = "shades_of_mortton";
  await h.setup([ALTAR]);
  core = h.core;
  I = core.ItemIdentifiers;
  O = core.ObjectIdentifiers;
});
after(() => h.teardown());

function actor(t, at = INSIDE) {
  const f = h.actor(t, { stage: 85, done: ["priest_in_peril"], at: [...at, 0], items: [I.HAMMER, I.TINDERBOX] });
  f.player.getSkillManager().setMaxLevels(core.Skill.CRAFTING, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, 99, false);
  f.player.setAttribute("shades-of-mortton:temple-resources", 100);
  const sender = f.player.getPacketSender(), area = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (...args) => { f.calls.push({ tick: f.tick, name: "sendAreaSound", args }); return area(...args); };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  return f;
}
/** The altar's loc now, of its three forms. */
const altar = () => [O.BROKEN_FIRE_ALTAR, O.FIRE_ALTAR, O.FLAMING_FIRE_ALTAR]
  .filter((id) => core.MapObjects.get(id, new core.Location(...ALTAR, 0), null));
async function click(f, id, [x, y]) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  h.tick(f);
}
/** Lights the altar, walking up to it where needed. */
async function light(f) {
  await click(f, O.FIRE_ALTAR, ALTAR);
  for (let i = 0; i < 6 && altar()[0] === O.FIRE_ALTAR; i++) h.tick(f);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
}
const wall = () => [...Array(11)].map((_, i) => O.BROKEN_WALL + i).find((id) => core.MapObjects.get(id, new core.Location(...WALL, 0), null));
const step = (f) => f.player.setLocation(new core.Location(INSIDE[0], INSIDE[1] - 1, 0));
const areaSounds = (f, from) => f.calls.filter((c) => c.name === "sendAreaSound" && c.tick >= from && [1930, 1703, 2594].includes(c.args[0]))
  .map((c) => [c.args[0], c.args[1], c.args[2], c.args[5], c.args[6]]);

/** Works the walls until the altar is whole; the tick it came back on. */
async function restore(t, f, limit = 900) {
  const random = t.mock.method(Math, "random", () => 0);
  f.player.setLocation(new core.Location(...INSIDE, 0));
  for (let i = 0; i < limit && altar()[0] === O.BROKEN_FIRE_ALTAR; i++) {
    if (i % 110 === 0) await click(f, wall(), WALL);
    else h.tick(f);
  }
  random.mock.restore();
  step(f);
  assert.deepEqual(altar(), [O.FIRE_ALTAR]);
  return f.tick;
}

test("the build that finishes the temple brings the altar back: the line, the smoke and both sounds (t54, t49)", async (t) => {
  const f = actor(t), beside = actor(t), town = actor(t, [3506, 3302]);
  assert.deepEqual(altar(), [O.BROKEN_FIRE_ALTAR]);
  const at = await restore(t, f);
  assert.deepEqual(f.messages.filter((m) => m.text === RESTORED).map((m) => [m.tick, m.type]), [[at, core.ChatType.SPAM]]);
  const smoke = f.calls.filter((c) => c.name === "sendGraphic" && c.args[0].id === 188);
  assert.deepEqual(smoke.map(({ tick, args: [g, l] }) => [tick, g.delay, g.height, l.getX(), l.getY()]), [[at, 30, 0, ...ALTAR]]);
  assert.deepEqual(areaSounds(f, at), [[1930, ...ALTAR, 0, 3], [1703, ...ALTAR, 10, 3]]);
  assert.equal(beside.messages.filter((m) => m.text === RESTORED).length, 1, "another player at the temple is told");
  assert.equal(town.messages.filter((m) => m.text === RESTORED).length, 0, "one outside it is not (t371)");
  assert.equal(town.calls.filter((c) => c.name === "sendGraphic" && c.args[0].id === 188).length, 1, "but sees the smoke");
});

test("lit, it burns 99 ticks and is broken; the next build on the whole temple restores it (t61-t161, t60-t161)", async (t) => {
  const f = actor(t);
  assert.deepEqual(altar(), [O.FIRE_ALTAR], "still whole from the test before");
  f.player.setLocation(new core.Location(...INSIDE, 0));
  await light(f);
  const lit = f.tick;
  assert.deepEqual(areaSounds(f, lit), [[2594, ...ALTAR, 0, 2]]);
  h.ticks(f, 98);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
  h.tick(f);
  assert.deepEqual(altar(), [O.BROKEN_FIRE_ALTAR], "99 ticks on");
  h.ticks(f, 5);
  assert.deepEqual(altar(), [O.BROKEN_FIRE_ALTAR], "not by itself");
  await restore(t, f);
  // Lit again after some ticks: the first flame's end does not put the second out.
  await light(f);
  await click(f, O.FLAMING_FIRE_ALTAR, ALTAR);
  h.ticks(f, 97);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
  h.tick(f);
  assert.deepEqual(altar(), [O.BROKEN_FIRE_ALTAR]);
});

test("the one who lit it may log out: the flame still ends for the others", async (t) => {
  const f = actor(t), other = actor(t);
  await restore(t, f);
  await light(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  core.World.getPlayers().remove(f.player);
  h.ticks(other, 98);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
  h.tick(other);
  assert.deepEqual(altar(), [O.BROKEN_FIRE_ALTAR]);
});
