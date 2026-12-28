// Run after `yarn build`: node --test tests/fairytale-i-items.test.cjs
//
// Malignius's words for the three items he asks for, from three rsprox.com recordings on normal worlds, revision 243:
// e0026b105b1d48278e5baae56c8e26da, 6b502198734e43458c1b37e78a9d117d and cb8f268e2ce7447ab66be3701d09505d. Real packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, NATURE_ITEMS, setup, enter, npc, play } = require("./fairytale-i-harness.cjs");

before(setup);
after(h.teardown);

/** [first row of the three, live's words for them, recording]. Rows are the Wiki's list, from 1. */
const RECORDED_ITEMS = [
  ["3,4,5", "a Mort Myre stem, a Mort Myre mushroom and a Nature talisman", "e0026b10 ticks 2024 and 2072"],
  ["14,15,16", "a bucket of supercompost, some Volencia moss and some baby dragon bones", "6b502198 ticks 4069 and 4127"],
  ["17,18,19", "an uncut diamond, a raw cave eel and some edible seaweed", "cb8f268e tick 9602"],
  ["27,28,29", "an uncut ruby, some Jogre bones and a kingworm", "the Wiki's transcript, a note on this line"],
];
for (const [rows, words, recording] of RECORDED_ITEMS) {
  test(`Malignius names items ${rows} as live does, and so does the journal (${recording})`, async (t) => {
    const f = enter(t, { stage: 60, place: "malignius", attributes: { [NATURE_ITEMS]: rows } });
    await h.talk(f, npc(f, "MALIGNIUS_MORTIFER", "malignius"));
    const lines = await play(f, ["I was asking you about fighting a Tanglefoot...", "What did I need to take to the Nature Spirit again?"]);
    assert.ok(lines.some(({ text }) => text === `You will need a pair of secateurs, you will also need to gather ${words}.`), JSON.stringify(lines));
    const journal = h.quest().buildJournal(f.player, h.quest()).join(" ").replace(/<[^>]*>/g, "");
    assert.ok(journal.includes(`a pair of secateurs, ${words} to the Nature Spirit.`), journal);
  });
}
