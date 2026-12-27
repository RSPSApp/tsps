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
