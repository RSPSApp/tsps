// The PvP Arena bot (plugins/bots/bot-scripts/minigames/PvpArena.BotScripts.js) in the real arena: bots sign up from the side panel, are
// paired, go up to the staging area, fight ranked duels and leave with their rank and points. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Rank = require("../plugins/minigames/duelarena/Rank.DuelArena");
const { ranked } = require("../plugins/minigames/data/pvp-arena.json");

const SCRIPT = "pvp_arena";
/** Outside the arena's hospital. */
const OUTSIDE = [3366, 3270, 0];
/** Signing up, the staging area, the count and a long duel. */
const DUEL_TICKS = 1500;
const refused = /not earned the right|need to complete/;

before(boot);

async function duels(t, count, params, until) {
  const members = [];
  for (let n = 0; n < count; n++) members.push(await scenario(t, { at: [OUTSIDE[0], OUTSIDE[1] + n, 0], seed: n + 1 }));
  const bystander = await scenario(t, { at: [OUTSIDE[0] - 6, OUTSIDE[1], 0], seed: 99 });
  const runs = members.map((s) => s.startScript(SCRIPT, params));
  const lines = members.map(() => []);
  const run = await bystander.run(async (sdk) => { for (;;) await sdk.client.actions.waitForTicks(1); }, {
    maxTicks: DUEL_TICKS * (params.again ? 2 : 1), team: runs,
    until: () => {
      members.forEach((s, n) => { for (const { text } of s.sdk.client.read.getChat({ limit: 10 })) if (refused.test(text)) lines[n].push(text); });
      return until(runs);
    },
  });
  t.diagnostic(`${run.ticks} ticks; ranks ${members.map((s) => Rank.rank(s.player)).join(", ")}; ${runs.map((r) => r.logs.map((l) => l.line).join("; ")).join(" | ")}`);
  return { members, runs, lines };
}

test("four sign up and play two ranked duels: each pair has a winner, and all are paid and back outside", async (t) => {
  const { members, runs, lines } = await duels(t, 4, {}, (all) => all.every((r) => r.status !== "running"));
  assert.deepEqual(runs.map((r) => r.status), ["finished", "finished", "finished", "finished"], runs.map((r) => r.error).join());
  const ranks = members.map((s) => Rank.rank(s.player)).sort((a, b) => a - b);
  assert.deepEqual(ranks, [2475, 2475, 2525, 2525], "25 between equal ranks");
  for (const [n, r] of runs.entries()) {
    assert.match(r.logs.at(-1).line, new RegExp(`^Duel 1: .*(${ranked.winPoints}|${ranked.lossPoints}) Arena Reward Points`));
    const at = members[n].player.getLocation();
    assert.ok(at.getX() < 3384 && at.getY() < 3296, "back at the Emir's Arena");
  }
  assert.deepEqual(lines, [[], [], [], []], "the load-out's gear is not refused for quests the account never did");
});

test("with `again` it signs up for another duel", async (t) => {
  const { runs } = await duels(t, 2, { again: true }, (all) => all.every((r) => r.logs.some((l) => /^Duel 2: /.test(l.line))));
  for (const r of runs) assert.ok(r.logs.some((l) => /^Duel 2: /.test(l.line)), "a second duel");
});

test("a new run after a duel does not take the last duel's result for its own", async (t) => {
  const members = [];
  for (let n = 0; n < 2; n++) members.push(await scenario(t, { at: [OUTSIDE[0], OUTSIDE[1] + n, 0], seed: n + 21 }));
  const bystander = await scenario(t, { at: [OUTSIDE[0] - 6, OUTSIDE[1], 0], seed: 99 });
  const asked = [];
  for (let duel = 1; duel <= 2; duel++) {
    const runs = members.map((s) => s.startScript(SCRIPT, {}));
    await bystander.run(async (sdk) => { for (;;) await sdk.client.actions.waitForTicks(1); }, {
      maxTicks: DUEL_TICKS, team: runs,
      until: () => {
        for (const s of members) if (s.sdk.client.read.getDialog?.()?.options?.includes("Exit the Duel")) asked.push(duel);
        return runs.every((r) => r.status !== "running");
      },
    });
    assert.deepEqual(runs.map((r) => r.status), ["finished", "finished"], `duel ${duel}: ${runs.map((r) => r.error).join()}`);
  }
  assert.deepEqual(asked, [], "it never asks to leave a duel still going");
});
