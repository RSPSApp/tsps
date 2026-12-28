"use strict";

const { actionExperience, recipeOutput, recipeGranted } = require("../SkillActions");

/**
 * Combination runes: an elemental rune used on the altar of another element (Wiki: Combination rune), and soul runes on
 * the Cosmic Altar for aether runes.
 *
 * Wiki: the rune used and the altar give the rune (Air altar: water mist, earth dust, fire smoke; Water altar: air
 * mist, earth mud, fire steam; Earth altar: water mud, air dust, fire lava; Fire altar: water steam, air smoke, earth
 * lava), at Runecraft 6 mist, 10 dust, 13 mud, 15 smoke, 19 steam, 23 lava. It takes pure essence and the same
 * number of the elemental runes, and either the used rune's talisman (spent) or an active Magic Imbue (the talisman
 * is then kept); what binds in place of pure essence elsewhere (`runecrafting:essence`) does here too. Essence, runes and
 * talisman go whether or not the runes bind; each rune binds on a 50% chance, and a worn Binding necklace (16 uses, one
 * per altar use) binds them all. A batch is refused before spending anything when the bound runes fit neither in the
 * inventory nor, with Rune-picking on, in a rune pouch that holds them. The Raiments of the Eye and the abyssal lantern
 * add runes to those that bind (Wiki: Money making guide/Crafting steam runes counts 60% and 10%).
 * XP an essence is each rune's own Recipe infobox on the Wiki, by altar. The Steam rune page's table says 9.3 on the
 * Water altar and its prose 9.5; the table is used.
 * rsprox 1757 (rev 227) tick 18626: an earth rune on the water altar with 6 pure essence gave 2 mud runes with the
 * game message "You partially succeed to bind the temple's power into mud runes." and the plain craft's animation 791,
 * graphic 186 and sound (synth 2710). It shows the six essence going, but NOT the talisman or the runes spent (the
 * earth count before is not in it, the talisman is not shown going): those rest on the Wiki alone. The lines are the
 * newer recordings', which name the rune as the item is: "You bind the temple's power into Lava rune." (772 times on
 * rsprox.com; 6716ae588f4c4d748f0df3d763c3df09 tick 1665, rev 243) and "You partially succeed to bind the temple's power
 * into Lava rune." (the same recording, tick 1673). The none-bound line and the refusals are ours: we found none recorded.
 *
 * Extracts (Extracts.Runecrafting): "extracts will only be consumed for successfully created runes".
 *
 * Aether runes (Wiki: Aether rune): soul runes used on the Cosmic Altar at level 90, for 20 experience a rune that binds.
 * There is no soul talisman, so Magic Imbue is required. Every rune made takes an aether catalyst, the raiments', the
 * lantern's and a scarred extract's 60 as well (Wiki: 61 catalysts for the 61 runes of one extract), and a rune that does
 * not bind takes none. Ours: a use binds no more essence than there are catalysts; what is left goes to the bonus runes
 * first and then to whole extracts; and the catalyst used on the Cosmic Altar crafts as the soul runes do (the Wiki names
 * the soul runes; the Kourend altar's line for a catalyst sends the player "some place a bit more out there"). No
 * recording on either rsprox site shows an aether rune crafted.
 *
 * Guardian essence (Wiki: Guardians of the Rift, Combination runes) binds the same way, "the same as if the player had used
 * the same amount of rune essence or pure essence", with a guardian stone for each that binds
 * (`runecrafting:minigame-essence`; Altars.GuardiansOfTheRift).
 *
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
const Lantern = require("./Lantern.Runecrafting");
const { craftMultiplier, takeable, total, takeFrom, spent, essence: essenceOf, DAEYALT_XP_SCALE } = require("./Shared.Runecrafting");
const Raiments = require("./Raiments.Runecrafting");

const NECKLACE_ATTRIBUTE = "runecrafting:binding-necklace";
const NECKLACE_USES = 16;
const DESTROY_QUESTION = "This will destroy your necklace along with any charges on it. Are you sure?";
const IMBUE_ATTRIBUTE = "lunar:magic-imbue-until";
const SUCCESS_CHANCE = 0.5;
/** Kourend's Soul Altar answers what aether runes are made from (Wiki: Aether rune, Trivia). */
const SOUL_ALTAR_LINES = {
  "Cosmic rune": "There is a faint resonance, but nothing interesting happens.",
  "Aether catalyst": "The catalyst doesn't react. Maybe it needs some place a bit more out there...",
};

let api, core, craftGraphic, craftAnimation, standIns;

/** altar object -> rune used -> { made, level, xp, talisman, catalyst } (Wiki Recipe infoboxes). */
function buildTable() {
  const I = core.ItemIdentifiers, O = core.ObjectIdentifiers;
  const air = { rune: I.AIR_RUNE, talisman: I.AIR_TALISMAN };
  const water = { rune: I.WATER_RUNE, talisman: I.WATER_TALISMAN };
  const earth = { rune: I.EARTH_RUNE, talisman: I.EARTH_TALISMAN };
  const fire = { rune: I.FIRE_RUNE, talisman: I.FIRE_TALISMAN };
  const mist = { made: I.MIST_RUNE, name: "mist", level: 6 }, dust = { made: I.DUST_RUNE, name: "dust", level: 10 };
  const mud = { made: I.MUD_RUNE, name: "mud", level: 13 }, smoke = { made: I.SMOKE_RUNE, name: "smoke", level: 15 };
  const steam = { made: I.STEAM_RUNE, name: "steam", level: 19 }, lava = { made: I.LAVA_RUNE, name: "lava", level: 23 };
  const soul = { rune: I.SOUL_RUNE, talisman: null };
  const aether = { made: I.AETHER_RUNE, name: "aether", level: 90, catalyst: I.AETHER_CATALYST };
  const row = (using, rune, xp) => [using.rune, { ...rune, xp, used: using.rune, talisman: using.talisman }];
  return new Map([
    [O.ALTAR_33, new Map([row(water, mist, 8), row(earth, dust, 8.3), row(fire, smoke, 8.5)])],
    [O.ALTAR_35, new Map([row(air, mist, 8.5), row(earth, mud, 9.3), row(fire, steam, 9.3)])],
    [O.ALTAR_36, new Map([row(water, mud, 9.5), row(air, dust, 9), row(fire, lava, 10)])],
    [O.ALTAR_37, new Map([row(water, steam, 10), row(air, smoke, 9.5), row(earth, lava, 10.5)])],
    [O.ALTAR_39, new Map([row(soul, aether, 20)])],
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

/**
 * The recipe for the item used on the altar: the elemental rune, or its talisman. Wiki (Combination
 * rune): "Enter the altar, and use the talisman (not a tiara) on the runecraft altar." An aether rune's catalyst too.
 */
function recipeFor(objectId, itemId) {
  const altar = TABLE.get(objectId);
  if (!altar) return null;
  return altar.get(itemId) ?? [...altar.values()].find((recipe) => recipe.talisman === itemId || recipe.catalyst === itemId) ?? null;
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

const nameOf = (itemId) => core.ItemDefinition.forId(itemId).getName();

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
  const inventory = player.getInventory();
  if (player.getSkillManager().getCurrentLevel(core.Skill.RUNECRAFTING) < rune.level) {
    player.sendMessage(`You need a Runecrafting level of at least ${rune.level} to craft this.`);
    return;
  }
  const { slots: essenceSlots, daeyalt, stone } = essenceOf(api, player, event.objectId, standIns(player));
  if (essenceSlots.length === 0) {
    player.sendMessage("You do not have any pure essence to bind.");
    return;
  }
  const useImbue = imbued(player);
  const talismanSlots = takeable(inventory, rune.talisman);
  if (!useImbue && talismanSlots.length === 0) {
    player.sendMessage(rune.talisman ? "You need the talisman of the rune you are using, or Magic Imbue, to combine runes."
      : "You need the Magic Imbue spell to combine these runes.");
    return;
  }
  const runeSlots = takeable(inventory, rune.used);
  const catalystSlots = rune.catalyst ? takeable(inventory, rune.catalyst) : null;
  const missing = runeSlots.length === 0 ? rune.used : catalystSlots?.length === 0 ? rune.catalyst : null;
  if (missing) {
    player.sendMessage(`You do not have any ${nameOf(missing).toLowerCase()}s to bind.`);
    return;
  }
  const catalysts = catalystSlots ? total(catalystSlots) : Infinity;
  const amount = Math.min(total(essenceSlots), total(runeSlots), catalysts);
  const necklace = wornNecklace(player);
  let bound = 0;
  for (let i = 0; i < amount; i++) if (necklace || Math.random() < SUCCESS_CHANCE) bound++;
  // "runecrafting:rune-multiplier" (a Deadman charm): the bound runes, not the extracts'; 1 with no listener.
  const base = Math.min(bound * craftMultiplier(api, player, rune.made, event.objectId), catalysts);
  const lantern = Lantern.roll(player, rune.made, base);
  const bonus = Raiments.bonusRunes(player, base) + lantern.amount;
  const bonusRunes = Math.min(bonus, catalysts - base);
  const extracts = Extracts.plan(player, rune.made, bound, catalysts - base - bonusRunes);
  const made = base + bonusRunes + extracts.runes;
  const outputId = bound > 0 ? recipeOutput(api, player, recipeKey(event.objectId, rune), rune.made, made) : rune.made;
  const pouch = { player, itemId: outputId, amount: made, stored: 0, runePicking: true };

  if (bound > 0) {
    // Check the actual rolled output after the same slot-specific debits as the real transaction.
    const preview = new core.Inventory(player).setItems(inventory.getCopiedItems());
    takeFrom(preview, essenceSlots, amount, false);
    takeFrom(preview, runeSlots, amount, false);
    if (!useImbue) takeFrom(preview, talismanSlots, 1, false);
    if (catalystSlots) takeFrom(preview, catalystSlots, made, false);
    Extracts.take(preview, extracts);
    const newStacks = [outputId, stone].filter((id) => id && !preview.contains(id)).length;
    if (preview.getAddableAmount(new core.Item(outputId, made)) < made || preview.getFreeSlots() < newStacks) {
      // Wiki, Rune pouch: with Rune-picking on, crafted runes go directly into a pouch that holds them. Then only the stone
      // needs a slot.
      const roomForStone = !stone || preview.contains(stone) || preview.getFreeSlots() > 0;
      if (!preview.contains(outputId) && roomForStone) api.emitCustomEvent("rune-pouch:gather", pouch);
      if (!pouch.stored) {
        inventory.full();
        return;
      }
    }
  }

  const spentIds = spent(inventory, essenceSlots, amount);
  takeFrom(inventory, essenceSlots, amount);
  takeFrom(inventory, runeSlots, amount);
  if (!useImbue) takeFrom(inventory, talismanSlots, 1);
  if (catalystSlots) takeFrom(inventory, catalystSlots, made);
  Extracts.take(inventory, extracts, true);
  if (bound > 0 && !pouch.stored) inventory.addItem(new core.Item(outputId, made));
  if (bound > 0 && stone) inventory.addItem(new core.Item(stone, bound));

  player.performGraphic(craftGraphic);
  player.performAnimation(craftAnimation);
  core.Sounds.sendSound(player, core.Sound.CRAFT_RUNES);
  // The recorded order: a last use's necklace line, then the binding's.
  if (necklace) useNecklace(player);
  const outcome = bound === amount ? "bind" : bound > 0 ? "partially succeed to bind" : "fail to bind";
  if (outputId !== rune.made) recipeGranted(api, player, recipeKey(event.objectId, rune), rune.made, outputId, made);
  else player.sendMessage(`You ${outcome} the temple's power into ${nameOf(rune.made)}.`);
  if (bound > 0) {
    // The lantern's one more is the last of the bonus: a short stack of catalysts drops it first, and its line with it.
    if (bonusRunes === bonus) Lantern.announce(player, lantern);
    const xp = bound * rune.xp * (daeyalt ? DAEYALT_XP_SCALE : 1);
    player.getSkillManager().addExperiences(core.Skill.RUNECRAFTING, actionExperience(api, player, "RUNECRAFTING", rune.made, xp));
  }
  // Nothing here says the Rift guardian or a league relic apply to combination runes: amountPerEssence 0 keeps the
  // relic's extra runes off, and no guardian colour matches. The diary hooks read runeAmount; `bound` is the essence that
  // became runes, which the league tasks count.
  if (bound === 0) return;
  api.emitCustomEvent("runecrafting:success", {
    player, skill: core.Skill.RUNECRAFTING, rolls: amount, amountPerEssence: 0, runeId: rune.made, runeAmount: made, bonusRunes, extractRunes: extracts.runes,
    objectId: event.objectId, altarId: event.objectId, essenceIds: spentIds, combination: true, bound,
    ...(outputId !== rune.made ? { outputItemId: outputId } : {}),
  });
  if (daeyalt) api.emitCustomEvent("runecrafting:daeyalt-used", { player });
}

function answerSoulAltar({ player, itemId }) {
  player.sendMessage(SOUL_ALTAR_LINES[nameOf(itemId)]);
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
  for (const item of Object.keys(SOUL_ALTAR_LINES)) api.onItemOnObject(item, "Soul Altar", answerSoulAltar, { noted: false });
  api.onCustomEvent("destroy-item:prompt", destroyPrompt);
  api.onCustomEvent("destroy-item:destroyed", necklaceDestroyed);
  api.onItemAction("Binding necklace", { Check: checkNecklace });
}

/**
 * The recipes as rows, for read.skillMethods: `{ altarId, made, name, level, xp, used, talisman, catalyst }` per altar and rune used
 * (empty before attach). The talisman is spent once a use of the altar, not once a rune; an aether rune has none (Magic Imbue only).
 */
function recipes() {
  return TABLE ? [...TABLE].flatMap(([altarId, byRune]) => [...byRune.values()].map((recipe) => ({ altarId, ...recipe }))) : [];
}

module.exports = { attach, recipes, NECKLACE_USES };
