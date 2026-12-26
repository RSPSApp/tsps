// The Bounty Hunter bot (plugins/bots/bot-scripts/minigames/BountyHunter.BotScripts.js) in the real crater: six of every combat band of
// the shipped plan come in through the portal at Ferox Enclave, pay the coffer, take a gate and hunt their targets, who pay points. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { portal, fort } = require("../plugins/player-sdk/data/server.json").bossFights["Bounty Hunter"];

const SCRIPT = "bounty_hunter";
/** Of each of the shipped plan's rows (a combat band each), which bring in up to twelve. */
const PER_BAND = 6;
const BANDS = require("../plugins/bots/plans/bounty-hunter.json").rows.map(({ params }) => params);
const HUNTERS = PER_BAND * BANDS.length;
const VISIT_TICKS = 1200;
/** A target kill pays this; hunters short of food may leave by a gate, and then their pair pays nobody. */
const POINTS = 2;
const PAID_KILLS = 1;
/** Who may still be hunting when the visit counts as over. */
const STILL_IN = BANDS.length;

before(async () => {
  await boot();
  loadNpcDefinitions();
});

async function hunter(t, seed, band) {
  const s = await scenario(t, { at: [portal.outside[0] - 7, portal.outside[1], 0], seed });
  let params = { ...band };
  for (const { pvpKit, ...rest } of Plan.expandSetup({ script: SCRIPT, params })) {
    if (pvpKit) {
      const drawn = Plan.rollKit(pvpKit);
      applySetup(s.player, drawn.setup, s.core);
      params = { ...params, ...drawn.params };
    }
    applySetup(s.player, rest, s.core);
  }
  return { s, params };
}

test("hunters of every combat band enter the crater, kill their targets for points, and come out by a gate or a death", async (t) => {
  const hunters = [];
  for (let n = 1; n <= HUNTERS; n++) hunters.push(await hunter(t, n, BANDS[n % BANDS.length]));
  const entered = new Set();
  const inCrater = ({ s }) => {
    const [x0, y0, x1, y1] = fort;
    const at = s.player.getLocation();
    return at.getY() > 3900 && !(at.getX() >= x0 && at.getX() <= x1 && at.getY() >= y0 && at.getY() <= y1);
  };
  const tally = (name) => hunters.reduce((sum, { s }) => sum + (Number(s.player.getAttribute(`bounty-hunter:${name}`)) || 0), 0);
  const team = hunters.map(({ s, params }) => s.startScript(SCRIPT, params));
  // A bystander at the portal carries the run: each hunter's own ends as it comes out.
  const bystander = await scenario(t, { at: [...portal.outside, 0], seed: HUNTERS + 1 });
  let left = 0;
  const run = await bystander.run(async (sdk) => { for (;;) await sdk.client.actions.waitForTicks(1); }, {
    maxTicks: VISIT_TICKS, team,
    until: () => {
      for (const one of hunters) if (inCrater(one)) entered.add(one);
      left = hunters.filter(inCrater).length;
      return entered.size === HUNTERS && left <= STILL_IN;
    },
  });
  t.diagnostic(`${run.status} in ${run.ticks} ticks: ${tally("target-kills")} targets and ${tally("rogue-kills")} rogue kills, ${tally("points")} points, ${left} still in; ${team.flatMap((each) => each.logs.map((line) => line.text ?? line)).join("; ")} ${run.error ?? ""}`);
  assert.equal(entered.size, HUNTERS, run.error ?? run.why);
  assert.ok(left <= STILL_IN, `${left} are still in the crater`);
  assert.ok(tally("target-kills") >= PAID_KILLS, `${tally("target-kills")} targets killed`);
  assert.equal(tally("points"), POINTS * tally("target-kills"), "two points a target");
});
