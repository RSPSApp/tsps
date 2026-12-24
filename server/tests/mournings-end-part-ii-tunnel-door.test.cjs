// The Mourner HQ basement's door to the Mourner Tunnels (8789 at 2034,4636): real object_option clicks
// from both sides. Live opens it for someone with Essyllt's new key (rsprox 243/960001, ticks 200-210 and
// 387-400); the saved tunnel-access stage of Mourning's End Part II stands for that key.
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

before(async () => { await h.setup([[2033, 4636]]); });
after(() => h.teardown());

const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
// The door is a wall on the east edge of 2033 and the player steps onto its tile (2034) to use it: the sides are x <= 2033 and x >= 2034.
const side = (f) => (where(f)[0] <= 2033 ? 'west' : 'east');
const heard = (f) => f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, ''));

for (const [stage, opens] of [[0, false], [1, false], [2, true], [3, true], [60, true]]) {
  for (const fromX of [2033, 2035]) {
    test(`Part II stage ${stage}: the tunnel door ${opens ? 'opens' : 'stays locked'} from x ${fromX}`, async (t) => {
      h.key = 'mournings_end_part_ii';
      const f = h.actor(t, { at: [fromX, 4636, 0], stage, done: [] });
      const startSide = side(f);
      await h.clickObject(f, h.core.CacheDefinitions.getLocId('mourner_hideout_door4'), [2034, 4636]);
      for (let i = 0; i < 6; i++) h.tick(f);
      if (opens) {
        assert.notEqual(side(f), startSide, 'crossed the door');
      } else {
        assert.equal(side(f), startSide, 'still on its own side');
        assert.ok(heard(f).includes('The door is locked.'), JSON.stringify(heard(f)));
      }
    });
  }
}
