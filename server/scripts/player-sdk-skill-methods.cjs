"use strict";

/**
 * The skill catalogue: every way to train a skill that TSPS's own skill content defines, as a player reads it on the wiki (static
 * facts, never live state). Each method is read from the skill plugin's table or data file the game itself uses, so a fix or a new
 * method there shows here unchanged:
 *
 *   woodcutting  Woodcutting.plugin TREES            mining      Mining.plugin ROCKS, ESSENCE_ROCKS
 *   fishing      Fishing.plugin SPOT_TOOLS_BY_OPTIONS firemaking  Firemaking LIGHTABLE_LOGS
 *   cooking      data/cooking.json cookables       smithing    smithing/Data.Smithing (smelting; anvil from the cache's enums)
 *   herblore     data/herblore.json                prayer      data/bones.json (burying), data/bone-altars.json
 *                                                              (offering), the Ectofuntus (grinder, slime, worship)
 *   thieving     data/pickpocketing.json, Stalls   agility     the courses (Courses.Agility)
 *   fletching    data/fletching.json               crafting    data/crafting.json (glassblowing, spinning, weaving, pottery,
 *                                                              gems, amethyst, leather, battlestaves, gold and silver jewellery),
 *                                                              molten glass (Data.Smithing off-menu)
 *   runecrafting Runecrafting.plugin altars(),     hunter      hunter/Data.Hunter creatures
 *                combination runes, elemental amulets
 *   farming      farming/Data.Farming CROPS        magic       the combat spells (Data.PlayerSdk), the teleports, and every other
 *                                                              spell (player-sdk-spells.cjs)
 *   construction the cache's furniture table       slayer      data/slayer-masters.json
 *   sailing      the salvage wrecks                combat      attack, strength, defence, ranged, magic, hitpoints: the
 *                                                              monsters the world spawns (kind "fight", `trains`), with
 *                                                              `needs`: the Slayer gear a monster asks for (data/slayer-gear.json,
 *                                                              data/slayer-finishers.json, CaveHorror.Slayer, Killerwatt.plugin;
 *                                                              see slayerNeeds below)
 *
 * A method: `{ skill, kind, name, level, xp, tools, inputs, outputs, at, members }`. `kind`: "gather" (click a loc or NPC until the
 * inventory fills), "make" (inputs into outputs, at `at` or from the inventory), "use" (an item's own option), "lap" (an Agility
 * course), "offer" (an input used on a loc and used up there for the XP, no outputs: bones on an altar; `spareChance`, when there is
 * one, the chance an offering keeps the input; `at.tile`, the altar's own tile where another loc shares its name). `tools`: item names, any one of each entry (`["Bronze axe", ...]` means an axe). `inputs`: `[{ name, count }]` used per
 * action (`any`: any one of these names). `outputs`: item names (`makes`: how many one action makes, when more than one: amethyst tips, arrow shafts, nails; `makesMax`: the most it can make, where the number is random, `makes` then the least: ogre arrow shafts; a farming row's `harvestXp`, and `checkXp` for a tree, fruit tree or bush's health check). `at`: `{ locs, npcs, option }`: what to click, by name (find it with sdk.data.cache.objectSites or
 * sdk.data.server.npcClusters), or null when it is done from the inventory (`at.use`: the item used on the loc instead of an option; `at.jewellery`: "gold" or "silver", the furnace's jewellery interface, sdk.client.actions.craftJewelry); `at.locIds`, on a stall, the loc ids that give that row (a name the
 * cache reuses elsewhere for another stall, Port Roberts' "Silver stall", is that place's own row: match sdk.data.cache.objectSites' `id`);
 * `at.watch`, on a stall, who catches a thief there: `{ owners, guards, radius, safeUnderOwner? }`, or `{ owners, guards, patrol }` (see the stall rows below);
 * `at.menu`, on a pottery row, the label its make menu shows (the wheel's "Set of cups" makes an Unfired cup; else the recipe's name).
 * `at.via`, on the essence rows, how the mine is reached: `{ npcs, option }`, a wizard's Teleport.
 * `at: { ground: true }` when the item is clicked where it lies and never goes in the inventory (bull and giant bones, buried on the ground).
 * `at.npcIds`, when only some NPCs of those names count (a pickpocket target that claims only its ids: the H.A.M. storeroom guards; a fishing
 * spot whose options mean other fish than elsewhere: Piscatoris' monkfish). `at.wear`, on a fishing row, what must be worn there, any one.
 * `at.lanternIds`, on a lantern harpooning row, the item ids of the lit lanterns, one carried or worn (an unlit one can have the same name).
 * `at.boat`, on a fishing row, the spot is fished from the deck of a "raft" or of "any" boat. `at.share`, on one whose spot lands one item
 * off a table a catch (the Fortis pond, the Stranglewood's dock), how many of its catches are this item.
 * `at.tool`, on a fishing row, the name sdk.data.server.npcClusters("fishingSpots") knows its spots by ("LOBSTER_POT"); Camdozaal's have none.
 * `at.entry`, on a rune behind Mysterious ruins, how its altar is entered: `{ locs, locIds, tile, use, wear }`, the ruins, the tile
 * beside them, a talisman used on them or a tiara worn (any one of each).
 * `at.house`, on a furniture row: built in your own house in building mode; `at.spaces`, `[{ name, rooms, slot }]`, the hotspot locs it is
 * built on (Build), the rooms that have them, and its one-based row in that space's furniture menu (sdk.client.actions.buildFurniture).
 * `at.upgrades`, the `at.furniture` of the piece that must stand there first: this one is that piece's Upgrade, not a Build on the space.
 * Kind "room": a room for the house, its coins the input, `at.room` `{ id, key }` (sdk.client.actions.buildRoom), `at.outdoors`, `at.basement`.
 * Kind "spell" (Magic): a spell that is not cast at a monster. `name` is what it makes, else the spell's own; `at.spell` the spell, `at.cast`
 * what it is cast on: "self" (clicked in the spellbook), "item" (`at.on` in the inventory; none, any item), "loc" (`at.locs`), "ground" (an
 * item on the floor), "patch" (a farming patch), "npc" or "player"; `at.menu` the entry to pick in the menu it opens; `at.area` the only place it
 * works, `{ x1, y1, x2, y2 }`. `inputs` are the most one cast uses. `skills`: levels of other skills it needs. A combat spell row with
 * `at.cast` "self" is primed on the caster, not cast at a target.
 * A sawmill plank row: `at.npcs` with `at.option` "Buy-plank", and `at.menu` the line picked from its make menu ("Oak - 250gp").
 * `duringQuest`: the quest that must be under way, started and not done. `skills`: levels of other skills it needs (`{ Firemaking: 20 }`).
 * `members`: a free world refuses it, for its skill, an item it takes or makes, or its place (FreeToPlay.plugin.js; the plugin's own data).
 * The combat rows, which aren't built here, don't say it yet.
 * Where the source has no level or XP the field is null. `quests`:
 * the quests the row needs first, by name, only on a gated row: the skill's own (Herblore: Druidic Ritual, as the skill guide says) and the
 * recipe's (Herblore's Mixing.chooseRecipe: Sanfew serum needs Zogre Flesh Eaters, Extended super antifire Dragon Slayer II;
 * Shared.Fletching's recipe quest: ogre arrows need Big Chompy Bird Hunting, brutal arrows Zogre Flesh Eaters; Smelting's and Anvil's:
 * Blurite bar needs The Knight's Sword, dart tips The Tourist Trap; Lunar Diplomacy's own furnace gate: Lunar bar; a pickpocket target's, pickpocketing.json `quest`: the Digsite student, cave goblins,
 * Prifddinas elves). A recipe
 * that needs a quest only started, or a quest stage, lists the quest (done first is enough). `unlocks`: the gates that are not quests, by
 * the name TSPS's data gives them, only on a row that has one: herblore.json `unlock` (Mixing.chooseRecipe asks "herblore:unlocked":
 * "barbarian_herblore" every barbarian mix once Otto has taught them, "barbarian_herblore:started" the attack mix once he has asked for it,
 * "super_antifire" Primula in the Myths' Guild, "god_spell" a hundred casts in the Mage Arena, "relicyms_balm" Sithik in Zogre Flesh Eaters), cooking.json `rumours` ("hunter_rumours:25": Hunters' Rumours finished), "cooked_karambwan" Tinsay after Tai Bwo Wannai Trio and fletching.json `unlock` (a Slayer reward,
 * "Broader Fletching"), and for the spells "fremennik_hard_diary", "bones_to_peaches" (the Mage Training Arena's reward) and "digsite_pendant"
 * (the Varrock Museum's clean necklace). A script that cannot tell it has one leaves the row alone.
 */

// Skills the game refuses until a quest is done, as TSPS gates them: herblore/Common.Herblore canUseHerblore checks druidic_ritual
// ("You must complete the Druidic Ritual quest to unlock the Herblore skill."). tests/player-sdk-skill-methods.test.cjs keeps the two in step.
const SKILL_QUESTS = Object.freeze({ herblore: ["Druidic Ritual"] });
// A bar whose smelt a quest refuses in its own handler, not in smithing.json: LunarDiplomacy.Quest stops lunar ore at a furnace
// ("You are not ready to work lunar ore yet.") until the staff is given. tests/player-sdk-skill-methods.test.cjs keeps it in step.
const SMELT_QUESTS = Object.freeze({ "Lunar bar": ["Lunar Diplomacy"] });
// A recipe's quest key (herblore.json or fletching.json `quest`, "key" or "key:started", or `questKey` with `questStage`) as the quest's name, the name
// questComplete reads back (QuestRuntime.questNamed); a quest TSPS has not registered under that key is left out. Found by key, not by a
// name made from the key, which loses an apostrophe ("eadgars ruse" is not "Eadgar's Ruse").
function questNamesOf(keys) {
  const registered = require("../plugins/quests/QuestRuntime").getRegisteredQuests?.() ?? [];
  return [...new Set(keys.filter(Boolean).map((key) => String(key).split(":")[0])
    .map((key) => registered.find((quest) => quest.key === key)?.name ?? null).filter(Boolean))];
}

let cached = null;

/** What a combat spell does for a caster with no gear, asked of the game's own cast and damage rules. */
function spellFacts(core) {
  const dist = (file) => require(`../dist/${file}`);
  const { PluginManager } = dist("plugins/PluginManager");
  const { DamageFormulas } = dist("game/content/combat/formula/DamageFormulas");
  const { Player } = dist("game/entity/impl/player/Player");
  const { BotPlayerSession } = dist("net/BotPlayerSession");
  const { Equipment, Item, ItemDefinition, NPC, Location, Skill } = core;
  const caster = new Player(new BotPlayerSession());
  const casterAt = (level, weapon = -1) => {
    const skills = caster.getSkillManager();
    for (const skill of [Skill.MAGIC, Skill.SLAYER]) { skills.setMaxLevels(skill, level); skills.setCurrentLevel(skill, level, false); }
    caster.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(weapon, weapon > 0 ? 1 : 0));
    return caster;
  };
  /** The hardest hit from the level it is first cast at, and each Magic level from which it is higher: `[{ level, maxHit }]`. */
  const hitsOf = (spell, from) => {
    const steps = [];
    // Charge and the like are cast, but hit nothing.
    if (typeof spell.maximumHit !== "function") return steps;
    for (let level = from; level <= 99; level++) {
      const maxHit = DamageFormulas.getMagicMaxhit(casterAt(level), spell);
      if (maxHit > (steps.at(-1)?.maxHit ?? 0)) steps.push({ level, maxHit });
    }
    return steps;
  };
  // The spell's own staff (Iban Blast, the god spells), or a plugin's refusal without one (Magic Dart). Asked apart: a god spell is
  // refused outside the Mage Arena until it is learned there, whatever is wielded.
  const holdsStaff = (spell, weapon) => {
    const player = casterAt(99, weapon), staff = (spell.equipmentRequired?.(player) ?? []).filter(Boolean);
    return !staff.length || player.getEquipment().containsAllItem(staff);
  };
  const allowed = (spell, weapon) => PluginManager.emitSpellDisabled(casterAt(99, weapon), spell.getSpellbook(), spell.spellId(), spell) !== true;
  let weapons = null;
  /** The names of the weapons it is cast with, when it cannot be cast without one of them. */
  const stavesOf = (spell) => {
    const casts = !holdsStaff(spell, -1) ? holdsStaff : !allowed(spell, -1) ? allowed : null;
    if (!casts) return [];
    weapons ??= [...ItemDefinition.definitions.values()].filter((item) => item.getEquipmentType?.()?.getSlot?.() === Equipment.WEAPON_SLOT && !item.isNoted?.());
    return [...new Set(weapons.filter((item) => casts(spell, item.getId())).map((item) => item.getName()))].sort();
  };
  const cow = NPC.create(2790, new Location(3222, 3218, 0));
  const refusesSome = (spell) => spell.canCastOnTarget?.(casterAt(99), cow) === false;
  /** The names of the monsters a spell with limited targets takes: those it takes most of (a holiday's or a costume's Skeleton is no undead). */
  let monsters = null;
  const targetsOf = (spell) => {
    monsters ??= Array.from({ length: core.CacheDefinitions.getCounts().npcs }, (_, id) => core.NpcDefinition.forId(id))
      .filter((npc) => npc?.isAttackable?.() === true && npc.getCombatLevel?.() > 0 && npc.getName?.() && npc.getName() !== "null")
      .map((npc) => NPC.create(npc.getId(), new Location(3222, 3218, 0)));
    const caster = casterAt(99), balance = new Map();
    for (const npc of monsters) {
      const name = npc.getDefinition().getName();
      balance.set(name, (balance.get(name) ?? 0) + (spell.canCastOnTarget(caster, npc) ? 1 : -1));
    }
    return [...balance].filter(([, count]) => count > 0).map(([name]) => name).sort();
  };
  return { hitsOf, stavesOf, refusesSome, targetsOf };
}

function build(core) {
  const itemName = (id) => (Number.isInteger(id) && id > 0 ? core.ItemDefinition.forId(id)?.getName?.() ?? null : null);
  const idOf = (gameval) => core.CacheDefinitions.getObjId?.(String(gameval).toLowerCase()) ?? core.ItemIdentifiers?.[String(gameval).toUpperCase()];
  /** The item's name; where the cache's gameval of that name is an item called "null" (opal_bolts), the game's own identifier's. */
  const named = (gameval) => {
    const name = itemName(idOf(gameval));
    return name === "null" ? itemName(core.ItemIdentifiers?.[String(gameval).toUpperCase()]) : name;
  };
  /** Whether an item is members' (the cache's own flag), for rows whose data says nothing: a free world cannot make or use it. */
  const membersItem = (id) => Number.isInteger(id) && id > 0 && core.CacheDefinitions.getItem?.(id)?.isMembers === true;
  const membersSkills = new Set([...require("../plugins/modes/FreeToPlay.plugin").defineData(core).membersSkills].map((skill) => skill.getName().toLowerCase()));
  const methods = [];
  const add = (method) => methods.push({ tools: [], inputs: [], outputs: [], at: null, members: membersSkills.has(method.skill), ...method });
  /** `makes` for a recipe that makes more than one at a time, and `makesMax` where the number is random. */
  const makes = (amount, most = amount) => ({ ...(amount > 1 ? { makes: amount } : {}), ...(most > amount ? { makesMax: most } : {}) });

  const Woodcutting = require("../plugins/skills/Woodcutting.plugin");
  const axes = (Woodcutting.AXES_BEST_FIRST ?? []).flatMap((axe) => [axe.itemId ?? axe.id].flat()).map(itemName).filter(Boolean).reverse();
  for (const tree of Woodcutting.TREES ?? []) {
    if (!tree.objectNames?.length) continue; // a minigame's tree asked for by its own plugin
    add({ skill: "woodcutting", kind: "gather", name: tree.name, level: tree.requiredLevel ?? null, xp: tree.xpReward ?? null,
      tools: [axes], outputs: [itemName(tree.logId)].filter(Boolean),
      at: { locs: tree.objectNames, npcs: [], option: [tree.action ?? "Chop down"].flat()[0] }, members: tree.members === true || membersItem(tree.logId) });
  }

  const Mining = require("../plugins/skills/Mining.plugin");
  const pickaxes = (Mining.PICKAXES ?? []).map((pickaxe) => itemName(pickaxe.itemId ?? pickaxe.id)).filter(Boolean);
  for (const rock of Mining.ROCKS ?? []) {
    add({ skill: "mining", kind: "gather", name: rock.objectName, level: rock.level ?? null, xp: rock.xp ?? null,
      tools: [pickaxes], outputs: [itemName(rock.oreId)].filter(Boolean), at: { locs: [rock.objectName], npcs: [], option: "Mine" },
      members: rock.members === true || membersItem(rock.oreId) });
  }

  // The Rune Essence mine's outcrops (Mining.plugin ESSENCE_ROCKS, `runeEssence`): reached only by a wizard's Teleport (Aubury, Sedridor,
  // ...; Runecrafting.plugin refuses it until Rune Mysteries is done), so the row names them in `at.via` and carries the quest. Wiki (Rune
  // Essence mine): free players, and members under 30 Mining, get rune essence; members at 30 get pure essence, a members row of its own,
  // as Mining.plugin gives it (PURE_ESSENCE_LEVEL, on a members world).
  const outcrops = [...new Set((Mining.ESSENCE_ROCKS ?? []).filter((rock) => rock.runeEssence).map((rock) => rock.objectName))];
  if (outcrops.length) {
    const essenceRock = (Mining.ESSENCE_ROCKS ?? []).find((rock) => rock.runeEssence);
    const via = { npcs: require("../plugins/skills/Runecrafting.plugin").essenceTeleporters?.() ?? [], option: "Teleport" };
    const essence = (name, level, members) => add({ skill: "mining", kind: "gather", name, level, xp: essenceRock.xp ?? null, tools: [pickaxes],
      outputs: [name], at: { locs: outcrops, npcs: [], option: "Mine", via }, members, quests: questNamesOf(["rune_mysteries"]) });
    essence("Rune essence", essenceRock.level ?? 1, false);
    essence("Pure essence", Mining.PURE_ESSENCE_LEVEL ?? 30, true);
  }

  const Fishing = require("../plugins/skills/Fishing.plugin");
  const seen = new Set();
  // How often a catch off a table is this item (Fishing.plugin rollTable: its pre-rolls in turn, else one by weight; a tertiary comes besides).
  const tableShare = ({ preRoll, weighted, tertiary }, fish) => {
    let left = 1;
    for (const [item, chance] of preRoll) { if (item === fish) return left * chance; left *= 1 - chance; }
    const weight = weighted.find(([item]) => item === fish)?.[1];
    return weight ? left * weight / weighted.reduce((sum, [, each]) => sum + each, 0) : tertiary.find(([item]) => item === fish)[1];
  };
  // Bait: any one of these is used per catch (`any`), named by the first.
  const baits = (tool) => {
    const names = [tool.bait ?? []].flat().map((bait) => itemName(bait?.id ?? bait)).filter(Boolean);
    return names.length ? [{ name: names[0], count: 1, any: names }] : [];
  };
  for (const [options, byOption] of Fishing.SPOT_TOOLS_BY_OPTIONS ?? []) {
    for (const [option, tool] of Object.entries(byOption)) {
      for (const fish of tool.fish ?? []) {
        const key = `${option.toLowerCase()}|${tool.id}|${fish.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        add({ skill: "fishing", kind: "gather", name: itemName(fish.id), level: fish.level ?? null, xp: fish.experience ?? null,
          tools: [[itemName(tool.id)].filter(Boolean)], inputs: baits(tool),
          outputs: [itemName(fish.id)].filter(Boolean), at: { locs: [], npcs: ["Fishing spot", "Rod Fishing spot"], option, spot: options, tool: Fishing.TOOL_NAMES.get(tool) },
          members: membersItem(tool.id) || membersItem(fish.id), ...(tool.quest ? { quests: [tool.quest] } : {}) });
      }
    }
  }
  // Spots whose options mean other fish than elsewhere go by NPC (monkfish, anglerfish, the eels, karambwan, minnows, Camdozaal): the row
  // names them in `at.npcIds`. After them come the spots that land one item off a table and those fished from a boat.
  const special = new Map();
  const offTable = ([, tools]) => Object.values(tools).some((tool) => tool.table);
  const byNpc = new Map([...Fishing.SPOT_TOOLS_BY_NPC ?? []].sort((a, b) => offTable(a) - offTable(b)));
  for (const npcId of Fishing.BOAT_SPOTS?.keys() ?? []) {
    const options = (core.NpcDefinition?.forId?.(npcId)?.getActions?.() ?? []).filter(Boolean).join("/");
    const tools = byNpc.get(npcId) ?? Fishing.toolsByOptionList(options);
    byNpc.delete(npcId); // to the end
    if (tools) byNpc.set(npcId, tools);
  }
  for (const [npcId, byOption] of byNpc) {
    const boat = Fishing.BOAT_SPOTS?.get(npcId);
    const spot = core.NpcDefinition?.forId?.(npcId);
    const actions = (spot?.getActions?.() ?? []).filter(Boolean);
    for (const [listed, tool] of Object.entries(byOption)) {
      const option = actions.find((action) => action.toLowerCase() === listed.toLowerCase()); // the boat spots spell "Small net"
      if (!option) continue;
      const vessel = boat ? (boat.anyBoat.includes(tool) ? "any" : "raft") : null;
      for (const fish of tool.fish ?? []) {
        const key = `${option.toLowerCase()}|${tool.id}|${fish.id}${vessel ? `|${vessel}|${actions.join("/")}` : ""}`;
        const known = special.get(key);
        if (known) { known.at.npcIds.push(npcId); continue; }
        if (seen.has(key)) continue;
        // A karambwan vessel is baited with a karambwanji first; the infernal eel's gloves are worn, any one.
        const inputs = tool.vessel ? [{ name: itemName(core.ItemIdentifiers.RAW_KARAMBWANJI), count: 1 }] : baits(tool);
        const worn = (tool.worn ?? []).map(itemName).filter(Boolean);
        // Lantern harpooning: any lit lantern, carried or worn. A lit and an unlit candle lantern share a name, so the ids say which.
        const lanterns = tool.lantern ? [...Fishing.LIT_LANTERNS] : [];
        const lit = [...new Set(lanterns.map(itemName).filter(Boolean))];
        const row = { skill: "fishing", kind: "gather", name: itemName(fish.id), level: Math.max(fish.level ?? 1, tool.level ?? 1), xp: fish.experience ?? null,
          tools: [[itemName(tool.id)].filter(Boolean), ...(worn.length ? [worn] : []), ...(lit.length ? [lit] : [])], inputs, outputs: [itemName(fish.id)].filter(Boolean),
          at: { locs: [], npcs: [spot.getName()], option, spot: actions.join("/"), tool: Fishing.TOOL_NAMES.get(tool), npcIds: [npcId], ...(worn.length ? { wear: worn } : {}), ...(lanterns.length ? { lanternIds: lanterns } : {}),
            ...(vessel ? { boat: vessel } : {}), ...(tool.table ? { share: Number(tableShare(tool.table, fish).toPrecision(4)) } : {}) },
          members: !!vessel || !!tool.table || membersItem(tool.id) || membersItem(fish.id), ...(tool.quest ? { quests: [tool.quest] } : {}) };
        add(row);
        special.set(key, methods.at(-1));
      }
    }
  }

  for (const log of require("../plugins/skills/Firemaking.plugin").LIGHTABLE_LOGS ?? []) {
    add({ skill: "firemaking", kind: "use", name: itemName(log.itemId) ?? log.name, level: log.requiredLevel ?? null, xp: log.xpReward ?? null,
      tools: [[named("tinderbox")].filter(Boolean)], inputs: [{ name: itemName(log.itemId), count: 1 }], at: null, members: membersItem(log.itemId) });
  }

  const cooking = require("../plugins/skills/data/cooking.json");
  // Where a food cooks, as Cookers.Cooking decides: the one facility it names (Camdozaal's fish), a fire only, a range only, or either.
  const locNamed = (gameval) => core.ObjectDefinition.forId(core.CacheDefinitions.getLocId(gameval))?.getName?.();
  const cookers = (food) => (food.facility ? [locNamed(food.facility)] : food.fireOnly ? ["Fire"] : food.rangeOnly ? ["Range", "Cooking range"] : ["Range", "Cooking range", "Fire"]);
  for (const food of cooking.cookables ?? []) {
    const raw = typeof food.raw === "number" ? itemName(food.raw) : named(food.raw);
    const cooked = typeof food.cooked === "number" ? itemName(food.cooked) : named(food.cooked);
    if (!raw || !cooked) continue;
    add({ skill: "cooking", kind: "make", name: cooked, level: food.level ?? null, xp: food.xp ?? null, inputs: [{ name: raw, count: 1 }],
      outputs: [cooked], ...makes(food.cookedAmount), at: { locs: cookers(food), npcs: [], use: raw },
      // A food cooked only while its quest is under way (Tai Bwo Wannai Trio's karambwanji).
      // The better hunter meats want Hunters' Rumours finished first.
      // Karambwan comes out poisoned until Tinsay has taught the cooking (Cookers.Cooking untrainedKarambwan).
      ...(food.raw === "tbwt_raw_karambwan" ? { quests: questNamesOf(["tai_bwo_wannai_trio"]), unlocks: ["cooked_karambwan"] } : {}),
      ...(food.rumours ? { unlocks: [`hunter_rumours:${food.rumours}`] } : {}),
      // Camdozaal's fish are cut up at its table with a knife, in the ruins its quest opens (Fish.Camdozaal).
      ...(food.facility === "camdozaal_preparation_table" ? { tools: [[named("knife")]], quests: questNamesOf(["below_ice_mountain"]) } : {}),
      members: food.members === true || [food.raw, food.cooked].some((item) => membersItem(typeof item === "number" ? item : idOf(item))), ...(food.firemaking ? { skills: { Firemaking: food.firemaking } } : {}), ...(food.duringQuest ? { duringQuest: questNamesOf([food.duringQuest])[0] } : {}) });
  }

  const Smithing = require("../plugins/skills/smithing/Data.Smithing");
  Smithing.load?.(core);
  const furnaces = require("../plugins/skills/data/furnaces.json").names ?? ["Furnace"];
  // A smithing quest key by the name Smelting and Anvil say it with (Data.Smithing.questName: "The Knight's Sword").
  const smithQuest = (key) => (key ? [Smithing.questName?.(key) ?? key] : []);
  // Cannonballs (Cannonballs.Smithing): a bar used on a furnace with an ammo mould (or the double one) carried, 4 balls a bar, after
  // Dwarf Cannon; members only. `at.use` with `at.menu`: the bar on the furnace opens a menu of its cannonball.
  for (const ball of Smithing.cannonballs?.() ?? []) {
    add({ skill: "smithing", kind: "make", name: itemName(ball.ballId), level: ball.level ?? null, xp: ball.xpPerBar ?? null,
      tools: [[named("ammo_mould"), named("double_ammo_mould")].filter(Boolean)], inputs: [{ name: itemName(ball.barId), count: 1 }],
      outputs: [itemName(ball.ballId)].filter(Boolean), makes: 4, quests: questNamesOf(["dwarf_cannon"]), members: true,
      at: { locs: furnaces, npcs: [], use: itemName(ball.barId), menu: itemName(ball.ballId) } });
  }
  for (const recipe of Smithing.SMELTING_RECIPES) {
    if (recipe.notInMenu) continue;
    // smithing.json `quest` (Smelting refuses Blurite before The Knight's Sword) and a quest's own gate (SMELT_QUESTS).
    const quests = [...new Set([...smithQuest(recipe.quest), ...(SMELT_QUESTS[itemName(recipe.barId)] ?? [])])];
    add({ skill: "smithing", kind: "make", name: itemName(recipe.barId), level: recipe.level ?? null, xp: recipe.xp ?? null,
      inputs: recipe.ingredients.map(([id, count]) => ({ name: itemName(id), count })), outputs: [itemName(recipe.barId)].filter(Boolean),
      at: { locs: furnaces, npcs: [], option: "Smelt" }, members: recipe.members === true, ...(quests.length ? { quests } : {}) });
  }
  for (const bar of Smithing.anvilBars?.() ?? []) {
    for (const product of Smithing.productsFor?.(bar) ?? []) {
      add({ skill: "smithing", kind: "make", name: itemName(product.itemId) ?? product.label, level: Math.max(1, Number(product.level) || 1), xp: product.xp ?? null,
        tools: [[named("hammer")].filter(Boolean)], inputs: [{ name: itemName(bar), count: product.bars ?? 1 }],
        outputs: [itemName(product.itemId)].filter(Boolean), ...makes(product.amount), at: { locs: ["Anvil"], npcs: [], use: itemName(bar) }, members: product.members === true,
        ...(product.quest ? { quests: smithQuest(product.quest) } : {}) });
    }
  }

  const herblore = require("../plugins/skills/data/herblore.json");
  for (const herb of herblore.herbs ?? []) {
    add({ skill: "herblore", kind: "use", name: named(herb.clean), level: herb.level ?? null, xp: herb.xp ?? null,
      inputs: [{ name: named(herb.grimy), count: 1 }], outputs: [named(herb.clean)].filter(Boolean), at: null, option: "Clean" });
  }
  for (const recipe of herblore.recipes ?? []) {
    if (!named(recipe.product)) continue;
    const quests = questNamesOf([recipe.quest, recipe.questStage != null ? recipe.questKey : null]);
    add({ skill: "herblore", kind: "make", name: named(recipe.product), level: recipe.level ?? null, xp: recipe.xp ?? null,
      tools: recipe.tool ? [[named(recipe.tool)]] : [],
      inputs: (recipe.ingredients ?? []).map(([gameval, count]) => ({ name: named(gameval), count })), outputs: [named(recipe.product)], at: null,
      ...makes(recipe.amount), ...(quests.length ? { quests } : {}), ...(recipe.unlock ? { unlocks: [recipe.unlock] } : {}) });
  }

  const bones = require("../plugins/skills/data/bones.json");
  for (const bone of bones.bones ?? []) {
    if (!named(bone.obj)) continue;
    // A bone too big for the backpack (bones.json `groundOnly`: bull and giant bones) is buried where it lies, from the ground item's
    // own Bury (Prayer.plugin refuses to pick it up): `at.ground`.
    add({ skill: "prayer", kind: "use", name: named(bone.obj), level: bone.level ?? 1, xp: bone.xp ?? null, inputs: [{ name: named(bone.obj), count: 1 }],
      at: bone.groundOnly ? { ground: true } : null, option: "Bury", members: membersItem(idOf(bone.obj)) });
  }
  // XP as the game awards it: SkillManager.addExperiences keeps tenths, floored (bones on the Chaos altar: 15.7, not 15.75).
  const tenths = (xp) => Math.floor(xp * 10 + 1e-6) / 10;
  // Bones offered on an altar (BoneAltars: every bone that can be buried, at the altar's xpScale of its burying XP, used on the altar).
  // Bones handled only on the ground (bones.json `groundOnly`) are not offered. House altars need a house and its burners: not listed.
  const locName = (id) => (Number.isInteger(id) ? core.ObjectDefinition?.forId?.(id)?.getName?.() ?? null : null);
  const handled = bones.bones.filter((bone) => !bone.groundOnly && named(bone.obj));
  const altarsMembers = require("../plugins/skills/BoneAltars.plugin").members === true;
  for (const altar of require("../plugins/skills/data/bone-altars.json").altars ?? []) {
    const altarName = locName(core.CacheDefinitions.getLocId?.(altar.loc));
    if (!altarName) continue;
    for (const bone of handled) {
      add({ skill: "prayer", kind: "offer", name: named(bone.obj) + " on the " + altarName, level: bone.level ?? 1, xp: bone.xp != null ? tenths(bone.xp * altar.xpScale) : null,
        inputs: [{ name: named(bone.obj), count: 1 }], at: { locs: [altarName], npcs: [], use: named(bone.obj), tile: { x: altar.x, y: altar.y, z: altar.z ?? 0 } },
        ...(altar.spareChance ? { spareChance: altar.spareChance } : {}), members: altarsMembers });
    }
  }
  // The Ectofuntus (skills/ectofuntus): a bone used on the grinder's loader is ground into a pot of bonemeal (an empty pot in the bag),
  // a bucket used on the pool of slime fills with slime, and the bonemeal and slime used on the Ectofuntus are worshipped for the
  // bonemeal's XP (bones.json `bonemeal`), leaving the empty pot and bucket. Grinding and filling give no XP.
  const ectoMembers = require("../plugins/skills/Ectofuntus.plugin").members === true;
  const ids = core.ObjectIdentifiers ?? {};
  const loader = locName(ids.LOADER), pool = locName(ids.POOL_OF_SLIME), ectofuntus = locName(ids.ECTOFUNTUS);
  // The items the Ectofuntus units take and give (ItemIdentifiers POT, BUCKET, BUCKET_OF_SLIME, as the units use them).
  const pot = itemName(core.ItemIdentifiers?.POT), bucket = itemName(core.ItemIdentifiers?.BUCKET), slime = itemName(core.ItemIdentifiers?.BUCKET_OF_SLIME);
  if (loader && pool && ectofuntus && pot && bucket && slime) {
    for (const bone of handled.filter((b) => b.bonemeal && named(b.bonemeal))) {
      add({ skill: "prayer", kind: "make", name: named(bone.bonemeal), level: 1, xp: 0, inputs: [{ name: named(bone.obj), count: 1 }, { name: pot, count: 1 }],
        outputs: [named(bone.bonemeal)], at: { locs: [loader], npcs: [], use: named(bone.obj) }, members: ectoMembers });
    }
    add({ skill: "prayer", kind: "make", name: slime, level: 1, xp: 0, inputs: [{ name: bucket, count: 1 }], outputs: [slime],
      at: { locs: [pool], npcs: [], use: bucket }, members: ectoMembers });
    for (const meal of bones.bonemeal ?? []) {
      if (!named(meal.obj)) continue;
      add({ skill: "prayer", kind: "make", name: "Worship with " + named(meal.obj), level: meal.level ?? 1, xp: meal.xp ?? null,
        inputs: [{ name: named(meal.obj), count: 1 }, { name: slime, count: 1 }], outputs: [pot, bucket],
        at: { locs: [ectofuntus], npcs: [], use: named(meal.obj) }, members: ectoMembers });
    }
  }

  // Thieving is a members skill (FreeToPlay.plugin.js MEMBERS_SKILLS refuses it on a free world), so every Thieving row is members.
  // Pickpocket.Thieving refuses a target whose quest is not done ("You need to complete The Dig Site before you can do that.", by the
  // target's `quest.key`), so the row lists that quest by the name the data gives it. A target with `ids` claims only those NPCs of its
  // name (the H.A.M. storeroom guards, not Varrock's), so the row names them in `at.npcIds`. Two targets that share a name (guard, knight,
  // elf) are told apart by their data key, as a row's name is its identity. `option`: the Digsite workman's is Steal-from and the Desert
  // Phoenix's Grab-feather.
  const pickpockets = require("../plugins/skills/data/pickpocketing.json").targets ?? [];
  const shared = (name) => pickpockets.filter((target) => target.name === name).length > 1;
  for (const target of pickpockets) {
    add({ skill: "thieving", kind: "gather", name: shared(target.name) ? target.key.replace(/_/g, " ") : target.name, level: target.level ?? null,
      xp: target.xp ?? null, at: { locs: [], npcs: target.npcs ?? [], option: target.option ?? "Pickpocket", ...(target.ids ? { npcIds: target.ids } : {}) },
      members: true, ...(target.quest?.name ? { quests: [target.quest.name] } : {}) });
  }
  // The stalls (Stalls.Thieving: level, XP, what a theft gives), each a loc clicked with Steal-from. `at.locIds`: the locs that give this
  // row, as stallFor picks the table: Port Roberts' and Mor Ul Rek's stalls by their cache loc name first (they reuse the mainland names,
  // "Silver stall", or share one, "Shop Counter", with other levels, XP and loot), every other loc by its name. A script matches
  // sdk.data.cache.objectSites' `id` against them. A name the cache spells two ways ("Gem stall", "Gem Stall"; Keldagrim's and Ape Atoll's
  // Crafting stall, same level and loot) is one row with both. Ape Atoll's stalls want human form (the default; Stalls.Thieving refuses a
  // monkey), and getting to the island is the route's question, not the row's.
  const Stalls = require("../plugins/skills/thieving/Stalls.Thieving");
  const loot = (stall) => [...new Set((stall.rewards ?? []).map(([gameval]) => named(gameval)).filter(Boolean))];
  const stallLocNames = core.CacheDefinitions.getLocNames?.() ?? new Map();
  const stallLocName = (id) => core.ObjectDefinition?.forId?.(id)?.getName?.() ?? null;
  const placed = new Set();
  const placeRows = [];
  // `at.watch`: who catches a thief at that stall (Stalls.Thieving caughtStealing): `owners` (by name, as the cache spells them), `guards`
  // (lower case: every stall's and its own), within `radius` tiles and with a clear line to the thief (sdk.client.queries.projectileClear's rule), the
  // owner not counted from its own tile where `safeUnderOwner`. A thief seen is attacked by a guard and the theft fails. `patrol` (Port
  // Roberts): only these guards count, and only at the stall one stands at or is on his way to; they jail the thief, wherever they see them from.
  const watch = (stall) => stall.market ? { owners: [], guards: ["market guard"], patrol: true } : ({ owners: [...(stall.owners ?? [])], guards: [...new Set([...Stalls.WATCH.GUARDS, ...(stall.guards ?? [])])],
    radius: Stalls.WATCH.LOOKOUT_RADIUS, ...(stall.safeUnderOwner ? { safeUnderOwner: true } : {}) });
  for (const [place, table] of Stalls.LOC_STALLS_BY_PLACE ?? []) {
    const rows = [...table].map(([gameval, stall]) => ({ gameval, stall, id: core.CacheDefinitions.getLocId?.(gameval) ?? null }))
      .filter((row) => Number.isInteger(row.id) && stallLocName(row.id));
    for (const { gameval, stall, id } of rows) {
      placed.add(id);
      const name = stallLocName(id);
      // Two of a place's stalls under one name (Mor Ul Rek's "Shop Counter"s) are told apart by the last word of their loc name (gem, ore).
      const twin = rows.filter((row) => stallLocName(row.id) === name).length > 1;
      placeRows.push({ skill: "thieving", kind: "gather", name: `${name} (${place}${twin ? ", " + gameval.split("_").pop() : ""})`, level: stall.level ?? null,
        xp: stall.xp ?? null, outputs: loot(stall), at: { locs: [name], npcs: [], option: "Steal-from", locIds: [id], watch: watch(stall) }, members: true });
    }
  }
  const stalls = new Map();
  for (const [name, stall] of Stalls.STALLS ?? []) {
    const kept = stalls.get(name.toLowerCase());
    if (kept) { kept.at.locs.push(name); continue; }
    stalls.set(name.toLowerCase(), { skill: "thieving", kind: "gather", name, level: stall.level ?? null, xp: stall.xp ?? null,
      outputs: loot(stall), at: { locs: [name], npcs: [], option: "Steal-from", locIds: [], watch: watch(stall) }, members: true });
  }
  for (const id of stallLocNames.keys()) {
    const name = placed.has(id) ? null : stallLocName(id);
    if (name && Stalls.STALLS.has(name)) stalls.get(name.toLowerCase())?.at.locIds.push(id);
  }
  for (const row of [...stalls.values(), ...placeRows]) add(row);

  for (const course of require("../plugins/skills/agility/courses/Courses.Agility").COURSES ?? []) {
    const level = Math.max(...course.obstacles.map((obstacle) => Number(obstacle.level) || 1));
    add({ skill: "agility", kind: "lap", name: course.name, level, xp: null, at: { course: course.key } });
  }

  const fletching = require("../plugins/skills/data/fletching.json");
  for (const recipe of fletching.recipes ?? []) {
    const group = fletching.groups?.[recipe.group] ?? {};
    // fletching.json `quest` ([key, "started"]), as Shared.Fletching refuses the recipe without it: ogre and brutal arrows.
    const quests = questNamesOf([recipe.quest?.[0]]);
    // The tool it cuts with and those it must only hold (`held`, its own or its group's: a hammer for crossbows and brutal arrows).
    const held = recipe.held ?? group.held ?? [];
    const tools = [recipe.tool ?? group.tool, ...held].filter(Boolean).map((tool) => (fletching.tools?.[tool] ?? [tool]).map(named).filter(Boolean));
    add({ skill: "fletching", kind: "make", name: named(recipe.output), level: recipe.level ?? null, xp: recipe.xp ?? null, tools,
      inputs: (recipe.materials ?? []).map(([gameval, count]) => {
        // A group ("FEATHERS") is any one of its items (fletching.json alternatives).
        const any = [fletching.alternatives?.[gameval] ?? gameval].flat().map((entry) => named(entry?.item ?? entry)).filter(Boolean);
        return any.length > 1 ? { name: any[0], count, any } : { name: any[0] ?? named(gameval), count };
      }), outputs: [named(recipe.output)].filter(Boolean), ...makes(recipe.amount, recipe.amountMax),
      at: null, ...(quests.length ? { quests } : {}), ...(recipe.unlock ? { unlocks: [recipe.unlock] } : {}) });
  }

  const crafting = require("../plugins/skills/data/crafting.json");
  for (const recipe of crafting.glassblowing?.recipes ?? []) {
    add({ skill: "crafting", kind: "make", name: named(recipe.item), level: recipe.level ?? null, xp: recipe.xp ?? null,
      tools: [[named("glassblowingpipe") ?? "Glassblowing pipe"]], inputs: [{ name: named("molten_glass"), count: 1 }], outputs: [named(recipe.item)].filter(Boolean),
      at: null, members: recipe.members === true });
  }
  for (const recipe of crafting.spinning?.recipes ?? []) {
    const materials = (recipe.materials ?? []).map(named).filter(Boolean);
    add({ skill: "crafting", kind: "make", name: named(recipe.item), level: recipe.level ?? null, xp: recipe.xp ?? null,
      inputs: [{ name: materials[0], count: recipe.amount ?? 1, any: materials }], outputs: [named(recipe.item)].filter(Boolean),
      at: { locs: ["Spinning wheel"], npcs: [], option: "Spin" }, members: recipe.members === true });
  }
  // Soft clay: clay used with a container of water (Pottery.Crafting.js makeSoftClay, any of pottery.waterContainers), no XP. Without
  // it the only soft clay a script could know came from soft clay rocks at Mining 70.
  const waters = (crafting.pottery?.waterContainers ?? []).map(([full]) => named(full)).filter(Boolean);
  if (waters.length && named("soft_clay")) {
    add({ skill: "crafting", kind: "make", name: named("soft_clay"), level: 1, xp: 0, tools: [],
      inputs: [{ name: named("clay"), count: 1 }, { name: waters[0], count: 1, any: waters }], outputs: [named("soft_clay")], at: null, members: false });
  }
  for (const pot of crafting.pottery?.recipes ?? []) {
    // Both pottery menus go through Shared.Crafting available (members recipes are left out on a free world) and Pottery.Crafting
    // recipeUnlocked (crafting.json `unlock`: the pot lid stays out until One Small Favour reaches its stage), so the rows carry both gates.
    const quests = questNamesOf([pot.unlock?.quest]);
    const gate = { members: pot.members === true, ...(quests.length ? { quests } : {}) };
    // `at.menu`: the label each make menu shows, as Pottery.Crafting builds it (the wheel's shapeLabel, "Set of cups", else the name).
    const label = pot.name ? pot.name[0].toUpperCase() + pot.name.slice(1) : null;
    add({ skill: "crafting", kind: "make", name: named(pot.unfired), level: pot.level ?? null, xp: pot.shapingXp ?? null,
      inputs: [{ name: named("soft_clay"), count: 1 }], outputs: [named(pot.unfired)].filter(Boolean), at: { locs: ["Potter's Wheel"], npcs: [], use: named("soft_clay"), menu: pot.shapeLabel || label }, ...gate });
    add({ skill: "crafting", kind: "make", name: named(pot.fired), level: pot.level ?? null, xp: pot.firingXp ?? null,
      inputs: [{ name: named(pot.unfired), count: 1 }], outputs: [named(pot.fired)].filter(Boolean), at: { locs: ["Pottery Oven"], npcs: [], use: named(pot.unfired), menu: label }, ...gate });
  }

  // Gem cutting (Gems.Crafting): a chisel on an uncut gem; amethyst (one makes `amount` tips) from the chisel's make menu.
  const chisel = [named("chisel")].filter(Boolean);
  for (const gem of crafting.gems?.recipes ?? []) {
    add({ skill: "crafting", kind: "make", name: named(gem.cut), level: gem.level ?? null, xp: gem.xp ?? null, tools: [chisel],
      inputs: [{ name: named(gem.uncut), count: 1 }], outputs: [named(gem.cut)].filter(Boolean), at: null, members: gem.members === true });
  }
  for (const tip of crafting.amethyst?.recipes ?? []) {
    add({ skill: "crafting", kind: "make", name: named(tip.item), level: tip.level ?? null, xp: tip.xp ?? null, tools: [chisel],
      inputs: [{ name: named("amethyst"), count: 1 }], outputs: [named(tip.item)].filter(Boolean), makes: tip.amount ?? 1, at: null, members: tip.members === true });
  }
  // Leather (Leather.Crafting): a needle (or a costume needle) on the material; thread is spent one reel a five items, so a row asks one.
  const needles = [named("needle"), named("costume_needle")].filter(Boolean);
  for (const [material, items] of Object.entries(crafting.leather ?? {})) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const extra = (item.materials ?? []).map(([n, count]) => ({ name: named(n), count })).filter((i) => i.name);
      // The make menu names some products in full (`label`: "Green dragonhide body" for Green d'hide body): `at.menu` is that name.
      add({ skill: "crafting", kind: "make", name: named(item.item), level: item.level ?? null, xp: item.xp ?? null, tools: [needles],
        inputs: [{ name: named(material), count: item.leather ?? 1 }, ...extra, { name: named("thread"), count: 1 }], outputs: [named(item.item)].filter(Boolean),
        at: item.label ? { locs: [], npcs: [], menu: item.label } : null, members: item.members === true });
    }
  }
  // Battlestaves (Battlestaves.Crafting): an orb on a battlestaff.
  for (const staff of crafting.battlestaves?.recipes ?? []) {
    add({ skill: "crafting", kind: "make", name: named(staff.item), level: staff.level ?? null, xp: staff.xp ?? null,
      inputs: [{ name: named(staff.orb), count: 1 }, { name: named("battlestaff"), count: 1 }], outputs: [named(staff.item)].filter(Boolean), at: null, members: true });
  }
  // Weaving (Spinning.Crafting): the loom's Weave option, `amount` of the material an item.
  for (const recipe of crafting.weaving?.recipes ?? []) {
    const materials = (recipe.materials ?? []).map(named).filter(Boolean);
    add({ skill: "crafting", kind: "make", name: named(recipe.item), level: recipe.level ?? null, xp: recipe.xp ?? null,
      inputs: [{ name: materials[0], count: recipe.amount ?? 1, any: materials }], outputs: [named(recipe.item)].filter(Boolean),
      at: { locs: ["Loom"], npcs: [], option: "Weave" }, members: recipe.members === true });
  }
  // Molten glass (Smelting.Smithing, an off-menu recipe): sand or soda ash used on a furnace opens its own menu, Crafting XP.
  const furnaceNames = require("../plugins/skills/data/furnaces.json").names ?? ["Furnace"];
  for (const recipe of Smithing.SMELTING_RECIPES.filter((r) => r.notInMenu && r.skill != null && r.skill === core.Skill?.CRAFTING)) {
    const inputs = recipe.ingredients.map(([id, count]) => ({ name: itemName(id), count }));
    add({ skill: "crafting", kind: "make", name: itemName(recipe.barId), level: recipe.level ?? null, xp: recipe.xp ?? null, inputs,
      outputs: [itemName(recipe.barId)].filter(Boolean), at: { locs: furnaceNames, npcs: [], use: inputs[0].name, menu: itemName(recipe.barId) }, members: recipe.members === true });
  }
  // Jewellery (Jewellery.Crafting): a gold or silver bar used on a furnace with the mould carried opens crafting_gold (446) or
  // silver_crafting (6), not a make menu: `at.jewellery` names which and `at.component` the product's button, which
  // sdk.client.actions.craftJewelry clicks. Gold pieces are members' by the item (bracelets, dragonstone, onyx, zenyte).
  const gold = crafting.gold ?? {};
  for (const type of gold.types ?? []) {
    (type.products ?? []).forEach(([item, level, xp], i) => {
      const gem = gold.gems?.[i] ? named(gold.gems[i]) : null;
      add({ skill: "crafting", kind: "make", name: named(item), level, xp, tools: [[named(type.mould)].filter(Boolean)],
        inputs: [{ name: named("gold_bar"), count: 1 }, ...(gem ? [{ name: gem, count: 1 }] : [])], outputs: [named(item)].filter(Boolean),
        at: { locs: furnaceNames, npcs: [], use: named("gold_bar"), jewellery: "gold", component: type.components[i] }, members: membersItem(idOf(item)) });
    });
  }
  for (const product of crafting.silver?.products ?? []) {
    const extra = (product.extra ?? []).map((n) => ({ name: named(n), count: 1 })).filter((i) => i.name);
    add({ skill: "crafting", kind: "make", name: named(product.item), level: product.level ?? null, xp: product.xp ?? null, tools: [[named(product.mould)].filter(Boolean)],
      inputs: [{ name: named("silver_bar"), count: 1 }, ...extra], outputs: [named(product.item)].filter(Boolean), ...(product.amount ? { makes: product.amount } : {}),
      at: { locs: furnaceNames, npcs: [], use: named("silver_bar"), jewellery: "silver", component: product.component },
      members: product.members === true || membersItem(idOf(product.item)) });
  }

  // An altar behind Mysterious ruins (Runecrafting.plugin ruinsEntries) says how it is entered, `at.entry`: the ruins (`locs`, `locIds`), the
  // tile beside them (`tile`), a talisman used on them (`use`, any one) or a tiara worn (`wear`, any one). Kourend's Blood and Soul Altars,
  // which bind dark essence fragments and stand in the open, and the Astral altar have none.
  const Runecrafting = require("../plugins/skills/Runecrafting.plugin");
  const entries = Runecrafting.ruinsEntries?.() ?? new Map();
  const darkEssence = core.ItemIdentifiers?.DARK_ESSENCE_FRAGMENTS;
  // The Death Altar crafts only after Mourning's End Part II (Runecrafting.plugin canUseDeathAltar).
  const deathRune = core.ItemIdentifiers?.DEATH_RUNE;
  const F2P_RUNES = new Set(["Air rune", "Mind rune", "Water rune", "Earth rune", "Fire rune", "Body rune"]);
  const entryOf = (ruins) => ruins ? { locs: ["Mysterious ruins"], locIds: ruins.ruinsIds, tile: ruins.outside, use: ruins.talismans.map(itemName).filter(Boolean),
    wear: ruins.tiaras.map(itemName).filter(Boolean) } : null;
  const altarName = (altarId) => core.ObjectDefinition?.forId?.(altarId)?.getName?.() ?? "Altar";
  // Kourend's Blood and Soul Altars say Bind.
  const altarOption = (altarId) => core.ObjectDefinition?.forId?.(altarId)?.getInteractions?.()?.find((option) => option === "Bind") ?? "Craft-rune";
  for (const [altarId, altar] of Runecrafting.altars()) {
    const quests = altar.runeId === deathRune ? questNamesOf(["mournings_end_part_ii"]) : [];
    const essence = (altar.essence?.ids ?? []).map(itemName).filter(Boolean);
    const entry = entryOf((altar.essence?.ids ?? []).includes(darkEssence) ? null : entries.get(altar.runeId));
    // Wiki, Runecrafting: only the air, mind, water, earth, fire and body altars are free-to-play.
    add({ skill: "runecrafting", kind: "make", name: itemName(altar.runeId), level: altar.level ?? null, xp: altar.xp ?? null,
      members: !F2P_RUNES.has(itemName(altar.runeId)),
      inputs: essence.length ? [{ name: essence[0], count: 1, any: essence }] : [], outputs: [itemName(altar.runeId)].filter(Boolean),
      ...(quests.length ? { quests } : {}),
      at: { locs: [altarName(altarId)], npcs: [], option: altarOption(altarId), locId: altarId, ...(entry ? { entry } : {}) } });
  }
  // Combination runes (Combination.Runecrafting): an elemental rune used on another element's altar (`at.use`, no Craft-rune), one pure
  // essence and one of those runes a rune made; the used rune's talisman is spent once a use (`tools`, any Magic Imbue aside). The altar is
  // entered by its own ruins (`at.entry`), as for its plain rune. Members only (combine refuses a free world). XP is a rune that binds (50%).
  // Aether runes have no talisman, so Magic Imbue must be active (`spell`), and take a catalyst for each rune made.
  const altarRunes = Runecrafting.altars();
  const pure = itemName(core.ItemIdentifiers?.PURE_ESSENCE);
  const bindable = { name: pure, count: 1, any: [pure, itemName(core.ItemIdentifiers?.DAEYALT_ESSENCE)].filter(Boolean) };
  for (const recipe of require("../plugins/skills/runecrafting/Combination.Runecrafting").recipes?.() ?? []) {
    const entry = entryOf(entries.get(altarRunes.get(recipe.altarId)?.runeId));
    add({ skill: "runecrafting", kind: "make", name: itemName(recipe.made), level: recipe.level, xp: recipe.xp,
      tools: recipe.talisman ? [[itemName(recipe.talisman)].filter(Boolean)] : [], ...(recipe.talisman ? {} : { spell: "Magic Imbue" }),
      inputs: [bindable, { name: itemName(recipe.used), count: 1 }, ...(recipe.catalyst ? [{ name: itemName(recipe.catalyst), count: 1 }] : [])],
      outputs: [itemName(recipe.made)].filter(Boolean), members: true,
      at: { locs: [altarName(recipe.altarId)], npcs: [], use: itemName(recipe.used), locId: recipe.altarId, ...(entry ? { entry } : {}) } });
  }
  // Sunfire runes (Sunfire.Runecrafting): a fire rune used on any Shrine of Ralos (objectSites lists them), a splinter and an essence a rune.
  const sunfire = require("../plugins/skills/runecrafting/Sunfire.Runecrafting").recipe(core);
  add({ skill: "runecrafting", kind: "make", name: itemName(sunfire.made), level: sunfire.level, xp: sunfire.xp, tools: [],
    inputs: [bindable, ...sunfire.ingredients.map((id) => ({ name: itemName(id), count: 1 }))], outputs: [itemName(sunfire.made)].filter(Boolean), members: true,
    at: { locs: [sunfire.shrine], npcs: [], use: itemName(sunfire.used) } });
  // Elemental amulets (ElementalAmulets.Runecrafting): the element's gem used on its own altar with an amulet of magic and 100 of its runes.
  // The elemental amulet (all four, 500 of each rune) is left out: any amulet on any altar, a once-only make, not a training method.
  const Amulets = require("../plugins/skills/runecrafting/ElementalAmulets.Runecrafting");
  for (const recipe of Amulets.RECIPES ?? []) {
    const altarId = core.ObjectIdentifiers?.[recipe.altar], I = core.ItemIdentifiers ?? {};
    const entry = entryOf(entries.get(I[recipe.rune]));
    add({ skill: "runecrafting", kind: "make", name: itemName(I[recipe.amulet]), level: recipe.level, xp: recipe.xp, members: true,
      inputs: [{ name: itemName(I[recipe.gem]), count: 1 }, { name: itemName(I.AMULET_OF_MAGIC), count: 1 }, { name: itemName(I[recipe.rune]), count: 100 }],
      outputs: [itemName(I[recipe.amulet])].filter(Boolean),
      at: { locs: [altarName(altarId)], npcs: [], use: itemName(I[recipe.gem]), locId: altarId, ...(entry ? { entry } : {}) } });
  }

  const hunter = require("../plugins/skills/hunter/Data.Hunter").build(core);
  const npcName = (id) => core.NpcDefinition?.forId?.(id)?.getName?.() ?? null;
  // A trap set on a loc the map places (Traps.Hunter build, Hunter.plugin's Set-trap/Trap): which loc (`at.locs`, `at.locIds`), its option,
  // what the setting takes (Traps.Hunter materials: logs and a knife for a deadfall or a pit, a net trap on a young tree, a banana under
  // the monkey's boulder) and, for a pit, the teasing stick or spear that drives the creature in (Pitfalls.Hunter, `at.tease`).
  const O = core.ObjectIdentifiers ?? {}, I = core.ItemIdentifiers ?? {};
  const logs = ["LOGS", "OAK_LOGS", "WILLOW_LOGS", "TEAK_LOGS", "MAPLE_LOGS", "MAHOGANY_LOGS", "YEW_LOGS", "MAGIC_LOGS"].map((k) => itemName(I[k])).filter(Boolean);
  const objName = (id) => { const d = core.CacheDefinitions?.getObject?.(id); if (d?.name && d.name !== "null") return d.name;
    for (const t of d?.transforms ?? []) { const n = t > 0 ? core.CacheDefinitions.getObject(t)?.name : null; if (n && n !== "null") return n; } return null; };
  const optionOn = (ids, wanted) => {
    for (const id of ids) {
      const d = core.CacheDefinitions?.getObject?.(id);
      const ops = [d, ...(d?.transforms ?? []).filter((t) => t > 0).map((t) => core.CacheDefinitions.getObject(t))].flatMap((x) => x?.actions ?? []).filter(Boolean).map(String);
      const hit = wanted.find((w) => ops.some((o) => o.toLowerCase() === w.toLowerCase()));
      if (hit) return hit;
    }
    return wanted[0];
  };
  // The pits a player can set (Pitfalls.Hunter build: a multiloc whose first look is PIT_4), from the cache.
  const pitIds = (() => { const n = core.CacheDefinitions?.getCounts?.()?.objects ?? 0, out = [];
    for (let id = 0; id < n; id++) { try { if (core.CacheDefinitions.getObject(id)?.transforms?.[0] === O.PIT_4) out.push(id); } catch { /* no such loc */ } }
    return out; })();
  const site = (trap) => {
    const def = hunter.traps?.[trap] ?? {};
    const knife = [[itemName(I.KNIFE)].filter(Boolean)];
    const logInput = { name: logs[0], count: 1, any: logs };
    if (trap === "deadfall") { const ids = [O.BOULDER_14, O.BOULDER_15].filter(Number.isInteger); return { tools: knife, inputs: [logInput], ids, option: optionOn(ids, ["Set-trap", "Trap"]) }; }
    if (def.tree) return { tools: [], inputs: [{ name: itemName(I.NET_TRAP), count: 1 }], ids: [def.tree], option: optionOn([def.tree], ["Set-trap", "Trap"]),
      ...(def.bait ? { bait: itemName(def.bait) } : {}) };
    if (trap === "monkey") { const ids = [O.LARGE_BOULDER].filter(Number.isInteger); return { tools: [], inputs: (def.inputs ?? []).map(([id, count]) => ({ name: itemName(id), count })), ids, option: optionOn(ids, ["Set-trap", "Trap"]) }; }
    if (trap === "pit") return { tools: [...knife, [itemName(I.TEASING_STICK), itemName(I.HUNTERS_SPEAR)].filter(Boolean)], inputs: [logInput], ids: pitIds, option: "Trap", tease: true };
    return null;
  };
  // Nickolaus teaches box traps during Eagles' Peak; the monkeys are Monkey Madness II's (Traps.Hunter canLay).
  const trapQuests = { box: questNamesOf(["eagles_peak"]), monkey: questNamesOf(["monkey_madness_ii"]) };
  for (const { npc, trap, level, xp, loot } of hunter.creatures ?? []) {
    const laid = itemName(hunter.traps?.[trap]?.item);
    const at = site(trap);
    const where = at ? { locs: [...new Set(at.ids.map(objName).filter(Boolean))], ...(at.ids.length ? { locIds: at.ids } : {}), option: at.option,
      ...(at.bait ? { bait: at.bait } : {}), ...(at.tease ? { tease: true } : {}) } : { locs: [] };
    add({ skill: "hunter", kind: "gather", name: npcName(npc), level, xp, tools: laid ? [[laid]] : at?.tools ?? [], inputs: at?.inputs ?? [],
      outputs: (loot ?? []).map(([id]) => itemName(id)).filter(Boolean), at: { ...where, npcs: [npcName(npc)].filter(Boolean), trap },
      ...(trapQuests[trap]?.length ? { quests: trapQuests[trap] } : {}) });
  }
  // The net trap a young tree takes: a rope used with a small fishing net (Traps.Hunter combineNet), no XP.
  if (itemName(I.NET_TRAP)) add({ skill: "hunter", kind: "make", name: itemName(I.NET_TRAP), level: require("../plugins/skills/hunter/Traps.Hunter").NET_TRAP_LEVEL, xp: 0,
    inputs: [{ name: itemName(I.ROPE), count: 1 }, { name: itemName(I.SMALL_FISHING_NET), count: 1 }], outputs: [itemName(I.NET_TRAP)], at: null });

  const Farming = require("../plugins/skills/farming/Data.Farming");
  // Where a crop grows, as the map shows it: the patch objects of its type (farming-data.json, from the cache) and their names
  // ("Allotment", "Herb patch"), so a script finds a patch with objectSites as a player finds one on the map.
  const patchIds = new Map();
  for (const p of Farming.CACHE?.patches ?? []) patchIds.set(p.type, [...new Set([...(patchIds.get(p.type) ?? []), p.id])]);
  const patchAt = (type) => {
    const locIds = [...(patchIds.get(type) ?? [])].sort((x, y) => x - y);
    // A patch is a multiloc with no name of its own: its first look (weeds, the empty patch) names it, as objectSites lists it.
    const nameOf = (id) => {
      const def = core.CacheDefinitions?.getObject?.(id);
      const own = def?.name && def.name !== "null" ? def.name : null;
      if (own) return own;
      for (const t of def?.transforms ?? []) { const n = t > 0 ? core.CacheDefinitions.getObject(t)?.name : null; if (n && n !== "null") return n; }
      return null;
    };
    const locs = [...new Set(locIds.map(nameOf).filter(Boolean))].sort();
    return locIds.length ? { locs, locIds } : {};
  };
  // How a sapling is raised (Services.Farming farmingItemPair, Patches.Farming fillPlantPot): an empty plant pot used on an empty, weeded
  // patch with a gardening trowel is a filled plant pot; the tree's seed used on it (the trowel again) is a seedling; a watering can on
  // the seedling waters it, and it grows into the sapling a while later, in the bag or the bank (growSeedlings). `raise` names each item.
  const cans = [...Array(8)].map((_, i) => itemName(core.CacheDefinitions?.getObjId?.("watering_can_" + (8 - i)) ?? I["WATERING_CAN_" + (8 - i) + "_"])).filter(Boolean);
  const raiseOf = (crop) => crop.sapling && crop.seedling && itemName(crop.seed) && itemName(crop.seedling) ? { seed: itemName(crop.seed), seedling: itemName(crop.seedling),
    watered: itemName(crop.wateredSeedling), pot: named("plantpot_empty") ?? "Plant pot", filled: "Filled plant pot", tools: [["Gardening trowel"], cans.length ? cans : ["Watering can(8)"]] } : null;
  for (const crop of Farming.CROPS?.values?.() ?? []) {
    const raise = raiseOf(crop);
    add({ skill: "farming", kind: "make", name: itemName(crop.produce) ?? crop.key, level: crop.level ?? null, xp: crop.plant ?? null, ...(raise ? { raise } : {}),
      harvestXp: crop.harvest ?? null, ...(crop.check > 0 ? { checkXp: crop.check } : {}), inputs: [{ name: itemName(crop.sapling ?? crop.seed), count: crop.seedCount ?? 1 }],
      outputs: [itemName(crop.produce)].filter(Boolean), at: { patch: crop.type, ...patchAt(crop.type) } });
  }

  // A spell's runes as its spellbook entry lists them (what one cast takes; a staff may stand in for an elemental rune, as in game).
  const runesOf = (items) => (items ?? []).filter(Boolean)
    .map((item) => ({ name: itemName(item.getId?.() ?? item.id), count: Number(item.getAmount?.() ?? item.amount ?? 1) }))
    .filter((rune) => rune.name);
  const Data = require("../plugins/player-sdk/data/Data.PlayerSdk");
  // The quests a cast needs, as the game checks them: a locked book's (SpellbookLocks: Desert Treasure I for the Ancients), a standard
  // teleport's (the SpellTeleports plugin's QUEST_LOCKED_SPELLS), Watchtower's own (Watchtower.Quest mayCastWatchtower) and Ape Atoll's
  // (King Awowogei's rescue in Recipe for Disaster, the plugin's mayCastApeAtoll; started is enough, so the quest is named).
  const bookQuest = (book) => core.SpellbookLocks?.SPELLBOOK_QUESTS?.get?.(book)?.key ?? null;
  const teleportLocks = require("../plugins/combat/SpellTeleports.plugin").QUEST_LOCKED_SPELLS ?? new Map();
  const TELEPORT_QUESTS = { "watchtower teleport": "watchtower", "ape atoll teleport": "recipe_for_disaster" };
  const gated = (keys) => { const quests = questNamesOf(keys); return quests.length ? { quests } : {}; };
  // Wiki (Varrock, Lumbridge and Falador Teleport): the free-to-play teleports; every other teleport, and the Ancient book, is members only.
  const FREE_TELEPORTS = new Set(["varrock teleport", "lumbridge teleport", "falador teleport"]);
  const { hitsOf, stavesOf, refusesSome, targetsOf } = spellFacts(core);
  const { AKD_QUEST, OPEN_SPELLS } = require("../plugins/combat/ArceuusQuestLock.plugin");
  // Refused outside the Mage Arena until cast a hundred times in it (Spells.MageArena).
  const GOD_SPELLS = new Set(require("../plugins/minigames/magearena/Spells.MageArena").GODS.map((god) => god.name.toLowerCase()));
  for (const name of Data.combatSpellNames?.() ?? []) {
    const spell = Data.combatSpellObject(name);
    const level = Number(spell?.levelRequired?.());
    if (!Number.isFinite(level)) continue;
    let runes = [];
    try { runes = spell.itemsRequired?.(null) ?? []; } catch { runes = []; }
    // The hardest it hits before gear and weakness; a cursing spell has none.
    const hits = hitsOf(spell, level), staves = stavesOf(spell);
    add({ skill: "magic", kind: "cast", name, level, xp: Number(spell.baseExperience?.()) || null, inputs: runesOf(runes),
      at: { spell: name, spellbook: Data.spellbookName(core, spell.getSpellbook?.() ?? core.MagicSpellbook?.NORMAL) },
      ...(hits.length ? { maxHit: hits[0].maxHit } : {}), ...(hits.length > 1 ? { maxHits: hits } : {}), ...(staves.length ? { staves } : {}),
      // A spell that refuses some targets (Crumble Undead: the undead only).
      ...(refusesSome(spell) ? { limitedTargets: true, targets: targetsOf(spell) } : {}),
      // The spell's own flag (Iban Blast, the waves and surges; Bind, Snare and Tele Block are free: Wiki, tests/standard-binding-spells.test.cjs), and every spell of another book (Wiki: the Ancient,
      // Lunar and Arceuus spellbooks are members only), whose definitions do not set it.
      members: spell.members === true || (spell.getSpellbook?.() ?? core.MagicSpellbook?.NORMAL) !== core.MagicSpellbook?.NORMAL,
      ...gated([bookQuest(spell.getSpellbook?.()), name === "Charge" ? "mage_arena_i" : null,
        spell.getSpellbook?.() === core.MagicSpellbook?.ARCEUUS && !OPEN_SPELLS.has(name.toLowerCase()) ? AKD_QUEST.key : null]),
      ...(GOD_SPELLS.has(name.toLowerCase()) ? { unlocks: ["god_spell"] } : {}) });
    // Charge is cast on yourself, and only by who has had a god cape from the arena's statues (CombatSpells ChargeSpell).
    if (name === "Charge") methods.at(-1).at.cast = "self";
  }
  // The teleports of the normal and Ancient spellbooks (SpellTeleports): runes, level, experience, and where each lands, as the
  // spellbook's tooltip and the wiki give them. `teleport` is the centre of the 5x5 square a standard teleport lands in (the
  // SpellTeleports plugin's landing); Teleport to House has none, as it lands in or outside the player's own house.
  const spellTitle = (key) => key.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(To|Illa)\b/g, (w) => w.toLowerCase());
  for (const teleport of core.SpellTeleports?.getTeleportDestinations?.() ?? []) {
    const name = spellTitle(teleport.name);
    const to = teleport.destination;
    const house = teleport.name === "teleport to house";
    add({ skill: "magic", kind: "cast", name, level: teleport.level ?? null, xp: teleport.experience ?? null, inputs: runesOf(teleport.runes),
      members: !FREE_TELEPORTS.has(teleport.name),
      ...gated([bookQuest(teleport.spellbook), teleportLocks.get(teleport.name)?.key, TELEPORT_QUESTS[teleport.name]]),
      at: { spell: name, spellbook: Data.spellbookName(core, teleport.spellbook), teleport: to && !house ? { x: to.getX(), y: to.getY(), z: to.getZ() } : null } });
  }

  require("./player-sdk-spells.cjs").addSpells({ core, add, methods, itemName, named, membersItem, runesOf, gated, bookQuest });

  // The cache's furniture table (Data.Construction: name, level, materials), as the build menu shows it. Nails are any nails, cheapest
  // first (House.Construction NAIL_IDS). `at.spaces`: the hotspots it is built on (Build on the loc named `name`), in which rooms, and
  // its row in that hotspot's furniture menu (`slot`, one-based, the rows an empty space lists: House.Construction hotspotChoices).
  // A build that needs water takes a watering can, garden plants and the like in place of the saw and hammer (GardenPlants.Construction).
  const GardenPlants = require("../plugins/skills/construction/GardenPlants.Construction");
  const gardenCans = [1, 2, 3, 4, 5, 6, 7, 8].map((charges) => named(`watering_can_${charges}`)).filter(Boolean);
  const ConstructionData = require("../plugins/skills/construction/Data.Construction");
  const ConstructionHouse = require("../plugins/skills/construction/House.Construction");
  const nails = ["bronze_nails", "iron_nails", "steel_nails", "black_nails", "mithril_nails", "adamantite_nails", "rune_nails", "dragon_nails"].map(named).filter(Boolean);
  const spacesOf = new Map();
  for (const hotspot of ConstructionData.CONSTRUCTION_HOTSPOTS ?? []) {
    const name = locName(hotspot.objectIds?.find((id) => id >= 0));
    if (!name) continue;
    const rooms = (ConstructionData.CONSTRUCTION_ROOMS ?? []).filter((room) => room.hotspots?.includes(hotspot.key)).map((room) => room.name);
    ConstructionHouse.hotspotChoices(hotspot.key).filter((choice) => !choice.hidden).forEach((choice, index) => {
      const spaces = spacesOf.get(choice.key) ?? [];
      const same = spaces.find((space) => space.name === name && space.slot === index + 1);
      if (same) same.rooms = [...new Set([...same.rooms, ...rooms])];
      else spaces.push({ name, rooms, slot: index + 1 });
      spacesOf.set(choice.key, spaces);
    });
  }
  for (const furniture of ConstructionData.CONSTRUCTION_BUILDABLES ?? []) {
    const inputs = (furniture.materials ?? []).filter((m) => Number.isInteger(m.itemId)).map((m) => ({ name: itemName(m.itemId), count: m.amount }));
    if (furniture.hidden || furniture.invalidLevels || !inputs.length || inputs.some((i) => !i.name)) continue;
    const nailCount = ConstructionHouse.nailsOf(furniture);
    if (nailCount > 0 && nails.length) inputs.push({ name: nails[0], count: nailCount, any: nails });
    const needs = (furniture.secondaryLevels ?? []).map(({ statId, level }) => [core.Skill.values().find((skill) => skill.getClientId() === statId)?.getName(), level]);
    if (needs.some(([name]) => !name)) continue;
    // A material that is itself a piece: it stands there first, and its Upgrade makes this one.
    const before = (furniture.materials ?? []).find((m) => ConstructionData.BUILDABLE_BY_KEY.has(m.source))?.source;
    add({ skill: "construction", kind: "make", name: furniture.name, level: furniture.level ?? null, xp: furniture.experience ?? null,
      ...(needs.length ? { skills: Object.fromEntries(needs) } : {}),
      tools: [
        ...(GardenPlants.needsOnlyWater(furniture) ? [] : [[named("hammer")].filter(Boolean), [named("saw")].filter(Boolean)]),
        ...(GardenPlants.needsWater(furniture) ? [gardenCans] : []),
      ], inputs,
      at: { house: true, furniture: furniture.key, spaces: spacesOf.get(furniture.key) ?? [], ...(before && { upgrades: before }) } });
  }
  // Rooms (kind "room"): built through a doorway in building mode for coins, no XP (sdk.client.actions.buildRoom takes `at.room.id`,
  // the cache's poh_room room_type). A hall's lower and upper halves are one room to build: the upper half is left out.
  for (const room of ConstructionData.CONSTRUCTION_ROOMS ?? []) {
    if (!Number.isInteger(room.id) || /_DOWN$/.test(room.key) || !Number.isInteger(room.cost) || room.cost <= 0) continue;
    add({ skill: "construction", kind: "room", name: room.name, level: room.level ?? null, xp: 0, tools: [], outputs: [], members: true,
      inputs: [{ name: itemName(core.ItemIdentifiers?.COINS ?? 995) ?? "Coins", count: room.cost }],
      at: { house: true, room: { id: room.id, key: room.key }, outdoors: room.outdoors === true, basement: room.basement === true } });
  }
  // The sawmill (npcs/Sawmill.plugin, data/sawmill.json): an operator's Buy-plank opens a make menu of logs (`at.menu`, the priced line to
  // pick); each plank costs its log and its fee in coins. No XP: it supplies the furniture rows. Members' too, the
  // plain plank included: on a free world the operators don't trade (Wiki, Sawmill operator).
  const sawmill = require("../plugins/npcs/data/sawmill.json");
  const { priceLabel } = require("../plugins/npcs/Sawmill.plugin");
  for (const plank of sawmill.planks ?? []) {
    const log = itemName(plank.log), made = itemName(plank.plank);
    if (!log || !made) continue;
    add({ skill: "construction", kind: "make", name: made, level: null, xp: 0, tools: [], outputs: [made],
      inputs: [{ name: log, count: 1 }, { name: itemName(core.ItemIdentifiers?.COINS ?? 995) ?? "Coins", count: plank.cost }],
      at: { npcs: sawmill.operators ?? ["Sawmill operator"], option: "Buy-plank", menu: priceLabel(plank) } });
  }

  const masters = require("../plugins/skills/data/slayer-masters.json").masters ?? {};
  for (const master of Array.isArray(masters) ? masters : Object.values(masters)) {
    // `replacesTasks`: whether its assignment replaces a task in progress (slayer-masters.json; Masters.Slayer refuses where it is not set).
    add({ skill: "slayer", kind: "task", name: master.names?.[0], level: master.slayer ?? 1, xp: null, combat: master.combat ?? 0,
      replacesTasks: master.replacesTasks === true, at: { locs: [], npcs: master.names ?? [], option: "Assignment" } });
  }

  const wrecks = new Map();
  try {
    const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");
    const { salvage } = content();
    for (const site of salvage?.sites ?? []) {
      const type = salvage.wrecks?.[site.type];
      if (type?.name && !wrecks.has(type.name)) wrecks.set(type.name, type.level ?? 1);
    }
  } catch { /* no Sailing content in this build */ }
  for (const [name, level] of wrecks) add({ skill: "sailing", kind: "gather", name, level, xp: null, at: { salvage: name } });

  return methods.filter((method) => method.name).map((method) => (SKILL_QUESTS[method.skill] || method.quests
    ? { ...method, quests: [...new Set([...(SKILL_QUESTS[method.skill] ?? []), ...(method.quests ?? [])])] } : method));
}

/**
 * What a monster asks of whoever fights it, by its name, from the Slayer content's own data (data/slayer-gear.json, applied by
 * slayer/Equipment.Slayer; data/slayer-finishers.json, by slayer/Finishers.Slayer; the witchwood icon of slayer/CaveHorror.Slayer and the
 * insulated boots of npcs/Killerwatt.plugin, the names those plugins export), as each monster's wiki page says. On a combat row as
 * `needs` (not planTravel's `needs`, which are a route's unmet requirements), only where there is something:
 *   `protect`  worn names, any one, or its hits always land and punish (its unprotected max hit and/or a stat drain); each a name
 *              prefix (case as given), except "Slayer helmet", which is any item whose name contains "slayer helmet", case ignored (every
 *              recolour, imbued or not); `protectQuests`: `{ name: [quests] }`, an entry that counts only once those quests are done
 *              (a Slayer helmet against a sourhog: A Porcine of Interest); `grab: true`: only its grab punishes (a wall beast).
 *   `harmWorn` worn names (exact), any one, or its hits do no damage at all (a harpie bug swarm: a Lit bug lantern).
 *   `harmCarried` inventory item names (exact), any one, or its hits do no damage at all (a warped creature: a Crystal chime).
 *   `harmWith` `{ weapons, ammo, spells }`, the only attacks that hurt it: wielded weapon name prefixes, words in the ammunition's name
 *              (case ignored), spell names (kurask, turoth).
 *   `finish`   `{ threshold, items, consumed, sprays, equipped, weapons }`, item names: at `threshold` hitpoints or below it waits to be
 *              finished with one of `items`, `consumed` (used up) or `sprays` (any charge; each use takes one) used on it; one of
 *              `equipped` worn finishes it on the killing hit (the granite hammer), and one of `weapons` wielded lets it die outright
 *              (a brine sabre against rockslugs).
 * An id the cache does not name throws, so a wrong id in the data fails the export instead of vanishing.
 */
function slayerNeeds(core) {
  const itemName = (id) => {
    const name = Number.isInteger(id) && id > 0 ? core.ItemDefinition?.forId?.(id)?.getName?.() ?? null : null;
    if (!name) throw new Error("slayer-finishers.json: no item named for id " + id);
    return name;
  };
  const names = (ids) => [...new Set((ids ?? []).map(itemName))];
  const gear = require("../plugins/skills/data/slayer-gear.json"), finishers = require("../plugins/skills/data/slayer-finishers.json").finishers ?? [];
  const { combatSpellNameOf } = require("../plugins/player-sdk/data/Data.PlayerSdk");
  const spellName = (key) => combatSpellNameOf(core.CombatSpells?.[key]) ?? key.toLowerCase().split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  // Equipment.Slayer: a helmet protects against a monster that also takes Reinforced goggles only once A Porcine of Interest is done.
  const GOGGLES = "Reinforced goggles", HELMET = "Slayer helmet";
  const out = new Map(), at = (name) => out.get(name) ?? out.set(name, {}).get(name);
  for (const monster of gear.monsters ?? []) for (const name of monster.names) {
    Object.assign(at(name), { protect: [...monster.protection],
      ...(monster.protection.includes(GOGGLES) && monster.protection.includes(HELMET) ? { protectQuests: { [HELMET]: ["A Porcine of Interest"] } } : {}),
      ...(monster.grab ? { grab: true } : {}) });
  }
  // CaveHorror.Slayer: without the witchwood icon every attack is the unblockable scream.
  const { WITCHWOOD_ICON, CAVE_HORRORS } = require("../plugins/skills/slayer/CaveHorror.Slayer");
  for (const key of CAVE_HORRORS) {
    const name = core.NpcDefinition?.forId?.(core.NpcIdentifiers?.[key])?.getName?.();
    if (!name) throw new Error("CaveHorror.Slayer: no NPC named for " + key);
    const entry = at(name);
    entry.protect = [...new Set([...(entry.protect ?? []), WITCHWOOD_ICON])];
  }
  // Killerwatt.plugin: without insulated boots both its attacks reach 15, not 6.
  const { KILLERWATT_NAME, INSULATED_BOOTS_NAME } = require("../plugins/npcs/Killerwatt.plugin");
  at(KILLERWATT_NAME).protect = [...new Set([...(at(KILLERWATT_NAME).protect ?? []), INSULATED_BOOTS_NAME])];
  for (const rule of gear.needsWorn ?? []) for (const name of rule.names) at(name).harmWorn = [...rule.worn];
  for (const rule of gear.needsCarried ?? []) for (const name of rule.names) at(name).harmCarried = [...rule.carried];
  for (const name of gear.immune?.names ?? []) {
    at(name).harmWith = { weapons: [...(gear.immune.weapons ?? [])], ammo: [...(gear.immune.ammo ?? [])], spells: (gear.immune.spells ?? []).map(spellName) };
  }
  for (const finisher of finishers) for (const name of finisher.names) {
    at(name).finish = { threshold: finisher.threshold, items: names(finisher.items), consumed: names(finisher.consumed), sprays: names(finisher.sprays),
      equipped: names(finisher.equipped), weapons: names(finisher.weapons) };
  }
  return out;
}

/** The monsters a player trains its combat skills on, from the NPCs the world spawns (their combat level and hitpoints). */
function combatMethods(core) {
  const seen = new Map();
  const consider = (definition) => {
    const name = definition?.getName?.();
    const level = definition?.getCombatLevel?.() ?? 0;
    if (!name || level <= 0 || definition.isAttackable?.() !== true || seen.has(name)) return;
    const hitpoints = definition.getHitpoints?.() ?? null;
    seen.set(name, { skill: "combat", trains: ["attack", "strength", "defence", "ranged", "magic", "hitpoints"], kind: "fight", name, level: 1,
      combatLevel: level, hitpoints, xp: hitpoints ? hitpoints * 4 : null, tools: [], inputs: [], outputs: [], members: false,
      at: { locs: [], npcs: [name], option: "Attack" }, ...(needs.get(name) ? { needs: JSON.parse(JSON.stringify(needs.get(name))) } : {}) });
  };
  const needs = slayerNeeds(core);
  // The world's spawn table only (static, what a wiki lists): never a live NPC, so another player's private instance or an event
  // spawn changes nothing here.
  for (const spawn of core.NpcSpawnDefinition?.all?.() ?? []) consider(core.NpcDefinition.forId(spawn.getId()));
  return [...seen.values()];
}

/** Every method, or one skill's (`skill`), only those `level` allows (`level`), lowest level first. */
function skillMethods(core, { skill, level } = {}) {
  cached ??= build(core);
  const want = skill ? String(skill).toLowerCase() : null;
  return [...cached, ...combatMethods(core)]
    .filter((method) => (!want || method.skill === want || method.trains?.includes(want)) && (level == null || method.level == null || method.level <= level))
    .sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
}

/** The content-derived methods only (what the exporter writes); the combat ones come from the spawn table and cache at runtime (DataServer). */
const staticMethods = (core) => (cached ??= build(core));

module.exports = { staticMethods, skillMethods, slayerNeeds, SKILL_QUESTS, SMELT_QUESTS, _reset: () => { cached = null; } };
