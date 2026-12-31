// Dondakan's offer, gold shot and reward can be retried. Only their own chat may advance them.
const { gone } = require("../../world/ScopedTalks");
const CHAT = (162 << 16) | 568;
const MESSAGE_BOX = 229;
const MESSAGE_CONTINUE = (MESSAGE_BOX << 16) | 4;
const BUSY_VARBIT = 12393;
const MODAL = new Set([0, 3]);

module.exports = function createDondakan(api, page) {
  const { Task, TaskManager } = api.core;
  const current = new WeakMap();
  const noticeMounts = new WeakSet();

  // A main window can open and close between turns without mounting a subinterface.
  function stillHere(player) {
    const out = player.getPacketSender(), queue = player.getMovementQueue();
    const opens = out.getInterruptibleInterfaceOpens(), windows = player.getInterfaceOpens();
    const starts = player.getTeleportStarts(), serial = player.getTeleportSerial();
    const hold = queue.getBlockMovementGeneration(), busy = out.getBusyWrites();
    return () => !gone(player) && !player.isLocked() && !queue.isMovementBlocked()
      && hold === queue.getBlockMovementGeneration() && busy === out.getBusyWrites()
      && starts === player.getTeleportStarts() && serial === player.getTeleportSerial()
      && opens === out.getInterruptibleInterfaceOpens() && windows === player.getInterfaceOpens();
  }

  function available(player) {
    const out = player.getPacketSender();
    return !gone(player) && !player.isLocked() && !player.getMovementQueue().isMovementBlocked()
      && !out.getVarbit(BUSY_VARBIT) && !player.isNeedsPlacement() && player.getInterfaceId() < 0 && !out.hasInputPrompt()
      && out.getChatboxGroupId() < 0 && !out.getOpenSubInterfaces().some(({ type }) => MODAL.has(type));
  }

  function lost(state) {
    const { player, owner, tile } = state;
    const out = player.getPacketSender();
    return (state.here && !state.here()) || gone(player) || player.isNeedsPlacement() || !tile.equals(player.getLocation())
      || player.getTeleportSerial() !== state.serial || player.getTeleportStarts() !== state.starts
      || player.getInterfaceOpens() !== state.windows || player.getInterfaceId() > 0 || out.hasInputPrompt()
      || (owner ? out.getChatboxOwner() !== owner : out.getChatboxGroupId() >= 0)
      || out.getOpenSubInterfaces().some(({ targetUid, type }) => targetUid !== CHAT && MODAL.has(type));
  }

  function end(state) {
    const { player, owner, mount } = state;
    if (current.get(player) !== state) return;
    current.delete(player);
    // A creation menu can replace the mount while the logical chat still has our owner.
    const out = player.getPacketSender();
    if (owner && out.getSubInterfaceAt(CHAT)?.groupId !== out.getChatboxGroupId()) {
      out.closeChatboxFor(owner, mount);
    }
    state.cancel();
  }

  function begin(player) {
    const old = current.get(player);
    if (old) end(old);
    return { player, tile: player.getLocation().clone(), serial: player.getTeleportSerial(),
      starts: player.getTeleportStarts(), windows: player.getInterfaceOpens() };
  }

  function watch(state) {
    const { player } = state;
    current.set(player, state);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, state, false); }
      execute() {
        if (current.get(player) !== state) return this.stop();
        if (lost(state)) {
          end(state);
          return this.stop();
        }
        if (state.advance) state.advance();
        else state.mount = player.getPacketSender().getSubInterfaceAt(CHAT);
      }
    })());
  }

  function play({ player, npc, npcId }, variant, select) {
    if (gone(player)) return;
    const state = begin(player);
    function beforeSelect() {
      if (current.get(player) !== state) return false;
      if (!lost(state)) return true;
      end(state);
      return false;
    }
    const request = { player, npc, npcId, variant: { page, variant }, exact: true, select, beforeSelect };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) return;
    const out = player.getPacketSender();
    state.owner = out.getChatboxOwner();
    state.mount = out.getSubInterfaceAt(CHAT);
    state.cancel = request.cancel;
    if (state.owner) watch(state);
  }

  function notice(player, text, give) {
    const state = begin(player), out = player.getPacketSender(), manager = player.getDialogueManager();
    state.owner = {};
    state.give = give;
    state.cancel = () => {
      out.closeChatboxFor(state.owner, state.mount);
      if (manager.getOwner() === state.owner) manager.reset();
    };
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    manager.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)), state.owner);
    state.mount = out.getSubInterfaceAt(CHAT);
    if (state.mount) noticeMounts.add(state.mount);
    state.here = stillHere(player);
    watch(state);
  }

  function continueNotice(event) {
    const { player, clickedMount, buttonId } = event;
    // The watch can retire the notice before its queued Continue reaches the replacement dialogue.
    if (buttonId === MESSAGE_CONTINUE && noticeMounts.has(clickedMount)
        && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHAT)) {
      event.handled = true;
      return;
    }
    const state = current.get(player);
    if (!state?.give || event.groupId !== MESSAGE_BOX) return;
    if (lost(state)) return end(state);
    event.handled = true;
    if (buttonId !== MESSAGE_CONTINUE || (clickedMount !== undefined && clickedMount !== state.mount)) return;
    end(state);
    state.give();
  }

  function cancelTalk(player) {
    const state = current.get(player);
    if (state?.owner) end(state);
  }

  function flight(player, cancel, advance) {
    const state = begin(player);
    state.cancel = cancel;
    state.advance = () => advance(() => end(state));
    watch(state);
  }

  function input({ player, packet }) {
    const state = current.get(player);
    if (!state) return;
    // Amount/text replies clear their prompt before the next tick. Leave the reply to its handler.
    if (lost(state) || (state.advance && packet.type === "move")) end(state);
  }

  function opened({ player, type, targetUid }) {
    const state = current.get(player);
    if (!state || !MODAL.has(type)) return;
    if (targetUid === CHAT && state.owner) player.getPacketSender().closeChatboxFor(state.owner, state.mount);
    end(state);
  }

  function logout({ player }) {
    const state = current.get(player);
    if (state) end(state);
  }

  function register() {
    api.onCustomEvent("player:input", input);
    api.onCustomEvent("interface:opened", opened);
    api.onInterfaceActionClick(continueNotice);
    api.onPlayerLogout(logout);
  }
  return { play, cancelTalk, flight, register, stillHere, available, notice };
};
