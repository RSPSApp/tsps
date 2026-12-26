"use strict";

/**
 * Arrav at Zemouregal's Fort and the door behind him (The Curse of Arrav).
 *
 * Recorded (a rev 243 recording, ticks 10434-10467):
 * - Arrav is the cache's coa_arrav_fort (12105), which shows only at coa 32. After the last line he casts his master's
 *   teleport, seen by the player alone, and three ticks later the varbit goes to 34 and he is gone.
 * - The door to the tapestry lets the player through and shuts two ticks later (PASS_THROUGH_GATES in Doors.plugin.js).
 *
 * Wiki transcript: "If the player attempts to open the eastern door without speaking to Arrav", he says "You..." and the
 * talk starts from there.
 */

const PAGE = "The Curse of Arrav";
const ARRAV_TALK = "fort-invasion-talking-to-arrav-in-the-fort";
const DOOR_LINE_CONDITION = "xAKtDX"; // holds the "You..." of an attempt at the door
const ARRAV_TOLD = "arrav-told"; // ours: the step after his last line
const ARRAV = 14129; // coa_arrav_vis, what coa_arrav_fort shows
const ARRAV_FORT = 12105; // coa_arrav_fort
const DOOR = "mah3_door_to_tapestry";
const DOOR_X = 2859; // the first tile behind it

const STAGE_AT_FORT = 30;
const STAGE_ARRAV_MET = 32;

const CALLED_AWAY = { animation: 714, animationDelay: 18, spotanim: 3018, height: 124, spotanimDelay: 19, sound: 200, soundDelay: 18 };
const GONE_AFTER = 3;

/** `quest` as in Tunnels.CurseOfArrav.js. */
module.exports = function registerFort(api, quest) {
  const { Animation, CacheDefinitions, CountdownTask, Graphic, TaskManager, World } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  const doorId = CacheDefinitions.getLocId(DOOR);

  function arrav() {
    return [...World.getNpcs()].find((npc) => npc?.getId() === ARRAV_FORT) ?? null;
  }

  function talk(player, npc, atDoor) {
    startTranscript(api, player, ARRAV, PAGE, ARRAV_TALK, (steps) => {
      const door = steps.find((step) => step.id === DOOR_LINE_CONDITION);
      const said = steps.filter((step) => step !== door);
      return [...(atDoor ? door.steps.slice(0, 1) : []), ...said, { type: "action", id: ARRAV_TOLD }];
    }, npc);
  }

  function talkToArrav({ player, npc, npcId }) {
    if (npcId !== ARRAV && npcId !== ARRAV_FORT) return false;
    // The quest goes on once he has told it all: whoever leaves early can ask him again.
    if (quest.active(player) && quest.stage(player) === STAGE_AT_FORT) talk(player, npc, false);
    return true;
  }

  function calledAway({ player, stepId }) {
    if (stepId !== ARRAV_TOLD || quest.stage(player) !== STAGE_AT_FORT) return;
    const npc = arrav();
    const sender = player.getPacketSender();
    if (npc) {
      sender.sendNpcAnimationSpecific(npc, new Animation(CALLED_AWAY.animation, CALLED_AWAY.animationDelay));
      sender.sendNpcSpotAnimationSpecific(npc, Graphic.atHeight(CALLED_AWAY.spotanim, CALLED_AWAY.height, CALLED_AWAY.spotanimDelay));
    }
    sender.sendSound(CALLED_AWAY.sound, 255, CALLED_AWAY.soundDelay);
    const movement = player.getMovementQueue();
    const hold = movement.reset().setBlockMovement(true).getBlockMovementGeneration();
    TaskManager.submit(new CountdownTask(player, GONE_AFTER, () => {
      if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
      if (player.isRegistered()) quest.advance(player, STAGE_ARRAV_MET);
    }));
  }

  function doorToggle(request) {
    const { player, objectId } = request;
    if (request.handled || objectId !== doorId || !player) return;
    if (!quest.active(player) || quest.stage(player) !== STAGE_AT_FORT || player.getLocation().getX() >= DOOR_X) return;
    request.handled = true;
    talk(player, arrav(), true);
  }

  api.onNpcInteraction("Arrav", { "Talk-to": talkToArrav });
  api.onCustomEvent("npc-dialogue:action", calledAway);
  api.onCustomEvent("door:toggle", doorToggle);
};
