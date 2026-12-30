// Run after `yarn build`: node --test tests/tempoross-captain-leave.test.cjs
// Leaving mid-round through Talk-to on each cove host (Captain Pudi, Captain Dudi,
// First Mate Deri, First Mate Peri): confirming "Yes, I really want to leave." sails the
// player back to the Ruins of Unkah, as their Forfeit option does; declining stays.
// Real cove spawns and fight, native npc and dialogue packets (Wiki transcripts).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_blood_moon_rises";

before(() => h.setup([[3153, 2840]], { definitions: true }));
after(() => h.teardown());

const ASK = "I want to leave.", YES = "Yes, I really want to leave.", NO = "No, I don't want to leave.";

async function talkAt(t, name, pick) {
  const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
  const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
  const f = h.actor(t, { at: [3153, 2841], stage: 0 });
  const cove = new Cove();
  cove.arrive(f.player, 0);
  cove.fight = new Fight(cove);
  cove.fight.setUp();
  t.after(() => { cove.leave(f.player); cove.end(); });
  const host = cove.fight.hosts.find((each) => h.core.NpcDefinition.forId(each.id)?.getName?.() === name);
  assert.ok(host, `${name} is in the cove`);
  const at = host.npc.getLocation();
  f.player.moveTo(new h.core.Location(at.getX(), at.getY() - 1, at.getZ()));
  h.ticks(f, 2);
  const lines = await h.converse(f, () => h.talk(f, host.npc), [ASK, pick]);
  h.ticks(f, 2);
  return { f, cove, lines };
}

for (const name of ["Captain Pudi", "Captain Dudi", "First Mate Deri", "First Mate Peri"]) {
  test(`${name}: confirming in the talk leaves the cove`, async (t) => {
    const { f, cove, lines } = await talkAt(t, name, YES);
    assert.ok(lines.some((line) => line.includes("You will receive no reward")), JSON.stringify(lines));
    assert.ok(!cove.players.has?.(f.player) && !cove.players.includes?.(f.player), `still in the cove: ${JSON.stringify(lines)}`);
    assert.ok(f.messages.some((m) => String(m.text ?? m).includes("You sail back to the Ruins of Unkah.")), JSON.stringify(f.messages.map((m) => m.text)));
  });
}

test("declining keeps the player in the cove", async (t) => {
  const { f, cove } = await talkAt(t, "Captain Dudi", NO);
  assert.ok(cove.players.has?.(f.player) || cove.players.includes?.(f.player), "still aboard");
});
