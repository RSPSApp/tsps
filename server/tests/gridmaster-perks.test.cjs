// Run after `yarn build`: node --test tests/gridmaster-perks.test.cjs
// Grid Master's perks apply the league relic effects of the same names.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");
const GridCommon = require("../plugins/modes/gridmaster/Common.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const Relics = require("../plugins/modes/leaguerelics/Common.LeagueRelics");

const handlers = new Map();
const api = {
  core: { CacheDefinitions },
  getPluginConfig: (key, fallback) => (key === "GridMaster:enabled" ? true : fallback),
  setWorldProfile: () => {},
  onCustomEvent: (name, handler) => handlers.set(name, handler),
  emitCustomEvent: (name, payload) => handlers.get(name)?.(payload),
};

let grid;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GridCommon.init(api);
  Relics.init(api);
  api.onCustomEvent("gridmaster:relics", Grid.relicsQuery);
  grid = Data.load(CacheDefinitions);
});

/** A Grid Master character that has claimed the rewards of these names. */
function claimed(...names) {
  const slots = {};
  for (const name of names) {
    const slot = grid.slots.findIndex((rewards, index) => !(index in slots) && rewards.some((reward) => reward.name === name));
    assert.notEqual(slot, -1, name);
    slots[slot] = grid.slots[slot].findIndex((reward) => reward.name === name) + 1;
  }
  return { isPlayer: () => true, getProfile: () => "gridmaster", getAttribute: (key) => (key === Grid.STATE_ATTRIBUTE ? { claimed: slots, progress: {} } : undefined) };
}

/** Perks with no league relic effect to take: docs/gridmaster.md lists them as not built. */
const NOT_BUILT = ["bottomless-brew", "exposure", "guardian", "minimum-potential", "rune-saviour", "spiky-aura"];

test("every perk reward is a league relic's effect, but those listed as not built", () => {
  const effects = Object.values(Relics.data.effects).flatMap((effect) => [effect?.key, ...(effect?.aliases ?? [])]);
  const perks = [...new Set(grid.slots.flat().filter((reward) => reward.relic).map((reward) => Grid.relicKey(reward.name)))];
  assert.equal(perks.length, 23);
  assert.deepEqual(perks.filter((key) => !effects.includes(key)).sort(), NOT_BUILT);
});

test("a claimed perk's effect is on, whichever league lists it; others are off", () => {
  const player = claimed("Golden God", "Farmer's Fortune");
  const effect = (name) => Relics.data.effects[name];
  assert.equal(Relics.effectActive(player, effect("goldenGod")), true);
  assert.equal(Relics.effectActive(player, effect("farmersFortune")), true, "Trailblazer Reloaded's");
  assert.equal(Relics.effectActive(player, effect("dodgyDeals")), false);
  assert.equal(Relics.hasRelic(player, "golden-god"), true);
  assert.equal(Relics.effectLeague(player), 5);
});

test("before claiming, and for a main character, no perk applies", () => {
  const fresh = claimed();
  assert.equal(Relics.effectActive(fresh, Relics.data.effects.goldenGod), false);
  const main = { isPlayer: () => true, getProfile: () => "main", getAttribute: () => undefined };
  assert.equal(Relics.gridPerks(main), null);
  assert.equal(Relics.effectLeague(main), null);
});

test("the perks that hand out items name them in their relic", () => {
  for (const [key, count] of [["power-miner", 1], ["lumberjack", 1], ["animal-wrangler", 1], ["bank-heist", 1], ["total-recall", 1], ["grimoire", 1], ["friendly-forager", 1], ["fairys-flight", 1], ["bankers-note", 1]]) {
    const relic = Relics.catalog(5).tiers.flatMap((tier) => tier.relics).find((entry) => entry.key === key);
    assert.equal(relic?.grants?.length, count, key);
  }
});
