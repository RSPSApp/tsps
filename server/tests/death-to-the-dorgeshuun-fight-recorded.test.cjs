// Run after `yarn build`: node --test tests/death-to-the-dorgeshuun-fight-recorded.test.cjs
//
// Back in the water mill's cellar after a death there, against the two public normal-world recordings that have it
// (revision 243): A is rsprox.com 1b129b1ce3e843878fbbef7a854ec8f8 from tick 7673, B is rsprox.com
// 3501e226db054b27b1dcbb7a6652c65d from tick 4787. Real Player, PlayerSession and ClientConnection, the real plugins,
// cache and map; the clicks are packets and every tick is World.process. No client ran.
// The fixture sets the stage, the levels and the starting tile by hand; a guard's death is his hitpoints set to 0.
// Most tests start from the saved count a death leaves; the death itself is played in three of them.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, BIT } = require("../plugins/quests/deathtothedorgeshuun/Script.DeathToTheDorgeshuun");

const GUARDS_DEAD = 2283;
/** What a death in the cellar adds to the guards' bits (1, 2 and 4). */
const DIED = 8;
const SHOT = 5998, CLIMB = 828;
const BACK = /^\S+! Thank goodness you're all right!/;
const FOUL = "Saradomin protect me from this foul goblin!";
const BITS = BIT.DUKE | BIT.COMMON | BIT.AERECK | BIT.GOBLIN | BIT.SHOP | BIT.MET_ZANIK | BIT.SUN | BIT.MEETING | BIT.IN_MILL;
let core, N;

before(async () => {
  h.key = "death_to_the_dorgeshuun";
  await h.setup([[3230, 3286], [2000, 5086], [3222, 3218]], { definitions: true });
  core = h.core;
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const area = (f) => f.player.getPrivateArea();
const at = (f, mobile) => { const tile = area(f).toSource(mobile.getLocation()); return [tile.getX(), tile.getY()]; };
const cast = (f, ...ids) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered() && npc.__questSceneOwner === f.player && ids.includes(npc.getId()));
const guards = (f) => cast(f, N.GUARD);
const sigmund = (f) => cast(f, N.SIGMUND, N.SIGMUND_2, N.SIGMUND_5)[0];
const zanik = (f) => cast(f, N.ZANIK_10, N.ZANIK_7)[0];
const text = (f) => h.shown(f)?.text ?? "";
const dead = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === GUARDS_DEAD).at(-1)?.args[1];

/** One tick; what Zanik and Sigmund did in it goes to `f.did` with what the player's tick number was. */
function go(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.process();
    for (const npc of [zanik(f), sigmund(f)]) if (npc && !npc.__watched) watch(f, npc);
  }
}
function watch(f, npc) {
  npc.__watched = true;
  const animate = npc.performAnimation.bind(npc), chat = npc.forceChat.bind(npc);
  npc.performAnimation = (animation) => { if (animation) f.did.push([f.tick, npc.getId(), animation.getId()]); return animate(animation); };
  npc.forceChat = (words) => { f.did.push([f.tick, npc.getId(), words]); return chat(words); };
}
function until(f, done, what, limit = 30) {
  for (let i = 0; i < limit; i++) { if (done()) return i; go(f); }
  assert.fail(`${what} within ${limit} ticks; the chat: ${text(f)}`);
}
const send = (f, packet) => f.connection.dispatch([packet]);
const walk = (f, x, y) => { const tile = area(f).sourceTile(x, y, 0); return send(f, { type: "move", worldX: tile.getX(), worldY: tile.getY(), modifierFlags: 0, run: true }); };
const attack = (f, npc) => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
const goOn = (f) => send(f, { type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
function kill(f, npc) { npc.getCombat().addDamage(f.player, npc.getHitpoints()); npc.setHitpoints(0); npc.appendDeath(); until(f, () => !npc.isRegistered(), "his end"); }

function actor(t, { mask = DIED, stage = STAGE.MILL } = {}) {
  const f = h.actor(t, {
    stage, at: [3230, 3285, 0], done: ["the_lost_tribe", "tears_of_guthix"],
    attributes: { "account:onboarded": true, "quest.death_to_the_dorgeshuun.bits": BITS, "death-to-the-dorgeshuun:mill-guards-dead": mask },
  });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) skills.setMaxLevels(skill, 90, false).setCurrentLevels(skill, 90, false);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.did = [];
  go(f, 2);
  return f;
}

/** The trapdoor's click, to the tick the player stands in the cellar. */
async function down(f) {
  await send(f, { type: "object_option", id: 15765, x: 3230, y: 3286, clickType: 1 });
  until(f, () => area(f), "the cellar", 8);
}
/** A return, with her line read. */
async function back(t, options) {
  const f = actor(t, options);
  await down(f);
  await hear(f);
  return f;
}
async function hear(f) {
  until(f, () => text(f), "her line", 3);
  await goOn(f);
  go(f, 2);
  assert.equal(text(f), "");
}
/** Dies in the cellar, and is put by the trapdoor again. */
function die(f) {
  f.player.setHitpoints(0);
  f.player.appendDeath();
  until(f, () => !area(f) && f.player.getHitpoints() > 0, "the respawn");
  go(f, 4);
  assert.equal(cast(f, N.GUARD, N.ZANIK_10, N.SIGMUND_2).length, 0, "nothing of the cellar is left");
  f.player.moveTo(new core.Location(3230, 3285, 0));
  go(f, 2);
}
/** Up the ladder, by "Don't worry, I'll be back!". */
async function up(f) {
  const ladder = area(f).sourceTile(2024, 5087, 0);
  f.player.moveTo(area(f).sourceTile(2024, 5088, 0));
  go(f);
  await send(f, { type: "object_option", id: core.ObjectIdentifiers.LADDER_185, x: ladder.getX(), y: ladder.getY(), clickType: 1 });
  until(f, () => text(f), "her plea", 6);
  for (let i = 0; i < 12 && area(f); i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    if (group === 219) await send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 2 });
    else if (text(f)) await goOn(f);
    go(f);
  }
  until(f, () => !area(f), "the way up", 6);
  go(f, 2);
}
/** As both players did: along the row to `x`, and no further. */
async function runTo(f, x, y = 5088) {
  await walk(f, x, y);
  until(f, () => String(at(f, f.player)) === String([x, y]), `the run to ${x}, ${y}`);
}

test("after a death the guards killed before it are back, the count starts again and Sigmund prays already (A 7674, B 4788)", async (t) => {
  const f = await back(t);
  await runTo(f, 2010);
  for (let left = 2; left > 0; left--) kill(f, guards(f)[0]);
  assert.equal(dead(f), 2, "two were dead when the player died, as in B");
  die(f);
  assert.equal(dead(f), 2, "the count stays until the next visit, as in both recordings");
  await down(f);
  assert.ok(f.animations.some(({ id }) => id === CLIMB));
  assert.equal(dead(f), 0);
  assert.deepEqual(at(f, f.player), [2024, 5088]);
  assert.deepEqual(at(f, zanik(f)), [2023, 5088]);
  assert.equal(guards(f).length, 3);
  assert.deepEqual(at(f, sigmund(f)), [2000, 5086]);
  assert.equal(sigmund(f).getId(), N.SIGMUND_2, "991 from the start, not the 990 of the first visit");
  until(f, () => text(f), "her line", 3);
  assert.match(text(f), BACK);
});

test("nobody speaks, and a guard goes for the player at ten tiles, not at eleven (A 7691 to 7703, B 4800 to 4868)", async (t) => {
  const f = await back(t);
  await runTo(f, 2012);
  go(f, 6);
  assert.ok(guards(f).every((npc) => !npc.getCombat().getTarget()), "eleven tiles and more");
  await runTo(f, 2010);
  go(f, 2);
  // The third guard's tile is eleven tiles from the player's.
  assert.deepEqual(guards(f).map((npc) => npc.getCombat().getTarget() === f.player), [true, true, false]);
  go(f, 20);
  assert.equal(text(f), "", "no second confrontation");
  assert.ok(!f.player.getMovementQueue().isMovementBlocked?.());
  assert.deepEqual(at(f, guards(f)[2]), [1999, 5086]);
  assert.deepEqual(at(f, sigmund(f)), [2000, 5086]);
  assert.ok(!sigmund(f).getCombat().getTarget(), "Sigmund leaves it to them");
  assert.equal(h.stage(f), STAGE.MILL);
});

test("Zanik stays with the player and shoots the guard who reaches them, every four ticks (A 7697 to 7720, B 4808 to 4825)", async (t) => {
  const f = await back(t);
  await runTo(f, 2010);
  const near = () => guards(f).some((npc) => at(f, npc)[0] >= 2008);
  until(f, near, "a guard beside the player");
  const from = f.tick;
  go(f, 2);
  const [x] = at(f, zanik(f));
  assert.ok(x >= 2011 && x <= 2013, `she came along: ${x}`);
  go(f, 11);
  const shots = f.did.filter(([, id, what]) => id === N.ZANIK_10 && what === SHOT).map(([tick]) => tick);
  assert.ok(shots[0] - from <= 2, "her first shot as he gets there");
  assert.deepEqual(shots.slice(1).map((tick, i) => tick - shots[i]), shots.slice(1).map(() => 4));
  assert.ok(shots.length >= 3);
});

test("a guard shot beside the player turns to her, and to the player again thirteen ticks later (B 4809 to 4822)", async (t) => {
  const f = await back(t);
  await runTo(f, 2010);
  until(f, () => f.did.some(([, , what]) => what === SHOT), "her first shot");
  const shot = f.did.find(([, , what]) => what === SHOT)[0];
  const first = guards(f).find((npc) => at(f, npc)[0] === 2009 || at(f, npc)[0] === 2008);
  go(f, 2);
  assert.ok(!first.getCombat().getTarget());
  until(f, () => {
    assert.ok(at(f, first)[0] <= 2009, "he comes no further than the player's side");
    return first.getCombat().getTarget() === f.player;
  }, "his turn back");
  assert.equal(f.tick - shot, 13);
});

test("with the guards dead she comes along, and Sigmund prays as she shoots him from three tiles (A 7744 to 7757, B 4898 to 4909)", async (t) => {
  const f = await back(t);
  await runTo(f, 2010);
  for (let left = 3; left > 0; left--) kill(f, guards(f)[0]);
  assert.equal(dead(f), 3);
  assert.ok(!f.did.some(([, , what]) => what === FOUL), "not from the corridor");
  await runTo(f, 2001, 5086);
  const from = f.did.length;
  until(f, () => f.did.slice(from).some(([, , what]) => what === FOUL), "his prayer");
  const [prayed] = f.did.find(([, , what]) => what === FOUL);
  assert.ok(f.did.some(([tick, id, what]) => tick === prayed && id === N.ZANIK_10 && what === SHOT), "the same tick");
  assert.equal(sigmund(f).getId(), N.SIGMUND_5);
  const [zx, zy] = at(f, zanik(f));
  assert.ok(Math.max(Math.abs(zx - 2000), Math.abs(zy - 5086)) <= 3);
  go(f, 6);
  assert.ok(!sigmund(f).getCombat().getTarget(), "he waits for the player's first hit");
  await attack(f, sigmund(f));
  until(f, () => sigmund(f).getCombat().getTarget() === f.player, "his answer");
  sigmund(f).setHitpoints(0);
  sigmund(f).appendDeath();
  until(f, () => h.stage(f) === STAGE.SIGMUND_DEFEATED, "the end of the fight", 5);
});

test("a real death in the cellar, and down again: the same fight, twice over", async (t) => {
  const f = await back(t);
  for (const round of [1, 2]) {
    await runTo(f, 2010);
    go(f, 8);
    kill(f, guards(f)[0]);
    assert.equal(dead(f), 1, `round ${round}`);
    die(f);
    assert.equal(dead(f), 1, `round ${round}: until the next visit`);
    await down(f);
    assert.deepEqual([dead(f), guards(f).length], [0, 3]);
    until(f, () => text(f), "her line", 3);
    assert.match(text(f), BACK);
    await goOn(f);
    go(f, 2);
  }
});

test("a guard who falls while the player is dying is back with the others", async (t) => {
  const f = await back(t);
  await runTo(f, 2010);
  const [guard] = guards(f);
  guard.getCombat().addDamage(f.player, guard.getHitpoints());
  guard.setHitpoints(0);
  guard.appendDeath();
  die(f);
  await down(f);
  assert.deepEqual([dead(f), guards(f).length], [0, 3]);
});

// No recording shows a return by the ladder or after a logout: both stay as on main.
/** Sigmund in his first form, until the player comes near; then his speech, and the fight after it. */
async function confronted(f) {
  assert.equal(sigmund(f).getId(), N.SIGMUND);
  await hear(f);
  await walk(f, 2003, 5087);
  until(f, () => /interfered for the last time/.test(text(f)), "the confrontation");
  assert.ok([sigmund(f), ...guards(f)].every((npc) => !npc.getCombat().getTarget()), "nobody fights yet");
  for (let i = 0; i < 4 && text(f); i++) { await goOn(f); go(f); }
  assert.equal(sigmund(f).getId(), N.SIGMUND_2);
  until(f, () => sigmund(f).getCombat().getTarget() === f.player, "his attack", 3);
}

test("up the ladder and down again: the dead guards stay dead, and Sigmund confronts the player again", async (t) => {
  const f = await back(t);
  await runTo(f, 2010);
  for (let left = 2; left > 0; left--) kill(f, guards(f)[0]);
  await up(f);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3230, 3285]);
  await down(f);
  assert.deepEqual([dead(f), guards(f).length], [2, 1]);
  await confronted(f);
});

test("a login with guards dead goes the same way, and a death after it brings them back", async (t) => {
  for (const [mask, left] of [[0b001, 2], [0b111, 0]]) {
    const f = actor(t, { mask });
    await down(f);
    assert.deepEqual([dead(f), guards(f).length], [3 - left, left]);
    await confronted(f);
    die(f);
    await down(f);
    assert.deepEqual([dead(f), guards(f).length, sigmund(f).getId()], [0, 3, N.SIGMUND_2]);
  }
});

test("the trapdoor clicked twice in one tick opens one cellar, with one set of guards", async (t) => {
  const f = actor(t);
  const click = { type: "object_option", id: 15765, x: 3230, y: 3286, clickType: 1 };
  await send(f, click);
  await send(f, click);
  until(f, () => area(f), "the cellar", 8);
  go(f, 3);
  assert.equal(cast(f, N.GUARD, N.ZANIK_10, N.SIGMUND_2).length, 5);
  assert.deepEqual(at(f, f.player), [2024, 5088]);
});

test("the first visit is as it was: Sigmund has his say, and the fight starts after it", async (t) => {
  const f = actor(t, { stage: STAGE.REVIVED, mask: 0 });
  await down(f);
  go(f, 2);
  for (let i = 0; i < 4 && text(f); i++) { await goOn(f); go(f); }
  assert.equal(sigmund(f).getId(), N.SIGMUND);
  await walk(f, 2004, 5087);
  until(f, () => /interfered for the last time/.test(text(f)), "the confrontation");
  assert.equal(h.stage(f), STAGE.REVIVED);
});
