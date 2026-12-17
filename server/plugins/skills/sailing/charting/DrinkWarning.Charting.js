// Recorded potent-drink warning cannot be disabled by the general warning preference.
const common = require('./Common.Charting');
const WARNING = "You take a close look at the expiry date on this drink. It looks like it will be extremely potent and dangerous. Are you sure you want to drink this?";
function warn(player, consume) {
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = common.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new StatementDialogue(0, WARNING))
    .add(new ActionDialogue(1, { execute: () => common.api().sendMultiChatboxPrompt(player,
      "Are you sure you want to drink this?", "Yes.", consume, "No.", () => player.getPacketSender().sendInterfaceRemoval()) })));
}
module.exports = { warn };
