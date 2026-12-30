// Run after `yarn build`: node --test tests/tale-of-the-righteous-stages.test.cjs
//
// The line each stage of Tale of the Righteous comes with, as public rsprox.com recordings on normal worlds show it
// (docs/quests/tale-of-the-righteous/README.md has the ticks). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE_VARBIT = 6358;
const STRENGTH_LEVEL = 16, MINING_LEVEL = 10;
const PLAYER_CONTINUE = (217 << 16) | 5, NPC_CONTINUE = (231 << 16) | 5;
const UNSTABLE_ALTAR = 32508;
const PHILEAS = [1543, 3571, 0], PAGIDA = [1554, 10221, 0], LORD = [1486, 3635, 1], SUMMIT = [1277, 3562, 0], CAVE = [1171, 9935, 0];
const ALTAR = [1171, 9928, 0], ALTAR_FRONT = [1172, 9931, 0];
const HELP = "Do you need help with anything?";
const PRISON_MENU = ["I have a question about King Shayzien VII."];

/** [talk, NPC, tile, stage and varbit before, picks, the line, stage and varbit from that line on]. */
const TALKS = [
  ["Phileas asks for help", "PHILEAS_RIMOR", PHILEAS, [0, 0], [HELP, "Yes."], "We need to find out more about that expedition.", [1, 1]],
  ["Pagida offers the prison", "PAGIDA", PAGIDA, [1, 1], [...PRISON_MENU, "No thanks."], "Well the prison is abandoned", [2, 3]],
  ["Phileas hears of the writing", "PHILEAS_RIMOR", PHILEAS, [3, 5], [], "First things first, you'll need to talk to Lord Shayzien.", [4, 6]],
  ["Lord Shayzien approves", "LORD_SHIRO_SHAYZIEN_4", LORD, [4, 6], [], "Excellent. Consider your research approved.", [5, 7]],
  ["Duffy tells of the crevice", "HISTORIAN_DUFFY_2", SUMMIT, [5, 7], [], "We recently found a small crevice", [6, 8]],
  ["Duffy in the cave", "HISTORIAN_DUFFY", CAVE, [12, 12], [], "Anyway, I'm going to carry on with my research.", [13, 13]],
  ["Gnosi in the cave", "GNOSI", CAVE, [13, 13], [], "Hmm, I can see why he would take an interest.", [14, 14]],
  ["Lord Shayzien wants the parcel", "LORD_SHIRO_SHAYZIEN_4", LORD, [14, 14], [], "Well you need to find out. Go to Phileas Rimor", [15, 15]],
];

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([[1543, 3571], [1554, 10221], [1486, 3635], [1277, 3562], [1171, 9935]], { definitions: true });
});
after(h.teardown);

function actor(t, stage, [x, y, z], { strength = STRENGTH_LEVEL, mining = MINING_LEVEL } = {}) {
  const f = h.actor(t, { stage, at: [x, y, z], done: ["client_of_kourend"] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.STRENGTH, strength);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, mining);
  return f;
}
function meet(t, npc, [x, y, z], stage, levels) {
  const f = actor(t, stage, [x, y - 1, z], levels);
  return { f, npc: h.spawn(f, h.core.NpcIdentifiers[npc], [x, y, z]) };
}
const state = (f) => [h.stage(f), f.player.getPacketSender().getVarbit(STAGE_VARBIT)];
const started = (f) => f.messages.filter(({ text }) => /^You've started a new quest/.test(text));

/** Goes on with a talk until a line starts with `until` (or to its end): { text, state, tick } of each line shown. */
async function follow(f, picks = [], until = null) {
  const seen = [], queue = [...picks];
  for (let i = 0; i < 90; i++) {
    const line = h.shown(f);
    if (!line) break;
    seen.push({ text: line.text, state: state(f), tick: f.tick });
    if (until !== null && line.text.startsWith(until)) break;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  return seen;
}
async function play(f, npc, picks, until) {
  await h.talk(f, npc);
  return follow(f, picks, until);
}
/** Every line before `line` has the old state, that line and all after it the new one. */
function assertChange(seen, line, from, to) {
  const at = seen.findIndex(({ text }) => text.startsWith(line));
  assert.ok(at > 0, `${line} in ${JSON.stringify(seen.map(({ text }) => text))}`);
  seen.forEach(({ text, state: now }, i) => assert.deepEqual(now, i < at ? from : to, text));
  return seen[at];
}
const LEAVE = {
  "walking off": async (f) => {
    const { player } = f;
    await h.dispatch(f, { type: "move", worldX: player.getLocation().getX(), worldY: player.getLocation().getY() - 1, modifierFlags: 0 });
    h.ticks(f, 3);
  },
  "a teleport": (f) => {
    h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false);
    h.ticks(f, 6);
  },
  "a death": (f) => { f.player.appendDeath(); h.ticks(f, 8); },
};

for (const [name, npc, at, from, picks, line, to] of TALKS) {
  test(`${name}: the stage comes with its line`, async (t) => {
    const m = meet(t, npc, at, from[0]);
    const change = assertChange(await play(m.f, m.npc, picks), line, from, to);
    assert.deepEqual(started(m.f).map(({ tick }) => tick), from[0] === 0 ? [change.tick] : []);
  });

  test(`${name}: leaving one line earlier changes nothing`, async (t) => {
    const probe = meet(t, npc, at, from[0]);
    const lines = (await play(probe.f, probe.npc, picks, line)).filter(({ text }) => !text.includes("|"));
    const previous = lines.at(-2).text;
    for (const [how, leave] of Object.entries(LEAVE)) {
      const { f, npc: other } = meet(t, npc, at, from[0]);
      await play(f, other, picks, previous);
      assert.ok(h.shown(f), how);
      await leave(f);
      await h.continueLine(f);
      h.ticks(f, 2);
      assert.deepEqual(state(f), from, how);
      assert.equal(started(f).length, 0, how);
    }
  });
}

test("the altar: the stage comes with the player's last line, not with the voice", async (t) => {
  const f = actor(t, 10, ALTAR_FRONT);
  await h.clickObject(f, UNSTABLE_ALTAR, ALTAR);
  assertChange(await follow(f), "Oh well, I may as well go and tell Historian Duffy", [10, 10], [11, 11]);
});

test("the altar left at the voice can be inspected again", async (t) => {
  const f = actor(t, 10, ALTAR_FRONT);
  await h.clickObject(f, UNSTABLE_ALTAR, ALTAR);
  await follow(f, [], "Hello? Is anyone there?");
  await LEAVE["walking off"](f);
  assert.deepEqual([h.shown(f), ...state(f)], [null, 10, 10]);
  await h.clickObject(f, UNSTABLE_ALTAR, ALTAR);
  await follow(f);
  assert.deepEqual(state(f), [11, 11]);
});

test("saying no, or a level short, starts nothing", async (t) => {
  const no = meet(t, "PHILEAS_RIMOR", PHILEAS, 0);
  const seen = await play(no.f, no.npc, [HELP, "No."]);
  assert.ok(seen.some(({ text }) => text === "Oh, okay then."));
  assert.deepEqual(state(no.f), [0, 0]);
  for (const levels of [{ strength: STRENGTH_LEVEL - 1 }, { mining: MINING_LEVEL - 1 }]) {
    const low = meet(t, "PHILEAS_RIMOR", PHILEAS, 0, levels);
    await play(low.f, low.npc, [HELP, "Yes."]);
    assert.deepEqual([...state(low.f), started(low.f).length], [0, 0, 0]);
  }
});

test("two continues at once start it once", async (t) => {
  const { f, npc } = meet(t, "PHILEAS_RIMOR", PHILEAS, 0);
  await play(f, npc, [HELP, "Yes."], "What do you need?");
  const packet = (widgetId) => ({ type: "dialogue_continue", widgetId, childIndex: -1 });
  await f.connection.dispatch([packet(PLAYER_CONTINUE), packet(PLAYER_CONTINUE), packet(NPC_CONTINUE)]);
  h.ticks(f, 3);
  assert.deepEqual([...state(f), started(f).length], [1, 1, 1]);
});

test("Pagida never moves a later stage back, and still offers the prison", async (t) => {
  const { f, npc } = meet(t, "PAGIDA", PAGIDA, 5);
  const seen = await play(f, npc, [...PRISON_MENU, "No thanks."]);
  // Asked again (2cb95ba6 t921): inside the King Shayzien VII topic she warns instead of the lore talk.
  assert.ok(seen.some(({ text }) => text.startsWith("I guess you're wanting me to teleport you to the prison again?")), seen.map(({ text }) => text).join(" | "));
  assert.ok(!seen.some(({ text }) => text.startsWith("Well the prison is abandoned")));
  assert.deepEqual(state(f), [5, 7]);
});

// 2cb95ba6 t909-941: greeting, both topics, then the warning only inside the King's question.
test("Pagida, asked again, keeps the greeting and topics and warns inside the topic", async (t) => {
  const { f, npc } = meet(t, "PAGIDA", PAGIDA, 5);
  const seen = await play(f, npc, [...PRISON_MENU, "Yes please."]);
  const texts = seen.map(({ text }) => text);
  assert.equal(texts[0], "Hello there, what can I do for you?");
  assert.ok(texts.includes("Very well, prepare yourself."), texts.join(" | "));
  assert.deepEqual(state(f), [5, 7]);
});

test("Phileas, asked again before the writing is found, has sent nobody to Lord Shayzien", async (t) => {
  for (const [stage, varbit] of [[1, 1], [2, 3]]) {
    const { f, npc } = meet(t, "PHILEAS_RIMOR", PHILEAS, stage);
    const texts = (await play(f, npc)).map(({ text }) => text);
    assert.ok(texts.includes("I haven't actually started yet."), `stage ${stage}: ${texts.join(" | ")}`);
    assert.ok(!texts.some((text) => text.includes("Lord Shayzien")), `stage ${stage}`);
    assert.deepEqual(state(f), [stage, varbit]);
  }
});

// Wiki, History and Hearsay and Transcript:Lord Shiro Shayzien: a page lost before it is added comes back from him.
test("Lord Shayzien replaces a lost History and Hearsay, once, and only for a player with a book", async (t) => {
  const I = h.core.ItemIdentifiers, PAGE = I.HISTORY_AND_HEARSAY, GIVES = "Here citizen. Your reward for helping with the expedition.";
  const COMPLETE = 17;
  const meet = (items = [I.KHAREDSTS_MEMOIRS], npc = "LORD_SHIRO_SHAYZIEN_4") => {
    const m = meet_(npc);
    for (const id of items) m.f.player.getInventory().add(new h.core.Item(id, 1), false);
    return m;
  };
  const meet_ = (npc) => {
    const f = actor(t, COMPLETE, [LORD[0], LORD[1] - 1, LORD[2]]);
    return { f, npc: h.spawn(f, typeof npc === "number" ? npc : h.core.NpcIdentifiers[npc], LORD) };
  };
  const count = ({ f }) => f.player.getInventory().getAmount(PAGE);
  const says = async ({ f, npc }) => {
    const seen = await play(f, npc, ["Goodbye."]);
    assert.equal(h.shown(f), null, "the talk is over");
    return seen.map(({ text }) => text);
  };
  const gives = async (m) => (await says(m)).includes(GIVES);

  const lost = meet();
  const said = await says(lost);
  assert.deepEqual([said.slice(0, 2), count(lost)], [["Hello.", GIVES], 1]);
  assert.ok(said.some((line) => line.startsWith("Tell me about yourself.|")), "then his usual questions");
  assert.deepEqual([await gives(lost), count(lost)], [false, 1], "carried");
  lost.f.player.getInventory().deleteNumber(PAGE, 1);
  lost.f.player.getBank(0).add(new h.core.Item(PAGE, 1), false);
  assert.deepEqual([await gives(lost), count(lost)], [false, 0], "banked");

  const worn = meet([]);
  worn.f.player.getEquipment().setItem(h.core.Equipment.SHIELD_SLOT, new h.core.Item(I.BOOK_OF_THE_DEAD, 1));
  assert.deepEqual([await gives(worn), count(worn)], [true, 1], "a worn Book");

  // After A Kingdom Divided he is the map's 11148 again, and the player has the Book.
  const after = meet([I.BOOK_OF_THE_DEAD], 11148);
  const kingdom = h.quest("a_kingdom_divided");
  kingdom.setStage(after.f.player, kingdom.completionValue);
  assert.deepEqual([await gives(after), count(after)], [true, 1], "after A Kingdom Divided");

  assert.equal(await gives(meet([])), false, "no book");

  // Pages put into the book by using them on it: only his own page counts as added.
  const addPage = async ({ f }, page) => {
    const slot = (id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
    const book = I.KHAREDSTS_MEMOIRS;
    f.player.getInventory().add(new h.core.Item(page, 1), false);
    await h.dispatch(f, { type: "inventory_use_on", slot: slot(page), itemId: page, target: { kind: "inventory", slot: slot(book), itemId: book } });
    assert.equal(f.player.getInventory().getAmount(page), 0, "in the book");
    f.player.getDialogueManager().reset();
  };
  const jewellery = meet();
  await addPage(jewellery, I.JEWELLERY_OF_JUBILATION);
  assert.deepEqual([await gives(jewellery), count(jewellery)], [true, 1], "Jewellery added, History and Hearsay lost");

  const added = meet();
  await addPage(added, PAGE);
  const told = await says(added);
  assert.deepEqual([told[0], told.includes(GIVES), count(added)], ["Hello.", false, 0], "History and Hearsay added, Jewellery not");

  const full = meet([I.KHAREDSTS_MEMOIRS, ...Array(27).fill(I.BUCKET)]);
  assert.deepEqual([await gives(full), count(full)], [true, 0]);
  assert.ok(full.f.messages.some(({ text }) => text === "You need a free inventory slot to take the memoir page."));
  full.f.player.getInventory().deleteNumber(I.BUCKET, 1);
  assert.deepEqual([await gives(full), count(full)], [true, 1], "with room, later");
});
