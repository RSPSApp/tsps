/**
 * Whose head speaks in Another Slice of H.A.M.'s talks, and with which animation, where the shared table
 * (data/chathead-animations.json) has none or cannot tell. The public recordings are rsprox.com 70d75f90 and f46dc501; the
 * other values here are the shared table's own, of the quest's private recording (docs/quests/another-slice-of-ham/README.md).
 *
 * The world's NPCs are the quest's multi-form ones, and live sends those ids as the heads (70d75f90 t502, t872, t1209;
 * f46dc501 t1755, t1761). In the scenes it is the actors' own (Stage.AnotherSliceOfHAM.js).
 */
const ALVIJAR_ID = 6282;
const SCENE_ZANIK_ID = 6284; // at the dig
const FOLLOWER_ZANIK_ID = 5147;
const OLDAK_ID = 11398;
const SPEAKERS = { "Ambassador Alvijar": ALVIJAR_ID, Oldak: OLDAK_ID, "Sergeant Mossfists": 6278, "Sergeant Slimetoes": 6279 };
/** She answers there for herself, and beside Tegdak. */
const AT_THE_DIG = new Set([5182, 5184]);

/** Lines of one speaker, as the transcript has them -> animation. */
const LINES = {
  "Ur-tag": { "Splendid! The path to the train tunnel is in the south-west of the city.": 568 }, // t498, f46dc501 t423
  Sigmund: {
    "When the cave goblins find that the dwarven train has killed their hero, there will be war between them! Saradomin's chosen children can watch as two vile underground races wipe each another out!": 570, // f46dc501 t1615
  },
};
/**
 * Lines with the player's name in them -> the first of the animation's four, for one row of text: a name can take the line
 * to one row more, and its head goes along (70d75f90 t1116 588, f46dc501 t1076 589).
 */
const NAMED_LINES = {
  "Ur-tag": {
    "[player name], do you have any experience with archaeology?": 554,
    "[player name], Zanik has told me about your exploits. It seems that all the Dorgeshuun owe you our lives once again.": 567,
  },
  "Goblin scribe": { "Ah, hello Zanik, hello [player name]. How is the dig going?": 588 },
  Zanik: {
    "Sure thing! Come on, [player name], let's go talk to the scribe!": 567,
    "[player name] helped us to finish the dig! Look what [he/she] dug up!": 567,
    "Quick, [player name]! Shoot him while I have him distracted!": 596,
    "Help, [player name]! What should I say?": 596,
    "The shots came from the top of that tower, [player name]! Can you see anything?": 596,
  },
};
/** The sergeants' "You [player name]?" is answered calmly (f46dc501 t1758); the shared table has another quest's "Yes.". */
const ANSWER_TO_SERGEANTS = 588;

module.exports = function createSliceHeads(api) {
  const { ChatTextLayout } = api.core;

  function speakerOf({ npcId, step }) {
    if (step.speaker !== "Zanik") return SPEAKERS[step.speaker];
    return AT_THE_DIG.has(npcId) && !step.text.startsWith("Sure thing!") ? SCENE_ZANIK_ID : FOLLOWER_ZANIK_ID;
  }

  /** For a line of the quest's page outside its scenes; `sergeants`: whether it is their talk. */
  function setSpeaker(event) {
    if (event.speakerId === undefined && typeof event.step.speaker === "string") event.speakerId = speakerOf(event);
  }

  function setAnimation(event, sergeants) {
    const { step, player } = event;
    if (sergeants && step.player === "Yes.") event.expression = ANSWER_TO_SERGEANTS;
    const known = LINES[step.speaker]?.[step.text];
    if (known !== undefined) event.expression = known;
    const first = NAMED_LINES[step.speaker]?.[step.text];
    // Recorded with "he" alone.
    if (first === undefined || (step.text.includes("[he/she]") && !player.getAppearance().isMale())) return;
    const rows = ChatTextLayout.wrap(event.text.replace("[he/she]", "he").replaceAll("[player name]", player.getDisplayName())).length;
    event.expression = first + Math.min(rows, ChatTextLayout.LINES_PER_PAGE) - 1;
  }

  return { SPEAKERS, setSpeaker, setAnimation };
};
