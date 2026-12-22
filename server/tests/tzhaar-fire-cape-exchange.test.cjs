// From server/: node --test tests/tzhaar-fire-cape-exchange.test.cjs (no build needed).
//
// TzHaar-Mej-Jal's fire cape exchange (Wiki: TzHaar-Mej-Jal): 8,000 TokKul, or the cape for a 1/200 TzRek-Jad roll.
const assert = require('node:assert/strict');
const { beforeEach, test } = require('node:test');
const Exchange = require('../plugins/minigames/tzhaar/FireCapeExchange.TzhaarFightCaves');

const ids = { FIRE_CAPE: 6570, TOKKUL: 6529, TZREK_JAD: 13225 };
let roll, events;

function player(items = {}) {
  const held = { ...items };
  const p = {
    messages: [],
    sendMessage: (text) => p.messages.push(text),
    held,
    getInventory: () => ({
      contains: (id) => (held[id] ?? 0) > 0,
      delete: (id, n) => { held[id] -= n; },
      adds: (id, n) => { held[id] = (held[id] ?? 0) + n; },
    }),
  };
  return p;
}
const mej = { getName: () => 'TzHaar-Mej-Jal' };

beforeEach(() => {
  roll = 0;
  events = [];
  Exchange.init({
    core: { ItemIdentifiers: ids, NpcIdentifiers: { TZHAAR_MEJ_JAL: 2180 }, Misc: { getRandom: () => roll } },
    emitCustomEvent: (name, event) => events.push([name, event]),
  });
});

test('selling a fire cape swaps it for 8,000 TokKul', () => {
  const p = player({ [ids.FIRE_CAPE]: 1 });
  Exchange.sellCape({ kind: 'message', stepId: 'wS-GnT', definition: mej, player: p });
  assert.equal(p.held[ids.FIRE_CAPE], 0);
  assert.equal(p.held[ids.TOKKUL], 8000);
});

test('selling without the cape ends the talk and pays nothing', () => {
  const p = player();
  const event = { kind: 'message', stepId: 'wS-GnT', definition: mej, player: p };
  Exchange.sellCape(event);
  assert.equal(event.end, true);
  assert.equal(p.held[ids.TOKKUL], undefined);
});

test('the pet bargain takes the cape; a lucky roll awards TzRek-Jad', () => {
  const p = player({ [ids.FIRE_CAPE]: 1 });
  Exchange.bargain({ option: "Yes, I know I won't get my cape back.", definition: mej, player: p });
  assert.equal(p.held[ids.FIRE_CAPE], 0);
  assert.equal(events.filter(([name]) => name === 'pets:award')[0][1].itemId, ids.TZREK_JAD);
  const ask = (text) => Exchange.answerCondition({ player: p, definition: mej, text });
  assert.equal(ask('Upon a successful roll:'), true);
  assert.equal(ask('Upon failing a roll:'), false);
});

test('an unlucky roll still takes the cape and gives no pet', () => {
  roll = 5;
  const p = player({ [ids.FIRE_CAPE]: 1 });
  Exchange.bargain({ option: "Yes, I know I won't get my cape back.", definition: mej, player: p });
  assert.equal(p.held[ids.FIRE_CAPE], 0);
  assert.equal(events.some(([name]) => name === 'pets:award'), false);
  const ask = (text) => Exchange.answerCondition({ player: p, definition: mej, text });
  assert.equal(ask('Upon a successful roll:'), false);
  assert.equal(ask('Upon failing a roll:'), true);
});

test('menu conditions follow the inventory and other NPCs are left alone', () => {
  const withCape = player({ [ids.FIRE_CAPE]: 1 });
  const ask = (p, text, definition = mej) => Exchange.answerCondition({ player: p, definition, text });
  assert.equal(ask(withCape, 'If the player has a firecape in their inventory:'), true);
  assert.equal(ask(withCape, 'If the player does not have a firecape in their inventory:'), false);
  assert.equal(ask(player(), 'If the player has a firecape in their inventory:'), false);
  assert.equal(ask(withCape, 'If the player has a firecape in their inventory:', { getName: () => 'Banker' }), null);
});

// Recorded on live (RSProx, rev 243, a fire cape used on him): the player's line, the menu "Sell your fire cape?", then
// for the bargain one more menu, "Sacrifice your firecape for a chance at TzRek-Jad?", and his answer.
test('the offer is the recorded one: the player\'s line, the sell menu, and one question before the bargain', () => {
  const p = player({ [ids.FIRE_CAPE]: 1 });
  Exchange.exchange({ player: p, npc: {} });
  const start = events.find(([name]) => name === 'npc-dialogue:start')[1];
  const standard = require('../data/definitions/npc-dialogues.json')['TzHaar-Mej-Jal'].variants['standard-dialogue'];
  const [said, menu, ...rest] = start.select(standard);
  assert.deepEqual(said, { player: 'I have a fire cape here.' });
  assert.equal(rest.length, 0, 'nothing else: no "Indeed, JalYt" line');
  assert.equal(menu.prompt, 'Sell your fire cape?');
  assert.deepEqual(menu.options.map((option) => option.text), ['Yes, sell it for 8,000 TokKul.', 'No, keep it.', 'Bargain for TzRek-Jad.']);
  const bargain = menu.options[2];
  assert.equal(bargain.condition, 'If the player does not own the pet:', 'still only without the pet');
  assert.equal(bargain.steps.length, 1, 'no apprentice talk, no "Don\'t I get the cape back?"');
  assert.equal(bargain.steps[0].prompt, 'Sacrifice your firecape for a chance at TzRek-Jad?');
  assert.deepEqual(bargain.steps[0].options.map((option) => option.text), ["Yes, I know I won't get my cape back.", 'No, I like my cape!']);
  assert.equal(standard[1].options[0].steps.length, 3, 'the loaded transcript itself is untouched');
  const bare = player();
  Exchange.exchange({ player: bare, npc: {} });
  assert.equal(bare.messages.length, 1);
});

test('a fire cape used on him plays the offer', () => {
  const p = player({ [ids.FIRE_CAPE]: 1 });
  const use = { player: p, target: {}, definition: mej, itemId: ids.FIRE_CAPE, handled: false };
  Exchange.useCape(use);
  assert.equal(use.handled, true);
  const start = events.find(([name]) => name === 'npc-dialogue:start')[1];
  assert.equal(start.player, p);
  assert.equal(start.npcId, 2180);
});

test('another item on him, or the cape on someone else, is left to the default', () => {
  const p = player({ [ids.FIRE_CAPE]: 1, [ids.TOKKUL]: 5 });
  const other = { player: p, target: {}, definition: mej, itemId: ids.TOKKUL, handled: false };
  Exchange.useCape(other);
  const banker = { player: p, target: {}, definition: { getName: () => 'Banker' }, itemId: ids.FIRE_CAPE, handled: false };
  Exchange.useCape(banker);
  assert.equal(other.handled, false);
  assert.equal(banker.handled, false);
  assert.equal(events.length, 0);
});
