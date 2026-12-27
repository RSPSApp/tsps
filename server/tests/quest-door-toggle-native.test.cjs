// From server/: node --test tests/quest-door-toggle-native.test.cjs
// Quest-locked doors and gates whose names are in Doors.plugin's list. Doors.plugin registers its
// Open before the quests do, so a quest's own onObjectInteraction never saw these clicks and the
// door simply opened. Each quest now guards its door on "door:toggle". The clicks below are real
// object_option packets on the real map; watchHandlers records the plugin that took each one.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const { diver } = require('./helpers/great-brain-robbery.cjs')(h);

before(async () => {
  await h.setup([[2594, 3361], [2588, 9408], [2158, 4566], [3589, 4568], [3805, 2844]]);
});
after(() => h.teardown());

const tile = (x, y, z = 0) => new h.core.Location(x, y, z);
/** On the real map: at stage 18 the monastery inside is the player's own copy. */
const where = (f) => {
  const l = f.player.getLocation();
  const m = f.player.getPrivateArea()?.toMap?.(l) ?? l;
  return [m.getX(), m.getY(), m.getZ()];
};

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
  if (key === 'great_brain_robbery') return diver(t, { at, stage, items });
  return h.actor(t, { at, stage, items, done: [] });
}

/** Game messages and dialogue lines, as plain text. */
const heard = (f) => [...f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, '')), ...f.said.map((s) => s.text)];

for (const stage of [16, 17, 18, 19, 20]) {
  test(`Great Brain Robbery: blown door crosses both ways at stage ${stage}`, async (t) => {
    const f = actor(t, 'great_brain_robbery', stage, [3804, 2844, 0]);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 3);
    const door = h.core.MapObjects.get(22119, tile(3805, 2844), null);
    assert.ok(door, 'real map entrance');
    assert.equal(h.core.ObjectDefinition.forPlayer(22119, f.player).id, 22118, 'blown multiloc');
    assert.equal(h.core.RegionManager.blocked(tile(3805, 2844), null), true, 'door tile retains collision');
    for (const toX of [3806, 3804]) {
      const fromX = where(f)[0];
      const calls = f.calls.length;
      const own = f.player.getPrivateArea()?.fromMap(tile(3805, 2844));
      await f.connection.dispatch([{ type: 'object_option', id: 22119, x: own?.getX() ?? 3805, y: own?.getY() ?? 2844, clickType: 1 }]);
      const positions = [];
      for (let i = 0; i < 6; i++) { h.tick(f); positions.push(where(f)[0]); }
      // Into and out of the player's own monastery the door puts them on the other side (RSProx 20261225T122747-4522a0d 3479, 3499).
      if (stage === 18) assert.deepEqual(positions, Array(6).fill(toX), 'at once');
      else assert.deepEqual(positions.slice(0, 4), [fromX, fromX, 3805, toX], 'pause then one walked tile per tick');
      assert.deepEqual(where(f), [toX, 2844, 0]);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, 'hold released');
      assert.equal(f.player.hasFlag('movement:ignore-clipping'), false, 'no borrowed collision flag');
      assert.equal(h.core.MapObjects.get(22119, tile(3805, 2844), null), door, 'no loc swap');
      assert.deepEqual(f.calls.slice(calls).filter((c) => c.name === 'sendSoundEffect'), [], 'silent passage');
    }
  });
}

test('Great Brain Robbery: the unblown door refuses entry', async (t) => {
  const f = actor(t, 'great_brain_robbery', 15, [3804, 2844, 0]);
  await h.clickObject(f, 22119, [3805, 2844]);
  assert.deepEqual(where(f), [3804, 2844, 0]);
  assert.ok(heard(f).some((s) => /give away the monks' plan/.test(s)));
});

test('Great Brain Robbery: entering normally reaches Mi-Gor and starts the confrontation', async (t) => {
  const f = actor(t, 'great_brain_robbery', 18, [3804, 2844, 0]);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await h.clickObject(f, 22119, [3805, 2844]);
  assert.deepEqual(where(f), [3806, 2844, 0]);
  const migor = [...h.core.World.getNpcs()].find((npc) => npc?.getId() === 547 && npc.getOwner?.() === f.player);
  assert.ok(migor, 'quest spawns Mi-Gor in the nave');
  await h.converse(f, () => h.talk(f, migor));
  assert.ok([...h.core.World.getNpcs()].some((npc) => npc?.getId() === 600 && npc.getOwner?.() === f.player),
    `native Confront spawns Barrelchest: ${JSON.stringify(heard(f))}`);
});

for (const interruption of ['logout', 'death', 'teleport']) {
  test(`Great Brain Robbery: ${interruption} releases a door walk`, async (t) => {
    const f = actor(t, 'great_brain_robbery', 16, [3804, 2844, 0]);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    await h.dispatch(f, { type: 'object_option', id: 22119, x: 3805, y: 2844, clickType: 1 });
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
    if (interruption === 'teleport') f.player.moveTo(tile(3803, 2843));
    else if (interruption === 'death') h.PM.emitPlayerDeath({ player: f.player });
    else h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    const stoppedAt = where(f);
    h.ticks(f, 6);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.hasFlag('movement:ignore-clipping'), false);
    assert.deepEqual(where(f), stoppedAt, 'canceled task never resumes');
  });
}

/** Plays out whatever dialogue is open, then lets the world settle. */
async function closeChat(f) {
  for (let i = 0; i < 10 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 3);
}

test('Sheep Herder: without the suit the pen gate stays shut, with the Wiki line', async (t) => {
  const seen = watchHandlers(t);
  const f = actor(t, 'sheep_herder', 1, [2593, 3361, 0]);
  await h.clickObject(f, 167, [2594, 3361]);
  await closeChat(f);
  assert.deepEqual(seen, ['Doors'], 'Doors takes the click and asks the quest on door:toggle');
  assert.ok(heard(f).includes("It doesn't look very safe in there. I'm not going in without decent protective clothing."),
    JSON.stringify(heard(f)));
  assert.ok(where(f)[0] <= 2594, 'still west of the gate, outside the pen');
  assert.ok(h.core.MapObjects.get(167, tile(2594, 3361), null), 'the gate stays shut');
});

test('Sheep Herder: a suited player is taken through and the gate shuts behind them', async (t) => {
  const { Equipment, Item, ItemIdentifiers: I } = h.core;
  const suited = actor(t, 'sheep_herder', 1, [2593, 3361, 0]);
  suited.player.getEquipment().setItem(Equipment.BODY_SLOT, new Item(I.PLAGUE_JACKET, 1));
  suited.player.getEquipment().setItem(Equipment.LEG_SLOT, new Item(I.PLAGUE_TROUSERS, 1));
  await h.clickObject(suited, 167, [2594, 3361]);
  h.ticks(suited, 4);
  assert.ok(where(suited)[0] >= 2595, `inside the pen, at ${where(suited)}`);
  assert.ok(h.core.MapObjects.get(167, tile(2594, 3361), null), 'the gate is shut again');

  const unsuited = actor(t, 'sheep_herder', 1, [2593, 3362, 0]);
  await h.dispatch(unsuited, { type: 'move', x: 2596, y: 3362 });
  h.ticks(unsuited, 8);
  assert.ok(where(unsuited)[0] <= 2594, `nobody follows in unsuited, at ${where(unsuited)}`);
});

test('Watchtower: the enclave gate is locked tight', async (t) => {
  const seen = watchHandlers(t);
  const f = actor(t, 'watchtower', 0, [2588, 9409, 0]);
  await h.clickObject(f, 2815, [2588, 9408]);
  h.ticks(f, 3);
  assert.deepEqual(seen, ['Doors'], 'Doors takes the click and asks the quest on door:toggle');
  assert.ok(heard(f).some((m) => /locked tight/.test(m)), JSON.stringify(heard(f)));
  assert.ok(h.core.MapObjects.get(2815, tile(2588, 9408), null), 'the gate stays shut');
});

test("Underground Pass: the witch's door stays shut and the witch is heard inside", async (t) => {
  const seen = watchHandlers(t);
  const f = actor(t, 'underground_pass', 0, [2158, 4565, 1]);
  await h.clickObject(f, 3270, [2158, 4566]);
  h.ticks(f, 3);
  assert.deepEqual(seen, ['Doors'], 'Doors takes the click and asks the quest on door:toggle');
  assert.ok(heard(f).some((m) => /Inside you hear a witch/.test(m)), JSON.stringify(heard(f)));
  assert.ok(h.core.MapObjects.get(3270, tile(2158, 4566, 1), null), 'the door stays shut');
});

test('Underground Pass: the cat goes back, then the player walks in, takes the doll and walks out', async (t) => {
  const { ItemIdentifiers: I } = h.core;
  // Stage 7: Niloof has sent the player to the witch (varp 161, capture t4104).
  const f = actor(t, 'underground_pass', 7, [2158, 4565, 1], [I.WITCHS_CAT]);
  await h.clickObject(f, 3270, [2158, 4566]);
  await closeChat(f);
  assert.equal(f.player.getInventory().getAmount(I.WITCHS_CAT), 0, 'Open with the cat returns it');
  assert.ok(h.core.MapObjects.get(3270, tile(2158, 4566, 1), null), 'still shut after the cat');

  await h.clickObject(f, 3270, [2158, 4566]);
  h.ticks(f, 4);
  assert.ok(heard(f).includes('...the witch is busy talking to her cat.'), JSON.stringify(heard(f)));
  assert.ok(where(f)[0] < 2158, `inside the house, at ${where(f)}`);
  assert.ok(h.core.MapObjects.get(3270, tile(2158, 4566, 1), null), 'the door shut behind them');

  await h.clickObject(f, 3272, [2157, 4564]);
  await closeChat(f);
  assert.equal(f.player.getInventory().getAmount(I.DOLL_OF_IBAN), 1, 'the doll from the chest');
  assert.equal(h.stage(f), 8, 'the chest searched (capture t4417)');

  await h.clickObject(f, 3270, [2158, 4566]);
  h.ticks(f, 4);
  assert.ok(where(f)[0] >= 2158, `out again, at ${where(f)}`);
});

test('Curse of Arrav: the base inner door is securely locked and leaves the base key alone', async (t) => {
  const BASE_KEY = 30311;
  const DOOR = [3589, 4568];
  const seen = watchHandlers(t);
  const f = actor(t, 'curse_of_arrav', 44, [3590, 4568, 0], [BASE_KEY]);
  await h.clickObject(f, 50529, DOOR);
  await closeChat(f);
  assert.deepEqual(seen, ['Doors']);
  assert.ok(heard(f).includes('The door is securely locked.'), JSON.stringify(heard(f)));
  assert.equal(f.player.getInventory().getAmount(BASE_KEY), 1, 'the key is kept');
  assert.ok(where(f)[0] >= 3589, 'not let through');
  assert.ok(h.core.MapObjects.get(50529, tile(...DOOR), null), 'the door stays shut');
});
