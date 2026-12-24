// Run after `yarn build`: node --test tests/darkness-attack-message.test.cjs
//
// rsprox 930052 (rev 242, members world 337) ticks 2734 and 2736: Attack on a cave horror four tiles away in an unlit
// Mos Le'Harmless Cave sends "You can't see to attack anything!" on the click's tick, once even for a double click,
// and the player stays put. Real Player, PlayerSession and ClientConnection, the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CAVE_HORROR = 1047;
const PLAYER_TILE = [3739, 9375, 0];
const HORROR_TILE = [3739, 9371, 0];
const MESSAGE = "You can't see to attack anything!";

before(async () => { await h.setup([[3739, 9375]]); });
after(() => h.teardown());

function setup(t, items = []) {
  const f = h.actor(t, { at: PLAYER_TILE, done: [], items });
  const horror = h.spawn(f, CAVE_HORROR, HORROR_TILE);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.core.World.process();
  f.messages.length = 0;
  return { f, horror };
}

const attack = (horror) => ({ type: "npc_option", index: horror.getIndex(), clickType: 2 });
// A whole game tick as the server runs it, so the attack goes through Combat's own permission check.
const turn = (f, count = 1) => { for (let i = 0; i < count; i++) { f.connection.processTurnPackets(); h.core.World.process(); } };
const said = (f) => f.messages.filter((m) => String(m.text) === MESSAGE);

test("attacking in an unlit Mos Le'Harmless Cave says you can't see, once per click, without moving", async (t) => {
  const { f, horror } = setup(t);
  await f.connection.dispatch([attack(horror), attack(horror)]);
  turn(f);
  assert.equal(said(f).length, 1, JSON.stringify(f.messages));
  turn(f, 3);
  assert.equal(said(f).length, 1, "the refusal is not repeated while nothing is clicked");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], PLAYER_TILE.slice(0, 2));
  assert.equal(f.player.getCombat().getTarget(), null);
  await f.connection.dispatch([attack(horror)]);
  turn(f);
  assert.equal(said(f).length, 2, "a second click is refused again");
});

test("with a lit light the same click attacks and says nothing", async (t) => {
  const { f, horror } = setup(t, [h.core.ItemIdentifiers.LIT_CANDLE]);
  await f.connection.dispatch([attack(horror)]);
  turn(f);
  assert.equal(said(f).length, 0);
  assert.equal(f.player.getCombat().getTarget(), horror);
});

// No recording shows a dark-area retaliation (930052 had auto-retaliate off): the refused retaliation stays silent, as
// the other passive checks do (IcyBreath.Wyvern's frozen player).
test("with auto-retaliate on, being hit in the dark refuses the retaliation without the message", async (t) => {
  const { f } = setup(t);
  const horror = h.spawn(f, CAVE_HORROR, [3739, 9374, 0]);
  f.player.setAutoRetaliate(true);
  horror.getCombat().attack(f.player);
  const hp = f.player.getHitpoints();
  turn(f, 25);
  assert.ok(f.player.getHitpoints() < hp || f.player.getCombat().getAttacker() === horror, "the horror attacked");
  assert.equal(said(f).length, 0, JSON.stringify(f.messages));
  assert.notEqual(f.player.getCombat().getTarget(), horror, "no retaliation in the dark");
});

// The retaliation a hit queues runs after a click on the next tick; it must not turn the player's own Attack into a
// passive one and swallow its refusal line (review of this PR: 1 click in 4 was silent).
test("with auto-retaliate on, an Attack click on the tick after a hit still says you can't see", async (t) => {
  const { f } = setup(t);
  const horror = h.spawn(f, CAVE_HORROR, [3739, 9374, 0]);
  f.player.setAutoRetaliate(true);
  horror.getCombat().attack(f.player);
  let clicks = 0;
  for (let tick = 0; tick < 40 && clicks < 4; tick++) {
    const hp = f.player.getHitpoints();
    turn(f);
    if (f.player.getHitpoints() < hp) {
      clicks++;
      const before = said(f).length;
      await f.connection.dispatch([attack(horror)]);
      turn(f);
      assert.equal(said(f).length, before + 1, `click ${clicks}, the tick after a hit: ${JSON.stringify(f.messages)}`);
    }
  }
  assert.ok(clicks >= 2, `hit ${clicks} times`);
});
