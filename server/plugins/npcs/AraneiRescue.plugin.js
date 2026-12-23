"use strict";
/**
 * The Aranei scout under attack in Sotfa Forest, whose rescue has the scouts take the player across Vampyrium
 * (docs/aranei-scouts.md; the trips themselves are routes in data/ferries.json).
 *
 * After The Blood Moon Rises, on the path between the Apsul Hunting Ground and the Ruined Village, three Sanguidae attack
 * a scout. Once the player has killed all three he says "Thank you.", and he can be talked to. No recording shows it: the
 * place, the three Sanguidae and the words are the OSRS Wiki's, the NPCs and varbits the cache's.
 *
 * Ours: each player has their own scout and Sanguidae, there while they are near; leaving, dying or logging out before the
 * last kill starts it over. The last kill, not the talk, counts as the rescue. The scout goes when the talk with him ends.
 */
const { getRegisteredQuests, startTranscript } = require("../quests/QuestRuntime");

const QUEST = "the_blood_moon_rises";
const PAGE = "Aranei scout";
const SCOUT = { id: 15755, x: 2658, y: 7792 }; // vampyrium_aranei_forest_guide_bully
const SANGUIDAE = 15756; // castle_drakan_sanguidae_aranei_bully
const SANGUIDAE_TILES = [[2657, 7792], [2659, 7792], [2658, 7793]];
/** As the other Sanguidae attack (a recording of revision 239). */
const ATTACK_ANIM = 14162;
const ATTACK_TICKS = 3;
const NEAR = 15;
const ZONE = { minX: SCOUT.x - NEAR, maxX: SCOUT.x + NEAR, minY: SCOUT.y - NEAR, maxY: SCOUT.y + NEAR, levels: [0] };

const SAVED_VARBIT = "vampyrium_traversal_aranei_saved"; // 15446: shows the two guides
const THANKED_VARBIT = "vampyrium_traversal_aranei_saved_talked_after"; // 15447
const SAVED = "aranei-scout:saved", THANKED = "aranei-scout:thanked";
/** The Sangvesti guide's first talk, which thanks the player for the rescue. */
const FIRST_TALK = "talking-to-the-scout-in-sangvesti-initial-dialogue";

let api = null;
/** player -> { scout, sanguidae: Set, talked } */
const rescues = new Map();

function sendState(player) {
  const { CacheDefinitions } = api.core;
  for (const [varbit, key] of [[SAVED_VARBIT, SAVED], [THANKED_VARBIT, THANKED]]) {
    player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(varbit), player.getAttribute(key) ? 1 : 0);
  }
}

function mark(player, key) {
  if (player.getAttribute(key)) return;
  player.setAttribute(key, true);
  sendState(player);
}

function questDone(player) {
  return getRegisteredQuests().findLast((quest) => quest.key === QUEST)?.isComplete(player) === true;
}

function begin({ player }) {
  if (rescues.has(player) || player.getAttribute(SAVED) || !questDone(player)) return;
  const spawn = (id, x, y) => api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
  const scout = spawn(SCOUT.id, SCOUT.x, SCOUT.y);
  const rescue = { scout, sanguidae: new Set(SANGUIDAE_TILES.map(([x, y]) => spawn(SANGUIDAE, x, y))), talked: false };
  rescues.set(player, rescue);
  for (const npc of rescue.sanguidae) npc.setPositionToFace(scout.getLocation());
  watch(player, rescue);
}

function end({ player }) {
  const rescue = rescues.get(player);
  if (!rescue) return;
  rescues.delete(player);
  for (const npc of [rescue.scout, ...rescue.sanguidae]) api.removeNpc(npc);
}

/** The Sanguidae's attacks on the scout while the player isn't fighting them, and his leaving after the talk. */
function watch(player, rescue) {
  const { Animation, Task, TaskManager } = api.core;
  let ticks = 0;
  const task = new Task(1, rescue, false);
  task.execute = () => {
    if (rescues.get(player) !== rescue) return void task.stop();
    if (rescue.talked && !player.getDialogueManager().isActive()) return void end({ player });
    if (++ticks % ATTACK_TICKS !== 0) return;
    for (const npc of rescue.sanguidae) {
      if (npc.getHitpoints() <= 0 || npc.getCombat().getTarget()) continue;
      npc.setPositionToFace(rescue.scout.getLocation());
      npc.performAnimation(new Animation(ATTACK_ANIM));
    }
  };
  TaskManager.submit(task);
}

function killed({ npc }) {
  if (npc?.getId?.() !== SANGUIDAE) return;
  const player = npc.getOwner?.();
  const rescue = rescues.get(player);
  if (!rescue?.sanguidae.delete(npc) || rescue.sanguidae.size > 0) return;
  mark(player, SAVED);
  rescue.scout.forceChat("Thank you."); // Transcript:Aranei scout, "After killing the Sanguidae"
}

function talk(event) {
  const { player, npc, clickType } = event;
  const rescue = rescues.get(player);
  if (!rescue || npc !== rescue.scout || clickType !== 1) return;
  event.handled = true;
  // The Wiki has no line for him while they attack.
  if (rescue.sanguidae.size > 0) return;
  rescue.talked = startTranscript(api, player, SCOUT.id, PAGE, "talking-to-the-scout-after-killing-the-sanguidae", null, npc);
}

module.exports = {
  name: "AraneiRescue",
  description: "The Aranei scout attacked by three Sanguidae in Sotfa Forest; saving him unlocks the scouts' trips across Vampyrium.",
  members: true,
  _test: { rescues, SCOUT, SANGUIDAE, SAVED, THANKED },
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(SAVED);
    api.persistAttribute(THANKED);
    api.onPlayerLogin(({ player }) => sendState(player));
    api.onZoneEnter(ZONE, begin);
    api.onZoneExit(ZONE, end);
    api.onPlayerLogout(end);
    api.onCustomEvent("player:death-began", end);
    api.onNpcDeath(killed);
    api.onNpcInteraction(talk);
    api.onCustomEvent("npc-dialogue:line", (event) => {
      if (event.playing?.page === PAGE && event.playing.variant === FIRST_TALK) mark(event.player, THANKED);
    });
  },
};
