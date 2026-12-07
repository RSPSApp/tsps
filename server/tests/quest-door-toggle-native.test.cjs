// From server/: node --test tests/quest-door-toggle-native.test.cjs
// Quest-locked doors and gates whose names are in Doors.plugin's list. Doors.plugin registers its
// Open before the quests do, so a quest's own onObjectInteraction never saw these clicks and the
// door simply opened. Each quest now guards its door on "door:toggle". The clicks below are real
// object_option packets on the real map; `handledBy` records the plugin that took each one.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

before(async () => {
  await h.setup([[2594, 3361], [2588, 9408], [2158, 4566], [3589, 4568]]);
});
after(() => h.teardown());

const tile = (x, y, z = 0) => new h.core.Location(x, y, z);
const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

/** Which plugin's hook left the object click handled. */
function watchHandlers(t) {
  const seen = [];
  const original = h.PM.executeHook;
  h.PM.executeHook = function (hook, event, ...rest) {
    const was = event?.handled === true;
    const result = original.call(this, hook, event, ...rest);
    if (!was && event?.handled === true && rest[0] === 'object_interaction') seen.push(hook.pluginName);
    return result;
  };
  t.after(() => { h.PM.executeHook = original; });
  return seen;
}

function actor(t, key, stage, at, items = []) {
  h.key = key;
  return h.actor(t, { at, stage, items, done: [] });
}

const texts = (f) => f.messages.map((m) => m.text);

test('Sheep Herder: the pen gate turns away a player without the protective suit', async (t) => {
  const seen = watchHandlers(t);
  const f = actor(t, 'sheep_herder', 1, [2593, 3361, 0]);
  await h.clickObject(f, 167, [2594, 3361]);
  h.ticks(f, 3);
  assert.deepEqual(seen, ['Doors'], 'Doors takes the click and asks the quest on door:toggle');
  assert.ok(texts(f).includes('You cannot enter without protective clothing.'), JSON.stringify(texts(f)));
  assert.ok(where(f)[0] <= 2594, 'still west of the gate, outside the pen');
  assert.ok(h.core.MapObjects.get(167, tile(2594, 3361), null), 'the gate stays shut');
});

test('Watchtower: the enclave gate is locked tight', async (t) => {
  const seen = watchHandlers(t);
  const f = actor(t, 'watchtower', 0, [2588, 9409, 0]);
  await h.clickObject(f, 2815, [2588, 9408]);
  h.ticks(f, 3);
  assert.deepEqual(seen, ['Doors'], 'Doors takes the click and asks the quest on door:toggle');
  assert.ok(texts(f).some((m) => /locked tight/.test(m)), JSON.stringify(texts(f)));
  assert.ok(h.core.MapObjects.get(2815, tile(2588, 9408), null), 'the gate stays shut');
});

test("Underground Pass: the witch's door stays shut and the witch is heard inside", async (t) => {
  const seen = watchHandlers(t);
  const f = actor(t, 'underground_pass', 0, [2158, 4565, 1]);
  await h.clickObject(f, 3270, [2158, 4566]);
  h.ticks(f, 3);
  assert.deepEqual(seen, ['Doors'], 'Doors takes the click and asks the quest on door:toggle');
  assert.ok(texts(f).some((m) => /Inside you hear a witch/.test(m)), JSON.stringify(texts(f)));
  assert.ok(h.core.MapObjects.get(3270, tile(2158, 4566, 1), null), 'the door stays shut');
});

test('Curse of Arrav: the base inner door needs the base key, used up on the way through', async (t) => {
  const BASE_KEY = 30311;
  const DOOR = [3589, 4568];
  const locked = actor(t, 'curse_of_arrav', 44, [3590, 4568, 0]);
  const seenLocked = watchHandlers(t);
  await h.clickObject(locked, 50529, DOOR);
  h.ticks(locked, 3);
  assert.deepEqual(seenLocked, ['Doors']);
  assert.ok(where(locked)[0] >= 3589, 'no key: still east of the door');
  assert.ok(h.core.MapObjects.get(50529, tile(...DOOR), null), 'the door stays shut');

  const f = actor(t, 'curse_of_arrav', 44, [3590, 4568, 0], [BASE_KEY]);
  await h.clickObject(f, 50529, DOOR);
  h.ticks(f, 3);
  assert.equal(f.player.getInventory().getAmount(BASE_KEY), 0, 'the key is used');
  assert.ok(where(f)[0] < 3589, 'stepped across, west of the door');
});