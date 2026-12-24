"use strict";

// The event's own items: the letter, the three tagged presents, and which of them stay out of a bank (Wiki item pages).
const Progress = require("./Progress.ChangeOfClaus");
const Dialogue = require("./Dialogue.ChangeOfClaus");
const { letter } = require("./data/christmas-2026-scene.json");
const LETTER_LINES = 12;
/** Each present's tag, by the transcript's own message. */
const TAGS = Object.freeze({ xmas26_present_1: "wxX_Np", xmas26_present_2: "gcQzAW", xmas26_present_3: "KGI3Lk" });
const NOT_BANKABLE = Object.freeze([...Object.keys(TAGS), Progress.LETTER, Progress.DUST, "xmas26_chocchip_crunchies"]);
const REFUSAL = "A magical force prevents you from banking this item!";

/** The letter opens on the yellow scroll (messagescroll2). */
function readLetter(api, { player }) {
  const cache = api.core.CacheDefinitions, sender = player.getPacketSender();
  for (let index = 0; index < LETTER_LINES; index++) {
    sender.sendString(letter.lines[index - letter.firstLine + 1] ?? "", cache.getComponentId("messagescroll2:ms" + (index + 1)));
  }
  sender.sendInterface(cache.getInterfaceId("messagescroll2"));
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
