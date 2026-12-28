// Run after `yarn build`: node --test tests/sea-combat-special-balls.test.cjs
// Chainshot and incendiary cannonballs fired from a boat's cannon (seacombat/Effects.SeaCombat.js, combat/Burns.plugin.js).
// Wiki pages, read 24 December 2026: Cannonball, each ball's page, Cannon (facility), Boat combat, Burn, Flat armour.
// Real clicks in a headless world: board by the gangplank, sail out, use a ball on the cannon, man it, Attack.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { Projectile } = require("../dist/game/model/Projectile");
const common = require("../plugins/skills/sailing/seacombat/Common.SeaCombat");
const cargo = require("../plugins/skills/sailing/Cargo.Sailing");
const facilities = require("../plugins/skills/sailing/BoatFacilities.Sailing");
const Cannon = require("../plugins/skills/sailing/seacombat/Cannon.SeaCombat");
const Creatures = require("../plugins/skills/sailing/seacombat/Creatures.SeaCombat");
const Effects = require("../plugins/skills/sailing/seacombat/Effects.SeaCombat");
const ShipCombat = require("../plugins/skills/sailing/ShipCombat.Sailing");
const StaticShips = require("../plugins/skills/sailing/StaticShips.Sailing");
const FlatArmour = require("../plugins/combat/FlatArmour.plugin");
const crewCommon = require("../plugins/skills/sailing/crew/Common.Crew");
const assign = require("../plugins/skills/sailing/crew/Assign.Crew");

const BULL_SHARK = 15194;
const VEILED_KRAKEN = 15576;
const JITTERY_JIM = 3;
const OPEN_SEA = { x: 3013, y: 2998 };
const METALS = ["bronze", "iron", "steel", "mithril", "adamant", "rune", "dragon"];
/** The plain ball of a metal, and what its chainshot and incendiary ones are sent as (cache: table 165, the spotanims' names). */
const PLAIN = { bronze: 1, iron: 2, steel: 3, mithril: 4, adamant: 6, rune: 7, dragon: 8 };
const KINDS = { incendiary: { type: 9, item: 31932, projectile: 3768, impact: 3765 }, chainshot: { type: 16, item: 31918, projectile: 3775, impact: 3764 } };
const PREFERRED = 19101;
const LAST_FIRED = 19102;
const BURN = 74;
/** A shot's numbers: it always lands unless `misses`, and rolls `roll`. */
const MAX_HIT = 99;

const ball = (kind, metal) => KINDS[kind].item + 2 * METALS.indexOf(metal);
const plainBall = (metal) => common.ballByType(PLAIN[metal]).item;

/**
 * A captain at a cannon of `metal` on their own skiff out at sea, with `items` ({ id: amount }) in the pack and `hold` in
 * the cargo hold; with `crew`, that crewmate mans it instead.
 */
async function atCannon(t, { metal = "rune", items = {}, hold = {}, crew } = {}) {
  const core = await boot();
  const s = await scenario(t, {
    at: [3069, 2987], skills: { sailing: 99, ranged: 99, construction: 99 }, quests: { all: "complete" }, boat: "skiff",
    inventory: Object.entries(items).map(([id, amount]) => [Number(id), amount]),
  });
  const { player } = s;
  const { read, write } = s.sdk.client;
  const owned = player.getSailing().boats[0];
  const isCannon = (row) => facilities.facilityRequirements(row).name.toLowerCase() === `${metal} cannon`;
  const spot = facilities.hotspotsOf(owned.type).find((hotspot) => hotspot.allowed.some(isCannon));
  facilities.setFacility(owned, spot.id, spot.allowed.find(isCannon));
  for (const [id, amount] of Object.entries(hold)) cargo.store(owned, Number(id), amount);
  if (crew) {
    crewCommon.update(player, (state) => {
      state.recruited.push(crew);
      state.met.push(crew);
      state.slots[0] = crew;
    });
  }
  const seen = {};
  const run = await s.run(async (sdk) => {
    const { actions } = sdk.client;
    await actions.waitForTicks(4);
    seen.boarded = await actions.interactLoc(/^Gangplank$/, "Board");
    await actions.waitForTicks(4);
    await actions.interactLoc(/^Helm$/, "Navigate");
    await actions.waitForTicks(2);
    seen.sailed = await actions.sailTo(OPEN_SEA.x, OPEN_SEA.y, 4, { timeoutTicks: 400 });
    if (!crew) seen.manned = await actions.interactLoc(/cannon$/i, "Operate");
    await actions.waitForTicks(3);
  }, { maxTicks: 700 });
  assert.equal(run.error ?? null, null);
  assert.equal(seen.boarded.success, true, seen.boarded.message);
  assert.equal(seen.sailed.success, true, seen.sailed.message);
  const boat = core.Sailing.instanceAboard(player);
  if (crew) {
    const member = crewCommon.crewAboard(boat).find((candidate) => candidate.crew.id === crew);
    assign.order(player, boat, owned, member, assign.crewFacilities(owned).find((job) => job.hotspot === spot.id));
    await s.ticks(25);
  }
  const cannon = [...Cannon._test.gunners.values()].find((gunner) => gunner.boat === boat);
  assert.ok(cannon, `the cannon is manned: ${JSON.stringify(seen.manned)}`);
  const loc = read.findNearbyLoc(/cannon$/i);

  // From here every shot of the captain's lands and rolls what the test says, and nothing sinks the boat.
  const dice = { roll: 50, misses: false };
  const strengths = [];
  t.mock.method(core.AccuracyFormulasDpsCalc, "rangedAttackRollWithBonus", () => (dice.misses ? 0 : 1e12));
  t.mock.method(core.DamageFormulas, "rangedMaxHitWithStrength", (_player, strength) => { strengths.push(strength); return MAX_HIT; });
  t.mock.method(Math, "random", () => (dice.roll + 0.5) / (MAX_HIT + 1));
  t.mock.method(ShipCombat, "damagePlayerBoat", () => {});
  const flights = [];
  const send = Projectile.prototype.sendProjectile;
  t.mock.method(Projectile.prototype, "sendProjectile", function flight(...args) {
    flights.push(this.projectileId);
    return send.apply(this, args);
  });

  const out = facilities.hotspotsOf(owned.type)[cannon.hotspot].side === 1 ? -1 : 1;
  const world = {
    ...s, core, player, owned, boat, cannon, loc, dice, strengths, flights, write,
    inventory: player.getInventory(),
    varbit: (id) => player.getPacketSender().getVarbit(id),
    /** The last chat line about ammunition. */
    line: () => read.getChat().map((entry) => entry.text ?? entry).filter((text) => /ammunition/.test(text)).at(-1),
    xp: () => player.getSkillManager().getExperience(core.Skill.SAILING),
    async use(id) {
      write.useItemOnLoc(player.getInventory().getItems().findIndex((item) => item?.getId() === id), loc.x, loc.y, loc.id);
      await s.ticks(1);
    },
    async click(option) { write.interactLoc(loc.x, loc.y, loc.id, option); await s.ticks(1); },
    async attack(target) { write.interactNpc(target.npc.getIndex(), "Attack"); await s.ticks(1); },
    /** A creature `distance` tiles out from the cannon, on the side it faces, and what happens to it. */
    async creature(id, distance, hitpoints) {
      const radians = (boat.angle * Math.PI) / 1024;
      const from = common.worldTile(boat, loc.x, loc.y);
      const at = new core.Location(Math.round(from.getX() + out * Math.cos(radians) * distance),
        Math.round(from.getY() - out * Math.sin(radians) * distance), 0);
      const npc = new NPC(id, at);
      assert.equal(core.World.getNpcs().add(npc, true), true);
      npc.setNeedsPlacement(false);
      if (hitpoints) npc.setHitpoints(hitpoints);
      const splats = [];
      const graphics = [];
      const queue = npc.getCombat().getHitQueue();
      const add = queue.addPendingDamage.bind(queue);
      t.mock.method(queue, "addPendingDamage", (list) => {
        for (const hit of list) splats.push({ damage: hit.getDamage(), type: hit.splatTypes?.mine });
        return add(list);
      });
      const perform = npc.performGraphic.bind(npc);
      t.mock.method(npc, "performGraphic", (graphic) => { graphics.push(graphic.getId()); return perform(graphic); });
      t.after(() => { Creatures.release(npc); core.World.getNpcs().remove(npc); });
      await s.ticks(1);
      return { npc, splats, graphics };
    },
    /** `n` ticks, as [ticks since the start, hitpoints lost] of each tick that hurt `target`. */
    async losses(target, n) {
      const lost = [];
      for (let i = 1; i <= n; i++) {
        const before = target.npc.getHitpoints();
        await s.ticks(1);
        if (target.npc.getHitpoints() !== before) lost.push([i, before - target.npc.getHitpoints()]);
      }
      return lost;
    },
  };
  return world;
}

/** The losses after the first one, as [ticks since it, hitpoints]. */
const since = ([[start], ...rest]) => rest.map(([tick, lost]) => [tick - start, lost]);

test("every chainshot and incendiary cannonball: chosen on a cannon, fired as its metal's plain one, with its own flight and impact", async (t) => {
  const world = await atCannon(t, { metal: "dragon" });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  for (const kind of Object.keys(KINDS)) {
    for (const [index, metal] of METALS.entries()) {
      const id = ball(kind, metal);
      const name = `${metal} ${kind} cannonball`;
      assert.equal(world.core.ItemDefinition.forId(id).getName().toLowerCase(), name);
      const graphics = shark.graphics.length;
      world.inventory.adds(id, 1);
      await world.use(id);
      assert.equal(world.varbit(PREFERRED), KINDS[kind].type + index, name);
      assert.equal(world.line(), `Your preferred ammunition has been set to <col=ef1020>${name}s</col>.`);
      await world.click("Check-ammunition");
      assert.equal(world.line(), `Your preferred ammunition is set to <col=ef1020>${name}s</col>.`);
      await world.attack(shark);
      await world.ticks(7);
      assert.equal(world.inventory.getAmount(id), 0, `${name} fired`);
      assert.equal(world.varbit(LAST_FIRED), KINDS[kind].type + index);
      assert.equal(world.flights.at(-1), KINDS[kind].projectile + index, `${name}'s flight`);
      assert.deepEqual(shark.graphics.slice(graphics), [KINDS[kind].impact], `${name}'s impact`);
      assert.equal(world.strengths.at(-1), world.cannon.stats.strength + common.ballByType(PLAIN[metal]).strength, `${name} hits like the plain one`);
    }
  }
});

test("a cannon picks the highest tier it can fire, a plain ball before the others of its tier", async (t) => {
  const world = await atCannon(t, { metal: "adamant", items: {
    [ball("incendiary", "rune")]: 5, [ball("chainshot", "steel")]: 1, [plainBall("adamant")]: 1, [ball("chainshot", "adamant")]: 1, [ball("incendiary", "adamant")]: 1,
  } });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  await world.attack(shark);
  await world.ticks(36);
  assert.deepEqual(world.flights, [3492, 3772, 3779, 3777], "adamant, its incendiary and chainshot, then steel chainshot");
  assert.equal(world.inventory.getAmount(ball("incendiary", "rune")), 5, "rune is above an adamant cannon");
});

test("the cargo hold takes every one of them, and the cannon fires them from there", async (t) => {
  const hold = Object.fromEntries(Object.keys(KINDS).flatMap((kind) => METALS.map((metal) => [ball(kind, metal), 1])));
  for (const id of Object.keys(hold)) assert.equal(cargo.categoryOf(Number(id)), "supplies", id);
  const world = await atCannon(t, { hold: { [ball("chainshot", "rune")]: 2 } });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  await world.attack(shark);
  await world.ticks(3);
  assert.equal(cargo.countIn(world.owned, ball("chainshot", "rune")), 1);
  assert.deepEqual(world.flights, [3780]);
});

test("an incendiary cannonball burns for a fifth of its roll, six times over 30 ticks, without experience", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  world.dice.roll = 54;
  await world.attack(shark);
  const xp = world.xp();
  const lost = await world.losses(shark, 45);
  assert.equal(lost[0][1], 54);
  assert.deepEqual(since(lost), [5, 10, 15, 20, 25, 30].map((tick) => [tick, 10]));
  assert.deepEqual(shark.splats.slice(1), Array(6).fill({ damage: 10, type: BURN }), "on the burn's hitsplat");
  assert.equal(world.xp(), xp, "the shot pays, the burn doesn't");
});

test("neither burn immunity nor flat armour helps: a veiled kraken can be hit for nothing and still burn", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const kraken = await world.creature(VEILED_KRAKEN, 8);
  // Its flat armour (Wiki); FlatArmour's own list leaves sea creatures out.
  FlatArmour._test.armourById.set(VEILED_KRAKEN, 15);
  t.after(() => FlatArmour._test.armourById.delete(VEILED_KRAKEN));
  const immune = { target: kraken.npc, severity: "strong", immune: false };
  world.core.PluginManager.emitCustomEvent("combat:burn-immune", immune);
  assert.equal(immune.immune, true, "it is immune to other burns");
  world.dice.roll = 14;
  await world.attack(kraken);
  const lost = await world.losses(kraken, 45);
  assert.deepEqual(lost.map(([, damage]) => damage), Array(6).fill(2), "14 less 15 flat armour hits a 0, the burn is 14 / 5");
  world.inventory.adds(ball("incendiary", "rune"), 1);
  world.dice.roll = 50;
  await world.attack(kraken);
  assert.deepEqual((await world.losses(kraken, 45)).map(([, damage]) => damage), [35, ...Array(6).fill(10)]);
});

test("a roll under 5 and a miss burn nothing, and leave a burn as it was", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  const hits = () => shark.splats.splice(0).map(({ damage }) => damage).filter((damage) => damage > 0);
  const again = async (dice, ticks) => {
    Object.assign(world.dice, dice);
    world.inventory.adds(ball("incendiary", "rune"), 1);
    await world.attack(shark);
    await world.ticks(ticks - 1);
    assert.equal(world.inventory.isEmpty(), true, "fired");
  };
  world.dice.roll = 4;
  await world.attack(shark);
  await world.ticks(40);
  assert.deepEqual(hits(), [4], "4 / 5 is nothing");
  await again({ roll: 50 }, 8);
  assert.deepEqual(hits(), [50, 10]);
  await again({ roll: 4 }, 8);
  await again({ roll: 90, misses: true }, 35);
  assert.deepEqual(hits().sort((a, b) => a - b), [4, ...Array(5).fill(10)], "five more of the six, and no more");
});

test("another incendiary shot starts the six hits again at the higher damage, never on top", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 3 } });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  await world.attack(shark);
  await world.ticks(1);
  world.dice.roll = 20;
  const lost = await world.losses(shark, 7);
  world.dice.roll = 75;
  for (const [tick, damage] of await world.losses(shark, 50)) lost.push([tick + 7, damage]);
  assert.deepEqual(lost.map(([, damage]) => damage).filter((damage) => damage >= 20), [50, 20, 75], "the shots");
  const burns = lost.filter(([, damage]) => damage < 20);
  assert.deepEqual(burns.map(([, damage]) => damage), [10, 10, ...Array(6).fill(15)], "20 / 5 is less than the 10 it burns for already");
  assert.deepEqual(burns.slice(1).map(([tick], i) => tick - burns[i][0]), Array(7).fill(5), "one hit every 5 ticks");
});

test("the burn's kill is the captain's: its corpse is theirs to harvest", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const shark = await world.creature(BULL_SHARK, 3, 55);
  await world.attack(shark);
  assert.deepEqual((await world.losses(shark, 8)).map(([, damage]) => damage), [50, 5]);
  await world.ticks(6);
  assert.equal(shark.npc.getId(), BULL_SHARK + 1, "dead, and lying as its corpse");
  // The share of the kill that a bounty's odds go by (Bounty.PortTasks).
  const reward = { npc: shark.npc, player: world.player };
  world.core.PluginManager.emitCustomEvent("sea-combat:reward-context", reward);
  assert.equal(reward.damageShare, 55 / shark.npc.getMaxHitpoints(), "the burn's damage counts");
  assert.equal(world.inventory.isEmpty(), true);
  world.write.interactNpc(shark.npc.getIndex(), "Harvest");
  await world.ticks(14);
  assert.equal(world.inventory.isEmpty(), false, "harvested");
});

test("a shot still in the air when the creature becomes its corpse doesn't burn the corpse", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const shark = await world.creature(BULL_SHARK, 14, 5000);
  await world.attack(shark);
  assert.equal(world.inventory.isEmpty(), true, "fired");
  // Another boat's shot sinks it: its corpse takes its place at once.
  shark.npc.setNpcTransformationId(BULL_SHARK + 1);
  shark.npc.setHitpoints(60);
  await world.ticks(12);
  assert.deepEqual(shark.splats.filter(({ type }) => type === BURN), []);
});

test("a captain who dies while the shot is in the air burns nothing: the hit is lost too", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const shark = await world.creature(BULL_SHARK, 14, 5000);
  await world.attack(shark);
  assert.equal(world.inventory.isEmpty(), true, "fired");
  world.player.getCombat().getHitQueue().addPendingDamage([new world.core.HitDamage(200, world.core.HitMask.RED)]);
  await world.ticks(1);
  assert.equal(world.player.getHitpoints(), 0);
  assert.deepEqual(await world.losses(shark, 40), []);
});

test("a burn whose captain has left the game becomes the one's who keeps it going, still at the higher damage", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  const other = (await scenario(t, { at: [3069, 2987] })).player;
  Effects.landed(other, shark.npc, common.ballByType(KINDS.incendiary.type), 75);
  world.core.World.deregister(other);
  await world.ticks(1);
  assert.equal(other.isRegistered(), false);
  world.dice.roll = 40;
  await world.attack(shark);
  const lost = (await world.losses(shark, 45)).map(([, damage]) => damage);
  const shot = lost.indexOf(40);
  assert.deepEqual(lost.slice(shot), [40, ...Array(6).fill(15)], "40 / 5 is less than the 15 it burns for already");
  const credit = shark.npc.getCombat().getRecentDamagerEntries().find(({ player }) => player === world.player);
  assert.equal(credit.damage, 40 + 6 * 15);

  // A burn from the surroundings has no attacker (combat/Burns.plugin.js): it burns all the same, for nobody.
  const alone = await world.creature(BULL_SHARK, 12, 5000);
  world.core.PluginManager.emitCustomEvent("combat:burn", { attacker: null, target: alone.npc, severity: "incendiary", damage: 3 });
  assert.deepEqual((await world.losses(alone, 40)).map(([, damage]) => damage), Array(6).fill(3));
  assert.deepEqual(alone.npc.getCombat().getRecentDamagerEntries(), []);
});

test("a crewmate's incendiary shot burns too", async (t) => {
  const world = await atCannon(t, { metal: "adamant", hold: { [ball("incendiary", "adamant")]: 1 }, crew: JITTERY_JIM });
  const shark = await world.creature(BULL_SHARK, 8, 5000);
  world.dice.roll = 20;
  await world.attack(shark);
  const lost = await world.losses(shark, 45);
  assert.deepEqual(world.flights, [3772]);
  const burn = Math.floor(lost[0][1] / 5);
  assert.ok(burn >= 1, `rolled ${lost[0][1]}`);
  assert.deepEqual(since(lost), [5, 10, 15, 20, 25, 30].map((tick) => [tick, burn]));
});

/** How many tiles a creature swam in each of `n` ticks. */
async function strokes(world, target, n) {
  const swum = [];
  for (let i = 0; i < n; i++) {
    const at = target.npc.getLocation();
    const [x, y, before] = [at.getX(), at.getY(), target.npc.getHitpoints()];
    await world.ticks(1);
    const now = target.npc.getLocation();
    swum.push({ tiles: Math.max(Math.abs(now.getX() - x), Math.abs(now.getY() - y)), hit: target.npc.getHitpoints() !== before });
  }
  return swum;
}

test("chainshot halves a creature's speed for 8 ticks; a plain ball and a miss don't", async (t) => {
  const world = await atCannon(t);
  const swim = async (id, misses = false) => {
    const shark = await world.creature(BULL_SHARK, 14, 5000);
    world.inventory.adds(id, 1);
    world.dice.misses = misses;
    await world.attack(shark);
    const swum = await strokes(world, shark, 13);
    Creatures.release(shark.npc);
    world.core.World.getNpcs().remove(shark.npc);
    await world.ticks(8);
    return swum;
  };
  const plain = await swim(plainBall("rune"));
  const landing = plain.findIndex(({ hit }) => hit);
  const pace = (swum, from, to) => swum.slice(from, to).reduce((sum, { tiles }) => sum + tiles, 0);
  assert.equal(pace(plain, 0, 10), 10, "a tile a tick");
  const chained = await swim(ball("chainshot", "rune"));
  assert.equal(chained.findIndex(({ hit }) => hit), landing);
  assert.equal(pace(chained, 0, landing), landing, "a tile a tick until it lands");
  assert.equal(pace(chained, landing, landing + 8), 4, "half that for 8 ticks");
  assert.equal(pace(chained, landing + 8, 13), 13 - landing - 8, "and a tile a tick again");
  assert.equal(pace(await swim(ball("chainshot", "rune"), true), 0, 10), 10, "a miss doesn't slow it");
});

test("on a static ship they do the plain ball's damage, with their own impact", async (t) => {
  const world = await atCannon(t, { items: { [ball("incendiary", "rune")]: 1 } });
  const ship = StaticShips.spawn("red_reef_pirate_1");
  t.after(() => StaticShips.dispose(ship));
  Object.assign(ship.boat, { fineX: world.boat.fineX + 8 * 128, fineY: world.boat.fineY });
  await world.ticks(1);
  const shown = [];
  const sender = world.player.getPacketSender();
  t.mock.method(sender, "sendGraphic", (graphic) => { shown.push(graphic.getId()); return sender; });
  const hits = [];
  t.mock.method(StaticShips, "damage", (_ship, damage) => { hits.push(damage); return { damage, hitpoints: 100, sunk: false }; });
  assert.equal(ShipCombat._test.attackWorldEntity({ player: world.player, entityIndex: ship.boat.entityIndex, clickType: 2, handled: false }), true);
  await world.ticks(6);
  // The pirates' captain shoots arrows at the player meanwhile.
  const balls = world.flights.filter((id) => id >= KINDS.incendiary.projectile);
  assert.deepEqual([balls, hits, shown.includes(KINDS.incendiary.impact), shown.includes(3541)], [[3773], [50], true, false]);
});
