// Run after `yarn build`: node --test tests/pickpocket-stun-consume.test.cjs
// Failed pickpocket stuns allow eating food and drinking potions; eating while stunned extends
// the pickpocket lock by the food's attack delay without extending the movement stun, while
// non-pickpocket stuns continue to block food and potions (Wiki: Thieving#Pickpocketing, Stun (status)).
const assert = require("node:assert/strict");
const { after, afterEach, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const MAN = 3106;
const START = [3222, 3222, 0];
const SUCCEED = 0.5;
const FAIL = 0.999;
const realRandom = Math.random;
let core;
let I;

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  await h.setup([START]);
  core = h.core;
  I = core.ItemIdentifiers;
});
afterEach(() => { Math.random = realRandom; });
after(h.teardown);

const stunTicks = (f) => f.player.getTimers().getTicks(core.TimerKey.STUN);
const hp = (f) => f.player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
const prayer = (f) => f.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
const texts = (f) => f.messages.map(({ text }) => text);

/** Advances `n` game ticks, including the player's timers (`h.tick` omits `timers.process()`). */
function step(f, n = 1) {
  for (let i = 0; i < n; i++) {
    f.player.getTimers().process();
    h.tick(f);
  }
}

function thief(t, items = []) {
  const f = h.actor(t, { at: START, done: [], items });
  const { player } = f;
  for (const skill of [core.Skill.THIEVING, core.Skill.HITPOINTS, core.Skill.PRAYER]) {
    player.getSkillManager().setMaxLevels(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  f.npc = h.spawn(f, MAN, [START[0] + 1, START[1], 0]);
  f.npc.setScriptedMovement(true);
  f.option = f.npc.getCurrentDefinition(player).getActions().findIndex((option) => option === "Pickpocket") + 1;
  assert.ok(f.option > 0);
  player.getClickDelay().reset(1);
  // Advance past World.processCycle <= OWN_ATTACK_TICKS (3) on the first test.
  step(f, 4);
  return f;
}

async function clickPickpocket(f, random = SUCCEED) {
  Math.random = () => random;
  f.messages.length = 0;
  f.player.getClickDelay().reset(1);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: f.option }]);
  step(f);
}

/** Fails a pickpocket and ticks until the 9-tick stun lands (returns with `stunTicks(f) === 9`). */
async function failAndStun(f) {
  Math.random = () => FAIL;
  f.messages.length = 0;
  f.player.getClickDelay().reset(1);
  await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: f.option }]);
  for (let i = 0; i < 10 && stunTicks(f) === 0; i++) step(f);
  assert.equal(stunTicks(f), 9, "pickpocket failure lands a 9-tick stun");
  f.messages.length = 0;
}

async function clickItem(f, itemId, option) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  assert.ok(slot >= 0, `item ${itemId} present in inventory`);
  f.messages.length = 0;
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId, widgetId: 3214, option }]);
  step(f);
}

test("eating food while stunned from pickpocketing heals and extends the pickpocket lock by the food's attack delay", async (t) => {
  const f = thief(t, [I.SHARK]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 50, false);
  await failAndStun(f);

  // Eat shark on tick 1 of the stun (timers.process() ticks 9 -> 8, then packet eats shark).
  await clickItem(f, I.SHARK, "Eat");
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 0, "shark consumed");
  assert.ok(hp(f) > 50, "shark healed hitpoints");
  assert.equal(texts(f).includes("You're currently stunned!"), false, "no stun refusal");
  // Stun duration for movement is still 8 ticks remaining (not extended by eating).
  assert.equal(stunTicks(f), 8);

  // Advance 6 more ticks -> stun has 2 ticks left; on the next tick (tick 8), stun is 1 (last tick of movement stun).
  // Without eating, pickpocketing would unlock on tick 8; with shark's +3 attack delay, ticks 8, 9, 10 are locked.
  step(f, 6);
  assert.equal(stunTicks(f), 2);

  for (let extra = 0; extra < 3; extra++) {
    await clickPickpocket(f, SUCCEED);
    assert.equal(texts(f).some((line) => line.startsWith("You attempt")), false, `still locked on extra tick ${extra + 1} of 3`);
  }
  // Movement stun has expired (9 ticks elapsed) while the extended pickpocket lock held.
  assert.equal(stunTicks(f), 0);

  // On tick 11 (8 + 3 ticks after stun), pickpocketing succeeds again.
  await clickPickpocket(f, SUCCEED);
  assert.ok(texts(f).some((line) => line.startsWith("You attempt")), "pickpocket unlocks after the food's attack delay");
});

test("combo-eating shark + karambwan while stunned from pickpocketing extends the pickpocket lock by 3 + 2 ticks", async (t) => {
  const f = thief(t, [I.SHARK, I.COOKED_KARAMBWAN]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 40, false);
  await failAndStun(f);

  const sharkSlot = f.player.getInventory().getSlotForItemId(I.SHARK);
  const karambwanSlot = f.player.getInventory().getSlotForItemId(I.COOKED_KARAMBWAN);
  await f.connection.dispatch([
    { type: "inventory_action", slot: sharkSlot, itemId: I.SHARK, widgetId: 3214, option: "Eat" },
    { type: "inventory_action", slot: karambwanSlot, itemId: I.COOKED_KARAMBWAN, widgetId: 3214, option: "Eat" },
  ]);
  step(f);
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 0);
  assert.equal(f.player.getInventory().getAmount(I.COOKED_KARAMBWAN), 0);
  assert.equal(hp(f), 78, "both shark (+20) and karambwan (+18) healed");

  // 6 more ticks -> stun has 2 ticks left; next 5 ticks (ticks 8..12) are locked by shark (+3) + karambwan (+2).
  step(f, 6);
  for (let extra = 0; extra < 5; extra++) {
    await clickPickpocket(f, SUCCEED);
    assert.equal(texts(f).some((line) => line.startsWith("You attempt")), false, `still locked on extra tick ${extra + 1} of 5`);
  }
  await clickPickpocket(f, SUCCEED);
  assert.ok(texts(f).some((line) => line.startsWith("You attempt")), "pickpocket unlocks after 3 + 2 extra ticks");
});

test("drinking a potion while stunned from pickpocketing works and does not extend the pickpocket lock", async (t) => {
  const f = thief(t, [I.PRAYER_POTION_4_]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 40, false);
  await failAndStun(f);

  await clickItem(f, I.PRAYER_POTION_4_, "Drink");
  assert.equal(f.player.getInventory().getAmount(I.PRAYER_POTION_3_), 1, "potion dose consumed");
  assert.ok(prayer(f) > 40, "prayer restored");
  assert.equal(texts(f).includes("You're currently stunned and cannot use potions."), false);

  // 7 more ticks -> stun has 1 tick left; on the next tick (tick 9, stun === 0), pickpocketing unlocks on schedule.
  step(f, 7);
  assert.equal(stunTicks(f), 1);
  await clickPickpocket(f, SUCCEED);
  assert.equal(stunTicks(f), 0);
  assert.ok(texts(f).some((line) => line.startsWith("You attempt")), "potion did not delay pickpocketing");
});

test("eating after a successful pickpocket (not stunned) does not add a pickpocket lock", async (t) => {
  const f = thief(t, [I.SHARK]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 50, false);
  await clickPickpocket(f, SUCCEED);
  step(f);
  await clickItem(f, I.SHARK, "Eat");
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 0);

  await clickPickpocket(f, SUCCEED);
  assert.ok(texts(f).some((line) => line.startsWith("You attempt")), "no pickpocket lock when eating unstunned");
});

test("non-pickpocket stuns (and a stun that overwrites a pickpocket stun) still block food and potions", async (t) => {
  const f = thief(t, [I.SHARK, I.PRAYER_POTION_4_]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 50, false);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 40, false);

  // Direct combat/generic stun blocks both food and potions.
  core.CombatFactory.stunTicks(f.player, 6, true, { graphic: null, message: false });
  await clickItem(f, I.SHARK, "Eat");
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 1, "shark not eaten during combat stun");
  assert.ok(texts(f).includes("You're currently stunned!"));
  await clickItem(f, I.PRAYER_POTION_4_, "Drink");
  assert.equal(f.player.getInventory().getAmount(I.PRAYER_POTION_4_), 1, "potion not drunk during combat stun");
  assert.ok(texts(f).includes("You're currently stunned and cannot use potions."));

  // Clear stun & immunity, trigger a pickpocket stun, then overwrite TimerKey.STUN with another stun.
  f.player.getTimers().cancel(core.TimerKey.STUN);
  f.player.getTimers().cancel(core.TimerKey.STUN_IMMUNITY);
  await failAndStun(f);
  f.player.getTimers().registers(core.TimerKey.STUN, 5);
  await clickItem(f, I.SHARK, "Eat");
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 1, "overwritten stun blocks eating");
  assert.ok(texts(f).includes("You're currently stunned!"));
});

test("a second bite after the 9-tick stun ends, while the extended pickpocket lock still runs, extends the lock again", async (t) => {
  // Matches live rev 243 recordings 88f5bed6 (t8171->t8185) and 10eb95ac (t27233->t27247):
  // stun at S, bites at S+5 and S+9 -> pickpocket unlocks at S+14.
  const f = thief(t, [I.SHARK, I.SHARK]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 40, false);
  await failAndStun(f);

  // S+1..S+4 pass, then eat first shark on S+5 (lockUntil = S+8 + 3 = S+11).
  step(f, 4);
  await clickItem(f, I.SHARK, "Eat");
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 1);
  assert.equal(stunTicks(f), 4);

  // S+6..S+8 pass, then eat second shark on S+9 (movement stun just hit 0, lockUntil is S+11 -> extended to S+14).
  step(f, 3);
  await clickItem(f, I.SHARK, "Eat");
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 0);
  assert.equal(stunTicks(f), 0);

  // S+10, S+11, S+12, S+13 are all locked.
  for (let tick = 10; tick <= 13; tick++) {
    await clickPickpocket(f, SUCCEED);
    assert.equal(texts(f).some((line) => line.startsWith("You attempt")), false, `still locked at S+${tick}`);
  }
  // S+14 unlocks.
  await clickPickpocket(f, SUCCEED);
  assert.ok(texts(f).some((line) => line.startsWith("You attempt")), "pickpocket unlocks at S+14");
});

test("another stun already running when the pickpocket blow lands is not adopted as a pickpocket stun", async (t) => {
  const f = thief(t, [I.SHARK, I.PRAYER_POTION_4_]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 50, false);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 40, false);

  // Start a failing pickpocket, then apply a 12-tick non-pickpocket stun before the blow lands.
  await clickPickpocket(f, FAIL);
  core.CombatFactory.stunTicks(f.player, 12, true, { graphic: null, message: false });
  // Advance past the pickpocket blow (2 ticks); STUN_IMMUNITY keeps the 12-tick stun in place.
  step(f, 3);
  assert.ok(stunTicks(f) > 5, "original non-pickpocket stun still active");

  await clickItem(f, I.SHARK, "Eat");
  assert.equal(f.player.getInventory().getAmount(I.SHARK), 1, "shark refused during pre-existing stun");
  assert.ok(texts(f).includes("You're currently stunned!"));
  await clickItem(f, I.PRAYER_POTION_4_, "Drink");
  assert.equal(f.player.getInventory().getAmount(I.PRAYER_POTION_4_), 1, "potion refused during pre-existing stun");
  assert.ok(texts(f).includes("You're currently stunned and cannot use potions."));
});
