/**
 * What finishing a challenge leaves behind: its completion varbit, and its one-time supplies. Wiki: "Each challenge
 * rewards a small amount of blighted supplies upon first time completion. Rewards can only be claimed if the player has
 * a minimum total level of 750." Pete hands them over when asked how the player is doing for rewards (Transcript:Pete
 * Kayer). Ours: they are noted, and what doesn't fit waits for the next time.
 */
const Common = require("./Common.PeteKayer");

const { data } = Common;

function complete(player, name) {
  const { complete: varbit } = data.challenges[name];
  if (!Common.saved(player, varbit)) Common.saveVarbit(player, varbit, 1);
}

/** The finished challenges whose supplies the player can claim and hasn't. */
function due(player) {
  if (player.getSkillManager().getTotalLevel() < data.claimTotalLevel) return [];
  return Object.values(data.challenges).filter(({ complete: done, claimed }) => Common.saved(player, done) && !Common.saved(player, claimed));
}

/** Gives the supplies that are due and fit, and says when some are left. */
function claim(player) {
  const { CacheDefinitions, Item, ItemDefinition } = Common.core;
  const inventory = player.getInventory();
  let left = false;
  for (const challenge of due(player)) {
    const rewards = challenge.rewards.map(([name, amount]) => {
      const id = CacheDefinitions.getObjId(name);
      const definition = ItemDefinition.forId(id);
      return new Item(definition.isStackable() ? id : definition.getNoteId(), amount);
    });
    const slots = rewards.filter((item) => !inventory.contains(item.getId())).length;
    // A stack that is nearly full takes no slot and still can't take them all.
    if (inventory.getFreeSlots() < slots || rewards.some((item) => inventory.getAddableAmount(item) < item.getAmount())) {
      left = true;
      continue;
    }
    Common.saveVarbit(player, challenge.claimed, 1);
    challenge.rewards.forEach(([name, amount], index) => {
      inventory.add(rewards[index], false);
      player.sendMessage(`You receive ${amount}x ${ItemDefinition.forId(CacheDefinitions.getObjId(name)).getName()}.`);
    });
    inventory.refreshItems();
  }
  if (left) player.sendMessage(data.noRoomMessage);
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

module.exports = { attachCompletion, complete, due, claim };
