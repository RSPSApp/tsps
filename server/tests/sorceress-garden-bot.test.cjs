// The Sorceress's Garden bot (plugins/bots/bot-scripts/minigames/SorceresssGarden.BotScripts.js) in the real gardens: past the walking
// elementals to the fruit and with the juice to Osman, and the planner it does it with. The kit is the default plan's. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { eyesOf, lapOf, phaseOf, unseenWay } = require("../plugins/bots/bot-scripts/minigames/Patrols.BotScripts");

const SCRIPT = "sorceress_s_garden";
const SEEDS = 5;
const SPAWNS = require("../data/definitions/npc-spawns.json");

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { SEASONS } = require("../plugins/minigames/sorceressgarden/Gardens.SorceresssGarden");
  for (const x of [2880, 2944]) for (const y of [5440, 5504]) RegionManager.loadMapFiles(x, y);
  const there = new Set([...Object.values(SEASONS).flatMap(({ elementals }) => elementals), 1808, 4275, 6165]);
  for (const { id, x, y, level = 0 } of SPAWNS.filter((spawn) => there.has(spawn.id))) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius: 0 }, "GardenBot");
});

async function trip(t, { seed, params = {}, maxTicks = 4000 }) {
  const s = await scenario(t, { at: [3318, 3144, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  const before = s.player.getSkillManager().getExperience(s.core.Skill.THIEVING);
  const run = await s.runScript(SCRIPT, { trips: 1, ...params }, { maxTicks });
  return { run, xp: s.player.getSkillManager().getExperience(s.core.Skill.THIEVING) - before };
}

test(`five glasses of summer juice go to Osman and no elemental sees it, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, xp } = await trip(t, { seed });
    t.diagnostic(`seed ${seed}: ${xp} xp in ${run.ticks} ticks; ${run.logs.join("; ")}`);
    assert.equal(run.status, "finished", `${run.error ?? ""} ${run.logs.join("\n")}`);
    assert.match(run.logs.at(-1), /5 glasses of Summer sq'irkjuice, 10 picked, seen 0 times/);
    assert.ok(xp >= 15000, `${xp} xp`);
  }
});

for (const garden of ["winter", "spring", "autumn"]) {
  test(`the ${garden} garden is picked unseen too`, async (t) => {
    const { run } = await trip(t, { seed: 1, params: { garden } });
    t.diagnostic(`${run.ticks} ticks; ${run.logs.join("; ")}`);
    assert.equal(run.status, "finished", run.error);
    assert.match(run.logs.at(-1), /seen 0 times/);
  });
}

test("a round is told tile by tile, and a guard's place on it by the step it took", () => {
  const lap = lapOf([[0, 0], [2, 0]]);
  assert.deepEqual(lap, [[0, 0], [1, 0], [2, 0], [1, 0]]);
  assert.equal(phaseOf(lap, { x: 1, y: 0 }, { x: 0, y: 0 }), 1);
  assert.equal(phaseOf(lap, { x: 1, y: 0 }, { x: 2, y: 0 }), 3);
  assert.equal(phaseOf(lap, { x: 1, y: 0 }, null), -1);
});

test("the way waits for the guard to turn, and there is none past one that never does", () => {
  const row = (length) => Object.fromEntries(Array.from({ length }, (_, x) => [`${x},0`, [x - 1, x + 1].filter((to) => to >= 0 && to < length).map((to) => ({ x: to, y: 0 }))]));
  const walk = { ...row(6), "3,1": [{ x: 3, y: 0 }] };
  walk["3,0"].push({ x: 3, y: 1 });
  const guard = (corners, phase) => ({ eyes: eyesOf(lapOf(corners), 1, () => true), phase });
  const free = unseenWay({ from: { x: 0, y: 0 }, goals: [{ x: 5, y: 0 }], walk, guards: [], run: false });
  assert.equal(free.length, 6);
  const crossing = unseenWay({ from: { x: 0, y: 0 }, goals: [{ x: 5, y: 0 }], walk, guards: [guard([[3, -4], [3, 4]], 2)], run: false });
  assert.ok(crossing.length > 6);
  assert.equal(unseenWay({ from: { x: 0, y: 0 }, goals: [{ x: 5, y: 0 }], walk, guards: [guard([[3, 0], [3, 1]], 0)], run: false, horizon: 40 }), null);
});
