/**
 * Echo boots (https://oldschool.runescape.wiki/w/Echo_boots): an echo crystal on guardian boots makes
 * them, and each crystal is 6,000 recoil charges, up to 60,000. While worn and active, anything next
 * to the wearer (a 3x3 square) that damages them takes 1 damage, a charge a time. At no charges the
 * boots stay as they are and stop recoiling.
 *
 * Check, Toggle-activity and Revert say the Wiki transcript's words; the Check and Toggle lines are
 * also recorded (rsprox 1150 ticks 15120, 16547, 16552). Boots that carry no charge count yet (a
 * league's combo drop, or boots held before this plugin) hold one crystal's worth, as made boots do.
 * One crystal a use; live's way of using several at once is not recorded.
 */
const BankCharges = require("./BankCharges");

const CHARGES_META_KEY = "echo-boots:charges";
const DISABLED_ATTRIBUTE = "echo-boots:recoil-disabled";
const CHARGES_PER_CRYSTAL = 6000;
const MAX_CHARGES = 60000;

let core = null;

function charges(item) {
  const saved = item.getMetaValue?.(CHARGES_META_KEY);
  return saved === undefined || saved === null ? CHARGES_PER_CRYSTAL : Math.max(0, Math.min(MAX_CHARGES, Number(saved) || 0));
}

function setCharges(item, value) {
  item.setMetaValue(CHARGES_META_KEY, value);
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

/** Within the 3x3 square around the wearer: some tile of the attacker is at most one away. */
function adjacent(attacker, player) {
  const from = attacker.getLocation();
  const at = player.getLocation();
  const size = attacker.getSize?.() ?? 1;
  const gap = (start, point) => Math.max(start - point, point - (start + size - 1), 0);
  return from.getZ() === at.getZ() && gap(from.getX(), at.getX()) <= 1 && gap(from.getY(), at.getY()) <= 1;
}

function onHitResolved({ attacker, target, hit }) {
  if (!attacker || !target?.isPlayer?.() || !(Number(hit?.getTotalDamage?.() ?? 0) > 0)) return;
  const player = target.getAsPlayer();
  if (attacker === player || player.getAttribute(DISABLED_ATTRIBUTE) === true) return;
  const boots = player.getEquipment().get(core.Equipment.FEET_SLOT);
  if (boots?.getId?.() !== core.ItemIdentifiers.ECHO_BOOTS || charges(boots) < 1) return;
  if (!adjacent(attacker, player) || !core.CombatFactory.canReceiveRecoil(attacker)) return;
  attacker.getCombat?.().getHitQueue().addPendingDamage([
    new core.HitDamage(core.CombatFactory.rebuked(player, 1), core.HitMask.RED).markReflected().setOrigin("recoil").setSource(player),
  ]);
  setCharges(boots, charges(boots) - 1);
}

function check({ player, item }) {
  const inactive = player.getAttribute(DISABLED_ATTRIBUTE) === true ? " They are currently inactive." : "";
  player.sendMessage(`Your echo boots have <col=a53fff>${charges(item).toLocaleString("en-US")}</col> charges remaining.${inactive}`);
}

function toggle({ player }) {
  const disabled = player.getAttribute(DISABLED_ATTRIBUTE) === true;
  player.setAttribute(DISABLED_ATTRIBUTE, !disabled);
  player.sendMessage(`You ${disabled ? "activate" : "deactivate"} your echo boots.`);
}

function revert({ player, item }) {
  const { DialogueChainBuilder, OptionDialogue, ItemStatementDialogue, ItemIdentifiers } = core;
  const held = () => item.getId() === ItemIdentifiers.ECHO_BOOTS && player.getInventory().getItems().includes(item);
  if (!held()) return false;
  const manager = player.getDialogueManager();
  manager.startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, {
    executeOption(option) {
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) !== 1 || !held()) return;
      item.setId(ItemIdentifiers.GUARDIAN_BOOTS);
      setCharges(item, undefined);
      refresh(player);
      manager.startDialogues(new DialogueChainBuilder().add(
        new ItemStatementDialogue(0, ItemIdentifiers.GUARDIAN_BOOTS, "You revert your echo boots into some guardian boots.")));
    },
  }, "Yes.", "No.").setTitle("Revert your echo boots? Any charges will be lost.")));
}

/** An echo crystal on guardian boots makes echo boots; on echo boots it adds a crystal's charges. */
function useCrystal(event) {
  const { player, usedItem, usedWithItem } = event;
  const { ItemIdentifiers } = core;
  const crystal = usedItem.getId() === ItemIdentifiers.ECHO_CRYSTAL ? usedItem : usedWithItem;
  const boots = crystal === usedItem ? usedWithItem : usedItem;
  const made = boots.getId() === ItemIdentifiers.GUARDIAN_BOOTS;
  if (crystal.getId() !== ItemIdentifiers.ECHO_CRYSTAL || (!made && boots.getId() !== ItemIdentifiers.ECHO_BOOTS)) return false;
  event.handled = true;
  const now = made ? 0 : charges(boots);
  if (now >= MAX_CHARGES) return;
  player.getInventory().deleteNumber(ItemIdentifiers.ECHO_CRYSTAL, 1);
  boots.setId(ItemIdentifiers.ECHO_BOOTS);
  setCharges(boots, Math.min(MAX_CHARGES, now + CHARGES_PER_CRYSTAL));
  refresh(player);
}

const BANK_CHARGES = {
  group: 4355, attribute: "bank-charges:echo-boots", max: MAX_CHARGES, step: CHARGES_PER_CRYSTAL,
  materials: [["ECHO_CRYSTAL", 1]], read: charges, write: setCharges,
};

module.exports = {
  name: "EchoBoots",
  description: "Echo boots: made and charged with echo crystals, 1 recoil damage to adjacent attackers, Check, Toggle-activity and Revert.",
  members: true,
  register(api) {
    core = api.core;
    api.persistAttribute(DISABLED_ATTRIBUTE, false);
    BankCharges.register(api, BANK_CHARGES);
    api.onCombatHitResolved(onHitResolved);
    api.onItemAction("Echo boots", { Check: check, "Toggle-activity": toggle, Revert: revert });
    api.onItemOnItem("Echo crystal", "Guardian boots", useCrystal);
    api.onItemOnItem("Echo crystal", "Echo boots", useCrystal);
  },
};
