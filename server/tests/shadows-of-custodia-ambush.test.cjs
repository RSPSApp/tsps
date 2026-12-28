// Run after `yarn build`: node --test tests/shadows-of-custodia-ambush.test.cjs
//
// The three strange creatures by Antos: the fight ends with the last of them however it went, and stays over. The two ticks from
// there to the stage are the recordings' (55eb9510 t8006-8008); a creature nobody is credited with and a logout are ours.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/shadows-of-custodia.cjs");
const { h, LOC, FLAG, tick, send, each, actor, says, until, proceed, own, logout, login } = X;
const CREATURE = 14706, ANTOS = 14209;

before(X.setup);
after(h.teardown);

const creatures = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === CREATURE && npc.getOwner?.() === f.player && npc.isRegistered());

/** In the den with the three creatures up. */
async function ambushed(t) {
  const f = actor(t, { stage: 18, at: X.MOUTH });
  f.player.setUntargetable(false);
  await send(f, { type: "object_option", id: LOC.CAVE, x: 1295, y: 3373, clickType: 1 });
  for (let i = 0; i < 25 && !own(f, ANTOS); i++) tick(f);
  tick(f, 6);
  const antos = own(f, ANTOS), at = antos.getLocation();
  f.player.moveTo(new h.core.Location(at.getX() - 1, at.getY(), at.getZ()));
  tick(f, 2);
  await h.talk(f, antos);
  await until(f, says("Behind... you..."));
  await proceed(f);
  tick(f);
  assert.equal(creatures(f).length, 3);
  return f;
}
const keep = (f) => f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 60, false);
/** Ticks of the world itself, which takes a dead creature out of it. */
const wait = (f, count) => { for (let i = 0; i < count; i++) { keep(f); f.connection.processTurnPackets(); h.core.World.process(); } };
/** A creature that dies with no player's hit on it: no kill is credited. */
const dies = (npc) => { npc.setHitpoints(0); npc.appendDeath(); };

for (const credit of [false, true]) test(`stage 20 follows the final death by two ticks (credited: ${credit})`, () => each(async (t) => {
  const f = await ambushed(t);
  for (const [index, npc] of creatures(f).entries()) {
    if (credit) npc.getCombat().addDamage(f.player, npc.getHitpoints());
    dies(npc);
    let ticks = 0;
    while (npc.isRegistered() && ticks++ < 15) wait(f, 1);
    assert.equal(npc.isRegistered(), false);
    assert.equal(h.stage(f), 18, `${index + 1} gone`);
  }
  assert.ok(X.flagsOf(f) & FLAG.CREATURES_SLAIN);
  wait(f, 1);
  assert.equal(h.stage(f), 18);
  wait(f, 1);
  assert.equal(h.stage(f), 20);
  assert.ok(X.flagsOf(f) & FLAG.CREATURES_SLAIN);
}));

test("a logout right after the last death does not bring the creatures back", () => each(async (t) => {
  const f = await ambushed(t);
  for (const npc of creatures(f)) {
    npc.getCombat().addDamage?.(f.player, npc.getHitpoints());
    dies(npc);
  }
  for (let i = 0; i < 20 && creatures(f).length; i++) wait(f, 1);
  assert.equal(creatures(f).length, 0);
  assert.ok(X.flagsOf(f) & FLAG.CREATURES_SLAIN);
  assert.equal(h.stage(f), 18, "the stage is two ticks later");
  logout(f);
  tick(f, 4);
  login(f);
  tick(f, 1);
  assert.equal(h.stage(f), 20);
}));

test("whoever leaves the fight has not won it", async () => {
  for (const [name, leave] of Object.entries(X.AWAY)) await each(async (t) => {
    const f = await ambushed(t);
    await leave(f);
    tick(f, 14);
    assert.equal(creatures(f).length, 0, `${name}: the den is gone`);
    assert.equal(h.stage(f), 18, name);
    assert.equal(X.flagsOf(f) & FLAG.CREATURES_SLAIN, 0, name);
  });
});

test("mutual death leaves the ambush unfinished after respawn", () => each(async (t) => {
  const f = await ambushed(t);
  const [first, second, last] = creatures(f);
  dies(first);
  dies(second);
  wait(f, 5);
  assert.equal(creatures(f).length, 1);
  last.getCombat().addDamage(f.player, last.getHitpoints());
  dies(last);
  wait(f, 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 12; i++) h.core.World.process();
  assert.ok(X.near(f, X.LUMBRIDGE));
  assert.equal(X.flagsOf(f) & FLAG.CREATURES_SLAIN, 0);
  assert.equal(h.stage(f), 18);
}));
