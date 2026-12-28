// Run after `yarn build`: node --test tests/troll-stronghold-pickpocket.test.cjs
//
// Pickpocketing the sleeping Twig and Berry, against the public rsprox.com recording that shows it (each once, both
// successes): 6246aaf50a0b49e09046af97d38ae021 t22786-22787 (Twig) and t22866-22867 (Berry). Real packets, every plugin.
// No public recording has a failed attempt; npc-dialogue-event-entrypoints.test.cjs covers ours.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const TWIG = { name: "Twig", asleep: 4133, awake: 4131, key: 3136, at: [2832, 10079], from: [2833, 10081, 0] };
const BERRY = { name: "Berry", asleep: 4134, awake: 4132, key: 3137, at: [2832, 10083], from: [2833, 10085, 0] };
const ATTEMPT = "You attempt to pick the guard's pocket.", FOUND = "You pick the guard's pocket and find a key.";
const NOTHING = "You pick the guard's pocket but find nothing.";
const PICKPOCKET_ANIMATION = 881, PICKPOCKET_SOUND = 2581;
let core;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([TWIG.at], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().beginCycle();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}
/** A player beside the sleeping guard whose every roll succeeds (Math.random 0). */
function actor(t, who, options = {}) {
  const f = h.actor(t, { stage: 30, at: who.from, done: ["death_plateau"], ...options });
  f.player.getSkillManager().setMaxLevels(core.Skill.THIEVING, 30);
  f.player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 30, false);
  f.guard = h.spawn(f, who.asleep, [...who.at, 0]);
  tick(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = f.messages.length = f.animations.length = 0;
  const random = Math.random;
  Math.random = () => 0;
  t.after(() => { Math.random = random; });
  return f;
}
const pickpocket = (f) => f.connection.dispatch([{ type: "npc_option", index: f.guard.getIndex(), clickType: 3 }]);
const lines = (f) => f.messages.map(({ tick: when, text }) => [when, text]);
const sounds = (f) => f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick: when, args }) => [when, args[0]]);
const carried = (f, who) => f.player.getInventory().getAmount(who.key);
/** Runs to the attempt's line and returns its tick. */
async function attempt(f) {
  await pickpocket(f);
  for (let i = 0; i < 5 && !f.messages.length; i++) tick(f);
  assert.deepEqual(lines(f), [[f.tick, ATTEMPT]]);
  return f.tick;
}

for (const who of [TWIG, BERRY]) {
  test(`${who.name}: the attempt, and a tick later the hand, the sound, the find and the key`, async (t) => {
    const f = actor(t, who);
    const when = await attempt(f);
    assert.equal(carried(f, who), 0, "no key on the click's tick");
    assert.deepEqual([f.animations, sounds(f)], [[], []]);
    tick(f);
    assert.equal(carried(f, who), 1);
    tick(f, 4);
    assert.deepEqual(lines(f), [[when, ATTEMPT], [when + 1, FOUND]]);
    assert.deepEqual(f.animations, [{ tick: when + 1, id: PICKPOCKET_ANIMATION }]);
    assert.deepEqual(sounds(f), [[when + 1, PICKPOCKET_SOUND]]);
    assert.equal(f.guard.getId(), who.asleep, "he sleeps on");
    assert.equal(h.shown(f), null);
  });
}

// The server's own stage.
test("the second key moves the quest on with the find", async (t) => {
  const f = actor(t, BERRY, { items: [TWIG.key] });
  await attempt(f);
  assert.equal(h.stage(f), 30);
  tick(f);
  assert.equal(h.stage(f), 40);
});

test("a second click before the find: one key", async (t) => {
  const f = actor(t, TWIG);
  await attempt(f);
  await pickpocket(f);
  tick(f, 6);
  assert.equal(carried(f, TWIG), 1);
  assert.equal(lines(f).filter(([, text]) => text === FOUND).length, 1);
});

// The empty pocket: rsprox.net 740 (revision 233, after the quest) t1738-1739, the sound with the find-nothing line.
test("clicking again with the key in hand finds nothing", async (t) => {
  const f = actor(t, TWIG);
  await attempt(f);
  tick(f, 3);
  await pickpocket(f);
  tick(f, 4);
  const [empty] = lines(f).filter(([, text]) => text === NOTHING);
  assert.deepEqual(sounds(f).at(-1), [empty[0], PICKPOCKET_SOUND]);
  assert.deepEqual(lines(f).map(([, text]) => text), [ATTEMPT, FOUND, ATTEMPT, NOTHING]);
  assert.equal(carried(f, TWIG), 1);
});

for (const [how, change] of [
  ["the player dies", (f) => f.player.setHitpoints(0)],
  ["the player logs out", (f) => { f.player.isRegistered = () => false; }],
  ["someone wakes the guard", (f) => f.guard.setNpcTransformationId(TWIG.awake)],
  ["the inventory fills", (f) => { for (let i = 0; i < 28; i++) f.player.getInventory().adds(core.ItemIdentifiers.BUCKET, 1); }],
]) {
  test(`no key when ${how} between the attempt and the find, and the next attempt works`, async (t) => {
    const f = actor(t, TWIG);
    await attempt(f);
    change(f);
    tick(f, 3);
    assert.equal(carried(f, TWIG), 0);
    assert.equal(lines(f).filter(([, text]) => text === FOUND).length, 0);
    const next = actor(t, TWIG);
    await attempt(next);
    tick(next);
    assert.equal(carried(next, TWIG), 1);
  });
}

test("walking off right after the attempt keeps the find", async (t) => {
  const f = actor(t, TWIG);
  await attempt(f);
  await f.connection.dispatch([{ type: "move", worldX: 2834, worldY: 10082, modifierFlags: 0, run: false }]);
  tick(f, 3);
  assert.equal(carried(f, TWIG), 1);
});
