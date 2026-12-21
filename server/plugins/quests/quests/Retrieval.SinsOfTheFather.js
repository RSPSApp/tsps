/**
 * Sins of the Father, a death in the Vanstrom fight: Veliaf keeps what the player loses and gives
 * it back at the Icyene Graveyard for 50,000 coins, through the Item Retrieval Service interface
 * (RSProx capture local 101499 ticks 12076-12580; OSRS Wiki: "Any unsafe death will delete all
 * items left inside the deathbank"). The interface's handling is Vorkath's (Retrieval.Vorkath.js).
 *
 * The fights with Kroy and Damien are ordinary deaths with the grave outside the instance, as the
 * Wiki's quick guide says; nothing here covers them.
 */
const StorageDeaths = require("../../items/storage/Events.StorageItems");
const { UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");

const HELD_ATTRIBUTE = "sins-of-the-father:veliaf-items";
const OWNER = "veliaf";
const MAX_STACK = 2147483647;
const FEE = 50000;
const INV = 525;
const SLOTS = 120;
const IF1 = { unpaid: 31, paid: 32, empty: -1 }; // captured varp 261
const PAID_SCRIPT = 3478;
const MAIN_MODAL_OPEN = 2524;
const TAKE_OP = 2;
const EXAMINE_OP = 10;
const EVENTS = (1 << 2) | (1 << 9) | (1 << 10);
const RETRIEVED = "Veliaf has retrieved some of your items. You can collect them from him in the Icyene Graveyard.";
const CANNOT_PAY = "You don't have enough coins with you or in your bank to pay the fee.";
const NOTHING_VARIANT = "a-bloody-show-vanstrom-during-the-fight-talking-to-veliaf-after-dying-during-the-fight-right-click-collect-while-veliaf-does-not-have-any-items";

module.exports = function createSinsRetrieval(api, { cutscenes, inCastle, play, veliafIds }) {
  const core = api.core;
  const component = {};
  const varp = {};
  const died = new WeakSet();

  function held(player) {
    const value = player.getAttribute?.(HELD_ATTRIBUTE);
    return Array.isArray(value?.items) && value.items.length > 0 ? value : null;
  }

  function setHeld(player, value) {
    player.setAttribute(HELD_ATTRIBUTE, value && value.items.length > 0 ? value : null);
  }

  /** Lost items as stacks, meta kept; at most 2^31-1 a stack. */
  function records(items) {
    const out = [];
    for (const item of items) {
      const meta = item.getMeta?.() ?? null;
      const record = { id: item.getId(), amount: item.getAmount() };
      if (meta) record.meta = JSON.parse(JSON.stringify(meta));
      const same = out.find((r) => r.id === record.id && r.amount < MAX_STACK
        && JSON.stringify(r.meta ?? null) === JSON.stringify(record.meta ?? null));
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
   * In the fight's copy (a death on the kill's tick too) Veliaf keeps the lot and an earlier one is
   * gone; any other unsafe death loses his.
   */
  function deathDrops(event) {
    const { player, killer } = event;
    died.delete(player);
    if ((killer && killer !== player) || !inCastle(player)) {
      if (held(player)) setHeld(player, null);
      return;
    }
    StorageDeaths.deathDrops(event);
    const lost = records([...event.items, ...event.untradeables]);
    event.items.length = 0;
    event.untradeables.length = 0;
    setHeld(player, { items: lost, paid: false });
    if (lost.length > 0) died.add(player);
  }

  /** The tick after the player stands up. */
  function announce({ player }) {
    if (!died.delete(player)) return;
    cutscenes.Scenes.later(player, 1, () => player.sendMessage(RETRIEVED));
  }

  const isOpen = (player) => player.getPacketSender().isSubInterfaceOpen(component.items >>> 16);

  function guideValue(entries) {
    return entries.reduce((sum, { id, amount }) =>
      sum + Math.max(0, core.ItemDefinition.forId(id).getGrandExchangeValue?.() ?? 0) * amount, 0);
  }

  function sendContents(player, lot) {
    const entries = lot?.items ?? [];
    const sender = player.getPacketSender();
    sender.sendInventory(INV, SLOTS, entries);
    const count = `Stack count: <col=ffffff>${entries.length}</col><br>Guide value: <col=ffffff>${guideValue(entries).toLocaleString("en-GB")}</col>`;
    sender.sendString(entries.length > 0 ? `${count} (approximately)` : count, component.discard);
  }

  function open(player) {
    const lot = held(player);
    if (!lot) return false;
    player.__retrievalOwner = OWNER;
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    sender.sendConfig(varp.if2, 0);
    sender.sendConfig(varp.if1, lot.paid ? IF1.paid : IF1.unpaid);
    sender.sendInterfaceScript(MAIN_MODAL_OPEN, [-1, -1]);
    sender.sendSubInterface(component.mainModal, component.items >>> 16, 0);
    sender.sendInterfaceFlagsRange(component.items, 0, SLOTS - 1, EVENTS);
    sendContents(player, lot);
    return true;
  }

  function pay(player, lot) {
    const request = { player, amount: FEE, office: false, source: null, message: null };
    api.emitCustomEvent("gravestones:pay-fee", request);
    if (!request.source) {
      player.sendMessage(CANNOT_PAY);
      return;
    }
    if (request.message) player.sendMessage(request.message);
    lot.paid = true;
    setHeld(player, lot);
    const sender = player.getPacketSender();
    sender.sendConfig(varp.if1, IF1.paid);
    sendContents(player, lot);
    sender.sendInterfaceScript(PAID_SCRIPT, [FEE, 0]);
  }

  /** Moves as much of `entry` as fits; the rest stays for later, free. */
  function takeEntry(player, entry) {
    const inventory = player.getInventory();
    const meta = entry.meta ?? null;
    const count = Math.min(entry.amount, inventory.getAddableAmount(new core.Item(entry.id, entry.amount, meta)));
    if (count <= 0) return;
    inventory.add(new core.Item(entry.id, count, meta), false);
    entry.amount -= count;
  }

  function finishTaking(player, lot) {
    player.getInventory().refreshItems?.();
    lot.items = lot.items.filter((entry) => entry.amount > 0);
    setHeld(player, lot);
    if (lot.items.length === 0) player.getPacketSender().sendConfig(varp.if1, IF1.empty);
    sendContents(player, lot);
  }

  const ours = (player) => player.__retrievalOwner === OWNER && isOpen(player) ? held(player) : null;

  function button({ player }) {
    if (player.__retrievalOwner !== OWNER) return false;
    const lot = ours(player);
    if (!lot) return false;
    if (!lot.paid) pay(player, lot);
    else {
      for (const entry of lot.items) takeEntry(player, entry);
      finishTaking(player, lot);
    }
  }

  function clickItem(event) {
    const { player } = event;
    if (player.__retrievalOwner !== OWNER) return false;
    const lot = ours(player);
    const entry = lot?.items[Number.isInteger(event.slot) ? event.slot : -1];
    if (!entry) return false;
    const op = event.opId ?? event.action;
    if (op === EXAMINE_OP) {
      core.ExaminePrice.examineItem(player, entry.id, entry.amount);
      return;
    }
    if (op !== TAKE_OP) return;
    if (!lot.paid) {
      pay(player, lot);
      return;
    }
    takeEntry(player, entry);
    finishTaking(player, lot);
  }

  function collect({ player, npc, npcId }) {
    const id = npcId ?? npc?.getContentId?.(player);
    if (!veliafIds.has(id)) return false;
    if (!open(player)) play(player, id, NOTHING_VARIANT);
    return true;
  }

  /** "action: open_interface, Death reclaim interface" in his talk after a death. */
  function openFromTalk(event) {
    if (event.action !== "open_interface" || event.target !== "Death reclaim interface" || !veliafIds.has(event.npcId)) return;
    // The wait closes the chatbox first; the interface it opens ends the talk.
    event.wait = () => open(event.player);
  }

  function retrievalItems(request) {
    for (const { id, amount } of held(request.player)?.items ?? []) request.items.push({ itemId: id, amount });
  }

  function wipeForGroupIronman({ player, lost }) {
    const lot = held(player);
    if (!lot || typeof lost !== "function") return;
    const left = lot.items.filter((entry) => !lost(entry.id, entry.amount));
    if (left.length !== lot.items.length) setHeld(player, { ...lot, items: left });
  }

  component.items = core.CacheDefinitions.getComponentId("gravestone_retrieval:items");
  component.button = core.CacheDefinitions.getComponentId("gravestone_retrieval:button");
  component.discard = core.CacheDefinitions.getComponentId("gravestone_retrieval:discard");
  component.mainModal = core.CacheDefinitions.getComponentId("toplevel_osrs_stretch:mainmodal");
  varp.if1 = core.CacheDefinitions.getVarpId("if1");
  varp.if2 = core.CacheDefinitions.getVarpId("if2");

  api.persistAttribute(HELD_ATTRIBUTE, null);
  api.onPlayerDeathDrops(deathDrops);
  api.onPlayerDeath(announce);
  api.onInterfaceActionButton(component.button, button);
  api.onInterfaceActionButton(component.items, clickItem);
  api.onCustomEvent("npc-dialogue:action", openFromTalk);
  api.onCustomEvent(UNSAFE_DEATH_EVENT, ({ player }) => setHeld(player, null));
  api.onCustomEvent("item-retrieval:items", retrievalItems);
  api.onCustomEvent("group-ironman:wipe-tradeables", wipeForGroupIronman);

  return { held, collect };
};
