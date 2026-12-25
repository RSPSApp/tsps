"use strict";

/**
 * The Echo King Black Dragon's fight (Wiki: King Black Dragon (Echo), Black dragon (Echo); the same fight in Raging
 * Echoes and Demonic Pacts). It does not melee: it breathes from 8 tiles every 4 ticks, one of six breaths -
 * standard dragonfire (unavoidable, protection applies), explosive dragonfire (a slow shot at the player's tile, an
 * X-shaped 3x3 blast of about 15), shocking breath (a cross on the tile for 3 ticks, draining about 7 from every stat a
 * tick), icy breath (freezes on hit unless moved away), toxic breath (a venom glob that splashes up to 4 tiles away
 * into droplets) and corrupting dragonfire (switches the player's prayers off). At half its hitpoints four Echo black
 * dragons rise in the corners and it takes no damage until they are dead; its explosive and shocking breaths hurt them
 * (15-20, in a 3x3). When the last dies it enrages: attack speed 3, the blast 5x5, shocks lasting 12 ticks, toxic breath
 * twice (10 tiles).
 *
 * Ours (the Wiki gives no more and no recording shows the Echo): how often each breath comes (equally), the flight
 * times (shock 2, ice 2, toxic 3, explosive 4 ticks), how long droplets stay (15 ticks), the corrupting breath's
 * shot, every graphic (the breath projectiles' ids on the ground), the dragons' corner tiles, and their breath
 * (the standard table, with no help from prayer).
 */
const SHOCK_DRAIN = 7;
const EXPLOSION_DAMAGE = [12, 18];
const DRAGON_DAMAGE = [15, 20];
const DROPLET_RANGE = 4;
const DROPLET_TICKS = 15;
const ICE_FREEZE_TICKS = 10;
const SHOCK_TICKS = { normal: 3, enraged: 12 };
const DROPLETS = { normal: 5, enraged: 10 };
const FLIGHT = { explosive: 4, shock: 2, ice: 2, toxic: 3 };
const PROJECTILE = { dragon: 393, poison: 394, shock: 395, ice: 396 };
const ATTACKS = ["standard", "explosive", "shock", "ice", "toxic", "corrupt"];
const BLACK_DRAGON_IDS = [14146, 15610];
const BLACK_DRAGON = { hitpoints: 190, attack: 200, strength: 200, defence: 200, magic: 100, ranged: 1, combatLevel: 227, name: "Black dragon (Echo)" };
const DRAGON_OFFSETS = [[-6, -6], [6, -6], [-6, 6], [6, 6]];
const ENRAGED_SPEED = 3;

let api = null;
let core = null;
let helpers = null;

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

function hurt(mobile, amount) {
  const { HitDamage, HitMask } = core;
  if (amount > 0) mobile.getCombat().getHitQueue().addPendingDamage([new HitDamage(amount, HitMask.RED).markAttack()]);
}

function ground(session, id, tile) {
  session.player.getPacketSender().sendGraphic(new core.Graphic(id, 0, 0), new core.Location(tile.x, tile.y, 0));
}

const live = (session) => !session.ended && session.npc?.isRegistered?.() && session.npc.getHitpoints() > 0;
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
  for (const dragon of dragonsUnder(session, tiles)) hurt(dragon, random(DRAGON_DAMAGE[0], DRAGON_DAMAGE[1]));
}

// ------------------------------------------------------------------ the breaths

function shot(session, projectileId, target) {
  const { Projectile } = core;
  Projectile.createProjectile(session.npc, target, projectileId, 40, Projectile.arrivalCycles(session.npc, target), 43, 31).sendProjectile();
}

function explosive(session, player) {
  const centre = tileOf(player);
  shot(session, PROJECTILE.dragon, player);
  later(FLIGHT.explosive, () => {
    if (!live(session)) return;
    const tiles = xTiles(centre, session.enraged); // Wiki: the enrage changes breaths mid-flight
    for (const tile of tiles) ground(session, 131, tile);
    if (onTiles(player, tiles)) hurt(player, random(EXPLOSION_DAMAGE[0], EXPLOSION_DAMAGE[1]));
    hurtDragons(session, tiles);
  });
}

function shock(session, player) {
  const centre = tileOf(player);
  shot(session, PROJECTILE.shock, player);
  later(FLIGHT.shock, () => {
    if (!live(session)) return;
    const tiles = crossTiles(centre);
    hurtDragons(session, tiles);
    const ticks = session.enraged ? SHOCK_TICKS.enraged : SHOCK_TICKS.normal;
    for (let n = 0; n < ticks; n++) {
      later(n, () => {
        if (!live(session)) return;
        for (const tile of tiles) ground(session, PROJECTILE.shock, tile);
        if (onTiles(session.player, tiles)) helpers.drain(session.player, SHOCK_DRAIN);
      });
    }
  });
}

function ice(session, player) {
  const centre = tileOf(player);
  shot(session, PROJECTILE.ice, player);
  later(FLIGHT.ice, () => {
    if (!live(session)) return;
    ground(session, PROJECTILE.ice, centre);
    if (onTiles(player, [centre])) {
      helpers.freeze(player, ICE_FREEZE_TICKS);
      player.sendMessage("The King Black Dragon's icy breath freezes you!");
    }
  });
}

/** A glob that envenoms where it lands, then droplets on random tiles up to 4 away that envenom while stood on. */
function toxic(session, player) {
  const centre = tileOf(player);
  shot(session, PROJECTILE.poison, player);
  later(FLIGHT.toxic, () => {
    if (!live(session)) return;
    const count = session.enraged ? DROPLETS.enraged : DROPLETS.normal;
    ground(session, PROJECTILE.poison, centre);
    if (onTiles(player, [centre])) helpers.envenom(player);
    const droplets = [];
    for (let n = 0; n < count; n++) {
      droplets.push({ x: centre.x + random(-DROPLET_RANGE, DROPLET_RANGE), y: centre.y + random(-DROPLET_RANGE, DROPLET_RANGE) });
    }
    for (let tick = 0; tick < DROPLET_TICKS; tick++) {
      later(tick + 1, () => {
        if (!live(session)) return;
        if (tick === 0) for (const tile of droplets) ground(session, PROJECTILE.poison, tile);
        if (onTiles(session.player, droplets)) helpers.envenom(session.player);
      });
    }
  });
}

function corrupt(session, player) {
  shot(session, PROJECTILE.dragon, player);
  later(Math.max(1, core.Projectile.arrivalTicks(session.npc, player)), () => {
    if (!live(session)) return;
    core.PrayerHandler.deactivatePrayers(player, false);
    player.sendMessage("@mes_hl_red@Your prayers have been disabled!</col>");
  });
}

const BREATHS = { explosive, shock, ice, toxic, corrupt };

// ------------------------------------------------------------------ the fight

/** The first thing the fight does: the Echo's state, and its tick. */
function begin(session) {
  session.enraged = false;
  session.shielded = false;
  session.risen = false;
  session.dragons = [];
  session.attack = "standard";
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, null, false); }
    execute() {
      if (session.ended || !session.npc?.isRegistered?.()) { this.stop(); return; }
      tick(session);
    }
  })());
}

function freeTile(tile) {
  const { RegionManager } = core;
  const open = (x, y) => (RegionManager.getClipping(x, y, 0) & RegionManager.BLOCKED_MASK) === 0;
  for (let radius = 0; radius <= 3; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        if (open(tile.x + dx, tile.y + dy)) return { x: tile.x + dx, y: tile.y + dy };
      }
    }
  }
  return tile;
}

function riseDragons(session) {
  session.risen = true;
  session.shielded = true;
  const origin = tileOf(session.npc);
  for (const [dx, dy] of DRAGON_OFFSETS) {
    const at = freeTile({ x: origin.x + dx, y: origin.y + dy });
    const dragon = api.spawnNpc({ id: BLACK_DRAGON_IDS[0], x: at.x, y: at.y, z: 0, owner: session.player, ownerOnly: true, wanderRadius: 0 });
    if (!dragon) continue;
    dragon.__skipDefaultRespawn = true;
    dragon.__kbdEchoSession = session;
    dress(dragon);
    session.area?.add(dragon);
    session.dragons.push(dragon);
    dragon.getCombat().attack(session.player);
  }
  session.player.sendMessage("The King Black Dragon summons its brood and shrugs off your blows!");
  if (session.dragons.length === 0) session.shielded = false;
}

/** The Wiki's Echo black dragon: 190 hitpoints, 200 Attack / Strength / Defence, 100 Magic, level 227. */
function dress(dragon) {
  const stats = [...core.NpcDefinition.forId(dragon.getId()).getStats()];
  [stats[0], stats[1], stats[2], stats[3], stats[4]] = [BLACK_DRAGON.attack, BLACK_DRAGON.strength, BLACK_DRAGON.defence, BLACK_DRAGON.ranged, BLACK_DRAGON.magic];
  dragon.setCombatOverride({ stats });
  dragon.setMaxHitpoints(BLACK_DRAGON.hitpoints);
  dragon.setHitpoints(BLACK_DRAGON.hitpoints);
  dragon.setTypeCustomisation({ name: BLACK_DRAGON.name, combatLevel: BLACK_DRAGON.combatLevel });
}

function tick(session) {
  const { npc } = session;
  if (npc.getHitpoints() <= 0) return;
  if (!session.risen && npc.getHitpoints() * 2 <= npc.getMaxHitpoints()) riseDragons(session);
  if (session.shielded && session.dragons.every((dragon) => !dragon.isRegistered?.() || dragon.getHitpoints() <= 0)) {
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
  if (session.attack === "standard") {
    shot(session, PROJECTILE.dragon, target);
    return;
  }
  BREATHS[session.attack](session, target.getAsPlayer?.() ?? target);
}

const isStandard = (session) => session.attack === "standard";

/** Attack speed 3 once enraged (Wiki); the profile's 4 otherwise. */
function attackSpeed(event) {
  const session = event.attacker?.__kbdEchoSession;
  if (session?.enraged && event.attacker === session.npc) event.speed = Math.min(event.speed, ENRAGED_SPEED);
}

/** The boss takes no damage while its brood lives. */
function shield(event) {
  const session = event.target?.__kbdEchoSession;
  if (session?.shielded && event.target === session.npc) event.damage.setDamage(0);
}

/** The Echo black dragons' combat: melee up close, dragonfire at range, neither avoidable by moving. */
function dragonMethod() {
  const { CombatMethod, CombatType, Animation, PendingHit, Projectile } = core;
  return class EchoBlackDragonMethod extends CombatMethod {
    constructor() { super(); this.kind = CombatType.MAGIC; }
    type() { return this.kind; }
    attackDistance() { return 8; }
    start(character, target) {
      if (this.kind === CombatType.MELEE) { character.performAnimation(new Animation(91)); return; }
      character.performAnimation(new Animation(84));
      Projectile.createProjectile(character, target, PROJECTILE.dragon, 40, Projectile.arrivalCycles(character, target), 43, 31).sendProjectile();
    }
    hits(character, target) {
      if (this.kind === CombatType.MELEE) return [new PendingHit(character, target, this, 1)];
      const hit = new PendingHit(character, target, this, { delay: Projectile.arrivalTicks(character, target), rollAccuracy: false });
      hit.markProtectionBypassed();
      hit.setTotalDamage(target.isPlayer() ? helpers.dragonfire(target.getAsPlayer(), character) : random(0, 50));
      return [hit];
    }
    finished(character, target) {
      this.kind = character.calculateDistance(target) <= 1 && random(0, 1) === 0 ? CombatType.MELEE : CombatType.MAGIC;
    }
  };
}

/** `init({ drain, freeze, envenom, dragonfire })`: what the KingBlackDragon plugin lends (its breath tables and effects). */
function init(pluginApi, lent) {
  api = pluginApi;
  core = pluginApi.core;
  helpers = lent;
  api.onAttackSpeed(attackSpeed);
  api.onCombatHitDamage(shield);
  api.registerNpcCombatMethodProvider(BLACK_DRAGON_IDS, dragonMethod());
}

module.exports = { init, begin, choose, start, isStandard, BREATHS, ATTACKS, xTiles, crossTiles, tick, riseDragons, dress, BLACK_DRAGON };
