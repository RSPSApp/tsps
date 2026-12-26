/**
 * The Blood Moon Rises: the chatbox boxes Castle Drakan, the Sangvesti hunt and the Paterdomus library answer clicks
 * with. Live shows a click's line in a box, never as plain chat: a messagebox (229) when no item is involved, an
 * objectbox (193) beside the item taken, used or found, an objectbox_double (11) when one item turns up another
 * (rsprox 239/04288 lines 71000-145000, other-submissions/Blood_moon_rises_p1.txt), and a graphicbox (633) with the
 * symbol of a banner, shield or brazier in Lowerniel's chamber (4288 line 96320: graphics 8412, 8413 and 8417, 40 x 52).
 * Every box also writes its text to the chat as a mesbox line (Dialogue.sendBoxChatLine).
 */
module.exports = function castleBoxes(api) {
  const { ActionDialogue, DialogueChainBuilder, DoubleItemStatementDialogue, GraphicStatementDialogue,
    ItemStatementDialogue, StatementDialogue } = api.core;
  const SYMBOL_WIDTH = 40, SYMBOL_HEIGHT = 52;

  function open(player, first, then) {
    const chain = new DialogueChainBuilder().add(first);
    if (then) chain.add(new ActionDialogue(1, { execute: then }));
    player.getDialogueManager().startDialogues(chain);
  }

  /** A messagebox, an objectbox with `items[0]` or an objectbox_double with both; `then` runs on Continue. */
  function box(player, text, items = [], then = null) {
    open(player, items.length >= 2 ? new DoubleItemStatementDialogue(0, items[0], items[1], text)
      : items.length === 1 ? new ItemStatementDialogue(0, items[0], text) : new StatementDialogue(0, text), then);
  }

  /** A graphicbox with one of the chamber's symbols. */
  function symbol(player, graphicId, text) {
    open(player, new GraphicStatementDialogue(0, graphicId, text, SYMBOL_WIDTH, SYMBOL_HEIGHT), null);
  }

  return { box, symbol };
};
