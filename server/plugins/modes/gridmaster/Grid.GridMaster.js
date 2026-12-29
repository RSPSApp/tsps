/**
 * The grid itself: each tile's progress and each reward claimed (saved), the variables the
 * client's own scripts draw them from (their layout: Data.GridMaster), the grid interface
 * (`::grid`) and its Claim button.
 *
 * Claim is script 8127: if_triggeroplocal on component 926:20 with [grid, reward slot, choice],
 * the choice counted from 0 (seen from the web client). Complete Tutorial, on the tutorial's last
 * step (script 8159), is if_triggeroplocal on 926:21 with nothing; the client draws the tutorial
 * over the grid while `bingo_tutorial` is 3 or less (script 8093).
 *
 * As recorded on Grid Master worlds (rsprox, rev 234, e.g. 3275): a finished tile is a chat line,
 * the banner and jingle 283, and flashes the minimap orb (`bingo_icon_flash`) until the grid is
 * next opened; the orb is if_triggeroplocal on 160:1; a finished row or column says nothing. A
 * claim that gives items needs a bank or the Sage; a quest reward asks first; the grid closes, four sounds play, and five ticks
 * later come the message box and the grid again.
 *
 * Events:
 *   "gridmaster:progress" { player, tile, amount?, bit? }  adds `amount` (1) to a tile's count,
 *                                                          or sets part `bit` of a bit-counted one
 *   "gridmaster:is-playing" { player } -> playing         for the task engine, which completes
 *   "gridmaster:tiles" { player } -> { complete, parts }  the tiles (modes/leaguetasks)
 *   "gridmaster:relics" { player } -> keys                the claimed perks (modes/leaguerelics)
 *   "gridmaster:reward-claimed" { player, slot, reward }   for the units that give a reward's effect
 */
const Common = require("./Common.GridMaster");
const Data = require("./Data.GridMaster");
const { triggerInts } = require("../../interface/widgetGroup");

/** { progress: { tile: count or bit set }, claimed: { slot: choice + 1 }, flash: a tile since the grid was opened } */
const STATE_ATTRIBUTE = "gridmaster:state";
const GROUP = 926;
const CLAIM_COMPONENT = (GROUP << 16) | 20;
const TUTORIAL_COMPONENT = (GROUP << 16) | 21;
const CLOSE_COMPONENT = (GROUP << 16) | 3;
const CLOSE_SLOT = 11;
const ORB_COMPONENT = (160 << 16) | 1;
const FLAG_OP1 = 1 << 1;
const FLAG_SCRIPT_TRIGGER = 1 << 23;
const COMPLETE_COLOUR = "<col=035920>";
/** The tutorial tile's task row (action_bingo_tutorial), and the first `bingo_tutorial` value without the tutorial. */
const TUTORIAL_ACTION = 6810;
const TUTORIAL_DONE = 4;
const TUTORIAL_ATTRIBUTE = "gridmaster:tutorial";
const DESIGNER_GROUP = 679;
const WELCOME_CONTINUE = (925 << 16) | 13;
const WELCOME_LOGOUT = (925 << 16) | 14;
/** The gameframe's floating panel (as the quest journal uses): the grid stays open while playing. */
const FLOATER_UID = (161 << 16) | 18;

function grid() {
  return Data.load(Common.core.CacheDefinitions);
}

function state(player) {
  const saved = player.getAttribute(STATE_ATTRIBUTE);
  return { progress: { ...saved?.progress }, claimed: { ...saved?.claimed }, flash: saved?.flash === true };
}

function bits(value) {
  let count = 0;
  for (let rest = value; rest > 0; rest >>>= 1) count += rest & 1;
  return count;
}

/** How far a tile's saved value is, in the units its `count` is in. */
function amountOf(tile, value = 0) {
  return tile.bitcount ? bits(value) : value;
}

function isComplete(saved, tile) {
  return amountOf(tile, saved.progress[tile.id]) >= tile.count;
}

/** Whether the tile, or every tile of the line, that pays `slot` is complete. */
function isEarned(saved, slot) {
  const { tiles, lines } = grid();
  const line = lines.find((entry) => entry.slot === slot);
  if (line) return line.tiles.every((id) => isComplete(saved, tiles[id]));
  const tile = tiles.find((entry) => entry.slot === slot);
  return Boolean(tile) && isComplete(saved, tile);
}

/** The Grid Points of `tiles` completed in a saved state. */
function pointsOf(tiles, saved) {
  return tiles.reduce((sum, tile) => sum + (isComplete(saved, tile) ? tile.points : 0), 0);
}

function points(saved) {
  return pointsOf(grid().tiles, saved);
}

/** The rewards the character has claimed, one per slot. */
function claimedRewards(player) {
  const { slots } = grid();
  return Object.entries(state(player).claimed).map(([slot, taken]) => slots[slot]?.[taken - 1]).filter(Boolean);
}

/** A name as a league relic's key ("Banker's Note" -> "banker-s-note" is league-relics.json's "bankers-note"). */
function relicKey(name) {
  return String(name).toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** `gridmaster:relics`: the claimed perks, as the league relics' keys (modes/leaguerelics applies them). */
function relicsQuery(query) {
  if (Common.isPlaying(query?.player)) query.keys = claimedRewards(query.player).filter((reward) => reward.relic).map((reward) => relicKey(reward.name));
}

/** 5x, and each claimed XP reward's percentage added to it. */
function xpMultiplier(player) {
  const extra = claimedRewards(player).reduce((sum, reward) => sum + reward.xpAllStats, 0);
  return 1 + (Common.DATA.xpBasePercent + extra) / 100;
}

/** Slots claimed but not delivered yet. Not saved: a login in between sends every claimed perk. */
const undelivered = new WeakMap();

/** The delivered perks as the client's scripts test them: each relic struct's bit, 32 to a varp. */
function perkFlags(player) {
  const { enum: enumId, varps } = Common.DATA.perkFlags;
  const bitOf = Common.core.CacheDefinitions.getEnumValues(enumId);
  const values = varps.map(() => 0);
  const { slots } = grid();
  for (const [slot, taken] of Object.entries(state(player).claimed)) {
    if (undelivered.get(player)?.has(Number(slot))) continue;
    const reward = slots[slot]?.[taken - 1];
    const bit = reward?.relic ? bitOf.get(reward.relic) : undefined;
    if (bit !== undefined) values[bit >> 5] |= 1 << (bit % 32);
  }
  return values;
}

function sendPerkFlags(player) {
  const { varps } = Common.DATA.perkFlags;
  perkFlags(player).forEach((value, index) => player.getPacketSender().sendConfig(Common.core.CacheDefinitions.getVarpId(varps[index]), value));
}

/** Everything the client's grid scripts read. */
function variables(saved) {
  const { tiles } = grid();
  const complete = [0, 0];
  const claimed = [0, 0, 0, 0, 0, 0];
  for (const tile of tiles) if (isComplete(saved, tile)) complete[tile.id >> 5] |= 1 << (tile.id % 32);
  for (const [slot, taken] of Object.entries(saved.claimed)) claimed[slot >> 4] |= taken << ((slot % 16) * 2);
  const progress = tiles.map((tile) => (tile.bitcount ? saved.progress[tile.id] ?? 0 : Math.min(saved.progress[tile.id] ?? 0, tile.count)));
  return { complete, claimed, progress, points: points(saved) };
}

function sync(player) {
  const { CacheDefinitions } = Common.core;
  const sender = player.getPacketSender();
  const { featureFlag, perkFlags: perks } = Common.DATA;
  const saved = state(player);
  const values = variables(saved);
  sender.sendVarbit(CacheDefinitions.getVarbitId("bingo_tutorial"), tutorial(player).stage);
  sender.sendConfig(CacheDefinitions.getVarpId(featureFlag.varp), featureFlag.value);
  sender.sendConfig(CacheDefinitions.getVarpId(perks.enumVarp), perks.enum);
  sendPerkFlags(player);
  sender.sendInterfaceFlagsRange(ORB_COMPONENT, 0, 0, FLAG_SCRIPT_TRIGGER);
  sender.sendVarbit(CacheDefinitions.getVarbitId("bingo_initial_setup_done"), 1);
  sender.sendVarbit(CacheDefinitions.getVarbitId("bingo_icon_flash"), saved.flash || tutorial(player).stage === 2 ? 1 : 0);
  values.complete.forEach((value, index) => sender.sendConfig(CacheDefinitions.getVarpId(`bingo_challenge_complete_var_${index}`), value));
  values.claimed.forEach((value, index) => sender.sendConfig(CacheDefinitions.getVarpId(`bingo_rewards_perm_${index}`), value));
  values.progress.forEach((value, tile) => sender.sendVarbit(CacheDefinitions.getVarbitId(`bingo_challenge_progress_${tile}`), value));
  // Live moves `_claimed` up to `_completed` a tick later; the grid's point total is the same.
  sender.sendConfig(CacheDefinitions.getVarpId("event_points_completed"), values.points);
  sender.sendConfig(CacheDefinitions.getVarpId("event_points_claimed"), values.points);
  const xpBonus = claimedRewards(player).reduce((sum, reward) => sum + reward.xpAllStats, 0);
  sender.sendConfig(CacheDefinitions.getVarpId("event_rewards_temp_0"), xpBonus);
}

function tutorialTile() {
  return grid().tiles.find((tile) => tile.action === TUTORIAL_ACTION);
}

/** Adds to a tile's progress; announces the tile, and any line it finishes, once. */
function progress({ player, tile: id, amount = 1, bit }) {
  if (!Common.isPlaying(player)) return;
  const tile = grid().tiles[id];
  if (!tile) return;
  const saved = state(player);
  if (isComplete(saved, tile)) return;
  const before = saved.progress[id] ?? 0;
  if (tile.bitcount) {
    if (!Number.isInteger(bit) || bit < 0 || bit >= tile.count) return;
    saved.progress[id] = before | (1 << bit);
  } else {
    if (!(amount > 0)) return;
    saved.progress[id] = Math.min(tile.count, before + Math.floor(amount));
  }
  if (saved.progress[id] === before) return;
  const complete = isComplete(saved, tile);
  if (complete) saved.flash = true;
  player.setAttribute(STATE_ATTRIBUTE, saved);
  sync(player);
  const name = `${COMPLETE_COLOUR}${tile.name}</col>`;
  if (!complete) {
    player.getPacketSender().sendMessage(Common.message("tileProgress", { name, done: amountOf(tile, saved.progress[id]), count: tile.count }));
    return;
  }
  player.getPacketSender().sendMessage(Common.message("tileComplete", { name }));
  Common.api.emitCustomEvent("notification:show", {
    player, title: Common.message("popupTitle"), text: Common.message("popupText", { name: tile.name }),
    colour: Common.DATA.popup.colour, jingle: Common.DATA.popup.jingle,
  });
}

function playing(query) {
  if (Common.isPlaying(query?.player)) query.playing = true;
}

/** `gridmaster:tiles`: the completed tiles' ids, and each bit-counted tile's parts done. */
function tilesQuery(query) {
  if (!Common.isPlaying(query?.player)) return;
  const saved = state(query.player);
  query.complete = grid().tiles.filter((tile) => isComplete(saved, tile)).map((tile) => tile.id);
  query.parts = Object.fromEntries(grid().tiles.filter((tile) => tile.bitcount).map((tile) => [tile.id, saved.progress[tile.id] ?? 0]));
}

/** A reward's items (pairs of obj and amount): the inventory, else the bank. */
function giveItems(player, reward) {
  const { Item, Bank } = Common.core;
  const inventory = player.getInventory();
  for (let n = 0; n + 1 < reward.objects.length; n += 2) {
    const item = new Item(reward.objects[n], reward.objects[n + 1]);
    if (inventory.getFreeSlots() === 0 && !(item.getDefinition().isStackable() && inventory.contains(item.getId()))) {
      const bank = player.getBank(Bank.getTabForItem(player, item.getId()));
      if (bank.getAddableAmount(item) >= item.getAmount()) {
        bank.add(item, false);
        continue;
      }
    }
    // Into the inventory; with a full bank too, to the ground (`forceAdd`).
    inventory.forceAdd(player, item);
  }
}

/** The recorded message box for a claim: the reward's own wording, else by its kind. */
function claimedText(reward) {
  const { claimedMessages } = Common.DATA;
  if (Object.hasOwn(claimedMessages, reward.name)) return claimedMessages[reward.name];
  const name = reward.name.replace(/;$/, "");
  if (reward.quests.length) return Common.message("unlocked", { name });
  return Common.message(reward.objects.length ? "received" : "claimed", { name });
}

/** Whether the claim hands over items (an item relic's come from modes/leaguerelics) and may not here. */
function needsBank(player, reward) {
  if (!reward.objects.length && !Common.DATA.itemRelics.includes(reward.name)) return false;
  const bank = { player, distance: Common.DATA.bankReach, near: false };
  Common.api.emitCustomEvent("league:near-bank", bank);
  if (bank.near) return false;
  // `gridmaster:near-sage` (Sage), which requires this unit, so it cannot be required back.
  const sage = { player, near: false };
  Common.api.emitCustomEvent("gridmaster:near-sage", sage);
  return !sage.near;
}

function say(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

/** Why slot `slot` cannot be claimed as `reward` now, or null. */
function refusal(player, saved, slot, reward) {
  if (saved.claimed[slot]) return Common.message("alreadyClaimed");
  if (!isEarned(saved, slot)) return Common.message("notComplete");
  // Three tiles offer the same three tool relics: each is taken once.
  if (reward.relic && claimedRewards(player).some((held) => held.relic && relicKey(held.name) === relicKey(reward.name))) {
    return Common.message("alreadyHaveRelic");
  }
  if (needsBank(player, reward)) return Common.message(reward.relic ? "needsBankRelic" : "needsBankItem");
  return null;
}

/** Which unlock graphic a claim plays. */
function unlockKind(reward) {
  if (reward.masteries.length) return "mastery";
  return reward.xpAllStats || / XP Lamp$/.test(reward.name) ? "experience" : "relic";
}

/** Five ticks after the claim: the perk's bit, the message box, and the grid back (rsprox 3275 ticks 1409 and 1414). */
function deliver(player, slot, reward) {
  if (player.isRegistered?.() === false) return;
  undelivered.get(player)?.delete(slot);
  if (reward.relic) sendPerkFlags(player);
  const text = claimedText(reward);
  player.getPacketSender().sendMessage(text);
  open(player);
  say(player, text);
}

/** Claims choice `choice` (from 0) of reward slot `slot`. The client's arguments are untrusted. */
function claim(player, slot, choice) {
  const reward = grid().slots[slot]?.[choice];
  if (!reward) return false;
  const saved = state(player);
  const reason = refusal(player, saved, slot, reward);
  if (reason) {
    say(player, reason);
    return false;
  }
  // Saved first: nothing a later step does can let the slot be claimed twice.
  saved.claimed[slot] = choice + 1;
  player.setAttribute(STATE_ATTRIBUTE, saved);
  // ponytail: handed over at once, where live waits for the message box, so a logout in between loses nothing.
  giveItems(player, reward);
  if (reward.quests.length) {
    // With its prerequisites, as the warning says and live does (rsprox 3274).
    const root = Common.DATA.questNames[reward.name] ?? reward.name;
    const quests = Data.questTree(Common.core.CacheDefinitions, root, Common.DATA.questRequirements)
      .map((name) => Common.DATA.questNames[name] ?? name);
    // No experience and no item rewards: none of seven recorded quest claims gave either (rsprox
    // 3274-3276, 3279).
    Common.api.emitCustomEvent("league:complete-quests", { player, quests, items: false, announce: false });
  }
  Common.api.emitCustomEvent("gridmaster:reward-claimed", { player, slot, reward });
  if (!undelivered.has(player)) undelivered.set(player, new Set());
  undelivered.get(player).add(slot);
  sync(player);
  const sender = player.getPacketSender();
  sender.closeSubInterface(FLOATER_UID);
  Common.unlock(player, unlockKind(reward), () => deliver(player, slot, reward));
  return true;
}

/** A quest reward asks first; the second "Yes!" claims, checked again. */
function askThenClaim(player, slot, choice) {
  const reward = grid().slots[slot]?.[choice];
  if (!reward?.quests.length || refusal(player, state(player), slot, reward)) {
    claim(player, slot, choice);
    return;
  }
  const { DialogueChainBuilder, StatementDialogue, OptionDialogue } = Common.core;
  const confirm = new OptionDialogue(1, {
    executeOption: (option) => {
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) === 1) claim(player, slot, choice);
    },
  }, "Yes!", "No.").setTitle(Common.message("confirmClaim", { name: reward.name }));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, Common.message("questWarning")), confirm));
}

/** The grid's script triggers: the minimap orb, Claim and Complete Tutorial. */
function gridTrigger(event) {
  if ([WELCOME_CONTINUE, WELCOME_LOGOUT].includes(event.buttonId) && Common.isPlaying(event.player)) {
    event.handled = true;
    const player = event.player;
    if (tutorial(player).stage !== 0 || !player.getPacketSender().isSubInterfaceOpen(WELCOME_GROUP)) return;
    if (event.buttonId === WELCOME_LOGOUT) {
      Common.core.World.queueLogoutRequest(player);
      return;
    }
    setTutorial(player, { ...tutorial(player), stage: 1 });
    resumeTutorial(player);
    return;
  }
  if (event.buttonId === CLOSE_COMPONENT && Common.isPlaying(event.player)) {
    event.handled = true;
    // Only the X (slot 11), the one slot live enables (rsprox 3275).
    if (Number(event.slot) !== CLOSE_SLOT) return;
    event.player.getPacketSender().closeInterface(GROUP);
    return;
  }
  if (!event.scriptTrigger || !Common.isPlaying(event.player)) return;
  if (![ORB_COMPONENT, CLAIM_COMPONENT, TUTORIAL_COMPONENT].includes(event.buttonId)) return;
  event.handled = true;
  if (event.buttonId === ORB_COMPONENT) {
    open(event.player);
    return;
  }
  if (event.buttonId === TUTORIAL_COMPONENT) {
    if (tutorial(event.player).stage !== 3 || !event.player.getPacketSender().isSubInterfaceOpen(GROUP)
      || triggerInts(event.argsData).length !== 0) return;
    setTutorial(event.player, { ...tutorial(event.player), stage: TUTORIAL_DONE });
    progress({ player: event.player, tile: tutorialTile().id });
    return;
  }
  const args = triggerInts(event.argsData);
  // This event has one grid.
  if (args.length === 3 && args[0] === 0 && args[1] >= 0 && args[2] >= 0) askThenClaim(event.player, args[1], args[2]);
}

/**
 * A close request (IF_CLOSE) closes the grid too. Esc itself does not send one while the grid is in
 * the floater (script 2068): the frame's onKey (script 8184) clicks the X instead, as gridTrigger gets.
 */
function closeRequest(event) {
  const sender = event.player.getPacketSender();
  if (!Common.isPlaying(event.player) || !sender.isSubInterfaceOpen(GROUP)) return;
  sender.closeInterface(GROUP);
  event.handled = true;
}

/** Welcome → designer → welcome → orb/grid (3275). Script 8159's three pages are client-local. */
const WELCOME_GROUP = 925;
// On the 161 root like every gameframe mount (both clients redirect it to their layout's own); 164:16 exists only in the
// classic-resizable layout.
const WELCOME_UID = (161 << 16) | 16;
const welcomed = new WeakSet();

function tutorial(player) {
  const saved = player.getAttribute(TUTORIAL_ATTRIBUTE);
  // Before this flow existed, every character already received its kit at creation.
  return saved ?? { stage: isComplete(state(player), tutorialTile()) ? TUTORIAL_DONE : 3, kitDelivered: true };
}

function setTutorial(player, value) {
  player.setAttribute(TUTORIAL_ATTRIBUTE, value);
  const sender = player.getPacketSender();
  sender.sendVarbit(Common.core.CacheDefinitions.getVarbitId("bingo_tutorial"), value.stage);
  sender.sendVarbit(Common.core.CacheDefinitions.getVarbitId("bingo_icon_flash"), value.stage === 2 || state(player).flash ? 1 : 0);
}

function beginTutorial(player, isNewAccount) {
  if (isNewAccount) setTutorial(player, { stage: 0, kitDelivered: false });
  else if (!player.getAttribute(TUTORIAL_ATTRIBUTE)) player.setAttribute(TUTORIAL_ATTRIBUTE, tutorial(player));
  queueMicrotask(() => {
    if (player.isRegistered?.() !== false) resumeTutorial(player);
  });
}

function initialDesign(request) {
  if (Common.isPlaying(request.player)) request.handled = true;
}

function resumeTutorial(player) {
  const stage = tutorial(player).stage;
  if (stage === 1) Common.api.emitCustomEvent("makeover-mage:open", { player, purpose: "creation" });
  else if (stage < 3) welcome(player);
}

function appearanceConfirmed({ player }) {
  if (!Common.isPlaying(player) || tutorial(player).stage !== 1) return;
  setTutorial(player, { ...tutorial(player), stage: 2 });
  welcome(player);
}

/** Plan the whole kit with the real inventory's capacity/stack rules, then commit it once. */
function starterKit(player) {
  const saved = tutorial(player);
  if (saved.kitDelivered) return true;
  const { CacheDefinitions, Item, Inventory } = Common.core;
  const inventory = player.getInventory();
  const planned = new Inventory(player).setItems(inventory.getCopiedItems());
  const items = [];
  for (const [name, amount] of Common.DATA.starterKit) {
    const id = CacheDefinitions.getObjId(name);
    if (id === null) {
      Common.api.log?.("Grid Master starter kit: no obj", { name });
      return false;
    }
    const item = new Item(id, amount);
    if (planned.getAddableAmount(item) !== amount) {
      player.sendMessage("Make room in your inventory for your starter kit, then open the grid again.");
      return false;
    }
    planned.add(item, false);
    items.push(item);
  }
  inventory.setItems(planned.getCopiedItems());
  setTutorial(player, { stage: 3, kitDelivered: true });
  inventory.refreshItems();
  for (const item of items) Common.api.emitCustomEvent("inventory:acquired", { player, itemId: item.getId(), amount: item.getAmount() });
  return true;
}

function welcome(player) {
  const stage = tutorial(player).stage;
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  sender.sendSubInterface(WELCOME_UID, WELCOME_GROUP, 0);
  sender.sendInterfaceDisplayState((WELCOME_GROUP << 16) | 3, stage !== 0);
  sender.sendInterfaceDisplayState((WELCOME_GROUP << 16) | 4, stage === 0);
  sender.sendInterfaceFlagsRange(WELCOME_CONTINUE, -1, -1, 1 << 1);
  sender.sendInterfaceFlagsRange((WELCOME_GROUP << 16) | 14, -1, -1, 1 << 1);
  welcomed.add(player);
}

function open(player) {
  const stage = tutorial(player).stage;
  if (stage < 2) {
    resumeTutorial(player);
    return;
  }
  if (stage === 2) {
    if (!player.getPacketSender().isSubInterfaceOpen(WELCOME_GROUP)) {
      welcome(player);
      return;
    }
    if (!starterKit(player)) return;
  }
  if (welcomed.delete(player)) player.getPacketSender().closeSubInterface(WELCOME_UID);
  const saved = state(player);
  if (saved.flash) player.setAttribute(STATE_ATTRIBUTE, { ...saved, flash: false });
  sync(player);
  const sender = player.getPacketSender();
  sender.sendSubInterface(FLOATER_UID, GROUP, 1);
  // OP1 on the X only, as live (rsprox 3275): the client sends a click, Esc's included, only where it is enabled.
  sender.sendInterfaceFlagsRange(CLOSE_COMPONENT, CLOSE_SLOT, CLOSE_SLOT, FLAG_OP1);
  sender.sendInterfaceFlagsRange(CLAIM_COMPONENT, -1, -1, FLAG_SCRIPT_TRIGGER);
  sender.sendInterfaceFlagsRange(TUTORIAL_COMPONENT, -1, -1, FLAG_SCRIPT_TRIGGER);
}

module.exports = function attach(api) {
  api.persistAttribute(STATE_ATTRIBUTE, { progress: {}, claimed: {}, flash: false });
  api.persistAttribute(TUTORIAL_ATTRIBUTE, null);
  api.onCustomEvent("account:initial-design", initialDesign);
  api.onCustomEvent("appearance:confirmed", appearanceConfirmed);
  api.onCustomEvent("gridmaster:progress", progress);
  api.onCustomEvent("gridmaster:is-playing", playing);
  api.onCustomEvent("gridmaster:tiles", tilesQuery);
  api.onCustomEvent("gridmaster:relics", relicsQuery);
  api.onInterfaceActionClick(gridTrigger);
  api.onCustomEvent("interface:close", closeRequest);
  api.registerCommand("grid", ({ player }) => {
    if (!Common.isPlaying(player)) return false;
    open(player);
    return true;
  }, api.core.PlayerRights.NONE, "Opens the Grid Master grid.");
  api.registerCommand("gridtile", ({ player, parts }) => {
    const tile = grid().tiles[Number(parts[1])];
    if (!Common.isPlaying(player) || !tile) return false;
    if (!tile.bitcount) progress({ player, tile: tile.id, amount: tile.count });
    else for (let bit = 0; bit < tile.count; bit++) progress({ player, tile: tile.id, bit });
    return true;
  }, api.core.PlayerRights.DEVELOPER, "Completes a Grid Master tile: ::gridtile <0-48>.");
};

Object.assign(module.exports, { beginTutorial, tutorial, TUTORIAL_ATTRIBUTE, welcome, claimedRewards, relicKey, relicsQuery, pointsOf, sync, xpMultiplier, variables, isComplete, isEarned, points, claim, claimedText, gridTrigger, closeRequest, progress, state, STATE_ATTRIBUTE, CLAIM_COMPONENT, TUTORIAL_COMPONENT });
