// node --test tests/dialogue-whole-message-boxes.test.cjs
// The Wiki cuts these two lines after their first sentence; live sends each as one message box.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/definitions/npc-dialogues.json'), 'utf8'));

function* said(value, speaker) {
  if (Array.isArray(value)) {
    for (const child of value) yield* said(child, speaker);
  } else if (value && typeof value === 'object') {
    if (value.type === 'line' && value.speaker === speaker) yield value.text;
    for (const child of Object.values(value)) yield* said(child, speaker);
  }
}

for (const [page, speaker, text] of [
  // rsprox 226/1703 tick 2542
  ['Desert Treasure II - The Fallen Empire', 'Kasonde',
    "If you need to fight one, try to do it away from the rest! I've got some stink bombs in that chest over there which do a pretty good job of attracting them."],
  // rsprox 226/1694 tick 1115
  ['Land of the Goblins', 'High Priest Bighead',
    "'Always to slay enemies of Big High War God! Enemies must die!' This mean we slay other races who not believe."],
]) {
  test(`${speaker} says the whole recorded line in ${page}`, () => {
    const lines = [...said(data[page], speaker)];
    assert.ok(lines.includes(text));
    assert.ok(!lines.includes(text.slice(0, text.indexOf('! ') + 1)), 'cut half no longer said');
  });
}

// rsprox 226/1703: Desert Treasure II lines whose Wiki wording differs from the box by a word or phrase
// (Kasonde's two "Well they don't..." boxes: tests/dt2-kasonde-recorded-lines.test.cjs).
for (const [speaker, recorded, wiki] of [
  // tick 888
  ['Terry Balando', 'archaeologists in the world had no knowledge on Zaros', 'has no knowledge'],
  // tick 1738
  ['Barus', 'Sadly, that means some details have been lost to time.', 'that does mean'],
  // tick 4145
  ['Kasonde', "At the ritual site... you didn't find what you were looking for.", "you we're looking for"],
  // tick 18004
  ['Azzanadra', 'Allow me to grant you an upgraded version with some offensive and defensive enchantments.', 'Allow me to upgrade it'],
]) {
  test(`${speaker} says "${recorded}" in Desert Treasure II`, () => {
    const lines = [...said(data['Desert Treasure II - The Fallen Empire'], speaker)];
    assert.ok(lines.some((line) => line.includes(recorded)));
    assert.ok(!lines.some((line) => line.includes(wiki)), 'Wiki wording no longer said');
  });
}

function* boxes(value) {
  if (Array.isArray(value)) {
    for (const child of value) yield* boxes(child);
  } else if (value && typeof value === 'object') {
    if (value.type === 'message') yield value.text;
    for (const child of Object.values(value)) yield* boxes(child);
  }
}

// rsprox 239/4288 tick 21955 and Blood_moon_rises_p2 (241) tick 1295: the item box shows the hallowed marks.
test('Efaritay shows you some old coins in The Blood Moon Rises', () => {
  const texts = [...boxes(data['The Blood Moon Rises'])];
  assert.ok(texts.includes('Efaritay shows you some old coins.'));
  assert.ok(!texts.includes('Efaritay shows you some hallowed marks.'), 'Wiki wording no longer shown');
});

function* npcLines(value) {
  if (Array.isArray(value)) {
    for (const child of value) yield* npcLines(child);
  } else if (value && typeof value === 'object') {
    if (typeof value.npc === 'string') yield value.npc;
    for (const child of Object.values(value)) yield* npcLines(child);
  }
}

// rsprox 234/787 (Grid Master world 679) tick 1957: the Wilderness Diary hard reward line, without the Wiki's typos.
test('the Lesser Fanatic says Wine of Zamorak is telegrabbed from spawns in banknote form', () => {
  const lines = [...npcLines(data['Lesser Fanatic'])];
  assert.ok(lines.includes('You can also telegrab Wine of Zamorak from spawns in the Wilderness in banknote form, and control which Obelisk you want to travel to.'));
  assert.ok(!lines.some((line) => line.includes('spanws') || line.includes('banknote for,')), 'Wiki typos no longer said');
});
