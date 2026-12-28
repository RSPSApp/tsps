/**
 * Christmas cracker (item 962), used on another player. Since the 8 May 2024 update (Wiki,
 * Christmas cracker) the puller wishes for a partyhat colour and a trinket in two skillmulti menus
 * (group 270, mode 26), and both players get the wished partyhat and trinket. Everything here
 * follows the rev-243 capture: the refusal lines and their order (busy, then Ironman, then Accept
 * Aid), both menus' titles, items and labels, the busy varbit while a menu is up, "The other player
 * has moved." when the target left its tile before the trinket was chosen, and the pull itself
 * (animation 365 on the puller only, the cracker's slot becoming the partyhat, the four messages).
 *
 * Wiki: five noted iron ore is the iron ore trinket (the menu shows the unnoted ore, as captured).
 * Group Ironmen may pull one with their own group; Accept Aid does not apply to them, since Ironmen
 * are always set to not accept aid. A reward that no longer fits falls to the floor under its owner.
 */
const BUSY_VARBIT = 12393;
const PULL_ANIMATION = 365; // human_explodingvial
/** Clientscript 2046's first argument for both wish menus, as captured. */
const WISH_MENU_MODE = 26;
const PULL_DISTANCE = 1;
const ACCEPT_AID_ATTRIBUTE = "accept-aid";

const PARTYHAT_TITLE = "Which colour of party hat do you wish for?";
const TRINKET_TITLE = "What trinket do you wish for?";
const MOVED_MESSAGE = "The other player has moved.";
const PRIZES_MESSAGE = "Hey! You both got prizes!";
const PULLER_MESSAGE = "You pull a Christmas cracker...";

const GROUP_MODES = new Set(["group", "group-hardcore", "group-unranked"]);
/** By the appearance's pronouns (0 he, 1 she, 2 they), as the Ironman trade refusal. */
const PRONOUNS = [["He", "stands", "his"], ["She", "stands", "her"], ["They", "stand", "their"]];

let pluginApi;
let core;
let partyhats;
let trinkets;

/** Menu order as captured: the label, the menu's icon and what is given. */
function loadWishes(ids) {
  partyhats = [
    ["Red partyhat", ids.RED_PARTYHAT],
    ["Yellow partyhat", ids.YELLOW_PARTYHAT],
    ["Green partyhat", ids.GREEN_PARTYHAT],
    ["Blue partyhat", ids.BLUE_PARTYHAT],
    ["Purple partyhat", ids.PURPLE_PARTYHAT],
    ["White partyhat", ids.WHITE_PARTYHAT],
  ].map(([label, id]) => ({ label, id }));
  trinkets = [
    ["Chocolate bar", ids.CHOCOLATE_BAR],
    ["Chocolate cake", ids.CHOCOLATE_CAKE],
    ["Gold ring", ids.GOLD_RING],
    ["Iron ore", ids.IRON_ORE, ids.IRON_ORE_2, 5],
    ["Black dagger", ids.BLACK_DAGGER],
    ["Law rune", ids.LAW_RUNE],
    ["Spinach roll", ids.SPINACH_ROLL],
    ["Silk", ids.SILK],
    ["Holy symbol", ids.HOLY_SYMBOL],
    ["Silver bar", ids.SILVER_BAR],
  ].map(([label, icon, id = icon, amount = 1]) => ({ label, icon, id, amount }));
}

function ironmanMode(player) {
  const query = { player, mode: "none" };
  pluginApi.emitCustomEvent("ironman:mode", query);
  return query.mode ?? "none";
}

function sameGroup(player, other) {
  const query = { player, other, same: false, ironman: false };
  pluginApi.emitCustomEvent("grouping:same-group", query);
  return query.same === true && query.ironman === true;
}

function pronounsOf(player) {
  const appearance = player.getAppearance?.();
  const value = appearance?.getPronouns?.() ?? (appearance?.isMale?.() === false ? 1 : 0);
  return PRONOUNS[value] ?? PRONOUNS[0];
}

function inTrade(player) {
  const state = player.getTrading?.()?.getState?.();
  const { TradeState } = core;
  return state != null && TradeState != null && state !== TradeState.NONE && state !== TradeState.REQUESTED_TRADE;
}

/**
 * As Player.busy() and Player.hasBlockingInterface(): a custom interface that does not block gameplay
 * is not busy. Without hasBlockingInterface (a bare player), any open main interface counts.
 */
function isBusy(target) {
  return target.getHitpoints?.() <= 0
    || target.getDueling?.()?.inDuel?.() === true
    || inTrade(target)
    || target.getCreationMenu?.() != null
    || target.getDialogueManager?.()?.isActive?.() === true
    || target.busy?.() === true
    || (typeof target.hasBlockingInterface === "function"
      ? target.hasBlockingInterface() === true
      : target.getInterfaceId?.() > 0);
}

/** The Ironman line for whichever side is one, or null; two Group Ironmen of one group are fine. */
function ironmanRefusal(player, target) {
  const playerMode = ironmanMode(player);
  const targetMode = ironmanMode(target);
  if (playerMode === "none" && targetMode === "none") return { line: null, groupMates: false };
  if (GROUP_MODES.has(playerMode) && GROUP_MODES.has(targetMode) && sameGroup(player, target)) {
    return { line: null, groupMates: true };
  }
  if (playerMode !== "none") {
    return { line: GROUP_MODES.has(playerMode) ? "You are an Ironman. You stand with your group." : "You are an Ironman. You stand alone." };
  }
  const [pronoun, stands, possessive] = pronounsOf(target);
  const name = target.getDisplayName();
  return {
    line: GROUP_MODES.has(targetMode)
      ? `${name} is an Ironman. ${pronoun} ${stands} with ${possessive} group.`
      : `${name} is an Ironman. ${pronoun} ${stands} alone.`,
  };
}

/** The first refusal, in the captured order, or null. */
function refusal(player, target) {
  if (isBusy(target)) return `${target.getDisplayName()} is busy at the moment.`;
  const iron = ironmanRefusal(player, target);
  if (iron.line) return iron.line;
  if (!iron.groupMates && target.getAttribute?.(ACCEPT_AID_ATTRIBUTE) === false) {
    return `${target.getDisplayName()} is not accepting aid.`;
  }
  return null;
}

/** The cracker's slot: the one used, else the first holding one; -1 when gone. */
function crackerSlot(player, slot) {
  const items = player.getInventory().getItems();
  const cracker = core.ItemIdentifiers.CHRISTMAS_CRACKER;
  if (Number.isInteger(slot) && items[slot]?.getId?.() === cracker) return slot;
  return items.findIndex((item) => item?.getId?.() === cracker);
}

function isOnline(target) {
  return target.isRegistered?.() !== false;
}

/** Busy while a wish menu is up, cleared once as it is answered, closed or replaced. */
function holdBusy(player) {
  player.setCreationMenu?.(null);
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  };
}

function openWishMenu(player, title, wishes, icon, chosen) {
  const release = holdBusy(player);
  const icons = wishes.map(icon);
  const menu = new core.CreationMenu(title, icons, {
    execute(itemId) {
      release();
      const wish = wishes[icons.indexOf(itemId)];
      if (wish) chosen(wish);
    },
  }, { labels: wishes.map((wish) => wish.label), maxAmount: 1, lastAmount: 1, mode: WISH_MENU_MODE, onClose: release });
  player.getPacketSender().sendCreationMenu(menu);
}

function openPartyhatMenu(pull) {
  openWishMenu(pull.player, PARTYHAT_TITLE, partyhats, (hat) => hat.id, (hat) => openTrinketMenu(pull, hat));
}

/** Opens whatever the target did meanwhile; where it is counts at the trinket's choice (captured). */
function openTrinketMenu(pull, hat) {
  openWishMenu(pull.player, TRINKET_TITLE, trinkets, (trinket) => trinket.icon, (trinket) => resolvePull(pull, hat, trinket));
}

/** Dying in place is not moving: the refusal after this says busy. */
function targetStayed({ player, target, start, area }) {
  return isOnline(target)
    && (target.getPrivateArea?.() ?? null) === area
    && (player.getPrivateArea?.() ?? null) === area
    && target.getLocation().equals(start)
    && player.getLocation().isWithinDistance(target.getLocation(), PULL_DISTANCE);
}

/** Into the inventory as far as it fits (stacks join their stack), the rest on the floor under its owner. */
function give(player, id, amount) {
  const inventory = player.getInventory();
  const fits = inventory.getAddableAmount(new core.Item(id, amount));
  if (fits > 0) inventory.add(new core.Item(id, fits), false);
  if (amount > fits) {
    core.ItemOnGroundManager.registerLocation(player, new core.Item(id, amount - fits), player.getLocation().clone());
  }
}

function resolvePull(pull, hat, trinket) {
  const { player, target } = pull;
  if (!isOnline(player) || player.getHitpoints?.() <= 0) return;
  const slot = crackerSlot(player, pull.slot);
  if (slot < 0) return;
  if (!targetStayed(pull)) {
    player.sendMessage(MOVED_MESSAGE);
    return;
  }
  const refused = refusal(player, target);
  if (refused) {
    player.sendMessage(refused);
    return;
  }
  // As a trade: when one of the two can't be saved, nothing changes hands.
  const saving = { players: [player, target], allowed: true };
  pluginApi.emitCustomEvent("persistence:can-save", saving);
  if (!saving.allowed) {
    player.sendMessage("The cracker could not be pulled. You keep it."); // Ours
    return;
  }

  player.setPositionToFace(target.getLocation());
  player.performAnimation(new core.Animation(PULL_ANIMATION));
  player.sendMessage(PULLER_MESSAGE);
  player.sendMessage(PRIZES_MESSAGE);
  target.sendMessage(`${player.getDisplayName()} pulls a Christmas cracker with you.`);
  target.sendMessage(PRIZES_MESSAGE);

  const inventory = player.getInventory();
  inventory.setItem(slot, new core.Item(hat.id, 1));
  give(player, trinket.id, trinket.amount);
  inventory.refreshItems();
  give(target, hat.id, 1);
  give(target, trinket.id, trinket.amount);
  target.getInventory().refreshItems();
  pluginApi.emitCustomEvent("persistence:save", { players: [player, target], reason: "christmas-cracker" });
}

function useCrackerOnPlayer(event) {
  const { player, target, itemId } = event;
  if (itemId !== core.ItemIdentifiers.CHRISTMAS_CRACKER) return;
  event.handled = true;
  if (!target || target === player || !isOnline(target)) return;
  const slot = crackerSlot(player, event.slot);
  if (slot < 0) return;
  const refused = refusal(player, target);
  if (refused) {
    player.sendMessage(refused);
    return;
  }
  openPartyhatMenu({
    player,
    target,
    slot,
    start: target.getLocation().clone(),
    area: target.getPrivateArea?.() ?? null,
  });
}

function start(api) {
  pluginApi = api;
  core = api.core;
  loadWishes(core.ItemIdentifiers);
}

module.exports = {
  name: "ChristmasCracker",
  description: "Pulling a Christmas cracker with another player: both wish for a partyhat and a trinket and both get them.",
  register(api) {
    start(api);
    api.onItemOnPlayer(useCrackerOnPlayer, { noted: false });
  },
  _test: {
    start, useCrackerOnPlayer, BUSY_VARBIT, PULL_ANIMATION, WISH_MENU_MODE,
    get partyhats() { return partyhats; },
    get trinkets() { return trinkets; },
  },
};
