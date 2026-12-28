// Run after `yarn build`: node --test tests/death-plateau-drunk-box.test.cjs
//
// "Harold is so drunk he can hardly see, let alone count!" is a plain message box that also goes to the chatbox.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TEXT = "Harold is so drunk he can hardly see, let alone count!";

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2906, 3540]], { definitions: true });
});
after(h.teardown);

test("the box about Harold's drunken count opens and its words go to the chatbox once", (t) => {
  const f = h.actor(t, { stage: 50, items: [], at: [2906, 3539, 1], done: [] });
  const chat = [];
  t.mock.method(f.player, "sendMessage", (line) => { chat.push(line); });
  const request = { kind: "message", player: f.player, npcId: h.core.NpcIdentifiers.HAROLD, stepId: "Xi5--z", text: TEXT, pages: [{ page: "Death Plateau" }] };
  h.PM.emitCustomEvent("npc-dialogue:action", request);
  assert.deepEqual(request.box, { statement: true });
  assert.deepEqual(chat, [TEXT]);
});