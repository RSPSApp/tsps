"use strict";

/**
 * A newcomer: a Group Ironman on The Node who has never been to the mainland and whose group isn't
 * formed. The Node's portal keeps them until they form a group or choose another game mode
 * (Update:Group Ironman: "You'll need to choose between the other game modes before being teleported to the
 * mainland."), so every other way off the islands does too:
 *
 * - a teleport whose destination is off The Node is refused ("teleport:can-start"), and a death there
 *   respawns there ("player:respawn"), as does the way out of Death's Office after a first death
 *   ("deaths-office:exit");
 * - as a group exists once its leader has confirmed it (Wiki: Creating or joining a group), nothing passes to or
 *   from them by trade, nor to them from a member's drop or the group storage, and no member puts
 *   anything in that storage (ours: the line that says so).
 *
 * Tutorial Island marks them as it sends them to The Node (NEWCOMER_ATTRIBUTE), and the mainland ends it. Anyone
 * without the mark, an account from before it included, comes and goes as a Group Ironman.
 */

const Common = require("./Common.GroupIronman");
const Store = require("./Store.GroupIronman");
const Variants = require("./Variants.GroupIronman");
const Recruiting = require("./Recruiting.GroupIronman");

/** Came to The Node from Tutorial Island and hasn't been to the mainland since. */
const NEWCOMER_ATTRIBUTE = "group-ironman:newcomer";
/** Died on The Node as a newcomer: Death's Office, where a first death leads, is on the way back. Until they are back. */
const DIED_ATTRIBUTE = "group-ironman:died-on-node";
const MESSAGE = Object.freeze({
  // Ours: live's lines for these aren't recorded.
  NO_GROUP: "Form a group before you leave The Node, or choose another game mode at its portal.",
  NOT_FORMED: "Your group hasn't been formed yet. Its leader forms it with Confirm on the group tab; to go without it, leave it first.",
  SHARE: "You can't do that until your group has been formed.",
});

function inFormedGroup(player) {
  const { group } = Common.groupOf(player);
  return Boolean(group && Store.get(group.id)?.formed);
}

/** Whether they have to form a group, or choose another mode, before they go to the mainland. */
function mustForm(player) {
  return Common.isGroupIronman(player) && player.getAttribute(NEWCOMER_ATTRIBUTE) === true && !Variants.isExperienced(player) && !inFormedGroup(player);
}

function isNewcomer(player) {
  return (Recruiting.inNode(player.getLocation()) || player.getAttribute(DIED_ATTRIBUTE) === true) && mustForm(player);
}

/** Tutorial Island sends them to The Node. */
function arrived(player) {
  player.setAttribute(NEWCOMER_ATTRIBUTE, true);
}

/** They go to the mainland, or set out for The Node from there. */
function onMainland(player) {
  for (const mark of [NEWCOMER_ATTRIBUTE, DIED_ATTRIBUTE]) if (player.getAttribute(mark) === true) player.setAttribute(mark, false);
}

function fromMainland(player) {
  if (!Recruiting.inNode(player.getLocation())) onMainland(player);
}

/** "teleport:can-start" { player, destination, allow }. */
function canTeleport(event) {
  const { player, destination } = event;
  if (event.allow === false || !player || Recruiting.inNode(destination)) return;
  if (!isNewcomer(player)) return onMainland(player);
  event.allow = false;
  player.getPacketSender().sendMessage(Common.groupOf(player).group ? MESSAGE.NOT_FORMED : MESSAGE.NO_GROUP);
}

/** "player:death-announce" { player }: before anything moves them (Death's Office does so ahead of "player:died"). */
function died({ player }) {
  if (isNewcomer(player)) player.setAttribute(DIED_ATTRIBUTE, true);
}

/** "deaths-office:left" { player } too: they are back. */
function backFromDeath(player) {
  if (player.getAttribute(DIED_ATTRIBUTE) === true) player.setAttribute(DIED_ATTRIBUTE, false);
}

/** "deaths-office:exit" { player, destination }: where its portal leads. */
function officeExit(request, arrival) {
  if (isNewcomer(request.player)) request.destination = new Common.api.core.Location(arrival.x, arrival.y, arrival.z);
}

/** "player:respawn" { player, handled }: on The Node, at its portal. */
function respawn(event, arrival) {
  if (event.handled || !isNewcomer(event.player)) return;
  event.handled = true;
  event.player.moveTo(new Common.api.core.Location(arrival.x, arrival.y, arrival.z));
  backFromDeath(event.player);
}

function groupMates(player, other) {
  const query = { player, other, same: false, ironman: false };
  Common.api.emitCustomEvent("grouping:same-group", query);
  return query.same && query.ironman;
}

/** Between members of a group still forming, with a newcomer on either side. Anyone else is the Ironman plugin's to refuse. */
function tradeRefused({ player, target }) {
  if (!player || !target || !(isNewcomer(player) || isNewcomer(target)) || !groupMates(player, target)) return false;
  player.getPacketSender().sendMessage(MESSAGE.SHARE);
  return true;
}

function canTrade(event) {
  if (event.allow !== false && tradeRefused(event)) event.allow = false;
}

function tradeRequest(event) {
  if (!event.handled && tradeRefused(event)) event.handled = true;
}

function takeRefused({ player, groundItem }) {
  const owner = groundItem?.getOwner?.();
  if (!owner || owner.toLowerCase() === player.getUsername().toLowerCase()) return false;
  if (!isNewcomer(player) || !groupMates(player, owner)) return false;
  player.getPacketSender().sendMessage(MESSAGE.SHARE);
  return true;
}

function pickup(event) {
  if (!event.handled && takeRefused(event)) event.handled = true;
}

/** "magic:can-telekinetic-grab" and "ground-item:can-store" { player, groundItem, allow }. */
function canTake(event) {
  if (event.allow !== false && takeRefused(event)) event.allow = false;
}

/** "group-storage:can-withdraw" { player, allowed, reason }: at Save. A group's only member takes out what is theirs. */
function canWithdraw(request) {
  if (request.allowed === false || !isNewcomer(request.player)) return;
  if (Common.groupOf(request.player).group?.members.length === 1) return;
  request.allowed = false;
  request.reason = MESSAGE.SHARE;
}

/**
 * "group-storage:can-deposit" { player, allowed, reason }, at Save: nobody's while a newcomer is in the group, as a
 * group can't end while its storage holds anything, which would keep them in it.
 */
function canDeposit(request) {
  if (request.allowed === false) return;
  const members = Common.groupOf(request.player).group?.members ?? [];
  if (!members.some((member) => { const online = Common.onlinePlayer(member.account); return online && isNewcomer(online); })) return;
  request.allowed = false;
  request.reason = MESSAGE.SHARE;
}

module.exports = {
  NEWCOMER_ATTRIBUTE, DIED_ATTRIBUTE, MESSAGE, inFormedGroup, mustForm, isNewcomer, arrived, onMainland, fromMainland,
  canTeleport, died, backFromDeath, officeExit,
  respawn, canTrade, tradeRequest, pickup, canTake, canWithdraw, canDeposit,
};
