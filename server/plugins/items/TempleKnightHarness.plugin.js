/**
 * Unpack on the harnesses Sir Tiffy Cashien sells: the sallet, hauberk and cuisse, or the tasset for the female proselyte
 * one (OSRS Wiki: Proselyte harness m and f, Initiate harness m). Ours, no recording found: the full pack's line.
 */
const CONTENTS = {
  "Initiate harness m": ["INITIATE_SALLET", "INITIATE_HAUBERK", "INITIATE_CUISSE"],
  "Proselyte harness m": ["PROSELYTE_SALLET", "PROSELYTE_HAUBERK", "PROSELYTE_CUISSE"],
  "Proselyte harness f": ["PROSELYTE_SALLET", "PROSELYTE_HAUBERK", "PROSELYTE_TASSET"],
};

let core = null;

function unpack({ player, itemId, slot }) {
  const inventory = player.getInventory();
  const harness = inventory.getItems()[slot];
  if (harness?.getId() !== itemId) return false;
  const pieces = CONTENTS[harness.getDefinition().getName()];
  if (harness.isPresetItem() || harness.isUntradeable() || harness.isUnbankable()) {
    player.sendMessage("Preset items cannot be used for this.");
  } else if (inventory.getFreeSlots() < pieces.length - 1) {
    player.sendMessage("You don't have enough inventory space to unpack the harness.");
  } else {
    const [first, ...rest] = pieces.map((name) => core.ItemIdentifiers[name]);
    inventory.setItem(slot, new core.Item(first, 1));
    for (const id of rest) inventory.adds(id, 1);
    inventory.refreshItems();
  }
  return true;
}

module.exports = {
  name: "TempleKnightHarness",
  description: "Unpacks initiate and proselyte harnesses into their armour.",
  members: true,
  register(api) {
    core = api.core;
    for (const name of Object.keys(CONTENTS)) api.onItemAction(name, { Unpack: unpack });
  },
};
