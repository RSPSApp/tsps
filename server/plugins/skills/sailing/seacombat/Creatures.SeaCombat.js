// Sea creatures fighting a boat (Wiki: Boat combat; rsprox: the user's captures and rsprox.net).
// - A creature hit by a player on their boat (a cannon, or a bow or spell from the deck), or an
//   aggressive one (its definition's: krakens and every shark but the bull shark, as the Wiki
//   says) that a player's boat comes near,
//   takes the boat as its target. It never fights the player aboard: it attacks the boat. Someone
//   ashore it only fights back (DeckCombat.SeaCombat.js); a bull shark follows them along the shore.
// - It comes over the water to its reach of the hull (data/sea-combat.json `reach`), faces the
//   boat and attacks every attack speed ticks: its attack animation and sound, then a tick later
//   (rsprox: the osprey's 13233 at 777, the hit on the boat at 778) a hit on the boat: a roll
//   against the hull's defence, up to its max hit, less 1 per 100 of the keel's armour (Wiki; a
//   creature whose max hit is below the armour can't hurt it). The boat's sound: 11165 for a
//   blocked hit, 10700 for damage (rsprox).
// - A kraken (data/sea-combat.json `shot`) fires magic instead, from up to 13 tiles between its
//   middle and the boat's: its cast graphic and an area sound, then a projectile that follows the
//   boat, and the hit as the projectile lands (rsprox 948 and 944: 163 of 163 attacks).
// - A chainshot cannonball halves a creature's speed for 8 ticks (Effects.SeaCombat.js).
// - Directly under the hull a creature can't attack (Wiki: silhouettes). It gives up when the boat
//   leaves its reach far behind (ours: 20 tiles) or its owner steps off.
const common = require("./Common.SeaCombat");
const BoatHp = require("./BoatHp.SeaCombat");
const { boatType, playSound, playSoundAtSea } = require("../SailingContent.Sailing");

/** How near an aggressive creature notices a boat (ours). */
const AGGRESSION_RANGE = 8;
/** How far behind a boat may leave a creature before it gives up (ours). */
const GIVE_UP_DISTANCE = 20;
/**
 * How near someone ashore a bull shark follows. rsprox: of its steps with a player that near, 75 of 78 are toward them, and one
 * lay still six tiles off for ten ticks first (243/970850 ticks 443-455).
 */
const FOLLOW_RANGE = 5;
/** How far a kraken fires, middle to middle (rsprox: 33 of 158 attacks at 13, none further while it lay still). */
const SHOT_RANGE = 13;
/** A kraken's projectile (rsprox): 5 cycles a tile, never landing before 60. Heights in 4ths of the packet's (59, 146). */
const SHOT = Object.freeze({
  start: 41, baseCycles: 36, cyclesPerTile: 5, minCycles: 60, angle: 15, progress: 11, startHeight: 15, endHeight: 37,
});
/** The hit comes on the first tick that starts within this many cycles of the landing (rsprox: 163 of 163). */
const SHOT_HIT_LEEWAY = 6;
const SHOT_SOUND_RADIUS = 8;
/** Ticks from any other creature's attack to its hit (rsprox: the osprey). */
const STRIKE_TICKS = 1;
const SOUND_BOAT_BLOCKED = 11165;
const SOUND_BOAT_DAMAGED = 10700;
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
/** How long a chainshot cannonball halves a creature's speed (Wiki). */
const CHAINED_TICKS = 8;

/** npc -> its fight with a boat: `{ boat, player, nextAttackTick }`. */
const fights = new Map();
/** The creatures (bull sharks) following someone ashore. */
const following = new Set();
/** npc -> the ticks a chainshot slows it: `{ from, until }`. */
const chained = new WeakMap();
let attached = false;

function now() {
  return common.core().World.getProcessCycle();
}

/** The player's own boat they stand on, if it is the one a creature fights. */
function boatOf(player) {
  return common.core().Sailing.instanceAboard(player);
}

/** A creature takes a boat as its target (or keeps the one it has). */
function engage(npc, player) {
  if (!common.creatureOf(npc) || npc.getHitpoints() <= 0) return;
  const boat = boatOf(player);
  if (!boat) return;
  const fight = fights.get(npc);
  if (fight && fight.boat === boat) return;
  following.delete(npc);
  fights.set(npc, { boat, player, nextAttackTick: now() + 1 });
  // Its walk is this unit's while it fights: over the water, and not back to its spawn.
  npc.setScriptedMovement?.(true);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
  npc.getCombat?.().reset?.();
}

function release(npc) {
  if (!fights.delete(npc)) return;
  letGo(npc);
}

/** Its walk is its own again. */
function letGo(npc) {
  npc.setScriptedMovement?.(false);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, false);
  npc.getMovementQueue().reset();
}

/** Whether a creature's footprint can stand on these sea tiles. */
function sailable(x, y, size, level) {
  const { BoatManager } = common.core();
  for (let dx = 0; dx < size; dx++) {
    for (let dy = 0; dy < size; dy++) if (!BoatManager.isSailable(x + dx, y + dy, level)) return false;
  }
  return true;
}

/** One step over the water toward (or, `away`, from) a tile: diagonal first, then straight. */
function step(npc, tx, ty, away = false) {
  const at = npc.getLocation();
  const size = Math.max(1, npc.getSize?.() ?? 1);
  // Towards a tile only while it's past the footprint on that axis, so a creature lined up with
  // it goes straight rather than wobbling about its half-tile centre.
  const towards = (target, low) => (target < low ? -1 : target > low + size - 1 ? 1 : 0);
  const sx = towards(tx, at.getX()) * (away ? -1 : 1) || (away ? Math.sign(at.getX() - tx) || 1 : 0);
  const sy = towards(ty, at.getY()) * (away ? -1 : 1) || (away ? Math.sign(at.getY() - ty) || 1 : 0);
  const candidates = [[sx, sy], [sx, 0], [0, sy]].filter(([x, y]) => x !== 0 || y !== 0);
  for (const [x, y] of candidates) {
    if (!sailable(at.getX() + x, at.getY() + y, size, at.getZ())) continue;
    const movement = npc.getMovementQueue();
    movement.reset();
    movement.walkStep(x, y);
    return true;
  }
  return false;
}

/** A chainshot halves a creature's speed for 8 ticks; another one starts them again. */
function chain(npc) {
  const cycle = now();
  const earlier = chained.get(npc);
  chained.set(npc, { from: earlier && cycle < earlier.until ? earlier.from : cycle, until: cycle + CHAINED_TICKS });
}

/** Whether a chained creature sits this tick out: it swims a tile a tick, so at half speed it moves on every other one. */
function heldBack(npc) {
  const slow = chained.get(npc);
  return slow !== undefined && now() < slow.until && (now() - slow.from) % 2 === 0;
}

/** The hit a creature lands on a boat: 0 on a miss, else its roll less the keel's armour. */
function rollHit(npc, owned, random = Math.random) {
  const { BoatParts } = { BoatParts: require("../BoatParts.Sailing") };
  const stats = { ...boatType(owned.type)?.stats };
  const armour = BoatParts.boatStats(owned).armour ?? 0;
  const max = npc.getCurrentDefinition?.()?.getMaxHit?.() ?? npc.getDefinition?.()?.getMaxHit?.() ?? 0;
  const { CombatType, Skill } = common.core();
  const type = npc.getCurrentDefinition?.()?.getAttackType?.();
  const defenceBonus = type === CombatType.MAGIC ? stats.magicDefence
    : type === CombatType.RANGED ? stats.standardRangedDefence
      : Math.max(stats.stabDefence ?? 0, stats.slashDefence ?? 0, stats.crushDefence ?? 0);
  const attack = (npc.getCurrentLevel(type === CombatType.MAGIC ? Skill.MAGIC : type === CombatType.RANGED ? Skill.RANGED : Skill.ATTACK) + 9) * 64;
  const defence = ((stats.defence ?? 1) + 9) * ((defenceBonus ?? 0) + 64);
  const chance = attack > defence ? 1 - (defence + 2) / (2 * (attack + 1)) : attack / (2 * (defence + 1));
  if (random() >= chance) return 0;
  return Math.max(0, Math.floor(random() * (max + 1)) - Math.floor(armour / 100));
}

/** The boat's middle deck tile, as the sea tile under it: where its HP-bar NPC stands. */
function middleOf(boat) {
  const { BoatManager, Location } = common.core();
  const hpNpc = BoatHp.hpNpcOf(boat);
  return hpNpc ? BoatManager.rootLocation(hpNpc) : new Location(boat.tileX, boat.tileY, boat.level);
}

/** Tiles a kraken's shot flies: from its middle to the boat's. */
function shotDistance(npc, boat) {
  return common.core().Projectile.centreOf(npc).getDistance(middleOf(boat));
}

/** Cycles after the attack that a kraken's shot lands. */
function shotCycles(distance) {
  return Math.max(SHOT.minCycles, SHOT.baseCycles + SHOT.cyclesPerTile * distance);
}

/** A kraken fires at the boat: its cast, sound and projectile. Returns the ticks until the hit. */
function fire(npc, boat, shot) {
  const { Graphic, Projectile } = common.core();
  const from = Projectile.centreOf(npc);
  const cycles = shotCycles(shotDistance(npc, boat));
  npc.performGraphic(Graphic.atHeight(shot.cast, shot.castHeight ?? 0));
  playSoundAtSea(shot.sound, from.getX(), from.getY(), SHOT_SOUND_RADIUS);
  // Locked onto an actor aboard, it lands where the deck is drawn, however far the boat sails meanwhile.
  new Projectile(from, middleOf(boat), BoatHp.hpNpcOf(boat) ?? null, npc.getCurrentDefinition().getProjectileId(), SHOT.start, cycles,
    SHOT.startHeight, SHOT.endHeight, null)
    .withAngle(SHOT.angle).withProgress(SHOT.progress).sendProjectile();
  return Math.ceil((cycles - SHOT_HIT_LEEWAY) / 30);
}

/** Whether a creature is near enough to the boat to attack it. */
function inReach(npc, boat, creature) {
  if (creature.shot) return shotDistance(npc, boat) <= SHOT_RANGE;
  return common.distanceToBoat(npc, boat) <= (creature.reach ?? 1);
}

/** A creature's attack on its boat: the animation, sound and any shot now, the hit when it lands. */
function attack(npc, fight) {
  const creature = common.creatureOf(npc);
  const { Animation, Location, Task, TaskManager } = common.core();
  const centre = common.boatCentre(fight.boat);
  npc.setPositionToFace(new Location(centre.x, centre.y, fight.boat.level));
  const anim = npc.getAttackAnim?.() ?? -1;
  if (anim > 0) npc.performAnimation(new Animation(anim));
  if (creature?.attackSound) playSound(fight.player, creature.attackSound);
  const { player, boat } = fight;
  const ticks = creature?.shot ? fire(npc, boat, creature.shot) : STRIKE_TICKS;
  TaskManager.submit(new (class extends Task {
    constructor() { super(ticks, npc, false); }
    execute() {
      this.stop();
      if (fights.get(npc) !== fight || npc.getHitpoints() <= 0 || boatOf(player) !== boat) return;
      const owned = common.core().Sailing.activeBoat(player);
      if (!owned) return;
      const damage = rollHit(npc, owned);
      playSound(player, damage > 0 ? SOUND_BOAT_DAMAGED : SOUND_BOAT_BLOCKED);
      require("../ShipCombat.Sailing").damagePlayerBoat(player, damage, { creature: npc });
    }
  })());
}

function tick() {
  const cycle = now();
  for (const [npc, fight] of [...fights]) {
    if (!npc.isRegistered?.() || npc.getHitpoints() <= 0 || !common.creatureOf(npc) || boatOf(fight.player) !== fight.boat) {
      release(npc);
      continue;
    }
    const distance = common.distanceToBoat(npc, fight.boat);
    if (distance > GIVE_UP_DISTANCE) {
      release(npc);
      continue;
    }
    const centre = common.boatCentre(fight.boat);
    const creature = common.creatureOf(npc);
    if (distance === 0) {
      if (!heldBack(npc)) step(npc, centre.x, centre.y, true);
      continue;
    }
    if (!inReach(npc, fight.boat, creature)) {
      if (!heldBack(npc)) step(npc, centre.x, centre.y);
      continue;
    }
    npc.getMovementQueue().reset();
    if (cycle < fight.nextAttackTick) continue;
    const speed = npc.getCurrentDefinition?.()?.getAttackSpeed?.() ?? 4;
    fight.nextAttackTick = cycle + Math.max(1, speed);
    attack(npc, fight);
  }
  aggression();
  follow();
}

/** Whether a creature may follow someone ashore: a bull shark, alive and with nobody to fight. */
function canFollow(npc) {
  if (!common.creatureOf(npc)?.follows || !npc.isRegistered() || npc.getHitpoints() <= 0 || fights.has(npc)) return false;
  const combat = npc.getCombat();
  return !combat.getTarget() && !combat.getAttacker();
}

/**
 * A bull shark near someone ashore swims toward them until the shore stops it, and waits there while they stay (rsprox
 * 243/975110 ticks 137-159, 243/976035 ticks 9776-9901). It does not attack them (Wiki).
 */
function follow() {
  const nearest = new Map();
  for (const player of common.core().World.getPlayers()) {
    if (!player || boatOf(player)) continue;
    const at = player.getLocation();
    for (const npc of player.getLocalNpcs()) {
      if (npc.getLocation().getZ() !== at.getZ() || !canFollow(npc)) continue;
      const distance = common.distanceToNpc(at, npc);
      if (distance <= FOLLOW_RANGE && distance < (nearest.get(npc)?.distance ?? Infinity)) nearest.set(npc, { at, distance });
    }
  }
  for (const npc of [...following]) {
    if (nearest.has(npc)) continue;
    following.delete(npc);
    letGo(npc);
  }
  for (const [npc, { at, distance }] of nearest) {
    if (!following.has(npc)) {
      following.add(npc);
      npc.setScriptedMovement(true);
      npc.setFlag(IGNORE_CLIPPING_FLAG, true);
      npc.getMovementQueue().reset();
    }
    if (distance > 1 && !heldBack(npc)) step(npc, at.getX(), at.getY());
  }
}

/** Aggressive creatures near a player's boat take it on (Wiki: they never become tolerant). */
function aggression() {
  const { BoatManager, Sailing } = common.core();
  for (const boat of BoatManager.all()) {
    if (boat.static) continue;
    const owner = BoatManager.getDeck(boat)?.getPlayers?.().find((player) => player.getIndex() === boat.ownerPlayerId);
    if (!owner || Sailing.instanceAboard(owner) !== boat) continue;
    for (const npc of owner.getLocalNpcs?.() ?? []) {
      const creature = common.creatureOf(npc);
      if (!creature || fights.has(npc) || npc.getHitpoints() <= 0) continue;
      if (npc.getCombat?.().getTarget?.()) continue; // busy with someone ashore who attacked it
      if (npc.getCurrentDefinition?.()?.isAggressive?.() !== true) continue;
      if (common.distanceToBoat(npc, boat) <= AGGRESSION_RANGE) engage(npc, owner);
    }
  }
}

/** Hit by a player on their own boat (a cannon, a bow or a spell): the creature fights back. */
function attacked({ player, npc }) {
  if (player && npc) engage(npc, player);
}

function hitResolved({ attacker, target }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
  if (common.creatureOf(target) && boatOf(attacker)) engage(target, attacker);
}

function fightOf(npc) {
  return fights.get(npc);
}

function burnImmune(event) {
  const creature = common.creatureOf(event.target);
  if (creature && !["Osprey", "Albatross", "Frigatebird", "Tern"].includes(creature.name)) event.immune = true;
}

/**
 * "death-charge:kill": no sea creature's death gives the special attack energy (Wiki, Death Charge). A dying one may
 * already wear its corpse's id.
 */
function sparkKill(event) {
  if (common.creatureOf(event.npc) || common.corpseOf(event.npc)) event.allowed = false;
}

/** The creatures' per-tick work, hooked once however often the unit attaches (tests attach again). */
function startTicking(api) {
  if (attached) return;
  attached = true;
  api.core.BoatManager.onAfterTick(tick);
}

function attach(api) {
  common.init(api);
  api.onCustomEvent("sea-combat:creature-attacked", attacked);
  api.onCustomEvent("combat:burn-immune", burnImmune);
  api.onCustomEvent("death-charge:kill", sparkKill);
  api.onCombatHitResolved(hitResolved);
  startTicking(api);
}

module.exports = attach;
module.exports.engage = engage;
module.exports.release = release;
module.exports.chain = chain;
module.exports.fightOf = fightOf;
module.exports.tick = tick;
module.exports.rollHit = rollHit;
module.exports.step = step;
module.exports._test = { fights, step, sailable, AGGRESSION_RANGE, GIVE_UP_DISTANCE, FOLLOW_RANGE };
