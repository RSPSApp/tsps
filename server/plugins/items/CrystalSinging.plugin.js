"use strict";

/**
 * Crystal singing at the singing bowls of Prifddinas, Brimstail's cave and the Tree Gnome Village dungeon (issue 3776; docs/crystal-singing.md).
 *
 * Sing-crystal, or a seed (or the crystal key) used on the bowl, opens the make menu for the recipes
 * the player has the materials for. Singing takes the materials at once, plays animation 'prif_crystal_singing'
 * and sound 8, awards Smithing and Crafting XP equally, and five ticks later says the song message
 * (rsprox captures 1134, 1159 and 1162; no materials is the captured statement, captures 310 and 819).
 *
 * Every recipe's materials, shards, levels and XP are the rsprox captures' or the Wiki's
 * (Crystal_Singing_Recipes, the product pages); `source` on each row says which.
 *
 * Crystal armour is sung here too: choosing a piece first shows its warning beside an armour seed and
 * asks "Are you sure you wish to proceed?" (Yes. / Yes, and don't ask again. / No.); the second
 * answer skips both from then on. The song message is an item box of the product.
 *
 * The celestial signet keeps its own menu at the bowl (CelestialRing.ShootingStars.js), which also adds it to what
 * a singer offers ("crystal-singing:singer-choices" { player, singer, rows }); the enhanced crystal key
 * joins this menu from KeyChests' data.
 *
 * In crystalsinging/: a Blade of Saeldor or Bow of Faerdhinen corrupted or reverted here (Weapons), and
 * Conwenna and Reese, who sing the same menu for a fee (Singers).
 */
const Weapons = require("./crystalsinging/Weapons.CrystalSinging");
const Singers = require("./crystalsinging/Singers.CrystalSinging");

const SONG_OF_THE_ELVES = "song_of_the_elves";
const SINGING_SOUND = 8;
const SING_ATTRIBUTE = "crystal-singing:singing";
const NO_MATERIALS = "You do not have all of the required materials and requirements to make anything.";
const LEVEL_TOO_LOW = "You need to be at least level {level} Crafting and Smithing to create anything through crystal singing.";
const SONG = "With the help of the crystal bowl, you sing a beautiful<br>song and shape the crystals.";
const PROCEED = "Are you sure you wish to proceed?";
const SINGER_ASKS = "What would you like me to craft for you?";
/** Saved: the player chose "Yes, and don't ask again." at a crystal armour warning. */
const SKIP_WARNING_ATTRIBUTE = "crystal-singing:skip-armour-warning";
const SHARD_NAME = "CRYSTAL_SHARD";

/**
 * The bowls, each with the player's animation and the ticks until the song message: Prifddinas' (capture 819; both are this loc),
 * Brimstail's (rsprox 230/310 ticks 1769-1779) and the Tree Gnome Village dungeon's (rsprox 226/1694 ticks 3027-3032, the crystal
 * chime, which is PathOfGlouphrie's). `questSeed`: Sing-crystal is the quest's while the player holds it. The Gauntlet's has its own plugin.
 */
const PRIFDDINAS = { loc: "prif_singing_bowl", sequence: "prif_crystal_singing", ticks: 5 };
const BOWLS = [PRIFDDINAS, { loc: "eyeglo_singing_bowl", sequence: "eyeglo_singing_bowl_human", ticks: 6 },
  { loc: "pog_singing_bowl", sequence: "prif_crystal_singing", ticks: 5, questSeed: "CRYSTAL_CHIME_SEED" }];
/** player -> the bowl their menu was opened at */
const singingAt = new WeakMap();

/** The Crystal Singing Recipes book (loc 37344, Read). Interface 'prif_recipes' (181) lays out and fills every entry itself (onLoad cs2 2924). */
const RECIPES_BOOK = "Crystal Singing Recipes";
const RECIPES_INTERFACE = 181;
/** Locs 35978 and 36075 share the name and belong to the Gauntlet (Prep.Gauntlet.js), so the hook is keyed by name but only takes this one. */
const RECIPES_LOC = 37344;

/**
 * item names are ItemIdentifiers keys. `quest` recipes also need Song of the Elves (Wiki: crystal
 * equipment pages), `diary` ones the Hard Western Provinces Diary. The elves don't sing `bowl` ones. `source`: capture ids where one shows the whole song, else the Wiki page.
 */
const RECIPES = [
  { product: "CRYSTAL_HELM", needs: [["CRYSTAL_ARMOUR_SEED", 1]], shards: 50, level: 70, xp: 2500, quest: true, source: "capture 1159; Wiki Crystal_helm",
    warning: "This will consume your armour seed as well as your<br>crystal shards. Reverting the helmet will not give you<br>any crystal shards back." },
  { product: "CRYSTAL_BODY", needs: [["CRYSTAL_ARMOUR_SEED", 3]], shards: 150, level: 74, xp: 7500, quest: true, source: "capture 1159; Wiki Crystal_body",
    warning: "This will consume three of your armour seeds as well<br>as your crystal shards. Reverting the chestplate will not<br>give you any crystal shards back." },
  { product: "CRYSTAL_LEGS", needs: [["CRYSTAL_ARMOUR_SEED", 2]], shards: 100, level: 72, xp: 5000, quest: true, source: "capture 1159; Wiki Crystal_legs",
    warning: "This will consume two of your armour seeds as well as<br>your crystal shards. Reverting the platelegs will not give<br>you any crystal shards back." },
  { product: "ETERNAL_TELEPORT_CRYSTAL", needs: [["ENHANCED_CRYSTAL_TELEPORT_SEED", 1]], shards: 100, level: 80, xp: 5000, source: "capture 312; Wiki Eternal_teleport_crystal" },
  { product: "BLADE_OF_SAELDOR", needs: [["ENHANCED_CRYSTAL_WEAPON_SEED", 1]], shards: 100, level: 82, xp: 5000, quest: true, source: "capture 1159; Wiki Blade_of_Saeldor" },
  { product: "BOW_OF_FAERDHINEN", needs: [["ENHANCED_CRYSTAL_WEAPON_SEED", 1]], shards: 100, level: 82, xp: 5000, quest: true, source: "capture 1159; Wiki Bow_of_Faerdhinen" },
  { product: "CRYSTAL_BOW_3", needs: [["CRYSTAL_WEAPON_SEED", 1]], shards: 40, level: 78, xp: 2000, quest: true, source: "captures 819, 1134; Wiki Crystal_bow" },
  { product: "CRYSTAL_HALBERD_3", needs: [["CRYSTAL_WEAPON_SEED", 1]], shards: 40, level: 78, xp: 2000, quest: true, diary: true, source: "cache prif_recipes (cs2 2924); Wiki Crystal_halberd, Crystal_singing" },
  { product: "CRYSTAL_SHIELD_3", needs: [["CRYSTAL_WEAPON_SEED", 1]], shards: 40, level: 78, xp: 2000, quest: true, source: "capture 1162; Wiki Crystal_shield" },
  { product: "CRYSTAL_AXE", needs: [["CRYSTAL_TOOL_SEED", 1], ["DRAGON_AXE", 1]], shards: 120, level: 76, xp: 6000, quest: true, source: "Wiki Crystal_axe" },
  { product: "CRYSTAL_PICKAXE", needs: [["CRYSTAL_TOOL_SEED", 1], ["DRAGON_PICKAXE", 1]], shards: 120, level: 76, xp: 6000, quest: true, source: "Wiki Crystal_pickaxe" },
  { product: "CRYSTAL_HARPOON", needs: [["CRYSTAL_TOOL_SEED", 1], ["DRAGON_HARPOON", 1]], shards: 120, level: 76, xp: 6000, quest: true, source: "Wiki Crystal_harpoon" },
  { product: "CRYSTAL_FELLING_AXE", needs: [["CRYSTAL_TOOL_SEED", 1], ["DRAGON_FELLING_AXE", 1]], shards: 120, level: 76, xp: 6000, quest: true, source: "Wiki Crystal_felling_axe, Crystal_singing" },
  { product: "CRYSTAL_SAW", needs: [["CRYSTAL_SAW_SEED", 1]], shards: 0, level: 1, xp: 0, bowl: true, source: "capture 310; Wiki Crystal_saw" },
];

let core = null;
let api = null;
let recipes = null;

/** The recipes with their item names resolved to ids, and the enhanced crystal key from KeyChests' data. */
function resolve() {
  if (recipes) return recipes;
  const ids = core.ItemIdentifiers;
  const shard = ids[SHARD_NAME];
  recipes = RECIPES.map((row) => ({
    ...row,
    productId: ids[row.product],
    needs: [...row.needs.map(([name, amount]) => ({ itemId: ids[name], amount })), ...(row.shards ? [{ itemId: shard, amount: row.shards }] : [])],
  }));
  const key = require("../objects/keychests/Data.KeyChests").get().enhancedKey;
  recipes.push({ product: "ENHANCED_CRYSTAL_KEY", productId: key.productId, needs: key.needs, level: key.level, xp: key.xp, quest: false, source: "key-chests.json" });
  return recipes;
}

/** The Hard Western Provinces Diary, which the crystal halberd recipe needs (Wiki: Crystal_halberd). */
function westernHardDiaryComplete(player) {
  const request = { player, diary: "western", tier: "hard", complete: null };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function songOfTheElvesComplete(player) {
  const request = { player, key: SONG_OF_THE_ELVES, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), new EndDialogue(1)));
}

/** The materials for one, a singer's fee in shards included. */
function needsOf(recipe, singer) {
  if (!singer) return recipe.needs;
  return recipe.needs.map((need) => (need.itemId === core.ItemIdentifiers[SHARD_NAME]
    ? { ...need, amount: need.amount * (1 + singer.fee) } : need));
}

/** How many of the recipe the player's inventory makes (0 when a requirement beyond materials is missing). */
function maxMade(player, recipe, singer = null) {
  if (recipe.bowl && singer) return 0;
  if (recipe.quest && !songOfTheElvesComplete(player)) return 0;
  if (recipe.diary && !westernHardDiaryComplete(player)) return 0;
  const inventory = player.getInventory();
  return Math.min(...needsOf(recipe, singer).map(({ itemId, amount }) => Math.floor(inventory.getAmount(itemId) / amount)));
}

/** A singer sings for anyone; at the bowl the player needs both levels (boosts count, Wiki). */
function meetsLevel(player, { level }, singer = null) {
  if (singer) return true;
  const skills = player.getSkillManager();
  return [core.Skill.SMITHING, core.Skill.CRAFTING].every((skill) => skills.getCurrentLevel(skill) >= level);
}

/** What can be sung from the inventory now: { productId, level, max, start(amount) }, in the menu's order. */
function choices(player, only, item, singer) {
  const sung = resolve().filter((recipe) => !only || recipe.needs.some((need) => need.itemId === only))
    .map((recipe) => ({ productId: recipe.productId, level: recipe.level, max: maxMade(player, recipe, singer),
      start: (amount) => choose(player, recipe.productId, amount, singer) }))
    .filter(({ max }) => max > 0);
  const others = { player, singer, rows: [] };
  if (singer) api.emitCustomEvent("crystal-singing:singer-choices", others);
  sung.push(...others.rows.map((row) => ({ productId: row.productId, level: row.level, max: 1, start: () => chooseOther(player, row, singer) })));
  if (!songOfTheElvesComplete(player)) return sung;
  // Last, as recorded (rsprox.net 1159: "Crystal helm", "Crystal legs", "Blade of saeldor (c)", "Bow of faerdhinen (c)").
  const weapons = Weapons.rows(player, only ? item : null, singer?.fee ?? 0)
    .map((row) => ({ productId: row.productId, level: Weapons.LEVEL, max: 1, start: () => chooseWeapon(player, row, singer) }));
  return [...sung, ...weapons];
}

/**
 * The make menu. `only`: the item used on the bowl (`item` its copy), which lists what it goes into; omitted for
 * Sing-crystal. `singer`: Conwenna or Reese singing for the player { name, npcId, fee, asked }.
 */
function open(player, only, singer = null, item = null) {
  if (player.getAttribute(SING_ATTRIBUTE)) return;
  const makeable = choices(player, only, item, singer);
  if (makeable.length === 0) return refuse(player, NO_MATERIALS, singer);
  const ready = makeable.filter((choice) => meetsLevel(player, choice, singer));
  if (ready.length === 0) return refuse(player, tooLow(Math.min(...makeable.map(({ level }) => level))), singer);
  const title = ready.length === 1 ? "How many would you like to make?" : "What would you like to make?";
  const show = () => player.getPacketSender().sendCreationMenu(new core.CreationMenu(title, ready.map(({ productId }) => productId), {
    execute: (itemId, amount) => ready.find(({ productId }) => productId === itemId)?.start(amount),
  }, { maxAmount: Math.max(...ready.map(({ max }) => max)) }));
  if (!singer) return show();
  play(player, (at) => [...asked(at, singer), new core.NpcDialogue(at(), singer.npcId, SINGER_ASKS), new core.ActionDialogue(at(), { execute: show })]);
}

const tooLow = (level) => LEVEL_TOO_LOW.replace("{level}", level);

/** The song `make` was asked for after a box or a question. If the materials or a boost went meanwhile, it says so (ours). */
function answered(player, level, singer, make) {
  if (make() || player.getAttribute(SING_ATTRIBUTE)) return;
  refuse(player, meetsLevel(player, { level }, singer) ? NO_MATERIALS : tooLow(level), singer && { ...singer, asked: null });
}

/** Plays the dialogues `build` returns; `at()` numbers them. */
function play(player, build) {
  let index = 0;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(...build(() => index++)));
}

/** What the player chose in the singer's talk, said first; nothing for her Sing option. */
const asked = (at, singer) => (singer.asked ? [new core.PlayerDialogue(at(), singer.asked)] : []);

function refuse(player, text, singer) {
  if (!singer) return statement(player, text);
  play(player, (at) => [...asked(at, singer), new core.NpcDialogue(at(), singer.npcId, text)]);
}

/** A recipe with a warning shows it and asks to proceed first, unless the player said not to ask again. */
function choose(player, productId, amount, singer = null) {
  const recipe = resolve().find((candidate) => candidate.productId === productId);
  const warned = !recipe?.warning || player.getAttribute(SKIP_WARNING_ATTRIBUTE) === true;
  const go = () => answered(player, recipe.level, singer, () => sing(player, productId, amount, singer));
  if (warned && !singer) return sing(player, productId, amount);
  const { ItemStatementDialogue, ActionDialogue, PlayerDialogue } = core;
  play(player, (at) => [
    ...(singer ? [new PlayerDialogue(at(), Singers.said(calledProduct(productId)))] : []),
    ...(warned ? [new ActionDialogue(at(), { execute: go })] : [
      new ItemStatementDialogue(at(), recipe.needs[0].itemId, recipe.warning),
      new ActionDialogue(at(), { execute: () => api.sendMultiChatboxPrompt(player, PROCEED,
        "Yes.", go,
        "Yes, and don't ask again.", () => {
          player.setAttribute(SKIP_WARNING_ATTRIBUTE, true);
          go();
        },
        "No.", () => {}) }),
    ]),
  ]);
  return true;
}

const calledProduct = (productId) => Singers.called(core.ItemDefinition.forId(productId).getName());

/** Corrupting tells its price and asks first; reverting doesn't ask (Wiki). */
function chooseWeapon(player, row, singer) {
  const go = () => answered(player, Weapons.LEVEL, singer, () => singWeapon(player, row, singer));
  if (Weapons.isCorruption(row)) {
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(...Weapons.confirmDialogues(api, player, row, singer?.fee ?? 0, go)));
    return true;
  }
  if (!singer) return singWeapon(player, row);
  play(player, (at) => [new core.PlayerDialogue(at(), Singers.said(calledProduct(row.productId))), new core.ActionDialogue(at(), { execute: go })]);
  return true;
}

/** Another plugin's row { productId, level, make }: `make()` takes the materials and gives the product, or answers false. */
function chooseOther(player, row, singer) {
  const go = () => answered(player, row.level, singer, () => {
    if (!row.make()) return false;
    thank(player, row.productId, singer, singerSong(singer, row.productId));
    return true;
  });
  play(player, (at) => [new core.PlayerDialogue(at(), Singers.said(calledProduct(row.productId))), new core.ActionDialogue(at(), { execute: go })]);
}

function songBox(player, productId, text = SONG) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, productId, text)));
}

/**
 * The player's own song: the bowl's animation and sound now, its box a few ticks later, and no other song until then.
 * `crystal-singing:song` { player, loc, end }: a plugin with a scene for the bowl `loc` starts it and sets `end`, called as the
 * box is due; no box opens if it answers false.
 */
function perform(player, productId, text) {
  const bowl = singingAt.get(player) ?? PRIFDDINAS;
  const sequence = core.CacheDefinitions?.getSeqId?.(bowl.sequence);
  if (sequence != null) player.performAnimation(new core.Animation(sequence));
  const song = { player, loc: bowl.loc, end: null };
  api.emitCustomEvent("crystal-singing:song", song);
  player.getPacketSender().sendSound(SINGING_SOUND, 1, 0);
  player.setAttribute(SING_ATTRIBUTE, true);
  core.TaskManager.submit(new (class SongTask extends core.Task {
    constructor() { super(bowl.ticks, player, false); }
    execute() {
      this.stop();
      player.setAttribute(SING_ATTRIBUTE, false);
      if (song.end?.() === false) return;
      songBox(player, productId, text);
    }
  })());
}

/** A singer's song: her box at once, and the player's thanks (Transcript:Conwenna). */
function thank(player, productId, singer, text) {
  play(player, (at) => [new core.ItemStatementDialogue(at(), productId, text), new core.PlayerDialogue(at(), "Thank you!")]);
}

const singerSong = (singer, productId) =>
  `${singer.name} sings a beautiful song, transforming the crystals and creating ${calledProduct(productId)}.`;

/** Takes the materials and gives the products at once, then the song message. */
function sing(player, productId, amount, singer = null) {
  const recipe = resolve().find((candidate) => candidate.productId === productId);
  if (!recipe || player.getAttribute(SING_ATTRIBUTE)) return false;
  const made = Math.min(Math.max(1, Math.floor(Number(amount) || 1)), maxMade(player, recipe, singer));
  if (made <= 0 || !meetsLevel(player, recipe, singer)) return false;
  const inventory = player.getInventory();
  for (const { itemId, amount: need } of needsOf(recipe, singer)) inventory.delete(itemId, need * made);
  for (let index = 0; index < made; index++) inventory.adds(productId, 1);
  inventory.refreshItems();
  // `crystal-singing:sung` { player, itemId, amount }: what was sung, for the leagues' tasks. An elf's song counts too (rsprox.net
  // 1104: "Craft an Eternal Teleport Crystal"; Wiki, Raging Echoes League/Tasks: paying Reese or Conwenna, for armour as well).
  // Not "skills:produced", which production relics would double.
  api.emitCustomEvent("crystal-singing:sung", { player, itemId: productId, amount: made });
  if (recipe.product === "CRYSTAL_SAW") api.emitCustomEvent("crystal-saw:made", { player });
  if (singer) {
    thank(player, productId, singer, singerSong(singer, productId));
    return true;
  }
  perform(player, productId, SONG);
  if (!recipe.xp) return true;
  const skills = player.getSkillManager();
  skills.addExperiences(core.Skill.SMITHING, recipe.xp * made);
  skills.addExperiences(core.Skill.CRAFTING, recipe.xp * made);
  return true;
}

/** Corrupts or reverts the weapon, for no experience (Wiki), then the song message. */
function singWeapon(player, row, singer) {
  if (player.getAttribute(SING_ATTRIBUTE) || !meetsLevel(player, { level: Weapons.LEVEL }, singer)) return false;
  if (!Weapons.make(player, row, singer?.fee ?? 0)) return false;
  const dark = Weapons.isCorruption(row);
  if (singer) thank(player, row.productId, singer, dark ? `${singer.name} sings a dark song which corrupts the crystals.` : singerSong(singer, row.productId));
  else perform(player, row.productId, dark ? Weapons.DARK_SONG : SONG);
  return true;
}

function readRecipes({ player, objectId }) {
  if (objectId !== RECIPES_LOC) return false;
  player.getPacketSender().sendInterface(RECIPES_INTERFACE);
}

const bowlOf = (objectId) => BOWLS.find(({ loc }) => objectId === core.CacheDefinitions.getLocId(loc));

/** Whether `objectId` is one of the bowls, which the player's song is then sung at. */
function atBowl(player, objectId) {
  const bowl = bowlOf(objectId);
  if (bowl) singingAt.set(player, bowl);
  return bowl !== undefined;
}

function singCrystal({ player, objectId }) {
  const seed = bowlOf(objectId)?.questSeed;
  if (seed && player.getInventory().getAmount(core.ItemIdentifiers[seed]) > 0) return false;
  if (!atBowl(player, objectId)) return false;
  open(player);
}

/** An input item used on the bowl opens the menu of what it goes into. */
function useOnBowl({ player, itemId, item, objectId }) {
  if (!atBowl(player, objectId)) return false;
  open(player, itemId, null, item);
}

/** The names of every item the recipes use, and the saw, which gets the no-materials box (310, tick 1484), for hooking item-on-bowl. */
function inputNames() {
  const ids = new Set([core.CacheDefinitions.getObjId("crystal_key"), core.ItemIdentifiers.CRYSTAL_SAW]);
  for (const row of RECIPES) for (const [name] of row.needs) ids.add(core.ItemIdentifiers[name]);
  return [...new Set([...[...ids].map((id) => core.ItemDefinition.forId(id).getName()), ...Weapons.inputNames()])];
}

function bind(pluginApi) {
  api = pluginApi;
  core = api.core;
  recipes = null;
  Weapons.bind(api);
  Singers.bind(api, open);
}

module.exports = {
  name: "CrystalSinging",
  description: "Crystal singing at the singing bowls of Prifddinas, Brimstail's cave and the Tree Gnome Village dungeon: turns crystal seeds and shards into crystal armour, tools, weapons and teleport crystals for Smithing and Crafting XP, and corrupts or reverts the Blade of Saeldor and Bow of Faerdhinen. Conwenna and Reese sing for half the shards again.",
  members: true,
  register(pluginApi) {
    bind(pluginApi);
    pluginApi.persistAttribute?.(SKIP_WARNING_ATTRIBUTE, false);
    Singers.attach(pluginApi);
    api.onObjectInteraction("Singing bowl", { "Sing-crystal": singCrystal });
    api.onObjectInteraction(RECIPES_BOOK, { Read: readRecipes });
    for (const name of inputNames()) api.onItemOnObject(name, "Singing bowl", useOnBowl, { noted: false });
  },
  _test: { RECIPES, resolve, open, sing, choose, SKIP_WARNING_ATTRIBUTE, singCrystal, useOnBowl, readRecipes, maxMade, meetsLevel, inputNames, attach: bind, NO_MATERIALS, SONG },
};
