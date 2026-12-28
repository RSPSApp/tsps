// Run after `yarn build`: node --test tests/tale-of-the-righteous-one-phileas.test.cjs
//
// One Phileas Rimor is in his house: public rsprox.com recordings 44d8e050b28d435994838b4c3f8d6dbf and
// 4489e72b748545f59b1bfe4957adf49f (docs/quests/tale-of-the-righteous/README.md) show one NPC, 7596, which the quest's
// varbit turns into him. Real plugins, the server's own spawn list, real packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PHILEAS_PARENT = 7596;
const DOORSTEP = [1541, 3570, 0];
const RANGE = 12;
let loader, Loader;

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([[1542, 3571]], { definitions: true });
  Loader = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader").NpcSpawnDefinitionLoader;
  loader = new Loader();
  loader.load();
  Loader.activateNear(new h.core.Location(...DOORSTEP));
});
after(() => {
  loader.applyToWorld([]);
  h.teardown();
});

const actor = (t, stage) => {
  const f = h.actor(t, { stage, at: DOORSTEP, done: ["client_of_kourend"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  return f;
};

/** Every NPC this player sees as Phileas: the varbit's form, and only their own of the private ones. */
function phileases(f) {
  return [...h.core.World.getNpcs()].filter((npc) => npc
    && npc.getLocation().getDistance(f.player.getLocation()) <= RANGE
    && (npc.isOwnerOnly?.() !== true || npc.getOwner() === f.player)
    && npc.getCurrentDefinition(f.player)?.getName?.() === "Phileas Rimor");
}

for (const stage of [0, 1, 3, 14]) {
  test(`stage ${stage}: one Phileas, and he talks`, async (t) => {
    const f = actor(t, stage);
    const seen = phileases(f);
    assert.deepEqual(seen.map((npc) => npc.getId()), [PHILEAS_PARENT]);
    await h.talk(f, seen[0]);
    assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["PLAYER", "Good day."]);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.who, "Phileas Rimor");
  });
}

for (const stage of [15, 16, 17]) {
  test(`stage ${stage}: he is gone`, (t) => {
    assert.deepEqual(phileases(actor(t, stage)), []);
  });
}

test("two players at different stages each see their own state of the one Phileas", (t) => {
  const early = actor(t, 1), late = actor(t, 15);
  assert.equal(phileases(early).length, 1);
  assert.equal(phileases(late).length, 0);
});
