// Void Knights' Reward Options (cache interface 243). Client scripts 2771/2776 draw every row
// from the cache: enum 2285 names the 32 options, enum 2286 their point costs, varp 261 the
// points. Picking a row then Confirm creates a dynamic child of 243:6 whose slot is the option,
// so the server gets that click and grants the reward. Costs, requirements, XP and pack contents
// match https://oldschool.runescape.wiki/w/Void_Knights%27_Reward_Options.

const { gone } = require("../../world/ScopedTalks");

const MAIN_MODAL = (161 << 16) | 16;
const CHATBOX = (162 << 16) | 568;
const STATEMENT = 229;
const CONTINUE = 4;
const OPEN_MAIN_MODAL = 2524;
const SEAL_SOUND = 1374;
let exchanges = new WeakMap();
const receipts = new WeakMap();
const receiptMounts = new WeakSet();

const POINTS_ATTRIBUTE = "pest-control:points";
const XP_LOCKED_ATTRIBUTE = "skills:xp-locked";
const MAX_COMMENDATIONS = 4000;
const REWARD_INTERFACE = 243;
const CONFIRM_UID = (REWARD_INTERFACE << 16) | 6;
const POINTS_VARP = 261;
const OP1_TRANSMIT = 1 << 1;
const SKILL_LEVEL = 25;
const VOID_COMBAT_LEVEL = 42;
const VOID_PRAYER_LEVEL = 22;

let core = null;
let pluginApi = null;

function getPoints(player) {
  const points = Number(player?.getAttribute?.(POINTS_ATTRIBUTE));
  return Number.isFinite(points) ? points : 0;
}

/** `sendVarp: false` leaves varp 261 for the reward shop to send when it opens (the Dodgy Squire, rec 4013). */
function setPoints(player, points, { sendVarp = true } = {}) {
  player.setAttribute(POINTS_ATTRIBUTE, Math.max(0, Math.min(MAX_COMMENDATIONS, Math.trunc(points))));
  if (sendVarp) player.getPacketSender?.()?.sendConfig?.(POINTS_VARP, getPoints(player));
}

// Option -> reward, in enum 2285's order. Skills are cache stat ids, as script 2776 passes them.
function buildRewards() {
  const I = core.ItemIdentifiers;
  const rewards = [];
  for (const stat of [0, 2, 1, 4, 6, 3, 5]) {
    for (const [points, bonus] of [[1, 1], [10, 1.01], [100, 1.1]]) rewards.push({ stat, points, bonus });
  }
  rewards.push(
    { points: 30, skill: "HERBLORE", pack: () => [
      [I.GRIMY_HARRALANDER, roll(2, 4)], [I.GRIMY_RANARR_WEED, roll(2, 3)], [I.GRIMY_TOADFLAX, roll(1, 4)],
      [I.GRIMY_IRIT_LEAF, roll(2, 4)], [I.GRIMY_AVANTOE, roll(1, 4)], [I.GRIMY_KWUARM, roll(1, 5)],
    ].map(([id, amount]) => [core.ItemDefinition.forId(id).getNoteId(), amount]) },
    { points: 15, skill: "MINING", pack: () => [[I.COAL, 25], [I.IRON_ORE, 18]]
      .map(([id, amount]) => [core.ItemDefinition.forId(id).getNoteId(), amount]) },
    { points: 15, skill: "FARMING", pack: () => [rollSeed(), rollSeed(), rollSeed()] },
  );
  for (const [item, points] of [
    [I.VOID_KNIGHT_MACE, 250], [I.VOID_KNIGHT_TOP, 250], [I.VOID_KNIGHT_ROBE, 250], [I.VOID_KNIGHT_GLOVES, 150],
    [I.VOID_MAGE_HELM, 200], [I.VOID_RANGER_HELM, 200], [I.VOID_MELEE_HELM, 200],
  ]) rewards.push({ points, voidItem: true, pack: () => [[item, 1]] });
  rewards.push({ points: 10, seal: true, pack: () => [[I.VOID_SEAL_8_, 1]] });
  return rewards;
}

function roll(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

// Seed pack: three rolls on this table, weights out of 1,061 (doubled for the two 0.5s).
function seedTable() {
  const I = core.ItemIdentifiers;
  return [
    [I.SPIRIT_SEED, 1, 2], [I.MAGIC_SEED, 1, 2], [I.YEW_SEED, 1, 16], [I.MAPLE_SEED, 1, 20],
    [I.WILLOW_SEED, 1, 40], [I.ACORN, 1, 60], [I.RANARR_SEED, 1, 40], [I.SWEETCORN_SEED, 3, 240],
    [I.STRAWBERRY_SEED, 2, 180], [I.LIMPWURT_SEED, 2, 200], [I.WATERMELON_SEED, 2, 180],
    [I.TOMATO_SEED, 6, 220], [I.CABBAGE_SEED, 9, 200], [I.ONION_SEED, 11, 200], [I.POTATO_SEED, 14, 400],
    [I.SNAPE_GRASS_SEED, 2, 120], [I.CELASTRUS_SEED, 1, 1], [I.REDWOOD_TREE_SEED, 1, 1],
  ];
}

function rollSeed() {
  const table = seedTable();
  let pick = Math.random() * table.reduce((sum, [, , weight]) => sum + weight, 0);
  for (const [id, amount, weight] of table) if ((pick -= weight) < 0) return [id, amount];
  return table[table.length - 1].slice(0, 2);
}

// Script 2786: floor(level^2 / 600) x 35 (Attack, Strength, Defence, Hitpoints), x 32 (Ranged,
// Magic), x 18 (Prayer) per point.
function xpPerPoint(stat, level) {
  const factor = stat === 4 || stat === 6 ? 32 : stat === 5 ? 18 : 35;
  return Math.floor((level * level) / 600) * factor;
}

function statSkill(stat) {
  return core.Skill.values().find((skill) => skill.getClientId() === stat);
}

function sendExperienceRewards(player) {
  const experience = Object.fromEntries([0, 2, 1, 4, 6, 3, 5].map((stat) => {
    const skill = statSkill(stat);
    const base = xpPerPoint(stat, player.getSkillManager().getMaxLevel(skill));
    const { multiplier } = core.PluginManager.emitCanGainExperience(player, skill, base, true);
    const xp = base * core.GameConstants.EXPERIENCE_MULTIPLIER * multiplier;
    return [skill.getName(), Math.floor(xp * 10 + 1e-6) / 10];
  }));
  player.getSession().sendClientPacket(core.encodePluginMessage("pest-control", { xpPerPoint: experience }));
}

function openRewards(player) {
  dismissReceipt(player, receipts.get(player));
  const sender = player.getPacketSender();
  sendExperienceRewards(player);
  sender.sendConfig(POINTS_VARP, getPoints(player));
  sender.sendInterfaceScript(OPEN_MAIN_MODAL, [-1, -1]);
  sender.sendInterface(REWARD_INTERFACE);
  sender.sendInterfaceFlagsRange(CONFIRM_UID, 0, 31, OP1_TRANSMIT);
  const mount = sender.getSubInterfaceAt(MAIN_MODAL);
  if (mount?.groupId !== REWARD_INTERFACE) return;
  exchanges.set(player, {
    mount, session: player.getSession(), tile: player.getLocation().clone(),
    serial: player.getTeleportSerial(), teleports: player.getTeleportStarts(),
    force: player.getForceMovementGeneration(), block: player.getMovementQueue().getBlockMovementGeneration(),
    writes: sender.getBusyWrites(), opens: sender.getInterruptibleInterfaceOpens(), main: player.getInterfaceOpens(),
  });
}

// The client only offers Confirm on a reward it lets you claim; these checks repeat its own
// (scripts 2779/2781) with the cache's messages.
function refusal(player, reward) {
  const skills = player.getSkillManager();
  const { Skill } = core;
  if (reward.stat !== undefined) {
    if (player.getAttribute(XP_LOCKED_ATTRIBUTE) === true)
      return "Unlock experience with ::lockxp before claiming an XP reward.";
    const skill = statSkill(reward.stat);
    if (skills.getMaxLevel(skill) < SKILL_LEVEL)
      return `The Void Knights will not offer training in skills for which you have a level under ${SKILL_LEVEL}.`;
    // An XP gate (the Character Summary's combat-XP lock, a minigame's no-XP rule) would drop the
    // gain after the points were spent.
    const xp = xpPerPoint(reward.stat, skills.getMaxLevel(skill)) * reward.points * reward.bonus;
    // "minigame:xp-reward": a world mode may refuse the minigame's bought experience.
    const claim = { player, minigame: "pest-control", allow: true };
    pluginApi.emitCustomEvent("minigame:xp-reward", claim);
    if (!claim.allow) return claim.message ?? "You can't claim experience rewards on this character.";
    if (!skills.canGainExperience(skill, xp, true))
      return "You can't gain experience in that skill right now.";
  } else if (reward.skill && skills.getCurrentLevel(Skill[reward.skill]) < SKILL_LEVEL) {
    return `You need level ${SKILL_LEVEL} ${Skill[reward.skill].getName()} to purchase that item.`;
  } else if (reward.voidItem && (skills.getMaxLevel(Skill.PRAYER) < VOID_PRAYER_LEVEL ||
      [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC, Skill.HITPOINTS]
        .some((skill) => skills.getMaxLevel(skill) < VOID_COMBAT_LEVEL))) {
    return "You need level 42 in Attack, Strength, Defence, Ranged, Magic and Hitpoints, and level 22 Prayer, to purchase that item.";
  }
  if (getPoints(player) < reward.points) return `You need ${reward.points} points to claim that reward.`;
  return null;
}

// A pack can roll the same seed three times. Check the combined stack before spending
// anything, including when the other items in the pack would fit.
function fits(player, items) {
  const inventory = player.getInventory();
  if (items.length === 1 && !core.ItemDefinition.forId(items[0][0]).isStackable()) {
    return inventory.getFreeSlots() >= items[0][1];
  }
  const planned = new inventory.constructor(player);
  planned.setItems(inventory.getCopiedItems());
  for (const [id, amount] of items) {
    const item = new core.Item(id, amount);
    if (planned.getAddableAmount(item) < amount) return false;
    planned.add(item, false);
  }
  return true;
}

function claimReward(player, option, exchange) {
  if (!Number.isInteger(option)) return false;
  const reward = buildRewards()[option];
  if (!reward) return false;
  const problem = refusal(player, reward);
  if (problem) {
    player.sendMessage(problem);
    return false;
  }
  if (reward.stat !== undefined) {
    // Exact, as the wiki's tables (353.5 for 10 points at level 25); addExperience keeps the tenths.
    const skill = statSkill(reward.stat);
    const xp = xpPerPoint(reward.stat, player.getSkillManager().getMaxLevel(skill)) * reward.points * reward.bonus;
    setPoints(player, getPoints(player) - reward.points);
    player.getSkillManager().addExperience(skill, xp, true);
    sendExperienceRewards(player);
    return true;
  }
  const items = reward.pack();
  const inventory = player.getInventory();
  if (!fits(player, items)) {
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }
  setPoints(player, getPoints(player) - reward.points, { sendVarp: !reward.seal });
  for (const [id, amount] of items) {
    const before = inventory.getAmount(id);
    inventory.adds(id, amount);
    const credited = Math.max(0, inventory.getAmount(id) - before);
    if (credited > 0) pluginApi.emitCustomEvent("collection-log:obtain", {
      player, itemId: id, amount: credited, suppressSound: reward.seal === true,
    });
  }
  if (reward.seal && exchange && current(player, exchange)) {
    player.getPacketSender().sendConfig(POINTS_VARP, getPoints(player));
    showReceipt(player, exchange);
  }
  return true;
}

function current(player, exchange) {
  const sender = player.getPacketSender();
  const movement = player.getMovementQueue();
  return exchanges.get(player) === exchange && player.getSession() === exchange.session
    && player.getInterfaceId() === REWARD_INTERFACE && sender.getSubInterfaceAt(MAIN_MODAL) === exchange.mount
    && player.getInterfaceOpens() === exchange.main && sender.getInterruptibleInterfaceOpens() === exchange.opens
    && !sender.hasModalInterface(REWARD_INTERFACE) && !sender.hasInputPrompt()
    && !sender.isBusyModal() && sender.getBusyWrites() === exchange.writes
    && !gone(player) && !player.isLeavingWorld() && !player.isQueuedToLeave() && !player.isLocked()
    && core.World.isPlayerSessionConnected(player) && !core.Server.isShuttingDown()
    && player.getTeleportSerial() === exchange.serial && player.getTeleportStarts() === exchange.teleports
    && player.getLocation().equals(exchange.tile) && player.getForceMovementGeneration() === exchange.force
    && !movement.isMovementBlocked() && movement.getBlockMovementGeneration() === exchange.block;
}

function confirmReward({ player, slot, action, opId = action, clickedMount, subOpId }) {
  const exchange = exchanges.get(player);
  if (!exchange || action !== 1 || opId !== 1 || subOpId || clickedMount !== exchange.mount) return;
  if (!current(player, exchange)) {
    exchanges.delete(player);
    return;
  }
  claimReward(player, slot, exchange);
}

// da2b210f t51. The next open at t57 is another Exchange, not a timed return.
function showReceipt(player, exchange) {
  const sender = player.getPacketSender();
  exchanges.delete(player);
  sender.sendSoundEffect(SEAL_SOUND, 1, 0);
  if (!sender.closeSubInterfaceMount(exchange.mount)) return;
  player.setInterfaceId(-1);
  const receipt = {};
  receipts.set(player, receipt);
  const text = "The Void Knight has given you a Void Knight Seal.<br>"
    + "<col=7f0000>Remaining Void Knight Commendation Points: " + getPoints(player) + "</col>";
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.StatementDialogue(0, text),
    new core.ActionDialogue(1, { execute: () => dismissReceipt(player, receipt) }),
  ), receipt);
  rememberReceipt({ player });
}

function dismissReceipt(player, receipt) {
  if (!receipt || receipts.get(player) !== receipt) return;
  receipts.delete(player);
  player.getPacketSender().closeChatboxFor(receipt, receipt.mount);
  const manager = player.getDialogueManager();
  if (manager.getOwner() === receipt) manager.reset();
}

// Play redraws the visible statement under the same owner. Keep the old mount retired
// even after the dialogue is gone, since its reply can still be in the turn queue.
function rememberReceipt({ player }) {
  const receipt = receipts.get(player);
  if (!receipt) return;
  const sender = player.getPacketSender();
  const mount = sender.getSubInterfaceAt(CHATBOX);
  if (sender.getChatboxOwner() !== receipt || player.getDialogueManager().getOwner() !== receipt
      || mount?.groupId !== STATEMENT) return dismissReceipt(player, receipt);
  receipt.mount = mount;
  receiptMounts.add(mount);
}

function rewardInput(input) {
  const { player, packet, clickedMount } = input;
  if (!receipts.has(player) && !exchanges.has(player) && !receiptMounts.has(clickedMount)) return;
  if (player.getPacketSender().hasInputPrompt()) {
    exchanges.delete(player);
    dismissReceipt(player, receipts.get(player));
  }
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  if (group !== STATEMENT || clickedMount === undefined) return;
  const receipt = receipts.get(player);
  if (!receipt && !receiptMounts.has(clickedMount)) return;
  const sender = player.getPacketSender();
  const active = sender.getSubInterfaceAt(CHATBOX);
  if (receipt && (sender.getChatboxOwner() !== receipt || player.getDialogueManager().getOwner() !== receipt
      || active !== receipt.mount)) dismissReceipt(player, receipt);
  if (clickedMount !== active && (receiptMounts.has(clickedMount) || receiptMounts.has(active))) {
    input.handled = true;
    return;
  }
  // A widget op on an ordinary statement otherwise runs the generic option fallback,
  // which removes every modal. Dismiss just this receipt, even beside a newer window.
  if (packet.type === "widget_action" && receipt && receipts.get(player) === receipt) {
    input.handled = true;
    if (packet.childId === CONTINUE && packet.buttonNum === 1) dismissReceipt(player, receipt);
  }
}

function closed({ player, interfaceId }) {
  if (interfaceId === REWARD_INTERFACE) exchanges.delete(player);
  if (interfaceId === STATEMENT) dismissReceipt(player, receipts.get(player));
}

function forgetExchange({ player }) {
  exchanges.delete(player);
  dismissReceipt(player, receipts.get(player));
}

function shutdown() {
  // A cancelled shutdown must not revive an earlier purchase.
  exchanges = new WeakMap();
}

function initRewards(api) {
  pluginApi = api;
  core = api.core;
  api.onCustomEvent?.("interface:closed", closed);
  api.onCustomEvent?.("player:input", rewardInput);
  api.onCustomEvent?.("gameframe:ready", rememberReceipt);
  api.onPlayerDisconnect?.(forgetExchange);
  api.onPlayerLogout?.(forgetExchange);
  api.onServerShutdown?.(shutdown);
}

module.exports = {
  POINTS_ATTRIBUTE,
  MAX_COMMENDATIONS,
  CONFIRM_UID,
  getPoints,
  setPoints,
  initRewards,
  openRewards,
  confirmReward,
  _test: { claimReward, xpPerPoint, buildRewards, seedTable },
};
