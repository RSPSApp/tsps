// Dondakan and the Being share one conversation per player. Only its own chat may advance it.
const { gone } = require("../../world/ScopedTalks");
const CHATBOX = 162;
const CHAT = (CHATBOX << 16) | 568;
const NPC_CHAT = 231, PLAYER_CHAT = 217, ITEM_BOX = 193;
const MESSAGE_BOX = 229;
const MESSAGE_CONTINUE = (MESSAGE_BOX << 16) | 4;
const BUSY_VARBIT = 12393;
const MODAL = new Set([0, 3]);

module.exports = function createDondakan(api, page) {
  const { Task, TaskManager } = api.core;
  const current = new WeakMap();
  const mounts = new WeakSet();
  const replies = new Set([NPC_CHAT, PLAYER_CHAT, MESSAGE_BOX, ITEM_BOX]);
  let shutdowns = 0;

  function unavailable(player) {
    return gone(player) || player.isLeavingWorld?.() || api.core.Server?.isShuttingDown();
  }

  // The transcript builds several pages at once. Record each actual draw, including
  // pages a queued reply can replace before our next task runs.
  function pin(state, mount) {
    // Each native draw opens one modal. Never absorb an intervening open or
    // reacquire the movement and busy baselines when Play redraws the line.
    if (!state.here) {
      state.opens = state.player.getPacketSender().getInterruptibleInterfaceOpens();
      state.here = stillHere(state.player, state.hold, state);
    } else if (mount && mount !== state.mount) {
      state.opens++;
    }
    state.mount = mount;
    if (mount && replies.has(mount.groupId)) mounts.add(mount);
  }

  function presenting(event) {
    if (event.playing?.page !== page) return;
    const previous = event.onPresented;
    event.onPresented = mount => {
      const state = current.get(event.player);
      if (state?.owner && event.player.getPacketSender().getChatboxOwner() === state.owner) pin(state, mount);
      previous?.(mount);
    };
  }

  // A main window can open and close between turns without mounting a subinterface.
  function stillHere(player, held, state) {
    const out = player.getPacketSender(), queue = player.getMovementQueue();
    const opens = out.getInterruptibleInterfaceOpens(), windows = player.getInterfaceOpens();
    const starts = player.getTeleportStarts(), serial = player.getTeleportSerial();
    const hold = queue.getBlockMovementGeneration(), busy = out.getBusyWrites();
    const force = player.getForceMovementGeneration?.(), tile = player.getLocation().clone();
    return () => !unavailable(player) && force === player.getForceMovementGeneration?.()
      && tile.equals(player.getLocation()) && !player.isLocked() && (held !== undefined || !queue.isMovementBlocked())
      && hold === queue.getBlockMovementGeneration() && (state?.busy ?? busy) === out.getBusyWrites()
      && starts === player.getTeleportStarts() && serial === player.getTeleportSerial()
      && (state?.transcript || (state?.opens ?? opens) === out.getInterruptibleInterfaceOpens()) && windows === player.getInterfaceOpens();
  }

  function available(player) {
    const out = player.getPacketSender();
    return !unavailable(player) && !player.isLocked() && !player.getMovementQueue().isMovementBlocked()
      && !out.getVarbit(BUSY_VARBIT) && !player.isNeedsPlacement() && player.getInterfaceId() < 0 && !out.hasInputPrompt()
      && out.getChatboxGroupId() < 0 && !out.getOpenSubInterfaces().some(({ type }) => MODAL.has(type));
  }

  function lost(state) {
    const { player, owner, tile } = state;
    const out = player.getPacketSender();
    return (state.here && !state.here()) || unavailable(player) || player.isNeedsPlacement()
      || (state.valid && !state.valid()) || !tile.equals(player.getLocation())
      || (state.camera && (state.shutdowns !== shutdowns || !state.camera()))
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
    if (state.busy !== undefined && state.busy === out.getBusyWrites()) out.sendVarbit(BUSY_VARBIT, 0);
    if (state.hold !== undefined && player.getMovementQueue().getBlockMovementGeneration() === state.hold) {
      player.getMovementQueue().setBlockMovement(false);
    }
    state.stopShake?.();
    state.cancel();
  }

  function begin(player) {
    const old = current.get(player);
    if (old) end(old);
    return { player, tile: player.getLocation().clone(), serial: player.getTeleportSerial(),
      starts: player.getTeleportStarts(), windows: player.getInterfaceOpens() };
  }

  function markBusy(state) {
    const out = state.player.getPacketSender();
    out.sendVarbit(BUSY_VARBIT, 1);
    state.busy = out.getBusyWrites();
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
        else if (state.valid && state.busy === undefined) {
          // Both recordings set busy one tick after the room starts shaking.
          markBusy(state);
        }
      }
    })());
  }

  function play({ player, npc, npcId }, variant, select, valid, shake) {
    if (unavailable(player)) return;
    const state = begin(player);
    // Menus also count as interruptible opens. The transcript's owner and the
    // native prompt validate those transitions, including the choice itself.
    state.transcript = !valid;
    function beforeSelect() {
      if (current.get(player) !== state) return false;
      if (!lost(state)) return true;
      end(state);
      return false;
    }
    function afterSelect() {
      const out = player.getPacketSender();
      if (current.get(player) === state && out.getChatboxOwner() === state.owner) pin(state, out.getSubInterfaceAt(CHAT));
    }
    const request = { player, npc, npcId, variant: { page, variant }, exact: true, select, beforeSelect, afterSelect };
    api.emitCustomEvent("npc-dialogue:start", request);
    if (!request.handled) return;
    const out = player.getPacketSender();
    state.owner = out.getChatboxOwner();
    pin(state, out.getSubInterfaceAt(CHAT));
    state.cancel = request.cancel;
    if (!state.owner) return;
    if (valid) {
      state.valid = valid;
      state.stopShake = shake(player);
      state.shutdowns = shutdowns;
      state.camera = out.watchCamera();
    }
    watch(state);
  }

  function notice(player, text, give, hold = false) {
    box(player, new api.core.StatementDialogue(0, text), { give, hold });
  }

  // Single-page boxes use the native dialogue manager, with the same lifetime as a transcript.
  function box(player, dialogue, { give, hold, shake } = {}) {
    const state = begin(player), out = player.getPacketSender(), manager = player.getDialogueManager();
    state.owner = {};
    state.give = give;
    if (hold) {
      const queue = player.getMovementQueue();
      queue.reset().setBlockMovement(true);
      state.hold = queue.getBlockMovementGeneration();
    }
    if (shake) {
      state.shutdowns = shutdowns;
      markBusy(state);
      state.stopShake = shake(player);
      state.camera = out.watchCamera();
    }
    state.cancel = () => {
      out.closeChatboxFor(state.owner, state.mount);
      if (manager.getOwner() === state.owner) manager.reset();
    };
    const chain = new api.core.DialogueChainBuilder().add(dialogue);
    if (shake) chain.add(new api.core.ActionDialogue(1, { execute: () => end(state) }));
    // refreshCurrent redisplays this same entry through send.
    const send = dialogue.send.bind(dialogue);
    dialogue.send = recipient => {
      send(recipient);
      if (recipient === player && current.get(player) === state && manager.getCurrent() === dialogue
          && manager.getOwner() === state.owner && out.getChatboxOwner() === state.owner) {
        pin(state, out.getSubInterfaceAt(CHAT));
      }
    };
    watch(state);
    manager.startDialogues(chain, state.owner);
  }

  function continueNotice(event) {
    const { player, clickedMount, buttonId } = event;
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

  function input(event) {
    const { player, packet, clickedMount } = event;
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    const reply = (packet.type === "dialogue_continue" || packet.type === "widget_action") && replies.has(group);
    if (reply && clickedMount !== undefined) {
      const live = player.getPacketSender().getSubInterfaceAt(CHAT);
      if (clickedMount !== live && (mounts.has(clickedMount) || (mounts.has(live) && live.groupId === group))) {
        event.handled = true;
      }
    }
    const state = current.get(player);
    if (!state) return;
    // Amount/text replies clear their prompt before the next tick. Leave the reply to its handler.
    if (lost(state) || ((state.advance || state.valid) && packet.type === "move")) end(state);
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

  function shutdown() {
    shutdowns++;
  }

  function finishSpeech(player) {
    const state = current.get(player);
    if (!state?.valid) return false;
    const allowed = !lost(state);
    end(state);
    return allowed;
  }

  function register() {
    api.onServerShutdown(shutdown);
    api.onCustomEvent("npc-dialogue:line", presenting);
    api.onCustomEvent("player:input", input);
    api.onCustomEvent("interface:opened", opened);
    api.onInterfaceActionClick(continueNotice);
    api.onPlayerLogout(logout);
  }
  return { play, box, finishSpeech, cancelTalk, flight, register, stillHere, available, notice };
};
