/**
 * Shared by the Ironman units: the data, a player's mode, and setting it (the attribute, the
 * `ironman` varbit and the chat icon together), and whether two Group Ironmen share a group.
 */
const fs = require("fs");
const path = require("path");

const MODE_ATTRIBUTE = "ironman:mode";
const LOCKED_MODE_ATTRIBUTE = "ironman:locked-mode";
const LOCKED_MODE_MESSAGE = "Your Ironman mode is permanently locked.";
/** Set once a Hardcore Ironman has died and become a standard Ironman. */
const HARDCORE_DEAD_ATTRIBUTE = "ironman:hardcore-dead";

let api = null;
let core = null;
let data = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "ironman.json"), "utf8"));
}

function modeOf(player) {
  const mode = lockedModeOf(player) ?? player?.getAttribute?.(MODE_ATTRIBUTE);
  return typeof mode === "string" && Object.hasOwn(data.modes, mode) ? mode : "none";
}

function lockedModeOf(player) {
  const mode = player?.getAttribute?.(LOCKED_MODE_ATTRIBUTE);
  return typeof mode === "string" && mode !== "none" && Object.hasOwn(data.modes, mode) ? mode : null;
}

/** Any Ironman (standard, Ultimate, Hardcore or Group). */
function isIron(player) {
  return modeOf(player) !== "none";
}

/** Any of the three Group Ironman modes (Group, Hardcore Group, Unranked Group). */
function isGroup(player) {
  return data.groupModes.includes(modeOf(player));
}

/**
 * A Group Ironman and `other` (a player, or a login name such as a ground item's owner) in the same
 * Group Ironman group, by the Grouping plugin ("grouping:same-group"). Members in their leaving
 * period still count (Wiki: they can still trade with the group).
 */
function groupMate(player, other) {
  if (!isGroup(player) || other == null || other === player) return false;
  if (typeof other !== "string" && !isGroup(other)) return false;
  const query = { player, other, same: false, ironman: false };
  api.emitCustomEvent("grouping:same-group", query);
  return query.same === true && query.ironman === true;
}

function message(key, values = {}) {
  return data.messages[key].text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}

/** The varbits the client reads for the account type (and a fallen Hardcore's record). */
function sendVarbits(player) {
  const sender = player.getPacketSender();
  const mode = modeOf(player);
  sender.sendVarbit(data.varbits.mode, data.modes[mode].varbit);
  // "bank:chest-access" { player, value }: which chests stand by the banks (a Deadman world's are its own).
  const chests = { player, value: data.modes[mode].chests ?? 0 };
  api.emitCustomEvent("bank:chest-access", chests);
  sender.sendVarbit(data.varbits.bankChestAccess, chests.value);
  const locked = lockedModeOf(player);
  const hardcoreDead = player.getAttribute(HARDCORE_DEAD_ATTRIBUTE);
  const solo = mode !== "none" && !data.groupModes.includes(mode);
  if (locked || solo || hardcoreDead) sender.sendVarbit(data.varbits.downgradePermitted, locked ? 0 : 1);
  if (hardcoreDead) {
    sender.sendVarbit(data.varbits.hardcoreDead, 1);
    sender.sendVarbit(data.varbits.hardcoreDowngradeDate, Number(hardcoreDead) || 0);
  }
}

function publishMode(player) {
  sendVarbits(player);
  api.emitCustomEvent("account:refresh-chat-icons", { player });
  api.emitCustomEvent("ironman:mode-changed", { player, mode: modeOf(player), locked: Boolean(lockedModeOf(player)) });
}

function setMode(player, mode, { lock = false, initialize } = {}) {
  const locked = lockedModeOf(player);
  if (typeof mode !== "string" || !Object.hasOwn(data.modes, mode) || (locked && locked !== mode)) return false;
  // Group variants follow membership changes and cannot be fixed to an account.
  if (lock && (mode === "none" || data.groupModes.includes(mode))) return false;
  // Initialize saved extension state before publishing the change to account listeners.
  if (initialize != null && initialize() !== true) return false;
  player.setAttribute(MODE_ATTRIBUTE, mode === "none" ? null : mode);
  if (lock) player.setAttribute(LOCKED_MODE_ATTRIBUTE, mode);
  publishMode(player);
  return true;
}

function unlockMode(player) {
  const mode = lockedModeOf(player);
  if (!mode) return false;
  player.setAttribute(MODE_ATTRIBUTE, mode);
  player.setAttribute(LOCKED_MODE_ATTRIBUTE, null);
  publishMode(player);
  return true;
}

module.exports = {
  init, modeOf, isIron, isGroup, groupMate, message, sendVarbits, setMode, MODE_ATTRIBUTE, HARDCORE_DEAD_ATTRIBUTE,
  lockedModeOf, unlockMode, LOCKED_MODE_ATTRIBUTE, LOCKED_MODE_MESSAGE,
  get data() { return data; },
  get api() { return api; },
  get core() { return core; },
};
