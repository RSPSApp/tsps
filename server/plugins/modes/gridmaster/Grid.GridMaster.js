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
const { triggerInts } = require("../../minigames/tfa/Shared.FracturedArchive");

/** { progress: { tile: count or bit set }, claimed: { slot: choice + 1 } } */
const STATE_ATTRIBUTE = "gridmaster:state";
const GROUP = 926;
const CLAIM_COMPONENT = (GROUP << 16) | 20;
const TUTORIAL_COMPONENT = (GROUP << 16) | 21;
/** The tutorial tile's task row (action_bingo_tutorial), and the first `bingo_tutorial` value without the tutorial. */
const TUTORIAL_ACTION = 6810;
const TUTORIAL_DONE = 4;
/** The gameframe's floating panel (as the quest journal uses): the grid stays open while playing. */
const FLOATER_UID = (161 << 16) | 18;

function grid() {
  return Data.load(Common.core.CacheDefinitions);
}

function state(player) {
  const saved = player.getAttribute(STATE_ATTRIBUTE);
  return { progress: { ...saved?.progress }, claimed: { ...saved?.claimed } };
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

function points(saved) {
  return grid().tiles.reduce((sum, tile) => sum + (isComplete(saved, tile) ? tile.points : 0), 0);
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
  const { varp, bit } = Common.DATA.featureFlag;
  const saved = state(player);
  const values = variables(saved);
  sender.sendVarbit(CacheDefinitions.getVarbitId("bingo_tutorial"), isComplete(saved, tutorialTile()) ? TUTORIAL_DONE : 0);
  sender.sendConfig(CacheDefinitions.getVarpId(varp), 1 << bit);
  values.complete.forEach((value, index) => sender.sendConfig(CacheDefinitions.getVarpId(`bingo_challenge_complete_var_${index}`), value));
  values.claimed.forEach((value, index) => sender.sendConfig(CacheDefinitions.getVarpId(`bingo_rewards_perm_${index}`), value));
  values.progress.forEach((value, tile) => sender.sendVarbit(CacheDefinitions.getVarbitId(`bingo_challenge_progress_${tile}`), value));
  sender.sendConfig(CacheDefinitions.getVarpId("bingo_points"), values.points);
}

function tutorialTile() {
  return grid().tiles.find((tile) => tile.action === TUTORIAL_ACTION);
}

/** Adds to a tile's progress; announces the tile, and any line it finishes, once. */
function progress({ player, tile: id, amount = 1, bit }) {
  if (!Common.isPlaying(player)) return;
  const { tiles, lines } = grid();
  const tile = tiles[id];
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
  player.setAttribute(STATE_ATTRIBUTE, saved);
  sync(player);
  if (!isComplete(saved, tile)) return;
  const sender = player.getPacketSender();
  sender.sendMessage(Common.message("tileComplete", { name: tile.name, points: tile.points }));
  for (const line of lines) {
    if (line.tiles.includes(id) && isEarned(saved, line.slot)) sender.sendMessage(Common.message("lineComplete", { line: line.label }));
  }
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

/** A reward's items (pairs of obj and amount): the inventory, else the bank (`forceAdd`). */
function giveItems(player, reward) {
  const { Item } = Common.core;
  for (let n = 0; n + 1 < reward.objects.length; n += 2) {
    player.getInventory().forceAdd(player, new Item(reward.objects[n], reward.objects[n + 1]));
  }
}

/** Claims choice `choice` (from 0) of reward slot `slot`. The client's arguments are untrusted. */
function claim(player, slot, choice) {
  const reward = grid().slots[slot]?.[choice];
  if (!reward) return false;
  const saved = state(player);
  const sender = player.getPacketSender();
  if (saved.claimed[slot]) {
    sender.sendMessage(Common.message("alreadyClaimed"));
    return false;
  }
  if (!isEarned(saved, slot)) {
    sender.sendMessage(Common.message("notComplete"));
    return false;
  }
  // Saved first: nothing a later step does can let the slot be claimed twice.
  saved.claimed[slot] = choice + 1;
  player.setAttribute(STATE_ATTRIBUTE, saved);
  giveItems(player, reward);
  if (reward.quests.length) {
    const name = Common.DATA.questNames[reward.name] ?? reward.name;
    Common.api.emitCustomEvent("league:complete-quests", { player, quests: [name] });
  }
  Common.api.emitCustomEvent("gridmaster:reward-claimed", { player, slot, reward });
  sync(player);
  sender.sendMessage(Common.message("claimed", { name: reward.name }));
  return true;
}

/** The grid's two script triggers: Claim and Complete Tutorial. */
function gridTrigger(event) {
  if (!event.scriptTrigger || !Common.isPlaying(event.player)) return;
  if (event.buttonId !== CLAIM_COMPONENT && event.buttonId !== TUTORIAL_COMPONENT) return;
  event.handled = true;
  if (event.buttonId === TUTORIAL_COMPONENT) {
    progress({ player: event.player, tile: tutorialTile().id });
    return;
  }
  const args = triggerInts(event.argsData);
  // This event has one grid.
  if (args.length === 3 && args[0] === 0 && args[1] >= 0 && args[2] >= 0) claim(event.player, args[1], args[2]);
}

function open(player) {
  sync(player);
  player.getPacketSender().sendSubInterface(FLOATER_UID, GROUP, 1);
}

module.exports = function attach(api) {
  api.persistAttribute(STATE_ATTRIBUTE, { progress: {}, claimed: {} });
  api.onCustomEvent("gridmaster:progress", progress);
  api.onCustomEvent("gridmaster:is-playing", playing);
  api.onCustomEvent("gridmaster:tiles", tilesQuery);
  api.onCustomEvent("gridmaster:relics", relicsQuery);
  api.onInterfaceActionClick(gridTrigger);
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

Object.assign(module.exports, { claimedRewards, relicKey, relicsQuery, sync, xpMultiplier, variables, isComplete, isEarned, points, claim, gridTrigger, progress, state, STATE_ATTRIBUTE, CLAIM_COMPONENT, TUTORIAL_COMPONENT });
