// The Fishing Trawler bot (plugins/bots/bot-scripts/minigames/FishingTrawler.BotScripts.js) on the real boat out of Port Khazard. The kit is the
// one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { next } = require("../plugins/bots/bot-scripts/minigames/FishingTrawler.BotScripts");
const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "fishing_trawler";
const PORT_KHAZARD = [2665, 3162, 0];
const SEEDS = 10;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  for (const { id, name, x, y, level = 0 } of spawns) if (name === "Enormous Tentacle") PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius: 0 }, "FishingTrawlerBot");
});

async function sail(t, { seed = 1, at = PORT_KHAZARD, params = {}, setup = {}, kit = true, maxTicks = 2000, onTick }) {
  const s = await scenario(t, { at, seed });
  if (kit) for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const xp = s.player.getSkillManager().getExperience(s.core.Skill.FISHING);
  const run = await s.runScript(SCRIPT, params, { maxTicks, until: () => { onTick?.(s); return false; } });
  const gained = Math.round(s.player.getSkillManager().getExperience(s.core.Skill.FISHING) - xp);
  const fish = s.player.getBank(0).getItems().filter((item) => item?.getId?.() > 0 && /^Raw /.test(s.core.CacheDefinitions.getItem(item.getId()).name)).reduce((sum, item) => sum + item.getAmount(), 0);
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${fish} fish, ${gained} xp ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, gained, fish };
}

test(`alone it brings the trawler home with a catch, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, gained, fish } = await sail(t, { seed, params: { trips: 1 } });
    assert.equal(run.status, "finished", run.error);
    assert.ok(run.logs.every((line) => line !== "The trawler sank"));
    assert.ok(fish >= 10 && gained > 0, `${fish} fish`);
  }
});

test("out of breath, it walks to the net and still gets its share", async (t) => {
  const { run, fish } = await sail(t, { params: { trips: 1 }, onTick: ({ player }) => player.setRunning(false) });
  assert.equal(run.status, "finished", run.error);
  assert.match(run.logs.at(-1), /took its share of the catch$/);
  assert.ok(fish >= 10, `${fish} fish`);
});

test("a beginner without tools takes them from the crates, and stops when the rope is gone", async (t) => {
  const { run, fish } = await sail(t, { kit: false, setup: { skills: { fishing: 15 }, bank: [["Swamp paste", 300], ["Rope", 20]] }, maxTicks: 8000 });
  assert.equal(run.status, "finished", run.error);
  assert.ok(fish > 0);
  assert.match(run.logs.at(-1), /^Out of rope after \d+ trips?$/);
});

test("it says what it lacks and stops", async (t) => {
  const low = await sail(t, { kit: false, setup: { skills: { fishing: 14 } } });
  assert.deepEqual(low.run.logs, ["A share of the catch asks for 15 fishing"]);
  const dry = await sail(t, { kit: false, setup: { skills: { fishing: 15 }, bank: [["Rope", 2]] } });
  assert.deepEqual(dry.run.logs, ["Out of swamp paste after 0 trips"]);
});

test("the kraken and the net come before the hull, unless she fills", () => {
  const at = (seen) => next({ ripped: false, ropes: 2, kraken: false, broken: false, water: 10, bailing: false, paste: 50, ...seen });
  assert.equal(at({}), "fill");
  assert.equal(at({ ripped: true }), "mend");
  assert.equal(at({ ripped: true, ropes: 0 }), "fill");
  assert.equal(at({ ripped: true, kraken: true }), "chop");
  assert.equal(at({ water: 50 }), "bail");
  assert.equal(at({ water: 30 }), "fill");
  assert.equal(at({ water: 30, bailing: true }), "bail");
  assert.equal(at({ broken: true }), "rail");
  assert.equal(at({ paste: 0 }), "bail");
  assert.equal(at({ paste: 0, water: 0 }), "wait");
});
