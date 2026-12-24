/**
 * Pete himself, as the opponent of his last two challenges. Each tick he prays against the weapon he sees, eats, draws
 * for his next blow a little before it and keeps where he can strike it. The Wiki's page has what he may do (food,
 * specials, freezes, walking under a frozen player, mithril seeds) and that his levels are always those of a player
 * with potions and prayers up, but for Magic, which stays 99. His outfits and their bonuses are the cache's. When he
 * does which is ours, and so are the numbers in data/pete-kayers-challenges.json that its `ours` lists.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Freeze = require("./Freeze.PeteKayer");
const Guard = require("./Guard.PeteKayer");

const { data } = Common;
const { fights } = data;
const { weapons, prayers, energy } = fights;
/** An outfit's bonuses, by the cache's params: those of an item, which are the sum of what he wears. */
const PARAM = { SLASH: 1, MAGIC: 3, RANGED: 4, DEFENCES: [5, 6, 7, 8], STRENGTH: 10, RANGED_STRENGTH: 12, MAGIC_DAMAGE: 65 };
const STYLES = ["MELEE", "RANGED", "MAGIC"];
const STEPS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];
/** He runs. */
const STEPS_A_TICK = 2;
const HALBERD_REACH = 2;
const CLIENT_TICKS = 30;
const SPLASH_HEIGHT = 100;

const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
const oneOf = (list) => list[Math.floor(Math.random() * list.length)];
const npcId = (name) => Common.core.CacheDefinitions.getNpcId(name);
const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

function enter(session, kind, tile) {
  const npc = Session.opponent(session, kind.outfits[kind.starts].form, tile);
  npc.setFlag(Common.core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  npc.getMovementQueue().setScriptedRun(true);
  const rival = {
    npc, kind, prayer: null, food: { ...kind.food }, energy: energy.full, hitpoints: npc.getHitpoints(),
    due: session.tick + fights.firstTicks, fed: -Infinity, struck: session.tick, plan: null, outfit: null, step: null,
  };
  wear(rival, kind.starts);
  Guard.start(session, feared(session.player));
  return rival;
}

/** `look`: [form, ranged defence], when that isn't the whole outfit. */
function wear(rival, outfit, look = null) {
  const { npc, kind } = rival;
  const { form, rangedDefence } = kind.outfits[outfit];
  const [name, ranged] = look ?? [form, rangedDefence];
  rival.outfit = outfit;
  if (rival.form === name) return;
  rival.form = name;
  const { params } = Common.core.CacheDefinitions.getNpc(npcId(name));
  rival.bonus = (param) => Number(params.get(param)) || 0;
  npc.setNpcTransformationId(npcId(name));
  npc.setDefenceBonusOverrides([...PARAM.DEFENCES.map(rival.bonus), ranged]);
}

/** What he has lost since the last tick, his own healing aside. */
function takeStock(rival) {
  const lost = Math.max(0, rival.hitpoints - rival.npc.getHitpoints());
  rival.hitpoints = rival.npc.getHitpoints();
  return lost;
}

function heal(rival, amount) {
  const { npc } = rival;
  const healed = Math.min(npc.getMaxHitpoints() - npc.getHitpoints(), amount);
  if (healed <= 0 || npc.getHitpoints() <= 0) return;
  npc.setHitpoints(npc.getHitpoints() + healed);
  rival.hitpoints += healed;
}

function act(session, rival) {
  const { npc, kind } = rival;
  if (session.tick % energy.everyTicks === 0) rival.energy = Math.min(energy.full, rival.energy + energy.each);
  if (rival.step !== null) Freeze.refreeze(rival);
  Guard.watch(session, kind.reaction, feared(session.player));
  Guard.pray(rival, session.prayed);
  npc.setPositionToFace(session.player.getLocation());
  if (!eat(session, rival)) {
    prepare(session, rival);
    if (ready(session, rival)) strike(session, rival);
  }
  move(session, rival);
}

/** The style a weapon in the player's hand is feared for: a staff for magic, and a special only with the energy for it. */
function feared(player) {
  const { CombatFactory, CombatSpecial, CombatType } = Common.core;
  if (/STAFF/.test(player.getWeapon()?.getName() ?? "")) return CombatType.MAGIC;
  const special = CombatSpecial.getForWeaponId(Guard.weaponOf(player));
  if (special && player.getSpecialPercentage() >= special.getDrainAmount()) return Guard.threat(player);
  return CombatFactory.getMethod(player).type();
}

/** The first meal low enough to need and still to be had. True when he ate: his next blow has to wait. */
function eat(session, rival) {
  const { npc, kind, food } = rival;
  const { tick } = session;
  if (tick < rival.fed + fights.eatEvery) return false;
  const meal = kind.meals.find(([under, foods]) => npc.getHitpoints() <= under && foods.every((name) => food[name] > 0));
  if (!meal) return false;
  const [, foods] = meal;
  for (const name of foods) food[name]--;
  heal(rival, foods.reduce((sum, name) => sum + fights.food[name].heals, 0));
  npc.performAnimation(new Common.core.Animation(fights.eatAnim));
  Object.assign(rival, { fed: tick, due: Math.max(rival.due, tick + kind.eatDelay), plan: null });
  return true;
}

/** Settles on the next blow when it is time to draw for it, and changes: by way of a half-changed outfit, if he is slow. */
function prepare(session, rival) {
  const { kind, due } = rival;
  const { tick } = session;
  const lead = due - tick;
  if (rival.plan === null && lead <= kind.drawTicks) rival.plan = { name: choose(session, rival), from: rival.outfit, wornAt: null, look: null };
  const { plan } = rival;
  if (plan === null) {
    if (kind.between && tick > rival.struck) wear(rival, kind.between);
    return;
  }
  const { outfit } = weapons[plan.name];
  const { from, mistake } = kind.outfits[outfit];
  const halfway = lead > 1 ? from?.[plan.from] : null;
  if (halfway) return wear(rival, outfit, halfway);
  if (plan.wornAt === null) {
    plan.wornAt = tick;
    plan.look = mistake && Math.random() < kind.mistakes ? mistake : null;
  }
  wear(rival, outfit, plan.look);
}

const prayingAgainst = (player) => STYLES.find((style) => Session.protectedFrom(player, style)) ?? null;

function freezable(player) {
  const { TimerKey } = Common.core;
  return !player.getTimers().has(TimerKey.FREEZE) && !player.getTimers().has(TimerKey.FREEZE_IMMUNITY);
}

/** A style the player isn't praying against, if he notices, that he can reach the player with. */
function choose(session, rival) {
  const { player } = session;
  const { npc, kind } = rival;
  const guarded = Math.random() < kind.notices ? prayingAgainst(player) : null;
  const near = distance(npc.getLocation(), player.getLocation()) <= fights.closeEnough;
  const canReach = (name) => (Freeze.frozen(npc) ? inReach(session, weapons[name], npc.getLocation()) : near);
  const special = weapons[kind.special];
  if (rival.energy >= special.energy && special.style !== guarded && canReach(kind.special) && Math.random() < kind.specialChance) return kind.special;
  const barrage = freezable(player) ? kind.attacks.MAGIC : [kind.blood];
  if (freezable(player) && guarded !== "MAGIC" && Math.random() < kind.freezeChance) return oneOf(barrage);
  const melee = kind.attacks.MELEE.filter(canReach);
  const styles = [["MELEE", melee], ["RANGED", kind.attacks.RANGED], ["MAGIC", barrage]].filter(([style, names]) => style !== guarded && names.length > 0);
  return oneOf(oneOf(styles)[1]);
}

/** The outfit has been seen for a tick, and the player is where the blow can land. One he can't get to land he gives up. */
function ready(session, rival) {
  const { plan, due, npc } = rival;
  const { tick } = session;
  if (plan === null || plan.wornAt === null || plan.wornAt >= tick || tick < due) return false;
  if (inReach(session, weapons[plan.name], npc.getLocation())) return true;
  if (tick - due >= fights.patience) rival.plan = null;
  return false;
}

/** A blow of one tile's reach lands from the side only, as a player's does; anything longer needs to see the player. */
function inReach({ player, area }, { reach }, at) {
  const to = player.getLocation();
  const dx = to.getX() - at.getX();
  const dy = to.getY() - at.getY();
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  if (far === 0 || far > reach) return false;
  if (reach === 1) return Math.abs(dx) + Math.abs(dy) === 1 && Session.free({ area }, at, dx, dy);
  return Common.core.RegionManager.canProjectileAttackReturn(at, to, 1, area);
}

function strike(session, rival) {
  const { player, tick } = session;
  const { npc, plan, kind } = rival;
  const { Animation, Graphic, Projectile } = Common.core;
  const weapon = weapons[plan.name];
  npc.performAnimation(new Animation(weapon.anim));
  if (weapon.spot) npc.performGraphic(new Graphic(weapon.spot));
  if (weapon.projectile) Projectile.createProjectile(npc, player, weapon.projectile, 41, 60, 43, 36).sendProjectile();
  Object.assign(rival, { due: tick + weapon.ticks + between(...kind.pause), struck: tick, energy: rival.energy - (weapon.energy ?? 0), plan: null });
  if (weapon.special === "claws") clawed(rival, player).forEach((damage, index) => land(rival, player, weapon, damage, index < 2 ? 0 : 1));
  else if (weapon.style === "MAGIC" && !weapon.special) barrage(rival, player, weapon);
  else {
    if (weapon.impact) player.performGraphic(new Graphic(weapon.impact));
    land(rival, player, weapon, rolled(rival, player, weapon), landsAfter(npc, player, weapon));
  }
}

/** Wiki (Hit delay): by the distance, for a crossbow's bolt and for a spell; at once for a blow, the Voidwaker's special too. */
function landsAfter(npc, player, { style, reach }) {
  const far = distance(npc.getLocation(), player.getLocation());
  if (reach <= HALBERD_REACH) return 0;
  return style === "MAGIC" ? 1 + Math.floor((1 + far) / 3) : 1 + Math.floor((3 + far) / 6);
}

/** Wiki (Voidwaker): its special always hits, for half to one and a half times the maximum hit. */
function rolled(rival, player, weapon) {
  const most = maximum(rival, weapon);
  if (weapon.special) return between(Math.floor(most / 2), Math.floor(most * 1.5));
  return accurate(rival, player, weapon.style) ? between(0, most) : 0;
}

/** His levels are the cache's, potions included; prayers go on top, but not for Magic. */
function effective(rival, skill, prayer) {
  return Math.floor(rival.npc.getCurrentLevel(Common.core.Skill[skill]) * prayer) + 8;
}

function accurate(rival, player, style) {
  const { AccuracyFormulasDpsCalc: Accuracy, BonusManager } = Common.core;
  const { bonus } = rival;
  const rolls = {
    MELEE: () => [effective(rival, "ATTACK", prayers.attack) * (bonus(PARAM.SLASH) + 64), Accuracy.defenseMeleeRoll(player, BonusManager.ATTACK_SLASH)],
    RANGED: () => [effective(rival, "RANGED", prayers.attack) * (bonus(PARAM.RANGED) + 64), Accuracy.defenseRangedRoll(player)],
    MAGIC: () => [effective(rival, "MAGIC", 1) * (bonus(PARAM.MAGIC) + 64), Accuracy.defenseMagicRoll(player)],
  };
  return Math.random() < Accuracy.hitChance(...rolls[style]());
}

/** Wiki (Maximum hit). The Voidwaker's special is magic damage from its melee maximum. */
function maximum(rival, { style, most, special }) {
  const { bonus } = rival;
  if (most) return Math.floor(most * (1 + bonus(PARAM.MAGIC_DAMAGE) / 100));
  const [skill, strength] = style === "MELEE" || special ? ["STRENGTH", PARAM.STRENGTH] : ["RANGED", PARAM.RANGED_STRENGTH];
  return Math.floor(0.5 + (effective(rival, skill, prayers.strength) * (bonus(strength) + 64)) / 640);
}

/** Wiki (Dragon claws): the first of four rolls that hits decides what each of the four blows is worth. */
function clawed(rival, player) {
  const most = maximum(rival, weapons.claws);
  const hits = () => accurate(rival, player, "MELEE");
  const share = (low, high) => between(Math.floor(most * low), Math.floor(most * high));
  if (hits()) {
    const first = Math.min(most - 1, share(0.5, 1));
    return [first, Math.floor(first / 2), Math.floor(first / 4), Math.floor(first / 4) + 1];
  }
  if (hits()) {
    const second = share(0.375, 0.875);
    return [0, second, Math.floor(second / 2), Math.floor(second / 2) + 1];
  }
  if (hits()) {
    const third = share(0.25, 0.75);
    return [0, 0, third, third + 1];
  }
  return [0, 0, 0, hits() ? share(0.25, 1.25) : 0];
}

/** Ice Barrage and Blood Barrage: all of it at the impact, and nothing but the splash when it misses. */
function barrage(rival, player, weapon) {
  const { CombatFactory, Graphic } = Common.core;
  const { npc } = rival;
  const delay = landsAfter(npc, player, weapon);
  if (!accurate(rival, player, "MAGIC")) {
    player.performGraphic(Graphic.delayed(fights.splash, delay * CLIENT_TICKS, SPLASH_HEIGHT));
    return;
  }
  player.performGraphic(Graphic.delayed(weapon.impact, delay * CLIENT_TICKS));
  land(rival, player, weapon, between(0, maximum(rival, weapon)), delay, (hit) => {
    if (weapon.freezes) CombatFactory.freezeTicks(player, fights.freezeTicks, null, npc, "ice");
    if (weapon.heals) heal(rival, Math.floor(hit.getTotalDamage() * fights.bloodShare));
  });
}

/** A blow through the engine's own hit: the prayer is read in the player's turn, and Vengeance and the like see it. */
function land(rival, player, weapon, damage, delay, landed = null) {
  const { CombatFactory, PendingHit } = Common.core;
  const hit = new PendingHit(rival.npc, player, blow(weapon, landed), { damage, delay, rollAccuracy: false });
  hit.setProtectionShare(Session.PROTECTED_SHARE);
  CombatFactory.addPendingHit(hit);
}

let PetesBlow = null;
function blow(weapon, landed) {
  PetesBlow ??= class extends Common.core.CombatMethod {
    constructor(style, then) {
      super();
      this.style = style;
      this.then = then;
    }

    type() {
      return Common.core.CombatType[this.style];
    }

    hits() {
      return [];
    }

    handleAfterHitEffects(hit) {
      this.then?.(hit);
    }
  };
  return new PetesBlow(weapon.style, landed);
}

/** Up to two tiles nearer to where he wants to be: in reach for a blow that is due, under a frozen player, or close by. */
function move(session, rival) {
  const { player } = session;
  const { npc } = rival;
  if (Freeze.frozen(npc)) return breakOut(session, rival);
  const to = player.getLocation();
  const { plan, due } = rival;
  const under = rival.kind.walksUnder && Freeze.frozen(player);
  const striking = plan !== null && (!under || due - session.tick <= 1);
  const wanted = (at) => {
    if (striking) return inReach(session, weapons[plan.name], at);
    return under ? at.equals(to) : !at.equals(to) && distance(at, to) <= fights.keepsWithin;
  };
  const queue = npc.getMovementQueue().reset();
  for (const tile of wayTo(session, npc.getLocation().clone(), wanted).slice(0, STEPS_A_TICK)) queue.addSteps(tile);
}

/** The tiles to step on to the nearest one that will do. None when he is on one, or there is no way. */
function wayTo(session, from, wanted) {
  const { area } = session;
  const [west, south, east, north] = fights.arena.room;
  const low = area.at([west, south]);
  const high = area.at([east, north]);
  const inside = (at) => at.getX() >= low.getX() && at.getX() <= high.getX() && at.getY() >= low.getY() && at.getY() <= high.getY();
  const key = (at) => `${at.getX()},${at.getY()}`;
  const seen = new Set([key(from)]);
  const reached = [{ at: from, way: [] }];
  for (const { at, way } of reached) {
    if (wanted(at)) return way;
    for (const [dx, dy] of STEPS) {
      const next = at.transform(dx, dy);
      if (seen.has(key(next)) || !inside(next) || !Session.free(session, at, dx, dy)) continue;
      seen.add(key(next));
      reached.push({ at: next, way: [...way, next] });
    }
  }
  return [];
}

/** Wiki: frozen, he may plant a mithril seed to get away from a player who is beside or under him, but not on flowers. */
function breakOut(session, rival) {
  const { player, area } = session;
  const { npc, kind } = rival;
  const at = npc.getLocation();
  if (Math.random() >= kind.seeds || distance(at, player.getLocation()) > 1) return;
  if (Common.core.ObjectManager.objectsAt(at).some((object) => object.getPrivateArea() === area)) return;
  const side = [1, -1].filter((dx) => Session.free(session, at, dx, 0));
  if (side.length > 0) Freeze.sow(session, rival, oneOf(side));
}

module.exports = { act, enter, takeStock, _test: { choose, clawed, eat, feared, inReach, maximum, prepare, strike, wayTo, wear } };
