/**
 * An Item Retrieval Service (Wiki: Item Retrieval Service) for a boss whose deaths leave no grave: Orrvor quo Maten
 * for the Alchemical Hydra and the magical chest for the Grotesque Guardians. Each boss's Retrieval unit gives its
 * keeper, fee and lines; everything else is here:
 * - an unsafe death in the boss's area stores every lost item, untradeables included, instead of a grave; another
 *   unsafe death anywhere loses what was held, paid for or not;
 * - gravestone_retrieval (602) over inv gravestone (525) shows them: its button first asks for the fee, then takes
 *   everything that fits. Items can also be taken one at a time once it is paid for, and what is left stays paid for;
 * - Discard-All asks twice (rsprox 236/911325 t5436-5440).
 * The fee comes from Death's Coffer, then the inventory, each paying what it can. Coins among the items held pay the
 * rest if they cover all of it, otherwise the bank does. Every recorded death fee fits: the table is in
 * docs/alchemical-hydra.md, "Paying the fee".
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
/** All Settings "Show confirmation when paying for items from gravestone"; varbit gravestone_disable_warning, asked while 0. */
const PAY_CONFIRM_SETTING = 192;
const SOUND = { discardMenu: 2394, discarded: 1487 };
const MESSAGE = {
  cannotPay: "You don't have enough coins with you or in your bank to pay the fee.",
  locked: "You must first pay to unlock the items. Click the <col=ff0000>padlock</col> button.",
  full: "Your inventory is too full.",
  empty: "There's nothing to take.",
};

const coinText = (amount) => `${amount.toLocaleString("en-GB")} x Coins`;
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
 * Whether a death is `inside(player, location)`, asked when the player starts dying rather than when the items drop
 * four ticks later: a boss' death in between (a quest's) can take the player out of its area, and a death that began
 * outside stays outside wherever the player then is. A death that isn't the engine's (no before-death, or not dying
 * any more) is asked at once.
 */
function insideAtDeath(api, inside) {
  const atStart = new WeakMap();
  api.onPlayerBeforeDeath?.(({ player }) => atStart.set(player, Boolean(inside(player, player.getLocation()))));
  return (player, location) => (player.isDyingReturn?.() === true && atStart.has(player) ? atStart.get(player) : Boolean(inside(player, location)));
}

/**
 * @param {object} service
 * @param {string} service.attribute the saved items' attribute
 * @param {number} service.fee in coins
 * @param {{ unpaid: number, paid: number }} service.states the interface's varp if1 (cache enum 1753 has their titles)
 * @param {(player) => boolean} service.inside whether a death now is in the boss's area (insideAtDeath asks it)
 * @param {string} service.retrieved the line after a death that stored something
 * @param {string} [service.lostAgain] the line when another death loses what was held
 * @param {string} service.reminder the login line
 */
function createItemRetrieval(service) {
  const { attribute, fee, states } = service;
  const component = {};
  const varp = {};
  let dontAskVarbit = -1;
  let api = null;
  let core = null;
  let insideNow = () => false;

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

  /** An unsafe death anywhere loses what is held. "item-retrieval:unsafe-death" { player } is a raid's, which isn't the engine's. */
  function lose({ player }) {
    if (!held(player)) return;
    setHeld(player, null);
    if (service.lostAgain) player.sendMessage(service.lostAgain);
  }

  /** Only unsafe deaths get here, those that lose nothing included. A PvP death's items are the killer's. */
  function deathDrops(event) {
    const { player, killer } = event;
    lose({ player });
    if ((killer && killer !== player) || !insideNow(player, event.location)) return;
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

  const storedCoins = (lot) => lot.items.filter((entry) => entry?.id === core.ItemIdentifiers.COINS);

  function bankedCoins(player) {
    const tab = core.Bank.getTabForItem(player, core.ItemIdentifiers.COINS);
    return tab == null || tab < 0 ? 0 : player.getBank(tab)?.getAmount(core.ItemIdentifiers.COINS) ?? 0;
  }

  /** What each source pays of the fee, or null when they can't. */
  function split(player, lot) {
    const fromCoffer = Math.min(coffer(player), fee);
    const inventory = Math.min(player.getInventory().getAmount(core.ItemIdentifiers.COINS), fee - fromCoffer);
    const due = fee - fromCoffer - inventory;
    if (storedCoins(lot).reduce((sum, { amount }) => sum + amount, 0) >= due) return { coffer: fromCoffer, inventory, stored: due, bank: 0 };
    return bankedCoins(player) >= due ? { coffer: fromCoffer, inventory, stored: 0, bank: due } : null;
  }

  /**
   * Takes the Coffer's, inventory's and bank's parts through the shared death-fee payment, which tries them in that
   * order, so each part comes from its own. False, and nothing taken, when one isn't paid: with the Gravestones plugin
   * off nobody answers.
   */
  function takeParts(player, parts, lines) {
    const taken = [];
    for (const amount of [parts.coffer, parts.inventory, parts.bank].filter((part) => part > 0)) {
      const request = { player, amount, office: false, source: null, message: null };
      api.emitCustomEvent("gravestones:pay-fee", request);
      if (!request.source) {
        for (const part of taken) giveBack(player, part);
        return false;
      }
      taken.push(request);
      if (request.source === "bank") lines.push(request.message);
    }
    return true;
  }

  function giveBack(player, { source, amount }) {
    if (source === "coffer") api.emitCustomEvent("gravestones:coffer-adjust", { player, amount, ok: false });
    else player.getInventory().adds(core.ItemIdentifiers.COINS, amount);
  }

  function payFromStored(lot, amount) {
    let due = amount;
    for (const entry of storedCoins(lot)) {
      const taken = Math.min(entry.amount, due);
      entry.amount -= taken;
      due -= taken;
    }
    lot.items = lot.items.map((entry) => (entry?.amount > 0 ? entry : null));
  }

  /** Live's line once anything but the bank paid any of it: the whole fee, and what the Coffer has left. */
  function chargeLine(player, parts) {
    if (parts.bank >= fee) return null;
    const line = `Death charges you ${coinText(fee)}.`;
    if (parts.coffer <= 0) return line;
    const left = coffer(player);
    return `${line} You have ${left > 0 ? `${coinText(left)} left` : "nothing left"} in Death's Coffer.`;
  }

  /**
   * The button while unpaid. Coins are asked for first, as recorded (227/910463, 234/03279), unless the player
   * chose not to be; a fee that Death's Coffer covers alone isn't (243/980001 t723).
   */
  function requestPayment(player, lot) {
    const parts = split(player, lot);
    if (!parts) player.sendMessage(MESSAGE.cannotPay);
    else if (parts.coffer >= fee || player.getPacketSender().getVarbit?.(dontAskVarbit) === 1) pay(player, lot);
    else {
      player.getPacketSender().sendInterfaceRemoval();
      const answered = (paying) => {
        if (held(player) !== lot || lot.paid) return;
        if (paying) pay(player, lot);
        open(player);
      };
      ask(player, `Pay ${coinText(fee)}?`, [
        [`Yes, pay ${coinText(fee)}.`, () => answered(true)],
        [`Yes, pay ${coinText(fee)} and don't ask me again..`, () => {
          api.emitCustomEvent("settings:set", { player, settingId: PAY_CONFIRM_SETTING, value: 1 });
          answered(true);
        }],
        ["No, don't pay.", () => answered(false)],
      ]);
    }
  }

  function pay(player, lot) {
    const parts = split(player, lot);
    const lines = [];
    if (!parts || !takeParts(player, parts, lines)) {
      player.sendMessage(MESSAGE.cannotPay);
      return;
    }
    payFromStored(lot, parts.stored);
    lines.push(chargeLine(player, parts));
    lot.paid = true;
    setHeld(player, lot);
    save(player);
    for (const line of lines) if (line) player.sendMessage(line);
    const sender = player.getPacketSender();
    sender.sendConfig(varp.if2, coffer(player));
    sendContents(player);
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
    else if (!lot.paid) requestPayment(player, lot);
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
      else player.sendMessage(MESSAGE.locked);
    }
    return true;
  }

  /** A menu of [option, action?]; every answer closes it. */
  function ask(player, title, choices) {
    const { DialogueChainBuilder, OptionDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, {
      executeOption: (option) => {
        player.getPacketSender().sendInterfaceRemoval();
        choices[Number(option) - 1]?.[1]?.();
      },
    }, ...choices.map(([text]) => text)).setTitle(title)));
  }

  function discardAll({ player }) {
    if (!isOurs(player)) return false;
    const lot = held(player);
    if (!lot) return true;
    const sender = player.getPacketSender();
    const discard = () => {
      if (held(player) !== lot) return;
      setHeld(player, null);
      save(player);
      sender.sendSound(SOUND.discarded, 1, 0);
      open(player);
    };
    const askAgain = () => {
      sender.sendSound(SOUND.discardMenu, 1, 0);
      ask(player, "Are you REALLY sure you want to discard everything?",
        [["No, I'll keep my stuff."], ["Yes, REALLY discard everything.", discard]]);
    };
    sender.sendInterfaceRemoval();
    ask(player, "Are you sure you want to discard everything?", [["Yes, discard everything.", askAgain], ["No, I'll keep my stuff."]]);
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
    dontAskVarbit = CacheDefinitions.getVarbitId("gravestone_disable_warning");
    api.persistAttribute(attribute);
    insideNow = insideAtDeath(api, service.inside);
    api.onPlayerDeathDrops(deathDrops);
    api.onInterfaceActionButton(component.button, button);
    api.onInterfaceActionButton(component.items, clickItem);
    api.onInterfaceActionButton(component.discard, discardAll);
    api.onPlayerLogin(loginReminder);
    api.onCustomEvent("item-retrieval:unsafe-death", lose);
    api.onCustomEvent("item-retrieval:items", retrievalItems);
    api.onCustomEvent("group-ironman:wipe-tradeables", wipeForGroupIronman);
  }

  return { attach, held, open, deathDrops, wipeForGroupIronman, fee, attribute };
}

module.exports = { createItemRetrieval, insideAtDeath };
