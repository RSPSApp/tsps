// Run after `yarn build`: node --test tests/land-of-the-goblins-oldak-places.test.cjs
// Land of the Goblins: where Oldak and Zanik wait at the fungus ring and Oldak in Yu'biusk, from rsprox 1694
// (revision 226): the ring's Oldak shows 11385, which has no Buy-sphere, at 2741,5220 facing south and Zanik stands at
// 2737,5220 facing east (ticks 2465-2467); after the arrival in Yu'biusk Oldak (11266) stands at 3572,4371 and the
// player at 3572,4373 (ticks 2566-2568). Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const RING_OLDAK = 11385, YUBIUSK_OLDAK = 11266, RING_ZANIK = 4506;
const STRANGE_BOX = 43246, MACHINE_EXPLAINED = 13618;
const MACHINE = 50, YUBIUSK = 52;
let core;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[2741, 5220], [3572, 4371], [3536, 4388]]);
  core = h.core;
});
after(() => h.teardown());

function actor(t, stage, at) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "land-of-the-goblins:migration": 3 } });
  h.tick(f);
  return f;
}
const own = (f, id) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.getId() === id);
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const options = (npc) => npc.getDefinition().getActions().filter((option) => option && option !== "null");

test("at the fungus ring Oldak and Zanik stand where they were recorded, and Oldak sells no spheres", (t) => {
  const f = actor(t, MACHINE, [2740, 5219, 0]);
  const [oldak, ...others] = own(f, RING_OLDAK);
  assert.ok(oldak, "the ring's Oldak");
  assert.deepEqual(others, []);
  assert.deepEqual(own(f, 11384), [], "not the laboratory's form");
  assert.deepEqual(at(oldak), [2741, 5220, 0]);
  assert.equal(oldak.getFace().direction, core.Direction.SOUTH);
  assert.deepEqual(options(oldak), ["Talk-to"]);
  const [zanik] = own(f, RING_ZANIK);
  assert.deepEqual(at(zanik), [2737, 5220, 0]);
  assert.equal(zanik.getFace().direction, core.Direction.EAST);
});

test("the ring's Oldak explains the machine, which the relay needs", async (t) => {
  const f = actor(t, MACHINE, [2740, 5220, 0]);
  assert.equal(f.player.getPacketSender().getVarbit(MACHINE_EXPLAINED), 0);
  const said = await h.converse(f, () => h.talk(f, own(f, RING_OLDAK)[0]));
  assert.match(said[0], /^Oldak: Ah, .* The machine is nearly ready\./);
  assert.equal(said.at(-1), "PLAYER: I'll get to it.");
  assert.equal(f.player.getPacketSender().getVarbit(MACHINE_EXPLAINED), 1);
  assert.equal(h.stage(f), MACHINE);
});

test("in Yu'biusk the player arrives beside Oldak, who keeps an eye on the portal, and can walk to the strange box", async (t) => {
  const f = actor(t, MACHINE, [2740, 5220, 0]);
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: RING_OLDAK, stepId: "UszKmx", handled: false });
  h.ticks(f, 12);
  assert.equal(h.stage(f), YUBIUSK);
  assert.deepEqual(own(f, RING_OLDAK), [], "gone from the ring");
  assert.deepEqual(at(f.player), [3572, 4373, 0]);
  const [oldak] = own(f, YUBIUSK_OLDAK);
  assert.deepEqual(at(oldak), [3572, 4371, 0]);
  assert.equal(oldak.getFace().direction, core.Direction.NORTH_WEST);
  assert.deepEqual(await h.converse(f, () => h.talk(f, oldak)), [
    "Oldak: You should have a look around and see if you can find out anything about this place. I'll stay here and keep an eye on the portal.",
  ]);

  await f.connection.dispatch([{ type: "object_option", id: STRANGE_BOX, x: 3536, y: 4388, clickType: 1 }]);
  for (let i = 0; i < 60 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^This is really it, isn't it\?/);
});
