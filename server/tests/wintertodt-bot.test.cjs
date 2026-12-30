// The Wintertodt bot (plugins/bots/bot-scripts/minigames/Wintertodt.BotScripts.js) in the real prison: whole rounds, solo and as a team,
// scored and rewarded. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Round = require("../plugins/minigames/wintertodt/Round.Wintertodt");
const Shared = require("../plugins/minigames/wintertodt/Shared.Wintertodt");
const Rewards = require("../plugins/minigames/wintertodt/Rewards.Wintertodt");
const Bot = require("../plugins/bots/bot-scripts/minigames/Wintertodt.BotScripts");

const SCRIPT = "wintertodt";
const CAMP = [1631, 3958];
const SEEDS = 10;
const NOTED_KNIFE = 947;
const TOOLS = ["Rune axe", "Knife", "Tinderbox", "Hammer"];

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  for (const { pyromancer } of Shared.CORNERS) PM.spawnNpc({ id: Shared.NPC.PYROMANCER, ...pyromancer, z: 0, wanderRadius: 0 }, "WintertodtBot");
});
after(() => { if (Round.isActive()) Round.endRound(); });

/** `bots` players in the camp, and each one's best points and whether it ever died while they play. */
async function rounds(t, { bots = 1, seed, params = {}, setup, maxTicks = 3500, arrange, onTick }) {
  if (Round.isActive()) Round.endRound();
  const all = [];
  for (let n = 0; n < bots; n++) {
    const s = await scenario(t, { at: CAMP, seed, ...setup });
    if (!setup) for (const part of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, part, s.core);
    arrange?.(s);
    all.push(s);
  }
  const tally = all.map(() => ({ points: 0, died: false }));
  const asked = { rounds: 1, ...params };
  const runs = all.slice(1).map((s) => s.startScript(SCRIPT, asked));
  const run = await all[0].runScript(SCRIPT, asked, { maxTicks, team: runs, until: (sdk) => {
    all.forEach((s, i) => {
      tally[i].points = Math.max(tally[i].points, Round.pointsOf(s.player));
      tally[i].died ||= s.player.getHitpoints() <= 0;
    });
    onTick?.(sdk);
    return false;
  } });
  return { all, tally, run };
}

test(`one player alone subdues the Wintertodt and is rewarded on at least 8 of ${SEEDS} seeds`, async (t) => {
  const lines = [];
  let won = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { all: [s], tally: [mine], run } = await rounds(t, { seed });
    const win = run.status === "finished" && !mine.died && mine.points >= Shared.REWARD_POINTS && Round.killsOf(s.player) === 1 && Round.rewardsClaimed(s.player) > 0;
    if (win) won += 1;
    lines.push(`seed ${seed}: ${win ? "won" : "lost"}, ${mine.points} points in ${run.ticks} ticks ${run.error ?? ""}`);
  }
  t.diagnostic(lines.join("\n"));
  assert.ok(won >= 8, `${won} of ${SEEDS}\n${lines.join("\n")}`);
});

test("a team of four takes a corner each, and every one of them earns its reward", async (t) => {
  for (const seed of [1, 2, 3]) {
    const fires = new Set();
    const { all, tally } = await rounds(t, { bots: 4, seed, onTick: () => Shared.CORNERS.forEach((_, i) => { if (Round.corner(i).brazier === Shared.BRAZIER.LIT) fires.add(i); }) });
    assert.equal(fires.size, 4, `seed ${seed}: every brazier burned`);
    all.forEach((s, i) => {
      assert.ok(tally[i].points >= Shared.REWARD_POINTS && !tally[i].died, `seed ${seed}, player ${i}: ${JSON.stringify(tally[i])}`);
      assert.equal(Round.killsOf(s.player), 1);
    });
  }
});

test("it banks what the cart gives, keeps its tools and goes back in for the next round", async (t) => {
  // A torch from the cart lights a brazier too: it is banked like the rest.
  const { roll } = Rewards;
  Rewards.roll = () => ({ id: Shared.ITEM.BRUMA_TORCH, amount: 1 });
  t.after(() => { Rewards.roll = roll; });
  const { all: [s], tally: [mine], run } = await rounds(t, { seed: 3, params: { rounds: 2, collectAt: 1 }, maxTicks: 6000 });
  assert.equal(run.status, "finished", run.why ?? run.error);
  assert.equal(Round.killsOf(s.player), 2);
  assert.equal(mine.died, false);
  assert.equal(Round.rewardsOwed(s.player), 0);
  assert.equal(run.logs.filter((line) => line.startsWith("Took ")).length, 2, run.logs.join("\n"));
  assert.deepEqual(s.sdk.client.read.getInventory().map(({ name }) => name).sort(), [...TOOLS].sort());
});

test(`without tools or warm clothes at the least level it takes its tools from the crates and lives through a round, on at least 8 of ${SEEDS} seeds`, async (t) => {
  const setup = { quests: { all: "complete" }, skills: { firemaking: Shared.FIREMAKING_REQUIRED, woodcutting: 40, fletching: 30, herblore: 10, hitpoints: 30 } };
  const lines = [];
  let won = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { all: [s], tally: [mine], run } = await rounds(t, { seed, setup, maxTicks: 5000 });
    const names = s.sdk.client.read.getInventory().map(({ name }) => name);
    const win = run.status === "finished" && !mine.died && mine.points >= Shared.REWARD_POINTS && ["Bronze axe", "Knife", "Tinderbox", "Hammer"].every((tool) => names.includes(tool));
    if (win) won += 1;
    lines.push(`seed ${seed}: ${win ? "won" : "lost"}, ${mine.points} points in ${run.ticks} ticks, died ${mine.died}`);
  }
  t.diagnostic(lines.join("\n"));
  assert.ok(won >= 8, `${won} of ${SEEDS}\n${lines.join("\n")}`);
});

const swap = (s, from, to) => {
  s.player.getInventory().deleteNumber(from, 1);
  s.player.getInventory().add(new s.core.Item(to, 1), false);
};

test("a fletching knife cuts no roots and a warhammer mends nothing: it takes a knife and a hammer from the crates beside them", async (t) => {
  let kindling = 0;
  const { all: [s], tally: [mine], run } = await rounds(t, {
    seed: 1,
    arrange: (player) => {
      swap(player, Shared.ITEM.KNIFE, Shared.ITEM.FLETCHING_KNIFE);
      swap(player, Shared.ITEM.HAMMER, player.core.ItemIdentifiers.DRAGON_WARHAMMER);
    },
    onTick: (sdk) => { kindling = Math.max(kindling, sdk.client.read.getInventory().filter(({ name }) => name === "Bruma kindling").length); },
  });
  const names = s.sdk.client.read.getInventory().map(({ name }) => name);
  assert.ok(names.includes("Knife") && names.includes("Hammer"), names.join(", "));
  assert.ok(kindling >= 10, `${kindling} kindling at a time`);
  assert.ok(mine.points >= Shared.REWARD_POINTS, run.why ?? `${mine.points} points`);
});

test("a noted knife cuts no roots: it takes a real one from the crate", async (t) => {
  let kindling = 0;
  const { all: [s], run } = await rounds(t, {
    seed: 1, maxTicks: 1500,
    arrange: (player) => swap(player, Shared.ITEM.KNIFE, NOTED_KNIFE),
    onTick: (sdk) => { kindling = Math.max(kindling, sdk.client.read.getInventory().filter(({ name }) => name === "Bruma kindling").length); },
  });
  assert.ok(s.player.getInventory().contains(Shared.ITEM.KNIFE), run.error);
  assert.ok(kindling >= 10, `${kindling} kindling at a time`);
});

test("with an axe it cannot use it says so and stays out: the crate would give it no other", async (t) => {
  const { run } = await rounds(t, { seed: 1, maxTicks: 200, setup: { quests: { all: "complete" }, skills: { firemaking: Shared.FIREMAKING_REQUIRED, woodcutting: 1 }, inventory: ["Rune axe"] } });
  assert.equal(run.status, "finished", run.why);
  assert.ok(run.logs.some((line) => line.includes("cannot use its Rune axe")), run.logs.join("\n"));
});

test("with a full bag it makes room at the bank before it searches the cart", async (t) => {
  const { all: [s], run } = await rounds(t, {
    seed: 1, params: { rounds: 0, collectAt: 1 }, maxTicks: 200,
    setup: { quests: { all: "complete" }, skills: { firemaking: 60 }, inventory: Array(28).fill("Logs") },
    arrange: (player) => Round.setRewardsOwed(player.player, 1),
  });
  assert.notEqual(run.status, "failed", run.error);
  assert.equal(Round.rewardsOwed(s.player), 0);
  assert.ok(run.logs.includes("Took 1 rewards from the reward cart"), run.logs.join("\n"));
});

test("which snow hurts: a cross over a brazier, a square on a player, not a lone flurry", () => {
  const { dangers } = Bot._test;
  const at = (...tiles) => tiles.map(([x, y]) => ({ x, y }));
  assert.deepEqual(dangers(at([5, 5])), []);
  assert.deepEqual(dangers(at([5, 5], [5, 6], [6, 5], [5, 4], [4, 5])), [{ x: 5, y: 5, radius: 2 }]);
  assert.deepEqual(dangers(at([5, 5], [6, 6], [6, 4], [4, 6], [4, 4])), [{ x: 5, y: 5, radius: 1 }]);
});

test("what comes first: tools, warmth, the pyromancer, the fire, then fuel", () => {
  const { decide } = Bot._test;
  const bag = { roots: 0, kindling: 0, herbs: 0, unfinished: 0, potion: null, free: 24, missing: [] };
  const hud = { energy: 0.8, up: [true, true, true, true], braziers: [2, 1, 1, 1] };
  const at = (seen, state = { phase: "chop" }) => decide(state, { index: 0 }, { warmth: 1, resting: false, sheltered: false, brazier: { broken: 0, unlit: 1, lit: 2 }, hud, ...seen, bag: { ...bag, ...seen.bag } }, true).kind;
  const potion = "Rejuvenation potion (4)";
  assert.equal(at({ bag: { missing: ["Take-knife"] } }), "crate");
  assert.equal(at({ warmth: 0.4, bag: { potion } }), "drink");
  assert.equal(at({ bag: { potion }, hud: { ...hud, up: [false, true, true, true] } }), "heal");
  assert.equal(at({ bag: { unfinished: 1, roots: 5 }, hud: { ...hud, energy: 0.1, up: [false, true, true, true], braziers: [1, 1, 1, 1] } }), "pick", "a dose is what gets her up, however little energy is left");
  assert.equal(at({ bag: { potion }, hud: { ...hud, braziers: [0, 1, 1, 1] } }), "fix");
  assert.equal(at({ bag: { potion }, hud: { ...hud, braziers: [1, 1, 1, 1] } }), "light");
  assert.equal(at({ bag: { potion, roots: 3 } }), "chop");
  assert.equal(at({ bag: { potion, roots: 14, free: 9 } }), "fletch");
  assert.equal(at({ bag: { potion, kindling: 14, free: 9 } }), "feed");
  assert.equal(at({ bag: { potion, roots: 2 }, hud: { ...hud, energy: 0.05 } }), "feed", "no time left for kindling");
  assert.equal(at({ resting: true, bag: { unfinished: 3 } }), "shelter", "the herbs sprout by the doors once the round begins");
});
