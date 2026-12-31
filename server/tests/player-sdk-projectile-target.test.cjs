// What a client is told besides where things are: who a projectile flies at (MAP_PROJANIM's lock-on: index + 1, negative for a player) and
// the tile an NPC was turned to.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");

test("a projectile names the player or NPC it is locked on to, and one at a tile nobody", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { read } = bot.sdk.client;
  const { player } = bot;
  const { Location } = bot.core;
  const from = new Location(3220, 3218, 0);
  const send = (lockon) => player.getPacketSender().sendProjectile(from, player.getLocation(), 0, 60, 1000, 43, 31, lockon, 20);
  read.getProjectiles(); // the mirror listens from the first read
  await bot.ticks(1);
  const since = read.tick();
  for (const lockon of [{ isPlayer: () => true, getIndex: () => 6 }, { isPlayer: () => false, getIndex: () => 6 }, -7, 7, null]) send(lockon);
  const seen = read.getProjectiles({ sinceTick: since }).filter(({ id }) => id === 1000).map(({ target }) => target);
  const [player6, npc6] = [{ index: 6, player: true }, { index: 6, player: false }];
  assert.deepEqual(seen, [player6, npc6, player6, npc6, null]);
});

test("an NPC turned to a tile is read as facing it", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { Location } = bot.core;
  const { PluginManager } = bot.core;
  loadNpcDefinitions();
  bot.sdk.client.read.getNearbyNpcs(); // the mirror listens from the first read
  await bot.ticks(1);
  const npc = PluginManager.spawnNpc({ id: 3010, x: 3224, y: 3218, z: 0, wanderRadius: 0 }, "FacingTest");
  await bot.ticks(3);
  npc.setPositionToFace(new Location(3224, 3230, 0));
  await bot.ticks(2);
  const shown = bot.sdk.client.read.getNearbyNpcs({ radius: 10 }).find(({ index }) => index === npc.getIndex());
  assert.deepEqual({ ...shown.facing }, { x: 3224, y: 3230 });
});
