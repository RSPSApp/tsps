// Run after `yarn build`: node --test tests/stronghold-slayer-cave-fight.test.cjs
// The Stronghold Slayer Cave's refusal in a real fight: real Player and connection, the real
// plugins, cache and map, one World.process() a tick (rsprox.com 77f662f5: the refusal comes the
// tick after the hit, and the player never swings).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HELLHOUND = 104;
const PLAYER_TILE = [2412, 9785, 0];
const HOUND_TILE = [2412, 9783, 0];
const MESSAGE = "Nieve wants you to stick to your Slayer assignments.";

before(async () => { await h.setup([[2412, 9785]]); });
after(() => h.teardown());

function setup(t) {
  const f = h.actor(t, { at: PLAYER_TILE, done: [] });
  const hound = h.spawn(f, HELLHOUND, HOUND_TILE);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.core.World.process();
  f.player.setHitpoints(99);
  f.messages.length = 0;
  return { f, hound };
}

const turn = (f) => { f.connection.processTurnPackets(); h.core.World.process(); };
const said = (f) => f.messages.filter((m) => String(m.text) === MESSAGE).length;

test("hit without a task: refused aloud the tick after the first hit, then quietly, with no swing back", (t) => {
  const { f, hound } = setup(t);
  f.player.setAutoRetaliate(true);
  const full = hound.getHitpoints();
  hound.getCombat().attack(f.player);
  let attackedAt = null;
  let saidAt = null;
  for (let tick = 0; tick < 40; tick++) {
    turn(f);
    if (attackedAt == null && f.player.getCombat().getAttacker() === hound) attackedAt = tick;
    if (saidAt == null && said(f) > 0) saidAt = tick;
    assert.notEqual(f.player.getCombat().getTarget(), hound, `tick ${tick}: the target is dropped`);
  }
  assert.ok(attackedAt != null, "the hound attacked");
  assert.equal(saidAt - attackedAt, 1, "the tick after the hit");
  assert.equal(said(f), 1, "once in 40 ticks");
  assert.equal(hound.getHitpoints(), full, "never hit back");
});

test("an Attack click without a task is refused aloud once, and the next click is refused in silence", async (t) => {
  const { f, hound } = setup(t);
  f.player.setAutoRetaliate(false);
  for (const total of [1, 1]) {
    await f.connection.dispatch([{ type: "npc_option", index: hound.getIndex(), clickType: 2 }]);
    turn(f);
    turn(f);
    assert.equal(said(f), total);
    assert.equal(f.player.getCombat().getTarget(), null);
  }
});
