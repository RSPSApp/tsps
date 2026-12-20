const test = require("node:test");
const assert = require("node:assert/strict");

const ANIMATIONS = require("../plugins/quests/data/chathead-animations.json");
const register = require("../plugins/quests/ChatheadAnimations.QuestRuntime.js");

function lineHandler() {
  let handler;
  register({ onCustomEvent: (name, fn) => { assert.equal(name, "npc-dialogue:line"); handler = fn; } });
  return handler;
}

const cook = { getName: () => "Cook" };

test("captured NPC and player lines get the captured chat-head animation", () => {
  const handler = lineHandler();
  const typed = { definition: cook, step: { type: "line", speaker: "Cook", text: "What am I to do?" } };
  handler(typed);
  assert.equal(typed.expression, 610);
  const npc = { definition: cook, step: { npc: "Maybe, but I won't be holding my breath." } };
  handler(npc);
  assert.equal(npc.expression, 588);
  const player = { definition: cook, step: { player: "Yes, I'll help you." } };
  handler(player);
  assert.equal(player.expression, 567);
});

test("an uncaptured line keeps the default head and a quest's own animation wins", () => {
  const handler = lineHandler();
  const uncaptured = { definition: cook, step: { npc: "How is the adventuring going, my friend?" } };
  handler(uncaptured);
  assert.equal(uncaptured.expression, undefined);
  const owned = { definition: cook, expression: 123, step: { npc: "What am I to do?" } };
  handler(owned);
  assert.equal(owned.expression, 123);
});

test("Hetty's captured Witch's Potion lines play their captured animations", () => {
  const handler = lineHandler();
  const typed = { step: { type: "line", speaker: "Hetty", text: "Well are you going to drink the potion or not?" } };
  handler(typed);
  assert.equal(typed.expression, 614);
  const player = { step: { player: "I'm afraid I don't have any of them yet." } };
  handler(player);
  assert.equal(player.expression, 610);
});

test("imported transcript lines keep their captured heads: Undor's comma greetings, the desert scout's \"a jungle\"", () => {
  // osrsreboxed-db#222, #223 and #226 changed these lines; the keys follow the imported words (243/922981, 923305; 233/03265; 226/01694).
  const transcripts = require("../data/definitions/npc-dialogues.json");
  const words = (page) => JSON.stringify(transcripts[page]);
  const handler = lineHandler();
  for (const [page, speaker, text, animation] of [
    ["The Forsaken Tower", "Undor", "Well hello there, [laddie/lassie].", 567],
    ["The Forsaken Tower", "Undor", "Hello there, [laddie/lassie].", 588],
    ["The Forsaken Tower", "Undor", "Have you got Dinh's Hammer yet, [laddie/lassie]?", 554],
    ["Undor", "Undor", "Hello there, [laddie/lass].", 588],
    ["Undor", "Undor", "Until next time, [laddie/lass].", 567],
    ["The Forsaken Tower", "Undor", "Until next time, [laddie/lass].", 567],
    ["The General's Shadow", "Scout", "Hmm, I left one of them near a haunted wood - the trees kept trying to hit us. One scout headed for a jungle and the other for the gnomes.", 590],
  ]) {
    assert.ok(words(page).includes(JSON.stringify(text)), `${page} carries: ${text}`);
    const line = { definition: { getName: () => speaker }, step: { npc: text } };
    handler(line);
    assert.equal(line.expression, animation, `${speaker}: ${text}`);
  }
});

test("the data holds only real animation ids, under speakers' names", () => {
  for (const [speaker, lines] of Object.entries(ANIMATIONS)) {
    assert.ok(speaker.length > 0);
    for (const [text, animation] of Object.entries(lines)) {
      assert.ok(Number.isInteger(animation) && animation >= 0, `${speaker}: ${text}`);
    }
  }
});
