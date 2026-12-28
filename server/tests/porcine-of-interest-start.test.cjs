// Run after `yarn build`: node --test tests/porcine-of-interest-start.test.cjs
//
// The start of A Porcine of Interest and Sarah's story, as five public rsprox.com recordings on normal
// worlds show them (docs/quests/a-porcine-of-interest/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const [NOT_STARTED, STARTED, TALKED_SARAH, FOUND_CAVE] = [0, 1, 2, 3];
const STAGE_VARBIT = 10582;
const [ON_THE_NOTICE, ON_THE_STORY] = [5, 10]; // the varbit's values
const NOTICE_BOARD = 40307, BOARD = [3086, 3251], BY_THE_BOARD = [3086, 3250, 0];
const SARAH = 501, FARM = [3038, 3292, 0], BY_SARAH = [3038, 3291, 0];
const BOUNTY = "Talk about the bounty.";
const STORY_END = "It certainly did. I even lost my cart full of farm produce!";
const TOPICS = "What did the monster look like?|Any tips on finding this thing?|Whereabouts were you attacked again?|You mentioned Rosie. Who's that?|I think that'll be all for now.";

before(async () => {
  h.key = "a_porcine_of_interest";
  await h.setup([[3086, 3251], [3038, 3292]], { definitions: true });
});
after(h.teardown);

const plain = (text) => text.replace(/<[^>]*>/g, "");
const started = (f) => f.messages.filter(({ text }) => plain(text).startsWith("You've started a new quest"));
const wires = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === STAGE_VARBIT);

/** Continues lines and answers menus until `text` is on screen. */
async function until(f, text, picks = []) {
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (line?.text === text) return line;
    if (line?.who === "menu") await h.choose(f, picks.shift());
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`"${text}" never shown: ${JSON.stringify(f.said)}`);
}

// f63dde9689ae49f994b8686b3d13c38a t6622, 657b862185944d3ca694360fa98f96e1 t324, 554f05c8cb2a47e583ba6ae4fca47675 t579,
// c5626bac1a624b5ba2c357712bce254c t5440: the value, the message and the player's line on one tick.
test("Yes at the notice board: the quest's message comes with the stage and the player's line", async (t) => {
  const f = h.actor(t, { stage: NOT_STARTED, at: BY_THE_BOARD, done: [] });
  await h.clickObject(f, NOTICE_BOARD, BOARD);
  await until(f, "Yes.|No.");
  assert.deepEqual(started(f), []);
  f.calls.length = 0;
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), STARTED);
  assert.deepEqual(wires(f).map(({ args }) => args[1]), [ON_THE_NOTICE]);
  assert.deepEqual(started(f).map(({ text }) => plain(text)), ["You've started a new quest: A Porcine of Interest"]);
  assert.equal(h.shown(f).text, "Right, let's go and see what Sarah has in mind.");
  assert.equal(wires(f)[0].tick, started(f)[0].tick);
});

test("No, and searching the board again, start nothing", async (t) => {
  const f = h.actor(t, { stage: NOT_STARTED, at: BY_THE_BOARD, done: [] });
  await h.clickObject(f, NOTICE_BOARD, BOARD);
  await until(f, "Yes.|No.");
  await h.choose(f, "No.");
  assert.equal(h.stage(f), NOT_STARTED);
  assert.deepEqual(started(f), []);
  h.quest().setStage(f.player, STARTED);
  await h.converse(f, () => h.clickObject(f, NOTICE_BOARD, BOARD), ["Yes."]);
  assert.equal(h.stage(f), STARTED);
  assert.deepEqual(started(f), []);
});

function bySarah(t, stage) {
  const f = h.actor(t, { stage, at: BY_SARAH, done: [] });
  return { f, sarah: h.spawn(f, SARAH, FARM) };
}

// 657b862185944d3ca694360fa98f96e1 t422-426, 554f05c8cb2a47e583ba6ae4fca47675 t674-675, c5626bac1a624b5ba2c357712bce254c t5540-5545.
test("Sarah's story counts when its last line is continued, as her topics open", async (t) => {
  const { f, sarah } = bySarah(t, STARTED);
  await h.talk(f, sarah);
  await until(f, STORY_END, [BOUNTY]);
  assert.equal(h.stage(f), STARTED, "not on choosing the topic, nor while the line shows");
  f.calls.length = 0;
  await h.continueLine(f);
  assert.equal(h.shown(f).text, TOPICS);
  assert.equal(h.stage(f), TALKED_SARAH);
  assert.deepEqual(wires(f).map(({ args }) => args[1]), [ON_THE_STORY]);
});

// Ours: no public recording leaves the talk early.
test("walking away before the end leaves the story to be told again", async (t) => {
  const { f, sarah } = bySarah(t, STARTED);
  await h.talk(f, sarah);
  await until(f, STORY_END, [BOUNTY]);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), STARTED);
  await h.talk(f, sarah);
  await until(f, "Oh thank Saradomin! It's about time someone responded, something needs to be done!", [BOUNTY]);
  await until(f, STORY_END);
  await h.continueLine(f);
  assert.equal(h.stage(f), TALKED_SARAH);
});

test("a later stage is never set back", async (t) => {
  const { f, sarah } = bySarah(t, STARTED);
  await h.talk(f, sarah);
  await until(f, STORY_END, [BOUNTY]);
  h.quest().setStage(f.player, FOUND_CAVE);
  await h.continueLine(f);
  assert.equal(h.stage(f), FOUND_CAVE);
});
