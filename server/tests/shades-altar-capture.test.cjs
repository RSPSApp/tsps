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
const FIREMAKING_5 = 388;
let core, I, O;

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
  // Firemaking 5, the quest's requirement: 100 experience is no level, whose box and animation would show here.
  f.player.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 5);
  f.player.getSkillManager().setCurrentLevel(core.Skill.FIREMAKING, 5, false);
  f.player.getSkillManager().setExperience(core.Skill.FIREMAKING, FIREMAKING_5);
  f.reached = [];
  const animate = f.player.performAnimation;
  f.player.performAnimation = (animation) => { f.reached.push({ tick: f.tick, id: animation.getId(), delay: animation.getDelay() }); return animate(animation); };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  return f;
}
const gained = (f) => f.player.getSkillManager().getExperience(core.Skill.FIREMAKING) - FIREMAKING_5;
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
  for (let i = 0; i < 9 && altar()[0] === O.FIRE_ALTAR; i++) h.tick(f);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
}
/** The lighting animation as sent: [tick, id, delay]. */
const reaches = (f, from) => f.reached.filter((a) => a.tick >= from).map((a) => [a.tick - from, a.id, a.delay]);
/** A whole, unlit altar, and `f` beside it. */
async function ready(t, f) {
  if (altar()[0] === O.FLAMING_FIRE_ALTAR) for (let i = 0; i < 100 && altar()[0] === O.FLAMING_FIRE_ALTAR; i++) h.tick(f);
  if (altar()[0] === O.BROKEN_FIRE_ALTAR) await restore(t, f);
  h.ticks(f, 4); // aside, the building ends
  f.player.setLocation(new core.Location(...INSIDE, 0));
  h.ticks(f, 2);
  assert.deepEqual(altar(), [O.FIRE_ALTAR]);
}
const wall = () => [...Array(11)].map((_, i) => O.BROKEN_WALL + i).find((id) => core.MapObjects.get(id, new core.Location(...WALL, 0), null));
const step = (f) => f.player.setLocation(new core.Location(INSIDE[0], INSIDE[1] - 1, 0));
const areaSounds = (f, from) => f.calls.filter((c) => c.name === "sendAreaSound" && c.tick >= from && [1930, 1703, 2594].includes(c.args[0]))
  .map((c) => [c.args[0], c.args[1], c.args[2], c.args[5], c.args[6]]);

/** Works the walls until the altar is whole; the tick it came back on. */
async function restore(t, f, limit = 900) {
  const random = t.mock.method(Math, "random", () => 0.82); // 41 units a build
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

test("Light: the animation, and the flame and its sound 3 ticks later (t58-t61, t163-t166, 5da7a057 t57-t60)", async (t) => {
  const f = actor(t);
  await ready(t, f);
  await click(f, O.FIRE_ALTAR, ALTAR);
  const at = f.tick;
  h.ticks(f, 2);
  assert.deepEqual(altar(), [O.FIRE_ALTAR]);
  assert.deepEqual(areaSounds(f, at), []);
  h.tick(f);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
  assert.deepEqual(reaches(f, at), [[0, 832, 30]]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendAreaSound" && c.args[0] === 2594).map((c) => c.tick - at), [3]);
});

test("lighting gives 100 Firemaking experience as the altar lights, once a flame and only to the one who lit it (Wiki)", async (t) => {
  const f = actor(t), other = actor(t);
  const LIGHT = { type: "object_option", id: O.FIRE_ALTAR, x: ALTAR[0], y: ALTAR[1], clickType: 1 };
  await ready(t, f);
  await f.connection.dispatch([LIGHT]);
  await other.connection.dispatch([LIGHT]);
  other.connection.processTurnPackets();
  h.tick(f);
  h.ticks(f, 2);
  assert.deepEqual([gained(f), gained(other)], [0, 0]);
  h.tick(f);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
  assert.deepEqual([gained(f), gained(other)].sort((a, b) => a - b), [0, 100], "two on one tick: one flame, one reward");
  const [first, second] = [gained(f), gained(other)];
  // The lit altar, by its Light packet and by the tinderbox.
  for (let n = 0; n < 5; n++) {
    await click(f, O.FIRE_ALTAR, ALTAR);
    await click(f, O.FLAMING_FIRE_ALTAR, ALTAR);
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.TINDERBOX);
    await f.connection.dispatch([{ type: "inventory_use_on", slot, itemId: I.TINDERBOX, target: { kind: "loc", id: O.FLAMING_FIRE_ALTAR, x: ALTAR[0], y: ALTAR[1] } }]);
    h.ticks(f, 4);
  }
  assert.deepEqual([gained(f), gained(other)], [first, second], "nothing for a lit altar");
});

test("the attempt ends with the one who made it: a step, a teleport, death, a logout, no tinderbox, another click", async (t) => {
  for (const leave of ["walk", "walk and back", "teleport", "teleport begun", "death", "logout", "tinderbox", "wall"]) {
    const f = actor(t);
    await ready(t, f);
    await click(f, O.FIRE_ALTAR, ALTAR);
    const at = f.tick;
    if (leave === "walk") await f.connection.dispatch([{ type: "move", worldX: INSIDE[0], worldY: INSIDE[1] - 1, modifierFlags: 0, run: false }]);
    else if (leave === "walk and back") {
      for (const y of [INSIDE[1] - 1, INSIDE[1]]) {
        await f.connection.dispatch([{ type: "move", worldX: INSIDE[0], worldY: y, modifierFlags: 0, run: false }]);
        h.tick(f);
      }
      assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], INSIDE);
    } else if (leave === "teleport") f.player.moveTo(new core.Location(3222, 3218, 0));
    else if (leave === "teleport begun") f.player.setTeleporting(true);
    else if (leave === "death") f.player.setHitpoints(0);
    else if (leave === "logout") {
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      core.World.getPlayers().remove(f.player);
    } else if (leave === "tinderbox") {
      const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.TINDERBOX);
      await f.connection.dispatch([{ type: "inventory_action", slot, itemId: I.TINDERBOX, widgetId: 3214, option: "Drop" }]);
      h.tick(f);
      assert.equal(f.player.getInventory().getAmount(I.TINDERBOX), 0);
    } else await click(f, wall(), WALL);
    h.ticks(f, 9);
    assert.deepEqual(altar(), [O.FIRE_ALTAR], leave);
    assert.equal(gained(f), 0, leave);
    assert.equal(reaches(f, at).filter(([tick, id]) => tick === 0 && id === 832).length, 1, leave);
    if (leave === "teleport begun") f.player.setTeleporting(false);
    if (leave === "death") assert.deepEqual(reaches(f, at).slice(0, 2).map(([tick, id]) => [tick, id]), [[0, 832], [3, 836]], "the death animation is left alone");
  }
});

test("a second click starts the attempt again; two players on one tick light one flame", async (t) => {
  const f = actor(t), other = actor(t);
  await ready(t, f);
  other.player.setLocation(new core.Location(ALTAR[0], ALTAR[1] - 1, 0));
  h.tick(f);
  const light = { type: "object_option", id: O.FIRE_ALTAR, x: ALTAR[0], y: ALTAR[1], clickType: 1 };
  await click(f, O.FIRE_ALTAR, ALTAR);
  h.tick(f);
  await f.connection.dispatch([light, light]);
  h.tick(f);
  h.ticks(f, 2);
  assert.deepEqual(altar(), [O.FIRE_ALTAR]);
  await f.connection.dispatch([light]);
  await other.connection.dispatch([light]);
  other.connection.processTurnPackets();
  h.tick(f);
  const at = f.tick;
  h.ticks(f, 3);
  assert.deepEqual(altar(), [O.FLAMING_FIRE_ALTAR]);
  h.ticks(f, 4);
  const lights = f.calls.filter((c) => c.name === "sendAreaSound" && c.args[0] === 2594 && c.tick >= at);
  assert.equal(lights.length, 1);
});

// Last: it leaves the temple at 89%.
test("below 90% repair the altar takes no flame and gives no experience, also when it falls there before the flame", async (t) => {
  const f = actor(t);
  await ready(t, f);
  // Out and back in: with the status closed the repair is sent as it falls, not at the status's next refresh.
  f.player.setLocation(new core.Location(3490, 3316, 0));
  h.ticks(f, 2);
  f.player.setLocation(new core.Location(...INSIDE, 0));
  const repaired = () => f.player.getPacketSender().getVarp(343);
  for (let i = 0; i < 2000 && repaired() > 90; i++) h.tick(f);
  assert.equal(repaired(), 90);
  h.ticks(f, 97); // it falls 1% every 100 ticks
  await click(f, O.FIRE_ALTAR, ALTAR);
  assert.deepEqual(reaches(f, f.tick), [[0, 832, 30]]);
  assert.equal(repaired(), 90);
  h.ticks(f, 6);
  assert.equal(repaired(), 89);
  const from = f.tick + 1;
  for (let n = 0; n < 5; n++) {
    await click(f, O.FIRE_ALTAR, ALTAR);
    h.ticks(f, 4);
  }
  assert.deepEqual(altar(), [O.FIRE_ALTAR]);
  assert.equal(gained(f), 0);
  assert.deepEqual(reaches(f, from), []);
  assert.deepEqual(areaSounds(f, 0).filter(([sound]) => sound === 2594), []);
  assert.equal(f.messages.filter((m) => m.tick >= from && m.text === "The temple needs to be repaired before the fire altar can be lit.").length, 5);
});
