"use strict";

// A player's account, as one plain object: what it knows, owns and has done. The same format sets
// up a bot when it is deployed (::bots, the panel, the agent MCP's deploy_bots, startup presets),
// changes any online player where they stand (BotControl "setup": the MCP's setup_player and
// login's setup, ::bot setup), is the default a bot script asks for (`setup` in defineBotScript),
// and starts a scenario test's player (tests/helpers/scenario.cjs), so a test starts from what a
// real deployment would.
//
//   {
//     skills:    { woodcutting: 30, attack: { xp: 1_000_000 } },   level, or exact experience
//     inventory: ["Bronze axe", ["Logs", 5], { item: 995, amount: 1000, slot: 27 }, { item: "Lobster", amount: 50, noted: true }],
//     equipment: ["Rune scimitar", "Amulet of glory(4)"],          the slot comes from the item
//     bank:      [["Coins", 100000], "Lobster"],
//     quests:    { "Cook's Assistant": "complete", "Dragon Slayer I": 3, all: "complete" },
//     spellbook: "ancient" | "lunar" | "arceuus" | "normal",
//     hitpoints: 50, prayer: 43, runEnergy: 100, specialEnergy: 100,   current values
//     boosts:    { strength: 118, defence: 80 },    current levels above or below the real ones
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
//     replace:   ["inventory", "equipment", "bank"] or "all"   empty these first (default: add to them)
//   }
//
// Items are names or ids. Every part is checked before anything changes: a setup that cannot be
// applied whole changes nothing.

const ITEM_SECTIONS = ["inventory", "equipment", "bank"];
const KNOWN = new Set(["skills", "inventory", "equipment", "bank", "quests", "spellbook", "hitpoints", "prayer", "runEnergy", "specialEnergy",
  "boosts", "running", "autoRetaliate", "skull", "attributes", "varps", "varbits", "replace", "location",
  "heal", "cure", "poison", "venom", "disease", "poisonImmunity", "godmode"]);
const GODMODES = ["health", "prayer", "run", "runes", "special", "noclip", "invisible"];
const POISON_SEVERITY_PER_DAMAGE = 5;
const VENOM_FIRST_HIT = 6;
const SKULL_SECONDS = 20 * 60;

function itemByName(core, name) {
  const Messages = require("../player-sdk/Messages.PlayerSdk");
  const id = Messages.itemIdByName(core, name);
  if (id == null) throw new Error(`No item named "${name}"`);
  return id;
}

function resolveItem(core, entry, where) {
  let id; let amount = 1; let slot; let noted = false;
  if (Array.isArray(entry)) [id, amount = 1] = entry;
  else if (entry && typeof entry === "object") ({ amount = 1, slot, noted = false } = entry), id = entry.item ?? entry.id;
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
  return { id, amount, slot };
}

function questsOf() {
  return require("../quests/QuestRuntime").getRegisteredQuests();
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
    const bad = plan.inventory.find((item) => item.amount > 1 && !stackable(item.id));
    if (bad) throw new Error(`inventory: item ${bad.id} does not stack; list it once per slot`);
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
  for (const key of ["running", "autoRetaliate"]) {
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
  if (setup.location !== undefined) {
    const at = Array.isArray(setup.location) ? { x: setup.location[0], y: setup.location[1], z: setup.location[2] ?? 0 } : { z: 0, ...setup.location };
    if (![at.x, at.y, at.z].every((value, i) => Number.isInteger(value) && value >= 0 && value <= (i === 2 ? 3 : 16383))) throw new Error("location: valid world coordinates and plane");
    plan.location = { x: at.x, y: at.y, z: at.z };
  }
  return plan;
}

function placeInventory(player, core, items) {
  const inventory = player.getInventory();
  for (const item of items.filter((entry) => entry.slot !== undefined)) inventory.setItem(item.slot, new core.Item(item.id, item.amount));
  for (const item of items.filter((entry) => entry.slot === undefined)) {
    const stackable = new core.Item(item.id).getDefinition().isStackable();
    if (inventory.getFreeSlots() < (stackable ? 1 : item.amount)) throw new Error("inventory: not enough room");
    inventory.add(new core.Item(item.id, item.amount), false);
  }
}

/** Every level back to its real one, full run and special energy. */
function heal(player, core) {
  const skills = player.getSkillManager();
  for (const skill of core.Skill.values()) skills.setCurrentLevel(skill, skills.getMaxLevel(skill), false);
  player.setHitpoints?.(skills.getMaxLevel(core.Skill.HITPOINTS));
  player.setRunEnergy(100);
  player.setSpecialPercentage(100);
  core.CombatSpecial?.updateBar?.(player);
}

/** No poison, venom, disease, freeze or stun. */
function cure(player, core) {
  player.setVenomed(false);
  player.setPoisonDamage(0);
  core.PluginManager.emitCustomEvent("disease:cure", { player });
  for (const key of ["FREEZE", "STUN"]) player.getTimers().cancel(core.TimerKey[key]);
}

/** Applies a checked setup to a player in the world. */
function applySetup(player, setup, core) {
  const plan = setup?.replace instanceof Set ? setup : planSetup(setup, core);
  const skills = player.getSkillManager();
  for (const { skill, xp, level } of plan.skills ?? []) {
    skills.setExperiences(skill, xp, false).setMaxLevels(skill, level, false).setCurrentLevel(skill, level, false);
    if (skill === core.Skill.HITPOINTS) player.setHitpoints?.(level);
  }
  if (plan.heal) heal(player, core);
  if (plan.heal || plan.cure) cure(player, core);
  if (plan.replace.has("inventory")) player.getInventory().resetItems();
  if (plan.replace.has("equipment")) player.getEquipment().resetItems();
  if (plan.replace.has("bank")) for (const bank of player.getBanks?.() ?? []) bank?.resetItems?.();
  if (plan.inventory) placeInventory(player, core, plan.inventory);
  for (const item of plan.equipment ?? []) player.getEquipment().setItem(item.slot, new core.Item(item.id, item.amount));
  for (const item of plan.bank ?? []) player.getBank(0).add(new core.Item(item.id, item.amount), false);
  for (const { quest, stage } of plan.quests ?? []) {
    const QuestRuntime = require("../quests/QuestRuntime");
    const wasComplete = quest.isComplete(player);
    quest.setStage(player, stage);
    const isComplete = quest.isComplete(player);
    if (wasComplete !== isComplete) {
      const points = Math.max(0, (Number(player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE)) || 0) + (isComplete ? 1 : -1) * (quest.questPoints || 0));
      player.setAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE, points);
      player.getPacketSender().sendConfig(QuestRuntime.QUEST_POINTS_VARP, points);
    }
  }
  if (plan.spellbook) player.setSpellbook(plan.spellbook);
  if (plan.hitpoints !== undefined) player.setHitpoints(plan.hitpoints);
  if (plan.prayer !== undefined) skills.setCurrentLevel(core.Skill.PRAYER, plan.prayer, false);
  if (plan.runEnergy !== undefined) player.setRunEnergy(plan.runEnergy);
  for (const { skill, level } of plan.boosts ?? []) {
    skills.setCurrentLevel(skill, level, false);
    if (skill === core.Skill.HITPOINTS) player.setHitpoints?.(level);
  }
  if (plan.specialEnergy !== undefined) {
    player.setSpecialPercentage(plan.specialEnergy);
    core.CombatSpecial?.updateBar?.(player);
  }
  if (plan.running !== undefined) {
    player.setRunning(plan.running);
    player.getPacketSender().sendConfig?.(require("../player-sdk/Messages.PlayerSdk").VARP_RUN, plan.running ? 1 : 0);
    player.getPacketSender().sendRunStatus?.();
  }
  if (plan.autoRetaliate !== undefined) {
    player.setAutoRetaliate(plan.autoRetaliate);
    player.getPacketSender().sendConfig?.(require("../player-sdk/Messages.PlayerSdk").VARP_AUTO_RETALIATE, plan.autoRetaliate ? 0 : 1);
  }
  if (plan.skull === false) player.setSkullTimer(0);
  else if (plan.skull) core.CombatFactory.skull(player, plan.skull === "red" ? core.SkullType.RED_SKULL : core.SkullType.WHITE_SKULL, SKULL_SECONDS);
  for (const [key, value] of plan.attributes ?? []) player.setAttribute(key, value);
  if (plan.poisonImmunity !== undefined) {
    const clock = player.getCombat().getPoisonClock();
    if (plan.poisonImmunity > 0) clock.start(plan.poisonImmunity, "setup"); else clock.stop();
  }
  if (plan.venom === false || plan.poison === false) {
    player.setVenomed(false);
    player.setPoisonDamage(0);
  }
  if (plan.poison) core.CombatFactory.poisonEntity(player, plan.poison * POISON_SEVERITY_PER_DAMAGE, 1);
  if (plan.venom === true) core.CombatFactory.poisonEntity(player, VENOM_FIRST_HIT, 2);
  if (plan.disease === false) core.PluginManager.emitCustomEvent("disease:cure", { player });
  else if (plan.disease) core.PluginManager.emitCustomEvent("disease:inflict", { player, value: plan.disease });
  for (const [mode, enabled] of plan.godmode ?? []) {
    const event = { player, system: true, action: "set", mode, enabled };
    core.PluginManager.emitCustomEvent("admin:testing-modes", event);
    if (!event.handled) throw new Error(`godmode: ${event.error ?? `${mode} could not be set`}`);
  }
  for (const [id, value] of plan.varps ?? []) player.getPacketSender().sendConfig(id, value);
  for (const [id, value] of plan.varbits ?? []) player.getPacketSender().sendVarbit(id, value);
  if (plan.location) player.moveTo(new core.Location(plan.location.x, plan.location.y, plan.location.z));
  core.BonusManager?.update?.(player);
  core.WeaponInterfaceManager?.assign?.(player);
  player.getUpdateFlag?.().flag?.(core.Flag.APPEARANCE);
  return plan;
}

/** What a setup will do, in words, for ::bot setup and the MCP's answer. */
function describeSetup(plan) {
  const parts = [];
  if (plan.skills) parts.push(`${plan.skills.length} skills`);
  for (const section of ITEM_SECTIONS) if (plan[section]) parts.push(`${plan[section].length} ${section} items${plan.replace.has(section) ? " (replaced)" : ""}`);
  if (plan.quests) parts.push(`${plan.quests.length} quests`);
  if (plan.location) parts.push(`location ${plan.location.x},${plan.location.y},${plan.location.z}`);
  for (const key of ["spellbook", "hitpoints", "prayer", "runEnergy", "specialEnergy", "running", "autoRetaliate", "skull"]) if (plan[key] !== undefined) parts.push(key);
  if (plan.boosts) parts.push(`${plan.boosts.length} boosts`);
  for (const key of ["heal", "cure", "poison", "venom", "disease", "poisonImmunity"]) if (plan[key] !== undefined) parts.push(key);
  if (plan.godmode) parts.push(`godmode ${plan.godmode.map(([mode, on]) => `${mode} ${on ? "on" : "off"}`).join(", ")}`);
  if (plan.attributes) parts.push(`${plan.attributes.length} attributes`);
  for (const key of ["varps", "varbits"]) if (plan[key]) parts.push(`${plan[key].length} ${key}`);
  return parts.join(", ") || "nothing";
}

module.exports = { planSetup, applySetup, describeSetup, ITEM_SECTIONS };
