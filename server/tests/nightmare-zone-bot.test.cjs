// The Nightmare Zone bot (plugins/bots/bot-scripts/minigames/NightmareZone.BotScripts.js) in the real game: it pays for a dream, beats every
// boss of an Endurance, and is paid for a Rumble before it wakes and dreams again. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Common = require("../plugins/minigames/nightmarezone/Common.NightmareZone");

const SCRIPT = "nightmare_zone";
const LOBBY = [2608, 3114, 0];
const DREAM_TICKS = 5000;
/** Of the 50; it beats them all nine times in ten (docs/nightmare-zone-bot.md). */
const BOSSES = 40;
/** A Rumble's points by a bot that doesn't fall over at once. */
const FAIR = 10_000;

before(async () => {
  await boot();
  loadNpcDefinitions();
  PluginManager.spawnNpc({ id: Common.core.CacheDefinitions.getNpcId("nzone_host"), x: 2608, y: 3116, z: 0, wanderRadius: 0 }, "Dominic Onion");
});

async function dreamer(t, params, seed) {
  const s = await scenario(t, { at: LOBBY, seed });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, setup, s.core);
  return s;
}

test("an Endurance is beaten, and its points are paid", async (t) => {
  const params = { dream: "endurance" };
  const s = await dreamer(t, params, 1);
  let last = 0;
  const run = await s.runScript(SCRIPT, params, { maxTicks: DREAM_TICKS, until: () => { last = Common.dreamOf(s.player)?.kills ?? last; return false; } });
  t.diagnostic(`${run.ticks} ticks, ${last} bosses: ${run.logs.join("; ")}`);
  assert.equal(run.status, "finished", run.error ?? run.why);
  assert.ok(last >= BOSSES, `${last} of ${Common.data.bosses.length} bosses`);
  assert.match(run.logs[0], new RegExp(`^Dream 1: ${Common.points(s.player)} points`));
});

test("a Rumble pays until the supplies are gone; with `again` it stocks up at the bank and dreams once more", async (t) => {
  const params = { dream: "rumble", again: true };
  const s = await dreamer(t, params, 2);
  let dreams = 0;
  let dreaming = false;
  const run = await s.runScript(SCRIPT, params, { maxTicks: DREAM_TICKS * 2, until: () => {
    const now = !!Common.dreamOf(s.player);
    if (now && !dreaming) dreams++;
    dreaming = now;
    return dreams === 2 && now;
  } });
  t.diagnostic(`${run.ticks} ticks: ${run.logs.join("; ")} ${run.error ?? ""}`);
  assert.equal(dreams, 2, run.error ?? "it dreams again");
  assert.ok(Common.points(s.player) >= FAIR, `${Common.points(s.player)} points`);
});

test("poisoned, it drinks its cure; without food it orders no dream", async (t) => {
  const s = await dreamer(t, { dream: "rumble" }, 3);
  const { player } = s;
  let poisoned = false;
  await s.runScript(SCRIPT, { dream: "rumble" }, { maxTicks: 400, until: () => {
    if (!Common.dreamOf(player)) return false;
    if (!poisoned) return void (poisoned = true, player.setPoisonDamage(20), player.sendPoisonState?.());
    return !player.isPoisoned();
  } });
  assert.ok(poisoned && !player.isPoisoned());
  const bare = await scenario(t, { at: LOBBY, seed: 3 });
  const run = await bare.runScript(SCRIPT, { dream: "rumble" }, { maxTicks: 100 });
  assert.equal(run.status, "finished", run.error);
  assert.deepEqual(run.logs, ["Nothing to eat for a dream"]);
});
