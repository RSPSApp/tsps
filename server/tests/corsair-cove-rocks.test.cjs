// Run after `yarn build`: node --test tests/corsair-cove-rocks.test.cjs
//
// The Agility rocks between the Corsair Cove Resource Area and the Feldip hunter area, clicked with real packets on the
// real map: each rock has its own start tile (the two sides don't connect on foot nearby, so the nearer end can be the
// wrong side of the cliff), and the way up needs Haris's permission. The climb's own ticks are in agility.test.cjs.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "dragon_slayer_i";
h.tick = h.worldTick;
const UP = { id: 31758, at: [2488, 2898], start: [2489, 2898], end: [2485, 2898] }; // ds2_corsair_shortcut_bottom
const DOWN = { id: 31759, at: [2486, 2898], start: [2485, 2898], end: [2489, 2898] }; // ds2_corsair_shortcut_top
const PERMISSION = "corsair-cove:resource-entry";
const UNWORTHY = "You have not yet proved yourself worthy enough to enter that area.";

before(() => h.setup([[2432, 2880], [2496, 2880], [2432, 2816], [2496, 2816]]));
after(() => h.teardown());

const tile = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];
const xp = ({ player }) => player.getSkillManager().getExperience(h.core.Skill.AGILITY);

function climber(t, at, { quest = true, permitted = true, level = 30 } = {}) {
  const stage = quest ? h.quest().completionValue : 0;
  const f = h.actor(t, { at: [...at, 0], stage, done: [], attributes: { [PERMISSION]: permitted } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, level);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, level, false);
  f.xp = xp(f);
  return f;
}

async function click(f, rock) {
  await h.dispatch(f, { type: "object_option", id: rock.id, x: rock.at[0], y: rock.at[1], clickType: 1 });
  h.ticks(f, 30);
}

test("Climb-up is reached from the hunter area's tiles that are nearer the top of the cliff", async (t) => {
  for (const at of [[2486, 2909], [2485, 2910], [2484, 2908], [2483, 2913], [2481, 2908], [2490, 2898]]) {
    const f = climber(t, at);
    await click(f, UP);
    assert.deepEqual(tile(f), UP.end, `from ${at}: ${JSON.stringify(f.messages.map((m) => m.text))}`);
    assert.equal(xp(f) - f.xp, 2, `from ${at}`);
  }
});

test("Climb-down is reached from the resource area's tiles that are nearer the foot of the cliff", async (t) => {
  for (const at of [[2487, 2883], [2487, 2884], [2487, 2885], [2484, 2896]]) {
    const f = climber(t, at);
    await click(f, DOWN);
    assert.deepEqual(tile(f), DOWN.end, `from ${at}: ${JSON.stringify(f.messages.map((m) => m.text))}`);
    assert.equal(xp(f) - f.xp, 2, `from ${at}`);
  }
});

test("the rock at the far end never climbs the other way", async (t) => {
  for (const [rock, at] of [[UP, UP.end], [DOWN, DOWN.end]]) {
    const f = climber(t, at);
    await click(f, rock);
    assert.equal(xp(f), f.xp, "no climb");
    assert.ok(!f.messages.some((m) => /You climb/.test(m.text)));
    assert.ok(f.messages.some((m) => m.text === "I can't reach that!"), JSON.stringify(f.messages));
  }
});

test("the climb up needs Haris's permission, the climb down doesn't", async (t) => {
  const up = climber(t, UP.start, { permitted: false });
  await click(up, UP);
  assert.deepEqual(tile(up), UP.start);
  assert.equal(xp(up), up.xp);
  assert.equal(h.shown(up)?.text, UNWORTHY);

  const down = climber(t, DOWN.start, { permitted: false });
  await click(down, DOWN);
  assert.deepEqual(tile(down), DOWN.end, "a player up there without permission can always leave");

  const noQuest = climber(t, UP.start, { quest: false, permitted: false });
  await click(noQuest, UP);
  assert.deepEqual(tile(noQuest), UP.start);
  assert.equal(h.shown(noQuest), null, "the shortcut's own refusal, not Haris's box");
  assert.ok(noQuest.messages.some((m) => m.text === "You need to complete Dragon Slayer I to use this shortcut."), JSON.stringify(noQuest.messages));
});
