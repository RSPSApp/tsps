/**
 * `::ironman` shows a player's account type; `::ironman <mode> [player]` (a mode of ironman.json)
 * sets it (yours without a name).
 */
const Common = require("./Common.Ironman");

function ironmanCommand({ player, parts }) {
  const { World } = Common.core;
  const mode = String(parts[1] ?? "").toLowerCase();
  const name = parts.slice(2).join(" ").trim();
  const target = name ? World.getPlayerByName(name) : player;
  if (!target) {
    player.sendMessage(`No player called ${name} is online.`);
    return true;
  }
  if (!mode) {
    player.sendMessage(`${target.getDisplayName()}: ${Common.data.modes[Common.modeOf(target)].label}.`);
    return true;
  }
  if (!Object.hasOwn(Common.data.modes, mode)) {
    player.sendMessage(`Use ::ironman <${Object.keys(Common.data.modes).join("|")}> [player].`);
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
  api.registerCommand("ironman", ironmanCommand, api.core.PlayerRights.ADMINISTRATOR, "Show or set an account's Ironman mode: ::ironman [none|ironman|ultimate|hardcore|group|group-hardcore|group-unranked] [player]");
};
