/**
 * The chat heads of Current Affairs' lines (data/heads.json: speaker -> words -> animation), from the recordings in
 * docs/quests/current-affairs/README.md. They count on the quest's pages only: "What?" or "Thank you!" is said with other
 * heads elsewhere. A line no recording shows keeps the default head.
 */
const HEADS = require("./data/heads.json");

const PLAYER_SPEAKER = "player";

module.exports = function createHeads(pages) {
  return function setHead(event) {
    const { step, playing, definition } = event;
    if (!pages.includes(playing?.page) || !step) return;
    const speaker = typeof step.player === "string" ? PLAYER_SPEAKER : step.speaker ?? definition?.getName?.();
    const words = step.player ?? step.npc ?? step.text;
    const head = HEADS[speaker]?.[String(words).replace(/\s+/g, " ").trim()];
    if (head !== undefined) event.expression = head;
  };
};
