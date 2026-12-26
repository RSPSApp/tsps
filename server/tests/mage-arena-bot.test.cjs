// The Mage Arena bot (plugins/bots/bot-scripts/minigames/MageArena.BotScripts.js) in the real arena: Kolodion's talk, his five forms, the pool,
// the statue and the Chamber guardian. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "mage_arena";
const SEEDS = 10;
const LEAST = 8;
const WELL = 0.8;

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  for (const [x, y] of [[2496, 4672], [2560, 4672], [3072, 3904], [3072, 3968]]) RegionManager.loadMapFiles(x, y);
  // The people downstairs and, in the arena, the battle mages who join in.
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const near = ({ x, y, level = 0 }) => level === 0 && ((x >= 2490 && x <= 2560 && y >= 4670 && y <= 4735) || (x >= 3085 && x <= 3120 && y >= 3918 && y <= 3950));
  for (const { id, x, y, wanderRadius = 0 } of require("../data/definitions/npc-spawns.json").filter(near)) PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius }, "MageArenaBot");
});

async function play(t, { seed, god = "saradomin", skills } = {}) {
  const s = await scenario(t, { at: [2541, 4714, 0], seed, spawns: true });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  if (skills) applySetup(s.player, { skills }, s.core);
  let died = false;
  const run = await s.runScript(SCRIPT, { god }, { maxTicks: 2500, until: () => { died ||= s.player.getHitpoints() <= 0; return died; } });
  const owns = s.sdk.client.read.getInventory().map(({ name }) => name);
  // Left alone afterwards it lives: no poison, no wounds.
  const well = s.sdk.client.read.getVarp(s.sdk.data.cache.varp("poison")) <= 0 && s.player.getHitpoints() >= s.sdk.client.read.getPlayer().maxHitpoints * WELL;
  return { run, died, well, owns, food: owns.filter((name) => name === "Shark").length };
}

test(`Kolodion's five forms, the cape and the staff on at least ${LEAST} of ${SEEDS} seeds`, async (t) => {
  let won = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, died, well, owns, food } = await play(t, { seed });
    const done = run.status === "finished" && well && owns.includes("Saradomin cape") && owns.includes("Saradomin staff");
    won += Number(done);
    t.diagnostic(`seed ${seed}: ${done ? "done" : died ? "died" : run.error ?? run.status} in ${run.ticks} ticks, ${food} sharks left; ${run.logs.join("; ")}`);
  }
  assert.ok(won >= LEAST, `${won} of ${SEEDS}`);
});

test("each god's cape comes with that god's staff", async (t) => {
  for (const god of ["Guthix", "Zamorak"]) {
    const { run, owns } = await play(t, { seed: 1, god: god.toLowerCase() });
    assert.equal(run.status, "finished", `${run.error} ${run.logs.join("; ")}`);
    assert.ok(owns.includes(`${god} cape`) && owns.includes(`${god} staff`), owns.join(", "));
  }
});

test("without the Magic he asks for it does not start", async (t) => {
  const { run } = await play(t, { seed: 1, skills: { magic: 59 } });
  assert.equal(run.status, "finished", run.error);
  assert.deepEqual(run.logs, ["Kolodion asks for 60 magic"]);
});
