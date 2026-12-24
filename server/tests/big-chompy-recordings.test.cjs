// Run after `yarn build`: node --test tests/big-chompy-recordings.test.cjs
//
// Big Chompy Bird Hunting against its public recordings (docs/quests/big-chompy-bird-hunting/README.md, "Public
// recordings", which lists them with their ticks). Real packets, plugins, cache and map; each tick runs as World.process does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const RANTZ = 1470;
const RANTZ_AT = [2630, 2980, 0], BY_RANTZ = [2630, 2981, 0];
const SCROLL_MODEL = (153 << 16) | 5;
let core, I;

before(async () => {
  h.key = "big_chompy_bird_hunting";
  await h.setup([[2630, 2980], [2636, 2966], [2600, 2965]], { definitions: true });
  ({ core } = h);
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, { stage = 0, items = [], at = BY_RANTZ } = {}) {
  const f = h.actor(t, { stage, at, done: [] });
  for (const [id, count] of items) f.player.getInventory().add(new core.Item(id, count), false);
  return f;
}
const amount = (f, id) => f.player.getInventory().getAmount(id);

/** Every call of these packet methods, with the tick it was made on. */
function sent(f, ...names) {
  const calls = [], sender = f.player.getPacketSender();
  for (const name of names) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { calls.push({ tick: f.tick, name, args }); return send(...args); };
  }
  return calls;
}

test("the reward scroll: the bow's size and place, and the jingle", async (t) => {
  const f = actor(t, { stage: 60, items: [[I.SEASONED_CHOMPY, 1]] });
  const calls = sent(f, "sendJingle", "sendInterfacePosition");
  await h.converse(f, () => h.talk(f, h.spawn(f, RANTZ, RANTZ_AT)));
  assert.equal(h.stage(f), 65);
  assert.deepEqual(calls.map(({ name, args }) => [name, ...args]).filter(([name, uid]) => name === "sendJingle" || uid === SCROLL_MODEL),
    [["sendJingle", 154, 0], ["sendInterfacePosition", SCROLL_MODEL, 78, 128]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === SCROLL_MODEL)
    .map(({ args }) => args.slice(1)), [[I.OGRE_BOW, 400]]);
});
