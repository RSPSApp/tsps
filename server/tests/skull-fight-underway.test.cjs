// Run after `yarn build`: node --test tests/skull-fight-underway.test.cjs
// When a fight between two players counts as under way, so that attacking goes on without a new skull (docs/skulling.md): by the
// player's own recorded attack, until 60 seconds after it or either player's death. Who was attacked or hurt hits back freely
// either way. Real players, clicks and world ticks; places, dice and times are set, and so is damage that is no attack.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const WILDERNESS = [3240, 3640]; // multi-way
const SKULL_PREVENTION = 13131;
const REFUSED = "You cannot attack this target as it would result in you getting skulled.";
let core;

before(async () => { ({ core } = await World.start([WILDERNESS])); });
after(() => World.stop());

function stand(...players) {
  players.forEach((player, east) => {
    player.moveTo(new core.Location(WILDERNESS[0] + east, WILDERNESS[1], 0));
    player.needsPlacement = false;
  });
  World.tick(1);
}
function fighters(t, count = 2) {
  const players = Array.from({ length: count }, () => World.player(t, WILDERNESS));
  for (const player of players) World.wear(player, "BRONZE_DAGGER");
  stand(...players);
  return players;
}

/** One attack by a click, for `damage`; both stop. The setting may refuse it. Whether the attacker has a skull then. */
async function attack(attacker, target, damage = 5) {
  for (const player of [attacker, target]) player.setHitpoints(99);
  const swung = () => attacker.getCombat().ticksSinceSwingAtPlayer() < 2;
  if (swung()) World.tick(2); // the last one
  attacker.messages.length = 0;
  World.fixDice(attacker, target, [damage]);
  await World.send(attacker, { type: "player_option", index: target.getIndex(), option: 1 });
  assert.ok(World.until(() => swung() || attacker.messages.includes(REFUSED), 12), attacker.messages.at(-1));
  const refused = !swung();
  for (const player of [attacker, target]) player.getCombat().reset();
  return refused ? "refused" : attacker.isSkulled() ? "skulled" : "free";
}
/** An attack that skulls; PK Skull Prevention refuses it first. */
async function assertSkulls(attacker, target) {
  assert.equal(attacker.isSkulled(), false);
  attacker.getPacketSender().sendVarbit(SKULL_PREVENTION, 1);
  assert.equal(await attack(attacker, target), "refused");
  attacker.getPacketSender().sendVarbit(SKULL_PREVENTION, 0);
  assert.equal(await attack(attacker, target), "skulled");
}
/** An attack that doesn't, with the setting on. */
async function assertFree(attacker, target, damage) {
  attacker.getPacketSender().sendVarbit(SKULL_PREVENTION, 1);
  assert.equal(await attack(attacker, target, damage), "free");
}
const hurtBy = (player, other) => player.getCombat().damageMapContains(other);

/** `player` takes damage that counts as `other`'s and is no attack. */
function hurt(player, other) {
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(5, core.HitMask.RED).setSource(other).markCreditsSource()]);
  assert.ok(World.until(() => hurtBy(player, other), 3), "it counts");
}
/** They die by nobody's hand and come back beside the other. */
function dieAndReturn(player, other) {
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
  assert.ok(World.until(() => player.isDyingReturn(), 3), "they die");
  assert.ok(World.until(() => !player.isDyingReturn(), 15), "they are back");
  if ((player.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId() ?? -1) <= 0) World.wear(player, "BRONZE_DAGGER");
  stand(player, other);
}

const NO_ATTACKS = {
  "damage that is no attack": (player, other) => hurt(other, player),
  "the other's PJ timer alone": (player, other) => other.getCombat().setUnderAttack(player),
};
for (const [what, happens] of Object.entries(NO_ATTACKS)) {
  test(`${what} starts no fight: the first attack skulls`, async (t) => {
    const [player, other] = fighters(t);
    happens(player, other);
    await assertSkulls(player, other);
  });
}

for (const whose of ["the attacker's", "the other's"]) {
  test(`a fight ends with ${whose} death`, async (t) => {
    const [player, other] = fighters(t);
    assert.equal(await attack(player, other), "skulled");
    dieAndReturn(...(whose === "the attacker's" ? [player, other] : [other, player]));
    player.setSkullTimer(0); // run out, if it wasn't lost
    hurt(other, player);
    await assertSkulls(player, other);
  });

  test(`who was attacked hits back without a skull after ${whose} death as well`, async (t) => {
    const [other, player] = fighters(t);
    assert.equal(await attack(other, player), "skulled");
    await assertFree(player, other);
    dieAndReturn(...(whose === "the attacker's" ? [other, player] : [player, other]));
    await assertFree(player, other);
  });
}

test("who was hurt hits back without a skull", async (t) => {
  const [player, other] = fighters(t);
  hurt(player, other);
  World.tick(24);
  await assertFree(player, other);
});

test("who was attacked once goes on hitting back for minutes without a skull, for 0 or more, at two at a time", async (t) => {
  const [player, first, second] = fighters(t, 3);
  assert.equal(await attack(first, player), "skulled");
  assert.equal(await attack(second, player, 0), "skulled");
  for (let round = 0; round < 24; round++) {
    await assertFree(player, first, round % 2 ? 5 : 0);
    await assertFree(player, second, round % 3 ? 5 : 0);
    World.tick(4);
  }
});

test("in a fight under way a further attack restarts a skull that runs, and gives no new one for 60 seconds once it has run out", async (t) => {
  const [player, other] = fighters(t);
  assert.equal(await attack(player, other), "skulled");
  player.setSkullTimer(500);
  assert.equal(await attack(player, other), "skulled");
  assert.ok(player.getSkullTimer() > 2900, `${player.getSkullTimer()} ticks left`);
  player.setSkullTimer(1);
  World.tick(90);
  assert.equal(player.isSkulled(), false, "it has run out");
  await assertFree(player, other);
  World.tick(104);
  await assertSkulls(player, other);
});

test("hits for 0 alone keep a fight under way only while the other's PJ timer runs", async (t) => {
  for (const [ticks, free] of [[5, true], [40, false]]) {
    const [player, other] = fighters(t);
    assert.equal(await attack(player, other, 0), "skulled");
    player.setSkullTimer(0);
    World.tick(ticks);
    if (free) await assertFree(player, other);
    else await assertSkulls(player, other);
  }
});

test("the 60 seconds count from the last attack, not from the last damage: a burn doesn't make them longer", async (t) => {
  for (const [ticks, free] of [[95, true], [104, false]]) {
    const [player, other] = fighters(t);
    assert.equal(await attack(other, player), "skulled");
    World.tick(4);
    World.wear(player, "BURNING_CLAWS");
    World.tick(2);
    World.armSpecial(player);
    const random = t.mock.method(Math, "random", () => 0.1); // every hit burns
    await assertFree(player, other);
    World.tick(1);
    random.mock.restore();
    for (let tick = 1, burnt = 0; tick < ticks; tick++) {
      const before = other.getHitpoints();
      World.tick(1);
      if (other.getHitpoints() < before) burnt = tick;
      if (tick === 60) assert.ok(burnt > 30, `it burns for ${burnt} ticks`);
    }
    assert.equal(hurtBy(other, player), true);
    if (free) await assertFree(player, other);
    else await assertSkulls(player, other);
  }
});
