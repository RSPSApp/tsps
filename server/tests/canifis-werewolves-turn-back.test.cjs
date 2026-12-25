// Run after `yarn build`: node --test tests/canifis-werewolves-turn-back.test.cjs
// A Canifis citizen that became a werewolf is a citizen again 499 ticks after the change, at home and unhurt, whatever the
// fight was doing (rsprox 365, 1850 and 91: plugins/npcs/CanifisCitizens.plugin.js). Real Attack clicks, every plugin loaded.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");

const WEREWOLF_TICKS = 499;
/** Where Boris is placed (data/definitions/npc-spawns.json). */
const HOME = [3489, 3490];
const BORIS = 2613, BORIS_WOLF = 2593;
const FAR_AWAY = [3222, 3218, 0];

const citizens = (s) => [...s.core.World.getNpcs()].filter((npc) => npc?.getRealId?.() === BORIS);
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const move = (s, player, [x, y, z = 0]) => player.moveTo(new s.core.Location(x, y, z));
const beside = (npc) => [at(npc)[0] + 1, at(npc)[1]];

function attack(s, npc, player = s.player) {
  const { actions } = s.core.CacheDefinitions.getNpc(npc.getId());
  assert.equal(dispatchClientMessages(player, [{ type: "npc_option", index: npc.getIndex(), clickType: actions.indexOf("Attack") + 1 }]), true);
}
/** Attacks until the citizen changes. */
async function change(s, npc, player = s.player) {
  attack(s, npc, player);
  for (let i = 0; i < 20 && npc.getId() !== BORIS_WOLF; i++) await s.step(1);
  assert.equal(npc.getId(), BORIS_WOLF, "the blow makes him a werewolf");
}

/** A weak player beside Boris, who has just become a werewolf at a blow of theirs; another player is far away. */
async function werewolf(t, setup = {}) {
  const s = await scenario(t, { at: [HOME[0] + 1, HOME[1]], skills: { hitpoints: 99 }, ...setup });
  s.other = (await scenario(t, { at: FAR_AWAY, skills: { hitpoints: 99 } })).player;
  const wolf = s.core.NPC.create(BORIS, new s.core.Location(...HOME, 0));
  wolf.getMovementCoordinator().setRadius(5);
  s.core.World.getNpcs().add(wolf);
  t.after(() => {
    // One that is dying comes back first, so that it doesn't in the next test.
    for (let i = 0; i < 100; i++) s.core.World.process();
    for (const left of citizens(s)) s.core.World.getNpcs().remove(left);
  });
  s.players = [s.player, s.other];
  /** Ticks with the players kept alive; the fight goes on by itself. */
  s.step = async (n, each = () => {}) => {
    for (let i = 0; i < n; i++) {
      for (const player of s.players) player.setHitpoints(99);
      each(i);
      await s.ticks(1);
    }
  };
  await s.step(1);
  await change(s, wolf);
  return { s, wolf };
}

const isWolf = (s, wolf, when) => {
  assert.ok(wolf.isRegistered() && wolf.getId() === BORIS_WOLF, `${when}: a werewolf`);
  assert.equal(citizens(s).length, 1, `${when}: one Boris in the world`);
};
function isCitizen(s, wolf, when) {
  const all = citizens(s);
  assert.equal(all.length, 1, `${when}: one Boris in the world`);
  const [npc] = all;
  assert.equal(npc.getId(), BORIS, `${when}: a human`);
  assert.ok(npc !== wolf && !wolf.isRegistered(), `${when}: the werewolf is gone`);
  assert.deepEqual(at(npc), HOME, `${when}: at home`);
  assert.equal(npc.getHitpoints(), 60, `${when}: unhurt`);
  assert.ok(npc.getCombat().getTarget() === null, `${when}: fighting nobody`);
  return npc;
}

test("left alone after one blow, the werewolf is a citizen again 499 ticks after the change, and changes again when attacked", async (t) => {
  const { s, wolf } = await werewolf(t);
  move(s, s.player, FAR_AWAY);
  await s.step(WEREWOLF_TICKS - 1);
  isWolf(s, wolf, "one tick early");
  await s.step(1);
  const human = isCitizen(s, wolf, "499 ticks");
  await s.step(WEREWOLF_TICKS);
  assert.ok(citizens(s)[0] === human && human.getId() === BORIS, "a citizen stays one");

  move(s, s.player, beside(human));
  await s.step(1);
  await change(s, human);
  await s.step(WEREWOLF_TICKS);
  isCitizen(s, human, "the second time");
});

test("a fight that is still going ends there: blows in between, another player's too, don't put it off", async (t) => {
  const { s, wolf } = await werewolf(t);
  const { other } = s;
  const wounds = [];
  const each = () => { wounds.push(100 - wolf.getHitpoints()); wolf.setHitpoints(100); };
  await s.step(200, each);
  assert.ok(wounds.some((wound) => wound > 0), "the first player wounds it");
  move(s, s.player, FAR_AWAY);
  await s.step(20);
  move(s, other, beside(wolf));
  await s.step(1);
  attack(s, wolf, other);
  wounds.length = 0;
  await s.step(WEREWOLF_TICKS - 222, each);
  assert.ok(wounds.some((wound) => wound > 0), "the second player wounds it");
  isWolf(s, wolf, "one tick early");
  assert.ok(other.getCombat().getTarget() === wolf && wolf.getCombat().getTarget() === other, "they are still fighting");

  await s.step(1);
  const human = isCitizen(s, wolf, "499 ticks");
  await s.step(20);
  assert.ok(other.getCombat().getTarget() === null, "the player's fight is over");
  assert.equal(human.getId(), BORIS, "nobody goes on to attack the citizen");
  assert.equal(human.getHitpoints(), 60);
});

test("a werewolf far from home, poisoned and at 1 hitpoint comes back at home, unhurt and without the poison", async (t) => {
  const { s, wolf } = await werewolf(t);
  move(s, s.player, FAR_AWAY);
  await s.step(WEREWOLF_TICKS - 1);
  move(s, wolf, [HOME[0] + 12, HOME[1] + 3]);
  wolf.setHitpoints(1);
  s.core.CombatFactory.poisonEntity(wolf, 30);
  assert.ok(wolf.isPoisoned(), "poisoned");
  await s.step(1);
  assert.equal(isCitizen(s, wolf, "499 ticks").isPoisoned(), false);
});

test("a deadly blow still on its way as it turns back lands on nobody", async (t) => {
  const { s, wolf } = await werewolf(t);
  await s.step(WEREWOLF_TICKS - 1, () => wolf.setHitpoints(100));
  wolf.getCombat().getHitQueue().addPendingDamage([new HitDamage(100, HitMask.RED)]);
  await s.step(1);
  const human = isCitizen(s, wolf, "499 ticks");
  await s.step(120);
  assert.ok(citizens(s).length === 1 && citizens(s)[0] === human, "and no second Boris later");
});

for (const before of [1, 2]) {
  test(`killed ${before} tick(s) before, it dies as a werewolf, once, and one citizen comes back`, async (t) => {
    const { s, wolf } = await werewolf(t);
    const deaths = [];
    const { PluginManager: PM } = require("../dist/plugins/PluginManager");
    PM.createApi("CanifisTurnBackTest").onNpcDeath((event) => { if (event.npc === wolf) deaths.push([event.npcId, event.killer?.getUsername()]); });
    await s.step(WEREWOLF_TICKS - before, () => wolf.setHitpoints(100));
    wolf.getCombat().addDamage(s.player, 100);
    wolf.decrementHealth(new HitDamage(100, HitMask.RED));
    assert.equal(wolf.getHitpoints(), 0);
    for (let i = 0; i < 6; i++) {
      await s.step(1);
      if (wolf.isRegistered()) isWolf(s, wolf, "dying");
      else assert.equal(citizens(s).length, 0, "nobody there until the respawn");
    }
    assert.deepEqual(deaths, [[BORIS_WOLF, s.player.getUsername()]]);
    await s.step(100);
    assert.equal(citizens(s).length, 1);
    assert.equal(citizens(s)[0].getId(), BORIS, "one citizen after the respawn");
  });
}

test("a Wolfbane drawn after the change doesn't shorten it, and keeps the citizen human afterwards", async (t) => {
  const { s, wolf } = await werewolf(t, { skills: { hitpoints: 99, attack: 40 }, inventory: ["Wolfbane"] });
  const slot = s.player.getInventory().getSlotForItemId(s.core.ItemIdentifiers.WOLFBANE);
  dispatchClientMessages(s.player, [{ type: "inventory_action", widgetId: s.core.Inventory.INTERFACE_ID, slot, itemId: s.core.ItemIdentifiers.WOLFBANE, option: "Wield" }]);
  await s.step(2);
  assert.equal(s.player.getEquipment().getItems()[s.core.Equipment.WEAPON_SLOT].getId(), s.core.ItemIdentifiers.WOLFBANE, "drawn");
  attack(s, wolf);
  await s.step(WEREWOLF_TICKS - 3, () => wolf.setHitpoints(100));
  isWolf(s, wolf, "one tick early");
  await s.step(1);
  const human = isCitizen(s, wolf, "499 ticks");
  move(s, s.player, beside(human));
  await s.step(1);
  attack(s, human);
  let hurt = false;
  await s.step(60, () => { hurt ||= human.getHitpoints() < 60; human.setHitpoints(60); });
  assert.ok(hurt, "fought with the Wolfbane");
  assert.equal(human.getId(), BORIS);
});
