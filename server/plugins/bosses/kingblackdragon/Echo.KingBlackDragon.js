"use strict";

/**
 * The Echo King Black Dragon's fight (Wiki: King Black Dragon (Echo), Black dragon (Echo); the same fight in Raging
 * Echoes and Demonic Pacts). It does not melee: it breathes from 8 tiles every 4 ticks, one of six breaths -
 * standard dragonfire (unavoidable, protection applies), explosive dragonfire (a slow shot at the player's tile, an
 * X-shaped 3x3 blast of about 15), shocking breath (a cross on the tile for 3 ticks, draining about 7 from every stat a
 * tick), icy breath (freezes on hit unless moved away), toxic breath (a venom glob that splashes up to 2 tiles away
 * into droplets) and corrupting dragonfire (switches the player's prayers off). At half its hitpoints four Echo black
 * dragons rise in the corners and it takes no damage until they are dead; its explosive and shocking breaths hurt them
 * (15-20, in a 3x3). When the last dies it enrages: attack speed 3, the blast 5x5, shocks lasting 12 ticks, toxic breath
 * covering 10 tiles.
 *
 * The Wiki gives the shapes and phase rules. Flight times, the brood's tiles, visual matches and pool
 * lifetime are inferred from video, without a packet capture (docs/king-black-dragon.md). Equal breath
 * weights and the brood's standard breath table without prayer protection remain approximations.
 */
const SHOCK_DRAIN = 7;
const EXPLOSION_DAMAGE = [12, 18];
const DRAGON_DAMAGE = [15, 20];
const DROPLET_RANGE = 2; // 5x5 around the launch tile, inferred from the footage
// Ward Wiki: venom immunity stops the status only. Use Araxxor's observed pool hits as an estimate.
const POOL_DAMAGE = [4, 5];
const VENOM_SPLAT = 5;
const POOL_TICKS = 150; // 90 seconds, counted separately from each landing
const ICE_FREEZE_TICKS = 10;
const SHOCK_TICKS = { normal: 3, enraged: 12 };
const SPLASH_TICKS = 2;
const CYCLES_PER_TICK = 30;
const PROJECTILE = { standard: 393, explosive: 393, toxic: 394, shock: 396, ice: 395, corrupt: 1471, glob: 2924 };
const IMPACT = { blast: 131, shock: 2429, ice: 369, corrupt: 1473, splash: 2923 };
const ACID_POOL = 54148;
const ATTACKS = ["standard", "explosive", "shock", "ice", "toxic", "corrupt"];
const BLACK_DRAGON_IDS = [14146, 15610];
const BLACK_DRAGON = { hitpoints: 190, attack: 200, strength: 200, defence: 200, magic: 100, ranged: 1, maxHit: 21, combatLevel: 227, name: "Black dragon (Echo)" };
// The private lair uses the map's coordinates. The boss can be dragged away from its spawn.
const DRAGON_TILES = [[2283, 4705], [2262, 4704], [2262, 4688], [2284, 4688]];
// From the easternmost brood tile (2284) to the centre of the King's spawn (2271).
const BROOD_BREATH_RANGE = 13;
const HALBERD_RANGE = 2;
const ENRAGED_SPEED = 3;

let api = null;
let core = null;
let helpers = null;
let fixedHitFrom = null; // The King whose fixed hit is being dealt right now.

const random = (min, max) => core.Misc.randomInclusive(min, max);
const pick = (list) => list[random(0, list.length - 1)];
const tileOf = (mobile) => { const at = mobile.getLocation(); return { x: at.getX(), y: at.getY() }; };

function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(Math.max(1, ticks), null, false); }
    execute() { this.stop(); action(); }
  })());
}

// The tile is checked on the impact tick. Resolve the King's fixed hit now so the
// usual incoming hit hooks (including shield reflect and Thorns) see the attacker.
function hitPlayer(session, amount, splat) {
  const { CombatFactory, PendingHit } = core;
  const hit = new PendingHit(session.npc, session.player, CombatFactory.MAGIC_COMBAT, {
    delay: 0, rollAccuracy: false, damage: amount, bypassProtectionPrayer: true,
    experience: false, handleAfterHitEffects: false,
  });
  if (splat !== undefined) hit.getHits()[0].setSplatTypes(splat, splat);
  fixedHitFrom = session.npc;
  try { CombatFactory.executeHit(hit); } finally { fixedHitFrom = null; }
}

// The King counts as poisonous, so a hit of its may also poison. The blast, shock and pools don't: only toxic breath envenoms.
function fixedHitPoison(event) {
  if (fixedHitFrom && event.attacker === fixedHitFrom) event.handled = true;
}

function ground(session, id, tile) {
  session.player.getPacketSender().sendGraphic(new core.Graphic(id), new core.Location(tile.x, tile.y, 0));
}

const live = (session) => !session.ended && !session.completed && session.npc?.isRegistered?.() && session.npc.getHitpoints() > 0;
const onTiles = (player, tiles) => { const at = tileOf(player); return tiles.some((tile) => tile.x === at.x && tile.y === at.y); };

/** The blast's tiles: the centre and the diagonals, one step out (two when enraged). */
function xTiles(centre, enraged) {
  const reach = enraged ? 2 : 1;
  const tiles = [{ ...centre }];
  for (let n = 1; n <= reach; n++) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) tiles.push({ x: centre.x + dx * n, y: centre.y + dy * n });
  return tiles;
}

/** The shock's cross: the centre and its four neighbours. */
function crossTiles(centre) {
  return [{ ...centre }, ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: centre.x + dx, y: centre.y + dy }))];
}

/** A black dragon (size 4, origin south-west) under any of these tiles. */
function dragonsUnder(session, tiles) {
  return session.dragons.filter((dragon) => {
    if (!dragon.isRegistered?.() || dragon.getHitpoints() <= 0) return false;
    const { x, y } = tileOf(dragon);
    const size = dragon.getSize?.() ?? 4;
    return tiles.some((tile) => tile.x >= x - 1 && tile.x <= x + size && tile.y >= y - 1 && tile.y <= y + size);
  });
}

function hurtDragons(session, tiles) {
  for (const dragon of dragonsUnder(session, tiles)) {
    const hit = new core.HitDamage(random(...DRAGON_DAMAGE), core.HitMask.RED).markAttack();
    dragon.getCombat().getHitQueue().addPendingDamage([hit]);
  }
}

// ------------------------------------------------------------------ the breaths

// Count the launch as tick one. The client end cycle and server impact use the same deadline.
function flightTicks(session) {
  return session.enraged ? 2 : 3;
}

function explosive(session, centre) {
  const tiles = xTiles(centre, session.enraged); // The Wiki's enrage changes the pattern even mid-flight.
  for (const tile of tiles) ground(session, IMPACT.blast, tile);
  if (onTiles(session.player, tiles)) hitPlayer(session, random(...EXPLOSION_DAMAGE));
  hurtDragons(session, tiles);
}

function shock(session, centre) {
  const tiles = crossTiles(centre);
  hurtDragons(session, tiles);
  const ticks = session.enraged ? SHOCK_TICKS.enraged : SHOCK_TICKS.normal;
  // lightning_tile_blue plays for 22 client cycles. Renew the cross each affected tick.
  function pulse(age) {
    if (!live(session)) return;
    for (const tile of tiles) ground(session, IMPACT.shock, tile);
    if (onTiles(session.player, tiles)) {
      helpers.drain(session.player, SHOCK_DRAIN);
      hitPlayer(session, SHOCK_DRAIN); // HP goes through the hit queue, other skills through drain.
    }
    if (age + 1 < ticks) later(1, () => pulse(age + 1));
  }
  pulse(0);
}

function ice(session, centre) {
  ground(session, IMPACT.ice, centre);
  if (onTiles(session.player, [centre])) {
    helpers.freeze(session.player, ICE_FREEZE_TICKS);
    session.player.sendMessage("The King Black Dragon's icy breath freezes you!");
  }
}

const tileKey = ({ x, y }) => x * 16384 + y;

function poolContact(session) {
  // A new splash can refresh an occupied pool after this tick's standing check.
  if (session.lastPoolHit === session.age) return;
  session.lastPoolHit = session.age;
  hitPlayer(session, random(...POOL_DAMAGE), VENOM_SPLAT);
  helpers.envenom(session.player);
}

function pool(session, tile) {
  const key = tileKey(tile);
  let entry = session.pools.get(key);
  if (!entry) {
    const object = new core.GameObject(ACID_POOL, new core.Location(tile.x, tile.y, 0), 10, 0, session.area);
    core.ObjectManager.register(object, true);
    entry = { object };
    session.pools.set(key, entry);
  }
  entry.expires = session.age + POOL_TICKS;
  if (onTiles(session.player, [tile])) poolContact(session);
}

function clearPools(session) {
  for (const { object } of session.pools.values()) core.ObjectManager.deregister(object, true);
  session.pools.clear();
}

/** The King can die to an attack already in the air while its brood lives: the next King starts without them. */
function clearBrood(session) {
  for (const dragon of session.dragons) {
    if (!dragon.isRegistered?.() || dragon.getHitpoints() <= 0) continue; // Already dying: its own death removes it.
    dragon.getCombat().reset();
    session.area.remove(dragon);
    api.removeNpc(dragon);
  }
  session.dragons = [];
}

function tickPools(session) {
  for (const [key, entry] of session.pools) {
    if (session.age < entry.expires) continue;
    core.ObjectManager.deregister(entry.object, true);
    session.pools.delete(key);
  }
  if (session.pools.has(tileKey(tileOf(session.player)))) poolContact(session);
}

/** Sample distinct, open tiles without replacement. The first pool counts toward the Wiki's ten. */
function toxic(session, centre) {
  const { Location, Projectile, RegionManager } = core;
  pool(session, centre);
  const candidates = [];
  for (let dx = -DROPLET_RANGE; dx <= DROPLET_RANGE; dx++) {
    for (let dy = -DROPLET_RANGE; dy <= DROPLET_RANGE; dy++) {
      if (!dx && !dy) continue;
      const x = centre.x + dx, y = centre.y + dy;
      if (!(RegionManager.getClipping(x, y, 0, session.area) & RegionManager.BLOCKED_MASK)) candidates.push({ x, y });
    }
  }
  const from = new Location(centre.x, centre.y, 0);
  const count = session.enraged ? 9 : 4;
  const droplets = [];
  while (droplets.length < count && candidates.length) {
    const [tile] = candidates.splice(random(0, candidates.length - 1), 1);
    droplets.push(tile);
    new Projectile(from, new Location(tile.x, tile.y, 0), null, PROJECTILE.glob,
      0, SPLASH_TICKS * CYCLES_PER_TICK, 0, 0, session.area).withProgress(0).withAngle(32).sendProjectile();
  }
  later(SPLASH_TICKS, () => {
    if (!live(session)) return;
    for (const tile of droplets) {
      pool(session, tile);
      ground(session, IMPACT.splash, tile);
    }
  });
}

function corrupt(session) {
  const { player } = session;
  player.performGraphic(new core.Graphic(IMPACT.corrupt));
  core.PrayerHandler.deactivatePrayers(player, false);
  player.sendMessage("@mes_hl_red@Your prayers have been disabled!</col>");
}

const BREATHS = { explosive, shock, ice, toxic, corrupt };

// ------------------------------------------------------------------ the fight

/** The first thing the fight does: the Echo's state, and its tick. */
function begin(session) {
  session.enraged = false;
  session.shielded = false;
  session.risen = false;
  session.dragons = [];
  session.age = 0;
  session.pools = new Map();
  session.attack = "standard";
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, null, false); }
    execute() {
      if (!live(session)) { clearPools(session); this.stop(); return; }
      tick(session);
    }
  })());
}

function riseDragons(session) {
  session.risen = true;
  for (const [x, y] of DRAGON_TILES) {
    const dragon = api.spawnNpc({ id: BLACK_DRAGON_IDS[0], x, y, z: 0, owner: session.player, ownerOnly: true, wanderRadius: 0 });
    if (!dragon) continue;
    dragon.__skipDefaultRespawn = true;
    dragon.__kbdEchoSession = session;
    dress(dragon);
    session.area?.add(dragon);
    session.dragons.push(dragon);
    dragon.getCombat().attack(session.player);
  }
  if (!session.dragons.length) return;
  session.shielded = true;
  // New rolls, burns, recoil and thralls all deal 0. An attack already in the air still lands (NPC.setTakesNoDamage).
  session.npc.setTakesNoDamage(true);
  session.player.sendMessage("The King Black Dragon summons its brood and shrugs off your blows!");
}

/** The Wiki's Echo black dragon: 190 hitpoints, 200 Attack / Strength / Defence, 100 Magic, level 227. It gives no melee
 * max hit; 21 is the ordinary black dragon's, which has the same Attack, Strength and Defence. */
function dress(dragon) {
  const stats = [...core.NpcDefinition.forId(dragon.getId()).getStats()];
  [stats[0], stats[1], stats[2], stats[3], stats[4]] = [BLACK_DRAGON.attack, BLACK_DRAGON.strength, BLACK_DRAGON.defence, BLACK_DRAGON.ranged, BLACK_DRAGON.magic];
  dragon.setCombatOverride({ stats, maxHit: BLACK_DRAGON.maxHit });
  dragon.setMaxHitpoints(BLACK_DRAGON.hitpoints);
  dragon.setHitpoints(BLACK_DRAGON.hitpoints);
  dragon.setTypeCustomisation({ name: BLACK_DRAGON.name, combatLevel: BLACK_DRAGON.combatLevel });
}

function tick(session) {
  const { npc } = session;
  session.age++;
  if (session.pools.size) tickPools(session);
  if (!session.risen && npc.getHitpoints() * 2 <= npc.getMaxHitpoints()) riseDragons(session);
  if (session.shielded && session.dragons.every((dragon) => !dragon.isRegistered?.() || dragon.getHitpoints() <= 0)) {
    npc.setTakesNoDamage(false);
    session.shielded = false;
    session.enraged = true;
    session.player.sendMessage("The King Black Dragon roars in a rage!");
  }
}

/** Which breath comes next. */
function choose(session) {
  session.attack = pick(ATTACKS);
  return session.attack;
}

/** The method's start: the animation, and the breath's shot and ground effects (standard dragonfire is a normal hit). */
function start(session, character, target) {
  character.performAnimation(new core.Animation(84));
  const { Projectile, Location } = core;
  const attack = session.attack;
  const ticks = flightTicks(session);
  const cycles = ticks * CYCLES_PER_TICK;
  const centre = tileOf(target);
  const id = PROJECTILE[attack];
  if (attack === "standard" || attack === "corrupt") {
    Projectile.createProjectile(character, target, id, 0, cycles, 43, 31).sendProjectile();
    if (attack === "standard") return; // PendingHit applies the normal protection table.
  } else {
    new Projectile(Projectile.centreOf(character), new Location(centre.x, centre.y, 0), null,
      id, 0, cycles, 43, 0, session.area).withSource(character).sendProjectile();
  }
  later(ticks, () => {
    if (live(session)) BREATHS[attack](session, centre);
  });
}

const isStandard = (session) => session.attack === "standard";

/** Attack speed 3 once enraged (Wiki); the profile's 4 otherwise. */
function attackSpeed(event) {
  const session = event.attacker?.__kbdEchoSession;
  if (session?.enraged && event.attacker === session.npc) event.speed = Math.min(event.speed, ENRAGED_SPEED);
}

/**
 * The Echo black dragons' combat, neither attack avoidable by moving. Wiki, King Black Dragon (Echo): with the player
 * under it or within halberd range a dragon gives up dragonfire for melee, and walks up to them, which is how they are
 * stacked. Asked anew each time its reach is, as either side may have moved.
 */
function dragonMethod() {
  const { CombatMethod, CombatType, Animation, PendingHit, Projectile } = core;
  return class EchoBlackDragonMethod extends CombatMethod {
    constructor() { super(); this.kind = CombatType.MAGIC; }
    type() { return this.kind; }
    attackDistance(character) {
      const target = character?.getCombat?.().getTarget();
      if (target) this.kind = character.calculateDistance(target) <= HALBERD_RANGE ? CombatType.MELEE : CombatType.MAGIC;
      return this.kind === CombatType.MELEE ? 1 : BROOD_BREATH_RANGE;
    }
    start(character, target) {
      if (this.kind === CombatType.MELEE) { character.performAnimation(new Animation(91)); return; }
      character.performAnimation(new Animation(84));
      Projectile.createProjectile(character, target, PROJECTILE.standard, 40, Projectile.arrivalCycles(character, target), 43, 31).sendProjectile();
    }
    hits(character, target) {
      if (this.kind === CombatType.MELEE) return [new PendingHit(character, target, this, 1)];
      const hit = new PendingHit(character, target, this, { delay: Projectile.arrivalTicks(character, target), rollAccuracy: false });
      hit.markProtectionBypassed();
      hit.setTotalDamage(target.isPlayer() ? helpers.dragonfire(target.getAsPlayer(), character) : random(0, 50));
      return [hit];
    }
  };
}

/** `init({ drain, freeze, envenom, dragonfire })`: what the KingBlackDragon plugin lends (its breath tables and effects). */
function init(pluginApi, lent) {
  api = pluginApi;
  core = pluginApi.core;
  helpers = lent;
  api.onAttackSpeed(attackSpeed);
  api.onCustomEvent("combat:npc-poison", fixedHitPoison);
  api.registerNpcCombatMethodProvider(BLACK_DRAGON_IDS, dragonMethod());
}

module.exports = { init, begin, clearPools, clearBrood, choose, start, flightTicks, isStandard, BREATHS, ATTACKS, xTiles, crossTiles, tick, riseDragons, dress, BLACK_DRAGON };
