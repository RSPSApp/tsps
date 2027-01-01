/**
 * Motherlode Mine: mine pay-dirt, wash it in Prospector Percy's machine and collect the ore from
 * the sack. Behaviour is from the OSRS Wiki and live captures (docs/motherlode-mine.md); the rest
 * follows OpenRune-Server's motherlode-mine module (ISC).
 *
 * This is under areas/ so its "Ladder" handler runs before the generic one in objects/Ladders.
 */
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { TaskManager } = require("../../src/main/typescript/elvarg/game/task/TaskManager");
const { NpcIds } = require("../../src/main/typescript/elvarg/util/IdEnums");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");
const Mine = require("./motherlode/State.MotherlodeMine");
const Veins = require("./motherlode/Veins.MotherlodeMine");
const Sack = require("./motherlode/Sack.MotherlodeMine");
const Machine = require("./motherlode/Machine.MotherlodeMine");
const Rockfalls = require("./motherlode/Rockfalls.MotherlodeMine");
const Crates = require("./motherlode/Crates.MotherlodeMine");
const { died } = require("../world/Landing");

/** The mine's map square, where the HUD shows. */
const MINE_ZONE = { ...Mine.MINE, levels: [Mine.MINE.z] };

/** The HUD (interface 382) in the toplevel's overlay_hud (161:8), as captured. */
const HUD = 382;
const OVERLAY_HUD_UID = (161 << 16) | 8;

/** Crawling in and out (as captured going in): animation and sound, then moved the next tick. */
const CRAWL_ANIMATION = 2796;
const CRAWL_SOUND = 2454;
const CRAWL = {
  26654: { to: [3728, 5692] },
  26655: { to: [3060, 9766] },
  30374: { to: [3718, 5678] },
  30375: { to: [3054, 9744], miningGuild: true },
};
const MINING_GUILD_LEVEL = 60;

/** The ladder to the upper level, at its foot and its top (multilocs on varbit 2086). */
const LADDER_BOTTOM = 19044;
const PERCY = 6562; // motherlode_percy
const PERCY_LADDER_HEAD = 556; // chatquiz3
const LADDER_TOP = 19045;
const LADDER_UP = { to: [3755, 5675], animation: 828 };
const LADDER_DOWN = { to: [3755, 5672], animation: 827 };
const LADDER_TICKS = 2;

/** Percy's unlocks, in nuggets (Wiki). */
const PRICES = { upperLevel: 100, upperHopper: 50, biggerSack: 200 };
/**
 * The transcript steps that are the purchases: "You pay Percy N nuggets.". The Wiki has no lines
 * for buying the bigger sack, so its step is added in npc-dialogues.json like the others.
 */
const PAY_STEPS = { oc01u6: "upperLevel", gj_wc0: "upperHopper", percyBiggerSack: "biggerSack" };

let now = 0;

function later(player, ticks, action) {
  TaskManager.submit(new (class extends Task {
    constructor() { super(ticks, player); }
    execute() { action(); this.stop(); }
  })());
}

// Play sends the gameframe again, even if the sender still remembers our previous mount.
// A replacement can itself be group 382. Only the exact lifetime we opened belongs to us.
const mineHuds = new WeakSet();

function showHud(player) {
  const sender = player.getPacketSender();
  // mountSubInterface returns our lifetime even when an opened hook has already replaced it.
  // Keep retired lifetimes weakly, just as for the sack's chatboxes.
  mineHuds.add(sender.mountSubInterface(OVERLAY_HUD_UID, HUD, 1));
}

// The place the player came from may close its overlay only after this (the Tempoross lobby), so entering takes the slot.
function enterMine({ player }) {
  Mine.syncVarbits(player);
  showHud(player);
}

function redrawMine({ player }) {
  const at = player.getLocation();
  const { minX, maxX, minY, maxY, z } = Mine.MINE;
  if (at.getZ() !== z || at.getX() < minX || at.getX() > maxX || at.getY() < minY || at.getY() > maxY) return;
  if (player.isLeavingWorld?.() || core.Server.isShuttingDown()) return;
  const current = player.getPacketSender().getSubInterfaceAt(OVERLAY_HUD_UID);
  if (current && !mineHuds.has(current)) return Mine.syncVarbits(player);
  enterMine({ player });
}

function closeHud(player) {
  const sender = player.getPacketSender();
  const current = sender.getSubInterfaceAt(OVERLAY_HUD_UID);
  if (mineHuds.has(current)) sender.closeSubInterfaceMount(current);
}

function leaveMine({ player }) {
  player.getPacketSender().sendVarbit(Mine.VARBIT_UPPER_LEVEL, 0);
  closeHud(player);
}

let core;

/** Moves the player within the mine, keeping the ladders right for their level. */
function moveTo(player, [x, y]) {
  if (died(player)) return;
  player.moveTo(new Location(x, y, 0));
  player.getPacketSender().sendVarbit(Mine.VARBIT_UPPER_LEVEL, Mine.isUpperLevel(x, y) ? 1 : 0);
}

function crawl({ player, objectId }) {
  const route = CRAWL[objectId];
  if (!route) return false;
  if (route.miningGuild && player.getSkillManager().getCurrentLevel(Skill.MINING) < MINING_GUILD_LEVEL) {
    player.sendMessage(`You need a Mining level of ${MINING_GUILD_LEVEL} to access the Mining Guild.`);
    return;
  }
  player.performAnimation(new Animation(CRAWL_ANIMATION));
  player.getPacketSender().sendSoundEffect(CRAWL_SOUND, 2, 4, 10);
  later(player, 1, () => {
    moveTo(player, route.to);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  });
}

function climb({ player, objectId }) {
  if (objectId !== LADDER_BOTTOM && objectId !== LADDER_TOP) return false;
  const up = objectId === LADDER_BOTTOM;
  if (up && !Mine.stateOf(player).upperLevel) {
    // Percy answers from where he stands (rsprox 3e1b1cf9 t5670, rev 242; 88ddc26a t9039, rev 241).
    const { DialogueChainBuilder, NpcDialogue, EndDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new NpcDialogue(0, PERCY, "Ye wants to go up there, eh? Gimme 100 golden<br>nuggets first. Then ye can go up as many times as ye<br>pleases - I won't charge ye again.", undefined, PERCY_LADDER_HEAD),
      new EndDialogue(1),
    ));
    return;
  }
  const ladder = up ? LADDER_UP : LADDER_DOWN;
  player.performAnimation(new Animation(ladder.animation));
  later(player, LADDER_TICKS, () => {
    moveTo(player, ladder.to);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  });
}

function mineVein(event) {
  return Veins.mineVein(event);
}

function mineRockfall(event) {
  return Rockfalls.mineRockfall(event, now);
}

// --- Prospector Percy's unlocks, through his Wiki transcript.

function nuggets(player) {
  return player.getInventory().getAmount(Mine.GOLDEN_NUGGET);
}

/** Answers the transcript's "If the player ..." conditions. */
function percyCondition({ player, npcId, text }) {
  if (npcId !== NpcIds.PROSPECTOR_PERCY) return null;
  const state = Mine.stateOf(player);
  const owned = [!!state.upperLevel, !!state.biggerSack, !!state.upperHopper];
  // A purchase's "has N nuggets" is false once it's owned: the transcript can replay a menu after it.
  const answers = {
    "If the player has none of the three upgrades unlocked:": owned.every((has) => !has),
    "If the player has only the upper level unlocked:": owned[0] && !owned[1] && !owned[2],
    "If the player has only the bigger sack unlocked:": !owned[0] && owned[1] && !owned[2],
    "If the player has both the upper level and bigger sack unlocked without the super hopper unlocked:":
      owned[0] && owned[1] && !owned[2],
    "If the player has the upper level, bigger sack, and super hopper unlocked:": owned.every(Boolean),
    // The transcript says 54 here and 57 everywhere else; the Wiki's requirement is 57.
    "If the player has 100 nuggets and is at least level 54 Mining:": !owned[0]
      && nuggets(player) >= PRICES.upperLevel && Mine.baseMiningLevel(player) >= Mine.UPPER_LEVEL_LEVEL,
    "If the player is not at least level 57 Mining:": Mine.baseMiningLevel(player) < Mine.UPPER_LEVEL_LEVEL,
    "If the player does not have 100 nuggets:": nuggets(player) < PRICES.upperLevel,
    "If the player has 200 nuggets:": !owned[1] && nuggets(player) >= PRICES.biggerSack,
    "If the player does not have 200 nuggets:": nuggets(player) < PRICES.biggerSack,
    "If the player has 50 nuggets:": !owned[2] && nuggets(player) >= PRICES.upperHopper,
    "If the player doesn't have 50 nuggets:": nuggets(player) < PRICES.upperHopper,
  };
  return Object.hasOwn(answers, text) ? answers[text] : null;
}

function buy(player, upgrade) {
  const state = Mine.stateOf(player);
  if (state[upgrade] || nuggets(player) < PRICES[upgrade]) return false;
  player.getInventory().delete(Mine.GOLDEN_NUGGET, PRICES[upgrade]);
  state[upgrade] = true;
  Mine.save(player, state);
  Mine.syncVarbits(player);
  return true;
}

/** "You pay Percy N nuggets." is where each purchase happens (sent once as a message). */
function percyPays({ player, npcId, stepId, kind }) {
  const upgrade = PAY_STEPS[stepId];
  if (npcId !== NpcIds.PROSPECTOR_PERCY || !upgrade || kind !== "message") return;
  buy(player, upgrade);
}

// --- Logging in and out, and the mine's clock.

function login({ player }) {
  Machine.resume(player);
}

function logout({ player }) {
  closeHud(player);
  Veins.stopMining(player, false);
  Machine.forget(player);
  Rockfalls.forget(player);
}

/** An inventory action or an attack (auto-retaliate too) replaces mining a vein, as at a rock. */
function interruptMining({ player }) {
  Veins.stopMining(player);
}

function tick() {
  now++;
  Veins.tick(now);
  Machine.tick(now);
  Rockfalls.tick(now);
}

function start() {
  Veins.spawnAll();
  Machine.start(now);
  TaskManager.submit(new (class extends Task {
    constructor() { super(1); }
    execute() { tick(); }
  })());
}

/** Ours: no capture has the pay-dirt refusal, so it's the repo's unbankable-item line. */
const UNBANKABLE_TEXT = "A magical force prevents you from banking this item!";

/**
 * Wiki (Pay-dirt): "Pay-dirt cannot be deposited in the bank" (Bankable: No). Every bank and
 * deposit box path asks onCanBankItem. A Deposit-all asks once per pay-dirt, so only the
 * container's first pay-dirt slot sends the line (ours: one line per deposit, not per pay-dirt).
 */
function refuseBanking(event) {
  if (event.item?.getId?.() !== Mine.PAY_DIRT) return;
  event.allow = false;
  if (event.quiet) return;
  const items = event.bulk && Number.isInteger(event.slot) ? event.container?.getItems?.() : null;
  if (items?.slice(0, event.slot).some((item) => item?.getId?.() === Mine.PAY_DIRT)) return;
  event.player?.sendMessage?.(UNBANKABLE_TEXT);
}

module.exports = {
  name: "MotherlodeMine",
  description: "Motherlode Mine: mining pay-dirt, washing it in Prospector Percy's machine and collecting ore from the sack, with its HUD.",
  members: true,
  _test: { tick, start, crawl, climb, percyCondition, percyPays, enterMine, refuseBanking, UNBANKABLE_TEXT },
  register(api) {
    core = api.core;
    Machine.init(api);
    Crates.init(api);
    Veins.init(api);
    Rockfalls.init(api);
    api.persistAttribute(Mine.STATE_ATTRIBUTE, { sack: {}, machine: [], held: [] });
    api.onServerStartup(start);
    api.onPlayerLogin(login);
    api.onPlayerLogout(logout);
    api.onCustomEvent("player:interaction-cleared", interruptMining);
    api.onCanBankItem(refuseBanking);
    api.onZoneEnter(MINE_ZONE, enterMine);
    api.onZoneExit(MINE_ZONE, leaveMine);
    api.onCustomEvent("gameframe:ready", redrawMine);
    api.onCustomEvent("gameframe:ready", Sack.rememberBox);
    api.onCustomEvent("player:input", Sack.guardReply);
    api.onObjectInteraction("Cave", { Enter: crawl });
    api.onObjectInteraction("Tunnel", { Exit: crawl });
    api.onObjectInteraction("Ladder", { Climb: climb });
    // The dark tunnels are Agility shortcuts (skills/data/agility-shortcuts.json), with the
    // eastern one's diary gate.
    api.onObjectInteraction("Ore vein", { Mine: mineVein });
    api.onObjectInteraction("Rockfall", { Mine: mineRockfall });
    api.onObjectInteraction("Hopper", { Deposit: Machine.deposit });
    api.onObjectRoute(Machine.routeToHopper);
    api.onObjectInteraction("Sack", { Search: Machine.searchSack });
    api.onObjectInteraction("Empty sack", { Search: Machine.searchSack });
    api.onObjectInteraction("Broken strut", { Hammer: Machine.hammerStrut });
    api.onObjectInteraction("Crate", { Search: Crates.search });
    api.onNpcDialogueCondition(percyCondition);
    api.onCustomEvent("npc-dialogue:action", percyPays);
    api.registerCommand("mlmstrut", Machine.forceBreak, PlayerRights.DEVELOPER, "Break a Motherlode Mine strut");
  },
};
