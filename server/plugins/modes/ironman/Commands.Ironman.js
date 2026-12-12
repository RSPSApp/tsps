/**
 * `::ironman` shows a player's account type; `::ironman <mode> [player]` (a mode of ironman.json)
 * sets it (yours without a name). `::ironman unlock <player>` clears a mode lock.
 */
const Common = require("./Common.Ironman");

function ironmanCommand({ player, parts }) {
  const { World } = Common.core;
  const mode = String(parts[1] ?? "").toLowerCase();
  const name = parts.slice(2).join(" ").trim();
  if (mode === "unlock" && !name) {
    player.sendMessage("Use ::ironman unlock <player>.");
    return true;
  }
  const target = name ? World.getPlayerByName(name) : player;
  if (!target) {
    player.sendMessage(`No player called ${name} is online.`);
    return true;
  }
  if (!mode) {
    player.sendMessage(`${target.getDisplayName()}: ${Common.data.modes[Common.modeOf(target)].label}.`);
    return true;
  }
  if (mode === "unlock") {
    const displayName = target.getDisplayName();
    if (!Common.unlockMode(target)) {
      player.sendMessage(`${displayName} has no Ironman lock.`);
      return true;
    }
    Common.core.GameConstants.PLAYER_PERSISTENCE.requestSave(target, "ironman-unlock");
    player.sendMessage(`Unlocked ${displayName}'s Ironman mode.`);
    if (target !== player) target.sendMessage("An administrator removed your Ironman mode lock.");
    return true;
  }
  if (!Object.hasOwn(Common.data.modes, mode)) {
    player.sendMessage(`Use ::ironman <${Object.keys(Common.data.modes).join("|")}> [player] or ::ironman unlock <player>.`);
    return true;
  }
  if (!Common.setMode(target, mode)) {
    player.sendMessage(Common.LOCKED_MODE_MESSAGE);
    return true;
  }
  player.sendMessage(`${target.getDisplayName()} is now: ${Common.data.modes[mode].label}.`);
  if (target !== player) target.sendMessage(`Your account type is now: ${Common.data.modes[mode].label}.`);
  return true;
}

module.exports = function attach(api) {
  api.registerCommand("ironman", ironmanCommand, api.core.PlayerRights.ADMINISTRATOR,
    "Show or set an account's Ironman mode. Clear a mode lock with ::ironman unlock <player>.");
};
