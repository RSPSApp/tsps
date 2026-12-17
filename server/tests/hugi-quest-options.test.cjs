// Run after `yarn build`: node --test tests/hugi-quest-options.test.cjs
// Issue 785: Hugi the librarian serves Between a Rock... and The Giant Dwarf. Between a Rock... picked his talk
// from its start onwards, which hid The Giant Dwarf's questions and left the player without the costume book.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const LIBRARY = "Can you tell me more about the library?";
const ROCKS = "What do you know about impenetrable rocks?";
const CLOTHES = "Do you know anything about King Alvis' clothes?";
const IMCANDO = "Can you help me find an Imcando dwarf?";
const ITEMS_STAGE = 20;
const ROCK_COMPLETE = 100;

before(h.boot);
after(h.shutdown);

async function menu(t, { rock = 0, dwarf = 0, attributes = {} }) {
  const f = h.actor(t, { stage: rock });
  QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "giant_dwarf").setStage(f.player, dwarf);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  const hugi = h.spawn(f, h.core.NpcIdentifiers.LIBRARIAN, [2825, 10169, 0]);
  const open = async () => {
    await h.talk(f, hugi);
    await h.until(f, LIBRARY);
    return h.MultiChatboxPrompt.getPending(f.player).options;
  };
  return { f, open, options: await open() };
}

test("Hugi offers the clothes question while Between a Rock... is under way or complete", async (t) => {
  for (const rock of [10, ROCK_COMPLETE]) {
    const { options } = await menu(t, { rock, dwarf: ITEMS_STAGE });
    assert.deepEqual(options, [LIBRARY, ROCKS, CLOTHES], `Between a Rock... at ${rock}`);
  }
});

test("asking about the clothes plays Hugi's answer, opens the bookcase and drops the question", async (t) => {
  const { f, open } = await menu(t, { rock: ROCK_COMPLETE, dwarf: ITEMS_STAGE });
  await h.choose(f, CLOTHES);
  await h.until(f, "There is a book, somewhere in the library");
  await h.finishChat(f);
  assert.equal(f.player.getAttribute("quest.giant_dwarf.librarian"), true);
  assert.deepEqual(await open(), [LIBRARY, ROCKS]);
});

test("the Imcando question is offered beside Between a Rock...'s", async (t) => {
  const { options } = await menu(t, { rock: ROCK_COMPLETE, dwarf: ITEMS_STAGE,
    attributes: { "quest.giant_dwarf.axe-started": true } });
  assert.deepEqual(options, [LIBRARY, ROCKS, IMCANDO]);
});

test("with one of the quests on its own, Hugi's menu is unchanged", async (t) => {
  // Captured (105545 and five more runs): library and clothes.
  assert.deepEqual((await menu(t, { dwarf: ITEMS_STAGE })).options, [LIBRARY, CLOTHES]);
  assert.deepEqual((await menu(t, { rock: 10 })).options, [LIBRARY, ROCKS]);
  assert.deepEqual((await menu(t, { rock: ROCK_COMPLETE })).options, [LIBRARY, ROCKS]);
});
