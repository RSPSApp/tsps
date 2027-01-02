/**
 * Transcript conditions about the talk itself: whether the player has met this NPC before, and whether they have picked
 * another option in this talk. Unanswered, the first meeting plays every time, and both endings ("No, thanks." and
 * "I'd better get going.") are offered side by side.
 *
 * A meeting is saved the first time its condition is asked, and holds for the rest of that talk, so the branch for a
 * second meeting doesn't follow the one for the first.
 */
const MET_ATTRIBUTE = "talk-memory:met";

const FIRST = true, AGAIN = false, EITHER = null;
/** Page -> step id -> whether its branch is for a first meeting. Each page here is one meeting. */
const MEETINGS = {
  "Konar quo Maten": { FKxesz: FIRST, "7zQf-Q": AGAIN },
  // Every later "Hello there, [player name]." follows by itself (the page's "Otherwise:").
  "Reldo": { IW_KZD: FIRST },
  "Servant (ScapeRune)": { Nj1GAF: FIRST, uERkiL: AGAIN, "77MMJU": FIRST, "P-Sg4-": AGAIN },
  // Her question about Camorra, not the talk: it is only asked once that option is picked.
  "Imerominia": { Ag0ELH: FIRST, C0mffW: AGAIN },
  // His first talk "continues" into the Hueycoatl part, which the export keeps inside the branch for later talks.
  "Worker (The Windbreaker)": { A2fUW4: FIRST, Ep03nQ: EITHER },
  "Zahur": { QrZNu3: FIRST, eHgdEA: AGAIN },
};

/** Page -> the greeting of a branch for EITHER that only a later talk has. */
const LATER_GREETINGS = {
  "Worker (The Windbreaker)": [
    "Hello again. Still on break?",
    "I am. Dealing with the Hueycoatl is hard work, and it's not like you humans care enough to contribute much.",
  ],
};

const another = (picked) => picked.size > 0;
const none = (picked) => picked.size === 0;
/** Page -> option id -> whether it is offered after these picks (option texts) in the same talk. */
const OFFERS = {
  "Aeonisig Raispher": { "5zqb23": another, eXOMpc: none },
  "Callio": { R18gI2: another, "tFaB-7": none },
  "Dakh'thoulan Aegis": { Nc1G1t: another },
  "Dunstan": { TmJfzQ: another },
  "Father Aereck": { lHju5O: another, BMkvmv: none },
  "Golrie": { UeoHWi: (picked) => picked.has("I managed to find that device.") },
  "Rantz": { "2QC8-b": another },
};

/** The talk being played -> whether it is a first meeting, and the options picked in it. */
const firstMeetings = new WeakMap();
const picks = new WeakMap();

function isFirstMeeting(player, playing) {
  if (!firstMeetings.has(playing)) {
    const met = player.getAttribute(MET_ATTRIBUTE) ?? {};
    firstMeetings.set(playing, met[playing.page] !== true);
    player.setAttribute(MET_ATTRIBUTE, { ...met, [playing.page]: true });
  }
  return firstMeetings.get(playing);
}

const answersOf = (table, playing, stepId) => {
  const steps = Object.hasOwn(table, playing.page ?? "") ? table[playing.page] : null;
  return steps && Object.hasOwn(steps, stepId ?? "") ? steps[stepId] : undefined;
};

function answer({ player, playing, stepId }) {
  if (!player || !playing) return null;
  const forFirst = answersOf(MEETINGS, playing, stepId);
  if (forFirst !== undefined) return isFirstMeeting(player, playing) === forFirst || forFirst === EITHER;
  return answersOf(OFFERS, playing, stepId)?.(picks.get(playing) ?? new Set()) ?? null;
}

function onLine(event) {
  const { player, playing, text } = event;
  const greetings = player && playing && Object.hasOwn(LATER_GREETINGS, playing.page ?? "") ? LATER_GREETINGS[playing.page] : null;
  if (greetings?.includes(text) && isFirstMeeting(player, playing)) event.skip = true;
}

function onChoice({ playing, option }) {
  if (!playing || !Object.hasOwn(OFFERS, playing.page ?? "")) return;
  picks.set(playing, (picks.get(playing) ?? new Set()).add(option));
}

module.exports = {
  name: "TalkMemory",
  description: "NPCs who greet a stranger differently remember having met the player, and a talk's endings follow what was picked in it.",
  register(api) {
    api.persistAttribute(MET_ATTRIBUTE, {});
    api.onNpcDialogueCondition(answer);
    api.onCustomEvent("npc-dialogue:line", onLine);
    api.onCustomEvent("npc-dialogue:choice", onChoice);
  },
};
