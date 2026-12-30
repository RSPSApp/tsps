// The Trouble Brewing bot (plugins/bots/bot-scripts/minigames/TroubleBrewing.BotScripts.js) in the real game: two of them with the default
// kit join a crew each with Honest Jimmy and play a whole game against each other. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { PIECES_ATTRIBUTE } = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");

const SCRIPT = "trouble_brewing";
const LOBBY = [3812, 3030, 0];
const SEEDS = 3;
/** At least: a game gives four or five, and one less when a brew is late (routes are planned in real time, so no two games run quite alike). */
const BOTTLES = 3;

before(async () => {
  await boot();
  loadNpcDefinitions();
  PluginManager.spawnNpc({ id: 1816, x: 3812, y: 3021, z: 0, wanderRadius: 2 }, "TroubleBrewingBot");
});

async function brewer(t, seed) {
  const s = await scenario(t, { at: LOBBY, seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  return s;
}

for (let seed = 1; seed <= SEEDS; seed++) {
  test(`two crews of one brew a whole game: seed ${seed}`, async (t) => {
    const [first, second] = [await brewer(t, seed), await brewer(t, seed)];
    const other = second.startScript(SCRIPT, { games: 1 });
    const run = await first.runScript(SCRIPT, { games: 1 }, { maxTicks: 3600, team: [other] });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    assert.equal(run.status, "finished", run.error);
    const [, bottles, pieces] = /(\d+) bottles collected, (\d+) pieces/.exec(run.logs.at(-1)) ?? assert.fail(run.logs.at(-1));
    assert.ok(Number(bottles) >= BOTTLES, run.logs.at(-1));
    assert.ok(Number(pieces) >= Number(bottles) * 10);
    assert.equal(first.player.getAttribute(PIECES_ATTRIBUTE), Number(pieces));
    assert.equal(first.player.getInventory().getValidItems().length, 0);
  });
}

test("it drinks its dose before it sets out: the jungle's poison does not take, and Honest Jimmy finds nothing on it", async (t) => {
  const bot = await brewer(t, 1);
  const { player } = bot;
  assert.equal(player.getInventory().getValidItems().length, 1);
  const immune = () => player.getCombat().getPoisonImmunityTimer().secondsRemaining();
  await bot.runScript(SCRIPT, { games: 1 }, { maxTicks: 60, until: () => player.getInventory().getValidItems().length === 0 && immune() > 0 });
  assert.ok(immune() > 300, `${immune()} seconds immune`);
  assert.equal(player.getInventory().getValidItems().length, 0, "the vial is gone too");
});
