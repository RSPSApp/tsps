// Run after `yarn build`: node --test tests/enakhras-lament-sandstone.test.cjs
//
// Handing Lazim the sandstone and splitting blocks, as rsprox.com 545344dee44043a1aa9cb3153306871d (2755-3325),
// 7471478c65284343bc2a59e9b52ddf2f (3824-4086) and 83712eb7ebc848708a2dd6e982931bbd (930-1500) show them.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const BASE_KG = 'quest.enakhras_lament.base-kg', BODY_KG = 'quest.enakhras_lament.body-kg';
const BUSY = 12393, CARRYING = 1617, BASE_BLURB = 1561;
const AT = [3190, 2926, 0];
let I;

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3190, 2925]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const sent = (f, id) => f.player.getPacketSender().getVarbit(id);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const lazim = (f) => h.spawn(f, 6150, [3191, 2926, 0]);
const why = (kg) => `Why won't you take more than ${kg} kg of stone?`;
const until = async (f, test, step = () => h.continueLine(f)) => {
  for (let i = 0; i < 12 && !test(h.shown(f)); i++) await step();
  assert.ok(test(h.shown(f)), JSON.stringify(h.shown(f)));
};
/** What an actor does from here on: [animation or graphic, its height]. */
function acts(t, actor) {
  const log = [];
  t.mock.method(actor, 'performAnimation', (animation) => { log.push(animation.getId()); });
  t.mock.method(actor, 'performGraphic', (graphic) => { log.push([graphic.getId(), graphic.getHeight()]); });
  return log;
}
const HIGH_ALCHEMY = [713, [113, 92]], ALCHEMY_SOUND = 97;
const cast = (f) => f.calls.filter(({ name, args }) => name === 'sendSoundEffect' && args[0] === ALCHEMY_SOUND).length;
const menu = (line) => line?.who === 'menu';
/** Opens the block menu, and returns its options. */
async function offer(f) {
  await until(f, menu);
  await h.choose(f, 'Yes, I have more stone.');
  await until(f, menu);
  return h.shown(f).text.split('|');
}
/** Slot 0's chisel on slot 1's block. */
const useChisel = (f) => h.dispatch(f, { type: 'inventory_use_on', slot: 0, itemId: I.CHISEL, target: { kind: 'inventory', slot: 1 } });
async function handOver(f, option) {
  await h.choose(f, option);
  await h.continueLine(f);
}

test('Lazim takes only what fits, shows what he carries, and hands the block over as the talk closes', async (t) => {
  const f = h.actor(t, { stage: 1, at: AT });
  f.player.getInventory().adds(I.SANDSTONE_10KG_, 4);
  f.player.getInventory().adds(I.SANDSTONE_2KG_, 1);
  const npc = lazim(f), his = acts(t, npc);
  await h.talk(f, npc);
  for (const kg of [10, 20, 30]) {
    assert.deepEqual(await offer(f), ["Here's a large 10 kg block.", "Here's a small 2 kg block.", why(32)]);
    await handOver(f, "Here's a large 10 kg block.");
    assert.deepEqual([h.shown(f).text, sent(f, CARRYING)], ['Thank you, adventurer.', kg]);
  }
  assert.deepEqual(await offer(f), ["Here's a small 2 kg block.", why(32)], 'a fourth 10 kg block no longer fits');
  await handOver(f, "Here's a small 2 kg block.");
  assert.equal(sent(f, CARRYING), 32);
  // 2976-2980: nothing on the line before; he casts, not the player, as this one shows.
  const ours = acts(t, f.player);
  await until(f, (line) => line?.text.startsWith("That's enough for the base"));
  assert.deepEqual([his, cast(f)], [[], 0]);
  await until(f, (line) => line?.text.startsWith('Here you are, adventurer.'));
  assert.deepEqual([his, ours, cast(f)], [HIGH_ALCHEMY, [], 1]);
  assert.deepEqual([amount(f, I.SANDSTONE_32KG_), h.stage(f), sent(f, CARRYING)], [0, 1, 32], 'not yet');
  await until(f, (line) => line === null);
  assert.deepEqual([amount(f, I.SANDSTONE_32KG_), h.stage(f), sent(f, CARRYING), sent(f, BASE_BLURB)], [1, 2, 0, 1]);
  assert.equal(amount(f, I.SANDSTONE_10KG_), 1);
});

test('the body takes 20 kg and comes on its last line', async (t) => {
  const f = h.actor(t, { stage: 4, at: AT, attributes: { [BASE_KG]: 32, [BODY_KG]: 8 } });
  f.player.getInventory().adds(I.SANDSTONE_10KG_, 1);
  f.player.getInventory().adds(I.SANDSTONE_2KG_, 1);
  assert.equal(sent(f, CARRYING), 8);
  const npc = lazim(f), his = acts(t, npc);
  await h.talk(f, npc);
  assert.deepEqual(await offer(f), ["Here's a large 10 kg block.", "Here's a small 2 kg block.", why(20)]);
  await handOver(f, "Here's a large 10 kg block.");
  await until(f, (line) => line?.text.startsWith('I need 2 kg more stone to make the body.'));
  assert.deepEqual(await offer(f), ["Here's a small 2 kg block.", why(20)]);
  await handOver(f, "Here's a small 2 kg block.");
  await until(f, (line) => line?.text.startsWith('All you have to do with it'));
  assert.deepEqual([his, f.animations, amount(f, I.SANDSTONE_20KG_)], [HIGH_ALCHEMY, [], 0]);
  await h.continueLine(f);
  assert.deepEqual([amount(f, I.SANDSTONE_20KG_), h.stage(f), sent(f, CARRYING)], [1, 5, 0]);
});

test('one who leaves before the block comes gets it, once, at the next talk', async (t) => {
  const f = h.actor(t, { stage: 1, at: AT, attributes: { [BASE_KG]: 30 } });
  f.player.getInventory().adds(I.SANDSTONE_2KG_, 1);
  const npc = lazim(f);
  await h.talk(f, npc);
  await offer(f);
  await handOver(f, "Here's a small 2 kg block.");
  await until(f, (line) => line?.text.startsWith('Here you are, adventurer.'));
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(3192, 2923, 0));
  h.ticks(f, 3);
  assert.deepEqual([amount(f, I.SANDSTONE_32KG_), h.stage(f)], [0, 1]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await h.converse(f, () => h.talk(f, npc));
  assert.deepEqual([amount(f, I.SANDSTONE_32KG_), h.stage(f)], [1, 2]);
  await h.converse(f, () => h.talk(f, npc));
  assert.equal(amount(f, I.SANDSTONE_32KG_), 1);
});

test('a block is split only after a yes, with the chisel heard and seen', async (t) => {
  const f = h.actor(t, { stage: 1, items: [I.CHISEL, I.SANDSTONE_10KG_], at: AT });
  const chisel = () => useChisel(f);
  await chisel();
  assert.deepEqual(h.shown(f), { who: 'menu', text: 'Yes.|No.', title: 'Do you want to split this block into smaller pieces?' });
  assert.equal(sent(f, BUSY), 1);
  await h.choose(f, 'No.');
  assert.deepEqual([amount(f, I.SANDSTONE_10KG_), sent(f, BUSY), f.animations.length], [1, 0, 0]);
  await chisel();
  await h.choose(f, 'Yes.');
  assert.deepEqual([amount(f, I.SANDSTONE_10KG_), amount(f, I.SANDSTONE_5KG_), sent(f, BUSY)], [0, 2, 0]);
  assert.deepEqual(f.animations.map(({ id }) => id), [1248]);
  assert.ok(f.calls.some(({ name, args }) => /Sound/.test(name) && args[0] === 1553));
});

test('a full bag keeps its block whole, and a yes after the block is gone makes nothing', async (t) => {
  const f = h.actor(t, { stage: 1, items: [I.CHISEL, I.SANDSTONE_5KG_], at: AT });
  f.player.getInventory().adds(I.SANDSTONE_1KG_, 25);
  const pieces = () => [I.SANDSTONE_5KG_, I.SANDSTONE_2KG_, I.SANDSTONE_1KG_].map((id) => amount(f, id));
  await useChisel(f);
  await h.choose(f, 'Yes.'); // one slot free, two needed
  assert.deepEqual(pieces(), [1, 0, 25]);
  assert.ok(f.messages.some(({ text }) => text === "You don't have enough inventory space."));
  f.player.getInventory().deleteNumber(I.SANDSTONE_1KG_, 1);
  await useChisel(f);
  await h.choose(f, 'Yes.');
  assert.deepEqual(pieces(), [0, 2, 25]);
  f.player.getInventory().resetItems();
  f.player.getInventory().adds(I.CHISEL, 1);
  f.player.getInventory().adds(I.SANDSTONE_5KG_, 1);
  await useChisel(f);
  f.player.getInventory().deleteNumber(I.SANDSTONE_5KG_, 1);
  await h.choose(f, 'Yes.');
  assert.deepEqual(pieces(), [0, 0, 0]);
});

const DELIVERIES = {
  base: { stage: 1, next: 2, attribute: BASE_KG, kg: 32, block: 'SANDSTONE_32KG_', carved: 'SANDSTONE_BASE' },
  body: { stage: 4, next: 5, attribute: BODY_KG, kg: 20, block: 'SANDSTONE_20KG_', carved: 'SANDSTONE_BODY' },
};
for (const [name, { stage, next, attribute, kg, block, carved }] of Object.entries(DELIVERIES)) {
  test(`the ${name} he has made comes once, at the end of his talk, and with a full pack at a later one`, async (t) => {
    const f = h.actor(t, { stage, at: AT, attributes: { [attribute]: kg } });
    const npc = lazim(f);
    f.player.getInventory().adds(I.SANDSTONE_1KG_, 28);
    await h.converse(f, () => h.talk(f, npc));
    assert.deepEqual([amount(f, I[block]), h.stage(f), sent(f, CARRYING)], [0, stage, kg], 'no room for it');
    f.player.getInventory().deleteNumber(I.SANDSTONE_1KG_, 28);
    await h.talk(f, npc);
    for (let i = 0; i < 10 && h.shown(f); i++) { assert.equal(amount(f, I[block]), 0, h.shown(f).text); await h.continueLine(f); }
    assert.deepEqual([amount(f, I[block]), h.stage(f), sent(f, CARRYING)], [1, next, 0]);
    await h.converse(f, () => h.talk(f, npc));
    assert.equal(amount(f, I[block]), 1);
  });

  test(`the ${name} is handed over again when it is dropped, not when it or what it was carved into is banked`, async (t) => {
    const f = h.actor(t, { stage: next, at: AT, attributes: { [attribute]: kg } });
    const npc = lazim(f), bank = f.player.getBank(0);
    for (const item of [I[block], I[carved]]) {
      bank.add(new h.core.Item(item, 1), false);
      await h.converse(f, () => h.talk(f, npc));
      assert.deepEqual([amount(f, I[block]), amount(f, I[carved])], [0, 0]);
      bank.deleteNumber(item, 1);
      f.player.getInventory().adds(item, 1);
      await h.converse(f, () => h.talk(f, npc));
      assert.equal(amount(f, I[block]) + amount(f, I[carved]), 1);
      f.player.getInventory().deleteNumber(item, 1);
    }
    await h.converse(f, () => h.talk(f, npc));
    assert.equal(amount(f, I[block]), 1, 'dropped');
  });
}

test('the question about a block lets go however it closes, and a yes needs the chisel still', async (t) => {
  const leave = {
    Escape: (f) => f.connection.dispatch([{ type: 'interface_close' }]),
    'a walk': (f) => f.connection.dispatch([{ type: 'move', worldX: AT[0], worldY: AT[1] - 2, modifierFlags: 0, run: false }]),
    'a teleport': (f) => { f.player.moveTo(new h.core.Location(3222, 3218, 0)); f.player.getPacketSender().sendInterfaceRemoval(); },
    'a death': (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  };
  for (const [label, out] of Object.entries(leave)) {
    const f = h.actor(t, { stage: 1, items: [I.CHISEL, I.SANDSTONE_10KG_], at: AT });
    await useChisel(f);
    assert.equal(sent(f, BUSY), 1, label);
    await out(f);
    h.ticks(f, 3);
    assert.deepEqual([sent(f, BUSY), h.shown(f), amount(f, I.SANDSTONE_5KG_)], [0, null, 0], label);
  }
  const f = h.actor(t, { stage: 1, items: [I.CHISEL, I.SANDSTONE_10KG_], at: AT });
  await useChisel(f);
  f.player.getInventory().deleteNumber(I.CHISEL, 1);
  await h.choose(f, 'Yes.');
  assert.deepEqual([amount(f, I.SANDSTONE_10KG_), amount(f, I.SANDSTONE_5KG_), sent(f, BUSY)], [1, 0, 0]);
});
