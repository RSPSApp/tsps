// The Final Dawn: the fires that close Ennius Tullus' arena go out when he falls. rsprox 3128 tick 2617 puts them down
// with him; in 1162 he falls at tick 9834 and the player walks north over 1336,9358 and 1336,9359 at 9864-9865.
// From server/: node --test tests/final-dawn-ennius-fires.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ENTRANCE = 56636, ENNIUS = 14331, STAGE_ENNIUS = 51, STAGE_ENNIUS_DEAD = 52;
const ARENA = [
  [56661, 1331, 9352], [56661, 1331, 9353], [56661, 1331, 9354], [56661, 1331, 9355],
  [56662, 1334, 9358], [56662, 1335, 9358], [56662, 1336, 9358], [56662, 1337, 9358],
  [26209, 1335, 9359], [26209, 1336, 9359],
];
const WAY_NORTH = [[1335, 9358], [1336, 9358], [1335, 9359], [1336, 9359]];

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1306, 3036], [1335, 9353], [1310, 9353], [1335, 9375]], { definitions: true });
});
after(() => h.teardown());

const area = (f) => f.player.getPrivateArea();
const standing = (f) => ARENA.filter(([id, x, y]) => area(f).getObjects().some((object) => {
  const at = object.getLocation();
  return object.getId() === id && at.getX() === x && at.getY() === y && at.getZ() === 2;
}));
const open = (f, [x, y]) => !h.core.RegionManager.blocked(new h.core.Location(x, y, 2), area(f));

test("Ennius' death puts out the fires that close his arena, and the way north is open", async (t) => {
  const f = h.actor(t, { stage: STAGE_ENNIUS, at: [1306, 3036, 0], done: ["the_heart_of_darkness", "perilous_moons"] });
  await h.dispatch(f, { type: "object_option", id: ENTRANCE, x: 1305, y: 3033, clickType: 1 });
  let ennius;
  for (let i = 0; i < 20 && !ennius; i++) {
    h.tick(f);
    ennius = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === ENNIUS && npc.getPrivateArea() === area(f));
  }
  assert.ok(ennius, "Ennius is in the crypt");
  assert.deepEqual(standing(f), ARENA, "the arena is closed while he fights");
  assert.ok(WAY_NORTH.every((tile) => !open(f, tile)));

  ennius.getCombat().addDamage(f.player, ennius.getHitpoints());
  ennius.setHitpoints(0);
  for (let i = 0; i < 20 && h.stage(f) !== STAGE_ENNIUS_DEAD; i++) h.tick(f);
  assert.equal(h.stage(f), STAGE_ENNIUS_DEAD);
  assert.deepEqual(standing(f), [], "no fire or blocker is left");
  assert.deepEqual(WAY_NORTH.filter((tile) => !open(f, tile)), [], "the player can walk to the stairs");
});
