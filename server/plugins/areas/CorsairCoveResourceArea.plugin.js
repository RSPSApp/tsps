"use strict";

/**
 * Haris's Corsair Cove Resource Area. Wiki (Corsair Cove Resource Area): "To unlock it, players
 * must first complete the quest Dragon Slayer I" and then "speak to Haris, who is found at the
 * entrance. After doing so, the area can be accessed by passing Haris above ground or through a
 * gate in the northern part of the Corsair Cove Dungeon."
 *
 * Wiki (Corsair Cove Dungeon), of the 15-Agility pillars: "Before the shortcut can be used, you must
 * speak to Haris to gain access."
 *
 * Talk-to plays his transcript (npc-dialogues.json, page "Haris"); this plugin answers its three
 * "Can I go in?" conditions. Permission is varbit corsair_cove_resource_entry (6076), set to 1 on the
 * tick "Amazing! A story well worth telling! ..." shows (rsprox 234/00795 tick 82; 230/00350 tick
 * 1327) and sent at login (234/00796, 233/00779, 224/01437 tick 0).
 *
 * Without it:
 * - The dungeon's pillars (ds2_ogre_corsair_dungeon_shortcut, 31809) into the area's mine refuse a
 *   player who has the quest with the mesbox "You have not yet proved yourself worthy enough to
 *   enter that area." (rsprox 230/00350 tick 1205, varbit 6076 still 0; the same pillar works at tick
 *   1353 after Haris). Only from the south end, crossing in: a player in the mine always has a way
 *   out (the mine side is unrecorded). Without the quest the shortcut's own Dragon Slayer I check answers.
 * - The caves between the area's surface and its mine, down (ds2_ogre_cave_entrance_2, 31766) and
 *   up (ds2_ogre_corsair_dungeon_exit_to_feldip, 31806), give the same mesbox (ours: unrecorded;
 *   RuneLite's transports mark 31766 with 6076=1). Down catches a player who is up there without it
 *   (the Map of alacrity lands beside the Feldip rocks).
 * - The Agility rocks up from the Feldip hunter area (ds2_corsair_shortcut_bottom, 31758) give the same
 *   mesbox to a player who has the quest. Wiki (Rocks (Corsair Cove Resource Area)): "You must talk to
 *   Haris to gain access to the resource area before you can use the shortcut." The box is ours: no
 *   recording climbs without permission (rsprox 230/00355's player has it). Without the quest the
 *   shortcut's own Dragon Slayer I check answers. The rocks down stay open, a way out.
 * - Walking north past Haris (the gap at x 2481-2483, y 2878-2879; rsprox 795 ticks 85-88 walk
 *   2481,2875 -> 2482,2881) turns the player back south with his transcript line for it,
 *   "Hey! I didn't say you could go in there!". How live stops the player is not recorded (no
 *   capture walks there without permission; the cache has no loc on varbit 6076), so the
 *   turn-back is ours.
 */

const QUEST = "Dragon Slayer I";
const HARIS = "corscurs_resource_guard";
const VARBIT = "corsair_cove_resource_entry";
const PERMISSION_ATTRIBUTE = "corsair-cove:resource-entry";
const CAVE = "ds2_ogre_corsair_dungeon_exit_to_feldip";
const CAVE_DOWN = "ds2_ogre_cave_entrance_2";
const PILLAR = "ds2_ogre_corsair_dungeon_shortcut";
const ROCKS_UP = "ds2_corsair_shortcut_bottom";
/** The pillar loc's y (1981,8996); its south end is the dungeon, its north end the mine. */
const PILLAR_Y = 8996;

const NO_QUEST = "If the player has not completed Dragon Slayer";
const NOT_ASKED = "If the player has completed Dragon Slayer but have not spoken to Haris yet";
const PERMITTED = "If the player has already obtained permission to enter area";
const GRANTED_LINE = "Amazing! A story well worth telling! Please Effendi, enter at your leisure.";
const STOPPED_LINE = "Hey! I didn't say you could go in there!";
const UNWORTHY = "You have not yet proved yourself worthy enough to enter that area.";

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

/** Granted as the line shows, not when the branch's chain is built (an Escape before it keeps nothing). */
function onLine(request) {
  if (request.npcId === harisId() && request.text === GRANTED_LINE) request.before = () => grant(request.player);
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

/** The ways in other than past Haris: the dungeon's pillars, the caves and the rocks up from the hunter area. */
function gateWaysIn(event) {
  const id = event.object?.getId?.() ?? event.objectId;
  const cache = core.CacheDefinitions;
  const pillar = id === cache.getLocId(PILLAR);
  const rocks = id === cache.getLocId(ROCKS_UP);
  if (!pillar && !rocks && id !== cache.getLocId(CAVE) && id !== cache.getLocId(CAVE_DOWN)) return;
  const { player } = event;
  if (permitted(player)) return;
  if ((pillar || rocks) && !questDone(player)) return;
  if (pillar && player.getLocation().getY() >= PILLAR_Y) return;
  event.handled = true;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.StatementDialogue(0, UNWORTHY))
    .add(new core.EndDialogue(1)));
}

module.exports = {
  name: "CorsairCoveResourceArea",
  description: "Haris's Corsair Cove Resource Area: entry after Dragon Slayer I and his permission, past him, over the dungeon's pillars or up the Feldip rocks.",
  members: false,
  _test: { PERMISSION_ATTRIBUTE, GAP, TURNED_BACK, STOPPED_LINE, UNWORTHY, GRANTED_LINE },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(PERMISSION_ATTRIBUTE, false);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:line", onLine);
    api.onPlayerLogin(restore);
    api.onZoneEnter(GAP, enterGap);
    api.onBeforeObjectInteraction(gateWaysIn);
  },
};
