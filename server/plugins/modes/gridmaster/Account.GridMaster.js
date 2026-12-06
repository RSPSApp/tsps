/**
 * A Grid Master character (Wiki): a new one starts in Lumbridge with Tutorial Island's items and a
 * Dramen staff; it is an Ironman for good, has the mode's quests completed (no experience, no
 * items) at every login, and gains experience at 5x plus whatever its claimed rewards add.
 */
const Common = require("./Common.GridMaster");
const Grid = require("./Grid.GridMaster");

const { DATA } = Common;
/** The task engine's catalog of the tiles (leaguetasks/Common GRID_TYPE). */
const TASKS_TYPE = 1001;

function start(player) {
  const { CacheDefinitions, Item, Location } = Common.core;
  for (const [name, amount] of DATA.starterKit) {
    const id = CacheDefinitions.getObjId(name);
    if (id === null) Common.api.log?.("Grid Master starter kit: no obj", { name });
    else player.getInventory().add(new Item(id, amount));
  }
  player.moveTo(new Location(DATA.start.x, DATA.start.y, DATA.start.z));
  startingLevels(player);
  player.sendMessage(DATA.questsCompletedLine);
}

/** A new character's levels above 1: Herblore 3, as live's first login (rsprox 3275). */
function startingLevels(player) {
  const { Skill } = Common.core;
  const SkillManager = Common.api.getSkillManager();
  const skills = player.getSkillManager();
  for (const [name, level] of Object.entries(DATA.startingLevels)) {
    skills.setExperiences(Skill[name], SkillManager.getExperienceForLevel(level), false);
    skills.setMaxLevels(Skill[name], level, false);
    skills.setCurrentLevels(Skill[name], level, true);
  }
}

function ironman(player) {
  const query = { player };
  Common.api.emitCustomEvent("ironman:mode", query);
  // Unanswered without the Ironman plugin.
  if (query.mode === undefined || query.mode === DATA.ironmanMode) return;
  Common.api.emitCustomEvent("ironman:set-mode", { player, mode: DATA.ironmanMode, handled: false });
}

/** The character designer (make_over): live shows the welcome's second page as it closes (Grid.welcome). */
const DESIGNER = 679;
const designing = new WeakSet();

function designerClosed({ player, interfaceId }) {
  if (interfaceId === DESIGNER && designing.delete(player)) Grid.welcome(player);
}

function login({ player, isNewAccount }) {
  if (!Common.isPlaying(player)) return;
  if (isNewAccount) {
    start(player);
    designing.add(player);
  }
  ironman(player);
  Common.api.emitCustomEvent("league:complete-quests", { player, quests: DATA.startQuests, items: false, announce: false });
  Grid.sync(player);
  // The task engine's login checks: tiles the character already meets (levels, quests, worn items).
  Common.api.emitCustomEvent("tasks:login", { player, league: TASKS_TYPE });
}

function refuseModeChange(change) {
  if (!Common.isPlaying(change?.player)) return;
  change.allowed = false;
  change.reason = Common.message("ironmanLocked");
}

/** The mode's rate on every experience gain, on top of the world's own. */
function experienceRate(event) {
  if (!Common.isPlaying(event.player)) return;
  event.multiplier *= Grid.xpMultiplier(event.player);
}

/** Run energy is never drained (the Wiki; the leagues' first relic tier does the same). */
function runEnergyDrain(entity, amount) {
  return entity?.isPlayer?.() && Common.isPlaying(entity) ? 0 : amount;
}

module.exports = function attach(api) {
  api.registerRunEnergyDrainModifier(runEnergyDrain);
  api.onPlayerLogin(login);
  api.onCustomEvent("interface:closed", designerClosed);
  api.onCustomEvent("ironman:change-mode", refuseModeChange);
  api.onCanGainExperience(experienceRate);
};
