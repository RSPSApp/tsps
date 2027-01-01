"use strict";

/**
 * Raid-wide rules and the objects every room shares: barriers, entries, exits, teleport
 * crystals and Osmumten's way back to the Nexus; safe deaths with team lives; points for
 * damage; and the invocations that change eating, drinking and prayer.
 */

const Shared = require("./Shared.TombsOfAmascut");
const Raid = require("./RaidState.TombsOfAmascut");
const CombatAchievements = require("./CombatAchievements.TombsOfAmascut");
const Retrieval = require("./Retrieval.TombsOfAmascut");
const Supplies = require("./Supplies.TombsOfAmascut");
const Potions = require("../../items/Potions.plugin");

/** TOA_DAMAGE_DONE and _TAKEN hold 16 bits (cache). */
const MAX_DAMAGE_VARBIT = 65535;
const ABANDON_TEXT = "You are about to <col=ad2800>abandon the raid</col>. If you do this, you <col=ad2800>will not</col> be able to return to your current run.";
/** The message box (229) the abandon warning is shown in. */
const MESSAGE_BOX = 229;
/** Players looking at the abandon warning, whose `busy` flag is up until it closes. */
const abandonBoxes = new WeakSet();

// Restoration that Dehydration forbids (wiki: "Players can no longer drink potions that restore health").
const DEHYDRATION_BLOCKED = ["Nectar", "Ambrosia", "Saradomin brew", "Guthix rest"];
/**
 * What On a Diet still allows of the things that ask as food. Its own text in the cache: "with the exception of potions
 * that restore health"; the Wiki names Saradomin brews (Changes, 26 August 2022: they "can now be consumed when the "On A
 * Diet" invocation is active"), and Guthix rest is not among them (Strategies: "it counts as food in TOA").
 */
const DIET_POTION = "Saradomin brew";

function raidRoom(player) {
  const raid = Raid.raidOf(player);
  if (!raid || !Shared.inTombs(player.getLocation())) return null;
  return raid.roomFor(player);
}

function isGhost(player) {
  const raid = Raid.raidOf(player);
  return !!raid && raid.member(player).ghost;
}

// ------------------------------------------------------------------ objects

function passBarrier(event) {
  if (!raidRoom(event.player) && (event.option === "Pass" || event.option === "Quick-Pass")) return followParty(event.player);
  const room = raidRoom(event.player);
  // Only the room barriers' Pass / Quick-Pass: Het's puzzle has "Barrier"s to Break too.
  if (!room || (event.option !== "Pass" && event.option !== "Quick-Pass")) return false;
  room.passBarrier(event.player, event.object, event.option !== "Pass");
  return true;
}

/**
 * Puzzle-room exits into the boss. The Nexus handles its own, and the Wardens' first room has none: the fight itself
 * moves the party on (toFinalPhase). A second click on the Nexus door during its fade arrives here as that room's.
 */
function useEntry(event) {
  const room = raidRoom(event.player);
  if (!room) return followParty(event.player);
  if (room.key === "MAIN_HALL") return false;
  if (!room.def.next) return false;
  if (room.def.bounds && !room.isCompleted()) {
    Shared.statement(event.player, "You can't proceed until the challenge is complete.");
    return true;
  }
  Raid.raidOf(event.player).advance(event.player, event.option !== "Enter");
  return true;
}

/**
 * The party moved on, which tears the old room down: whoever is still in it follows through its way
 * on, into the party's room. (Played over the MCP: the second player of a party was stuck.)
 */
function followParty(player) {
  const raid = Raid.raidOf(player);
  if (!raid?.room || !Shared.inTombs(player.getLocation()) || raid.roomFor(player)) return false;
  if (raid.member(player).ghost) return false;
  raid.enterRoom(player, raid.roomKey, { leaderOnly: false });
  return true;
}

function useExit(event) {
  const { player } = event;
  if (!Shared.inTombs(player.getLocation())) return false;
  if (recoverMissingRaid(event)) return true;
  if (isGhost(player)) {
    Shared.statement(player, "A mysterious force prevents you from doing that.");
    return true;
  }
  askAbandon(player);
  return true;
}

/**
 * The way out, in live's two steps (rev 243 capture, ticks 562 and 564): a message box with the
 * `<col=ad2800>` emphasis and its "Click here to continue", and then - on that click, not on the
 * same tick - the two-option menu. A multi prompt clears whatever dialogue chain it is opened over
 * (`MultiChatboxPrompt.showPrompt` resets the manager), so opening both at once leaves the player
 * looking at the menu with the "you will not be able to return" warning never shown and its
 * continue step dead. `busy` (12393) holds the player for the box, as live's does at 562; it is
 * released as the box closes by any route - its continue, which swaps it for the menu, or walking
 * away from it - where live releases it four ticks after the choice (570).
 */
function askAbandon(player) {
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = Shared.core();
  player.getPacketSender().sendVarbit(Shared.VARBIT.BUSY, 1);
  abandonBoxes.add(player);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, ABANDON_TEXT),
    new ActionDialogue(1, {
      execute: () => {
        Shared.options(player, "Abandon the raid?",
          "Yes, abandon the raid.", () => {
            const raid = Raid.raidOf(player);
            if (!raid) return;
            player.sendMessage("You abandon the raid and leave the Tombs of Amascut.");
            raid.leave(player, { teleport: true });
          },
          "No, I want to stay.", () => {});
      },
    }),
  ));
}

/** The warning box closed, continued or walked away from: `busy` comes down with it. */
function abandonBoxClosed({ player, interfaceId }) {
  if (interfaceId !== MESSAGE_BOX || !abandonBoxes.delete(player)) return;
  player.getPacketSender().sendVarbit(Shared.VARBIT.BUSY, 0);
}

/** Raid instances are not persisted across server restarts. */
function recoverMissingRaid({ player }) {
  if (Raid.raidOf(player)) return false;
  // Raid supplies never leave the tombs, even when the raid ended while the player was away.
  Raid.removeRaidItems(player);
  if (!Shared.inTombs(player.getLocation())) return false;
  player.setAttribute(Raid.ATTR_RAID, null);
  player.getPacketSender().closeSubInterface(Shared.OVERLAY_ATMOSPHERE_UID);
  player.getPacketSender().sendVarbit(Shared.VARBIT.PARTY_STATUS, 0);
  player.moveTo(Shared.loc(Shared.LOBBY_RETURN));
  player.sendMessage("Your previous raid is no longer available. You have been returned to the lobby.");
  return true;
}

/**
 * Logging in after a logout in a raid (Raid.onLogout): rejoin the party if it's still there and
 * has someone in it; otherwise the eject or wipe the Wiki describes.
 */
function loggedIn(event) {
  const { player } = event;
  Raid.tombsDeaths.delete(player);
  const noted = player.getAttribute(Raid.ATTR_LOGOUT);
  const raid = Raid.absentees.get(player.getUsername());
  // Somewhere else than they left the raid: they are no longer in it, and stay where they are.
  const away = Shared.api().displacedAttribute(player, Raid.ATTR_LOGOUT);
  if (raid && !away && raid.rejoin(player)) return;
  raid?.forget(player.getUsername());
  // Not back in the raid, so as for a wipe below.
  if (away?.death && away.attempts) Raid.diedAway(player, away);
  if (noted) {
    player.setAttribute(Raid.ATTR_LOGOUT, null);
    Raid.removeRaidItems(player);
    if (noted.encounter && noted.attempts && Retrieval.storeLost(player) > 0) player.sendMessage(Retrieval.RETRIEVED_LINE);
    else if (noted.crystal) player.sendMessage("Your escape crystal activates, and you find yourself outside the raid.");
    player.getPacketSender().closeSubInterface(Shared.OVERLAY_ATMOSPHERE_UID);
    player.getPacketSender().sendVarbit(Shared.VARBIT.PARTY_STATUS, 0);
    player.moveTo(Shared.loc(Shared.LOBBY_RETURN));
    // A wipe is a death; an eject (no death invocation, no encounter, an escape crystal) is safe.
    if (noted.death && noted.attempts) Raid.diedAway(player, noted);
    return;
  }
  recoverMissingRaid(event);
}

/** "player:bootstrap-complete" and "gameframe:ready" (Play on the welcome screen): a login's game window is up. */
function showRaidAfterLogin({ player }) {
  const raid = Raid.raidOf(player);
  if (raid && player.getArea?.() === raid.area) raid.showAfterLogin(player);
}

function useTeleportCrystal(event) {
  const room = raidRoom(event.player);
  // The Wardens' is the way to the burial chamber, also for those the party has left behind there.
  if (!room && Raid.raidOf(event.player)?.roomKey === "REWARD") return followParty(event.player);
  if (!room || !room.def.challenge) return false;
  if (room.def.next === "REWARD" && room.isCompleted()) {
    room.raid.advance(event.player, true);
    return true;
  }
  room.useTeleportCrystal(event.player, event.option !== "Use");
  return true;
}

function talkToOsmumten({ player }) {
  const raid = Raid.raidOf(player);
  if (!raid) return false;
  // The Wardens' Osmumten starts the fight instead (Wardens unit), and the vault's sees players out (Rewards).
  const room = raid.roomFor(player);
  if (room?.def.wardens || room?.key === "REWARD") return false;
  raid.returnToNexus(player);
  return true;
}

// ------------------------------------------------------------------ deaths

/**
 * Every death in the tombs is the raid's: it keeps the items until a failure takes them. So is a death
 * begun in the tombs, or under way as the raid let the member go (a failure, a teammate's abandon),
 * wherever it finishes: what a failure stored stays in the chest.
 */
function markTombsDeath({ player }) {
  if (Shared.inTombs(player.getLocation())) Raid.tombsDeaths.add(player);
}

/**
 * A death in the raid takes eight ticks from no hitpoints left to the respawn, one more than elsewhere, after the animation:
 * rsprox 3431 ticks 1299, 1302 and 1307 (revision 235, Grid Master). The seven of seven that took nine are of revision 227
 * (Leagues V: 554, 1753, 1759, 1762, 1852), where every death took a tick more. All eight have "You have died." with neither
 * "Oh dear, you are dead!" nor its jingle.
 */
const RESPAWN_DELAY_TICKS = 5;
/** What a death says elsewhere: for who is let go from the raid during the fall (ours). */
const DEATH_LINE = "Oh dear, you are dead!";
/** Those whose death began as the raid's, which says its own line. */
const unannounced = new WeakSet();

function fallInRaid(death) {
  const { player } = death;
  unannounced.delete(player);
  if (!Raid.raidOf(player) || !Shared.inTombs(player.getLocation())) return;
  death.respawnDelay = RESPAWN_DELAY_TICKS;
  death.announce = false;
  unannounced.add(player);
}

function isTombsDeath(player) {
  return Shared.inTombs(player.getLocation()) || Raid.tombsDeaths.has(player);
}

function keepItemsOnDeath(event) {
  if (isTombsDeath(event.player)) event.shouldDrop = false;
}

/** Wiki (Tombs of Amascut, Death mechanics): "always a dangerous death" for Hardcore Ironmen, whatever the invocations. */
function dangerousInTombs(death) {
  if (isTombsDeath(death.player)) death.dangerous = true;
}

function respawnInRaid(event) {
  if (takeRespawn(event.player)) event.handled = true;
}

/** The respawn of a death that is the tombs': into the raid, or the lobby for someone already out of it. */
function takeRespawn(player) {
  const raid = Raid.raidOf(player);
  const inTombs = Shared.inTombs(player.getLocation());
  const tombs = Raid.tombsDeaths.delete(player);
  if (raid && inTombs) {
    raid.onPlayerDied(player);
    Supplies.died(player);
    return true;
  }
  if (!tombs && !inTombs) return false;
  // Out of the raid already: up again in the lobby, with what they carry.
  if (unannounced.delete(player)) player.sendMessage(DEATH_LINE);
  Raid.removeRaidItems(player);
  player.moveTo(Shared.loc(Shared.LOBBY_RETURN));
  return true;
}

/**
 * A death that stopped on an error is still the raid's: a member is down as after any death (the wipe
 * check follows), not up and standing elsewhere, and the mark goes with it.
 */
function deathFailed(event) {
  // After the death hooks ran, the raid has had its death: only the mark goes.
  if (event.hooksRan) {
    Raid.tombsDeaths.delete(event.player);
    return;
  }
  if (takeRespawn(event.player)) event.handled = true;
}

// ------------------------------------------------------------------ combat

/**
 * Points for damage dealt to raid NPCs, and the Deadly/Quiet Prayers punishments.
 *
 * Each splat is credited as it lands, for the health it actually took: live's room counter is
 * exactly the damage that landed (8 of 8 rooms of one Expert capture), while an attack still in
 * flight can be cut by the room's own rules - Akkha's floors and immunity, the Wardens' filter,
 * Kephri's sleep, a boulder already doomed - and by the hits queued before it. Crediting the
 * attack when it is queued paid the roll in full: three hits in flight on 40 hitpoints each paid
 * up to 40, +1,489 points in one raid. The rooms cut `part.setDamage` in place, so the part this
 * observes is the one that lands.
 */
function trackDamage(event) {
  const { player, target, hit } = event;
  const npc = target?.isNpc?.() ? target : null;
  const room = npc?.__toaRoom;
  if (!room || room.destroyed) return;
  const raid = Raid.raidOf(player);
  if (!raid || room.raid !== raid) return;
  const style = styleOf(hit?.getCombatMethod?.());
  for (const part of hit?.getHits?.() ?? []) {
    part.onApplied?.((taken) => creditDamage(player, raid, room, npc, taken, style));
  }
}

/** One landed splat: the raid's counters, the NPC's damage tally and the room's points. */
function creditDamage(player, raid, room, npc, taken, style) {
  // A hit can land after the party has moved on, or after the room has completed and its points
  // are settled: neither is this room's damage any more.
  if (taken <= 0 || room.destroyed || room.isCompleted() || Raid.raidOf(player) !== raid) return;
  const points = room.pointsPerDamage(npc);
  const member = raid.member(player);
  const sender = player.getPacketSender();
  // The two damage counters are the NPCs' that earn points: live leaves the Wardens' core (0x)
  // and the rooms' props out of every room's counter (Wardens 4,224 of 5,280 shown).
  if (points > 0) {
    member.damageDone += taken;
    sender.sendVarbit(Shared.VARBIT.DAMAGE_DONE, Math.min(MAX_DAMAGE_VARBIT, member.damageDone));
    // The challenge's own counter beside the total on every hit, as live writes both (875 each a
    // raid); it restarts at 0 on each challenge start (Raid.startChallengeState).
    member.roomDamageDone += taken;
    sender.sendVarbit(Shared.VARBIT.DAMAGE_DONE_CURRENT, Math.min(MAX_DAMAGE_VARBIT, member.roomDamageDone));
  }
  if (style) raid.tally(player, style, taken);
  // Per NPC too: a boss's trophy goes to whoever dealt it the most.
  (npc.__toaDamageBy ??= new Map()).set(player, (npc.__toaDamageBy.get(player) ?? 0) + taken);
  raid.addPoints(player, taken * points);
}

/** Which raid summary title a hit's combat style counts towards. */
function styleOf(method) {
  const { CombatType } = Shared.core();
  const type = method?.type?.();
  if (type === CombatType.MELEE) return "meleeDamage";
  if (type === CombatType.RANGED) return "rangedDamage";
  if (type === CombatType.MAGIC) return "magicDamage";
  return null;
}

/** Scripted bosses fight on their room's timers, never through ordinary aggression. */
function blockScriptedNpcs(event) {
  if (event.attacker?.__toaScripted) event.allow = false;
}

function blockGhostAttacks(event) {
  if (event.attacker?.isPlayer?.() && isGhost(event.attacker)) event.allow = false;
  if (event.target?.isPlayer?.() && isGhost(event.target)) event.allow = false;
}

/**
 * "combat:damage-applied": damage taken (for the scoreboard), and Deadly Prayers draining a fifth of each of the raid's hits.
 *
 * Live's two counters go up by the hitpoints lost, whatever took them: 868 of 1,037 rises in 227/01753, 01757, 01844 and
 * 00554 match to the point, and the rest share their tick with food, a bite or regeneration. The drain is a fifth of the
 * splat, rounded down, also from what has no attacker: 47 costs 9 (01753 tick 6823), 25 costs 5 (6512), 50 costs 10 (2131).
 * Poison counts but drains nothing (its 6s every 30 ticks, 01753 ticks 4512 to 4632).
 */
function damageTaken({ target, hit }) {
  const player = target?.isPlayer?.() ? target : null;
  if (!player) return;
  const raid = Raid.raidOf(player);
  if (!raid?.roomFor(player)) return;
  const damage = hit.getHealthLost();
  const member = raid.member(player);
  member.damageTaken += damage;
  member.roomDamageTaken += damage;
  const sender = player.getPacketSender();
  sender.sendVarbit(Shared.VARBIT.DAMAGE_TAKEN, Math.min(MAX_DAMAGE_VARBIT, member.damageTaken));
  sender.sendVarbit(Shared.VARBIT.DAMAGE_TAKEN_CURRENT, Math.min(MAX_DAMAGE_VARBIT, member.roomDamageTaken));
  if ((hit.__toaRoom || hit.getSource?.()?.isNpc?.()) && raid.settings.isActive("DEADLY_PRAYERS")) {
    const { Skill } = Shared.core();
    player.getSkillManager().decreaseCurrentLevel(Skill.PRAYER, Math.floor(damage / 5), 0);
  }
}

// ------------------------------------------------------------------ restrictions

const itemName = (itemId) => Shared.core().ItemDefinition.forId(itemId)?.getName?.() ?? "";
const isDietPotion = (itemId) => itemName(itemId).startsWith(DIET_POTION);

function onADiet(event) {
  const raid = Raid.raidOf(event.player);
  if (!raid || !Shared.inTombs(event.player.getLocation())) return;
  if (isGhost(event.player)) {
    event.allow = false;
    return;
  }
  // Wiki: no food at all, honey locusts included (the spirit and the paths stop giving them). The
  // exceptions are Saradomin brews and Grid Master's corrupted shark (Wiki "Corrupted shark").
  if (raid.settings.isActive("ON_A_DIET") && event.itemId !== Shared.core().CacheDefinitions.getObjId("event_corrupted_shark")
    && !isDietPotion(event.itemId)) {
    event.player.sendMessage("You've been prevented from consuming food within the Tombs of Amascut.");
    event.allow = false;
    return;
  }
  // A brew counts once it is drunk (dietPotionDrunk): this is asked for a click that drinks nothing as well.
  if (!isDietPotion(event.itemId)) raid.tally(event.player, "foodEaten");
  noteConsumed(raid, event);
}

/** "potions:drunk": a dose of a brew counts as food for The Picky Eater and The Glutton (Summary unit). */
function dietPotionDrunk({ player, itemId }) {
  const raid = Raid.raidOf(player);
  if (raid && Shared.inTombs(player.getLocation()) && isDietPotion(itemId)) raid.tally(player, "foodEaten");
}

/** The phoenix necklace asks without eating: ghosts and On a Diet stop it, with no message or tally. */
function necklaceEligible(event) {
  const raid = Raid.raidOf(event.player);
  if (!raid || !Shared.inTombs(event.player.getLocation())) return;
  if (isGhost(event.player) || raid.settings.isActive("ON_A_DIET")) event.blocked = true;
}

/** Combat achievements: any food or potion fails one of the two supply tasks (captured). */
function noteConsumed(raid, event) {
  if (Supplies.doses(event.itemId)) CombatAchievements.suppliesFromSpirit(raid, event.player);
  else CombatAchievements.suppliesFromOutside(raid, event.player);
}

function dehydration(event) {
  const raid = Raid.raidOf(event.player);
  if (!raid || !Shared.inTombs(event.player.getLocation())) return;
  if (isGhost(event.player)) {
    event.allow = false;
    return;
  }
  if (raid.settings.isActive("DEHYDRATION")) {
    const name = itemName(event.itemId);
    if (DEHYDRATION_BLOCKED.some((prefix) => name.startsWith(prefix))) {
      event.player.sendMessage("You've been prevented from consuming potions within the Tombs of Amascut.");
      event.allow = false;
      return;
    }
  }
  // A drink that counts as food is asked about as food next, and can still be refused there (onADiet notes it).
  if (!Potions.doseOf(event.itemId)?.entry.potion.requiresFoodPermission) noteConsumed(raid, event);
}

/**
 * Overly Draining (Wiki): every special attack costs all the energy, 50% under liquid adrenaline.
 * The energy spent counts towards The Specialist. Adrenaline's own halving is here as well: a
 * cost, not a refund as it was, so a special that couldn't be afforded at full price can be.
 */
function specialCost(request) {
  const { player } = request;
  const raid = player?.isPlayer?.() ? Raid.raidOf(player) : null;
  if (!raid || !Shared.inTombs(player.getLocation())) return;
  const adrenaline = Supplies.hasAdrenaline(player);
  if (raid.settings.isActive("OVERLY_DRAINING")) request.cost = adrenaline ? 50 : 100;
  else if (adrenaline) request.cost = Math.floor(request.cost / 2);
  if (request.phase === "drain") raid.tally(player, "specialEnergy", request.cost);
}

/** Wiki: the standard book's utility spells don't work here, Telekinetic Grab excepted. */
function standardUtilitySpells(event) {
  const { player } = event;
  if (!Raid.raidOf(player) || !Shared.inTombs(player.getLocation())) return;
  if (player.getSpellbook() !== Shared.core().MagicSpellbook.NORMAL || event.spellName === "Telekinetic Grab") return;
  event.handled = true;
  player.sendMessage("You can't cast that within the Tombs of Amascut.");
}

function ghostsCantTeleport(event) {
  if (isGhost(event.player)) {
    Shared.statement(event.player, "A mysterious force prevents you from doing that.");
    event.allow = false;
  }
}

/** Tumeken's shadow asks: its passive is stronger inside the tombs. */
function answerInTombs(query) {
  if (query?.player && Shared.inTombs(query.player.getLocation())) query.inside = true;
}

/**
 * Cache script 2735: Normal uses 2048, Entry uses 2941 and Expert uses 2942.
 */
function collectionLogCount(request) {
  if (request?.category !== "Tombs of Amascut") return;
  const counts = Raid.killCounts(request.player);
  request.count = counts.normal;
  request.extraCounts = [counts.entry, counts.expert];
}

function ghostsCantEquip(event) {
  if (isGhost(event.player)) event.allow = false;
}

module.exports = function registerTombsRaid(api) {
  module.exports.followParty = followParty;
  Shared.bind(api);
  api.persistAttribute(Raid.ATTR_LOGOUT, undefined, { boundToPlace: true });
  api.onPlayerLogin(loggedIn);
  api.onCustomEvent("player:bootstrap-complete", showRaidAfterLogin);
  api.onCustomEvent("gameframe:ready", showRaidAfterLogin);
  api.onCustomEvent("combat-special:cost", specialCost);
  api.onCustomEvent("collection-log:category-count", collectionLogCount);
  api.onCustomEvent("npc-drops:roll", Raid.suppressBossTableDrops);
  api.onCustomEvent("interface:closed", abandonBoxClosed);
  Shared.onObject(api, "Barrier", passBarrier);
  Shared.onObject(api, "Entry", useEntry);
  Shared.onObject(api, "Exit", useExit);
  Shared.onObject(api, "Teleport crystal", useTeleportCrystal);
  api.onNpcInteraction("Osmumten", { "Talk-to": talkToOsmumten, Proceed: talkToOsmumten });
  api.onShouldDropItemsOnDeath(keepItemsOnDeath);
  api.onCustomEvent("player:death-dangerous", dangerousInTombs);
  api.onPlayerBeforeDeath(fallInRaid);
  api.onPlayerDeath(respawnInRaid);
  api.onCustomEvent("player:dying", markTombsDeath);
  // Every death is heard here once it is over, whichever hook took its respawn: the mark goes with it.
  api.onCustomEvent("player:died", ({ player }) => Raid.tombsDeaths.delete(player));
  api.onCustomEvent("player:death-failed", deathFailed);
  // A mark outlives no session: a logout waits for the death it belongs to.
  api.onPlayerLogout(({ player }) => Raid.tombsDeaths.delete(player));
  api.onPlayerDealtDamage(trackDamage);
  api.onCustomEvent("combat:damage-applied", damageTaken);
  Raid.onRaidArea("canAttack", blockScriptedNpcs);
  Raid.onRaidArea("canAttack", blockGhostAttacks);
  api.onSpellCast(standardUtilitySpells);
  api.onCanEat(onADiet);
  api.onCustomEvent("phoenix-necklace:eligible", necklaceEligible);
  api.onCanDrink(dehydration);
  api.onCustomEvent("potions:drunk", dietPotionDrunk);
  Raid.onRaidArea("canTeleport", ghostsCantTeleport);
  api.onCanEquip(ghostsCantEquip);
  api.onCanUnequip(ghostsCantEquip);
  api.onCustomEvent("toa:in-tombs", answerInTombs);
};

Object.assign(module.exports, { collectionLogCount, onADiet });
