// Run after `yarn build`: node --test tests/reduced-damage-last-hitpoint.test.cjs
// A target that takes only part of a hit still loses its last hitpoint: the roll is reduced first,
// then cut to the health left. The other way round, half of the 1 left is 0 and it never dies.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const BEAST = 319;
const LAIR = [2990, 4255, 2];

let core;
before(async () => { core = await boot(); });

/** A real hit by `attacker` that rolled `rolls`, each cut to the health `target` has left for it. */
function rolledHit(attacker, target, ...rolls) {
  const hit = new core.PendingHit(attacker, target, core.CombatFactory.getMethod(attacker), { delay: 0, hitAmount: rolls.length });
  let left = target.getHitpoints();
  hit.getHits().forEach((part, index) => {
    part.setDamage(rolls[index]);
    part.capTo(left);
    left -= part.getDamage();
  });
  hit.updateTotalDamage();
  return hit;
}
const amounts = (hit) => hit.getHits().map((part) => part.getDamage());

async function beside(t, hitpoints, { npcId = BEAST, equipment = ["Abyssal whip"] } = {}) {
  const s = await scenario(t, { at: LAIR, seed: 5, equipment, skills: { attack: 99, strength: 99, defence: 99, hitpoints: 99, prayer: 99 } });
  const npc = new core.NPC(npcId, new core.Location(2992, 4253, 2));
  npc.setHitpoints(hitpoints);
  return { ...s, npc };
}

test("a reduction comes off the roll before the health cap, for one hitsplat and for several", async (t) => {
  const { player, npc } = await beside(t, 1);
  const last = rolledHit(player, npc, 40);
  assert.deepEqual(amounts(last), [1]);
  last.multiplyRolls(0.5);
  assert.deepEqual(amounts(last), [1], "20 on 1 hitpoint");
  assert.equal(last.getTotalDamage(), 1);

  const weak = rolledHit(player, npc, 1);
  weak.multiplyRolls(0.5);
  assert.equal(weak.getTotalDamage(), 0, "a roll of 1 is still halved to 0");
  const immune = rolledHit(player, npc, 40);
  immune.multiplyRolls(0);
  assert.equal(immune.getTotalDamage(), 0, "nothing gets through a full protection");
  const blocked = rolledHit(player, npc, 40);
  blocked.getHits()[0].block();
  blocked.multiplyRolls(0.5);
  assert.equal(blocked.getTotalDamage(), 0, "an immune target's 0 stays 0");

  npc.setHitpoints(10);
  const shared = rolledHit(player, npc, 8, 8);
  assert.deepEqual(amounts(shared), [8, 2]);
  shared.multiplyRolls(0.5);
  assert.deepEqual(amounts(shared), [4, 4], "the second uses what the smaller first one leaves");
  const flat = rolledHit(player, npc, 30, 30);
  flat.changeRolls((rolled) => rolled - 24);
  assert.deepEqual(amounts(flat), [6, 4], "never more than the 10 left between them");
  const uncut = rolledHit(player, npc, 4);
  uncut.multiplyRolls(2);
  assert.deepEqual(amounts(uncut), [8], "a hit that was not cut has no cap to keep");

  npc.setHitpoints(1);
  const burn = new core.PendingHit(player, npc, core.CombatFactory.getMethod(player), { delay: 0, statusDamage: true, damage: 10 });
  assert.equal(burn.getTotalDamage(), 1);
  burn.multiplyRolls(0.5);
  assert.equal(burn.getTotalDamage(), 1, "a fixed hit keeps its roll too");
});

test("the Corporeal Beast dies to a whip, which does half damage, and the count is what it lost", async (t) => {
  const { player, npc } = await beside(t, 1);
  const varbits = [];
  const sender = player.getPacketSender();
  const send = sender.sendVarbit;
  t.mock.method(sender, "sendVarbit", function (id, value) { if (id === 999) varbits.push(value); return send.call(this, id, value); });
  const land = (hit) => {
    PluginManager.emitNpcHitModify(npc, hit);
    return hit.getTotalDamage();
  };
  assert.equal(land(rolledHit(player, npc, 1)), 0, "half of a rolled 1");
  assert.equal(land(rolledHit(player, npc, 40)), 1, "half of 40, cut to the 1 left");
  assert.equal(varbits.at(-1), 1, "the damage counter has the hitpoint it lost");
  npc.setHitpoints(30);
  assert.equal(land(rolledHit(player, npc, 40)), 20);
  assert.equal(varbits.at(-1), 21);
});

test("whipping the Beast on its last hitpoint kills it, swing by swing in the world", async (t) => {
  const { player, npc, ticks } = await beside(t, 1);
  t.after(() => { if (npc.isRegistered()) core.World.getRemoveNPCQueue().push(npc); });
  // Its own healing and its dark core's are kept out, so every swing meets the last hitpoint.
  const set = npc.setHitpoints;
  t.mock.method(npc, "setHitpoints", function (value) { return set.call(this, Math.min(value, this.getHitpoints())); });
  core.World.getAddNPCQueue().push(npc);
  await ticks(2);
  for (let tick = 0; tick < 300 && npc.getHitpoints() > 0; tick++) {
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, true);
    if (player.getCombat().getTarget() !== npc) player.getCombat().attack(npc);
    await ticks(1);
  }
  assert.equal(npc.getHitpoints(), 0);
});

test("a shielded tormented demon's fifth off leaves its last hitpoint to be taken", async (t) => {
  const Shared = require("../plugins/bosses/tormenteddemons/Shared.TormentedDemons");
  const Shield = require("../plugins/bosses/tormenteddemons/Shield.TormentedDemons");
  const { player, npc } = await beside(t, 1, { npcId: 13599, equipment: ["Dragon longsword"] }); // an abyssal weapon would pierce the shield
  Shared.setPrayer(npc, "magic");
  const strike = (roll) => {
    const fight = Shared.fightOf(npc);
    fight.launches.set(player, [{ cycle: 0, shielded: true, bonus: 0 }]);
    const hit = rolledHit(player, npc, roll);
    Shield._test.onHitModify({ npc, hit });
    return hit.getTotalDamage();
  };
  assert.equal(strike(40), 1);
  assert.equal(strike(1), 0);
  Shared.setPrayer(npc, "melee");
  assert.equal(strike(40), 0, "its prayer still stops the hit");
});

test("a prayer's share comes off the roll too, so a reduced hit can finish its target", async (t) => {
  const { throughPrayer } = require("../plugins/bosses/yama/Hits.Yama");
  const { player, npc } = await beside(t, 1);
  const through = (roll, share) => {
    const hit = rolledHit(player, npc, roll);
    throughPrayer(hit, share);
    return hit.getTotalDamage();
  };
  assert.equal(through(46, 0.5), 1);
  assert.equal(through(46, 0), 0, "a prayer that stops everything still does");
});
