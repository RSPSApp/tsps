"use strict";

/**
 * The Final Dawn's two readable letters, opened as live sends them (rsprox leagues-vi 1162, rev 237).
 *
 * - The emissary scroll (vmq4_cult_manifest 30949), Read: note (291), Forebearer Janus's letter to Augur Metzli on its
 *   twelve lines (291:5-16) over background model 56546 (291:0) (t8375).
 * - The stone tablet from the skeleton (vmq4_moki_tablet 30952), Read: stoneplaque (748), Maria's letter to Barat on
 *   ms1-ms11 (748:3-13) over background model 44172 (748:1) (t10603).
 */

const NOTE = { INTERFACE: 291, BACKGROUND: 0, FIRST_LINE: 5, MODEL: 56546 };
const STONEPLAQUE = { INTERFACE: 748, BACKGROUND: 1, FIRST_LINE: 3, MODEL: 44172 };

const JANUS_LETTER = [
  "Augur Metzli,",
  "",
  "I'm pleased to confirm that I have been successful in",
  "acquiring a property in Fortis for use as a safe house.",
  "It is in a prime location, directly opposite the bank. To",
  "avoid any possible suspicion, I believe it best we keep the",
  "house occupied at all times. As such, I intend to move in",
  "myself as soon as possible.",
  "",
  "May Ralos and Ranul guide us,",
  "Forebearer Janus",
  "",
];

const MARIA_LETTER = [
  "Barat,",
  "",
  "I don't even really know how to write this. Mokhaiotl has fallen. We",
  "awoke something, deep beneath the archive. Now everything is lost.",
  "The Kuhu gave their lives for us. They bought us the time needed to",
  "escape the lower levels. I wish I'd visited you, but the work was so",
  "important. I guess now I'll never get the chance. Mokhaiotl may be",
  "gone, but we have to make sure something remains. Their last act was",
  "one of sacrifice. We have to honour them. We have to remember them.",
  "",
  "Maria",
];

function open(player, { INTERFACE, BACKGROUND, FIRST_LINE, MODEL }, lines) {
  const sender = player.getPacketSender();
  lines.forEach((text, index) => sender.sendString(text, (INTERFACE << 16) | (FIRST_LINE + index)));
  sender.sendInterfaceRawModel((INTERFACE << 16) | BACKGROUND, MODEL);
  sender.sendInterface(INTERFACE);
}

/** The emissary scroll's Read. */
function openJanusLetter(player) {
  open(player, NOTE, JANUS_LETTER);
}

/** The skeleton's stone tablet's Read. */
function openMariaTablet(player) {
  open(player, STONEPLAQUE, MARIA_LETTER);
}

module.exports = { openJanusLetter, openMariaTablet, NOTE, STONEPLAQUE, JANUS_LETTER, MARIA_LETTER };
