/**
 * Herb tar (Wiki: Guam tar, Swamp tar): 15 swamp tar used on a herb, with a pestle and mortar carried, makes 15
 * of that herb's tar for the Herblore XP, over 3 ticks. The Wiki's "ticks = 3" is also why it is the 3-tick
 * action of 3-tick mining (Tick manipulation): starting it sets the shared skilling timer (`skills:delay`), so a rock
 * clicked next rolls when it runs out, whatever the pickaxe.
 * rsprox 2348 tick 92-93: a harralander used on the swamp tar without a pestle and mortar answers "You need a pestle &
 * mortar to mix the herb into the swamp tar." in an object box showing the pestle and mortar (rsprox 2348 tick 93:
 * objectbox if_setobject pestle_and_mortar). The success feedback and the level message are ours.
 */
const Common = require("./Common.Herblore");
const SkillActions = require("../SkillActions");

const TAR_PER_MAKE = 15;
const TICKS = 3;
const NEED_PESTLE = "You need a pestle & mortar to mix the herb into the swamp tar.";

/** Herbs (a ground guam leaf counts as the guam leaf), their tar, the Herblore level and XP (Wiki). */
const TARS = [
  { herbs: ["GUAM_LEAF", "GROUND_GUAM"], tar: "GUAM_TAR", level: 19, xp: 30 },
  { herbs: ["MARRENTILL"], tar: "MARRENTILL_TAR", level: 31, xp: 42.5 },
  { herbs: ["TARROMIN"], tar: "TARROMIN_TAR", level: 39, xp: 55 },
  { herbs: ["HARRALANDER"], tar: "HARRALANDER_TAR", level: 44, xp: 72.5 },
  { herbs: ["IRIT_LEAF"], tar: "IRIT_TAR", level: 55, xp: 85 },
];

function recipeFor(herbId) {
  const ids = Common.core.ItemIdentifiers;
  return TARS.find((entry) => entry.herbs.some((name) => ids[name] === herbId));
}

function pestleBox(player) {
  const { DialogueChainBuilder, ItemStatementDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, Common.core.ItemIdentifiers.PESTLE_AND_MORTAR, NEED_PESTLE)));
}

function attach(api) {
  const ids = () => Common.core.ItemIdentifiers;
  api.onItemOnItem((event) => {
    const { player, usedItemId, usedWithItemId } = event;
    const swamp = ids().SWAMP_TAR;
    if (usedItemId !== swamp && usedWithItemId !== swamp) return;
    const clicked = usedItemId === swamp ? usedWithItemId : usedItemId;
    const recipe = recipeFor(clicked);
    if (!recipe) return;
    event.handled = true;
    Common.core.TaskManager.cancelTasks(player.getIndex());
    if (!Common.canUseHerblore(player)) return;
    if (Common.level(player) < recipe.level) {
      Common.mesbox(player, `You need a Herblore level of ${recipe.level} to make that tar.`);
      return;
    }
    const inventory = player.getInventory();
    // The herb used is the one spent: ground guam on the tar takes the ground guam, even with a guam leaf carried.
    const herbId = Common.plainAmount(inventory, clicked) > 0 ? clicked : -1;
    if (inventory.getAmount(ids().PESTLE_AND_MORTAR) <= 0) {
      pestleBox(player);
      return;
    }
    if (Common.plainAmount(inventory, swamp) < TAR_PER_MAKE || herbId < 0) {
      Common.mesbox(player, `You need ${TAR_PER_MAKE} swamp tar and a herb to make that.`);
      return;
    }
    SkillActions.delaySkilling(api, player, TICKS);
    Common.run(player, (tick) => {
      if (tick < TICKS) return true;
      if (Common.plainAmount(inventory, swamp) < TAR_PER_MAKE || Common.plainAmount(inventory, herbId) <= 0) return false;
      Common.takePlain(inventory, swamp, TAR_PER_MAKE);
      Common.takePlain(inventory, herbId, 1);
      inventory.adds(ids()[recipe.tar], TAR_PER_MAKE);
      Common.addXp(player, recipe.xp);
      Common.animate(player, "human_herbing_grind");
      Common.sound(player, Common.MIX_SOUND);
      return false;
    });
  }, { noted: false });
}

module.exports = attach;
module.exports._test = { TARS, recipeFor };
