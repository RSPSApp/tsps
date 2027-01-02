"use strict";

// One turn of a PvP fighter: the building block the pvp_fighter script and the minigame scripts share.
// Everything it knows comes from its client (sdk.client) and the game's static data (sdk.data); everything it
// remembers is in `state` (the script's ctx.state). Whatever a player could not do itself (its kit, a
// restock, a re-gear after a death) is the plan's.
//
// The order of a turn:
//   dead → eat → Auto Retaliate on → its autocast back on, or another weapon without runes → retreat (no food) →
//   back off safe ground → find or keep its opponent → prayer restore, start-of-fight potions (between hits), prayers →
//   special → freeze → a ranged weapon when frozen out of reach → Vengeance → attack → a step between hits, or, with nobody to fight, wander.
// Food, a drink and a change of weapon drop the attack on the server, so Attack is clicked again on the same turn.

const Gear = require("./Gear.BotScripts");
const Prayers = require("./Prayers.BotScripts");
const Eat = require("./Eat.BotScripts");
const Special = require("./Special.BotScripts");
const Magic = require("./Magic.BotScripts");
const Movement = require("./Movement.BotScripts");
const Seek = require("./Seek.BotScripts");
const Chatter = require("./Chatter.BotScripts");

const FIGHT_MS = [18000, 50000];
const COOLDOWN_MS = [35000, 110000];
const DEFAULT_RETREAT_CHANCE = 25;
const UNREACHABLE_MS = 3000;
const FROZEN_DRAWS = 3;
const RETALIATE_RETRY_MS = 3000;
const STALLED_TICKS = 4;
const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));

/** The player on its screen with this name, or null. */
function onScreen(sdk, name) {
  if (!name) return null;
  const me = sdk.client.read.self();
  return sdk.client.read.nearbyPlayers(me).find((handle) => sdk.client.read.name(handle) === name) ?? null;
}

/**
 * Whom it fights now: whom it attacks, who attacks it, or the opponent it chose (if still on screen and alive). When someone
 * else is on it and it may not attack its target (single-way combat, a target on safe ground), it turns on its attacker.
 */
function currentFoe(sdk, state) {
  const me = sdk.client.read.self();
  const target = sdk.client.read.target(me);
  const attacker = sdk.client.read.attacker(me);
  const fightable = (handle) => !!handle && sdk.client.read.isPlayer(handle) && Seek.alive(sdk, handle);
  if (target !== attacker && fightable(target) && fightable(attacker) &&
      !sdk.client.queries.canAttack(me, target) && sdk.client.queries.canAttack(me, attacker)) return attacker;
  return [target, attacker, onScreen(sdk, state.foeName)].find(fightable) ?? null;
}

function engaged(sdk, me, foe) {
  return [sdk.client.read.target(me), sdk.client.read.attacker(me)].includes(foe) || [sdk.client.read.target(foe), sdk.client.read.attacker(foe)].includes(me);
}

/** Drinks the next start-of-fight potion it carries, between hits (one a turn, each name once a fight); true when it drank. */
function startPotion(sdk, state, combat) {
  if (state.startPotionsDone) return false;
  const me = sdk.client.read.self();
  if (sdk.client.queries.onCooldown(me, "potion") || sdk.client.queries.attackReadyIn(me, 1)) return false;
  state.startPotions ??= [];
  const slot = sdk.client.read.inventory(me).findIndex((entry) => {
    const name = sdk.data.server.potionName(entry?.id);
    return combat.startPotions.has(name) && !state.startPotions.includes(name);
  });
  if (slot < 0) return !(state.startPotionsDone = true);
  state.startPotions.push(sdk.data.server.potionName(sdk.client.read.inventory(me)[slot].id));
  return Gear.use(sdk, slot);
}

/**
 * A bow or crossbow with nothing to fire is refused by the server on every click. As a player does: wield the ammunition it carries
 * (a stack in the bag that the weapon fires), and with none, take the weapon off and fight unarmed. True when this turn went on it.
 */
function mendAmmo(sdk) {
  const me = sdk.client.read.self();
  const slots = sdk.data.server.slots;
  const worn = sdk.client.read.equipment(me);
  const weaponId = worn[slots.weapon]?.id ?? -1;
  const ranged = weaponId > 0 ? sdk.data.db?.item(weaponId)?.ranged : null;
  if (!ranged || ranged.selfAmmo || !ranged.ammo?.length) return false;
  if (ranged.ammo.includes(worn[slots.ammunition]?.id)) return false;
  const spare = sdk.client.read.inventory(me).find((entry) => entry && ranged.ammo.includes(entry.id));
  if (spare) return Gear.equip(sdk, spare.id);
  sdk.client.write.useEquipmentItem(slots.weapon);
  return true;
}

/**
 * Facing its opponent, standing still, with its attack ready and nothing coming of it for a few ticks: the server let the attack
 * go and the client cannot tell.
 */
function stalled(sdk, state) {
  const me = sdk.client.read.self();
  if (!sdk.client.queries.attackReadyIn(me, 0) || sdk.client.read.moving(me) || sdk.client.read.frozen(me)) {
    state.readySince = null;
    return false;
  }
  const tick = sdk.client.read.tick();
  state.readySince ??= tick;
  if (tick - state.readySince < STALLED_TICKS) return false;
  state.readySince = null;
  return true;
}

/**
 * Frozen with a melee weapon and its opponent out of reach, it draws a ranged weapon it carries and shoots, and takes its own back
 * once it can move. True when it clicked.
 */
function reachWhileFrozen(sdk, state, foe, combat) {
  const me = sdk.client.read.self();
  const drawn = state.drawnFrozen;
  if (!sdk.client.read.frozen(me)) {
    if (!drawn) return false;
    if (drawn.tries <= 0 || Gear.weaponId(sdk) !== drawn.id || Gear.slotOf(sdk, drawn.main) < 0) {
      state.drawnFrozen = null;
      return false;
    }
    drawn.tries--;
    state.mainWeapon = drawn.main;
    state.mainAmmo = drawn.ammo;
    if (!Gear.equip(sdk, drawn.main)) return false;
    Gear.equipStyleGear(sdk, "melee");
    return true;
  }
  const reach = sdk.client.queries.attackReach(me);
  if (reach.style !== "melee" || Movement.distance(sdk.client.read.location(me), sdk.client.read.location(foe)) <= reach.distance) return false;
  if (drawn && drawn.tries <= 0) return false;
  const next = Gear.otherWeapon(sdk, combat, ["ranged"]);
  if (!next || !Gear.equip(sdk, next.id)) return false;
  Gear.equipStyleGear(sdk, next.style);
  state.drawnFrozen = { id: next.id, main: drawn?.main ?? state.mainWeapon, ammo: drawn ? drawn.ammo : state.mainAmmo ?? null, tries: (drawn?.tries ?? FROZEN_DRAWS) - 1 };
  state.mainWeapon = next.id;
  state.mainAmmo = null;
  return true;
}

/** Clicks Attack when it is not on its opponent, when something it did this turn dropped the attack (`again`), or when it stalled. */
function attack(sdk, state, foe, again = false) {
  const me = sdk.client.read.self();
  const on = sdk.client.read.target(me) === foe;
  if (!sdk.client.queries.canAttack(me, foe)) return false;
  if (on && !stalled(sdk, state) && !again) return false;
  if (mendAmmo(sdk)) return true;
  sdk.client.write.interactPlayer(sdk.client.read.index(foe), "attack");
  return true;
}

/**
 * Attacks the monster that is on it, once (the click repeats only when it is not already its target). The player rules of
 * `queries.canAttack` (Wilderness range, combat level) are not a monster's: a client clicks Attack on any NPC that has the option.
 * One that has none (a banker that merely faces it) is refused by the click; it is remembered and left alone.
 */
function fightMonster(sdk, state, monster) {
  const me = sdk.client.read.self();
  const index = sdk.client.read.index(monster);
  if (sdk.client.read.target(me) === monster || state.noAttackOption?.has(index)) return false;
  if (mendAmmo(sdk)) return true;
  try {
    sdk.client.write.interactNpc(index, "Attack");
  } catch (error) {
    if (!/has no "Attack" option/.test(error?.message ?? "")) throw error;
    (state.noAttackOption ??= new Set()).add(index);
    return false;
  }
  return true;
}

/**
 * Auto Retaliate on, so it answers a new attacker on the tick it is hit, as the game does for any player: a bot logs in with it
 * off, and a retreat (which switches it off) may end in a death.
 */
function keepRetaliating(sdk, state, nowMs) {
  if (state.retreat || sdk.client.read.autoRetaliate(sdk.client.read.self()) || nowMs < (state.retaliateAt ?? 0)) return;
  state.retaliateAt = nowMs + RETALIATE_RETRY_MS;
  sdk.client.write.setAutoRetaliate(true);
}

function beginFight(sdk, state, foe, nowMs) {
  state.foeName = sdk.client.read.name(foe);
  state.fightEndsAt = nowMs + between(FIGHT_MS);
  state.startPotionsDone = false;
  state.startPotions = [];
  state.biggestHit = 0;
  state.foeProtects = false;
  state.prayerRefusals = {};
  state.hadFight = true;
}

function endFight(sdk, state, nowMs, cooldown) {
  state.foeName = null;
  state.fightEndsAt = 0;
  state.pendingSpec = null;
  state.unreachableSince = null;
  if (cooldown) state.restUntil = nowMs + between(COOLDOWN_MS);
  Prayers.allOff(sdk, state, !!state.retreat);
}

/**
 * One turn. `options`:
 *   profile        the PvP profile (Profiles.profileOf)
 *   combat         Gear.combatIds(sdk), computed once a run
 *   f2p            free-to-play rules (no freeze, no Vengeance, the F2P eating)
 *   roster         the plan's bots (the briefing), fought only at fightsPerHour
 *   fightsPerHour  how often it starts a fight with one of the plan's bots; null: whenever it can
 *   retreatChance  percent chance it teleports when it retreats (default 25)
 *   smarterPrayer  true: protection prayers only against an opponent seen using one in this fight, Smite against anyone else
 *   retreat        false: it never runs when its food is gone (a minigame's arena has no way out)
 *   bounds         where it wanders while it looks for a fight ({ minX, maxX, minY, maxY, z, wilderness })
 *   seek           false: it fights only who attacks it (a minigame that hands it a target says so)
 *   target         a name to fight first, when on screen (a minigame's assigned target)
 *   chatter        false: it says nothing
 *   nowMs
 * Returns "dead", "retreating", "resting" (no food, out of danger: it waits for the plan's restock),
 * "fighting" or "idle".
 */
function turn(sdk, state, options) {
  const { profile, combat, f2p = false, nowMs } = options;
  const me = sdk.client.read.self();
  const talk = options.chatter !== false;
  if (sdk.client.read.hitpoints(me) <= 0 || sdk.client.read.dying(me)) {
    if (talk) Chatter.tick(sdk, state, null, { nowMs, dead: true });
    state.foeName = null;
    state.retreat = null;
    state.restingSafe = false;
    // Back up, it wears its kit again: what it had drawn in this fight is not its main weapon any more.
    state.mainWeapon = null;
    state.mainAmmo = null;
    state.mainShield = null;
    state.drawnFrozen = null;
    state.leftStaff = false;
    return "dead";
  }
  state.home ??= sdk.client.read.location(me);
  state.kitStyle ??= Gear.kitStyle(sdk);
  Gear.rememberMainWeapon(sdk, state, combat);

  let foe = currentFoe(sdk, state);
  const frozen = sdk.client.read.frozen(me);
  const thawed = state.wasFrozen === true && !frozen;
  state.wasFrozen = frozen;
  let again = Eat.eat(sdk, state, profile, { f2p, nowMs });
  // Stationed fighters can still chase or flee during a fight. Walk back before seeking another target.
  if (options.wander === false && state.home) {
    const here = sdk.client.read.location(me);
    const distance = Movement.distance(here, state.home);
    if (here.z === state.home.z && (distance > 8 || (distance > 0 && (state.returning || (!foe && !sdk.client.read.attacker(me)))))) {
      if (!state.returning) {
        endFight(sdk, state, nowMs, false);
        state.retreat = null;
      }
      if (!frozen && !sdk.client.read.teleporting(me) && (!state.returning || !sdk.client.read.moving(me))) {
        Movement.walkToward(sdk, state.home.x, state.home.y, state.home.z);
        state.returning = true;
      }
      return "retreating";
    }
    state.returning = false;
  }
  keepRetaliating(sdk, state, nowMs);
  // An attack that could not reach while it was frozen is gone on the server: clicked again the moment it can move.
  again = Magic.keepAutocast(sdk, state, combat) || again || thawed;
  // Its opponent gone (dead, teleported, out of sight), a weapon drawn for it goes back in the bag; in a fight `maybeSpec` does this.
  if (!foe && Special.switchBack(sdk, state, combat, nowMs)) again = true;

  // No food: it runs (or, out of danger, waits for the plan to restock it). Once it has got home (or out of the Wilderness) with
  // nobody on it, it stays put, auto-retaliate on, until food is back or someone attacks: it does not start a retreat every turn.
  const noFood = options.retreat !== false && Movement.shouldRetreat(sdk);
  if (!noFood) {
    if (state.retreat && !foe) Prayers.allOff(sdk, state);
    state.restingSafe = false;
    state.retreat = null;
  }
  if (noFood && !state.retreat) {
    const danger = !!sdk.client.read.attacker(me) || (sdk.client.queries.inWilderness(me) && !!foe);
    if (!danger && (state.restingSafe || !sdk.client.queries.inWilderness(me))) return "resting";
    const chance = Number.isFinite(options.retreatChance) ? options.retreatChance : DEFAULT_RETREAT_CHANCE;
    Movement.beginRetreat(sdk, state, chance, nowMs);
    endFight(sdk, state, nowMs, false);
  }
  if (state.retreat) {
    const result = Movement.retreat(sdk, state, foe, nowMs);
    if (result === "safe") {
      Prayers.allOff(sdk, state);
      state.restingSafe = true;
      return "resting";
    }
    if (foe) Prayers.protectItem(sdk, state);
    if (result !== "trapped") return "retreating";
    // Trapped (frozen, cornered): it fights whoever is on it.
    foe = sdk.client.read.attacker(me) ?? foe;
    if (!foe) return "retreating";
    // A monster on it is fought with the NPC click, not the player's (its prayers, specials and chat are for players).
    if (!sdk.client.read.isPlayer(foe)) {
      fightMonster(sdk, state, foe);
      return "fighting";
    }
  }

  if (options.bounds?.wilderness && Movement.backToPvpGround(sdk, state)) return state.foeName ? "fighting" : "idle";

  // A minigame's assigned target, when on screen.
  const assigned = options.target ? onScreen(sdk, options.target) : null;
  if (assigned && Seek.alive(sdk, assigned) && !sdk.client.read.attacker(me)) foe = assigned;

  if (foe && state.foeName !== sdk.client.read.name(foe)) beginFight(sdk, state, foe, nowMs);
  if (foe && nowMs >= state.fightEndsAt && !engaged(sdk, me, foe)) {
    endFight(sdk, state, nowMs, options.fightsPerHour != null);
    foe = null;
  }
  // An opponent it may not attack for a while (on safe ground, fighting someone else) is let go; the walk click drops the target.
  // One the game says is fighting someone else is let go at once, also when it is the one that hit it.
  const taken = !!foe && !!options.bounds && sdk.client.read.isPlayer(foe) && Seek.taken(sdk, foe);
  if (taken || (foe && options.bounds && sdk.client.read.attacker(me) !== foe && !sdk.client.queries.canAttack(me, foe))) {
    state.unreachableSince ??= nowMs;
    if (taken || nowMs - state.unreachableSince >= UNREACHABLE_MS) {
      if (state.foeName) state.nextWanderAt = 0;
      endFight(sdk, state, nowMs, false);
      foe = null;
    }
  } else state.unreachableSince = null;
  if (!foe && state.foeName) endFight(sdk, state, nowMs, options.fightsPerHour != null);

  // A monster that attacks it is fought back as a player fights back (its prayers, specials and chat are for players).
  if (!foe) {
    const monster = sdk.client.read.attacker(me);
    if (monster && !sdk.client.read.isPlayer(monster) && Seek.alive(sdk, monster)) {
      if (sdk.client.read.runEnergy(me) > 0 && !sdk.client.read.runToggled(me)) Movement.setRun(sdk, true);
      fightMonster(sdk, state, monster);
      return "fighting";
    }
  }

  if (!foe) {
    if (talk) Chatter.tick(sdk, state, null, { nowMs });
    if (options.seek !== false && nowMs >= (state.restUntil ?? 0) && nowMs >= (state.nextSeekAt ?? 0)) {
      const found = Seek.pick(sdk, state, { profile, roster: options.roster ?? [], fightsPerHour: options.fightsPerHour ?? null, nowMs });
      if (found) {
        beginFight(sdk, state, found, nowMs);
        Prayers.protectItem(sdk, state);
        if (!Magic.maybeFreeze(sdk, state, found, profile, { f2p, nowMs })) attack(sdk, state, found, again);
        return "fighting";
      }
      state.nextSeekAt = nowMs + between([600, 1800]);
    }
    if (options.wander !== false) Movement.wander(sdk, state, options.bounds, nowMs);
    return "idle";
  }

  if (talk) Chatter.tick(sdk, state, foe, { nowMs });
  if (sdk.client.read.runEnergy(me) > 0 && !sdk.client.read.runToggled(me)) Movement.setRun(sdk, true);
  again = Prayers.restore(sdk, profile) || startPotion(sdk, state, combat) || again;
  Prayers.review(sdk, state, foe, profile, { nowMs, smiteOnly: options.smiteOnly === true, smarter: options.smarterPrayer === true });
  if (Special.maybeSpec(sdk, state, foe, profile, combat, nowMs)) return "fighting";
  if (Magic.maybeFreeze(sdk, state, foe, profile, { f2p, nowMs })) return "fighting";
  again = reachWhileFrozen(sdk, state, foe, combat) || again;
  Magic.maybeVengeance(sdk, state, foe, profile, { f2p, nowMs });
  if ((sdk.client.read.isPlayer(foe) ? attack(sdk, state, foe, again) : fightMonster(sdk, state, foe))) return "fighting";
  Movement.stepBetweenHits(sdk, state, foe, profile);
  return "fighting";
}

/** Everything it turned on for a fight turned off (the script stops). */
function stop(sdk, state) {
  Prayers.allOff(sdk, state);
  state.foeName = null;
  state.retreat = null;
}

module.exports = { turn, stop, currentFoe, onScreen };
