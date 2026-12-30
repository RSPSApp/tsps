// The Temple Trekking bot (plugins/bots/bot-scripts/minigames/TempleTrekking.BotScripts.js) in the real game: every kind of event is got
// through, and with `again` it goes there and back. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Trek = require("../plugins/minigames/templetrekking/Trek.TempleTrekking");
const Common = require("../plugins/minigames/templetrekking/Common.TempleTrekking");

const SCRIPT = "temple_trekking";
const START = { temple: [3478, 3237, 0], ramble: [3435, 3485, 0] };
const FOLLOWERS = [2934, 2945];
/** An event, and the route it is met on. */
const EVENTS = { ghasts: "slow", snails: "slow", snakes: "moderate", vampyres: "moderate", nailBeasts: "fast", shades: "fast", bridge: "slow", river: "moderate", boat: "fast", samaritan: "slow" };

before(async () => {
  await boot();
  loadNpcDefinitions();
  for (const { id, x, y, name } of require("../data/definitions/npc-spawns.json")) {
    if (id >= FOLLOWERS[0] && id <= FOLLOWERS[1]) PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 }, name);
  }
});

/** Runs it; `only` is the one event its first trek meets, and `strip` the items it goes without. */
async function trek(t, { params, seed, only = null, strip = [], maxTicks = 2000 }) {
  const s = await scenario(t, { at: START[params.direction ?? "temple"], seed });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, setup, s.core);
  for (const id of strip) s.player.getInventory().deleteNumber(id, s.player.getInventory().getAmount(id));
  const met = [];
  const run = await s.runScript(SCRIPT, params, { maxTicks, until: () => {
    const now = Trek.trekOf(s.player);
    if (only && now && !now.events) now.forcedEvent ??= only;
    else if (only && now) now.noEvents = true;
    if (now?.room && now.room.key !== met.at(-1)) met.push(now.room.key);
    return false;
  } });
  t.diagnostic(`${params.direction ?? "temple"} ${only ?? params.route ?? "slow"}: ${run.ticks} ticks, met ${met.join(", ")}: ${run.logs.join("; ")} ${run.error ?? ""}`);
  return { run, met };
}

for (const direction of ["temple", "ramble"]) {
  test(`${direction}: it gets its companion through every kind of event`, async (t) => {
    for (const [only, route] of Object.entries(EVENTS)) {
      const { run, met } = await trek(t, { params: { direction, route }, seed: 1, only });
      assert.equal(run.status, "finished", `${only}: ${run.error ?? run.why}`);
      assert.deepEqual(met, [only]);
      assert.match(run.logs.join("\n"), /^You gain .* tome x 1\.$/, only);
    }
  });
}

test("without planks, a hammer or a knife it finds them on the way", async (t) => {
  const { items } = Common.data;
  for (const only of ["bridge", "river"]) {
    for (let seed = 1; seed <= 3; seed++) {
      const { run } = await trek(t, { params: { route: "slow" }, seed, only, strip: only === "bridge" ? [items.plank] : [items.knife] });
      assert.equal(run.status, "finished", `${only}: ${run.error ?? run.why}`);
    }
  }
});

test("with `again` it takes somebody back the other way", async (t) => {
  const params = { route: "slow", again: true };
  const s = await scenario(t, { at: START.temple, seed: 4 });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, setup, s.core);
  let ways = [];
  const run = await s.runScript(SCRIPT, params, { maxTicks: 5000, until: () => {
    const now = Trek.trekOf(s.player);
    if (now && now.direction !== ways.at(-1)) ways.push(now.direction);
    return ways.length === 3;
  } });
  t.diagnostic(`${run.ticks} ticks: ${run.logs.join("; ")} ${run.error ?? ""}`);
  assert.deepEqual(ways, ["temple", "ramble", "temple"], run.error ?? run.why);
});
