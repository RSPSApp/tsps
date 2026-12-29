// From server/: node --test tests/grim-tales-drain-pipe.test.cjs (after yarn build).
// The Drain pipe NPC's Talk-to option is Rupert's conversation through the pipe.
// The quest stage is supplied; the conversation runs with every plugin on the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => {
  await h.setup([[2966, 3465]]);
  h.key = "grim_tales";
});
after(() => h.teardown());

test("talking to the Drain pipe NPC speaks to Rupert and marks him spoken", async (t) => {
  const f = h.actor(t, { at: [2966, 3465, 0], stage: 2, done: ["witchs_house"] });
  const pipe = h.spawn(f, 5122, [2966, 3466, 0]);
  const lines = await h.converse(f, () => h.talk(f, pipe));
  assert.ok(lines.some((line) => line.startsWith("Drain pipe: ")), lines.join("\n"));
  assert.ok(lines.some((line) => line.includes("Where on Gielinor did that voice come from?")), lines.join("\n"));
  assert.equal(Number(f.player.getAttribute("quest.grim_tales.bits")) & 3, 3);
});
