// Run after `yarn build`: node --test tests/vardorvis-chase.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");
const { Fight } = require("../plugins/bosses/vardorvis/Fight.Vardorvis");

/** A fight whose boss has lost his combat target, as after a dash has placed him. */
function fight() {
  Common.init({ core: {}, emitCustomEvent() {} });
  const attacked = [];
  const sounds = [];
  let target = null;
  const boss = {
    getHitpoints: () => 700, getMaxHitpoints: () => 700,
    getCombat: () => ({ getTarget: () => target, attack: (mobile) => { attacked.push(mobile); target = mobile; } }),
    getInteractingMobile: () => target, setMobileInteraction() {},
    getLocation: () => ({ getX: () => 1, getY: () => 2, getZ: () => 0 }),
  };
  const player = { getPacketSender: () => ({ sendAreaSound: (...args) => sounds.push(args) }) };
  const f = new Fight({ player, awakened: false, quest: false }, boss);
  f.scaleStats = () => {};
  f.enraged = true;
  return { f, player, attacked, sounds };
}

test("the quest's Vardorvis meets the normal thresholds at the same share of his hitpoints (rsprox 1703)", () => {
  const { f } = fight();
  const Data = Common.data.boss;
  assert.equal(Data.normal.hitpoints, 700);
  assert.equal(Data.quest.hitpoints, 500);
  f.quest = true;
  for (const [hp, open] of [[468, false], [408, false], [406, true], [366, true]]) {
    f.boss.getHitpoints = () => hp;
    assert.equal(f.specialsOpen(), open, `specials at ${hp}`);
  }
  assert.ok(Common.thresholdHp({ quest: true, boss: { getHitpoints: () => 374 } }) > 500, "one dart at 374");
  assert.ok(Common.thresholdHp({ quest: true, boss: { getHitpoints: () => 334 } }) <= 500, "two darts at 334");
  assert.equal(Common.thresholdHp({ quest: false, boss: { getHitpoints: () => 374 } }), 374);
});

test("he takes the player back up after the engine drops his target (live recording: he stood after dashes)", () => {
  const { f, player, attacked } = fight();
  f.fightTick();
  f.fightTick();
  assert.deepEqual(attacked, [player]);
});

test("not while he dashes or strangles", () => {
  const { f, attacked } = fight();
  f.dashing = true;
  f.fightTick();
  f.dashing = false;
  f.strangling = true;
  f.fightTick();
  assert.deepEqual(attacked, []);
});

test("his hurt sound plays once a tick he takes damage, 10 tiles round him (rsprox live recording)", () => {
  const { f, sounds } = fight();
  const hit = (damage) => ({ getTotalDamage: () => damage });
  f.hurt(hit(0));
  f.hurt(hit(5));
  f.hurt(hit(5));
  assert.deepEqual(sounds, [[7139, 1, 2, 0, 1, 0, 10]]);
});
