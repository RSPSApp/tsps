// Run after `yarn build`: node --test tests/enakhras-lament-lazim.test.cjs
//
// Lazim's offer, his directions and the statue's head, as rsprox.com 545344dee44043a1aa9cb3153306871d (2690-2765, 3492,
// 3890) and 7471478c65284343bc2a59e9b52ddf2f (3793, 4282, 4408-4422, 4796) show them. Real packets, every plugin.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const SURFACE = [3190, 2926, 0], IN_TEMPLE = [3127, 9324, 0];
const GUIDED = 1566, HANDED = 1567, SEEN_PEDESTAL = 1618;
const MADE = 'quest.enakhras_lament.head-made', WHERE = "Do you know where the statue's head is?";
let HEAD;

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3190, 2925], [3127, 9324]], { definitions: true });
  temple.spawnTemple();
  HEAD = h.core.ItemIdentifiers.STONE_HEAD;
});
after(() => h.teardown());

const sent = (f, id) => f.player.getPacketSender().getVarbit(id);
const heads = (f) => f.player.getInventory().getAmount(HEAD);
const fallen = () => temple.spawned.find((npc) => npc.getId() === 6151);
const ask = (f, picks = [WHERE]) => h.converse(f, () => h.talk(f, fallen()), picks);

function skilled(t, options, level = 60) {
  const f = h.actor(t, { at: SURFACE, ...options });
  for (const skill of ['CRAFTING', 'FIREMAKING', 'PRAYER', 'MAGIC']) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], level);
  return f;
}
const offer = (f, answer) => h.converse(f, () => h.talk(f, h.spawn(f, 6150, [3191, 2926, 0])), [answer]);

test('his offer is a question of its own, answered Yes or No', async (t) => {
  const yes = skilled(t, { stage: 0 });
  const said = await offer(yes, 'Yes.');
  assert.ok(said.includes("MENU[Start the Enakhra's Lament quest?]: Yes.|No."), JSON.stringify(said));
  assert.ok(said.includes('PLAYER: Of course!'));
  assert.equal(h.stage(yes), 1);
  const no = skilled(t, { stage: 0 });
  assert.ok((await offer(no, 'No.')).includes("PLAYER: I don't know, that sounds like a lot of work."));
  assert.equal(h.stage(no), 0);
  // Wiki: none of 50 Crafting, 45 Firemaking, 43 Prayer or 39 Magic is required to
  // start, so a player below all of them still gets the offer accepted.
  const weak = skilled(t, { stage: 0 }, 1);
  const accepted = await offer(weak, 'Yes.');
  assert.equal(h.stage(weak), 1, 'the skills are not required to start');
  assert.ok(accepted.includes('PLAYER: Of course!'), `the talk goes on: ${JSON.stringify(accepted)}`);
});

test("the way on is marked as the player asks for it, and the pedestal on reaching the middle floor", async (t) => {
  const f = h.actor(t, { stage: 10, at: IN_TEMPLE });
  assert.equal(sent(f, GUIDED), 0);
  await h.talk(f, fallen());
  for (let i = 0; i < 20 && h.shown(f)?.text !== 'How do I get further into the temple?'; i++) await h.continueLine(f);
  assert.deepEqual([sent(f, GUIDED), h.stage(f)], [1, 10]);
  assert.equal(sent(h.actor(t, { stage: 13, at: IN_TEMPLE }), SEEN_PEDESTAL), 0);
  assert.equal(sent(h.actor(t, { stage: 14, at: IN_TEMPLE }), SEEN_PEDESTAL), 1);
});

test("he gives the statue's head as the talk closes, once", async (t) => {
  const f = h.actor(t, { stage: 11, at: IN_TEMPLE, attributes: { [MADE]: 1 } });
  await h.talk(f, fallen());
  await h.choose(f, WHERE);
  for (let i = 0; i < 3; i++) { assert.deepEqual([heads(f), sent(f, HANDED)], [0, 0], h.shown(f)?.text); await h.continueLine(f); }
  assert.deepEqual([h.shown(f), heads(f), sent(f, HANDED)], [null, 1, 1]);
  const carrying = await ask(f);
  assert.ok(carrying.includes("Lazim: ...You're carrying it, adventurer."), JSON.stringify(carrying));
  assert.equal(heads(f), 1);
  // Banked: he has not.
  f.player.getInventory().deleteNumber(HEAD, 1);
  f.player.getBank(0).add(new h.core.Item(HEAD, 1), false);
  await ask(f);
  assert.equal(heads(f), 0, 'banked');
  f.player.getBank(0).deleteNumber(HEAD, 1);
  // Lost: with the last of his two lines, not the first.
  await h.talk(f, fallen());
  await h.choose(f, WHERE);
  const lines = [];
  for (let i = 0; i < 6 && h.shown(f); i++) { assert.equal(heads(f), 0, h.shown(f).text); lines.push(h.shown(f).text); await h.continueLine(f); }
  assert.deepEqual(lines, [WHERE, "You didn't get far from here before you mislaid it.", 'This time, try not to drop it.']);
  assert.equal(heads(f), 1);
});

test('one who leaves before his last word, or has no room, can ask again; a limb in hand does not matter', async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 11, at: IN_TEMPLE, items: [I.STONE_RIGHT_ARM], attributes: { [MADE]: 1, 'quest.enakhras_lament.bits': 2 } });
  await h.talk(f, fallen());
  await h.choose(f, WHERE);
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.deepEqual([heads(f), sent(f, HANDED)], [0, 0]);
  f.player.moveTo(new h.core.Location(...IN_TEMPLE));
  h.tick(f);
  f.player.getInventory().adds(I.SANDSTONE_1KG_, 27);
  await ask(f);
  assert.deepEqual([heads(f), sent(f, HANDED)], [0, 0], 'a full inventory');
  f.player.getInventory().deleteNumber(I.SANDSTONE_1KG_, 1);
  await ask(f);
  assert.deepEqual([heads(f), sent(f, HANDED)], [1, 1]);
});

test('asked about the pedestal upstairs he gives the head with his one line, and not before it', async (t) => {
  const PEDESTAL = "Can you help me with this pedestal I've found?";
  const f = h.actor(t, { stage: 14, at: IN_TEMPLE, attributes: { [MADE]: 1 } });
  await h.talk(f, fallen());
  await h.choose(f, PEDESTAL);
  for (let i = 0; i < 20 && h.shown(f); i++) {
    assert.deepEqual([heads(f), sent(f, HANDED)], [0, 0], h.shown(f).text);
    await h.continueLine(f);
  }
  assert.deepEqual([h.shown(f), heads(f), sent(f, HANDED)], [null, 1, 1]);
  assert.ok(f.said.at(-1).text.startsWith('Ah, it fell off when'), f.said.at(-1).text);
  // Lost since: again one line, and the head with it.
  f.player.getInventory().deleteNumber(HEAD, 1);
  await h.talk(f, fallen());
  await h.choose(f, PEDESTAL);
  for (let i = 0; i < 20 && h.shown(f); i++) { assert.equal(heads(f), 0, h.shown(f).text); await h.continueLine(f); }
  assert.deepEqual([heads(f), f.said.at(-1).text], [1, "You didn't get far from here before you mislaid it."]);
  // Asked outright, his answer is the longer one.
  const other = h.actor(t, { stage: 14, at: IN_TEMPLE, attributes: { [MADE]: 1 } });
  await h.talk(other, fallen());
  await h.choose(other, WHERE);
  for (let i = 0; i < 20 && h.shown(other); i++) { assert.equal(heads(other), 0, h.shown(other).text); await h.continueLine(other); }
  assert.deepEqual([heads(other), other.said.at(-1).text], [1, 'Try not to lose it, adventurer.']);
});

test('a limb lost before its lock is opened comes back with his last word on it, once, and not without room', async (t) => {
  const I = h.core.ItemIdentifiers, BITS = 'quest.enakhras_lament.bits', ALL_CUT = 15;
  const LIMBS = [[I.STONE_LEFT_ARM, 1 << 9], [I.STONE_RIGHT_ARM, 1 << 11], [I.STONE_LEFT_LEG, 1 << 10], [I.STONE_RIGHT_LEG, 1 << 8]];
  for (const [limb, lock] of LIMBS) {
    const start = (bits = ALL_CUT) => {
      const f = h.actor(t, { stage: 12, at: IN_TEMPLE, attributes: { [BITS]: bits, [MADE]: 1 } });
      f.player.getInventory().adds(HEAD, 1);
      for (const [other] of LIMBS) if (other !== limb) f.player.getInventory().adds(other, 1);
      return f;
    };
    const carried = (f) => f.player.getInventory().getAmount(limb);
    const talk = (f) => h.converse(f, () => h.talk(f, fallen()));
    const f = start();
    f.player.getInventory().adds(I.SANDSTONE_1KG_, 24);
    await talk(f);
    assert.equal(carried(f), 0, 'a full pack');
    f.player.getInventory().deleteNumber(I.SANDSTONE_1KG_, 24);
    await h.talk(f, fallen());
    for (let i = 0; i < 6 && h.shown(f); i++) { assert.equal(carried(f), 0, h.shown(f).text); await h.continueLine(f); }
    assert.equal(carried(f), 1);
    await talk(f);
    assert.equal(carried(f), 1, 'once');
    f.player.getInventory().deleteNumber(limb, 1);
    f.player.getBank(0).add(new h.core.Item(limb, 1), false);
    await talk(f);
    assert.equal(carried(f), 0, 'banked');
    const used = start(ALL_CUT | lock);
    await talk(used);
    assert.equal(carried(used), 0, 'in its lock');
  }
});
