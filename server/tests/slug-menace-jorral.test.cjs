// Run after `yarn build`: node --test tests/slug-menace-jorral.test.cjs
// The Slug Menace: Jorral translates the door transcription (stage 4) whatever the player has done of Making History.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "the_slug_menace";
const JORRAL = 3490, DOOR_TRANSCRIPTION = 9682;
const AT = [2436, 3346, 0], JORRAL_AT = [2436, 3347, 0];
const TAKES = "Hmm. Interesting, very interesting.";

before(() => h.setup([[2436, 3346]], { definitions: true }));
after(() => h.teardown());

async function talk(t, { slug, history }) {
  const f = h.actor(t, { stage: slug, at: AT, items: [DOOR_TRANSCRIPTION], done: [] });
  h.quest("making_history").setStage(f.player, history === "done" ? h.quest("making_history").completionValue : history);
  await h.talk(f, h.spawn(f, JORRAL, JORRAL_AT));
  for (let i = 0; i < 80 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  return f;
}

for (const [name, history] of [["finished", "done"], ["under way", 2], ["not started", 0]]) {
  test(`with Making History ${name}, Jorral translates the pages`, async (t) => {
    const f = await talk(t, { slug: 4, history });
    assert.ok(f.said.some(({ text }) => text === TAKES), JSON.stringify(f.said));
    assert.ok(h.stage(f) >= 5, `stage ${h.stage(f)}`);
  });
}

test("once they are translated, Jorral has Making History's talk again", async (t) => {
  const f = await talk(t, { slug: 6, history: "done" });
  assert.ok(f.said.some(({ text }) => text.startsWith("Thanks for the help again.")), JSON.stringify(f.said));
});