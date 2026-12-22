/**
 * Clue geodes (https://oldschool.runescape.wiki/w/Clue_geode): every successful mining action
 * rolls each clue tier the player can hold another clue of, at
 * 1 in floor(floor(floor(base * 0.7) * CA) / (100 + Mining) * tier modifier), where base is the rock's
 * rock golem base. Anything that emits "mining:success" with a petBase (rocks, crashed stars)
 * rolls them. Opening a geode gives the clue scroll.
 *
 * Captures: "You find a clue geode!" (227/00068), or "You find a scroll box!" once it comes as a box (234), both
 * spam, after the ore's own line. The text for opening a geode is not captured.
 */
let core = null;
let pluginApi = null;
let tiers = [];

function buildTiers(ids) {
  return [
    { name: "beginner", modifier: 0.2, geodeId: ids.CLUE_GEODE_BEGINNER_, scrollId: ids.CLUE_SCROLL_BEGINNER_ },
    { name: "easy", modifier: 1.7, geodeId: ids.CLUE_GEODE_EASY_, scrollId: ids.CLUE_SCROLL_EASY_ },
    { name: "medium", modifier: 2, geodeId: ids.CLUE_GEODE_MEDIUM_, scrollId: ids.CLUE_SCROLL_MEDIUM_ },
    { name: "hard", modifier: 3.3, geodeId: ids.CLUE_GEODE_HARD_, scrollId: ids.CLUE_SCROLL_HARD_ },
    { name: "elite", modifier: 10, geodeId: ids.CLUE_GEODE_ELITE_, scrollId: ids.CLUE_SCROLL_ELITE_ },
  ];
}

/** 1 in this many for one tier (Wiki formula; the visible Mining level). */
function geodeChance(petBase, miningLevel, modifier, combatAchievement = false) {
  const base = Math.floor(petBase * 7 / 10);
  const adjusted = combatAchievement ? Math.floor(base * 95 / 100) : base;
  return Math.floor(adjusted * Math.round(modifier * 10) / ((100 + miningLevel) * 10));
}

// OSRS allows one clue of each tier at a time, in any of its forms, carried or banked.
function ownsClue(player, tier) {
  const request = { player, tier: tier.name, allowed: null };
  pluginApi?.emitCustomEvent?.("treasure-trails:can-receive", request);
  if (typeof request.allowed === "boolean") return !request.allowed;
  const names = new Set(
    ["Clue scroll", "Clue bottle", "Clue nest", "Clue geode", "Scroll box"].map((form) => `${form} (${tier.name})`)
  );
  const contains = (container) =>
    container?.getItems?.().some(
      (item) => item?.getAmount() > 0 && names.has(core.ItemDefinition.forId(item.getId()).getName())
    );
  if (contains(player.getInventory())) {
    return true;
  }
  return Array.from({ length: core.Bank.TOTAL_BANK_TABS }, (_, tab) => player.getBank(tab)).some(contains);
}

function giveGeode(player, geodeId) {
  const request = {player, itemId: geodeId, box: false};
  pluginApi?.emitCustomEvent?.("treasure-trails:clue-item", request);
  geodeId = request.itemId;
  const inventory = player.getInventory();
  inventory.forceAdd(player, new core.Item(geodeId, 1));
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, request.box ? "You find a scroll box!" : "You find a clue geode!");
  // "mining:geode" { player, itemId }: the geode found here (after any box rewrite), for a
  // league's "Obtain a Clue Geode While Mining".
  pluginApi?.emitCustomEvent?.("mining:geode", { player, itemId: geodeId });
}

function rollClueGeodes({ player, skill, petBase }, random = Math.random) {
  if (!player || skill !== core.Skill.MINING || !(petBase > 0)) {
    return;
  }
  const level = player.getSkillManager().getCurrentLevel(core.Skill.MINING);
  for (const tier of tiers) {
    // Content may make clue geodes commoner ("treasure-trails:vessel-chance", a league relic): `multiplier` times.
    const boost = { player, vessel: "geode", tier: tier.name, multiplier: 1 };
    pluginApi?.emitCustomEvent?.("treasure-trails:vessel-chance", boost);
    if (boost.allowed === false) continue;
    const achievement = { player, tier: tier.name, currentThresholdMet: false };
    if (tier.name !== "beginner") pluginApi?.emitCustomEvent?.("combat-achievements:tier", achievement);
    const base = geodeChance(petBase, level, tier.modifier, achievement.currentThresholdMet === true);
    const chance = base < 1 ? base : Math.max(1, Math.floor(base / (boost.multiplier > 1 ? boost.multiplier : 1)));
    if (chance < 1 || Math.floor(random() * chance) !== 0) {
      continue;
    }
    if (ownsClue(player, tier)) {
      pluginApi?.emitCustomEvent?.("treasure-trails:missed-clue", { player, tier: tier.name });
      continue;
    }
    giveGeode(player, tier.geodeId);
  }
}

function openClueGeode(event) {
  const request = {...event, handled: false};
  pluginApi?.emitCustomEvent?.("treasure-trails:open-vessel", request);
  if (request.handled) return true;
  const { player } = event;
  const tier = tiers.find((entry) => entry.geodeId === event.itemId);
  if (!tier) {
    return false;
  }
  const inventory = player.getInventory();
  const item = inventory.getItems()[event.slot];
  if (item?.getId() !== tier.geodeId || item.getAmount() < 1 || event.item && event.item !== item) return true;
  inventory.deleteAtSlot(event.slot, 1);
  inventory.adds(tier.scrollId, 1);
  player.sendMessage("You open the geode and find a clue scroll.");
  return true;
}

function attach(api) {
  pluginApi = api;
  core = api.core;
  tiers = buildTiers(core.ItemIdentifiers);
  for (const tier of tiers) {
    api.onItemAction(`Clue geode (${tier.name})`, { Open: openClueGeode });
  }
  api.onCustomEvent("mining:success", rollClueGeodes);
}

module.exports = { attach, rollClueGeodes, geodeChance };
