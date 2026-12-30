// The Pyramid Plunder bot (plugins/bots/bot-scripts/minigames/PyramidPlunder.BotScripts.js) in the real pyramid: from the panels round it to
// the last rooms and with the artefacts to the bank. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { _test: { beforeTrap, next, richRooms } } = require("../plugins/bots/bot-scripts/minigames/PyramidPlunder.BotScripts");

const SCRIPT = "pyramid_plunder";
const SEEDS = 5;

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  const Common = require("../plugins/minigames/pyramidplunder/Common.PyramidPlunder");
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  for (let x = 1920; x < 1990; x += 64) RegionManager.loadMapFiles(x, 4430);
  const { npc: { guardian } } = Common.ids();
  Common.getApi().spawnNpc({ id: guardian, x: 1934, y: 4427, z: 3, wanderRadius: 0 });
});

async function rounds(t, { seed, count = 1, skills }) {
  const s = await scenario(t, { at: [3289, 2805, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  if (skills) applySetup(s.player, { skills }, s.core);
  let deaths = 0;
  const run = await s.runScript(SCRIPT, { rounds: count }, { maxTicks: 1500 * count, until: () => { deaths += s.player.getHitpoints() <= 0 ? 1 : 0; return false; } });
  const artefacts = new Set(s.sdk.data.server.bossFight("Pyramid Plunder").artefacts.map(({ name }) => name));
  const banked = s.player.getBank(0).getItems().filter((item) => item?.getId?.() > 0 && artefacts.has(s.core.CacheDefinitions.getItem(item.getId()).name)).reduce((sum, item) => sum + item.getAmount(), 0);
  return { s, run, banked, deaths };
}

test(`a round takes it to the last rooms and its artefacts end up in the bank, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  let last = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, banked, deaths } = await rounds(t, { seed });
    t.diagnostic(`seed ${seed}: ${banked} banked in ${run.ticks} ticks; ${run.logs.join("; ")}`);
    assert.equal(run.status, "finished", `${run.error ?? ""} ${run.logs.join("\n")}`);
    assert.match(run.logs[0], /room [78]$/);
    last += Number(run.logs[0].endsWith("room 8"));
    assert.ok(banked >= 10, `${banked} artefacts`);
    assert.equal(deaths, 0);
  }
  // The locks are luck: about one round in twenty runs out of time in the seventh.
  assert.ok(last >= SEEDS - 1, `the eighth room on ${last} of ${SEEDS}`);
});

test("round after round it goes in with a full pack again and lives", async (t) => {
  for (let seed = 1; seed <= 3; seed++) {
    const { run, banked, deaths } = await rounds(t, { seed, count: 5 });
    t.diagnostic(`five rounds, seed ${seed}: ${banked} banked, ${deaths} deaths in ${run.ticks} ticks`);
    assert.equal(run.status, "finished", `${run.error ?? ""} ${run.logs.join("\n")}`);
    assert.equal(deaths, 0);
    assert.ok(banked >= 50, `${banked} artefacts`);
  }
});

test("at a lower level it empties the rooms that opens, and goes back in for a second round", async (t) => {
  const { run, banked, deaths } = await rounds(t, { seed: 1, count: 2, skills: { thieving: 55 } });
  assert.equal(run.status, "finished", run.error);
  assert.equal(deaths, 0);
  assert.equal(run.logs.filter((line) => /room 4$/.test(line)).length, 2, run.logs.join("\n"));
  assert.ok(banked >= 20, `${banked} artefacts`);
});

test("past the spears first, then the chest and the urns of a rich room, then on or out", () => {
  const rich = richRooms({ chambers: [21, 31, 41, 51].map((level) => ({ level })) }, 45, 2);
  assert.deepEqual(rich, { from: 2, to: 3 });
  const room = { room: 3, rich, urns: 4, chest: true, full: false, left: 300, trapAhead: true };
  assert.equal(next(room), "trap");
  assert.equal(next({ ...room, trapAhead: false }), "chest");
  assert.equal(next({ ...room, trapAhead: false, chest: false }), "urn");
  assert.equal(next({ ...room, trapAhead: false, room: 1 }), "door");
  assert.equal(next({ ...room, trapAhead: false, chest: false, urns: 0 }), "leave");
  assert.equal(next({ ...room, trapAhead: false, full: true }), "leave");
  assert.equal(next({ ...room, left: 3 }), "wait");
  assert.equal(next({ ...room, hurt: true, food: 0 }), "leave", "hurt and out of food");
  assert.equal(next({ ...room, trapAhead: false, room: 2, food: 1 }), "door", "the last of the food is for the deeper room");
  assert.equal(next({ ...room, trapAhead: false, food: 1 }), "chest");
  assert.equal(next({ ...room, trapAhead: false, room: 2, left: 100 }), "door", "a richer room is worth the last of the time");
  assert.equal(next({ ...room, trapAhead: false, left: 100 }), "chest", "the last room is emptied to the end");
});

test("the trap is ahead until both its tiles are behind", () => {
  const across = { entry: [1965, 4444, 0], trap: { tile: [1961, 4444, 0], along: "x" } };
  assert.equal(beforeTrap({ x: 1963, y: 4444 }, across), true);
  assert.equal(beforeTrap({ x: 1960, y: 4444 }, across), false);
  const down = { entry: [1927, 4477, 0], trap: { tile: [1927, 4472, 0], along: "y" } };
  assert.equal(beforeTrap({ x: 1927, y: 4474 }, down), true);
  assert.equal(beforeTrap({ x: 1927, y: 4471 }, down), false);
});
