// Run after `yarn build`: node --test tests/murder-mystery-start.test.cjs
//
// Where Murder Mystery starts, as six public rsprox.com recordings on normal worlds show it
// (e044cb3f3e144241b5dc8ff3fa9357ec ticks 112-139 and five more). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GUARDS = [["GUARD", 4218], ["HOUSE_GUARD", 6194]];
const QUEST_VARP = 192, MURDERER_VARP = 195;
const MURDERER = "quest.murder_mystery.murderer";
const PLAYER_AT = [2741, 3560, 0], GUARD_AT = [2741, 3561, 0];
const ACCEPT = "Sure, I'll help!", THANKS = "Thanks a lot!";
const CONTINUE = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };

before(async () => {
  h.key = "murder_mystery";
  await h.setup([[2740, 3560]]);
});
after(() => h.teardown());

function meet(t, npcId = GUARDS[0][1]) {
  const f = h.actor(t, { at: PLAYER_AT, stage: 0, done: [] });
  return { f, guard: h.spawn(f, npcId, GUARD_AT) };
}
const started = (f) => f.messages.filter(({ text }) => /^You've started a new quest/.test(text));
const sent = (f, varp) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === varp && c.args[1] > 0);
const state = (f) => [h.stage(f), f.player.getAttribute(MURDERER) ?? 0, started(f).length];

/** Plays the talk to the line `text`, or to its end; the tick each line came up on, by its words. */
async function play(f, guard, pick, text = null) {
  const ticks = new Map();
  await h.talk(f, guard);
  for (let i = 0; i < 20; i++) {
    const line = h.shown(f);
    if (!line) break;
    ticks.set(line.text, f.tick);
    if (line.text === text) return ticks;
    if (line.who === "menu") await h.choose(f, pick);
    else await h.continueLine(f);
  }
  assert.equal(text, null, `${text} in ${JSON.stringify([...ticks.keys()])}`);
  return ticks;
}

for (const [name, id] of GUARDS) {
  test(`${name}: the quest starts with "Thanks a lot!", its message and both varps on that tick`, async (t) => {
    const { f, guard } = meet(t, id);
    const ticks = await play(f, guard, "Yes.", ACCEPT);
    assert.deepEqual(state(f), [0, 0, 0], "nothing yet on the player's own line");
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, THANKS);
    const [stage, murderer, messages] = state(f);
    assert.deepEqual([stage, messages], [1, 1]);
    assert.match(started(f)[0].text, /^You've started a new quest: .*Murder Mystery/);
    const thanks = started(f)[0].tick;
    assert.ok(thanks > ticks.get(ACCEPT));
    assert.deepEqual(sent(f, QUEST_VARP).map((c) => [c.args[1], c.tick]).at(-1), [1, thanks]);
    assert.deepEqual(sent(f, MURDERER_VARP).map((c) => [c.args[1], c.tick]), [[murderer, thanks]]);
  });
}

test("leaving on the player's own line starts nothing, and the guard can be asked again", async (t) => {
  for (const [name, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: 2741, worldY: 3557, modifierFlags: 0 })],
    ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
    ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
  ]) {
    const { f, guard } = meet(t);
    await play(f, guard, "Yes.", ACCEPT);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual(state(f), [0, 0, 0], name);
    if (name !== "walking off") continue;
    await play(f, guard, "Yes.");
    assert.equal(h.stage(f), 1, name);
  }
});

test("No. starts nothing", async (t) => {
  const { f, guard } = meet(t);
  await play(f, guard, "No.");
  assert.deepEqual(state(f), [0, 0, 0]);
});

test("two continues at once start it once, and the murderer stays", async (t) => {
  const { f, guard } = meet(t);
  await play(f, guard, "Yes.", ACCEPT);
  await f.connection.dispatch([CONTINUE, CONTINUE]);
  h.ticks(f, 3);
  const [stage, murderer, messages] = state(f);
  assert.deepEqual([stage, messages], [1, 1]);
  await play(f, guard, "What should I be doing to help again?");
  assert.deepEqual(state(f), [1, murderer, 1]);
});
