/**
 * What finishing a challenge leaves behind: its completion varbit, and its one-time supplies. Wiki: "Each challenge
 * rewards a small amount of blighted supplies upon first time completion. Rewards can only be claimed if the player has
 * a minimum total level of 750." Ours: they are handed over, noted, as the player comes back to Pete, and wait for the
 * next time when the level or the room is short.
 */
const Common = require("./Common.PeteKayer");

const { data } = Common;

function complete(player, name) {
  const { complete: varbit } = data.challenges[name];
  if (!Common.saved(player, varbit)) Common.saveVarbit(player, varbit, 1);
}

/** Gives every finished challenge's unclaimed supplies that fit. */
function claim(player) {
  const { CacheDefinitions, Item, ItemDefinition } = Common.core;
  if (player.getSkillManager().getTotalLevel() < data.claimTotalLevel) return;
  const inventory = player.getInventory();
  for (const challenge of Object.values(data.challenges)) {
    if (!Common.saved(player, challenge.complete) || Common.saved(player, challenge.claimed)) continue;
    const rewards = challenge.rewards.map(([name, amount]) => {
      const id = CacheDefinitions.getObjId(name);
      const definition = ItemDefinition.forId(id);
      return new Item(definition.isStackable() ? id : definition.getNoteId(), amount);
    });
    const slots = rewards.filter((item) => !inventory.contains(item.getId())).length;
    if (inventory.getFreeSlots() < slots) continue;
    Common.saveVarbit(player, challenge.claimed, 1);
    rewards.forEach((item) => inventory.add(item, false));
    inventory.refreshItems();
  }
}

/** Varbits aren't saved, so what each challenge left is sent again. */
function login({ player }) {
  for (const name of savedVarbits()) {
    const value = Common.saved(player, name);
    if (value) Common.varbit(player, name, value);
  }
}

const savedVarbits = () => [
  ...Object.values(data.challenges).flatMap((challenge) => [challenge.complete, challenge.claimed]),
  ...data.bestScores,
];

function attachCompletion(api) {
  for (const name of savedVarbits()) api.persistAttribute(Common.savedKey(name), 0);
  api.onPlayerLogin(login);
}

module.exports = { attachCompletion, complete, claim };
