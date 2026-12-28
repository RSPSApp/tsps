// Run after `yarn build`: node --test tests/fairytale-ii-star-flowers.test.cjs
//
// The star flowers of the cosmic entity's plane against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, watchHooks, enter, ticksUntil, count, of, at, texts, setLevel } = require("./fairytale-ii-harness.cjs");

let core;
before(async () => { await setup(); core = h.core; });
watchHooks(before, after);

const BEDS = new Set(["2071,4839", "2066,4844", "2072,4825", "2067,4839", "2070,4841", "2066,4838", "2065,4842", "2065,4839", "2070,4839", "2065,4844",
  "2068,4837", "2072,4838", "2069,4838", "2067,4843", "2062,4843", "2072,4836", "2070,4838", "2070,4840", "2073,4843", "2069,4839", "2071,4823",
  "2069,4819", "2068,4815", "2072,4823", "2073,4837", "2072,4820"]);
const flowers = (f) => [...core.World.getNpcs()].filter((one) => one?.getOwner?.() === f.player);

test("the star flowers: the first 46 ticks after landing, on the recorded beds, in bloom 58 ticks on (bd5a t8597-8701, e409 t5557-5665)", async (t) => {
  const f = enter(t, { stage: 70, items: ["NUFFS_CERTIFICATE"] });
  f.player.moveTo(new core.Location(2075, 4848, 0));
  const landed = f.tick;
  h.ticks(f, 45);
  assert.equal(flowers(f).length, 0);
  ticksUntil(f, () => flowers(f).length > 0, "the first shoot", 3);
  assert.ok([46, 47].includes(f.tick - landed), `${f.tick - landed}`);
  const [first] = flowers(f), sprouted = f.tick;
  h.ticks(f, 57);
  assert.notEqual(first.getNpcTransformationId(), 1857);
  h.tick(f);
  assert.deepEqual([first.getNpcTransformationId(), f.tick - sprouted], [1857, 58]);
  h.ticks(f, 60);
  const tiles = flowers(f).map((one) => `${one.getLocation().getX()},${one.getLocation().getY()}`);
  assert.ok(tiles.length >= 8 && tiles.length <= 16, `${tiles.length} up`);
  assert.equal(new Set(tiles).size, tiles.length, "one to a tile");
  assert.deepEqual(tiles.filter((tile) => !BEDS.has(tile)), []);
});

test("picking: two clicks in one tick give one flower; a level that runs out on the way gives none", async (t) => {
  const f = enter(t, { place: "stars", stage: 70, at: [2070, 4830, 0], items: ["NUFFS_CERTIFICATE"], levels: { FARMING: 48 } });
  setLevel(f, "FARMING", 48, 49);
  ticksUntil(f, () => flowers(f).some((one) => one.getNpcTransformationId() === 1857), "a bloom", 130);
  const bloom = flowers(f).find((one) => one.getNpcTransformationId() === 1857), spot = bloom.getLocation();
  const from = [[0, -4], [0, 4], [-4, 0], [4, 0]].map(([dx, dy]) => new core.Location(spot.getX() + dx, spot.getY() + dy, 0))
    .find((tile) => !core.RegionManager.blocked(tile, null));
  f.player.setLocation(from.clone());
  setLevel(f, "FARMING", 48, 49);
  const click = { type: "npc_option", index: bloom.getIndex(), clickType: 1 };
  await f.connection.dispatch([click]);
  ticksUntil(f, () => !from.equals(f.player.getLocation()), "the walk starts", 5);
  assert.ok(f.player.getLocation().getDistance(spot) > 1);
  f.player.setAttribute("potions:drain-timer", 25);
  require("../plugins/items/Potions.plugin.js")._test.sendBoostDrainTimer({ player: f.player });
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.FARMING), 48);
  ticksUntil(f, () => texts(f).at(-1)?.includes("Farming level"), "the refusal", 12);
  assert.deepEqual([count(f, "STAR_FLOWER"), texts(f).at(-1)], [0, "You need a Farming level of 49 to pick the star flower."]);
  setLevel(f, "FARMING", 48, 49);
  h.quest().setStage(f.player, 90); // after the quest more than one may be held
  await f.connection.dispatch([click, click]);
  h.ticks(f, 3);
  await f.connection.dispatch([click]);
  h.ticks(f, 3);
  assert.equal(count(f, "STAR_FLOWER"), 1);
});
