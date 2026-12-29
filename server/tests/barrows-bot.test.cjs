// The Barrows bot (plugins/bots/bot-scripts/minigames/Barrows.BotScripts.js) in the real crypts and tunnels: all six brothers beaten, the
// chest looted and the reward banked. The kits are the ones the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { bossFight } = require("../plugins/minigames/Barrows.plugin");
const Bot = require("../plugins/bots/bot-scripts/minigames/Barrows.BotScripts");

const SCRIPT = "barrows";
const HILL = [3565, 3315];
const SEEDS = 10;
const looted = new Map();
let facts = null;

// The NPCs fight as they do on a server.
before(async () => { await boot(); loadNpcDefinitions(); });
before(async () => {
  await boot();
  facts = bossFight(PM.getCoreApi());
  // What the plugin says as a chest is looted, before its run starts over.
  PM.createApi("barrows-bot-test").onCustomEvent("barrows:chest-rewards", ({ player, run, rewards }) => {
    looted.set(player, [...(looted.get(player) ?? []), { killed: new Set(run.killed).size, items: rewards.map((item) => item.getId()) }]);
  });
});

async function runBarrows(t, { seed, params = {}, setup = {}, maxTicks = 3000, arrange, onTick }) {
  const asked = { skill: "expert", chests: 1, ...params };
  const s = await scenario(t, { at: HILL, seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: { skill: asked.skill } })) applySetup(s.player, part, s.core);
  if (Object.keys(setup).length) applySetup(s.player, setup, s.core);
  arrange?.(s);
  const run = await s.runScript(SCRIPT, asked, { maxTicks, until: () => { onTick?.(s); return false; } });
  return { s, run, chests: looted.get(s.player) ?? [], died: run.logs.some((line) => line.startsWith("Died")) };
}

const banked = (s, id) => s.player.getBanks().some((bank) => bank?.getAmount(id) > 0);

for (const skill of ["expert", "average", "learner"]) {
  test(`${skill}: beats all six brothers, loots the chest and banks the reward on at least 8 of ${SEEDS} seeds`, async (t) => {
    const lines = [];
    let won = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { s, run, chests, died } = await runBarrows(t, { seed, params: { skill } });
      const win = run.status === "finished" && !died && chests.length === 1 && chests[0].killed === 6 && chests[0].items.length > 0 && chests[0].items.every((id) => banked(s, id));
      if (win) won += 1;
      lines.push(`seed ${seed}: ${win ? "won" : "lost"}, ${chests.map(({ killed, items }) => `${killed} brothers, ${items.length} rewards`)} in ${run.ticks} ticks${died ? ", died" : ""} ${run.error ?? ""}`);
    }
    t.diagnostic(lines.join("\n"));
    assert.ok(won >= 8, `${won} of ${SEEDS}\n${lines.join("\n")}`);
  });
}

for (const seed of [1, 2, 3]) test(`chest after chest: it restocks what it set out with and goes back for the next (seed ${seed})`, async (t) => {
  const { s, run, chests } = await runBarrows(t, { seed, params: { chests: 5 }, maxTicks: 9000 });
  assert.equal(run.status, "finished", run.error);
  assert.deepEqual(chests.map(({ killed }) => killed), [6, 6, 6, 6, 6], run.logs.join("\n"));
  const bag = s.sdk.client.read.getInventory();
  assert.equal(bag.filter(({ name }) => name === "Shark").length, 10);
  assert.ok(bag.some(({ name }) => name === "Spade"));
  // Whatever it fought the last brother with, its own staff is back in its hand before the bank takes the bag.
  assert.ok(!run.logs.some((line) => line.includes("ran short")), run.logs.join("\n"));
  assert.ok(s.sdk.client.read.getEquipment().some(({ name }) => name.startsWith("Trident")));
});

test("a noted spade digs nothing: it says it has none and stops", async (t) => {
  const { run } = await runBarrows(t, { seed: 1, maxTicks: 200, arrange: ({ player, core }) => {
    player.getInventory().deleteNumber(core.ItemIdentifiers.SPADE, 1);
    player.getInventory().add(new core.Item(core.ItemDefinition.forId(core.ItemIdentifiers.SPADE).getNoteId(), 1), false);
  } });
  assert.equal(run.status, "finished", run.error);
  assert.ok(run.logs.some((line) => line === "It has no spade left to dig with"), run.logs.join("; "));
});

test("without a tablet it finds the ladder again after the chest, though the doors have moved", async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, chests, died } = await runBarrows(t, { seed, arrange: ({ player, core }) => {
      const tablet = core.ItemIdentifiers.BARROWS_TELEPORT;
      player.getInventory().deleteNumber(tablet, player.getInventory().getAmount(tablet));
      assert.equal(player.getInventory().getAmount(tablet), 0);
    } });
    assert.equal(run.status, "finished", `seed ${seed}: ${run.error}`);
    assert.equal(chests[0]?.killed, 6);
    assert.equal(died, false);
  }
});

for (const tablet of [true, false]) test(`started again beside a chest it has looted, it leaves ${tablet ? "by tablet" : "by the ladder"} for the bank and counts no chest`, async (t) => {
  const s = await scenario(t, { at: HILL, seed: 1 });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: { skill: "expert" } })) applySetup(s.player, part, s.core);
  if (!tablet) {
    const id = s.core.ItemIdentifiers.BARROWS_TELEPORT;
    s.player.getInventory().deleteNumber(id, s.player.getInventory().getAmount(id));
  }
  const first = await s.runScript(SCRIPT, { skill: "expert", chests: 1 }, { maxTicks: 3000, until: () => looted.has(s.player) });
  assert.ok(first.reached, first.why);
  const { bank } = facts;
  const below = () => s.player.getLocation().getY() > 9000;
  assert.ok(below(), "still in the tunnels");
  const near = ([x, y]) => Math.max(Math.abs(s.player.getLocation().getX() - x), Math.abs(s.player.getLocation().getY() - y)) <= 5;
  const second = await s.runScript(SCRIPT, { skill: "expert", chests: 1 }, { maxTicks: 600, until: () => near(bank) });
  assert.ok(second.reached, second.why);
  assert.ok(second.logs.includes("The chest was looted already"), second.logs.join("\n"));
  assert.ok(!second.logs.some((line) => /^Chest \d+: looted/.test(line)), second.logs.join("\n"));
});

test("the way through the tunnels: the shortest one of the doors that open, out of a tunnel by its nearer end", () => {
  const { passages } = facts.tunnels;
  const joins = (a, b) => passages.findIndex(({ rooms }) => rooms.includes(a) && rooms.includes(b));
  const open = [joins(0, 1), joins(1, 2), joins(2, 5), joins(5, 4)];
  const { nextDoor } = Bot._test;
  assert.deepEqual(nextDoor(passages, open, 0, 4), { passage: joins(0, 1), room: 0 });
  assert.deepEqual(nextDoor(passages, open, 5, 4), { passage: joins(5, 4), room: 5 });
  assert.deepEqual(nextDoor(passages, open, { passage: joins(1, 2) }, 4), { passage: joins(1, 2), room: 2 });
  assert.equal(nextDoor(passages, open, 6, 4), null, "no door opens there");
});

test("the graves in turn: the standing brothers first, the one over the tunnels last", () => {
  const { nextGrave } = Bot._test;
  const none = Array(6).fill(false);
  assert.equal(nextGrave({ tunnel: null, searched: [] }, none), 1);
  assert.equal(nextGrave({ tunnel: 1, searched: [] }, none), 0, "the tunnels are under the first");
  assert.equal(nextGrave({ tunnel: 1, searched: [] }, none.map((_, index) => index !== 1)), 1, "and now it goes down");
  assert.equal(nextGrave({ tunnel: null, searched: [1, 0] }, Array(6).fill(true)), 3, "it looks for a way it does not know");
});

test("each doorway of a tunnel opens into the room it says", () => {
  const { rooms, passages } = facts.tunnels;
  for (const { rooms: ends, doors } of passages) {
    assert.deepEqual([...new Set(doors.map(({ room }) => room))].sort(), [...ends].sort());
    for (const { x, y, room } of doors) {
      const { minX, maxX, minY, maxY } = rooms[room];
      assert.ok(x >= minX - 1 && x <= maxX + 1 && y >= minY - 1 && y <= maxY + 1, `the door at ${x},${y} is at the wall of room ${room}`);
    }
  }
});
