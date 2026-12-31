// The Tai Bwo Wannai Cleanup bot (plugins/bots/bot-scripts/minigames/TaiBwoWannaiCleanup.BotScripts.js) in the real village with its default
// kit: from never having heard of the cleanup to its favour paid out in sticks. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { PluginManager } = require("../dist/plugins/PluginManager");
const data = require("../plugins/minigames/data/tai-bwo-wannai-cleanup.json");
const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "tai_bwo_wannai_cleanup";
const SEEDS = 4;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const villagers = data.villagers.map(({ name }) => spawns.find((spawn) => spawn.name === name));
  const bankers = spawns.filter(({ name, x, y }) => name === "Banker" && x > 2840 && x < 2860 && y > 2940 && y < 2970);
  for (const { id, x, y } of [...villagers, ...bankers]) {
    PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 }, "TaiBwoWannaiBotTest");
  }
});

for (let seed = 1; seed <= SEEDS; seed++) {
  test(`it earns favour with jungle and fence and has it paid out twice: seed ${seed}`, async (t) => {
    const s = await scenario(t, { at: [2790, 3066, 0], seed });
    for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
    const run = await s.runScript(SCRIPT, { claims: 2 }, { maxTicks: 4000 });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    assert.equal(run.status, "finished", run.error);
    assert.equal(s.player.getAttribute("tai-bwo-wannai-cleanup:progress"), data.progress.claimed);
    const sticks = s.player.getInventory().getAmount(s.core.CacheDefinitions.getObjId(data.sticks.item));
    assert.ok(sticks >= 20, `${sticks} sticks`);
  });
}

test("short of food, it fetches more from the bank and goes back to work", async (t) => {
  const s = await scenario(t, { at: [2790, 3066, 0], seed: 9 });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  const shark = s.core.CacheDefinitions.getObjId("shark");
  const inventory = s.player.getInventory();
  const packed = inventory.getAmount(shark);
  // It knows what it set out with, then finds most of it gone.
  let robbed = false;
  let restocked = false;
  const run = await s.runScript(SCRIPT, { claims: 1 }, {
    maxTicks: 3000,
    until: () => {
      if (!robbed) {
        inventory.delete(shark, packed - 1);
        robbed = true;
      } else if (inventory.getAmount(shark) === packed) restocked = true;
      return false;
    },
  });
  assert.equal(run.status, "finished", run.error);
  assert.ok(restocked, "never fetched its food");
});
