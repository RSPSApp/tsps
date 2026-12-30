// Run after `yarn build`: node --test tests/client-of-kourend-bast-golova-rumours.test.cjs
// Bast (5894 at 1769,3683, the Legless Faun) and Golova (6953 at 1743,3612,
// Lovakengj) both answer "Have you heard any rumours here?" with a pointer to
// the first Kourend quest the player has not started, or a quiet line once all
// seven are complete (the eight conditions on both Wiki pages). Before this
// every condition was unanswered and both landlords always gave the Client of
// Kourend rumour, even to a player who had finished all seven quests.
// Wiki evidence only; no recording checked.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "client_of_kourend";

const BAST = [5894, [1769, 3683, 0], [1769, 3682, 0]];
const GOLOVA = [6953, [1743, 3612, 0], [1743, 3611, 0]];
const ALL_KOUREND = ["the_queen_of_thieves", "the_depths_of_despair", "tale_of_the_righteous", "the_forsaken_tower", "the_ascent_of_arceuus", "a_kingdom_divided"];
before(() => h.setup([[1769, 3683], [1743, 3612]], { definitions: true }));
after(() => h.teardown());

async function rumours(f, [id, tile]) {
  const npc = h.spawn(f, id, tile);
  return h.converse(f, () => h.talk(f, npc), ["Have you heard any rumours here?"]);
}
const said = (lines, text) => lines.some((line) => line.includes(text));

test("a newcomer hears the Client of Kourend rumour (Bast and Golova)", async (t) => {
  for (const whom of [BAST, GOLOVA]) {
    const f = h.actor(t, { at: whom[2], stage: 0, done: [] });
    const lines = await rumours(f, whom);
    assert.ok(said(lines, "Veos is looking for some help"), JSON.stringify(lines));
  }
});

test("with Client of Kourend done the rumour moves to The Queen of Thieves", async (t) => {
  for (const whom of [BAST, GOLOVA]) {
    const f = h.actor(t, { at: whom[2], stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"] });
    const lines = await rumours(f, whom);
    assert.ok(said(lines, "trouble in Port Piscarilius"), JSON.stringify(lines));
    assert.ok(!said(lines, "Veos is looking for some help"), JSON.stringify(lines));
  }
});

test("all started but not all complete: no rumour branch exists, the chat ends (both landlords)", async (t) => {
  for (const whom of [BAST, GOLOVA]) {
    const f = h.actor(t, { at: whom[2], stage: h.quest().completionValue, done: ["lost_city", "nature_spirit", "the_queen_of_thieves", "the_depths_of_despair", "tale_of_the_righteous", "the_forsaken_tower", "the_ascent_of_arceuus"] });
    h.quest("a_kingdom_divided").setStage(f.player, 1);
    const lines = await rumours(f, whom);
    // The transcripts have no line for this state (every quest started, the
    // last one unfinished): the player's question is the last line shown.
    assert.ok(lines.at(-1)?.includes("Have you heard any rumours here?"), JSON.stringify(lines));
    assert.ok(!said(lines, "very busy lately"), JSON.stringify(lines));
    assert.ok(!said(lines, "Veos is looking"), JSON.stringify(lines));
  }
});

test("with all seven Kourend quests complete there are no rumours", async (t) => {
  for (const whom of [BAST, GOLOVA]) {
    const f = h.actor(t, { at: whom[2], stage: h.quest().completionValue, done: ["lost_city", "nature_spirit", ...ALL_KOUREND] });
    const lines = await rumours(f, whom);
    assert.ok(said(lines, "No, it hasn't been very busy lately."), JSON.stringify(lines));
  }
});
