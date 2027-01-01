"use strict";

// Sources: OSRS Wiki Treasure Trails, Scroll case, Scroll box and Mimic scroll case.
// X Marks the Spot unlocks boxes and the combined cap; only one clue is active.
const TIERS = Object.freeze(["beginner", "easy", "medium", "hard", "elite", "master"]);
const MIMIC_ATTRIBUTE = "treasure-trails:mimic-case";
const CASE_ATTRIBUTES = Object.freeze(Object.fromEntries(TIERS.map(tier => [tier, Object.freeze({
  minor: `treasure-trails:${tier}-minor-case`, major: `treasure-trails:${tier}-major-case`,
})])));
/** All Settings' clue scroll warnings (374-379), by tier. */
const WARNING_VARBITS = Object.freeze({beginner: 10693, easy: 10694, medium: 10695, hard: 10723, elite: 10724, master: 10725});
const MINOR_ATTRIBUTE = CASE_ATTRIBUTES.beginner.minor;
const MAJOR_ATTRIBUTE = CASE_ATTRIBUTES.beginner.major;
const BOX_OPENED = "You open the clue box and find a clue scroll inside!";
const CLUE_ALCHEMY = "Wouldn't you rather solve the clue?";
const FORM = /^(Clue scroll|Scroll box|Clue bottle|Clue nest|Clue geode) \((beginner|easy|medium|hard|elite|master)\)$/;
const Dialogue = require("./trails/Dialogue.TreasureTrails");
let api, core;
let cases = new Map(), forms = new Map();

function classify(id) {
  if (!forms.has(id)) {
    const match = FORM.exec(core.ItemDefinition.forId(id)?.getName());
    forms.set(id, match ? {form: match[1], tier: match[2]} : null);
  }
  return forms.get(id);
}

function containers(player) {
  return [player.getInventory(), ...Array.from({length: core.Bank.TOTAL_BANK_TABS}, (_, tab) => player.getBank?.(tab))];
}

/**
 * Scroll boxes: unlocked by X Marks the Spot, then a plugin may answer
 * `treasure-trails:scroll-boxes` {player, unlocked, capacity:null} to unlock them another way or
 * set the combined limit itself (a league's tier passive: always boxes, no limit).
 */
function boxes(player) {
  const query = {player, key: "x_marks_the_spot", complete: null};
  api.emitCustomEvent("quest:is-complete", query);
  const request = {player, unlocked: query.complete === true, capacity: null};
  api.emitCustomEvent("treasure-trails:scroll-boxes", request);
  return request;
}

function boxUnlocked(player) {
  return boxes(player).unlocked;
}

function capacity(player, tier = "beginner") {
  if (!TIERS.includes(tier)) return null;
  const box = boxes(player);
  if (!box.unlocked) return 1;
  if (typeof box.capacity === "number" && box.capacity >= 1) return box.capacity;
  return 2 + [CASE_ATTRIBUTES[tier].minor, CASE_ATTRIBUTES[tier].major, MIMIC_ATTRIBUTE]
    .filter(key => player.getAttribute(key) === true).length;
}

/**
 * `treasure-trails:unclaimed` {player, items:[]}: each place where a player's won loot waits (a raid's chest, the
 * Doom of Mokhaiotl's pile, a drift net) adds its items, {id or itemId, amount}.
 */
function unclaimed(player, tier) {
  const request = {player, items: []};
  api.emitCustomEvent("treasure-trails:unclaimed", request);
  return request.items.reduce((sum, item) =>
    sum + (classify(item?.itemId ?? item?.id)?.tier === tier ? Math.max(0, item.amount) : 0), 0);
}

/** The player's clues of a tier, in any form: carried, banked, or waiting in loot they have won. */
function count(player, tier = "beginner") {
  return unclaimed(player, tier) + containers(player).reduce((total, container) => total + (container?.getItems?.() ?? []).reduce((sum, item) =>
    sum + (item && classify(item.getId())?.tier === tier ? Math.max(0, item.getAmount()) : 0), 0), 0);
}

function queryCapacity(request) {
  const tier = String(request?.tier).toLowerCase();
  if (request?.player && TIERS.includes(tier)) request.capacity = capacity(request.player, tier);
}

function canReceive(request) {
  const tier = String(request?.tier).toLowerCase();
  if (request?.player && TIERS.includes(tier)) request.allowed = (tier === "beginner" || core.WorldDefinition.isMembersWorld())
    && count(request.player, tier) + (request.pending > 0 ? request.pending : 0) < capacity(request.player, tier);
}

function clueItem(request) {
  const type = classify(request?.itemId);
  if (!request?.player || !type) return;
  request.box = boxUnlocked(request.player);
  if (request.box) request.itemId = core.ItemIdentifiers[`SCROLL_BOX_${type.tier.toUpperCase()}_`];
}

function prepareTake(request) {
  if (request?.allow !== true || !request.player) return;
  const type = classify(request.itemId);
  if (!type) return;
  if (type.tier !== "beginner" && !core.WorldDefinition.isMembersWorld()) { request.allow = false; return; }
  if (type.form === "Clue scroll" && ownsActiveClue(request.player, type.tier)) {
    request.allow = false;
    request.player.sendMessage("You already have a clue scroll of this tier.");
    return;
  }
  const room = Math.max(0, capacity(request.player, type.tier) - count(request.player, type.tier));
  if (room < 1) {
    request.allow = false;
    request.player.sendMessage(type.form === "Scroll box" ? "You can't take any more of that tier of scroll box."
      : "You already have a clue scroll of this tier.");
    return;
  }
  request.amount = Math.min(request.amount, room);
  if (type.form === "Clue scroll") request.amount = Math.min(request.amount, 1);
  if (type.form === "Scroll box") request.discard = Math.max(request.discard,
    Math.max(0, request.groundItem.getItem().getAmount() - room));
}

/**
 * "treasure-trails:clue-gained" { player, tier }: a clue scroll reached the inventory from a box, a vessel or the floor.
 * The trail runtimes start a new one's trail there and then, as live does: the box's clue arrives as its step's own item.
 */
function clueGained(player, tier) {
  api.emitCustomEvent("treasure-trails:clue-gained", {player, tier});
}

function taken(request) {
  const type = classify(request?.itemId);
  if (type?.form === "Clue scroll") clueGained(request.player, type.tier);
  if (type?.form !== "Scroll box" || !(request.discarded > 0)) return;
  request.player.sendMessage(request.discarded === 1
    ? "One of your scroll boxes was destroyed as you have too many of that tier."
    : "Some of your scroll boxes were destroyed as you have too many of that tier.");
}

/**
 * With the tier's clue scroll warning on, a clue dropped for a player at capacity is mentioned. The row is ticked while its
 * varbit is 0 (struct param 1084), so 1 turns the warning off.
 */
function warnMissedClue(player, tier, box) {
  if (player.getPacketSender?.().getVarbit?.(WARNING_VARBITS[tier]) === 1) return;
  const article = tier === "easy" || tier === "elite" ? "an" : "a";
  player.sendMessage(`You have a sneaking suspicion that you would have received ${article} ${tier} ${box ? "scroll box" : "clue scroll"}.`);
}

/**
 * `treasure-trails:missed-clue` {player, tier}: a skilling source (nest, geode, bottle, Agility,
 * salvage) rolled a clue the player could not take; the tier's warning says so.
 */
function missedClue(request) {
  const tier = String(request?.tier).toLowerCase();
  if (!request?.player || !TIERS.includes(tier)) return;
  if (tier !== "beginner" && !core.WorldDefinition.isMembersWorld()) return;
  warnMissedClue(request.player, tier, boxUnlocked(request.player));
}

function filterDrops(request) {
  if (!request?.player || !Array.isArray(request.drops)) return;
  const unlocked = boxUnlocked(request.player);
  const remaining = new Map(TIERS.map(tier => [tier, Math.max(0, capacity(request.player, tier) - count(request.player, tier))]));
  const warned = new Set();
  for (let index = 0; index < request.drops.length; index++) {
    // A minigame's own rows name the item `id` (the Gauntlet, Doom of Mokhaiotl).
    const drop = request.drops[index], type = classify(drop.itemId ?? drop.id);
    if (!type) continue;
    if (type.tier !== "beginner" && !core.WorldDefinition.isMembersWorld()) { request.drops.splice(index--, 1); continue; }
    const room = remaining.get(type.tier);
    if (room < 1) {
      request.drops.splice(index--, 1);
      if (!warned.has(type.tier)) warnMissedClue(request.player, type.tier, unlocked);
      warned.add(type.tier);
      continue;
    }
    drop.amount = Math.min(drop.amount, room);
    remaining.set(type.tier, room - drop.amount);
    if (type.form === "Clue scroll" || type.form === "Scroll box") {
      const id = core.ItemIdentifiers[`${unlocked ? "SCROLL_BOX" : "CLUE_SCROLL"}_${type.tier.toUpperCase()}_`];
      if (drop.itemId !== undefined) drop.itemId = id;
      if (drop.id !== undefined) drop.id = id;
    }
  }
}

function ownsActiveClue(player, tier) {
  const matches = (id, amount) => amount > 0 && classify(id)?.tier === tier && classify(id).form === "Clue scroll";
  if (containers(player).some(container => container?.getItems?.().some(item => item && matches(item.getId(), item.getAmount())))) return true;
  const storage = {player, grave: null, office: []};
  api.emitCustomEvent("gravestones:state", storage);
  if ([...(storage.grave?.items ?? []), ...(storage.office ?? [])].some(item => item && matches(item.id, item.amount))) return true;
  const retrieval = {player, items: []};
  api.emitCustomEvent("item-retrieval:items", retrieval);
  return retrieval.items.some(item => matches(item.itemId, item.amount));
}

function clicked(event) {
  if (!Number.isInteger(event?.slot)) return null;
  const item = event.player.getInventory().getItems()[event.slot];
  return item?.getAmount() > 0 && (!event.item || event.item === item)
    && (!Number.isInteger(event.itemId) || event.itemId === item.getId()) ? item : null;
}

function openBox(event) {
  const item = clicked(event), type = item && classify(item.getId());
  if (type?.form !== "Scroll box") return false;
  if (type.tier !== "beginner" && !core.WorldDefinition.isMembersWorld()) return true;
  // Content may refuse a box (a league character with no open beginner step): it stays shut, and says why itself.
  const check = { player: event.player, tier: type.tier, allowed: true };
  api.emitCustomEvent("treasure-trails:box-check", check);
  if (!check.allowed) return true;
  if (ownsActiveClue(event.player, type.tier)) {
    event.player.sendMessage("The clue box refuses to open - you already have a clue.");
    return true;
  }
  const inventory = event.player.getInventory();
  if (item.getAmount() > 1 && inventory.isFull()) {
    // rsprox 243/960002 t569: a game message, on the click's own tick.
    event.player.sendMessage("The clue box refuses to open - you don't have enough space for a clue.");
    return true;
  }
  const clue = core.ItemIdentifiers[`CLUE_SCROLL_${type.tier.toUpperCase()}_`];
  inventory.deleteAtSlot(event.slot, 1);
  inventory.adds(clue, 1);
  clueGained(event.player, type.tier);
  const started = inventory.getItems().find(entry => entry && classify(entry.getId())?.form === "Clue scroll"
    && classify(entry.getId()).tier === type.tier);
  // The clue is shown in an item box, with the box's line copied to the chat.
  Dialogue.itemBox(event.player, started?.getId() ?? clue, BOX_OPENED);
  return true;
}

function openVessel(event) {
  const requested = classify(event?.itemId ?? event?.item?.getId());
  // The service owns recognized vessel requests even when their clicked snapshot
  // is stale. Do not let a rejected click fall through to legacy grant handlers.
  if (requested && ["Clue nest", "Clue geode", "Clue bottle"].includes(requested.form)) event.handled = true;
  const item = clicked(event), type = item && classify(item.getId());
  if (!type || !["Clue nest", "Clue geode", "Clue bottle"].includes(type.form)) return;
  event.handled = true;
  if (type.tier !== "beginner" && !core.WorldDefinition.isMembersWorld()) return true;
  const request = {player: event.player, itemId: item.getId(), box: false};
  clueItem(request);
  if (!request.box && ownsActiveClue(event.player, type.tier)) {
    event.player.sendMessage(type.form === "Clue nest" ? "The nest refuses to give up its prize - you already have a clue."
      : "You already have a clue of that tier.");
    return true;
  }
  const inventory = event.player.getInventory();
  const id = request.box ? request.itemId : core.ItemIdentifiers[`CLUE_SCROLL_${type.tier.toUpperCase()}_`];
  const rewards = [id];
  if (type.form === "Clue nest" && core.WorldDefinition.isMembersWorld()) rewards.push(core.ItemIdentifiers.BIRD_NEST_6);
  let slotsNeeded = 0;
  for (const reward of rewards) {
    // These outputs have no metadata. A tagged copy is a different stack,
    // and an existing matching stack must also have room below its limit.
    const matching = core.ItemDefinition.forId(reward).isStackable() && inventory.getItems().some(entry =>
      entry.getId() === reward && JSON.stringify(entry.getMeta() ?? null) === "null");
    if (!matching) slotsNeeded++;
    else if (core.ItemOnGroundManager.inventoryCapacity(event.player, new core.Item(reward)) < 1) {
      inventory.full();
      return true;
    }
  }
  if (inventory.getFreeSlots() + (item.getAmount() === 1 ? 1 : 0) < slotsNeeded) {
    inventory.full();
    return true;
  }
  if (clicked(event) !== item) return true;
  inventory.deleteAtSlot(event.slot, 1);
  for (const reward of rewards) inventory.adds(reward, 1);
  if (!request.box) clueGained(event.player, type.tier);
  return true;
}

function eligible(player, id) {
  const entry = cases.get(id);
  if (!entry) return null;
  return player.getAttribute(entry.attribute) !== true && !containers(player).some(container =>
    container?.getItems?.().some(item => item?.getId() === id && item.getAmount() > 0));
}

/**
 * Alchemy on a clue scroll asks "Wouldn't you rather solve the clue?" alone in the item box,
 * then "Proceed to cast ... on it." / "Cancel the alchemy spell." (rsprox 1000473, a hard clue).
 */
function clueAlchemy(request) {
  if (classify(request?.itemId)?.form === "Clue scroll") request.box = CLUE_ALCHEMY;
}

function caseEligible(request) {
  if (request?.player && cases.has(request.itemId)) request.eligible = eligible(request.player, request.itemId);
}

function milestoneRewards(player, completed, milestones) {
  return milestones.filter(row => row.item_id && completed >= row.completed && eligible(player, row.item_id) === true)
    .map(row => ({itemId: row.item_id, amount: 1, noted: false}));
}

function queryMilestones(request) {
  if (request?.handled) return;
  if (request?.player && Array.isArray(request.milestones) && Array.isArray(request.drops)) {
    request.drops.push(...milestoneRewards(request.player, request.completed, request.milestones));
    request.handled = true;
  }
}

function sync({player}) {
  for (const entry of cases.values()) {
    const varbit = core.CacheDefinitions.getVarbitId(entry.varbit);
    if (varbit != null) player.getPacketSender().sendVarbit(varbit, player.getAttribute(entry.attribute) === true ? 1 : 0);
  }
}

function openCase(event) {
  const item = clicked(event), entry = item && cases.get(item.getId());
  if (!entry) return false;
  if (entry.tier !== "beginner" && !core.WorldDefinition.isMembersWorld()) return true;
  if (event.player.getAttribute(entry.attribute) === true) {
    event.player.sendMessage("You have already increased your clue capacity with this scroll case.");
    return true;
  }
  event.player.getInventory().deleteAtSlot(event.slot, 1);
  event.player.setAttribute(entry.attribute, true);
  sync(event);
  api.emitCustomEvent("persistence:save", {player: event.player, reason: "scroll-case"});
  const held = entry.tier == null ? null : capacity(event.player, entry.tier);
  event.player.sendMessage(entry.tier == null ? "You have increased the capacity for all of your clue scrolls by one!"
    : Number.isFinite(held) ? `You can now hold ${held} ${entry.tier} clues.` : `You can hold any number of ${entry.tier} clues.`);
  return true;
}

module.exports = function attach(pluginApi) {
  api = pluginApi; core = api.core; forms = new Map(); cases = new Map();
  Dialogue.attach(api);
  for (const tier of TIERS) {
    for (const kind of ["minor", "major"]) {
      const id = core.ItemIdentifiers[`${kind.toUpperCase()}_${tier.toUpperCase()}_SCROLL_CASE`];
      cases.set(id, {tier, attribute: CASE_ATTRIBUTES[tier][kind], varbit: `scroll_case_${tier}_${kind}`});
    }
    api.onItemAction(`Scroll box (${tier})`, {Open: openBox});
    if (tier !== "master") api.onItemAction(`Clue bottle (${tier})`, {Open: openVessel});
  }
  cases.set(core.ItemIdentifiers.MIMIC_SCROLL_CASE, {tier: null, attribute: MIMIC_ATTRIBUTE, varbit: "scroll_case_mimic"});
  for (const [id, entry] of cases) {
    api.persistAttribute(entry.attribute, false);
    api.onItemAction(core.ItemDefinition.forId(id).getName(), {Open: openCase});
  }
  api.onCustomEvent("treasure-trails:capacity", queryCapacity);
  api.onCustomEvent("treasure-trails:can-receive", canReceive);
  api.onCustomEvent("treasure-trails:clue-item", clueItem);
  api.onCustomEvent("treasure-trails:open-vessel", openVessel);
  api.onCustomEvent("treasure-trails:case-eligible", caseEligible);
  api.onCustomEvent("treasure-trails:milestone-rewards", queryMilestones);
  api.onCustomEvent("ground-items:take", prepareTake);
  api.onCustomEvent("ground-items:taken", taken);
  api.onCustomEvent("npc-drops:roll", filterDrops);
  api.onCustomEvent("treasure-trails:missed-clue", missedClue);
  api.onCustomEvent("magic:alchemy-warning", clueAlchemy);
  api.onPlayerLogin(sync);
};
Object.assign(module.exports, {MINOR_ATTRIBUTE, MAJOR_ATTRIBUTE, MIMIC_ATTRIBUTE, CASE_ATTRIBUTES, WARNING_VARBITS,
  capacity, count, canReceive, clueAlchemy, filterDrops, missedClue, openBox, openCase, milestoneRewards, sync});
