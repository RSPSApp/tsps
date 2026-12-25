// Run after `yarn build`: node --test tests/enakhras-lament-interruptions.test.cjs
//
// Every scene of Enakhra's Lament but the limb doors' (enakhras-lament-door-interruptions), broken into on every tick of it: a
// real death, a move away, a logout, and the clicks a player held in a scene can still send. No public recording shows any of
// these; what must hold is that nothing is taken, given or finished by a scene that was not seen to its end, and that the
// player always gets their controls back.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { after, before, test } = require('node:test');
const { h, LUMBRIDGE, VARROCK, CLICKS, TELEPORTS, where, near, send, equip, die, logout } = require('./helpers/enakhras-lament-exits.cjs');
const { Q, BUSY, WALL_PLACED, I, SCENES, setup, started, interruptEveryTick, sent, held, amount, state, useOn, assertFree } = require('./helpers/enakhras-lament-scenes.cjs');

before(setup);
after(() => h.teardown());

for (const name of Object.keys(SCENES)) if (!name.endsWith(' door')) interruptEveryTick(name);

test('outside a scene each of those clicks does what it says', async (t) => {
  const start = () => { const f = h.actor(t, { stage: 9, at: [3191, 2925, 0], attributes: { 'account:onboarded': true } }); equip(f); h.ticks(f, 2); return f; };
  for (const [label, packet] of Object.entries(TELEPORTS)) {
    const f = start();
    await send(f, packet(f));
    h.ticks(f, 9);
    assert.ok(near(f, VARROCK), `${label}: at ${where(f)}`);
  }
  const f = start(), was = state(f);
  await send(f, CLICKS['the run orb'](f));
  assert.equal(f.player.isRunningReturn(), !was[2], 'the run orb');
  await send(f, CLICKS['a walk'](f));
  h.ticks(f, 2);
  assert.notDeepEqual(where(f), was[0], 'a walk');
  for (const [label, slot] of [['an item to wear', I.LEATHER_BOOTS], ['a worn item', I.BLACK_CAPE]]) {
    const wears = () => f.player.getEquipment().getAmount(slot), before = wears();
    await send(f, CLICKS[label](f));
    h.tick(f);
    assert.notEqual(wears(), before, label);
  }
  const other = start();
  await send(other, CLICKS['an item dropped'](other));
  h.tick(other);
  assert.equal(amount(other, I.LEATHER_BOOTS), 0, 'an item dropped');
});

/**
 * What comes a tick after its click -> [where, how it starts, what has come, all of it, nothing, what comes to one whose
 * teleport has begun: they stand there a few ticks more].
 */
const TIMED = {
  'a stone from the rubble': [{ stage: 18, at: [3108, 9294, 1] }, (f) => h.dispatch(f, { type: 'object_option', id: 11040, x: 3108, y: 9295, clickType: 1 }),
    (f) => [amount(f, I.SANDSTONE_5KG_), Number(f.player.getAttribute(`${Q}rubble-taken`)) || 0], [1, 1], [0, 0], [1, 1]],
  "Enakhra's cry at the finished wall": [{ stage: 18, at: [3105, 9292, 1], items: () => [I.CHISEL], attributes: { [`${Q}bits`]: WALL_PLACED, [`${Q}wall-taken`]: 2 } },
    (f) => useOn(f, 11027, [3105, 9291], I.CHISEL), (f) => [f.said.filter(({ who }) => who === 'Enakhra').length], [1], [0], [0]],
};
for (const [name, [scene, start, come, all, none, casting]] of Object.entries(TIMED)) {
  test(`${name}: not for one who has left in the tick before it, and once for one who has not`, async (t) => {
    const LEAVING = { ...TELEPORTS, 'moved away': null, death: die, logout };
    for (const [label, exit] of Object.entries({ 'no click': null, ...CLICKS, ...LEAVING })) {
      const f = await started(t, { ...scene, async start(actor) {
        equip(actor);
        h.ticks(actor, 2);
        // The click is answered, and nothing has ticked since.
        await start(actor);
      } });
      const early = come(f);
      if (label === 'moved away') f.player.moveTo(new h.core.Location(...LUMBRIDGE));
      if (exit === die || exit === logout) exit(f);
      else if (exit) await send(f, exit(f));
      if (label === 'logout') f.player.isRegistered = () => false;
      h.ticks(f, 9);
      assert.deepEqual(early, none, `${label}: it does not come with the click`);
      if (label in TELEPORTS) assert.deepEqual(come(f), casting, label);
      else if (label in LEAVING) assert.deepEqual(come(f), none, label);
      else assert.deepEqual(come(f), all, label);
      assert.equal(sent(f, BUSY) || 0, label === 'logout' ? sent(f, BUSY) || 0 : 0, `${label}: busy`);
      if (label === 'logout') delete f.player.isRegistered;
    }
  });
}

/** An item that is dropped, banked or destroyed while the words before its use are open: [stage, tile, item, opening click]. */
const HAND_INS = {
  'the limb at its door': { ...SCENES['the north door'], item: 'STONE_RIGHT_ARM', open: (f) => h.clickObject(f, 11066, [3126, 9337]) },
  'the head at the pedestal': { ...SCENES['the pedestal'], item: 'STONE_HEAD_5', open: (f) => useOn(f, 10987, [3104, 9312], I.STONE_HEAD_5) },
  "the statue's head for Lazim": {
    ...SCENES['the fall'], item: 'STONE_HEAD', open: (f) => h.talk(f, [...h.core.World.getNpcs()].find((npc) => npc.getId() === 6150)),
  },
};
for (const [name, scene] of Object.entries(HAND_INS)) {
  test(`${name}, gone before the last word, starts nothing`, async (t) => {
    for (const banked of [false, true]) {
      const f = h.actor(t, { stage: scene.stage, at: scene.at, items: [I[scene.item]], attributes: scene.attributes ?? {} });
      await scene.open(f);
      assert.ok(h.shown(f), 'the words before it');
      f.player.getInventory().deleteNumber(I[scene.item], 1);
      if (banked) f.player.getBank(0).add(new h.core.Item(I[scene.item], 1), false);
      for (let i = 0; i < 14 && h.shown(f); i++) { assert.equal(held(f), false); await h.continueLine(f); }
      h.ticks(f, 3);
      assert.equal(h.stage(f), scene.stage);
      await assertFree(f, banked ? 'banked' : 'dropped');
      assert.equal(f.player.getBank(0).getAmount(I[scene.item]), banked ? 1 : 0);
    }
  });
}
