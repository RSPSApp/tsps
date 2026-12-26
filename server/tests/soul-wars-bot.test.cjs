// The Soul Wars bot (plugins/bots/bot-scripts/minigames/SoulWars.BotScripts.js) in the real game: twenty of them pass the barrier, play a
// whole match in the arena and are paid Zeal. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");

const SCRIPT = "soul_wars";
const LOBBY = [2206, 2858, 0];
const PLAYERS = 20;
/** The wait for a game, the game's fifteen minutes and some to spare. */
const MATCH_TICKS = 2200;
/** Of twenty: the inactivity bar puts a few out, as it does players. */
const PAID = 15;

before(async () => {
  await boot();
  loadNpcDefinitions();
});

async function join(t, seed) {
  const s = await scenario(t, { at: LOBBY, seed });
  let params = {};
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

test("twenty play a whole match and are paid Zeal", async (t) => {
  const members = [];
  for (let n = 1; n <= PLAYERS; n++) members.push(await join(t, n));
  const [first, ...others] = members;
  const team = others.map(({ s, params }) => s.startScript(SCRIPT, params));
  const strength = () => ["blue", "red"].map((side) => Number.parseInt(first.s.sdk.client.read.getWidgetText(first.s.sdk.data.cache.component(`soul_wars_game:${side}_strength`)), 10));
  let weakest = 100;
  const run = await first.s.runScript(SCRIPT, first.params, {
    maxTicks: MATCH_TICKS, team,
    until: () => {
      weakest = Math.min(weakest, ...strength().filter(Number.isFinite));
      return false;
    },
  });
  const paid = members.filter(({ s }) => (s.player.getAttribute("soul-wars:zeal") ?? 0) > 0).length;
  t.diagnostic(`${run.status} in ${run.ticks} ticks, ${paid} paid, an avatar down to ${weakest}% strength; ${run.logs.join("; ")} ${run.error ?? ""}`);
  assert.equal(run.status, "finished", run.error ?? run.why);
  assert.match(run.logs.at(-1), /^Game 1, (blue|red) team: .*(victorious|draw).* You earned \d+ Zeal/);
  assert.ok(paid >= PAID, `${paid} of ${PLAYERS} were paid`);
  assert.ok(weakest < 100, "nobody charged the obelisk");
});
