"use strict";

/**
 * The code panel on the vault's metal doors in The Curse of Arrav (interface 903, coa_decoder_panel).
 *
 * RSProx capture 20261225T122747-4522a0d (rev 243), ticks 11054-11092:
 * - It opens as the main modal with script 7575 (coa_strip_highlight) 0. Without the decoder strips the four strips are
 *   hidden, behind "This all looks very confusing. You feel like you might be missing something here."
 * - Up and Down turn the dial (903:25, a model a digit) with synth 6650, 9 below 0; Enter writes the digit in the next
 *   of the four places with synth 6649 and leaves the dial where it is. Every press sends 7575 again.
 * - A tick after the right fourth digit: "You hear the door unlatching.", synth 7817, the panel closes and the code key
 *   is gone. The key read EHBI and the code was 6309.
 *
 * The code: the panel's own nine rows A-I of nine digits (903:12-20) and the hole in each strip, which shows one column.
 * The first letter's row is read through strip 1, and so on. Quest Helper's MetalDoorSolver has the same table, and it
 * gives the capture's 6309 for EHBI. The Wiki's one example does not agree: 9449 for DAFE, where both have 4994.
 *
 * The strips: the cache's script 7574 (coa_strip_position) puts strip 1-4 on row 1-9, or back at the side for 0, turns
 * its option from Select into Remove and back, and drops the highlight. No capture shows them used. That a selected strip
 * goes over the rows with Up and Down is from RuneScape's own version of the panel (RS3 Wiki: "you can use the arrows to
 * shift a strip into position"); dragging one is not supported.
 *
 * Nothing shows what a wrong code does. Elias says that more than two set off an alarm, but no source has its effect: a
 * wrong code stays up here until Back takes digits off it.
 */
const GROUP = 903;
const uid = (component) => (GROUP << 16) | component;
const COMPONENT = { UP: 21, DOWN: 22, ENTER: 23, BACK: 24, DIAL: 25, OUTPUT: 26, CLOSE: 32, STRIP: 44 };
const SCRIPT = { STRIP_POSITION: 7574, STRIP_HIGHLIGHT: 7575 };
/** The dial's models, 0-9. */
const DIGIT_MODELS = [50567, 50542, 50540, 50557, 50562, 50555, 50568, 50566, 50575, 50553];
const SOUND = { TURN: 6650, PRESS: 6649, UNLOCK: 7817 };
const PLACES = 4;
const EMPTY = "-";
const MESSAGES = {
  confusing: "This all looks very confusing. You feel like you might be missing something here.",
  unlocked: "You hear the door unlatching.",
};

/** The panel's digits, a row a letter (A-I), as interface 903 prints them. */
const ROWS = [
  [3, 7, 2, 9, 1, 6, 5, 4, 3],
  [6, 5, 4, 3, 2, 1, 9, 0, 4],
  [7, 2, 1, 8, 7, 6, 4, 3, 2],
  [9, 0, 7, 6, 5, 4, 3, 7, 1],
  [9, 4, 1, 3, 3, 6, 2, 4, 8],
  [6, 2, 3, 2, 4, 1, 6, 9, 7],
  [0, 2, 1, 3, 7, 2, 5, 6, 3],
  [9, 4, 6, 3, 8, 8, 0, 1, 9],
  [4, 9, 2, 3, 1, 0, 4, 9, 2],
];
/** The column each strip's hole shows, strips 1-4. */
const HOLES = [5, 3, 7, 1];

/** The door's code for the four letters on a code key. */
function doorCode(letters) {
  return [...letters].map((letter, strip) => ROWS[letter.charCodeAt(0) - 65][HOLES[strip]]);
}

module.exports = function registerVaultPanel(api, heist) {
  const { CountdownTask, ItemIdentifiers, TaskManager } = api.core;
  /** player -> { dial, digits, strips: each strip's row (0 at the side), selected: 1-4 or 0 }, while the panel is up. */
  const panels = new WeakMap();

  function open(player) {
    const sender = player.getPacketSender();
    const hasStrips = player.getInventory().contains(ItemIdentifiers.DECODER_STRIPS);
    const panel = { dial: 0, digits: [], strips: [0, 0, 0, 0], selected: 0, hasStrips, solved: false };
    if (!hasStrips) player.sendMessage(MESSAGES.confusing);
    sender.sendInterface(GROUP);
    panels.set(player, panel);
    highlight(player, panel);
    for (let strip = 0; strip < PLACES; strip++) sender.sendInterfaceDisplayState(uid(COMPONENT.STRIP + strip), !hasStrips);
  }

  function highlight(player, panel) {
    player.getPacketSender().sendClientScript(SCRIPT.STRIP_HIGHLIGHT, panel.selected);
  }

  function sound(player, id) {
    player.getPacketSender().sendSoundEffect(id, 1, 0, 255);
  }

  function press({ player, buttonId }) {
    const panel = panels.get(player);
    if (!panel || player.getInterfaceId() !== GROUP) return false;
    const component = buttonId & 0xffff;
    if (component === COMPONENT.CLOSE) {
      player.getPacketSender().sendInterfaceRemoval();
      return true;
    }
    if (panel.solved) return true;
    if (component >= COMPONENT.STRIP) selectStrip(player, panel, component - COMPONENT.STRIP + 1);
    else if (component === COMPONENT.UP || component === COMPONENT.DOWN) {
      if (panel.selected) shiftStrip(player, panel, component === COMPONENT.UP ? -1 : 1);
      else turnDial(player, panel, component === COMPONENT.UP ? 1 : -1);
    } else if (component === COMPONENT.ENTER) enterDigit(player, panel);
    else takeBack(player, panel);
    return true;
  }

  function selectStrip(player, panel, strip) {
    if (!panel.hasStrips) return;
    if (panel.selected === strip) panel.selected = 0;
    else if (panel.strips[strip - 1] && !panel.selected) {
      panel.strips[strip - 1] = 0; // its option is Remove
      player.getPacketSender().sendClientScript(SCRIPT.STRIP_POSITION, strip, 0);
    } else panel.selected = strip;
    highlight(player, panel);
  }

  function shiftStrip(player, panel, by) {
    const strip = panel.selected, rows = ROWS.length;
    const row = panel.strips[strip - 1];
    panel.strips[strip - 1] = row === 0 ? (by > 0 ? 1 : rows) : ((row - 1 + by + rows) % rows) + 1;
    player.getPacketSender().sendClientScript(SCRIPT.STRIP_POSITION, strip, panel.strips[strip - 1]);
    highlight(player, panel); // the script above drops it
  }

  function turnDial(player, panel, by) {
    panel.dial = (panel.dial + by + 10) % 10;
    highlight(player, panel);
    sound(player, SOUND.TURN);
    player.getPacketSender().sendInterfaceRawModel(uid(COMPONENT.DIAL), DIGIT_MODELS[panel.dial]);
  }

  function enterDigit(player, panel) {
    panel.selected = 0;
    highlight(player, panel);
    if (panel.digits.length >= PLACES) return;
    panel.digits.push(panel.dial);
    player.getPacketSender().sendString(String(panel.dial), uid(COMPONENT.OUTPUT + panel.digits.length - 1));
    sound(player, SOUND.PRESS);
    if (panel.digits.join("") !== doorCode(heist.code(player)).join("")) return;
    panel.solved = true;
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (player.isRegistered() === false) return;
      player.sendMessage(MESSAGES.unlocked);
      sound(player, SOUND.UNLOCK);
      heist.vaultUnlocked(player);
      if (panels.get(player) === panel && player.getInterfaceId() === GROUP) player.getPacketSender().sendInterfaceRemoval();
    }));
  }

  function takeBack(player, panel) {
    panel.selected = 0;
    highlight(player, panel);
    if (panel.digits.length === 0) return;
    panel.digits.pop();
    player.getPacketSender().sendString(EMPTY, uid(COMPONENT.OUTPUT + panel.digits.length));
    sound(player, SOUND.PRESS);
  }

  api.onInterfaceActionButton([COMPONENT.UP, COMPONENT.DOWN, COMPONENT.ENTER, COMPONENT.BACK, COMPONENT.CLOSE,
    ...[0, 1, 2, 3].map((strip) => COMPONENT.STRIP + strip)].map(uid), press);

  return { open };
};

module.exports._test = { doorCode, DIGIT_MODELS, COMPONENT, GROUP };
