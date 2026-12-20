"use strict";

const { actionExperience, recipeOutput, recipeGranted } = require("../SkillActions");

/**
 * Combination runes: an elemental rune used on the altar of another element (Wiki: Combination rune).
 *
 * Wiki: the rune used and the altar give the rune (Air altar: water mist, earth dust, fire smoke; Water altar: air
 * mist, earth mud, fire steam; Earth altar: water mud, air dust, fire lava; Fire altar: water steam, air smoke, earth
 * lava), at Runecraft 6 mist, 10 dust, 13 mud, 15 smoke, 19 steam, 23 lava. It takes pure essence and the same
 * number of the elemental runes, and either the used rune's talisman (spent) or an active Magic Imbue (the talisman
 * is then kept); what binds in place of pure essence elsewhere (`runecrafting:essence`) does here too. Essence, runes and talisman go whether or not the runes bind; each rune binds on a 50% chance, and a
 * worn Binding necklace (16 uses, one per altar use) binds them all. A batch is refused before spending anything
 * when the bound runes cannot fit in the inventory.
 * XP an essence is each rune's own Recipe infobox on the Wiki, by altar. The Steam rune page's table says 9.3 on the
 * Water altar and its prose 9.5; the table is used.
 * rsprox 1757 (rev 227) tick 18626: an earth rune on the water altar with 6 pure essence gave 2 mud runes with the
 * game message "You partially succeed to bind the temple's power into mud runes." and the plain craft's animation 791,
 * graphic 186 and sound (synth 2710). It shows the six essence going, but NOT the talisman or the runes spent (the
 * earth count before is not in it, the talisman is not shown going): those rest on the Wiki alone. The all-bound and
 * none-bound lines and the refusals are ours: no capture has them. Preset items (Item.isPresetItem) are not counted or spent, so a loadout's copies never become
 * real runes; the stacks are taken slot by slot.
 *
 * Twisted extracts (Extracts.Runecrafting): "extracts will only be consumed for successfully created runes".
 *
 * Not done: guardian essence recipes; the Aether rune.
 * The Binding necklace's uses are kept per player (Wiki), so Check (Wiki: options "Wear, Check, Destroy", worn
 * "Check") gives the same count on any necklace, in the inventory or worn. The last use is recorded in purple,
 * "<col=7f007f>Your Binding necklace has disintegrated.</col>" (rsprox 243/922386, five of five). The Check line is
 * not in a recording or a Wiki sentence: it is the one RuneLite's item charges plugin matched in chat until it read
 * the necklace's varp instead (runelite 9729eaa495, May 2025): "You have ([0-9]+|one) charges? left before your
 * Binding necklace disintegrates."
 * Destroy uses the Wiki item page: "This will destroy your necklace along with any charges on it. Are you sure?"
 * Yes removes that necklace and restores the next one, including one already worn, to 16 uses. Dropping, selling or
 * alching does not.
 */

const Extracts = require("./Extracts.Runecrafting");

const NECKLACE_ATTRIBUTE = "runecrafting:binding-necklace";
const NECKLACE_USES = 16;
const DESTROY_QUESTION = "This will destroy your necklace along with any charges on it. Are you sure?";
const IMBUE_ATTRIBUTE = "lunar:magic-imbue-until";
const SUCCESS_CHANCE = 0.5;
const DAEYALT_XP_SCALE = 1.5;

let api, core, craftGraphic, craftAnimation, standIns;

/** altar object -> rune used -> { made, level, xp, talisman } (Wiki Recipe infoboxes). */
function buildTable() {
  const I = core.ItemIdentifiers, O = core.ObjectIdentifiers;
  const air = { rune: I.AIR_RUNE, talisman: I.AIR_TALISMAN };
  const water = { rune: I.WATER_RUNE, talisman: I.WATER_TALISMAN };
  const earth = { rune: I.EARTH_RUNE, talisman: I.EARTH_TALISMAN };
  const fire = { rune: I.FIRE_RUNE, talisman: I.FIRE_TALISMAN };
  const mist = { made: I.MIST_RUNE, name: "mist", level: 6 }, dust = { made: I.DUST_RUNE, name: "dust", level: 10 };
  const mud = { made: I.MUD_RUNE, name: "mud", level: 13 }, smoke = { made: I.SMOKE_RUNE, name: "smoke", level: 15 };
  const steam = { made: I.STEAM_RUNE, name: "steam", level: 19 }, lava = { made: I.LAVA_RUNE, name: "lava", level: 23 };
  const row = (using, rune, xp) => [using.rune, { ...rune, xp, used: using.rune, talisman: using.talisman }];
  return new Map([
    [O.ALTAR_33, new Map([row(water, mist, 8), row(earth, dust, 8.3), row(fire, smoke, 8.5)])],
    [O.ALTAR_35, new Map([row(air, mist, 8.5), row(earth, mud, 9.3), row(fire, steam, 9.3)])],
    [O.ALTAR_36, new Map([row(water, mud, 9.5), row(air, dust, 9), row(fire, lava, 10)])],
    [O.ALTAR_37, new Map([row(water, steam, 10), row(air, smoke, 9.5), row(earth, lava, 10.5)])],
  ]);
}
let TABLE;

function imbued(player) {
  const until = player.getAttribute(IMBUE_ATTRIBUTE);
  return typeof until === "number" && until > core.World.getProcessCycle();
}

/** The worn Binding necklace's slot content, or null. */
function wornNecklace(player) {
  const worn = player.getEquipment().getItems()[core.Equipment.AMULET_SLOT];
  return worn && worn.getId() === core.ItemIdentifiers.BINDING_NECKLACE ? worn : null;
}

/**
 * The inventory slots holding `id` that are real items, not a preset's copies, with how many to take from each, for
 * `amount` of them. Returns the plan or null when there are fewer.
 */
function takeable(inventory, id) {
  const slots = [];
  inventory.getItems().forEach((item, slot) => {
    if (item && item.getId() === id && item.isPresetItem?.() !== true) slots.push([slot, item.getAmount()]);
  });
  return slots;
}
const total = (slots) => slots.reduce((sum, [, amount]) => sum + amount, 0);
function takeFrom(inventory, slots, amount, refresh = true) {
  for (const [slot, have] of slots) {
    if (amount <= 0) return;
    const take = Math.min(have, amount);
    inventory.deleteAtSlot(slot, take, refresh);
    amount -= take;
  }
}

/** The ids `amount` taken from `slots` (in order) spends. */
function spent(inventory, slots, amount) {
  const ids = [];
  for (const [slot, have] of slots) {
    if (amount <= 0) break;
    const id = inventory.getItems()[slot].getId();
    if (!ids.includes(id)) ids.push(id);
    amount -= have;
  }
  return ids;
}

/** Destroy resets the shared charge store. Dropping or alching does not. */
function destroyPrompt(prompt) {
  if (prompt.item?.getId?.() !== core.ItemIdentifiers.BINDING_NECKLACE) return;
  prompt.question = DESTROY_QUESTION;
  prompt.warning = "";
}

function necklaceDestroyed({ player, itemId }) {
  if (itemId !== core.ItemIdentifiers.BINDING_NECKLACE) return;
  player.setAttribute(NECKLACE_ATTRIBUTE, undefined);
}

function useNecklace(player) {
  const left = (player.getAttribute(NECKLACE_ATTRIBUTE) ?? NECKLACE_USES) - 1;
  if (left > 0) {
    player.setAttribute(NECKLACE_ATTRIBUTE, left);
    return;
  }
  player.setAttribute(NECKLACE_ATTRIBUTE, undefined);
  const equipment = player.getEquipment();
  equipment.setItem(core.Equipment.AMULET_SLOT, new core.Item(-1, 0));
  equipment.refreshItems();
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
  // rsprox 243/922386 (5 of 5): the line is purple.
  player.sendMessage("<col=7f007f>Your Binding necklace has disintegrated.</col>");
}

/** Inventory and worn Check: the uses left, shared by every necklace (one is "one charge"). */
function checkNecklace({ player }) {
  const left = player.getAttribute(NECKLACE_ATTRIBUTE) ?? NECKLACE_USES;
  const charges = left === 1 ? "one charge" : `${left} charges`;
  player.sendMessage(`You have ${charges} left before your Binding necklace disintegrates.`);
}

/** FreeToPlay's line for a members item. */

/**
 * The recipe for the item used on the altar: the elemental rune, or its talisman. Wiki (Combination
 * rune): "Enter the altar, and use the talisman (not a tiara) on the runecraft altar."
 */
function recipeFor(objectId, itemId) {
  const altar = TABLE.get(objectId);
  if (!altar) return null;
  return altar.get(itemId) ?? [...altar.values()].find((recipe) => recipe.talisman === itemId) ?? null;
}

function recipeKey(altarId, rune) {
  return `runecrafting:combination:${altarId}:${rune.used}:${rune.made}`;
}

function collectRecipes({ recipes }) {
  for (const [altarId, runes] of TABLE) {
    for (const rune of runes.values()) {
      recipes.push({ key: recipeKey(altarId, rune), itemId: rune.made, skill: "runecrafting",
        level: rune.level, members: true, amount: 1, form: "stack" });
    }
  }
}

function combine(event) {
  const rune = !event.handled && recipeFor(event.objectId, event.itemId);
  if (!rune) return;
  event.handled = true;
  const { player } = event;
  // Combination runes are members-only; the four altars stand in free land, and the elemental rune used on them is
  // the only item the free-world item check sees (FreeToPlay), so the pure essence and the product went unchecked.
  if (!core.WorldDefinition.isMembersWorld()) {
    require("../../modes/FreeToPlay.plugin").refuseItem(player);
    return;
  }
  const I = core.ItemIdentifiers, inventory = player.getInventory();
  if (player.getSkillManager().getCurrentLevel(core.Skill.RUNECRAFTING) < rune.level) {
    player.sendMessage(`You need a Runecrafting level of at least ${rune.level} to craft this.`);
    return;
  }
  // Wiki (Daeyalt essence): daeyalt binds first, at 1.5 times the XP; pure essence takes a second use.
  // What binds in place of pure essence goes with it, after it.
  const daeyaltSlots = takeable(inventory, I.DAEYALT_ESSENCE);
  const essenceIds = daeyaltSlots.length > 0 ? [I.DAEYALT_ESSENCE]
    : [I.PURE_ESSENCE, ...standIns(player).filter((id) => id !== I.PURE_ESSENCE && id !== I.DAEYALT_ESSENCE)];
  const essenceSlots = daeyaltSlots.length > 0 ? daeyaltSlots : essenceIds.flatMap((id) => takeable(inventory, id));
  const essence = total(essenceSlots);
  if (essence <= 0) {
    player.sendMessage("You do not have any pure essence to bind.");
    return;
  }
  const useImbue = imbued(player);
  const talismanSlots = takeable(inventory, rune.talisman);
  if (!useImbue && talismanSlots.length === 0) {
    player.sendMessage("You need the talisman of the rune you are using, or Magic Imbue, to combine runes.");
    return;
  }
  const runeSlots = takeable(inventory, rune.used);
  const amount = Math.min(essence, total(runeSlots));
  if (amount <= 0) return;
  const necklace = wornNecklace(player);
  let bound = 0;
  for (let i = 0; i < amount; i++) if (necklace || Math.random() < SUCCESS_CHANCE) bound++;
  const extracts = Extracts.plan(player, rune.made, bound);
  const made = bound + extracts.runes;
  const outputId = bound > 0 ? recipeOutput(api, player, recipeKey(event.objectId, rune), rune.made, made) : rune.made;

  if (bound > 0) {
    // Check the actual rolled output after the same slot-specific debits as the real transaction.
    const preview = new core.Inventory(player).setItems(inventory.getCopiedItems());
    takeFrom(preview, essenceSlots, amount, false);
    takeFrom(preview, runeSlots, amount, false);
    if (!useImbue) takeFrom(preview, talismanSlots, 1, false);
    Extracts.take(preview, extracts);
    if (preview.getAddableAmount(new core.Item(outputId, made)) < made) {
      inventory.full();
      return;
    }
  }

  const spentIds = spent(inventory, essenceSlots, amount);
  takeFrom(inventory, essenceSlots, amount);
  takeFrom(inventory, runeSlots, amount);
  if (!useImbue) takeFrom(inventory, talismanSlots, 1);
  Extracts.take(inventory, extracts, true);
  if (bound > 0) inventory.addItem(new core.Item(outputId, made));

  player.performGraphic(craftGraphic);
  player.performAnimation(craftAnimation);
  core.Sounds.sendSound(player, core.Sound.CRAFT_RUNES);
  if (outputId !== rune.made) recipeGranted(api, player, recipeKey(event.objectId, rune), rune.made, outputId, made);
  else if (bound === amount) player.sendMessage(`You succeed in binding the temple's power into ${rune.name} runes.`);
  else if (bound > 0) player.sendMessage(`You partially succeed to bind the temple's power into ${rune.name} runes.`);
  else player.sendMessage(`You fail to bind the temple's power into ${rune.name} runes.`);
  if (bound > 0) {
    const xp = bound * rune.xp * (daeyaltSlots.length > 0 ? DAEYALT_XP_SCALE : 1);
    player.getSkillManager().addExperiences(core.Skill.RUNECRAFTING, actionExperience(api, player, "RUNECRAFTING", rune.made, xp));
  }
  if (necklace) useNecklace(player);
  // Nothing here says the Rift guardian or a league relic apply to combination runes: amountPerEssence 0 keeps the
  // relic's extra runes off, and no guardian colour matches. The diary hooks read runeAmount.
  if (bound > 0) api.emitCustomEvent("runecrafting:success", {
    player, skill: core.Skill.RUNECRAFTING, rolls: amount, amountPerEssence: 0, runeId: rune.made, runeAmount: made, extractRunes: extracts.runes,
    objectId: event.objectId, altarId: event.objectId, essenceIds: spentIds, combination: true,
    ...(outputId !== rune.made ? { outputItemId: outputId } : {}),
  });
}

/** `essence.standIns(player)`: what binds in place of pure essence (Runecrafting's `runecrafting:essence`). */
function attach(pluginApi, essence) {
  api = pluginApi; core = api.core; standIns = essence.standIns;
  craftGraphic = new core.Graphic(186, 0, 92);
  craftAnimation = new core.Animation(791);
  TABLE = buildTable();
  api.persistAttribute(NECKLACE_ATTRIBUTE);
  api.onItemOnObject(combine, { noted: false });
  api.onCustomEvent("skilling:recipe-catalog", collectRecipes);
  api.onCustomEvent("destroy-item:prompt", destroyPrompt);
  api.onCustomEvent("destroy-item:destroyed", necklaceDestroyed);
  api.onItemAction("Binding necklace", { Check: checkNecklace });
}

module.exports = { attach, NECKLACE_USES };
