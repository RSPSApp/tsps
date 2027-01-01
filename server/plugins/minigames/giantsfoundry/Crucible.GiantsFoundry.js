"use strict";

/**
 * The crucible (multiloc 44776, by crucible_state 13937): filled with up to 28 bars' worth of
 * metal, then poured into a set-up mould jig.
 *
 * rsprox captures (recordings 96 and 565):
 * - Fill (op1) opens the make-x menu "What metal would you like to add?" with all six bars;
 *   its quantity cap is the space left. A bar the player doesn't hold gets an item box "You have
 *   no Bronze bars to add to the crucible.".
 * - Using bars or equipment asks "How many would you like to add?" (1|5|X|All) unless only
 *   one is held. The player pulls the lever (4909, synth 2725) and, three ticks later, the
 *   metal count varbit and crucible state change and an item box tells what went in: "You add
 *   6 Iron bars to the crucible." or, for equipment, "You add 7 Bronze platelegss to the
 *   crucible,<br>worth 14 Bronze bars." (live really adds an "s" to the item's name).
 * - Adding more than fits asks first: "Adding this item will overflow the crucible. You will
 *   lose 12 bars worth of Steel. Are you sure you want to add it?" (No./Yes.); the excess is lost.
 * - Then either "The crucible is now full of molten metal, it is ready to be poured into the
 *   mould jig." (message box) or "You need to add 10 more metal bars worth of material to pour
 *   the crucible into the mould jig." (game message).
 * - Check reports all six counts in a message box and the chat; an item that is no metal gets "You
 *   cannot add this item to the crucible." even when the crucible is full, and metal for a full one
 *   "The crucible is full. You can't add any more metal to it." (recording 105403 ticks 3620 and
 *   3632, which also has Sleeping Giants' refusals).
 * - Pour (op1 when full) needs the jig set up; the player pushes (810, synth 5605) and the
 *   crucible plays giants_foundry_crucible_pour01. Next tick the alloy's score is set (13913);
 *   six ticks after the push the metal reaches the jig (mould_state 1 -> 2) and the crucible
 *   empties.
 *
 * Equipment counts as its smithing cost minus one bar (Wiki); adding a metal needs the level
 * to smelt it (boostable).
 */

const DATA = require("../data/giants-foundry.json");
const Mould = require("./Mould.GiantsFoundry");
const Shared = require("./Shared.GiantsFoundry");

const CAPACITY = DATA.crucibleCapacity;
const ANIM_LEVER = 4909; // human_elem2_lever_3way_right
const SOUND_LEVER = 2725;
const ANIM_PUSH = 810; // human_push
const SOUND_POUR = 5605;
const LOC_ANIM_POUR = 9447; // giants_foundry_crucible_pour01
const ADD_DELAY = 3;
/** The powered staves' wording for a preset copy (Presets.PvpMode tags them untradeable, unbankable and preset). */
const PRESET_TEXT = "Preset items cannot be used for this.";

/** A preset (or meta-untradeable, unbankable) copy is never melted: the metal pays Kovac in coins and reputation. */
function restricted(item) {
  return !!item && (item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true);
}

/** Keep the clicked copy first, even if the player rearranges the inventory while answering. */
function plainCopies(player, itemId, source) {
  const items = player.getInventory().getItems().filter(item => item?.getId() === itemId && !restricted(item));
  if (source) {
    const index = items.indexOf(source);
    if (index < 0) return [];
    items.unshift(...items.splice(index, 1));
  }
  return items.map(item => ({ item, held: item.getAmount() }));
}

function selectBatch(copies, amount) {
  const batch = [];
  for (const { item, held } of copies) {
    if (amount <= 0) break;
    const take = Math.min(held, amount);
    batch.push({ item, held, take });
    amount -= take;
  }
  return batch;
}

/** Validate the whole batch before the first debit. Slots can change, copies cannot. */
function takePlain(player, itemId, batch) {
  const inventory = player.getInventory();
  const slots = batch.map(({ item }) => inventory.getItems().indexOf(item));
  if (batch.some(({ item, held }, i) => slots[i] < 0 || item.getId() !== itemId
      || item.getAmount() !== held || restricted(item))) return false;
  batch.forEach(({ take }, i) => inventory.deleteAtSlot(slots[i], take, false));
  return true;
}

const POUR_SCORE_DELAY = 1;
const POUR_ARRIVE_DELAY = 6;
const POURED_AT = "pouredAt";

const STATE = { EMPTY: 0, PARTIAL: 1, FULL: 2 };
const JIG = { EMPTY: 0, SET: 1, POURED: 2, COOLED: 3 };

const MESSAGE = {
  FULL: "The crucible is now full of molten metal, it is ready to be poured into the mould jig.",
  ALREADY_FULL: "The crucible is full. You can't add any more metal to it.",
  NOT_METAL: "You cannot add this item to the crucible.",
  NEED_MORE: (bars) => `You need to add ${bars} more metal bars worth of material to pour the crucible into the mould jig.`,
  NONE_HELD: (bar) => `You have no ${bar}s to add to the crucible.`,
  OVERFLOW: (bars, metal) => `Adding this item will overflow the crucible. You will lose ${bars} bars worth of ${metal}. Are you sure you want to add it?`,
  SET_MOULD_FIRST: "I'll need to set the mould up before pouring metal into it.",
  /** Not captured: the Wiki only says a poured preform must be handed in before the next pour. */
  HAND_IN_FIRST: "You need to hand your current sword in to Kovac before pouring another.",
  METAL_LEVEL: ({ level, prefix }) => `You need a Smithing level of ${level} to add ${prefix.toLowerCase()} to the crucible.`,
  /** Not captured: the Wiki only says a boost for the mould has to last until the metal is poured. */
  MOULD_LEVEL: (level) => `You need a Smithing level of ${level} to pour metal into this mould.`,
};

const BUSY = 12393;
const CHAT = (162 << 16) | 568;
const menus = new WeakSet();
const amounts = new WeakSet();
const boxOwners = new WeakSet();
const boxes = new WeakSet();
/** Player -> the menu, prompt or box that is up. */
const visits = new Map();
/** Player -> the lever pull or pour under way. It goes on while they walk, use an item or open a window. */
const jobs = new Map();

function begin(player, fields = {}) {
  drop(player);
  const visit = { ...Shared.station(player), metal: counts(player), ...fields };
  visits.set(player, visit);
  return visit;
}

function beginJob(player, fields) {
  const job = { ...Shared.station(player), metal: counts(player), ...fields };
  jobs.set(player, job);
  return job;
}

function flowing(player) {
  return jobs.get(player)?.score !== undefined;
}

/** Whether busy is still this action's to clear: a window opened since has written its own. */
function ownsBusy(player, visit) {
  return !!visit.busy && visit.writes === player.getPacketSender().getBusyWrites();
}

function release(player, visit) {
  if (ownsBusy(player, visit)) player.getPacketSender().sendVarbit(BUSY, 0);
  visit.busy = false;
}

/** Lets go of a question that another one of ours takes the place of. */
function drop(player) {
  const visit = visits.get(player);
  if (!visit) return;
  visits.delete(player);
  release(player, visit);
}

function interrupted({ player, reason }) {
  if (reason === "teleport") stop({ player });
}

function stop({ player }) {
  retire({ player });
  stopJob(player);
}

/** Calls the lever pull or pour off: the metal stays where it was. */
function stopJob(player) {
  const job = jobs.get(player);
  if (!job) return;
  jobs.delete(player);
  release(player, job);
  if (job.scored && Shared.get(player, Shared.VARBIT.ALLOY_DIFFICULTY) === job.score)
    Shared.set(player, Shared.VARBIT.ALLOY_DIFFICULTY, job.previous);
}

function working(player, job) {
  if (!job || jobs.get(player) !== job) return false;
  if (Shared.undisturbed(player, job) && sameMetal(player, job)) return true;
  stopJob(player);
  return false;
}

function sameMetal(player, visit) {
  return counts(player).every((n, i) => n === visit.metal[i]);
}

function retire({ player }) {
  const visit = visits.get(player);
  if (!visit) return;
  visits.delete(player);
  const sender = player.getPacketSender();
  release(player, visit);
  if (visit.owner) sender.closeChatboxFor(visit.owner, visit.mount);
  if (visit.amount && player.getEnteredAmountAction() === visit.amount) {
    if (player.getEnteredSyntaxAction()) player.setEnteredAmountAction(null);
    else sender.abortInputPrompt();
  }
  if (visit.menu && player.getCreationMenu() === visit.menu) {
    if (sender.getSubInterfaceAt(CHAT) === visit.mount) sender.closeCreationMenu();
    else player.setCreationMenu(null);
  }
}

function valid(player, visit) {
  if (!visit || visits.get(player) !== visit) return false;
  // The metal is in already when a receipt shows, so nothing hangs on where the player is.
  if (visit.receipt || (Shared.atStation(player, visit) && sameMetal(player, visit)
      && (!visit.amount || player.getEnteredAmountAction() === visit.amount))) return true;
  retire({ player });
  return false;
}

function tick(player) {
  working(player, jobs.get(player));
  watch(player);
}

function watch(player) {
  const visit = visits.get(player);
  if (!valid(player, visit)) return;
  // Wielding an item or an emote leaves the menu on screen but takes its recipe.
  const gone = visit.menu && player.getCreationMenu() !== visit.menu;
  if (gone || (visit.mount && visit.mount !== player.getPacketSender().getSubInterfaceAt(CHAT))) retire({ player });
}

function shutdown() {
  for (const player of new Set([...visits.keys(), ...jobs.keys()])) stop({ player });
}

function staleReply(player, group, clicked) {
  if (group < 0 || clicked === undefined) return false;
  const current = player.getPacketSender().getSubInterfaceAt(CHAT);
  if (clicked === current) return false;
  // Issued mounts outlive visits. Core owns shared prompts and native option replies.
  return [clicked, current].some(mount => mount?.groupId === group && (menus.has(mount) || boxes.has(mount)));
}

function input(event) {
  const { player, packet, clickedAmount, clickedMount } = event;
  const visit = visits.get(player);
  if (packet.type === "dialogue_amount" && "clickedAmount" in event
      && (amounts.has(clickedAmount) || amounts.has(player.getEnteredAmountAction()))
      && clickedAmount !== player.getEnteredAmountAction()) {
    event.handled = true;
    return;
  }
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  if (staleReply(player, group, clickedMount)) {
    event.handled = true;
    return;
  }
  if (!visit) return;
  if (["move", "interface_close"].includes(packet.type)
      || (packet.type === "movement_input" && packet.active)) return retire({ player });
  // CreationMenu consumes its own packet. Check its source again in the callback.
  if (visit.menu && group === visit.mount?.groupId) visit.clicked = clickedMount;
  watch(player);
}

function ask(player, title, ...options) {
  let visit;
  function beforeSelect() {
    if (!valid(player, visit)) return false;
    visits.delete(player);
    return true;
  }
  const sender = player.getPacketSender(), owner = {};
  if (sender.withChatboxOwner(owner, () =>
    Shared.core().MultiChatboxPrompt.showPrompt("GiantsFoundry", player, title, options, beforeSelect))) {
    visit = begin(player, { owner, mount: sender.getSubInterfaceAt(CHAT) });
  }
}

// Play redisplays the same entry via send(). Record its new mount before input can queue.
function boxLine(Dialogue, ...args) {
  const line = new Dialogue(0, ...args);
  const send = line.send.bind(line);
  line.send = player => {
    const sender = player.getPacketSender();
    send(player);
    const owner = sender.getChatboxOwner();
    const mount = sender.getSubInterfaceAt(CHAT);
    if (!mount || !boxOwners.has(owner)) return;
    boxes.add(mount);
    const visit = visits.get(player);
    if (visit?.owner === owner) visit.mount = mount;
  };
  return line;
}

function startBox(player, chain) {
  const owner = {};
  boxOwners.add(owner);
  player.getDialogueManager().startDialogues(chain, owner);
  return owner;
}

function say(player, Dialogue, ...args) {
  const { DialogueChainBuilder, EndDialogue } = Shared.core();
  startBox(player, new DialogueChainBuilder().add(boxLine(Dialogue, ...args), new EndDialogue(1)));
}

function statement(player, text) {
  say(player, Shared.core().StatementDialogue, text);
}

function playerSays(player, text, expression) {
  say(player, Shared.core().PlayerDialogue, text, expression);
}

function showBox(player, chain, next, fields = {}) {
  const { ActionDialogue } = Shared.core();
  let visit;
  chain.add(new ActionDialogue(1, { execute() {
    if (!valid(player, visit)) return;
    visits.delete(player);
    release(player, visit);
    next();
  } }));
  const owner = startBox(player, chain);
  const mount = player.getPacketSender().getSubInterfaceAt(CHAT);
  visit = begin(player, { owner, mount, ...fields });
}

/** What an item is worth in the crucible: its metal (index into DATA.metals) and bars each. */
function metalValue(itemId) {
  const { ItemDefinition } = Shared.core();
  const definition = ItemDefinition.forId(itemId);
  if (!definition || definition.isNoted?.()) return null;
  const name = definition.getName();
  for (let metal = 0; metal < DATA.metals.length; metal++) {
    const spec = DATA.metals[metal];
    if (name === spec.bar) return { metal, bars: 1, bar: true };
    if (!name.startsWith(`${spec.prefix} `)) continue;
    const bars = DATA.items[name.slice(spec.prefix.length + 1)];
    if (bars) return { metal, bars, bar: false };
  }
  return null;
}

function counts(player) {
  return DATA.metals.map((_, metal) => Shared.get(player, Shared.VARBIT.METAL_COUNT_FIRST + metal));
}

function total(player) {
  return counts(player).reduce((sum, value) => sum + value, 0);
}

/**
 * The alloy's score (Wiki): the two most common metals count, ties going to the better metal;
 * each gives V = 10 * tier * amount / 28 and the score is floor((floor(10 V1) + floor(10 V2) +
 * floor(V1 * V2)) / 10). Pure metals score 10 (bronze) to 60 (rune); 14 adamant + 14 rune, 130.
 */
function metalScore(amounts) {
  const ranked = amounts
    .map((amount, metal) => ({ amount, tier: DATA.metals[metal].tier }))
    .filter((entry) => entry.amount > 0)
    .sort((a, b) => b.amount - a.amount || b.tier - a.tier);
  const [v1, v2] = [ranked[0], ranked[1]].map((entry) => (entry ? (10 * entry.tier * entry.amount) / CAPACITY : 0));
  return Math.floor((Math.floor(10 * v1) + Math.floor(10 * v2) + Math.floor(v1 * v2)) / 10);
}

function refreshState(player) {
  const amount = total(player);
  Shared.set(player, Shared.VARBIT.CRUCIBLE_STATE, amount >= CAPACITY ? STATE.FULL : amount > 0 ? STATE.PARTIAL : STATE.EMPTY);
}

function clear(player) {
  for (let metal = 0; metal < DATA.metals.length; metal++) Shared.set(player, Shared.VARBIT.METAL_COUNT_FIRST + metal, 0);
  refreshState(player);
}

function canSmelt(player, metal) {
  return Shared.currentLevel(player, "SMITHING") >= DATA.metals[metal].level;
}

/** Pulls the lever and, three ticks later, melts the selected copies into the crucible. False when it does not start. */
function melt(player, itemId, value, batch, busy = false) {
  const { DialogueChainBuilder, ItemStatementDialogue, DoubleItemStatementDialogue } = Shared.core();
  if (jobs.has(player) || !batch.length) return false;
  const job = beginJob(player, { busy });
  Shared.animate(player, ANIM_LEVER);
  Shared.sound(player, SOUND_LEVER);
  Shared.later(ADD_DELAY, () => {
    if (!working(player, job)) return;
    if (!canSmelt(player, value.metal)) {
      stopJob(player);
      statement(player, MESSAGE.METAL_LEVEL(DATA.metals[value.metal]));
      return;
    }
    if (!takePlain(player, itemId, batch)) return stopJob(player);
    jobs.delete(player);
    const taken = batch.reduce((sum, copy) => sum + copy.take, 0);
    player.getInventory().refreshItems();
    const worth = taken * value.bars;
    const space = Math.max(0, CAPACITY - total(player));
    const varbit = Shared.VARBIT.METAL_COUNT_FIRST + value.metal;
    Shared.set(player, varbit, Shared.get(player, varbit) + Math.min(worth, space));
    refreshState(player);
    Shared.step(player, total(player) >= CAPACITY ? "crucible-full" : "metal-added");
    const metal = DATA.metals[value.metal];
    const name = Shared.itemName(itemId);
    const barId = barItemId(value.metal);
    const chain = new DialogueChainBuilder();
    if (value.bar) {
      chain.add(boxLine(ItemStatementDialogue, itemId, `You add ${taken} ${taken > 1 ? `${name}s` : name} to the crucible.`));
    } else {
      const plural = taken > 1 ? `${name}s` : name;
      chain.add(boxLine(DoubleItemStatementDialogue, itemId, barId,
        `You add ${taken} ${plural} to the crucible,<br>worth ${worth} ${metal.bar}s.`));
    }
    showBox(player, chain, () => afterAdding(player), { receipt: true, busy: ownsBusy(player, job) });
  });
  return true;
}

function afterAdding(player) {
  const left = CAPACITY - total(player);
  if (left <= 0) {
    statement(player, MESSAGE.FULL);
    return;
  }
  player.getPacketSender().sendInterfaceRemoval();
  player.sendMessage(MESSAGE.NEED_MORE(left));
}

function barItemId(metal) {
  return itemIdByName(DATA.metals[metal].bar);
}

const barIds = new Map();

function itemIdByName(name) {
  if (barIds.has(name)) return barIds.get(name);
  const { ItemIdentifiers } = Shared.core();
  const key = name.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const id = Number(ItemIdentifiers[key]);
  barIds.set(name, Number.isInteger(id) ? id : -1);
  return barIds.get(name);
}

/** Melts after asking, when the metal would spill over the top. */
function addWithConfirm(player, itemId, value, copies, amount) {
  const batch = selectBatch(copies, amount);
  const count = batch.reduce((sum, copy) => sum + copy.take, 0);
  if (count <= 0) return;
  const space = CAPACITY - total(player);
  const lost = count * value.bars - space;
  if (lost <= 0) {
    melt(player, itemId, value, batch);
    return;
  }
  const { DialogueChainBuilder, ItemStatementDialogue } = Shared.core();
  const metal = DATA.metals[value.metal].bar.replace(/ bar$/, "");
  const chain = new DialogueChainBuilder().add(boxLine(ItemStatementDialogue, itemId, MESSAGE.OVERFLOW(lost, metal)));
  showBox(player, chain, () => ask(player, "Select an Option",
    "No.", () => player.getPacketSender().sendInterfaceRemoval(),
    "Yes.", () => melt(player, itemId, value, batch)));
}

/** Asks whether anything (Sleeping Giants) refuses to let the player "fill" or "empty" the crucible just now. */
function refused(player, action) {
  const request = { player, action, refusal: null };
  Shared.api().emitCustomEvent("giants-foundry:crucible", request);
  if (!request.refusal) return false;
  playerSays(player, request.refusal, request.expression);
  return true;
}

/** Whether the player may put anything in at all, said before what the item is matters. */
function mayFill(player) {
  if (!Shared.questComplete(player)) {
    playerSays(player, "Maybe I should talk with Kovac first before messing around with anything.");
    return false;
  }
  return !refused(player, "fill");
}

/** Common checks before metal goes in. False when it can't. */
function canFill(player, value) {
  if (!mayFill(player)) return false;
  if (total(player) >= CAPACITY) {
    statement(player, MESSAGE.ALREADY_FULL);
    return false;
  }
  if (value && !canSmelt(player, value.metal)) {
    statement(player, MESSAGE.METAL_LEVEL(DATA.metals[value.metal]));
    return false;
  }
  return true;
}

function promptAmount(player, callback) {
  if (player.getEnteredAmountAction?.() != null) return;
  let visit;
  const amount = { execute(value) {
    if (!valid(player, visit)) return;
    visits.delete(player);
    callback(value);
  } };
  amounts.add(amount);
  player.setEnteredAmountAction(amount);
  player.getPacketSender().sendEnterAmountPrompt("How many would you like to add?");
  visit = begin(player, { amount });
}

/** Item-on-object hooks see every use; this one takes metal used on the crucible. */
function useOnCrucible(event) {
  const { player, itemId, objectId } = event;
  if (event.handled || objectId !== Shared.OBJECT.CRUCIBLE_MULTI) return;
  const value = metalValue(itemId);
  event.handled = true;
  if (!value) {
    if (mayFill(player)) statement(player, MESSAGE.NOT_METAL);
    return;
  }
  if (!canFill(player, value)) return;
  const copies = plainCopies(player, itemId, event.item);
  const held = copies.reduce((sum, copy) => sum + copy.held, 0);
  if (held <= 0) {
    statement(player, PRESET_TEXT);
    return;
  }
  if (held <= 1) {
    addWithConfirm(player, itemId, value, copies, 1);
    return;
  }
  const choose = (amount) => () => addWithConfirm(player, itemId, value, copies, amount);
  const options = ["1", choose(1)];
  if (held >= 5) options.push("5", choose(5));
  options.push("X", () => promptAmount(player, (amount) => { if (amount > 0) addWithConfirm(player, itemId, value, copies, amount); }));
  options.push("All", choose(held));
  ask(player, "How many would you like to add?", ...options);
}

/** The make-x menu's verb for the crucible: "Smelt" (rsprox_transcripts/227/00096.txt, 227/00565.txt: script 2046 mode 13). */
const FILL_MENU_MODE = 13;

/** Fill: pick a bar from the make-x menu; it never overflows (the quantity is capped). */
function fill({ player }) {
  if (!canFill(player, null)) return;
  drop(player);
  const { CreationMenu } = Shared.core();
  const bars = DATA.metals.map((_, metal) => barItemId(metal));
  const space = CAPACITY - total(player);
  let visit;
  const menu = new CreationMenu("What metal would you like to add?", bars, {
    execute(itemId, amount) {
      if (!valid(player, visit)) return;
      if (visit.clicked !== undefined && visit.clicked !== visit.mount) return retire({ player });
      visits.delete(player);
      if (!fillWith(player, itemId, amount, ownsBusy(player, visit))) release(player, visit);
    },
  }, { mode: FILL_MENU_MODE, maxAmount: space, lastAmount: space });
  const sender = player.getPacketSender();
  sender.sendCreationMenu(menu);
  if (player.getCreationMenu() !== menu) return;
  const busy = !sender.getVarbit(BUSY);
  if (busy) sender.sendVarbit(BUSY, 1);
  const mount = sender.getSubInterfaceAt(CHAT);
  if (mount) menus.add(mount);
  visit = begin(player, { menu, busy, mount });
}

/** Whether the lever was pulled, which then clears busy. */
function fillWith(player, itemId, amount, busy) {
  player.getPacketSender().closeCreationMenu?.();
  const value = metalValue(itemId);
  if (!value || !canFill(player, value)) return false;
  if (player.getInventory().getAmount(itemId) <= 0) {
    say(player, Shared.core().ItemStatementDialogue, itemId, MESSAGE.NONE_HELD(Shared.itemName(itemId)));
    return false;
  }
  return melt(player, itemId, value, selectBatch(plainCopies(player, itemId), Math.min(amount, CAPACITY - total(player))), busy);
}

/** The six counts as live reports them (recording 105403 tick 3590). */
function contents(player) {
  const [bronze, iron, steel, mithril, adamant, rune] = counts(player);
  return `The crucible currently contains ${total(player)} / ${CAPACITY} metals:<br>`
    + `${bronze} x Bronze, ${iron} x Iron, ${steel} x Steel, <br>`
    + `${mithril} x Mithril, ${adamant} x Adamant, ${rune} x Rune.`;
}

/** Check: says what is in the crucible, in a message box and the chat. */
function check({ player }) {
  const text = contents(player);
  player.sendMessage(text);
  statement(player, text);
}

/** Empty (no capture past the quest's refusal): everything inside is lost (Wiki), so it asks first. */
function empty({ player }) {
  if (refused(player, "empty")) return;
  if (total(player) <= 0) {
    player.sendMessage("The crucible is empty.");
    return;
  }
  ask(player, "Empty the crucible? Its metal will be lost.",
    "Yes.", () => {
      player.getPacketSender().sendInterfaceRemoval();
      clear(player);
    },
    "No.", () => player.getPacketSender().sendInterfaceRemoval());
}

/** A preform still to be handed in: worn, stored, or waiting in the jig. */
function hasPreform(player) {
  return Shared.wornPreform(player)
    || Shared.get(player, Shared.VARBIT.PREFORM_STORED) === 1
    || Shared.get(player, Shared.VARBIT.MOULD_STATE) >= JIG.POURED
    || Shared.get(player, Shared.VARBIT.PREFORM_DIFFICULTY) > 0;
}

/** The mould's level when the player is under it now, or 0. */
function missingLevel(player, selection) {
  const level = Mould.levelOf(selection);
  return Shared.currentLevel(player, "SMITHING") < level ? level : 0;
}

function pour(event) {
  const { player, object } = event;
  if (!Shared.questComplete(player)) return false;
  if (jobs.has(player)) return true;
  if (hasPreform(player)) {
    statement(player, MESSAGE.HAND_IN_FIRST);
    return true;
  }
  if (Shared.get(player, Shared.VARBIT.MOULD_STATE) !== JIG.SET) {
    playerSays(player, MESSAGE.SET_MOULD_FIRST);
    return true;
  }
  const selection = Mould.selectionOf(player);
  const missing = missingLevel(player, selection);
  if (missing) {
    statement(player, MESSAGE.MOULD_LEVEL(missing));
    return true;
  }
  if (!Mould.eligibleSelection(player, selection)) {
    playerSays(player, MESSAGE.SET_MOULD_FIRST);
    return true;
  }
  if (total(player) !== CAPACITY) {
    player.sendMessage(MESSAGE.NEED_MORE(CAPACITY - total(player)));
    return true;
  }
  Shared.animate(player, ANIM_PUSH);
  Shared.sound(player, SOUND_POUR);
  player.getPacketSender().sendObjectAnimation(object, { id: LOC_ANIM_POUR });
  const score = Shared.field(player, "tutorial", false) === true ? 5 : metalScore(counts(player));
  drop(player);
  const sender = player.getPacketSender();
  const busy = !sender.getVarbit(BUSY);
  if (busy) sender.sendVarbit(BUSY, 1);
  const job = beginJob(player, { busy, score, previous: Shared.get(player, Shared.VARBIT.ALLOY_DIFFICULTY) });
  function pouring() {
    if (!working(player, job)) return false;
    if (!hasPreform(player) && Shared.get(player, Shared.VARBIT.MOULD_STATE) === JIG.SET
        && Mould.selectionOf(player).every((index, tab) => index === selection[tab])
        && Mould.eligibleSelection(player, selection)) return true;
    stopJob(player);
    // A chat line, not a box: the smith may be talking or have a window open by now.
    const level = missingLevel(player, selection);
    if (level) player.sendMessage(MESSAGE.MOULD_LEVEL(level));
    return false;
  }
  Shared.later(POUR_SCORE_DELAY, () => {
    if (!pouring()) return;
    Shared.set(player, Shared.VARBIT.ALLOY_DIFFICULTY, score);
    job.scored = true;
    release(player, job);
  });
  Shared.later(POUR_ARRIVE_DELAY, () => {
    if (!pouring()) return;
    jobs.delete(player);
    Shared.set(player, Shared.VARBIT.MOULD_STATE, JIG.POURED);
    clear(player);
    Shared.setField(player, POURED_AT, Shared.tick());
    Shared.step(player, "poured");
  });
  return true;
}

module.exports = function attachCrucible(api) {
  Shared.onTick(tick);
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("player:interaction-cleared", interrupted);
  api.onCustomEvent("player:death-announce", stop);
  api.onCustomEvent("giants-foundry:leave", stop);
  api.onPlayerLogout(stop);
  api.onServerShutdown(shutdown);
  api.onObjectInteraction("Crucible (empty)", { Fill: fill, Check: check, Empty: empty });
  api.onObjectInteraction("Crucible (partially full)", { Fill: fill, Check: check, Empty: empty });
  api.onObjectInteraction("Crucible (full)", { Pour: pour, Check: check, Empty: empty });
  api.onItemOnObject(useOnCrucible, { noted: false });
};

Object.assign(module.exports, { flowing, FILL_MENU_MODE, hasPreform, metalValue, metalScore, counts, total, clear, POURED_AT, JIG, CAPACITY, MESSAGE });
