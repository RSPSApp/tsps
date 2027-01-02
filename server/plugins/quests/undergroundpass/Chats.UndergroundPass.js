/**
 * Every chatbox of the Underground Pass: its talks, and its message boxes, item boxes and menus (Common.UndergroundPass.js).
 * Each has an owner of its own and is over when its player dies, teleports, is moved or is in a forced move, when any other
 * chatbox comes in its place, or when a window opens over it: a main interface, a make menu, or a prompt for an amount or a
 * text. What is still open then goes on to nothing. This interruption rule is a local choice.
 *
 * It ends by closing its own chatbox alone. Another feature's box, menu or window stays and works as its own.
 */
const { taken } = require("../../world/Landing");
const { startTranscript } = require("../QuestRuntime");

/** Where every chatbox is mounted, a make menu (group 270) included. */
const CHATBOX_TARGET = (162 << 16) | 568;
/** A sub-interface of these types takes the player's clicks (a main interface); an overlay is another type. */
const MODAL_TYPES = new Set([0, 3]);
const ALL_SETTINGS = 134;

module.exports = function createChats(api) {
  const { Task, TaskManager, DialogueChainBuilder, ActionDialogue, MultiChatboxPrompt } = api.core;
  /**
   * Player -> their latest chat: { player, owner, serial, over, ended?, finish?, startedOn?, opens?, box? }. `serial`: the
   * teleports so far as it began. `opens`: the interfaces opened so far as its last menu came up. `ended` runs once.
   */
  const chats = new WeakMap();
  /** Every owner a chat has had. */
  const owners = new WeakSet();

  // A queued click retains the exact mount, even after the watcher has ended its chat.
  // A recorded mount is retired as soon as a different one occupies the chatbox.
  const ownedMounts = new WeakSet();
  const amounts = new WeakSet();
  function remember(chat) {
    const sender = chat.player.getPacketSender();
    if (!chat.over && sender.getChatboxOwner() === chat.owner && mounted(sender)) {
      ownedMounts.add(sender.getSubInterfaceAt(CHATBOX_TARGET));
    }
  }

  /** Out of the world, dead, on the way out with a teleport, or in a forced move that has yet to land. */
  const away = (player) => player.isLeavingWorld?.() || player.isRegistered?.() === false || taken(player) || player.getForceMovement?.() != null;

  /** A window its player goes on playing under, as Player.busy() has it: All Settings, or a custom one that says so. */
  const playedUnder = (groupId) => groupId === ALL_SETTINGS || api.core.CustomInterfaceRegistry?.get(groupId)?.lifecycle?.blocksGameplay === false;

  /**
   * Whether a window is up that is no chatbox: a main interface, or a make menu in the chatbox's place. `own`: a group that
   * does not count. `blocking`: nor does one its player goes on playing under.
   */
  function windowed(player, own = -1, blocking = false) {
    const sender = player.getPacketSender(), chatbox = sender.getChatboxGroupId();
    const counts = (groupId) => !blocking || !playedUnder(groupId);
    return (player.getInterfaceId() > 0 && counts(player.getInterfaceId()))
      || sender.getOpenSubInterfaces().some(({ groupId, type }) => groupId !== chatbox && groupId !== own && MODAL_TYPES.has(type) && counts(groupId));
  }

  /** The same, or a prompt. */
  const covered = (player) => windowed(player) || player.getPacketSender().hasInputPrompt();

  /** Whether a chatbox is up that is not this owner's. */
  function foreign(player, owner) {
    const sender = player.getPacketSender();
    return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner;
  }

  /** Whether the chatbox last opened is still there. A make menu takes its place without a word to it. */
  const mounted = (sender) => sender.getSubInterfaceAt(CHATBOX_TARGET)?.groupId === sender.getChatboxGroupId();

  const lost = (chat) => away(chat.player) || chat.player.getTeleportSerial?.() !== chat.serial
    || chat.player.getForceMovementGeneration?.() !== chat.force
    || foreign(chat.player, chat.owner) || covered(chat.player);

  const up = ({ player, owner }) => player.getDialogueManager().getOwner() === owner
    || player.getPacketSender().getChatboxOwner() === owner;

  /** Whether a make menu is where the chatbox last opened was: closing that would close the menu. */
  const beneath = (sender) => sender.getChatboxGroupId() >= 0 && !mounted(sender);

  /** Closes this owner's chatbox and dialogue, and nothing that is there in their place. */
  function close(player, owner, mount) {
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    if (!mount && sender.getChatboxOwner() === owner && beneath(sender)) {
      // A menu of the chat's is dropped by a dialogue that takes over from it.
      const drop = { execute() { MultiChatboxPrompt.getPending(player); dialogues.reset(); } };
      dialogues.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
      return;
    }
    sender.closeChatboxFor(owner, mount);
    if (dialogues.getOwner() === owner) dialogues.reset();
  }

  /** Ends the chat and closes its own chatbox, never another's. */
  function end(chat) {
    if (chat.over) return;
    chat.over = true;
    const { player, owner } = chat;
    close(player, owner);
    chat.ended?.(player);
  }

  /**
   * An idle dialogue for as long as a window or another feature's box is up: a completion scroll waits for a dialogue, and not
   * for a window (QuestRuntime's showCompletedScroll). A Continue meanwhile is the other box's, and closes it as it would alone.
   */
  function waitOut(player) {
    const sender = player.getPacketSender(), dialogues = player.getDialogueManager();
    const open = () => covered(player) || sender.getChatboxGroupId() >= 0;
    if (dialogues.isActive() || !open()) return;
    const idle = new ActionDialogue(0, { execute() {} });
    const close = { execute() { dialogues.reset(); sender.closeInterface(sender.getChatboxGroupId()); } };
    dialogues.startDialogues(new DialogueChainBuilder().add(idle).add(new ActionDialogue(1, close)));
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, idle, false); }
      execute() {
        const waiting = dialogues.getCurrent() === idle;
        if (waiting && open() && player.isRegistered?.() !== false) return;
        this.stop();
        if (waiting) dialogues.reset();
      }
    })());
  }

  /** A chat of the player's, in place of the last. */
  function begin(player, fields = {}) {
    const last = chats.get(player);
    if (last && !last.answering) end(last);
    const chat = { player, serial: player.getTeleportSerial?.(), force: player.getForceMovementGeneration?.(), over: false, ...fields };
    chats.set(player, chat);
    return chat;
  }

  /** A look at the chat on every tick until it is gone; `each` runs while it is there. */
  function watch(chat, each) {
    owners.add(chat.owner);
    remember(chat);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, chat, false); }
      execute() {
        if (!chat.over && (!up(chat) || lost(chat))) end(chat);
        if (chat.over) return this.stop();
        remember(chat);
        each?.();
      }
    })());
  }

  /**
   * Plays a transcript; `select` narrows its steps. False when there is none. Scoped, so with an owner of its own; and on its
   * one page: an NPC's other pages would let another quest answer this one's conditions (King Lathas, for Regicide).
   */
  function play(player, npcId, page, variant, select, npc = null) {
    if (player.isLeavingWorld?.()) return true;
    const chat = begin(player);
    // The last step ends the talk itself (finishAction): the transcript's own end would close every interface the player has open.
    chat.finish = { type: "end" };
    const steps = (list) => {
      const chosen = select ? select(list) : list;
      return chosen?.length ? [...chosen, chat.finish] : [];
    };
    if (!startTranscript(api, player, npcId, page, variant, steps, npc, { scoped: true })) {
      if (chats.get(player) === chat) chats.delete(player);
      return false;
    }
    chat.owner = player.getDialogueManager().getOwner();
    if (chat.owner) watch(chat);
    else chat.over = true;
    return true;
  }

  /**
   * Every Continue comes through here before the dialogue under it hears of it. With the chat over, a Continue of its own
   * box closes that; one of another's box is left to that box, with no chat behind it to go on.
   */
  function checkContinue(event) {
    const { player } = event, sender = player.getPacketSender(), chat = chats.get(player);
    if (event.groupId === (MultiChatboxPrompt.OPTIONS_WIDGET_ID >>> 16) && MultiChatboxPrompt.getPending(player)) return;
    if (ownedMounts.has(event.clickedMount) && event.clickedMount !== sender.getSubInterfaceAt(CHATBOX_TARGET)) {
      event.handled = true;
      return;
    }
    // A Continue on its way as a make menu took the box's place: left to go on, it would close the menu.
    if (event.groupId === sender.getChatboxGroupId() && owners.has(sender.getChatboxOwner()) && !mounted(sender)) {
      event.handled = true;
      return;
    }
    if (!chat || chat.over || event.groupId !== sender.getChatboxGroupId()) return;
    if (!lost(chat)) {
      // Native resume mounts the next line synchronously after this hook returns.
      queueMicrotask(() => remember(chat));
      return;
    }
    const own = sender.getChatboxOwner() === chat.owner;
    end(chat);
    if (own) event.handled = true;
  }

  /** A talk's first line comes as it starts: its `startedOn` names the talk in the events of its menus. */
  function noteStart(event) {
    const chat = chats.get(event.player);
    if (chat && !chat.box && !chat.owner) chat.startedOn = event.startedOn;
  }

  /** Retire the chat before the prompt handler clears its action, even between watcher ticks. */
  function beforeReply(input) {
    const { player, packet, clickedAmount } = input;
    if (packet?.type === "dialogue_amount" && "clickedAmount" in input) {
      const current = player.getEnteredAmountAction?.();
      if (clickedAmount !== current && (amounts.has(clickedAmount) || amounts.has(current))) input.handled = true;
    }
    if (packet?.type !== "dialogue_amount" && packet?.type !== "dialogue_input") return;
    const chat = chats.get(player);
    if (chat?.owner && !chat.over && player.getPacketSender().hasInputPrompt()) end(chat);
  }

  /** A window opened over the chat ends it at once, and stays open itself. The chat's own boxes send no such event. */
  function windowOpened({ player }) {
    const chat = chats.get(player);
    if (chat?.owner && !chat.over && !chat.answering && lost(chat)) end(chat);
  }

  /** The menu about to come up is one more interface opened. */
  function noteMenu(event) {
    const chat = chats.get(event.player);
    if (chat?.startedOn && chat.startedOn === event.startedOn) chat.opens = event.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  }

  /** Main's menu closes every interface as it is answered, so a window opened over it since shows in the count alone. */
  const menuLost = (chat) => lost(chat) || chat.player.getPacketSender().getInterruptibleInterfaceOpens() > chat.opens;

  /** A talk's menu is answered without a Continue. */
  function checkPick(event) {
    const chat = chats.get(event.player);
    if (!chat?.startedOn || chat.startedOn !== event.startedOn || !menuLost(chat)) return;
    event.end = true;
    end(chat);
  }

  /**
   * The transcript's own end, or a handler's: the talk ends here, by its own chatbox. NpcDialogues would close every interface.
   * Called once the quest's handlers have answered the action.
   */
  function finishAction(event) {
    const chat = chats.get(event.player);
    if (!event.step || !chat) return;
    if (event.step === chat.finish) return end(chat);
    if (!chat.startedOn || chat.startedOn !== event.startedOn) return;
    if (event.end || (!event.handled && event.step.type === "end")) end(chat);
  }

  api.onInterfaceActionClick(checkContinue);
  api.onCustomEvent("player:input", beforeReply);
  api.onCustomEvent("interface:opened", windowOpened);
  api.onCustomEvent("npc-dialogue:line", noteStart);
  api.onCustomEvent("npc-dialogue:menu", noteMenu);
  api.onCustomEvent("npc-dialogue:hook", checkPick);
  api.onCustomEvent("npc-dialogue:choice", checkPick);

  return {
    away, windowed, covered, foreign, lost, menuLost, up, begin, watch, remember, end, close, play, waitOut, finishAction,
    rememberAmount: (action) => amounts.add(action),
    mount: (player) => player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET),
    current: (player) => chats.get(player),
    /** The chat goes on after a move of its own. */
    carry(player) {
      const chat = chats.get(player);
      if (chat) chat.serial = player.getTeleportSerial?.();
    },
  };
};
