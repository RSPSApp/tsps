// Run after `yarn build`: node --test tests/dorgeshuun-zanik-waits.test.cjs
// Death to the Dorgeshuun, under the H.A.M. trapdoor with three guards dead: told "Wait here.", Zanik stays on her tile and turns to
// nobody. A client (and Quest Helper, which waits for it) tells a waiting Zanik from a following one by whether she faces the player.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const STAGE_TRAPDOOR = 5, MET_ZANIK = 1 << 13, UNLOCKED = 1 << 18;
const MULTILOC = 15766, TRAPDOOR = [3166, 9622], CORNER = [2576, 5195, 0];

before(async () => {
  h.key = "death_to_the_dorgeshuun";
  await h.setup([TRAPDOOR, [2571, 5195]], { definitions: true });
});
after(() => h.teardown());

test("Zanik told to wait in the storerooms stops facing the player, and faces them again when told to follow", async (t) => {
  const { core } = h;
  const f = h.actor(t, {
    stage: STAGE_TRAPDOOR, at: [TRAPDOOR[0], TRAPDOOR[1] + 1, 0], done: ["the_lost_tribe"],
    attributes: { "quest.death_to_the_dorgeshuun.bits": MET_ZANIK | UNLOCKED, "quest.death_to_the_dorgeshuun.guards": 3 },
  });
  const { player } = f;
  PluginManager.emitPlayerLogin({ player, username: player.getUsername() });
  h.ticks(f, 3);
  const climb = core.ObjectDefinition.forPlayer(MULTILOC, player).getInteractions().indexOf("Climb-down") + 1;
  await h.clickObject(f, MULTILOC, TRAPDOOR, climb);
  const area = player.getPrivateArea();
  assert.ok(area, `down in their storerooms (option ${climb}): ${JSON.stringify(f.messages.slice(-3))}`);

  player.moveTo(area.sourceTile(...CORNER));
  h.ticks(f, 8);
  const zanik = [...core.World.getNpcs()].find((npc) => npc?.getId?.() === core.NpcIdentifiers.ZANIK_8 && npc.getPrivateArea?.() === area);
  assert.ok(zanik, "she is there");
  // The harness turns the player only: her own turn, where she follows and faces, runs here as the server runs it.
  const turns = (count) => { for (let i = 0; i < count; i++) { h.tick(f); zanik.process(); zanik.getMovementQueue().process(); } };
  turns(5);
  const faces = (who) => (zanik.getInteractingMobile() ?? null) === who; // compared here: a failed equal() prints both whole
  assert.ok(faces(player), "following, she faces the player");

  await h.converse(f, () => h.talk(f, zanik));
  assert.ok(faces(player), "asked, she still faces the player");
  await h.choose(f, "Wait here.");
  turns(2);
  assert.ok(player.getDialogueManager().isActive(), "the answer is still open");
  assert.ok(faces(null) && !zanik.getFollowing(), "and she has turned from the player");
  await h.converse(f, async () => {});
  turns(14); // to her spot first
  const stood = zanik.getLocation().clone();
  assert.ok(!zanik.getFollowing(), "she no longer follows");
  assert.ok(faces(null), "waiting, she faces nobody");

  await h.converse(f, () => h.talk(f, zanik), ["Okay."]);
  turns(5);
  assert.ok(faces(null), "nor after another word with her");
  assert.ok(zanik.getLocation().equals(stood), "and she has not moved");

  await h.converse(f, () => h.talk(f, zanik), ["Follow me!"]);
  player.moveTo(area.sourceTile(2573, 5195, 0));
  turns(14);
  assert.ok(faces(player), "told to follow, she does");
});
