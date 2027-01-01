"use strict";

/**
 * Hardcore Group Ironman's shared lives (Wiki, Group Ironman Mode: Hardcore; launch post).
 *
 * - A formed Hardcore group has one life per member it was formed with (Variants.form).
 * - A member's dangerous death costs one, and so does a death in an activity that is safe for
 *   others but not for Hardcore groups (hardcore/GroupDeaths, with the Hardcore Worlds). A member leaving or being
 *   removed costs one too (launch post).
 * - The members online are told how many are left. At none the group is a Group Ironman group:
 *   its members become Group Ironmen, those away at their next login (Variants.login).
 */

const Common = require("./Common.GroupIronman");
const Store = require("./Store.GroupIronman");
const GroupDeaths = require("../hardcore/GroupDeaths.Hardcore");

/** Takes a life from the record; at none the group loses Hardcore status. */
function loseLife(record, group, name, key) {
  record.lives = Math.max(0, record.lives - 1);
  Store.update(record);
  Common.tellGroup(group, key, { name, lives: record.lives, livesWord: record.lives === 1 ? "life" : "lives" });
  if (record.lives > 0) return;
  record.variant = "ranked";
  Store.update(record);
  for (const member of group.members) {
    const player = member.online ? Common.onlinePlayer(member.account) : null;
    if (player) Common.setMode(player, Common.modeOfVariant("ranked"));
  }
  Common.tellGroup(group, "hardcoreLost");
}

function hardcoreRecord(group) {
  const record = group?.ironman ? Store.get(group.id) : null;
  return record?.variant === "hardcore" && record.formed ? record : null;
}

/**
 * "player:died" { player, itemsLost, groupDangerous, area }: a member's dangerous or Hardcore-unsafe
 * death. Every death reaches it (`onPlayerDeath` stops at the first handler that takes the respawn, as most of the unsafe
 * areas do), with the area died in: by now the player may have been moved out of it. A logout that counts as a death is
 * told at the next login, as "player:died-away" { player, dangerous, groupDangerous, id }. The record keeps the `id` with
 * the life, as an older save of the character (a crash, a restored one) tells the same logout again.
 */
function death(event) {
  const { player, id } = event;
  if (Common.modeOf(player) !== Common.modeOfVariant("hardcore")) return;
  if (!GroupDeaths.counts(event)) return;
  const { group, account } = Common.groupOf(player);
  const record = hardcoreRecord(group);
  if (!record) return;
  if (id) {
    const settled = record.settledLogouts?.[account] ?? [];
    if (settled.includes(id)) return;
    record.settledLogouts = { ...record.settledLogouts, [account]: [...settled, id] };
  }
  loseLife(record, group, player.getDisplayName?.() ?? player.getUsername(), "lifeLost");
  Common.api.emitCustomEvent("persistence:save", { player, reason: "hardcore-death" });
}

/** "grouping:changed" "left" / "kicked": a member gone costs the group a life. */
function departed(event) {
  const record = hardcoreRecord(event.group);
  if (!record) return;
  const name = Common.onlinePlayer(event.target)?.getDisplayName?.() ?? event.targetName ?? Common.api.core.DisplayNames.nameOf(event.target);
  loseLife(record, event.group, name, "lifeLostLeaving");
}

/**
 * "ring-of-life:can-escape" { player, allowed }: the Ring of Life's effect (and the Defence and max
 * capes') works for a Hardcore Group Ironman in these minigames, where a death costs a life
 * (Update:Group Ironman Improvements, 2 March 2022). The Fight Cave and two of its quest replays, the Fragment of Seren's
 * and Galvek's, refuse no teleport and keep the effect from everyone else themselves (`hardcoreGroupOnly`); Glough's doesn't exist here.
 */
function ringOfLifeEscape(request) {
  if (Common.modeOf(request.player) !== Common.modeOfVariant("hardcore")) return;
  const area = request.player.getArea?.();
  if (area && Common.data.ringOfLifeAreas.plugins.includes(area.pluginName)) request.allowed = true;
}

module.exports = { loseLife, death, departed, ringOfLifeEscape };
