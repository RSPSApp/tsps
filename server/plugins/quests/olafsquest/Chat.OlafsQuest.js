"use strict";

/**
 * Olaf's Quest's talks and text boxes. Each has a chatbox owner of its own and ends, with nothing more said, given or
 * opened, when its player is taken away (a teleport, a death, a forced move), when another chatbox or a prompt comes over
 * it, or when a window or a creation menu opens. What came in its place is left alone. A walk closes the chat by itself.
 * Ours: no public recording continues a line after any of these. Creation menus follow Talk.WitchsHouse.js.
 */
const { afterArrival } = require("../../objects/ArriveDelay");
const { taken } = require("../../world/Landing");

/** The player may stand a tile or two off. */
const STILL_THERE = 3;
const MAIN_MODAL = (161 << 16) | 16; // toplevel_osrs_stretch:mainmodal
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
const CREATION_MENU = 270; // skillmulti
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);

/** Whether an "interface:opened" is a window over whatever the player has up: a main modal or a creation menu. */
const isWindow = ({ groupId, targetUid, type }) => MODAL_TYPES.has(type)
  && (targetUid === MAIN_MODAL || (targetUid === CHAT_MODAL && groupId === CREATION_MENU));

/** `page`: the transcript the quest's talks play. `scenes`: the quest's timed scenes. */
module.exports = function createChats(api, { page, scenes }) {
  const { Task, TaskManager, DialogueChainBuilder, StatementDialogue, ActionDialogue, MultiChatboxPrompt } = api.core;
  /** A talk's `playing`, which all its events share -> the chat. */
  const talks = new WeakMap();
  /** Player -> their last chat. */
  const latest = new WeakMap();
  const displaced = new WeakSet();
  const mounted = (sender) => sender.getSubInterfaceAt(CHAT_MODAL)?.groupId === sender.getChatboxGroupId();

  /** Where a player is now, for a later look at whether they still are. */
  const placeOf = (player) => ({
    serial: player.getTeleportSerial?.(), tile: player.getLocation().clone(), area: player.getPrivateArea?.() ?? null,
  });

  /** Whether something has taken the player from `place`, or is about to. */
  function gone(player, { serial, tile, area }) {
    if (player.isRegistered?.() === false || taken(player) || player.getForceMovement?.() != null) return true;
    const now = player.getLocation();
    return player.getTeleportSerial?.() !== serial || (player.getPrivateArea?.() ?? null) !== area || now.getZ() !== tile.getZ()
      || Math.max(Math.abs(now.getX() - tile.getX()), Math.abs(now.getY() - tile.getY())) > STILL_THERE;
  }

  /** The answers an amount and a text prompt are waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];

  /** Whether a prompt has opened since `prompts` were noted, also in the place of one of them. */
  const prompted = (player, prompts) => promptsOf(player).some((action, n) => action !== null && action !== prompts[n]);

  /** The creation menu is mounted over the chatbox without the sender's chatbox knowing of it. */
  const creationMenuUp = (player) => player.getPacketSender().getSubInterfaceAt?.(CHAT_MODAL)?.groupId === CREATION_MENU;

  function open(player) {
    const chat = { player, place: placeOf(player), prompts: promptsOf(player), owner: undefined, cancel: null, over: false, task: null };
    latest.set(player, chat);
    return chat;
  }

  /** Whether another chatbox, a creation menu or a new prompt is up in the chat's place. */
  function replaced({ player, owner, prompts }) {
    const sender = player.getPacketSender();
    return prompted(player, prompts) || creationMenuUp(player)
      || (owner !== undefined && sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() !== owner);
  }

  /** Whether the chat's own box or menu is what the chatbox has up. */
  const boxUp = ({ player, owner }) => owner !== undefined && player.getPacketSender().getChatboxGroupId() >= 0
    && player.getPacketSender().getChatboxOwner() === owner;
  const shown = (chat) => boxUp(chat) || (chat.owner !== undefined && chat.player.getDialogueManager().getOwner() === chat.owner);

  /** Ends the chat and closes its own box, never what has come over it. */
  function end(chat) {
    const { player, owner } = chat;
    chat.over = true;
    if (owner === undefined) return;
    const sender = player.getPacketSender(), manager = player.getDialogueManager();
    if (sender.getChatboxOwner() === owner && !mounted(sender)) {
      // A creation menu occupies the same mount. Drop the old choice and dialogue without closing the mount.
      displaced.add(owner);
      const drop = { execute() { MultiChatboxPrompt.getPending(player); manager.reset(); } };
      manager.startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, drop)), owner);
      return;
    }
    if (chat.cancel) return void chat.cancel();
    sender.closeChatboxFor(owner);
    if (manager.getOwner() === owner) manager.reset();
  }

  /** True when the chat can't go on; it is ended then. */
  function lost(chat) {
    if (!chat.over && (gone(chat.player, chat.place) || replaced(chat))) end(chat);
    return chat.over;
  }

  /** Looks at the chat on every tick until it is closed, so one displaced or left behind is over before its next Continue. */
  function watch(chat) {
    const { player } = chat;
    chat.owner ??= player.getDialogueManager().getOwner?.();
    if (chat.owner === undefined || chat.task) return;
    chat.task = new Task(1, chat, false);
    chat.task.execute = () => {
      if (!shown(chat) || lost(chat)) chat.task.stop();
    };
    TaskManager.submit(chat.task);
  }

  // ---------------------------------------------------------------------------------- the quest's talks

  function chatOf(event) {
    if (event.playing?.page !== page) return null;
    if (!talks.has(event.playing)) talks.set(event.playing, open(event.player));
    return talks.get(event.playing);
  }

  /** `then` as the player continues, if the chat still goes on. A `then` that returns false ends it. */
  const checked = (chat, then) => () => {
    if (!lost(chat) && then?.() === false) end(chat);
  };

  /** Last of the quest's line handlers: what comes with a line and what follows its Continue. */
  function holdLine(event) {
    const chat = chatOf(event);
    if (!chat) return;
    const { before, after } = event;
    event.before = checked(chat, () => {
      watch(chat);
      return before?.();
    });
    event.after = checked(chat, after);
  }

  /** The same for the boxes of a talk, after the quest's own action handler. */
  function holdAction(event) {
    const chat = chatOf(event);
    if (!chat) return;
    watch(chat);
    if (event.kind === "message") event.after = checked(chat, event.after);
  }

  /** The quest's way to a talk's actions and menus: silent for a chat that is over, which ends there. */
  function listen(name, handler) {
    api.onCustomEvent(name, (event) => {
      const chat = chatOf(event);
      if (!chat || !lost(chat)) return void handler(event);
      event.handled = true;
      event.end = true;
    });
  }

  function holdChoice(event) {
    const chat = chatOf(event);
    if (chat && lost(chat)) event.end = true;
  }

  function holdMenu(event) {
    const chat = chatOf(event);
    if (chat) watch(chat);
  }

  /** Talks to an NPC with an owned chat: true when the transcript answered. */
  function talk({ player, npc, npcId }, select) {
    const request = { player, npc, npcId, select, handled: false };
    api.emitCustomEvent("npc-dialogue:start", request);
    const chat = latest.get(player);
    if (request.handled && chat && chat.owner !== undefined && chat.owner === player.getDialogueManager().getOwner()) chat.cancel = request.cancel;
    return request.handled;
  }

  // ---------------------------------------------------------------------------------- its lone boxes

  /** A plain text box; `then` runs once the player continues past it. None opens over a chat that has come meanwhile. */
  function textBox(player, text, then = null) {
    const sender = player.getPacketSender();
    if (sender.getChatboxGroupId() >= 0 || sender.hasInputPrompt?.() === true || creationMenuUp(player)) return false;
    const chat = open(player);
    chat.owner = Object.freeze({});
    const next = new ActionDialogue(1, {
      execute() {
        if (lost(chat)) return;
        end(chat);
        then?.();
      },
    });
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)).add(next), chat.owner);
    watch(chat);
    return true;
  }

  /** Whether the player's last text box is still up. */
  const textBoxUp = (player) => {
    const chat = latest.get(player);
    return chat !== undefined && !chat.over && boxUp(chat);
  };

  /** A window over the chat ends it on the spot, and stays. */
  function windowOpened(event) {
    const { player } = event, chat = latest.get(player);
    if (!chat || chat.over || !isWindow(event) || !shown(chat)) return;
    end(chat);
  }

  /**
   * "player:input", before a Continue is answered: a chat that is over takes no answer. One to its own box goes to nothing
   * (a menu's would close every window first); one to the box that has come over it is that box's.
   */
  function answered(input) {
    const { player, packet } = input, chat = latest.get(player);
    if (packet?.type !== "dialogue_continue") return;
    const sender = player.getPacketSender();
    const sameGroup = packet.widgetId >>> 16 === sender.getChatboxGroupId();
    if (sameGroup && displaced.has(sender.getChatboxOwner()) && !mounted(sender)) {
      input.handled = true;
      return;
    }
    if (!chat || chat.over || !shown(chat)) return;
    const own = boxUp(chat) && sameGroup;
    if (lost(chat) && own) input.handled = true;
  }

  /**
   * Runs `then` once live's arrive delay is over, unless something has taken the player from where they clicked: a teleport
   * from its cast on, a forced move, a death, a move to the same tile, or a scene of the quest. `then` is told whether there
   * was a delay.
   */
  function arrive(player, then) {
    const place = placeOf(player);
    let delayed = false;
    afterArrival(api.core, player, () => {
      if (!gone(player, place) && !scenes.isPlaying(player)) then(delayed);
    });
    delayed = true;
  }

  /** After the quest's own dialogue handlers. */
  function attach() {
    api.onCustomEvent("player:input", answered);
    api.onCustomEvent("npc-dialogue:line", holdLine);
    api.onCustomEvent("npc-dialogue:action", holdAction);
    api.onCustomEvent("npc-dialogue:choice", holdChoice);
    api.onCustomEvent("npc-dialogue:menu", holdMenu);
    api.onCustomEvent("interface:opened", windowOpened);
  }

  return { attach, listen, talk, textBox, textBoxUp, arrive, placeOf, gone, promptsOf, prompted, creationMenuUp, isWindow, MAIN_MODAL };
};
