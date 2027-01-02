// The Last Man Standing bot (plugins/bots/bot-scripts/minigames/LastManStanding.BotScripts.js) in the real game: bots talk to Lisa, wait,
// and play a whole game down to the last one, casual with four and competitive with twenty-four. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { ATTRIBUTES, POINTS_ATTRIBUTE } = require("../plugins/minigames/lms/Common.LastManStanding");
const { modes, foyer, host } = require("../plugins/player-sdk/data/server.json").bossFights["Last Man Standing"];

const SCRIPT = "last_man_standing";
/** West of the lobby, so that the bots walk into it. */
const OUTSIDE = [3133, 3635, 0];
/** Lisa's talk, Casual's minute before its game, the countdown in it, the game's twenty minutes and the results. */
const GAME_TICKS = 2300;
/** The rank and points lines come after the game. */
const RESULT_TICKS = 10;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const [x0, y0, x1, y1] = foyer;
  const lisa = require("../data/definitions/npc-spawns.json").find((npc) => npc.name === host && npc.x >= x0 && npc.x <= x1 && npc.y >= y0 && npc.y <= y1);
  PluginManager.spawnNpc({ id: lisa.id, x: lisa.x, y: lisa.y, z: 0, wanderRadius: 0 }, "LastManStandingBot");
});

async function wholeGame(t, mode) {
  const members = [];
  for (let n = 1; n <= modes[mode].players; n++) {
    const s = await scenario(t, { at: OUTSIDE, seed: n });
    for (const setup of Plan.expandSetup({ script: SCRIPT, params: { mode } })) applySetup(s.player, setup, s.core);
    members.push(s);
  }
  const [first, ...others] = members;
  const team = others.map((s) => s.startScript(SCRIPT, { mode }));
  const tally = (name) => members.map((s) => Number(s.player.getAttribute(ATTRIBUTES[name])) || 0);
  // The first queues again, so the run goes on after its own game, until everyone's is over.
  let after = 0;
  const run = await first.runScript(SCRIPT, { mode, again: true }, {
    maxTicks: GAME_TICKS, team, until: () => tally("games").every((games) => games > 0) && ++after > RESULT_TICKS,
  });
  t.diagnostic(`${run.ticks} ticks, wins ${tally("wins").join("")}, kills ${tally("kills").join("")}; ${run.logs.join("; ")} ${run.error ?? ""}`);
  return { members, tally, run };
}

test("four play a casual game to the last one standing", async (t) => {
  const { tally, run } = await wholeGame(t, "casual");
  assert.deepEqual(tally("games"), [1, 1, 1, 1], run.error ?? run.why);
  assert.equal(tally("wins").reduce((a, b) => a + b), 1, "one of them won");
  assert.match(run.logs[0], /^Game 1: (You are victorious!|out with \d \/ 4 left), \d kills/);
});

test("twenty-four play a competitive game: one wins, most fall to each other, and the best are paid points", async (t) => {
  const { members, tally, run } = await wholeGame(t, "competitive");
  assert.ok(tally("games").every((games) => games === 1), run.error ?? run.why);
  assert.equal(tally("wins").reduce((a, b) => a + b), 1, "one of them won");
  const kills = tally("kills").reduce((a, b) => a + b);
  assert.ok(kills >= members.length / 2, `${kills} of ${members.length - 1} fell to another player`);
  const paid = members.filter((s) => (s.player.getAttribute(POINTS_ATTRIBUTE) ?? 0) > 0).length;
  t.diagnostic(`${paid} were paid points`);
  assert.ok(paid >= 5, `${paid} were paid points`);
});
