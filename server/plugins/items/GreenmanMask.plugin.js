/**
 * Leaves on a Greenman mask unlock its styles; the style chooser (ItemStyles.plugin.js) then offers them on any mask.
 * The cache's greenman_mask rows give each style's leaves, their number (300) and its bit in varp greenman_mask, which the
 * client reads for the chooser's locked rows. Wording: OSRS Wiki, Transcript:Greenman mask. The 20 Fletching experience and
 * the styles being kept for good: Greenman mask. No recording found (docs/vale-totems.md).
 */
const { PRESET_TEXT, plainAmount, restricted, takePlain } = require("./PoweredStaff");

const UNLOCKED_ATTRIBUTE = "greenman-mask:styles";
const STYLES = ["regular", "oak", "willow", "maple", "yew", "magic"];
const EXPERIENCE = 20;

let core;
let styles;

/** [{ name, maskId, leavesId, amount, bit }], from the cache. */
function allStyles() {
  if (styles) return styles;
  const cache = core.CacheDefinitions;
  const [OBJ, LEAVES, AMOUNT, BIT] = [0, 1, 2, 3];
  const base = cache.getDbRow(cache.getDbRowId("greenman_mask_base"));
  styles = STYLES.map((name) => {
    const row = cache.getDbRow(cache.getDbRowId(`greenman_mask_${name}`));
    return { name, maskId: row.int(OBJ), leavesId: row.int(LEAVES), amount: row.int(AMOUNT), bit: row.int(BIT) };
  });
  styles.base = base.int(OBJ);
  return styles;
}

const unlockedBits = (player) => Number(player.getAttribute(UNLOCKED_ATTRIBUTE)) || 0;

/** Whether the player has unlocked `name` ("oak"). */
function isUnlocked(player, name) {
  return (unlockedBits(player) & (1 << STYLES.indexOf(name))) !== 0;
}

function sendUnlocked(player) {
  player.getPacketSender().sendConfig(core.CacheDefinitions.getVarpId("greenman_mask"), unlockedBits(player));
}

const box = (player, itemId, text) => player.getDialogueManager().startDialogues(
  new core.DialogueChainBuilder().add(new core.ItemStatementDialogue(0, itemId, text)));

/** The client's own name for plain leaves (script 7936), "oak leaves" for the rest. */
const leavesName = (style) => (style.name === "regular" ? "normal tree leaves" : `${style.name} leaves`);

function useLeaves(event) {
  const { player } = event;
  const all = allStyles();
  const isMask = (id) => id === all.base || all.some((style) => style.maskId === id);
  const leavesFirst = isMask(event.usedWithItemId);
  if (!leavesFirst && !isMask(event.usedItemId)) return;
  const style = all.find((each) => each.leavesId === (leavesFirst ? event.usedItemId : event.usedWithItemId));
  if (!style) return;
  event.handled = true;
  const mask = leavesFirst ? event.usedWithItem : event.usedItem;
  const inventory = player.getInventory();
  if (restricted(mask)) return player.sendMessage(PRESET_TEXT);
  if (unlockedBits(player) & (1 << style.bit)) {
    return box(player, mask.getId(), "You have already unlocked the mask variant with those leaves.");
  }
  if (plainAmount(inventory, style.leavesId) < style.amount) {
    return box(player, style.leavesId, `You need <col=7f0000>${style.amount}</col> ${leavesName(style)} in order to unlock this version of the mask.`);
  }
  const manager = player.getDialogueManager();
  manager.startDialogues(new core.DialogueChainBuilder().add(
    new core.ItemStatementDialogue(0, style.leavesId, "You <col=7f0000>cannot get your leaves back</col> once they are used on the mask."),
    new core.OptionDialogue(1, {
      executeOption(option) {
        manager.reset();
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) unlock(player, mask, style);
      },
    }, "Yes.", "No.").setTitle(`Are you sure you wish to use ${style.amount} leaves?`),
  ));
}

function unlock(player, mask, style) {
  const inventory = player.getInventory();
  // The mask and leaves can have left the inventory while the question was open.
  if (!inventory.getItems().includes(mask) || plainAmount(inventory, style.leavesId) < style.amount ||
    unlockedBits(player) & (1 << style.bit)) return;
  takePlain(inventory, style.leavesId, style.amount);
  mask.setId(style.maskId);
  inventory.refreshItems();
  player.setAttribute(UNLOCKED_ATTRIBUTE, unlockedBits(player) | (1 << style.bit));
  sendUnlocked(player);
  player.getSkillManager().addExperiences(core.Skill.FLETCHING, EXPERIENCE);
  box(player, style.maskId, "Your greenman mask takes another form.");
}

module.exports = {
  name: "GreenmanMask",
  description: "Leaves on a Greenman mask unlock its regular, oak, willow, maple, yew and magic styles.",
  members: true,
  STYLES,
  isUnlocked,
  register(api) {
    core = api.core;
    api.persistAttribute(UNLOCKED_ATTRIBUTE, 0);
    api.onPlayerLogin(({ player }) => { if (unlockedBits(player)) sendUnlocked(player); });
    api.onItemOnItem(useLeaves, { noted: false });
  },
};
