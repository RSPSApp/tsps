// The Castle Wars bot (plugins/bots/bot-scripts/minigames/CastleWars.BotScripts.js) in the real game: both teams join through the portals,
// play the whole twenty minutes in their roles, bring a standard home and are paid their tickets. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");

const SCRIPT = "castle_wars";
const LOBBY = [2440, 3089, 0];
const TICKET = 4067;
/** The two minutes' wait, the game's twenty and some to spare. */
const GAME_TICKS = 2600;
const TEAMS = ["saradomin", "zamorak"];
const ROLES = ["doorman", "guard", "guard", "flag", "flag", "flag", "attacker", "attacker", "attacker", "attacker"];

before(boot);

async function join(t, params, seed) {
  const s = await scenario(t, { at: LOBBY, seed });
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

test("two teams of ten play a whole game, score and are paid", async (t) => {
  const members = [];
  for (const team of TEAMS) for (const role of ROLES) members.push(await join(t, { team, role }, members.length + 1));
  const [first, ...others] = members;
  const team = others.map(({ s, params }) => s.startScript(SCRIPT, params));
  const scores = () => Object.values(first.s.sdk.data.server.bossFight("Castle Wars").scores).map((id) => first.s.sdk.client.read.getVarbit(id));
  let best = 0;
  const run = await first.s.runScript(SCRIPT, first.params, {
    maxTicks: GAME_TICKS, team,
    until: () => {
      best = Math.max(best, ...scores());
      return false;
    },
  });
  t.diagnostic(`${run.status} in ${run.ticks} ticks, best score ${best}; ${run.logs.join("; ")} ${run.error ?? ""}`);
  assert.equal(run.status, "finished", run.error ?? run.why);
  assert.match(run.logs.at(-1), /^Game 1, saradomin's doorman: .*Castle Wars ticket/);
  assert.ok(best >= 1, "nobody brought a standard home");
  const unpaid = members.filter(({ s }) => s.player.getInventory().getAmount(TICKET) === 0).length;
  assert.equal(unpaid, 0, `${unpaid} of ${members.length} were not paid`);
});
