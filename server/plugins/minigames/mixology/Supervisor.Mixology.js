"use strict";

/**
 * Supervisor Lalo (multinpc 14099: 13920 with Talk-to until varbit 11336, then 13921 with
 * Talk-to and Rewards).
 *
 * - Talk-to plays the Wiki's "Transcript:Supervisor Lalo": the first-time variant until he has
 *   explained the lab, then the after-the-first-interaction one.
 * - Varbit 11336 (mm_met_supervisor) is set as his "Right, that covers the basics..." line
 *   shows, after the Continue on "Now, as you produce these potions..." (recordings 821, ticks
 *   130-131, and 1107, 7850-7851). The dumper takes that line and the next from
 *   the same recording, where the Wiki's transcript has a blank box.
 * - "Can I have some rewards?" and Rewards (op3) open his omnishop, Mixology Rewards.
 * - Using a machine before meeting him plays his "Hey! I haven't given you permission to do
 *   that!" (Shared.permitted).
 */

const Shared = require("./Shared.Mixology");
const RewardShop = require("./RewardShop.Mixology");

const VARIANT = {
  FIRST: "standard-dialogue-the-first-time-the-player-talks-to-supervisor-lalo",
  AFTER: "standard-dialogue-talking-to-supervisor-lalo-after-the-first-interaction",
};
/** "Transcript:Supervisor Lalo" steps, by id. */
const STEP = { OPEN_SHOP: "jXyMMt" };
/** The first-time line he meets the player on: the varbit goes out just before it (recordings 821, 1107). */
const MEETING_LINE = "Right, that covers the basics. You can head in and get started now if you want, but first I'd suggest we do a quick run through of the step-by-step process you'll need to follow.";
const SUPERVISOR_IDS = new Set([Shared.NPC.SUPERVISOR, Shared.NPC.SUPERVISOR_FIRST, Shared.NPC.SUPERVISOR_MET]);

function isSupervisor(npcId) {
  return SUPERVISOR_IDS.has(npcId);
}

function chooseVariant({ npcId, player }) {
  if (!isSupervisor(npcId)) return null;
  return Shared.get(player, Shared.VARBIT.MET_SUPERVISOR) === 1 ? VARIANT.AFTER : VARIANT.FIRST;
}

/** He has met the player once the meeting line shows. */
function meetingLine(request) {
  if (!isSupervisor(request.npcId) || request.text !== MEETING_LINE) return;
  const { player } = request;
  request.before = () => Shared.set(player, Shared.VARBIT.MET_SUPERVISOR, 1);
}

function openFromDialogue(request) {
  if (!isSupervisor(request.npcId) || request.stepId !== STEP.OPEN_SHOP) return;
  request.handled = true;
  request.end = true;
  const { player } = request;
  Shared.later(1, () => RewardShop.open(player));
}

function rewards({ player }) {
  RewardShop.open(player);
}

module.exports = function attachSupervisor(api) {
  api.onNpcInteraction(Shared.NPC.SUPERVISOR_NAME, { Rewards: rewards });
  api.onNpcDialogueVariant(chooseVariant);
  api.onCustomEvent("npc-dialogue:line", meetingLine);
  api.onCustomEvent("npc-dialogue:action", openFromDialogue);
};

Object.assign(module.exports, { meetingLine, MEETING_LINE, VARIANT });
