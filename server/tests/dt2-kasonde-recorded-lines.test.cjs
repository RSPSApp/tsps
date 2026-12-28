// Run after `yarn build`: node --test tests/dt2-kasonde-recorded-lines.test.cjs
// Desert Treasure II, the Vardorvis chapter: Kasonde, bitten by the Strangled in the temple, says "Well they don't..." as the two
// message boxes rsprox 1703 (revision 226) records at tick 3076 (Kasonde 12258 at 1183,9825, Talk-to from 1183,9824), not as the
// Wiki's one condensed box. Real engine: every plugin loaded, the client's Talk-to packet and continue clicks through the harness.
// Supplied, not played: the quest stage and the chapter's progress.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CHAPTERS = 7, KASONDE = 12258;

before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[1183, 9825]], { definitions: true });
});
after(() => h.teardown());

test("bitten in the temple, Kasonde says the two recorded boxes and goes on as recorded", async (t) => {
  const f = h.actor(t, { stage: CHAPTERS, at: [1183, 9824, 0], done: [], attributes: { "desert-treasure-ii:vardorvis-progress": 13 } });
  const kasonde = h.spawn(f, KASONDE, [1183, 9825, 0]);
  const said = await h.converse(f, () => h.talk(f, kasonde));
  const at = said.indexOf("Kasonde: Well they don't. How could they? Can you even begin to imagine what it's like? Can you imagine knowing that you have no future?");
  assert.ok(at >= 0, JSON.stringify(said));
  assert.deepEqual(said.slice(at + 1, at + 3), [
    "Kasonde: I spent every day working away, telling myself that it would lead to something! Telling myself that one day I'd finally be able to live my life! But it was all a lie. That was my life, and it was all so... meaningless!",
    "Kasonde: I tried everything. I went to every healer, every mage, every priest.",
  ]);
});
