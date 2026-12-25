"use strict";

/**
 * The spells of the skill catalogue that are not cast at a monster (kind "spell") and the Lunar and Arceuus teleports, for
 * player-sdk-skill-methods.cjs, which documents the rows. Each spell's level, experience and materials are read from the code that
 * casts it; where that code takes its level and runes from the cache's spellbook, so does the row.
 */
const LUNAR_DEFENCE = 40;
/** Lunar.CraftingSpells and RechargeDragonstone.Jewellery ask "diary:is-complete" for it. */
const FREMENNIK_HARD = "fremennik_hard_diary";

function addSpells({ core, add, methods, itemName, named, membersItem, runesOf, gated, bookQuest }) {
  const magic = (file) => require(`../dist/game/content/combat/magic/${file}`);
  const { LunarSpells } = magic("LunarSpells");
  const { ArceuusSpells } = magic("ArceuusSpells");
  const { ArceuusItemSpells } = magic("ArceuusItemSpells");
  const { BONE_XP, ASH_XP } = magic("ArceuusOfferings");
  const { EffectSpells } = magic("EffectSpells");
  const { MagicOnItemPacketListener: OnItem } = require("../dist/net/packet/impl/MagicOnItemPacketListener");
  const { MagicSpellbook, CacheDefinitions } = core;
  const { MATERIALS } = LunarSpells;
  const coins = itemName(core.ItemIdentifiers.COINS);
  const inBook = (name) => {
    const found = CacheDefinitions.getSpellRequirements(name);
    if (!found) throw new Error(`Missing cache spell: ${name}`);
    return { level: found.level, runes: found.runes.map((rune) => new core.Item(rune.id, rune.amount)) };
  };
  const runesNamed = (runes) => runes.map(([key, count]) => ({ name: named(key.replace(/ /g, "_")), count }));
  // A spell's name as its spellbook entry shows it: the cache's own capitals.
  const titleOf = (name) => {
    const found = CacheDefinitions.getSpellByName(name);
    if (!found) throw new Error(`Missing cache spell: ${name}`);
    return CacheDefinitions.getSpellName(found.widgetId, found.itemId);
  };

  /** One row. `uses`: the materials one cast takes; `on`: which of them it is clicked on. */
  const spell = ({ name, title, book = MagicSpellbook.NORMAL, bookName, level, xp, runes, cast, uses = [], makes = null, count = 1, at = {}, quests = [], unlocks = [], skills = {}, tools = [], members = true }) => {
    const spellName = titleOf(name);
    const needs = { ...(book === MagicSpellbook.LUNAR ? { Defence: LUNAR_DEFENCE } : {}), ...skills };
    add({ skill: "magic", kind: "spell", name: title ?? makes ?? spellName, level, xp, tools, inputs: [...uses, ...runes], outputs: makes ? [makes] : [],
      ...(count > 1 ? { makes: count } : {}), members, ...gated([bookQuest(book), ...quests]), ...(unlocks.length ? { unlocks } : {}), ...(Object.keys(needs).length ? { skills: needs } : {}),
      at: { spell: spellName, spellbook: bookName, cast, ...at } });
  };
  const one = (id, count = 1) => ({ name: itemName(id), count });
  const idOf = (key) => core.ItemIdentifiers[key] ?? core.ItemIds[key];

  // --- The standard book ---
  const normal = (row) => spell({ bookName: "normal", ...row });
  const cacheCost = (name) => { const { level, runes } = inBook(name); return { level, runes: runesOf(runes) }; };
  normal({ name: "low level alchemy", ...cacheCost("low level alchemy"), xp: OnItem.LOW_ALCH_XP, cast: "item", members: false });
  normal({ name: "high level alchemy", ...cacheCost("high level alchemy"), xp: OnItem.HIGH_ALCH_XP, cast: "item", members: false });
  normal({ name: "telekinetic grab", ...cacheCost("telekinetic grab"), xp: OnItem.TELEKINETIC_GRAB_XP, cast: "ground", members: false });
  // Which bones turn: any of them, all that are carried.
  const bones = [...EffectSpells.FRUIT_BONES].map(itemName).filter(Boolean);
  for (const [name, fruit, members] of [["bones to bananas", "BANANA", false], ["bones to peaches", "PEACH", true]]) {
    const data = EffectSpells.forSpellName(name);
    normal({ name, level: data.levelRequired(), xp: data.baseExperience(), runes: runesOf(data.itemsRequired()), cast: "self",
      uses: [{ name: bones[0], count: 1, any: [...new Set(bones)] }], makes: itemName(idOf(fruit)), members, unlocks: name === "bones to peaches" ? ["bones_to_peaches"] : [] });
  }
  const Superheat = require("../plugins/skills/smithing/Superheat.Smithing");
  // As Superheat's recipeFor picks them: the first bar an ore is in (iron, not steel), steel with coal at hand, never coal or molten glass.
  const smelts = require("../plugins/skills/Smithing.plugin").SMELTING_RECIPES.filter((recipe) => !recipe.skill);
  for (const recipe of smelts) {
    const ore = recipe.barId === core.ItemIds.STEEL_BAR ? [core.ItemIds.IRON_ORE] : recipe.ingredients.find(([item]) =>
      item !== core.ItemIds.COAL && item !== core.ItemIds.ELEMENTAL_ORE && smelts.find((other) => other.ingredients.some(([id]) => id === item)) === recipe);
    if (!ore) continue;
    normal({ name: Superheat.SPELL_NAME, runes: cacheCost(Superheat.SPELL_NAME).runes, level: Superheat.LEVEL, xp: Superheat.MAGIC_XP, cast: "item", at: { on: itemName(ore[0]) },
      uses: recipe.ingredients.map(([item, count]) => one(item, count)), makes: itemName(recipe.barId), skills: { Smithing: Superheat.smithingLevelFor(recipe) },
      quests: recipe.quest ? [recipe.quest] : [], members: recipe.members === true });
  }
  const { freeEnchantItems } = require("../plugins/modes/FreeToPlay.plugin").defineData(core);
  for (const enchant of require("../plugins/skills/Spells.EnchantJewellery").enchantSpells()) {
    for (const [from, to] of enchant.results) {
      // Museum.plugin refuses the ruby necklace until the clean necklace is on show and The Dig Site is done.
      const taught = to === core.ItemIds.DIGSITE_PENDANT_5_ ? { quests: ["the_dig_site"], unlocks: ["digsite_pendant"] } : {};
      normal({ name: enchant.data.name, level: enchant.data.level, xp: enchant.data.xp, runes: runesOf(enchant.itemsRequired()), cast: "item", at: { on: itemName(from) },
        uses: [one(from)], makes: itemName(to), members: freeEnchantItems.get(enchant.data.name) !== from, ...taught });
    }
  }
  const bolts = require("../plugins/skills/data/bolt-enchanting.json");
  for (const gem of bolts.gems) for (const [from, to] of gem.bolts) {
    normal({ name: bolts.spell, level: gem.level, xp: gem.xp, runes: runesNamed(gem.runes), cast: "self", at: { menu: itemName(idOf(to)) },
      uses: [one(idOf(from), bolts.boltsPerCast)], makes: itemName(idOf(to)), count: bolts.boltsPerCast });
  }
  const crafting = require("../plugins/skills/data/crafting-spells.json");
  for (const orb of crafting.chargeOrbs.spells) {
    normal({ name: orb.name, level: orb.level, xp: orb.xp, runes: runesNamed(orb.runes), cast: "loc", at: { locs: [orb.obelisk] },
      uses: [one(idOf(crafting.chargeOrbs.orb))], makes: itemName(idOf(orb.orb)) });
  }
  for (const [name, { xp }] of require("../plugins/combat/Teleother.plugin").SPELLS) normal({ name, ...cacheCost(name), xp, cast: "player" });

  normal({ name: "monster inspect", ...cacheCost("monster inspect"), xp: require("../plugins/combat/MonsterInspect.plugin").EXPERIENCE, cast: "npc" });
  // Your own boat, called to a dock or gone to (one with a greater teleport focus).
  for (const file of ["SummonBoat", "BoatTeleport"]) {
    const { SPELL_NAME, SPELL_EXPERIENCE } = require(`../plugins/skills/sailing/${file}.Sailing`);
    normal({ name: SPELL_NAME, ...cacheCost(SPELL_NAME), xp: SPELL_EXPERIENCE, cast: "self", at: { boat: true }, quests: ["pandemonium"] });
  }

  // --- The Lunar book ---
  const lunar = (row) => spell({ book: MagicSpellbook.LUNAR, bookName: "lunar", ...row,
    quests: MATERIALS.DREAM_MENTOR_SPELLS.has(row.name.toLowerCase()) ? ["dream_mentor"] : [] });
  const lunarCost = (data) => ({ level: data.levelRequired(), xp: data.baseExperience(), runes: runesOf(data.itemsRequired()) });
  const waterable = [...MATERIALS.WATER_CONTAINERS.keys()].map(itemName).filter(Boolean);
  for (const [name, data] of LunarSpells.SELF) {
    const cost = lunarCost(data);
    if (name === "bake pie") {
      for (const [raw, [pie, level]] of MATERIALS.PIES) lunar({ name, ...cost, cast: "self", uses: [one(raw)], makes: itemName(pie), skills: { Cooking: level } });
    } else if (name === "string jewellery") {
      for (const [from, to] of MATERIALS.UNSTRUNG) lunar({ name, ...cost, cast: "self", uses: [one(from)], makes: itemName(to) });
    } else if (name === "humidify") {
      lunar({ name, ...cost, cast: "self", uses: [{ name: waterable[0], count: 1, any: [...new Set(waterable)] }] });
    } else if (name === "hunter kit") {
      lunar({ name, ...cost, cast: "self", makes: itemName(MATERIALS.HUNTER_KIT) });
    } else lunar({ name: name === "astral contact" && !CacheDefinitions.getSpellByName(name) ? "npc contact" : name, ...cost, cast: "self" });
  }
  const ON = { "monster examine": "npc", "plank make": "item" };
  for (const [name, data] of LunarSpells.SPELLS) {
    const cost = lunarCost(data);
    if (name === "plank make") {
      for (const [log, [plank, price]] of MATERIALS.PLANKS) {
        lunar({ name, ...cost, cast: "item", at: { on: itemName(log) }, uses: [one(log), { name: coins, count: price }], makes: itemName(plank) });
      }
    } else lunar({ name, ...cost, cast: ON[name] ?? (/share$/.test(name) ? "item" : "player") });
  }
  lunar({ name: "vengeance other", ...lunarCost(LunarSpells.VENGEANCE_OTHER), cast: "player" });
  for (const [name, data] of require("../plugins/combat/LunarCures.plugin").DEFINITIONS) {
    lunar({ name, level: data.level, xp: data.xp, runes: runesNamed(data.runes), cast: name === "cure other" ? "player" : "self" });
  }
  for (const [name, data] of Object.entries(crafting.lunar.spells)) {
    const cost = { level: data.level, xp: data.xp, runes: runesNamed(data.runes) };
    if (data.sand) {
      const ash = data.ash.map((entry) => itemName(idOf(entry.item)));
      lunar({ name, ...cost, cast: "self", uses: [one(idOf(data.sand)), { name: ash[0], count: 1, any: ash }], makes: itemName(idOf(data.glass)) });
    } else {
      // Two snake hides make the same skin: one row, either hide.
      const byProduct = new Map();
      for (const [from, to] of data.conversions) byProduct.set(to, [...(byProduct.get(to) ?? []), itemName(idOf(from))]);
      for (const [to, from] of byProduct) {
        const names = [...new Set(from)];
        lunar({ name, ...cost, cast: "self", uses: [{ name: names[0], count: data.batch, ...(names.length > 1 ? { any: names } : {}) }], makes: itemName(idOf(to)), count: data.batch,
          unlocks: name === "Tan Leather" ? [FREMENNIK_HARD] : [] });
      }
    }
  }
  const recharge = require("../plugins/items/RechargeDragonstone.Jewellery");
  const spent = [...new Set([...recharge.RECHARGEABLE.keys()].map(itemName).filter(Boolean))];
  lunar({ name: recharge.SPELL_NAME, level: recharge.LEVEL, xp: recharge.EXPERIENCE, runes: runesNamed(recharge.RUNES), cast: "self", uses: [{ name: spent[0], count: 1, any: spent }], unlocks: [FREMENNIK_HARD] });
  for (const [name, data] of Object.entries(require("../plugins/skills/farming/Spells.Farming").SPELLS)) {
    const row = { name, level: data.level, xp: data.xp, runes: runesNamed(data.runes), cast: name === "geomancy" ? "self" : "patch" };
    if (name === "resurrect crops") arceuus(row); else lunar(row);
  }

  // --- The Arceuus book ---
  function arceuus(row) {
    const { AKD_QUEST, OPEN_SPELLS } = require("../plugins/combat/ArceuusQuestLock.plugin");
    spell({ book: MagicSpellbook.ARCEUUS, bookName: "arceuus", ...row, quests: OPEN_SPELLS.has(row.name) ? [] : [AKD_QUEST.key] });
  }
  const listed = new Map(methods.filter((m) => m.kind === "cast").map((m) => [`${m.at.spellbook}|${m.name.toLowerCase()}`, m]));
  const book = named("book_of_the_dead");
  const any = (ids) => { const names = [...new Set([...ids].map(itemName).filter(Boolean))]; return names; };
  // Degrime cleans every herb carried that Herblore can clean, and does nothing without one.
  const grimy = [...new Set(methods.filter((m) => m.skill === "herblore" && m.option === "Clean").map((m) => m.inputs[0].name))];
  for (const [name, data] of ArceuusSpells.SELF_SPELLS) {
    // A corruption or mark already in the combat table: it is primed on the caster, whatever that table calls it.
    const combat = listed.get(`arceuus|${name}`);
    if (combat) { combat.at.cast = "self"; continue; }
    const offered = name === "sinister offering" ? any(BONE_XP.keys()) : name === "demonic offering" ? any(ASH_XP.keys()) : name === "degrime" ? grimy : null;
    arceuus({ name, ...lunarCost(data), cast: "self", ...(offered ? { uses: [{ name: offered[0], count: name === "degrime" ? 1 : 3, any: offered }] } : {}),
      ...(name.startsWith("resurrect ") ? { tools: [[book]] } : {}) });
  }
  const heads = require("../plugins/skills/reanimation/Heads.Reanimation");
  for (const kind of heads.KINDS) {
    const head = core.CacheDefinitions.getObjId(`arceuus_corpse_${kind}`);
    const npcId = ArceuusItemSpells.NPC_BY_HEAD.get(/^ensouled (.+) head$/.exec(itemName(head).toLowerCase())?.[1]);
    for (const name of ["basic reanimation", "adept reanimation", "expert reanimation", "master reanimation"]) {
      const data = ArceuusItemSpells.reanimation(ArceuusItemSpells[name.toUpperCase().replace(" ", "_")], npcId);
      if (data) arceuus({ name, title: itemName(head), ...lunarCost(data), cast: "item", at: { on: itemName(head), area: heads.ALTAR }, uses: [one(head)] });
    }
  }

  // The teleports of both books, as the standard ones are listed.
  const teleport = (entry, spellbook, bookName) => {
    const quest = entry.quest?.key;
    add({ skill: "magic", kind: "cast", name: titleOf(entry.name), level: entry.level, xp: entry.experience, inputs: runesOf(entry.runes), members: true,
      ...gated([bookQuest(spellbook), quest]), ...(spellbook === MagicSpellbook.LUNAR ? { skills: { Defence: LUNAR_DEFENCE } } : {}),
      at: { spell: titleOf(entry.name), spellbook: bookName, teleport: { x: entry.destination.getX(), y: entry.destination.getY(), z: entry.destination.getZ() } } });
  };
  for (const entry of LunarSpells.getTeleportDestinations(true)) teleport(entry, MagicSpellbook.LUNAR, "lunar");
  for (const entry of ArceuusSpells.getTeleportDestinations()) teleport(entry, MagicSpellbook.ARCEUUS, "arceuus");
}

module.exports = { addSpells };
