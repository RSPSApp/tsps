// Run after `yarn build`: node --test tests/my-arms-murcaily-work.test.cjs
// My Arm's Big Adventure: Murcaily wants 60% favour, and asking him for work is what starts the cleanup that earns it.
// His lines and the varbit are rsprox 237/01102 ticks 15176-15180 and 227/01858 ticks 17581-17593.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "my_arms_big_adventure";
const MURCAILY = 6430, CLEANUP_PROGRESS = 888;
const ASK = "Is there anything interesting to do around here?";
const DONE = ["eadgars_ruse", "troll_stronghold", "jungle_potion"];
const WORK = [
  `PLAYER: ${ASK}`,
  "Murcaily: Well Bwana, if you're stuck for something to do, you could always do a bit of handymanship about the village and cut away the jungle that lies here about.",
  "Murcaily: If you's is good with da machete Bwana, you's can get's some thatching spars and put them to use repairing the run-down village fence.",
];

before(() => h.setup([[2815, 3083]], { definitions: true }));
after(() => h.teardown());

function murcaily(f) {
  for (const npc of h.core.World.getNpcs()) if (npc?.getId?.() === MURCAILY && npc.isRegistered() && npc.getOwner?.() === f.player) return npc;
  return null;
}

for (const stage of [180, 200]) {
  test(`at stage ${stage} he explains the village work and the cleanup starts`, async (t) => {
    const f = h.actor(t, { stage, at: [2814, 3082, 0], done: DONE });
    h.ticks(f, 3);
    assert.ok(murcaily(f), "Murcaily stands here");
    const said = await h.converse(f, () => h.talk(f, murcaily(f)), [ASK, "Ok, thanks."]);
    const at = said.indexOf(WORK[0]);
    assert.ok(at >= 0, JSON.stringify(said));
    assert.deepEqual(said.slice(at, at + 3), WORK);
    assert.match(said[at + 3], /Do I get anything for doing this\?\|Where can I get a machete from\?\|Where is this jungle\?\|Where is the fence that needs to be repaired\?\|Ok, thanks\.$/);
    assert.equal(said.at(-1), "PLAYER: Ok, thanks.");
    const sent = f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === CLEANUP_PROGRESS);
    assert.equal(sent.at(-1)?.args[1], 1);
    assert.equal(h.stage(f), stage);
  });
}

// The reward answer replaces just the first question (rsprox 237/01102 ticks 15186-15188).
test("after asking about rewards the player can still finish with Ok, thanks.", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2814, 3082, 0], done: DONE });
  h.ticks(f, 3);
  await h.converse(f, () => h.talk(f, murcaily(f)), [ASK, "Do I get anything for doing this?"]);
  assert.deepEqual(h.shown(f)?.text.split("|"), [
    "Who do I get trading sticks from?",
    "Where can I get a machete from?",
    "Where is this jungle?",
    "Where is the fence that needs to be repaired?",
    "Ok, thanks.",
  ]);
  const said = await h.converse(f, () => h.choose(f, "Ok, thanks."));
  assert.equal(said.at(-1), "PLAYER: Ok, thanks.");
  assert.equal(h.stage(f), 200);
});
