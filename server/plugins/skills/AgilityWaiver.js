"use strict";

/** `agility:waive-level` for a shortcut outside Agility.plugin.js: true when content waives its level (a Deadman charm). */
module.exports = function waived(core, player) {
  const request = { player, shortcut: true, waived: false };
  core.PluginManager?.emitCustomEvent("agility:waive-level", request);
  return request.waived === true;
};
