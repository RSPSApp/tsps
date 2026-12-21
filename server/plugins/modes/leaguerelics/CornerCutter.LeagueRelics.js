/**
 * Corner Cutter (https://oldschool.runescape.wiki/w/Corner_Cutter_(Raging_Echoes_League)), Raging
 * Echoes' tier 2 relic and a Grid Master perk: Agility actions always succeed, a lap counts twice and pays 25% more, a
 * mark of grace spawns with 10,000 coins, and pyramid tops, Hallowed marks, Brimhaven vouchers
 * (not the arena's tickets) and Prifddinas crystal shards come doubled (Wiki, and the cache's reward
 * text for the relic).
 *
 * It and Trickster give the Sage's greaves: custom item 50002, a copy of the cache's
 * league_relic_agility_boots under the greaves' live name (this cache calls them Searing boots).
 * Running in them pays Agility XP (Wiki "Sage's greaves", "Trickster"): about every 10 ticks of
 * running, 2/3 of the Agility level in Trailblazer Reloaded, 0.66 of it in Raging Echoes and 10 + 2/3 of it on
 * Grid Master.
 *
 * The run watch starts at every login and when either relic is unlocked. It listens to the player
 * login, not `league:login`: that is sent for league characters only, so a Grid Master character's
 * greaves stopped paying after its first logout (or a server restart) once Corner Cutter was claimed.
 */
const Common = require("./Common.LeagueRelics");
const Hotfoot = require("./Hotfoot.LeagueRelics");

let core;
let effect;

function active(player) {
  return Common.effectActive(player, effect);
}

function succeeds(request) {
  if (active(request.player)) request.success = true;
}

function lapReward(request) {
  if (!active(request.player)) return;
  request.count = effect.lapCount;
  request.xp *= effect.lapXpMultiplier;
}

function markCoins(request) {
  if (active(request.player)) request.items.push([core.ItemIdentifiers.COINS, effect.markCoins]);
}

/** The relic's doubled finds: a course's own item, or a minigame's currency. */
function courseItem(request) {
  const name = effect.courseItems[request.course];
  if (name && core.ItemIdentifiers[name] === request.itemId && active(request.player)) request.amount *= effect.doubled;
}

function minigamePoints(request) {
  if (effect.minigames.includes(request.minigame) && active(request.player)) request.points *= effect.doubled;
}

/** Either relic that gives the greaves. */
function ownsGreaves(player) {
  return active(player) || Common.effectActive(player, Common.data.effects.trickster);
}

const runs = Hotfoot.runWatch({
  owns: ownsGreaves,
  wears: (player) => player.getEquipment().contains(effect.greaves),
  get ticks() { return effect.runXpTicks; },
  get step() { return effect.runStepTiles; },
  xp: (player, level) => {
    if (Common.gridPerks(player)) return effect.runXpBase + Math.floor((level * 2) / 3);
    const [times, over] = effect.runXp[Common.leagueOf(player)];
    return Math.floor((level * times) / over);
  },
});

/** A login or an unlock: watches the player's running if it owns the greaves (`runs.watch` checks). */
function watch({ player }) {
  runs.watch(player);
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.cornerCutter;
  api.onCustomEvent("agility:course-item", courseItem);
  api.onCustomEvent("minigame:points", minigamePoints);
  api.onPlayerLogin(watch);
  api.onCustomEvent("league:relic-unlocked", watch);
  api.onCustomEvent("agility:roll", succeeds);
  api.onCustomEvent("agility:lap-reward", lapReward);
  api.onCustomEvent("agility:mark", markCoins);
};

Object.assign(module.exports, { runs, watch, courseItem, minigamePoints });
