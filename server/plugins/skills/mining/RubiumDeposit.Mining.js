"use strict";

/**
 * The Charred Dungeon's two rubium deposits, and cracking their geodes (Wiki: Rubium deposit, revision 15370108; Rubium
 * geode, revision 15226157).
 *
 * "Only one of the two deposits is active at a time; the moment one depletes, the other replenishes." The map places both
 * active (58921, rubiumdeposit1, at 2679,8852 and 2685,8847), so once the mine's region is loaded the second becomes its
 * mined-out loc (58922, rubiumdeposit1_empty, "Rocks"; ours: which one starts active). Mining runs a deposit out
 * (Mining.plugin.js, `depletionTicks`); this module then brings the other one back, and the one that went stays empty
 * until that one runs out ("mining:rock-exhausted").
 *
 * Crack-open: "Cracking open a geode with a hammer & chisel gives rubium splinters with a quantity that scales with Mining
 * level", 3-7 at 68-75, 4-8 at 76-83, 5-9 at 84-91 and 6-10 from 92 (the visible level), and "opening geodes will start with
 * the first geode in the inventory". Below 68 (a drained level): "fewer splinters per geode, down to a potential of 0";
 * ours, the bands go on down 8 levels at a time, never under 0. No recording or transcript has a crack line, an animation or
 * the no-tools answer: ours, it cracks at once with no line, and without the tools gives the Birdhouses' "You need a hammer
 * and a chisel.".
 */
const ROCK_NAME = "Rubium deposit";
const SPOTS = [
  { x: 2679, y: 8852 },
  { x: 2685, y: 8847 },
];
const Z = 0;
const DEPOSIT_ID = 58921;
const EMPTY_ID = 58922;
const GEODE_NAME = "Rubium geode";
const CRACK_OPTION = "Crack-open";
const NO_TOOLS = "You need a hammer and a chisel.";

let core;
/** Spot index -> { whole, depleted }: the deposit that is out, and the loc standing in its place. */
const out = new Map();

const spotOf = (location) => SPOTS.findIndex((spot) => spot.x === location.getX() && spot.y === location.getY() && location.getZ() === Z);
const locAt = (spot, id) => core.MapObjects.get(id, new core.Location(spot.x, spot.y, Z), null);

function replace(from, toId) {
  const to = new core.GameObject(toId, from.getLocation().clone(), from.getType(), from.getFace(), from.getPrivateArea());
  core.ObjectManager.deregister(from, true);
  core.ObjectManager.register(to, true);
  return to;
}

/** Once the region is loaded, the second deposit starts mined out; true when that is done. */
function prepare() {
  const deposits = SPOTS.map((spot) => locAt(spot, DEPOSIT_ID));
  if (deposits.some((deposit) => !deposit)) return out.size > 0 || SPOTS.some((spot) => locAt(spot, EMPTY_ID));
  out.set(1, { whole: deposits[1], depleted: replace(deposits[1], EMPTY_ID) });
  return true;
}

/** A deposit ran out: it stays out, and the other one comes back. */
function exhausted({ rock, depleted, whole }) {
  if (rock !== ROCK_NAME) return;
  const spot = spotOf(depleted.getLocation());
  if (spot < 0) return;
  out.set(spot, { whole, depleted });
  for (const [other, entry] of out) {
    if (other === spot) continue;
    out.delete(other);
    const standing = core.MapObjects.get(entry.depleted.getId(), entry.depleted.getLocation(), entry.depleted.getPrivateArea());
    if (standing) core.ObjectManager.deregister(standing, true);
    core.ObjectManager.register(entry.whole, true);
  }
}

/** The splinters a geode gives at this visible Mining level: 3-7 at 68, four more possible above the band's least. */
function splinters(level, random = Math.random) {
  const least = Math.min(6, 3 + Math.floor((level - 68) / 8));
  return Math.max(0, least + Math.floor(random() * 5));
}

function hasTool(player, ids) {
  return ids.some((id) => Number.isInteger(id) && (player.getInventory().contains(id)
    || player.getEquipment().getItems().some((item) => item?.getId() === id)));
}

function crackOpen(event) {
  const { player } = event;
  const I = core.ItemIdentifiers;
  if (event.itemId !== I.RUBIUM_GEODE) return false;
  if (!hasTool(player, [I.HAMMER, I.IMCANDO_HAMMER, I.IMCANDO_HAMMER_OFF_HAND_]) || !hasTool(player, [I.CHISEL])) {
    player.sendMessage(NO_TOOLS);
    return true;
  }
  const inventory = player.getInventory();
  const slot = inventory.getSlotForItemId(I.RUBIUM_GEODE);
  if (slot < 0) return true;
  const amount = splinters(player.getSkillManager().getCurrentLevel(core.Skill.MINING));
  inventory.deleteAtSlot(slot, 1, true);
  if (amount > 0) inventory.add(new core.Item(I.RUBIUM_SPLINTERS, amount), true);
  return true;
}

function attach(api) {
  core = api.core;
  out.clear();
  api.onServerStartup(() => {
    core.TaskManager.submit(new (class RubiumDepositStartTask extends core.Task {
      constructor() {
        super(1);
      }
      execute() {
        // The map's regions may not be loaded yet at startup: try again next tick.
        if (prepare()) this.stop();
      }
    })());
  });
  api.onCustomEvent("mining:rock-exhausted", exhausted);
  api.onItemAction(GEODE_NAME, { [CRACK_OPTION]: crackOpen });
}

module.exports = { attach, ROCK_NAME, SPOTS, DEPOSIT_ID, EMPTY_ID, _test: { prepare, exhausted, splinters, out } };
