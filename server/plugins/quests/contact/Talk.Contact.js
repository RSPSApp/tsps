/**
 * The quiz and persuasion use the ordinary Talk-to route. Keep the transcript's cancel
 * handle through the change from a line to a menu and back. The recording shows the
 * uninterrupted route only. On interruption we keep progress already shown.
 */
const { gone } = require("../../world/ScopedTalks");

const CHATBOX = (162 << 16) | 568;
const MODAL = new Set([0, 3]);

module.exports = function createContactTalks(api) {
  const { Task, TaskManager, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  const current = new WeakMap();
  const coveredOwners = new WeakSet();

  function covered(sender) {
    const mount = sender.getSubInterfaceAt(CHATBOX);
    return mount && mount.groupId !== sender.getChatboxGroupId();
  }

  function lost(talk) {
    const { player, owner, serial, tile } = talk;
    const sender = player.getPacketSender();
    return gone(player) || player.getTeleportSerial() !== serial || !tile.equals(player.getLocation())
      || sender.getChatboxOwner() !== owner || covered(sender)
      || player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || sender.getOpenSubInterfaces().some(({ groupId, type }) =>
        groupId !== sender.getChatboxGroupId() && MODAL.has(type));
  }

  function end(talk) {
    const { player, owner } = talk;
    if (current.get(player) !== talk) return;
    current.delete(player);
    const sender = player.getPacketSender();
    if (sender.getChatboxOwner() === owner && covered(sender)) {
      // Group 270 took the same mount. Forget the old menu without closing its replacement.
      const manager = player.getDialogueManager();
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
      coveredOwners.add(owner);
    } else {
      talk.cancel();
    }
  }

  function watch(talk) {
    const { player, owner } = talk;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (current.get(player) === talk) {
          if (!lost(talk)) return;
          end(talk);
        }
        if (coveredOwners.has(owner)) {
          const sender = player.getPacketSender();
          if (player.isRegistered() && sender.getChatboxOwner() === owner && covered(sender)) return;
          coveredOwners.delete(owner);
          talk.cancel();
        }
        this.stop();
      }
    })());
  }

  function play({ player, npc, npcId }, variant) {
    if (!variant || gone(player)) return false;
    const talk = { player, serial: player.getTeleportSerial(), tile: player.getLocation().clone() };
    const finish = { type: "play", play: () => { end(talk); return []; } };
    const request = {
      player, npc, npcId, variant: { page: "Contact!", variant }, exact: true,
      select: (steps) => [...steps, finish],
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) return false;
    player.getMovementQueue().reset();
    talk.owner = player.getPacketSender().getChatboxOwner();
    talk.cancel = request.cancel;
    current.set(player, talk);
    watch(talk);
    return true;
  }

  // A menu pick closes interfaces before the transcript hears the choice.
  function beforeReply(input) {
    const { player, packet } = input;
    const talk = current.get(player);
    // The prompt handler clears its action before a same-turn Continue reaches us.
    if (packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") {
      if (talk && player.getPacketSender().hasInputPrompt()) end(talk);
      return;
    }
    if (packet?.type !== "dialogue_continue") return;
    const sender = player.getPacketSender();
    if (coveredOwners.has(sender.getChatboxOwner()) && covered(sender) && packet.widgetId >>> 16 === sender.getChatboxGroupId()) {
      input.handled = true;
      return;
    }
    if (!talk || !lost(talk)) return;
    if (sender.getChatboxOwner() === talk.owner && packet.widgetId >>> 16 === sender.getChatboxGroupId()) {
      input.handled = true;
    }
    end(talk);
  }

  function windowOpened({ player, type }) {
    const talk = current.get(player);
    if (talk && MODAL.has(type) && lost(talk)) end(talk);
  }

  function explicitEnd({ player, step }) {
    const talk = current.get(player);
    if (talk && step?.type === "end" && player.getDialogueManager().getOwner() === talk.owner) end(talk);
  }

  function logout({ player }) {
    const talk = current.get(player);
    if (talk) end(talk);
  }

  function register() {
    api.onCustomEvent("player:input", beforeReply);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("npc-dialogue:action", explicitEnd);
    api.onPlayerLogout(logout);
  }
  return { play, register };
};
