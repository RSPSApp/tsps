"use strict";

// A player's account, as one plain object: what it knows, owns and has done. The same format sets
// up a bot when it is deployed (::bots, the panel, the agent MCP's bot_plan op run, startup presets),
// changes any online player where they stand (BotControl "setup", a plan's player setup: the MCP's bot_plan op run setup and
// login's setup, ::bot setup), is the default a bot script asks for (`setup` in defineBotScript),
// and starts a scenario test's player (tests/helpers/scenario.cjs), so a test starts from what a
// real deployment would.
//
//   {
//     skills:    { woodcutting: 30, attack: { xp: 1_000_000 } },   level, or exact experience
//     inventory: ["Bronze axe", ["Logs", 5], { item: 995, amount: 1000, slot: 27 }, { item: "Lobster", amount: 50, noted: true }],
//                (in inventory and equipment, `meta: { charges: 16000 }` sets what the item itself remembers)
//     equipment: ["Rune scimitar", "Amulet of glory(4)"],          the slot comes from the item
//     bank:      [["Coins", 100000], "Lobster"],
//     quests:    { "Cook's Assistant": "complete", "Dragon Slayer I": 3, all: "complete" },
//     spellbook: "ancient" | "lunar" | "arceuus" | "normal",
//     hitpoints: 50, prayer: 43, runEnergy: 100, specialEnergy: 100,   current values
//     boosts:    { strength: 118, defence: 80 },    current levels above or below the real ones
//     postQuestEquipment: true,   grant post-quest unlocks for the equipment and inventory in this setup
//     running: true, autoRetaliate: false,
//     skull:     "white" | "red" | false,          a 20-minute skull, or none
//     heal: true    every level back to its real one (hitpoints and prayer too), full run and
//                   special energy, and cure; the fields above then still apply on top
//     cure: true    no poison, venom, disease, freeze or stun
//     poison: 6 | false,  venom: true | false,  disease: 4 | false   start one (its first hit) or end it
//     poisonImmunity: 360 | 0                   seconds of antipoison protection; 0 ends it
//     godmode:   { health: true, prayer: true, run: true, runes: true, special: true, noclip: false, invisible: false }
//                infinite hitpoints/prayer/run/runes/special attack, noclip, invisible: the
//                admin panel's session testing modes (gone at logout); false turns one off
//     attributes: { "warriors-guild:basement-unlocked": true },   plugin state; null clears a key
//     varps:     { 281: 1000 }, varbits: { 4596: 1, soul_wars_finished_tutorial: 1 },   ids or cache names
//     location:  [3222, 3218, 0] or { x, y, z }     where a deployed bot spawns; moves a bot in the world
//     teleport:  [3222, 3218, 0] or { x, y, z }     teleports there with the spellbook animation (no runes)
//     ensure:    ["Tinderbox", ["Fishing bait", 50]]   tops the inventory up to at least this many
//     boat:      "raft" | "skiff" | "sloop"   a moored boat with a bronze salvaging hook at The Pandemonium, if the account owns none;
//                or { type, parts: { hull, keel, sails, helm } }, each part's tier (0 the first, 6 rosewood and dragon)
//     tools:     ["axe", "pickaxe"]   the best axe / pickaxe the account's levels allow on this world, in the inventory
//                   (a bot holds its tool from its first tick; the script wields it with a click)
//     remove:    [["Fishing bait", 12], { slot: 3, amount: 1 }]   takes items out of the inventory
//     appearance: { gender: "male" | "female", kits: { hair: 3, beard: 14, torso: 18, arms: 26, hands: 34, legs: 38, feet: 42 },
//                   colors: { hair: 2, torso: 14, legs: 5, feet: 4, skin: 0 } }   the character's looks (identity kits are the
//                   base body parts, not worn items; -1 none); every part is optional, kits and colors also take
//                   a list in that order; a new gender first puts its default kits and colours back
//     onboarded: true | false   the account has been through the welcome screen and Death's first-death tutorial (true skips both;
//                a plan's deployment option: bots log in onboarded unless the plan says false; with false the bots host also logs a
//                new bot in as a new player, with the character designer, Tutorial Island and the Ironman choice, and a saved one
//                where it left off)
//     kit:       { name, inventory, equipment: [{ id, amount }], stats, spellbook, autocast }
//                a PvP preset kit: its gear replaces what the player holds, as a preset is loaded
//     replace:   ["inventory", "equipment", "bank"] or "all"   empty these first (default: add to them)
//   }
//
// Items are names or ids. Every part is checked before anything changes: a setup that cannot be
// applied whole changes nothing (room in the inventory, and whether a kit can be loaded where the
// player stands, are only known while it is applied). Applying it is a list of calls to Actions.AccountSetup.js, the
// account actions the ::commands and sdk.admin use too.

const Actions = require("./Actions.AccountSetup");

const { GODMODES } = Actions;
const ITEM_SECTIONS = ["inventory", "equipment", "bank"];
const KNOWN = new Set(["skills", "inventory", "equipment", "bank", "quests", "spellbook", "hitpoints", "prayer", "runEnergy", "specialEnergy",
  "boosts", "running", "autoRetaliate", "postQuestEquipment", "skull", "attributes", "varps", "varbits", "replace", "location",
  "heal", "cure", "poison", "venom", "disease", "poisonImmunity", "godmode", "teleport", "ensure", "tools", "boat", "remove", "kit", "appearance", "onboarded"]);
/** The player attribute `onboarded` sets; the welcome screen and Death's tutorial read it (an account that has met them already). */
const ONBOARDED_ATTRIBUTE = "account:onboarded";
const TOOL_KINDS = ["axe", "pickaxe"];
const BOAT_PARTS = ["hull", "keel", "sails", "helm"];
/** The last tier a boat's part can be built to. */
const BEST_PART = 6;
const POISON_SEVERITY_PER_DAMAGE = 5;

function itemByName(core, name) {
  const Messages = require("../../player-sdk/client/write/Messages.PlayerSdk");
  const id = Messages.itemIdByName(core, name);
  if (id == null) throw new Error(`No item named "${name}"`);
  return id;
}

function resolveItem(core, entry, where) {
  let id; let amount = 1; let slot; let noted = false; let meta;
  if (Array.isArray(entry)) [id, amount = 1] = entry;
  else if (entry && typeof entry === "object") ({ amount = 1, slot, noted = false, meta } = entry), id = entry.item ?? entry.id;
  else id = entry;
  if (typeof id === "string") id = /^\d+$/.test(id) ? Number(id) : itemByName(core, id);
  if (!Number.isInteger(id) || id <= 0 || !core.CacheDefinitions.getItem(id)) throw new Error(`${where}: unknown item ${JSON.stringify(entry)}`);
  if (noted === true) {
    if (where !== "inventory") throw new Error(`${where}: only inventory items can be noted`);
    const note = core.ItemDefinition.forId(id).getNoteId?.() ?? -1;
    if (!(note > 0)) throw new Error(`inventory: item ${id} has no note`);
    id = note;
  }
  if (!Number.isInteger(amount) || amount < 1 || amount > 2147483647) throw new Error(`${where}: bad amount for item ${id}`);
  if (meta !== undefined) {
    if (where !== "inventory" && where !== "equipment") throw new Error(`${where}: only carried or worn items can have meta`);
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new Error(`${where}: bad meta for item ${id}`);
  }
  return { id, amount, slot, ...(meta && { meta }) };
}

function tileOf(value, key) {
  const at = Array.isArray(value) ? { x: value[0], y: value[1], z: value[2] ?? 0 } : { z: 0, ...value };
  if (![at.x, at.y, at.z].every((n, i) => Number.isInteger(n) && n >= 0 && n <= (i === 2 ? 3 : 16383))) throw new Error(`${key}: valid world coordinates and plane`);
  return { x: at.x, y: at.y, z: at.z };
}

function questsOf() {
  return require("../../quests/QuestRuntime").getRegisteredQuests();
}

function findQuest(name) {
  const norm = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = norm(name);
  const quests = questsOf();
  const exact = quests.filter((quest) => norm(quest.name) === wanted || norm(quest.key) === wanted || norm(quest.name).replace(/^the /, "") === wanted);
  const found = exact.length ? exact : quests.filter((quest) => norm(quest.name).includes(wanted));
  if (found.length !== 1) throw new Error(found.length ? `"${name}" matches ${found.length} quests: ${found.slice(0, 4).map((quest) => quest.name).join(", ")}` : `No quest "${name}"`);
  return found[0];
}

function questStage(quest, value) {
  if (value === "complete") return quest.completionValue ?? 2;
  if (value === "started") return 1;
  if (value === "reset" || value === "not started") return 0;
  if (Number.isInteger(value) && value >= 0) return value;
  throw new Error(`${quest.name}: say complete, started, reset or a stage number`);
}

// The character's looks: the identity kits (base body parts, not worn items: hair, beard, torso, arms, hands, legs, feet)
// and five colours, in the order the character designer sends them. Not to be confused with `kit` (a PvP preset).
const LOOK_KITS = ["hair", "beard", "torso", "arms", "hands", "legs", "feet"];
const LOOK_COLOURS = ["hair", "torso", "legs", "feet", "skin"];
const SKIN_COLOURS = 14;

/** Checks an `appearance` and returns { gender?, kits: [[look slot, id]], colors: [[look slot, index]] } for Actions.setAppearance. */
function planAppearance(appearance, core) {
  const Look = core.Appearance;
  if (!appearance || typeof appearance !== "object" || Array.isArray(appearance)) {
    throw new Error("appearance: { gender, kits, colors }");
  }
  const unknown = Object.keys(appearance).filter((key) => !["gender", "kits", "colors"].includes(key));
  if (unknown.length) throw new Error(`appearance: unknown ${unknown.join(", ")} (gender, kits, colors)`);
  const out = { kits: [], colors: [] };
  if (appearance.gender !== undefined) {
    const gender = { male: 0, female: 1, 0: 0, 1: 1 }[String(appearance.gender).toLowerCase()];
    if (gender === undefined) throw new Error("appearance: gender is male, female, 0 or 1");
    out.gender = gender;
  }
  const slots = {
    kits: [LOOK_KITS, [Look.HEAD, Look.BEARD, Look.CHEST, Look.ARMS, Look.HANDS, Look.LEGS, Look.FEET]],
    colors: [LOOK_COLOURS, [Look.HAIR_COLOUR, Look.TORSO_COLOUR, Look.LEG_COLOUR, Look.FEET_COLOUR, Look.SKIN_COLOUR]],
  };
  for (const part of ["kits", "colors"]) {
    const given = appearance[part];
    if (given === undefined) continue;
    const [names, indexes] = slots[part];
    let entries;
    if (Array.isArray(given)) {
      if (given.length !== names.length) throw new Error(`appearance: ${part} as a list has ${names.length} values (${names.join(", ")})`);
      entries = given.map((value, i) => [names[i], value]);
    } else if (given && typeof given === "object") {
      entries = Object.entries(given);
      const bad = entries.find(([name]) => !names.includes(name));
      if (bad) throw new Error(`appearance: ${part} has ${names.join(", ")}, not ${bad[0]}`);
    } else {
      throw new Error(`appearance: ${part} is a list or an object of ${names.join(", ")}`);
    }
    for (const [name, value] of entries) {
      const skin = part === "colors" && name === "skin";
      const ok = Number.isInteger(value) && (part === "kits" ? value >= -1 && value <= 2000 : value >= 0 && value <= (skin ? SKIN_COLOURS - 1 : 255));
      if (!ok) throw new Error(`appearance: ${part}.${name} is a whole number ${part === "kits" ? "-1 (none) to 2000" : skin ? `0-${SKIN_COLOURS - 1}` : "0-255"}`);
      out[part].push([indexes[names.indexOf(name)], value]);
    }
  }
  return out;
}

/** Checks a setup and resolves names to ids. Returns a plan `apply` can run, or throws. */
function planSetup(setup, core) {
  if (!setup || typeof setup !== "object" || Array.isArray(setup)) throw new Error("A setup is an object");
  const unknown = Object.keys(setup).filter((key) => !KNOWN.has(key));
  if (unknown.length) throw new Error(`Unknown setup fields: ${unknown.join(", ")}`);
  const plan = { replace: new Set(setup.replace === "all" ? ITEM_SECTIONS : setup.replace ?? []) };
  for (const name of plan.replace) if (!ITEM_SECTIONS.includes(name)) throw new Error(`replace takes ${ITEM_SECTIONS.join(", ")}`);

  if (setup.skills) {
    plan.skills = Object.entries(setup.skills).map(([name, value]) => {
      const skill = core.Skill[String(name).toUpperCase()];
      if (!skill) throw new Error(`No skill ${name}`);
      const xp = typeof value === "object" ? value?.xp : core.SkillManager.getExperienceForLevel(value);
      if (typeof value !== "object" && (!Number.isInteger(value) || value < 1 || value > 99)) throw new Error(`${name}: level 1-99`);
      if (!Number.isInteger(xp) || xp < 0 || xp > 200_000_000) throw new Error(`${name}: experience 0-200m`);
      return { skill, xp, level: core.SkillManager.getLevelForExperience(xp) };
    });
  }
  for (const section of ITEM_SECTIONS) {
    if (setup[section] === undefined) continue;
    if (!Array.isArray(setup[section])) throw new Error(`${section} is a list of items`);
    plan[section] = setup[section].map((entry) => resolveItem(core, entry, section));
  }
  if (plan.inventory) {
    const slots = plan.inventory.filter((item) => item.slot !== undefined).map((item) => item.slot);
    if (slots.some((slot) => !Number.isInteger(slot) || slot < 0 || slot > 27) || new Set(slots).size !== slots.length) throw new Error("inventory: slots are 0-27, once each");
    const stackable = (id) => new core.Item(id).getDefinition().isStackable();
    // ["Logs", 27] fills 27 slots (placeInventory); only one given slot can't hold more than one of an item that doesn't stack
    const bad = plan.inventory.find((item) => item.slot !== undefined && item.amount > 1 && !stackable(item.id));
    if (bad) throw new Error(`inventory: item ${bad.id} does not stack; slot ${bad.slot} holds one`);
  }
  if (plan.equipment) {
    plan.equipment = plan.equipment.map((item) => {
      const slot = core.ItemDefinition.forId(item.id).getEquipmentType().getSlot();
      if (slot < 0) throw new Error(`equipment: item ${item.id} cannot be worn`);
      return { ...item, slot };
    });
  }
  if (setup.quests) {
    plan.quests = [];
    for (const [name, value] of Object.entries(setup.quests)) {
      if (name === "all") {
        for (const quest of questsOf()) plan.quests.push({ quest, stage: questStage(quest, value) });
      } else {
        const quest = findQuest(name);
        plan.quests.push({ quest, stage: questStage(quest, value) });
      }
    }
  }
  if (setup.spellbook !== undefined) {
    const book = core.MagicSpellbook?.[String(setup.spellbook).toUpperCase()];
    if (!book) throw new Error(`No spellbook ${setup.spellbook}`);
    plan.spellbook = book;
  }
  for (const key of ["hitpoints", "prayer", "runEnergy", "specialEnergy"]) {
    if (setup[key] === undefined) continue;
    if (!Number.isInteger(setup[key]) || setup[key] < 0 || setup[key] > (key === "runEnergy" || key === "specialEnergy" ? 100 : 255)) throw new Error(`${key}: a whole number in range`);
    plan[key] = setup[key];
  }
  if (setup.boosts) {
    plan.boosts = Object.entries(setup.boosts).map(([name, level]) => {
      const skill = core.Skill[String(name).toUpperCase()];
      if (!skill) throw new Error(`boosts: no skill ${name}`);
      if (!Number.isInteger(level) || level < 0 || level > 255) throw new Error(`boosts: ${name} 0-255`);
      return { skill, level };
    });
  }
  for (const key of ["running", "autoRetaliate", "postQuestEquipment"]) {
    if (setup[key] === undefined) continue;
    if (typeof setup[key] !== "boolean") throw new Error(`${key}: true or false`);
    plan[key] = setup[key];
  }
  if (setup.skull !== undefined) {
    if (![false, "white", "red"].includes(setup.skull)) throw new Error('skull: "white", "red" or false');
    plan.skull = setup.skull;
  }
  for (const key of ["heal", "cure"]) {
    if (setup[key] === undefined) continue;
    if (typeof setup[key] !== "boolean") throw new Error(`${key}: true or false`);
    plan[key] = setup[key];
  }
  for (const key of ["poison", "disease"]) {
    if (setup[key] === undefined) continue;
    if (setup[key] !== false && !(Number.isInteger(setup[key]) && setup[key] >= 1 && setup[key] <= 20)) throw new Error(`${key}: a first hit 1-20, or false`);
    plan[key] = setup[key];
  }
  if (setup.venom !== undefined) {
    if (typeof setup.venom !== "boolean") throw new Error("venom: true or false");
    plan.venom = setup.venom;
  }
  if (setup.poisonImmunity !== undefined) {
    if (!Number.isInteger(setup.poisonImmunity) || setup.poisonImmunity < 0 || setup.poisonImmunity > 3600) throw new Error("poisonImmunity: seconds 0-3600");
    plan.poisonImmunity = setup.poisonImmunity;
  }
  if (setup.godmode !== undefined) {
    const modes = setup.godmode;
    if (!modes || typeof modes !== "object" || Array.isArray(modes)) throw new Error(`godmode: { ${GODMODES.join(", ")}: true or false }`);
    const bad = Object.entries(modes).find(([mode, on]) => !GODMODES.includes(mode) || typeof on !== "boolean");
    if (bad) throw new Error(`godmode: ${bad[0]} is not one of ${GODMODES.join(", ")} set to true or false`);
    plan.godmode = Object.entries(modes);
  }
  if (setup.attributes !== undefined) {
    if (!setup.attributes || typeof setup.attributes !== "object" || Array.isArray(setup.attributes)) throw new Error("attributes: { key: value }");
    plan.attributes = Object.entries(setup.attributes);
  }
  for (const key of ["varps", "varbits"]) {
    if (!setup[key]) continue;
    plan[key] = Object.entries(setup[key]).map(([id, value]) => {
      if (!Number.isInteger(value)) throw new Error(`${key}: { id or name: whole number }`);
      if (/^\d+$/.test(id)) return [Number(id), value];
      const byName = key === "varps" ? core.CacheDefinitions.getVarpId?.(id) : core.CacheDefinitions.getVarbitId?.(id);
      if (byName == null) throw new Error(`${key}: no ${key === "varps" ? "varp" : "varbit"} named ${id}`);
      return [byName, value];
    });
  }
  for (const key of ["location", "teleport"]) if (setup[key] !== undefined) plan[key] = tileOf(setup[key], key);
  if (setup.ensure !== undefined) {
    if (!Array.isArray(setup.ensure)) throw new Error("ensure is a list of items");
    plan.ensure = setup.ensure.map((entry) => resolveItem(core, entry, "ensure"));
  }
  if (setup.boat !== undefined) {
    const { type, parts = {} } = typeof setup.boat === "string" ? { type: setup.boat } : setup.boat ?? {};
    if (!["raft", "skiff", "sloop"].includes(type)) throw new Error("boat is raft, skiff or sloop, or { type, parts }");
    for (const [part, tier] of Object.entries(parts)) {
      if (!BOAT_PARTS.includes(part) || !Number.isInteger(tier) || tier < 0 || tier > BEST_PART) throw new Error(`boat: parts are ${BOAT_PARTS.join(", ")}, each 0 to ${BEST_PART}`);
    }
    plan.boat = { type, parts };
  }
  if (setup.tools !== undefined) {
    if (!Array.isArray(setup.tools) || setup.tools.some((kind) => !TOOL_KINDS.includes(kind))) throw new Error(`tools is a list of ${TOOL_KINDS.join(", ")}`);
    plan.tools = [...setup.tools];
  }
  if (setup.remove !== undefined) {
    if (!Array.isArray(setup.remove)) throw new Error("remove is a list of items or slots");
    plan.remove = setup.remove.map((entry) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry) && entry.slot !== undefined) {
        const amount = entry.amount ?? 1;
        if (!Number.isInteger(entry.slot) || entry.slot < 0 || entry.slot > 27) throw new Error("remove: slots are 0-27");
        if (!Number.isInteger(amount) || amount < 1) throw new Error("remove: bad amount");
        return { slot: entry.slot, amount };
      }
      return resolveItem(core, entry, "remove");
    });
  }
  if (setup.appearance !== undefined) plan.appearance = planAppearance(setup.appearance, core);
  if (setup.onboarded !== undefined) {
    if (typeof setup.onboarded !== "boolean") throw new Error("onboarded: true or false");
    plan.onboarded = setup.onboarded;
  }
  if (setup.kit !== undefined) {
    const kit = setup.kit;
    if (!kit || typeof kit !== "object" || Array.isArray(kit) || !Array.isArray(kit.equipment) || !Array.isArray(kit.inventory)) {
      throw new Error("kit: { name, inventory, equipment, stats, spellbook, autocast }");
    }
    plan.kit = kit;
  }
  return plan;
}

/** Applies a checked setup to a player in the world, one account action (Actions.AccountSetup) at a time. */
function applySetup(player, setup, core) {
  Actions.init(core);
  const plan = setup?.replace instanceof Set ? setup : planSetup(setup, core);
  for (const { skill, xp } of plan.skills ?? []) Actions.setExperience(player, skill, xp);
  if (plan.heal) Actions.heal(player);
  if (plan.heal || plan.cure) Actions.cure(player);
  for (const section of ITEM_SECTIONS) if (plan.replace.has(section)) Actions.clear(player, section);
  if (plan.kit && !Actions.loadKit(player, plan.kit)) throw new Error("kit: it cannot be loaded here");
  if (plan.inventory) Actions.placeInventory(player, plan.inventory);
  for (const item of plan.remove ?? []) {
    if (item.slot !== undefined) Actions.takeSlot(player, item.slot, item.amount);
    else Actions.takeItem(player, item.id, item.amount);
  }
  for (const item of plan.ensure ?? []) {
    if (!Actions.ensureItem(player, item.id, item.amount)) throw new Error(`ensure: no room for item ${item.id}`);
  }
  if (plan.boat && !Actions.giveBoat(player, plan.boat.type, plan.boat.parts)) throw new Error(`boat: no ${plan.boat.type} for this account`);
  for (const kind of plan.tools ?? []) if (!Actions.ensureBestTool(player, kind)) throw new Error(`tools: no ${kind} for this account here`);
  for (const item of plan.equipment ?? []) Actions.wear(player, item.id, item.amount, item.slot, item.meta);
  if (plan.bank) Actions.bank(player, plan.bank);
  if (plan.appearance) Actions.setAppearance(player, plan.appearance);
  if (plan.onboarded !== undefined) player.setAttribute(ONBOARDED_ATTRIBUTE, plan.onboarded);
  for (const { quest, stage } of plan.quests ?? []) Actions.setQuestStage(player, quest, stage);
  if (plan.postQuestEquipment) {
    const items = [...(plan.equipment ?? []), ...(plan.inventory ?? [])];
    core.PluginManager.emitCustomEvent("quest:setup-equipment", { player, items });
  }
  if (plan.spellbook) Actions.setSpellbook(player, plan.spellbook);
  if (plan.hitpoints !== undefined) Actions.setHitpoints(player, plan.hitpoints);
  if (plan.prayer !== undefined) Actions.setPrayerPoints(player, plan.prayer);
  if (plan.runEnergy !== undefined) Actions.setRunEnergy(player, plan.runEnergy);
  for (const { skill, level } of plan.boosts ?? []) Actions.setCurrentLevel(player, skill, level);
  if (plan.specialEnergy !== undefined) Actions.setSpecialEnergy(player, plan.specialEnergy);
  if (plan.running !== undefined) Actions.setRunning(player, plan.running);
  if (plan.autoRetaliate !== undefined) Actions.setAutoRetaliate(player, plan.autoRetaliate);
  if (plan.skull !== undefined) Actions.setSkull(player, plan.skull);
  // Each player gets a copy of their own: a saved plan is frozen and shared, and the game changes what it finds here.
  for (const [key, value] of plan.attributes ?? []) Actions.setAttribute(player, key, structuredClone(value));
  if (plan.poisonImmunity !== undefined) Actions.poisonImmunity(player, plan.poisonImmunity);
  if (plan.venom === false || plan.poison === false) Actions.poison(player, 0);
  if (plan.poison) Actions.poison(player, plan.poison * POISON_SEVERITY_PER_DAMAGE);
  if (plan.venom === true) Actions.venom(player, true);
  if (plan.disease !== undefined) Actions.disease(player, plan.disease || 0);
  for (const [mode, enabled] of plan.godmode ?? []) Actions.setGodmode(player, mode, enabled);
  for (const [id, value] of plan.varps ?? []) Actions.setVarp(player, id, value);
  for (const [id, value] of plan.varbits ?? []) Actions.setVarbit(player, id, value);
  if (plan.location) Actions.moveTo(player, plan.location.x, plan.location.y, plan.location.z);
  if (plan.teleport) Actions.teleport(player, plan.teleport.x, plan.teleport.y, plan.teleport.z);
  // Worn items refresh as they change; levels change the combat level the others see.
  if (plan.skills) Actions.refreshLook(player);
  return plan;
}

/** What a setup will do, in words, for ::bot setup and the MCP's answer. */
function describeSetup(plan) {
  const parts = [];
  if (plan.skills) parts.push(`${plan.skills.length} skills`);
  for (const section of ITEM_SECTIONS) if (plan[section]) parts.push(`${plan[section].length} ${section} items${plan.replace.has(section) ? " (replaced)" : ""}`);
  if (plan.quests) parts.push(`${plan.quests.length} quests`);
  if (plan.location) parts.push(`location ${plan.location.x},${plan.location.y},${plan.location.z}`);
  if (plan.teleport) parts.push(`teleport ${plan.teleport.x},${plan.teleport.y},${plan.teleport.z}`);
  if (plan.kit) parts.push(`kit ${plan.kit.name ?? ""}`.trim());
  if (plan.appearance) parts.push("appearance");
  if (plan.onboarded !== undefined) parts.push(plan.onboarded ? "onboarded" : "not onboarded");
  if (plan.boat) parts.push(`boat ${plan.boat.type}`);
  if (plan.tools?.length) parts.push(`tools ${plan.tools.join(", ")}`);
  for (const key of ["ensure", "remove"]) if (plan[key]) parts.push(`${key} ${plan[key].length} items`);
  for (const key of ["spellbook", "hitpoints", "prayer", "runEnergy", "specialEnergy", "running", "autoRetaliate", "postQuestEquipment", "skull"]) if (plan[key] !== undefined) parts.push(key);
  if (plan.boosts) parts.push(`${plan.boosts.length} boosts`);
  for (const key of ["heal", "cure", "poison", "venom", "disease", "poisonImmunity"]) if (plan[key] !== undefined) parts.push(key);
  if (plan.godmode) parts.push(`godmode ${plan.godmode.map(([mode, on]) => `${mode} ${on ? "on" : "off"}`).join(", ")}`);
  if (plan.attributes) parts.push(`${plan.attributes.length} attributes`);
  for (const key of ["varps", "varbits"]) if (plan[key]) parts.push(`${plan[key].length} ${key}`);
  return parts.join(", ") || "nothing";
}

module.exports = { planSetup, applySetup, describeSetup, ITEM_SECTIONS, ONBOARDED_ATTRIBUTE };
