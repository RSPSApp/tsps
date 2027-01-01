/**
 * The High Priest, quiz and persuasion use the ordinary Talk-to route. Keep the transcript's cancel
 * handle through the change from a line to a menu and back. The recording shows the
 * uninterrupted route only. On interruption we keep progress already shown.
 */
const { gone } = require("../../world/ScopedTalks");

const BUSY = 12393;
const OPTIONS = 219;
const LINE_GROUPS = new Set([193, 217, 229, 231]);
const CHATBOX = (162 << 16) | 568;
const MODAL = new Set([0, 3]);

module.exports = function createContactTalks(api) {
  const { Task, TaskManager, MultiChatboxPrompt } = api.core;
  const current = new WeakMap();
  const priests = new Set();

  function covered(sender, talk) {
    const mount = sender.getSubInterfaceAt(CHATBOX);
    return mount && (mount.groupId !== sender.getChatboxGroupId()
      || (mount.groupId === OPTIONS && talk?.menuOpens != null && !talk.windows && sender.getInterruptibleInterfaceOpens() !== talk.menuOpens));
  }

  function lost(talk) {
    const { player, owner, serial, tile } = talk;
    const sender = player.getPacketSender();
    return gone(player) || player.isQueuedToLeave() || player.isLeavingWorld?.()
      || player.getForceMovementGeneration?.() !== talk.forced
      || player.getMovementQueue().getBlockMovementGeneration?.() !== talk.hold
      || player.getTeleportSerial() !== serial || !tile.equals(player.getLocation())
      || sender.getChatboxOwner() !== owner || covered(sender, talk) || sender.hasInputPrompt()
      || (!talk.windows && windowUp(talk));
  }

  function windowUp({ player, opens }) {
    const sender = player.getPacketSender();
    return player.getInterfaceOpens() !== opens || player.getInterfaceId() > 0
      || sender.getOpenSubInterfaces().some(({ groupId, type }) =>
        groupId !== sender.getChatboxGroupId() && MODAL.has(type));
  }

  function active(player) {
    const talk = current.get(player);
    return !!talk && !lost(talk);
  }

  function release(player, writes) {
    const sender = player.getPacketSender();
    if (writes != null && sender.getBusyWrites() === writes) sender.sendVarbit(BUSY, 0);
  }

  function takeBusy(player) {
    const talk = current.get(player);
    if (!talk) return;
    const writes = talk.writes;
    talk.writes = undefined;
    priests.delete(talk);
    current.delete(player);
    return writes;
  }

  function end(talk) {
    const { player, owner } = talk;
    if (current.get(player) !== talk) return;
    priests.delete(talk);
    current.delete(player);
    release(player, talk.writes);
    const sender = player.getPacketSender();
    if (sender.getChatboxOwner() === owner && covered(sender, talk)) {
      // The logical chatbox still belongs to this talk but its mount has
      // been replaced. Retire only its callback and logical ownership.
      if (sender.getChatboxGroupId() === OPTIONS) MultiChatboxPrompt.forget(player);
      sender.closeChatboxFor(owner, talk.mount);
    }
    talk.cancel();
  }

  function watch(talk) {
    const { player } = talk;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (current.get(player) === talk) {
          if (!lost(talk)) {
            talk.mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
            if (talk.claim) {
              talk.claim = false;
              const sender = player.getPacketSender();
              if (!sender.getVarbit(BUSY) && sender.getBusyWrites() === talk.initialWrites) {
                sender.sendVarbit(BUSY, 1);
                talk.writes = sender.getBusyWrites();
              }
            }
            return;
          }
          end(talk);
        }
        this.stop();
      }
    })());
  }

  /** `windows`: All Settings, equipment stats and other windows may be open beside the talk. */
  function play({ player, npc, npcId }, variant, select = (steps) => steps, priest = false, writes, windows = false) {
    if (!variant || gone(player)) return false;
    const talk = { player, windows, opens: player.getInterfaceOpens(), serial: player.getTeleportSerial(), tile: player.getLocation().clone() };
    talk.forced = player.getForceMovementGeneration?.();
    talk.hold = player.getMovementQueue().getBlockMovementGeneration?.();
    const finish = { type: "play", play: () => { end(talk); return []; } };
    const request = {
      player, npc, npcId, variant: typeof variant === "string" ? { page: "Contact!", variant } : variant, exact: true,
      select: (steps) => [...select(steps), finish],
      beforeSelect() {
        if (current.get(player) === talk && !lost(talk)) return true;
        end(talk);
        return false;
      },
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) return false;
    talk.owner = player.getPacketSender().getChatboxOwner();
    talk.mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
    talk.cancel = request.cancel;
    const previous = current.get(player);
    if (previous) end(previous);
    if (priest) {
      priests.add(talk);
      talk.writes = writes;
      talk.claim = writes == null;
      talk.initialWrites = player.getPacketSender().getBusyWrites();
    }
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
    if (packet?.type !== "dialogue_continue" && packet?.type !== "widget_action") return;
    if (packet.type === "widget_action" && !LINE_GROUPS.has(packet.widgetId >>> 16)) return;
    const sender = player.getPacketSender();
    if (!talk || !lost(talk)) return;
    const group = packet.widgetId >>> 16;
    const ownedLine = LINE_GROUPS.has(group);
    const nativeOptions = group === OPTIONS && !MultiChatboxPrompt.getPending(player);
    if ((ownedLine || nativeOptions) && sender.getChatboxOwner() === talk.owner && group === sender.getChatboxGroupId()) {
      input.handled = true;
    }
    end(talk);
  }

  // The prompt itself is the next interruptible mount. A fresh 219 at the
  // same target must not inherit its callbacks, even before the next tick.
  function menu({ player }) {
    const talk = current.get(player);
    if (talk) talk.menuOpens = player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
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

  function settlePriests() {
    for (const talk of priests) end(talk);
  }

  function register() {
    api.onCustomEvent("npc-dialogue:menu", menu);
    api.onCustomEvent("player:input", beforeReply);
    api.onCustomEvent("interface:opened", windowOpened);
    api.onCustomEvent("npc-dialogue:action", explicitEnd);
    api.onPlayerLogout(logout);
    api.onPlayerDisconnect(logout);
    api.onServerShutdown(settlePriests);
  }
  return { play, register, takeBusy, release, active, lineGroups: LINE_GROUPS };
};
