// Run after `yarn build`: node --test tests/giant-dwarf-dromund-after.test.cjs
//
// Dromund (2374) and his cat (2346) in his house (2835,10225): after The Giant Dwarf
// Dromund talks about his stolen boots (the replicas), and once the exquisite boots are
// on Riki's model his cat knows what the player did (Transcript:Dromund / Dromund's cat).
// Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DROMUND = 2374, CAT = 2346;
const PLAYER_AT = [2836, 10225, 0];

before(async () => {
  h.key = "giant_dwarf";
  await h.setup([[2835, 10225]], { definitions: true });
});
after(() => h.teardown());

test("after the quest Dromund mourns his stolen boots and the cat knows", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["giant_dwarf"] });
  f.player.setAttribute("quest.giant_dwarf.model", 2); // MODEL_BOOTS: boots handed to Riki
  const dromund = await h.converse(f, () => h.talk(f, h.spawn(f, DROMUND, [2835, 10225, 0])));
  assert.ok(dromund.includes("Dromund: Someone stole my beautiful boots... I had to buy some crummy replicas, the real boots were one of a kind."), dromund.join(" | "));
  const cat = await h.converse(f, () => h.talk(f, h.spawn(f, CAT, [2835, 10226, 0])));
  assert.ok(cat.some((line) => line.startsWith("Dromund's cat: I know what you did")), cat.join(" | "));
});
