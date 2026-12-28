// Run after `yarn build`: node --test tests/npc-dialogue-other-options.test.cjs
// #7940: "shows other options" ({{tact|other}}) after the player replies to a question the NPC asked under another
// menu's option goes back to that menu, without the option that led down. Any other option's "other options" are its
// own menu again, whole: live does that for some NPCs (Dusty Aliv, RSProx 3009; Irene, 711) and leaves the topic just
// heard out for others (Jex, 331). osrsreboxed-db writes "without" where a capture shows the leave-out, and "same" where
// one shows the menu again with every option.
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
 * Plays `steps`, picking `picks` in order, and returns every menu drawn: its options, the `via`, `chosen` and
 * `leaveOut` its npc-dialogue:menu notice had, and the options the notice came with (`seen`). `conditions(text)`
 * answers the transcript's conditions (null leaves one unanswered); `onMenu(notice)` is a menu handler; `onDraw(menu)`
 * runs once a menu is drawn, before its pick.
 */
function converse(steps, picks, { branches = {}, conditions = () => null, onMenu = () => {}, onDraw = () => {} } = {}) {
  const menus = [];
  let notice = null;
  let seen = null;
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
    emitCustomEvent(name, request) {
      if (name !== 'npc-dialogue:menu') return;
      notice = request;
      seen = (request.options ?? []).map((option) => option.text);
      onMenu(request);
    },
    sendMultiChatboxPrompt(_player, _title, ...pairs) {
      const labels = pairs.filter((_, index) => index % 2 === 0);
      menus.push({ options: labels, via: notice?.via ?? null, chosen: notice?.chosen ?? null,
        leaveOut: notice?.leaveOut ?? null, seen });
      onDraw(menus[menus.length - 1]);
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
const without = { type: 'jump', reference: 'without' };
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
    // Quests that act on "other options" see the option that led down, as they do for the menu's own topics, and the
    // whole menu: the engine leaves the option out after them.
    assert.deepEqual([menus[2].via, menus[2].chosen, menus[2].leaveOut], ['other', 'What do you do here?', 'What do you do here?']);
    assert.deepEqual(menus[2].seen, ['Who are you?', 'What do you do here?', 'Bye!']);
  }
  // The menu's own topic comes back to that menu, not above it, whole: "shows other options" doesn't say more.
  const menus = converse(tree, ['Who are you?', 'Bye!']);
  assert.deepEqual([texts(menus[1]), menus[1].via, menus[1].chosen, menus[1].leaveOut],
    ['Who are you? | What do you do here? | Bye!', 'other', 'Who are you?', null]);
  // A "without" jump (a capture shows the leave-out) comes back without the topic just heard (RSProx 3173).
  tree[0].options[0].steps[1] = without;
  const left = converse(tree, ['Who are you?', 'Bye!']);
  assert.deepEqual([texts(left[1]), left[1].via, left[1].chosen, left[1].leaveOut],
    ['What do you do here? | Bye!', 'other', 'Who are you?', 'Who are you?']);
});

test('a topic picked from a list of topics comes back to the list, without it where marked "without"', () => {
  const area = (name, answer, back = without) => ({ text: `Tell me about the ${name} training area.`,
    steps: [{ npc: answer }, back] });
  const tree = (...areas) => [{ type: 'choice', options: [
    { text: "Quite a place you've got here.", steps: [{ npc: 'Would you like to know more about it?' },
      { type: 'choice', options: areas }] },
    { text: 'Bye!' },
  ] }];
  const picks = () => ["Quite a place you've got here.", 'Tell me about the strength training area.'];
  const menus = converse(tree(area('strength', 'Sloane guards it.'), area('attack', 'Dummies.'), area('defence', 'Shields.')),
    picks());
  // The list again, not the menu above it, without the topic just heard.
  assert.deepEqual([texts(menus[2]), menus[2].via, menus[2].chosen],
    ['Tell me about the attack training area. | Tell me about the defence training area.', 'other',
      'Tell me about the strength training area.']);
  // "other": the list again, whole.
  const whole = converse(tree(area('strength', 'Sloane guards it.', other), area('attack', 'Dummies.', other)), picks());
  assert.deepEqual([texts(whole[2]), whole[2].via],
    ['Tell me about the strength training area. | Tell me about the attack training area.', 'other']);
  // A list that would be left with one option comes back whole, as it did before, not that option and the engine's
  // "Goodbye.": no recording shows a menu of one.
  const short = converse(tree(area('strength', 'Sloane guards it.'), area('attack', 'Dummies.')), picks());
  assert.deepEqual([texts(short[2]), short[2].via],
    ['Tell me about the strength training area. | Tell me about the attack training area.', 'other']);
  // So do In Aid of the Myreque's citizens: their one question and "Okay, thanks.".
  const myreque = data['In Aid of the Myreque'];
  const citizen = myreque.variants['entering-burgh-de-rott-speaking-to-citizens-while-clearing-the-inn'];
  const asked = converse(citizen, ['What do you do here?'], { branches: myreque.branches });
  assert.deepEqual(asked.map(texts), ['What do you do here? | Okay, thanks.', 'What do you do here? | Okay, thanks.']);
});

test("two topics whose answers both end in \"other options\" come back whole, not one after the other", () => {
  // Prospector Percy's "Tell me about yourself." questions. The Fairy Godfather's recorded two (455-457) play the other
  // at once, which his plugin does; as the engine's rule that would go back and forth between Percy's two for ever.
  const percy = data['Prospector Percy'];
  const LANGUAGE = 'Excuse me, but what language are you speaking?';
  const MINE = 'You discovered this mine?';
  const menus = converse(percy.variants['standard-dialogue'], ['Tell me about yourself.', LANGUAGE, MINE, LANGUAGE],
    { branches: percy.branches });
  assert.deepEqual(menus.slice(1).map(texts), Array(4).fill(`${LANGUAGE} | ${MINE}`));
  assert.deepEqual(menus.slice(2).map((menu) => [menu.via, menu.chosen]),
    [['other', LANGUAGE], ['other', MINE], ['other', LANGUAGE]]);
});

test('a menu drawn again because a guard no longer holds at the click keeps "other options" and what it leaves out', () => {
  // The [Charm] shape (npc-dialogue-guard-at-click.test.cjs): the guard held when the menu was drawn and not at the
  // click. The menu drawn again is still the "other options" one, for its listeners (Dunstan's "See you!") as well.
  const guard = 'If the player is holding the key:';
  let held = true;
  const topic = (text) => ({ text, steps: [{ npc: `About that: ${text}` }, without] });
  const tree = [{ type: 'choice', options: [topic('What is this place?'), topic('Who are you?'),
    { text: 'Can I use the key?', condition: guard, steps: [{ npc: 'Go ahead.' }] }, { text: 'Bye!' }] }];
  const menus = converse(tree, ['What is this place?', 'Can I use the key?'], {
    conditions: (text) => (text === guard ? held : null),
    onDraw: (menu) => { if (menu.via === 'other') held = false; },
  });
  assert.deepEqual(menus.map(texts), ['What is this place? | Who are you? | Can I use the key? | Bye!',
    'Who are you? | Can I use the key? | Bye!', 'Who are you? | Bye!']);
  assert.deepEqual(menus.slice(1).map((menu) => [menu.via, menu.chosen, menu.leaveOut]),
    [['other', 'What is this place?', 'What is this place?'], ['other', 'What is this place?', 'What is this place?']]);
});

test('"without" leaves out only the topic just heard: one heard before comes back', () => {
  // RSProx 331: Jex leaves out each question as it is asked, and Apmeken, left out at t2806, is back at t3014.
  const topic = (text) => ({ text, steps: [{ npc: `About that: ${text}` }, without] });
  const tree = [{ type: 'choice', options: [topic('Who are you?'), topic('What is this place?'), topic('Any news?'),
    { text: 'Bye!' }] }];
  const menus = converse(tree, ['Who are you?', 'What is this place?', 'Any news?', 'Bye!']);
  assert.deepEqual(menus.map(texts), [
    'Who are you? | What is this place? | Any news? | Bye!',
    'What is this place? | Any news? | Bye!',
    'Who are you? | Any news? | Bye!',
    'Who are you? | What is this place? | Bye!',
  ]);
  assert.deepEqual(menus.slice(1).map((menu) => [menu.via, menu.chosen, menu.leaveOut]), [
    ['other', 'Who are you?', 'Who are you?'],
    ['other', 'What is this place?', 'What is this place?'],
    ['other', 'Any news?', 'Any news?'],
  ]);
});

test('"same" shows the menu again whole, the option just picked included', () => {
  // osrsreboxed-db writes {{tact|same}} where a capture shows that: Client of Kourend's store owners, Enlightened Journey's
  // item menu (tick 765), One Small Favour and Garden of Tranquillity's Charm refusals (ticks 908, 1316, 1755).
  const same = { type: 'jump', reference: 'same' };
  const tree = [{ type: 'choice', options: [{ text: 'Who are you?', steps: [{ npc: 'Me.' }, same] },
    { text: 'What is this place?', steps: [{ npc: 'Here.' }, same] }, { text: 'Bye!' }] }];
  const menus = converse(tree, ['Who are you?', 'Who are you?', 'What is this place?', 'Bye!']);
  assert.deepEqual(menus.map(texts), Array(4).fill('Who are you? | What is this place? | Bye!'));
  assert.deepEqual(menus.slice(1).map((menu) => [menu.via, menu.chosen, menu.leaveOut]), [
    ['same', 'Who are you?', null], ['same', 'Who are you?', null], ['same', 'What is this place?', null]]);
});

test('menu handlers see the whole menu, and the engine leaves the option out of what they leave', () => {
  const topic = (text) => ({ text, steps: [{ npc: `About that: ${text}` }, without] });
  const tree = [{ type: 'choice', options: [topic('Who are you?'), topic('What is this place?'), { text: 'Bye!' }] }];
  // A handler that tells its menu by its options sees the one just heard too (the Mage of Zamorak's two topics).
  const plain = converse(tree, ['Who are you?']);
  assert.deepEqual([plain[1].seen, plain[1].leaveOut], [['Who are you?', 'What is this place?', 'Bye!'], 'Who are you?']);
  assert.equal(texts(plain[1]), 'What is this place? | Bye!');
  // One whose NPC offers it again clears `leaveOut` (Rantz's first menu after "How many chompies do I have to stick?").
  const kept = converse(tree, ['Who are you?'], { onMenu: (notice) => { if (notice.via === 'other') notice.leaveOut = null; } });
  assert.equal(texts(kept[1]), 'Who are you? | What is this place? | Bye!');
  // Options a handler puts in place of the menu's lose it too.
  const replaced = converse(tree, ['Who are you?'], { onMenu: (notice) => {
    if (notice.via === 'other') notice.options = [...notice.options].reverse();
  } });
  assert.equal(texts(replaced[1]), 'Bye! | What is this place?');
});

test('the Cooking tutor leaves out the topic just heard, as RSProx 3173 shows', () => {
  const tutor = data['Cooking tutor'].variants['dialogue-on-members-worlds'];
  // t350, then t358 after "How can I train my cooking?".
  const main = converse(tutor, ['How can I train my cooking?']);
  assert.deepEqual(main.map(texts), ['How can I train my cooking? | What kinds of things can I cook? | No, thank you.',
    'What kinds of things can I cook? | No, thank you.']);
  // t595, then t799, t1071, t1224 and t1386: the foods less the one just heard. Live also offers "Not right now.",
  // which isn't in his transcript.
  const foods = ['Tell me about Fish and Meat.', 'Tell me about Brewing.', 'Tell me about Vegetables.',
    'Tell me about Pies and Pizzas.'];
  const menus = converse(tutor, ['What kinds of things can I cook?', ...foods]);
  assert.deepEqual(menus.slice(1).map(texts), [foods.join(' | '),
    ...foods.map((heard) => foods.filter((food) => food !== heard).join(' | '))]);
});

test('Jex leaves out the god just asked about, as RSProx 331 shows', () => {
  // Ticks 2800-2806, 3006-3014, 3224-3237 and 3508-3520 (osrsreboxed-db marks his gods menu "without").
  const jex = data.Jex.variants['standard-dialogue'];
  const gods = ['Could you tell me more about Apmeken?', 'Could you tell me more about Het?',
    'Could you tell me more about Crondis?', 'Could you tell me more about Scabaras?', 'Interesting. Thanks for the information.'];
  const asked = gods.slice(0, 4);
  const opening = converse(jex, []);
  const into = opening[0].options.find((option) => /gods|Menaphite/i.test(option));
  assert.ok(into, texts(opening[0]));
  const menus = converse(jex, [into, ...asked]);
  assert.deepEqual(menus.slice(1).map(texts), [gods.join(' | '),
    ...asked.map((god) => gods.filter((option) => option !== god).join(' | '))]);
});

test('Dusty Aliv and Irene show the whole menu again, as RSProx 3009 and 711 show', () => {
  // 3009 ticks 1623, 1777 and 1894: "What is this place?" and "Who are you?" each come back. The menu is his default.
  const dusty = pickVariant(data['Dusty Aliv']);
  const first = converse(dusty, []);
  const asked = ['What is this place?', 'Who are you?'];
  const menus = converse(dusty, [...asked]);
  assert.ok(asked.every((option) => first[0].options.includes(option)), texts(first[0]));
  assert.deepEqual(menus.slice(1, 3).map(texts), [texts(first[0]), texts(first[0])]);
  // 711 ticks 9825, 9951 and 10074: "Have you tried..." comes back with all three each time.
  const irene = data.Irene;
  const tried = ['Drinking it?', 'Sampling it?', 'Putting random things in it?'];
  const path = [];
  const find = (steps, trail) => {
    for (const step of steps ?? []) {
      if (step?.options?.some((option) => option.text === tried[0])) { path.push(...trail); return true; }
      for (const option of step?.options ?? []) if (find(option.steps, [...trail, option.text])) return true;
    }
    return false;
  };
  const variant = Object.values(irene.variants ?? {}).find((steps) => { path.length = 0; return find(steps, []); })
    ?? (find(irene.steps, []) ? irene.steps : null);
  assert.ok(variant, 'Irene has the "Have you tried..." menu');
  const played = converse(variant, [...path, ...tried], { branches: irene.branches });
  const shown = played.filter((menu) => menu.options.includes(tried[0])).map(texts);
  assert.ok(shown.length >= 3, shown.join(' / '));
  assert.ok(shown.every((menu) => tried.every((option) => menu.includes(option))), shown.join(' / '));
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
  // The training-area list again, not the main menu (no capture says whether the area just heard is in it).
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

test('the spirits of the Elid and the Nardah genie show the menus of the whole-quest recording', () => {
  const { variants, branches } = data['Spirits of the Elid'];
  const spirits = variants['the-waterfall-talking-to-the-spirits-of-the-elid'];
  const topics = ['Wow how do you finish each others sentences like that?', 'Give Nardah its water back!',
    "Yes, it wasn't so easy getting in here.", 'I come as an emissary from the people of Nardah.',
    'What manner of beings are you?'];
  const without = (left) => topics.filter((topic) => topic !== left).join(' | ');
  const fountain = 'Is there anything they can do to get their fountain working again?';
  const sentences = "Hey you've stopped finishing each others sentences.";
  const towns = "Don't many other towns not follow Elidinis though?";
  const story = 'Yes I would like to hear this story.';
  // RSProx 930110 (rev 243) t2515-2563.
  assert.deepEqual(converse(spirits, [topics[0], topics[1], 'I come as an emissary from the people of Nardah',
    sentences, towns, story], { branches }).map(texts), [
    topics.join(' | '), without(topics[0]),
    'I come as an emissary from the people of Nardah | Who are you calling little? | '
      + 'Just tell me what it takes to get Nardah some water.',
    [fountain, sentences, towns].join(' | '), [fountain, towns].join(' | '), [story, fountain].join(' | '),
  ]);
  // No recording picks this one: it is a topic like the others, not a "Yes" to a question, and is left out as they are.
  assert.deepEqual(converse(spirits, [topics[2]], { branches }).map(texts), [topics.join(' | '), without(topics[2])]);

  const genie = variants['the-crevice-talking-to-the-genie'];
  const ask = ["I'm after a statue that was thrown down here.", "You're a genie, grant me a wish.",
    'Why are you sitting here in the dark?', "I'm just looking around."];
  const wish = ['Well you seem quite scary.', ask[0], 'Why are you sitting here in the dark.', 'Well I must be off now.'];
  // t2937-2965.
  assert.deepEqual(converse(genie, [ask[1], wish[0], wish[2], wish[3]], { branches }).map(texts), [
    ask.join(' | '), wish.join(' | '), wish.slice(1).join(' | '),
    ['Very pleasant, the snakes are a nice touch.', ask[0], ask[1], wish[3]].join(' | '),
  ]);
  // t3000-3030.
  const deal = ["Isn't that a little harsh?", "How am I meant to remove someone's soul?", 'Ok I agree to the deal.',
    'No way am I agreeing to that.'];
  const unsure = "I'm not sure they know you're down here.";
  assert.deepEqual(converse(genie, [ask[0], unsure, deal[0], deal[1], deal[0], deal[3]], { branches }).map(texts), [
    ask.join(' | '), `Maybe I can make a deal for it? | ${unsure}`, deal.join(' | '),
    deal.slice(1).join(' | '), [deal[0], deal[2], deal[3]].join(' | '), deal.slice(1).join(' | '),
  ]);
});
