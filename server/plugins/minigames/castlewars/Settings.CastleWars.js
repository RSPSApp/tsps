"use strict";

let api;
let game;
const DEFAULTS = Object.freeze({ teamSize: 30, barricades: 10 });

function editable(player) {
  const counts = game.queueCounts();
  if (game.getPhase() !== game.PHASE.IDLE || Object.values(counts).some((count) => count > 0)) {
    player.sendMessage("Castle Wars settings are locked until the lobby is empty.");
    return false;
  }
  return true;
}

function choose(context, title, entries, key, back = openSettings) {
  const { player } = context;
  if (!editable(player)) return;
  api.sendMultiChatboxPrompt(player, title, ...entries.flatMap(([label, value]) => [label, () => {
    if (!editable(player)) return;
    game.settings[key] = value;
    back(context);
  }]));
}

function openMoreSettings(context) {
  const { player } = context;
  if (!editable(player)) return;
  const settings = game.settings;
  api.sendMultiChatboxPrompt(player, "More Castle Wars practice settings",
    `Barricades per team: ${settings.barricades}`, () => choose(context, "Barricades per team", [["10", 10], ["20", 20]], "barricades", openMoreSettings),
    "Bracelet charges", () => game.showBraceletCharges(player),
    "Back", () => openSettings(context));
}

function openSettings({ player, requestedTeam = null, portalGod = requestedTeam ?? "guthix" }) {
  if (!editable(player)) return;
  const context = { player, requestedTeam, portalGod };
  const settings = game.settings;
  api.sendMultiChatboxPrompt(player, "Castle Wars practice settings",
    "Join practice", () => {
      if (!editable(player)) return;
      game.joinFromLobby(player, requestedTeam, portalGod, true);
    },
    `Teams: ${settings.teamSize} vs ${settings.teamSize}`, () => choose(context, "Players per team", [["1 vs 1", 1], ["3 vs 3", 3], ["5 vs 5", 5], ["10 vs 10", 10], ["30 vs 30", 30]], "teamSize"),
    "More settings", () => openMoreSettings(context),
    "Reset defaults", () => { if (editable(player)) { Object.assign(settings, DEFAULTS); openSettings(context); } });
}

function castleShove(event) {
  if (!game.isPlaying(event.attacker) || !game.isPlaying(event.target)) return;
  if (event.attacker.getArea() !== game.gameArea || event.target.getArea() !== game.gameArea) return;
  // Since 27 August 2025, Castle Wars prevents chaining but adds no binding immunity.
  event.freezeImmunityTicks = 0;
}

module.exports = function attachCastleWarsSettings(registry, castleWars) {
  api = registry;
  game = castleWars;
  game.settings = { ...DEFAULTS };
  // Only a "Join practice" match uses Lanthus' limit.
  game.getBarricadeLimit = () => game.practice === true ? game.settings.barricades : DEFAULTS.barricades;
  api.onNpcInteraction("Lanthus", { "Talk-to": openSettings });
  api.onCustomEvent("combat:shove-rules", castleShove);
};

module.exports._test = { DEFAULTS, openSettings, castleShove };
module.exports.openSettings = openSettings;
