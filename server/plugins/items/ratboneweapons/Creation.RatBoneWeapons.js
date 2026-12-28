/**
 * Making the rat bone weapons (Wiki: Bone mace, Bone shortbow, Bone staff; captured, docs/scurrius.md):
 * - Scurrius' spine on an anvil with a rune mace and a hammer: the bone mace (35 Smithing);
 *   the spine on the mace itself says to use an anvil;
 * - a yew shortbow with the spine and a knife: the bone shortbow (35 Fletching);
 * - a battlestaff with the spine, 1,000 chaos runes and a chisel: the bone staff, holding the runes
 *   as its first 1,000 charges (35 Crafting);
 * each for 300 experience, with "You attach the Scurrius' spine to the ... to create the ...".
 * - Historian Aldo makes any of them for 50,000 coins, no level or tool needed: his transcript's
 *   materials conditions and "Aldo handed the ... to you." steps are answered here.
 */
const Common = require("./Common.RatBoneWeapons");
const Staff = require("./Staff.RatBoneWeapons");
const { plainAmount, takePlain, PRESET_TEXT } = require("../PoweredStaff");
const { holdsHammer } = require("../Hammers");

const LEVEL = 35;
const EXPERIENCE = 300;
const ALDO_FEE = 50000;
const ALDO = "Historian Aldo";
/** Cache rat_boss_biologist, the Aldo outside the lair. */
const ALDO_NPC = 12606;
const NO_MATERIALS = /^If the player does not have the materials in their inventory:$/i;
const HAS_MATERIALS = /^If the player does have the materials in their inventory:$/i;
const HANDED = /^Aldo handed the (Bone mace|Bone shortbow|Bone staff) to you\.$/;
const CONFIRM_WEAPON = /^Okay, I'll make you the Bone (mace|shortbow|staff)\.$/;
const WEAPON_PROMPT = "Which bone weapon do you want?";
const NEED_MATERIALS = "Come back when you have all the necessary materials.";

let core = null;

const weaponBy = (field, value) => Common.weapons.find((weapon) => weapon[field] === value) ?? null;

function hasMaterials(player, weapon) {
  const inventory = player.getInventory();
  const I = core.ItemIdentifiers;
  return inventory.contains(I.SCURRIUS_SPINE) && inventory.contains(weapon.base)
    && plainAmount(inventory, I.CHAOS_RUNE) >= (weapon.chaosRunes ?? 0);
}

function itemBox(player, itemId, text) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
}

/** Short of plain chaos runes only because some held are preset copies, which never become charges. */
function shortOnlyByPreset(player, weapon) {
  const inventory = player.getInventory();
  const I = core.ItemIdentifiers;
  const needed = weapon.chaosRunes ?? 0;
  return needed > 0 && inventory.contains(I.SCURRIUS_SPINE) && inventory.contains(weapon.base)
    && plainAmount(inventory, I.CHAOS_RUNE) < needed && inventory.getAmount(I.CHAOS_RUNE) >= needed;
}

/**
 * Takes the materials and hands over the weapon (a new bone staff holds its chaos runes as charges). The base is
 * the one in `baseSlot` (the slot the player used) when given, else the first copy.
 */
function make(player, weapon, baseSlot) {
  const inventory = player.getInventory();
  const I = core.ItemIdentifiers;
  // The base becomes the weapon in place (setId keeps its meta: a preset mace makes a preset bone mace), and
  // only plain chaos runes become a bone staff's charges, since Uncharge refunds plain runes.
  inventory.delete(I.SCURRIUS_SPINE, 1);
  if (weapon.chaosRunes) takePlain(inventory, I.CHAOS_RUNE, weapon.chaosRunes);
  const items = inventory.getItems?.();
  let item = items?.[baseSlot]?.getId() === weapon.base ? items[baseSlot] : items?.find((held) => held?.getId() === weapon.base);
  if (item) {
    item.setId(weapon.id);
  } else {
    // A container without slots (a test stand-in): the old delete and add.
    inventory.delete(weapon.base, 1);
    item = new core.Item(weapon.id, 1);
  }
  if (weapon.chaosRunes) Staff.setCharges(item, weapon.chaosRunes);
  if (!inventory.getItems) inventory.addItem(item);
  inventory.refreshItems?.();
}

/** The player's own creation: the tool, the level, the materials, then the weapon. */
function craft(player, weapon, baseSlot) {
  const inventory = player.getInventory();
  const hasTool = weapon.tool === core.ItemIdentifiers.HAMMER ? holdsHammer(core, player) : inventory.contains(weapon.tool);
  if (!hasTool) {
    player.sendMessage(`You'll need a ${weapon.toolName} to do that.`);
    return;
  }
  if (player.getSkillManager().getCurrentLevel(weapon.skill) < LEVEL) {
    player.sendMessage(`You need a ${weapon.skillName} level of ${LEVEL} to do that.`);
    return;
  }
  if (!hasMaterials(player, weapon)) {
    if (shortOnlyByPreset(player, weapon)) {
      player.sendMessage(PRESET_TEXT);
      return;
    }
    player.sendMessage(`You need ${weapon.chaosRunes.toLocaleString("en-GB")} chaos runes and a Scurrius' spine to create the ${weapon.name}.`);
    return;
  }
  make(player, weapon, baseSlot);
  player.performAnimation(new core.Animation(weapon.anim));
  if (weapon.gfx) player.performGraphic(new core.Graphic(weapon.gfx));
  if (weapon.sound) player.getPacketSender().sendSound(weapon.sound, 1, 0);
  player.getSkillManager().addExperience(weapon.skill, EXPERIENCE);
  itemBox(player, weapon.id, `You attach the Scurrius' spine to the ${weapon.baseName} to create the ${weapon.name}.`);
}

/** The spine with a yew shortbow (fletched), a battlestaff (crafted) or a rune mace (needs an anvil). */
function spineOnItem(event) {
  const I = core.ItemIdentifiers;
  const ids = [Number(event.usedItemId), Number(event.usedWithItemId)];
  if (!ids.includes(I.SCURRIUS_SPINE)) return;
  const other = ids[0] === I.SCURRIUS_SPINE ? ids[1] : ids[0];
  const baseSlot = ids[0] === I.SCURRIUS_SPINE ? event.usedWithItemSlot : event.usedItemSlot;
  const weapon = weaponBy("base", other);
  if (!weapon) return;
  event.handled = true;
  if (weapon.key === "mace") {
    event.player.sendMessage("I should probably smith this at an anvil...");
    return;
  }
  craft(event.player, weapon, baseSlot);
}

/** The spine on an anvil smiths the bone mace; with no rune mace there is nothing to smith (the default line). */
function spineOnAnvil({ player }) {
  const mace = weaponBy("key", "mace");
  if (!player.getInventory().contains(mace.base)) return false;
  craft(player, mace);
  return true;
}

function isAldo(definition) {
  return definition?.getName?.() === ALDO;
}

function canPay(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.COINS) >= ALDO_FEE;
}

function makeable(player) {
  return canPay(player) ? Common.weapons.filter(weapon => hasMaterials(player, weapon)) : [];
}

function aldoRefusal(player) {
  const { DialogueChainBuilder, NpcDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new NpcDialogue(0, ALDO_NPC, NEED_MATERIALS, ALDO)));
}

/** Trade enters the materials branch of the same generated Talk-to transcript. */
function offerAldoWeapon(api, offer) {
  const { player, npc } = offer;
  if (!makeable(player).length) return;
  offer.makeWeapon = () => {
    if (!makeable(player).length) return aldoRefusal(player);
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc, npcId: core.NpcIdentifiers.HISTORIAN_ALDO_2, variant: "standard-dialogue", exact: true,
      select(steps) {
        return steps.flatMap(step => step.options ?? [])
          .flatMap(option => option.steps ?? [])
          .find(step => step.type === "condition" && HAS_MATERIALS.test(step.text))?.steps;
      },
    });
  };
}

function aldoWeaponMenu(request) {
  if (!isAldo(request.definition) || request.prompt !== WEAPON_PROMPT) return;
  const labels = new Set(makeable(request.player).map(weapon => weapon.name + "."));
  request.options = request.options.filter(option => labels.has(option.text));
  request.direct = true;
}

function aldoWeaponLine(request) {
  if (!isAldo(request.definition)) return;
  const match = CONFIRM_WEAPON.exec(request.text);
  if (!match) return;
  request.speakerId = ALDO_NPC;
  request.speakerName = ALDO;
  if (match[1] === "shortbow") request.expression = 567; // RSProx 227/83 tick 20928.
}

/** Aldo's "materials in their inventory" conditions: any one weapon's, and his fee. */
function dialogueCondition({ player, definition, text }) {
  if (!isAldo(definition)) return null;
  const any = makeable(player).length > 0;
  if (NO_MATERIALS.test(String(text).trim())) return !any;
  if (HAS_MATERIALS.test(String(text).trim())) return any;
  return null;
}

/** "Aldo handed the Bone mace to you.": he takes the fee and materials, shown in an item box. */
function dialogueAction(message) {
  if (message.kind !== "message" || !isAldo(message.definition)) return;
  const match = HANDED.exec(String(message.text ?? ""));
  if (!match) return;
  const weapon = weaponBy("name", match[1]);
  const { player } = message;
  message.handled = true;
  if (!weapon || !canPay(player) || !hasMaterials(player, weapon)) {
    aldoRefusal(player);
    return;
  }
  player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, ALDO_FEE);
  make(player, weapon);
  message.box = { items: [weapon.id] };
}

function attach(api) {
  core = api.core;
  api.onItemOnItem(spineOnItem, { noted: false });
  api.onItemOnObject("Scurrius' spine", "Anvil", spineOnAnvil, { noted: false });
  api.onNpcDialogueCondition(dialogueCondition);
  api.onCustomEvent("rat-bone-weapons:aldo-trade", offerAldoWeapon.bind(null, api));
  api.onCustomEvent("npc-dialogue:menu", aldoWeaponMenu);
  api.onCustomEvent("npc-dialogue:line", aldoWeaponLine);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
}

module.exports = { attach, _test: { LEVEL, EXPERIENCE, ALDO_FEE, hasMaterials, craft, spineOnItem, spineOnAnvil, dialogueCondition, dialogueAction } };
