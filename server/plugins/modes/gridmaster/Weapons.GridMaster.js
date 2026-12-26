/**
 * The grid's two weapons with effects of their own (Wiki, each item's page); ids and numbers in
 * data `weapons`:
 *  - Thunder khopesh: a landed ordinary hit may call lightning down where the target stands; it
 *    strikes a moment later for up to half the max hit, a 3x3 area, with no accuracy roll or
 *    experience. Lingering Lightning (50% energy): two hits, and if either lands a certain bolt
 *    for up to the whole max hit.
 *  - The dogsword: Armadyl godsword's damage and accuracy, with the Bandos, Zamorak, Saradomin and
 *    Ancient godswords' effects on the hit, each run by that godsword's own special.
 *  - The Sunlight spear: a stack for every attack (20 at most, one lost per 50 idle ticks, all on a
 *    teleport); Sol Slam (7 stacks, no energy, no target needed) hits every NPC within 3 tiles for a
 *    rolled max hit, 3% more per prayer bonus, with no accuracy roll.
 * The lightning's look is as recorded (rsprox 3267, rev 234): a charge graphic on the target as the
 * bolt is called, the strike graphic on it and its tile three ticks later, and their sounds; the
 * special also has its own animation, graphic on the wielder and charge graphic and sound.
 * Its full damage to the Corporeal Beast when stabbing is the Beast's own Corpbane list.
 */
const Common = require("./Common.GridMaster");
const League = require("../league/Common.LeagueMode");
const { attackWeaponId } = require("../../combat/effects/AttackWeapon");

const { weapons } = Common.DATA;

/**
 * Who the effects serve: Grid Master characters, and any other mode that attaches (the Raging Echoes
 * Echo bosses' khopesh, dogsword and spear are these same items). `core` is the attaching plugin's
 * when no Grid Master world set Common's.
 */
const gates = [(player) => Common.isPlaying(player)];
let attachedCore = null;
const ctx = {
  get core() { return Common.api ? Common.core : attachedCore; },
  playing: (player) => gates.some((gate) => gate(player)),
};

function objId(gameval) {
  return ctx.core.CacheDefinitions.getObjId(gameval);
}

/** Whether `mobile` stands within `reach` tiles of `tile` (the 3x3 by default), with any of its tiles. */
function struck(tile, mobile, reach = 1) {
  const at = mobile.getLocation();
  const size = Math.max(1, mobile.getSize?.() ?? 1);
  const gap = (value, from) => Math.max(0, from - value, value - (from + size - 1));
  return at.getZ() === tile.z && gap(tile.x, at.getX()) <= reach && gap(tile.y, at.getY()) <= reach;
}

/**
 * A hit of `damage`, `attacker`'s as far as it takes hitpoints. On a player it is an attack of theirs, a 0 too: it
 * holds the player's logout and may skull `attacker`, unless that was `asked` with the attack that called the lightning.
 */
function hurt(attacker, victim, damage, asked) {
  const { HitDamage, HitMask, CombatFactory } = ctx.core;
  const hit = new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE).setSource(attacker).markCreditsSource();
  if (!victim.isNpc()) {
    hit.markAttack();
    if (!asked) CombatFactory.handleSkull(attacker, victim); // as it is queued, as CombatFactory.addPendingHit does for an attack
  }
  victim.getCombat().getHitQueue().addPendingDamage([hit]);
}

/** The bolt lands on `tile`: the target if it is still there, and others content lets a splash hit. */
function strike(attacker, target, tile, maximum, random = Math.random, struckBy = () => {}, sameFight = () => true) {
  const { CombatFactory } = ctx.core;
  const nearby = target.isNpc() ? attacker.getLocalNpcs() : attacker.getLocalPlayers();
  const victims = new Set([target, ...nearby].filter((mobile) => mobile && struck(tile, mobile) &&
    (mobile === target ? sameFight() && mobile.getHitpoints() > 0 : CombatFactory.canAttackSecondaryTarget(attacker, target, mobile))));
  for (const victim of victims) {
    const damage = Math.floor(random() * (maximum + 1));
    struckBy(victim);
    hurt(attacker, victim, damage, victim === target);
  }
}

function graphic(gameval, delay = 0) {
  const { CacheDefinitions, Graphic } = ctx.core;
  return Graphic.atHeight(CacheDefinitions.getSpotanimId(gameval), 0, delay);
}

function sound(player, id, delay = 0) {
  player.getPacketSender().sendSoundEffect(id, 1, delay, 0);
}

/** Calls a bolt onto where `target` stands now: `kind` is "passive" or "special" (data). */
function callLightning(attacker, target, kind) {
  const { Task, TaskManager, DamageFormulas } = ctx.core;
  // "Summoned at the centre of the target's location" (Wiki; rsprox 3267 tick 297, a size-3 mammoth): a large target's centre tile.
  const at = target.getLocation();
  const half = Math.floor((Math.max(1, target.getSize?.() ?? 1) - 1) / 2);
  const tile = { x: at.getX() + half, y: at.getY() + half, z: at.getZ() };
  const { lightning, passiveShare, specialShare } = weapons.khopesh;
  const share = kind === "special" ? (League.leagueOf(attacker) === 5 ? 2.25 : specialShare) : passiveShare;
  // A newly queued special at impact must not boost this bolt a second time.
  const maximum = Math.floor(DamageFormulas.calculateMaxMeleeHit(attacker, false) * share);
  target.performGraphic(graphic(lightning[kind].charge));
  sound(attacker, lightning[kind].sound.id, lightning[kind].sound.delay);
  const sameFight = target.getCombat().sameFight();
  TaskManager.submit(new (class extends Task {
    constructor() { super(weapons.khopesh.delayTicks); }
    execute() {
      this.stop();
      if (!attacker.isRegistered() || attacker.getHitpoints() <= 0) return;
      const { World, Location, CacheDefinitions } = ctx.core;
      World.sendLocalGraphics(CacheDefinitions.getSpotanimId(lightning.strike.graphic), new Location(tile.x, tile.y, tile.z));
      sound(attacker, lightning.strike.sound.id, lightning.strike.sound.delay);
      // The strike shows on every victim in the 3x3 (rsprox 91, lines 275423-275431), not only the target.
      strike(attacker, target, tile, maximum, Math.random, (victim) => victim.performGraphic(graphic(lightning.strike.graphic)), sameFight);
    }
  })());
}

const STACKS = "gridmaster:sunlight-stacks";
const decays = new WeakMap();

function stacks(player) {
  return Number(player.getAttribute(STACKS)) || 0;
}

function setStacks(player, value) {
  player.setAttribute(STACKS, value);
  player.getPacketSender().sendConfig(weapons.sunlightSpear.varp, value);
}

/** One stack goes after each run of `decayTicks` without an attack. */
function restartDecay(player) {
  const { Task, TaskManager } = ctx.core;
  decays.get(player)?.stop();
  if (!stacks(player)) return;
  const task = new (class extends Task {
    constructor() { super(weapons.sunlightSpear.decayTicks, player, false); }
    execute() {
      setStacks(player, Math.max(0, stacks(player) - 1));
      if (!stacks(player)) this.stop();
    }
  })();
  decays.set(player, task);
  TaskManager.submit(task);
}

function wieldsSpear(player) {
  return player.getEquipment().get(ctx.core.Equipment.WEAPON_SLOT)?.getId?.() === objId(weapons.sunlightSpear.item);
}

/** Each melee attack with the spear, a miss too, adds a stack. */
function addStack({ attacker, combatType }) {
  if (!attacker?.isPlayer?.() || combatType !== ctx.core.CombatType.MELEE || !ctx.playing(attacker)) return;
  const player = attacker.getAsPlayer();
  if (!wieldsSpear(player)) return;
  setStacks(player, Math.min(weapons.sunlightSpear.maxStacks, stacks(player) + 1));
  restartDecay(player);
}

function teleported({ player }) {
  if (player && stacks(player)) { setStacks(player, 0); decays.get(player)?.stop(); }
}

/** The slam's dust: eight rays of `reach` tiles from the player, the graphic a tile further out arriving later (rsprox 3299). */
function sendRays(player) {
  const { Location } = ctx.core;
  const { reach, rays } = weapons.sunlightSpear;
  const at = player.getLocation();
  for (const [name, [dx, dy]] of Object.entries(rays.directions)) {
    for (let step = 1; step <= reach; step++) {
      const tile = new Location(at.getX() + dx * step, at.getY() + dy * step, at.getZ());
      player.getPacketSender().sendGlobalGraphic(graphic(`${rays.graphic}${name}`, rays.delays[step - 1]), tile);
    }
  }
}

/** Sol Slam: the stacks pay for a hit on every NPC in reach, rolled up to the max hit plus 3% per prayer bonus. */
function solSlam(player, random = Math.random) {
  const { CombatFactory, CombatType, DamageFormulas, BonusManager, TaskManager, Task } = ctx.core;
  const spear = weapons.sunlightSpear;
  if (stacks(player) < spear.cost) return player.sendMessage(spear.needStacks);
  setStacks(player, stacks(player) - spear.cost);
  restartDecay(player);
  player.performAnimation(new ctx.core.Animation(ctx.core.CacheDefinitions.getSeqId(spear.animation)));
  player.performGraphic(graphic(spear.graphic));
  sendRays(player);
  const prayer = player.getBonusManager().getOtherBonus()[BonusManager.PRAYER] ?? 0;
  const maximum = Math.floor(DamageFormulas.sourceMaxHit(player, CombatType.MELEE) * (100 + spear.prayerPercent * prayer) / 100);
  const at = player.getLocation();
  const centre = { x: at.getX(), y: at.getY(), z: at.getZ() };
  // Every attackable NPC in reach, multi-combat or not (the slam is not a fight's splash).
  const target = player.getCombat().getTarget();
  const victims = new Map([target, ...player.getLocalNpcs()].filter((npc) => npc?.isNpc?.() && npc.getHitpoints() > 0
    && struck(centre, npc, spear.reach) && (npc === target || CombatFactory.canAttackSecondaryTarget(player, player, npc, undefined, true)))
    .map((npc) => [npc, npc.getCombat().sameFight()]));
  TaskManager.submit(new (class extends Task {
    constructor() { super(spear.delayTicks); }
    execute() {
      this.stop();
      sound(player, spear.sound.id, spear.sound.delay);
      for (const [victim, sameFight] of victims) {
        if (sameFight() && victim.getHitpoints() > 0) hurt(player, victim, Math.floor(random() * (maximum + 1)));
      }
    }
  })());
}

/** The special's combat method, whose hits are no ordinary ones. */
let lingeringLightning = null;

function passive({ attacker, target, hit }, call = callLightning, random = Math.random) {
  if (!target || !ctx.playing(attacker) || hit.getCombatMethod() === lingeringLightning) return;
  if (!hit.isAccurate() || hit.getCombatType() !== ctx.core.CombatType.MELEE) return;
  const weapon = attackWeaponId(hit, attacker);
  if (weapon === objId(weapons.khopesh.item) && random() < weapons.khopesh.chance) call(attacker, target, "passive");
}

function registerSpecials(api) {
  const { CombatSpecial, MeleeCombatMethod, Animation, ItemIdentifiers } = ctx.core;
  const { khopesh, dogsword, sunlightSpear } = weapons;

  api.registerCombatSpecial({
    id: "sunlight_spear", itemIds: [objId(sunlightSpear.item)], drainAmount: 0, strengthMultiplier: 1, accuracyMultiplier: 1,
    traits: { skipAttack: true },
    combatMethod: new (class extends MeleeCombatMethod {
      start(character) {
        // The slam is an instant special: no energy, but "performed" rides on a drain of nothing.
        if (stacks(character) >= sunlightSpear.cost) CombatSpecial.drain(character, 0, false);
        solSlam(character);
      }
    })(),
  });

  lingeringLightning = new (class extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, khopesh.drain);
      character.performAnimation(new Animation(ctx.core.CacheDefinitions.getSeqId(khopesh.special.animation)));
      character.performGraphic(graphic(khopesh.special.graphic));
    }

    handleAfterHitEffects(hit) {
      if (hit.isAccurate()) callLightning(hit.getAttacker(), hit.getTarget(), "special");
    }
  })();
  api.registerCombatSpecial({
    id: "thunder_khopesh", itemIds: [objId(khopesh.item)], drainAmount: khopesh.drain,
    strengthMultiplier: 1, accuracyMultiplier: 1, traits: { hitCount: 2 },
    traitsFor: (player) => ({ hitCount: 2, damageMultiplier: League.leagueOf(player) === 5 ? 1.5 : 1 }),
    combatMethod: lingeringLightning,
  });

  const others = dogsword.effects.map((name) => ItemIdentifiers[name]);
  const judgement = new (class extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, dogsword.drain);
      character.performAnimation(new Animation(ctx.core.CacheDefinitions.getSeqId(dogsword.animation)));
      character.performGraphic(graphic(dogsword.graphic));
      if (!character.isPlayer()) return;
      const woof = Math.random() < dogsword.woof.chance;
      if (woof) character.forceChat(dogsword.woof.shout);
      sound(character, woof ? dogsword.woof.sound : dogsword.sound);
    }

    handleAfterHitEffects(hit) {
      for (const id of others) CombatSpecial.getForWeaponId(id)?.getCombatMethod().handleAfterHitEffects(hit);
    }
  })();
  api.registerCombatSpecial({
    id: "dogsword", itemIds: [objId(dogsword.item)], drainAmount: dogsword.drain,
    strengthMultiplier: 1.375, accuracyMultiplier: 2,
    // As the Armadyl godsword: the godsword's 1.1, floored, then 1.25, against slash defence.
    traits: { hitCount: 1, accuracyMultiplier: 2, damageMultiplierStages: [1.1, 1.25], meleeDefenceBonusIndex: 1 },
    combatMethod: judgement,
  });
}

let attached = false;

/** Registers the weapons once; every later call only widens who they serve (`playing`: a player predicate). */
module.exports = function attach(api, playing) {
  if (playing) gates.push(playing);
  if (attached) return;
  attached = true;
  attachedCore = api.core;
  registerSpecials(api);
  api.onCombatHitResolved((event) => passive(event));
  api.onCombatHitDamage(addStack);
  api.onCustomEvent("teleport:landed", teleported);
  api.onPlayerLogin(({ player }) => { player.getPacketSender().sendConfig(weapons.sunlightSpear.varp, stacks(player)); restartDecay(player); });
};

Object.assign(module.exports, { struck, strike, passive, callLightning, registerSpecials, solSlam, addStack, teleported, stacks, setStacks });
