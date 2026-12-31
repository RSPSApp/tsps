// The Barracuda Trials bot (plugins/bots/bot-scripts/minigames/BarracudaTrials.BotScripts.js) in the real game: aboard its own skiff to
// Rum-dashed Ralph and round the Tempor Tantrum, a rank higher each time. Run after `yarn build`.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { chart, steer } = require("../plugins/bots/bot-scripts/minigames/Helmsman.BotScripts");
const data = require("../plugins/player-sdk/data/server.json");

const SCRIPT = "barracuda_trials";
const DOCK = [3069, 2987, 0];
const RANKS = ["Swordfish", "Shark", "Marlin"];
const SEEDS = 3;

before(async () => {
  await boot();
  loadNpcDefinitions();
  // The course records stay out of the server's own.
  require("../plugins/skills/sailing/barracudatrials/Scoreboard.BarracudaTrials").setFile(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bt-bot-")), "records.json"));
});

async function play(t, { seed, params, maxTicks }) {
  const s = await scenario(t, { at: DOCK, seed });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, setup, s.core);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.ticks} ticks: ${run.logs.join("; ")} ${run.error ?? ""}`);
  return { s, run };
}

test("it hears Ralph out, then beats Swordfish, Shark and Marlin one after the other", async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { s, run } = await play(t, { seed, params: { runs: RANKS.length }, maxTicks: 1500 });
    assert.equal(run.status, "finished", run.error ?? run.why);
    RANKS.forEach((rank, i) => assert.match(run.logs[i] ?? "", new RegExp(`Tempor Tantrum and achieved the ${rank} rank`)));
    assert.ok(s.sdk.client.read.getInventory().some(({ name }) => name === "Stormy key"), "with the rank's reward");
  }
});

test("asked for Unranked, it sails that and no more", async (t) => {
  const { run } = await play(t, { seed: 4, params: { runs: 1, rank: "Unranked" }, maxTicks: 700 });
  assert.equal(run.status, "finished", run.error ?? run.why);
  assert.match(run.logs[0], /completed the Tempor Tantrum/);
  assert.doesNotMatch(run.logs[0], /achieved/);
});

test("the trial's rounds pass every supply its ranks lose, and rum is fetched before it is delivered", () => {
  const facts = (data.bossFights ?? data)["Barracuda Trials"];
  const [course] = facts.courses;
  const { trials } = require("../plugins/skills/sailing/data/barracuda-trials.json");
  const { ranks } = trials.find(({ key }) => key === course.key);
  assert.equal(course.ranks.length, ranks.length);
  course.ranks.forEach((rank, i) => {
    const crates = rank.round.filter(({ crate }) => crate !== undefined).map(({ crate }) => crate).sort((a, b) => a - b);
    assert.deepEqual(crates, Array.from({ length: ranks[i].supplies }, (_, k) => k), rank.name);
    const errands = rank.round.filter(({ use }) => use).map(({ use }) => use);
    assert.deepEqual(errands, Array.from({ length: ranks[i].objectives }, () => [59240, 59237]).flat(), rank.name);
  });
});

test("the helmsman passes a mark it cannot turn to at once, where pointing at it would circle it, and keeps off the rocks", () => {
  const side = 60;
  const rock = (x, y) => Math.abs(x - 30) <= 3 && Math.abs(y - 30) <= 3;
  const sea = chart({ minX: 0, minY: 0, rows: Array.from({ length: side }, (_, y) => Array.from({ length: side }, (_, x) => (rock(x, y) ? "#" : "~")).join("")) });
  const boat = { x: 20, y: 20, heading: 0, speed: 3 };
  // A small mark close by its side, then one behind the rock.
  const ats = [[25, 20], [40, 40]];
  const marks = ats.map((at, i) => ({ at, within: 1, far: sea.distances(at), on: i === 0 ? 20 : 0 }));
  let ticks = 0;
  for (; marks.length && ticks < 60; ticks++) {
    const heading = steer(sea, boat, marks);
    assert.notEqual(heading, null);
    const turn = (heading - boat.heading + 16) % 16;
    assert.ok([0, 1, 15].includes(turn), "one turn a tick");
    boat.heading = heading;
    for (let part = 0; part < 4; part++) {
      boat.x -= Math.sin((heading * Math.PI) / 8) * 0.75;
      boat.y -= Math.cos((heading * Math.PI) / 8) * 0.75;
      assert.ok(!rock(Math.floor(boat.x), Math.floor(boat.y)), "clear of the rock");
      const [mark] = marks;
      if (mark && Math.max(Math.abs(Math.floor(boat.x) - mark.at[0]), Math.abs(Math.floor(boat.y) - mark.at[1])) <= 1) marks.shift();
    }
  }
  assert.equal(marks.length, 0, `both passed, ${ticks} ticks`);
});

test("a setup's boat may name the tiers of its parts, and refuses parts and tiers there are not", async (t) => {
  const parts = { hull: 6, keel: 5, sails: 4, helm: 3 };
  const s = await scenario(t, { at: DOCK, seed: 5 });
  applySetup(s.player, { boat: { type: "skiff", parts } }, s.core);
  assert.deepEqual({ ...s.player.getSailing().boats[0].parts }, parts);
  assert.throws(() => applySetup(s.player, { boat: { type: "skiff", parts: { helm: 7 } } }, s.core), /0 to 6/);
  assert.throws(() => applySetup(s.player, { boat: { type: "skiff", parts: { mast: 1 } } }, s.core), /parts are/);
});

test("aground right beside the stop it would sail clear to, it still lets the ticks go by", async () => {
  const { sailRound } = require("../plugins/bots/bot-scripts/minigames/BarracudaTrials.BotScripts")._test;
  const FINE = 128;
  let tick = 0;
  let sails = 0;
  const sdk = {
    client: {
      read: {
        tick: () => tick, getChat: () => [], getVarbit: () => 1, getNearbyLocs: () => [],
      },
      queries: { getWorldEntities: () => [{ aboard: true, fineX: 20 * FINE, fineY: 20 * FINE, angle: 0, heading: 0, moveMode: 0 }] },
      write: { setHeading() {} },
      actions: {
        waitForTicks: async (ticks) => { tick += ticks; },
        sailTo: async () => { if (++sails > 20) throw new Error("it sails on without a tick between"); },
      },
    },
  };
  const course = { name: "Shut in", handed: "never said", ranks: [{ round: [{ at: [20, 20], by: [20, 20] }] }] };
  const state = { facts: { pickup: 0, crates: [] }, chart: { name: course.name, far: new Map(), sea: { open: () => false, distances: () => () => 0 } } };
  await sailRound({ sdk, state }, course, 0, () => tick < 10);
  assert.equal(tick, 10);
});
