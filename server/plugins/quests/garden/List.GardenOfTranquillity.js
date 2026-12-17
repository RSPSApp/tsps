/**
 * The Queen's List (item 6479), Read: interface 132 `garden_list` in the main modal, eleven lines
 * in blue with their arrows hidden (capture ticks 179, 1783, 6857). A line is struck through once
 * its plant is in the palace garden or its statue is on the plinth. The capture shows only the
 * all-blue and all-struck states; where a line strikes in between is this rule, not a recording.
 */
const GROUP = 132; // garden_list
const MAINMODAL_OPEN_SCRIPT = 2524; // toplevel_mainmodal_open
const OPEN = "<col=000080>";
const DONE = "<str>";

/** The lines in order, each with the key of the palace patch or statue that strikes it. */
const LINES = Object.freeze([
  ["delphinium", "Delphiniums (see Elstan near Falador)"],
  ["pink_orchid", "Pink orchids (see Lyra near Port Phasmatys)"],
  ["yellow_orchid", "Yellow orchids (see Lyra near Port Phasmatys)"],
  ["snowdrop", "Snowdrops (see Kragen near Ardougne)"],
  ["vine", "Burthorpe Vine (see Bernald in Burthorpe)"],
  ["white_rose", "White rosebush (go to Edgeville Monastery)"],
  ["pink_rose", "Pink rosebush (go to Edgeville Monastery)"],
  ["red_rose", "Red rosebush (go to Edgeville Monastery)"],
  ["white_tree", "A White Tree (see Dantaera in Catherby)."],
  ["saradomin", "A statue of Saradomin from Falador."],
  ["king", "A statue of a king from outside Lumbridge Castle."],
]);

/** Child of line n (1-11) and of its arrow (12, 15, ... 42). */
const lineChild = (index) => index + 1;
const arrowChild = (index) => 12 + index * 3;

/** `isDone(player, key)` answers whether a line is struck. */
module.exports = function createList(api, { isDone }) {
  function read(player) {
    const sender = player.getPacketSender();
    LINES.forEach(([key, text], index) => {
      sender.sendString(`${isDone(player, key) ? DONE : OPEN}${text}`, (GROUP << 16) | lineChild(index));
      sender.sendInterfaceDisplayState((GROUP << 16) | arrowChild(index), true);
    });
    sender.sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1]);
    sender.sendInterface(GROUP);
  }

  api.onItemAction("List", { Read: ({ player }) => read(player) });

  return { read, LINES, GROUP };
};
