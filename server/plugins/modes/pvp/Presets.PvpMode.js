const { GameConstants } = require("../../../src/main/typescript/elvarg/game/GameConstants");
const { CacheDefinitions } = require("../../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
const { SkillManager } = require("../../../src/main/typescript/elvarg/game/content/skill/SkillManager");
const { CombatSpecial } = require("../../../src/main/typescript/elvarg/game/content/combat/CombatSpecial");
const { CombatSpells } = require("../../../src/main/typescript/elvarg/game/content/combat/magic/CombatSpells");
const { Autocasting } = require("../../../src/main/typescript/elvarg/game/content/combat/magic/Autocasting");
const { Presetable } = require("../../../src/main/typescript/elvarg/game/content/presets/Presetable");
const { Wilderness } = require("../../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const { isSafeLocation: isFeroxSafeLocation } = require("../../areas/ferox/Bounds.FeroxEnclave");
const { Item } = require("../../../src/main/typescript/elvarg/game/model/Item");
const { Skill } = require("../../../src/main/typescript/elvarg/game/model/Skill");
const { EquipmentRequirements } = require("../../../src/main/typescript/elvarg/game/model/equipment/EquipmentRequirements");
const { EffectTimer } = require("../../../src/main/typescript/elvarg/game/model/EffectTimer");
const { PluginManager } = require("../../../src/main/typescript/elvarg/plugins/PluginManager");
const { DuelState } = require("../../../src/main/typescript/elvarg/game/content/Duelling");
const { MagicSpellbook } = require("../../../src/main/typescript/elvarg/game/model/MagicSpellbook");
const { Flag } = require("../../../src/main/typescript/elvarg/game/model/Flag");
const { Bank } = require("../../../src/main/typescript/elvarg/game/model/container/impl/Bank");
const { Misc } = require("../../../src/main/typescript/elvarg/util/Misc");
const { ItemIdentifiers } = require("../../../src/main/typescript/elvarg/util/ItemIdentifiers");
const fs = require("fs");
const path = require("path");
const { setPresetShopPricesEnabled } = require("../../../src/main/typescript/elvarg/game/definition/loader/impl/ShopDefinitionLoader");
const {
  GROUP_ID,
  COMPONENT,
  PRESET_ROW_START,
  PRESET_LEVEL_START,
  PRESET_ROW_COUNT,
  GLOBAL_ROW_COUNT,
  CUSTOM_ROW_COUNT,
  INVENTORY_SLOT_START,
  INVENTORY_SLOT_COUNT,
  EQUIPMENT_SLOT_START,
  EQUIPMENT_PLACEHOLDER_START,
  EQUIPMENT_SLOTS,
  STAT_ROW_START,
  STAT_MAX_ROW_START,
  uid,
  buildPresetsInterfaceDefinition,
} = require("./PresetsWidget.PvpMode");

const CURRENT_PRESET_ATTRIBUTE = "pvp:current-preset";

const OPEN_ON_DEATH_ATTRIBUTE = "pvp:open-presets-on-death";
const CUSTOM_PRESETS_ATTRIBUTE = "pvp:custom-presets";
const CUSTOM_PRESET_SLOT_ATTRIBUTE = "pvp:selected-custom-preset-slot";
let presetsEnabled = false;

let pluginApi = null;

/**
 * Not mid-fight, nowhere in a duel (from the request to the end), and not where the player can't teleport out
 * (Last Man Standing, Castle Wars, raids, the Inferno, the Gauntlet, Pest Control and the other
 * minigames that keep their own gear and refuse teleports, through their area or the plugins' teleport hooks, as
 * TeleportHandler asks): a preset there would re-gear them, bank the minigame's items and reset their stats.
 * An area's optional canLoadPreset(player) policy is true/false/null: permit re-gearing despite that area's
 * teleport restriction, refuse re-gearing (the Fight Cave, which lets a player teleport out), or keep the teleport fallback. Other guards still apply.
 */
function presetBusyRefusal(player) {
  const duel = player.getDueling?.()?.getState?.();
  if (duel !== undefined && duel !== DuelState.NONE) return "You can't load a preset during a duel.";
  if (pluginApi?.core?.CombatFactory?.inCombat?.(player)) return "You can't load a preset during combat.";
  const area = player.getArea?.();
  const areaPermission = area?.canLoadPreset?.(player);
  // The area's canTeleport and the teleport hooks are asked only whether the player could leave: their own
  // teleport refusals ("You can't leave just like that!") are kept out of the chat, so the preset refusal
  // is the one line shown.
  if (areaPermission === false || (areaPermission !== true && withoutMessages(player, () => area?.canTeleport?.(player, 20)) === false)) {
    return "You can't load a preset here.";
  }
  if (withoutMessages(player, () => PluginManager.emitCanTeleport(player, 20)) === false) return "You can't load a preset here.";
  return null;
}

/** Runs probe with the player's chat messages dropped, then puts their packet sender back as it was. */
function withoutMessages(player, probe) {
  const sender = player.getPacketSender?.();
  if (!sender) return probe();
  const own = Object.prototype.hasOwnProperty.call(sender, "sendMessage");
  const previous = sender.sendMessage;
  sender.sendMessage = () => sender;
  try {
    return probe();
  } finally {
    if (own) sender.sendMessage = previous;
    else delete sender.sendMessage;
  }
}

/**
 * "presets:account-barred" { player, barred, message }: an account that may never use presets,
 * wherever it stands (an Ironman, and so every league character), answers barred = true.
 */
function accountBarred(player) {
  const request = { player, barred: false, message: null };
  pluginApi?.emitCustomEvent?.("presets:account-barred", request);
  return request;
}

/** Whether this account may ever load a preset (not whether it may here, now). */
function accountMayUsePresets(player) {
  return accountBarred(player).barred !== true;
}

/**
 * "presets:can-use" { player, allow, message }: other content may keep a player from presets
 * where they stand (a Clan Wars match), after "presets:account-barred". `quiet` skips the
 * message (the automatic opening after a death).
 */
function canUsePresets(player, quiet = false) {
  const account = accountBarred(player);
  const request = account.barred === true
    ? { player, allow: false, message: account.message }
    : { player, allow: true, message: null };
  if (request.allow) pluginApi?.emitCustomEvent?.("presets:can-use", request);
  if (!request.allow && !quiet && request.message) player.sendMessage(request.message);
  return request.allow;
}

function shouldOpenOnDeath(player) {
  return player.getAttribute(OPEN_ON_DEATH_ATTRIBUTE) !== false;
}

const MAX_PRESETS = CUSTOM_ROW_COUNT;
const MAIN_MODAL_UID = (161 << 16) | 16;

const INTERFACE_DEFINITION = buildPresetsInterfaceDefinition();

const STAT_LABELS = ["Attack", "Defence", "Strength", "Hitpoints", "Ranged", "Prayer", "Magic"];
// One list: the predefined presets, then the player's own slots.
const GLOBAL_ROW_UIDS = Array.from({ length: GLOBAL_ROW_COUNT }, (_, row) =>
  uid(PRESET_ROW_START + row)
);
const CUSTOM_ROW_UIDS = Array.from({ length: CUSTOM_ROW_COUNT }, (_, row) =>
  uid(PRESET_ROW_START + GLOBAL_ROW_COUNT + row)
);
const PRESET_BUTTON_UIDS = [
  uid(COMPONENT.LOAD_BUTTON),
  uid(COMPONENT.SAVE_BUTTON),
  uid(COMPONENT.DEATH_BUTTON),
  ...GLOBAL_ROW_UIDS,
  ...CUSTOM_ROW_UIDS,
];

const COMBAT_SKILLS = [
  Skill.ATTACK,
  Skill.DEFENCE,
  Skill.STRENGTH,
  Skill.HITPOINTS,
  Skill.RANGED,
  Skill.PRAYER,
  Skill.MAGIC,
];

const SPELLBOOKS = { NORMAL: MagicSpellbook.NORMAL, ANCIENT: MagicSpellbook.ANCIENT, LUNAR: MagicSpellbook.LUNAR, ARCEUUS: MagicSpellbook.ARCEUUS };
const EQUIPMENT_KEYS = new Set(["head", "cape", "amulet", "weapon", "body", "shield", "legs", "hands", "feet", "ring", "ammo"]);

function loadPlayerPresets() {
  const file = path.join(__dirname, "..", "data", "pvp-presets-players.json");
  const rows = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(rows) || rows.length !== GLOBAL_ROW_COUNT) throw new Error(`[presets] ${file} must contain ${GLOBAL_ROW_COUNT} presets`);
  const keys = new Set();
  const readItem = (value, location) => {
    const itemKey = typeof value === "string" ? value : value?.[0];
    const amount = typeof value === "string" ? 1 : value?.[1];
    if (typeof itemKey !== "string" || (typeof value !== "string" && (!Array.isArray(value) || value.length !== 2))) throw new Error(`[presets] ${location} must be an ItemIdentifiers key or [key, amount]`);
    const id = ItemIdentifiers[itemKey];
    if (!Number.isInteger(id)) throw new Error(`[presets] ${location} has unknown ItemIdentifiers key ${itemKey}`);
    if (!Number.isInteger(amount) || amount < 1 || amount > 0x7fffffff) throw new Error(`[presets] ${location}.amount must be 1..2147483647`);
    return new Item(id, amount);
  };
  const presets = rows.map((row, index) => {
    const location = `row ${index}`;
    if (!row || typeof row !== "object" || typeof row.key !== "string" || !/^[A-Z0-9_]+$/.test(row.key) || keys.has(row.key)) throw new Error(`[presets] ${location} has an invalid or duplicate key`);
    keys.add(row.key);
    if (typeof row.name !== "string" || !row.name.trim()) throw new Error(`[presets] ${location}.name must be a non-empty string`);
    if (!Array.isArray(row.inventory) || row.inventory.length > 28) throw new Error(`[presets] ${location}.inventory must contain at most 28 items`);
    if (!row.equipment || typeof row.equipment !== "object" || Array.isArray(row.equipment) || Object.keys(row.equipment).some((slot) => !EQUIPMENT_KEYS.has(slot))) throw new Error(`[presets] ${location}.equipment has an invalid slot name`);
    if (!Array.isArray(row.stats) || row.stats.length !== 7 || row.stats.some((level) => !Number.isInteger(level) || level < 1 || level > 99)) throw new Error(`[presets] ${location}.stats must contain seven levels from 1 to 99`);
    if (!Object.hasOwn(SPELLBOOKS, row.spellbook)) throw new Error(`[presets] ${location}.spellbook is invalid`);
    if (row.autocastSpellId !== undefined && !Number.isInteger(row.autocastSpellId)) throw new Error(`[presets] ${location}.autocastSpellId must be an integer`);
    return [row.key, new Presetable(row.name, row.inventory.map((item, slot) => readItem(item, `${location}.inventory[${slot}]`)), Object.entries(row.equipment).map(([slot, item]) => readItem(item, `${location}.equipment.${slot}`)), row.stats, SPELLBOOKS[row.spellbook], true, row.autocastSpellId ?? -1)];
  });
  return { list: presets.map(([, preset]) => preset), byKey: new Map(presets) };
}

const PLAYER_PRESETS = loadPlayerPresets();
const GLOBAL_PRESETS = PLAYER_PRESETS.list;

function getGlobalPresetPool() {
  return GLOBAL_PRESETS.filter((preset) => preset != null);
}

function getGlobalPresetByName(name) {
  if (typeof name !== "string" || name.length === 0) {
    return null;
  }
  const target = name.trim().toLowerCase();
  for (const preset of getGlobalPresetPool()) {
    const presetName = preset?.getName?.();
    if (typeof presetName === "string" && presetName.trim().toLowerCase() === target) {
      return preset;
    }
  }
  return null;
}

function getGlobalPresetByKey(key) {
  return typeof key === "string" ? PLAYER_PRESETS.byKey.get(key) ?? null : null;
}

function resolvePresetPool(options = {}) {
  const presetNames = Array.isArray(options?.presetNames)
    ? options.presetNames.filter((value) => typeof value === "string" && value.length > 0)
    : [];
  if (presetNames.length === 0) {
    return getGlobalPresetPool();
  }
  const resolved = presetNames
    .map((presetName) => getGlobalPresetByName(presetName))
    .filter((preset) => preset != null);
  return resolved.length > 0 ? resolved : getGlobalPresetPool();
}

function pickRandomGlobalPresetFromPool(options = {}) {
  const pool = resolvePresetPool(options);
  if (pool.length === 0) {
    return null;
  }
  const index = Math.floor(Math.random() * pool.length);
  return pool[index] ?? null;
}

function isPresetInterfaceOpen(player) {
  return player?.getInterfaceId?.() === GROUP_ID;
}

/**
 * Equipment slot for an item, straight from the cache. ItemDefinition.equipmentType is
 * never populated in this port - getEquipmentType().getSlot() returns -1 for every item -
 * so the cache's wearPos is the only working source.
 */
function equipmentSlotOf(itemId) {
  const wearPos = CacheDefinitions.getItem(itemId)?.wearPos;
  return EQUIPMENT_SLOTS.includes(wearPos) ? wearPos : -1;
}

function isValidItem(item) {
  return (
    item &&
    typeof item.getId === "function" &&
    typeof item.getAmount === "function" &&
    item.getId() > 0 &&
    item.getAmount() > 0
  );
}

function cloneItem(item) {
  if (!isValidItem(item)) {
    return null;
  }
  return typeof item.clone === "function"
    ? item.clone()
    : new Item(item.getId(), item.getAmount());
}

/** A preset's free copy stays out of the bank, on a world that has since turned PvP mode off too. */
function refusePresetItemBanking(event) {
  if (!event.item?.isUnbankable?.()) return;
  event.player.sendMessage("Preset items cannot be banked.");
  event.allow = false;
}

/**
 * What players keep from PvP mode whether or not it is on (PresetItems.plugin.js): their saved
 * presets and choices, which a save only carries for registered keys, and the bank refusal for
 * the preset copies they still hold. Registering twice is harmless: the keys are a set, and the
 * first bank refusal ends the check.
 */
function registerPlayerData(api) {
  api.persistAttribute(CUSTOM_PRESETS_ATTRIBUTE);
  api.persistAttribute(OPEN_ON_DEATH_ATTRIBUTE, true);
  api.persistAttribute(CUSTOM_PRESET_SLOT_ATTRIBUTE, -1);
  api.onCanBankItem(refusePresetItemBanking);
}

function spawnPresetItem(item, preset, player, server = false) {
  const next = cloneItem(item);
  if (next && !server && presetsEnabled && (PLAYER_PRESETS.list.includes(preset) || (!preset.getIsGlobal?.() && isSpawnable(next.getId())))) {
    next.setMetaValue(Item.UNTRADEABLE_META, true);
    next.setMetaValue(Item.UNBANKABLE_META, true);
    next.setMetaValue(Item.PRESET_META, true);
  }
  return next;
}

function isSpawnable(itemId) {
  const allowed = GameConstants.ALLOWED_SPAWNS;
  if (allowed?.has) {
    return allowed.has(itemId);
  }
  if (Array.isArray(allowed)) {
    return allowed.includes(itemId);
  }
  return false;
}

/** How many real (not preset-spawned) copies of `itemId` a container holds. */
function realAmount(container, itemId) {
  return container.getValidItems()
    .filter((item) => item.getId() === itemId && !item.isPresetItem?.())
    .reduce((sum, item) => sum + item.getAmount(), 0);
}

/** What bankCarriedItems would bank: everything carried but the preset's own spawned items. */
function carriedToBank(player) {
  return [...player.getInventory().getCopiedItems(), ...player.getEquipment().getCopiedItems()]
    .filter((item) => isValidItem(item) && !item.isPresetItem?.());
}

/**
 * Why the carried items can't all go to the bank, or null: one the bank refuses (a loot key, a raid's own item), or
 * no room. A full bank's `add` drops the item, and the inventory and equipment are reset straight after.
 */
function bankRefusal(player) {
  const carried = carriedToBank(player);
  for (const item of carried) {
    // Silenced as the teleport checks are: the refusal below is the only line (a loot key's own hook says it too).
    if (withoutMessages(player, () => pluginApi?.emitCanBankItem?.(player, item)) === false || item.isUnbankable?.()) {
      return `Your ${item.getDefinition?.()?.getName?.() ?? "item"} can't be sent to the bank.`;
    }
  }
  if (carried.length === 0) return null;
  // Plan the same ordered deposits on detached Bank owners. A reservation can be filled only once;
  // later charge/meta variants must find another slot, and matching stacks must have quantity room.
  // The real character and its stack identities remain untouched if any deposit would fail.
  const maximumSlots = Bank.usedSlots(player) + Bank.freeSlots(player);
  // It counts its bank space as the player's own bank does, open or closed.
  const plannedPlayer = {
    getBank: (tab) => plannedBanks[tab],
    getCurrentBankTab: () => player.getCurrentBankTab(),
    getStatus: () => player.getStatus(),
    getInterfaceId: () => player.getInterfaceId(),
  };
  const plannedBanks = player.getBanks().map((bank) => {
    const copy = new Bank(plannedPlayer);
    if (bank) copy.setItems(bank.getCopiedItems());
    return copy;
  });
  return Bank.withoutLimit(plannedPlayer, () => {
    for (const item of carried) {
      item.setId(item.getDefinition().unNote());
      const bank = plannedPlayer.getBank(Bank.getTabForItem(plannedPlayer, item.getId()));
      if (bank.getAddableAmount(item) < item.getAmount()) {
        return "You don't have enough bank space for the items you are carrying.";
      }
      bank.add(item, false);
      if (Bank.usedSlots(plannedPlayer) > maximumSlots) {
        return "You don't have enough bank space for the items you are carrying.";
      }
    }
    return null;
  });
}

/** Banks everything the player carries except the preset's own spawned items. */
function bankCarriedItems(player) {
  let moved = false;
  const carriedItems = [
    ...player.getInventory().getCopiedItems(),
    ...player.getEquipment().getCopiedItems(),
  ];
  for (const item of carriedItems) {
    if (!isValidItem(item) || item.isPresetItem?.()) {
      continue;
    }
    item.setId(item.getDefinition().unNote());
    player.getBank(Bank.getTabForItem(player, item.getId())).add(item, false);
    moved = true;
  }
  return moved;
}

function itemRecord(item) {
  if (!isValidItem(item)) {
    return null;
  }
  return {
    id: item.getId(),
    amount: item.getAmount(),
    meta: item.getMeta?.() ?? null,
  };
}

function itemFromRecord(record) {
  const id = Number(record?.id);
  const amount = Number(record?.amount);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(amount) || amount <= 0) {
    return null;
  }
  return new Item(id, amount, record?.meta ?? null);
}

function spellbookFromRecord(record) {
  const interfaceId = Number(record?.spellbookId);
  return [
    MagicSpellbook.NORMAL,
    MagicSpellbook.ANCIENT,
    MagicSpellbook.LUNAR,
    MagicSpellbook.ARCEUUS,
  ].find((spellbook) => spellbook.getInterfaceId() === interfaceId) ??
    MagicSpellbook.NORMAL;
}

function presetFromRecord(record) {
  const name = typeof record?.name === "string" ? record.name : "";
  if (!name) {
    return null;
  }
  const inventory = Array.isArray(record.inventory)
    ? record.inventory.map(itemFromRecord).filter((item) => item != null)
    : [];
  const equipment = Array.isArray(record.equipment)
    ? record.equipment.map(itemFromRecord).filter((item) => item != null)
    : [];
  const stats = Array.isArray(record.stats)
    ? record.stats.slice(0, COMBAT_SKILLS.length).map((level) =>
      Math.max(1, Math.floor(Number(level) || 1)))
    : [];
  if (stats.length !== COMBAT_SKILLS.length) {
    return null;
  }
  return new Presetable(
    name,
    inventory,
    equipment,
    stats,
    spellbookFromRecord(record),
    false,
    Number.isInteger(record.autocastSpellId) ? record.autocastSpellId : -1
  );
}

function presetRecord(preset) {
  return {
    name: preset.getName(),
    inventory: preset.getInventory().map(itemRecord).filter((item) => item != null),
    equipment: preset.getEquipment().map(itemRecord).filter((item) => item != null),
    stats: preset.getStats().map((level) => Math.max(1, Math.floor(Number(level) || 1))),
    spellbookId: preset.getSpellbook().getInterfaceId(),
    autocastSpellId: resolvePresetAutocastSpellId(preset),
  };
}

function customPresets(player) {
  const records = player?.getAttribute?.(CUSTOM_PRESETS_ATTRIBUTE);
  const presets = Array.isArray(records) ? records.map(presetFromRecord) : [];
  return Array.from({ length: MAX_PRESETS }, (_, index) => presets[index] ?? null);
}

function setCustomPreset(player, index, preset) {
  const records = Array.isArray(player.getAttribute(CUSTOM_PRESETS_ATTRIBUTE))
    ? [...player.getAttribute(CUSTOM_PRESETS_ATTRIBUTE)]
    : new Array(MAX_PRESETS).fill(null);
  records[index] = preset ? presetRecord(preset) : null;
  player.setAttribute(CUSTOM_PRESETS_ATTRIBUTE, records.slice(0, MAX_PRESETS));
}

function selectedCustomPresetSlot(player) {
  const slot = player.getAttribute(CUSTOM_PRESET_SLOT_ATTRIBUTE);
  return Number.isInteger(slot) && slot >= 0 && slot < MAX_PRESETS ? slot : -1;
}

function captureCombatStats(player) {
  const skills = player.getSkillManager();
  return COMBAT_SKILLS.map((skill) => skills.getMaxLevel(skill));
}

/**
 * A stand-in wearer built from a preset's own declared levels. Loading a preset writes
 * these stats onto the player, so gear those levels cannot wear must not go on either.
 */
function presetWearer(preset) {
  const levels = new Array(Skill.values().length).fill(1);
  const stats = Array.isArray(preset.getStats()) ? preset.getStats() : [];
  COMBAT_SKILLS.forEach((skill, index) => {
    levels[skill.getIndex()] = Math.max(1, Math.floor(Number(stats[index]) || 1));
  });
  const combatLevel = SkillManager.calculateCombatLevel(levels);
  return {
    getSkillManager: () => ({
      getMaxLevel: (skill) => levels[skill.getIndex()],
      getCombatLevel: () => combatLevel,
    }),
  };
}

function canEquipPresetItem(preset, item) {
  return equipmentSlotOf(item.getId()) >= 0 && EquipmentRequirements.meets(presetWearer(preset), item.getDefinition());
}

/** Whether a wearer with these seven combat levels (a kit's stats) can wear an item. */
function canWearAtStats(stats, itemId) {
  return canEquipPresetItem({ getStats: () => stats }, new Item(itemId, 1));
}

/**
 * A preset from a kit, plain data: `{ name, inventory, equipment: [{ id, amount }], stats,
 * spellbook: "normal"|"ancient"|"lunar", autocastSpellId }`.
 */
function presetFromKit(kit) {
  const items = (entries) => entries.map((entry) => new Item(entry.id, entry.amount ?? 1));
  const spellbook = SPELLBOOKS[String(kit.spellbook ?? "normal").toUpperCase()] ?? MagicSpellbook.NORMAL;
  return new Presetable(kit.name, items(kit.inventory), items(kit.equipment), [...kit.stats], spellbook, true,
    Number.isInteger(kit.autocastSpellId) ? kit.autocastSpellId : -1);
}

function resolvePresetAutocastSpellId(preset) {
  const value =
    preset?.getAutocastSpellId?.() ??
    (Number.isInteger(preset?.autocastSpellId) ? preset.autocastSpellId : -1);
  return Number.isInteger(value) && value > 0 ? value : -1;
}

function applyPresetAutocastIfDefined(player, preset) {
  const autocastSpellId = resolvePresetAutocastSpellId(preset);
  if (autocastSpellId <= 0) {
    return;
  }

  try {
    const spell = CombatSpells.getCombatSpell(autocastSpellId);
    if (spell && spell.getSpellbook?.() === player.getSpellbook?.()) {
      // A preset names a spell, not a casting style: the variant (Combat.autoCastDefensive, the shield
      // button's defensive casting) stays whatever the player last chose, and a preset without a spell
      // clears it with the autocast.
      Autocasting.setAutocast(player, spell);
    } else {
      Autocasting.setAutocast(player, null);
    }
  } catch (_error) {
    // Ignore invalid/missing spell ids for backwards compatibility with older saves.
    Autocasting.setAutocast(player, null);
  }
}

function getSpellbookDisplayName(spellbook) {
  const MagicSpellbook =
    require("../../../src/main/typescript/elvarg/game/model/MagicSpellbook").MagicSpellbook;
  if (spellbook === MagicSpellbook.ANCIENT) {
    return "Ancient";
  }
  if (spellbook === MagicSpellbook.LUNAR) {
    return "Lunar";
  }
  if (spellbook === MagicSpellbook.ARCEUUS) {
    return "Arceuus";
  }
  if (spellbook === MagicSpellbook.NORMAL) {
    return "Normal";
  }
  return "Normal";
}

function isPresetBlockedInWilderness(player) {
  return Wilderness.isIn(player) && !isFeroxSafeLocation(player?.getLocation?.());
}

/** The combat level a preset's stat line would give (same formula as SkillManager). */
function presetCombatLevel(preset) {
  const stats = Array.isArray(preset?.getStats?.()) ? preset.getStats() : [];
  if (stats.length < 7) {
    return null;
  }
  return presetWearer(preset).getSkillManager().getCombatLevel();
}

function renderPresetLists(player) {
  const sender = player.getPacketSender();
  const pool = getGlobalPresetPool();
  const presets = customPresets(player);
  const selected = player.getAttribute?.(CURRENT_PRESET_ATTRIBUTE) ?? null;
  for (let row = 0; row < PRESET_ROW_COUNT; row++) {
    const custom = row >= GLOBAL_ROW_COUNT;
    const preset = custom ? presets[row - GLOBAL_ROW_COUNT] : pool[row];
    const name = preset?.getName?.();
    const isSelected = custom
      ? row - GLOBAL_ROW_COUNT === selectedCustomPresetSlot(player)
      : preset === selected;
    sender.sendString(
      name
        ? `<col=${isSelected ? "ffffff" : "c5b79b"}>${name}</col>`
        : custom
          ? "<col=6f6355>Empty slot</col>"
          : "",
      uid(PRESET_ROW_START + row)
    );
    // The combat level sits right-aligned in its own column beside the name.
    const combatLevel = preset ? presetCombatLevel(preset) : null;
    sender.sendString(
      combatLevel != null ? `<col=${isSelected ? "ffffff" : "c5b79b"}>${combatLevel}</col>` : "",
      uid(PRESET_LEVEL_START + row)
    );
  }
}

function renderButtons(player) {
  const sender = player.getPacketSender();
  const selected = player.getAttribute?.(CURRENT_PRESET_ATTRIBUTE) ?? null;
  const isCustom = selected != null && !selected.getIsGlobal?.();
  sender
    .sendString(
      shouldOpenOnDeath(player) ? "On death: <col=40ff40>on</col>" : "On death: <col=ff981f>off</col>",
      uid(COMPONENT.DEATH_BUTTON + 50)
    )
    .sendString("Load preset", uid(COMPONENT.LOAD_BUTTON + 50))
    .sendString(isCustom ? "Overwrite slot" : "Save current", uid(COMPONENT.SAVE_BUTTON + 50));
}

function renderSelectedPreset(player, preset) {
  const sender = player.getPacketSender();
  sender.sendString(preset?.getName?.() ?? "No preset selected", uid(COMPONENT.SELECTED_NAME));

  const stats = Array.isArray(preset?.getStats?.()) ? preset.getStats() : [];
  for (let index = 0; index < STAT_LABELS.length; index++) {
    const level = Number(stats[index]);
    const text = preset && Number.isFinite(level) ? String(Math.max(1, Math.floor(level))) : "";
    sender
      .sendString(text, uid(STAT_ROW_START + index))
      .sendString(text, uid(STAT_MAX_ROW_START + index));
  }
  sender.sendString(
    preset ? `Spellbook: <col=ffffff>${getSpellbookDisplayName(preset.getSpellbook())}</col>` : "",
    uid(COMPONENT.SPELLBOOK)
  );

  const inventory = Array.isArray(preset?.getInventory?.()) ? preset.getInventory() : [];
  for (let slot = 0; slot < INVENTORY_SLOT_COUNT; slot++) {
    const item = inventory[slot];
    sender.sendItemOnInterfaces(
      uid(INVENTORY_SLOT_START + slot),
      isValidItem(item) ? item.getId() : -1,
      isValidItem(item) ? item.getAmount() : 1
    );
  }

  for (const slot of EQUIPMENT_SLOTS) {
    sender.sendItemOnInterfaces(uid(EQUIPMENT_SLOT_START + slot), -1, 1);
    // An empty slot shows the cache's silhouette for that slot.
    sender.sendInterfaceDisplayState(uid(EQUIPMENT_PLACEHOLDER_START + slot), false);
  }
  const equipment = Array.isArray(preset?.getEquipment?.()) ? preset.getEquipment() : [];
  for (const item of equipment) {
    if (!isValidItem(item)) {
      continue;
    }
    const slot = equipmentSlotOf(item.getId());
    if (slot < 0) {
      continue;
    }
    sender.sendItemOnInterfaces(uid(EQUIPMENT_SLOT_START + slot), item.getId(), item.getAmount());
    sender.sendInterfaceDisplayState(uid(EQUIPMENT_PLACEHOLDER_START + slot), true);
  }
}

function selectPreset(player, preset, customSlot = -1) {
  player.setAttribute(CURRENT_PRESET_ATTRIBUTE, preset ?? null);
  player.setAttribute(CUSTOM_PRESET_SLOT_ATTRIBUTE, customSlot);
  renderPresetLists(player);
  renderSelectedPreset(player, preset ?? null);
  renderButtons(player);
}

function openPresetInterface(player, preset = null) {
  if (!player) {
    return false;
  }
  if (!canUsePresets(player)) {
    return false;
  }

  if (isPresetBlockedInWilderness(player)) {
    player.sendMessage("You can't open presets in the wilderness!");
    return false;
  }

  const sender = player.getPacketSender();
  player.setInterfaceId(GROUP_ID);
  sender.sendSubInterface(MAIN_MODAL_UID, GROUP_ID, 0, {
    // Script 227 is the frame script with the standard close button - the same widget
    // every other interface uses, hover and pressed states included. Its op closes the
    // interface client-side and the client tells us via IF_CLOSE.
    postScripts: [{ scriptId: 227, args: [uid(COMPONENT.FRAME), "Presets"] }],
  });

  // Restore the saved custom row when the caller did not ask for a specific preset. A saved
  // slot that no longer holds a preset falls back to the first global row, as before.
  const savedSlot = selectedCustomPresetSlot(player);
  const savedPreset = savedSlot >= 0 ? customPresets(player)[savedSlot] : null;
  if (!preset && savedPreset) {
    selectPreset(player, savedPreset, savedSlot);
  } else {
    selectPreset(player, preset ?? getGlobalPresetPool()[0] ?? null);
  }
  return true;
}

/**
 * `server`: a kit the server hands out (the player SDK's `sdk.admin.applyKit`, which bot scripts
 * use to gear up), not one the player loads: it skips the Wilderness, busy, bank and wear checks,
 * and its items are plain ones rather than preset copies. The player's choice, not who they are.
 */
function applyPreset(player, preset, { server = false } = {}) {
  if (!player || !preset) {
    return false;
  }
  if (!canUsePresets(player)) {
    return false;
  }

  const sender = player.getPacketSender();

  if (isPresetInterfaceOpen(player)) {
    player.setInterfaceId(-1);
    sender.closeSubInterface(MAIN_MODAL_UID);
  }
  if (!server && isPresetBlockedInWilderness(player)) {
    sender.sendMessage("You can't load a preset in the wilderness!");
    return false;
  }
  const busyText = server ? null : presetBusyRefusal(player);
  if (busyText) {
    sender.sendMessage(busyText);
    return false;
  }
  // The load replaces all slots. Pairing rules need the gear that will remain, while account,
  // area and quest rules must still see the actual player before anything is banked or cleared.
  const wearer = presetWearer(preset);
  const equipment = server ? [] : preset.getEquipment() ?? [];
  const equipped = new Array(Math.max(...EQUIPMENT_SLOTS) + 1).fill(null);
  for (const item of equipment) {
    if (!isValidItem(item)) continue;
    const slot = equipmentSlotOf(item.getId());
    if (slot >= 0 && EquipmentRequirements.meets(wearer, item.getDefinition())) equipped[slot] = item;
  }
  const equipmentIds = Object.freeze(equipped.map((item) => item?.getId() ?? -1));
  for (const item of equipment) {
    if (!isValidItem(item)) continue;
    const slot = equipmentSlotOf(item.getId());
    if (slot >= 0 && PluginManager.emitCanEquip(player, slot, item, false, equipmentIds) === false) {
      sender.sendMessage(`You can't wear the ${item.getDefinition().getName()} here.`);
      return false;
    }
  }
  // Inventory weapons must follow the same rules when the player switches gear later.
  for (const item of server ? [] : [...(preset.getEquipment() ?? []), ...(preset.getInventory() ?? [])]) {
    if (!isValidItem(item) || equipmentSlotOf(item.getId()) < 0) continue;
    const request = { player, item, allow: true, messages: [] };
    pluginApi?.emitCustomEvent?.("quest:can-equip", request);
    if (!request.allow) {
      for (const message of request.messages) sender.sendMessage(message);
      return false;
    }
  }
  // Validate a custom preset's real-item requirements up front, before anything is
  // banked or cleared, so a preset you cannot yet afford is a no-op instead of a wipe.
  const nonSpawnableRequirements = [];
  if (!preset.getIsGlobal()) {
    const inventory = preset.getInventory() ?? [];
    for (const item of [...inventory, ...(preset.getEquipment() ?? [])]) {
      if (!isValidItem(item) || isSpawnable(item.getId())) {
        continue;
      }
      // Check ownership for the entire preset, but only take copies that have a destination.
      if (server || inventory.includes(item) || equipped.includes(item)) nonSpawnableRequirements.push(item);

      // Only real copies count: the preset's own spawned copies are wiped below, not banked, so counting them let a
      // custom preset take nothing from the bank and spawn a plain copy (free preset items became tradeable ones).
      const inventoryAmt = realAmount(player.getInventory(), item.getId());
      const equipmentAmt = realAmount(player.getEquipment(), item.getId());
      // A preset copy in the bank (::maxgear banks worn items unchecked, or an older save) is not a real one either.
      const bankAmt = realAmount(player.getBank(Bank.getTabForItem(player, item.getId())), item.getId());
      const totalAmt = inventoryAmt + equipmentAmt + bankAmt;
      const presetAmt = preset.getAmount(item.getId());

      if (totalAmt < presetAmt) {
        sender.sendMessage(
          `You don't have the non-spawnable item ${item.getDefinition().getName()} in your inventory, equipment or bank.`
        );
        return false;
      }
    }
  }

  const refused = server ? null : bankRefusal(player);
  if (refused) {
    sender.sendMessage(refused);
    return false;
  }
  if (bankCarriedItems(player)) {
    sender.sendMessage("The items you had on you have been sent to your bank.");
  }

  player.getInventory().resetItems().refreshItems();
  player.getEquipment().resetItems().refreshItems();

  // Every real copy is in the bank now (carried ones were banked, the inventory and equipment reset), so that is
  // where the preset's non-spawnable items come from.
  // The item given back is the one taken: its own meta (charges), not the meta saved with the preset. Copying the
  // saved meta onto a clone refilled a charged item (a toxic staff, serpentine helm, sceptre) on every reload.
  // One id can sit in several bank stacks (different meta, a legacy split, a carried stack banked beside its own), so
  // the amount is taken from each stack in turn and given back as one part per meta: taking from the first stack only
  // and spawning the full amount made the rest out of nothing.
  const takenParts = new Map();
  for (const item of nonSpawnableRequirements) {
    const bank = player.getBank(Bank.getTabForItem(player, item.getId()));
    const parts = [];
    let needed = item.getAmount();
    while (needed > 0) {
      // Real stacks only: a preset copy in the bank stays there, and is never given back as a plain item.
      const slot = bank.getItems().findIndex((candidate) => candidate?.getId() === item.getId() && candidate.getAmount() > 0
        && !candidate.isPresetItem?.());
      if (slot < 0) break;
      const real = bank.getItems()[slot];
      const taken = Math.min(needed, real.getAmount());
      const meta = real.getMeta() ? structuredClone(real.getMeta()) : null;
      const same = parts.find((part) => JSON.stringify(part.meta) === JSON.stringify(meta));
      if (same) same.amount += taken;
      else parts.push({ amount: taken, meta });
      bank.deleteAtSlot(slot, taken);
      needed -= taken;
    }
    takenParts.set(item, parts);
  }
  // Parts after the first (another meta) can't share the preset's slot: they go to the inventory after the kit, or
  // back to the bank when it has no room.
  const extraParts = [];
  const spawnTaken = (item) => {
    const next = spawnPresetItem(item, preset, player, server);
    const parts = takenParts.get(item);
    if (!next || !parts) return next;
    if (parts.length === 0) return null;
    next.setAmount(parts[0].amount);
    next.setMeta(parts[0].meta);
    for (const part of parts.slice(1)) extraParts.push(new Item(item.getId(), part.amount, part.meta));
    return next;
  };

  for (const item of preset.getInventory() ?? []) {
    const next = spawnTaken(item);
    if (!next) {
      continue;
    }
    player.getInventory().addItem(next);
  }

  for (const item of preset.getEquipment() ?? []) {
    const next = spawnTaken(item);
    if (!next) {
      continue;
    }
    const slot = equipmentSlotOf(next.getId());
    if (slot < 0) {
      continue;
    }
    // Writing the slots directly would wear past this preset's own levels.
    const unmet = EquipmentRequirements.getUnmet(wearer, next.getDefinition());
    if (unmet != null) {
      sender.sendMessage(
        EquipmentRequirements.message(unmet, `your ${next.getDefinition().getName()}`)
      );
      continue;
    }
    if (server || equipped[slot] === item) player.getEquipment().setItem(slot, next);
  }
  for (const part of extraParts) {
    if (player.getInventory().getAddableAmount(part) >= part.getAmount()) player.getInventory().addItem(part);
    else player.getBank(Bank.getTabForItem(player, part.getId())).add(part, false);
  }

  player.setSpellbook(preset.getSpellbook());
  applyPresetAutocastIfDefined(player, preset);

  let totalExp = 0;
  const presetStats = Array.isArray(preset.getStats()) ? preset.getStats() : [];
  for (let i = 0; i < COMBAT_SKILLS.length; i++) {
    const skill = COMBAT_SKILLS[i];
    const rawLevel = Number(presetStats[i]);
    const level = Number.isFinite(rawLevel) ? Math.max(1, Math.floor(rawLevel)) : 1;
    const exp = SkillManager.getExperienceForLevel(level);
    player
      .getSkillManager()
      .setCurrentLevels(skill, level)
      .setMaxLevel(skill, level)
      .setExperience(skill, exp);
    totalExp += exp;
  }

  sender.sendTabInterface(6, player.getSpellbook().getInterfaceId());

  // A Tele Block is a PvP status, not part of the kit. Bots load presets inside the
  // Wilderness (players cannot), so a reset must not let a blocked bot refit and escape.
  const teleblockTimer = Wilderness.isIn(player) ? player.getCombat?.()?.getTeleblockTimer?.() : null;
  const teleblockSeconds = teleblockTimer?.secondsRemaining?.() ?? 0;
  player.resetAttributes();
  if (teleblockTimer && teleblockSeconds > 0) {
    teleblockTimer.start(teleblockSeconds);
    sender.sendEffectTimer?.(teleblockSeconds, EffectTimer.TELE_BLOCK);
  }
  sender.sendMessage("Preset loaded!");
  sender.sendTotalExp(totalExp);

  player.setSpecialPercentage(100);
  CombatSpecial.updateBar(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  return true;
}

function applyRandomGlobalPreset(player, options = {}) {
  if (!player) {
    return null;
  }
  const preset = pickRandomGlobalPresetFromPool(options);
  if (!preset) {
    return null;
  }
  player.setAttribute?.(CURRENT_PRESET_ATTRIBUTE, preset);
  if (!applyPreset(player, preset)) {
    return null;
  }
  return preset;
}

/** Saves the player's current loadout into `index`, asking for a name first. */
function promptSavePreset(player, index) {
  player.setEnteredSyntaxAction({
    execute: (rawInput) => {
      const input = Misc.formatText(rawInput ?? "");
      if (!Misc.isValidName(input)) {
        player.sendMessage("Invalid name for preset.");
        player.setAttribute(CURRENT_PRESET_ATTRIBUTE, null);
        openPresetInterface(player, null);
        return;
      }

      const inventory = player.getInventory().copyValidItemsArray();
      const equipment = player.getEquipment().copyValidItemsArray();
      for (const item of [...inventory, ...equipment]) {
        if (item?.getDefinition?.()?.isNoted?.()) {
          player.sendMessage("You cannot create presets which contain noted items.");
          return;
        }
      }

      const preset = new Presetable(
        input,
        inventory,
        equipment,
        captureCombatStats(player),
        player.getSpellbook(),
        false,
        player.getCombat()?.getAutocastSpell?.()?.spellId?.() ?? -1
      );
      setCustomPreset(player, index, preset);
      selectPreset(player, preset, index);
    },
  });
  player
    .getPacketSender()
    .sendEnterInputPrompt("Enter a name for your preset below.");
}

function firstFreePresetSlot(player) {
  return customPresets(player).findIndex((preset) => preset == null);
}

function requireOpenInterface(player) {
  if (isPresetInterfaceOpen(player)) {
    return true;
  }
  return false;
}

function handlePresetRowClick(player, buttonId) {
  if (!requireOpenInterface(player)) {
    return false;
  }

  const globalRow = GLOBAL_ROW_UIDS.indexOf(buttonId);
  if (globalRow >= 0) {
    const preset = getGlobalPresetPool()[globalRow] ?? null;
    if (!preset) {
      player.sendMessage("That preset is currently unavailable.");
      return true;
    }
    selectPreset(player, preset);
    return true;
  }

  const customRow = CUSTOM_ROW_UIDS.indexOf(buttonId);
  if (customRow >= 0) {
    const preset = customPresets(player)[customRow] ?? null;
    if (preset) {
      selectPreset(player, preset, customRow);
    } else {
      promptSavePreset(player, customRow);
    }
    return true;
  }

  return false;
}

function handlePresetActionButton(player, buttonId) {
  if (!requireOpenInterface(player)) {
    return false;
  }

  switch (buttonId) {
    case uid(COMPONENT.DEATH_BUTTON):
      player.setAttribute(OPEN_ON_DEATH_ATTRIBUTE, !shouldOpenOnDeath(player));
      renderButtons(player);
      return true;

    case uid(COMPONENT.LOAD_BUTTON): {
      const preset = player.getAttribute(CURRENT_PRESET_ATTRIBUTE);
      if (!preset) {
        player.sendMessage("You haven't selected any preset yet.");
        return true;
      }
      applyPreset(player, preset);
      return true;
    }

    case uid(COMPONENT.SAVE_BUTTON): {
      // Saving over a selected custom preset edits it in place; otherwise it fills the
      // first free slot, which is the only way to create one.
      const selected = player.getAttribute(CURRENT_PRESET_ATTRIBUTE);
      const selectedIndex = selected ? selectedCustomPresetSlot(player) : -1;
      const index = selectedIndex >= 0 ? selectedIndex : firstFreePresetSlot(player);
      if (index < 0) {
        player.sendMessage(`You already have ${MAX_PRESETS} presets. Select one to overwrite it.`);
        return true;
      }
      promptSavePreset(player, index);
      return true;
    }

    default:
      return handlePresetRowClick(player, buttonId);
  }
}

module.exports = {
  name: "Presets",
  CURRENT_PRESET_ATTRIBUTE,
  applyPreset,
  canEquipPresetItem,
  canWearAtStats,
  presetFromKit,
  applyRandomGlobalPreset,
  getGlobalPresetByName,
  getGlobalPresetByKey,
  getGlobalPresetPool,
  isEnabled: () => presetsEnabled,
  openPresetInterface,
  shouldOpenOnDeath,
  isPresetInterfaceOpen,
  groupId: () => GROUP_ID,
  loadButtonUid: () => uid(COMPONENT.LOAD_BUTTON),
  canUsePresets,
  accountMayUsePresets,
  _test: { spawnPresetItem, bankCarriedItems, bankRefusal, presetCombatLevel },
  registerPlayerData,
  register(api) {
    pluginApi = api;
    presetsEnabled = true;
    setPresetShopPricesEnabled(true);
    registerPlayerData(api);
    api.registerCustomInterface(INTERFACE_DEFINITION);

    api.onInterfaceActionButton(PRESET_BUTTON_UIDS, ({ player, buttonId }) =>
      handlePresetActionButton(player, buttonId)
    );

  },
};
