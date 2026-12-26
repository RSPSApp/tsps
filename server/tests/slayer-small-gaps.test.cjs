// Run after `yarn build`: node --test tests/slayer-small-gaps.test.cjs
// Disease from the Jiggig monsters and fever spiders, wall beasts coming back early, and a home teleport cast while a
// death spawn attacks. Every plugin loaded, real players, NPCs, hits and deaths, ticked by World.process().
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const Nechryael = require("../plugins/npcs/Nechryael.plugin");

const ROOM = [3440, 3562, 2];
const JIGGIG = [2454, 9432];
let core, api, N, I;
before(async () => {
  ({ core, api } = await world.start([ROOM, JIGGIG, [3168, 9571], [3200, 9571], [3168, 3172]]));
  N = core.NpcIdentifiers;
  I = core.ItemIdentifiers;
});
after(() => world.stop());

const DISEASED = "You have become diseased!";
function disease(player) {
  const request = { player, value: 0 };
  api.emitCustomEvent("disease:state", request);
  return request.value;
}
const near = ([x, y, z], dx) => ({ x: x + dx, y, z });

/** `id` next to the player and attacking it; the player is healed each tick and never fights back. */
function attacked(t, player, id, dx = 1) {
  const at = player.getLocation();
  const npc = api.spawnNpc({ id, ...near([at.getX(), at.getY(), at.getZ()], dx), wanderRadius: 0 });
  t.after(() => api.removeNpc(npc));
  world.tick(1);
  npc.getCombat().attack(player);
  return npc;
}
const heal = (player) => player.setHitpoints(99);

for (const [name, id, value] of [["Zogre", "ZOGRE", 50], ["Skogre", "SKOGRE", 50], ["Slash Bash", "SLASH_BASH", 75], ["the backpack's zombie", "ZOMBIE_44", 50]]) {
  test(`${name}'s attack can disease, for ${value}, also through a protection prayer`, (t) => {
    const player = world.player(t, [...ROOM]);
    core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MELEE);
    attacked(t, player, N[id], id === "SLASH_BASH" ? 2 : 1);
    const caught = world.until(() => { heal(player); player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false); return disease(player) > 0; }, 1500);
    assert.ok(caught, "diseased within 1,500 ticks");
    assert.equal(disease(player), value);
    assert.equal(player.messages.filter((line) => line === DISEASED).length, 1);
  });
}

test("an ordinary zombie diseases nobody", (t) => {
  t.mock.method(core.Misc, "getRandom", () => 0);
  const player = world.player(t, [...ROOM]);
  const zombie = attacked(t, player, N.ZOMBIE);
  let hits = 0;
  api.onCombatHitResolved(({ attacker, target }) => { if (attacker === zombie && target === player) hits++; });
  world.tick(40, () => { heal(player); });
  assert.ok(hits > 2, `${hits} hits`);
  assert.equal(disease(player), 0);
});

test("about one landed attack in eight diseases", (t) => {
  const player = world.player(t, [...ROOM]);
  const zogre = attacked(t, player, N.ZOGRE);
  zogre.getCombat().reset();
  let caught = 0;
  const ROLLS = 4000;
  for (let i = 0; i < ROLLS; i++) {
    const hit = new core.PendingHit(zogre, player, core.CombatFactory.getMethod(zogre), 0);
    core.CombatFactory.executeHit(hit);
    heal(player);
    if (disease(player) > 0) caught++;
    api.emitCustomEvent("disease:cure", { player });
  }
  assert.ok(Math.abs(caught / ROLLS - 1 / 8) < 0.03, `${caught} of ${ROLLS}`);
});

test("a fever spider diseases for 40 without Slayer gloves, and its next hits leave the clock running", (t) => {
  const player = world.player(t, [...ROOM]);
  // Disease on a stat of 1 goes to Hitpoints, so every stat can drop here.
  const skills = core.Skill.values().filter((skill) => skill !== core.Skill.HITPOINTS && skill !== core.Skill.PRAYER);
  for (const skill of skills) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  attacked(t, player, N.FEVER_SPIDER, 1);
  assert.ok(world.until(() => { heal(player); return disease(player) > 0; }, 20), "on its first landed hit");
  assert.equal(disease(player), 40);
  assert.equal(player.messages.filter((line) => line === DISEASED).length, 1);
  const total = () => skills.reduce((sum, skill) => sum + player.getSkillManager().getCurrentLevel(skill), 0);
  const was = total();
  let drained = false;
  world.tick(45, () => { heal(player); drained ||= total() < was; });
  assert.ok(drained, "the drain still comes");
});

test("with Slayer gloves a fever spider doesn't disease", (t) => {
  const player = world.player(t, [...ROOM]);
  world.wear(player, "SLAYER_GLOVES_2");
  attacked(t, player, N.FEVER_SPIDER, 1);
  world.tick(60, () => { heal(player); });
  assert.equal(disease(player), 0);
});

test("two zogres' infections leave the 30-tick drain running", (t) => {
  t.mock.method(core.Misc, "getRandom", () => 0); // every landed attack infects
  const player = world.player(t, [...ROOM]);
  attacked(t, player, N.ZOGRE, 1);
  attacked(t, player, N.ZOGRE, -2);
  assert.ok(world.until(() => { heal(player); return disease(player) > 0; }, 20));
  // An attack on the same tick puts the value straight back up, so count the varp's steps to 49.
  let drops = 0;
  const sender = player.getPacketSender();
  const send = sender.sendConfig.bind(sender);
  sender.sendConfig = (id, value, ...rest) => { if (id === core.CacheDefinitions.getVarpId("disease") && value === 49) drops++; return send(id, value, ...rest); };
  world.tick(95, () => { heal(player); });
  assert.equal(drops, 3, "one step each 30 ticks");
});

test("a Sanfew serum on Slash Bash's disease: slightly better, then cured", async (t) => {
  const player = world.player(t, [...ROOM]);
  api.emitCustomEvent("disease:inflict", { player, value: 75 });
  player.getInventory().adds(I.SANFEW_SERUM_4_, 1);
  const sip = async (dose) => { player.messages.length = 0; await world.clickItem(player, dose, "Drink"); world.tick(5); return player.messages.slice(0, 3); };
  assert.deepEqual(await sip(I.SANFEW_SERUM_4_), ["You're temporarily immunised against poison.", "You feel slightly better.", "You drink some of your Sanfew Serum."]);
  assert.equal(disease(player), 25);
  assert.deepEqual(await sip(I.SANFEW_SERUM_3_), ["You're temporarily immunised against poison.", "You're cured from disease.", "You've become immunised against disease."]);
  assert.equal(disease(player), -50);
});

// ------------------------------------------------------------------ wall beasts
const HOLES = [[3161, 9547], [3162, 9574], [3164, 9556]];
function holes(t) {
  const spawned = HOLES.map(([x, y]) => api.spawnNpc({ id: N.HOLE_IN_THE_WALL, x, y, z: 0, wanderRadius: 0 }));
  world.tick(2);
  t.after(() => { for (const npc of HOLES.flatMap(at)) api.removeNpc(npc); world.tick(30); for (const npc of HOLES.flatMap(at)) api.removeNpc(npc); world.tick(1); });
  assert.deepEqual(HOLES.map((tile) => at(tile).length), [1, 1, 1]);
  return spawned;
}
/** A player in a Slayer helmet who came down into the caves. */
function caver(t) {
  const player = world.player(t, [3168, 3172]);
  world.wear(player, "SLAYER_HELMET");
  player.moveTo(new core.Location(3168, 9572, 0));
  world.tick(1);
  return player;
}
const at = ([x, y]) => world.npcs((npc) => npc.getSpawnPosition().getX() === x && npc.getSpawnPosition().getY() === y);
/** Repelled into the open by a player with a Slayer helmet, then killed by that player's hit. */
function kill(player, [x, y]) {
  player.moveTo(new core.Location(x, y - 1, 0));
  assert.ok(world.until(() => at([x, y])[0]?.getId() === N.WALL_BEAST, 10), "repelled");
  const [beast] = at([x, y]);
  beast.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(beast.getHitpoints(), core.HitMask.RED).setSource(player)]);
  beast.getCombat().addDamage(player, beast.getHitpoints());
  assert.ok(world.until(() => !at([x, y]).length, 15), "dead and gone");
}

test("killing a wall beast brings back the ones already dead, once", (t) => {
  holes(t);
  const player = caver(t);
  kill(player, HOLES[0]);
  world.tick(2);
  assert.equal(at(HOLES[0]).length, 0, "its own wait isn't over");
  kill(player, HOLES[2]);
  world.tick(2);
  assert.equal(at(HOLES[0]).length, 1, "back with the second kill");
  assert.equal(at(HOLES[0])[0].getId(), N.HOLE_IN_THE_WALL);
  assert.equal(at(HOLES[2]).length, 0, "the one just killed waits");
  world.tick(40);
  assert.deepEqual(HOLES.map((tile) => at(tile).length), [1, 1, 1], "nothing came back twice");
});

test("entering the caves brings back the beast by the entrance and no other", (t) => {
  holes(t);
  const player = caver(t);
  kill(player, HOLES[1]);
  // A second death that brings nothing back by itself: both are dead now.
  player.moveTo(new core.Location(3199, 9571, 0));
  world.tick(1);
  player.moveTo(new core.Location(3200, 9571, 0));
  world.tick(1);
  player.moveTo(new core.Location(3199, 9571, 0));
  world.tick(2);
  assert.equal(at(HOLES[1]).length, 0, "a step across the map square's edge is no entrance");
  player.moveTo(new core.Location(3168, 3172, 0));
  world.tick(1);
  assert.equal(at(HOLES[1]).length, 0, "leaving isn't either");
  player.moveTo(new core.Location(3168, 9572, 0));
  world.tick(2);
  assert.equal(at(HOLES[1]).length, 1);
  kill(player, HOLES[0]);
  player.moveTo(new core.Location(3168, 3172, 0));
  world.tick(1);
  player.moveTo(new core.Location(3168, 9572, 0));
  world.tick(2);
  assert.equal(at(HOLES[0]).length, 0, "one further in keeps waiting");
});

// ------------------------------------------------------------------ home teleport
test("a death spawn's hits don't stop a home teleport; another monster's do", async (t) => {
  for (const [spawned, lands] of [[true, true], [false, false]]) {
    const player = world.player(t, [...ROOM]);
    player.setAutoRetaliate(true);
    let hits = 0;
    api.onCombatHitResolved(({ target }) => { if (target === player) hits++; });
    if (spawned) {
      const nechryael = api.spawnNpc({ id: N.NECHRYAEL, ...near(ROOM, 3), wanderRadius: 0 });
      world.tick(1);
      assert.ok(Nechryael._test.summon(nechryael, player));
      api.removeNpc(nechryael);
      assert.ok(world.until(() => hits > 0, 20), "the spawn attacks");
    }
    await world.click(player, 218, core.CacheDefinitions.getSpellByName("Lumbridge Home Teleport").widgetId & 0xffff, -1);
    world.tick(2);
    hits = 0;
    if (!spawned) attacked(t, player, N.ZOMBIE);
    world.tick(26, () => { heal(player); });
    assert.ok(hits > 0, "hit during the cast");
    assert.equal(player.getLocation().getY() < 3400, lands, `lands: ${lands}`);
    for (const npc of world.npcs((each) => each.getId() === N.DEATH_SPAWN)) api.removeNpc(npc);
    world.tick(1);
  }
});

// ------------------------------------------------------------------ Purifying sigil
test("the Purifying sigil on Oathplate armour shows its message (Wiki, Purifying sigil)", async (t) => {
  for (const [base, made] of [[30750, 30777], [30753, 30779], [30756, 30781]]) {
    const player = world.player(t, [...ROOM]);
    const boxes = [];
    const manager = player.getDialogueManager();
    const start = manager.startDialogues.bind(manager);
    manager.startDialogues = (builder) => { for (const dialogue of builder.getDialogues().values()) boxes.push(dialogue.text); return start(builder); };
    const inventory = player.getInventory();
    inventory.adds(I.PURIFYING_SIGIL, 1);
    inventory.adds(base, 1);
    inventory.adds(I.AETHER_RUNE, 2500);
    await world.send(player, { type: "inventory_use_on", slot: 0, itemId: I.PURIFYING_SIGIL, target: { kind: "inventory", slot: 1, itemId: base } });
    world.tick(2);
    assert.ok(inventory.contains(made));
    assert.match(boxes.at(-1), /^The sigil violently draws power from the runes, /);
  }
});
