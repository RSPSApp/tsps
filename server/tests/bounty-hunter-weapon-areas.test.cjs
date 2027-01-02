// Run after `yarn build`: node --test tests/bounty-hunter-weapon-areas.test.cjs
// Vesta's spear (bh) and Statius's warhammer (bh) attack in Daimon's Crater and the other places their Wiki pages list, and
// nowhere else. Every plugin is loaded, and the players click Attack on a monster and on each other.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");

const ATTACK_NPC = 2, ATTACK_PLAYER = 1;
const LUMBRIDGE = [3222, 3230], WILDERNESS = [3160, 3544], CRATER = [3446, 4005];
const WEAPONS = ["VESTAS_SPEAR_BH_", "STATIUSS_WARHAMMER_BH_"];
const REFUSED = "This weapon can only be used in the permitted PvP minigames and combat rings.";
/** More than either weapon takes in the ticks of a test. */
const HARDY = 1000;
let core, api;
before(async () => { ({ core, api } = await world.start([LUMBRIDGE, WILDERNESS, CRATER])); });
after(() => world.stop());

/** A monster next to `it` that stays there. */
function monster(t, it) {
  const at = it.getLocation();
  const npc = api.spawnNpc({ id: core.NpcIdentifiers.GUARD, x: at.getX() + 1, y: at.getY(), z: 0, wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  npc.setHitpoints(HARDY);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** Two players next to each other, who are there for a tick before anything is clicked. */
function pair(t, [x, y], weapon) {
  const [it, other] = [world.player(t, [x, y]), world.player(t, [x + 1, y])];
  world.wear(it, weapon);
  world.tick(2);
  return { it, other };
}

const attackNpc = (it, npc) => world.send(it, { type: "npc_option", index: npc.getIndex(), clickType: ATTACK_NPC });
const attackPlayer = (it, other) => world.send(it, { type: "player_option", index: other.getIndex(), option: ATTACK_PLAYER });
const swings = (it, target) => world.until(() => it.getCombat().getTarget() === target && it.getCombat().getAttackDelay() > 0, 8);

for (const weapon of WEAPONS) {
  test(`${weapon}: no attack on a monster in Lumbridge, also with the special attack on`, async (t) => {
    const it = world.player(t, LUMBRIDGE);
    world.wear(it, weapon);
    const npc = monster(t, it);
    world.tick(1);
    for (const special of [false, true]) {
      if (special) world.armSpecial(it);
      it.messages.length = 0;
      await attackNpc(it, npc);
      assert.equal(swings(it, npc), false, `special ${special}`);
      assert.ok(it.messages.includes(REFUSED), it.messages.join("|"));
      assert.equal(npc.getHitpoints(), HARDY);
    }
    assert.equal(it.getSpecialPercentage(), 100, "no energy is used");
  });

  test(`${weapon}: no attack on a player in the Wilderness`, async (t) => {
    const { it, other } = pair(t, WILDERNESS, weapon);
    await attackPlayer(it, other);
    assert.equal(swings(it, other), false);
    assert.ok(it.messages.includes(REFUSED), it.messages.join("|"));
  });

  test(`${weapon}: attacks a player in Daimon's Crater`, async (t) => {
    const { it, other } = pair(t, CRATER, weapon);
    world.tick(100, () => { it.setHitpoints(99); other.setHitpoints(99); }); // a new arrival can't be attacked at first
    await attackPlayer(it, other);
    assert.equal(swings(it, other), true, it.messages.join("|"));
    assert.ok(!it.messages.includes(REFUSED));
  });
}

test("the ordinary spear and warhammer attack in Lumbridge and in the Wilderness", async (t) => {
  for (const weapon of ["VESTAS_SPEAR", "STATIUSS_WARHAMMER"]) {
    const it = world.player(t, LUMBRIDGE);
    world.wear(it, weapon);
    const npc = monster(t, it);
    world.tick(1);
    await attackNpc(it, npc);
    assert.equal(swings(it, npc), true, `${weapon} on a monster: ${it.messages.join("|")}`);
    const wild = pair(t, WILDERNESS, weapon);
    await attackPlayer(wild.it, wild.other);
    assert.equal(swings(wild.it, wild.other), true, `${weapon} on a player: ${wild.it.messages.join("|")}`);
  }
});
