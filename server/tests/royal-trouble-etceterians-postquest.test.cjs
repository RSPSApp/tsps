// Run after `yarn build`: node --test tests/royal-trouble-etceterians-postquest.test.cjs
// Royal Trouble: after completing the quest, the six Etceteria item-owners (Haming 768,
// Moldof 769, Helga 770, Matilda 771, Ashild 772, Arnor 767) thank the player for finding
// their stolen belongings, each on their own page's after-variant, instead of the
// before-quest investigation talk. Before starting, Haming still opens the investigation
// menu (control). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "royal_trouble";

const CASES = [
  [768, "Haming", [2604, 3881, 0], "Thank you for finding my plates for me."],
  [769, "Moldof", [2594, 3886, 0], "Thank you for finding my arrows for me."],
  [770, "Helga", [2614, 3883, 0], "Thank you for finding my shield for me."],
  [771, "Matilda", [2603, 3871, 0], "Thank you for finding my hat for me."],
  [772, "Ashild", [2603, 3858, 0], "Thank you for finding my tools for me."],
  [767, "Arnor", [2615, 3899, 0], "Thank you for finding my sword for me."],
];
before(() => h.setup([...CASES.map(([, , [x, y]]) => [x - 1, y]), [2618, 3865]], { definitions: true }));
after(() => h.teardown());

for (const [id, name, [x, y, z], thanks] of CASES) {
  test(`after Royal Trouble ${name} thanks the player for the ${thanks.split("my ")[1].split(" ")[0]}`, async (t) => {
    const f = h.actor(t, { at: [x - 1, y, z], stage: h.quest().completionValue });
    const npc = h.spawn(f, id, [x, y, z]);
    assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), id);
    const lines = await h.converse(f, () => h.talk(f, npc));
    assert.ok(lines.some((line) => line.includes(thanks)), `${name}: ${JSON.stringify(lines)}`);
    assert.ok(lines.some((line) => line.includes("I did! Thank you for the reward.")), `${name}: ${JSON.stringify(lines)}`);
  });
}

test("after Royal Trouble the Etceteria cave-exit guard lets the player back down", async (t) => {
  const f = h.actor(t, { at: [2618, 3865, 0], stage: h.quest().completionValue });
  const npc = h.spawn(f, 1100, [2619, 3865, 0]);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), 1100);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("I'm surprised you managed to get out of there without breaking any bones.")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("I'm to let you go back down if you want.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("I'm guarding the entrance")), JSON.stringify(lines));
});

test("control: before Royal Trouble Haming opens the investigation menu, no thanks", async (t) => {
  const f = h.actor(t, { at: [2603, 3881, 0], stage: 0 });
  const npc = h.spawn(f, 768, [2604, 3881, 0]);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("Can I help you?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("finding my plates")), JSON.stringify(lines));
});
