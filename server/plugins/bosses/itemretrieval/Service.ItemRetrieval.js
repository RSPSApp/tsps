/**
 * An Item Retrieval Service (Wiki: Item Retrieval Service) for a boss whose deaths leave no grave: Orrvor quo Maten
 * for the Alchemical Hydra and the magical chest for the Grotesque Guardians. Each boss's Retrieval unit gives its
 * keeper, fee and lines; everything else is here:
 * - an unsafe death in the boss's area stores every lost item, untradeables included, instead of a grave; another
 *   unsafe death anywhere loses what was held, paid for or not;
 * - gravestone_retrieval (602) over inv gravestone (525) shows them: its button first takes the fee, then everything
 *   that fits. Items can also be taken one at a time once it is paid for, and what is left stays paid for;
 * - Discard-All asks twice (rsprox 236/911325 t5436-5440).
 * The fee comes from Death's Coffer first, then the inventory or the bank, then coins among the items held (Wiki).
 *
 * The death-drops hook takes the items before Gravestones does (plugins load in path order: bosses/ before world/).
 */
const StorageDeaths = require("../../items/storage/Events.StorageItems");
const { examineItem } = require("../../../src/main/typescript/elvarg/game/content/ExaminePrice");

const MAX_STACK = 2147483647;
const INV = 525;
const SLOTS = 120;
const EMPTY = -1;
const PAID_SCRIPT = 3478;
const MAIN_MODAL_OPEN = 2524;
const MODAL = 0;
const TAKE_OP = 2;
const EXAMINE_OP = 10;
const EVENTS = (1 << 2) | (1 << 9) | (1 << 10);
const SOUND = { discardMenu: 2394, discarded: 1487 };
const MESSAGE = {
  cannotPay: "You don't have enough coins with you or in your bank to pay the fee.",
  full: "Your inventory is too full.",
  empty: "There's nothing to take.",
};

const amountOf = (entries) => entries.filter((entry) => entry?.amount > 0);
const copyMeta = (meta) => (meta ? JSON.parse(JSON.stringify(meta)) : null);

/** Lost items as stacks, meta kept: two of a potion stay one entry of two, as recorded; at most 2^31-1 a stack. */
function records(items) {
  const out = [];
  for (const item of items) {
    const meta = copyMeta(item.getMeta?.());
    const record = { id: item.getId(), amount: item.getAmount(), ...(meta && { meta }) };
    const same = out.find((r) => r.id === record.id && r.amount < MAX_STACK && JSON.stringify(r.meta ?? null) === JSON.stringify(meta));
    if (same) {
      const moved = Math.min(record.amount, MAX_STACK - same.amount);
      same.amount += moved;
      record.amount -= moved;
    }
    if (record.amount > 0) out.push(record);
  }
  return out;
}

/**
 * @param {object} service
 * @param {string} service.attribute the saved items' attribute
 * @param {number} service.fee in coins
 * @param {{ unpaid: number, paid: number }} service.states the interface's varp if1 (cache enum 1753 has their titles)
 * @param {(player) => boolean} service.inside whether a death now is in the boss's area
 * @param {string} service.retrieved the line after a death that stored something
 * @param {string} [service.lostAgain] the line when another death loses what was held
 * @param {string} service.reminder the login line
 */
function createItemRetrieval(service) {
  const { attribute, fee, states } = service;
  const component = {};
  const varp = {};
  let api = null;
  let core = null;

  /** { items: [{ id, amount, meta? } or null], paid }, or null when nothing is held. */
  function held(player) {
    const value = player.getAttribute?.(attribute);
    return Array.isArray(value?.items) && amountOf(value.items).length > 0 ? value : null;
  }

  function setHeld(player, value) {
    player.setAttribute(attribute, value && amountOf(value.items).length > 0 ? value : null);
  }

  /** What is held and what the player carries change together, so both are saved at once. */
  function save(player) {
    api.emitCustomEvent("persistence:save", { player, reason: attribute });
  }

  /** Only unsafe deaths get here, those that lose nothing included. A PvP death's items are the killer's. */
  function deathDrops(event) {
    const { player, killer } = event;
    if (held(player)) {
      setHeld(player, null);
      if (service.lostAgain) player.sendMessage(service.lostAgain);
    }
    if ((killer && killer !== player) || !service.inside(player)) return;
    // The contents of a container the death empties go with it; StorageItems' own hook runs after this one.
    StorageDeaths.deathDrops(event);
    const lost = records([...event.items, ...event.untradeables]);
    event.items.length = 0;
    event.untradeables.length = 0;
    setHeld(player, { items: lost, paid: false });
    if (held(player)) announce(player);
  }

  /** Recorded the tick after "Oh dear, you are dead!". */
  function announce(player) {
    const { Task, TaskManager } = core;
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(1, player, false);
      }
      execute() {
        this.stop();
        if (held(player)) player.sendMessage(service.retrieved);
      }
    })());
  }

  // ---------------------------------------------------------------- the interface

  /** The interface is shared by every service: whichever opened it answers its clicks. */
  function isOurs(player) {
    return player.__retrievalOwner === attribute && player.getPacketSender().isSubInterfaceOpen(component.items >>> 16);
  }

  function coffer(player) {
    const state = { player, coffer: 0 };
    api.emitCustomEvent("gravestones:state", state);
    return Math.max(0, state.coffer || 0);
  }

  function sendContents(player) {
    const lot = held(player);
    const entries = lot?.items ?? [];
    const present = amountOf(entries);
    const value = present.reduce((sum, { id, amount }) => sum + Math.max(0, core.ItemDefinition.forId(id).getGrandExchangeValue?.() ?? 0) * amount, 0);
    const summary = `Stack count: <col=ffffff>${present.length}</col><br>Guide value: <col=ffffff>${value.toLocaleString("en-GB")}</col>`;
    const sender = player.getPacketSender();
    sender.sendConfig(varp.if1, !lot ? EMPTY : lot.paid ? states.paid : states.unpaid);
    sender.sendInventory(INV, SLOTS, entries);
    sender.sendString(present.length > 0 ? `${summary} (approximately)` : summary, component.info);
  }

  function open(player) {
    const lot = held(player);
    // Slots stay put while the interface is open, so a click never lands on another item.
    if (lot) lot.items = amountOf(lot.items);
    player.__retrievalOwner = attribute;
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    sender.sendConfig(varp.if3, 0); // no Bank-All, as recorded
    sender.sendConfig(varp.if2, coffer(player));
    sender.sendInterfaceScript(MAIN_MODAL_OPEN, [-1, -1]);
    sender.sendSubInterface(component.mainModal, component.items >>> 16, MODAL);
    sender.sendInterfaceFlagsRange(component.items, 0, SLOTS - 1, EVENTS);
    sendContents(player);
  }

  /** The shared death-fee payment: one source covers `amount`, Death's Coffer first. */
  function payFee(player, amount) {
    const request = { player, amount, office: false, source: null, message: null };
    api.emitCustomEvent("gravestones:pay-fee", request);
    return request;
  }

  function payFromHeld(lot, amount) {
    const coins = lot.items.filter((entry) => entry?.id === core.ItemIdentifiers.COINS);
    if (coins.reduce((sum, entry) => sum + entry.amount, 0) < amount) return null;
    let due = amount;
    for (const entry of coins) {
      const taken = Math.min(entry.amount, due);
      entry.amount -= taken;
      due -= taken;
    }
    lot.items = lot.items.map((entry) => (entry?.amount > 0 ? entry : null));
    return { source: "held", message: `Payment has been taken from your stored items: ${amount.toLocaleString("en-GB")} x Coins` };
  }

  function pay(player, lot) {
    const fromCoffer = Math.min(fee, coffer(player));
    const payments = fromCoffer > 0 ? [payFee(player, fromCoffer)] : [];
    if (fromCoffer < fee) {
      let rest = payFee(player, fee - fromCoffer);
      if (!rest.source) rest = payFromHeld(lot, fee - fromCoffer);
      if (!rest) {
        if (fromCoffer > 0) api.emitCustomEvent("gravestones:coffer-adjust", { player, amount: fromCoffer, ok: false });
        player.sendMessage(MESSAGE.cannotPay);
        return;
      }
      payments.push(rest);
    }
    setHeld(player, { ...lot, paid: true });
    save(player);
    for (const { message } of payments) if (message) player.sendMessage(message);
    sendContents(player);
    const sender = player.getPacketSender();
    sender.sendConfig(varp.if2, coffer(player));
    sender.sendInterfaceScript(PAID_SCRIPT, [fee, coffer(player)]);
  }

  /** Moves as much of these entries as fits into the inventory. */
  function take(player, lot, entries) {
    const inventory = player.getInventory();
    let left = false;
    for (const entry of entries) {
      const count = Math.min(entry.amount, inventory.getAddableAmount(new core.Item(entry.id, entry.amount, entry.meta ?? null)));
      if (count > 0) inventory.add(new core.Item(entry.id, count, entry.meta ?? null), false);
      entry.amount -= Math.max(0, count);
      left ||= entry.amount > 0;
    }
    inventory.refreshItems();
    lot.items = lot.items.map((entry) => (entry?.amount > 0 ? entry : null));
    setHeld(player, lot);
    save(player);
    if (left) player.sendMessage(MESSAGE.full);
    sendContents(player);
  }

  function button({ player }) {
    if (!isOurs(player)) return false;
    const lot = held(player);
    if (!lot) player.sendMessage(MESSAGE.empty);
    else if (!lot.paid) pay(player, lot);
    else take(player, lot, amountOf(lot.items));
    return true;
  }

  function clickItem({ player, slot, itemId, opId, action }) {
    if (!isOurs(player)) return false;
    const lot = held(player);
    const entry = lot?.items[slot];
    if (!entry || (itemId > 0 && itemId !== entry.id)) return true;
    const op = opId ?? action;
    if (op === EXAMINE_OP) examineItem(player, entry.id, entry.amount);
    else if (op === TAKE_OP) {
      if (lot.paid) take(player, lot, [entry]);
      else pay(player, lot);
    }
    return true;
  }

  /** A menu whose `yes`th option goes on; the other closes it. */
  function ask(player, title, options, yes, action) {
    const { DialogueChainBuilder, OptionDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, {
      executeOption: (option) => {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === yes) action();
      },
    }, ...options).setTitle(title)));
  }

  function discardAll({ player }) {
    if (!isOurs(player)) return false;
    const lot = held(player);
    if (!lot) return true;
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    ask(player, "Are you sure you want to discard everything?", ["Yes, discard everything.", "No, I'll keep my stuff."], 1, () => {
      sender.sendSound(SOUND.discardMenu, 1, 0);
      ask(player, "Are you REALLY sure you want to discard everything?", ["No, I'll keep my stuff.", "Yes, REALLY discard everything."], 2, () => {
        if (held(player) !== lot) return;
        setHeld(player, null);
        save(player);
        sender.sendSound(SOUND.discarded, 1, 0);
        open(player);
      });
    });
    return true;
  }

  // ---------------------------------------------------------------- the rest of the game

  /** Logging in with items held, unless All Settings' retrieval warning is off (as the other services'). */
  function loginReminder({ player }) {
    if (!held(player)) return;
    const varbit = core.CacheDefinitions.getVarbitId("option_item_retrieval_warning_disabled");
    if (varbit != null && player.getPacketSender().getVarbit?.(varbit) === 1) return;
    player.sendMessage(service.reminder);
  }

  /** Generic read-only view of what is held (clue capacity and the like). */
  function retrievalItems({ player, items }) {
    for (const { id, amount } of amountOf(held(player)?.items ?? [])) items.push({ itemId: id, amount });
  }

  /**
   * "group-ironman:wipe-tradeables" { player, lost(id, amount) }: a leaver who stays a ranked Group Ironman loses what
   * is held that they lose (Wiki, Group Ironman Mode: "Items in an Item Retrieval Service").
   */
  function wipeForGroupIronman({ player, lost }) {
    const lot = held(player);
    if (!lot || typeof lost !== "function") return;
    const items = lot.items.map((entry) => (entry && lost(entry.id, entry.amount) ? null : entry));
    if (items.some((entry, slot) => entry !== lot.items[slot])) setHeld(player, { ...lot, items });
  }

  function attach(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    const { CacheDefinitions } = core;
    for (const name of ["items", "button", "discard", "info"]) component[name] = CacheDefinitions.getComponentId(`gravestone_retrieval:${name}`);
    component.mainModal = CacheDefinitions.getComponentId("toplevel_osrs_stretch:mainmodal");
    for (const name of ["if1", "if2", "if3"]) varp[name] = CacheDefinitions.getVarpId(name);
    api.persistAttribute(attribute);
    api.onPlayerDeathDrops(deathDrops);
    api.onInterfaceActionButton(component.button, button);
    api.onInterfaceActionButton(component.items, clickItem);
    api.onInterfaceActionButton(component.discard, discardAll);
    api.onPlayerLogin(loginReminder);
    api.onCustomEvent("item-retrieval:items", retrievalItems);
    api.onCustomEvent("group-ironman:wipe-tradeables", wipeForGroupIronman);
  }

  return { attach, held, open, deathDrops, wipeForGroupIronman, fee, attribute };
}

module.exports = { createItemRetrieval };
