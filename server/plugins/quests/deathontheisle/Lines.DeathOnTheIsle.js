"use strict";

/**
 * Death on the Isle's lines as three full runs on normal worlds send them: rsprox.net 1695, rsprox.com
 * f56c6e47712843e9a9e87cd26aec2db0 and 38f9b57f0467402589c594a3266f8584. They agree on every head they share, and on the words
 * but for five commas, where the two later runs are followed. A line none has keeps the transcript's words and the default head.
 */

/** speaker -> words -> the head's animation, and for an NPC the id its head is asked for by: the one placed on the map. */
const HEADS = require("../data/death-on-the-isle-chatheads.json");

/** The transcript's words -> the recorded ones. */
const WORDS = {
  "I'm sure I can also rustle up some payment to encourange you, if you have any reservations.":
    "I'm sure I can also rustle up some payment to encourage you, if you have any reservations.",
  "If you have her, why do you need me?": "If you have her, why did you need me?",
  "As for your part in all this, [player name], with this being a fancy party and all, I'm going to need a butler to help me fit in.":
    "As for your part in all this, [player name], with this being a fancy party and all, I happen to need a butler to help me fit in.",
  "I doubt they'll ever even realise. Anyway, I remember seeing some uniforms through a window on the way over here. They were in a villa to the north.":
    "I doubt they'll ever even realise. Anyway, I remember seeing some uniforms through a window on the way over here. They were in the villa to the north.",
  "Lucky indeed. It's almost like you were specifically looking for them?": "Lucky indeed... It's almost like you were specifically looking for them?",
  "You'll have to go in through the staff entrance, unfortunately. I can't be seen entering with the help.":
    "You'll have to go in through the staff entrance unfortunately. I can't be seen entering with the help.",
  "Oh, nilsal, to you. I wasn't expecting anyone else.": "Oh, nilsal to you. I wasn't expecting anyone else.",
  "I see you've  managed to find a uniform.": "I see you've managed to find a uniform.",
  "Do you have a preference? Wine, or something non- alcoholic?": "Do you have a preference? Wine, or something non-alcoholic?",
  "As a fellow actor, she had access to the secret passage into the wine cellar where Livius was having his pre- performance drink.":
    "As a fellow actor, she had access to the secret passage into the wine cellar where Livius was having his pre-performance drink.",
  // Without the commas in rsprox.net 1695 (revision 226), with them since.
  "Well then I guess it's time to fix that.": "Well, then I guess it's time to fix that.",
  "Right, well in that case, I'd better get to it. I'd like to have a look around down here. Hopefully I can find some sort of clue as to how Livius died.":
    "Right, well, in that case, I'd better get to it. I'd like to have a look around down here. Hopefully I can find some sort of clue as to how Livius died.",
  "Well I suppose that will have to be enough. You've not taken us down too many wrong paths today...":
    "Well, I suppose that will have to be enough. You've not taken us down too many wrong paths today...",
  "Well then we'll have to just speed things along a bit. I'm going out there!": "Well, then we'll have to just speed things along a bit. I'm going out there!",
  "Well that was a twist, wasn't it?": "Well, that was a twist, wasn't it?",
};
/** Lines the transcript gives to someone else. */
const SPEAKERS = { "Perfect! Let's get everyone upstairs!": "Hutza" };

const NAME = "[player name]";

/** For a line of the quest's page: its recorded words, then its recorded head. */
function asRecorded(api, event) {
  const { player, step, definition } = event;
  const own = typeof step?.player === "string";
  // The transcript's words: the player's name may be in the event's already.
  const written = own ? step.player : step?.text ?? step?.npc;
  const words = WORDS[written] ?? written;
  if (words !== written) event.text = words;
  if (SPEAKERS[words]) event.speakerName = SPEAKERS[words];
  const speaker = own ? "player" : event.speakerName ?? step?.speaker ?? definition?.getName?.();
  const recorded = HEADS[speaker]?.[words?.replace(/\s+/g, " ")];
  if (recorded === undefined) return;
  const [head, npcId] = own ? [recorded] : recorded;
  // Live has one animation per number of rows, which the name can change: a line with it is kept as its one-row head.
  const rows = words.includes(NAME)
    ? api.core.ChatTextLayout.wrap(words.replaceAll(NAME, player.getDisplayName())).length - 1 : 0;
  event.expression = head + rows;
  if (npcId !== undefined) event.speakerId = npcId;
}

module.exports = { asRecorded };
