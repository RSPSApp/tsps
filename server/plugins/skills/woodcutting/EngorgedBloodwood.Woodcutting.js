/**
 * Vampyrium's engorged bloodwood tree (https://oldschool.runescape.wiki/w/Engorged_bloodwood_tree, oldid 15378948): the
 * one-click way to bloodwood sap. docs/bloodwood-trees.md has the sources and the list of what is ours.
 *
 * Chopping fills the bar over it, a little every tick and more with each successful cut (a roll every 4 ticks, 165 XP).
 * With the bar full, the next click drains the tree into an empty bucket for 45 seconds, without XP. How full it is
 * belongs to each player and stays when they leave.
 *
 * Now and then a letvek crawls into another of the player's empty buckets. The tree can't be chopped again until it is
 * let go or fed a bucket of sap (https://oldschool.runescape.wiki/w/Letvek_in_a_bucket).
 */
const SkillingTimer = require("../SkillingTimer");
const { actionInterval, modalPause, pauseForLevelUp, scaledTicks } = require("../SkillActions");
const Bloodwood = require("./Bloodwood.Woodcutting");

const TREE_NAME = "Engorged bloodwood tree";
const PROGRESS_ATTRIBUTE = "engorged-bloodwood:progress";
const DRAINING_ATTRIBUTE = "engorged-bloodwood:draining";
const PROGRESS_VARBIT = "afk_bloodwood_tree_progress";
const DRAINING_VARBIT = "afk_bloodwood_tree_draining";

const FULL = 3800;
const DRAIN_TICKS = 75;
const FIRST_ROLL_TICKS = 2;
const ROLL_TICKS = 4;
const XP = 165;
const PET_BASE = 319283;
/**
 * Ours, set so that a full bar takes the Wiki's 110 seconds with a crystal axe and 118 with a dragon one at level 99:
 * 40 for every roll's four ticks and 100 more for a successful cut, at 43% and 37% a roll. The other axes and levels
 * follow the sulliuscep's chart, scaled to those two.
 */
const PROGRESS_PER_ROLL = 40;
const PROGRESS_PER_CUT = 100;
const CUT_CHANCE = [[5, 23], [7, 35], [10, 48], [11, 55], [12, 61], [15, 74], [17, 87], [19, 95]];
const CRYSTAL_CUT_CHANCE = [22, 110];

const BAR_NPC = 15733;
const BAR = { id: 84, width: 120 };
const COLLECT_ANIMATION = "human_collect_sap";
const COLLECT_ANIMATION_TICKS = 3;
const CHOP_ANIMATION_TICKS = 4;
/** Ours: the Wiki gives no chance. */
const LETVEK_CHANCE = 1 / 10;

const LETVEK_NAME = "Letvek in a bucket";
const SAP_NAME = "Bucket of bloodwood sap";
// Wiki, Transcript:Letvek in a bucket.
const LETVEK_CAUGHT = "A letvek crawls into one of your buckets. It looks ready to drink sap.";
const LETVEK_FIRST = "You should get rid of the letvek in your bucket before it drinks up all of your sap.";
const LETVEK_RELEASED = "You gently shoo the letvek.";
const LETVEK_FEED = "Feed the letvek your sap?";
const LETVEK_FED = "The letvek happily laps up the sap and scurries away.";
// The recorded refusal for another item (rsprox recording 223/00013, a tome).
const NOT_BANKABLE = "A magical force prevents you from banking this item!";

let api = null;
let core = null;
let helpers = null;
let tick = 0;

/** player -> what they are doing at the tree. */
const sessions = new Map();

const sendVarbit = (player, name, value) => player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(name), value);
const progressOf = (player) => player.getAttribute(PROGRESS_ATTRIBUTE) ?? 0;
const isDraining = (player) => player.getAttribute(DRAINING_ATTRIBUTE) === true;
const slotOf = (player, itemId) => player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);

function setProgress(player, progress, draining) {
  player.setAttribute(PROGRESS_ATTRIBUTE, progress);
  sendVarbit(player, PROGRESS_VARBIT, Math.round(progress));
  if (isDraining(player) === draining) return;
  player.setAttribute(DRAINING_ATTRIBUTE, draining);
  sendVarbit(player, DRAINING_VARBIT, draining ? 1 : 0);
}

function setItem(player, slot, itemId) {
  player.getInventory().setItem(slot, new core.Item(itemId, 1)).refreshItems();
}

/** Boxes with an item's picture, one after the other. */
function itemBoxes(player, itemId, ...texts) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  const chain = new DialogueChainBuilder();
  texts.forEach((text, index) => chain.add(new ItemStatementDialogue(index, itemId, text)));
  player.getDialogueManager().startDialogues(chain);
}

// ---- At the tree ----

function stop(player, resetAnimation = true) {
  const session = sessions.get(player);
  if (!session) return;
  sessions.delete(player);
  if (session.bar) api.removeNpc(session.bar);
  if (resetAnimation) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
}

function click(event) {
  const { player, object } = event;
  const draining = isDraining(player);
  const current = sessions.get(player);
  // Another click on it doesn't start the same thing over.
  if (current && current.draining === draining && current.at.equals(player.getLocation())) return true;
  player.getSkillManager().stopSkillable?.();
  stop(player, false);
  if (!canWork(player, draining)) return true;
  player.getCombat()?.reset?.();
  player.forcePositionToFace(object.getLocation());
  const at = object.getLocation();
  const bar = api.spawnNpc({ id: BAR_NPC, x: at.getX() + 1, y: at.getY() + 1, z: at.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
  bar?.setFlag?.("combat:no-retaliate");
  const session = { draining, bar, at: player.getLocation().clone(), teleports: player.getTeleportSerial(), nextRoll: 0, nextAnimation: 0 };
  sessions.set(player, session);
  begin(player, session);
  return true;
}

/** Everything the tree asks for, with the one line that says what is missing. */
function canWork(player, draining) {
  const I = core.ItemIdentifiers;
  if (!Bloodwood.questDone(player)) {
    player.sendMessage(Bloodwood.NEED_QUEST);
    return false;
  }
  if (!draining && slotOf(player, I.LETVEK_IN_A_BUCKET) >= 0) {
    itemBoxes(player, I.LETVEK_IN_A_BUCKET, LETVEK_FIRST);
    return false;
  }
  if (!draining && player.getSkillManager().getCurrentLevel(core.Skill.WOODCUTTING) < Bloodwood.REQUIRED_LEVEL) {
    player.sendMessage(helpers.levelMessage({ requiredLevel: Bloodwood.REQUIRED_LEVEL }));
    return false;
  }
  if (!draining && !helpers.findBestUsableAxe(player)) {
    player.sendMessage(helpers.noAxeMessage);
    return false;
  }
  if (slotOf(player, I.BUCKET) < 0) {
    player.sendMessage(Bloodwood.NEED_BUCKET);
    return false;
  }
  return true;
}

function begin(player, session) {
  showBar(player, session);
  if (session.draining) {
    animate(player, session);
    return;
  }
  helpers.sendSwing(player);
  animate(player, session);
  // The skilling timer another chop left is kept, so clicking the tree again doesn't roll sooner.
  const ready = SkillingTimer.readyAt(player, tick);
  session.nextRoll = ready !== undefined && ready > tick ? ready : tick + scaledTicks(api, "Woodcutting", FIRST_ROLL_TICKS);
  session.nextAnimation = session.nextRoll;
}

function animate(player, session) {
  if (session.draining) {
    player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(COLLECT_ANIMATION)));
    session.nextAnimation = tick + COLLECT_ANIMATION_TICKS;
    return;
  }
  player.performAnimation(new core.Animation(helpers.findBestUsableAxe(player).animationId));
  session.nextAnimation = tick + CHOP_ANIMATION_TICKS;
}

function showBar(player, session) {
  session.bar?.showHeadbar(BAR.id, { fill: (progressOf(player) * BAR.width) / FULL });
}

function chopTick(player, session) {
  if (tick >= session.nextAnimation) animate(player, session);
  if (tick < session.nextRoll) return;
  const interval = actionInterval(api, player, core.Skill.WOODCUTTING, "chop", ROLL_TICKS);
  session.nextRoll = tick + interval;
  SkillingTimer.roll(player, session.nextRoll, tick);
  const axe = helpers.findBestUsableAxe(player);
  const chance = helpers.calculateCutChance(
    player.getSkillManager().getCurrentLevel(core.Skill.WOODCUTTING),
    { cutChance: CUT_CHANCE, crystalCutChance: CRYSTAL_CUT_CHANCE },
    axe,
  );
  const cut = Math.random() < chance;
  if (cut) cutTree(player, axe);
  // The passive share comes with each roll, so a faster pace speeds up all of it alike.
  const progress = Math.min(FULL, progressOf(player) + PROGRESS_PER_ROLL + (cut ? PROGRESS_PER_CUT : 0));
  setProgress(player, progress, progress >= FULL);
  if (progress >= FULL) {
    showBar(player, session);
    stop(player);
  }
}

function cutTree(player, axe) {
  const { CRYSTAL_AXE, CRYSTAL_FELLING_AXE } = core.ItemIdentifiers;
  const ration = helpers.useFellingRation(player, axe);
  helpers.rollForesterRationEnergy(player, axe, ration);
  if (axe.id === CRYSTAL_AXE || axe.id === CRYSTAL_FELLING_AXE) helpers.useCrystalCharge(player, axe.id);
  const xp = XP * helpers.lumberjackXpMultiplier(player);
  player.getSkillManager().addExperiences(core.Skill.WOODCUTTING, ration ? xp + xp / 10 : xp);
  api.emitCustomEvent("pets:skilling-roll", { player, skill: core.Skill.WOODCUTTING, petBase: PET_BASE, handled: false });
}

function drainTick(player, session) {
  const left = Math.max(0, progressOf(player) - FULL / DRAIN_TICKS);
  if (left > 0.5) {
    setProgress(player, left, true);
    if (tick >= session.nextAnimation) animate(player, session);
    return;
  }
  setProgress(player, 0, false);
  showBar(player, session);
  stop(player);
  const I = core.ItemIdentifiers;
  setItem(player, slotOf(player, I.BUCKET), I.BUCKET_OF_BLOODWOOD_SAP);
  const another = slotOf(player, I.BUCKET);
  if (another < 0 || Math.random() >= LETVEK_CHANCE) return;
  setItem(player, another, I.LETVEK_IN_A_BUCKET);
  itemBoxes(player, I.LETVEK_IN_A_BUCKET, LETVEK_CAUGHT, LETVEK_FIRST);
}

function processPlayer(player, session) {
  // From the cast on, so nothing is paid while it plays; the reset would cut the teleport's own animation short.
  if (player.isTeleportingReturn() || player.getTeleportSerial() !== session.teleports) return stop(player, false);
  if (!player.isRegistered() || player.getHitpoints() <= 0 || !player.getLocation().equals(session.at)
    || player.getMovementQueue().size() > 0) {
    return stop(player);
  }
  const pause = modalPause(session, player);
  if (pause === "paused") return;
  if (!canWork(player, session.draining)) return stop(player);
  if (pause === "restart") return begin(player, session);
  if (session.draining) drainTick(player, session);
  else chopTick(player, session);
  if (sessions.get(player) === session) showBar(player, session);
}

function processTick() {
  tick++;
  SkillingTimer.step("engorged-bloodwood");
  for (const [player, session] of [...sessions]) processPlayer(player, session);
}

// ---- The letvek ----

function release({ player, slot }) {
  const I = core.ItemIdentifiers;
  if (player.getInventory().getItems()[slot]?.getId() !== I.LETVEK_IN_A_BUCKET) return false;
  setItem(player, slot, I.BUCKET);
  player.sendMessage(LETVEK_RELEASED);
  return true;
}

function offerSap({ player }) {
  const { DialogueChainBuilder, ItemIdentifiers, ItemStatementDialogue, OptionDialogue } = core;
  const answer = {
    executeOption(option) {
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) === 1) feed(player);
    },
  };
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, ItemIdentifiers.LETVEK_IN_A_BUCKET, LETVEK_FEED),
    new OptionDialogue(1, answer, "Yes", "No").setTitle("Select an option"),
  ));
  return true;
}

/** Both are looked for again: they may be gone since the question. */
function feed(player) {
  const I = core.ItemIdentifiers;
  const sap = slotOf(player, I.BUCKET_OF_BLOODWOOD_SAP);
  const letvek = slotOf(player, I.LETVEK_IN_A_BUCKET);
  if (sap < 0 || letvek < 0) return;
  setItem(player, sap, I.BUCKET);
  setItem(player, letvek, I.BUCKET);
  itemBoxes(player, I.LETVEK, LETVEK_FED);
}

/** Wiki, Letvek in a bucket: not bankable. */
function refuseBanking(event) {
  if (event.item?.getId?.() !== core.ItemIdentifiers.LETVEK_IN_A_BUCKET) return;
  event.allow = false;
  if (!event.quiet) event.player.sendMessage(NOT_BANKABLE);
}

// ---- Events ----

function restore({ player }) {
  if (progressOf(player) > 0) sendVarbit(player, PROGRESS_VARBIT, Math.round(progressOf(player)));
  if (isDraining(player)) sendVarbit(player, DRAINING_VARBIT, 1);
}

/** The long home teleport can't be cast at work here, as at any tree. */
function refuseHomeTeleport(cast) {
  if (sessions.has(cast.player)) cast.refused = true;
}

/** The player did something else, or left. */
function interrupted({ player }) {
  stop(player, false);
}

function pauseAtLevelUp(event) {
  pauseForLevelUp(event, sessions, (player) => stop(player, false));
}

function startTicking() {
  core.TaskManager.submit(new (class EngorgedBloodwoodTask extends core.Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      processTick();
    }
  })());
}

/** `woodcutting`: the Woodcutting plugin's helpers (see Woodcutting.plugin.js). */
function attach(pluginApi, woodcutting) {
  api = pluginApi;
  core = pluginApi.core;
  helpers = woodcutting;
  pluginApi.persistAttribute(PROGRESS_ATTRIBUTE, 0);
  pluginApi.persistAttribute(DRAINING_ATTRIBUTE, false);
  pluginApi.onServerStartup(startTicking);
  pluginApi.onObjectInteraction(TREE_NAME, { Chop: click });
  pluginApi.onItemAction(LETVEK_NAME, { Release: release });
  pluginApi.onItemOnItem(SAP_NAME, LETVEK_NAME, offerSap);
  pluginApi.onCanBankItem(refuseBanking);
  pluginApi.onCustomEvent("player:interaction-cleared", interrupted);
  pluginApi.onCustomEvent("home-teleport:cast", refuseHomeTeleport);
  pluginApi.onCustomEvent("player:emote", interrupted);
  pluginApi.onCustomEvent("level-up:popup-opened", pauseAtLevelUp);
  pluginApi.onPlayerDisconnect(interrupted);
  pluginApi.onPlayerLogin(restore);
}

module.exports = {
  attach,
  _test: { sessions, PROGRESS_ATTRIBUTE, DRAINING_ATTRIBUTE, LETVEK_CAUGHT, LETVEK_FIRST, LETVEK_RELEASED, LETVEK_FEED, LETVEK_FED },
};
