// Run after `yarn build`: node --test tests/dt2-ramarno-first-talk.test.cjs
// Desert Treasure II's Whisperer chapter: Ramarno explains his forge first (varbit 12068 from 1 to 2, rsprox recording 1636 (revision 226), tick 3169) to a player who
// finished Below Ice Mountain without asking about it, and answers the chapter's questions after that.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CHAPTERS = 7, FORGE = [2959, 5809, 0];
const MET = "quest.below_ice_mountain.met-ramarno";
const QUESTIONS = "Ah, [player name]. I'm sure you have plenty of questions. I will do my best to answer them.";

before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[2959, 5809]], { definitions: true });
});
after(() => h.teardown());

function atTheForge(t, met) {
  const f = h.actor(t, { stage: CHAPTERS, at: [2959, 5808, 0], done: ["below_ice_mountain"], attributes: { [MET]: met } });
  return { f, ramarno: h.spawn(f, 10703, FORGE) };
}

test("Ramarno explains the forge first, and answers the chapter's questions from then on", async (t) => {
  const { f, ramarno } = atTheForge(t, 1);
  const first = await h.converse(f, () => h.talk(f, ramarno), ["Can I use the Forge?", "I'll see you later."]);
  assert.ok(first.some((line) => line.includes("So I find barronite in the ruins")), JSON.stringify(first));
  assert.equal(f.player.getAttribute(MET), 2);
  f.player.getDialogueManager().reset();
  await h.talk(f, ramarno);
  assert.equal(h.shown(f)?.text, QUESTIONS.replace("[player name]", f.player.getUsername()));
});

test("a player who has heard about the forge is asked for questions at once", async (t) => {
  const { f, ramarno } = atTheForge(t, 2);
  await h.talk(f, ramarno);
  assert.equal(h.shown(f)?.text, QUESTIONS.replace("[player name]", f.player.getUsername()));
});
