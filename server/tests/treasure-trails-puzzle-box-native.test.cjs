// Run after `yarn build`: node --test tests/treasure-trails-puzzle-box-native.test.cjs
// The hard cryptics whose NPC hands over a puzzle box, by native Talk-to clicks: the Guardian mummy (rsprox 227/00559
// ticks 1209-1249), Wilough and the Examiner, and the words of every hard puzzle-box NPC.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let HARD, Runtime, Dialogue;
before(async () => {
  h.key = "tai_bwo_wannai_trio"; // the harness's actor sets a quest stage
  await h.setup([[1934, 4427], [3221, 3435], [3362, 3341]]);
  HARD = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName.get("hard");
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Dialogue = require("../plugins/treasuretrails/trails/Dialogue.TreasureTrails");
});
after(() => h.teardown());

const nameOf = item => h.core.CacheDefinitions.getItem(item.getId())?.name;
const held = f => f.player.getInventory().getItems().filter(item => item && item.getId() > 0).map(nameOf);
const box = f => f.player.getInventory().getItems().find(item => item && nameOf(item) === "Puzzle box (hard)");

/** A player beside the step's NPC, holding its clue with `completed` of six steps done. */
function holding(t, name, [x, y, z], completed) {
  const step = Runtime.data(HARD).steps.find(entry => entry.key === `cluehelper_cryptic_hard_${name}`);
  const f = h.actor(t, { at: [x, y + 1, z], done: [] });
  f.player.getInventory().resetItems();
  f.player.getInventory().setItem(0, new h.core.Item(step.itemId).setMetaValue(Runtime.metaKey(HARD),
    { version: 1, token: "native-puzzle", revision: 0, completed, length: 6, row: step.row }));
  f.npc = h.spawn(f, step.npcIds[0], [x, y, z]);
  f.boxId = step.puzzle.itemId;
  f.solve = () => box(f).setMetaValue(Runtime.metaKey(HARD), { ...box(f).getMetaValue(Runtime.metaKey(HARD)), solved: true });
  return f;
}

/** Talks and reads to the end; each line with what is held as it shows. */
async function talk(f) {
  const seen = [];
  await h.talk(f, f.npc);
  for (let line = h.shown(f); line; line = h.shown(f)) {
    assert.notEqual(line.who, "menu");
    seen.push([line.text, held(f)]);
    await h.continueLine(f);
  }
  return seen;
}

const CLUE = "Clue scroll (hard)", BOX = "Puzzle box (hard)", CASKET = "Reward casket (hard)";

test("the Guardian mummy: the box with the mummy's line, then its item box; solved, the next clue or the casket", async t => {
  for (const [completed, words, given] of [[1, "The guardian mummy has given you another clue scroll!", CLUE], [5, "You've obtained a casket!", CASKET]]) {
    const f = holding(t, "guardian_mummy", [1934, 4427, 3], completed);
    assert.deepEqual(await talk(f), [["You're not done yet! Do this for me!", [CLUE, BOX]], ["The guardian mummy has given you a puzzle box!", [CLUE, BOX]]]);
    assert.equal(f.player.getInventory().getAmount(f.boxId), 1);
    assert.deepEqual(await talk(f), [["Scarabs can do puzzles better than that!", [CLUE, BOX]]]);
    f.solve();
    assert.deepEqual(await talk(f), [["Excellent work!", [CLUE, BOX]], [words, [given]]]);
  }
});

test("a chat closed on the NPC's line keeps the box, and a full inventory gets none", async t => {
  const f = holding(t, "guardian_mummy", [1934, 4427, 3], 1);
  await h.talk(f, f.npc);
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual(held(f), [CLUE, BOX]);
  const full = holding(t, "guardian_mummy", [1934, 4427, 3], 1);
  full.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.SPADE, 27), false);
  assert.equal((await talk(full)).length, 1);
  assert.equal(box(full), undefined);
  assert.ok(full.messages.some(({ text }) => /free inventory space/.test(text)));
});

test("Wilough says mister or miss, and the Examiner has words for a held box (227/00559 ticks 2237-2262, 2481)", async t => {
  for (const [pronouns, words] of [[0, "Thanks mister!"], [1, "Thanks miss!"]]) {
    const f = holding(t, "wilough", [3221, 3435, 0], 1);
    f.player.getAppearance().setPronouns(pronouns);
    await talk(f); f.solve();
    assert.equal((await talk(f))[0][0], words);
  }
  const f = holding(t, "examiner", [3362, 3341, 0], 1);
  await talk(f);
  assert.deepEqual((await talk(f)).map(([text]) => text), ["I'm afraid you have not finished the puzzle."]);
  f.solve();
  assert.deepEqual((await talk(f)).map(([text]) => text), ["Correct! Well done!", "The examiner has given you another clue scroll!"]);
});

test("every hard puzzle-box NPC has its own words for the hand-over, an unsolved box and a solved one", t => {
  const { player } = h.actor(t, { at: [1934, 4428, 3], done: [] });
  for (const step of Runtime.data(HARD).steps.filter(entry => entry.puzzle)) {
    const words = step.npcIds.map(id => {
      const npc = h.core.NPC.create(id, new h.core.Location(1934, 4427, 3));
      return [Dialogue.speech(Dialogue.transcript(player, npc, id, "treasure-trails-hard")),
        ...[false, true].map(solved => Dialogue.lines(Dialogue.puzzleTranscript(player, npc, id, "hard", solved)))].map(lines => lines.length);
    });
    assert.ok(words.some(counts => counts.every(count => count > 0)), `${step.key} ${JSON.stringify(words)}`);
  }
});
