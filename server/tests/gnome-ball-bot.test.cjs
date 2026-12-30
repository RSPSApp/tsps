// The Gnome Ball bot (plugins/bots/bot-scripts/minigames/GnomeBall.BotScripts.js) on the real pitch, against its ballers. The kit is the one the
// default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "gnome_ball";
const OUTSIDE_THE_STRONGHOLD = [2461, 3370, 0];
const SEEDS = 5;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  for (const { id, name, x, y, level = 0, wanderRadius = 5 } of spawns) if (/^Gnome (baller|winger|ball referee)$|^Femi$/.test(name)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "GnomeBallBot");
});

async function play(t, { seed = 1, setup, params, maxTicks = 4000 }) {
  const s = await scenario(t, { at: OUTSIDE_THE_STRONGHOLD, seed });
  if (setup) applySetup(s.player, setup, s.core);
  else for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  const xp = s.player.getSkillManager().getExperience(s.core.Skill.RANGED);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  const gained = Math.round(s.player.getSkillManager().getExperience(s.core.Skill.RANGED) - xp);
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${gained} ranged xp ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, gained };
}

test(`it wins two games, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, gained } = await play(t, { seed, params: { games: 2 } });
    assert.equal(run.status, "finished", run.error);
    // 4, 5, 6 and 7 for the first goals of a game, 30 for the one that wins it.
    assert.equal(gained, 2 * 52);
  }
});

test("a beginner wins too, with more shots, and takes off the sword it came with", async (t) => {
  const { run, gained } = await play(t, { setup: { equipment: ["Bronze scimitar"] }, params: { games: 1 }, maxTicks: 8000 });
  assert.equal(run.status, "finished", run.error);
  assert.equal(gained, 52);
});
