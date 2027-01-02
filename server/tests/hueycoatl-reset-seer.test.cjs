// Run after `yarn build`: node --test tests/hueycoatl-reset-seer.test.cjs
// The public fight, every plugin loaded, a real player, ticked by World.process(): after a reset the seer gets
// past a player who stays on the tile they were knocked to, the first of her run (live runs through: rsprox 3399).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { GameConstants } = require("../dist/game/GameConstants");
const Shared = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
const Fight = require("../plugins/bosses/hueycoatl/Fight.Hueycoatl");

before(async () => {
  GameConstants.PROCESS_NPCS_BY_ACTIVE_REGIONS = false;
  await world.start([[1512, 3280], [1528, 3280], [1512, 3264], [1528, 3264], [1512, 3296]]);
});
after(() => world.stop());

test("a player who stays where they landed does not stop the seer's run", (t) => {
  const session = [...Shared.sessions].find((it) => !it.isPrivate());
  const player = world.player(t, [1512, 3284]);
  world.tick(2);
  Fight.reset(session);
  const at = (entity) => [entity.getLocation().getX(), entity.getLocation().getY()];
  assert.deepEqual(at(player), [...Shared.KNOCKBACK_TILES[0]], "knocked down onto the first tile of her run");
  world.tick(5);
  assert.deepEqual(at(session.fight.seer), [1530, 3280], "at +5 she is still in the first column, as in all eight recorded resets");
  world.tick(7);
  assert.deepEqual(at(player), [...Shared.KNOCKBACK_TILES[0]], "and still standing there");
  assert.deepEqual(at(session.fight.seer), [1527, 3276], "she has run through to her body-phase tile");
});
