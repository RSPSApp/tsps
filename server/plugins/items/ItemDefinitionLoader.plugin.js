const fs = require("fs");
const path = require("path");

function requireGameModule(modulePath) {
  const candidates = [
    path.resolve(process.cwd(), "src", "main", "typescript", "elvarg", modulePath),
    path.resolve(process.cwd(), "dist", modulePath),
  ];

  let lastError = null;
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
}

const getGameConstants = () =>
  requireGameModule(path.join("game", "GameConstants")).GameConstants;
const getItemDefinition = () =>
  requireGameModule(path.join("game", "definition", "ItemDefinition"))
    .ItemDefinition;
const getEquipmentType = () =>
  requireGameModule(path.join("game", "model", "EquipmentType"))
    .EquipmentType;
const getWeaponInterfaces = () =>
  requireGameModule(path.join("game", "content", "combat", "WeaponInterfaces"))
    .WeaponInterfaces;
const getCombatSpecial = () =>
  requireGameModule(path.join("game", "content", "combat", "CombatSpecial")).CombatSpecial;
const { CacheDefinitions } = requireGameModule("game/cache/CacheDefinitions");

/**
 * custom-items.json `specialAttack`: { from?, energy? }, at least one of them. It gives the weapon
 * a special attack bar in Combat Options. `from` makes it use that item's special attack; without
 * it, a plugin registers the weapon's own (plugins/combat/specials). `energy` is its cost in
 * percent, else what its special costs (for `from` when borrowed).
 */
function validateSpecialAttack(row) {
  const special = row.specialAttack;
  const isObject = special && typeof special === "object" && !Array.isArray(special);
  const valid = isObject
    && Object.keys(special).every((key) => key === "from" || key === "energy")
    && (special.from !== undefined || special.energy !== undefined)
    && (special.from === undefined || (Number.isInteger(special.from) && special.from > 0 && special.from !== row.id))
    && (special.energy === undefined || (Number.isInteger(special.energy) && special.energy >= 1 && special.energy <= 100));
  if (!valid) {
    throw new Error(`[custom-items] invalid specialAttack for item ${row.id}: { "from"?: <another item id>, "energy"?: 1-100 }, at least one`);
  }
}

/** Custom weapons with a special attack bar but no special, once every plugin has registered its own. */
function warnMissingSpecials() {
  const CombatSpecial = getCombatSpecial();
  for (const row of CacheDefinitions.getCustomItems()) {
    if (!row.specialAttack || CombatSpecial.getForWeaponId(row.id)) continue;
    console.warn(row.specialAttack.from !== undefined
      ? `[custom-items] item ${row.id}: specialAttack.from ${row.specialAttack.from} has no special attack`
      : `[custom-items] item ${row.id}: no special attack is registered for it (plugins/combat/specials)`);
  }
}
const { encodeContentData } = requireGameModule("net/protocol/ClientProtocol");

const BARROWS_BASE_ITEMS = [
  4708, 4710, 4712, 4714, 4716, 4718, 4720, 4722,
  4724, 4726, 4728, 4730, 4732, 4734, 4736, 4738,
  4745, 4747, 4749, 4751, 4753, 4755, 4757, 4759,
];

function hydrateEquipmentType(raw) {
  const EquipmentType = getEquipmentType();
  if (raw && typeof raw.getSlot === "function") {
    return raw;
  }
  if (typeof raw === "string" && EquipmentType[raw] != null) {
    return EquipmentType[raw];
  }
  return EquipmentType.NONE;
}

function hydrateWeaponInterface(raw) {
  if (raw == null) {
    return null;
  }
  if (raw && typeof raw.getInterfaceId === "function") {
    return raw;
  }
  const WeaponInterfaces = getWeaponInterfaces();
  if (typeof raw === "string") {
    return WeaponInterfaces?.[raw] ?? null;
  }
  return null;
}

function getItemDefinitionsPath() {
  const GameConstants = getGameConstants();
  return path.resolve(
    process.cwd(),
    GameConstants.DEFINITIONS_DIRECTORY,
    "item-gameplay.json"
  );
}

// OSRS Grand Exchange quotes (yarn fetch:prices) onto ItemDefinition, kept
// separate from the cache's store value that shops and valuation use.
function loadItemPrices() {
  const ItemDefinition = getItemDefinition();
  const filePath = path.resolve(
    process.cwd(),
    getGameConstants().DEFINITIONS_DIRECTORY,
    "item-prices.json"
  );
  if (!fs.existsSync(filePath)) {
    return { filePath, loaded: 0 };
  }
  const { data } = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid item-prices.json: expected a data object");
  }
  let loaded = 0;
  for (const [key, quote] of Object.entries(data)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 0) continue;
    const definition = ItemDefinition.forId(id);
    if (definition === ItemDefinition.DEFAULT) continue;

    const prices = [quote?.high, quote?.low].filter(
      (value) => Number.isSafeInteger(value) && value > 0
    );
    if (!prices.length) continue;

    // Some live quotes are inverted (high below low). Charge the higher guide price
    // as the buy and the lower as the sell so the spread cannot be arbitraged.
    const buy = Math.max(...prices);
    const sell = Math.min(...prices);
    definition.grandExchangeValue = buy;
    definition.grandExchangeSellValue = sell;
    const noteId = definition.getNoteId();
    if (!definition.isNoted() && noteId >= 0) {
      const note = ItemDefinition.forId(noteId);
      if (note.isNoted() && note.getNoteId() === id) {
        note.grandExchangeValue = buy;
        note.grandExchangeSellValue = sell;
      }
    }
    loaded += 1;
  }
  return { filePath, loaded };
}

// The official guide prices (yarn fetch:prices, from the Wiki's Module:GEPrices) onto ItemDefinition.
// Only examine and trade values read them; Grand Exchange offers keep the latest high/low quotes above.
function loadItemGuidePrices() {
  const ItemDefinition = getItemDefinition();
  const filePath = path.resolve(
    process.cwd(),
    getGameConstants().DEFINITIONS_DIRECTORY,
    "item-guide-prices.json"
  );
  if (!fs.existsSync(filePath)) {
    return { filePath, loaded: 0 };
  }
  const { data } = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid item-guide-prices.json: expected a data object");
  }
  let loaded = 0;
  for (const [key, price] of Object.entries(data)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 0 || !Number.isSafeInteger(price) || price <= 0) continue;
    const definition = ItemDefinition.forId(id);
    if (definition === ItemDefinition.DEFAULT) continue;
    definition.guidePrice = price;
    const noteId = definition.getNoteId();
    if (!definition.isNoted() && noteId >= 0) {
      const note = ItemDefinition.forId(noteId);
      if (note.isNoted() && note.getNoteId() === id) note.guidePrice = price;
    }
    loaded += 1;
  }
  return { filePath, loaded };
}

// High/low alchemy values from osrsreboxed-db's item-alch.json.
// Applied after item-gameplay.json so the cache-derived values win over the old export.
function loadItemAlch() {
  const ItemDefinition = getItemDefinition();
  const filePath = path.resolve(
    process.cwd(),
    getGameConstants().DEFINITIONS_DIRECTORY,
    "item-alch.json"
  );
  if (!fs.existsSync(filePath)) {
    return { filePath, loaded: 0 };
  }
  const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid item-alch.json: expected an object keyed by item id");
  }
  let loaded = 0;
  for (const [key, values] of Object.entries(data)) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 0) continue;
    const definition = ItemDefinition.forId(id);
    if (definition === ItemDefinition.DEFAULT) continue;
    definition.highAlch = Number.isSafeInteger(values?.highalch) ? values.highalch : 0;
    definition.lowAlch = Number.isSafeInteger(values?.lowalch) ? values.lowalch : 0;
    // Listed with values (0 coins too: the Wiki's "0 coins", alched for nothing) or empty ("Not alchemisable").
    definition.alchable = Number.isSafeInteger(values?.highalch) && Number.isSafeInteger(values?.lowalch);
    // The export is keyed by the unnoted ids: the note alchs for the same (as loadItemPrices prices it), so a
    // noted copy of an unalchable item is refused too rather than keeping the cache's value.
    const noteId = definition.getNoteId();
    if (!definition.isNoted() && noteId >= 0) {
      const note = ItemDefinition.forId(noteId);
      if (note.isNoted() && note.getNoteId() === id) {
        note.highAlch = definition.highAlch;
        note.lowAlch = definition.lowAlch;
        note.alchable = definition.alchable;
      }
    }
    loaded += 1;
  }
  return { filePath, loaded };
}

const amount = (value) => Number.isSafeInteger(value) && value >= 0;
/** Fields a world may change on an existing item; all are read on the server, so the client needs nothing. */
const OVERRIDE_FIELDS = {
  value: amount, grandExchangeValue: amount, highAlch: amount, lowAlch: amount, dropValue: amount,
  tradeable: (value) => typeof value === "boolean",
  sellable: (value) => typeof value === "boolean",
  attackSpeed: (value) => Number.isInteger(value) && value >= 1 && value <= 20,
  bonuses: (value) => Array.isArray(value) && value.length === 14 && value.every((n) => Number.isInteger(n) && Math.abs(n) <= 10000),
  requirements: (value) => Array.isArray(value) && value.length === 23 && value.every((n) => Number.isInteger(n) && n >= 0 && n <= 99),
  examine: (value) => typeof value === "string" && value.length <= 200,
};

/**
 * A world's own item changes (item-overrides.json, written by the browser host's Items tab), applied
 * last so they win over the cache, item-gameplay.json, alch and prices. Keyed by item id; unknown
 * items and invalid fields are skipped with a warning rather than stopping the world.
 */
function applyItemOverrides(overrides) {
  const ItemDefinition = getItemDefinition();
  let loaded = 0;
  for (const [key, fields] of Object.entries(overrides ?? {})) {
    const id = Number(key);
    const definition = Number.isInteger(id) && id >= 0 ? ItemDefinition.forId(id) : ItemDefinition.DEFAULT;
    if (definition === ItemDefinition.DEFAULT || !fields || typeof fields !== "object") {
      console.warn(`[item-overrides] skipped unknown item ${key}`);
      continue;
    }
    for (const [field, value] of Object.entries(fields)) {
      if (!OVERRIDE_FIELDS[field]?.(value)) {
        console.warn(`[item-overrides] skipped invalid ${field} for item ${key}`);
        continue;
      }
      definition[field] = Array.isArray(value) ? [...value] : value;
      // A world's tradeable override decides player trading too (isPlayerTradeable), not only the Exchange flag.
      if (field === "tradeable") {
        definition.untradeable = !value;
        definition.playerTradeable = value;
      }
      // The world's price is the one examine and trade values show too, over the official guide price.
      if (field === "grandExchangeValue") definition.guidePrice = value;
    }
    loaded += 1;
  }
  return loaded;
}

function loadItemOverrides() {
  const filePath = path.resolve(process.cwd(), getGameConstants().DEFINITIONS_DIRECTORY, "item-overrides.json");
  if (!fs.existsSync(filePath)) return { filePath, loaded: 0 };
  return { filePath, loaded: applyItemOverrides(JSON.parse(fs.readFileSync(filePath, "utf8"))) };
}

/** Validate the required policy before replacing any last-known definitions or sourced fields. */
function readItemPlayerTradeability() {
  const filePath = path.resolve(process.cwd(), getGameConstants().DEFINITIONS_DIRECTORY, "item-player-tradeability.json");
  const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (data?.schema !== 1 || !Array.isArray(data.rows) || !/^[a-f0-9]{64}$/.test(data.input_sha256 ?? "")) {
    throw new Error("Invalid required item-player-tradeability.json source contract");
  }
  const normalize = value => value.normalize("NFKC").replace(/_/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const explicit = new Map();
  for (const row of data.rows) {
    if (!Number.isSafeInteger(row?.id) || row.id < 0 || row.id >= CacheDefinitions.getCounts().items
        || explicit.has(row.id) || typeof row.name !== "string" || !row.name.trim()
        || typeof row.playerTradeable !== "boolean" || !(row.noteable === null || typeof row.noteable === "boolean")) {
      throw new Error("Invalid or duplicate required item-player-tradeability row");
    }
    const cached = CacheDefinitions.getItem(row.id);
    if (cached.placeholderTemplate !== -1 || normalize(cached.name) !== normalize(row.name)) {
      throw new Error("Required item-player-tradeability row does not match the active cache");
    }
    explicit.set(row.id, row);
  }
  return explicit;
}

function applyItemPlayerTradeability(explicit) {
  const ItemDefinition = getItemDefinition();
  let inheritedNotes = 0;
  for (const row of explicit.values()) ItemDefinition.forId(row.id).playerTradeable = row.playerTradeable;
  for (const row of explicit.values()) {
    const def = ItemDefinition.forId(row.id);
    if (def.isNoted() || row.noteable !== true) continue;
    const noteId = def.getNoteId();
    if (noteId < 0 || explicit.has(noteId)) continue;
    const note = ItemDefinition.forId(noteId);
    if (note.isNoted() && note.getNoteId() === row.id) {
      note.playerTradeable = row.playerTradeable;
      inheritedNotes++;
    }
  }
  return { loaded: explicit.size, inheritedNotes, skipped: 0 };
}

function loadItemDefinitions() {
  const ItemDefinition = getItemDefinition();
  const policy = readItemPlayerTradeability();
  const previousDefinitions = ItemDefinition.definitions;
  const previousReady = ItemDefinition.playerTradeabilityReady;
  ItemDefinition.definitions = new Map();
  ItemDefinition.playerTradeabilityReady = false;
  try {
    const result = buildItemDefinitions(policy);
    ItemDefinition.playerTradeabilityReady = true;
    return result;
  } catch (error) {
    ItemDefinition.definitions = previousDefinitions;
    ItemDefinition.playerTradeabilityReady = previousReady;
    throw error;
  }
}

function buildItemDefinitions(policy) {
  const ItemDefinition = getItemDefinition();
  const filePath = getItemDefinitionsPath();
  const content = fs.readFileSync(filePath, "utf8");
  const rawDefs = JSON.parse(content);
  const defs = Array.isArray(rawDefs) ? rawDefs : Object.values(rawDefs);

  let loaded = 0;
  let unresolvedWeaponInterfaces = 0;
  let mismatched = 0;
  for (const rawDef of defs) {
    if (!rawDef || typeof rawDef !== "object") {
      continue;
    }

    const id = rawDef.id;
    if (!Number.isInteger(id) || id < 0) {
      continue;
    }
    const def = ItemDefinition.forId(id);
    if ((rawDef.name || "").trim().toLowerCase() !== def.getName().trim().toLowerCase()) {
      mismatched++;
      continue;
    }
    // The equipment slot is the cache wearPos (ItemDefinition), never the export's equipmentType:
    // it marks ~800 unwearable items FULL_HELMET (packs, Eel sushi, Cog) and gives others the
    // wrong slot (Torag's hammers as a helmet, Verac's brassard as a weapon).
    def.weaponInterface = hydrateWeaponInterface(rawDef.weaponInterface);
    // Two-handedness is the cache's (ItemDefinition), like stackable and tradeable.
    for (const property of [
      "sellable", "bloodMoneyValue", "highAlch",
      "lowAlch", "dropValue", "blockAnim", "standAnim", "walkAnim", "runAnim",
      "standTurnAnim", "turn180Anim", "turn90CWAnim", "turn90CCWAnim", "attackAnim", "equipSound", "bonuses",
      "requirements", "deathComponents", "combatRequirement",
    ]) {
      if (rawDef[property] === undefined) continue;
      // The cache's stat params are the current game's; the export's bonuses only fill items
      // the cache has none for.
      if (property === "bonuses" && def.hasCacheBonuses()) continue;
      def[property] = rawDef[property];
    }
    if (rawDef.weaponInterface != null && def.weaponInterface == null) {
      unresolvedWeaponInterfaces++;
    }

    loaded += 1;
  }

  // Degraded Barrows pieces wear as their base piece. The cache gives them its stats, and the
  // broken ("0") pieces none, which item-gameplay.json would otherwise fill.
  for (const baseId of BARROWS_BASE_ITEMS) {
    const base = ItemDefinition.forId(baseId);
    const index = BARROWS_BASE_ITEMS.indexOf(baseId);
    for (let stage = 0; stage < 5; stage++) {
      const variant = ItemDefinition.forId(4856 + index * 6 + stage);
      variant.equipmentType = base.equipmentType;
      variant.weaponInterface = base.weaponInterface;
      variant.doubleHanded = base.doubleHanded;
      variant.requirements = [...base.requirements];
      if (stage === 4) variant.bonuses = new Array(14).fill(0);
    }
  }

  const playerTradeability = applyItemPlayerTradeability(policy);

  const customPath = path.resolve(process.cwd(), getGameConstants().DEFINITIONS_DIRECTORY, "custom-items.json");
  let customRows = [];
  if (fs.existsSync(customPath)) {
    const parsed = JSON.parse(fs.readFileSync(customPath, "utf8"));
    customRows = Array.isArray(parsed) ? parsed : Object.values(parsed ?? {});
  }
  const modelRoot = path.resolve(process.cwd(), getGameConstants().DEFINITIONS_DIRECTORY, "../models");
  const customModels = [];
  const modelIds = new Set();
  for (const row of customRows) {
    for (const [rawId, rawFile] of Object.entries(row.models ?? {})) {
      const modelId = Number(rawId);
      if (!Number.isInteger(modelId) || modelId < 1000000 || modelIds.has(modelId) || typeof rawFile !== "string" || !/^[a-zA-Z0-9._/-]+\.dat$/.test(rawFile)) {
        throw new Error(`[custom-items] invalid model ${String(rawId)} for item ${row.id}`);
      }
      modelIds.add(modelId);
      const filePath = fs.realpathSync(path.resolve(modelRoot, rawFile));
      if (!filePath.startsWith(`${modelRoot}${path.sep}`)) throw new Error(`[custom-items] model path escapes data/models: ${rawFile}`);
      const data = fs.readFileSync(filePath);
      if (data.length < 18 || data.length > 1024 * 1024) throw new Error(`[custom-items] model ${filePath} must be 18 bytes..1 MiB`);
      const model = { id: modelId, data: data.toString("base64") };
      if (encodeContentData("server", [{ key: "customModels", rows: [model] }]).length > 0xffff) {
        throw new Error(`[custom-items] model packet ${modelId} exceeds protocol limit`);
      }
      customModels.push(model);
    }
  }
  for (const row of customRows) {
    for (const [key, value] of Object.entries(row.objType ?? {})) {
      if (/^(model|(?:male|female)(?:Head)?Model[12]?)$/.test(key) && value >= 1000000 && !modelIds.has(value)) {
        throw new Error(`[custom-items] item ${row.id} references missing model ${value}`);
      }
    }
    const props = row.itemDef ?? {};
    for (const [key, value] of Object.entries(props)) {
      if (["equipmentType", "weaponInterface"].includes(key)) continue;
      if (["bonuses", "requirements"].includes(key)) {
        if (!Array.isArray(value) || !value.every(Number.isFinite)) throw new Error(`[custom-items] invalid ${key} for item ${row.id}`);
      } else if (["doubleHanded", "stackable", "tradeable", "dropable", "sellable"].includes(key)) {
        if (typeof value !== "boolean") throw new Error(`[custom-items] invalid ${key} for item ${row.id}`);
      } else if (!Number.isFinite(value)) {
        throw new Error(`[custom-items] invalid ${key} for item ${row.id}`);
      }
    }
    if (props.equipmentType !== undefined && !getEquipmentType()[props.equipmentType]) {
      throw new Error(`[custom-items] invalid equipmentType for item ${row.id}`);
    }
    if (props.weaponInterface !== undefined && !getWeaponInterfaces()[props.weaponInterface]) {
      throw new Error(`[custom-items] invalid weaponInterface for item ${row.id}`);
    }
    if (row.specialAttack !== undefined) validateSpecialAttack(row);
  }
  CacheDefinitions.registerCustomItems(customRows);
  CacheDefinitions.setCustomModels(customModels);
  for (const row of CacheDefinitions.getCustomItems()) {
    const props = { ...(row.itemDef ?? {}) };
    if (typeof props.equipmentType === "string") props.equipmentType = hydrateEquipmentType(props.equipmentType);
    if (typeof props.weaponInterface === "string") props.weaponInterface = hydrateWeaponInterface(props.weaponInterface);
    ItemDefinition.registerCustom(row.id, row.baseItemId ?? -1, props);
    if (row.specialAttack) {
      getCombatSpecial().setItemSpecial(row.id, { from: row.specialAttack.from, drainAmount: row.specialAttack.energy });
    }
  }

  return {
    filePath,
    loaded,
    total: ItemDefinition.definitions.size,
    unresolvedWeaponInterfaces,
    mismatched,
    playerTradeability,
    prices: loadItemPrices(),
    guidePrices: loadItemGuidePrices(),
    alch: loadItemAlch(),
    overrides: loadItemOverrides(),
  };
}

function customItemsResource() { return CacheDefinitions.getCustomItems(); }

let alchemyValues;
/**
 * /api/item-alchemy: what High and Low Alchemy pay for each tradeable item, as `[high, low]`
 * (0 for an item the spells refuse, such as a bond). The client prices widget examines with it.
 */
function itemAlchemyResource() {
  if (alchemyValues) return alchemyValues;
  const { examinePrices } = requireGameModule(path.join("game", "content", "ExaminePrice"));
  const values = {};
  const count = CacheDefinitions.getCounts().items;
  for (let id = 0; id < count; id++) {
    if (getItemDefinition().forId(id).isNoted()) continue;
    const item = examinePrices(id);
    if (item && (item.prices.ha > 0 || item.prices.la > 0)) values[id] = [item.prices.ha, item.prices.la];
  }
  return (alchemyValues = values);
}

function customModelsResource(_query, segments) {
  const models = CacheDefinitions.getCustomModels();
  return segments.length ? models.find((model) => String(model.id) === segments[0]) : models;
}

function sendCustomItems(rigAnimationsClientAttribute, { player }) {
  const sender = player.getPacketSender();
  for (const datasets of CacheDefinitions.getSampledAnimationPackets()) {
    sender.sendContentData("server", datasets);
  }
  if (rigAnimationsClientAttribute && player.getAttribute(rigAnimationsClientAttribute) === true) {
    for (const datasets of CacheDefinitions.getRigAnimationPackets()) {
      sender.sendContentData("server", datasets);
    }
  }
  sender.sendContentData("server", [{ key: "customModels", rows: [] }]);
  for (const model of CacheDefinitions.getCustomModels()) {
    sender.sendContentData("server", [{ key: "customModels", rows: [model] }]);
  }
  for (const dataset of CacheDefinitions.getCustomItemPackets()) {
    sender.sendContentData("server", [dataset]);
  }
}

module.exports = {
  name: "ItemDefinitionLoader",
  description: "Loads custom item definitions and models from the custom-items and custom-models content files and sends the custom items to players at login.",
  _test: { loadItemPrices, loadItemGuidePrices, loadItemAlch, applyItemOverrides, validateSpecialAttack, itemAlchemyResource },
  register(api) {
    const startedAt = Date.now();
    const result = loadItemDefinitions();
    api.log("loaded", {
      file: path.relative(process.cwd(), result.filePath),
      loaded: result.loaded,
      total: result.total,
      unresolvedWeaponInterfaces: result.unresolvedWeaponInterfaces,
      mismatched: result.mismatched,
      playerTradeability: result.playerTradeability,
      prices: result.prices.loaded,
      guidePrices: result.guidePrices.loaded,
      alch: result.alch.loaded,
      overrides: result.overrides.loaded,
      elapsedMs: Date.now() - startedAt,
    });
    api.registerContentEndpoint("custom-items", customItemsResource);
    api.registerContentEndpoint("custom-models", customModelsResource);
    api.registerContentEndpoint("item-alchemy", itemAlchemyResource);
    api.onPlayerLogin(sendCustomItems.bind(null, api.core?.RIG_ANIMATIONS_CLIENT_ATTRIBUTE));
    api.onServerStartup?.(warnMissingSpecials); // Absent in tests that load items with a minimal api.
  },
};
