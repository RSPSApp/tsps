// Run after `yarn build`: node --test tests/fairytale-ii-gorak.test.cjs
//
// A Gorak's kill against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, watchHooks, enter, ticksUntil, id, varbit } = require("./fairytale-ii-harness.cjs");

let core;
before(async () => { await setup(); core = h.core; });
watchHooks(before, after);

const drop = (player, tile) => core.ItemOnGroundManager.getGroundItem(player.getUsername(), id("GORAK_CLAWS"), new core.Location(...tile), null);
test("a Gorak's claws and 2382 go to the one who gets the kill, never public, gone after 200 ticks (e409 t5746, bd5a t8831)", async (t) => {
  const f = enter(t, { place: "goraks", stage: 70 }), other = enter(t, { place: "goraks", stage: 70 });
  f.floor = true;
  const spot = [3045, 5333, 0], gorak = h.spawn(f, core.NpcIdentifiers.GORAK, spot);
  gorak.getCombat().addDamage(f.player, 100);
  gorak.getCombat().addDamage(other.player, 12);
  gorak.setHitpoints(0);
  gorak.appendDeath();
  ticksUntil(f, () => drop(f.player, spot), "the claws", 12);
  assert.deepEqual([varbit(f, 2382), varbit(other, 2382), drop(other.player, spot) ?? null], [1, 0, null], "the last hitter has neither");
  const claws = drop(f.player, spot);
  assert.deepEqual([claws.getgoesGlobal(), claws.getDespawnDelay()], [false, 200]);
  h.ticks(f, 197);
  assert.ok(drop(f.player, spot), "still there");
  assert.equal(drop(other.player, spot) ?? null, null, "and still its killer's alone");
  h.ticks(f, 6);
  assert.equal(drop(f.player, spot) ?? null, null);
});
