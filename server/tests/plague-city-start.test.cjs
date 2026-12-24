// Run after `yarn build`: node --test tests/plague-city-start.test.cjs
//
// Where Plague City starts, as six public rsprox.com recordings on normal worlds show it
// (4d03aefa18874e2e89b6fca6b576a56e ticks 480-550 and five more). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EDMOND = 6204, QUEST_VARP = 165;
const PLAYER_AT = [2566, 3334, 0], EDMOND_AT = [2566, 3335, 0];
const ASK = "What's happened to her?", QUESTION = "Where can I find these dwellberries?", ANSWER = /^The only place I know of is McGrubor's Wood/;
const CONTINUE = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };

before(async () => {
  h.key = "plague_city";
  await h.setup([[2566, 3332]], { definitions: true });
});
after(() => h.teardown());

function meet(t, stage = 0) {
  const f = h.actor(t, { at: PLAYER_AT, stage, done: [] });
  return { f, edmond: h.spawn(f, EDMOND, EDMOND_AT) };
}
const started = (f) => f.messages.filter(({ text }) => /^You've started a new quest/.test(text));
const sent = (f) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === QUEST_VARP && c.args[1] > 0).map((c) => [c.args[1], c.tick]);
const state = (f) => [h.stage(f), started(f).length];

/** Plays the talk to the line `text`, or to its end, with the start question answered by `answer`. */
async function play(f, edmond, answer, text = null) {
  const picks = [ASK, answer];
  await h.talk(f, edmond);
  for (let i = 0; i < 30; i++) {
    const line = h.shown(f);
    if (!line) break;
    if (line.text === text) return;
    if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.equal(text, null, `${text} was never said`);
}

test("the quest starts as Edmond says where the dwellberries are, with its message and varp on that tick", async (t) => {
  const { f, edmond } = meet(t);
  await play(f, edmond, "Yes.", QUESTION);
  assert.deepEqual(state(f), [0, 0], "nothing yet on the player's question");
  await h.continueLine(f);
  assert.match(h.shown(f).text, ANSWER);
  assert.deepEqual(state(f), [1, 1]);
  assert.match(started(f)[0].text, /^You've started a new quest: .*Plague City/);
  assert.deepEqual(sent(f), [[1, started(f)[0].tick]]);
});

test("leaving on the player's question starts nothing, and Edmond can be asked again", async (t) => {
  for (const [name, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: 2566, worldY: 3329, modifierFlags: 0 })],
    ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
    ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
  ]) {
    const { f, edmond } = meet(t);
    await play(f, edmond, "Yes.", QUESTION);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual(state(f), [0, 0], name);
    if (name !== "walking off") continue;
    await play(f, edmond, "Yes.");
    assert.deepEqual(state(f), [1, 1], name);
  }
});

test("No. starts nothing", async (t) => {
  const { f, edmond } = meet(t);
  await play(f, edmond, "No.");
  assert.deepEqual(state(f), [0, 0]);
});

test("two continues at once start it once", async (t) => {
  const { f, edmond } = meet(t);
  await play(f, edmond, "Yes.", QUESTION);
  await f.connection.dispatch([CONTINUE, CONTINUE]);
  h.ticks(f, 3);
  assert.deepEqual(state(f), [1, 1]);
});

test("a talk that begins with the quest under way sends no second start", async (t) => {
  const { f, edmond } = meet(t, 1);
  await h.converse(f, () => h.talk(f, edmond));
  assert.deepEqual(state(f), [1, 0]);
});
