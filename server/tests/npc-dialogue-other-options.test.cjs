// Run after `yarn build`: node --test tests/npc-dialogue-other-options.test.cjs
// #7940: "shows other options" ({{tact|other}}) after the player replies to a question the NPC asked under another
// menu's option goes back to that menu, without the option that led down; a topic picked from a list of topics keeps
// the list.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { pickVariant, startDialogue, isReplyOption, isOfferMenu } = require('../plugins/npcs/NpcDialogues.plugin');
const { PluginManager } = require('../dist/plugins/PluginManager');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/definitions/npc-dialogues.json'), 'utf8'));

/**
 * Plays `steps`, picking `picks` in order, and returns every menu drawn: its options, and the `via` and `chosen` its
 * npc-dialogue:menu notice had. `conditions(text)` answers the transcript's conditions (null leaves one unanswered).
 */
function converse(steps, picks, { branches = {}, conditions = () => null } = {}) {
  const menus = [];
  let notice = null;
  const hook = { pluginName: 'test', handler: ({ text }) => conditions(String(text ?? '')) };
  PluginManager.npcDialogueConditionHooks.unshift(hook);
  const player = {
    getDialogueManager: () => ({ reset() {}, startDialogues(chain) {
      for (const entry of [...chain.getDialogues().values()].sort((a, b) => a.getIndex() - b.getIndex())) {
        if (entry.constructor.name === 'ActionDialogue') return entry.send(player);
      }
    } }),
    getPacketSender: () => ({ sendInterfaceRemoval() {} }), sendMessage() {},
  };
  const definition = { getName: () => 'Tester', getId: () => 1 };
  const event = { player, npcId: 1, definition, npc: null };
  const api = {
    emitCustomEvent(name, request) { if (name === 'npc-dialogue:menu') notice = request; },
    sendMultiChatboxPrompt(_player, _title, ...pairs) {
      const labels = pairs.filter((_, index) => index % 2 === 0);
      menus.push({ options: labels, via: notice?.via ?? null, chosen: notice?.chosen ?? null });
      const pick = picks.shift();
      if (pick === undefined) return true;
      const at = labels.indexOf(pick);
      assert.ok(at >= 0, `no "${pick}" in ${labels.join(' | ')}`);
      pairs[at * 2 + 1]();
      return true;
    },
  };
  try {
    startDialogue(api, event, steps, branches, { ...event, pages: [] });
  } finally {
    PluginManager.npcDialogueConditionHooks.splice(PluginManager.npcDialogueConditionHooks.indexOf(hook), 1);
  }
  return menus;
}

const other = { type: 'jump', reference: 'other' };
const texts = (menu) => menu.options.join(' | ');

test('replies and offer menus are told from topics', () => {
  for (const reply of ['Yes.', 'No thanks.', 'Hmm, no thanks...', 'Yes, tell me of my future...', 'Not right now.',
    "I'll take it.", "Sorry, that's too expensive.", "That's too much.", 'Sure, here you go.', 'None (0).',
    "That's a good deal - please fill my pot with ale yeast for 25GP.", "No, that's too much I'm afraid.", 'I see.',
    "I see. I'll be back later.", 'One more thing...', 'Thank you for explaining that.',
    "I've another question about sq'irks."]) {
    assert.equal(isReplyOption(reply), true, reply);
  }
  // Oziach asks the same question again after "That's a bit expensive!"; nothing with a question in it is a reply.
  for (const topic of ["That's a bit expensive!", 'Tell me about the strength training area.', 'Kraken ink stout.',
    'Could you tell me more about Het?', 'Okay, so what now?', 'Take me to the web page.', 'I swear, I mean it!',
    "Okay, where is he? I'll kill him for you!", "I see you're the new Slayer Master here."]) {
    assert.equal(isReplyOption(topic), false, topic);
  }
  const menu = (...options) => ({ type: 'choice', options: options.map((text) => ({ text })) });
  assert.equal(isOfferMenu(menu('Yes.', 'No.')), true);
  assert.equal(isOfferMenu(menu('A glass (1).', 'A keg full (25).', 'None (0).')), true);
  assert.equal(isOfferMenu(menu('Who are you?', 'What do you do here?', 'Bye!')), false);
  assert.equal(isOfferMenu(menu("Tell me more about this 'make-over'.", "Sure, I'll have a makeover.", 'No thanks.')), false);
  assert.equal(isOfferMenu(menu('Ordinary leather.', 'Hard leather.', "I'm bored of leather already.")), false);
});

test('a reply to a question asked under a menu option goes back to that menu', () => {
  const tree = [{ type: 'choice', options: [
    { text: 'Who are you?', steps: [{ npc: 'A seer.' }, other] },
    { text: 'What do you do here?', steps: [
      { npc: 'Would you care for a reading?' },
      { type: 'choice', options: [
        { text: 'Yes, tell me of my future...', steps: [{ npc: 'Was there anything else you wanted?' }, other] },
        { text: 'Hmm, no thanks...', steps: [{ npc: 'Was there anything else you wanted?' }, other] },
      ] },
    ] },
    { text: 'Bye!' },
  ] }];
  for (const reply of ['Yes, tell me of my future...', 'Hmm, no thanks...']) {
    const menus = converse(tree, ['What do you do here?', reply, 'Bye!']);
    assert.deepEqual(menus.map(texts), [
      'Who are you? | What do you do here? | Bye!',
      'Yes, tell me of my future... | Hmm, no thanks...',
      'Who are you? | Bye!',
    ], reply);
    // Quests that act on "other options" see the option that led down, as they do for the menu's own topics.
    assert.deepEqual([menus[2].via, menus[2].chosen], ['other', 'What do you do here?']);
  }
  // The menu's own topic comes back to that menu, not above it. Live also leaves out the topic just heard (RSProx
  // 3173), which the engine doesn't do for topics yet, so that part isn't asserted.
  const menus = converse(tree, ['Who are you?', 'Bye!']);
  assert.ok(['What do you do here?', 'Bye!'].every((option) => menus[1].options.includes(option)), texts(menus[1]));
  assert.deepEqual([menus[1].via, menus[1].chosen], ['other', 'Who are you?']);
});

test('a topic picked from a list of topics keeps the list', () => {
  const topics = { type: 'choice', options: [
    { text: 'Tell me about the strength training area.', steps: [{ npc: 'Sloane guards it.' }, other] },
    { text: 'Tell me about the attack training area.', steps: [{ npc: 'Dummies.' }, other] },
  ] };
  const tree = [{ type: 'choice', options: [
    { text: "Quite a place you've got here.", steps: [{ npc: 'Would you like to know more about it?' }, topics] },
    { text: 'Bye!' },
  ] }];
  const menus = converse(tree, ["Quite a place you've got here.", 'Tell me about the strength training area.']);
  // The list again, not the menu above it. Live also leaves out the topic just heard (RSProx 3173); that isn't
  // asserted, as this change leaves topics alone.
  assert.ok(menus[2].options.includes('Tell me about the attack training area.'), texts(menus[2]));
  assert.ok(!menus[2].options.includes("Quite a place you've got here."), texts(menus[2]));
  assert.deepEqual([menus[2].via, menus[2].chosen], ['other', 'Tell me about the strength training area.']);
});

test('the way up passes over menus that were questions too, and stays when nothing else is above', () => {
  const buy = (size) => ({ text: size, steps: [{ type: 'choice', prompt: `Buy ${size}?`, options: [
    { text: 'Yes.', steps: [{ npc: 'Now, are you interested in any other drinks?' }, other] },
    { text: 'No.', steps: [{ npc: 'Would you like me to tell you about a different drink?' }, other] },
  ] }] });
  const drinks = { type: 'choice', options: [
    { text: 'Kraken ink stout.', steps: [{ npc: 'Would you like to buy a glass or a keg?' }, { type: 'choice', options: [
      buy('A glass (1).'), buy('A keg full (25).'),
      { text: 'None (0).', steps: [{ npc: 'Would you like me to tell you about a different drink?' }, other] },
    ] }] },
    { text: 'Horizon\'s lure.', steps: [{ npc: 'The old classic.' }, other] },
    { text: "Actually, let's talk about something else.", steps: [{ type: 'jump', reference: 'initial' }] },
  ] };
  const tree = [{ type: 'choice', options: [
    { text: 'Can you tell me about these drinks?', steps: [drinks] },
    { text: "I'd better get going." },
  ] }];
  const drinkList = "Horizon's lure. | Actually, let's talk about something else.";
  for (const picks of [['A glass (1).', 'Yes.'], ['A keg full (25).', 'No.'], ['None (0).']]) {
    const menus = converse(tree, ['Can you tell me about these drinks?', 'Kraken ink stout.', ...picks]);
    const back = menus[menus.length - 1];
    assert.deepEqual([texts(back), back.via, back.chosen], [drinkList, 'other', 'Kraken ink stout.'], picks.join(' '));
  }
  // Under a quest's Yes/No start prompt and nothing else, going up would ask that again: the reply's menu stays.
  const quest = [{ type: 'choice', prompt: 'Start the quest?', options: [
    { text: 'Yes.', steps: [{ type: 'choice', options: [
      { text: 'How am I meant to fight a demon?', steps: [{ npc: 'Silverlight.' }, other] },
      { text: 'Okay, thanks.', steps: [{ npc: 'Good luck.' }, other] },
    ] }] },
    { text: 'No.' },
  ] }];
  const menus = converse(quest, ['Yes.', 'Okay, thanks.']);
  assert.deepEqual([texts(menus[2]), menus[2].via, menus[2].chosen],
    ['How am I meant to fight a demon? | Okay, thanks.', 'other', 'Okay, thanks.']);
});

test('only a menu its branch draws is asked from an option', () => {
  const offer = { type: 'choice', options: [
    { text: 'Yes please.', steps: [{ npc: 'Anything else?' }, other] },
    { text: 'No thanks.', steps: [{ npc: 'Anything else?' }, other] },
  ] };
  // Asked after the menu's options are done (the conversation goes on to it), the offer is no one's: it stays.
  const after = converse([{ type: 'choice', options: [{ text: 'Hello.', steps: [{ npc: 'Hi.' }] }, { text: 'Bye.' }] }, offer],
    ['Hello.', 'No thanks.']);
  assert.deepEqual(after.map(texts), ['Hello. | Bye.', 'Yes please. | No thanks.', 'Yes please. | No thanks.']);
  // Drawn by a branch the option calls, or under a condition the option holds, the offer is the option's.
  const menu = (steps) => [{ type: 'choice', options: [{ text: 'Anything for sale?', steps }, { text: 'Who are you?' }, { text: 'Bye.' }] }];
  const called = converse(menu([{ type: 'call', branch: 'sale' }]), ['Anything for sale?', 'Yes please.'], { branches: { sale: [offer] } });
  assert.deepEqual([texts(called[2]), called[2].chosen], ['Who are you? | Bye.', 'Anything for sale?']);
  const guarded = converse(menu([{ type: 'condition', text: 'If the player has coins:', steps: [offer] }]),
    ['Anything for sale?', 'No thanks.'], { conditions: (text) => text === 'If the player has coins:' ? true : null });
  assert.deepEqual([texts(guarded[2]), guarded[2].chosen], ['Who are you? | Bye.', 'Anything for sale?']);
});

test('a menu with nothing left to pick once the option is left out is shown whole', () => {
  // The High Priest's shape: the circlet offer under the menu's one option this player sees.
  const contact = 'If the player has completed Contact!:';
  const tree = [{ type: 'choice', options: [
    { text: 'Could I have another circlet?', steps: [{ npc: 'That will be 500 coins.' }, { type: 'choice', options: [
      { text: 'Here you go.', steps: [{ npc: 'Here it is.' }, other] },
      { text: "That's too much.", steps: [{ npc: 'Suit yourself.' }, other] },
    ] }] },
    { text: 'How are things going here?', condition: contact, steps: [{ npc: 'Quiet.' }, other] },
  ] }, { npc: 'Farewell.' }];
  const menus = converse(tree, ['Could I have another circlet?', "That's too much."],
    { conditions: (text) => text === contact ? false : null });
  // Not the steps after the menu ("Farewell." and the end of the talk): the menu again, the circlet included.
  assert.deepEqual(menus.map(texts), ['Could I have another circlet? | Goodbye.', "Here you go. | That's too much.",
    'Could I have another circlet? | Goodbye.']);
  assert.deepEqual([menus[2].via, menus[2].chosen], ['other', 'Could I have another circlet?']);
});

test('Marwolaeth Dawnsio, Lucrezia and Harrallak Menarous end on the right menu', () => {
  const marwolaeth = pickVariant(data['Marwolaeth Dawnsio']);
  const main = 'Who are you? | Can you tell me about this place? | Bye!';
  for (const reply of ['Yes, tell me of my future...', 'Hmm, no thanks...']) {
    const menus = converse(marwolaeth, ['What do you do here?', reply]);
    assert.deepEqual([texts(menus[2]), menus[2].chosen], [main, 'What do you do here?'], reply);
  }

  // The engine's own way back; in game Tutors.Brewing.js starts the tutor menu itself after these (see there).
  const lucrezia = pickVariant(data.Lucrezia);
  const potAndCoins = (text) => /^with an empty pot and 25 gp/i.test(text) ? true : /^with/i.test(text) ? false : null;
  const tutor = 'How do I brew ales? | How do I brew cider? | What do I do once my ale has matured? | '
    + "That's all I need to know, thanks.";
  for (const reply of ["That's a good deal - please fill my pot with ale yeast for 25GP.", "No, that's too much I'm afraid."]) {
    const menus = converse(lucrezia, ['Do you have any spare ale yeast?', reply], { conditions: potAndCoins });
    assert.deepEqual([texts(menus[2]), menus[2].chosen], [tutor, 'Do you have any spare ale yeast?'], reply);
  }

  const record = data['Harrallak Menarous'];
  const harrallak = record.variants[record.default];
  const menus = converse(harrallak, ["Quite a place you've got here.", 'Tell me about the strength training area.']);
  // The training-area list again, not the main menu (whether the topic just heard is in it isn't asserted).
  assert.ok(menus[2].options.every((option) => menus[1].options.includes(option)), texts(menus[2]));
  assert.ok(menus[2].options.includes('Tell me about the attack training area.'), texts(menus[2]));
});

test('the Makeover Mage goes back to the menu RSProx 1608 shows, and Charles McAtless to the drinks list', () => {
  // RSProx 1608: after the amulet, "Anyway, would you like me to alter your physical form?" and the menu without the
  // amulet ("Tell me more about this 'makeover'. | Sure, I'll have a makeover. | No thanks.").
  const mage = pickVariant(data['Makeover Mage']);
  const space = (text) => /enough space and at least 100 coins/i.test(text) ? true : /^if the player/i.test(text) ? false : null;
  const menus = converse(mage, ['Cool amulet! Can I have one?', 'Sure, here you go.'], { conditions: space });
  assert.equal(texts(menus[1]), "Sure, here you go. | No way! That's far too expensive.");
  assert.equal(texts(menus[2]), "Tell me more about this 'make-over'. | Sure, I'll have a makeover. | No thanks.");
  assert.equal(menus[2].chosen, 'Cool amulet! Can I have one?');

  // "Now, are you interested in any other drinks?" after buying a glass: the other drinks, not the how-much question
  // (no recording of this one).
  const charles = data["Chartin' Charles McAtless"].variants['standard-dialogue-subsequent-times'];
  const charted = (text) => /^if the player (?:has completely charted|has enough space and money)/i.test(text) ? true
    : /^if the player/i.test(text) ? false : null;
  const bought = converse(charles, ['What do I get from charting the sea?', 'Can you tell me about these drinks?',
    'Kraken ink stout.', 'A glass (1).', 'Yes.'], { conditions: charted });
  const last = bought[bought.length - 1];
  assert.match(texts(last), /^Perildance bitter\. \| Trawler's trust\. \| Horizon's lure\./);
  assert.equal(last.chosen, 'Kraken ink stout.');
});
