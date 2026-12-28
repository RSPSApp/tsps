// Run after `yarn build`: node --test tests/boss-scripted-hits-logout.test.cjs
// The Leviathan's attacks and Zulrah's tail whip are put on the player by the fight's own script, not by an
// ordinary attack. They count as combat all the same: no logging out until 16 ticks after the last one
// (docs/logout.md). Real fights with every plugin loaded, and the client's own logout button.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const CAMP = [2063, 6435];
const PIER = [2213, 3056];
const REFUSAL = "You can't log out until 10 seconds after the end of combat.";
let core, Leviathan, LeviathanIds, Zulrah;

before(async () => {
  ({ core } = await World.start([CAMP, [2077, 6372], PIER, [2268, 3069]]));
  Leviathan = require('../plugins/bosses/leviathan/Site.Leviathan');
  LeviathanIds = require('../plugins/bosses/leviathan/Common.Leviathan').ids;
  Zulrah = require('../plugins/bosses/zulrah/Fight.Zulrah');
});
after(() => World.stop());

/** A player at `at`; `refused` fills with the reasons the logout button gave. */
function fighter(t, at) {
  const player = World.player(t, at);
  player.refused = [];
  const session = player.getSession();
  const refuse = session.refuseLogout.bind(session);
  session.refuseLogout = (reason) => { player.refused.push(reason); return refuse(reason); };
  return player;
}

const inWorld = (player) => player.isRegistered();
const now = () => core.World.getProcessCycle();

/** Presses the logout button; whether the player left. */
async function logout(player) {
  await World.send(player, { type: 'logout' });
  World.tick(2);
  return !inWorld(player);
}

/** The arena, up to the Leviathan being there. */
function leviathan(t) {
  const player = fighter(t, CAMP);
  Leviathan.travel({ player, objectId: 49212 });
  World.tick(6);
  Leviathan.climb({ player, objectId: LeviathanIds.locs.entry });
  assert.ok(World.until(() => Leviathan.sessionOf(player)?.fight?.boss?.isRegistered(), 20), 'she is there');
  const { fight } = Leviathan.sessionOf(player);
  return { player, fight, still: () => { fight.nextAttack = Infinity; fight.process = () => {}; } };
}

/** The shrine, up to the first swing of the tail landing. */
function whipped(t) {
  const player = fighter(t, PIER);
  const fight = Zulrah.start(player, { rotation: 0 }); // the second phase is the tail's
  const whip = fight.whip.bind(fight);
  let before = null;
  fight.whip = (target) => { before = player.getHitpoints(); whip(target); };
  assert.ok(World.until(() => {
    if (before !== null) return true;
    player.setHitpoints(99);
    return false;
  }, 200), 'the tail strikes');
  assert.ok(World.until(() => player.getHitpoints() < before, 3), 'and hurts');
  return { player, fight, still: () => { fight.tick = () => true; } };
}

/** Lets `ticks` pass with nothing more hitting the player. */
function rest(player, ticks) {
  const hitpoints = player.getHitpoints();
  for (let i = 0; i < ticks; i++) World.tick();
  assert.ok(player.getHitpoints() >= hitpoints, 'nothing more hits');
}

test("the Leviathan's hits hold a logout for 16 ticks, and nothing holds it before the first", async (t) => {
  const { player, still } = leviathan(t);
  assert.equal(player.logoutRefusal(), null, 'not hurt yet');
  assert.ok(World.until(() => player.getHitpoints() < 99, 40), 'her first hit');
  assert.equal(await logout(player), false);
  assert.deepEqual(player.refused, [REFUSAL]);

  still();
  World.tick(4); // what was in the air has landed
  const last = now() - player.getCombat().ticksSinceAttacked();
  rest(player, 15 - (now() - last));
  assert.equal(player.logoutRefusal(), REFUSAL, '15 ticks after the last hit');
  rest(player, 1);
  assert.equal(player.logoutRefusal(), null, '16 ticks after it');
  assert.equal(await logout(player), true);
  const at = player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], CAMP, 'and leaves from the camp, as before');
});

test("Zulrah's tail whip holds a logout for 16 ticks", async (t) => {
  const { player, fight, still } = whipped(t);
  assert.equal(player.getCombat().ticksSinceAttacked(), 0, 'the timer starts with the whip');
  still();
  fight.hazards.tick = () => {};
  assert.equal(await logout(player), false);
  assert.deepEqual(player.refused, [REFUSAL]);
  rest(player, 13);
  assert.equal(player.logoutRefusal(), REFUSAL, '15 ticks after it');
  rest(player, 1);
  assert.equal(await logout(player), true);
});

test('with the connection lost the fight goes on, until 16 ticks pass without a hit or the player dies', (t) => {
  const { player, fight, still } = leviathan(t);
  assert.ok(World.until(() => player.getHitpoints() < 99, 40), 'her first hit');
  const hitpoints = player.getHitpoints();
  core.World.getRemovePlayerQueue().push(player); // as a closed socket does
  assert.ok(World.until(() => player.getHitpoints() < hitpoints, 12), 'hit again');
  assert.ok(inWorld(player) && !fight.stopped, 'and still in the fight');
  still();
  assert.ok(World.until(() => !inWorld(player), 25), 'then they leave');

  const lost = leviathan(t);
  assert.ok(World.until(() => lost.player.getHitpoints() < 99, 40), 'her first hit');
  core.World.getRemovePlayerQueue().push(lost.player);
  let died = false;
  assert.ok(World.until(() => {
    if (lost.player.getHitpoints() > 1 && !died) lost.player.setHitpoints(1);
    died ||= lost.player.getHitpoints() <= 0;
    return !inWorld(lost.player);
  }, 60), 'they leave after the death');
  assert.ok(died, 'the next hit kills');
  assert.ok(lost.player.messages.some((line) => /you are dead/i.test(line)), 'as a death');
  assert.equal(Leviathan.sessionOf(lost.player), null, 'and the island is closed');
});

test('a connection lost before any hit leaves at once', (t) => {
  const { player } = leviathan(t);
  assert.equal(player.getHitpoints(), 99);
  core.World.getRemovePlayerQueue().push(player);
  World.tick(1);
  assert.equal(inWorld(player), false);
});
