"use strict";

/**
 * Elnock's Equipment Storage: his Exchange option (docs/impetuous-impulses.md, "Equipment storage").
 * It holds one insect net (normal or magic), one imp repellent and up to 1,000 impling jars (Wiki
 * Elnock Inquisitor; cache enum 2850 gives the same caps). Quick-withdraw takes everything out
 * without opening it (Wiki).
 *
 * The cache's scripts draw both panels from four varbits, so the server only keeps the stored
 * counts and sends them: ii_stored_net (0 none, 1 butterfly net, 2 magic butterfly net; script
 * 2259), ii_stored_repellent and ii_stored_jars, plus ii_elnock_storage_selectedquantity, which
 * picks each item's first op (scripts 2146/2148: 0 = 1, 1 = 5, 2 = All, 3 = X). The side panel
 * counts the inventory, its banknotes and the worn items (script 2149), and a stored net may come
 * straight off the weapon slot.
 *
 * rsprox capture 20261111T231757 (rev 242, ticks 104-136): Exchange runs script 917 (-1, -1),
 * opens 661 and 681 as modals, sets OP1 on the four quantity buttons and busy to 1. Storing the
 * wielded net clears the weapon slot (synth 2238) and sets ii_stored_net 1; Withdraw puts it back
 * in the inventory; Store-all moves it in silently. With nothing stored, each item says it has
 * none stored and Withdraw-all says "You have no items that can be withdrawn."
 *
 * The Bank PIN guards both options (the Wiki files Elnock Inquisitor under "Bank PIN protection"):
 * a locked PIN asks first, then reruns the option if he is still next to the player.
 */

const STORAGE_ATTRIBUTE = Object.freeze({
  net: "impetuous-impulses:stored-net",
  repellent: "impetuous-impulses:stored-repellent",
  jars: "impetuous-impulses:stored-jars",
});
const QUANTITY_ATTRIBUTE = "impetuous-impulses:storage-quantity";

const Session = require("./Session.ImpetuousImpulses");
const { SIDE, MAIN_MODAL, BUSY: BUSY_VARBIT, closed } = Session;
const MAIN = 661;
const SIDE_MODAL = (161 << 16) | 74;
const SCRIPT_MODAL_BACKGROUND = 917;
const QUANTITY_VARBIT = 11795;
const STORED_VARBIT = Object.freeze({ net: 11767, repellent: 11768, jars: 11770 });
/** ii_stored_net's values (cache script 2259). */
const NET_VALUE = Object.freeze({ NONE: 0, BUTTERFLY: 1, MAGIC: 2 });

/** 661: net, repellent, jar, Withdraw-all, then the quantity buttons and the value each selects. */
const MAIN_SLOT = Object.freeze({ 3: "net", 4: "repellent", 5: "jars" });
const WITHDRAW_ALL = 6;
const QUANTITY_BUTTONS = new Map([[8, 0], [9, 1], [10, 3], [11, 2]]);
/** 681: net, repellent, jar, Store-all. */
const SIDE_SLOT = Object.freeze({ 1: "net", 2: "repellent", 3: "jars" });
const STORE_ALL = 4;

const OP1 = 1 << 1;
const EXAMINE_OP = 10;
/** Script 2146 gives the jars "Banknotes" (op 9) because they have a banknote. */
const BANKNOTES_OP = 9;
const PIN_FEATURE = "elnock-storage";
/** How far from Elnock a PIN's delayed resume still runs (his options are used from next to him). */
const RESUME_DISTANCE = 2;
/** Elnock Inquisitor, and his menu's "Could you store some equipment for me?" open_interface step. */
const ELNOCK_NPC_ID = 5734;
const STORE_STEP = "Kzan6f";
const MODE_X = 3;
const QUANTITY_AMOUNTS = new Map([[0, 1], [1, 5], [2, Number.MAX_SAFE_INTEGER]]);
const UNEQUIP_SOUND = 2238;

const KINDS = Object.freeze(["net", "repellent", "jars"]);
const CAPACITY = Object.freeze({ net: 1, repellent: 1, jars: 1000 });

const MESSAGE = Object.freeze({
  /** Captured. */
  NO_NETS: "You haven't got any nets stored in here.",
  /** Captured. */
  NO_REPELLENT: "You haven't got any repellent stored in here.",
  /** Captured. */
  NO_JARS: "You haven't got any impling jars stored in here.",
  /** Captured. */
  NOTHING_TO_WITHDRAW: "You have no items that can be withdrawn.",
  /** Ours (not captured): the line the storage boxes use. */
  NO_SPACE: "You don't have enough inventory space.",
});
const NONE_STORED = Object.freeze({ net: MESSAGE.NO_NETS, repellent: MESSAGE.NO_REPELLENT, jars: MESSAGE.NO_JARS });

let api;
let core;
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

/** The items each kind accepts, in the order they are taken (the side panel shows a magic net first). */
function itemsOf(kind) {
  const I = core.ItemIdentifiers;
  if (kind === "net") return [I.MAGIC_INSECT_NET, I.INSECT_NET];
  return [kind === "repellent" ? I.IMP_REPELLENT : I.IMPLING_JAR];
}

function stored(player, kind) {
  const saved = player.getAttribute(STORAGE_ATTRIBUTE[kind]);
  if (typeof saved !== "number" && typeof saved !== "string") return 0;
  const value = Number(saved);
  const max = kind === "net" ? NET_VALUE.MAGIC : CAPACITY[kind];
  return Number.isSafeInteger(value) && value >= 0 && value <= max ? value : 0;
}

/** How many of a kind are stored (a net is one, whichever it is). */
function count(player, kind) {
  return kind === "net" ? Number(stored(player, kind) !== NET_VALUE.NONE) : stored(player, kind);
}

function sendStored(player, kind) {
  const sender = player.getPacketSender();
  const value = stored(player, kind);
  if (sender.getVarbit(STORED_VARBIT[kind]) !== value) sender.sendVarbit(STORED_VARBIT[kind], value);
}

function setStored(player, kind, value) {
  player.setAttribute(STORAGE_ATTRIBUTE[kind], value);
  sendStored(player, kind);
}

function quantityMode(player) {
  const saved = player.getAttribute(QUANTITY_ATTRIBUTE);
  if (typeof saved !== "number" && typeof saved !== "string") return 0;
  const mode = Number(saved);
  return QUANTITY_AMOUNTS.has(mode) || mode === MODE_X ? mode : 0;
}

function unlocked(event, run) {
  const { player, npc } = event;
  Session.retire(event);
  let state;
  const resume = () => {
    if (!state || Session.pending.get(player) !== state) return;
    Session.pending.delete(player);
    // The keypad calls back only while it is still the open window, and itself opens, raises busy a tick later and
    // closes: those counts are taken anew.
    const { opens, windows, writes } = Session.snapshot(player);
    if (Session.ready(player, { ...state, opens, windows, writes }) && (!npc || near(player, npc))) run(event);
  };
  const pin = { player, feature: PIN_FEATURE, resume };
  api.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) {
    state = Session.snapshot(player);
    Session.pending.set(player, state);
  }
  return !pin.locked;
}

function quickWithdraw(event) {
  if (unlocked(event, quickWithdraw)) withdrawAll(event);
}

function near(player, npc) {
  if (npc.isRegistered?.() === false) return false;
  const here = player.getLocation();
  const there = npc.getLocation();
  return here.getZ() === there.getZ() && here.isWithinDistance(there, RESUME_DISTANCE);
}

// Other storage panels share this varbit, so restore it again on Exchange.
function syncQuantity({ player }) {
  const sender = player.getPacketSender();
  const mode = quantityMode(player);
  if (sender.getVarbit(QUANTITY_VARBIT) !== mode) sender.sendVarbit(QUANTITY_VARBIT, mode);
}

/** Exchange. */
function open(event) {
  if (!unlocked(event, open)) return;
  const { player } = event;
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_MODAL_BACKGROUND, [-1, -1]);
  for (const kind of KINDS) sendStored(player, kind);
  syncQuantity(event);
  player.setInterfaceId(MAIN);
  const main = sender.mountSubInterface(MAIN_MODAL, MAIN, 0);
  const side = sender.mountSubInterface(SIDE_MODAL, SIDE, 0);
  for (const button of QUANTITY_BUTTONS.keys()) sender.sendInterfaceFlagsRange((MAIN << 16) | button, -1, -1, OP1);
  sender.sendVarbit(BUSY_VARBIT, 1);
  Session.panel(core, player, MAIN, [main, side]);
}

/** Unnoted inventory items first, then banknotes, then the worn one (script 2149's three sources). */
function held(player, id) {
  const definition = core.ItemDefinition.forId(id);
  const note = definition?.getNoteId?.() ?? -1;
  const inventory = player.getInventory();
  const usable = (item, want) => item && item.getId() === want && item.getAmount() > 0 && !restricted(item);
  const sources = [];
  inventory.getItems().forEach((item, slot) => {
    if (usable(item, id)) sources.push({ slot, item, worn: false });
  });
  if (note > 0 && note !== id) {
    inventory.getItems().forEach((item, slot) => {
      if (usable(item, note)) sources.push({ slot, item, worn: false });
    });
  }
  const weaponSlot = core.Equipment.WEAPON_SLOT;
  const weapon = player.getEquipment().getItems()[weaponSlot];
  if (usable(weapon, id)) sources.push({ slot: weaponSlot, item: weapon, worn: true });
  // A reference present in two slots is not two independent payments.
  return sources.filter(({ item }) => sources.filter(source => source.item === item).length === 1);
}

function restricted(item) {
  return item.isPresetItem?.() === true || item.getMetaValue?.(core.Item.UNBANKABLE_META) === true;
}

/** Takes up to `amount` of `id` from the inventory, its notes and the weapon slot; returns how many. */
function takeFromPlayer(player, id, amount) {
  let left = amount;
  let unequipped = false;
  for (const source of held(player, id)) {
    if (left <= 0) break;
    const moved = Math.min(left, source.item.getAmount());
    if (source.worn) {
      player.getEquipment().setItem(source.slot, new core.Item(-1, 0));
      unequipped = true;
    } else {
      player.getInventory().deleteAtSlot(source.slot, moved, false);
    }
    left -= moved;
  }
  if (unequipped) refreshWeapon(player);
  player.getInventory().refreshItems();
  return amount - left;
}

function refreshWeapon(player) {
  player.getEquipment().refreshItems();
  core.WeaponInterfaceManager.assign(player);
  api.getBonusManager?.().update(player);
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
  player.getPacketSender().sendSound(UNEQUIP_SOUND, 1, 0);
}

/** Stores up to `amount` of a kind; returns how many went in. Ours: nothing is said when none do. */
function store(player, kind, amount) {
  if (kind === "net") {
    if (stored(player, kind) !== NET_VALUE.NONE) return 0;
    const [magic, butterfly] = itemsOf(kind);
    const id = held(player, magic).length ? magic : held(player, butterfly).length ? butterfly : null;
    if (id === null || takeFromPlayer(player, id, 1) < 1) return 0;
    setStored(player, kind, id === magic ? NET_VALUE.MAGIC : NET_VALUE.BUTTERFLY);
    return 1;
  }
  const room = CAPACITY[kind] - stored(player, kind);
  const moved = takeFromPlayer(player, itemsOf(kind)[0], Math.min(amount, room));
  if (moved > 0) setStored(player, kind, stored(player, kind) + moved);
  return moved;
}

/** Withdraws up to `amount` of a kind into the inventory, unnoted; returns how many came out. */
function withdraw(player, kind, amount, { quiet = false } = {}) {
  const have = count(player, kind);
  if (have <= 0) {
    if (!quiet) player.sendMessage(NONE_STORED[kind]);
    return 0;
  }
  const inventory = player.getInventory();
  const id = kind === "net"
    ? itemsOf(kind)[stored(player, kind) === NET_VALUE.MAGIC ? 0 : 1]
    : itemsOf(kind)[0];
  const moved = Math.min(amount, have, inventory.getFreeSlots());
  if (moved <= 0) {
    player.sendMessage(MESSAGE.NO_SPACE);
    return -1;
  }
  inventory.add(new core.Item(id, moved), true);
  setStored(player, kind, kind === "net" ? NET_VALUE.NONE : have - moved);
  return moved;
}

/**
 * Banknotes: every stored jar comes out as one stack of banknotes. Ours: no capture or Wiki line
 * covers it; the op has no amount of its own, so it takes them all.
 */
function withdrawNoted(player) {
  const have = count(player, "jars");
  if (have <= 0) {
    player.sendMessage(NONE_STORED.jars);
    return;
  }
  const note = core.ItemDefinition.forId(itemsOf("jars")[0])?.getNoteId?.() ?? -1;
  if (note <= 0) return;
  const inventory = player.getInventory();
  const stack = inventory.getItems().find((item) => item && item.getId() === note && item.getAmount() > 0);
  if (!stack && inventory.getFreeSlots() <= 0) {
    player.sendMessage(MESSAGE.NO_SPACE);
    return;
  }
  const moved = Math.min(have, 0x7fffffff - (stack?.getAmount() ?? 0));
  if (moved <= 0) {
    player.sendMessage(MESSAGE.NO_SPACE);
    return;
  }
  inventory.add(new core.Item(note, moved), true);
  setStored(player, "jars", have - moved);
}

/** Withdraw-all and Quick-withdraw: everything, net first, as far as the inventory has room. */
function withdrawAll({ player }) {
  if (KINDS.every((kind) => count(player, kind) <= 0)) {
    player.sendMessage(MESSAGE.NOTHING_TO_WITHDRAW);
    return;
  }
  for (const kind of KINDS) {
    if (count(player, kind) > 0 && withdraw(player, kind, Number.MAX_SAFE_INTEGER, { quiet: true }) < 0) return;
  }
}

function storeAll(player) {
  for (const kind of KINDS) store(player, kind, CAPACITY[kind]);
}

/** Op 1 is the selected quantity, ops 2-4 the other three (scripts 2146/2148); single items only have op 1. */
function itemOp(player, kind, op, move) {
  const session = Session.current(player, MAIN);
  if (!session) return;
  if (CAPACITY[kind] === 1) {
    if (op === 1) move(1);
    return;
  }
  const selected = quantityMode(player);
  const order = [selected, ...[0, 1, MODE_X, 2].filter((mode) => mode !== selected)];
  const mode = order[op - 1];
  if (mode === undefined) return;
  if (mode === MODE_X) {
    // The prompt outlives the storage (another modal can replace it): it only counts while this
    // opening is still the one shown.
    const sources = held(player, itemsOf(kind)[0]).map(({ item, slot }) => [item, slot, item.getAmount()]);
    const balance = stored(player, kind);
    const prompt = {
      execute(amount) {
        if (session.prompt !== prompt || player.getEnteredAmountAction() !== prompt
            || Session.current(player, MAIN) !== session) return;
        session.prompt = null;
        player.setEnteredAmountAction(null);
        const now = held(player, itemsOf(kind)[0]);
        if (now.length !== sources.length || balance !== stored(player, kind)
            || sources.some(([item, slot, count], i) => item !== now[i].item || slot !== now[i].slot
              || item.getAmount() !== count)) return;
        if (Number.isSafeInteger(amount) && amount > 0) move(amount);
      },
    };
    session.prompt = prompt;
    player.setEnteredAmountAction(prompt);
    player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
    session.windows = player.getPacketSender().getInterruptibleInterfaceOpens();
    return;
  }
  move(QUANTITY_AMOUNTS.get(mode));
}

function examine(player, id) {
  const definition = core.ItemDefinition.forId(id);
  player.sendMessage(definition?.getExamine?.() || definition?.getName?.() || "Nothing interesting happens.");
}

function click(event) {
  const { player, action } = event;
  const buttonId = Number(event.buttonId ?? 0);
  const groupId = event.groupId ?? (buttonId >>> 16);
  const childId = event.childId ?? (buttonId & 0xffff);
  if (groupId !== MAIN && groupId !== SIDE) return;
  const session = Session.clickedSession(event, MAIN, groupId);
  if (!session) return;
  Session.clearPrompt(player, session);
  const op = Number(action);
  if (groupId === MAIN) {
    const kind = MAIN_SLOT[childId];
    if (kind) {
      if (op === EXAMINE_OP) return examine(player, itemsOf(kind)[kind === "net" && stored(player, kind) !== NET_VALUE.MAGIC ? 1 : 0]);
      if (op === BANKNOTES_OP) return kind === "jars" ? withdrawNoted(player) : undefined;
      return itemOp(player, kind, op, (amount) => withdraw(player, kind, amount));
    }
    if (childId === WITHDRAW_ALL) return withdrawAll({ player });
    if (QUANTITY_BUTTONS.has(childId)) {
      player.setAttribute(QUANTITY_ATTRIBUTE, QUANTITY_BUTTONS.get(childId));
      player.getPacketSender().sendVarbit(QUANTITY_VARBIT, QUANTITY_BUTTONS.get(childId));
    }
    return;
  }
  const kind = SIDE_SLOT[childId];
  if (kind) {
    if (op === EXAMINE_OP) {
      // The net shown (script 2260): the magic net when one is held, else the butterfly net.
      const [first, second] = itemsOf(kind);
      return examine(player, second === undefined || held(player, first).length ? first : second);
    }
    return itemOp(player, kind, op, (amount) => store(player, kind, amount));
  }
  if (childId === STORE_ALL) storeAll(player);
}

/**
 * "Could you store some equipment for me?": after his two lines the chat ends and the storage opens a
 * tick later through `open`, so the Bank PIN still guards it, unless the player moved, started another
 * chat or opened something meanwhile.
 */
function dialogueAction(event) {
  if (event.handled || event.npcId !== ELNOCK_NPC_ID || event.stepId !== STORE_STEP) return;
  Session.defer(core, event, open);
}

function register(pluginApi) {
  init(pluginApi);
  for (const key of Object.values(STORAGE_ATTRIBUTE)) pluginApi.persistAttribute(key, 0);
  pluginApi.persistAttribute(QUANTITY_ATTRIBUTE, 0);
  pluginApi.onPlayerLogin(syncQuantity);
  pluginApi.onNpcInteraction("Elnock Inquisitor", {
    Exchange: open,
    "Quick-withdraw": quickWithdraw,
  });
  pluginApi.onInterfaceActionClick(click);
  Session.register(pluginApi);
  pluginApi.onCustomEvent("npc-dialogue:action", dialogueAction);
}

module.exports = register;
Object.assign(module.exports, {
  init,
  _test: {
    open, closed, click, dialogueAction, store, withdraw, withdrawAll, withdrawNoted, stored, count, PIN_FEATURE,
    STORAGE_ATTRIBUTE, QUANTITY_ATTRIBUTE, STORED_VARBIT, QUANTITY_VARBIT, BUSY_VARBIT, NET_VALUE,
    MESSAGE, MAIN, SIDE, CAPACITY,
  },
});
