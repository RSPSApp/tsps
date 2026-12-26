// A creation menu mounts at the same target without updating the sender's chatbox owner.
const CHATBOX_TARGET = (162 << 16) | 568;
const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

function covered(player, opens) {
  const sender = player.getPacketSender(), chat = sender.getChatboxGroupId();
  return player.getInterfaceId() > 0 || sender.hasInputPrompt() || sender.getInterruptibleInterfaceOpens() > opens
    || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chat && (type === 0 || type === 3));
}

// As in Witch's House, discard the old chain and pending choice without closing the replacement mount.
function dropDisplaced(api, player, owner) {
  const sender = player.getPacketSender();
  if (!owner || sender.getChatboxOwner() !== owner || mounted(sender)) return false;
  const { DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  const dialogues = player.getDialogueManager();
  const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
  dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
  return true;
}

module.exports = { covered, mounted, dropDisplaced };
