// Run after `yarn build`: node --test tests/sote-hefin-wander.test.cjs
//
// The Hefin shore elf spawns with the default wander radius and can stand 4-5 tiles from its
// spawn tile; talking to it there has to open the Hefin clue transcript.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.song_of_the_elves.";
const HEFIN_SHORE_NPC = 4548; // spawns at 2276,3093 as the wandering Elf Hermit / Lady Carys Hefin

before(async () => { h.key = "song_of_the_elves"; await h.setup([[2276, 3093]], { definitions: true }); });
after(() => h.teardown());

test("talking to the Hefin elf at the edge of its wander radius opens her clue", (t) => {
  const f = h.actor(t, { stage: 150, at: [2276, 3093, 0],
    attributes: { [`${Q}hefin-clue-heard`]: true }, done: [] });
  const event = {
    player: f.player,
    npcId: HEFIN_SHORE_NPC,
    clickType: 1,
    npc: {
      getContentId: () => h.core.NpcIdentifiers.ELF_HERMIT,
      getSpawnPosition: () => ({ getX: () => 2276, getY: () => 3093 }),
      getLocation: () => ({ getX: () => 2272, getY: () => 3096, getZ: () => 0 }),
    },
    location: { x: 2272, y: 3096, z: 0 },
    definition: { getName: () => "Elf Hermit", getActions: () => ["Talk-to"] },
    handled: false,
  };
  h.PM.emitNpcInteraction(event);
  assert.equal(event.handled, true, "the wandering elf answers");
  assert.ok(h.shown(f), "her clue talk opened");
});
