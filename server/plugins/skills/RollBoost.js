"use strict";

const { PluginManager } = require("../../src/main/typescript/elvarg/plugins/PluginManager");

/**
 * Hidden levels for a success roll alone, never for a requirement: "skills:roll-boost" { player, skill, boost }. A familiar,
 * an area or an outfit adds to `boost`. Every skill that rolls can ask it, a plugin's own too (content:services, `rollBoost`).
 */
function rollBoost(player, skill) {
  const request = { player, skill, boost: 0 };
  PluginManager.emitCustomEvent("skills:roll-boost", request);
  return Math.max(0, Number(request.boost) || 0);
}

module.exports = { rollBoost };
