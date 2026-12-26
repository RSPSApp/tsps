// Run after `yarn build`: node --test tests/khopesh-lightning-player-kills.test.cjs
// A player the Thunder khopesh's lightning kills is its caller's kill. Real clicks between Raging Echoes characters in the
// multi-way Wilderness, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const KHOPESH = 30388; // its own id: others share the name
const SPOT = [3240, 3640];
let core;
const deaths = [];
const name = (player) => player?.getUsername() ?? null;

before(async () => {
  let api;
  ({ core, api } = await World.start([SPOT]));
  for (const event of ["player:death-began", "player:died"]) api.onCustomEvent(event, ({ player, killer }) => deaths.push([event, name(player), name(killer)]));
});
after(() => World.stop());

function fighter(t, tilesEast) {
  const player = World.player(t, [SPOT[0] + tilesEast, SPOT[1]]);
  player.setProfile("league");
  player.setAttribute("league:type", 5);
  player.setAttribute("league:areas", Array.from({ length: 21 }, (_, area) => area));
  return player;
}

for (const [who, hits] of [["another player in its 3x3", [5, 5]], ["its target, whom the special's two hits did nothing to", [0, 0]]]) {
  test(`the lightning's kill of ${who} is its caller's`, async (t) => {
    const [attacker, target, bystander] = [0, 1, 2].map((tiles) => fighter(t, tiles));
    const victim = hits[0] > 0 ? bystander : target;
    World.wear(attacker, KHOPESH);
    World.tick(2);
    World.fixDice(attacker, target, hits);
    World.armSpecial(attacker);
    await World.send(attacker, { type: "player_option", index: target.getIndex(), option: 1 });
    assert.ok(World.until(() => attacker.getSpecialPercentage() < 100, 12), attacker.messages.at(-1));
    attacker.getCombat().reset();
    World.tick(1);
    assert.equal(victim.getCombat().damageMapContains(attacker), false, "nothing done to them yet");

    t.mock.method(Math, "random", () => 0.99); // more than they have left
    victim.setHitpoints(4);
    const addDamage = t.mock.method(victim.getCombat(), "addDamage");
    deaths.length = 0;
    World.tick(10);
    assert.deepEqual(deaths, [["player:death-began", name(victim), name(attacker)], ["player:died", name(victim), name(attacker)]]);
    assert.deepEqual(addDamage.mock.calls.map(({ arguments: [from, damage] }) => [name(from), damage]), [[name(attacker), 4]]);
  });
}
