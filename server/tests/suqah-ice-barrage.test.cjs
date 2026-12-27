// Run after `yarn build`: node --test tests/suqah-ice-barrage.test.cjs
//
// The Lunar Isle Suqah's ice barrage against normal-world rsprox recordings 241/911550, 241/911554,
// 243/975051 and one more. Real Player and ClientConnection, the real plugins, cache and map; walks are client packets and every
// tick is World.process. Only the 1-in-8 choice is fixed.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SUQAH = 787, MELEE_ONLY = [788, 789, 790, 791, 792, 793];
const PLAYER = [2113, 3942, 0], NPC = [2113, 3943, 0]; // 241/911550 t8786
const ATTACK_ANIM = 4387;
const FROZEN = "<col=ef1020>You have been frozen!</col>";

before(async () => {
  h.key = "lunar_diplomacy";
  await h.setup([[2113, 3942]], { definitions: true });
});
after(() => h.teardown());

/** A Suqah about to attack a player beside it; `casts` answers its 1-in-8 choice. */
function fight(t, { id = SUQAH, from = NPC, casts = () => true } = {}) {
  const { core } = h;
  const f = h.actor(t, { at: PLAYER, stage: 0, done: [] });
  const skills = f.player.getSkillManager();
  for (const skill of core.Skill.values()) skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  const roll = core.Misc.randomInclusive;
  t.mock.method(core.Misc, "randomInclusive", (min, max) => (min === 1 && max === 8 ? (casts() ? 1 : 2) : roll.call(core.Misc, min, max)));
  const npc = h.spawn(f, id, from);
  npc.setNeedsPlacement(false);
  npc.getMovementCoordinator().setRadius(8);
  Object.assign(f, { npc, projectiles: [], spots: [], splats: [], swings: [], sounds: [] });
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () { f.projectiles.push([f.tick, this]); });
  const graphic = f.player.performGraphic.bind(f.player);
  f.player.performGraphic = (g) => { f.spots.push([f.tick, g.getId(), g.getDelay(), g.getHeight()]); return graphic(g); };
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (a) => { f.swings.push([f.tick, a.getId()]); return animate(a); };
  npc.getCombat().attack(f.player);
  return f;
}
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) { f.tick++; h.core.World.process(); }
}
function until(f, done, limit = 12) {
  for (let i = 0; i < limit && !done(); i++) tick(f);
  assert.ok(done(), `within ${limit} ticks`);
}
const walk = async (f, x, y) => {
  await f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
  f.connection.processTurnPackets();
};
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const frozenAt = (f) => f.messages.filter((m) => m.text === FROZEN).map((m) => m.tick);
const heard = (f, on) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.tick === on).map((c) => [c.args[0], c.args[2]]);

test("a cast hits 10 and freezes on the next tick, and the player walks again on the ninth tick after", async (t) => {
  const f = fight(t);
  until(f, () => f.projectiles.length === 1);
  const [cast, projectile] = f.projectiles[0], hp = f.player.getHitpoints();
  assert.equal(projectile.projectileId, 368);
  assert.deepEqual([projectile.start.getX(), projectile.start.getY()], [2113, 3942], "from the player's tile (recorded)");
  assert.deepEqual([projectile.end.getX(), projectile.end.getY()], [2114, 3944], "to the Suqah (recorded)");
  assert.deepEqual(f.spots, [[cast, 369, 56, 0]]);
  const sounds = heard(f, cast);
  assert.ok(sounds.some(([id, delay]) => id === 172 && delay === 0), JSON.stringify(sounds));
  assert.ok(sounds.some(([id, delay]) => id === 168 && delay === 56), JSON.stringify(sounds));
  assert.ok(!sounds.some(([id]) => id === 815), "no melee attack sound");
  assert.deepEqual(f.swings, [], "the cast has no animation");
  assert.deepEqual(frozenAt(f), []);
  tick(f);
  assert.equal(f.player.getHitpoints(), hp - 10);
  assert.deepEqual(frozenAt(f), [cast + 1]);

  f.npc.getCombat().reset();
  h.core.World.getNpcs().remove(f.npc);
  for (let after = 1; after <= 8; after++) {
    await walk(f, 2114, 3942);
    tick(f);
    assert.deepEqual(at(f), [2113, 3942], `still held ${after} ticks after the freeze`);
  }
  await walk(f, 2114, 3942);
  tick(f);
  assert.deepEqual(at(f), [2114, 3942], "free on the ninth (241/911550 t9608 and t9617)");
});

test("a cast on a frozen or still immune player splashes with no hitsplat; the next one after that lands", (t) => {
  const f = fight(t);
  until(f, () => f.projectiles.length === 4, 40);
  const casts = f.projectiles.map(([on]) => on);
  assert.deepEqual(casts.map((on) => on - casts[0]), [0, 6, 12, 18], "every 6 ticks");
  assert.deepEqual(f.spots.map(([, id, delay, height]) => [id, delay, height]),
    [[369, 56, 0], [85, 56, 124], [85, 56, 124], [369, 56, 0]], "recorded 243/975051: landed, splash, splash");
  assert.ok(heard(f, casts[1]).some(([id, delay]) => id === 227 && delay === 56));
  tick(f);
  assert.deepEqual(frozenAt(f), [casts[0] + 1, casts[3] + 1]);
  assert.equal(99 - f.player.getHitpoints(), 20, "the two splashes took nothing");
});

test("a player who walks off the tile they were cast at takes the 10 but isn't frozen", async (t) => {
  const f = fight(t);
  until(f, () => f.projectiles.length === 1);
  const cast = f.projectiles[0][0];
  // The next cast that lands is 18 ticks on; the player steps off on its tick.
  tick(f, 17);
  const before = f.player.getHitpoints();
  await walk(f, 2114, 3942);
  tick(f);
  assert.deepEqual(f.projectiles.map(([on]) => on - cast), [0, 6, 12, 18]);
  assert.notDeepEqual(at(f), [2113, 3942], "stepped off on the cast's tick");
  tick(f);
  assert.equal(f.player.getHitpoints(), before - 10);
  assert.deepEqual(frozenAt(f), [cast + 1], "243/975051 t2715 and t3125: hit, no freeze");
});

test("Protect from Magic stops the cast's damage and freeze", (t) => {
  const f = fight(t);
  h.core.PrayerHandler.activatePrayerPrayerId(f.player, h.core.PrayerHandler.PROTECT_FROM_MAGIC);
  until(f, () => f.projectiles.length === 1);
  tick(f, 2);
  assert.equal(f.player.getHitpoints(), 99);
  assert.deepEqual(frozenAt(f), []);
});

test("seven attacks in eight are its melee, which Protect from Melee blocks", (t) => {
  const f = fight(t, { casts: () => false });
  h.core.PrayerHandler.activatePrayerPrayerId(f.player, h.core.PrayerHandler.PROTECT_FROM_MELEE);
  until(f, () => f.swings.filter(([, id]) => id === ATTACK_ANIM).length === 2, 20);
  tick(f, 2);
  assert.equal(f.projectiles.length, 0);
  assert.equal(f.player.getHitpoints(), 99);
});

test("it walks up to its target before it casts", (t) => {
  const f = fight(t, { from: [2117, 3942, 0] });
  // The player is still being placed on the first tick, so the Suqah drops its target then, and from 4 tiles away
  // only a lucky wander brings it back: place the player first and let it attack again.
  f.player.needsPlacement = false;
  tick(f);
  f.npc.getCombat().attack(f.player);
  until(f, () => f.projectiles.length === 1, 20);
  assert.equal(f.npc.getLocation().getX(), 2114, "cast from beside the player, not from afar (Wiki)");
});

test("the other Suqahs never cast", (t) => {
  for (const id of MELEE_ONLY) {
    const f = fight(t, { id });
    until(f, () => f.swings.length > 0, 20);
    tick(f, 7);
    assert.equal(f.projectiles.length, 0, `${id}`);
    h.core.World.getNpcs().remove(f.npc);
    t.mock.restoreAll();
  }
});
