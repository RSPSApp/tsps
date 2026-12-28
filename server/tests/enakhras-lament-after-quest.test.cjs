// Run after `yarn build`: node --test tests/enakhras-lament-after-quest.test.cjs
//
// Lazim after Enakhra's Lament, as rsprox.net 3021 shows him (rev 231, 3693-5713). Real packets, every plugin.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');
const temple = require('./enakhras-lament-temple.cjs');

const CAMULET = 6707, COINS = 995, FIRST_TALK = 1573, CHARGES = 1574;
const AGAIN = { 'quest.enakhras_lament.post-quest': 1 };

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3104, 9312]], { definitions: true });
  temple.spawnTemple();
});
after(() => h.teardown());

const sent = (f, id) => f.player.getPacketSender().getVarbit(id);
const held = (f, id) => f.player.getInventory().getAmount(id);
const visitor = (t, attributes = {}, items = []) => h.actor(t, { stage: 20, at: [3108, 9318, 2], items, attributes });
const talk = (f) => h.talk(f, temple.spawned.find((npc) => npc.getId() === 6153));
const text = (f) => h.shown(f)?.text ?? '';
/** Continues to the box, menu or line that starts so. */
async function until(f, words) {
  for (let i = 0; i < 30 && !text(f).startsWith(words); i++) await h.continueLine(f);
  assert.ok(text(f).startsWith(words), `${words}: ${JSON.stringify(h.shown(f))}`);
}
const itemBox = (f) => f.player.getDialogueManager().getCurrent() instanceof h.core.ItemStatementDialogue;

test('the first talk repeats until he has refused to teach (3693-3709, 3857-4117)', async (t) => {
  const f = visitor(t);
  await talk(f);
  await until(f, "I couldn't do that!|");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  await talk(f);
  assert.match(text(f), /^Well, thank you, adventurer/, 'left at the menu, it starts over');
  await until(f, "I couldn't do that!|");
  await h.choose(f, "I couldn't do that!");
  assert.equal(sent(f, FIRST_TALK) ?? 0, 0);
  await h.continueLine(f);
  assert.match(text(f), /^Then you won't be learning/);
  assert.equal(sent(f, FIRST_TALK), 1);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  await talk(f);
  assert.match(text(f), /^How are you and your defective brain/, 'the rest of it need not be heard');
});

test('a lost Camulet comes back with its own box (4629-4633)', async (t) => {
  const f = visitor(t, AGAIN);
  await talk(f);
  await until(f, 'You really are an idiot');
  assert.equal(held(f, CAMULET), 0);
  await until(f, 'Lazim returns the Camulet to you.');
  assert.deepEqual([held(f, CAMULET), itemBox(f)], [1, true]);
});

test('no Camulet and no box for a full inventory, filled before or during the talk', async (t) => {
  const full = visitor(t, AGAIN);
  for (let slot = 0; slot < 28; slot++) full.player.getInventory().setItem(slot, new h.core.Item(1755, 1));
  await talk(full);
  await until(full, 'You scatterbrained fool');
  await h.continueLine(full);
  assert.deepEqual([held(full, CAMULET), h.shown(full), full.player.getPacketSender().getChatboxGroupId()], [0, null, -1]);
  const late = visitor(t, AGAIN);
  await talk(late);
  await until(late, 'You really are an idiot');
  for (let slot = 0; slot < 28; slot++) late.player.getInventory().setItem(slot, new h.core.Item(1755, 1));
  await h.continueLine(late);
  assert.deepEqual([held(late, CAMULET), late.player.getPacketSender().getChatboxGroupId()], [0, -1]);
});

test('one million coins buys unlimited charges (5690-5713)', async (t) => {
  const f = visitor(t, AGAIN, [CAMULET]);
  f.player.getInventory().adds(COINS, 1002865);
  const sounds = [], sender = f.player.getPacketSender(), send = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay) => { sounds.push([id, delay]); return send(id, loops, delay); };
  await talk(f);
  await until(f, "Yes, I've got it here.");
  await h.continueLine(f);
  assert.deepEqual([text(f), itemBox(f)], ['Lazim examines the Camulet.', true]);
  await until(f, 'Why do you need so much money for it?|');
  await h.choose(f, 'Why do you need so much money for it?');
  await until(f, "Okay, here's one million coins.|");
  await h.choose(f, "Okay, here's one million coins.");
  assert.deepEqual([text(f), held(f, COINS), sent(f, CHARGES)], ["Okay, here's one million coins.", 1002865, 4], 'nothing goes while he is told');
  sounds.length = 0;
  await h.continueLine(f);
  assert.match(text(f), /^Lazim takes your money and augments the enchantment on the Camulet\.$/);
  assert.deepEqual([itemBox(f), held(f, COINS), sent(f, CHARGES), sounds], [true, 2865, 7, [[327, 0], [3271, 10]]]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  await talk(f);
  await until(f, "And don't forget who gave it unlimited charges for you!");
});

test('a Camulet dropped or banked as he asks for it is not examined', async (t) => {
  for (const banked of [false, true]) {
    const f = visitor(t, AGAIN, [CAMULET]);
    await talk(f);
    await until(f, "Yes, I've got it here.");
    f.player.getInventory().deleteNumber(CAMULET, 1);
    if (banked) f.player.getBank(0).add(new h.core.Item(CAMULET, 1), false);
    await h.continueLine(f);
    assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId()], [null, -1], 'no box, and the talk is over');
  }
});

test('the coins gone before he takes them buy nothing', async (t) => {
  const f = visitor(t, AGAIN, [CAMULET]);
  f.player.getInventory().adds(COINS, 1000000);
  await talk(f);
  await until(f, 'Why do you need so much money for it?|');
  await h.choose(f, 'Why do you need so much money for it?');
  await until(f, "Okay, here's one million coins.|");
  await h.choose(f, "Okay, here's one million coins.");
  f.player.getInventory().deleteNumber(COINS, 1);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f), held(f, COINS), sent(f, CHARGES)], [null, 999999, 4]);
});
