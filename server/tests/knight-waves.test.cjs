// Run after `yarn build`: node --test tests/knight-waves.test.cjs
// The Knight Waves Training Ground on the real plugins, map and packets, as recording local 1003266 shows it: the
// private room, the eight knights in turn, the drains, the rules, the ways out and the reward.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, converse, actor, tile, varbit, says, npcsOf, until } = require("./kings-ransom-harness.cjs");
const Common = require("../plugins/minigames/knightwaves/Common.KnightWaves");
const Room = require("../plugins/minigames/knightwaves/Room.KnightWaves");

const OUT = [2750, 3506, 2], SQUIRE = 4353, MERLIN = 3529;
const WAVE = "knight-waves:wave", REWARDS = "knight-waves:rewards";

before(() => h.setup([[2759, 3507]]));
after(() => h.teardown());

function visitor(t, { wave = 0, stage = 85, attributes = {} } = {}) {
  const f = actor(t, stage, OUT, { attributes: { [WAVE]: wave, ...attributes } });
  for (const skill of h.core.Skill.values()) f.player.getSkillManager().setMaxLevels(skill, 80, false).setCurrentLevels(skill, 80, false);
  return f;
}
const door = (f, y = 3507) => h.dispatch(f, { type: "object_option", id: y === 3507 ? 25594 : 25595, x: 2751, y, clickType: 1 });
async function enter(t, options) {
  const f = visitor(t, options);
  await door(f);
  await until(f, () => Room.sessionOf(f.player), 8);
  h.ticks(f, 3);
  return f;
}
const knight = (f) => Room.sessionOf(f.player)?.npc ?? null;
const wave = (f) => f.player.getAttribute(WAVE);
/** The knight starts to fall. */
const fell = (f) => h.PM.emitNpcDeathAnimation({ npc: knight(f), killer: f.player });
const level = (f, name) => f.player.getSkillManager().getCurrentLevel(h.core.Skill[name]);
const hit = (f, accurate, damage) => h.PM.emitCombatHitResolved({ attacker: knight(f), target: f.player, hit: {
  isAccurate: () => accurate, getTotalDamage: () => damage, getHits: () => [], getCombatType: () => h.core.CombatType.MELEE, getHandleAfterHitEffects: () => false,
} });

for (const y of [3507, 3508]) {
  test(`the door at ${y}: a private room, its warning, and Bedivere two ticks later`, async (t) => {
    const f = visitor(t);
    await door(f, y);
    await until(f, () => Room.sessionOf(f.player), 8);
    assert.ok(says(f, "Remember, only melee combat is allowed in here."));
    assert.ok(f.player.getPrivateArea(), "a copy of the room");
    assert.equal(knight(f), null);
    assert.equal(f.player.getPrivateArea().allowSummonPet(f.player), false);
    h.ticks(f, 3);
    assert.equal(knight(f).getId(), 4361);
    assert.equal(knight(f).getCombat().getTarget() === f.player, true);
    const other = await enter(t);
    assert.equal(other.player.getPrivateArea() === f.player.getPrivateArea(), false);
  });
}

test("who may not go in is told why", async (t) => {
  for (const [options, line] of [
    [{ stage: 80 }, "You need to have completed the King's Ransom Quest to gain access to the Knight Waves."],
    [{ wave: 8 }, "You have already completed the Knight Waves."],
    [{ attributes: { "pets:current": { isRegistered: () => true } } }, "Followers are not allowed in the Knight Waves. You'll need to put it away if you wish to enter."],
  ]) {
    const f = visitor(t, options);
    await door(f);
    h.ticks(f, 4);
    assert.equal(h.shown(f)?.text, line);
    assert.equal(Room.sessionOf(f.player), null);
    f.player.setAttribute("pets:current", undefined);
  }
});

test("the eight in order, each as the last one falls; then outside with Merlin and the reward, once", async (t) => {
  const f = await enter(t);
  const xp = () => ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"].map((name) => f.player.getSkillManager().getExperience(h.core.Skill[name]));
  const start = xp();
  for (let index = 0; index < 7; index++) {
    assert.equal(knight(f).getId(), 4361 - index);
    fell(f);
    assert.deepEqual([wave(f), varbit(f, 3909)], [index + 1, index + 1]);
    assert.equal(knight(f)?.getId(), 4360 - index, "on the same tick");
  }
  fell(f);
  assert.equal(wave(f), 7, "the last one counts when Merlin has him out");
  h.ticks(f, 4);
  assert.deepEqual([tile(f), wave(f), varbit(f, 3909)], [OUT, 8, 8]);
  assert.deepEqual(xp().map((value, index) => value - start[index]), [20000, 20000, 20000, 20000]);
  await Promise.resolve(); // he comes once the room is behind them
  assert.equal(npcsOf(f, MERLIN).length, 1);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["Merlin", "Well done, young adventurer. You truly are a worthy knight."]);
  const said = await converse(f, () => {});
  assert.ok(said.some((l) => l.includes("You may also speak to Merlin to set your respawn point to Camelot.")));
  assert.deepEqual(f.player.getAttribute("respawn-point:unlocked"), ["camelot"]);
  assert.notEqual(varbit(f, 3910), 1, "his respawn is his own until he asks Merlin");
  h.PM.emitCustomEvent("knight-waves:completed", { player: f.player });
  assert.deepEqual(xp().map((value, index) => value - start[index]), [20000, 20000, 20000, 20000]);
  h.ticks(f, 20);
  assert.equal(npcsOf(f, MERLIN).length, 0);
});

test("leaving, logging out or teleporting as Lancelot falls still wins", async (t) => {
  for (const leave of [
    (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
    (f) => { f.player.moveTo(new h.core.Location(2757, 3478, 0)); h.ticks(f, 2); },
  ]) {
    const f = await enter(t, { wave: 7 });
    fell(f);
    leave(f);
    await Promise.resolve();
    assert.deepEqual([wave(f), f.player.getAttribute(REWARDS), npcsOf(f, MERLIN).length, h.shown(f)?.text], [8, true, 0, undefined]);
  }
});

const DRAINS = [["STRENGTH"], ["DEFENCE"], ["STRENGTH"], ["ATTACK"], ["DEFENCE"], ["ATTACK"], ["DEFENCE"], ["DEFENCE", "STRENGTH"]];
for (const [index, drained] of DRAINS.entries()) {
  test(`${Common.KNIGHTS[index].name} drains ${drained.join(" and ")}, with or without damage`, async (t) => {
    const f = await enter(t, { wave: index });
    const names = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC"];
    // The knight has been fighting since he came: start from full.
    for (const name of names) f.player.getSkillManager().setCurrentLevels(h.core.Skill[name], 80, false);
    hit(f, true, 0);
    assert.deepEqual(names.filter((name) => level(f, name) === 75), names.filter((name) => drained.includes(name)));
    hit(f, false, 0);
    assert.equal(level(f, drained[0]), 75, "a miss drains nothing");
    f.player.getSkillManager().setCurrentLevels(h.core.Skill[drained[0]], 3, false);
    hit(f, true, 4);
    assert.equal(level(f, drained[0]), 0);
  });
}

test("Ranged and Magic: Merlin says so, then the chat does; melee is fought and Prayer is not", async (t) => {
  const f = await enter(t);
  const attack = (type) => h.PM.emitCanAttackDecision(f.player, knight(f), { type: () => type });
  const { CombatType } = h.core;
  assert.notEqual(attack(CombatType.MELEE).allow, false);
  const first = attack(CombatType.RANGED);
  assert.deepEqual([first.allow, first.message ?? null], [false, null]);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["Merlin", "Only melee combat is permitted in this training ground."]);
  const refused = "Only melee combat is permitted in this training ground.";
  assert.equal(attack(CombatType.MAGIC).allow, false);
  assert.equal(says(f, refused), false, "not before he is continued");
  await h.converse(f, () => {});
  assert.ok(says(f, refused), "t1021");
  assert.equal(h.PM.emitPrayerDisabled(f.player, 0)?.message, "Prayer isn't allowed during this hand to hand combat.");
});

test("a knight stands in his smoke before he comes: two ticks after another's fall, none for the first", async (t) => {
  const comesAfter = (f) => {
    const npc = knight(f);
    let ticks = 0;
    while (!npc.getCombat().getTarget() && ticks < 8) { h.ticks(f, 1); ticks++; }
    return ticks;
  };
  const f = visitor(t);
  await door(f);
  await until(f, () => knight(f), 12);
  assert.equal(comesAfter(f), 1);
  fell(f);
  assert.equal(comesAfter(f), 3, "t407-410");
});

test("a death is safe: the west wall, the items and the knight kept", async (t) => {
  const f = await enter(t, { wave: 3 });
  assert.equal(h.PM.emitShouldDropItemsOnDeath(f.player, null), false);
  const before = { player: f.player, preventDeath: false };
  h.PM.emitPlayerBeforeDeath(before);
  assert.equal(before.announce, false);
  assert.equal(h.PM.emitPlayerDeath({ player: f.player, killer: null, itemsLost: false, handled: false }), true);
  assert.deepEqual([tile(f), wave(f), Room.sessionOf(f.player)], [[2751, 3503, 2], 3, null]);
  assert.equal(npcsOf(f, 4358).length, 0);
});

test("the door out keeps the knight; so does a logout, saved outside", async (t) => {
  const f = await enter(t, { wave: 2 });
  const [x, y] = tile(f);
  await h.dispatch(f, { type: "object_option", id: 25594, x: x - 2, y, clickType: 1 });
  await until(f, () => !Room.sessionOf(f.player), 12);
  assert.deepEqual([tile(f), wave(f), npcsOf(f, 4359).length], [OUT, 2, 0]);
  const g = await enter(t, { wave: 2 });
  h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() });
  assert.deepEqual([tile(g), wave(g)], [OUT, 2]);
});

test("a knight kept waiting leaves without a word until the next visit", async (t) => {
  const f = await enter(t);
  const messages = f.messages.length;
  Room.sessionOf(f.player).deadline = 0;
  h.ticks(f, 2);
  assert.deepEqual([knight(f), npcsOf(f, 4361).length, wave(f)], [null, 0, 0]);
  h.ticks(f, 5);
  assert.equal(knight(f), null);
  assert.equal(f.messages.length, messages);
});

test("saved on the old shared floor, they wake outside", (t) => {
  const f = visitor(t);
  f.player.setLocation(new h.core.Location(2759, 3507, 2));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(tile(f), OUT);
});

test("the squire: the rules once, then his short greeting, then the way back in", async (t) => {
  const f = visitor(t);
  const squire = h.spawn(f, SQUIRE, [2750, 3505, 2]);
  const talk = (...picks) => converse(f, () => h.talk(f, squire), picks);
  const rules = await talk("Yes please.");
  assert.ok(rules[0].includes("Greetings, brave knight!"));
  assert.equal(varbit(f, 3908), 1);
  await h.choose(f, "Tell me about the rewards.");
  await converse(f, () => {});
  assert.ok((await talk("No, thank you."))[0].includes("Is there anything I can do for you?"));
  f.player.setAttribute(WAVE, 3);
  assert.ok((await talk("No")).at(-1).includes("Very well, perhaps another time."));
  const back = await converse(f, () => h.talk(f, squire), ["Yes"]);
  assert.ok(back.some((l) => l.includes("Let us begin...")));
  assert.ok(Room.sessionOf(f.player));
  const done = visitor(t, { wave: 8 });
  assert.ok((await converse(done, () => h.talk(done, h.spawn(done, SQUIRE, [2750, 3505, 2])))).at(-1).includes("you cannot re-enter"));
});

test("knight-waves:auto-complete counts all eight with the unlocks and no XP", (t) => {
  const f = visitor(t);
  const before = f.player.getSkillManager().getExperience(h.core.Skill.ATTACK);
  h.PM.emitCustomEvent("knight-waves:auto-complete", { player: f.player });
  assert.deepEqual([wave(f), f.player.getAttribute(REWARDS), f.player.getAttribute("respawn-point:unlocked")], [8, true, ["camelot"]]);
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.ATTACK), before);
});
