// The Rat Pits bot (plugins/bots/bot-scripts/minigames/RatPits.BotScripts.js) in the real pit: two of them, each on its own script and with
// its default kit, walk down from Keldagrim, challenge each other, bet and let their cats hunt. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");

const SCRIPT = "rat_pits";
const KELDAGRIM = [2911, 10176, 0];
const SEEDS = 5;

before(() => boot());

async function owner(t, seed) {
  const s = await scenario(t, { at: KELDAGRIM, seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  return s;
}
const coins = (s) => s.player.getInventory().getAmount(995);

for (let seed = 1; seed <= SEEDS; seed++) {
  test(`two bots play two matches out: seed ${seed}`, async (t) => {
    const [first, second] = [await owner(t, seed), await owner(t, seed)];
    const [before, all] = [coins(first), coins(first) + coins(second)];
    const other = second.startScript(SCRIPT, { matches: 2 });
    const run = await first.runScript(SCRIPT, { matches: 2 }, { maxTicks: 3000, team: [other] });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    assert.equal(run.status, "finished", run.error);
    const matches = run.logs.filter((line) => line.startsWith("Match "));
    assert.equal(matches.length, 2);
    const balance = matches.reduce((sum, line) => sum + (line.includes(": won") ? 100 : line.includes(": lost") ? -100 : 0), 0);
    assert.equal(coins(first) - before, balance, "it was paid what it won");
    assert.equal(coins(first) + coins(second), all);
  });
}

for (const [offer, highestBet, agreed] of [[500, 1000, 500], [1500, 300, 300]]) {
  test(`one offers ${offer} and the other goes up to ${highestBet}: they play for ${agreed}`, async (t) => {
    const [first, second] = [await owner(t, 7), await owner(t, 7)];
    const other = second.startScript(SCRIPT, { matches: 1, highestBet });
    const run = await first.runScript(SCRIPT, { matches: 1, bet: offer }, { maxTicks: 1500, team: [other] });
    assert.equal(run.status, "finished", run.error);
    assert.match(run.logs[0], new RegExp(`for ${agreed} coins$`));
  });
}

test("with the last match's score still on screen it raises its bet once a tick, not past its highest", async () => {
  const { ratPits } = require("../plugins/bots/bot-scripts/minigames/RatPits.BotScripts");
  const facts = require("../plugins/player-sdk/data/server.json").bossFights["Rat Pits"];
  const { betting, match, bet } = facts;
  // The screen shows a raise on the next tick.
  let tick = 0;
  let shown = 0;
  let raises = 0;
  const sdk = { client: {
    read: {
      tick: () => tick, isInterfaceOpen: (group) => group === betting.group || group === match.group,
      getWidgetText: (one) => String(one === betting.own ? shown : 1000), getInventory: () => [{ name: "Coins", amount: 5000 }],
    },
    write: { clickComponent: (one) => { if (one === betting.raise) raises += 1; } },
    actions: { waitForTicks: async (ticks) => { tick += ticks; shown = raises * bet.step; } },
  } };
  const task = ratPits.tasks.find(({ name }) => name === "bet");
  const state = { facts, bettingSince: null };
  for (let turns = 0; turns < 20; turns++) await task.run({ sdk, state, params: { bet: 100, highestBet: 300 } });
  assert.equal(shown, 300);
  assert.equal(tick, 20);
});

test("called off by the other, it takes its time over the next betting screen again", async (t) => {
  const [first, second] = [await owner(t, 3), await owner(t, 3)];
  const { betting } = require("../plugins/player-sdk/data/server.json").bossFights["Rat Pits"];
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const PAST_BETTING = 160;
  const other = second.startScript(SCRIPT, { matches: 1 });
  let opened = null;
  let tick = 0;
  const run = await first.runScript(SCRIPT, { matches: 1 }, { maxTicks: 1500, team: [other], until: () => {
    tick++;
    if (!second.sdk.client.read.isInterfaceOpen(betting.group)) return false;
    opened ??= tick;
    if (tick - opened < PAST_BETTING) PluginManager.emitInterfaceActionClick({ player: second.player, buttonId: betting.decline, action: 1, groupId: betting.decline >> 16, childId: betting.decline & 0xffff, opId: 1, handled: false });
    return false;
  } });
  assert.ok(opened !== null);
  assert.equal(run.status, "finished", `${run.error ?? ""} ${run.logs.join("; ")}`);
  assert.match(run.logs[0], /^Match 1/);
});
