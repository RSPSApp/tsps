"use strict";
const { taken } = require("../../world/Landing");

/**
 * Elemental Workshop II's message and item boxes, lines and menus, the workbench's make menu.
 *
 * Each has an owner, so a Continue or a choice counts only while that box is still what the chat shows and its player has not
 * been taken away from it: dead, teleporting, in a forced move or moved elsewhere. Another feature's box in its place, a window or
 * a creation menu opened over it, or a prompt for an amount or a name ends it and is left as it is. Ours: no public recording
 * shows any of these. A walk closes the chat by itself.
 */
const CHAT_MODAL = (162 << 16) | 568; // chatbox:chatmodal
const CREATION_MENU = 270; // skillmulti
/** Mount types that take the place of what is open; an overlay leaves it. */
const MODAL_TYPES = new Set([0, 3]);

module.exports = function createBoxes(api) {
  const { ActionDialogue, CreationMenu, DialogueChainBuilder, OptionDialogue, Task, TaskManager } = api.core;
  /** Player -> their latest box: { player, owner, serial, prompts, under }. */
  const latest = new WeakMap();
  /** Player -> the workbench's make menu: { player, creation, serial, at, prompts, under }. */
  const making = new WeakMap();

  const gone = (player) => taken(player) || player.isRegistered?.() === false || player.getForceMovement() != null;
  /** The answers an amount or a name prompt is waiting to give. */
  const promptsOf = (player) => [player.getEnteredAmountAction?.() ?? null, player.getEnteredSyntaxAction?.() ?? null];
  const prompted = ({ player, prompts }) => promptsOf(player).some((action, n) => action !== null && action !== prompts[n]);
  const chat = (player) => player.getPacketSender().getSubInterfaceAt(CHAT_MODAL)?.groupId;
  /** The windows open: a main interface by its own id, and any mounted without one. */
  const windows = (player) => [player.getInterfaceId(), ...player.getPacketSender().getOpenSubInterfaces()
    .filter(({ targetUid, type }) => targetUid !== CHAT_MODAL && MODAL_TYPES.has(type)).map(({ groupId }) => groupId)].filter((id) => id > 0);
  /** Whether a window has opened over a box or menu since it came up. */
  const covered = ({ player, under, opens }) => player.getPacketSender().getInterruptibleInterfaceOpens() !== opens
    || windows(player).some((id) => !under.includes(id));

  /** Whether nothing is up that a box would take the place of or cover: a chatbox, a menu, a prompt, or a window but `except`. */
  const clear = (player, except = null) => chat(player) === undefined && windows(player).every((id) => id === except)
    && !player.getPacketSender().hasInputPrompt();
  /** What a box or menu is checked against until its answer. */
  const asOpened = (player) => ({ player, serial: player.getTeleportSerial(), prompts: promptsOf(player), under: windows(player),
    opens: player.getPacketSender().getInterruptibleInterfaceOpens() + 1 }); // include the box or menu itself

  /** Whether the box is what the chat has up. A creation menu takes its place without a word to the sender. */
  function up({ player, owner }) {
    const sender = player.getPacketSender();
    return sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === owner && chat(player) === sender.getChatboxGroupId();
  }
  const over = (box) => !up(box) || gone(box.player) || box.serial !== box.player.getTeleportSerial() || covered(box) || prompted(box);

  const makingUp = ({ player, creation }) => player.getCreationMenu() === creation && chat(player) === CREATION_MENU;
  const makingOver = (menu) => !makingUp(menu) || gone(menu.player) || menu.serial !== menu.player.getTeleportSerial()
    || !menu.player.getLocation().equals(menu.at) || covered(menu) || prompted(menu);

  // ---- Boxes ----

  /** Closes the box and its chain, and nothing that has come in their place. */
  function close(box) {
    const { player, owner } = box, manager = player.getDialogueManager();
    if (up(box)) player.getPacketSender().closeChatboxFor(owner);
    if (manager.getOwner() === owner) manager.reset();
  }

  /** The box's Continue or choice: closed, then `then` if it was still theirs to answer. */
  function answer(box, then) {
    const stale = over(box);
    close(box);
    if (!stale) then?.();
  }

  /** `look` on every tick until it is done: for what comes over a box without a word, a prompt, a move or another's box. */
  function everyTick(key, look) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, key, false); }
      execute() { if (look() === false) this.stop(); }
    })());
  }

  function open(player, entry) {
    const box = { ...asOpened(player), owner: {} };
    latest.set(player, box);
    player.getDialogueManager().startDialogues(entry(box), box.owner);
    everyTick(box.owner, () => {
      const sender = player.getPacketSender();
      // Gone from the chat with the menu that took its place: the sender still has it down as open.
      if (sender.getChatboxOwner() === box.owner && chat(player) === undefined) sender.closeChatboxFor(box.owner);
      const there = up(box) || player.getDialogueManager().getOwner() === box.owner;
      if (there && !over(box)) return true;
      close(box);
      return sender.getChatboxOwner() === box.owner;
    });
  }

  // ---- The workbench's make menu ----

  /** Ends the make menu, and nothing that has come in its place. */
  function endMaking(menu) {
    const { player, creation } = menu;
    if (making.get(player) === menu) making.delete(player);
    if (makingUp(menu)) player.getPacketSender().closeCreationMenu();
    else if (player.getCreationMenu() === creation) player.setCreationMenu(null);
  }

  /** A make menu of `items`; `choose(item, amount)` for a choice made with it still up and its player still there. */
  function openMaking(player, title, items, choose, options) {
    const menu = { ...asOpened(player), at: player.getLocation().clone() };
    const creation = menu.creation = new CreationMenu(title, items, { execute(itemId, amount) { endMaking(menu); choose(itemId, amount); } }, options);
    player.getPacketSender().sendCreationMenu(creation);
    making.set(player, menu);
    everyTick(menu, () => {
      if (making.get(player) !== menu) return false;
      if (makingOver(menu)) endMaking(menu);
      return making.get(player) === menu;
    });
  }

  // ---- What comes over them ----

  /** "interface:opened": a window or a menu over a box or the make menu ends it, on the spot, and stays. */
  function windowOpened({ player, type }) {
    if (!MODAL_TYPES.has(type)) return;
    const box = latest.get(player), menu = making.get(player);
    if (box && player.getDialogueManager().getOwner() === box.owner && over(box)) close(box);
    if (menu && makingOver(menu)) endMaking(menu);
  }

  /**
   * "player:input": an answer to a box or make menu that is over goes to nothing. It would otherwise carry on the chain left under
   * the box in its place, close the menu there, or make the item.
   */
  function answered(input) {
    const { player, packet } = input;
    if (packet?.type === "dialogue_amount" || packet?.type === "dialogue_input") {
      const box = latest.get(player), menu = making.get(player);
      if (box && over(box)) close(box);
      if (menu && makingOver(menu)) endMaking(menu);
      return;
    }
    if (packet?.type !== "dialogue_continue") return;
    const group = packet.widgetId >>> 16, sender = player.getPacketSender();
    const menu = making.get(player);
    if (menu && group === CREATION_MENU) {
      const mine = player.getCreationMenu() === menu.creation;
      if (mine && makingOver(menu)) input.handled = true;
      if (mine === false || input.handled) endMaking(menu);
      if (input.handled) return;
    }
    const box = latest.get(player);
    if (!box || !over(box)) return;
    const theirs = sender.getChatboxOwner() === box.owner && group === sender.getChatboxGroupId();
    if (theirs || player.getDialogueManager().getOwner() === box.owner) close(box);
    if (theirs) input.handled = true;
  }

  return {
    /** One box (a dialogue entry with index 0), then `then` on its Continue. */
    show: (player, dialogue, then) => open(player, (box) => new DialogueChainBuilder().add(dialogue)
      .add(new ActionDialogue(1, { execute: () => answer(box, then) }))),
    /** A menu; `choose` gets the choice, from 1. */
    menu: (player, title, options, choose) => open(player, (box) => new DialogueChainBuilder()
      .add(new OptionDialogue(0, { executeOption: (option) => answer(box, () => choose(Number(option))) }, ...options).setTitle(title))),
    make: openMaking,
    clear,
    register() {
      api.onCustomEvent("interface:opened", windowOpened);
      api.onCustomEvent("player:input", answered);
    },
  };
};
