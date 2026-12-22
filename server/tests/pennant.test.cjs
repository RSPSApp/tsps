// node --test tests/pennant.test.cjs
// Pennant (plugins/npcs/Pennant.plugin.js): the crystal seed -> acorn exchange. The transcript's two prose
// conditions are answered from the seeds carried, its "Offer <seed>." menu lists each kind carried, and the trade
// takes the seeds for acorns, each credited as the league task's own "pennant:crystal-acorn" event (not a crystal
// impling's or the Elven Crystal Chest's acorn). The full conversation with a real player is in
// dialogue-refetch-import.test.cjs.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Pennant = require('../plugins/npcs/Pennant.plugin');
const dialogues = require('../data/definitions/npc-dialogues.json');

const WEAPON_SEED = 4207, ARMOUR_SEED = 23956, TOOL_SEED = 23953, ACORN = 23661;
const NAMES = new Map([[WEAPON_SEED, 'Crystal weapon seed'], [ARMOUR_SEED, 'Crystal armour seed'], [TOOL_SEED, 'Crystal tool seed'], [ACORN, 'Crystal acorn']]);

const conditions = [];
const actions = [];
const emitted = [];
Pennant.register({
  core: {
    ItemIdentifiers: { CRYSTAL_WEAPON_SEED: WEAPON_SEED, CRYSTAL_ARMOUR_SEED: ARMOUR_SEED, CRYSTAL_TOOL_SEED: TOOL_SEED, CRYSTAL_ACORN: ACORN },
    CacheDefinitions: { getItem: (id) => ({ name: NAMES.get(id) ?? `item ${id}` }) },
  },
  onNpcDialogueCondition: (handler) => conditions.push(handler),
  onCustomEvent: (name, handler) => actions.push([name, handler]),
  emitCustomEvent: (name, payload) => emitted.push({ name, payload }),
});

function player(...held) {
  const items = new Map(held.map(([id, n]) => [id, n]));
  const attributes = new Map();
  return {
    items,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({
      getAmount: (id) => items.get(id) ?? 0,
      deleteNumber: (id, n) => items.set(id, (items.get(id) ?? 0) - n),
      adds: (id, n) => items.set(id, (items.get(id) ?? 0) + n),
    }),
  };
}
const pennant = { getName: () => 'Pennant' };

test("the plugin answers the transcript's own condition ids", () => {
  const text = JSON.stringify(dialogues['Pennant']);
  for (const id of ['6KNGTm', 'pU5nt9', 'SnveCs']) assert.ok(text.includes(id), id);
  assert.ok(text.includes('Offer Crystal weapon seed.'), "the transcript's offer option");
  const ask = (stepId, p) => conditions[0]({ player: p, stepId });
  assert.equal(ask('6KNGTm', player()), true, 'no seed: the "does not have" branch');
  assert.equal(ask('pU5nt9', player()), false);
  assert.equal(ask('6KNGTm', player([TOOL_SEED, 1])), false);
  assert.equal(ask('pU5nt9', player([TOOL_SEED, 1])), true);
  assert.equal(ask('elsewhere', player([TOOL_SEED, 1])), null, 'an unrelated step is left alone');
});

test("the seed menu lists one offer per kind of seed carried and keeps the transcript's Cancel", () => {
  const cancel = { text: 'Cancel.', steps: [] };
  const notice = { player: player([ARMOUR_SEED, 2], [TOOL_SEED, 1]), definition: pennant,
    options: [{ text: 'Offer Crystal weapon seed.', steps: [] }, cancel] };
  Pennant._test.onMenu(notice);
  assert.deepEqual(notice.options.map((option) => option.text), ['Offer Crystal armour seed.', 'Offer Crystal tool seed.', 'Cancel.']);
  assert.deepEqual(notice.options[0].steps.map((step) => step.action), ['pennant-offer', 'pennant-confirm']);
  assert.ok(notice.options[2] === cancel, "the transcript's own Cancel");

  const other = { player: player([ARMOUR_SEED, 1]), definition: { getName: () => 'Someone else' }, options: [{ text: 'Offer Crystal weapon seed.' }] };
  Pennant._test.onMenu(other);
  assert.equal(other.options[0].text, 'Offer Crystal weapon seed.', "another NPC's menu is not touched");
});

test('the count asked comes back to the confirm: the box names it, and each answer trades it', () => {
  const p = player([WEAPON_SEED, 3]);
  let prompt = null, amountAction = null;
  p.setEnteredAmountAction = (action) => { amountAction = action; };
  p.getPacketSender = () => ({ sendEnterAmountPrompt: (title) => { prompt = title; } });
  const offer = { player: p, action: 'pennant-offer', step: { seed: 'CRYSTAL_WEAPON_SEED' } };
  Pennant._test.offer(offer);
  assert.equal(offer.handled, true);
  let resumed = false;
  offer.wait(() => { resumed = true; });
  assert.equal(prompt, 'How many seeds would you like to exchange? (0 - 3)');
  amountAction.execute(9);
  assert.equal(resumed, true);

  const confirm = { player: p, action: 'pennant-confirm', step: { seed: 'CRYSTAL_WEAPON_SEED' } };
  Pennant._test.confirmSteps(confirm);
  assert.equal(confirm.steps[0].text, 'You are about to trade 3 x Crystal weapon seed for 3 x Crystal acorn.', 'clamped to the seeds held');
  assert.equal(confirm.steps[1].prompt, 'Are you sure you wish to continue?');
  assert.deepEqual(confirm.steps[1].options.map((option) => option.text), ['Yes.', "Yes, and don't ask again.", 'No.']);

  const box = { kind: 'message', step: confirm.steps[0] };
  Pennant._test.box(box);
  assert.deepEqual(box.box, { statement: true }, 'a plain message box, as recorded');

  const before = emitted.length;
  const yes = { player: p, action: 'pennant-trade', step: confirm.steps[1].options[1].steps[0] };
  Pennant._test.confirmTrade(yes);
  assert.equal(p.items.get(WEAPON_SEED), 0);
  assert.equal(p.items.get(ACORN), 3);
  assert.equal(emitted.length - before, 3, 'one pennant:crystal-acorn per acorn');
  assert.equal(p.getAttribute(Pennant._test.SKIP_CONFIRM_ATTRIBUTE), true, "don't ask again is remembered");
});

test('a zero count ends quietly; told not to ask, the confirm trades at once', () => {
  const p = player([TOOL_SEED, 2]);
  const zero = { player: p, action: 'pennant-confirm', step: { seed: 'CRYSTAL_TOOL_SEED' } };
  Pennant._test.confirmSteps(zero);
  assert.equal(zero.end, true);
  assert.equal(zero.steps, undefined);
  assert.equal(p.items.get(TOOL_SEED), 2);

  p.setAttribute(Pennant._test.SKIP_CONFIRM_ATTRIBUTE, true);
  let amountAction = null;
  p.setEnteredAmountAction = (action) => { amountAction = action; };
  p.getPacketSender = () => ({ sendEnterAmountPrompt: () => {} });
  const offer = { player: p, action: 'pennant-offer', seed: 'CRYSTAL_TOOL_SEED' };
  Pennant._test.offer(offer);
  offer.wait(() => {});
  amountAction.execute(1);
  const confirm = { player: p, action: 'pennant-confirm', seed: 'CRYSTAL_TOOL_SEED' };
  Pennant._test.confirmSteps(confirm);
  assert.equal(confirm.end, true);
  assert.equal(confirm.steps, undefined, 'no box');
  assert.equal(p.items.get(TOOL_SEED), 1);
  assert.equal(p.items.get(ACORN), 1);
});

test('the trade takes only the seeds still held', () => {
  const p = player([ARMOUR_SEED, 1]);
  const before = emitted.length;
  assert.equal(Pennant._test.trade(p, { key: 'CRYSTAL_ARMOUR_SEED', item: ARMOUR_SEED }, 4), true);
  assert.equal(p.items.get(ARMOUR_SEED), 0);
  assert.equal(p.items.get(ACORN), 1);
  assert.equal(Pennant._test.trade(p, { key: 'CRYSTAL_ARMOUR_SEED', item: ARMOUR_SEED }, 1), false, 'none left: nothing traded');
  assert.equal(emitted.length - before, 1);
});
