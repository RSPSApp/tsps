/**
 * Overgrown (https://oldschool.runescape.wiki/w/Overgrown), Raging Echoes' tier 7 relic: the
 * Leprechaun's vault opens the seed vault anywhere, crops never die and never catch disease, and
 * planting has a 75% chance to keep the seed, with live's message. The relic's other perks need only
 * the relic, not the vault carried (Wiki).
 * Disease: the Wiki says only "Crops will never die". A player during the league said it prevents
 * disease, hand-planted crops included (OSRS Leagues Discord, 2024-12-12, "does having overgrown prevent
 * disease even if I manually plant something?" / "ya",
 * https://discord.com/channels/636001942279159830/636001942773956609/1316642665592393739), as Nature's
 * Accord's crops in Demonic Pacts (NaturesAccord.LeagueRelics.js).
 * Farming owns the automatic harvest cycle and its leprechaun off switch; this unit answers whether
 * the relic is active.
 */
const Common = require("./Common.LeagueRelics");

let api;
let core;
let effect;

function active(player) {
  return Common.effectActive(player, effect);
}

function planting(rules) {
  if (!active(rules.player)) return;
  rules.diseaseFree = true;
  rules.undying = true;
  if (!rules.keepSeed && Math.random() < effect.seedSaveChance) {
    rules.keepSeed = true;
    const seed = core.ItemDefinition.forId(rules.seedId)?.getName?.()?.toLowerCase?.() ?? "seed";
    rules.message = Common.message("overgrownSeedKept", { seed });
  }
}

function open({ player }) {
  if (!active(player)) return;
  api.emitCustomEvent("farming:open-seed-vault", { player, opened: false });
}

function automatic(rules) {
  if (active(rules.player)) rules.enabled = true;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.overgrown;
  api.onCustomEvent("farming:plant-rules", planting);
  api.onCustomEvent("farming:auto-harvest-rules", automatic);
  api.onItemAction(effect.toolName, { Open: open });
};
