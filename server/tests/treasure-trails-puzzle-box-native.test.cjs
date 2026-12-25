// Run after `yarn build`: node --test tests/treasure-trails-puzzle-box-native.test.cjs
// The hard cryptics whose NPC hands over a puzzle box, by native Talk-to clicks: the Guardian mummy (rsprox 227/00559
// ticks 1209-1249), Wilough and the Examiner, and the words of every hard puzzle-box NPC. The box is solved by native
// clicks on its pieces, which Monkey Madness I's reinitialisation panel listens to as well.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let HARD, Runtime, Dialogue, Puzzle;
before(async () => {
  h.key = "tai_bwo_wannai_trio"; // the harness's actor sets a quest stage
  await h.setup([[1934, 4427], [3221, 3435], [3362, 3341]]);
  HARD = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName.get("hard");
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Dialogue = require("../plugins/treasuretrails/trails/Dialogue.TreasureTrails");
  Puzzle = require("../plugins/treasuretrails/trails/Puzzle.TreasureTrails");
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

/** Opens the held box as a client does. */
async function openBox(f) {
  const inventory = f.player.getInventory();
  await h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, itemId: f.boxId,
    slot: inventory.getSlotForItemId(f.boxId), option: "Open", optionIndex: 1 });
  assert.equal(f.player.getInterfaceId(), h.core.CacheDefinitions.getInterfaceId("trail_slidepuzzle"));
}

/** A client's click on the piece in `slot`: every plugin that listens on the pieces is loaded. */
async function clickPiece(f, slot) {
  const pieces = h.core.CacheDefinitions.getComponentId("trail_slidepuzzle:pieces");
  await h.dispatch(f, { type: "widget_action", widgetId: pieces, groupId: pieces >>> 16, childId: pieces & 0xffff,
    buttonNum: 1, opId: 1, slot, itemId: -1 });
}

const boxBoard = f => Puzzle.boards().get(f.player).board;

test("clicks on the pieces solve a puzzle box with every plugin loaded", async t => {
  const f = holding(t, "guardian_mummy", [1934, 4427, 3], 1);
  await talk(f);
  await openBox(f);
  // Three slides from solved: the last row's three pieces each one place to the right.
  const board = boxBoard(f);
  board.splice(0, 25, ...Puzzle.solvedBoard());
  for (const slot of [23, 22, 21]) Puzzle.slide(board, slot);
  await clickPiece(f, 0);
  assert.equal(board.indexOf(Puzzle.BLANK), 21, "a piece away from the blank stays put");
  for (const slot of [22, 23, 24]) await clickPiece(f, slot);
  assert.equal(box(f).getMetaValue(Runtime.metaKey(HARD)).solved, true);
  assert.equal(h.shown(f).text, Dialogue.SOLVED);
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual((await talk(f)).at(-1), ["The guardian mummy has given you another clue scroll!", [CLUE]]);
});

test("a puzzle box and Monkey Madness I's panel each answer only the clicks on their own pieces", async t => {
  const f = holding(t, "guardian_mummy", [1934, 4427, 3], 1);
  await talk(f);
  h.quest("monkey_madness_i").setStage(f.player, 4);
  f.player.setAttribute("quest.monkey_madness_i.mm-daero", 5);
  const panelInventory = h.core.CacheDefinitions.getInventoryId("reinitialisation_inv");
  const sender = f.player.getPacketSender(), sends = [], sendInventory = sender.sendInventory.bind(sender);
  sender.sendInventory = (id, ...rest) => { if (id === panelInventory) sends.push(rest[1].map(item => item?.id ?? -1)); return sendInventory(id, ...rest); };
  const besideBlank = board => Puzzle.neighbours(board.indexOf(-1))[0];

  await openBox(f);
  const start = [...boxBoard(f)];
  await clickPiece(f, besideBlank(start));
  const boxMoved = [...boxBoard(f)];
  assert.notDeepEqual(boxMoved, start, "the box's piece moved");
  assert.equal(sends.length, 0, "the panel did not answer");
  sender.sendInterfaceRemoval();

  const panel = h.core.ObjectIdentifiers.REINITIALISATION_PANEL, location = new h.core.Location(2397, 9887, 0);
  h.PM.emitObjectInteraction({ player: f.player, objectId: panel, clickType: 1, handled: false, location,
    object: { getId: () => panel, getLocation: () => location }, definition: h.core.ObjectDefinition.forId(panel) });
  assert.equal(sends.length, 1, "the panel's puzzle opened");
  await clickPiece(f, besideBlank(sends[0]));
  assert.equal(sends.length, 2, "the panel answered");
  assert.notDeepEqual(sends[1], sends[0], "the panel's piece moved");
  assert.deepEqual(boxBoard(f), boxMoved, "the box did not");
  sender.sendInterfaceRemoval();

  await openBox(f);
  await clickPiece(f, besideBlank(boxMoved));
  assert.notDeepEqual(boxBoard(f), boxMoved, "the box answers again after the panel");
  assert.equal(sends.length, 2, "and the panel no longer does");
});
