// Horror from the Deep: what the Wiki's transcript has and no public recording shows, inside the lighthouse and at the bridge.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, play, npcFor, has, said, fill, clickLoc, useOnLoc, NPC, FLAG, BRIDGES, REPAIRED } = H;

before(H.setup);
after(() => h.teardown());

const BOOKCASE = 4617, BY_THE_BOOKCASE = [2444, 4603, 1];
const BOOKS = ["MANUAL", "DIARY_3", "JOURNAL_2"];
const QUESTION = "There are three books here that look important... What would you like to do?";
const MENU = "Take the Lighthouse Manual|Take the ancient Diary|Take Jossiks' Journal|Take all three books";
const PICKS = MENU.split("|");
const search = async (t, pick, prepare = () => {}) => {
  const f = enter(t, { stage: 2, flags: BRIDGES | FLAG.DOOR, at: BY_THE_BOOKCASE });
  prepare(f);
  await clickLoc(f, BOOKCASE, [2444, 4604]);
  h.ticks(f, 3);
  return [f, await play(f, [pick])];
};
const books = (f) => BOOKS.map((book) => has(f, book));

test("the bookcase asks which books to take", async (t) => {
  for (const [pick, given] of [[PICKS[0], [1, 0, 0]], [PICKS[1], [0, 1, 0]], [PICKS[2], [0, 0, 1]], [PICKS[3], [1, 1, 1]]]) {
    const [f, lines] = await search(t, pick);
    assert.deepEqual(lines.map(({ text }) => text), [QUESTION, MENU]);
    assert.deepEqual(books(f), given, pick);
  }
});

test("without the room for them the books stay", async (t) => {
  const room = (slots) => (f) => { fill(f); f.player.getInventory().deleteNumber(H.idOf("BRONZE_DAGGER"), slots); };
  for (const [pick, slots, message] of [[PICKS[0], 0, "You do not have enough room to take that."], [PICKS[3], 2, "You do not have enough room to take all three."]]) {
    const [f] = await search(t, pick, room(slots));
    assert.deepEqual(books(f), [0, 0, 0], pick);
    assert.ok(said(f).includes(message), pick);
  }
});

test("a book the player still has is not given again", async (t) => {
  const NOTHING = "There is nothing else of interest here.";
  const carried = (f, book) => f.player.getInventory().adds(H.idOf(book), 1);
  const banked = (f, book) => f.player.getBank(0).add(new h.core.Item(H.idOf(book), 1), false);
  const dropped = (f, book) => h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(H.idOf(book), 1));
  for (const [place, put] of Object.entries({ carried, banked, dropped })) {
    const kept = place === "carried" ? 1 : 0;
    for (let i = 0; i < 3; i++) {
      const [f] = await search(t, PICKS[i], (own) => put(own, BOOKS[i]));
      assert.deepEqual(books(f), BOOKS.map((_, at) => at === i ? kept : 0), `${BOOKS[i]} ${place}`);
      assert.ok(said(f).includes(NOTHING), `${BOOKS[i]} ${place}`);
    }
    // All three: only the ones missing, with room for those.
    const [two] = await search(t, PICKS[3], (f) => { put(f, BOOKS[0]); fill(f); f.player.getInventory().deleteNumber(H.idOf("BRONZE_DAGGER"), 2); });
    assert.deepEqual(books(two), [kept, 1, 1], place);
    const [short] = await search(t, PICKS[3], (f) => { put(f, BOOKS[0]); fill(f); f.player.getInventory().deleteNumber(H.idOf("BRONZE_DAGGER"), 1); });
    assert.deepEqual(books(short), [kept, 0, 0], place);
    assert.ok(said(short).includes("You do not have enough room to take all three."));
    const [none] = await search(t, PICKS[3], (f) => BOOKS.forEach((book) => put(f, book)));
    assert.deepEqual(books(none), [kept, kept, kept], place);
    assert.ok(said(none).includes(NOTHING), place);
  }
});

/** The client's answer to the menu's last pick, all three books, whether or not a menu is up. */
const answerMenu = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: PICKS.length }]);
/** The bookcase's question is up; with `menu`, its menu. */
const asked = async (t, menu) => {
  const f = enter(t, { stage: 2, flags: BRIDGES | FLAG.DOOR, at: BY_THE_BOOKCASE });
  await clickLoc(f, BOOKCASE, [2444, 4604]);
  h.ticks(f, 3);
  assert.equal(h.shown(f).text, QUESTION);
  if (menu) await h.continueLine(f);
  assert.equal(h.shown(f).text, menu ? MENU : QUESTION);
  return f;
};

test("the question continued after the player was moved away asks nothing and gives no book", async (t) => {
  const f = await asked(t, false);
  H.moveTo(f, H.VARROCK);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  await answerMenu(f);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.deepEqual(books(f), [0, 0, 0]);
});

// The server closes a menu as the player is moved (server/docs/dialogue-click-close.md, "A move ends a question").
for (const when of ["after", "before"]) {
  test(`the menu closes as the player is moved away, and an answer sent ${when} the move gives no book`, async (t) => {
    const f = await asked(t, true);
    if (when === "before") await answerMenu(f); // waits for the player's turn
    H.moveTo(f, H.VARROCK);
    assert.equal(h.shown(f), null);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
    if (when === "after") await answerMenu(f);
    h.ticks(f, 4);
    assert.equal(h.shown(f), null);
    assert.deepEqual(books(f), [0, 0, 0]);
  });
}

test("the same answer gives the books to a player who stayed", async (t) => {
  const f = await asked(t, true);
  await answerMenu(f);
  h.ticks(f, 4);
  assert.deepEqual(books(f), [1, 1, 1]);
});

test("Larrissa says less while only some of the offerings are in the wall", async (t) => {
  const LAST = "Now you can devote all of your energies to finding out what has happened to my darling Jossik!";
  for (const [wall, last] of [[0, LAST], [1 << 7, "Excellent work, adventurer!"], [FLAG.WALL, LAST]]) {
    const f = enter(t, { stage: 4, flags: REPAIRED | wall, at: H.COPY });
    await h.talk(f, npcFor(f, NPC.LARRISSA_INSIDE));
    assert.equal((await play(f)).at(-1).text, last);
  }
});

test("anything but a plank on the broken bridge gets a box", async (t) => {
  const f = enter(t, { stage: 1, items: ["HAMMER"], at: H.BRIDGE });
  await useOnLoc(f, "HAMMER", 4615, [2596, 3608]);
  h.ticks(f, 3);
  assert.equal(h.shown(f)?.text, "That won't help fix the bridge.");
});

test("an offering gone from the pack before the Yes is not placed", async (t) => {
  const f = enter(t, { stage: 4, flags: REPAIRED, items: ["AIR_RUNE"], at: H.CAVE });
  await useOnLoc(f, "AIR_RUNE", 4543, [2514, 4627]);
  await play(f, [], ({ who }) => who === "menu");
  f.player.getInventory().deleteNumber(H.idOf("AIR_RUNE"), 1);
  await play(f, ["Yes"]);
  assert.equal(H.flags(f), REPAIRED);
  assert.ok(!said(f).some((text) => text.startsWith("You place")));
});
