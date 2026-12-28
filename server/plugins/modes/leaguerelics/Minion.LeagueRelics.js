/**
 * Minion (https://oldschool.runescape.wiki/w/Minion_(Demonic_Pacts_League)), Demonic Pacts' tier 8
 * relic: the Minion whistle's Blow summons the minion beside its owner for 30 minutes, with the
 * melee spawn the recordings show; Banish sends it away. It follows its owner and fights the NPC
 * its owner fights (or, with none, the NPC fighting its owner), never a player, Yama or the
 * Gemstone Crab (Wiki),
 * every 3 ticks (1.8 s) in the style the target is weakest to (the lowest of its melee, ranged and
 * magic defence rolls; a change of style shows the style's spotanim and turns it into that style's
 * imp), with an
 * attack roll of 45,000 against the target's defence roll for that style, hitting 3 up to 10 plus
 * 2 for each unique Zamorak item fed to the whistle (up to five, used on it unnoted; the Wiki's
 * list, by the items' own ids). Hits count as its owner's, as a thrall's do. The varbit
 * league_guardian_active runs the client's 30-minute buff timer against map_clock.
 *
 * Live dresses the cache's league_guardian in each style's body models and bas, server-only
 * columns; the cache's debug_thrall_imp_* NPCs carry exactly those looks, so the minion is the
 * melee imp, transformed to the style's (data/league-minion.json). Each style's attack,
 * projectile and change spotanim are as the Leagues VI recordings show other players' minions.
 * The pursuit is the Arceuus thralls' (core ArceuusThralls), with their reach: 1 tile in melee,
 * 6 at range (ours: the minion's reach is in no source).
 *
 * The whistle's Rules (its subops) set the cache's league_guardian_* varbits and the loot value
 * varp, saved and sent at login: Area of effect, Follow (off: the minion waits where it is between
 * fights, unless its owner goes too far), and Looting (items, noted, a minimum value). Check says
 * the time left. No recording of Rules or Check, so their lines are ours.
 *
 * Automatic looting (Wiki: "The minion will try to automatically loot items from creatures you kill ... A minimum
 * value threshold and whether or not these should be noted is configurable on the whistle"): while its minion is
 * out and the Looting items setting is on, each drop of the owner's kill worth at least the threshold (Grand
 * Exchange value of one) goes to the owner's inventory, noted when the noted setting is on and the item has a note,
 * as far as the inventory has room; the rest stays among the drops. Where the Wiki leaves it open the loot goes
 * to the inventory at once (ours: no source says where, or when).
 *
 * Not here, and why: the AoE in multicombat (no source gives its reach: the recordings show up to
 * five targets 0 to 7 tiles apart); its Rules setting is stored for it. Its other messages (no
 * recording of the whistle in use on a Demonic Pacts world; Grid Master's guardian lines name
 * another relic).
 */
const Common = require("./Common.LeagueRelics");
const Teleports = require("./Teleports.LeagueRelics");
const DATA = require("../data/league-minion.json");

const ITEMS_ATTRIBUTE = "league:minion-items";
/** The Rules' settings: each a varbit's 'disabled' flag (0 on), and the loot value. */
const AOE_DISABLED_ATTRIBUTE = "league:minion-aoe-disabled";
const FOLLOW_DISABLED_ATTRIBUTE = "league:minion-follow-disabled";
const ITEMS_DISABLED_ATTRIBUTE = "league:minion-pickup-items-disabled";
const NOTED_DISABLED_ATTRIBUTE = "league:minion-pickup-noted-disabled";
const PICKUP_VALUE_ATTRIBUTE = "league:minion-pickup-value";
const RULE_ATTRIBUTES = { aoe: AOE_DISABLED_ATTRIBUTE, follow: FOLLOW_DISABLED_ATTRIBUTE, items: ITEMS_DISABLED_ATTRIBUTE, noted: NOTED_DISABLED_ATTRIBUTE };
const TICKS_PER_MINUTE = 100;
const MELEE_REACH = 1;
const RANGED_REACH = 6;
const PURSUIT_ATTRIBUTE = "league:minion-pursuit";

let api;
let core;
let effect;
/** Each player's minion: { npc, ticksLeft, style, attackIn }. */
const minions = new Map();
const zamorakIds = new Set(Object.values(DATA.zamorakItems));

function active(player) {
  return Common.effectActive(player, effect);
}

function given(player) {
  const saved = player.getAttribute(ITEMS_ATTRIBUTE);
  return Array.isArray(saved) ? saved : [];
}

function maxHit(player) {
  return DATA.maxHit + DATA.maxHitPerItem * Math.min(DATA.maxItems, given(player).length);
}

function seq(name) {
  return core.CacheDefinitions.getSeqId(name);
}

function spotanim(name) {
  return core.CacheDefinitions.getSpotanimId(name);
}

function sendActive(player, on) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(DATA.activeVarbit), on ? 1 : 0);
}

function styleNpc(style) {
  return core.CacheDefinitions.getNpcId(DATA.styles[style].npc);
}

/** Takes on a style's look: that style's imp, and with `shown` the change spotanim. */
function setStyle(minion, style, shown) {
  const look = DATA.styles[style];
  minion.style = style;
  minion.npc.setNpcTransformationId(styleNpc(style));
  if (shown) minion.npc.performGraphic(new core.Graphic(spotanim(look.change), 0, 0));
}

/** Whether a Rules setting is on (its 'disabled' flag clear). */
function ruleOn(player, rule) {
  return player.getAttribute(RULE_ATTRIBUTES[rule]) !== 1;
}

function pickupValue(player) {
  return Number(player.getAttribute(PICKUP_VALUE_ATTRIBUTE) ?? 0) | 0;
}

/** The Rules' varbits and the loot value, as saved. */
function sendRules(player) {
  const { CacheDefinitions } = core;
  const sender = player.getPacketSender();
  for (const rule of Object.keys(RULE_ATTRIBUTES)) sender.sendVarbit(CacheDefinitions.getVarbitId(DATA.rules[rule].varbit), ruleOn(player, rule) ? 0 : 1);
  sender.sendConfig(CacheDefinitions.getVarpId(DATA.rules.looting.valueVarp), pickupValue(player));
}

/** Flips a Rules setting, with its line. */
function toggleRule(player, rule) {
  const on = !ruleOn(player, rule);
  player.setAttribute(RULE_ATTRIBUTES[rule], on ? 0 : 1);
  sendRules(player);
  player.sendMessage(on ? DATA.rules[rule].on : DATA.rules[rule].off);
}

/** The style the target is weakest to: the lowest of its defence rolls (melee: its weakest of stab, slash and crush). */
function weakestStyle(target) {
  const { AccuracyFormulasDpsCalc: Formulas, BonusManager } = core;
  const rolls = {
    melee: Math.min(...[BonusManager.ATTACK_STAB, BonusManager.ATTACK_SLASH, BonusManager.ATTACK_CRUSH].map((type) => Formulas.defenseMeleeRoll(target, type))),
    ranged: Formulas.defenseRangedRoll(target, "standard"),
    magic: Formulas.defenseMagicRoll(target),
  };
  return Object.entries(rolls).sort(([, a], [, b]) => a - b)[0][0];
}

function defenceRoll(target, style) {
  const { AccuracyFormulasDpsCalc: Formulas, BonusManager } = core;
  if (style === "ranged") return Formulas.defenseRangedRoll(target, "standard");
  if (style === "magic") return Formulas.defenseMagicRoll(target);
  return Math.min(...[BonusManager.ATTACK_STAB, BonusManager.ATTACK_SLASH, BonusManager.ATTACK_CRUSH].map((type) => Formulas.defenseMeleeRoll(target, type)));
}

/** OSRS's hit chance for an attack roll against a defence roll. */
function hitChance(attack, defence) {
  return attack > defence ? 1 - (defence + 2) / (2 * (attack + 1)) : attack / (2 * (defence + 1));
}

/** One attack at the target: the style's animation, projectile and a hit 3 to the max, landing as the projectile does. */
function attack(player, minion, target) {
  const look = DATA.styles[minion.style];
  const attackStyle = core.CombatType[minion.style.toUpperCase()];
  const npc = minion.npc;
  npc.performAnimation(new core.Animation(seq(look.attack)));
  if (look.projectile) {
    const shot = look.projectile;
    core.Projectile.createProjectile(npc, target, spotanim(shot.id), shot.delay, shot.end, shot.startHeight, shot.endHeight)
      .withAngle(shot.angle).sendProjectile();
  }
  const accurate = Math.random() < hitChance(DATA.attackRoll, defenceRoll(target, minion.style));
  const max = maxHit(player);
  const damage = accurate ? DATA.minHit + Math.floor(Math.random() * (max - DATA.minHit + 1)) : 0;
  const sameFight = target.getCombat().sameFight();
  const land = () => {
    if (!sameFight() || target.getHitpoints() <= 0) return;
    const hit = new core.HitDamage(damage, damage > 0 ? core.HitMask.RED : core.HitMask.BLUE).setSource(player)
      .setAttackStyle(attackStyle)
      .onApplied((dealt) => target.getCombat().addDamage(player, dealt));
    target.getCombat().getHitQueue().addPendingDamage([hit]);
    // A hit is an attack on it: refresh its combat stopwatch as an ordinary hit would.
    target.getCombat().getLastAttack().reset();
  };
  if (look.hitDelayTicks <= 1) land();
  else core.TaskManager.submit(new core.CountdownTask(npc, look.hitDelayTicks - 1, land));
}

/**
 * The NPC its owner fights, else the one fighting its owner (the owner's attacker), when the
 * minion may fight it too: only one the owner may attack now
 * (core's attack permission, which spends nothing). Combat keeps a refused target to retry it
 * (a second NPC clicked while another holds the owner in single combat), so the target alone
 * is no leave to hit it.
 */
function targetOf(player) {
  const combat = player.getCombat();
  const target = combat.getTarget() ?? combat.getAttacker?.() ?? null;
  if (!target?.isNpc?.() || !target.isRegistered?.() || target.isUntargetable?.() || target.getHitpoints() <= 0) return null;
  if (DATA.spared.includes(target.getDefinition?.()?.getName?.())) return null;
  if (core.CombatFactory.canAttackPermission(player, target) !== core.CanAttackResponse.CAN_ATTACK) return null;
  return target;
}

/** After its owner; with Follow off, it waits where it is unless its owner goes too far. */
function follow(minion, player) {
  const npc = minion.npc;
  if (!ruleOn(player, "follow") && npc.getLocation?.()?.getZ?.() === player.getLocation().getZ()
    && npc.calculateDistance(player) <= DATA.followLeash) {
    // A pursuit left over from a fight that ended is dropped too, as approach() does once in reach.
    if (npc.getFollowing() != null || npc.getAttribute(PURSUIT_ATTRIBUTE) != null) {
      npc.setFollowing(null);
      npc.getMovementQueue().reset();
      npc.setAttribute(PURSUIT_ATTRIBUTE, null);
    }
    return;
  }
  if (npc.getFollowing() === player) return;
  npc.getMovementQueue().reset();
  npc.setAttribute(PURSUIT_ATTRIBUTE, null);
  npc.setFollowing(player);
}

/** Into reach of the target as a thrall goes (core ArceuusThralls); true once it may attack. */
function approach(minion, target, reach = minion.style === "melee" ? MELEE_REACH : RANGED_REACH) {
  const { CombatRange, PathFinder } = core;
  const npc = minion.npc;
  if (npc.getInteractingMobile() !== target) npc.setMobileInteraction(target);
  if (CombatRange.overlapsEntities(npc, target)) {
    npc.setFollowing(null);
    npc.setAttribute(PURSUIT_ATTRIBUTE, null);
    npc.getMovementQueue().setPursuitCheckpoint(PathFinder.naiveEntityDestination(npc, target));
    return false;
  }
  if (npc.calculateDistance(target) > reach) {
    npc.setFollowing(null);
    const destination = CombatRange.rangedDestination(npc, target, reach);
    if (!npc.getAttribute(PURSUIT_ATTRIBUTE)?.equals?.(destination)) {
      PathFinder.calculateGroundItemRoute(npc, destination);
      npc.setAttribute(PURSUIT_ATTRIBUTE, destination);
    }
    return false;
  }
  if (npc.getFollowing() != null || npc.getAttribute(PURSUIT_ATTRIBUTE) != null) {
    npc.setFollowing(null);
    npc.getMovementQueue().reset();
    npc.setAttribute(PURSUIT_ATTRIBUTE, null);
  }
  return true;
}

/** A tick of the minion's life: away when time is up, else follow or fight. */
function tick(player, minion) {
  if (minions.get(player) !== minion) return false;
  if (!player.isRegistered?.() || --minion.ticksLeft <= 0 || !minion.npc.isRegistered?.()) {
    dismiss(player);
    return false;
  }
  if (minion.attackIn > 0) minion.attackIn--;
  const target = targetOf(player);
  if (!target) {
    follow(minion, player);
    return true;
  }
  const style = weakestStyle(target);
  if (style !== minion.style) setStyle(minion, style, true);
  if (!approach(minion, target) || minion.attackIn > 0) return true;
  attack(player, minion, target);
  minion.attackIn = DATA.attackTicks;
  return true;
}

/** The piles the minion is taking right now: `ground-items:reward` notes them when the Rules say so. */
const taking = new WeakSet();

/**
 * `npc-drops:placed`: the owner's minion takes the piles worth the threshold, through the ground pickup path so a
 * second looting bag and an Ironman's limits apply, and (noting off) the pickup hooks of the herb sack, gem bag and
 * seed box see it first, as for any pickup. Runs after
 * every `npc-drops:generated` listener, so only real kill drops are looted and a plugin that claims a drop (a
 * chest, a corpse, Hespori, sea creatures) keeps it. What does not fit stays on the floor. Plugins load in path
 * order, so the bonecrusher and ash sanctifier (plugins/items) have already taken their bones and ashes:
 * "prioritised over the minion looting" (Wiki).
 */
function loot({ player, items }) {
  if (!player || !Array.isArray(items) || !minions.has(player) || !active(player) || !ruleOn(player, "items")) return;
  const threshold = pickupValue(player);
  for (const pile of items) {
    const definition = core.ItemDefinition.forId(pile.getItem().getId());
    if (!definition || (definition.getGrandExchangeValue?.() ?? 0) < threshold) continue;
    taking.add(pile);
    try {
      // Not noting: the pickup hooks (gem bag, herb sack, seed box) get the pile first, as a Take offers it.
      const at = pile.getPosition();
      const event = { player, groundItem: pile, groundItemId: pile.getItem().getId(), clickType: 1,
        location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
      // Skipped only for a pile that really notes (as ItemOnGroundManager.rewardItem tests it), so a quest or random
      // event guard on an item with no note (the Heroes' fire feather) still applies. A refusal hook's side effect
      // (the feather's "Ouch!") also runs at range here, as on a Take: accepted.
      const noteId = definition.isNoted() ? -1 : definition.getNoteId();
      const notes = ruleOn(player, "noted") && noteId >= 0 && core.ItemDefinition.forId(noteId).isNoted();
      if (notes || !core.PluginManager.emitGroundItemPickup(event)) core.ItemOnGroundManager.transferToInventory(player, pile);
    } finally {
      taking.delete(pile);
    }
  }
}

/** The Rules' noted setting turns what the minion takes into notes (where a note exists). */
function noteTaken(request) {
  if (taking.has(request.groundItem) && ruleOn(request.player, "noted")) request.noted = true;
}

function dismiss(player) {
  const minion = minions.get(player);
  minions.delete(player);
  if (minion?.npc?.isRegistered?.()) api.removeNpc(minion.npc);
  if (player.isRegistered?.()) sendActive(player, false);
}

function summon(player) {
  dismiss(player);
  const here = player.getLocation();
  const npc = api.spawnNpc({ id: styleNpc("melee"), x: here.getX(), y: here.getY(), z: here.getZ(), owner: player, wanderRadius: 0 });
  if (!npc) return;
  // Summoned inside an instance (the Gauntlet, Vorkath), it is in the owner's instance.
  player.getPrivateArea()?.add(npc);
  npc.setPet(true);
  // Ours: a summon keeps passing NPCs and players, unlike a follower pet.
  npc.setFlag?.("movement:walk-through-entities");
  npc.setUntargetable(true);
  npc.setFollowing(player);
  const minion = { npc, ticksLeft: DATA.durationTicks, style: "melee", attackIn: 0 };
  minions.set(player, minion);
  setStyle(minion, "melee", false);
  npc.performAnimation(new core.Animation(seq(DATA.spawn.animation)));
  npc.performGraphic(new core.Graphic(spotanim(DATA.spawn.graphic), 0, 0));
  sendActive(player, true);
  schedule(player, minion);
}

/** The minion's tick, again each tick while it lives. */
function schedule(player, minion) {
  core.TaskManager.submit(new core.CountdownTask(minion.npc, 1, () => {
    if (tick(player, minion)) schedule(player, minion);
  }));
}

/** Check: the time left, or that none is summoned. */
function check(player) {
  const minion = minions.get(player);
  if (!minion) {
    player.sendMessage(DATA.check.none);
    return;
  }
  const minutes = Math.floor(minion.ticksLeft / TICKS_PER_MINUTE);
  player.sendMessage(minutes < 1 ? DATA.check.lastMinute : DATA.check.left.replace("{minutes}", minutes));
}

/** The Looting menu: items and noted on or off, and the minimum value. */
function looting(player) {
  const menu = DATA.rules.looting;
  const state = (rule) => (ruleOn(player, rule) ? menu.enabled : menu.disabled);
  api.sendMultiChatboxPrompt(player, menu.title,
    menu.items.replace("{state}", state("items")), () => toggleRule(player, "items"),
    menu.noted.replace("{state}", state("noted")), () => toggleRule(player, "noted"),
    menu.value.replace("{value}", pickupValue(player).toLocaleString("en-GB")), () => askValue(player));
}

function askValue(player) {
  player.setEnteredAmountAction({
    execute: (amount) => {
      const value = Math.floor(Number(amount));
      if (!Number.isSafeInteger(value) || value < 0) return;
      player.setAttribute(PICKUP_VALUE_ATTRIBUTE, value);
      sendRules(player);
      player.sendMessage(DATA.rules.looting.valueSet.replace("{value}", value.toLocaleString("en-GB")));
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(DATA.rules.looting.valuePrompt);
}

/** Rules: its submenu entry (the item's subops), Area of effect, Follow or Looting; a click with no entry lists the three. */
function rules(event) {
  const { player } = event;
  const picked = Teleports.subOption(event);
  if (picked === DATA.rules.aoe.subop) toggleRule(player, "aoe");
  else if (picked === DATA.rules.follow.subop) toggleRule(player, "follow");
  else if (picked === DATA.rules.looting.subop) looting(player);
  else {
    api.sendMultiChatboxPrompt(player, DATA.rules.title,
      DATA.rules.aoe.subop, () => toggleRule(player, "aoe"),
      DATA.rules.follow.subop, () => toggleRule(player, "follow"),
      DATA.rules.looting.subop, () => looting(player));
  }
}

function only(fn) {
  return (event) => {
    if (!active(event.player)) return false;
    event.handled = true;
    fn(event.player);
    return true;
  };
}

/** As `only`, for a handler that needs the whole click (its submenu entry). */
function onlyEvent(fn) {
  return (event) => {
    if (!active(event.player)) return false;
    event.handled = true;
    fn(event);
    return true;
  };
}

/** A unique Zamorak item used on the whistle, unnoted, while there is room under the five: taken. */
function feed(event) {
  const whistleId = core.ItemIdentifiers.MINION_WHISTLE;
  const other = event.usedItemId === whistleId ? event.usedWithItemId : event.usedWithItemId === whistleId ? event.usedItemId : -1;
  const slot = event.usedItemId === whistleId ? event.usedWithItemSlot : event.usedItemSlot;
  if (other < 0 || !active(event.player)) return;
  if (DATA.echoItems.includes(core.CacheDefinitions.getItem(other)?.name)) {
    // Wiki (Minion, Notes): offering an echo item makes the minion say so.
    event.handled = true;
    const npc = minions.get(event.player)?.npc;
    if (npc?.forceChat) npc.forceChat(DATA.echoRefusal);
    else event.player.sendMessage(DATA.echoRefusal);
    return;
  }
  if (!zamorakIds.has(other)) return;
  event.handled = true;
  const player = event.player;
  const items = given(player);
  if (items.includes(other) || items.length >= DATA.maxItems) return;
  if (player.getInventory().getItems()[slot]?.getId() !== other) return;
  player.getInventory().deleteAtSlot(slot, 1);
  player.setAttribute(ITEMS_ATTRIBUTE, [...items, other]);
}

function login({ player }) {
  if (Common.leagueOf(player) === null) return;
  sendActive(player, false);
  sendRules(player);
}

/** Wiki: the whistle may be taken into the Gauntlet. */
function gauntletKit({ player, carried }) {
  if (active(player)) Common.keepInGauntlet(player, carried, (item) => core.ItemDefinition.forId(item.id)?.getName?.() === DATA.whistle);
}

function logout({ player }) {
  dismiss(player);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  effect = Common.data.effects.minion;
  api.persistAttribute(ITEMS_ATTRIBUTE, null);
  api.persistAttribute(AOE_DISABLED_ATTRIBUTE, 0);
  api.persistAttribute(FOLLOW_DISABLED_ATTRIBUTE, 0);
  api.persistAttribute(ITEMS_DISABLED_ATTRIBUTE, 0);
  api.persistAttribute(NOTED_DISABLED_ATTRIBUTE, 0);
  api.persistAttribute(PICKUP_VALUE_ATTRIBUTE, 0);
  api.onItemAction(DATA.whistle, { Blow: only(summon), Banish: only(dismiss), Rules: onlyEvent(rules), Check: only(check) });
  api.onItemOnItem(feed);
  api.onCustomEvent("npc-drops:placed", loot);
  api.onCustomEvent("ground-items:reward", noteTaken);
  api.onCustomEvent("league:login", login);
  api.onPlayerLogout(logout);
  api.onCustomEvent("gauntlet:starting-kit", gauntletKit);
};

Object.assign(module.exports, {
  ITEMS_ATTRIBUTE, AOE_DISABLED_ATTRIBUTE, FOLLOW_DISABLED_ATTRIBUTE, ITEMS_DISABLED_ATTRIBUTE, NOTED_DISABLED_ATTRIBUTE, PICKUP_VALUE_ATTRIBUTE,
  minions, tick, loot, maxHit, weakestStyle, hitChance, summon, dismiss, ruleOn, defenceRoll, targetOf, follow, approach,
});
