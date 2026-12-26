// The Guardians of the Rift bot (plugins/bots/bot-scripts/minigames/GuardiansOfTheRift.BotScripts.js) in the real game: with the default kit
// a team of four closes the rift and searches the Rewards Guardian; one alone plays a whole game. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Game = require("../plugins/minigames/guardiansoftherift/Game.GuardiansOfTheRift");
const Records = require("../plugins/minigames/guardiansoftherift/Records.GuardiansOfTheRift");
const Shared = require("../plugins/minigames/guardiansoftherift/Shared.GuardiansOfTheRift");

const SCRIPT = "guardians_of_the_rift";
const TEAM = 4;
const SEEDS = 3;
/** Wiki: rewards come from this much energy on. */
const REWARD_ENERGY = 300;

before(async () => {
  await boot();
  loadNpcDefinitions();
  PluginManager.spawnNpc({ id: 11403, x: 3613, y: 9501, z: 0, wanderRadius: 0 }, "GuardiansOfTheRiftBot");
  Game.start();
});

async function guard(t, seed, place = 0) {
  const s = await scenario(t, { at: [3613 + place, 9480, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  return s;
}

const energyIn = (line) => {
  const [, elemental, catalytic] = /(\d+) elemental and (\d+) catalytic/.exec(line ?? "") ?? assert.fail(`no game in the log: ${line}`);
  return Number(elemental) + Number(catalytic);
};

for (let seed = 1; seed <= SEEDS; seed++) {
  test(`a team of ${TEAM} closes the rift and is rewarded: seed ${seed}`, async (t) => {
    const team = [];
    for (let place = 0; place < TEAM; place++) team.push(await guard(t, seed * 10 + place, place));
    const [first, ...others] = team;
    const run = await first.runScript(SCRIPT, { games: 1 }, { maxTicks: 1800, team: others.map((s) => s.startScript(SCRIPT, { games: 1 })) });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    assert.equal(run.status, "finished", run.error);
    assert.match(run.logs[0], /the rift is closed/);
    assert.ok(energyIn(run.logs[0]) >= REWARD_ENERGY, run.logs[0]);
    assert.match(run.logs[1] ?? "", /^Rewards: /);
  });
}

test("a pack full of rewards goes to the bank before the next game", async (t) => {
  const s = await guard(t, 1);
  const OWED = 15;
  const kit = s.player.getInventory().getFreeSlots();
  Records.setPoints(s.player, OWED, OWED);
  let fullest = kit;
  const run = await s.runScript(SCRIPT, { games: 0 }, {
    maxTicks: 500,
    until: ({ client: { read } }) => {
      fullest = Math.min(fullest, s.player.getInventory().getFreeSlots());
      return read.getPlayer().y > Shared.BARRIER.y;
    },
  });
  assert.ok(run.reached, run.why);
  assert.equal(Records.points(s.player).elemental, 0, "it took all it was owed");
  assert.ok(fullest < kit - 4, "the rewards filled its pack");
  assert.equal(s.player.getInventory().getFreeSlots(), kit, "it went in with its kit alone");
});

test("one alone plays a whole game, won or lost, and earns energy for it", async (t) => {
  const s = await guard(t, 1);
  const run = await s.runScript(SCRIPT, { games: 1 }, { maxTicks: 1800 });
  t.diagnostic(`alone: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
  assert.equal(run.status, "finished", run.error);
  assert.ok(energyIn(run.logs[0]) >= REWARD_ENERGY, run.logs[0]);
});
