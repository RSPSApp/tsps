// The TzHaar Fight Pit bot (plugins/bots/bot-scripts/minigames/TzhaarFightPit.BotScripts.js) in the real pit: several bots, each on its own
// script with the kit the default plan draws, fight until one is left, round after round. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "tzhaar_fight_pit";
const SEEDS = 4;
const ROUNDS = 3;
const SHARKS = 400;
const OUTSIDE = [2399, 5178, 0];
const MAX_TICKS = 6000;

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(boot);

/** A bot at the pit's door with the kit its plan draws. */
async function fighter(t, { seed, tier }) {
  const s = await scenario(t, { at: OUTSIDE, seed });
  let drawn = {};
  for (const { pvpKit, ...rest } of Plan.expandSetup({ script: SCRIPT, params: { tier } })) {
    if (pvpKit) {
      const { setup, params } = Plan.rollKit(pvpKit);
      applySetup(s.player, setup, s.core);
      drawn = params;
    }
    applySetup(s.player, rest, s.core);
  }
  return { s, drawn };
}

// A test a seed: a scenario's players leave the world with its test, and must not stand in the next one's pit.
for (let seed = 1; seed <= SEEDS; seed++) {
  test(`three bots fight ${ROUNDS} rounds, each won by one of them for TokKul: seed ${seed}`, async (t) => {
    const all = [];
    for (const tier of ["intermediate", "intermediate", "veteran"]) all.push(await fighter(t, { seed, tier }));
    const [first, ...others] = all;
    const params = ({ drawn }) => ({ rounds: 0, ...drawn });
    const team = others.map((other) => other.s.startScript(SCRIPT, params(other)));
    const won = all.map(() => 0);
    const { state } = require("../plugins/minigames/TzhaarFightPits.plugin")._test;
    let fighting = false;
    const run = await first.s.runScript(SCRIPT, params(first), { maxTicks: MAX_TICKS, team, until: () => {
      if (fighting && state.phase !== "active") {
        const winner = all.findIndex(({ s }) => s.player.getDisplayName() === state.champion);
        if (winner >= 0) won[winner]++;
      }
      fighting = state.phase === "active";
      const paid = all.reduce((sum, { s }) => sum + s.player.getInventory().getAmount(s.core.ItemIdentifiers.TOKKUL), 0);
      return won.reduce((a, b) => a + b, 0) >= ROUNDS && paid > 0;
    } });
    const tokkul = all.map(({ s }) => s.player.getInventory().getAmount(s.core.ItemIdentifiers.TOKKUL));
    const sharks = all.map(({ s }) => s.player.getBank(0).getAmount(s.core.ItemIdentifiers.SHARK));
    t.diagnostic(`seed ${seed}: ${run.ticks} ticks, won ${won}, TokKul ${tokkul}, sharks left in the bank ${sharks}`);
    assert.equal(run.reached, true, run.why);
    assert.ok(sharks.some((left) => left < SHARKS), "none of them fetched food between rounds");
  });
}
