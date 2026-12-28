// Run after `yarn build`: node --test tests/biohazard-start.test.cjs
//
// Where Biohazard starts, as six public rsprox.com recordings on normal worlds show it
// (3dbbd0ed20244e8bbb768da411822849 ticks 263-305 and five more). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ELENA = 1102, QUEST_VARP = 68;
const PLAYER_AT = [2591, 3338, 0], ELENA_AT = [2592, 3338, 0];
const LAST_QUESTION = "Any ideas?", ANSWER = /^My father's friend Jerico is in communication with West Ardougne\./;
const CONTINUE = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };

before(async () => {
  h.key = "biohazard";
  await h.setup([[2591, 3338]], { definitions: true });
});
after(() => h.teardown());

function meet(t, { stage = 0, done = ["plague_city"] } = {}) {
  const f = h.actor(t, { at: PLAYER_AT, stage, done });
  return { f, elena: h.spawn(f, ELENA, ELENA_AT) };
}
const started = (f) => f.messages.filter(({ text }) => /^You've started a new quest: .*Biohazard/.test(text));
const sent = (f) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === QUEST_VARP && c.args[1] > 0).map((c) => [c.args[1], c.tick]);
const state = (f) => [h.stage(f), started(f).length];

/** Plays the talk to the line `text`, or to its end, with the start question answered by `answer`. */
async function play(f, elena, answer, text = null) {
  await h.talk(f, elena);
  for (let i = 0; i < 30; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.text === text) return;
    if (line.who === "menu") await h.choose(f, answer);
    else await h.continueLine(f);
  }
  assert.equal(text, null, `${text} was never said`);
}

test("the quest starts as Elena names Jerico, with its message and varp on that tick", async (t) => {
  const { f, elena } = meet(t);
  await play(f, elena, "Yes.", LAST_QUESTION);
  assert.deepEqual(state(f), [0, 0], "nothing yet on the player's question");
  await h.continueLine(f);
  assert.match(h.shown(f).text, ANSWER);
  assert.deepEqual(state(f), [1, 1]);
  assert.deepEqual(sent(f), [[1, started(f)[0].tick]]);
});

test("leaving on the player's question starts nothing, and Elena can be asked again", async (t) => {
  for (const [name, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: 2591, worldY: 3336, modifierFlags: 0 })],
    ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
    ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
  ]) {
    const { f, elena } = meet(t);
    await play(f, elena, "Yes.", LAST_QUESTION);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual(state(f), [0, 0], name);
    if (name !== "walking off") continue;
    await play(f, elena, "Yes.");
    assert.deepEqual(state(f), [1, 1], name);
  }
});

test("No. starts nothing", async (t) => {
  const { f, elena } = meet(t);
  await play(f, elena, "No.");
  assert.deepEqual(state(f), [0, 0]);
});

test("two continues at once start it once", async (t) => {
  const { f, elena } = meet(t);
  await play(f, elena, "Yes.", LAST_QUESTION);
  await f.connection.dispatch([CONTINUE, CONTINUE]);
  h.ticks(f, 3);
  assert.deepEqual(state(f), [1, 1]);
});

test("a talk that begins with the quest under way sends no second start", async (t) => {
  const { f, elena } = meet(t, { stage: 1 });
  await h.converse(f, () => h.talk(f, elena));
  assert.deepEqual(state(f), [1, 0]);
});

test("before Plague City is finished Elena offers nothing", async (t) => {
  const { f, elena } = meet(t, { done: [] });
  const said = await h.converse(f, () => h.talk(f, elena));
  assert.ok(said.length > 0 && !said.some((line) => /mourners confiscated/.test(line)), JSON.stringify(said));
  assert.deepEqual(state(f), [0, 0]);
});
