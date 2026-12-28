// Run after `yarn build`: node --test tests/murder-mystery-evidence.test.cjs
//
// When the guard takes the evidence, as five public rsprox.com recordings on normal worlds show it
// (e044cb3f3e144241b5dc8ff3fa9357ec ticks 790-801 and four more). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HOUSE_GUARD = 6194;
const PLAYER_AT = [2739, 3576, 0], GUARD_AT = [2739, 3577, 0];
const CAROL = 3, PROVEN = (1 << 1) | (1 << 2), POISON_PROOF = 3;
const HAND_OVER = "You hand over all the evidence.", REWARD = "Please accept this reward from the family!";
const COINS = 100, REWARD_COINS = 2000, CRAFTING_XP = 1406;
const TALK = ["I know who did it!"];
let I, evidence;

before(async () => {
  h.key = "murder_mystery";
  await h.setup([[2740, 3570]]);
  I = h.core.ItemIdentifiers;
  evidence = [I.CRIMINALS_DAGGER, I.CRIMINALS_THREAD, I.PUNGENT_POT, I.KILLERS_PRINT, I.CAROLS_PRINT, I.SILVER_BOTTLE];
});
after(() => h.teardown());

function meet(t) {
  const f = h.actor(t, { at: PLAYER_AT, stage: 1, done: [], attributes: {
    "quest.murder_mystery.murderer": CAROL, "quest.murder_mystery.evidence": PROVEN,
    "quest.murder_mystery.poison": POISON_PROOF, "murder-mystery:poison-stories": 1 << CAROL,
  } });
  for (const id of [...evidence, I.BUCKET]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  f.player.getInventory().add(new h.core.Item(I.COINS, COINS), false);
  return { f, guard: h.spawn(f, HOUSE_GUARD, GUARD_AT) };
}
const amount = (f, id) => f.player.getInventory().getAmount(id);
const carried = (f) => evidence.filter((id) => amount(f, id) > 0).length;
const xp = (f) => f.player.getSkillManager().getExperience(h.core.Skill.CRAFTING);

/** Plays the hand-in until the line `text` is up, or to its end. */
async function play(f, guard, text = null) {
  await h.talk(f, guard);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line || line.text === text) break;
    if (line.who === "menu") await h.choose(f, TALK[0]);
    else await h.continueLine(f);
  }
  if (text !== null) assert.equal(h.shown(f)?.text, text);
}
const LEAVE = {
  "walking off": (f) => h.dispatch(f, { type: "move", worldX: 2739, worldY: 3574, modifierFlags: 0 }),
  "a teleport": (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); },
};

test("the evidence goes with 'Please accept this reward', the rewards come once that is continued", async (t) => {
  const { f, guard } = meet(t);
  const before = xp(f);
  await play(f, guard, HAND_OVER);
  assert.equal(carried(f), evidence.length, "still carried while the box is up");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, REWARD);
  assert.deepEqual([carried(f), amount(f, I.BUCKET), amount(f, I.COINS), xp(f) - before, h.stage(f)], [0, 1, COINS, 0, 1]);
  await h.continueLine(f);
  assert.deepEqual([amount(f, I.COINS), xp(f) - before, h.stage(f)], [COINS + REWARD_COINS, CRAFTING_XP, 2]);
});

for (const [name, leave] of Object.entries(LEAVE)) {
  test(`${name} on the box keeps the evidence; on the next line the guard keeps it and still pays later`, async (t) => {
    const early = meet(t);
    await play(early.f, early.guard, HAND_OVER);
    await leave(early.f);
    await h.continueLine(early.f);
    h.ticks(early.f, 3);
    assert.deepEqual([carried(early.f), h.stage(early.f)], [evidence.length, 1]);

    const { f, guard } = meet(t);
    const before = xp(f);
    await play(f, guard, REWARD);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual([carried(f), amount(f, I.COINS), h.stage(f)], [0, COINS, 1]);
    if (name !== "walking off") return;
    await play(f, guard);
    assert.deepEqual([amount(f, I.COINS), xp(f) - before, h.stage(f)], [COINS + REWARD_COINS, CRAFTING_XP, 2]);
    await play(f, guard);
    assert.equal(amount(f, I.COINS), COINS + REWARD_COINS, "paid once");
  });
}

test("a player back with only the saved progress is still paid", async (t) => {
  const { f, guard } = meet(t);
  await play(f, guard, REWARD);
  const saved = f.player.getAttribute("quest.murder_mystery.evidence");
  const next = h.actor(t, { at: PLAYER_AT, stage: 1, done: [], attributes: {
    "quest.murder_mystery.murderer": CAROL, "quest.murder_mystery.evidence": saved, "quest.murder_mystery.poison": POISON_PROOF,
  } });
  await play(next, h.spawn(next, HOUSE_GUARD, GUARD_AT));
  assert.equal(h.stage(next), 2);
});

test("two continues in one tick take and pay once", async (t) => {
  const { f, guard } = meet(t);
  await play(f, guard, HAND_OVER);
  const box = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };
  await f.connection.dispatch([box, box]);
  h.ticks(f, 3);
  assert.deepEqual([carried(f), amount(f, I.COINS)], [0, COINS]);
  await play(f, guard);
  assert.deepEqual([amount(f, I.COINS), h.stage(f)], [COINS + REWARD_COINS, 2]);
});
