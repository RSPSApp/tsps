/**
 * The quest's talks end when the player is taken out of them: moved elsewhere or put into a forced move, teleporting, dead or
 * gone. The line or menu still on their screen then leads to nothing: no line, no stage, no item, no reward. A walk closes
 * the chat by itself. Ours: no public recording continues such a line.
 *
 * The quest plays its people's talks itself, so that each has an owner: another feature's box over one, whose Continue the
 * player presses, ends the talk and is dealt with as its own. A window, a creation menu or a prompt opened over a talk ends it
 * too, and stays open, a prompt also when it is answered at once. A talk is ended by NpcDialogues' own `cancel`, after which nothing of it runs on to close the bank.
 */
module.exports = function createTalks(api, { startTranscript, guards }) {
  const { ActionDialogue, DialogueChainBuilder, MultiChatboxPrompt, Task, TaskManager } = api.core;
  const LINE_GROUPS = [231, 217]; // an NPC's line and the player's
  /** The boxes a Continue closes: the lines, a message (229) and the item boxes (193, 11). */
  const BOX_GROUPS = [...LINE_GROUPS, 229, 193, 11];
  /** Interface types that take the player's screen; a tab or an overlay is 1. */
  const MODAL_TYPES = [0, 3];
  /** Where every chatbox is mounted, a creation menu (270) included. */
  const CHATBOX_TARGET = (162 << 16) | 568;
  const COMPLETION_SCROLL = 153;
  /** The place each talk began, by the tile its events share. */
  const places = new WeakMap();
  /** Player -> their talk: { owner, cancel, place }. */
  const talks = new WeakMap();
  /** Player -> a talk that is over, whose closed chatbox the sender still takes to be under a creation menu. */
  const covered = new WeakMap();
  /** Player -> what waits for them to close the completion scroll: { place, spoiled }. */
  const waits = new WeakMap();

  const placeOf = (player, tile = player.getLocation().clone()) =>
    ({ tile, area: player.getPrivateArea?.() ?? null, teleports: player.getTeleportSerial?.() });

  function stillAt(player, place) {
    if (player.isRegistered?.() === false || player.getHitpoints?.() <= 0 || player.isTeleportingReturn?.() === true) return false;
    return player.getForceMovement?.() == null && player.getLocation().equals(place.tile)
      && (player.getPrivateArea?.() ?? null) === place.area && player.getTeleportSerial?.() === place.teleports;
  }

  /** Whether the talk of `event` still has its player. */
  function holds({ player, startedOn }) {
    if (!startedOn) return stillAt(player, placeOf(player));
    if (!places.has(startedOn)) places.set(startedOn, placeOf(player, startedOn));
    return stillAt(player, places.get(startedOn));
  }

  const asksForInput = (player) => player.getPacketSender().hasInputPrompt?.() === true;

  /** Whether the chatbox up is this talk's own line. A talk nobody owns (another feature's playback of the page) can't tell. */
  function showsOwnLine(player, owner) {
    const sender = player.getPacketSender();
    return owner === undefined || (LINE_GROUPS.includes(sender.getChatboxGroupId()) && sender.getChatboxOwner() === owner);
  }

  /** Whether a creation menu, or whatever else, is mounted where the talk's own chatbox was. The sender does not take note of it. */
  function isCovered(player, talk) {
    const sender = player.getPacketSender(), mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    return mount !== undefined && sender.getChatboxOwner() === talk.owner && mount.groupId !== sender.getChatboxGroupId();
  }

  /** Whether a chatbox that is not the talk's is up. */
  function isDisplaced(player, talk) {
    const sender = player.getPacketSender();
    return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== talk.owner;
  }

  /** Ends the player's talk, and closes its own chatbox and nothing else. */
  function end(player) {
    const talk = talks.get(player);
    if (!talk) return;
    talks.delete(player);
    if (!isCovered(player, talk)) return void talk.cancel();
    // Closing the talk's box would close what has taken its place. A dialogue of the talk's own takes over from its line or
    // menu instead, and is dropped at once; `watch` cancels the talk when the place is free again.
    covered.set(player, talk);
    const manager = player.getDialogueManager();
    const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
    manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), talk.owner);
  }

  /**
   * The same, reached by a Continue: a lone box of nobody's over the talk was what the player continued, and that closes it. One
   * held open by its scene has no Continue, and stays (as DialogueManager.closeUnownedBox has it).
   */
  function endContinued(player) {
    end(player);
    player.getDialogueManager().reset(); // a talk nobody owns is running this
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    if (BOX_GROUPS.includes(chatbox) && sender.getChatboxOwner() === undefined && !sender.isChatboxHeld()) sender.closeInterface(chatbox);
  }

  /** After every other handler of the line: its Continue is good only for a player still there, on the talk's own line. */
  function holdLine(event) {
    if (!guards(event)) return;
    const { player, after } = event;
    holds(event);
    event.after = () => {
      const owner = player.getDialogueManager().getOwner(); // the talk's: it is running this
      if (holds(event) && showsOwnLine(player, owner)) after?.();
      else endContinued(player);
    };
  }

  /** An option picked after such a move ends the talk (npc-dialogue:hook and npc-dialogue:choice). */
  function holdChoice(event) {
    if (!guards(event) || holds(event)) return;
    event.end = true;
    end(event.player);
  }

  function holdMenu(event) {
    if (!guards(event) || holds(event)) return;
    event.handled = true;
    end(event.player);
  }

  /**
   * "player:input", before anything answers it. With a prompt or another's box over the talk, the talk ends here: what the player
   * sends is the prompt's answer or a click on that box, also on the tick it opened. (A pick would close the prompt, and an
   * answered prompt leaves no trace.) A Continue of the talk's own box that is on its way as a creation menu takes its place
   * goes to nothing, or it would close the menu.
   */
  function beforeInput(input) {
    const { player, packet } = input, talk = talks.get(player), wait = waits.get(player);
    if (wait && asksForInput(player)) wait.spoiled = true; // closing the scroll closes the prompt first
    if (talk && (asksForInput(player) || isDisplaced(player, talk))) end(player);
    if (packet?.type === "dialogue_continue" && covered.has(player) && isCovered(player, covered.get(player))
      && packet.widgetId >>> 16 === player.getPacketSender().getChatboxGroupId()) input.handled = true;
  }

  /** "interface:opened": a bank, a book or any other window over the talk ends it at once. The talk's own boxes never send this. */
  function windowOpened({ player, groupId, type }) {
    if (!MODAL_TYPES.includes(type)) return;
    const wait = waits.get(player);
    if (wait && groupId !== COMPLETION_SCROLL) wait.spoiled = true;
    end(player);
  }

  /** A look at the talk on every tick, for what sends no event: a prompt, another's box, or the player taken away. */
  function watch(player, talk) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, talk, false); }
      execute() {
        if (talks.get(player) === talk) {
          const on = player.getDialogueManager().getOwner() === talk.owner || player.getPacketSender().getChatboxOwner() === talk.owner;
          if (on && stillAt(player, talk.place) && !asksForInput(player) && !isDisplaced(player, talk)) return;
          end(player);
        }
        if (covered.get(player) === talk) {
          if (player.isRegistered?.() !== false && isCovered(player, talk)) return;
          covered.delete(player);
          talk.cancel();
        }
        this.stop();
      }
    })());
  }

  /** Plays a variant with an owner. */
  function play(player, npcId, page, variant, npc, select) {
    end(player);
    const place = placeOf(player);
    const request = { player, npc, npcId, variant: { page, variant }, select, exact: true, handled: false };
    api.emitCustomEvent("npc-dialogue:start", request);
    // Without the NpcDialogues plugin (a test of the quest alone) there is nobody to answer.
    if (!request.handled) return startTranscript(api, player, npcId, page, variant, select, npc, { scoped: true });
    const owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
    if (owner === undefined || typeof request.cancel !== "function") return true;
    const talk = { owner, cancel: request.cancel, place };
    talks.set(player, talk);
    watch(player, talk);
    return true;
  }

  return {
    holdLine, holdChoice, holdMenu, holds, beforeInput, windowOpened, play,
    /**
     * For as the completion scroll closes: whether the player has stayed where they are now, in no forced move meanwhile either,
     * with no chat or window up, and neither a window nor a prompt opened over the scroll.
     */
    waitHere(player) {
      const wait = { place: placeOf(player), spoiled: false };
      waits.set(player, wait);
      TaskManager.submit(new (class extends Task {
        constructor() { super(1, wait, false); }
        execute() {
          if (!stillAt(player, wait.place) || asksForInput(player)) wait.spoiled = true;
          if (waits.get(player) === wait && player.getInterfaceId() === COMPLETION_SCROLL && !wait.spoiled) return;
          if (waits.get(player) === wait && player.getInterfaceId() !== COMPLETION_SCROLL) waits.delete(player);
          this.stop();
        }
      })());
      return () => {
        if (waits.get(player) === wait) waits.delete(player);
        return !wait.spoiled && stillAt(player, wait.place) && !asksForInput(player)
          && !player.getDialogueManager().isActive() && !player.getPacketSender().hasModalInterface();
      };
    },
  };
};
