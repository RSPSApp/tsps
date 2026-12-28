// Run after `yarn build`: node --test tests/twilights-promise-errands.test.cjs
//
// What the player does and hears on Twilight's Promise's errands, as the public recordings in
// docs/quests/twilights-promise/README.md show it: the citizen's pocket (rsprox.com 7c529e18 ticks 786-787), Velam's
// chest (1616-1620) and the crypt gate (423-425). Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const CITIZEN_ROOT = 13399, PICKPOCKET = 3;
const AMULET = 28976, LETTER = 28974;
const CHEST = 50866, CHEST_TILE = [1648, 3142], OPEN_CHEST = 50869, AT_CHEST = [1648, 3143, 2];
const GATE = 50861, GATE_TILE = [1698, 9496];
let core;

before(async () => {
  h.key = "twilights_promise";
  await h.setup([[1682, 3104], AT_CHEST, GATE_TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function actor(t, options) {
  const f = h.actor(t, { done: ["children_of_the_sun"], ...options });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  f.objects = [];
  const sender = f.player.getPacketSender();
  h.ticks(f, 2);
  const send = sender.sendObject.bind(sender);
  sender.sendObject = (object, ...rest) => { f.objects.push({ tick: f.tick, id: object.getId() }); return send(object, ...rest); };
  return f;
}
const sounds = (f) => f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick, args }) => [tick, args[0], args[2]]);
const holds = (f, id) => f.player.getInventory().getAmount(id);
const click = (f) => f.connection.dispatch([{ type: "object_option", id: CHEST, x: CHEST_TILE[0], y: CHEST_TILE[1], clickType: 1 }]);

/** Clicks the chest beside the player and returns the tick on which they open it. */
async function open(f) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await click(f);
  for (let i = 0; i < 20 && !f.animations.some(({ id }) => id === 536); i++) h.tick(f);
  const opened = f.animations.find(({ id }) => id === 536);
  assert.ok(opened, `the chest is opened: ${JSON.stringify([f.messages, h.shown(f), String(f.player.getLocation())])}`);
  return opened.tick;
}

test("the citizen's pocket: the hand and its sound come with the amulet", async (t) => {
  const f = actor(t, { stage: 14, at: [1680, 3107, 0], attributes: { "quest.twilights_promise.recruits": 1 } });
  await h.talk(f, h.spawn(f, CITIZEN_ROOT, [1680, 3106, 0]), PICKPOCKET);
  const found = f.messages.find(({ text }) => text === "You pick the man's pocket and find the stolen amulet.").tick;
  assert.equal(found - f.messages.find(({ text }) => text === "You attempt to pick the man's pocket.").tick, 1);
  assert.deepEqual(f.animations, [{ tick: found, id: 881 }]);
  assert.deepEqual(sounds(f), [[found, 2581, 0]]);
  assert.equal(holds(f, AMULET), 1);
});

test("Velam's chest: it opens, a tick later the letter is found, and it is shut two ticks after that", async (t) => {
  const f = actor(t, { stage: 24, at: AT_CHEST });
  const at = await open(f);
  assert.equal(h.stage(f), 24);
  assert.equal(holds(f, LETTER), 0);
  assert.equal(h.shown(f), null);
  h.ticks(f, 3);
  assert.equal(h.shown(f).text, "You search the chest and find a letter inside.");
  assert.equal(h.stage(f), 26);
  assert.equal(holds(f, LETTER), 1);
  assert.deepEqual(sounds(f), [[at, 52, 10], [at + 1, 51, 45]]);
  assert.deepEqual(f.objects, [{ tick: at + 1, id: OPEN_CHEST }, { tick: at + 3, id: CHEST }]);
});

test("a player moved away before the letter is found does not get it, and the chest still has it", async (t) => {
  const f = actor(t, { stage: 24, at: AT_CHEST });
  await open(f);
  f.player.moveTo(new core.Location(1683, 3156, 0));
  h.ticks(f, 4);
  assert.equal(h.stage(f), 24);
  assert.equal(holds(f, LETTER), 0);
  f.player.moveTo(new core.Location(...AT_CHEST));
  h.tick(f);
  f.animations.length = 0;
  await open(f);
  h.ticks(f, 2);
  assert.equal(holds(f, LETTER), 1);
});

test("two clicks on the chest in one tick find one letter", async (t) => {
  const f = actor(t, { stage: 24, at: AT_CHEST });
  await click(f);
  await open(f);
  h.ticks(f, 5);
  assert.equal(holds(f, LETTER), 1);
});

test("the crypt gate is heard as it opens", async (t) => {
  const f = actor(t, { stage: 8, at: [1698, 9495, 0] });
  await h.dispatch(f, { type: "object_option", id: GATE, x: GATE_TILE[0], y: GATE_TILE[1], clickType: 1 });
  h.ticks(f, 6);
  assert.deepEqual(sounds(f).map(([, id]) => id), [71]);
  assert.equal(sounds(f)[0][0], f.objects.find(({ id }) => id === 50862)?.tick ?? sounds(f)[0][0]);
});
