/**
 * The Ogre coffins outside Jiggig and in its dungeon: https://oldschool.runescape.wiki/w/Ogre_Coffin,
 * /w/Transcript:Ogre_Coffin and /w/Ogre_coffin_key.
 *
 * Both ways in need the quest begun. Open takes the Ogre coffin key every zogre and skogre drops, which crumbles. Pick-lock
 * needs 20 Thieving, room in the inventory and no fight, and warns once with the sign's text: 27 XP and the loot, or 0.5 XP
 * and numb fingers (1 to 4 Thieving), a snapped lockpick or both. Any try may let a spore cloud out (disease from 10), less
 * often with more Agility.
 * Outside, a failure brings the guards: one who reaches the thief drops them down a chute into the dungeon. None strikes
 * a thief in the gap between the northern and the middle coffin. The bones and the other loot are two rolls.
 *
 * The Wiki's clip (File:Ogre coffin disease.mp4) shows human_lockedchest's pose, the lid off for at least three ticks and
 * the cloud, the cache's thzfe_sporecloud, as it opens. No recording of a coffin being opened was found on either
 * rsprox site.
 * Ours is listed in docs/thieving.md, "Ogre coffins".
 */
const { underAttack } = require("../../combat/EnteringInCombat");
const { aboard, onTheWay } = require("../../world/Landing");
const Common = require("./Common.Thieving");
const { failureXp, fumbled } = require("./HamTrapdoor.Thieving");
const { chartChance, knockedOut } = require("./HamHideout.Thieving");
const { clue, openChest } = require("./PicklockChests.Thieving");

const QUEST_KEY = "zogre_flesh_eaters";
/** The sign's warning has been read and the lock picked anyway: it isn't shown again. */
const WARNED_ATTRIBUTE = "ogre-coffins:warned";

const LEVEL = 20;
const XP = 27;
const CHARTS = Object.freeze({ bare: Object.freeze([0, 127]), lockpick: Object.freeze([0, 191]) });
/** The most Thieving a failure drains; the least is 1. */
const MAX_DRAIN = 4;
const DISEASE = 10;
/** Ours: a try's chance of the spore cloud out of 256, at 1 and at 99 Agility. */
const SPORE_CHART = Object.freeze([64, 16]);
/** Ours: how often a failure snaps the lockpick, as Ali Morrisane's caskets do (RogueTrader.plugin.js). */
const SNAP_CHANCE = 0.2;
/** Ours: how often a failure snaps the lockpick and leaves the fingers alone; the transcript has "either or both". */
const SNAP_ONLY_CHANCE = SNAP_CHANCE / 2;
/**
 * Ours: H.A.M.'s trapdoor's, whose lines these are (HamTrapdoor.Thieving.js). There another click repeats the line and
 * leaves the clock running (rsprox.net 3199: clicked at ticks 13131, 13134 and 13137, open at 13138).
 */
const ATTEMPT_TICKS = 7;
/** The clip's; the exact time is ours. */
const OPEN_TICKS = 3;

/** Each closed coffin's open one: 6848 and 6883 stand free, 6850 and 6853 lie in a wall. */
const OPEN_LOCS = Object.freeze({
  OGRE_COFFIN_3: "OGRE_COFFIN_11", OGRE_COFFIN_10: "OGRE_COFFIN_12",
  OGRE_COFFIN_4: "OGRE_COFFIN_13", OGRE_COFFIN_7: "OGRE_COFFIN_13",
});

const PICK_ANIMATION = "human_lockedchest";
const PICK_SOUND = 2402;
const LID_SOUND = 54; // coffin_open, the quest's own coffin (Tomb.ZogreFleshEaters.js)
const SPORE_CLOUD = "thzfe_sporecloud";

/** The guards at the coffins; the third Ogre guard keeps the barricade. */
const GUARD = "OGRE_GUARD_2";
const GUARD_BLOW = "ogre_attack";
/** Ours: how far from the thief a guard notices, and how long he keeps coming. */
const NOTICE_TILES = 10;
const CHASE_TICKS = 10;
/** Between the northern and the middle coffin, where the Wiki has a thief picking "without being caught". */
const SAFE_TILE = Object.freeze([2448, 3038]);
/** Where the chute ends: the Wiki's six. */
const CHUTE_ENDS = Object.freeze([
  [2438, 9441, 2], [2484, 9411, 2], [2451, 9461, 2], [2468, 9463, 2], [2470, 9386, 2], [2486, 9459, 2],
]);

const MESSAGE = Object.freeze({
  LOCKED: "The lid to the coffin feels very solid, it won't budge. However, you can see a very crude lock mechanism, maybe a key will open it?",
  KEY: "You unlock the coffin with your zogre coffin key...",
  CRUMBLES: "The key crumbles in the lock!",
  SIGN: "You see a sign nearby which catches your attention.",
  WARNING: "<col=000080>~ All yous creatures leaves dem dead-uns boxes alone...else yous<br>gonna get bashed and shoved down da under-earth wiv da zogries,<br>yous gonna get da sickies by da zogries and end up a <col=800000>dead-un<col=000080>! ~",
  SURE: "Are you sure you want to pick the lock?",
  YES: "Yes, I'll continue picking the lock.",
  NO: "No, I've had second thoughts.",
  UNSTARTED: "Leave da coffins, creature. Yous go speak wiv Grish.", // ours: the Wiki only says who he sends them to
  LEVEL: `You need a Thieving level of at least ${LEVEL} to do this.`,
  FULL: "You have no space in your inventory for any loot you might find.",
  FIGHTING: "You're in mortal danger, thieving is the last thing on your mind.",
  ATTEMPT: "You attempt to pick the lock on the coffin.",
  SPORES: "Your clumsiness releases a disease ridden spore cloud.",
  SNAPS: "Your lockpick snaps.",
  UNLOCK: "You unlock the coffin...",
  FOUND: "You find something...",
  NO_ROOM: "You have no more inventory space for the items you found.",
  THIEF: "Ogre Guard: Hey thief! I's gonna teach ya!",
  LESSON: "Dat teaches you da lesson!",
  CHUTE: "You're knocked unconscious and dropped down a chute.",
  WAKE: "You slowly wake up in an unknown place.",
});

/** Out of 128: [ItemIdentifiers key, the line's words, weight]. Which bones are "standard" and which "ancestral" is ours. */
const BONES = Object.freeze([
  ["ZOGRE_BONES", "standard zogre bones", 64], [null, null, 35], ["FAYRG_BONES", "ancestral fayrg bones", 14],
  ["RAURG_BONES", "ancestral raurg bones", 10], ["OURG_BONES", "ancestral ourg bones", 5],
]);
/** Out of 100: [ItemIdentifiers key, least, most, weight]. */
const OTHER = Object.freeze([
  [null, 0, 0, 24], ["COINS", 6, 20, 15],
  ["BRONZE_AXE", 1, 1, 3], ["IRON_AXE", 1, 1, 3], ["STEEL_AXE", 1, 1, 3],
  ["BRONZE_PICKAXE", 1, 1, 3], ["IRON_PICKAXE", 1, 1, 3], ["STEEL_PICKAXE", 1, 1, 3],
  ["BRONZE_DAGGER", 1, 1, 3], ["IRON_DAGGER", 1, 1, 3], ["STEEL_DAGGER", 1, 1, 3],
  ["BRONZE_NAILS", 1, 11, 2], ["IRON_NAILS", 1, 11, 2], ["STEEL_NAILS", 1, 11, 2], ["BLACK_NAILS", 1, 11, 2],
  ["KNIFE", 1, 1, 3], ["RUSTY_SWORD", 1, 1, 4], ["DAMAGED_ARMOUR", 1, 1, 4], ["LEATHER_BODY", 1, 1, 3],
  ["TINDERBOX", 1, 1, 2], ["BUTTONS", 1, 1, 2], ["UNCUT_OPAL", 1, 1, 3], ["UNCUT_JADE", 1, 1, 3],
  ["GRIMY_LANTADYME", 1, 1, 125 / 128], ["GRIMY_DWARF_WEED", 1, 1, 3 / 128], ["CLUE", 1, 1, 1],
]);

/** Players at a lock: the task of each one's last click on it. */
const picking = new WeakMap();
/** Guards after a thief. */
const chasing = new WeakSet();

const spam = (player, text) => player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, text);
const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);
const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
/** Struck by a guard, or held by something else. */
const held = (player) => player.getMovementQueue().isMovementBlocked();
const between = (least, most) => least + Math.floor(Math.random() * (most - least + 1));

function boxes(player, texts) {
  const chain = new Common.core.DialogueChainBuilder();
  texts.forEach((text, index) => chain.add(new Common.core.StatementDialogue(index, text)));
  player.getDialogueManager().startDialogues(chain);
}

/** One row of a table whose last column is its weight. */
function rolled(table) {
  let roll = Math.random() * table.reduce((sum, row) => sum + row.at(-1), 0);
  return table.find((row) => (roll -= row.at(-1)) < 0) ?? table[0];
}

// The loot ---------------------------------------------------------------------------------------------------------

/** Puts a find in the inventory; one that doesn't fit is lost, and said so. */
function take(player, item) {
  if (player.getInventory().getAddableAmount(item) < item.getAmount()) {
    player.sendMessage(MESSAGE.NO_ROOM);
    return false;
  }
  player.getInventory().add(item, false);
  player.getInventory().refreshItems();
  return true;
}

/** The lid comes off for everyone to see, and the player gets what the two rolls find. */
function lift(player, coffin) {
  const I = Common.core.ItemIdentifiers;
  openChest(coffin, openLoc(coffin), OPEN_TICKS);
  sound(player, LID_SOUND);
  const lines = [];
  const [bones, words] = rolled(BONES);
  if (bones && take(player, new Common.core.Item(I[bones], 1))) {
    lines.push(`You find some ${words}.`);
    player.sendMessage(lines[0]);
  }
  const [other, least, most] = rolled(OTHER);
  const item = other === "CLUE" ? clue(player, "easy") : other && new Common.core.Item(I[other], between(least, most));
  if (item && take(player, item)) lines.push(MESSAGE.FOUND);
  if (lines.length > 0) boxes(player, lines);
}

function openLoc(coffin) {
  const L = Common.core.ObjectIdentifiers;
  return L[Object.entries(OPEN_LOCS).find(([closed]) => L[closed] === coffin.getId())[1]];
}

// The guards -------------------------------------------------------------------------------------------------------

/** Down the chute, with the fall, fade and waking of H.A.M.'s own (recorded there). */
function teach(player, guard) {
  // Held from the blow on, not from the knock-out's first tick, so neither a step nor a second guard comes between.
  player.getMovementQueue().setBlockMovement(true).reset();
  player.sendMessage(MESSAGE.THIEF);
  guard.performAnimation(new Common.core.Animation(Common.core.CacheDefinitions.getSeqId(GUARD_BLOW)));
  knockedOut(player, CHUTE_ENDS[between(0, CHUTE_ENDS.length - 1)], {
    struck() {
      guard.forceChat(MESSAGE.LESSON);
      player.sendMessage(MESSAGE.CHUTE);
      boxes(player, [MESSAGE.CHUTE]);
    },
    woke() {
      player.sendMessage(MESSAGE.WAKE);
      boxes(player, [`${MESSAGE.CHUTE} ${MESSAGE.WAKE}`]);
    },
  });
}

/** The coffins stop most of a guard's straight lines to this tile, but not from everywhere he wanders. */
const isSafe = (at) => at.getX() === SAFE_TILE[0] && at.getY() === SAFE_TILE[1] && at.getZ() === 0;

/** The guard walks straight at the thief, a tile a tick, until he reaches them, they get away or he gives up. */
function chase(player, guard) {
  chasing.add(guard);
  const stillComing = onTheWay(player);
  const movement = guard.getMovementQueue();
  guard.setScriptedMovement(true);
  guard.setMobileInteraction(player);
  Common.core.TaskManager.submit(new (class CoffinGuard extends Common.core.Task {
    constructor() { super(1, guard, false); this.ticks = 0; }
    execute() {
      if (!guard.isRegistered() || !player.isRegistered() || !stillComing() || held(player) || ++this.ticks > CHASE_TICKS) return this.stop();
      if (Common.core.PathFinder.reachedEntity(guard, player) && !isSafe(player.getLocation())) {
        this.stop();
        teach(player, guard);
        return;
      }
      movement.setPursuitCheckpoint(Common.core.PathFinder.naiveEntityDestination(guard, player));
    }
    stop() {
      chasing.delete(guard);
      movement.reset();
      guard.setMobileInteraction(null);
      guard.setScriptedMovement(false); // and home he goes
      super.stop();
    }
  })());
}

/** A failure at a coffin outside: every guard near enough comes. */
function alarm(player) {
  for (const npc of player.getLocalNpcs()) {
    if (npc.getId() !== Common.core.NpcIdentifiers[GUARD] || chasing.has(npc)) continue;
    if (npc.getLocation().isWithinDistance(player.getLocation(), NOTICE_TILES)) chase(player, npc);
  }
}

// The lock ---------------------------------------------------------------------------------------------------------

/** Why the lock can't be picked now, or null. */
function refusal(player) {
  if (level(player, Common.core.Skill.THIEVING) < LEVEL) return MESSAGE.LEVEL;
  if (player.getInventory().isFull()) return MESSAGE.FULL;
  return underAttack(player) ? MESSAGE.FIGHTING : null;
}

function attempt(player, coffin) {
  // A hair clip opens doors and the few chests its page lists, not these (Wiki).
  const lockpick = player.getInventory().contains(Common.core.ItemIdentifiers.LOCKPICK);
  const picked = { player, success: Math.random() < chartChance(level(player, Common.core.Skill.THIEVING), lockpick ? CHARTS.lockpick : CHARTS.bare) };
  Common.api.emitCustomEvent("thieving:roll", picked);
  if (Math.random() < chartChance(Math.min(99, level(player, Common.core.Skill.AGILITY)), SPORE_CHART)) {
    spam(player, MESSAGE.SPORES);
    player.performGraphic(new Common.core.Graphic(Common.core.CacheDefinitions.getSpotanimId(SPORE_CLOUD)));
    Common.api.emitCustomEvent("disease:inflict", { player, value: DISEASE });
  }
  if (picked.success) {
    spam(player, MESSAGE.UNLOCK);
    player.getSkillManager().addExperiences(Common.core.Skill.THIEVING, XP);
    lift(player, coffin);
    return;
  }
  const cost = lockpick ? Math.random() : 1;
  if (cost < SNAP_ONLY_CHANCE) failureXp(player);
  else fumbled(player, between(1, MAX_DRAIN));
  if (cost < SNAP_CHANCE) {
    player.getInventory().deleteNumber(Common.core.ItemIdentifiers.LOCKPICK, 1);
    player.sendMessage(MESSAGE.SNAPS);
  }
  if (player.getLocation().getZ() === 0) alarm(player);
}

/** One try: it ends without a roll when the player does anything else, is attacked or moved, or a window (a trade) opens. */
function pick(player, coffin) {
  const refused = refusal(player);
  if (refused) {
    player.sendMessage(refused);
    return;
  }
  const stillThere = aboard(player);
  const last = picking.get(player);
  // Keyed to the player, so walking off or another click ends it.
  const task = new (class CoffinLock extends Common.core.Task {
    constructor() {
      super(1, player.getIndex(), false);
      /**
       * The cycle this try falls on. A click on the same lock stops the last click's task as it comes in, and then that
       * one's clock runs on. Anything else in between starts it again.
       */
      this.due = last?.stoppedAt === Common.core.World.getProcessCycle() && last.at.equals(coffin.getLocation()) ? last.due : null;
      this.at = coffin.getLocation();
    }
    execute() {
      if (!player.isRegistered() || !stillThere() || player.busy() || held(player)) return this.leave();
      const now = refusal(player);
      if (now) {
        player.sendMessage(now);
        return this.leave();
      }
      const cycle = Common.core.World.getProcessCycle();
      if (this.due === null) {
        this.due = cycle + ATTEMPT_TICKS - 1;
        player.performAnimation(new Common.core.Animation(Common.core.CacheDefinitions.getSeqId(PICK_ANIMATION)));
        sound(player, PICK_SOUND);
      }
      if (this.due > cycle) return;
      this.leave();
      player.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
      attempt(player, coffin);
    }
    stop() {
      this.stoppedAt = Common.core.World.getProcessCycle();
      super.stop();
    }
    /** Over for good: the next click starts a new try. */
    leave() {
      picking.delete(player);
      this.stop();
    }
  })();
  picking.set(player, task);
  Common.core.TaskManager.submit(task);
  spam(player, MESSAGE.ATTEMPT);
  sound(player, PICK_SOUND);
}

/** The first time: the sign, then whether to go on. */
function warn(player, coffin) {
  const stillThere = aboard(player);
  const answer = {
    executeOption(option) {
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) !== 1 || !stillThere()) return;
      player.setAttribute(WARNED_ATTRIBUTE, true);
      pick(player, coffin);
    },
  };
  player.getDialogueManager().startDialogues(new Common.core.DialogueChainBuilder().add(
    new Common.core.StatementDialogue(0, MESSAGE.SIGN),
    new Common.core.StatementDialogue(1, MESSAGE.WARNING),
    new Common.core.OptionDialogue(2, answer, MESSAGE.YES, MESSAGE.NO).setTitle(MESSAGE.SURE),
  ));
}

function questStarted(player) {
  const quest = { player, key: QUEST_KEY, stage: 0 };
  Common.api.emitCustomEvent("quest:get-stage", quest);
  return quest.stage > 0;
}

/** Before the quest a guard sends the player to Grish. */
function sendToGrish(player) {
  player.getDialogueManager().startDialogues(new Common.core.DialogueChainBuilder().add(
    new Common.core.NpcDialogue(0, Common.core.NpcIdentifiers[GUARD], MESSAGE.UNSTARTED)));
}

function pickLock({ player, object }) {
  if (held(player)) return;
  if (!questStarted(player)) sendToGrish(player);
  else if (player.getAttribute(WARNED_ATTRIBUTE) !== true) warn(player, object);
  else pick(player, object);
}

function open({ player, object }) {
  if (held(player)) return;
  const key = Common.core.ItemIdentifiers.OGRE_COFFIN_KEY;
  if (!player.getInventory().contains(key)) {
    boxes(player, [MESSAGE.LOCKED]);
    return;
  }
  if (!questStarted(player)) {
    sendToGrish(player);
    return;
  }
  player.getInventory().deleteNumber(key, 1);
  spam(player, MESSAGE.KEY);
  spam(player, MESSAGE.CRUMBLES);
  lift(player, object);
}

/** `player:interaction-cleared` and `player:emote`: eating, dropping, wielding, an attack or an emote ends the picking. */
function interrupt({ player }) {
  picking.get(player)?.leave();
}

module.exports = function attach(api) {
  api.persistAttribute(WARNED_ATTRIBUTE);
  api.onObjectInteraction("Ogre Coffin", { Open: open, "Pick-lock": pickLock });
  api.onCustomEvent("player:interaction-cleared", interrupt);
  api.onCustomEvent("player:emote", interrupt);
};
module.exports._test = { BONES, OTHER, CHARTS, SPORE_CHART, CHUTE_ENDS, MESSAGE, OPEN_TICKS, ATTEMPT_TICKS, CHASE_TICKS, chartChance };
