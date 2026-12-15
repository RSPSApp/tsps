"use strict";

/**
 * Haris's Corsair Cove Resource Area. Wiki (Corsair Cove Resource Area): "To unlock it, players
 * must first complete the quest Dragon Slayer I" and then "speak to Haris, who is found at the
 * entrance. After doing so, the area can be accessed by passing Haris above ground or through a
 * gate in the northern part of the Corsair Cove Dungeon."
 *
 * Talk-to plays his transcript (npc-dialogues.json, page "Haris"); this plugin answers its three
 * "Can I go in?" conditions. Permission is varbit corsair_cove_resource_entry (6076), set to 1 on the
 * tick of "Amazing! A story well worth telling! ..." (rsprox 234/00795 tick 82, 230/00350) and sent
 * at login (234/00796, 233/00779, 224/01437 tick 0).
 *
 * Without it:
 * - Walking north past Haris (the gap at x 2481-2483, y 2878-2879; rsprox 795 ticks 85-88 walk
 *   2481,2875 -> 2482,2881) turns the player back south with his transcript line for it,
 *   "Hey! I didn't say you could go in there!". How live stops the player is not recorded
 *   (every capture has permission; the cache has no loc on varbit 6076), so the turn-back is ours.
 * - The dungeon's exit up to the area (ds2_ogre_corsair_dungeon_exit_to_feldip, 31806) refuses,
 *   with the transcript's own line without the quest, else ours. The mine below stays open on foot
 *   from the dungeon (rsprox 233/00779 ticks 86-97, 230/00350 ticks 1347-1362).
 * The Agility rocks from the Feldip hunter area keep their own Dragon Slayer I requirement
 * (agility-shortcuts.json); nothing says they need Haris too.
 */

const QUEST = "Dragon Slayer I";
const HARIS = "corscurs_resource_guard";
const VARBIT = "corsair_cove_resource_entry";
const PERMISSION_ATTRIBUTE = "corsair-cove:resource-entry";
const CAVE = "ds2_ogre_corsair_dungeon_exit_to_feldip";

const NO_QUEST = "If the player has not completed Dragon Slayer";
const NOT_ASKED = "If the player has completed Dragon Slayer but have not spoken to Haris yet";
const PERMITTED = "If the player has already obtained permission to enter area";
const GRANTED_LINE = "Amazing! A story well worth telling! Please Effendi, enter at your leisure.";
const STOPPED_LINE = "Hey! I didn't say you could go in there!";
const CAVE_NO_QUEST = "To gain entrance to the resource area, you must first complete the quest 'Dragon Slayer'.";
/** Ours. */
const CAVE_NOT_ASKED = "You need Haris's permission to enter the resource area.";

/** The gap north of Haris: two rows, so a running player (two tiles a tick) always ends a tick in it. */
const GAP = { minX: 2480, maxX: 2484, minY: 2878, maxY: 2879, levels: [0] };
/** South of the gap, beside Haris (2480,2875); rsprox 795 tick 86 walks through it. */
const TURNED_BACK = { x: 2481, y: 2877, z: 0 };

let api = null;
let core = null;

const questDone = (player) => {
  const request = { player, name: QUEST, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
};
const permitted = (player) => player.getAttribute(PERMISSION_ATTRIBUTE) === true;
const harisId = () => core.CacheDefinitions.getNpcId(HARIS);

function answerCondition({ player, npcId, text }) {
  if (npcId !== harisId() || typeof text !== "string") return null;
  const condition = text.trim().replace(/:$/, "");
  if (condition === NO_QUEST) return !questDone(player);
  if (condition === NOT_ASKED) return questDone(player) && !permitted(player);
  if (condition === PERMITTED) return permitted(player);
  return null;
}

function grant(player) {
  player.setAttribute(PERMISSION_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(VARBIT), 1);
}

function onLine({ player, npcId, text }) {
  if (npcId === harisId() && text === GRANTED_LINE) grant(player);
}

function restore({ player }) {
  if (permitted(player)) player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(VARBIT), 1);
}

/** Heading in: the walk ends at or past the gap's south edge (leaving the area ends south of it). */
function headingIn(player) {
  const destination = player.getMovementQueue().getDestination?.();
  return !destination || destination.getY() >= GAP.minY;
}

function enterGap({ player }) {
  if (permitted(player) || !headingIn(player)) return;
  player.getMovementQueue().reset();
  player.moveTo(new core.Location(TURNED_BACK.x, TURNED_BACK.y, TURNED_BACK.z));
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.NpcDialogue(0, harisId(), STOPPED_LINE))
    .add(new core.EndDialogue(1)));
}

function gateCave(event) {
  if ((event.object?.getId?.() ?? event.objectId) !== core.CacheDefinitions.getLocId(CAVE)) return;
  const { player } = event;
  if (permitted(player)) return;
  event.handled = true;
  player.sendMessage(questDone(player) ? CAVE_NOT_ASKED : CAVE_NO_QUEST);
}

module.exports = {
  name: "CorsairCoveResourceArea",
  description: "Haris's Corsair Cove Resource Area: entry after Dragon Slayer I and his permission, past him or up from the dungeon.",
  members: false,
  _test: { PERMISSION_ATTRIBUTE, GAP, TURNED_BACK, STOPPED_LINE, CAVE_NO_QUEST, CAVE_NOT_ASKED, GRANTED_LINE },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(PERMISSION_ATTRIBUTE, false);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:line", onLine);
    api.onPlayerLogin(restore);
    api.onZoneEnter(GAP, enterGap);
    api.onBeforeObjectInteraction(gateCave);
  },
};
