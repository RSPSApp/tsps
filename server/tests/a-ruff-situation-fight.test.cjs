// Run after `yarn build`: node --test tests/a-ruff-situation-fight.test.cjs
//
// The outlaws' fight as both recordings have it (669f0e7b t3164-3238, 88801563 t1483-1525).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const { h, each, actor, own, owned, spot, tick, until, says, goOn, beat, varbit, click, text, logout, relog, free, at, LUMBRIDGE } = X;
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const FIRST = 16527, SECOND = 16528, DOG = 16530, PUPPY = 16533;
const PLEAS = ["Stop it!", "Come on, I don't want to attack a dog.", "Why did I give up my firemaking apprenticeship for this!", "Get off me!",
  "Can I get a hand over here?", "Leave me alone!"];
let core;

before(async () => { ({ core } = await X.setup()); });
after(h.teardown);

/** At the camp as the light comes back: tick 0 is the one the four of them are there on. */
async function fighting(t, options) {
  const f = actor(t, { stage: 85, at: X.CAMP, ...options });
  await click(f, 16504, 1, 0);
  await until(f, says("You'll 'av to take 'em from us."));
  await goOn(f);
  tick(f, 2);
  assert.equal(h.stage(f), 90);
  return f;
}
const FOUR = [FIRST, SECOND, DOG, PUPPY];
const there = (f) => FOUR.filter((id) => own(f, id));
const said = (f, id, from) => f.log.filter(([at, kind, who]) => at >= from && kind === "say" && who === id).map(([at, , , words]) => [at - from, words]);

test("the four of them, her growl, a bark every six ticks, and the second outlaw's answer two ticks after each", async (t) => {
  const f = await fighting(t), zero = f.tick;
  assert.deepEqual([FIRST, SECOND, DOG, PUPPY].map((id) => spot(own(f, id))), [[3136, 3475], [3135, 3475], [3135, 3471], [3137, 3476]]);
  assert.equal(own(f, DOG).getFace().getDirection(), core.Direction.NORTH);
  const second = own(f, SECOND);
  const worst = [];
  for (let i = 0; i < 33; i++) { tick(f); worst.push(second.getHitpoints()); }
  assert.deepEqual(said(f, DOG, zero), [[1, "Grrr"], [6, "Bark bark"], [12, "Bark bark"], [18, "Bark bark"], [24, "Bark bark"], [30, "Bark bark"]]);
  const answers = said(f, SECOND, zero);
  assert.deepEqual(answers.map(([at]) => at), [8, 14, 20, 26, 32]);
  assert.ok(answers.every(([, words]) => PLEAS.includes(words)));
  assert.deepEqual(spot(own(f, DOG)), [3135, 3474], "she stands before him");
  assert.deepEqual(spot(second), [3135, 3475], "he stays where he is");
  assert.ok(Math.min(...worst) >= 18, `bitten for ${20 - Math.min(...worst)} at most`);
  assert.deepEqual([own(f, FIRST).getMaxHitpoints(), second.getMaxHitpoints()], [20, 20]);
  assert.ok(own(f, FIRST).getCombat().getTarget() === f.player, "the first outlaw is the player's to fight");
  assert.deepEqual(f.log.filter(([at, kind, id]) => at >= zero && kind === "synth" && id === 12127).map(([at]) => at - zero), [1]);
});

for (const [window, bark, lethal, draw, type, damage, fill, clickAt, hp] of [
  ["A3190", 24, 24, 0, 13, 0, 30, 29, 20],
  ["B1503", 18, 19, 0.999999, 17, 2, 27, 21, 19],
]) test(window + ": silent bite as the first outlaw dies, then the player attacks", async (t) => {
  const f = await fighting(t), zero = f.tick, second = own(f, SECOND);
  tick(f, lethal);
  own(f, FIRST).setHitpoints(0);
  assert.deepEqual(said(f, DOG, zero + bark)[0], [0, "Bark bark"]);
  const real = Math.random;
  try {
    Math.random = () => draw;
    tick(f, bark + 2 - lethal);
  } finally { Math.random = real; }
  assert.ok(f.log.some(([at, kind, id, anim]) => at === f.tick && kind === "animation" && id === SECOND && anim === 388));
  assert.deepEqual(f.player.getSession().hitView(second.getTickHits().at(-1), false), { type, damage });
  const bar = second.getHealthBar() ?? { id: 0, width: 30 };
  assert.deepEqual([bar.id, Math.floor(bar.width * second.getHitpoints() / second.getMaxHitpoints())], [0, fill]);
  assert.deepEqual(said(f, SECOND, zero + bark), []);
  tick(f, clickAt - bark - 3);
  await X.send(f, { type: "npc_option", index: second.getIndex(), clickType: 2 });
  tick(f, window === "A3190" ? 1 : 2);
  assert.deepEqual([second.getHitpoints(), second.getMaxHitpoints()], [hp, 20]);
});

test("the second outlaw is let be once the player turns on him, and she goes on barking", async (t) => {
  const f = await fighting(t);
  beat(f, FIRST);
  await X.send(f, { type: "npc_option", index: own(f, SECOND).getIndex(), clickType: 2 });
  tick(f, 2);
  const from = f.tick;
  tick(f, 24);
  assert.equal(said(f, SECOND, from).length, 0);
  assert.equal(said(f, DOG, from).filter(([, words]) => words === "Bark bark").length, 4);
});

test("the outlaws' swings and parries are the recorded ones", async (t) => {
  const f = await fighting(t);
  for (const id of [FIRST, SECOND]) {
    const outlaw = own(f, id);
    assert.deepEqual([outlaw.getAttackAnim(), outlaw.getBlockAnim(), outlaw.getDefinition().getDeathAnim()], [390, 388, 836]);
  }
  // These two alone: another NPC of the same id is as the data has it.
  const other = h.spawn(f, SECOND, [3140, 3466, 0]);
  assert.equal(other.getMaxHitpoints(), other.getDefinition().getHitpoints());
});

test("the outlaws are heard attacking, being hit and dying, each by the recorded sound", async (t) => {
  for (const id of [FIRST, SECOND]) await each(async (t2) => {
    const f = await fighting(t2), heard = (sound) => f.log.some(([, kind, what]) => ["synth", "sound"].includes(kind) && what === sound);
    own(f, id).getCombat().attack(f.player);
    for (let i = 0; i < 20 && !heard(2500); i++) tick(f);
    assert.equal(heard(3533), false);
    CombatFactory.executeHit(new PendingHit(f.player, own(f, id), CombatFactory.MELEE_COMBAT, 0));
    tick(f, 2);
    assert.deepEqual([heard(2500), heard(3533)], [true, true], `npc ${id}: 2500 as he swings, 3533 as he is hit`);
    own(f, id).getCombat().addDamage(f.player, 10);
    beat(f, id);
    assert.equal(heard(3532), true, `npc ${id}: 3532 as he falls`);
  });
});

test("both beaten, in either order and whatever gets the kill: the scene begins as the last one's body goes", async () => {
  for (const order of [[FIRST, SECOND], [SECOND, FIRST]]) await each(async (t) => {
    const f = await fighting(t);
    // No one has hit either: no killer to credit, as with a ring of recoil.
    beat(f, order[0]);
    tick(f, 10);
    assert.equal(h.stage(f), 90);
    assert.equal(varbit(f, X.BUSY), 0, "one is not enough");
    own(f, order[1]).setHitpoints(0);
    for (let i = 0; i < 12 && own(f, order[1]); i++) tick(f);
    tick(f);
    assert.equal(varbit(f, X.BUSY), 1);
    tick(f, 3);
    assert.equal(h.stage(f), 95);
    assert.ok(!own(f, FIRST) && !own(f, SECOND));
    await until(f, says("Are you okay, little guy?"));
  });
});

test("one beaten stays beaten through a login, and one killed as the player leaves is not fought again", async (t) => {
  const f = await fighting(t);
  beat(f, FIRST);
  logout(f);
  assert.equal(owned(f).length, 0);
  f.player.setRegistered(true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 2);
  assert.ok(!own(f, FIRST));
  assert.ok(own(f, SECOND) && own(f, DOG) && own(f, PUPPY));
});

test("a player who is dead or gone as the last outlaw falls has the rest from the dog at the camp", async () => {
  for (const [way, leave] of Object.entries(X.AWAY)) await each(async (t) => {
    const f = await fighting(t);
    beat(f, FIRST);
    own(f, SECOND).setHitpoints(0);
    tick(f, 1);
    await leave(f);
    tick(f, 16);
    // A force moves the player during the pending rescue. Return to the dog after landing.
    if (way === "a move to their own tile") {
      await until(f, says("Are you okay, little guy?"));
      return;
    }
    free(f, way);
    assert.equal(h.stage(f), 95, way);
    assert.deepEqual(spot(own(f, 16504)), [3136, 3467], way);
    if (way === "a death") return;
    X.go(f, X.CAMP);
    await click(f, 16504, 1, 0);
    await until(f, says("Are you okay, little guy?"));
  });
});

test("the fight's four go with a logout", async (t) => {
  const f = await fighting(t);
  tick(f, 7);
  logout(f);
  tick(f, 8);
  assert.equal(owned(f).length, 0);
  assert.equal(text(f), null);
  assert.ok(LUMBRIDGE);
});

test("a bite is 0, 1 or 2 and any of the six pleas may come with it, at both ends of the draw", async (t) => {
  const f = await fighting(t), real = Math.random;
  t.after(() => { Math.random = real; });
  for (const [draw, lost, plea] of [[0, 0, PLEAS[0]], [0.5, 1, PLEAS[3]], [0.999999, 2, PLEAS[5]]]) {
    Math.random = () => draw;
    for (let i = 0; i < 12 && said(f, SECOND, f.tick).length === 0; i++) tick(f);
    const second = own(f, SECOND);
    assert.equal(said(f, SECOND, f.tick)[0]?.[1], plea);
    tick(f, 1);
    assert.equal(second.getMaxHitpoints() - second.getHitpoints(), lost);
  }
});

/** Two players at it, each with an outlaw of their own; the other's is not touched. */
test("a player who leaves the camp or dies has no fight till they are back: before a kill, between two, with another there", async () => {
  for (const [way, leave] of Object.entries(X.AWAY)) for (const beaten of [[], [FIRST], [SECOND]]) await each(async (t) => {
    const what = `${way}, ${beaten.length ? beaten[0] : "none"} beaten`;
    const other = await fighting(t), f = await fighting(t);
    for (const id of beaten) beat(f, id);
    const left = FOUR.filter((id) => !beaten.includes(id));
    assert.deepEqual(there(f), left);
    await leave(f);
    tick(f, 16);
    tick(other, 2);
    assert.deepEqual(there(other), FOUR, `${what}: the other's go on`);
    free(f, what);
    if (X.STAYS.has(way)) return assert.deepEqual(there(f), left, `${what}: still there`);
    assert.deepEqual(there(f), [], what);
    assert.ok(!FOUR.includes(f.player.getCombat().getTarget()?.getId?.()), `${what}: a target`);
    const from = f.log.length;
    tick(f, 14);
    assert.deepEqual(f.log.slice(from).filter(([, kind]) => kind === "say"), [], `${what}: a bark`);
    assert.equal(h.stage(f), 90);
    X.go(f, X.CAMP);
    tick(f, 1);
    assert.deepEqual(there(f), left, `${what}: back`);
    for (const id of left.filter((it) => it === FIRST || it === SECOND)) beat(f, id);
    await until(f, says("Are you okay, little guy?"));
    assert.deepEqual([h.stage(other), there(other)], [90, FOUR], `${what}: the other's kills are their own`);
  });
});

test("a login elsewhere in the middle of the fight does not start it; the camp does, with who is left", async (t) => {
  const f = await fighting(t);
  beat(f, SECOND);
  f.player.moveTo(new core.Location(...LUMBRIDGE));
  tick(f, 2);
  const g = relog(t, f);
  tick(g, 12);
  assert.deepEqual([h.stage(g), at(g), there(g)], [90, LUMBRIDGE.slice(0, 2), []]);
  X.go(g, X.CAMP);
  tick(g, 1);
  assert.deepEqual(there(g), [FIRST, DOG, PUPPY]);
});

test("the last outlaw falls with another chat or a window open: it stays, and the scene waits for it to go", async () => {
  for (const [kind, show, up] of [
    ...Object.entries(X.CHATS).map(([key, [open, group]]) => [key, open, (f) => f.player.getPacketSender().getChatboxGroupId() === group]),
    ...Object.entries(X.WINDOWS).map(([key, [open, still]]) => [key, open, still]),
  ]) await each(async (t) => {
    const f = await fighting(t);
    beat(f, FIRST);
    own(f, SECOND).setHitpoints(0);
    tick(f, 1);
    show(f);
    tick(f, 14);
    assert.ok(up(f), kind);
    assert.deepEqual([h.stage(f), there(f)], [90, [DOG, PUPPY]], kind);
    free(f, kind);
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getDialogueManager().reset();
    f.player.setEnteredAmountAction(null);
    await until(f, says("Are you okay, little guy?"));
    assert.equal(h.stage(f), 95);
  });
});

test("Play after leaving on the last kill or dying during rescue leaves the player at their saved destination", async () => {
  for (const die of [false, true]) await each(async (t) => {
    const f = await fighting(t);
    beat(f, FIRST);
    own(f, SECOND).setHitpoints(0);
    tick(f);
    if (die) {
      await until(f, (g) => varbit(g, X.BUSY) === 1);
      tick(f, 8);
      X.AWAY["a death"](f);
    } else X.AWAY["a move by the server"](f);
    tick(f, 16);
    assert.equal(h.stage(f), 95);
    assert.deepEqual(at(f), LUMBRIDGE.slice(0, 2));
    const g = relog(t, f);
    await X.send(g, { type: "widget_action", widgetId: (378 << 16) | 72, groupId: 378, childId: 72, buttonNum: 1, slot: -1, itemId: -1 });
    await Promise.resolve();
    tick(g, 12);
    assert.deepEqual([at(g), h.stage(g), varbit(g, X.BUSY)], [at(f), 95, 0]);
    assert.ok(!g.log.some(([, kind]) => kind === "fade"));
    X.go(g, X.CAMP);
    await click(g, 16504, 1, 0);
    await until(g, says("Are you okay, little guy?"));
  });
});

test("a rescue waiting for the bank cannot follow a move even inside the camp", async (t) => {
  const f = await fighting(t);
  beat(f, FIRST);
  own(f, SECOND).setHitpoints(0);
  tick(f);
  X.WINDOWS.bank[0](f);
  tick(f, 12);
  assert.equal(h.stage(f), 90);
  f.player.moveTo(new core.Location(3134, 3467, 0));
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f, 8);
  assert.deepEqual([at(f), h.stage(f), varbit(f, X.BUSY)], [[3134, 3467], 95, 0]);
  await click(f, 16504);
  await until(f, says("Are you okay, little guy?"));
});

for (const reflect of ["handleRecoil", "handleVengeance"]) test(`the last outlaw falls to ${reflect} and the owner rescues the puppy`, async (t) => {
  const f = await fighting(t);
  f.player.setAutoRetaliate(false);
  beat(f, FIRST);
  tick(f, 8);
  const outlaw = own(f, SECOND);
  outlaw.getCombat().attack(f.player);
  outlaw.setHitpoints(1);
  CombatFactory[reflect](f.player, outlaw, 2);
  tick(f);
  assert.equal(outlaw.getHitpoints(), 0);
  for (let i = 0; i < 16 && h.stage(f) === 90; i++) tick(f);
  assert.equal(h.stage(f), 95);
  await until(f, says("Are you okay, little guy?"));
});
