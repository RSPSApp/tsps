// The Barbarian Assault bot (plugins/bots/bot-scripts/minigames/BarbarianAssault.BotScripts.js) in the real game: five bots form a team at
// the Outpost, play all ten waves and kill the Penance Queen with the eggs they pass on. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { ROLES } = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");
const Points = require("../plugins/minigames/barbarianassault/Points.BarbarianAssault");

const SCRIPT = "barbarian_assault";
const TEAM = 5;
const WAVES = 10;
const GAME_TICKS = 9000;

before(async () => {
  await boot();
  loadNpcDefinitions();
});

/** A team at the Outpost, one bot for each of these roles. */
async function team(t, roles) {
  const members = [];
  for (const [n, role] of roles.entries()) {
    const s = await scenario(t, { at: [2532 + n, 3570, 0], seed: n + 1 });
    for (const setup of Plan.expandSetup({ script: SCRIPT, params: { role } })) applySetup(s.player, setup, s.core);
    members.push({ s, params: { role } });
  }
  return members;
}

test("five bots fill every role, win the ten waves and are paid for the Queen", async (t) => {
  const members = await team(t, Array(TEAM).fill("any"));
  const bystander = await scenario(t, { at: [2540, 3565, 0], seed: 99 });
  const runs = members.map(({ s, params }) => s.startScript(SCRIPT, params));
  await bystander.run(async (sdk) => { for (;;) await sdk.client.actions.waitForTicks(1); },
    { maxTicks: GAME_TICKS, team: runs, until: () => runs.every(({ status }) => status !== "running") });
  for (const [n, run] of runs.entries()) {
    t.diagnostic(run.logs.map(({ line }) => line).join("; "));
    assert.equal(run.status, "finished", run.error ?? "still playing");
    assert.match(run.logs[0].line, new RegExp(`^Game 1: ${WAVES} waves won`));
    const earned = ROLES.map((role) => Points.points(members[n].s.player, role));
    assert.ok(Math.max(...earned) >= Points.QUEEN_KILL_HONOUR, `earned ${earned}`);
  }
});
