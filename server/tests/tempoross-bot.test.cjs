// The Tempoross bot (plugins/bots/bot-scripts/minigames/Tempoross.BotScripts.js) in the real cove: whole fights, alone and as a crew, won and
// rewarded. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const { coveOf } = require("../plugins/minigames/tempoross/Cove.Tempoross");
const Records = require("../plugins/minigames/tempoross/Records.Tempoross");
const { bossFight } = require("../plugins/minigames/tempoross/Facts.Tempoross");
const Bot = require("../plugins/bots/bot-scripts/minigames/Tempoross.BotScripts");

const SCRIPT = "tempoross";
const DOCK = [3148, 2840];
const SEEDS = 10;
const NOTED_HARPOON = 312;
const TOOLS = ["Dragon harpoon", "Rope", "Hammer"];
let cove = null;

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  PM.spawnNpc({ id: Shared.NPC.REWARD_ANGLER, x: 3153, y: 2831, z: 0, wanderRadius: 0 }, "TemporossBot");
  cove = bossFight(PM.getCoreApi()).cove;
});

/** `bots` players on the dock, and each one's best points while they play. */
async function fights(t, { bots = 1, seed, params = {}, setup, maxTicks = 2500, arrange, onTick }) {
  const all = [];
  for (let n = 0; n < bots; n++) {
    const s = await scenario(t, { at: DOCK, seed, ...setup });
    if (!setup) for (const part of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, part, s.core);
    arrange?.(s);
    all.push(s);
  }
  const best = all.map(() => 0);
  const asked = { fights: 1, alone: bots === 1, ...params };
  const team = all.slice(1).map((s) => s.startScript(SCRIPT, asked));
  const run = await all[0].runScript(SCRIPT, asked, { maxTicks, team, until: () => {
    all.forEach((s, i) => { best[i] = Math.max(best[i], Shared.points(s.player)); });
    onTick?.(all);
    return false;
  } });
  return { all, best, run };
}

const kills = (s) => s.player.getPacketSender().getVarp(Shared.VARP.KILLS);

async function mostSeeds(t, options, atLeast = 8) {
  const lines = [];
  let won = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { all: [s], best: [points], run } = await fights(t, { seed, ...options });
    const win = run.status === "finished" && kills(s) === 1 && points >= cove.points && Records.permits(s.player) === 0;
    if (win) won += 1;
    lines.push(`seed ${seed}: ${win ? "won" : "lost"}, ${points} points in ${run.ticks} ticks ${run.error ?? ""}`);
  }
  t.diagnostic(lines.join("\n"));
  assert.ok(won >= atLeast, `${won} of ${SEEDS}\n${lines.join("\n")}`);
}

test(`one player alone subdues Tempoross, earns a permit and takes the rewards on at least 8 of ${SEEDS} seeds`, (t) => mostSeeds(t, {}));

// Alone at the least level it loses about one fight in ten to the storm (11 of 100): the bar leaves room for a bad run of seeds.
test(`at the least level and with empty hands it takes its tools from the crates aboard, and still wins at least 6 of ${SEEDS}`, (t) => mostSeeds(t, {
  setup: { quests: { all: "complete" }, skills: { fishing: Shared.DATA.fishingLevel, cooking: 30 } },
  maxTicks: 4000,
}, 6));

test("a crew of four sails out together, works both islands, and every one of them is rewarded", async (t) => {
  for (const seed of [1, 2, 3]) {
    const islands = new Set();
    let together = 0;
    const { all, best, run } = await fights(t, { bots: 4, seed, maxTicks: 4000, onTick: (players) => {
      const crew = players.filter((s) => coveOf(s.player));
      if (new Set(crew.map((s) => coveOf(s.player))).size === 1) together = Math.max(together, crew.length);
      for (const s of crew) {
        const [, y] = coveOf(s.player).templateTile(s.player.getLocation());
        if (y > 2859) islands.add("north");
        if (y < 2839) islands.add("south");
      }
    } });
    assert.equal(run.status, "finished", `seed ${seed}: ${run.why ?? run.error}`);
    assert.equal(together, 4);
    assert.deepEqual([...islands].sort(), ["north", "south"]);
    all.forEach((s, i) => assert.ok(best[i] >= cove.points && kills(s) === 1, `seed ${seed}, player ${i}: ${best[i]} points, ${kills(s)} kills`));
  }
});

test("with a harpoon above its level it takes an ordinary one from the crate, and catches with it", async (t) => {
  const { all: [s], best: [points], run } = await fights(t, {
    seed: 1, maxTicks: 1200,
    setup: { quests: { all: "complete" }, skills: { fishing: Shared.DATA.fishingLevel, cooking: 30 }, inventory: ["Dragon harpoon"] },
  });
  const names = s.sdk.client.read.getInventory().map(({ name }) => name);
  assert.ok(names.includes("Harpoon"), `${names.join(", ")} ${run.error ?? ""}`);
  assert.ok(points > 0, `${points} points`);
});

test("a noted harpoon catches nothing: it takes a real one from the crate", async (t) => {
  const { all: [s], best: [points], run } = await fights(t, {
    seed: 1, maxTicks: 1200,
    setup: { quests: { all: "complete" }, skills: { fishing: Shared.DATA.fishingLevel, cooking: 30 } },
    arrange: ({ player, core }) => player.getInventory().add(new core.Item(NOTED_HARPOON, 1), false),
  });
  assert.ok(s.player.getInventory().contains(s.core.ItemIdentifiers.HARPOON), run.error);
  assert.ok(points > 0, `${points} points`);
});

test("it empties the reward pool into the bank, keeps its tools and sails out again", async (t) => {
  let out = null;
  const { all: [s], run } = await fights(t, {
    seed: 1, params: { fights: 1, collectAt: 1 }, maxTicks: 900,
    arrange: ({ player }) => Records.setPermits(player, 3),
    // The tools it has as it comes aboard, before it takes any from the crates.
    onTick: ([one]) => { if (coveOf(one.player)) out ??= one.sdk.client.read.getInventory().map(({ name }) => name); },
  });
  assert.notEqual(run.status, "failed", run.error);
  assert.equal(Records.permits(s.player), 0);
  assert.ok(run.logs.includes("Took 3 rewards from the reward pool"), run.logs.join("\n"));
  assert.ok(out, "it is out at sea again");
  assert.deepEqual(TOOLS.filter((name) => !out.includes(name)), []);
  assert.ok(out.every((name) => [...TOOLS, "Bucket", "Bucket of water", "Small fishing net"].includes(name)), out.join(", "));
});

test("the pool's net takes the last slot of the bag: it makes room before it searches", async (t) => {
  for (const logs of [26, 27, 28]) {
    const { all: [s], run } = await fights(t, {
      seed: 1, params: { collectAt: 1 }, maxTicks: 200,
      setup: { quests: { all: "complete" }, skills: { fishing: 60 }, inventory: Array(logs).fill("Logs") },
      arrange: ({ player }) => Records.setPermits(player, 1),
    });
    assert.notEqual(run.status, "failed", `${logs} logs: ${run.error}`);
    assert.equal(Records.permits(s.player), 0, `${logs} logs`);
    assert.ok(run.logs.includes("Took 1 rewards from the reward pool"), `${logs} logs: ${run.logs.join("; ")}`);
  }
});

const HUD = { intro: false, energy: 2683, energyMax: 2683, essence: 2492, essenceMax: 2492, storm: 100, under: false };
const BAG = { raw: 0, cooked: 0, fish: 0, buckets: 0, water: 4, free: 21, missing: [] };
const seen = (more) => ({ hud: HUD, bag: BAG, crew: 1, tethered: false, wave: null, toTether: Infinity, burning: null, inFire: false, torrent: false, walk: 10, ...more });

test("what comes first: the wave, the torrent, a fire, the pool, then the fish", () => {
  const kind = (more, state = { phase: "fish" }) => Bot._test.decide(state, cove, seen(more)).kind;
  assert.equal(kind({}), "fish");
  assert.equal(kind({ wave: 12, toTether: 3 }), "fish", "there is time yet");
  assert.equal(kind({ wave: 7, toTether: 3 }), "tether");
  assert.equal(kind({ wave: 3, toTether: 3, tethered: true }), "hold");
  assert.equal(kind({ tethered: true }), "untether", "a wave that never came");
  assert.equal(kind({ torrent: true }), "clear");
  assert.equal(kind({ burning: { index: 1 } }), "douse");
  assert.equal(kind({ burning: { index: 1 }, inFire: true, bag: { ...BAG, water: 0 } }), "leaveFire");
  assert.equal(kind({ hud: { ...HUD, storm: 0, energy: 500, under: true } }), "pool");
});

test("an errand is finished before another is taken up", () => {
  const state = { phase: "fish" };
  const dry = { ...BAG, water: 0, buckets: 4 };
  assert.equal(Bot._test.decide(state, cove, seen({ bag: dry })).kind, "fill");
  assert.equal(Bot._test.decide(state, cove, seen({ bag: dry, broken: 1 })).kind, "fill");
  assert.equal(Bot._test.decide(state, cove, seen({ broken: 1 })).kind, "mend");
});

test("it stocks up while he is nearly spent, unless the next pool ends the fight", () => {
  const spent = { ...HUD, energy: 200 };
  assert.equal(Bot._test.stocksUp(spent, 1, cove), true);
  assert.equal(Bot._test.stocksUp({ ...spent, essence: 700 }, 1, cove), false);
  assert.equal(Bot._test.stocksUp(HUD, 1, cove), false);
  assert.ok(Bot._test.catchFor(spent, BAG, 1, cove, true) > Bot._test.catchFor(spent, BAG, 1, cove, false));
});
