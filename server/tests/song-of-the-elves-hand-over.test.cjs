// Run after `yarn build`: node --test tests/song-of-the-elves-hand-over.test.cjs
// Elena in her cell under Ardougne Castle, brought a chemical from her cabinet (rsprox 236/911323, ticks 1587-1600).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const ELENA = 1150, CELL = [2574, 9714, 0], BESIDE = [2574, 9713, 0];
const FREEING_ELENA = 30, PROGRESS = "song-of-the-elves:elena-escape-progress", VARBIT = 9016;
const CHEMICAL_TAKEN = 24, CHEMICAL_GIVEN = 26;
const BLUE = 23792, GREEN = 23793, CLEAR = 23794, RED = 23795, THEATRE_ACID = 25966;
const SHOW = "ItemStatementDialogue: You show Elena the chemical you found.", GIVE = "ItemStatementDialogue: You give Elena the chemical.";
const MENU = "MENU[Give Elena the chemical?]: Yes.|No.";
before(() => h.setup([CELL], { definitions: true }));
after(() => h.teardown());

const held = (f, id) => f.player.getInventory().getAmount(id);

/** Talks to Elena to the end; every item box shown, with what the player held and had reached while it was up. */
async function talk(t, items, picks = [], progress = CHEMICAL_TAKEN) {
  const f = h.actor(t, { stage: FREEING_ELENA, at: BESIDE, items, attributes: { [PROGRESS]: progress } });
  const elena = h.spawn(f, ELENA, CELL);
  h.ticks(f, 3);
  const boxes = [], heads = [], shown = h.shown, sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, animation) => {
    heads.push(typeof animation === "number" ? animation : animation.getId());
    return animate(widget, animation);
  };
  h.shown = (actor) => {
    const line = shown(actor), current = actor.player.getDialogueManager().getCurrent?.();
    const item = current?.getItemId?.();
    if (line && item !== undefined && boxes.at(-1)?.text !== line.text) {
      boxes.push({ text: line.text, item, held: items.map((id) => held(actor, id)), progress: actor.player.getAttribute(PROGRESS) });
    }
    return line;
  };
  t.after(() => { h.shown = shown; });
  const said = await h.converse(f, () => h.talk(f, elena), picks);
  h.shown = shown;
  return { f, said, boxes, heads };
}

test("the acid is shown in a box, asked for by name and given in a box as it leaves the pack", async (t) => {
  const { f, said, boxes } = await talk(t, [CLEAR], ["Yes."]);
  const name = f.player.getUsername();
  assert.deepEqual(said.map((line) => line.replace(new RegExp(name, "gi"), "NAME")), [
    "Elena: What do you want?",
    "PLAYER: It's okay Elena, it's me again.",
    "Elena: Ah NAME, thank goodness. How's it going?",
    SHOW,
    "PLAYER: Is this what you needed?",
    "Elena: Yes that's it! Hand it over please.",
    MENU,
    "PLAYER: Here you go.",
    GIVE,
    "Elena: Right, probably best you're not here when I escape. You should head back to my father.",
    "PLAYER: Will do. Good luck Elena. I'll see you soon.",
  ]);
  assert.deepEqual(boxes.map(({ item, held, progress }) => [item, held[0], progress]), [[CLEAR, 1, CHEMICAL_TAKEN], [CLEAR, 0, CHEMICAL_GIVEN]]);
  assert.equal(f.messages.some(({ text, type }) => type === undefined && /Elena the chemical/.test(text)), false, "no game message as well");
  assert.ok(f.calls.some(({ name: call, args }) => call === "sendVarbit" && args[0] === VARBIT && args[1] === CHEMICAL_GIVEN));
});

test("No. keeps the acid", async (t) => {
  const { f, said, boxes } = await talk(t, [CLEAR], ["No."]);
  assert.ok(said.includes(MENU));
  assert.match(said.at(-1), /^Elena: Now's not the time for games/);
  assert.equal(boxes.length, 1);
  assert.deepEqual([held(f, CLEAR), f.player.getAttribute(PROGRESS)], [1, CHEMICAL_TAKEN]);
});

for (const [name, id] of [["blue liquid", BLUE], ["green powder", GREEN], ["red powder", RED]]) {
  test(`the ${name} is shown in its own box and sent back`, async (t) => {
    const { f, said, boxes } = await talk(t, [id]);
    assert.deepEqual(boxes.map(({ text, item }) => [text, item]), [["You show Elena the chemical you found.", id]]);
    assert.equal(said.at(-1), "PLAYER: Sorry, I'll try again.");
    assert.ok(!said.some((line) => line.startsWith("MENU")));
    assert.equal(held(f, id), 1);
  });
}

test("with a wrong chemical as well as the acid, the box shows the one she turns down", async (t) => {
  const { f, said, boxes } = await talk(t, [CLEAR, RED]);
  assert.deepEqual(boxes.map(({ item }) => item), [RED]);
  assert.equal(said.at(-1), "PLAYER: Sorry, I'll try again.");
  assert.deepEqual([held(f, CLEAR), held(f, RED)], [1, 1]);
});

test("A Night at the Theatre's sulphuric acid is not taken for hers", async (t) => {
  const { f, said, boxes } = await talk(t, [THEATRE_ACID], [], 22);
  assert.equal(boxes.length, 0);
  assert.ok(said.includes("PLAYER: What do I need to do again?"), JSON.stringify(said));
  assert.deepEqual([held(f, THEATRE_ACID), f.player.getAttribute(PROGRESS)], [1, 22]);
});

test("the heads are the recorded ones, line by line", async (t) => {
  const { heads } = await talk(t, [CLEAR], ["Yes."]);
  assert.deepEqual(heads, [614, 588, 554, 554, 567, 567, 568, 567]);
});

test("once she has it, she only sends the player to her father", async (t) => {
  const { said, boxes } = await talk(t, [CLEAR], [], CHEMICAL_GIVEN);
  assert.equal(said.length, 2, JSON.stringify(said));
  assert.equal(boxes.length, 0);
});
