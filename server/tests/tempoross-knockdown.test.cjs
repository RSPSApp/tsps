// Run after `yarn build`: node --test tests/tempoross-knockdown.test.cjs
//
// Tempoross' wave knocks an untethered player down (7211) and they get up two ticks later (534), whatever they click
// meanwhile: rsprox.com 0e9d7f0cbea341f4b39a64ff2903516f, revision 241, ticks 321 to 323, and 49 more waves.
// A real player in a real cove, ticked by World.process(); the walk is a packet, and the wave the fight's own code.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");

const KNOCKDOWN = 7211, GETUP = 534, EAST = 4;
let core, Cove, Attacks, Shared;

before(async () => {
  ({ core } = await world.start([[3222, 3218], [3043, 2850]]));
  ({ Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross"));
  ({ Attacks } = require("../plugins/minigames/tempoross/Attacks.Tempoross"));
  Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
});
after(world.stop);

/** A player on open ground in a new cove, and the wave on its way: it hits on the next tick. */
function underTheWave(t) {
  const player = world.player(t, [3222, 3218, 0]);
  const cove = new Cove();
  t.after(() => cove.end?.());
  cove.arrive(player, 0);
  world.tick(2);
  const open = ([x, y]) => [0, 1].every((dx) =>
    core.RegionManager.canMoveIsBlocked(cove.tile([x + dx, y, 0]), EAST, player.getPrivateArea()));
  const spot = [];
  for (let x = 3034; x <= 3052; x++) for (let y = 2834; y <= 2866; y++) if (open([x, y])) spot.push([x, y]);
  assert.ok(spot.length, "open ground");
  player.moveTo(cove.tile([...spot[0], 0]));
  world.tick(3);
  const sent = [];
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => {
    sent.push([core.World.getProcessCycle(), animation.getId()]);
    return perform(animation);
  };
  for (const method of ["sound", "mapGraphic", "placeLoc", "removeLoc"]) t.mock.method(cove, method, () => {});
  const fight = {
    cove, phase: "surfaced", enraged: false, boss: { performAnimation() {} }, setBoss() {}, addPoints() {},
    forEachPlayer: (action) => action(player), tethers: { siteOf: () => null, breakSites() {}, tethered: new Map() },
  };
  const attacks = new Attacks(fight);
  Shared.later(fight, 1, () => attacks.waveHits());
  return { player, sent };
}
const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];

for (const wait of [1, 2, 3]) {
  test(`a walk clicked for tick ${wait} after the wave doesn't cut the knockdown short`, async (t) => {
    const { player, sent } = underTheWave(t);
    world.tick(1);
    const hit = core.World.getProcessCycle();
    assert.deepEqual(sent, [[hit, KNOCKDOWN]]);
    const down = at(player);
    world.tick(wait - 1);
    assert.deepEqual(at(player), down);
    const [dx, dy] = [[1, 0, EAST], [-1, 0, 3], [0, 1, 1], [0, -1, 6]].find(([, , direction]) =>
      core.RegionManager.canMoveIsBlocked(player.getLocation(), direction, player.getPrivateArea()));
    await world.send(player, { type: "move", worldX: down[0] + dx, worldY: down[1] + dy, modifierFlags: 0 });
    let stepped = null;
    for (let i = 0; i < 6; i++) {
      world.tick(1);
      if (stepped === null && String(at(player)) !== String(down)) stepped = core.World.getProcessCycle() - hit;
    }
    assert.deepEqual(sent.map(([tick, id]) => [tick - hit, id]), [[0, KNOCKDOWN], [2, GETUP]]);
    assert.equal(stepped, 3, "the first step any recording shows");
    assert.deepEqual(at(player), [down[0] + dx, down[1] + dy]);
  });
}
