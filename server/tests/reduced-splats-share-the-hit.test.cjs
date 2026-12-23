// Run after `yarn build`: node --test tests/reduced-splats-share-the-hit.test.cjs
// The hitsplats of one hit share the hitpoints its target had. What armour, a shield or an effect takes off
// one of them as they land goes to the next one that was cut to those hitpoints, as with a protection prayer.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");

const FIELD = [3222, 3228, 0];
const HILL_GIANT = 2098;
const JUSTICIAR = ["Justiciar faceguard", "Justiciar chestguard", "Justiciar legguards"];
const ELYSIAN = ["Elysian spirit shield"];

let core;
before(async () => { core = await boot(); });

/** A player hit by a monster and by another player, both beside them. Chances under a half happen. */
async function struck(t, equipment) {
  const stats = { attack: 99, strength: 99, defence: 99, hitpoints: 99, prayer: 99 };
  const { player, ticks } = await scenario(t, { at: FIELD, equipment, skills: stats });
  const { player: rival } = await scenario(t, { at: [FIELD[0] + 1, FIELD[1], 0], skills: stats });
  for (const fighter of [player, rival]) fighter.setAutoRetaliate(false);
  const monster = new core.NPC(HILL_GIANT, new core.Location(FIELD[0], FIELD[1] + 1, 0));
  monster.setRegistered(true);
  t.mock.method(Math, "random", () => 0.5);
  return { player, rival, monster, ticks };
}

/** A real hit that rolled `rolls`, each cut to the hitpoints `target` has left for it. */
function rolledHit(attacker, target, ...rolls) {
  const hit = new core.PendingHit(attacker, target, core.CombatFactory.MELEE_COMBAT, { delay: 0, hitAmount: rolls.length, handleAfterHitEffects: false });
  let left = target.getHitpoints();
  hit.getHits().forEach((part, index) => {
    part.setDamage(rolls[index]);
    part.capTo(left);
    left -= part.getDamage();
  });
  hit.updateTotalDamage();
  return hit;
}

/** The hitsplats as they land on a target with this many hitpoints. */
function lands(attacker, target, hitpoints, ...rolls) {
  target.setHitpoints(hitpoints);
  const hit = rolledHit(attacker, target, ...rolls);
  core.CombatFactory.applyHitTimeDefences(hit);
  const splats = hit.getHits().map((part) => part.getDamage());
  assert.equal(hit.getTotalDamage(), splats.reduce((sum, damage) => sum + damage, 0));
  return splats;
}

test("a later hitsplat uses the hitpoints an earlier, reduced one leaves", async (t) => {
  const { player, rival, monster } = await struck(t, ELYSIAN);
  for (const [name, attacker] of [["a player", rival], ["a monster", monster]]) {
    assert.deepEqual(lands(attacker, player, 10, 8, 8), [6, 4], `${name}: a quarter off each roll, 10 between them`);
    assert.deepEqual(lands(attacker, player, 10, 12, 12), [9, 1], `${name}: the second had none left before`);
    assert.deepEqual(lands(attacker, player, 10, 4, 4, 8), [3, 3, 4], `${name}: two reduced ones make room for the third`);
    assert.deepEqual(lands(attacker, player, 10, 8, 3), [6, 2], `${name}: never more than its own reduced roll`);
    assert.deepEqual(lands(attacker, player, 10, 20, 20), [10, 0], `${name}: one that takes it all leaves nothing`);
    assert.deepEqual(lands(attacker, player, 10, 0, 40), [0, 10], `${name}: a miss stays a miss`);
  }
});

test("Justiciar armour, which reduces only monsters' hits, does the same", async (t) => {
  const { player, rival, monster } = await struck(t, JUSTICIAR);
  const [reduced] = lands(monster, player, 99, 8);
  assert.ok(reduced < 8, "it takes something off");
  assert.deepEqual(lands(monster, player, 10, 8, 8), [reduced, 10 - reduced]);
  assert.deepEqual(lands(rival, player, 10, 8, 8), [8, 2], "a player's hit is not reduced");
});

test("the combat masteries' damage reduction does the same", async (t) => {
  const { player, rival, monster } = await struck(t, []);
  player.setProfile("league");
  player.setAttribute("league:type", 5);
  player.setAttribute("league:masteries", { melee: 4, ranged: 0, magic: 0 });
  for (const [name, attacker] of [["a player", rival], ["a monster", monster]]) {
    assert.deepEqual(lands(attacker, player, 99, 8, 8), [7, 7], `${name}: each roll is reduced`);
    assert.deepEqual(lands(attacker, player, 10, 8, 8), [7, 3], `${name}: the second uses what the first leaves`);
  }
});

test("Fluid Strikes takes its share off the roll, and nothing off a splat that is fatal", async (t) => {
  const { player, rival, monster } = await struck(t, []);
  player.setProfile("league");
  player.setAttribute("league:type", 2);
  player.setAttribute("league:relics", { 2: 2 });
  for (const [name, attacker] of [["a player", rival], ["a monster", monster]]) {
    assert.deepEqual(lands(attacker, player, 99, 18, 18), [15, 15], `${name}: 15% off each roll`);
    assert.deepEqual(lands(attacker, player, 20, 18, 18), [15, 5], `${name}: the second uses what the first leaves`);
    assert.deepEqual(lands(attacker, player, 20, 18, 5), [15, 5], `${name}: 5 is fatal with 5 left, so it is not reduced`);
    assert.deepEqual(lands(attacker, player, 20, 18, 4), [15, 3], `${name}: 4 is not`);
    assert.deepEqual(lands(attacker, player, 20, 20), [20], `${name}: a single fatal hit is not reduced`);
    assert.deepEqual(lands(attacker, player, 21, 20), [17], `${name}: one short of it is`);
  }
  player.setHitpoints(10);
  const healed = rolledHit(monster, player, 18);
  player.setHitpoints(30);
  core.CombatFactory.applyHitTimeDefences(healed);
  assert.equal(healed.getTotalDamage(), 10, "healed before it lands: 15 of the 18, still cut to the 10 it was rolled at");
});

test("a hit the target has the hitpoints for is only reduced, and nothing changes without a reduction", async (t) => {
  const { player, rival, monster } = await struck(t, ELYSIAN);
  assert.deepEqual(lands(monster, player, 99, 8, 8), [6, 6]);
  assert.deepEqual(lands(rival, player, 99, 1, 7, 20), [0, 5, 15]);
  assert.deepEqual(lands(rival, player, 16, 8, 8), [6, 6], "exactly the hitpoints left is not cut");
  const bare = await struck(t, []);
  assert.deepEqual(lands(bare.monster, bare.player, 10, 8, 8), [8, 2]);
  assert.deepEqual(lands(bare.rival, bare.player, 10, 0, 20, 5), [0, 10, 0]);
});

/** What a hit counts for before it is cut to `hitpoints`, its reductions taken off (Vengeance returns a share of it). */
function counted(attacker, target, hitpoints, ...rolls) {
  target.setHitpoints(hitpoints);
  const hit = rolledHit(attacker, target, ...rolls);
  core.CombatFactory.applyHitTimeDefences(hit);
  return { landed: hit.getHits().map((part) => part.getDamage()), whole: hit.getUncappedDamage() };
}

const league = (type, attributes) => (player) => {
  player.setProfile("league");
  player.setAttribute("league:type", type);
  for (const [key, value] of Object.entries(attributes)) player.setAttribute(key, value);
};
for (const [name, equipment, prepare = () => {}] of [
  ["the Elysian", ELYSIAN], ["Justiciar armour", JUSTICIAR], ["the rondache", ["Rondache"]],
  ["the combat masteries", [], league(5, { "league:masteries": { melee: 4, ranged: 0, magic: 0 } })],
]) {
  test(`${name}: a splat the hitpoints leave nothing for lands as 0, and counts with its reduction`, async (t) => {
    const { player, monster } = await struck(t, equipment);
    prepare(player);
    const { landed: reduced, whole } = counted(monster, player, 99, 45, 41);
    assert.ok(whole < 86 && whole === reduced[0] + reduced[1], "both are reduced at full health");
    assert.deepEqual(counted(monster, player, 5, 45, 41), { landed: [5, 0], whole });
    assert.deepEqual(counted(monster, player, 5, 45, 0), { landed: [5, 0], whole: reduced[0] }, "a miss adds nothing");
  });
}

test("a splat that lands as 0 shows and spends nothing", async (t) => {
  const { player, monster } = await struck(t, ELYSIAN);
  const graphics = t.mock.method(player, "performGraphic");
  counted(monster, player, 5, 45, 41);
  assert.equal(graphics.mock.callCount(), 1, "the Elysian's graphic, for the splat that hurt");
  const bearer = await struck(t, ["Rondache"]);
  counted(bearer.monster, bearer.player, 5, 45, 41);
  assert.equal(bearer.player.getAttribute("rondache:charges"), 2, "the 2 taken off the splat that hurt");
  const asked = [];
  core.PluginManager.createApi("LandsAsNothingTest").registerIncomingDamageModifier((entity, damage) => { if (entity === player) asked.push(damage.getDamage()); });
  counted(monster, player, 5, 45, 41);
  assert.deepEqual(asked, [5], "what reacts to a hit is not told of the other");
});

test("Power of Death halves a splat that lands as 0, which doesn't end it without the staff", async (t) => {
  const until = core.World.getProcessCycle() + 100;
  const { player, monster } = await struck(t, ["Staff of the dead"]);
  player.setAttribute("power-of-death:until", until);
  assert.deepEqual(counted(monster, player, 99, 45, 41), { landed: [22, 20], whole: 42 });
  assert.deepEqual(counted(monster, player, 5, 45, 41), { landed: [5, 0], whole: 42 });
  for (const [hitpoints, landed, left] of [[0, [0, 0], until], [99, [45, 41], null]]) {
    const bare = await struck(t, []);
    bare.player.setAttribute("power-of-death:until", until);
    assert.deepEqual(counted(bare.monster, bare.player, hitpoints, 45, 41), { landed, whole: 86 }, "no staff, no halving");
    assert.equal(bare.player.getAttribute("power-of-death:until"), left, `on ${hitpoints} hitpoints`);
  }
});

test("Vengeance returns 75% of the reduced hit, a splat that lands as 0 included", async (t) => {
  for (const hitpoints of [99, 5]) {
    const { player, monster, ticks } = await struck(t, ["Rondache"]);
    const returned = [];
    t.mock.method(monster.getCombat().getHitQueue(), "addPendingDamage", (splats) => returned.push(...splats.map((splat) => splat.getDamage())));
    player.setHitpoints(hitpoints);
    player.setHasVengeance(true);
    core.CombatFactory.executeHit(rolledHit(monster, player, 45, 41));
    await ticks(2);
    assert.deepEqual(returned, [61], `${hitpoints} hitpoints: 43 and 39 of the 45 and 41`);
  }
});

test("a hit of two splats lands with both amounts in the world", async (t) => {
  const { player, rival, ticks } = await struck(t, ELYSIAN);
  player.setHitpoints(10);
  rival.getCombat().setUnderAttack(null);
  player.getCombat().getHitQueue().addPendingHit(rolledHit(rival, player, 8, 8), core.World.getProcessCycle());
  await ticks(2);
  assert.equal(player.getCombat().getHitQueue().getLastAppliedHit().getDamage(), 4);
  assert.equal(player.getHitpoints(), 0);
});
