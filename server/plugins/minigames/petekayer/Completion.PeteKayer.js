/**
 * What finishing a challenge leaves behind: its completion varbit, and its one-time supplies. Wiki: "Each challenge
 * rewards a small amount of blighted supplies upon first time completion. Rewards can only be claimed if the player has
 * a minimum total level of 750." Pete hands them over when asked how the player is doing for rewards (Transcript:Pete
 * Kayer). Ours: they are noted, and what doesn't fit waits for the next time. Both fights count their wins instead, and
 * each win earns some of Pete's vouchers, up to 25 in all; the first ancient fabric is his to give, the rest are in his crate.
 */
const Common = require("./Common.PeteKayer");

const { data } = Common;
const { vouchers } = data.fights;
/** The most a win's varbit holds. */
const MOST_WINS = 65535;

function complete(player, name) {
  const { complete: varbit } = data.challenges[name];
  if (!Common.saved(player, varbit)) Common.saveVarbit(player, varbit, 1);
}

/** One more win of a fight. Wiki: "A maximum of 25 vouchers can be earned from either of Pete's final challenges". */
function win(player, name) {
  const { wins, vouchers: earns } = data.challenges[name];
  complete(player, name);
  Common.saveVarbit(player, wins, Math.min(MOST_WINS, Common.saved(player, wins) + 1));
  Common.saveVarbit(player, vouchers.earned, Math.min(vouchers.most, Common.saved(player, vouchers.earned) + earns));
}

/** What the player can claim and hasn't: { rewards: [[name, amount]], claimed, to }, where `claimed` is saved as `to`. */
function due(player) {
  if (player.getSkillManager().getTotalLevel() < data.claimTotalLevel) return [];
  const finished = Object.values(data.challenges)
    .filter(({ complete: done, claimed, rewards }) => rewards && Common.saved(player, done) && !Common.saved(player, claimed))
    .map(({ rewards, claimed }) => ({ rewards, claimed, to: 1 }));
  const earned = Math.min(vouchers.most, Common.saved(player, vouchers.earned));
  const left = earned - Common.saved(player, vouchers.claimed);
  return left > 0 ? [...finished, { rewards: [[vouchers.item, left]], claimed: vouchers.claimed, to: earned }] : finished;
}

/** Gives the supplies that are due and fit, and says when some are left. */
function claim(player) {
  const { CacheDefinitions, Item, ItemDefinition } = Common.core;
  const inventory = player.getInventory();
  let left = false;
  for (const { rewards: names, claimed, to } of due(player)) {
    const rewards = names.map(([name, amount]) => {
      const id = CacheDefinitions.getObjId(name);
      const definition = ItemDefinition.forId(id);
      return new Item(definition.isStackable() || amount === 1 ? id : definition.getNoteId(), amount);
    });
    const slots = rewards.filter((item) => !inventory.contains(item.getId())).length;
    // A stack that is nearly full takes no slot and still can't take them all.
    if (inventory.getFreeSlots() < slots || rewards.some((item) => inventory.getAddableAmount(item) < item.getAmount())) {
      left = true;
      continue;
    }
    if (isVarbit(claimed)) Common.saveVarbit(player, claimed, to);
    else Common.save(player, claimed, to);
    names.forEach(([name, amount], index) => {
      inventory.add(rewards[index], false);
      player.sendMessage(`You receive ${amount}x ${ItemDefinition.forId(CacheDefinitions.getObjId(name)).getName()}.`);
    });
    inventory.refreshItems();
  }
  if (left) player.sendMessage(data.noRoomMessage);
}

/** The client has none for the fabric. */
const isVarbit = (name) => Common.core.CacheDefinitions.getVarbitId(name) !== null;

/** Varbits aren't saved, so what each challenge left is sent again. */
function login({ player }) {
  for (const name of kept.filter(isVarbit)) {
    const value = Common.saved(player, name);
    if (value) Common.varbit(player, name, value);
  }
}

const kept = [
  ...Object.values(data.challenges).flatMap(({ complete: done, claimed, wins }) => [done, claimed, wins]).filter(Boolean),
  vouchers.earned, vouchers.claimed,
  ...data.bestScores,
];

function attachCompletion(api) {
  for (const name of kept) api.persistAttribute(Common.savedKey(name), 0);
  api.onPlayerLogin(login);
}

module.exports = { attachCompletion, complete, win, due, claim };
