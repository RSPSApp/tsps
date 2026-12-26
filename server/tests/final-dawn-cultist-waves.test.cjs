// The Final Dawn: where the cultists of the crypt assault come from. rsprox 1162 (ticks 9590-9660) and 3128 (2273-2447):
// the first wave stands in the hall, at the same four tiles in both; every later one comes in at 1311,9346 and 1312,9346,
// the foot of the hall's south way, wherever the player is.
// From server/: node --test tests/final-dawn-cultist-waves.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ENTRANCE = 56636, STAGE_CRYPT = 46, STAGE_WAVES = 47, STAGE_WAVES_END = 50, WAVES = 6;
const FIRST = ["1310,9356", "1312,9356", "1314,9355", "1315,9353"], SOUTH_WAY = new Set(["1311,9346", "1312,9346"]);
// Beside the hall's east wall: a wave placed round a player here puts a cultist into it.
const BY_THE_WALL = [1329, 9355, 2];

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1306, 3036], [1335, 9353], [1310, 9353], [1310, 9340]], { definitions: true });
});
after(() => h.teardown());

const cultists = (f) => [...h.core.World.getNpcs()].filter((npc) => [14401, 14407].includes(npc?.getId?.())
  && npc.getPrivateArea() === f.player.getPrivateArea() && npc.getHitpoints() > 0);
const tile = (npc) => `${npc.getSpawnPosition().getX()},${npc.getSpawnPosition().getY()}`;
const kill = (f, npc) => {
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
};

test("each wave of cultists comes from its recorded tiles, never out of a wall beside the player", async (t) => {
  const f = h.actor(t, { stage: STAGE_CRYPT, at: [1306, 3036, 0], done: ["the_heart_of_darkness", "perilous_moons"] });
  await h.dispatch(f, { type: "object_option", id: ENTRANCE, x: 1305, y: 3033, clickType: 1 });
  for (let i = 0; i < 20 && !cultists(f).length; i++) h.tick(f);
  assert.equal(h.stage(f), STAGE_WAVES);
  assert.deepEqual(cultists(f).map(tile).sort(), FIRST);

  for (let wave = 2; wave <= WAVES; wave++) {
    f.player.moveTo(new h.core.Location(...BY_THE_WALL));
    const before = new Set(cultists(f));
    for (const npc of before) kill(f, npc);
    for (let i = 0; i < 20 && !cultists(f).some((npc) => !before.has(npc)); i++) h.tick(f);
    const now = cultists(f).filter((npc) => !before.has(npc));
    assert.ok(now.length > 0, `wave ${wave} came`);
    assert.deepEqual(now.map(tile).filter((at) => !SOUTH_WAY.has(at)), [], `wave ${wave}`);
  }
  for (const npc of cultists(f)) kill(f, npc);
  for (let i = 0; i < 20 && h.stage(f) !== STAGE_WAVES_END; i++) h.tick(f);
  assert.equal(h.stage(f), STAGE_WAVES_END);
});
