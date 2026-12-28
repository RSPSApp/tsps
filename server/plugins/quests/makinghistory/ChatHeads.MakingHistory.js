"use strict";

/**
 * How live shows the lines of the quest's talks: the chat animation of each, by speaker and words (data/chatheads.json; a
 * line no public recording has keeps the default), and the head of the ghosts and of King Lathas, which is their multinpc's.
 * Recordings: docs/quests/making-history/README.md.
 */
const CHATHEADS = require("./data/chatheads.json");
const PLAYER = "player";
/** makinghistory_droalak_multi, makinghistory_melina_multi and the throne room's King Lathas, by the name each speaks under. */
const MULTINPCS = { Droalak: 6128, Melina: 6127 };
const KING_LATHAS = "King Lathas", THRONE_ROOM_KING = 9228;
/** The Wiki's spelling of Droalak in "wooo wooo". */
const DROKLAK = "Droklak";
/** Jorral's line before the tour, which live breaks after its first sentence; the Wiki's dump joins the two. */
const TOUR_LINE = "That's what I like to hear. Let me tell you about the outpost...";
const TOUR_LINE_ROWS = "That's what I like to hear.<br>Let me tell you about the outpost...";

/** `event`: an "npc-dialogue:line" of one of the quest's talks. */
module.exports = function setHead(event) {
  const { step, definition, npc } = event;
  const words = step.player ?? step.text ?? step.npc;
  const speaker = typeof step.player === "string" ? PLAYER : step.speaker === DROKLAK ? "Droalak" : step.speaker ?? definition?.getName?.();
  event.expression = CHATHEADS[speaker]?.[words] ?? event.expression;
  if (words === TOUR_LINE) event.text = TOUR_LINE_ROWS;
  const head = MULTINPCS[speaker] ?? (speaker === KING_LATHAS && npc?.getId?.() === THRONE_ROOM_KING ? THRONE_ROOM_KING : undefined);
  if (head === undefined) return;
  event.speakerId = head;
  event.speakerName = speaker;
};
