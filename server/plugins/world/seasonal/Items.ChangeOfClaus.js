"use strict";

// The event's own items: the letter, the three tagged presents, and which of them stay out of a bank (Wiki item pages).
const Progress = require("./Progress.ChangeOfClaus");
const Dialogue = require("./Dialogue.ChangeOfClaus");
const MessageScrolls = require("../../objects/MessageScrolls.plugin");
const { letter } = require("./data/christmas-2026-scene.json");
/** Each present's tag, by the transcript's own message. */
const TAGS = Object.freeze({ xmas26_present_1: "wxX_Np", xmas26_present_2: "gcQzAW", xmas26_present_3: "KGI3Lk" });
const NOT_BANKABLE = Object.freeze([...Object.keys(TAGS), Progress.LETTER, Progress.DUST, "xmas26_chocchip_crunchies"]);
const REFUSAL = "A magical force prevents you from banking this item!";

/** The letter opens on the plain message scroll, its text from the fourth line on (video three, 2:00). */
function readLetter(api, { player }) {
  MessageScrolls.open(api.core, player, [...Array(letter.firstLine - 1).fill(""), ...letter.lines]);
}
function readTag(api, { player, itemId }) {
  const symbol = Object.keys(TAGS).find(name => Progress.itemId(api, name) === itemId);
  if (!symbol) return false;
  player.sendMessage(Dialogue.messageText(TAGS[symbol]));
}
function refuseBank(api, event) {
  const itemId = event.item?.getId?.();
  if (!NOT_BANKABLE.some(symbol => Progress.itemId(api, symbol) === itemId)) return;
  event.allow = false;
  if (!event.quiet) event.player.sendMessage(REFUSAL);
}

module.exports = { NOT_BANKABLE, readLetter, readTag, refuseBank };
