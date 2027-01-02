// Run after `yarn build`: node --test tests/darkness-of-hallowvale-vyrewatch.test.cjs
//
// Darkness of Hallowvale, how a vyrewatch's stop in Meiyerditch goes on once it asks: the blood tithe, the distraction, a click
// away, no answer, and what the client is told afterwards. Ticks are the recordings' own: rsprox.com
// 98a0c03b270e49ae9ebe7c38440a82ff (revision 243, world 310) and 712c716ece8946639442850c72f4eff6 (revision 243, world 309),
// rsprox.net 395, 400, 401 and 405 (revision 231). Real players, packets, dialogue, map and movement.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, VARBIT, VARS_ATTRIBUTE, SAVE_VERSION_ATTRIBUTE, impliedVarbits } = require("../plugins/quests/hallowvale/State.DarknessOfHallowvale");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");

const BITE = 4770, BITTEN = 4771, TAKEOFF_SEQUENCE = 4706;
const MALE = { flying: 3730, walk: 3722, takeoff: 3726 };
const RESPAWN = [3222, 3218, 0];
const RUSH = "Hey, food sack, what's the rush? I was talking to you!", SORRY = "Sorry, what were you saying?", HAVE_A_BITE = "Okay, have a bite.";
const DISTRACT = "Hey, look over there! (Distract and sneak away).";

before(() => h.setup([[3593, 3181], [3612, 3205], [3623, 3224], [3607, 3231], [3222, 3218]], { definitions: true }));
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const tick = (f, n = 1) => { for (let i = 0; i < n; i++) { h.tick(f); HitQueue.processAll(h.core.World.getProcessCycle()); } };
const text = (f) => { const group = chatbox(f); return group < 0 ? null : f.calls.findLast((c) => c.name === "sendString" && c.args[1] === ((group << 16) | 6))?.args[0].replace(/<br>/g, " "); };
const canContinue = (f) => f.calls.findLast((c) => c.name === "sendString" && c.args[1] === ((chatbox(f) << 16) | 5))?.args[0] !== "";

/** A player beside a vyrewatch that has just taken an interest in them. */
function stopped(t, { stage = STAGE.ARRIVED, where = [3593, 3181, 0], vyre = [3592, 3182, 0], thieving = 1 } = {}) {
  h.key = "darkness_of_hallowvale";
  const f = h.actor(t, { at: where, stage, done: [], attributes: { [SAVE_VERSION_ATTRIBUTE]: 1, [VARS_ATTRIBUTE]: impliedVarbits(stage) } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.THIEVING, thieving);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.THIEVING, thieving, false);
  const HITPOINTS = 69;
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, HITPOINTS);
  f.player.setHitpoints(HITPOINTS);
  f.npc = h.spawn(f, MALE.flying, vyre);
  f.npcAnimations = [];
  const animate = f.npc.performAnimation.bind(f.npc);
  f.npc.performAnimation = (animation) => { f.npcAnimations.push({ tick: f.tick, id: animation.getId() }); return animate(animation); };
  f.sounds = [];
  const sendSound = h.core.Sounds.sendSound;
  h.core.Sounds.sendSound = (player, sound, ...rest) => { if (player === f.player) f.sounds.push({ tick: f.tick, id: sound.getId(), delay: sound.getDelay() }); return sendSound.call(h.core.Sounds, player, sound, ...rest); };
  t.after(() => { h.core.Sounds.sendSound = sendSound; });
  notice(f);
  return f;
}
/** The area's turn with its chance certain, until the vyrewatch is beside the player. */
function notice(f) {
  const random = Math.random;
  Math.random = () => 0;
  try { for (let i = 0; i < 2; i++) AreaManager.process(f.player); } finally { Math.random = random; }
}
function toMenu(f) {
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) tick(f);
  assert.equal(h.shown(f)?.who, "menu");
}
async function press(f, packet) {
  await f.connection.dispatch([packet]);
  tick(f);
}
const walkClick = (f) => press(f, { type: "move", worldX: 3594, worldY: 3185, modifierFlags: 0, run: false });
const proceed = async (f) => {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (chatbox(f) << 16) | 5, childIndex: -1 }]);
  tick(f);
};
async function choose(f, option, random = 0.5) {
  const roll = Math.random;
  Math.random = () => random;
  try { await h.choose(f, option); } finally { Math.random = roll; }
}
const lastMessage = (f) => f.messages.at(-1)?.text;
const sequenceTicks = (list, id) => list.filter((a) => a.id === id).map((a) => a.tick);
const form = (f) => f.npc.getNpcTransformationId();

/** From "Okay, have a bite." (tick 0) to the vyre in the air again, as 98a0c03b t2537-2560 and 712c716e t1638-1660. `walk`: a step to the vyre's side. */
function tithed(f, { walk }) {
  const start = f.tick, full = f.player.getHitpoints(), arrived = walk ? 5 : 4;
  assert.equal(text(f), HAVE_A_BITE);
  assert.equal(canContinue(f), false, "a timed line");
  tick(f, arrived);
  if (walk) assert.deepEqual(at(f), walk, "up to the vyre (t2540)");
  assert.deepEqual(sequenceTicks(f.animations, BITTEN), [], "they face each other first (t2542)");
  tick(f, 4);
  assert.deepEqual(sequenceTicks(f.animations, BITTEN), [start + arrived + 1], "bitten (t2543)");
  assert.deepEqual(sequenceTicks(f.npcAnimations, BITE), [start + arrived + 1], "the vyre's bite (t2543)");
  assert.equal(f.player.getHitpoints(), full - 6, "6 damage (t2546)");
  assert.equal(f.animations.at(-1).id, -1, "the player stands up again");
  const hurt = f.sounds.filter((s) => s.tick === f.tick && s.id >= 518 && s.id <= 521);
  assert.deepEqual(hurt.map((s) => s.delay), [20], "the player's hurt voice (t2546: 520, delay 20)");
  assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 2);
  assert.equal(chatbox(f), -1, "the line closes");
  assert.equal(held(f), false, "free to go");
  assert.equal(form(f), MALE.walk);
  tick(f, 10);
  assert.equal(form(f), MALE.walk);
  tick(f);
  assert.equal(form(f), MALE.takeoff, "it takes off (t2557)");
  tick(f, 3);
  assert.equal(form(f), -1, "and flies (t2560)");
  assert.deepEqual(sequenceTicks(f.npcAnimations, TAKEOFF_SEQUENCE), [], "with no sequence of its own");
}

test("98a0c03b t2495-2560: three walk clicks get 'what's the rush?', the fourth the tithe", async (t) => {
  const f = stopped(t);
  assert.equal(lastMessage(f), "A vyrewatch takes an interest in you.");
  toMenu(f);
  const where = at(f);
  for (let i = 1; i <= 3; i++) {
    await walkClick(f);
    assert.equal(text(f), RUSH, "in the click's own tick (t2511, t2520, t2529)");
    assert.equal(canContinue(f), true);
    assert.equal(varbit(f, VARBIT.IGNORE_COUNT), i);
    tick(f, 5);
    assert.equal(text(f), RUSH, "waits for the player");
    await proceed(f);
    assert.equal(text(f), SORRY);
    await proceed(f);
    assert.equal(h.shown(f)?.title, "The vyrewatch wants an answer.");
    assert.deepEqual(at(f), where, "nobody has moved");
  }
  await walkClick(f);
  tithed(f, { walk: [3593, 3182, 0] });
});

test("712c716e t1613-1660: three clicks on a door get 'what's the rush?', the fourth the tithe", async (t) => {
  const f = stopped(t, { stage: STAGE.COMPLETE, where: [3623, 3224, 0], vyre: [3624, 3224, 0] });
  toMenu(f);
  const door = () => press(f, { type: "object_option", id: 18057, x: 3625, y: 3223, clickType: 1 });
  for (let i = 1; i <= 3; i++) {
    await door();
    assert.equal(text(f), RUSH, "in the click's own tick (t1613, t1621, t1629)");
    assert.equal(varbit(f, VARBIT.IGNORE_COUNT), i);
    await proceed(f);
    await proceed(f);
  }
  await door();
  tithed(f, {});
  assert.deepEqual(at(f), [3623, 3224, 0], "nobody has moved");
});

test("with no way to the vyre's side the player stays and it lands at theirs, as before (not recorded)", async (t) => {
  const where = [3607, 3231, 0];
  const f = stopped(t, { stage: STAGE.COMPLETE, where, vyre: [3607, 3228, 0] });
  toMenu(f);
  const landed = f.npc.getLocation();
  assert.deepEqual([landed.getX(), landed.getY()], [3607, 3230], "with its walking form");
  await choose(f, "Okay, have a bite. (Offer a blood tithe).");
  const said = f.messages.length;
  tithed(f, {});
  assert.deepEqual(at(f), where);
  const vyre = f.npc.getLocation();
  assert.deepEqual([vyre.getX(), vyre.getY()], [3607, 3230]);
  assert.equal(f.messages.length, said, "without \"I can't reach that!\"");
});

test("a player the vyre came over to stays for the bite, as before, with a way round to its new tile too (not recorded)", async (t) => {
  const where = [3629, 3214, 0];
  const f = stopped(t, { stage: STAGE.COMPLETE, where, vyre: [3626, 3211, 0] });
  toMenu(f);
  const vyre = () => { const l = f.npc.getLocation(); return [l.getX(), l.getY()]; };
  assert.deepEqual(vyre(), [3628, 3213], "it has come over");
  await choose(f, "Okay, have a bite. (Offer a blood tithe).");
  tithed(f, {});
  assert.deepEqual(at(f), where);
  assert.deepEqual(vyre(), [3628, 3213]);
});

test("a player frozen after the landing stays for the bite, and the vyre comes to them (not recorded)", async (t) => {
  const where = [3612, 3205, 0];
  const f = stopped(t, { stage: STAGE.COMPLETE, where, vyre: [3609, 3204, 0] });
  toMenu(f);
  const vyre = () => { const l = f.npc.getLocation(); return [l.getX(), l.getY()]; };
  assert.deepEqual(vyre(), [3609, 3204], "it landed three tiles off");
  f.player.getTimers().registers(h.core.TimerKey.FREEZE, 100);
  await choose(f, "Okay, have a bite. (Offer a blood tithe).");
  tithed(f, {});
  assert.deepEqual(at(f), where);
  assert.deepEqual(vyre(), [3611, 3205]);
  assert.equal(held(f), false, "only the freeze is left");
});

test("rsprox.net 401 t57-81: the tithe chosen, its line with the click", async (t) => {
  const f = stopped(t, { stage: STAGE.COMPLETE, where: [3612, 3205, 0], vyre: [3611, 3205, 0] });
  toMenu(f);
  await choose(f, "Okay, have a bite. (Offer a blood tithe).");
  assert.equal(varbit(f, VARBIT.CHAT_VALUE), 1);
  tithed(f, {});
});

test("rsprox.net 400 t2152-2250: a menu left alone for 92 ticks is the tithe", (t) => {
  const f = stopped(t);
  toMenu(f);
  tick(f, 91);
  assert.equal(h.shown(f)?.who, "menu");
  tick(f);
  tithed(f, { walk: [3593, 3182, 0] });
});

test("rsprox.net 405 t44-72: a distraction that fails", async (t) => {
  const f = stopped(t, { stage: STAGE.COMPLETE, where: [3612, 3205, 0], vyre: [3611, 3205, 0] });
  toMenu(f);
  await choose(f, DISTRACT, 0.99);
  assert.equal(text(f), "Hey, look over there!");
  assert.equal(canContinue(f), true, "the player's line is clicked");
  tick(f, 5);
  assert.equal(text(f), "Hey, look over there!");
  await proceed(f);
  assert.equal(text(f), "Ha! I'm not falling for that! Prepare to be tithed...");
  assert.equal(canContinue(f), false);
  tick(f, 3);
  const failed = () => f.messages.filter((m) => m.text === "You failed to distract the vampyre.").length;
  assert.equal(failed(), 0);
  tick(f);
  assert.equal(failed(), 1, "4 ticks on (t50)");
  tithed(f, {});
});

test("rsprox.net 401 t5356-5376: a distraction that works", async (t) => {
  const f = stopped(t, { stage: STAGE.COMPLETE, where: [3612, 3205, 0], vyre: [3613, 3205, 0], thieving: 99 });
  toMenu(f);
  const full = f.player.getHitpoints();
  await choose(f, DISTRACT, 0);
  await proceed(f);
  assert.equal(text(f), "What? What? Where?");
  assert.equal(canContinue(f), false);
  tick(f, 2);
  assert.deepEqual(at(f), [3612, 3205, 0]);
  tick(f);
  assert.notDeepEqual(at(f), [3612, 3205, 0], "off at the third tick (t5365)");
  tick(f);
  assert.equal(at(f)[0], 3608, "four tiles away (t5366)");
  assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 1);
  tick(f);
  assert.equal(lastMessage(f), "You manage to distract the vampyre and sneak away.");
  assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 2);
  assert.equal(chatbox(f), -1);
  assert.equal(held(f), false);
  tick(f, 5);
  assert.equal(form(f), MALE.walk);
  tick(f);
  assert.equal(form(f), MALE.takeoff, "6 ticks on (t5373)");
  tick(f, 3);
  assert.equal(form(f), -1);
  assert.equal(f.player.getHitpoints(), full);
  assert.equal(f.animations.some((a) => a.id === BITTEN), false);
});

test("the offer's head goes by its lines: three are chatang3, two chatang2 (98a0c03b t2504, rsprox.net 405 t38)", (t) => {
  for (const [stage, head] of [[STAGE.ARRIVED, 616], [STAGE.COMPLETE, 615]]) {
    const f = stopped(t, { stage });
    const heads = [], sender = f.player.getPacketSender(), send = sender.sendInterfaceAnimation.bind(sender);
    sender.sendInterfaceAnimation = (uid, id) => { heads.push(id); return send(uid, id); };
    const random = Math.random;
    Math.random = () => 0.99; // "Ooh, a meat sack..."
    try { tick(f, 10); } finally { Math.random = random; }
    assert.match(text(f), /^Ooh, a meat sack/);
    assert.deepEqual(heads, [614, head]);
    f.player.moveTo(new h.core.Location(...RESPAWN));
    tick(f);
  }
});

test("after a tithe or an escape no vyrewatch stops the player for 100 ticks in the town, as before; 2580 then goes to 0 or 1 (rsprox.net 400 t2553, 401 t5667)", async (t) => {
  for (const [option, random, after] of [["Okay, have a bite. (Offer a blood tithe).", 0.5, 0], [DISTRACT, 0, 1]]) {
    const f = stopped(t, { stage: STAGE.COMPLETE, where: [3612, 3205, 0], vyre: [3613, 3205, 0], thieving: 99 });
    const stops = () => f.messages.filter((m) => m.text === "A vyrewatch takes an interest in you.").length;
    toMenu(f);
    await choose(f, option, random);
    assert.equal(varbit(f, VARBIT.CHAT_VALUE), option === DISTRACT ? 0 : 1, "a distraction sets 2582 back at once (rsprox.net 395 t1790)");
    if (option === DISTRACT) await proceed(f);
    for (let i = 0; i < 40 && form(f) !== MALE.takeoff; i++) tick(f);
    assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 2);
    const random0 = Math.random;
    Math.random = () => 0; // each tick is a stop, if one can be
    try {
      f.player.moveTo(new h.core.Location(...RESPAWN));
      tick(f, 150);
      assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 2, "ticks elsewhere do not count");
      f.player.moveTo(new h.core.Location(3612, 3205, 0));
      const from = f.tick;
      for (let i = 0; i < 200 && varbit(f, VARBIT.VAMP_HASSLE) === 2; i++) tick(f);
      assert.ok(Math.abs(f.tick - from - 100) <= 2, `${option}: ${f.tick - from} ticks`);
    } finally { Math.random = random0; }
    assert.equal(varbit(f, VARBIT.VAMP_HASSLE), after);
    assert.equal(stops(), 1);
    notice(f);
    assert.equal(stops(), 2, "then they stop the player again");
  }
});

test("a player who leaves the town before the vyre has taken off is left alone for the same 100 ticks once back", async (t) => {
  const f = stopped(t, { stage: STAGE.COMPLETE, where: [3612, 3205, 0], vyre: [3613, 3205, 0] });
  toMenu(f);
  await choose(f, "Okay, have a bite. (Offer a blood tithe).");
  for (let i = 0; i < 15 && varbit(f, VARBIT.VAMP_HASSLE) !== 2; i++) tick(f);
  f.player.moveTo(new h.core.Location(...RESPAWN));
  tick(f, 20);
  f.player.moveTo(new h.core.Location(3612, 3205, 0));
  tick(f, 90);
  assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 2);
  tick(f, 12);
  assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 0);
});

/** The ways out of a stop, each at every tick of it. */
const EXITS = {
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a move out": (f) => f.player.moveTo(new h.core.Location(...RESPAWN)),
  "a move down the street": (f) => f.player.moveTo(new h.core.Location(3612, 3215, 0)),
  "a logout": (f) => h.leave({ player: f.player, npcs: [] }),
};
const ANSWERS = {
  tithe: { ticks: 20, start: (f) => choose(f, "Okay, have a bite. (Offer a blood tithe).") },
  escape: { ticks: 11, start: async (f) => { await choose(f, DISTRACT, 0); await proceed(f); } },
  "first line of the distraction": { ticks: 1, start: (f) => choose(f, DISTRACT, 0) },
  "line after a walk click": { ticks: 1, start: walkClick },
};
for (const [answer, { ticks, start }] of Object.entries(ANSWERS)) {
  for (const [exit, leave] of Object.entries(EXITS)) {
    test(`${exit} at each tick of the ${answer} leaves no hold, no line and no grounded vyre`, async (t) => {
      for (let n = 0; n < ticks; n++) {
        const f = stopped(t, { stage: STAGE.COMPLETE, where: [3612, 3205, 0], vyre: [3613, 3205, 0], thieving: 99 });
        toMenu(f);
        await start(f);
        tick(f, n);
        const before = f.player.getHitpoints();
        leave(f);
        tick(f, 25);
        if (exit === "a logout") {
          assert.equal(form(f), -1, `tick ${n}: the vyre flies`);
          assert.equal(f.player.getHitpoints(), before, `tick ${n}: no bite after the logout`);
          h.core.World.getNpcs().remove(f.npc);
          continue;
        }
        assert.equal(held(f), false, `tick ${n}: free`);
        assert.equal(f.player.getDialogueManager().isActive(), false, `tick ${n}: no line`);
        assert.equal(form(f), -1, `tick ${n}: the vyre flies`);
        if (exit !== "a death") assert.equal(f.player.getHitpoints(), before, `tick ${n}: no bite from afar`);
        else assert.deepEqual(at(f), RESPAWN, `tick ${n}`);
      }
    });
  }
}

test("a talk that loses its chatbox to something else lets the player go", async (t) => {
  const f = stopped(t);
  toMenu(f);
  await walkClick(f);
  assert.equal(held(f), true);
  f.player.getPacketSender().sendInterfaceRemoval();
  tick(f, 2);
  assert.equal(held(f), false);
  assert.equal(f.player.getDialogueManager().isActive(), false);
  tick(f, 4);
  assert.equal(form(f), -1);
});

test("the same answer or walk click twice in one tick counts once, and a second vyrewatch leaves the player alone meanwhile", async (t) => {
  const f = stopped(t, { stage: STAGE.COMPLETE, where: [3612, 3205, 0], vyre: [3611, 3205, 0] });
  toMenu(f);
  const walk = { type: "move", worldX: 3612, worldY: 3208, modifierFlags: 0, run: false };
  await press(f, walk);
  await f.connection.dispatch([walk]);
  tick(f);
  assert.equal(varbit(f, VARBIT.IGNORE_COUNT), 1, "a click on the line counts for nothing");
  for (let i = 0; i < 2; i++) await proceed(f);
  await f.connection.dispatch([walk, walk]);
  tick(f);
  assert.equal(varbit(f, VARBIT.IGNORE_COUNT), 2);
  for (let i = 0; i < 2; i++) await proceed(f);
  const full = f.player.getHitpoints(), { OPTIONS_WIDGET_ID } = h.MultiChatboxPrompt;
  const answer = { type: "dialogue_continue", widgetId: OPTIONS_WIDGET_ID, childIndex: 1 };
  await f.connection.dispatch([answer, answer]);
  h.spawn(f, MALE.flying, [3613, 3205, 0]);
  for (let i = 0; i < 25; i++) { notice(f); tick(f); }
  assert.equal(f.player.getHitpoints(), full - 6, "one bite");
  assert.equal(f.messages.filter((m) => m.text === "A vyrewatch takes an interest in you.").length, 1);
  assert.deepEqual([held(f), chatbox(f), form(f)], [false, -1, -1]);
});
