// Run after `yarn build`: node --test tests/khopesh-lightning-player-kills.test.cjs
// A player the Thunder khopesh's lightning kills is its caller's kill, and a bolt that is stopped counts nothing. One it hits has
// been attacked: the caller may get a skull. Real clicks between Raging Echoes characters in the multi-way Wilderness, every
// plugin loaded.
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

/** The special's two hits do `hits`, and its lightning is on its way. */
async function callLightning(attacker, target, hits) {
  World.wear(attacker, KHOPESH);
  World.tick(2);
  World.fixDice(attacker, target, hits);
  World.armSpecial(attacker);
  await World.send(attacker, { type: "player_option", index: target.getIndex(), option: 1 });
  assert.ok(World.until(() => attacker.getSpecialPercentage() < 100, 12), attacker.messages.at(-1));
  attacker.getCombat().reset();
}

for (const [who, hits] of [["another player in its 3x3", [5, 5]], ["its target, whom the special's two hits did nothing to", [0, 0]]]) {
  test(`the lightning's kill of ${who} is its caller's`, async (t) => {
    const [attacker, target, bystander] = [0, 1, 2].map((tiles) => fighter(t, tiles));
    const victim = hits[0] > 0 ? bystander : target;
    await callLightning(attacker, target, hits);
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

const STOPPED = {
  "a phoenix necklace": {
    wears: "PHOENIX_NECKLACE",
    hitpoints: 25,
    // A hit just before the bolt takes the wearer to 15: the necklace heals them, and what else was coming is dropped.
    before: (victim, queue) => queue([new core.HitDamage(10, core.HitMask.RED)]),
    used: (victim) => victim.getEquipment().get(core.Equipment.AMULET_SLOT).getId() <= 0,
  },
  "a Flask of Fervour's shield": {
    // The next league's relic: every hit on its owner is 0 for four ticks.
    async activate(victim) {
      victim.setAttribute("league:type", 6);
      victim.setAttribute("league:relics", { 7: 3 });
      victim.getInventory().adds(core.ItemIdentifiers.FLASK_OF_FERVOUR, 1);
      await World.clickItem(victim, core.ItemIdentifiers.FLASK_OF_FERVOUR, "Activate");
    },
    hitpoints: 99,
    used: (victim) => victim.getHitpoints() === 99,
  },
};
for (const [what, { wears, activate, hitpoints, before: first, used }] of Object.entries(STOPPED)) {
  test(`a bolt that ${what} stops counts nothing for its caller`, async (t) => {
    const [attacker, victim] = [0, 1].map((tiles) => fighter(t, tiles));
    if (wears) World.wear(victim, wears);
    await callLightning(attacker, victim, [0, 0]);
    await activate?.(victim);
    t.mock.method(Math, "random", () => 0.99);
    victim.setHitpoints(hitpoints);
    const bolts = [];
    const queue = victim.getCombat().getHitQueue();
    const { addPendingDamage } = queue;
    t.mock.method(queue, "addPendingDamage", function (hits) {
      if (hits[0].getSource() === attacker) {
        bolts.push(hits[0].getDamage());
        first?.(victim, (own) => addPendingDamage.call(this, own));
      }
      return addPendingDamage.call(this, hits);
    });
    const credited = [];
    const { addDamage } = victim.getCombat();
    t.mock.method(victim.getCombat(), "addDamage", function (from, damage) {
      if (from === attacker && damage > 0) credited.push(damage);
      return addDamage.call(this, from, damage);
    });
    assert.ok(World.until(() => bolts.length > 0, 6), "the lightning strikes");
    World.tick(1);
    assert.ok(bolts.length === 1 && bolts[0] > 0, `one bolt, of ${bolts}`);
    assert.ok(used(victim), `stopped: ${victim.getHitpoints()} hitpoints`);
    assert.deepEqual(credited, []);
    assert.equal(victim.getCombat().damageMapContains(attacker), false);
  });
}

const clickAttack = (target) => ({ type: "player_option", index: target.getIndex(), option: 1 });

for (const [what, roll] of [["a 0", 0], ["some damage", 0.2]]) {
  test(`the lightning is an attack on another player in its 3x3 (${what}): its caller is skulled, who only hit back at the target`, async (t) => {
    const [attacker, target, bystander] = [0, 1, 2].map((tiles) => fighter(t, tiles));
    World.tick(2);
    await World.send(target, clickAttack(attacker));
    assert.ok(World.until(() => attacker.getCombat().getAttacker() === target, 12), target.messages.at(-1));
    assert.deepEqual([target.isSkulled(), attacker.isSkulled()], [true, false], "the target attacked first");
    await callLightning(attacker, target, [5, 5]);
    target.getCombat().reset();
    World.tick(1);
    assert.equal(attacker.isSkulled(), false, "hitting back is free");
    assert.equal(bystander.logoutRefusal(), null);

    t.mock.method(Math, "random", () => roll);
    const before = bystander.getHitpoints();
    assert.ok(World.until(() => attacker.isSkulled(), 5), "the lightning's skull");
    assert.equal(bystander.getHitpoints() < before, roll > 0);
    assert.match(String(bystander.logoutRefusal()), /end of combat/);
    t.mock.restoreAll();

    await World.send(bystander, clickAttack(attacker));
    assert.ok(World.until(() => bystander.getCombat().ticksSinceSwingAtPlayer() < 2, 12), bystander.messages.at(-1));
    assert.equal(bystander.isSkulled(), false, "the bystander may hit back");
  });
}

test("the lightning gives no skull for the player its caller hit back at, though the 60 seconds are over as it lands", async (t) => {
  const [attacker, target, other] = [0, 1, 2].map((tiles) => fighter(t, tiles));
  World.tick(2);
  World.fixDice(target, attacker, [0]);
  await World.send(target, clickAttack(attacker));
  assert.ok(World.until(() => target.getCombat().ticksSinceSwingAtPlayer() < 1, 12), target.messages.at(-1));
  target.getCombat().reset();
  World.wear(attacker, KHOPESH);
  attacker.getPacketSender().sendVarbit(13131, 1); // PK Skull Prevention
  World.tick(94 - target.getCombat().ticksSinceSwingAtPlayer()); // callLightning takes 3 more until the special

  t.mock.method(Math, "random", () => 0.3);
  World.fixDice(other, target, [0]);
  await callLightning(attacker, target, [0, 0]);
  await World.send(other, clickAttack(target)); // the target's fight is with somebody else as the bolt lands
  const before = target.getHitpoints();
  assert.ok(World.until(() => target.getHitpoints() < before, 6), "the bolt lands");
  assert.ok(target.getCombat().getAttacker() === other, "the other has hit them");
  assert.equal(attacker.isSkulled(), false, attacker.messages.at(-1));
});

test("the lightning on its target alone, who attacked first, gives no skull", async (t) => {
  const [attacker, target] = [0, 1].map((tiles) => fighter(t, tiles));
  World.tick(2);
  await World.send(target, clickAttack(attacker));
  assert.ok(World.until(() => attacker.getCombat().getAttacker() === target, 12), target.messages.at(-1));
  await callLightning(attacker, target, [1, 1]);
  target.getCombat().reset();
  World.tick(1);
  t.mock.method(Math, "random", () => 0.2);
  const before = target.getHitpoints();
  assert.ok(World.until(() => target.getHitpoints() < before, 6), "the lightning lands");
  assert.equal(attacker.isSkulled(), false);
});
