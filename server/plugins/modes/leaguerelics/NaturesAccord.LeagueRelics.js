/**
 * Nature's Accord (https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Relics), Demonic Pacts'
 * tier 5 relic: a 20% chance to keep the seed or sapling planted, crops that never catch disease
 * and never die, and ten times the yield of every patch, noted,
 * with the experience of all of it. Its Fairy mushroom (from the cache's relic struct) is Fairy's
 * Flight's (FairysFlight.LeagueRelics.js, alias `nature-s-accord`). Patches and plants need no
 * Farming level (`farming:level-rules`): planting a seed or sapling, making a seedling, making and
 * placing a scarecrow; harvesting asks none here.
 * The Tithe Farm too (Wiki, Nature's Accord, Notes): seeds saved 20% of the time, any seed planted (and taken
 * from the seed table) at level 1, plants that cannot die, so none need watering, and the tenfold yield (a
 * harvest gives ten fruit and ten times the harvest XP).
 * Disease: the Wiki says only "Plants will never die". Players during the league said the crops do not catch
 * disease either (OSRS Leagues Discord, 2026-04-04, asked "how does the farming relic handle diseases. Does it lose
 * a cycle?": "your plants never die" / "they wont get diseased",
 * https://discord.com/channels/636001942279159830/636001942773956609/1490087138363183265 and
 * .../1490087183149957351; OSRS Discord #game-questions, 2026-04-18: "Nature's Accord guarantees health and
 * multiplies yield", https://discord.com/channels/324132423636090880/434286997360738305/1495092909878542567).
 * That is about this relic only: Overgrown (Raging Echoes), whose Wiki text is the same, keeps "a diseased crop
 * waits for a cure" until a source says otherwise.
 * Not here: the spirit tree count, which Farming's level sets rather than gates. Tree Gnome Village completes on unlock (FairysFlight, its `completes`).
 */
const Common = require("./Common.LeagueRelics");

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
    rules.message = Common.message("seedKept", { seed });
  }
}

function picked(pick) {
  if (!active(pick.player)) return;
  pick.amount *= effect.yieldMultiplier;
  pick.itemId = Common.noted(pick.itemId);
  if (Number.isFinite(pick.experience)) pick.experience *= effect.yieldMultiplier;
}

/** The Tithe Farm (Wiki, Notes): seeds saved 20% of the time, any seed planted at level 1, plants that cannot die, the tenfold yield. */
function tithePlanting(rules) {
  if (!active(rules.player)) return;
  rules.undying = true;
  if (!rules.keepSeed && Math.random() < effect.seedSaveChance) rules.keepSeed = true;
}

function tithePick(pick) {
  if (!active(pick.player)) return;
  pick.amount *= effect.yieldMultiplier;
  pick.experience *= effect.yieldMultiplier;
}

function levelRules(rules) {
  if (active(rules.player)) rules.waived = true;
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.naturesAccord;
  api.onCustomEvent("farming:plant-rules", planting);
  api.onCustomEvent("farming:pick", picked);
  api.onCustomEvent("farming:level-rules", levelRules);
  api.onCustomEvent("tithe-farm:plant-rules", tithePlanting);
  api.onCustomEvent("tithe-farm:pick", tithePick);
};
