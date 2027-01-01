"use strict";

/**
 * Inside the Tears of Guthix cave (https://oldschool.runescape.wiki/w/Tears_of_Guthix_(minigame)).
 *
 * Juna hands over a stone bowl that needs both hands and lets the player past her; they have
 * one tick per quest point. Collecting from a weeping wall goes on every tick until the player
 * moves: a blue stream adds a tear, a green one takes one away, and it carries on through the
 * stream changing colour. When time runs out (or they ask Juna to leave) they walk out past her
 * and drink: per tear, min(60, 10 + floor(XP / 27) / 10) XP in their lowest skill, 10% more
 * with the hard Lumbridge & Draynor Diary. Leaving any other way (death, logout) drinks nothing
 * and leaves the week's visit unused, as the Wiki notes for death.
 *
 * The cave is one shared place: players collecting at the same time see each other at the walls, and so
 * does anyone standing outside Juna (rsprox.com 303ae327 t60-t154, 8d970671 t14-t67).
 *
 * Ids from the cache: varbits tog_tears_collected (455), tog_minigame_collecting (453),
 * tog_countdown (5099; the side panel's bar runs it down from varp 101, quest points),
 * tog_max_tears_collected (10730, the panel's "PB"); interface tog_sidepanel (276); seqs
 * tog_ready/walk/run_bowl (2040-2042), tog_lean_forward/back_bowl (2043/2044),
 * tog_drink_bowl (2045), tog_snake_openclose (2055). Scripted walk-in/walk-out movement lock,
 * arrival-tick countdown gating, wall p_arrivedelay + 1-tick lean-forward + varbit 453 toggling,
 * hidden side-tab set, exit Juna animation trigger, and timeout/drink/PB/skill chat messages are
 * verified against normal-world rev 243 captures (rsprox.com 133b499a World 573, 303ae327
 * World 424, 1b129b1c World 473, and 3501e226 World 620).
 *
 * Death to the Dorgeshuun sends the player in for twenty tears (`enter(player, { goal, onGoal })`):
 * no time limit, nothing drunk, and the week's visit is not used ("I will not count this against
 * the next time you can collect the tears"). Reaching the goal walks the player out and calls
 * `onGoal`; leaving early (asking Juna, death, logout) drinks nothing and keeps nothing.
 */

const { died } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const Streams = require("./Streams.TearsOfGuthix");

const STONE_BOWL = 4704;
const JUNA_LOC = 3193;

const TEARS_VARBIT = 455;
const COLLECTING_VARBIT = 453;
const COUNTDOWN_VARBIT = 5099;
const PERSONAL_BEST_VARBIT = 10730;
const QUEST_POINTS_ATTRIBUTE = "quest.points";
const PERSONAL_BEST_ATTRIBUTE = "tears-of-guthix:personal-best";
/** { day, questPoints, totalXp } as the player last drank the tears. */
const LAST_VISIT_ATTRIBUTE = "tears-of-guthix:last-visit";

const BOWL_ANIMATIONS = [2040, 823, 2041, 2041, 2041, 2041, 2042];
const LEAN_FORWARD = 2043;
const LEAN_BACK = 2044;
const DRINK = 2045;
const JUNA_OPEN = 2055;
const SOUND_BLUE = 1794;
const SOUND_GREEN = 1793;
const SOUND_JUNA = 1797;
const SOUND_DRINK = 1796;

const PLANE = 2;
const JUNA_TILE = [3252, 9516];
const OUTSIDE = [3251, 9516];
const INSIDE = [3253, 9517];
/**
 * Past Juna's tail (her tile, which she opens), not her body north of it: live steps (3251,9516) to (3253,9516) in one go,
 * then north to (3253,9517) (recording 1002637, ticks 1251-1266; issue #8247).
 */
const BY_TAIL = [3253, 9516];
const CENTRE = [3257, 9517];
const CAVE = [3253, 3261, 9514, 9520];
/** A tick stood still in a scripted walk. */
const WAIT = null;
/**
 * The walks past Juna, a step a tick, from the tick after she opens (133b499a t53-62, 303ae327 t53-62, 8d970671 t54-63,
 * 1b129b1c t5527-5536, 3501e226 t2332-2341): by her tail after 2 ticks, inside after 5, the centre after 9. Out, from
 * two ticks after time is up (t200-212, t225-235, t279-290): a tick's pause inside, by her tail as she opens again, then
 * outside two ticks later. Live crosses her tail as one two-tile step; here it is two steps landing on the same tick.
 */
const WALK_IN = [[3252, 9516], BY_TAIL, WAIT, WAIT, INSIDE, CENTRE];
const WALK_OUT = [INSIDE, WAIT, BY_TAIL, OUTSIDE];
/** Ticks the walk out may take before the player is put outside anyway. */
const WALK_OUT_TICKS = 16;
/** Ticks between landing outside Juna and starting the drink/tab restore (133b499a t212->t215, 303ae327 t235->t238, 960 t2057->t2060, 910655 t2790->t2793). */
const DRINK_DELAY_TICKS = 3;
const DRINK_TICKS = 2;
/** The countdown varbit is sent on the first tick and every fourth after it (8d970671 t65, t69, t73; 133b499a t64, t68). */
const COUNTDOWN_SYNC_TICKS = 4;
/** An entity flag (MovementQueue): steps go straight on, whatever the map's clipping. */
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";

const DIARY_TASK = "collect-at-least-100-tears-of-guthix-in-one-visi";
const DIARY_TEARS = 100;
const DIARY_BONUS_MESSAGE =
  "<col=dc143c>You are awarded an additional 10% experience for completing the hard Lumbridge achievement diary.</col>";

/**
 * Toplevel side tabs hidden while collecting (rsprox.com 133b499a t52, 303ae327 t53):
 * Combat (593), Skills (320), Quests (629), Inventory (149), Prayer (541), Magic (218),
 * Settings (116), and Emotes (216). Chat-channel (707), Account (109), Friends (429),
 * Logout (182), and Music (239) stay open; the equipment tab shows the tears panel (276).
 */
const TOPLEVEL = 161;
const TEARS_PANEL = 276;
const EQUIPMENT_TAB = [80, 387];
const EQUIPMENT_TAB_INDEX = 4;
/** The tab live opens once the tabs are back (133b499a t215, 303ae327 t238, 8d970671 t293). */
const SKILLS_TAB_INDEX = 1;
const SWITCH_TAB_SCRIPT = 915;
const HIDDEN_TABS = [
  [77, 320], [78, 629], [79, 149], [81, 541], [87, 116], [88, 216],
];
const COMBAT_TAB = 76;
const MAGIC_TAB = 82;

/** If skills share the least XP, the first here wins (Wiki, from November 2025). */
const SKILL_ORDER = [
  "ATTACK", "STRENGTH", "RANGED", "MAGIC", "DEFENCE", "HITPOINTS", "PRAYER", "AGILITY", "HERBLORE",
  "THIEVING", "CRAFTING", "RUNECRAFTING", "MINING", "SMITHING", "FISHING", "COOKING", "FIREMAKING",
  "WOODCUTTING", "FLETCHING", "SLAYER", "FARMING", "CONSTRUCTION", "HUNTER", "SAILING",
];
const SKILL_MESSAGES = {
  ATTACK: "You feel a brief surge of aggression!",
  STRENGTH: "Your muscles bulge!",
  DEFENCE: "You feel very defensive!",
  RANGED: "Your aim improves.",
  PRAYER: "You suddenly feel very close to the gods.",
  MAGIC: "You feel magical power coursing through your body.",
  HITPOINTS: "You feel more healthy.",
  AGILITY: "You feel very nimble.",
  HERBLORE: "You gain a deep understanding of all kinds of strange plants.",
  THIEVING: "You feel your respect for others' property slipping away.",
  CRAFTING: "Your fingers feel nimble and suited to delicate work.",
  FLETCHING: "You gain a deep understanding of wooden sticks.",
  MINING: "You gain a deep understanding of the stones of the earth.",
  SMITHING: "You gain a deep understanding of metal.",
  FISHING: "You gain a deep understanding of the creatures of the sea.",
  COOKING: "You have a brief urge to cook some food.",
  FIREMAKING: "You have a brief urge to set light to something!",
  WOODCUTTING: "You gain a deep understanding of the trees in the forest.",
  RUNECRAFTING: "You gain a deep understanding of runes.",
  SLAYER: "You gain a deep understanding of many strange creatures.",
  FARMING: "You gain a deep understanding of the cycles of nature.",
  CONSTRUCTION: "You feel homesick.",
  HUNTER: "You briefly experience the joy of the hunt.",
  SAILING: "You gain a deep understanding of navigating the sea.",
};
/** Skills the tears skip until the player can train them. */
const SKILL_UNLOCKS = {
  RUNECRAFTING: { quest: "rune_mysteries", stage: 6 },
  HERBLORE: { quest: "druidic_ritual", stage: 4 },
  // Wiki (Tears of Guthix): "Sailing requires completing the Pandemonium quest" (its stage 50).
  SAILING: { quest: "pandemonium", stage: 50 },
};

let api;
let core;
let streams;
/** player -> { tears, ticksLeft, countdownTicks, opened, outside, started, countdownGrace, collectStage, scriptedWalk, junaOpenedOnExit, tabsRestored, leaving, wall, collectTile, entry: { questPoints, totalXp }, goal?, onGoal?, reached? } */
const games = new Map();
const retiredPanels = new WeakSet();
const target = (slot) => (TOPLEVEL << 16) | slot;
const weapon = (player) => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];

/** A new movement hold belongs to its caller, even when it writes the same value. */
function ownsWalk(player, game) {
  return game.walkGeneration === player.getMovementQueue().getBlockMovementGeneration();
}

/**
 * Dead, out of the world, landed somewhere else or without the bowl. A teleport ends the visit as it lands: one that is still
 * being cast, or was broken off, has taken nobody away yet. An item that holds the player for a few ticks (a swung bullroarer)
 * also lets go of the walk's own hold, so neither that nor a step away ends the visit.
 */
function interrupted(player, game) {
  return died(player) || player.getHitpoints() <= 0 || player.isRegistered?.() === false || game.serial !== player.getTeleportSerial() ||
    weapon(player) !== game.bowl || player.getEquipment().getSlot(core.Equipment.WEAPON_SLOT) !== STONE_BOWL;
}

/** A live player who lost the bowl cannot stay behind Juna without a game. */
function abandon(player, game) {
  if (games.get(player) !== game) return;
  cleanUp(player);
  if (!gone(player) && inCave(player)) player.moveTo(tile(OUTSIDE));
}

/** The fallback walk, drink and payout never overlap. Retire the previous timer on each transition. */
function schedule(player, game, ticks, action) {
  game.timer?.stop();
  const { Task, TaskManager } = core;
  game.timer = new (class extends Task {
    constructor() { super(ticks); }
    execute() {
      this.stop();
      if (games.get(player) !== game || game.timer !== this) return;
      game.timer = undefined;
      if (interrupted(player, game)) return abandon(player, game);
      action(player, game);
    }
  })();
  TaskManager.submit(game.timer);
}

const today = () => Math.floor(Date.now() / 86400000);
const tile = ([x, y]) => new core.Location(x, y, PLANE);
const questPoints = (player) => Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0;
const totalXp = (player) => player.getSkillManager().getTotalExp();

function inCave(player) {
  const at = player.getLocation();
  return at.getZ() === PLANE && at.getX() >= CAVE[0] && at.getX() <= CAVE[1] && at.getY() >= CAVE[2] && at.getY() <= CAVE[3];
}

function isPlaying(player) {
  return games.has(player);
}

/** Collecting for a quest goal (Death to the Dorgeshuun) rather than the weekly minigame. */
function isQuestRun(player) {
  return games.get(player)?.goal > 0;
}

function questStage(player, key) {
  return Number(player.getAttribute(`quest.${key}.stage`)) || 0;
}

// --- Rewards

/** Per tear: min(60, 10 + floor(xp / 27) / 10) (Wiki). */
function xpPerTear(xp) {
  return Math.min(60, 10 + Math.floor(xp / 27) / 10);
}

function canTrain(player, name) {
  const unlock = SKILL_UNLOCKS[name];
  if (unlock) return questStage(player, unlock.quest) >= unlock.stage;
  if (name !== "CONSTRUCTION") return true;
  const request = { player, owns: false };
  api.emitCustomEvent("construction:owns-house", request);
  return request.owns === true;
}

/** The trainable skill with the least XP, ties broken by SKILL_ORDER. */
function lowestSkill(player, experienceOf = (skill) => player.getSkillManager().getExperience(skill)) {
  let lowest;
  let lowestXp = Infinity;
  for (const name of SKILL_ORDER) {
    const skill = core.Skill[name];
    if (!skill || !canTrain(player, name)) continue;
    const xp = experienceOf(skill);
    if (xp < lowestXp) {
      lowest = name;
      lowestXp = xp;
    }
  }
  return lowest ? { name: lowest, skill: core.Skill[lowest], xp: lowestXp } : undefined;
}

function hasDiaryBonus(player) {
  const request = { player, diary: "lumbridge", tier: "hard", complete: false };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function startDrink(player, game) {
  restoreTabs(player, game);
  player.getPacketSender().sendInterfaceScript(SWITCH_TAB_SCRIPT, [SKILLS_TAB_INDEX]);
  player.performAnimation(new core.Animation(DRINK));
  player.getPacketSender().sendSound(SOUND_DRINK, 1, 0);
  // `tears-of-guthix:drank` { player }: a league's "Drink From the Tears of Guthix", the tick "You drink the liquid..." shows (rsprox 90 tick 9807; rev 243 133b499a t215, 303ae327 t238).
  if (game.tears > 0) {
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You drink the liquid...");
    api.emitCustomEvent("tears-of-guthix:drank", { player });
  }
  // The diary task is done as the drink starts, two ticks before the XP (8d970671 t293, t295).
  if (game.tears >= DIARY_TEARS) api.emitCustomEvent("diary:task", { player, diary: "lumbridge", task: DIARY_TASK });
  schedule(player, game, DRINK_TICKS, award);
}

/** At the cap the visit still counts, with no XP to gain. */
function rewardFor(player, game) {
  const lowest = lowestSkill(player);
  if (!lowest) return;
  const bonus = hasDiaryBonus(player);
  const xp = Math.round(xpPerTear(lowest.xp) * game.tears * (bonus ? 1.1 : 1) * 10) / 10;
  const skills = player.getSkillManager();
  const capped = lowest.xp >= core.SkillManager.MAX_EXPERIENCE;
  if (capped || skills.canGainExperience(lowest.skill, xp)) return { lowest, bonus, xp, capped };
}

/** A refusal is said, and leaves the week available. The drink, its tasks and the tears collected count all the same. */
function refuse(player) {
  player.sendMessage("You cannot gain experience in that skill right now.");
  cleanUp(player);
}

/** Two ticks after the drink. Only the experience and the week wait for a gain that is not refused. */
function award(player, game) {
  const reward = game.tears > 0 && rewardFor(player, game);
  const previousBest = Number(player.getAttribute(PERSONAL_BEST_ATTRIBUTE)) || 0;
  const best = Math.max(game.tears, previousBest);
  // 8d970671 t295, 592a19d9 t337: the varbit, personal best line, skill line, then the stat update.
  player.setAttribute(PERSONAL_BEST_ATTRIBUTE, best);
  player.getPacketSender().sendVarbit(PERSONAL_BEST_VARBIT, best);
  if (game.tears > previousBest) {
    player.sendMessage(core.resolveChatHighlights(`@mes_hl_red@Tears collected: ${game.tears} (new personal best)</col>`));
  }
  if (game.tears > 0 && !reward) return refuse(player);
  if (reward) {
    if (reward.bonus) player.sendMessage(DIARY_BONUS_MESSAGE);
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, SKILL_MESSAGES[reward.lowest.name]);
    const { lowest, xp } = reward;
    const skills = player.getSkillManager();
    skills.addExperiences(lowest.skill, xp);
    if (!reward.capped && skills.getExperience(lowest.skill) <= lowest.xp) return refuse(player);
  }
  player.setAttribute(LAST_VISIT_ATTRIBUTE, { day: today(), ...game.entry });
  cleanUp(player);
}

// --- The panel and the bowl

function showPanel(player, game) {
  const sender = player.getPacketSender();
  for (const [slot] of [[COMBAT_TAB], [MAGIC_TAB], ...HIDDEN_TABS]) sender.closeSubInterface(target(slot));
  if (game.panel) retiredPanels.add(game.panel);
  sender.sendTabInterface(EQUIPMENT_TAB[0], TEARS_PANEL);
  game.panel = sender.getSubInterfaceAt(target(EQUIPMENT_TAB[0]));
  sender.sendInterfaceScript(SWITCH_TAB_SCRIPT, [EQUIPMENT_TAB_INDEX]);
}

/** Play reconstructs the standard tabs. Leave any other overlay in the panel's slot. */
function redrawPanel({ player }) {
  const game = games.get(player);
  if (!game || game.tabsRestored) return;
  const sender = player.getPacketSender();
  const current = sender.getSubInterfaceAt(target(EQUIPMENT_TAB[0]));
  if (current && current !== game.panel && current.groupId !== EQUIPMENT_TAB[1]) return;
  showPanel(player, game);
}

/**
 * Live sends every tab back (133b499a t215, 592a19d9 t335), so a page the player opened in one, such as the quick-prayer
 * setup, gives way. Only the panel's slot can belong to something newer.
 */
function restoreTabs(player, game) {
  if (game.tabsRestored) return;
  game.tabsRestored = true;
  const sender = player.getPacketSender();
  const current = sender.getSubInterfaceAt(target(EQUIPMENT_TAB[0]));
  const ours = current === game.panel && !retiredPanels.has(current);
  if (game.panel) retiredPanels.add(game.panel);
  sender.sendTabInterface(0, 593);
  // Live sends 593:5 "Category: <name>" after every combat-tab mount; a bare re-mount leaves it blank.
  core.WeaponInterfaceManager.sendCategoryText(player);
  sender.sendTabInterface(6, player.getSpellbook().getInterfaceId());
  if (ours || !current) sender.sendTabInterface(EQUIPMENT_TAB[0], EQUIPMENT_TAB[1]);
  for (const [slot, group] of HIDDEN_TABS) {
    sender.sendTabInterface(slot, group);
    sender.sendGameframeTabSetup(group);
    api.emitCustomEvent("gameframe:tab-mounted", { player, group });
  }
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function holdBowl(player, held) {
  const { Equipment, Flag, Item } = core;
  const equipment = player.getEquipment();
  if (held) equipment.setItem(Equipment.WEAPON_SLOT, new Item(STONE_BOWL, 1));
  else if (equipment.getSlot(Equipment.WEAPON_SLOT) === STONE_BOWL) equipment.setItem(Equipment.WEAPON_SLOT, new Item(-1, 0));
  player.setRenderAnimations(held ? BOWL_ANIMATIONS : null);
  equipment.refreshItems();
  player.getUpdateFlag().flag(Flag.APPEARANCE);
}

function cleanUp(player) {
  const game = games.get(player);
  if (!game) return;
  games.delete(player);
  game.timer?.stop();
  releaseWalk(player, game);
  if (weapon(player) === game.bowl) holdBowl(player, false);
  else player.setRenderAnimations(null);
  const sender = player.getPacketSender();
  sender.sendVarbit(TEARS_VARBIT, 0);
  sender.sendVarbit(COLLECTING_VARBIT, 0);
  sender.sendVarbit(COUNTDOWN_VARBIT, 0);
  restoreTabs(player, game);
}

// --- Walking in and out past Juna

/** Everyone near sees Juna move (8d970671 t65: she opens for another player leaving). */
function animateJuna(animation) {
  core.MapObjects.get(JUNA_LOC, tile(JUNA_TILE), null)?.performAnimation(new core.Animation(animation));
}

/** In tiles, or Infinity on another floor. */
function distanceToJuna(player) {
  const at = player.getLocation();
  return at.getZ() === PLANE ? Math.max(Math.abs(at.getX() - JUNA_TILE[0]), Math.abs(at.getY() - JUNA_TILE[1])) : Infinity;
}

function openJuna(player) {
  animateJuna(JUNA_OPEN);
  player.getPacketSender().sendSound(SOUND_JUNA, 1, 0);
}

function releaseWalk(player, game) {
  if (game.walkGeneration === undefined) return;
  player.removeFlag(IGNORE_CLIPPING_FLAG);
  if (!ownsWalk(player, game)) return;
  game.walkGeneration = undefined;
  player.getMovementQueue().clearHeldStep().setBlockMovement(false);
}

/**
 * Advances a scripted walk past Juna one tile per tick via `stepWhileHeld` while player movement
 * is locked (`setBlockMovement(true)`), so wall/ground clicks during entry or exit cannot abort
 * the walk or leave `IGNORE_CLIPPING_FLAG` active.
 */
function stepScriptedWalk(player, game) {
  const path = game.scriptedWalk;
  const at = player.getLocation();
  while (path.length > 0 && path[0] !== WAIT && at.equals(tile(path[0]))) path.shift();
  if (path.length === 0) return true;
  if (path[0] === WAIT) {
    path.shift();
    return false;
  }
  const [tx, ty] = path[0];
  const dx = Math.sign(tx - at.getX());
  const dy = Math.sign(ty - at.getY());
  if (dx || dy) player.getMovementQueue().stepWhileHeld(dx, dy);
  return false;
}

function startWalk(player, game, waypoints) {
  player.setFlag(IGNORE_CLIPPING_FLAG);
  player.getMovementQueue().clearHeldStep().setBlockMovement(true).reset();
  game.walkGeneration = player.getMovementQueue().getBlockMovementGeneration();
  game.scriptedWalk = waypoints.slice();
}

/** Juna opens for a player at her tail; one beside her steps there first, and she opens the tick after (133b499a t52-53). */
function letIn(player, game) {
  game.opened = true;
  openJuna(player);
  startWalk(player, game, WALK_IN);
}

/** Juna lets the player in (the "enters the Tears of Guthix cave" stage direction). */
function enter(player, options = {}) {
  if (games.has(player) || gone(player) || player.getMovementQueue().isMovementBlocked()) return;
  const equipment = player.getEquipment();
  if (equipment.getSlot(core.Equipment.WEAPON_SLOT) !== -1 || equipment.getSlot(core.Equipment.SHIELD_SLOT) !== -1) return;
  player.getPacketSender().sendInterfaceRemoval();
  const goal = Number(options.goal) > 0 ? Number(options.goal) : 0;
  const game = {
    serial: player.getTeleportSerial(),
    tears: 0,
    ticksLeft: goal ? Infinity : questPoints(player),
    countdownTicks: 0,
    opened: false,
    outside: false,
    started: false,
    countdownGrace: false,
    collectStage: null,
    scriptedWalk: [],
    junaOpenedOnExit: false,
    tabsRestored: false,
    leaving: false,
    wall: -1,
    collectTile: null,
    entry: { questPoints: questPoints(player), totalXp: totalXp(player) },
    goal,
    onGoal: typeof options.onGoal === "function" ? options.onGoal : null,
    reached: false,
  };
  games.set(player, game);
  holdBowl(player, true);
  game.bowl = weapon(player);
  const sender = player.getPacketSender();
  sender.sendVarbit(TEARS_VARBIT, 0);
  sender.sendVarbit(COLLECTING_VARBIT, 0);
  sender.sendVarbit(COUNTDOWN_VARBIT, goal ? 0 : questPoints(player));
  showPanel(player, game);
  if (player.getLocation().equals(tile(OUTSIDE))) return letIn(player, game);
  startWalk(player, game, [OUTSIDE, WAIT]);
  stepScriptedWalk(player, game);
}

/** Time is up, or the player asked Juna to let them out: walk out and drink. */
function finish(player) {
  const game = games.get(player);
  if (!game || game.leaving) return;
  if (interrupted(player, game)) return abandon(player, game);
  game.leaving = true;
  stopCollecting(player, game);
  player.getPacketSender().sendInterfaceRemoval();
  startWalk(player, game, player.getLocation().equals(tile(BY_TAIL)) ? [OUTSIDE] : WALK_OUT);
  schedule(player, game, WALK_OUT_TICKS, walkTimeout);
}

function walkTimeout(player, game) {
  if (!inCave(player)) return;
  game.scriptedWalk.length = 0;
  player.getMovementQueue().clearHeldStep();
  player.moveTo(tile(OUTSIDE));
  // This placement is our own fallback, unlike an external teleport.
  game.serial = player.getTeleportSerial();
}

// --- Collecting

function stopCollecting(player, game) {
  if (game.wall < 0) return;
  const wasLeaning = game.collectStage === "collecting";
  game.wall = -1;
  game.collectStage = null;
  if (wasLeaning) {
    player.performAnimation(new core.Animation(LEAN_BACK));
    player.getPacketSender().sendVarbit(COLLECTING_VARBIT, 0);
  }
}

/**
 * Collect-from on a weeping wall: matches rev 243 (133b499a, 303ae327, 1b129b1c, 3501e226)
 * wall-arrival timing: arrival+1 sends cs2 915 [4] (p_arrivedelay), arrival+2 sets varbit 453 = 1
 * and plays tog_lean_forward_bowl (2043, frameStep 5 over 10 frames) with 0 tears, and arrival+3
 * begins collecting each tick until the player moves.
 */
function collectFrom({ player, location }) {
  const game = games.get(player);
  if (!game || !game.started || game.leaving || !inCave(player)) return;
  const wall = Streams.wallAt(location.x, location.y);
  if (wall < 0) return;
  const at = player.getLocation();
  if (game.wall === wall && game.collectTile?.equals(at)) {
    // Again on the same wall: the lean plays again and the tears keep coming (3501e226 t2354, t2359; 1b129b1c t5545, t5549).
    if (game.collectStage === "collecting") {
      player.performAnimation(new core.Animation(LEAN_FORWARD));
      player.getPacketSender().sendInterfaceScript(SWITCH_TAB_SCRIPT, [EQUIPMENT_TAB_INDEX]);
    }
    return;
  }
  if (game.wall >= 0) stopCollecting(player, game);
  game.wall = wall;
  game.collectTile = at.clone();
  game.collectStage = "arriving";
  player.setPositionToFace(new core.Location(location.x, location.y, PLANE));
  player.getPacketSender().sendInterfaceScript(SWITCH_TAB_SCRIPT, [EQUIPMENT_TAB_INDEX]);
}

function applyTear(player, game) {
  const colour = streams.colourAt(game.wall);
  const before = game.tears;
  if (colour === Streams.BLUE) game.tears++;
  else if (colour === Streams.GREEN) game.tears = Math.max(0, game.tears - 1);
  // Live rev 243 (303ae327 t72-t74) emits neither SOUND_GREEN nor varbit 455 when tears stay at 0.
  if (game.tears !== before) {
    player.getPacketSender().sendSound(colour === Streams.BLUE ? SOUND_BLUE : SOUND_GREEN, 1, 0);
    player.getPacketSender().sendVarbit(TEARS_VARBIT, game.tears);
  }
}

function collectTick(player, game) {
  const moved = player.getMovementQueue().size() > 0 || !player.getLocation().equals(game.collectTile);
  if (moved) {
    // Live rev 243 (303ae327 t90/t122/t139/t154/t170/t187/t203, 133b499a t154): the leave tick
    // still applies one final tear/green step before leaning back.
    if (game.collectStage === "collecting") applyTear(player, game);
    return stopCollecting(player, game);
  }
  if (game.collectStage === "arriving") {
    game.collectStage = "leaning";
    return;
  }
  if (game.collectStage === "leaning") {
    game.collectStage = "collecting";
    player.performAnimation(new core.Animation(LEAN_FORWARD));
    player.getPacketSender().sendVarbit(COLLECTING_VARBIT, 1);
    return;
  }
  applyTear(player, game);
}

// --- The cave as an Area

function createCave() {
  class TearsOfGuthixCave extends core.Area {
    /** The time in the cave runs down and the streams fill the bowl every tick. */
    runsEveryTurnForBots() { return true; }

    process(mobile) {
      const player = mobile.isPlayer() ? mobile.getAsPlayer() : null;
      if (player) api.emitCustomEvent("tears-of-guthix:cave-process", { player });
      const game = player && games.get(player);
      if (!game) return;
      if (interrupted(player, game)) return abandon(player, game);
      if (game.outside) return;
      if (game.leaving) {
        const at = player.getLocation();
        if (!game.junaOpenedOnExit && at.getY() === BY_TAIL[1] && at.getX() <= BY_TAIL[0] && at.getX() >= OUTSIDE[0]) {
          game.junaOpenedOnExit = true;
          openJuna(player);
        }
        if (at.equals(tile(OUTSIDE))) {
          player.removeFlag(IGNORE_CLIPPING_FLAG);
          player.getMovementQueue().clearHeldStep();
          reachOutside(player, game);
          return;
        }
        stepScriptedWalk(player, game);
        return;
      }
      if (!game.started) {
        if (!stepScriptedWalk(player, game)) return;
        if (!game.opened) {
          letIn(player, game);
          stepScriptedWalk(player, game);
          return;
        }
        game.started = true;
        game.countdownGrace = true;
        releaseWalk(player, game);
        // Unlock on arrival (t62); next tick (t63) is the free control tick before QP decrements t64..t(63+QP).
        return;
      }
      const timingOut = !game.goal && !game.countdownGrace && game.ticksLeft <= 1;
      if (game.wall >= 0 && (!timingOut || game.collectStage === "collecting")) {
        collectTick(player, game);
      }
      if (game.goal) {
        if (game.tears >= game.goal) {
          game.reached = true;
          finish(player);
        }
        return;
      }
      if (game.countdownGrace) {
        game.countdownGrace = false;
        return;
      }
      game.ticksLeft--;
      if (game.countdownTicks++ % COUNTDOWN_SYNC_TICKS === 0 || game.ticksLeft <= 0) {
        player.getPacketSender().sendVarbit(COUNTDOWN_VARBIT, Math.max(0, game.ticksLeft));
      }
      if (game.ticksLeft <= 0) {
        player.sendMessage("Your time in the cave is up.");
        finish(player);
      }
    }

    postLeave(mobile, logout) {
      const player = mobile.isPlayer() ? mobile.getAsPlayer() : null;
      const game = player && games.get(player);
      if (player) api.emitCustomEvent("tears-of-guthix:cave-leave", { player, logout });
      // Taken out of the cave any other way than the walk: nothing is drunk. One who is out already and strolls off still is paid.
      if (game && (logout || !game.outside || interrupted(player, game))) cleanUp(player);
    }

    canTeleport(player) {
      return games.has(player) ? false : null;
    }
  }
  const { Boundary } = core;
  return new TearsOfGuthixCave([new Boundary(OUTSIDE[0], CAVE[1], CAVE[2], CAVE[3], PLANE)]);
}

/** The walk out is over: a weekly visit drinks, a quest run hands over its tears and leaves the week's visit unused. */
function reachOutside(player, game) {
  game.outside = true;
  if (!game.goal) return schedule(player, game, DRINK_DELAY_TICKS, startDrink);
  cleanUp(player);
  if (game.reached) game.onGoal?.(player);
}

/** Logging out mid-game drinks nothing; the player starts outside next time. */
function logout({ player }) {
  if (!player) return;
  if (games.has(player)) cleanUp(player);
  if (inCave(player)) player.setLocation(tile(OUTSIDE));
}

function login({ player }) {
  if (!player) return;
  if (inCave(player)) player.moveTo(tile(OUTSIDE));
  if (player.getEquipment().getSlot(core.Equipment.WEAPON_SLOT) === STONE_BOWL) holdBowl(player, false);
  const best = Number(player.getAttribute(PERSONAL_BEST_ATTRIBUTE)) || 0;
  if (best > 0) player.getPacketSender().sendVarbit(PERSONAL_BEST_VARBIT, best);
}

function startStreams() {
  streams = Streams.startStreams(core, redrawStreams);
}

function redrawStreams(index, colour) {
  Streams.drawWall(core, index, colour);
}

function death({ player }) {
  if (games.has(player)) cleanUp(player);
}

function blockEquipmentChange(event) {
  if (games.has(event.player)) event.allow = false;
}

function blockBowlBanking(event) {
  if (games.has(event.player)) event.allow = false;
}

function blockPresets(event) {
  if (!games.has(event.player)) return;
  event.allow = false;
  event.message = "You can't load a preset here.";
}

function shutdown() {
  for (const player of games.keys()) logout({ player });
}

module.exports = function registerCave(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.persistAttribute(PERSONAL_BEST_ATTRIBUTE, 0);
  api.persistAttribute(LAST_VISIT_ATTRIBUTE);
  api.registerArea(createCave());
  api.onServerStartup(startStreams);
  api.onCustomEvent("gameframe:ready", redrawPanel);
  api.onServerShutdown(shutdown);
  api.onObjectInteraction("Weeping wall", { "Collect-from": collectFrom });
  api.onCanEquip(blockEquipmentChange);
  api.onCanUnequip(blockEquipmentChange);
  api.onCanBankItem(blockBowlBanking);
  api.onCustomEvent("presets:can-use", blockPresets);
  api.onPlayerLogout(logout);
  api.onPlayerDisconnect(logout);
  api.onPlayerLogin(login);
  api.onPlayerBeforeDeath(death);
};

Object.assign(module.exports, {
  PLACE: { outside: OUTSIDE, cave: CAVE, plane: PLANE, countdown: COUNTDOWN_VARBIT, tears: TEARS_VARBIT },
  LAST_VISIT_ATTRIBUTE,
  animateJuna,
  distanceToJuna,
  enter,
  finish,
  isOccupied: () => games.size > 0,
  isPlaying,
  isQuestRun,
  questPoints,
  totalXp,
  today,
  _test: { xpPerTear, lowestSkill, games, setCore: (value) => { core = value; }, setApi: (value) => { api = value; } },
});
