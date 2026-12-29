// Run after `yarn build`: node --test tests/alrena-after-mournings-end.test.cjs
//
// Alrena (4249) at her real spawn (2573,3333): her own-page talk follows the quests —
// after Mourning's End Part II Elena has been taken again, and after Song of the Elves
// Alrena thanks the player (Transcript:Alrena). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ALRENA = 4249;
const PLAYER_AT = [2572, 3333, 0], NPC_AT = [2573, 3333, 0];

before(async () => {
  h.key = "plague_city";
  await h.setup([[2573, 3333]], { definitions: true });
});
after(() => h.teardown());

async function firstNpcLine(t, done) {
  const f = h.actor(t, { at: PLAYER_AT, stage: 0, done });
  const lines = await h.converse(f, () => h.talk(f, h.spawn(f, ALRENA, NPC_AT)));
  return lines.find((line) => !line.startsWith("PLAYER: ")) ?? null;
}

test("Alrena's talk follows Mourning's End Part II and then Song of the Elves", async (t) => {
  assert.equal(await firstNpcLine(t, ["plague_city", "mournings_end_part_ii"]), "Alrena: They've taken her...");
  assert.equal(
    await firstNpcLine(t, ["plague_city", "mournings_end_part_ii", "song_of_the_elves"]),
    "Alrena: Thank you so much for helping Elena. It means so much to Edmond and I.",
  );
});
