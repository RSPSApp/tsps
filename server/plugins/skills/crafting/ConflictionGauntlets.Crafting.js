/**
 * Confliction gauntlets: Mokhaiotl cloth, a tormented bracelet and 10,000 demon tears, made in a bank with 83 Crafting
 * and 70 Smithing for 500 Crafting and 100 Smithing experience, for good (Wiki: Confliction gauntlets). What they do in
 * combat is ConflictionGauntlets.EquipmentEffects.js.
 *
 * rsprox 3342 (revision 235, a Grid Master world) shows it whole: outside a bank, with the tears still in the bank, a box
 * says a bank is needed (t4617), so the bank is asked for first; in one, a box lists the three items (t4698, and t4739
 * for the tears used on the bracelet). With all three, a box asks, a menu asks again (t4774, t4777), and Yes plays the
 * making: the line and the gauntlets in a box with no "Click here to continue" (t4779). The items go, the gauntlets come,
 * the experience is paid and the box gets its continue 27 ticks later (t4806). On normal worlds
 * other players were recorded playing the same animation and graphic (rsprox.com, revision 243,
 * 3a0817ac7f864494a2bfc39b89700f0c@2389).
 *
 * Ours, as neither the Wiki nor a recording shows them:
 * - how far from a bank still counts: the shared `league:near-bank`, eight tiles;
 * - the words for too low a level, and that they come after the items are asked for;
 * - that tears used on the cloth answer like the other two pairs;
 * - that the gauntlets come in the bracelet's slot: in rsprox 3342 that was also the first free one;
 * - the 27 ticks, in which no recorded player did anything: clicks on the world and the pack are dropped and no hit is
 *   answered, while prayers, worn gear and windows still work;
 * - that a death, a logout, a move by something else, or an item no longer in the pack on the last tick leaves everything
 *   as it was, with nothing taken and nothing made;
 * - preset copies (PvP presets) are refused, as in the rest of Crafting.
 */
const ObstacleRunner = require("../agility/ObstacleRunner.Agility");
const { plainAmount, restricted, takePlain, PRESET_TEXT } = require("../../items/PoweredStaff");
const SkillActions = require("../SkillActions");
const Shared = require("./Shared.Crafting");

const CRAFTING_LEVEL = 83;
const SMITHING_LEVEL = 70;
const CRAFTING_XP = 500;
const SMITHING_XP = 100;
const TEARS = 10000;
const MAKING_TICKS = 27;
/** human_craft_confliction and spotanim_confliction_craft, on the tick of the Yes. */
const MAKING_SEQ = 12403;
const MAKING_SPOTANIM = 3369;
/** The combat code's flag for a player who doesn't fight back. */
const NO_RETALIATE_FLAG = "combat:no-retaliate";

// The line breaks are live's (rsprox 3342), except in the level text.
const TEXT = Object.freeze({
  bank: "Creating a pair of confliction gauntlets requires you to<br>be in a bank.",
  items: "Creating a pair of confliction gauntlets requires some<br>mokhaiotl cloth, a tormented bracelet and 10,000 demon<br>tears.",
  levels: `Creating a pair of confliction gauntlets requires level<br>${CRAFTING_LEVEL} Crafting and level ${SMITHING_LEVEL} Smithing.`,
  question: "Do you wish to make a pair of confliction gauntlets<br>from the mokhaiotl cloth, the tormented bracelet and<br>10,000 demon tears? This process is non-reversible and<br>will consume the items used.",
  menu: "Do you wish to make a pair of confliction gauntlets?",
  made: "You carefully craft a pair of confliction gauntlets.",
});

/** The items one pair takes, as [id, amount]. */
function materials() {
  const { ItemIdentifiers: I } = Shared.getCore();
  return [[I.MOKHAIOTL_CLOTH, 1], [I.TORMENTED_BRACELET, 1], [I.DEMON_TEAR, TEARS]];
}

function show(player, ...dialogues) {
  const chain = new (Shared.getCore().DialogueChainBuilder)();
  for (const dialogue of dialogues) chain.add(dialogue);
  player.getDialogueManager().startDialogues(chain);
}

/** A box between the cloth and the bracelet, as every answer but the last has. */
function box(text) {
  const { DoubleItemStatementDialogue, ItemIdentifiers: I } = Shared.getCore();
  return new DoubleItemStatementDialogue(0, I.MOKHAIOTL_CLOTH, I.TORMENTED_BRACELET, text);
}

function inBank(player) {
  const query = { player, near: false };
  Shared.getApi().emitCustomEvent("league:near-bank", query);
  return query.near === true;
}

function smithingLevel(player) {
  const skill = Shared.getCore().Skill.SMITHING;
  const request = { player, skill, boost: 0 };
  Shared.getApi().emitCustomEvent("skills:level-boost", request);
  return player.getSkillManager().getCurrentLevel(skill) + Math.max(0, request.boost | 0);
}

/** Whether the three items are carried, saying so in a box when they aren't. */
function hasItems(player) {
  const inventory = player.getInventory();
  if (materials().every(([id, amount]) => plainAmount(inventory, id) >= amount)) return true;
  if (materials().every(([id, amount]) => inventory.getAmount(id) >= amount)) player.sendMessage(PRESET_TEXT);
  else show(player, box(TEXT.items));
  return false;
}

/** Everything the making needs; the first thing missing is said. Asked at the click and again at the Yes. */
function ready(player) {
  if (!inBank(player)) {
    show(player, box(TEXT.bank));
    return false;
  }
  if (!hasItems(player)) return false;
  if (Shared.craftingLevel(player) < CRAFTING_LEVEL || smithingLevel(player) < SMITHING_LEVEL) {
    show(player, box(TEXT.levels));
    return false;
  }
  return true;
}

function finish(player) {
  if (!hasItems(player)) return;
  const { Item, ItemIdentifiers: I, ItemStatementDialogue, Skill } = Shared.getCore();
  const inventory = player.getInventory();
  const slot = inventory.getItems().findIndex((item) => item?.getId() === I.TORMENTED_BRACELET && !restricted(item));
  takePlain(inventory, I.MOKHAIOTL_CLOTH, 1);
  takePlain(inventory, I.DEMON_TEAR, TEARS);
  inventory.setItem(slot, new Item(I.CONFLICTION_GAUNTLETS, 1));
  inventory.refreshItems();
  Shared.addCraftingXp(player, CRAFTING_XP);
  player.getSkillManager().addExperiences(Skill.SMITHING,
    SkillActions.actionExperience(Shared.getApi(), player, "SMITHING", null, SMITHING_XP));
  show(player, new ItemStatementDialogue(0, I.CONFLICTION_GAUNTLETS, TEXT.made));
}

/** The 27 ticks: the player stands still, clicks on the world and the pack are dropped, and the items stay until the last. */
function make(player) {
  if (!ready(player)) return;
  const { ActionDialogue, ItemIdentifiers: I, ItemStatementDialogue } = Shared.getCore();
  const manager = player.getDialogueManager();
  const held = new ActionDialogue(0, {
    execute: () => ItemStatementDialogue.send(player, I.CONFLICTION_GAUNTLETS, TEXT.made, false),
  }, true);
  show(player, held);
  player.getCombat().holdFullStall(false);
  player.setFlag(NO_RETALIATE_FLAG, true);
  ObstacleRunner.run({ player }, [
    { anim: MAKING_SEQ },
    { gfx: MAKING_SPOTANIM },
    { wait: MAKING_TICKS },
    { run: () => finish(player) },
  ], {
    keepAnimation: true,
    onFinish: () => {
      player.getCombat().releaseFullStall();
      player.setFlag(NO_RETALIATE_FLAG, false);
      // Cut short: the box has no continue, so it would stay.
      if (manager.getCurrent() !== held) return;
      manager.reset();
      player.getPacketSender().sendInterfaceRemoval();
    },
  });
}

function use({ player, usedItemId, usedWithItemId }) {
  const ids = materials().map(([id]) => id);
  if (!Shared.isMembersWorld() || !ids.includes(usedItemId) || !ids.includes(usedWithItemId)) return false;
  if (ObstacleRunner.isBusy(player)) return true;
  const { OptionDialogue, TaskManager } = Shared.getCore();
  // A new action ends the one running: a fletching loop, say, goes on behind an open box.
  TaskManager.cancelTasks(player.getIndex());
  if (!ready(player)) return true;
  show(player, box(TEXT.question), new OptionDialogue(1, {
    executeOption(option) {
      player.getDialogueManager().reset();
      if (Number(option) === 1 && !ObstacleRunner.isBusy(player)) make(player);
      else player.getPacketSender().sendInterfaceRemoval();
    },
  }, "Yes.", "No.").setTitle(TEXT.menu));
  return true;
}

module.exports = function attach(api) {
  ObstacleRunner.init(api);
  for (const [used, on] of [["Mokhaiotl cloth", "Tormented bracelet"], ["Demon tear", "Tormented bracelet"], ["Demon tear", "Mokhaiotl cloth"]]) {
    api.onItemOnItem(used, on, use, { noted: false });
  }
};

module.exports._test = { TEXT, MAKING_TICKS, TEARS };
