// Run after `yarn build`: node --test tests/retribution-skull-prevention.test.cjs
// Whom a dying player's Retribution hits with PK Skull Prevention on and off (docs/retribution.md, docs/skulling.md): the setting
// spares who would give a skull, not a player whom the dying one was still fighting. Real players, clicks and world ticks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const WILDERNESS = [3240, 3640]; // multi-way
const SKULL_PREVENTION = 13131;
const MOST = 24; // a quarter of 99 Prayer
let core;

before(async () => { ({ core } = await World.start([WILDERNESS])); });
after(() => World.stop());

function standing(t, east) {
  const player = World.player(t, [WILDERNESS[0] + east, WILDERNESS[1]]);
  World.wear(player, "BRONZE_DAGGER");
  return player;
}
/** One attack by a click, for 5; both stop. */
async function attack(attacker, target) {
  for (const player of [attacker, target]) player.setHitpoints(99);
  const swung = () => attacker.getCombat().ticksSinceSwingAtPlayer() < 2;
  if (swung()) World.tick(2); // the last one
  World.fixDice(attacker, target, [5]);
  await World.send(attacker, { type: "player_option", index: target.getIndex(), option: 1 });
  assert.ok(World.until(swung, 12), attacker.messages.at(-1));
  for (const player of [attacker, target]) player.getCombat().reset();
}

for (const setting of [0, 1]) {
  test(`with PK Skull Prevention ${setting ? "on" : "off"} it hits the player they are fighting${setting ? ", not one who would give a skull" : " and one who would give a skull"}`, async (t) => {
    const [player, foe, bystander] = [1, 0, 2].map((east) => standing(t, east));
    World.tick(2);
    player.getPacketSender().sendVarbit(SKULL_PREVENTION, setting);
    await attack(foe, player);
    for (let round = 0; round < 12; round++) { // the foe's own attack is over 60 seconds ago then
      await attack(player, foe);
      World.tick(8);
    }
    await attack(player, foe);
    assert.equal(player.isSkulled(), false, "they only hit back");
    World.tick(2);

    core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.RETRIBUTION);
    for (const other of [foe, bystander]) other.setHitpoints(99);
    const { randomInclusive } = core.Misc;
    t.mock.method(core.Misc, "randomInclusive", (min, max) => (min === 0 && max === MOST ? MOST : randomInclusive.call(core.Misc, min, max)));
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
    assert.ok(World.until(() => player.isDyingReturn(), 3), "they die");
    assert.ok(World.until(() => !player.isDyingReturn(), 15), "they are back");
    assert.deepEqual([foe, bystander].map((other) => 99 - other.getHitpoints()), [MOST, setting ? 0 : MOST]);
  });
}
