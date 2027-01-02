// Crab Quest played from the first sip to the shells, asserting what the client is sent: the boxes and lines,
// their heads, the varbits and their moments, the scenes. Against rsprox local 1003242 (revision 243).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { setup } = require('./crab-quest-harness.cjs');

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  require('../dist/game/definition/ObjectDefinition').ObjectDefinition.init();
});

const STAGE = 15842;
const BOTTLE = 62438;
const NET = 305;
const alive = (h, id) => h.spawned.filter((npc) => npc.definition.id === id && npc.isRegistered());
const texts = (shown) => shown.map((entry) => entry.text);

function drink(h) {
  for (const fn of h.hooks.objects) {
    fn({ player: h.player, objectId: BOTTLE, clickType: 1, location: { x: 3055, y: 2639, z: 0 }, definition: { getActions: () => ['Drink'] } });
  }
}

/** A player in the dream at `stage`, with source tiles through `at` and back through `src`. */
function dreaming(stage, prepare) {
  const h = setup();
  const quest = h.loadQuest();
  prepare?.(h);
  h.setLocation(3054, 2639);
  quest.setStage(h.player, stage);
  h.emit('npc-dialogue:action', { npcId: 16471, stepId: stage < 5 ? 'Cc5OQV' : 'H_lEXB', kind: 'message', text: '' });
  h.tick(16);
  h.manager.reset();
  const here = h.player.getLocation();
  const dx = here.getX() - 3054, dy = here.getY() - 2639;
  return { h, quest, at: (x, y) => [x + dx, y + dy], src: (x, y) => [x - dx, y - dy] };
}
const mainCrab = (h) => [...alive(h, 16469), ...alive(h, 16470)][0];

test('the first sip: the captured ticks from the sip to the first line', () => {
  const h = setup();
  const quest = h.loadQuest();
  h.hooks.custom.set('quest:is-complete', [(request) => { request.complete = true; }]);
  h.setLocation(3054, 2639);
  drink(h);
  assert.deepEqual(h.showing().options, ['Yes.', 'No.']);
  h.pick('Yes.');
  assert.deepEqual(h.typed, [[h.core.ChatType.SPAM, 'Against your better judgement, you pick up the bottle and take a sip...']]);
  assert.deepEqual(h.player.animations, [14510], 'the sip');
  assert.equal(quest.getStage(h.player), 0, 'not started yet');
  h.tick(2);
  assert.equal(h.typed.at(-1)[1], '...and immediately black out.');
  assert.equal(h.player.animations.at(-1), 836);
  assert.deepEqual(h.mounts.at(-1).args, [0, 255, 0, 0, 50]);
  h.tick(1);
  assert.equal(h.varValues.get(6719), 2, 'the minimap goes a tick later');
  h.tick(1);
  assert.equal(h.area?.getName(), 'Crab Quest dream');
  h.tick(5);
  assert.deepEqual(h.player.graphics, [245]);
  assert.equal(h.varValues.get(6719), 0);
  h.tick(4);
  assert.equal(h.player.animations.at(-1), 7330);
  assert.equal(quest.getStage(h.player), 0);
  h.tick(1);
  assert.equal(h.player.animations.at(-1), 65535, 'issue 6670: the reset that lets the client walk');
  assert.equal(quest.getStage(h.player), 5, 'crab_main 5 with "Urrrrrgh!"');
  // The opening talk, with its stages on the lines live sends them with.
  for (const [text, stage] of [['Something tells me that I shouldn\'t take advice from you.', 5],
    ['Are you learning, though? Because I am learning nothing from this.', 10], ['Yeah...', 15]]) {
    h.until(text);
    assert.equal(quest.getStage(h.player), stage, text);
    assert.equal(h.showing().head, 16469);
  }
  h.until("The crab's voice trails off as he looks up towards the trees and his face, somehow, appears to turn redder.");
  assert.equal(h.showing().kind, 'box');
  assert.equal(quest.getStage(h.player), 20);
  h.until('See ya!');
  assert.equal(quest.getStage(h.player), 25);
});

test('drinking inside asks first, then wakes the player where they drank; drinking again resumes the crab', () => {
  const { h, quest } = dreaming(25);
  drink(h);
  assert.equal(h.showing().kind, 'box', 'the second dose is explained in a message box');
  h.next();
  assert.deepEqual(h.showing().options, ['Yes.', 'No.']);
  h.pick('Yes.');
  h.tick(4);
  assert.equal(h.area, null);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], [3054, 2639]);
  assert.equal(h.varValues.get(15868), 0);
  h.tick(10);
  assert.match(h.typed.at(-1)[1], /^Your headache seems to have cleared/);
  assert.equal(h.player.held, false);
  drink(h);
  assert.equal(h.showing().kind, null, 'no question the second time');
  h.tick(14);
  assert.equal(h.typed.at(-1)[1], 'You wake up with a headache.');
  h.until('No luck finding shells? There should be some on the beach or around the island.');
  assert.equal(quest.getStage(h.player), 25);
});

test('the headache: a boat is refused in a message box, a teleport in chat, the chest by the player', () => {
  const { h } = dreaming(25);
  const board = { player: h.player, allow: true, reason: 'x' };
  h.emit('sailing:can-board', board);
  assert.deepEqual([board.allow, board.reason], [false, null]);
  assert.equal(h.showing().kind, 'box');
  assert.match(h.showing().text, /difficult to find your boat/);
  h.next();
  const teleport = { player: h.player, allow: true };
  h.emit('teleport:can-start', teleport);
  assert.equal(teleport.allow, false);
  assert.match(h.messages.at(-1), /how to teleport/);
  const chest = { player: h.player, allow: true };
  h.emit('thieving:can-picklock-chest', chest);
  assert.equal(chest.allow, false);
  assert.match(h.showing().text, /^What if I'm currently dreaming\?/);
});

test('shells go one at a time: the item box, then the shell, its varbit and the reaction', () => {
  const { h, quest } = dreaming(25);
  for (const id of [34577, 34580, 34575, 34583, 34581]) h.inventory.set(id, 1);
  h.talk(mainCrab(h));
  assert.equal(h.showing().text, 'Looks like you have some seashells with you! Let me take them off you!');
  h.next();
  assert.deepEqual([h.showing().kind, h.showing().item, h.showing().text], ['item', 34577, 'You hand in a vivid orange shell.']);
  assert.equal(h.inventory.get(34577), 1, 'still held while the box shows');
  assert.equal(h.varValues.get(15846), 0);
  h.next();
  assert.equal(h.inventory.get(34577), 0);
  assert.equal(h.varValues.get(15846), 1, 'crab_seashell_3');
  assert.match(h.showing().text, /^Acceptable\./);
  h.until('That one sounds absolutely awful. Yeet!');
  assert.equal(h.inventory.get(34583), 0, 'the bad shell goes with the line');
  h.until(null);
  assert.equal(h.attrs.get('quest.crab_quest.shells-handed'), 4);
  // The reminder without a shell counts as he does.
  h.talk(mainCrab(h));
  assert.match(h.showing().text, /^We've got 10 different notes\./);
  h.until(null);
  // The last three; a bad shell still held goes with the seventh.
  for (const id of [34578, 34576, 34579, 34582]) h.inventory.set(id, 1);
  h.talk(mainCrab(h));
  h.until('You hand in an exotic-looking shell.');
  assert.equal(quest.getStage(h.player), 25);
  h.next();
  assert.equal(quest.getStage(h.player), 30);
  assert.equal(h.inventory.get(34582), 0);
  h.until("I'll see what I can do.");
  assert.equal(quest.getStage(h.player), 35);
  h.until(null);
});

test('a shell he already has is kept (tick 1077)', () => {
  const { h } = dreaming(25, (h) => { h.attrs.set('crab-quest:shells-handed-mask', 4); h.attrs.set('quest.crab_quest.shells-handed', 1); });
  h.inventory.set(34577, 1);
  h.talk(mainCrab(h));
  assert.deepEqual(texts(h.until(null)), ['Looks like you have a seashell with you! Let me take it off you!', "Actually, I've already got that one. You can keep it."]);
  assert.equal(h.inventory.get(34577), 1);
});

test('a hand-in broken off halfway takes nothing the crab did not get', () => {
  const { h, quest } = dreaming(25);
  h.inventory.set(34577, 1);
  h.talk(mainCrab(h));
  h.next();
  h.manager.reset();
  assert.equal(h.inventory.get(34577), 1);
  assert.equal(h.attrs.get('quest.crab_quest.shells-handed') ?? 0, 0);
  h.talk(mainCrab(h));
  h.next();
  h.inventory.set(34577, 0); // dropped under the open box
  h.next();
  assert.equal(h.attrs.get('quest.crab_quest.shells-handed') ?? 0, 0);
  assert.equal(quest.getStage(h.player), 25);
});

test('shells wash up again 20 ticks after they are taken: a good one only once it is not held', () => {
  const { h, src, at } = dreaming(25);
  const ground = (id) => h.core.World.getItems().filter((item) => item.getPrivateArea() === h.area && item.getItem().getId() === id && !item.isPendingRemoval());
  const take = (id, x, y) => {
    for (const item of ground(id)) h.core.ItemOnGroundManager.deregister(item);
    h.inventory.set(id, 1);
    h.pickup(id, ...at(x, y));
  };
  assert.equal(ground(34577).length, 1);
  take(34577, 3051, 2634);
  take(34582, 3048, 2645);
  h.tick(19);
  assert.equal(ground(34582).length, 0);
  h.tick(1);
  assert.equal(ground(34582).length, 1, 'the bad shell, though one is held');
  assert.equal(ground(34577).length, 0, 'the good one is held');
  h.inventory.set(34577, 0);
  h.tick(20);
  assert.equal(ground(34577).length, 1);
  const position = ground(34577)[0].getPosition();
  assert.deepEqual(src(position.getX(), position.getY()), [3051, 2634]);
});

test('the flotsam drifts between its four places with two splashes', () => {
  const { h, src } = dreaming(25);
  const flotsam = alive(h, 16820)[0];
  const places = ['3048,2632', '3051,2632', '3053,2632', '3057,2633'];
  const seen = new Set();
  for (let move = 0; move < 6; move++) {
    const from = src(flotsam.definition.x, flotsam.definition.y).join();
    assert.ok(places.includes(from), from);
    h.areaSounds.length = 0;
    h.tick(561);
    const to = src(flotsam.definition.x, flotsam.definition.y).join();
    assert.equal(h.areaSounds.filter(([sound, x, y, radius]) => sound === 2601 && radius === 5 && places.includes(src(x, y).join())).length % 2, 0);
    assert.ok(h.areaSounds.length >= 2);
    seen.add(to);
  }
  assert.ok(seen.size > 1, 'it moved');
  assert.equal(alive(h, 16820).length, 1);
});

test('netting: refused before he asks, then cast, three catches and one xp each', () => {
  const { h, quest } = dreaming(30);
  h.inventory.set(NET, 1);
  const flotsam = alive(h, 16820)[0];
  h.talk(flotsam, 16820, 'Net');
  assert.equal(h.showing().text, 'I am not touching that without a good reason.');
  h.next();
  quest.setStage(h.player, 35);
  const use = { player: h.player, npcId: 16820, itemId: NET, target: flotsam, handled: false };
  for (const fn of h.hooks.itemOnNpc) fn(use);
  assert.equal(use.handled, true, 'the net used on it is its Net option');
  const spam = h.core.ChatType.SPAM;
  assert.deepEqual(h.typed.at(-1), [spam, 'You cast out your net...']);
  h.tick(3);
  assert.deepEqual(h.typed.at(-1), [spam, 'You catch a sea-soaked bowstring.']);
  h.tick(6);
  assert.deepEqual(h.typed.at(-1), [spam, 'You catch a small battered barrel.']);
  assert.equal(quest.getStage(h.player), 35);
  h.tick(6);
  assert.deepEqual(h.typed.at(-1), [spam, 'You catch a weathered rosewood plank.']);
  assert.equal(quest.getStage(h.player), 37);
  assert.deepEqual(h.xp.map(([, amount]) => amount), [1, 1, 1]);
  assert.equal(alive(h, 16820).length, 0);
  h.tick(1);
  assert.deepEqual([h.showing().kind, h.showing().text], ['box', 'There is nothing left here.']);
});

test('a lost instrument brings the flotsam back, and it can be fished and made again', () => {
  const { h, quest } = dreaming(40, (h) => {
    h.attrs.set('crab-quest:floatsam-caught', 3);
    h.attrs.set('quest.crab_quest.instrument-made', true);
  });
  assert.equal(alive(h, 16820).length, 0);
  h.talk(mainCrab(h));
  h.until("Luckily, the rubbish didn't stay away from our island for long. Maybe you can just fish the materials for another one.");
  assert.equal(h.varValues.get(15852), 0);
  assert.equal(alive(h, 16820).length, 1);
  h.until(null);
  h.inventory.set(NET, 1);
  h.talk(alive(h, 16820)[0], 16820, 'Net');
  h.tick(17);
  h.next();
  h.sounds.length = 0;
  for (const fn of h.hooks.itemOnItem) fn({ player: h.player, usedItemId: 34584, usedWithItemId: 34586 });
  assert.deepEqual([h.showing().kind, h.showing().item], ['item', 34587]);
  assert.equal(h.sounds[0][0], 3768);
  assert.equal(quest.getStage(h.player), 40);
});

test('lost makings bring the flotsam back too (tick 1834)', () => {
  const { h } = dreaming(37, (h) => {
    h.attrs.set('crab-quest:floatsam-caught', 3);
    h.attrs.set('quest.crab_quest.materials-fished', true);
  });
  assert.equal(alive(h, 16820).length, 0);
  h.talk(mainCrab(h));
  h.until("Don't worry, flotsam never stays away from this island for very long. Yep, there it is!");
  assert.equal(h.varValues.get(15852), 0);
  assert.equal(alive(h, 16820).length, 1);
});

test('every line the quest acts on is worded as the dialogue data has it', () => {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const source = readFileSync(join(__dirname, '../plugins/quests/quests/CrabQuest.Quest.js'), 'utf8').replaceAll('\r\n', '\n');
  const record = JSON.stringify(JSON.parse(readFileSync(join(__dirname, '../data/definitions/npc-dialogues.json'), 'utf8'))['Crab Quest']);
  const keys = ['LINE_SHOWN', 'LINE_CONTINUED'].flatMap((name) => {
    const block = source.match(new RegExp(`const ${name} = new Map\\(\\[\\n([\\s\\S]*?)\\n  \\]\\);`))[1];
    return [...block.matchAll(/^    \[("(?:[^"\\]|\\.)*")/gm)].map((match) => JSON.parse(match[1]));
  });
  assert.ok(keys.length >= 18);
  // A Wiki rewording that reaches the data would otherwise leave the line's action silently unplayed.
  assert.deepEqual(keys.filter((key) => !record.includes(JSON.stringify(key).slice(1, -1))), []);
});

test('the instrument changes claws in the dark, is named and tuned (ticks 1847-1893)', () => {
  const { h, quest } = dreaming(40, (h) => { h.attrs.set('crab-quest:floatsam-caught', 3); h.attrs.set('quest.crab_quest.instrument-made', true); });
  h.inventory.set(34587, 1);
  h.talk(mainCrab(h));
  h.until("Yes! It's right here. Let me give it to you.");
  h.next();
  assert.deepEqual(h.mounts.at(-1).args, [0, 255, 0, 0, 50]);
  assert.equal(h.inventory.get(34587), 1);
  h.tick(2);
  assert.equal(quest.getStage(h.player), 45);
  assert.equal(h.inventory.get(34587), 0);
  assert.equal(alive(h, 16469).length, 0);
  assert.equal(alive(h, 16470).length, 1);
  assert.deepEqual(h.mounts.at(-1).args, [0, 0, 0, 255, 50]);
  h.tick(2);
  assert.deepEqual([h.showing().kind, h.showing().item], ['item', 34587]);
  h.until('Oh wow, that is a nice instrument. What do you call it?');
  assert.equal(h.showing().head, 16470);
  h.manager.reset(); // closed before it had a name
  h.talk(mainCrab(h));
  assert.equal(h.showing().text, 'Oh wow, that is a nice instrument. What do you call it?', 'he asks again');
  h.next();
  h.pick("I don't actually know.");
  assert.equal(h.varValues.get(15843), 3);
  h.until('How do you play it?');
  h.next();
  h.pick("I don't actually know.");
  h.until('I will experiment, then!');
  assert.equal(quest.getStage(h.player), 45);
  h.next();
  assert.equal(quest.getStage(h.player), 47);
  assert.ok(h.placed.some(({ id }) => id === 62470), 'the hiding places are there');
});

test('the band practises: every crab each five ticks from its own arrival', () => {
  const { h } = dreaming(47, (h) => { h.attrs.set('quest.crab_quest.recruited', 1 << 1); });
  const crab = mainCrab(h);
  const mate = alive(h, 16483)[0];
  h.tick(40);
  for (const [npc, animations] of [[crab, [14501]], [mate, [1312, 1313]]]) {
    assert.ok(npc.animations.length >= 8);
    assert.ok(npc.animations.every((id) => animations.includes(id)));
    npc.animationTicks.slice(1).forEach((tick, index) => assert.equal(tick - npc.animationTicks[index], 5));
  }
});

/** Every recruit: how it is reached, its options and its join bit. */
const RECRUITS = [
  { loc: 62473, tile: [3043, 2640], sit: [3042, 2640], bit: 0, crab: [3042, 2639] },
  { loc: 62470, tile: [3042, 2637], sit: [3041, 2638], bit: 1, crab: [3041, 2637] },
  { loc: 62475, tile: [3036, 2644], sit: [3037, 2643], bit: 2, crab: [3038, 2644], picks: {
    '1, 2, 3, 10, 11, 12, 13, 20, 21, 22, 23...': 1, 'Every 100 years.': 1, 'On the beach.': 1, '210.': 1 } },
  { loc: 62471, tile: [3037, 2647], stand: [3038, 2646], bit: 3, crab: [3037, 2646] },
  { loc: 62472, tile: [3039, 2647], stand: [3040, 2646], bit: 4, crab: [3040, 2647] },
  { loc: 62470, tile: [3040, 2649], stand: [3041, 2648], bit: 5, crab: [3041, 2649] },
  { loc: 62470, tile: [3048, 2658], stand: [3048, 2657], bit: 6, crab: [3049, 2658] },
  { loc: 62475, tile: [3046, 2656], sit: [3047, 2655], bit: 7, crab: [3047, 2655] },
  { loc: 62477, tile: [3054, 2656], stand: [3053, 2655], bit: 8, crab: [3053, 2656] },
  { loc: 62478, tile: [3049, 2635], stand: [3050, 2636], bit: 9, crab: [3051, 2636] },
  { loc: 62478, tile: [3057, 2640], stand: [3057, 2639], bit: 10, crab: [3056, 2640] },
];

function recruit({ h, at }, entry) {
  h.setLocation(...at(...(entry.sit ?? entry.stand)));
  h.investigate(entry.loc, ...at(...entry.tile));
  if (entry.sit) {
    assert.equal(h.showing().text, 'No crab is coming out of the tree. Maybe they are too scared?');
    h.next();
    h.sit(...at(...entry.sit));
    let waited = 0;
    while (h.showing().text !== 'A crab appears!') { h.tick(); assert.ok(++waited <= 20); }
    assert.ok(entry.bit === 0 ? waited === 20 : [4, 8, 12].includes(waited), `waited ${waited}`);
  }
  const shown = h.until('A crab appears!', entry.picks);
  const crab = alive(h, 16483).at(-1);
  assert.deepEqual([crab.definition.x, crab.definition.y], at(...entry.crab), `crab ${entry.bit}`);
  return [...shown, ...h.until(null, entry.picks)];
}

test('all eleven leaders and the shy crab: the talks, the remarks and the varbits in live\'s order', () => {
  const d = dreaming(47);
  const { h, quest, at } = d;
  const talk = () => { h.talk(mainCrab(h)); };
  let recruited = 0;
  for (const entry of RECRUITS.filter(({ bit }) => bit !== 6)) {
    const shown = recruit(d, entry);
    recruited++;
    assert.equal(h.varValues.get(15881), 0, 'crab_partial_complete waits for the penguin and the shy crab');
    assert.ok(!texts(shown).some((text) => /probably found enough/.test(text)));
    assert.equal(shown.at(-1).kind, 'box', 'the scutter is a message box');
    assert.equal(alive(h, 16483).length, recruited, 'at practice, and nobody left by the tree');
    if (recruited < 6) {
      talk();
      assert.equal(h.showing().text, 'How is the practice going?');
      h.manager.reset();
    }
  }
  talk();
  assert.match(h.showing().text, /^While you were away, I heard of a commotion/);
  assert.equal(h.varValues.get(15882), 0);
  h.next();
  assert.equal(h.varValues.get(15882), 1, 'crab_told_about_commotion');
  h.until(null);
  const penguinTalk = recruit(d, RECRUITS.find(({ bit }) => bit === 6));
  const cover = penguinTalk.find((entry) => entry.text === "A 'crab' appears!");
  assert.equal(cover.kind, 'box');
  assert.equal(penguinTalk.find((entry) => /^My cover has been blown/.test(entry.text)).head, 16485);
  assert.equal(penguinTalk.find((entry) => /^Yo! The angry bird/.test(entry.text)).head, 16483);
  assert.equal(h.varValues.get(15867), 1);
  assert.equal(h.varValues.get(15881), 0, 'still the shy crab');
  talk();
  assert.equal(h.showing().text, 'We could do with, er, more girl leaders.');
  h.until("Hmm-mmm! I got you!");
  assert.equal(h.varValues.get(15883), 1, 'crab_told_about_girl');
  h.until(null);
  h.investigate(62472, ...at(3044, 2653));
  const shy = h.until(null);
  assert.equal(shy.find((entry) => entry.kind === 'npc').head, 16484);
  assert.equal(shy.at(-1).text, 'I think I have found all of the crabs that were going to be leaders. I should go back to see how the practice is going.');
  assert.equal(h.varValues.get(15881), 1);
  assert.equal(h.varValues.get(15884), 1, 'crab_total_complete');
  assert.equal(quest.getStage(h.player), 47, 'the stage waits for the talk');
  h.investigate(62472, ...at(3044, 2653));
  assert.equal(h.showing().text, 'The crab that was in this tree has wandered off.');
  h.next();
  talk();
  h.until("That's none of your business!");
  assert.equal(h.showing().head, 16472, 'blushing');
  assert.equal(quest.getStage(h.player), 50);
});

test('six leaders, the penguin and the shy crab are enough to wait for the rest', () => {
  const d = dreaming(47, (h) => {
    h.attrs.set('quest.crab_quest.recruited', 0b1011111);
    h.attrs.set('quest.crab_quest.kicked-penguin', true);
  });
  const { h, quest, at } = d;
  h.investigate(62472, ...at(3044, 2653));
  assert.match(h.until(null).at(-1).text, /^Unless I really like talking to crabs/);
  h.talk(mainCrab(h));
  h.until("I've done enough talking. I'll wait here.", { 'Wait for leaders to turn up.': 1 });
  h.next();
  assert.deepEqual(h.mounts.at(-1).args, [0, 255, 0, 0, 50]);
  h.tick(3);
  assert.equal(quest.getStage(h.player), 47);
  h.tick(1);
  assert.equal(quest.getStage(h.player), 50);
  assert.deepEqual(h.mounts.at(-1).args, [0, 0, 0, 255, 50]);
  assert.equal(alive(h, 16483).length, 11);
  for (let index = 0; index < 11; index++) assert.equal(h.varValues.get(15853 + index), 1, `crab_bandmate_${index + 1}`);
  // Ones nobody asked answer with the main crab's conversation (tick 6547), and keep their recruited bit clear.
  assert.equal([...Array(11).keys()].filter((index) => h.varValues.get(15869 + index) === 1).length, 6);
  h.talk(mainCrab(h));
  assert.equal(h.showing().text, 'The whole band is complete! Thanks for your help.');
});

test('a crab that will not join stays out: its tree says so, and it can be talked to again', () => {
  const { h, at } = dreaming(47);
  h.setLocation(...at(3038, 2638));
  h.investigate(62470, ...at(3038, 2637));
  h.until(null);
  const fan = alive(h, 16483)[0];
  h.tick(30);
  assert.ok(fan.isRegistered());
  h.investigate(62470, ...at(3038, 2637));
  assert.equal(h.showing().text, 'The crab that was in this tree is currently wandering around.');
  h.next();
  h.talk(fan);
  assert.match(h.showing().text, /^Hello! I'm here on behalf of my crab friend/, 'without coming out again');
  // Another can be out at the same time.
  h.manager.reset();
  h.setLocation(...at(3053, 2655));
  h.investigate(62477, ...at(3054, 2656));
  assert.equal(alive(h, 16483).length, 2);
});

test('failing the quiz: the crab goes over the ceremony and the counting (ticks 3089-3094)', () => {
  const { h, at } = dreaming(47);
  const quiz = RECRUITS.find(({ bit }) => bit === 2);
  h.setLocation(...at(...quiz.sit));
  h.investigate(quiz.loc, ...at(...quiz.tile));
  h.next();
  h.sit(...at(...quiz.sit));
  h.until("That's ridiculous, I won't hear another word from you.", { '1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11...': 1 });
  h.until(null);
  h.talk(mainCrab(h));
  const shown = h.until(null);
  assert.ok(texts(shown).includes('1, 2, 3, 10, 11, 12, 13, 20, 21...'));
  assert.equal(shown.find((entry) => entry.text === 'The crab gives you a look.').kind, 'box');
  assert.ok(texts(shown).indexOf('Thank you!') < texts(shown).indexOf('Any idea where to look?'));
});

test('investigating while sitting stands the player up and the crab stays hidden', () => {
  const { h, at } = dreaming(47);
  h.setLocation(...at(3047, 2655));
  h.investigate(62475, ...at(3046, 2656));
  h.next();
  h.sit(...at(3047, 2655));
  h.tick(1);
  h.investigate(62475, ...at(3046, 2656));
  assert.equal(h.player.animations.at(-1), 65535);
  h.next();
  h.tick(25);
  assert.equal(alive(h, 16483).length, 0);
});

test('the dance: the penguin, the spin onto the crab and the way back, then the ceremony is asked for', () => {
  const { h, quest, at } = dreaming(50, (h) => {
    h.attrs.set('quest.crab_quest.recruited', 2047);
    h.attrs.set('crab-quest:shy-progress', 3);
  });
  h.talk(mainCrab(h));
  h.until("Let's go over there where it's a bit less crowded.");
  h.next();
  assert.equal(quest.getStage(h.player), 55);
  h.tick(2);
  assert.equal(h.varValues.get(542), 1, 'cutscene_status');
  h.tick(2);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], at(3062, 2642));
  assert.equal(h.showing().kind, null);
  h.tick(3);
  assert.equal(h.showing().text, 'The point of the dance is to make a sturdy sand nest.');
  assert.equal(h.showing().head, 16474);
  assert.equal(h.varValues.get(6719), 0);
  h.until("You can change direction once you've done a full rotation.");
  assert.equal(alive(h, 16485).length, 0, 'no penguin until the line is continued');
  h.next();
  const penguin = alive(h, 16485)[0];
  assert.equal(penguin.said, 'Mission?');
  assert.equal(h.showing().kind, null);
  h.tick(2);
  assert.equal(h.showing().text, "Oh no you don't!");
  h.next();
  assert.equal(h.player.animations.at(-1), 423);
  h.tick(1);
  assert.equal(penguin.isRegistered(), false);
  assert.equal(h.projectiles.at(-1)[0], 4022);
  h.tick(1);
  assert.equal(h.showing().text, 'What?');
  h.until('I bet I can do it faster! Watch this!');
  h.next();
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], at(3062, 2641));
  assert.equal(h.player.animations.at(-1), 2107);
  h.tick(2);
  assert.match(h.showing().text, /^Nooo/);
  h.next();
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], at(3062, 2642));
  h.tick(2);
  assert.equal(h.showing().text, 'What have I done!');
  h.until('Disputable.');
  h.until('Please never attempt this again.');
  // A chatbox something else closed comes back, on the line it was on.
  h.manager.reset();
  h.tick(3);
  assert.equal(h.showing().text, 'Please never attempt this again.');
  h.next();
  assert.equal(quest.getStage(h.player), 60);
  h.tick(2);
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], at(3055, 2637));
  assert.equal(h.varValues.get(542), 0);
  assert.equal(alive(h, 16470).length, 1);
  h.tick(4);
  assert.match(h.showing().text, /^It's not long until the ceremony\./);
  assert.equal(h.showing().head, 16470);
  assert.equal(h.player.held, false);
});

/** Plays the ceremony, continuing each of its waits after `pace` ticks. */
function playCeremony(h, pace) {
  let ticks = 0;
  let waits = 0;
  while (h.area) {
    if (h.manager.isActive() && ++waits % (pace + 1) === pace) h.next();
    h.tick();
    assert.ok(++ticks < 1500, 'it ends');
  }
  return ticks;
}

test('the ceremony waits for the player, then the beach, the stage, the scroll and the shells (ticks 4888-4925)', () => {
  const { h, quest } = dreaming(60, (h) => { h.attrs.set('quest.crab_quest.instrument-name', 'banjo'); });
  h.inventory.set(NET, 1);
  h.attrs.set('quest.crab_quest.net-picked', 1);
  h.talk(mainCrab(h));
  h.until('Of course!');
  h.next();
  h.tick(60);
  assert.equal(h.area?.getName(), 'Crab Quest ceremony');
  const box = h.showing().text;
  assert.ok(box, 'a box is waiting');
  h.tick(100);
  assert.equal(h.showing().text, box, 'and still is');
  playCeremony(h, 3);
  const over = h.spawned.filter((npc) => npc.definition.id === 16481).flatMap((npc) => npc.teleports);
  const [[x, y]] = over; // the instance's own tiles
  assert.deepEqual(over.map((at) => [at[0] - x + 3046, at[1] - y + 2641]),
    [[3046, 2641], [3045, 2642], [3044, 2642], [3043, 2642], [3042, 2641], [3042, 2640]], 'he goes over in view (ticks 4747-4780)');
  assert.deepEqual([h.player.getLocation().getX(), h.player.getLocation().getY()], [3056, 2639]);
  assert.equal(quest.isComplete(h.player), false);
  assert.equal(h.varValues.get(15868), 0);
  h.tick(2);
  assert.equal(h.varValues.get(STAGE), 63);
  assert.equal(h.player.animations.at(-1), 4191);
  assert.deepEqual(h.mounts.at(-1).args, [0, 0, 0, 255, 50]);
  h.tick(2);
  assert.equal(quest.isComplete(h.player), true);
  assert.equal(h.inventory.get(NET), 0, 'the dream\'s net stays in the dream');
  assert.equal(h.player.held, false);
  assert.deepEqual(h.xp.map(([, amount]) => amount), [10000, 3000]);
  h.emit('interface:closed', { player: h.player, interfaceId: 153 }); // Escape or a walk closes it as its button does
  h.emit('quest:completed-scroll-closed', { player: h.player, key: 'crab_quest' });
  assert.equal(h.inventory.get(34589), 1);
  assert.deepEqual([h.showing().kind, h.showing().item], ['item', 34589]);
  assert.match(h.messages.at(-1), /^If lost, you can collect/);
  assert.deepEqual(texts(h.until(null)).slice(1), ['That was some strong stuff...', 'The crabs... Was it all a dream or did it actually happen?', 'I guess I will never know...']);
  assert.deepEqual(h.player.animations.slice(-3), [4713, 857, 2113]);
  // The bottle afterwards.
  drink(h);
  assert.equal(h.showing().text, 'The bottle is empty... You feel a sense of longing.');
  h.next();
  assert.match(h.messages.at(-1), /^You already have a collection/);
  h.inventory.set(34589, 0);
  drink(h);
  h.next();
  assert.deepEqual([h.showing().kind, h.inventory.get(34589)], ['item', 1]);
});

test('the player\'s own net comes out of the dream', () => {
  const { h, quest } = dreaming(60, (h) => { h.inventory.set(NET, 1); });
  assert.equal(h.varValues.get(15888), 1, 'crab_net: brought along');
  h.inventory.set(NET, 2);
  h.attrs.set('quest.crab_quest.net-picked', 1);
  h.talk(mainCrab(h));
  h.until('Of course!');
  h.next();
  h.tick(3);
  playCeremony(h, 1);
  h.tick(4);
  assert.equal(quest.isComplete(h.player), true);
  assert.equal(h.inventory.get(NET), 1);
  h.emit('interface:closed', { player: h.player, interfaceId: 12 });
  assert.equal(h.inventory.get(34589) ?? 0, 0, 'another interface');
  h.emit('quest:completed-scroll-closed', { player: h.player, key: 'crab_quest' });
  h.emit('interface:closed', { player: h.player, interfaceId: 153 });
  assert.equal(h.inventory.get(34589), 1, 'once');
});

test('a logout during the ceremony leaves the quest at stage 60 and stops the scene', () => {
  const { h, quest } = dreaming(60);
  h.talk(mainCrab(h));
  h.until('Of course!');
  h.next();
  h.tick(40);
  h.player.online = false;
  for (const fn of h.hooks.logout) fn({ player: h.player });
  h.tick(50);
  assert.equal(quest.isComplete(h.player), false);
  assert.equal(quest.getStage(h.player), 60);
  assert.equal(h.attrs.get('crab-quest:in-instance'), false);
});

test('the journal reads as live\'s at the captured stages', () => {
  const journal = require('../plugins/quests/crab/Journal.CrabQuest');
  const plain = (state) => journal({ stage: 47, dreaming: true, instrument: 'banjo', ...state }).map((line) => line.replace(/<col=\w+>|<\/col>/g, ''));
  assert.equal(plain({ stage: 25 })[3], 'The crab asked me to bring him some seashells to try and');
  assert.deepEqual(plain({ stage: 25, dreaming: false }).slice(-3), ['', 'To do this, I should drink from the bottle on the beach once', 'again.']);
  assert.equal(plain({ stage: 35 }).at(-1), 'should fish some materials to make one around the island.');
  assert.equal(plain({ stage: 37 }).at(-1), 'I need to combine the materials to make the instrument.');
  assert.equal(plain({}).at(-4), 'I now need to find other ceremonial leaders by investigating');
  const all = plain({ enoughLeaders: true, leadersReady: true, penguin: true, crush: true });
  assert.equal(all.length, 21);
  assert.equal(plain({ stage: 40 }).at(-1), 'I need to give the instrument to the crab.');
  assert.equal(plain({ stage: 45, instrument: null }).at(-1), 'I should talk to the crab about the instrument.', 'he has it by then');
  assert.equal(all.at(-1), 'I should report back to the crab playing the Banjo.');
  for (const stage of [0, 5, 10, 15, 20, 25, 30, 35, 37, 40, 45, 47, 50, 55, 60, 63]) assert.ok(plain({ stage }).every((line) => typeof line === 'string'));
});

test('with a full inventory the collection is not given, and nothing says it was', () => {
  const h = setup();
  const quest = h.loadQuest();
  h.setLocation(3054, 2639);
  quest.setStage(h.player, 63);
  h.inventory.set(995, 28);
  drink(h);
  h.next();
  assert.equal(h.inventory.get(34589) ?? 0, 0);
  assert.equal(h.showing().kind, null, 'no "You find some familiar shells"');
  assert.ok(h.messages.length > 0, 'told why');
  h.inventory.set(995, 27);
  drink(h);
  h.next();
  assert.equal(h.inventory.get(34589), 1);
});

test('the start: Pandemonium is required, "No." does nothing, and a finished quest never restarts', () => {
  const h = setup();
  const quest = h.loadQuest();
  h.setLocation(3054, 2639);
  drink(h);
  h.manager.reset();
  h.tick(20);
  assert.equal(quest.getStage(h.player), 0);
  assert.equal(h.area ?? null, null, 'without Pandemonium there is no dream');
  h.hooks.custom.set('quest:is-complete', [(request) => { request.complete = true; }]);
  drink(h);
  h.pick('No.');
  h.tick(20);
  assert.equal(quest.getStage(h.player), 0);
  assert.deepEqual(h.player.animations ?? [], []);
});

test('every fact the quest keeps on the player is saved', () => {
  const source = require('node:fs').readFileSync(require.resolve('../plugins/quests/quests/CrabQuest.Quest.js'), 'utf8');
  const used = new Set(source.match(/\b[A-Z_]+_ATTRIBUTE\b/g));
  const saved = new Set([...source.matchAll(/persistAttribute\(([A-Z_]+)/g)].map(([, name]) => name));
  assert.deepEqual([...used].filter((name) => !saved.has(name)), []);
});

test('netting with no room catches nothing, and an inventory filled between catches loses nothing', () => {
  const { h } = dreaming(35, (h) => { h.inventory.set(NET, 1); h.inventory.set(995, 25); });
  const flotsam = alive(h, 16820)[0];
  h.talk(flotsam, 16820, 'Net');
  assert.equal(h.showing().kind, 'box');
  h.next();
  h.inventory.set(995, 24);
  h.talk(flotsam, 16820, 'Net');
  h.tick(3);
  assert.equal(h.inventory.get(34586), 1);
  h.inventory.set(995, 26); // a weapon taken off
  h.tick(6);
  assert.equal(h.varValues.get(15852), 1, 'the barrel is still in the water');
  h.next();
  h.inventory.set(995, 20);
  h.talk(flotsam, 16820, 'Net');
  h.tick(16);
  assert.deepEqual([34584, 34585, 34586].map((id) => h.inventory.get(id)), [1, 1, 1]);
});

for (const [option, name] of [['A disaster.', 1], ['A bass.', 2]]) {
  test(`naming the instrument "${option}" and showing how to play it`, () => {
    for (const lesson of ['Let me show you!', 'I can try and explain.']) {
      const { h, quest } = dreaming(40, (h) => { h.attrs.set('crab-quest:floatsam-caught', 3); h.attrs.set('quest.crab_quest.instrument-made', true); h.inventory.set(34587, 1); });
      h.talk(mainCrab(h));
      const shown = texts(h.until(null, { [option]: 1, [lesson]: 1 }));
      assert.ok(shown.some((text) => (name === 1 ? /^It's a disaster!/ : /^It's a bass!/).test(text)), shown.join(' | '));
      assert.equal(h.varValues.get(15843), name);
      assert.equal(quest.getStage(h.player), 47, lesson);
    }
  });
}

test('the quiz takes any answer but 142 (Wiki); 101 recruits', () => {
  const d = dreaming(47);
  const quiz = RECRUITS.find(({ bit }) => bit === 2);
  recruit(d, { ...quiz, picks: { ...quiz.picks, '210.': 0, '101.': 1 } });
  assert.equal(d.h.attrs.get('quest.crab_quest.recruited'), 1 << 2);
});

test('the hand-over broken off by a logout keeps the instrument or the stage, never neither', () => {
  for (const ticks of [0, 1, 2, 3]) {
    const { h, quest } = dreaming(40, (h) => { h.attrs.set('crab-quest:floatsam-caught', 3); h.attrs.set('quest.crab_quest.instrument-made', true); h.inventory.set(34587, 1); });
    h.talk(mainCrab(h));
    h.until("Yes! It's right here. Let me give it to you.");
    h.next();
    h.tick(ticks);
    h.player.online = false;
    for (const fn of h.hooks.logout) fn({ player: h.player });
    h.tick(6);
    assert.equal(h.inventory.get(34587), quest.getStage(h.player) >= 45 ? 0 : 1, `after ${ticks} ticks`);
  }
});

test('the band\'s track is unlocked as it starts (tick 4583)', () => {
  const { h } = dreaming(60);
  const unlocked = [];
  h.hooks.custom.set('music:unlock-track', [({ trackId }) => unlocked.push(trackId)]);
  h.talk(mainCrab(h));
  h.until('Of course!');
  h.next();
  h.tick(3);
  playCeremony(h, 1);
  assert.deepEqual(unlocked, [848]);
});

test('the player says each quiz answer they pick (ticks 2640-3190)', () => {
  const quiz = RECRUITS.find(({ bit }) => bit === 2);
  const right = Object.keys(quiz.picks);
  const wrong = [['1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11...', '1, 2, 3, 4, 5, 6, 7, 8, 9, A, B...', 'I can count on you to join!'],
    ['Every 16 years.', 'Every other year.', "I was told, but I wasn't listening."],
    ['In the sea.', 'In the trees.', "I was told, but I wasn't listening."],
    ['142.', "You can't possibly expect me to know that!"]];
  const { h, at } = dreaming(47);
  h.setLocation(...at(...quiz.sit));
  h.investigate(quiz.loc, ...at(...quiz.tile));
  h.next();
  h.sit(...at(...quiz.sit));
  h.until('A crab appears!');
  wrong.forEach((answers, question) => answers.forEach((answer) => {
    const picks = Object.fromEntries([...right.slice(0, question), answer].map((option) => [option, 1]));
    if (h.showing().kind === null) h.talk(alive(h, 16483).at(-1));
    const shown = h.until(null, picks);
    assert.ok(shown.some((entry) => entry.kind === 'player' && entry.text === answer), `question ${question + 1}: "${answer}"`);
    // Giving up on the paces is a right answer too (tick 3164); everything else sends the player away.
    assert.equal(h.attrs.get('quest.crab_quest.recruited') ?? 0, answer.startsWith("You can't possibly") ? 4 : 0, answer);
  }));
});

test('another place investigated while the penguin flies off keeps the two crabs apart', () => {
  const { h, at } = dreaming(47);
  h.setLocation(...at(3048, 2657));
  h.investigate(62470, ...at(3048, 2658));
  h.until('Likewise!');
  h.next();
  h.setLocation(...at(3047, 2655));
  h.investigate(62475, ...at(3046, 2656));
  assert.equal(h.showing().text, 'No crab is coming out of the tree. Maybe they are too scared?');
  h.next();
  h.tick(15);
  assert.equal(h.showing().kind, null, 'the penguin\'s conversation does not carry on at another tree');
  assert.equal(alive(h, 16483).length, 0, 'and no crab comes out there');
  assert.equal(h.attrs.get('quest.crab_quest.recruited') ?? 0, 0);
  // The kicked penguin stays gone: its tree goes on with the crab.
  h.setLocation(...at(3048, 2657));
  h.investigate(62470, ...at(3048, 2658));
  h.until(null);
  assert.equal(h.attrs.get('quest.crab_quest.recruited'), 64);
  assert.equal(alive(h, 16483).length, 1, 'only at practice');
});

test('a net carried into another dream is the player\'s own', () => {
  const { h, quest } = dreaming(60, (h) => {
    h.inventory.set(NET, 1);
    h.attrs.set('quest.crab_quest.net-picked', 1);
    h.attrs.set('crab-quest:own-net', false);
  });
  h.talk(mainCrab(h));
  h.until('Of course!');
  h.next();
  h.tick(3);
  playCeremony(h, 1);
  h.tick(4);
  assert.equal(quest.isComplete(h.player), true);
  assert.equal(h.inventory.get(NET), 1);
});

test('the dance picks up inside the lines for owners of the Crab dance emote', () => {
  const { h, quest } = dreaming(50, (h) => {
    h.attrs.set('emotes:unlocked', ['emote_crab']);
    h.attrs.set('quest.crab_quest.recruited', 2047);
    h.attrs.set('crab-quest:shy-progress', 3);
  });
  h.talk(mainCrab(h));
  h.until("Let's go over there where it's a bit less crowded.");
  h.next();
  h.tick(7);
  const line = "Look, honestly, I don't think it's working out. Got any other moves?";
  h.until(line);
  h.manager.reset();
  h.tick(3);
  assert.equal(h.showing().text, line);
  h.until("You can change direction once you've done a full rotation.");
  assert.equal(quest.getStage(h.player), 55);
});

test('completed without a scroll, the collection comes at once', () => {
  const h = setup();
  const quest = h.loadQuest();
  quest.complete(h.player, { scroll: false, announce: false, prompts: false });
  assert.equal(h.inventory.get(34589), 1);
  h.emit('interface:closed', { player: h.player, interfaceId: 153 });
  assert.equal(h.inventory.get(34589), 1, 'once');
});
