"use strict";

// What a bot leaves when it dies in the Wilderness. Killed by a real player (or a player's
// follow_player companion), its drop goes to that player alone, with blood money by its PvP profile
// on a PvP world (Presets); killed by anything else it drops nothing, so bots fighting bots do not
// litter the Wilderness with their kits. Elsewhere a bot dies as any player does.

const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const { Wilderness } = require("../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const { ATTR_BOT_OWNER } = require("../player-sdk/Server.PlayerSdk");
const LootKeys = require("../items/LootKeys.plugin");
const Presets = require("../modes/pvp/Presets.PvpMode");

const ATTR_RECRUIT_OWNER_USERNAME = ATTR_BOT_OWNER;

let World = null;
let ItemOnGroundManager = null;

/** Called once at register, before any death-loot event fires. */
function initBotDeathLootCoreAccess(api) {
  World = api.getWorld();
  ItemOnGroundManager = api.getItemOnGroundManager();
}

const PROFILE_LOOT_RULES = Object.freeze({
  novice: Object.freeze({
    bloodMoney: 75,
  }),
  standard: Object.freeze({
    bloodMoney: 150,
  }),
  veteran: Object.freeze({
    bloodMoney: 300,
  }),
  elite: Object.freeze({
    bloodMoney: 500,
  }),
});

const deathLootPlans = new WeakMap();

function getProfileLootRules(profileId) {
  return PROFILE_LOOT_RULES[String(profileId ?? "").toLowerCase()] ?? PROFILE_LOOT_RULES.standard;
}

function isRealPlayer(player) {
  return player?.isRegistered?.() === true && player?.isPlayerBot?.() !== true;
}

function isRecruitedBy(victim, player) {
  const ownerUsername = victim?.getAttribute?.(ATTR_RECRUIT_OWNER_USERNAME);
  const username = player?.getUsername?.();
  return typeof ownerUsername === "string" && typeof username === "string" &&
    ownerUsername.toLowerCase() === username.toLowerCase();
}

function isEligibleBotRewardKill(killer, victim) {
  return isRealPlayer(killer) && !isRecruitedBy(victim, killer) &&
    Wilderness.isIn?.(killer) === true && Wilderness.isIn?.(victim) === true;
}

function shouldSuppressDefaultBotDrops(victim) {
  // Other areas use normal server deaths; only Wilderness bots have custom rewards.
  return victim?.isPlayerBot?.() === true && Wilderness.isIn(victim);
}

function resolveProfileId(victim, runtime) {
  return runtime?.statesByName?.get?.(victim?.getUsername?.())?.pvp?.profileId ?? "standard";
}

function resolveBloodMoneyRecipient(killer) {
  if (!killer) {
    return null;
  }
  if (isRealPlayer(killer)) {
    return {
      recipient: killer,
      viaBot: null,
    };
  }
  if (killer?.isPlayerBot?.() !== true) {
    return null;
  }

  const ownerUsername = killer.getAttribute?.(ATTR_RECRUIT_OWNER_USERNAME);
  if (!ownerUsername) {
    return null;
  }

  const owner = World.getPlayerByName(ownerUsername);
  if (!isRealPlayer(owner)) {
    return null;
  }

  return {
    recipient: owner,
    viaBot: killer,
  };
}

function rewardBloodMoney(killer, victim, amount) {
  // Blood money is the PvP world's currency (PvpMode turns on the PK shops' prices in it); OSRS only has it
  // in Deadman Mode, so a regular world's bot kills pay none.
  if (Presets.isEnabled() !== true) {
    return;
  }
  const payout = resolveBloodMoneyRecipient(killer);
  if (!payout?.recipient || amount <= 0) {
    return;
  }

  const recipient = payout.recipient;
  const viaBot = payout.viaBot;
  if (
    recipient.getInventory?.().contains?.(ItemIdentifiers.BLOOD_MONEY) ||
    (recipient.getInventory?.().getFreeSlots?.() ?? 0) > 0
  ) {
    recipient.getInventory().adds(ItemIdentifiers.BLOOD_MONEY, amount);
  } else {
    ItemOnGroundManager.registerNonGlobals(
      recipient,
      new Item(ItemIdentifiers.BLOOD_MONEY, amount),
      victim.getLocation?.()?.clone?.() ?? victim.getLocation?.()
    );
  }
  if (viaBot) {
    recipient.getPacketSender?.().sendMessage?.(
      `${viaBot.getUsername?.() ?? "Your bot"} has given you ${amount} blood money from his kill.`
    );
    return;
  }
  recipient
    .getPacketSender?.()
    .sendMessage?.(`You've received ${amount} blood money for that kill!`);
}

function getOrCreateDeathLootPlan(victim, killer, runtime) {
  let plan = deathLootPlans.get(victim);
  if (plan) {
    return plan;
  }

  const canRewardKiller = isEligibleBotRewardKill(killer, victim);
  const profileId = resolveProfileId(victim, runtime);
  const rules = getProfileLootRules(profileId);
  if (canRewardKiller) {
    rewardBloodMoney(killer, victim, rules.bloodMoney);
  }

  plan = {
    killer: canRewardKiller ? killer : null,
  };
  deathLootPlans.set(victim, plan);
  return plan;
}

function botKillCurrency(player, killer, itemId) {
  return (itemId === ItemIdentifiers.COINS || itemId === ItemIdentifiers.BLOOD_MONEY) &&
    player?.isPlayerBot?.() === true && killer?.isPlayerBot?.() === true;
}

function filterDeathLoot(event) {
  if (botKillCurrency(event.player, event.killer, event.itemId)) event.allow = false;
}

function handleBotDeathItemDrop(event, runtime) {
  const victim = event?.player;
  if (botKillCurrency(victim, event?.killer, event?.item?.getId?.())) {
    event.handled = true;
    return;
  }
  if (!shouldSuppressDefaultBotDrops(victim)) {
    return;
  }

  const plan = getOrCreateDeathLootPlan(
    victim,
    event?.killer,
    runtime
  );
  const selectedDrop = plan?.killer && event.dropEligible;

  // Use the same skull/protection eligibility for equipped and carried items as players.
  if (selectedDrop && LootKeys.isEligibleKill(event.killer, victim)) {
    return;
  }

  event.handled = true;
  if (!selectedDrop) {
    return;
  }

  const location = event?.location ?? victim?.getLocation?.()?.clone?.();
  if (!location) {
    return;
  }

  ItemOnGroundManager.registerNonGlobals(
    plan.killer,
    event.item?.clone?.() ?? new Item(event.item.getId(), event.item.getAmount?.() ?? 1),
    location
  );
}

function clearBotDeathLootPlan(victim) {
  if (victim) {
    deathLootPlans.delete(victim);
  }
}

module.exports = {
  initBotDeathLootCoreAccess,
  clearBotDeathLootPlan,
  handleBotDeathItemDrop,
  filterDeathLoot,
};
