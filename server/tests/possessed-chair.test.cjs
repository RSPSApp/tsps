// Run after yarn build: node --test tests/possessed-chair.test.cjs
// rsprox 1710: a possessed chair follows the player standing directly in front of it, two ticks on; a diagonal does nothing.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Plugin = require('../plugins/npcs/PossessedChair.plugin');

const loc = (x, y, z = 0) => ({ getX: () => x, getY: () => y, getZ: () => z, getDistance: (o) => Math.max(Math.abs(x - o.getX()), Math.abs(y - o.getY())) });
function setup() {
  const events = [];
  const chair = { reg: true, at: loc(3116, 3356), follow: null, moved: null, getId: () => 3567, isRegistered() { return this.reg; }, getOwner: () => null,
    getLocation() { return this.at; }, getFace: () => ({ getDirection: () => ({ getX: () => -1, getY: () => 0 }) }),
    setFollowing(p) { this.follow = p; }, moveTo(l) { this.moved = l; }, getSpawnPosition: () => loc(3116, 3356) };
  const player = { at: loc(3114, 3355), isRegistered: () => true, getLocation() { return this.at; } };
  const list = (items) => ({ forEach: (f) => items.forEach(f) });
  const core = { World: { getNpcs: () => list([chair]), getPlayers: () => list([player]) }, Task: class {}, TaskManager: { submit() {} } };
  Plugin.register({ core, emitCustomEvent: (n, e) => events.push([n, e.player]), onServerStartup() {}, onServerShutdown() {} });
  return { chair, player, events };
}
test('a player directly in front is followed after two ticks; a diagonal is not; the leash lets it go home', () => {
  const { chair, player, events } = setup();
  const { tick } = Plugin._test;
  for (let i = 0; i < 4; i++) tick();
  assert.equal(chair.follow, null, 'diagonal tile: nothing');
  player.at = loc(3115, 3356);
  tick();
  assert.equal(chair.follow, null, 'not at once');
  tick(); tick();
  assert.equal(chair.follow, player);
  assert.deepEqual(events, [['chair:followed', player]]);
  player.at = loc(3140, 3356);
  tick();
  assert.equal(chair.follow, null);
  assert.ok(chair.moved, 'sent home');
});
