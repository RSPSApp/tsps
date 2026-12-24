// Run after `yarn build`: node --test tests/lunar-clothing-intros.test.cjs
// Lunar Diplomacy, the ceremonial clothes: a player who has asked Meteora (the amulet) or Rimae (the clothes) is shown as
// having asked at once, like with Pauline and Selene, and not only after the next login. The real plugins and dialogue.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE_STAFF_GIVEN = 155;
const AT = [2083, 3893, 0];
const SEAL_OF_PASSAGE = 9083; // nobody on the isle talks to a player without it
const MONKS = [
  { name: "Meteora", id: 3839, varbit: 2446 },
  { name: "Rimae Sirsalis", id: 3842, varbit: 2447 },
];

before(async () => {
  h.key = "lunar_diplomacy";
  await h.setup([[AT[0], AT[1]]], { definitions: true });
});
after(() => h.teardown());

const sent = (f, varbit) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === varbit).map((call) => call.args[1]);

for (const { name, id, varbit } of MONKS) {
  test(`the talk with ${name} about the clothing sends varbit ${varbit}`, async (t) => {
    const f = h.actor(t, { stage: STAGE_STAFF_GIVEN, at: AT, items: [SEAL_OF_PASSAGE] });
    const npc = h.spawn(f, id, [AT[0], AT[1] - 1, AT[2]]);
    f.calls.length = 0;
    await h.talk(f, npc);
    assert.ok(h.shown(f), "the talk is open");
    assert.deepEqual(sent(f, varbit), [1]);
  });
}
