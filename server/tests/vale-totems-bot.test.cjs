// The Vale Totems bot (plugins/bots/bot-scripts/minigames/ValeTotems.BotScripts.js) at the real sites around Auburnvale, with the ents walking.
// The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { step, load } = require("../plugins/bots/bot-scripts/minigames/ValeTotems.BotScripts");

const spawns = require("../data/definitions/npc-spawns.json");
const { transports } = require("../plugins/agent/data/transports.json");

const SCRIPT = "vale_totems";
const FACTS = require("../plugins/player-sdk/data/server.json").bossFights["Vale Totems"];
const AT_THE_BANK = [1417, 3350, 0];
const SEEDS = 3;
const NOTED_KNIFE = 947;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  // Whoever runs a ship or a cart on the way to Varlamore.
  const rides = new Set(Object.values(transports).flat().flatMap((row) => row[2].split(" ").map((_, from, words) => words.slice(from).join(" "))));
  for (const { id, name, x, y, level = 0 } of spawns) if (rides.has(name)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius: 0 }, "ValeTotemsBot");
});

async function carve(t, { seed = 1, at = AT_THE_BANK, params = {}, setup = {}, kit = true, maxTicks = 12000 }) {
  const s = await scenario(t, { at, seed });
  if (kit) for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, { quests: { all: "complete" }, ...setup }, s.core);
  const xp = s.player.getSkillManager().getExperience(s.core.Skill.FLETCHING);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  const made = {
    built: s.player.getAttribute("vale-totems:totems-built") ?? 0,
    rummages: s.player.getAttribute("vale-totems:rummages") ?? 0,
    gained: Math.round(s.player.getSkillManager().getExperience(s.core.Skill.FLETCHING) - xp),
  };
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${JSON.stringify(made)} ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, ...made };
}

test(`it makes twelve totems and rummages through what the ents leave, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, built, rummages, gained } = await carve(t, { seed, params: { totems: 12 } });
    assert.equal(run.status, "finished", run.error);
    assert.equal(built, 12);
    // Each with the right animals: a wrong one costs a quarter of what the decorations give.
    assert.ok(gained >= 12 * (4 * 82.6 + 4 * 326.2) - 12, `${gained} experience`);
    assert.ok(rummages >= 1, `${rummages} rummages`);
  }
});

test("from Lumbridge it works its bank empty and says so", async (t) => {
  const bank = [["Knife", 1], ["Oak logs", 7], ["Oak shortbow (u)", 10], ["Oak longbow", 20], ["Willow logs", 9]];
  const { run, built } = await carve(t, { at: [3222, 3218, 0], kit: false, setup: { skills: { fletching: 40 }, inventory: [["Coins", 10000]], varbits: { varlamore_visited: 1, vmq2_first_travel: 4, zeah_playerhasvisited: 1 }, bank } });
  assert.equal(run.status, "finished", run.error);
  assert.equal(built, 7);
  assert.equal(run.logs.at(-1), "Out of logs or bows after 7 totems");
});

test("it says what it lacks and stops", async (t) => {
  const none = await carve(t, { kit: false, setup: { skills: { fletching: 40 }, bank: [["Oak logs", 5], ["Oak longbow", 20]] } });
  assert.deepEqual(none.run.logs, ["It has no knife"]);
  const low = await carve(t, { kit: false, setup: { skills: { fletching: 19 } } });
  assert.deepEqual(low.run.logs, ["The first totem asks for 20 fletching"]);
});

test("a noted knife carves nothing: it takes the real one from the bank", async (t) => {
  const bank = [["Knife", 1], ["Oak longbow", 8]];
  const { run, built } = await carve(t, { kit: false, setup: { skills: { fletching: 40 }, inventory: [[NOTED_KNIFE, 1], ["Oak logs", 5], ["Oak longbow", 4]], bank }, maxTicks: 3000 });
  assert.equal(built, 3, `${run.logs.join("; ")} ${run.error ?? ""}`);
});

test("a totem is finished before the next, and its site cleared before it is built", () => {
  const carried = [{ name: "Yew logs", count: 1 }, ...Array.from({ length: 4 }, () => ({ name: "Yew longbow", count: 1 }))];
  const at = (site, list = carried) => step({ wood: 0, carved: false, decorations: 0, offerings: 0, ...site }, FACTS, list);
  assert.equal(at({}), "build");
  assert.equal(at({ offerings: 20 }), "claim");
  assert.equal(at({}, carried.slice(0, 4)), null);
  assert.equal(at({ wood: 4 }), "carve");
  assert.equal(at({ wood: 4, carved: true, decorations: 2 }), "decorate");
  assert.equal(at({ wood: 1, carved: true, decorations: 2 }), null);
  assert.equal(at({ wood: 4, carved: true, decorations: 4 }), null);
});

test("it takes the best wood it can build with, and mixes the bows", () => {
  const stock = [["Oak logs", 9], ["Oak longbow", 90], ["Yew logs", 3], ["Yew shortbow", 5], ["Yew longbow", 6], ["Magic logs", 5], ["Magic longbow", 50]].map(([name, count]) => ({ name, count }));
  assert.deepEqual(load(stock, FACTS, 75, 5), [["Yew logs", 2], ["Yew shortbow", 5], ["Yew longbow", 3]]);
  assert.deepEqual(load(stock, FACTS, 64, 5), [["Oak logs", 5], ["Oak longbow", 20]]);
  assert.equal(load(stock.slice(2, 4), FACTS, 64, 5), null);
});
