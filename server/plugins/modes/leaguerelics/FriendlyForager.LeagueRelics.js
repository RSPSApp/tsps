/**
 * Friendly Forager (https://oldschool.runescape.wiki/w/Friendly_Forager_(Raging_Echoes_League)),
 * Raging Echoes' tier 2 relic: the Forager's pouch, carried or worn, finds a grimy herb (one the
 * player could clean at their Herblore level + 25, of a kind it has room for, 30 of each, 100 in
 * Demonic Pacts) when
 * they gather with Woodcutting, Fishing, Mining or Hunter, at most once every 9 ticks, with the
 * herb's cleaning XP (ours: the Wiki says "a small amount"). Its Check, Fill, Withdraw (a menu:
 * Empty Pouch, or one herb, as notes) and the bank's Empty manage the herbs with the herb sack's
 * lines; it shares its herbs with a herb sack the player carries (the sack's own store), else keeps them on the player.
 * In Herblore, a secondary ingredient has a 90% chance not to be used and a potion is made with
 * four doses instead of three. Demonic Pacts' pouch (tier 2) also makes every Herblore item at once
 * (the effect's `leagueBatch`).
 */
const Common = require("./Common.LeagueRelics");

/**
 * The herbs the player's pouch holds: { grimyId: count }. Kept on the player, not the pouch (Wiki: destroy the pouch and
 * the herbs still appear in the replacement from the Leagues Tutor), as the storage containers keep theirs.
 */
const POUCH_STORE_ATTRIBUTE = "league:forager-pouch";

let api;
let core;
let effect;
let alsoSaved;
let neverSaved;

/** The bank side panel's op the cache labels Empty. */
const BANK_EMPTY_OP = 9;

/** When each player's pouch may find its next herb (a process cycle). */
const nextFind = new WeakMap();

function active(player) {
  return Common.effectActive(player, effect);
}

function pouchId() {
  return core.ItemIdentifiers[effect.tool];
}

/** The pouch the player carries or wears, or null. */
function pouchOf(player) {
  const id = pouchId();
  const worn = player.getEquipment().getItems().find((item) => item?.getId() === id);
  return worn ?? player.getInventory().getItems().find((item) => item?.getId() === id) ?? null;
}

/** The pouch an option was clicked on (its slot), else the one carried or worn. */
function clicked(event) {
  const item = event.item ?? event.player.getInventory().getItems()[event.slot];
  return item?.getId?.() === pouchId() ? item : pouchOf(event.player);
}

/**
 * Herbs used to live on the pouch item's meta (before they moved to the player). Once, at login, every pouch
 * the player carries, wears or banks gives its herbs to the player's store (up to the cap), and the old meta
 * is cleared. Without it, a save from before the move would lose its herbs.
 */
function migrateItemMeta(player) {
  if (!player?.getInventory) return; // a login of another kind of player (the test harness's fakes have no inventory)
  const id = pouchId();
  const containers = [player.getInventory(), player.getEquipment(), ...(player.getBanks?.() ?? []).filter(Boolean)];
  // The player's own store only: a carried sack's herbs stay in the sack (`stored` moves these in on the next read).
  const contents = { ...(player.getAttribute(POUCH_STORE_ATTRIBUTE) ?? {}) };
  let moved = false;
  for (const item of containers.flatMap((container) => container.getItems())) {
    const old = item?.getId?.() === id ? item.getMetaValue?.(POUCH_STORE_ATTRIBUTE) : null;
    if (!old || typeof old !== "object") continue;
    for (const [herb, amount] of Object.entries(old)) {
      contents[herb] = Math.min(herbCap(player), (contents[herb] ?? 0) + amount);
    }
    item.setMetaValue(POUCH_STORE_ATTRIBUTE, null);
    moved = true;
  }
  if (moved) player.setAttribute(POUCH_STORE_ATTRIBUTE, contents);
}

/**
 * The herb sack the player carries, plain or silklined, open or closed: the pouch "functions as a silklined herb sack,
 * and shares an inventory with it" (Wiki: Friendly Forager). The sack keeps its herbs in its own item meta.
 */
const SACK_STORE_META = "farming:stored";
const SACK_NAMES = ["herb sack", "open herb sack", "silklined herb sack", "open silklined herb sack"];
function sackOf(player) {
  const items = player.getInventory?.()?.getItems?.() ?? [];
  const named = (item) => item && item.getId() > 0 && core.CacheDefinitions.getItem(item.getId())?.name?.toLowerCase();
  // A silklined sack first: it is the one the pouch is "functioning as".
  return items.find((item) => SACK_NAMES.slice(2).includes(named(item))) ?? items.find((item) => SACK_NAMES.includes(named(item))) ?? null;
}

/** The herbs the pouch holds: the carried herb sack's own store when there is one, else the player's. */
function stored(player) {
  const sack = sackOf(player);
  const own = player.getAttribute?.(POUCH_STORE_ATTRIBUTE);
  const mine = own && typeof own === "object" ? { ...own } : {};
  if (!sack) return mine;
  const shared = { ...(sack.getMetaValue(SACK_STORE_META) ?? {}) };
  // Herbs found before a sack was carried move into it, up to the cap; what doesn't fit stays on the player.
  const rest = {};
  for (const [herb, amount] of Object.entries(mine)) {
    const take = Math.min(amount, Math.max(0, herbCap(player) - (shared[herb] ?? 0)));
    if (take > 0) shared[herb] = (shared[herb] ?? 0) + take;
    if (amount > take) rest[herb] = amount - take;
  }
  if (Object.keys(mine).length > 0) {
    sack.setMetaValue(SACK_STORE_META, shared);
    player.setAttribute(POUCH_STORE_ATTRIBUTE, rest);
  }
  return shared;
}

/** Writes the herbs back to where `stored` read them. */
function save(player, contents) {
  const sack = sackOf(player);
  if (!sack) {
    player.setAttribute(POUCH_STORE_ATTRIBUTE, contents);
    return;
  }
  sack.setMetaValue(SACK_STORE_META, contents);
  player.getInventory().refreshItems();
}

function herbs() {
  const request = { herbs: [] };
  api.emitCustomEvent("herblore:herbs", request);
  return request.herbs;
}

function herbName(itemId) {
  return core.ItemDefinition.forId(itemId)?.getName?.() ?? "Herbs";
}

/** How many of each herb the player's pouch holds: the league's own (Demonic Pacts' 100), else 30. */
function herbCap(player) {
  return effect.leagueHerbCap?.[Common.effectLeague(player)] ?? effect.herbCap;
}

let herbOrder = null;

/** The herbs the pouch holds, in its order: [{ id, label }]. */
function pouchHerbs() {
  herbOrder ??= effect.herbs.map(([gameval, label]) => ({ id: core.CacheDefinitions.getObjId(gameval), label })).filter((herb) => Number.isInteger(herb.id));
  return herbOrder;
}

function spam(player, text) {
  player.getPacketSender().sendTypedMessage?.(core.ChatType.SPAM, text);
}

/**
 * A gathering action: a herb the pouch has room for and the player could clean at level + 25. With
 * every such herb full, the pouch says so instead, on the same cooldown. A minigame's reward (a
 * `source`, the rumour sack) is not gathering.
 */
function find({ player, source, method }) {
  if (source || method === "rumour-sack" || !player?.isPlayer?.() || !active(player)) return;
  const pouch = pouchOf(player);
  if (!pouch) return;
  const cycle = core.World.getProcessCycle();
  if (cycle < (nextFind.get(player) ?? 0)) return;
  const level = player.getSkillManager().getCurrentLevel(core.Skill.HERBLORE) + effect.levelRange;
  const contents = stored(player);
  const cleanable = herbs().filter((herb) => herb.level <= level);
  const candidates = cleanable.filter((herb) => (contents[herb.grimyId] ?? 0) < herbCap(player));
  if (candidates.length === 0) {
    if (cleanable.length === 0) return;
    nextFind.set(player, cycle + effect.cooldownTicks);
    spam(player, Common.message("foragerFoundNoRoom"));
    return;
  }
  const herb = candidates[Math.floor(Math.random() * candidates.length)];
  contents[herb.grimyId] = (contents[herb.grimyId] ?? 0) + 1;
  save(player, contents);
  nextFind.set(player, cycle + effect.cooldownTicks);
  if (herb.xp > 0) player.getSkillManager().addExperiences(core.Skill.HERBLORE, herb.xp);
  spam(player, Common.message("foragerFound"));
}

/** The header, then each herb it holds in the pouch's order; an empty pouch answers with the herb sack's line. */
function check(event) {
  const { player } = event;
  const pouch = clicked(event);
  if (!pouch) return;
  const contents = stored(player);
  const held = pouchHerbs().filter((herb) => (contents[herb.id] ?? 0) > 0);
  player.sendMessage(Common.message("foragerHolds"));
  if (held.length === 0) player.sendMessage(Common.message("foragerEmpty"));
  for (const herb of held) player.sendMessage(Common.message("foragerHoldsHerb", { amount: contents[herb.id], herb: herbName(herb.id) }));
}

/** Every grimy herb in the inventory the pouch holds and has room for goes in, with the herb sack's lines. */
function fill(event) {
  const { player } = event;
  const pouch = clicked(event);
  if (!pouch) return;
  const inventory = player.getInventory();
  const carried = pouchHerbs().filter((herb) => inventory.getAmount(herb.id) > 0);
  if (carried.length === 0) {
    player.sendMessage(Common.message("foragerNothingToFill"));
    return;
  }
  spam(player, Common.message("foragerSearch"));
  const contents = stored(player);
  let moved = 0;
  for (const { id } of carried) {
    const amount = Math.min(herbCap(player) - (contents[id] ?? 0), inventory.getAmount(id));
    if (amount <= 0) continue;
    inventory.deleteNumber(id, amount);
    contents[id] = (contents[id] ?? 0) + amount;
    moved += amount;
  }
  save(player, contents);
  if (moved > 0) spam(player, Common.message("foragerFilled"));
  else player.sendMessage(Common.message("foragerFillNoRoom"));
}

/** Up to `wanted` of one herb comes out as notes: how many, or -1 when the inventory has no room for them. */
function takeOut(player, id, wanted) {
  const contents = stored(player);
  const amount = Math.min(wanted, contents[id] ?? 0);
  if (amount <= 0) return 0;
  const note = Common.noted(id);
  if (player.getInventory().getAddableAmount(new core.Item(note, amount)) < amount) return -1;
  player.getInventory().adds(note, amount);
  contents[id] -= amount;
  if (contents[id] <= 0) delete contents[id];
  save(player, contents);
  return amount;
}

/** Empty Pouch: every herb comes out as notes. */
function emptyPouch(player) {
  const contents = stored(player);
  const held = pouchHerbs().filter((herb) => (contents[herb.id] ?? 0) > 0);
  if (held.length === 0) {
    player.sendMessage(Common.message("foragerEmpty"));
    return;
  }
  spam(player, Common.message("foragerRummage"));
  for (const herb of held) {
    if (takeOut(player, herb.id, contents[herb.id]) < 0) {
      player.sendMessage(Common.message("foragerNoRoom"));
      break;
    }
  }
  player.getInventory().refreshItems();
}

/** The last herb and amount each player withdrew, for the worn Withdraw-last. */
const lastWithdrawn = new WeakMap();

/** The worn Withdraw-all (cache param 456, the equipment tab): every herb out, as the menu's Empty Pouch. Ours: not captured. */
function withdrawAll(event) {
  if (clicked(event)) emptyPouch(event.player);
}

/** The worn Withdraw-last (param 457): the last herb and amount again; with none yet (a new session), the Withdraw menu so a pick makes it the last. Ours: not captured. */
function withdrawLast(event) {
  const { player } = event;
  if (!clicked(event)) return;
  const last = lastWithdrawn.get(player);
  if (last) withdrawHerb(player, last.herb, last.amount);
  else withdraw(event);
}

function withdrawHerb(player, herb, entered) {
  const name = herbName(herb.id);
  const taken = takeOut(player, herb.id, Math.floor(entered));
  if (taken === 0) player.sendMessage(Common.message("foragerNoneOf", { herb: name }));
  else if (taken < 0) player.sendMessage(Common.message("foragerNoRoom"));
  else {
    player.getInventory().refreshItems();
    player.sendMessage(Common.message("foragerWithdrew", { amount: taken, herb: name }));
  }
}

/** One herb: how many (a count dialog), then that many as notes, at most what the pouch holds. */
function askAmount(player, herb) {
  player.setEnteredAmountAction({
    execute: (entered) => {
      // The pouch carried or worn when the amount comes in.
      const pouch = pouchOf(player);
      if (!Number.isFinite(entered) || entered <= 0 || !pouch) return;
      lastWithdrawn.set(player, { herb, amount: entered });
      withdrawHerb(player, herb, entered);
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(Common.message("foragerHowMany"));
}

const MENU = 187;
const MENU_CHOICES = 3;
const MAIN_MODAL = (161 << 16) | 16;
const SCRIPT_MAINMODAL_OPEN = 2524;
const SCRIPT_MENU = 217;
const SCRIPT_RESTORE_INPUT = 2158;
const PAUSE_BUTTON = 1;
const MENU_SLOTS = 127;
/** The herbs each player's open Withdraw menu lists. */
const menus = new WeakMap();

/** Withdraw: the "Withdraw Herb" menu: Empty Pouch, every herb with its count (0 included), Exit. */
function withdraw(event) {
  const { player } = event;
  const pouch = clicked(event);
  if (!pouch) return;
  const contents = stored(player);
  const herbList = pouchHerbs();
  const labels = [
    Common.message("foragerMenuEmpty"),
    ...herbList.map((herb) => Common.message("foragerMenuHerb", { herb: herb.label, amount: contents[herb.id] ?? 0 })),
    Common.message("foragerMenuExit"),
  ];
  menus.set(player, { herbs: herbList });
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  player.setInterfaceId(MENU);
  sender.sendSubInterface(MAIN_MODAL, MENU, 0);
  sender.sendClientScript(SCRIPT_MENU, Common.message("foragerMenuTitle"), labels.join(" | "), 1);
  sender.sendInterfaceFlagsRange((MENU << 16) | MENU_CHOICES, 0, MENU_SLOTS, PAUSE_BUTTON);
}

function closeMenu(player) {
  menus.delete(player);
  const sender = player.getPacketSender();
  sender.closeSubInterface(MAIN_MODAL);
  sender.sendInterfaceScript(SCRIPT_RESTORE_INPUT);
  player.setInterfaceId(-1);
}

function chooseMenu(event) {
  const buttonId = Number(event.buttonId ?? 0);
  if ((event.groupId ?? (buttonId >>> 16)) !== MENU || (event.childId ?? (buttonId & 0xffff)) !== MENU_CHOICES) return;
  const { player } = event;
  const menu = menus.get(player);
  if (!menu) return;
  event.handled = true;
  closeMenu(player);
  // The pouch still carried or worn.
  const pouch = pouchOf(player);
  if (!pouch) return;
  const index = Number(event.action);
  if (index === 0) emptyPouch(player);
  else if (index >= 1 && index <= menu.herbs.length) askAmount(player, menu.herbs[index - 1]);
}

function menuClosed({ player, interfaceId }) {
  if (interfaceId !== MENU || !menus.has(player)) return;
  menus.delete(player);
  player.getPacketSender().sendInterfaceScript(SCRIPT_RESTORE_INPUT);
}

/** The bank's and the deposit box's Empty (op 9): every herb goes into the bank, unnoted and silently, as far as it has room. */
function bankEmpty(event) {
  if (event.handled || event.op !== BANK_EMPTY_OP || event.item?.getId?.() !== pouchId()) return;
  const { player } = event;
  if (!(event.depositBox || core.Bank.isOpen(player))) return;
  event.handled = true;
  const pouch = event.item;
  const contents = stored(player);
  const held = pouchHerbs().filter((herb) => (contents[herb.id] ?? 0) > 0);
  if (held.length === 0) {
    player.sendMessage(Common.message("foragerEmpty"));
    return;
  }
  for (const { id } of held) {
    const bank = player.getBank(core.Bank.getTabForItem(player, id));
    const item = new core.Item(id, contents[id]);
    if (core.PluginManager.emitCanBankItem(player, item) === false) continue;
    const amount = bank.getAddableAmount(item);
    if (amount <= 0) continue;
    bank.add(item.setAmount(amount), false);
    event.deposited = true;
    contents[id] -= amount;
    if (contents[id] <= 0) delete contents[id];
  }
  save(player, contents);
  if (event.depositBox) return;
  // A bank search shows the search results, not the tab.
  if (player.isSearchingBank()) player.getBank(core.Bank.BANK_SEARCH_TAB_INDEX).refreshItems();
  else player.getBank(player.getCurrentBankTab()).refreshItems();
  player.getInventory().refreshItems();
}

function gamevals(names) {
  return new Set(names.map((name) => core.CacheDefinitions.getObjId(name)).filter(Number.isInteger));
}

/**
 * The 4-dose form of a 3-dose product, for each of the recipes' naming forms (`3dose…`,
 * `…_3`, `…3`), checked by the item's own name: "Compost potion(3)" -> "Compost potion(4)".
 */
function fourDoseOf(product) {
  if (typeof product !== "string") return null;
  const productId = core.CacheDefinitions.getObjId(product);
  const name = core.ItemDefinition.forId(productId)?.getName?.() ?? "";
  if (!/\(3\)$/.test(name)) return null;
  const wanted = name.replace(/\(3\)$/, "(4)");
  const candidates = [
    product.startsWith("3dose") ? `4dose${product.slice(5)}` : null,
    /_3$/.test(product) ? product.replace(/_3$/, "_4") : null,
    /3$/.test(product) ? product.replace(/3$/, "4") : null,
  ];
  for (const candidate of candidates) {
    const id = candidate && core.CacheDefinitions.getObjId(candidate);
    if (Number.isInteger(id) && core.ItemDefinition.forId(id)?.getName?.() === wanted) return id;
  }
  return null;
}

/**
 * A secondary ingredient is kept 90% of the time: one after the recipe's first (its primary, the
 * potion being made: a haemostatic poultice, an unfinished potion) that is not a potion or a vial,
 * or the Wiki's torstol potion (unf) in an upgrade; a 3-dose potion comes as a 4-dose one.
 */
function mix(request, relic = effect) {
  if (!Common.effectActive(request.player, relic)) return;
  if (!alsoSaved) {
    alsoSaved = gamevals(effect.alsoSaved);
    neverSaved = gamevals(effect.neverSaved);
  }
  const name = (id) => core.ItemDefinition.forId(id)?.getName?.() ?? "";
  const unfinished = /\(unf\)$/i.test(name(request.productId));
  if (!unfinished) {
    // Other sources add to the relic's chance (Wiki: "this stacks additively with other sources").
    const bonus = { player: request.player, chance: 0 };
    api.emitCustomEvent("herblore:secondary-save-chance", bonus);
    const chance = relic.secondarySaveChance + bonus.chance;
    request.consume.forEach((item, index) => {
      // Already kept by another listener (Prescription goggles' own roll): no second vial back.
      if (item.count <= 0) return;
      const secondary = index > 0 && (alsoSaved.has(item.id) || !Common.isPotion(item.id));
      if (!secondary || neverSaved.has(item.id) || Math.random() >= chance) return;
      item.count = 0;
      // A kept ingredient that came in a vial (the torstol potion (unf)) keeps its vial too.
      if (Common.isPotion(item.id)) {
        const vial = request.returns?.find((returned) => returned.count > 0 && /^vial$/i.test(name(returned.id)));
        if (vial) vial.count--;
      }
    });
  }
  // Brewed with 4 doses, not 3: only a potion brewed from an unfinished one, not an upgrade of a dosed potion.
  const upgrade = request.consume.some((item) => /\(\d\)$/.test(name(item.id)));
  const fourDose = upgrade ? null : fourDoseOf(request.recipe?.product);
  if (!Number.isInteger(fourDose)) return;
  request.productId = fourDose;
  // The dose is the relic's: an amulet of chemistry that answered first spends no charge on it.
  request.extraDose = false;
}

/** A league's batch (`leagueBatch`, Demonic Pacts' Herblore all at once), as the production relics answer. */
function allAtOnce(request) {
  if (!active(request.player)) return;
  const batch = effect.leagueBatch?.[Common.effectLeague(request.player)];
  const actions = batch ? Common.batchActions(batch, request) : null;
  if (actions) request.actions = Math.max(request.actions, actions);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.friendlyForager;
  api.persistAttribute(POUCH_STORE_ATTRIBUTE, {});
  api.onPlayerLogin(({ player }) => migrateItemMeta(player));
  for (const name of effect.triggers) api.onCustomEvent(name, find);
  api.onItemAction(effect.toolName, { Check: check, Fill: fill, Withdraw: withdraw, "Withdraw-all": withdrawAll, "Withdraw-last": withdrawLast });
  api.onInterfaceActionClick(chooseMenu);
  api.onCustomEvent("interface:closed", menuClosed);
  api.onCustomEvent(core.Bank.INVENTORY_OP_EVENT, bankEmpty);
  api.onCustomEvent("herblore:mix", (request) => mix(request));
  api.onCustomEvent("skills:actions-per-cycle", allAtOnce);
};

module.exports.POUCH_STORE_ATTRIBUTE = POUCH_STORE_ATTRIBUTE;
module.exports.migrateItemMeta = migrateItemMeta;
module.exports.mix = mix;
