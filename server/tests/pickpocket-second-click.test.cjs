// Run after `yarn build`: node --test tests/pickpocket-second-click.test.cjs
// A second Pickpocket click on the same NPC doesn't end pickpocketing that repeats itself (a Deadman charm, the league
// relics): real players, real click packets, a clock that moves 600 ms a tick.
// Source: rsprox 1104 (Larcenist), ticks 13967 and 34163: a click on the tick an attempt succeeds, and the next attempt
// still comes a tick later.
const assert = require("node:assert/strict");
const { after, afterEach, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.PM.pluginConfigCache = { "DeadmanMode:enabled": true };

const MAN = 3106; // Talk-to, Attack, Pickpocket
const TALK = 1;
const ATTACK = 2;
const PICKPOCKET = 3;
const NIMBLENESS = 30676;
const DODGY_NECKLACE = 21143;
const PRACTICE = [3222, 3222, 0];
const REPEATERS = {
  "Nimbleness charm": { profile: "deadman", charm: true },
  Trickster: { profile: "league", type: 4, relics: { 0: 3 } },
  "Dodgy Deals": { profile: "league", type: 5, relics: { 1: 3 } },
  Larcenist: { profile: "league", type: 6, relics: { 4: 2 } },
};
const realNow = Date.now;
const realRandom = Math.random;
let clock = realNow();
let core;

before(async () => {
  await h.setup([PRACTICE]);
  core = h.core;
  Date.now = () => clock;
});
afterEach(() => { Math.random = realRandom; });
after(() => {
  Date.now = realNow;
  h.teardown();
});

function thief(t, { profile, type, relics, charm }) {
  const attributes = type ? { "league:type": type, "league:relics": relics } : { "deadman:protection-end-online": 0 };
  const f = h.actor(t, { at: PRACTICE, done: [], attributes });
  const { player } = f;
  player.setRegistered(true);
  player.setProfile(profile);
  player.setLocation(new core.Location(...PRACTICE));
  const skills = player.getSkillManager();
  skills.setMaxLevels(core.Skill.THIEVING, 99);
  skills.setCurrentLevel(core.Skill.THIEVING, 99, false);
  if (charm) player.getInventory().add(new core.Item(NIMBLENESS, 1), false);
  f.man = h.spawn(f, MAN, [PRACTICE[0] + 1, PRACTICE[1], 0]);
  clock += 60000;
  h.tick(f);
  return f;
}

const attemptTicks = (f) => f.messages.filter(({ text }) => /attempt to pick/.test(text)).map(({ tick }) => tick);

/** `clicks`: the options clicked on the man by tick, the first Pickpocket at tick 0. Returns the attempts' ticks. */
async function run(f, clicks, ticks = 14) {
  const start = f.tick + 1;
  for (let i = 0; i < ticks; i++) {
    for (const clickType of clicks[i] ?? []) await f.connection.dispatch([{ type: "npc_option", index: f.man.getIndex(), clickType }]);
    h.tick(f);
    clock += 600;
  }
  return attemptTicks(f).map((tick) => tick - start);
}

const EVERY_OTHER = [0, 2, 4, 6, 8, 10, 12];

for (const [name, setup] of Object.entries(REPEATERS)) {
  const succeed = () => { if (setup.charm) Math.random = () => 0; };

  test(`${name}: a second Pickpocket click on any tick leaves an attempt every 2 ticks`, async (t) => {
    succeed();
    assert.deepEqual(await run(thief(t, setup), { 0: [PICKPOCKET] }), EVERY_OTHER, "no second click");
    for (const at of [0, 1, 2, 3, 4, 5]) {
      const clicks = { 0: [PICKPOCKET] };
      clicks[at] = [...(clicks[at] ?? []), PICKPOCKET];
      assert.deepEqual(await run(thief(t, setup), clicks), EVERY_OTHER, `second click ${at} ticks later`);
    }
  });

  test(`${name}: Pickpocket clicks on every tick give no extra attempt`, async (t) => {
    succeed();
    const clicks = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [i, [PICKPOCKET, PICKPOCKET]]));
    assert.deepEqual(await run(thief(t, setup), clicks), EVERY_OTHER);
  });

  test(`${name}: another click still ends it, also after a second Pickpocket click`, async (t) => {
    succeed();
    for (const other of [TALK, ATTACK]) {
      for (const at of [1, 2, 3]) {
        const attempts = EVERY_OTHER.filter((tick) => tick <= at);
        assert.deepEqual(await run(thief(t, setup), { 0: [PICKPOCKET], [at]: [other] }), attempts, `option ${other} at ${at}`);
        assert.deepEqual(await run(thief(t, setup), { 0: [PICKPOCKET], [at]: [PICKPOCKET, other] }), attempts, `Pickpocket, then option ${other} at ${at}`);
      }
    }
  });
}

test("Nimbleness charm: a second Pickpocket click while a dodgy necklace blocks the strike, or after it, leaves the pace alone", async (t) => {
  const saved = (clicks) => {
    const f = thief(t, REPEATERS["Nimbleness charm"]);
    f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(DODGY_NECKLACE, 1));
    // Every pick fails (high rolls), and the necklace's own 25% roll saves every time.
    Math.random = () => (new Error().stack.includes("dodgyNecklaceProtects") ? 0 : 0.999);
    return run(f, clicks);
  };
  assert.deepEqual(await saved({ 0: [PICKPOCKET] }), [0, 3, 6, 9, 12], "no second click");
  for (const at of [0, 1, 2, 3, 4, 5]) {
    const clicks = { 0: [PICKPOCKET] };
    clicks[at] = [...(clicks[at] ?? []), PICKPOCKET];
    const attempts = await saved(clicks);
    assert.ok(attempts.length >= 5, `second click ${at} ticks later: ${attempts}`);
    assert.ok(attempts.every((tick, i) => i === 0 || tick - attempts[i - 1] >= 2), `never faster: ${attempts}`);
  }
  assert.deepEqual(await saved({ 0: [PICKPOCKET], 1: [PICKPOCKET, TALK] }), [0], "Talk-to ends it");
});

test("Nimbleness charm: a Pickpocket click during the stun doesn't bring the attempts back", async (t) => {
  Math.random = () => 0.999;
  assert.deepEqual(await run(thief(t, REPEATERS["Nimbleness charm"]), { 0: [PICKPOCKET], 3: [PICKPOCKET], 4: [PICKPOCKET] }), [0]);
});
