// Run after `yarn build`: node --test tests/sea-combat-enemy-crew-fight.test.cjs
// The crew of The Red Reef's pirate ships, shot at from the player's own deck (seacombat/EnemyCrew.SeaCombat.js).
// Wiki (The Red Reef) and rsprox 238/4152 ticks 749-903, 241/900144 ticks 3854-4037. Real clicks in a headless world.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { Projectile } = require("../dist/game/model/Projectile");
const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
const ShipCombat = require("../plugins/skills/sailing/ShipCombat.Sailing");
const StaticShips = require("../plugins/skills/sailing/StaticShips.Sailing");

const OPEN_SEA = { x: 3013, y: 2998 };
const OLD_JACK = 15680;
const BLOODY_JACK = 15682;
const CAPTAIN_JACK = 15684;
const MAGIC_SHORTBOW = 861;
const RUNE_ARROW = 892;
const RUNE_SCIMITAR = 1333;
const AIR_RUNE = 556;
const MIND_RUNE = 558;
const IRON_ARROW_TRAVEL = 9;

before(async () => {
  await boot();
  new NpcDefinitionLoader().load();
});

/** A player on the deck of their own skiff out at sea, off its helm, with an enemy ship `tiles` to the east. */
async function besideShip(t, { weapon = MAGIC_SHORTBOW, tiles = 5, inventory = [] } = {}) {
  const core = await boot();
  const s = await scenario(t, {
    at: [3069, 2987], skills: { sailing: 99, ranged: 99, attack: 99, magic: 99, hitpoints: 99 }, quests: { all: "complete" }, boat: "skiff",
    inventory, equipment: [weapon, [RUNE_ARROW, 500]],
  });
  const { player } = s;
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { actions } = sdk.client;
    await actions.waitForTicks(4);
    seen.boarded = await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.sailed = await actions.sailTo(OPEN_SEA.x, OPEN_SEA.y, 4, { timeoutTicks: 400 });
    await actions.interactLoc(/^Helm$/, "Stop-navigating");
    await actions.waitForTicks(3);
  }, { maxTicks: 700 });
  assert.equal(run.error ?? null, null);
  assert.equal(seen.sailed?.success, true, seen.sailed?.message);
  const boat = core.Sailing.instanceAboard(player);
  assert.ok(boat, "aboard");
  assert.notEqual(boat.helmPlayerId, player.getIndex(), "off the helm");
  t.mock.method(ShipCombat, "damagePlayerBoat", () => {});
  const ship = StaticShips.spawn("red_reef_pirate_2", {
    owner: player, ownerOnly: true, fineX: boat.fineX + tiles * 128, fineY: boat.fineY,
  });
  t.after(() => StaticShips.dispose(ship));
  await s.ticks(2);
  const shots = [], flights = [], hits = [];
  const now = () => core.World.getProcessCycle();
  const addTickHit = player.addTickHit;
  t.mock.method(player, "addTickHit", function taken(...args) {
    hits.push(now());
    return addTickHit.apply(this, args);
  });
  const send = Projectile.prototype.sendProjectile;
  t.mock.method(Projectile.prototype, "sendProjectile", function flight(...args) {
    shots.push(this.projectileId);
    flights.push({ id: this.projectileId, tick: now(), end: this.getTiming().endCycleOffset });
    return send.apply(this, args);
  });
  const crew = (id) => ship.npcs.find((npc) => npc.getId() === id);
  return {
    ...s, core, boat, ship, shots, flights, hits, crew,
    click: (id) => s.sdk.client.write.interactNpc(crew(id).getIndex(), "Attack"),
    chat: () => s.sdk.client.read.getChat().map((entry) => entry.text ?? entry),
    async until(holds, most = 60) {
      for (let i = 0; i < most && !holds(); i++) await s.ticks(1);
      return holds();
    },
  };
}

test("a bow or a spell from the player's own deck hurts an enemy ship's crew; a sword can't reach them", async (t) => {
  const world = await besideShip(t);
  const jack = world.crew(BLOODY_JACK);
  const full = jack.getHitpoints();
  world.click(BLOODY_JACK);
  assert.ok(await world.until(() => jack.getHitpoints() < full), `not hurt; ${world.chat().slice(-3).join(" / ")}`);

  const mage = await besideShip(t, { weapon: RUNE_SCIMITAR, inventory: [[AIR_RUNE, 500], [MIND_RUNE, 500]] });
  const struck = mage.crew(BLOODY_JACK);
  assert.ok(await mage.until(() => {
    if (!mage.player.getCombat().getTarget()) mage.sdk.client.write.spellOnNpc(struck.getIndex(), "Wind Strike");
    return struck.getHitpoints() < full;
  }, 200), `not hurt; ${mage.chat().slice(-3).join(" / ")}`);

  const melee = await besideShip(t, { weapon: RUNE_SCIMITAR });
  const other = melee.crew(BLOODY_JACK);
  melee.click(BLOODY_JACK);
  await melee.ticks(10);
  assert.equal(other.getHitpoints(), full);
  assert.ok(melee.chat().includes("I can't reach that!"), melee.chat().slice(-3).join(" / "));
});

test("the captain shoots a player who has done nothing, every five ticks; the rest of the crew don't", async (t) => {
  const world = await besideShip(t);
  const shooters = new Map();
  for (const npc of world.ship.crew.keys()) {
    const perform = npc.performAnimation.bind(npc);
    t.mock.method(npc, "performAnimation", (animation) => {
      if (animation.getId() === 426) shooters.set(npc.getId(), [...shooters.get(npc.getId()) ?? [], world.core.World.getProcessCycle()]);
      return perform(animation);
    });
  }
  world.player.setAutoRetaliate(false);
  await world.ticks(16);
  assert.deepEqual([...shooters.keys()], [CAPTAIN_JACK]);
  const [first, second] = shooters.get(CAPTAIN_JACK);
  assert.equal(second - first, 5);
  assert.ok(world.shots.includes(IRON_ARROW_TRAVEL));
});

test("the captain's arrow lands as one from the same distance ashore does, and none is left in the air once the player is gone", async (t) => {
  const world = await besideShip(t);
  const { player, flights, hits, core } = world;
  const captain = world.crew(CAPTAIN_JACK);
  player.setAutoRetaliate(false);
  assert.ok(await world.until(() => flights.length > 0), "he shoots");
  const distance = core.CombatPosition.edgeDistance(captain, player);
  assert.ok(distance >= 1 && distance <= 7, `${distance} tiles`);
  const [first] = flights;
  assert.equal(first.id, IRON_ARROW_TRAVEL);
  assert.equal(first.end, 46 + 5 * distance, "46 cycles and 5 a tile, as ashore");
  // A shot from before the test was watching lands before this one is fired.
  const landing = () => hits.find((tick) => tick > first.tick);
  assert.ok(await world.until(landing, 10), "it lands");
  assert.equal(landing() - first.tick, Math.ceil(first.end / 30));

  // His spells and any other NPC's shot across decks, by the same measure.
  const magic = 46 + 10 * distance;
  assert.equal(MagicCombatMethod.hitDelay(captain, player), Math.ceil(magic / 30));
  assert.equal(Projectile.createProjectile(captain, player, 91, 0, 20, 43, 31).getTiming().endCycleOffset, magic);
  assert.equal(CombatSpells.ICE_RUSH.castProjectile(captain, player).getTiming().endCycleOffset, magic);

  const shot = flights.length;
  assert.ok(await world.until(() => flights.length > shot, 10), "and shoots again");
  player.moveTo(new core.Location(3069, 2987, 0));
  await world.ticks(4);
  const landed = hits.length, fired = flights.length;
  await world.ticks(25);
  assert.equal(flights.length, fired, "he lets go");
  assert.equal(hits.length, landed, "nothing lands ashore later on");
});

test("the last of the crew takes up a bow, and the ship goes down seven ticks after them", async (t) => {
  const world = await besideShip(t);
  world.player.setAutoRetaliate(false);
  const sunk = [];
  const emit = world.core.PluginManager.emitCustomEvent;
  t.mock.method(world.core.PluginManager, "emitCustomEvent", function heard(name, event) {
    if (name === "sailing:ship-sunk") sunk.push(event);
    return emit.call(this, name, event);
  });
  const last = world.crew(OLD_JACK);
  const kill = (npc) => {
    npc.getCombat().addDamage(world.player, npc.getHitpoints());
    npc.setHitpoints(0);
    npc.appendDeath();
  };
  for (const npc of world.ship.crew.keys()) if (npc !== last) kill(npc);
  world.shots.length = 0;
  assert.ok(await world.until(() => last.getCombat().getTarget() === world.player), "the last one shoots");
  assert.ok(await world.until(() => world.shots.includes(IRON_ARROW_TRAVEL)));
  assert.equal(sunk.length, 0);
  kill(last);
  assert.ok(await world.until(() => sunk.length > 0, 20), "the ship is counted as sunk");
  assert.ok(sunk[0].ship === world.ship && sunk[0].player === world.player);
  assert.equal(StaticShips.get(world.ship.boat.entityIndex), undefined);
  await world.ticks(100);
  assert.equal(sunk.length, 1, "once, and nobody comes back");
});