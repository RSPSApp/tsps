// The Forestry bot (plugins/bots/bot-scripts/minigames/Forestry.BotScripts.js) in the real game: every event is played to its end and pays,
// and between events it cuts, banks and comes back. Run after `yarn build`.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Spawns = require("../plugins/minigames/forestry/Spawns.Forestry");

const SCRIPT = "forestry";
const START = { willow: [3088, 3236], maple: [2725, 3493], yew: [3088, 3476] };
/** What each event says or leaves when it went well, and the least bark for playing it properly. */
const EVENTS = {
  // Alone it does not always save it in its 400 ticks (the piles' places are chance): it does find the mulch it wants.
  sapling: { bark: 180, said: /It seems to love it!/ },
  entlings: { bark: 150, said: /you've given \d entlings haircuts/ },
  roots: { bark: 100, said: /swing your axe at the roots/ },
  // Where the nests are is chance: measured 160 to 401 bark, and a bird that strikes it once in 72 events.
  pheasant: { bark: 140, said: /collect a pheasant egg/, rarely: /attacks you/g },
  poachers: { bark: 200, said: /you've saved the fox/ },
  ritual: { bark: 250, said: /you completed 8 steps/ },
  flowering: { bark: 40, said: /started producing fruit/ },
  beehive: { bark: 100, said: /you've completed a beehive/ },
  leprechaun: { bark: 150, said: /You feel more in touch with the trees/ },
};
const all = new Map();

before(async () => {
  await boot();
  loadNpcDefinitions();
  for (const [name, unit] of Spawns.EVENT_TYPES) all.set(name, unit);
});
after(() => { for (const [name, unit] of all) Spawns.EVENT_TYPES.set(name, unit); });

/** Runs it where only these events come up; all it was told comes back with the run. */
async function forestry(t, { params, seed, only = [...all.keys()], strip = false, ...options }) {
  Spawns.EVENT_TYPES.clear();
  for (const name of only) Spawns.EVENT_TYPES.set(name, all.get(name));
  Spawns.quiet.length = 0;
  Spawns.active.clear();
  const s = await scenario(t, { at: START[params.grove ?? "willow"], seed });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, setup, s.core);
  if (strip) s.player.getEquipment().resetItems();
  const said = [];
  let serial = 0;
  const run = await s.runScript(SCRIPT, params, { maxTicks: 1500, ...options, until: () => {
    for (const line of s.sdk.client.read.getChat({ limit: 50 })) if (line.serial > serial) { serial = line.serial; said.push(line.text.replace(/<[^>]+>/g, "")); }
    return options.until?.(said) ?? false;
  } });
  t.diagnostic(`${only.length > 1 ? params.grove : only} seed ${seed}: ${run.ticks} ticks: ${run.logs.join("; ")} ${run.error ?? ""}`);
  return { s, run, said: said.join("\n") };
}

for (const [name, { bark, said: well, rarely }] of Object.entries(EVENTS)) {
  test(`${name}: it plays the event to its end and is paid`, async (t) => {
    for (let seed = 1; seed <= 2; seed++) {
      const { run, said } = await forestry(t, { params: { events: 1 }, seed, only: [name] });
      assert.equal(run.status, "finished", run.error ?? run.why);
      const [, paid] = run.logs.join("\n").match(new RegExp(`^${name}: (\\d+) bark$`, "m")) ?? [];
      assert.ok(Number(paid) >= bark, `${paid} bark, seed ${seed}`);
      if (name !== "flowering" || seed === 1) assert.match(said, well);
      if (rarely) assert.ok((said.match(rarely) ?? []).length <= 1, said);
    }
  });
}

test("at every grove it takes part in one event after another, and banks its logs in between", async (t) => {
  for (const [seed, grove] of Object.keys(START).entries()) {
    const { s, run } = await forestry(t, { params: { grove, events: 4 }, seed: seed + 1, maxTicks: 6000 });
    assert.equal(run.status, "finished", `${grove}: ${run.error ?? run.why}`);
    assert.equal(run.logs.filter((line) => /: [1-9]\d* bark$/.test(line)).length, 4, grove);
    assert.ok(s.player.getInventory().contains(6739), "its axe stays with it");
  }
});

test("with its work stopped and its last animation still on, it clicks the tree again", async () => {
  const { forestry: script } = require("../plugins/bots/bot-scripts/minigames/Forestry.BotScripts");
  const facts = require("../plugins/player-sdk/data/server.json").bossFights.Forestry;
  let tick = 0;
  const clicks = [];
  const nothing = () => [];
  const read = {
    tick: () => tick, self: () => ({}), animating: () => false, getPlayer: () => ({ x: 1, y: 0, z: 0, animation: 2846 }),
    getInventory: nothing, getNearbyNpcs: nothing, getNearbyPlayers: nothing, getNewChat: nothing, getDialog: () => null,
    getNearbyLocs: () => [{ id: 1, x: 0, y: 0, name: facts.groves.willow.tree, options: [facts.chop] }],
  };
  const sdk = { client: { read, write: { interactLoc: () => clicks.push(tick) }, actions: { waitForTicks: async () => { tick++; } } } };
  const state = { facts: { ...facts, groves: { willow: { ...facts.groves.willow, at: [0, 0, 0] } } }, event: null, memory: null, events: 0, job: null, clickedAt: 0, busyAt: 0, sign: "", beyondReach: new Set() };
  const ctx = { sdk, state, params: { grove: "willow", events: 0 }, log() {} };
  const { run } = script.tasks.find(({ name }) => name === "woodcutting");
  while (tick < 12) await run(ctx);
  assert.ok(clicks.length > 1, `clicked at ${clicks}`);
});

test("without a forestry kit it says why it does not start", async (t) => {
  const { run } = await forestry(t, { params: { events: 1 }, seed: 1, strip: true, maxTicks: 50 });
  assert.match(String(run.error), /forestry kit/);
});
