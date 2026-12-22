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
 *   fletching    data/fletching.json               crafting    data/crafting.json (glassblowing, spinning, pottery)
 *   runecrafting Runecrafting.plugin altars()      hunter      hunter/Data.Hunter creatures
 *   farming      farming/Data.Farming CROPS        magic       the combat spells (Data.PlayerSdk)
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
 * action (`any`: any one of these names). `outputs`: item names. `at`: `{ locs, npcs, option }`: what to click, by name (find it with sdk.data.cache.objectSites or
 * sdk.data.server.npcClusters), or null when it is done from the inventory; `at.locIds`, on a stall, the loc ids that give that row (a name the
 * cache reuses elsewhere for another stall, Port Roberts' "Silver stall", is that place's own row: match sdk.data.cache.objectSites' `id`);
 * `at.watch`, on a stall, who catches a thief there: `{ owners, guards, radius, safeUnderOwner? }` (see the stall rows below);
 * `at.menu`, on a pottery row, the label its make menu shows (the wheel's "Set of cups" makes an Unfired cup; else the recipe's name).
 * `at.via`, on the essence rows, how the mine is reached: `{ npcs, option }`, a wizard's Teleport.
 * `at: { ground: true }` when the item is clicked where it lies and never goes in the inventory (bull and giant bones, buried on the ground).
 * `at.npcIds`, when only some NPCs of those names count (a pickpocket target that claims only its ids: the H.A.M. storeroom guards).
 * `at.entry`, on a rune behind Mysterious ruins, how its altar is entered: `{ locs, locIds, tile, use, wear }`, the ruins, the tile
 * beside them, a talisman used on them or a tiara worn (any one of each).
 * Where the source has no level or XP the field is null. `quests`:
 * the quests the row needs first, by name, only on a gated row: the skill's own (Herblore: Druidic Ritual, as the skill guide says) and the
 * recipe's (Herblore's Mixing.chooseRecipe: Sanfew serum needs Zogre Flesh Eaters, Extended super antifire Dragon Slayer II;
 * Shared.Fletching's recipe quest: ogre arrows need Big Chompy Bird Hunting, brutal arrows Zogre Flesh Eaters; Smelting's and Anvil's:
 * Blurite bar needs The Knight's Sword, dart tips The Tourist Trap; Lunar Diplomacy's own furnace gate: Lunar bar; a pickpocket target's, pickpocketing.json `quest`: the Digsite student, cave goblins,
 * Prifddinas elves). A recipe
 * that needs a quest only started, or a quest stage, lists the quest (done first is enough). `unlocks`: the gates that are not quests, by
 * the name TSPS's data gives them, only on a row that has one: herblore.json `unlock` (Mixing.chooseRecipe asks "herblore:unlocked":
 * "barbarian_herblore" every barbarian mix once Otto has taught them, "barbarian_herblore:started" the attack mix once he has asked for it,
 * "super_antifire" Primula in the Myths' Guild, "relicyms_balm" Sithik in Zogre Flesh Eaters) and fletching.json `unlock` (a Slayer reward,
 * "Broader Fletching"). A script that cannot tell it has one leaves the row alone.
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

function build(core) {
  const itemName = (id) => (Number.isInteger(id) && id > 0 ? core.ItemDefinition.forId(id)?.getName?.() ?? null : null);
  const named = (gameval) => itemName(core.CacheDefinitions.getObjId?.(String(gameval).toLowerCase()) ?? core.ItemIdentifiers?.[String(gameval).toUpperCase()]);
  const methods = [];
  const add = (method) => methods.push({ tools: [], inputs: [], outputs: [], at: null, members: false, ...method });

  const Woodcutting = require("../plugins/skills/Woodcutting.plugin");
  const axes = (Woodcutting.AXES_BEST_FIRST ?? []).flatMap((axe) => [axe.itemId ?? axe.id].flat()).map(itemName).filter(Boolean).reverse();
  for (const tree of Woodcutting.TREES ?? []) {
    if (!tree.objectNames?.length) continue; // a minigame's tree asked for by its own plugin
    add({ skill: "woodcutting", kind: "gather", name: tree.name, level: tree.requiredLevel ?? null, xp: tree.xpReward ?? null,
      tools: [axes], outputs: [itemName(tree.logId)].filter(Boolean),
      at: { locs: tree.objectNames, npcs: [], option: [tree.action ?? "Chop down"].flat()[0] }, members: tree.members === true });
  }

  const Mining = require("../plugins/skills/Mining.plugin");
  const pickaxes = (Mining.PICKAXES ?? []).map((pickaxe) => itemName(pickaxe.itemId ?? pickaxe.id)).filter(Boolean);
  for (const rock of Mining.ROCKS ?? []) {
    add({ skill: "mining", kind: "gather", name: rock.objectName, level: rock.level ?? null, xp: rock.xp ?? null,
      tools: [pickaxes], outputs: [itemName(rock.oreId)].filter(Boolean), at: { locs: [rock.objectName], npcs: [], option: "Mine" },
      members: rock.members === true });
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
          outputs: [itemName(fish.id)].filter(Boolean), at: { locs: [], npcs: ["Fishing spot", "Rod Fishing spot"], option, spot: options } });
      }
    }
  }

  for (const log of require("../plugins/skills/Firemaking.plugin").LIGHTABLE_LOGS ?? []) {
    add({ skill: "firemaking", kind: "use", name: itemName(log.itemId) ?? log.name, level: log.requiredLevel ?? null, xp: log.xpReward ?? null,
      tools: [[named("tinderbox")].filter(Boolean)], inputs: [{ name: itemName(log.itemId), count: 1 }], at: null });
  }

  const cooking = require("../plugins/skills/data/cooking.json");
  for (const food of cooking.cookables ?? []) {
    const raw = typeof food.raw === "number" ? itemName(food.raw) : named(food.raw);
    const cooked = typeof food.cooked === "number" ? itemName(food.cooked) : named(food.cooked);
    if (!raw || !cooked) continue;
    add({ skill: "cooking", kind: "make", name: cooked, level: food.level ?? null, xp: food.xp ?? null, inputs: [{ name: raw, count: 1 }],
      outputs: [cooked], at: { locs: food.rangeOnly ? ["Range", "Cooking range"] : ["Range", "Cooking range", "Fire"], npcs: [], use: raw },
      members: food.members === true });
  }

  const Smithing = require("../plugins/skills/smithing/Data.Smithing");
  Smithing.load?.(core);
  const furnaces = require("../plugins/skills/data/furnaces.json").names ?? ["Furnace"];
  // A smithing quest key by the name Smelting and Anvil say it with (Data.Smithing.questName: "The Knight's Sword").
  const smithQuest = (key) => (key ? [Smithing.questName?.(key) ?? key] : []);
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
        outputs: [itemName(product.itemId)].filter(Boolean), at: { locs: ["Anvil"], npcs: [], use: itemName(bar) }, members: product.members === true,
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
      inputs: (recipe.ingredients ?? []).map(([gameval, count]) => ({ name: named(gameval), count })), outputs: [named(recipe.product)], at: null,
      ...(quests.length ? { quests } : {}), ...(recipe.unlock ? { unlocks: [recipe.unlock] } : {}) });
  }

  const bones = require("../plugins/skills/data/bones.json");
  for (const bone of bones.bones ?? []) {
    if (!named(bone.obj)) continue;
    // A bone too big for the backpack (bones.json `groundOnly`: bull and giant bones) is buried where it lies, from the ground item's
    // own Bury (Prayer.plugin refuses to pick it up): `at.ground`.
    add({ skill: "prayer", kind: "use", name: named(bone.obj), level: bone.level ?? 1, xp: bone.xp ?? null, inputs: [{ name: named(bone.obj), count: 1 }],
      at: bone.groundOnly ? { ground: true } : null, option: "Bury" });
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
  // elf) are told apart by their data key, as a row's name is its identity.
  const pickpockets = require("../plugins/skills/data/pickpocketing.json").targets ?? [];
  const shared = (name) => pickpockets.filter((target) => target.name === name).length > 1;
  for (const target of pickpockets) {
    add({ skill: "thieving", kind: "gather", name: shared(target.name) ? target.key.replace(/_/g, " ") : target.name, level: target.level ?? null,
      xp: target.xp ?? null, at: { locs: [], npcs: target.npcs ?? [], option: "Pickpocket", ...(target.ids ? { npcIds: target.ids } : {}) },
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
  // owner not counted from its own tile where `safeUnderOwner`. A thief seen is attacked by a guard and the theft fails.
  const watch = (stall) => ({ owners: [...(stall.owners ?? [])], guards: [...new Set([...Stalls.WATCH.GUARDS, ...(stall.guards ?? [])])],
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
    const tools = group.tool ? [(fletching.tools?.[group.tool] ?? [group.tool]).map(named).filter(Boolean)] : [];
    add({ skill: "fletching", kind: "make", name: named(recipe.output), level: recipe.level ?? null, xp: recipe.xp ?? null, tools,
      inputs: (recipe.materials ?? []).map(([gameval, count]) => {
        // A group ("FEATHERS") is any one of its items (fletching.json alternatives).
        const any = [fletching.alternatives?.[gameval] ?? gameval].flat().map((entry) => named(entry?.item ?? entry)).filter(Boolean);
        return any.length > 1 ? { name: any[0], count, any } : { name: any[0] ?? named(gameval), count };
      }), outputs: [named(recipe.output)].filter(Boolean),
      at: null, members: recipe.members === true, ...(quests.length ? { quests } : {}), ...(recipe.unlock ? { unlocks: [recipe.unlock] } : {}) });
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

  // An altar behind Mysterious ruins (Runecrafting.plugin ruinsEntries) says how it is entered, `at.entry`: the ruins (`locs`, `locIds`), the
  // tile beside them (`tile`), a talisman used on them (`use`, any one) or a tiara worn (`wear`, any one). Kourend's Blood and Soul Altars,
  // which bind dark essence fragments and stand in the open, and the Astral altar have none.
  const Runecrafting = require("../plugins/skills/Runecrafting.plugin");
  const entries = Runecrafting.ruinsEntries?.() ?? new Map();
  const darkEssence = core.ItemIdentifiers?.DARK_ESSENCE_FRAGMENTS;
  // The Death Altar crafts only after Mourning's End Part II (Runecrafting.plugin canUseDeathAltar).
  const deathRune = core.ItemIdentifiers?.DEATH_RUNE;
  const F2P_RUNES = new Set(["Air rune", "Mind rune", "Water rune", "Earth rune", "Fire rune", "Body rune"]);
  for (const [altarId, altar] of Runecrafting.altars()) {
    const quests = altar.runeId === deathRune ? questNamesOf(["mournings_end_part_ii"]) : [];
    const essence = (altar.essence?.ids ?? []).map(itemName).filter(Boolean);
    const ruins = (altar.essence?.ids ?? []).includes(darkEssence) ? null : entries.get(altar.runeId);
    const entry = ruins ? { locs: ["Mysterious ruins"], locIds: ruins.ruinsIds, tile: ruins.outside, use: ruins.talismans.map(itemName).filter(Boolean),
      wear: ruins.tiaras.map(itemName).filter(Boolean) } : null;
    // Wiki, Runecrafting: only the air, mind, water, earth, fire and body altars are free-to-play.
    add({ skill: "runecrafting", kind: "make", name: itemName(altar.runeId), level: altar.level ?? null, xp: altar.xp ?? null,
      members: !F2P_RUNES.has(itemName(altar.runeId)),
      inputs: essence.length ? [{ name: essence[0], count: 1, any: essence }] : [], outputs: [itemName(altar.runeId)].filter(Boolean),
      ...(quests.length ? { quests } : {}),
      at: { locs: [core.ObjectDefinition?.forId?.(altarId)?.getName?.() ?? "Altar"], npcs: [], option: "Craft-rune", locId: altarId, ...(entry ? { entry } : {}) } });
  }

  const hunter = require("../plugins/skills/hunter/Data.Hunter").build(core);
  const npcName = (id) => core.NpcDefinition?.forId?.(id)?.getName?.() ?? null;
  for (const { npc, trap, level, xp, loot } of hunter.creatures ?? []) {
    add({ skill: "hunter", kind: "gather", name: npcName(npc), level, xp, tools: [[itemName(hunter.traps?.[trap]?.item)].filter(Boolean)],
      outputs: (loot ?? []).map(([id]) => itemName(id)).filter(Boolean), at: { locs: [], npcs: [npcName(npc)].filter(Boolean), trap } });
  }

  const Farming = require("../plugins/skills/farming/Data.Farming");
  for (const crop of Farming.CROPS?.values?.() ?? []) {
    add({ skill: "farming", kind: "make", name: itemName(crop.produce) ?? crop.key, level: crop.level ?? null, xp: crop.plant ?? null,
      harvestXp: crop.harvest ?? null, inputs: [{ name: itemName(crop.sapling ?? crop.seed), count: crop.seedCount ?? 1 }],
      outputs: [itemName(crop.produce)].filter(Boolean), at: { patch: crop.type } });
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
  for (const name of Data.combatSpellNames?.() ?? []) {
    const spell = Data.combatSpellObject(name);
    const level = Number(spell?.levelRequired?.());
    if (!Number.isFinite(level)) continue;
    let runes = [];
    try { runes = spell.itemsRequired?.(null) ?? []; } catch { runes = []; }
    add({ skill: "magic", kind: "cast", name, level, xp: Number(spell.baseExperience?.()) || null, inputs: runesOf(runes), at: { spell: name },
      // The spell's own flag (Iban Blast, the waves and surges; Bind, Snare and Tele Block are free: Wiki, tests/standard-binding-spells.test.cjs), and every spell of another book (Wiki: the Ancient,
      // Lunar and Arceuus spellbooks are members only), whose definitions do not set it.
      members: spell.members === true || (spell.getSpellbook?.() ?? core.MagicSpellbook?.NORMAL) !== core.MagicSpellbook?.NORMAL,
      ...gated([bookQuest(spell.getSpellbook?.())]) });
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

  // The cache's furniture table (Data.Construction: name, level, materials), as the build menu shows it.
  // A build that needs water takes a watering can, garden plants and the like in place of the saw and hammer (GardenPlants.Construction).
  const GardenPlants = require("../plugins/skills/construction/GardenPlants.Construction");
  const cans = [1, 2, 3, 4, 5, 6, 7, 8].map((charges) => named(`watering_can_${charges}`)).filter(Boolean);
  for (const furniture of require("../plugins/skills/construction/Data.Construction").CONSTRUCTION_BUILDABLES ?? []) {
    const inputs = (furniture.materials ?? []).filter((m) => Number.isInteger(m.itemId)).map((m) => ({ name: itemName(m.itemId), count: m.amount }));
    if (furniture.hidden || furniture.invalidLevels || !inputs.length || inputs.some((i) => !i.name)) continue;
    add({ skill: "construction", kind: "make", name: furniture.name, level: furniture.level ?? null, xp: furniture.experience ?? null,
      tools: [
        ...(GardenPlants.needsOnlyWater(furniture) ? [] : [[named("hammer")].filter(Boolean), [named("saw")].filter(Boolean)]),
        ...(GardenPlants.needsWater(furniture) ? [cans] : []),
      ], inputs, at: { house: true, furniture: furniture.key } });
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
