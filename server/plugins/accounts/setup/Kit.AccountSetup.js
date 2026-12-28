"use strict";

// What a bot's plan gave it, so that a death can tell it from what the bot gathered itself (the plan option `kitDrops`,
// Plans.PlayerSdk). The record is an attribute of the bot, `{ carried, bank }`: how much of each item it was given to carry and
// in its bank. Amounts, not single items: coins stack and a shark is a shark, so what a bot has above its kit is its own.
//
// Only the bots host opens a record, for its own bots. A player without one (a real player's character, whatever runs on it) is
// never touched here.
//
// An item counts under its name without what use changes: notes, charges, wear and "(broken)". Potions count in doses and
// shared food in portions, so a half-drunk potion is still the kit's.

/** Persisted, beside `bots:pool`: a saved bot account comes back knowing what was given to it. */
const KIT_ATTRIBUTE = "bots:kit";

const USED = /\s*(?:\((?:\d+|empty|uncharged|broken|damaged)\)|\s(?:100|75|50|25|0))$/;
/** Food eaten in portions: its whole name, and how many portions a part of it is. */
const PORTIONS = [
  [/^1\/2 (.* pizza)$/, 1], [/^(.* pizza)$/, 2],
  [/^half an? (.* pie)$/, 1], [/^(.* pie)$/, 2],
  [/^slice of (cake)$/, 1], [/^2\/3 (.*cake)$/, 2], [/^((?:chocolate )?cake)$/, 3],
];

const forms = new Map();

/** What one of an item counts as: `{ key, units, vessel }` (`vessel`: the key of the empty vial a potion leaves). */
function formOf(core, itemId) {
  let form = forms.get(itemId);
  if (form) return form;
  const id = core.ItemDefinition.unnotedId(itemId);
  const full = String(core.ItemDefinition.forId(id).getName() ?? "").toLowerCase();
  const request = { itemId: id, family: null };
  core.PluginManager.emitCustomEvent("potions:dose-family", request);
  const name = full.replace(USED, "") || `item ${id}`;
  if (request.family) {
    const empty = request.family.byDose[0];
    form = { key: name, units: request.family.doses, vessel: empty > 0 ? formOf(core, empty).key : null };
  } else {
    const portion = PORTIONS.map(([pattern, units]) => ({ found: pattern.exec(name), units })).find(({ found }) => found);
    form = portion ? { key: portion.found[1], units: portion.units, vessel: null } : { key: name, units: 1, vessel: null };
  }
  forms.set(itemId, form);
  return form;
}

const real = (items) => items.filter((item) => item && item.getId() > 0 && item.getAmount() > 0);

/** Counts items (`{ id, amount }`) by what they are: `{ key: units }`. A potion counts its vial too. */
function count(core, items) {
  const out = {};
  for (const { id, amount } of items) {
    const { key, units, vessel } = formOf(core, id);
    out[key] = (out[key] ?? 0) + units * amount;
    if (vessel) out[vessel] = (out[vessel] ?? 0) + amount;
  }
  return out;
}

/** What was in an open window as a death began and has no room in the inventory (PlayerDeathTask.besideInventory). */
function windowRows(core, player) {
  const rows = player.getAttribute(core.Player.WINDOW_ITEMS_ATTRIBUTE);
  return Array.isArray(rows) ? rows : [];
}

const plainItems = (items) => real(items).map((item) => ({ id: item.getId(), amount: item.getAmount() }));
const carriedBy = (core, player) => count(core, [
  ...plainItems(player.getInventory().getItems()), ...plainItems(player.getEquipment().getItems()), ...windowRows(core, player)]);
const bankedBy = (core, player) => count(core, (player.getBanks() ?? []).flatMap((tab) => (tab ? plainItems(tab.getItems()) : [])));

const recordOf = (player) => player.getAttribute(KIT_ATTRIBUTE) ?? null;

function write(player, carried, bank) {
  const kept = (counts) => Object.fromEntries(Object.entries(counts).filter(([, units]) => units > 0));
  player.setAttribute(KIT_ATTRIBUTE, { carried: kept(carried), bank: kept(bank) });
}

/** A bot the host logged in on its plan's setup: all it has is what it was given. */
function open(player, core) {
  write(player, carriedBy(core, player), bankedBy(core, player));
}

/**
 * The record brought up to what the bot has now: what left its bank is on it, what it no longer carries is in its bank or used up.
 * `banked: false` (a death): what it no longer carries is gone.
 */
function settle(player, core, { banked = true } = {}) {
  const record = recordOf(player);
  if (!record) return null;
  const has = carriedBy(core, player);
  const inBank = bankedBy(core, player);
  const carried = {};
  const bank = {};
  for (const key of new Set([...Object.keys(record.carried), ...Object.keys(record.bank)])) {
    const stored = Math.min(record.bank[key] ?? 0, inBank[key] ?? 0);
    const given = (record.carried[key] ?? 0) + (record.bank[key] ?? 0) - stored;
    carried[key] = Math.min(given, has[key] ?? 0);
    bank[key] = banked ? Math.min(stored + given - carried[key], inBank[key] ?? 0) : stored;
  }
  write(player, carried, bank);
  return recordOf(player);
}

/**
 * Runs `apply`, which gives the player the checked setup `plan`, and adds what it gave to the record. For a player without one it
 * only runs it.
 */
function giving(player, core, plan, apply) {
  const record = settle(player, core);
  if (!record) return apply();
  const emptied = (section) => plan.kit ? section !== "bank" : plan.replace.has(section);
  const before = {
    carried: count(core, [
      ...(emptied("inventory") ? [] : plainItems(player.getInventory().getItems())),
      ...(emptied("equipment") ? [] : plainItems(player.getEquipment().getItems())), ...windowRows(core, player)]),
    bank: emptied("bank") ? {} : bankedBy(core, player),
  };
  try {
    return apply();
  } finally {
    const after = { carried: carriedBy(core, player), bank: bankedBy(core, player) };
    const now = {};
    for (const place of ["carried", "bank"]) {
      now[place] = {};
      for (const [key, units] of Object.entries(after[place])) {
        const had = before[place][key] ?? 0;
        now[place][key] = Math.min(record[place][key] ?? 0, had) + Math.max(0, units - had);
      }
    }
    write(player, now.carried, now.bank);
  }
}

/** Runs `apply`, which puts back the loadout the bot logged in with: all it carries then is what it was given. */
function restoring(player, core, apply) {
  const record = settle(player, core);
  const result = apply();
  if (record) write(player, carriedBy(core, player), record.bank);
  return result;
}

/** What the death lets the player keep, chosen as PlayerDeathTask.dropItems does. */
function keptItems(player, killer, core) {
  const Task = core.PlayerDeathTask;
  const by = Task.treatedAsPvm(player, killer, false) ? null : killer;
  return new Set(Task.getItemsToKeep(player, Task.getAmountToKeep(player, by), Task.protectsCosmetics(player, by), undefined, by && by !== player ? by : null));
}

/**
 * Takes the kit off a dying bot, just before the death drops its items: nothing is made of it, no loot, no coins for an
 * untradeable, no grave. What the death keeps stays, and counts first. What the bot has above its kit is left to the death.
 */
function withhold(player, killer, core) {
  const record = settle(player, core);
  if (!record) return;
  const left = { ...record.carried };
  const take = (id, amount) => {
    const { key, units, vessel } = formOf(core, id);
    const taken = Math.min(amount, Math.ceil((left[key] ?? 0) / units));
    left[key] = Math.max(0, (left[key] ?? 0) - taken * units);
    if (vessel) left[vessel] = Math.max(0, (left[vessel] ?? 0) - taken);
    return taken;
  };
  const kept = keptItems(player, killer, core);
  const lost = [];
  for (const container of [player.getEquipment(), player.getInventory()]) {
    container.getItems().forEach((item, slot) => {
      if (!item || item.getId() <= 0 || item.getAmount() <= 0) return;
      if (kept.has(item)) take(item.getId(), item.getAmount());
      else lost.push({ id: item.getId(), amount: item.getAmount(),
        leave: (amount) => container.setItem(slot, amount > 0 ? item.clone().setAmount(amount) : new core.Item(-1, 0)) });
    });
  }
  const rows = windowRows(core, player);
  const beside = core.PlayerDeathTask.besideInventory(player);
  const stay = new Map(rows.map((row) => [row, row.amount]));
  rows.forEach((row, index) => {
    if (kept.has(beside[index])) take(row.id, row.amount);
    else lost.push({ id: row.id, amount: row.amount, leave: (amount) => stay.set(row, amount) });
  });
  // The fullest potion first, so that the kit's doses take no more of the bot's own than they must; vials after the potions.
  const rank = ({ id }) => (formOf(core, id).vessel ? 1000 : 0) + formOf(core, id).units;
  lost.sort((a, b) => rank(b) - rank(a));
  for (const { id, amount, leave } of lost) {
    const taken = take(id, amount);
    if (taken > 0) leave(amount - taken);
  }
  if (rows.length) {
    const left = rows.filter((row) => stay.get(row) > 0).map((row) => (stay.get(row) === row.amount ? row : { ...row, amount: stay.get(row) }));
    player.setAttribute(core.Player.WINDOW_ITEMS_ATTRIBUTE, left.length ? left : null);
  }
}

module.exports = { KIT_ATTRIBUTE, open, settle, giving, restoring, withhold };
