// Run after `yarn build`: node --test tests/fight-arena-door-guard-postquest.test.cjs
// Fight Arena: after the quest, the Door Guard recognises the player as the one who murdered
// the General's pet and orders them out (Transcript:Door Guard,
// "standard-dialogue-after-completion-of-fight-arena"). Before the quest he still refuses entry
// (control). Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fight_arena";

const DOOR_GUARD = 12017, STAGE_COMPLETE = 14;
before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: [3222, 3218, 0], stage });
  const npc = h.spawn(f, DOOR_GUARD, [3223, 3218, 0]);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Door Guard recognises the pet-killer and orders the player out", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  assert.ok(lines.some((line) => line.includes("The one who murdered the General's pet. Leave this place at once!")), JSON.stringify(lines));
});

test("control: before the quest the Door Guard still refuses entry", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("Of course not! You have to be one of us")), JSON.stringify(lines));
});
