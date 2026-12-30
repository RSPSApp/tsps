"use strict";

const { OFFICE_SLOTS } = require("../world/gravestones/Common.Gravestones");
const WINDOW = "inventory:window-items";
const HELD = "plugin-cache:unavailable";
const GRAVE = "gravestones:grave";
const OFFICE = "gravestones:office";
const OFFERS = "grand-exchange-offers";
const LIMITS = "grand-exchange-limits";
const CHEST = "loot-chest-contents";
const PRESETS = "pvp:custom-presets";
const HISTORY = "grand-exchange-history";
const RECLAIM = "nex:reclaim";
const itemAttributes = [WINDOW, PRESETS, GRAVE, OFFICE, OFFERS, HISTORY, CHEST];

// Only visit item-bearing records. A quest stage, NPC or coordinate can have the very same number.
function mapRecords(value, convert) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(entry => mapRecords(entry, convert));
  const result = { ...value };
  for (const [key, child] of Object.entries(value)) {
    if (key === "itemId" || (key === "id" && "amount" in value)) result[key] = convert(child);
    else if (child && typeof child === "object") result[key] = mapRecords(child, convert);
  }
  return result;
}

function savedItem(item, pluginAliases) {
  if (!item.meta && pluginAliases.savedItem(item.id) === item.id) return item;
  return mapRecords(item, pluginAliases.savedItem);
}

function mapOtherReferences(attributes, convert) {
  if (attributes[LIMITS]) attributes[LIMITS] = Object.fromEntries(
    Object.entries(attributes[LIMITS]).map(([key, limit]) => [convert(/^\d+$/.test(key) ? Number(key) : key), limit]));
  const layout = attributes[GRAVE]?.layout;
  for (const key of ["inventory", "equipment"]) if (Array.isArray(layout?.[key])) layout[key] = layout[key].map(convert);
}

function savedAttributes(attributes, pluginAliases) {
  const result = { ...attributes };
  for (const key of itemAttributes) if (result[key]) result[key] = mapRecords(result[key], pluginAliases.savedItem);
  if (Array.isArray(result[RECLAIM])) result[RECLAIM] = result[RECLAIM].map(([id, amount, meta]) =>
    [pluginAliases.savedItem(id), amount, ...(meta ? [mapRecords(meta, pluginAliases.savedItem)] : [])]);
  mapOtherReferences(result, pluginAliases.savedItem);
  return result;
}

function reclaimRow({ id, amount, meta }) {
  return meta ? [id, amount, meta] : [id, amount];
}

function restore(save, pluginAliases, canRestoreEquipment) {
  const attributes = save.attributes ?? {};
  const waiting = [];
  function decode(record) {
    let missing = false;
    const item = mapRecords(record, id => {
      if (typeof id !== "string" || !id.includes(":")) return id;
      const number = pluginAliases.itemId(id);
      if (number === undefined) missing = true;
      return number ?? id;
    });
    return missing ? undefined : item;
  }

  // Keep unavailable stacks (including a bag with unavailable contents) outside playable slots.
  // PlayerSave carries unregistered attributes through logins while a plugin is absent.
  function restoreSlots(slots, container) {
    if (!Array.isArray(slots)) return;
    slots.forEach((record, slot) => {
      if (!record || (typeof record.id === "number" && !record.meta)) return;
      const item = decode(record);
      if (!item) waiting.push({ container, slot, record });
      slots[slot] = item ?? { id: -1, amount: 0 };
    });
  }
  restoreSlots(save.inventory, "inventory");
  restoreSlots(save.equipment, "equipment");
  if (save.banks instanceof Map) for (const [tab, slots] of save.banks) restoreSlots(slots, tab);
  if (Array.isArray(attributes[WINDOW])) {
    restoreSlots(attributes[WINDOW], "window");
    attributes[WINDOW] = attributes[WINDOW].filter(item => item?.id !== -1);
  }
  for (const key of [PRESETS, HISTORY, OFFERS, OFFICE, CHEST, GRAVE, RECLAIM]) {
    const rows = key === GRAVE ? attributes[key]?.items : attributes[key];
    if (!rows) continue;
    for (const [slot, row] of Object.entries(rows)) {
      if (!row) continue;
      const record = key === RECLAIM ? { id: row[0], amount: row[1], meta: row[2] } : row;
      const item = decode(record);
      if (!item) {
        waiting.push({ container: key === GRAVE ? OFFICE : key, slot, record });
        if (key === OFFERS) delete rows[slot];
        else rows[slot] = null;
      } else rows[slot] = key === RECLAIM ? reclaimRow(item) : item;
    }
    if (key === GRAVE) attributes[key].items = rows.filter(Boolean);
    else if ([CHEST, HISTORY, RECLAIM].includes(key)) attributes[key] = rows.filter(Boolean);
  }
  mapOtherReferences(attributes, id => pluginAliases.itemId(id) ?? id);
  for (const held of Array.isArray(attributes[HELD]) ? attributes[HELD] : []) {
    const { container, slot, record } = held;
    const item = decode(record);
    if (!item) {
      waiting.push(held);
      continue;
    }
    if (container === OFFICE) {
      const office = attributes[OFFICE] ??= [];
      const free = office.findIndex(row => !row);
      if (free >= 0) office[free] = item;
      else if (office.length < OFFICE_SLOTS) office.push(item);
      else waiting.push(held);
      continue;
    }
    if (container === OFFERS || container === PRESETS) {
      const rows = attributes[container] ??= container === OFFERS ? {} : [];
      if (rows[slot]) waiting.push(held);
      else rows[slot] = item;
      continue;
    }
    if ([CHEST, HISTORY, RECLAIM].includes(container)) {
      (attributes[container] ??= []).push(container === RECLAIM ? reclaimRow(item) : item);
      continue;
    }
    const slots = container === "inventory" ? save.inventory : container === "equipment" ? save.equipment : save.banks?.get?.(container);
    if (Array.isArray(slots) && slot >= 0 && slot < slots.length && !(slots[slot]?.id > 0) &&
        (container !== "equipment" || canRestoreEquipment(slots, slot, item.id))) slots[slot] = item;
    else if (Number.isInteger(container) && save.banks instanceof Map) {
      if (!slots) save.banks.set(container, []);
      save.banks.get(container).push(item);
    } else if (container === "window") {
      (attributes[WINDOW] ??= []).push(item);
    } else {
      const free = save.inventory.findIndex(row => !(row?.id > 0));
      if (free < 0) waiting.push(held);
      else save.inventory[free] = item;
    }
  }
  delete attributes[HELD];
  if (waiting.length) attributes[HELD] = waiting;
  save.attributes = attributes;
  return save;
}

module.exports = { savedItem, savedAttributes, restore };
