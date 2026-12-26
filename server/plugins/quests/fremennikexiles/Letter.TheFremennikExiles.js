/**
 * The unsealed letter (item 24256), read on the handwriting scroll
 * (`messagescroll_handwriting_2`, interface 95): every line component is written, blank or
 * not, then `toplevel_mainmodal_open` (2524, -1, -1) and the modal opens, as recorded at
 * tick 1484 (lines 24903-24917). The busy varbit (12393) goes to 1 while it is open and back
 * to 0 when it closes, as the recorded close at tick 1486 has it. The body and its wraps are
 * the recording's settext lines, which agree with Transcript:Unsealed letter.
 *
 * Reading it for the first time sets varbit 9461 (`letter_read`); reading it again opens it
 * again, as any scroll does. The quest plugin owns the varbit and the flag; this unit only
 * opens the scroll, like MessageScrolls.plugin.js opens its boards'.
 */

const INTERFACE_NAME = "messagescroll_handwriting_2";
const LINES = [
  "For years we have waited and at last, our time to",
  "rise has come. Soon, we will bring terror to the",
  "Fremennik Province. Go forth brothers and",
  "sisters. Go forth and wreak havoc amongst their",
  "people. Once they are distracted, we will tear",
  "down the walls that hold our king. We will finally",
  "free the Jormungand! The time is ours. They will",
  "be unprepared. Their ban on magic shall be their",
  "downfall. They have no champion to defend them",
  "this time. No V.",
  "",
  "- Bakuna.",
];
const SCRIPT_MAINMODAL_OPEN = 2524;
const BUSY_VARBIT = 12393;

/**
 * @param {object} api
 * @param {(player) => void} [onRead] what a read of the letter does (its first one sets the quest's flag)
 */
module.exports = function createLetter(api, onRead) {
  const { CacheDefinitions } = api.core;
  const reading = new WeakSet();

  function open(player) {
    const sender = player.getPacketSender();
    LINES.forEach((line, index) => {
      sender.sendString(line, CacheDefinitions.getComponentId(`${INTERFACE_NAME}:messagescroll${index + 1}_hw`));
    });
    sender.sendClientScript(SCRIPT_MAINMODAL_OPEN, -1, -1);
    sender.sendInterface(CacheDefinitions.getInterfaceId(INTERFACE_NAME));
    sender.sendVarbit(BUSY_VARBIT, 1);
    reading.add(player);
  }

  function closed({ player, interfaceId }) {
    if (interfaceId !== CacheDefinitions.getInterfaceId(INTERFACE_NAME) || !reading.delete(player)) return;
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  }

  function readItem(event) {
    open(event.player);
    onRead?.(event.player);
    return true;
  }

  api.onCustomEvent("interface:closed", closed);
  return { open, closed, readItem, LINES };
};
