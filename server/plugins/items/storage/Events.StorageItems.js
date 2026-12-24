/**
 * What every container shares (docs/storage-items.md): the `storage:*` events gatherers and
 * consumers emit, the bank panel's op9 and its Fill label (the container's param-595 op: "Empty", or "Use" for the
 * tackle box; captured on the herb sack and seed box, which move everything into the bank
 * silently), death, and Destroy.
 */
const { PlayerDeathTask } = require("../../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const Storage = require("./Common.StorageItems");

/** The bank panel's op that the cache labels with param 595. */
const BANK_OP = 9;

/**
 * `if4` (varp 264): one bit per inventory slot whose bank op the cache's script 2576 labels "Fill"
 * instead of its param-595 text (Wiki, Plank sack: since 27 August 2025 the op reads Fill or Empty
 * by whether the inventory has anything it takes).
 */
const BANK_FILL_VARP = 264;

function bankRefreshed({ player }) {
  sendFillOps(player);
}

/** "bank:deposit-box-refreshed": the deposit box's items take the same labels, for the families whose op works there. */
function depositBoxRefreshed({ player }) {
  sendFillOps(player, (family) => family.depositBox);
}

function sendFillOps(player, works = () => true) {
  let bits = 0;
  player.getInventory().getItems().forEach((item, slot) => {
    const family = Storage.familyOf(item);
    if (family?.bankFills && works(family) && family.bankFills(player)) bits |= 1 << slot;
  });
  const sender = player.getPacketSender();
  if (sender.getVarp(BANK_FILL_VARP) !== bits) sender.sendConfig(BANK_FILL_VARP, bits);
}

function bankOp(event) {
  if (event.op !== BANK_OP) return;
  const family = Storage.familyOf(event.item);
  if (!family?.bankEmpty) return;
  family.bankEmpty(event.player);
  event.handled = true;
}

/** "bank:deposit-box-op" { player, item, slot, handled, deposited }: the same op on an item in the deposit box. */
function depositBoxOp(event) {
  const family = Storage.familyOf(event.item);
  if (!family?.depositBox || Storage.membersOnly(event.item.getId())) return;
  event.handled = true;
  if (pluginApi.emitCanBank(event.player, "deposit-box") === false) return;
  const before = Storage.total(event.player, family);
  family.bankEmpty(event.player);
  event.deposited = Storage.total(event.player, family) < before;
}

function emptyContainers({ player }) {
  if (!Storage.core.Bank.isOpen(player)) return;
  const { CacheDefinitions } = Storage.core;
  for (const family of Storage.FAMILIES.values()) {
    if (!family.bankBulk) continue;
    const containers = Storage.carried(player, family).filter((item) => {
      const id = item.getId();
      const definition = CacheDefinitions.getItem(id);
      return !Storage.membersOnly(id) && definition.noteTemplate < 0 && definition.placeholderTemplate < 0;
    });
    if (!containers.length) continue;
    if (typeof family.bankBulk === "function") family.bankBulk(player, containers);
    else Storage.emptyToBank(player, family, { bulk: true });
  }
}

/**
 * Containers other plugins hold (rune pouch, essence pouches, herb sack, seed box) answer this
 * with `containers.push({ holds(item), empty(player, item) -> [{ id, amount }], varbit?,
 * keptInPvp?, toBankInPvp? })`. `empty` takes the contents out of the container and returns them;
 * `varbit` is its "Always empty ... on death" setting.
 */
const DEATH_CONTAINERS_EVENT = "storage:death-containers";

let pluginApi = null;
/** A death's event is handled once, also when a retrieval hook runs this ahead of its own turn. */
const handledDeaths = new WeakSet();

function familyContainer(family) {
  const isOurs = (item) => family.names.includes(Storage.nameOf(item));
  return {
    holds: isOurs,
    empty(player) {
      const contents = Storage.contents(player, family);
      Storage.setContents(player, family, []);
      return contents;
    },
    varbit: family.emptyOnDeathVarbit,
    keptInPvp: !family.emptiedOnPvpDeath,
    // A family's contents follow the last one carried when it heads for the floor (or a grave), unless they stay
    // in its storage wherever it goes (the tackle box).
    follows: (event) =>
      !family.keepsContentsWhenDropped && event.items.some(isOurs) && !event.untradeables.some(isOurs),
  };
}

function deathContainers() {
  const families = [...Storage.FAMILIES.values()].filter((family) => family.followsOnDeath).map(familyContainer);
  const query = { containers: [] };
  pluginApi?.emitCustomEvent(DEATH_CONTAINERS_EVENT, query);
  return [...families, ...query.containers];
}

function settingOn(player, varbit) {
  if (!varbit) return false;
  return player.getPacketSender?.()?.getVarbit?.(Storage.core.CacheDefinitions.getVarbitId(varbit)) === 1;
}

/**
 * The seed box's PvP death puts what the bank has room for there first; an Ultimate Ironman has
 * no bank, so theirs drop with the rest.
 */
function intoBank(player, { id, amount }) {
  const mode = { player, mode: null };
  pluginApi?.emitCustomEvent("ironman:mode", mode);
  if (mode.mode === "ultimate") return amount;
  const { Bank, Item } = Storage.core;
  const bank = player.getBank(Bank.getTabForItem(player, id));
  const moved = Math.min(amount, bank.getAddableAmount(new Item(id, amount)));
  if (moved > 0) bank.add(new Item(id, moved), false);
  return amount - moved;
}

/**
 * What a death does with a container's contents (Wiki: Settings, "Always empty ... on death"):
 * - a PvP death always empties it, and the contents go to the killer with the rest of the loot;
 *   a fish barrel the death keeps, or sends to the grave as an untradeable, keeps them;
 * - otherwise the contents stay in the container, kept or lost (a lost one goes to the grave
 *   with them), unless its "Always empty" setting is on: then they go to the grave as they are,
 *   even when the container is kept. A fish barrel heading for the floor takes them along; a tackle
 *   box keeps them in its storage there too.
 */
function deathDrops(event) {
  if (handledDeaths.has(event)) return;
  handledDeaths.add(event);
  const { player, killer } = event;
  const pvp = PlayerDeathTask.costsAsPvp(player, killer);
  const lost = new Set([...event.items, ...event.untradeables]);
  const carried = [...new Set([
    ...(player.getInventory?.()?.getValidItems?.() ?? []),
    ...(player.getEquipment?.()?.getValidItems?.() ?? []),
    ...lost,
  ])];
  for (const container of deathContainers()) {
    const held = carried.filter((item) => container.holds(item));
    if (held.length === 0) continue;
    // An untradeable is no loot of a PvP death: it goes to the player's own grave, or stays with them.
    const kept = held.some((item) => !event.items.includes(item));
    let empty;
    if (pvp) empty = !(container.keptInPvp && kept);
    else empty = settingOn(player, container.varbit) || container.follows?.(event) === true;
    if (!empty) continue;
    for (const item of held) {
      for (const entry of container.empty(player, item)) {
        const left = pvp && container.toBankInPvp ? intoBank(player, entry) : entry.amount;
        if (left > 0) event.items.push(new Storage.core.Item(entry.id, left));
      }
    }
  }
}

module.exports = (api) => {
  pluginApi = api;
  api.onCustomEvent("storage:contents", Storage.answerContents);
  api.onCustomEvent(Storage.ROOM_EVENT, Storage.answerRoom);
  api.onCustomEvent(Storage.GATHER_EVENT, Storage.answerGather);
  api.onCustomEvent(Storage.AMOUNT_EVENT, Storage.answerAmount);
  api.onCustomEvent(Storage.TAKE_EVENT, Storage.answerTake);
  api.onCustomEvent(Storage.BANK_EMPTY_EVENT, Storage.answerBankEmpty);
  api.onCustomEvent(Storage.OWNED_EVENT, Storage.answerOwned);
  api.onCustomEvent(Storage.core.Bank.INVENTORY_OP_EVENT, bankOp);
  api.onCustomEvent("bank:deposit-box-op", depositBoxOp);
  api.onCustomEvent("bank:deposit-box-refreshed", depositBoxRefreshed);
  api.onCustomEvent("bank:empty-containers", emptyContainers);
  api.onCustomEvent(Storage.core.Bank.REFRESHED_EVENT, bankRefreshed);
  api.onCustomEvent("destroy-item:destroyed", Storage.destroyed);
};

/** Death's handling of the containers' contents: members worlds only (StorageItemsMembers.plugin.js). */
module.exports.attachDeaths = (api) => api.onPlayerDeathDrops(deathDrops);

/** For a death-drops hook that takes the lost items before this one runs (a boss's deathbank). */
module.exports.deathDrops = deathDrops;
module.exports.DEATH_CONTAINERS_EVENT = DEATH_CONTAINERS_EVENT;
