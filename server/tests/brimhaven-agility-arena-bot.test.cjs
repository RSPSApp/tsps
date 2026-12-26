// The Brimhaven Agility Arena bot (plugins/bots/bot-scripts/minigames/BrimhavenAgilityArena.BotScripts.js) in the real arena: the fee, the
// ladder, the obstacles between the pillars and the tickets. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { _test: { pillarAt, route } } = require("../plugins/bots/bot-scripts/minigames/BrimhavenAgilityArena.BotScripts");

const SCRIPT = "brimhaven_agility_arena";
const SEEDS = 5;
const TICKETS = 5;
/** Arrows it may be too late for in a visit. */
const MISSED = 2;
let facts;

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  for (const [x, y] of [[2752, 3136], [2752, 9536], [2752, 9600]]) RegionManager.loadMapFiles(x, y);
  // The saw blades take their places from the map, as at the server's start: only now is it there.
  require("../plugins/minigames/brimhavenagilityarena/Area.BrimhavenAgilityArena").startBlades();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { id, x, y } = require("../data/definitions/npc-spawns.json").find(({ name }) => name === "Cap'n Izzy No-Beard");
  PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 }, "BrimhavenBot");
  facts = require("../plugins/player-sdk/data/server.json").bossFights["Brimhaven Agility Arena"];
});

async function visit(t, { seed, tickets = TICKETS, agility } = {}) {
  const s = await scenario(t, { at: [2808, 3191, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  if (agility) applySetup(s.player, { skills: { agility } }, s.core);
  let least = 99;
  const run = await s.runScript(SCRIPT, { tickets }, { maxTicks: 2500, until: () => { least = Math.min(least, s.player.getHitpoints()); return false; } });
  const arrows = Number(/arrow (\d+)$/.exec(run.logs.at(-1) ?? "")?.[1] ?? Infinity);
  return { run, arrows, least };
}

test(`it pays, climbs down and wins ${TICKETS} tickets, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, arrows, least } = await visit(t, { seed });
    t.diagnostic(`seed ${seed}: ${run.logs.length} tickets of ${arrows} arrows in ${run.ticks} ticks, never under ${least} hitpoints`);
    assert.equal(run.status, "finished", `${run.error} ${run.logs.join("; ")}`);
    assert.equal(run.logs.length, TICKETS);
    assert.ok(arrows <= TICKETS + MISSED, `${arrows} arrows for ${TICKETS} tickets`);
    assert.ok(least > 0);
  }
});

test("a beginner gets round by the obstacles without a level", async (t) => {
  const { run, arrows } = await visit(t, { seed: 1, tickets: 3, agility: 1 });
  t.diagnostic(`level 1: ${run.logs.length} tickets of ${arrows} arrows in ${run.ticks} ticks`);
  assert.equal(run.status, "finished", `${run.error} ${run.logs.join("; ")}`);
});

test("every pillar is reached from every other, by nothing above the level", () => {
  assert.equal(facts.gaps.length, 40);
  const { size } = facts.grid;
  for (const level of [20, 40]) {
    for (let from = 0; from < size * size; from++) for (let to = 0; to < size * size; to++) {
      const way = route(facts, level, [from % size, Math.floor(from / size)], [to % size, Math.floor(to / size)]);
      assert.ok(way, `${from} to ${to} at ${level}`);
      assert.ok(way.every(({ gap }) => gap.level <= level));
    }
  }
});

test("a tile belongs to the nearest pillar", () => {
  const { grid } = facts;
  assert.deepEqual(pillarAt({ x: grid.x, y: grid.y }, grid), [0, 0]);
  assert.deepEqual(pillarAt({ x: grid.x + 9, y: grid.y + 2 }, grid), [1, 0]);
  assert.deepEqual(pillarAt({ x: grid.x + 44, y: grid.y + 44 }, grid), [4, 4]);
});
