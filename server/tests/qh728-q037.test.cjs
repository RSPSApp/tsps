// The Quest Helper route for Fairytale II - Cure a Queen (q037), stage 0 to completion with a real player: real packets, every
// plugin, the real transcripts, cache and map. Run from server/: node --test tests/qh728-q037.test.cjs (after yarn build).
//
// Quest Helper source: src/main/java/com/questhelper/helpers/quests/fairytaleii/FairytaleII.java
// at 06da90f982518a093f2fe1c9cfac5547fa7053d3. The stages are the recordings' (docs/quests/fairytale-ii-cure-a-queen/README.md).
//
// The test puts the player beside each step and gives them ordinary supplies; the ring travel between them is
// fairy-rings.test.cjs's. It is not a client playthrough and does not prove the Quest Helper overlay.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { h, PLACES, ATTR, CERTIFICATE, setup, enter, npc, until, ticksUntil, id, count, varbit, use, slotOf } = require('./fairytale-ii-harness.cjs');

let core;
before(async () => { await setup(); core = h.core; });
after(() => h.teardown());

const go = (f, tile) => { f.player.moveTo(new core.Location(...tile)); h.tick(f); };
const beside = ([x, y, z]) => [x, y - 1, z];
async function choose(f, ...picks) {
  for (const pick of picks) { await until(f, pick); await h.choose(f, pick); }
}
async function finish(f) {
  for (let i = 0; i < 60 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 2);
}
async function pickPocket(f, godfather) {
  const { Misc } = core, roll = Misc.randomInclusive;
  Misc.randomInclusive = () => 1;
  try { await h.talk(f, godfather, 3); } finally { Misc.randomInclusive = roll; }
  return h.shown(f)?.text;
}
const read = (f, option) => h.dispatch(f, { type: 'inventory_action', widgetId: core.CacheDefinitions.getComponentId('inventory:items'), itemId: id('NUFFS_CERTIFICATE'),
  slot: slotOf(f, 'NUFFS_CERTIFICATE'), option, optionIndex: option === 'Read' ? 2 : 3 });

test('stage 0 follows the mandatory route and completes on the native varbit', async (t) => {
  const f = enter(t, { place: 'martin' });
  const stage = () => h.stage(f);
  const martin = npc(f, 'MARTIN_THE_MASTER_GARDENER', 'martin');
  assert.equal(stage(), 0);
  await h.talk(f, martin);
  await choose(f, 'Ask about the quest.');
  await finish(f);
  assert.equal(stage(), 5);
  assert.equal(h.quest().isStarted(f.player), false, 'the cache unstarted state is inclusive up to 10');
  await h.talk(f, martin);
  await choose(f, 'Ask about the quest.');
  assert.equal(h.shown(f).text, 'So, have your vegetables grown yet?');
  await finish(f);
  const time = { player: f.player, ms: 6 * 60 * 1000, handledBy: [] };
  h.PM.emitCustomEvent('agent:advance-time', time);
  assert.ok(time.handledBy.includes('FairytaleIICureAQueen'));
  h.tick(f);
  assert.equal(stage(), 10);
  assert.equal(h.quest().isStarted(f.player), false);
  await h.talk(f, martin);
  await choose(f, 'Ask about the quest.', 'No.');
  await finish(f);
  assert.equal(stage(), 10, 'the offer stands after a refusal');
  await h.talk(f, martin);
  await choose(f, 'Ask about the quest.', 'Yes.');
  assert.deepEqual([stage(), varbit(f, 2326), h.quest().isStarted(f.player)], [20, 20, true]);
  await finish(f);

  // The grotto, the certificate, the sign.
  go(f, [2387, 4471, 0]);
  ticksUntil(f, () => stage() === 30, 'the sweep');
  assert.equal(varbit(f, 2339), 1);
  await finish(f);
  await h.clickObject(f, 16315, [2389, 4471]);
  assert.deepEqual([count(f, 'NUFFS_CERTIFICATE'), varbit(f, 2327)], [1, 2]);
  await finish(f);
  await read(f, 'Study');
  assert.deepEqual([stage(), varbit(f, 2336), f.player.getInterfaceId()], [30, 1, 424]);
  go(f, PLACES.sign);
  await h.dispatch(f, { type: 'object_option', id: 16307, x: 2409, y: 4369, clickType: 1 });
  ticksUntil(f, () => varbit(f, 2338) === 4, 'the sign', 6);

  // The Godfather's leave, then the hideout at 40.
  go(f, beside(PLACES.godfather));
  const godfather = npc(f, 'FAIRY_GODFATHER_2', 'godfather');
  await h.talk(f, godfather);
  await choose(f, 'Where is the Fairy Queen?', 'Where could she have been taken to?', 'Yes, okay.');
  await finish(f);
  assert.deepEqual([stage(), varbit(f, 2328), varbit(f, 2329)], [40, 1, 2]);
  go(f, beside(PLACES.nuff));
  const nuff = npc(f, 'FAIRY_NUFF', 'nuff');
  await h.talk(f, nuff);
  await until(f, "I've got terrible news!");
  assert.equal(stage(), 45);
  await finish(f);
  assert.deepEqual([stage(), varbit(f, 1808)], [50, 2]);

  // The pocket: a full pack takes nothing, then the secateurs; a lost pair is had again.
  go(f, beside(PLACES.godfather));
  const pocket = npc(f, 'FAIRY_GODFATHER', 'godfather'); // the form 1808 gives him from here on, with the option
  const spaces = f.player.getInventory().getFreeSlots();
  for (let i = 0; i < spaces; i++) f.player.getInventory().add(new core.Item(id('CHEESE'), 1), false);
  await pickPocket(f, pocket);
  h.ticks(f, 2);
  assert.ok(f.messages.some(({ text }) => text === "You don't have space to carry the secateurs"));
  assert.deepEqual([stage(), count(f, 'QUEENS_SECATEURS_2')], [50, 0]);
  f.player.getInventory().deleteNumber(id('CHEESE'), spaces);
  assert.ok((await pickPocket(f, pocket)).startsWith('You pick-pocket the Fairy Godfather'));
  assert.deepEqual([stage(), count(f, 'QUEENS_SECATEURS_2')], [60, 1]);
  await finish(f);
  f.player.getInventory().deleteNumber(id('QUEENS_SECATEURS_2'), 1);
  go(f, beside(PLACES.nuff));
  await h.talk(f, nuff);
  await until(f, 'Yes, but I seem to have lost them somewhere.');
  await finish(f);
  go(f, beside(PLACES.godfather));
  await pickPocket(f, pocket);
  await finish(f);
  assert.equal(count(f, 'QUEENS_SECATEURS_2'), 1);

  // The secateurs, the recipe, the planes.
  go(f, beside(PLACES.nuff));
  await h.talk(f, nuff);
  await until(f, 'You hand fairy Nuff');
  assert.equal(stage(), 60);
  await until(f, "Oh no! It didn't work!");
  assert.deepEqual([stage(), count(f, 'QUEENS_SECATEURS_2'), varbit(f, 1808)], [65, 0, 1]);
  await finish(f);
  assert.equal(stage(), 70);
  go(f, PLACES.goraks);
  assert.equal(varbit(f, 2331), 1);
  const gorak = h.spawn(f, core.NpcIdentifiers.GORAK, [3045, 5333, 0]);
  gorak.getCombat().addDamage(f.player, 112);
  gorak.setHitpoints(0);
  gorak.appendDeath();
  ticksUntil(f, () => varbit(f, 2382) === 1, 'the kill', 12);
  assert.ok(core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), id('GORAK_CLAWS'), new core.Location(3045, 5333, 0), null));

  // The potion, and the Queen.
  go(f, PLACES.bed);
  for (const item of ['STAR_FLOWER', 'GORAK_CLAWS', 'VIAL_OF_WATER', 'PESTLE_AND_MORTAR']) f.player.getInventory().add(new core.Item(id(item), 1), false);
  await use(f, 'STAR_FLOWER', 'VIAL_OF_WATER');
  h.ticks(f, 2);
  assert.deepEqual([count(f, 'MAGIC_ESSENCE_UNF_'), stage()], [1, 72]);
  await use(f, 'PESTLE_AND_MORTAR', 'GORAK_CLAWS');
  h.tick(f);
  await use(f, 'GORAK_CLAW_POWDER', 'MAGIC_ESSENCE_UNF_');
  h.ticks(f, 2);
  assert.deepEqual([count(f, 'MAGIC_ESSENCE_4_'), count(f, 'MAGIC_ESSENCE_3_'), stage()], [0, 1, 73]);
  await f.connection.dispatch([{ type: 'item_on_object', objectId: 16316, x: 2351, y: 4457, itemId: id('MAGIC_ESSENCE_3_'), slot: slotOf(f, 'MAGIC_ESSENCE_3_'), widgetId: core.Inventory.INTERFACE_ID << 16 }]);
  ticksUntil(f, () => stage() === 75, 'the pour', 6);
  assert.equal(count(f, 'MAGIC_ESSENCE_2_'), 1);
  h.ticks(f, 7);
  assert.equal(stage(), 80);
  const { HERBLORE, THIEVING } = core.Skill, skills = f.player.getSkillManager();
  const before = [skills.getExperience(HERBLORE), skills.getExperience(THIEVING)];
  go(f, beside(PLACES.nuff));
  await h.talk(f, nuff);
  assert.equal(h.shown(f).who, 'Fairy Queen');
  await until(f, 'The Fairy Queen gives you an XP lamp.');
  const paid = () => [skills.getExperience(HERBLORE) - before[0], skills.getExperience(THIEVING) - before[1], count(f, 'ANTIQUE_LAMP_2')];
  assert.deepEqual([stage(), h.quest().isComplete(f.player), varbit(f, 2326), paid()], [90, true, 90, [3500, 2500, 1]], 'cache DB row 47 requires varbit 2326 >= 90');
  await h.continueLine(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  assert.deepEqual([varbit(f, 2326), paid()], [90, [3500, 2500, 1]], 'a login pays nothing again');
});

test('legacy durable 80 saves migrate to the native completion value', (t) => {
  const f = enter(t, { stage: 80 });
  assert.deepEqual([h.stage(f), varbit(f, 2326), h.quest().isComplete(f.player), count(f, 'ANTIQUE_LAMP_2')], [90, 90, true, 0], 'migration does not re-award');
  // 80 is also the awake Queen before her reward (FairyTale2 2419-2532): the pour's mark keeps it.
  const awake = enter(t, { stage: 80, attributes: { [ATTR.woke]: 1 } });
  assert.deepEqual([h.stage(awake), h.quest().isComplete(awake.player)], [80, false]);
});

test('a certificate still held: every shelf is broken glass', async (t) => {
  const f = enter(t, { place: 'room', stage: 30, attributes: CERTIFICATE, items: ['NUFFS_CERTIFICATE'] });
  await h.clickObject(f, 16218, [2389, 4470]);
  assert.equal(h.shown(f).text, "You don't find anything useful, just some glass from a broken vial.");
  assert.equal(count(f, 'NUFFS_CERTIFICATE'), 1);
});

test('the first room entry owns the pan until completion and does not replay', (t) => {
  const f = enter(t, { stage: 20, at: [2388, 4468, 0] });
  h.ticks(f, 3);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, 'the doorway does not start it');
  go(f, [2388, 4470, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  ticksUntil(f, () => h.stage(f) === 30, 'the sweep', 26);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const pans = f.sent.filter(([, kind]) => kind === 'sendCameraMoveTo').length;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  go(f, [2388, 4465, 0]);
  go(f, [2388, 4470, 0]);
  h.ticks(f, 8);
  assert.deepEqual([varbit(f, 2339), f.sent.filter(([, kind]) => kind === 'sendCameraMoveTo').length], [1, pans]);
});
