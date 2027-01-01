/**
 * The reward token and the tomes (Wiki, Reward token; captured): Look-at opens trek_rewards with
 * nothing chosen (templetrek_reward_selected 9), a click picks a reward - the cache scripts show
 * its ranges for each token - and Claim swaps the token for the amount its trek earned:
 *
 *   low + floor((high - low) * (points - 325) / (8000 - 325))
 *
 * The tome is a random skill's, in the token's colour; reading it gives that colour's XP.
 */
const Common = require("./Common.TempleTrekking");

const CHOSEN = new Map();
/** if_setevents OP1 (bit 1), as captured on trek_rewards:icons 0-8. */
const ICON_FLAGS = 1 << 1;

function tokenTier(itemId) {
  for (const direction of Object.values(Common.data.directions)) {
    for (const [tier, id] of Object.entries(direction.tokens)) if (id === itemId) return Number(tier);
  }
  return 0;
}

function lookAt(event) {
  const { player, item, itemId, slot } = event;
  if (!tokenTier(itemId)) return false;
  const { interfaces, rewards } = Common.data;
  CHOSEN.set(player, { item, itemId, reward: rewards.none });
  Common.varbit(player, "templetrek_reward_token_slot", slot);
  Common.varbit(player, "templetrek_reward_selected", rewards.none);
  const sender = player.getPacketSender();
  sender.sendInterface(interfaces.trek_rewards);
  // As live: the nine reward icons (cc_create children of icons) answer op 1.
  sender.sendInterfaceFlagsRange((interfaces.trek_rewards << 16) | interfaces["trek_rewards:icons"], 0, Common.data.rewards.slots.length - 1, ICON_FLAGS);
  return true;
}

/** The points the oldest token of this kind was earned with (the minimum if none is known), and the rest. Null if they can't be read. */
function oldestPoints(player, itemId) {
  const saved = player.getAttribute(Common.TOKEN_POINTS_ATTRIBUTE) ?? {};
  const list = saved[itemId] ?? [];
  const points = Array.isArray(list) ? Number(list[0] ?? Common.data.points.min) : NaN;
  return Number.isFinite(points) ? { points, left: { ...saved, [itemId]: list.slice(1) } } : null;
}

function count([low, high], points) {
  const { min, max } = Common.data.points;
  const clamped = Math.max(min, Math.min(max, points));
  return low + Math.floor(((high - low) * (clamped - min)) / (max - min));
}

function payout(itemId, amount, noted) {
  const { Item, ItemDefinition } = Common.core;
  const noteId = ItemDefinition.forId(itemId)?.getNoteId?.() ?? -1;
  return new Item(noted && noteId > 0 ? noteId : itemId, amount);
}

function itemName(itemId) {
  return Common.core.ItemDefinition.forId(itemId)?.getName?.() ?? "item";
}

/** Rolls reward slot `index` for a token of `tier` worth `points`: the items, and what to show. */
function roll(index, tier, points) {
  const { slots, tomes } = Common.data.rewards;
  const slot = slots[index];
  if (slot.random) return roll(Common.randomInt(0, slots.length - 2), tier, points);
  if (slot.tome) {
    const skill = Common.randomOf(Object.keys(tomes.items));
    const tome = tomes.items[skill][tier - 1];
    return { items: [payout(tome, 1, false)], itemId: tome, text: `You gain ${itemName(tome)} x 1.` };
  }
  const amount = count(slot.ranges[tier - 1], points);
  if (slot.herbs) {
    const low = Math.floor((2 * amount) / 3);
    const herb = Common.randomOf(slot.herbs);
    const items = [payout(herb, low, slot.noted), payout(slot.high, amount - low, slot.noted)];
    return { items, itemId: herb, text: `You gain ${itemName(herb)} x ${low} and ${itemName(slot.high)} x ${amount - low}.` };
  }
  if (slot.coal) {
    const iron = Math.floor(amount / 3);
    const items = [payout(slot.coal, amount - iron, slot.noted), payout(slot.iron, iron, slot.noted)];
    return { items, itemId: slot.coal, text: `You gain ${itemName(slot.coal)} x ${amount - iron} and ${itemName(slot.iron)} x ${iron}.` };
  }
  return { items: [payout(slot.item, amount, slot.noted)], itemId: slot.item, text: `You gain ${itemName(slot.item)} x ${amount}.` };
}

/** Puts in the pack what fits; the rest lands under the player. */
function give(player, item) {
  const { Item } = Common.core;
  const inventory = player.getInventory();
  const fits = inventory.getAddableAmount(item);
  if (fits > 0) inventory.add(new Item(item.getId(), fits), false);
  const rest = item.getAmount() - fits;
  if (rest > 0) Common.api.getItemOnGroundManager().registerLocation(player, new Item(item.getId(), rest), player.getLocation());
}

function claim(player) {
  const chosen = CHOSEN.get(player);
  if (!chosen || chosen.reward === Common.data.rewards.none) return;
  const inventory = player.getInventory();
  // The token looked at, also after it was moved in the pack.
  const slot = inventory.getItems().indexOf(chosen.item);
  const oldest = oldestPoints(player, chosen.itemId);
  // A deleted item stays in its slot as the same object, with id -1.
  if (slot < 0 || chosen.item.getId() !== chosen.itemId || !oldest) return;
  // One roll for each token: a refusal after the roll could be pressed again until the wanted reward came.
  const { items, itemId, text } = roll(chosen.reward, tokenTier(chosen.itemId), oldest.points);
  CHOSEN.delete(player);
  player.setAttribute(Common.TOKEN_POINTS_ATTRIBUTE, oldest.left);
  inventory.deleteAtSlot(slot, 1, false);
  for (const item of items) give(player, item);
  inventory.refreshItems();
  player.getPacketSender().sendInterfaceRemoval();
  Common.itemStatement(player, itemId, text);
}

function rewardsAction(event) {
  const { interfaces } = Common.data;
  if (event.groupId !== interfaces.trek_rewards) return;
  event.handled = true;
  const { player } = event;
  const chosen = CHOSEN.get(player);
  if (!chosen) return;
  if (event.childId === interfaces["trek_rewards:icons"] && Number.isInteger(event.slot) && event.slot >= 0 && event.slot < Common.data.rewards.slots.length) {
    chosen.reward = event.slot;
    Common.varbit(player, "templetrek_reward_selected", event.slot);
  } else if (event.childId === interfaces["trek_rewards:buybutton"]) {
    claim(player);
  }
}

/** Only the rewards interface closing ends the choice (opening it closes whatever was open). */
function interfaceClosed({ player, interfaceId }) {
  if (interfaceId === Common.data.interfaces.trek_rewards) CHOSEN.delete(player);
}

function readTome(event) {
  const { player, itemId, slot } = event;
  const { tomes } = Common.data.rewards;
  for (const [skill, ids] of Object.entries(tomes.items)) {
    const tier = ids.indexOf(itemId);
    if (tier < 0) continue;
    const xp = Common.randomInt(...tomes.xp[tier]);
    if (!player.getSkillManager().canGainExperience(Common.core.Skill[skill], xp, true)) {
      player.sendMessage("You cannot gain experience in that skill right now.");
      return true;
    }
    const inventory = player.getInventory();
    if (inventory.getItems()[slot]?.getId?.() !== itemId) return true;
    inventory.setItem(slot, new Common.core.Item(-1, 0));
    inventory.refreshItems();
    player.getSkillManager().addExperience(Common.core.Skill[skill], xp, true);
    const name = skill.charAt(0) + skill.slice(1).toLowerCase();
    Common.itemStatement(player, itemId, `After reading the magical tome, you gain some experience in ${name}. The book magically disappears.`);
    return true;
  }
  return false;
}

function attachRewards(api) {
  api.onItemAction("Reward token", { "Look-at": lookAt });
  for (const skill of Object.keys(Common.data.rewards.tomes.items)) {
    api.onItemAction(`${skill.charAt(0)}${skill.slice(1).toLowerCase()} tome`, { Read: readTome });
  }
  api.onInterfaceActionClick(rewardsAction);
  api.onCustomEvent("interface:closed", interfaceClosed);
}

module.exports = { attachRewards, count };
