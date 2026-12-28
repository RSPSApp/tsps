/**
 * Dairy cow (a scenery loc, not a killable NPC), as per OSRS:
 *
 *   Dairy cow > Milk            empty bucket -> bucket of milk (milking animation), then the next
 *                               one until they run out; then, or with no empty bucket, a bottomless
 *                               milk bucket fills a use every 7 ticks (6 with the cowbell amulet).
 *                               With neither, Gillie Groats has a word at her own cows
 *   Dairy cow > Steal-cowbell   15 Thieving, 16 XP; success 50%@1 -> 78%@99; on failure the cow
 *                               kicks you a tile sideways, stuns you and says "MOO". The Zanaris
 *                               cow talks about it and gives the bell
 *
 * The wiki's Cowbells page requires the Cold War quest to have been started;
 * completed players may keep stealing more. The option is in the cache before
 * the quest, so the handler refuses it until stage >= 1.
 */
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { TimerKey } = require("../../src/main/typescript/elvarg/util/timers/TimerKey");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
const { CombatFactory } = require("../../src/main/typescript/elvarg/game/content/combat/CombatFactory");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");

const MILKING_ANIMATION = new Animation(2305);
// The op's tick has human_pickuptable and the pick sound, the bell comes a tick later (rsprox 976042 ticks 2439-2440,
// 971238 ticks 2786-2787, both normal worlds).
const STEAL_ANIMATION = new Animation(832);
const STEAL_TICKS = 1;

const MILK_SOUND = 372;
/**
 * The first bucket comes two ticks after the Milk op (rsprox 3179 ticks 11864-11866 and 11870-11872;
 * 1718, Leagues V, ticks 2209-2211) and each one after it eight ticks later without a click (3179
 * ticks 11611 and 11619; 90, Leagues V, ticks 8593 and 8601). No recording shows a bucket used on
 * the cow, so it shares these. Wiki (Bucket of milk), on both: "Auto-milking [...] is 8 ticks."
 * No recording shows the cowbell amulet with empty buckets, so it changes none of these.
 */
const FIRST_MILK_TICKS = 2;
const NEXT_MILK_TICKS = 8;
/**
 * The bottomless milk bucket's first use also comes two ticks after the op, then one every seven
 * (rsprox.com 87d9e9d39b924716ac9dd6639105c82f: op at tick 1769, milk at 1771 and 1778, and every
 * seventh tick from 1720 to 1762). Wiki: 6 with the cowbell amulet. After the last empty bucket it
 * goes on into the bottomless one at the same pace (rsprox 911393, a normal world: the last bucket
 * at tick 1652, uses at 1659, 1666 and 1673, no click between).
 */
const NEXT_BOTTOMLESS_TICKS = 7;
const NEXT_BOTTOMLESS_COWBELL_TICKS = 6;

const STEAL_LEVEL = 15;
const STEAL_XP = 16;
const STEAL_STUN_TICKS = 8;
const STUNNED_THIEVING_GRAPHIC = 245;
/**
 * A failed steal (rsprox 75 ticks 20202-20204 and 20210-20212, 910449 ticks 11324-11326, all Leagues V):
 * on the op's tick the lines, the stun and a one-tile slide along the cow's side, facing it; two ticks
 * later 1 damage and "MOO". The three slides went north, south and south, once off the cow's side.
 */
const FLYBACK_ANIMATION = 1157; // human_troll_flyback
const FLYBACK_CYCLES = 45;
const KICK_DAMAGE_TICKS = 2;
const KICK_DAMAGE = 1;
const COW_HEAD = 5842; // fairy_cow
const COW_NAME = "Dairy cow";
const COW_EXPRESSION = 614; // chatang1
/** ForceMovement's directions, as steps. */
const DIRECTIONS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const COLD_WAR_QUEST_KEY = "cold_war";
// rsprox 227/00090.txt:200368, 232/00424.txt:88405.
const NO_BUCKET_MESSAGE = "You'll need an empty bucket to collect the milk.";
const BOTTOMLESS_FULL_MESSAGE = "Your bottomless milk bucket, surprisingly, is full.";
// A message box (rsprox 911400 tick 588, a Deadman world).
const COLD_WAR_REQUIRED_MESSAGE = "You need to have started the Cold War quest to attempt this.";
/**
 * Milking without a bucket at the two cows in Gillie Groats's field, a loc of their own: rsprox 3179 ticks
 * 11994-12002 and 911370 tick 2524, both normal worlds. The same op at the farm west of Lumbridge has
 * NO_BUCKET_MESSAGE (227/00090), as the Zanaris cow does (232/00424). [speaker, chathead animation, text]
 */
const GILLIE_NAME = "Gillie Groats the Milkmaid";
const GILLIE_TALK = [
  ["gillie", 605, "Tee hee! You've never milked a cow before, have you?"],
  ["player", 554, "Erm... No. How could you tell?"],
  ["gillie", 606, "Because you're spilling milk all over the floor. What a waste! You need something to hold the milk."],
  ["player", 589, "Ah yes, I really should have guessed that one, shouldn't I?"],
  ["gillie", 606, "You're from the city, aren't you... Try it again with an empty bucket."],
  ["player", 588, "Right, I'll do that."],
];

/**
 * The Zanaris cow talks, and gives its bell away: no roll, no Thieving XP, the bell and its line as the last page is
 * clicked away (rsprox 424, a normal world: Talk-to ticks 12021, 12113 and 12116, Steal-cowbell ticks 12122-12141).
 */
const FAIRY_COW_LOC = 12111;
const FAIRY_COW_BUSY = "What are yooo interrupting me for? Can't you see I'm working here?";
const FAIRY_COW_TALK = [
  ["cow", 614, "Moo, what do yoooou think you're doing?"],
  ["player", 576, "Err... Nothing. Just checking that your cowbell was working. Don't want you to get lost!"],
  ["cow", 615, "How exactly am I going to get lost when I'm tied down? What were yooo really doing?"],
  ["player", 592, "I don't think you'll believe me."],
  ["cow", 614, "I'm a talking cow, I'll believe almost anything."],
  ["player", 611, "Fine. I need the bell to trick some penguins into helping me get into their secret lair."],
  ["cow", 615, "Well why didn't you say so? I've got a ton of these things. Go ahead and take the bell."],
];
const FAIRY_COW_BELL_MESSAGE = "You take the cow's bell.";

let TaskManager;
let pluginApi;
const milking = new WeakMap();

/** Mod Ash: 50% at level 1, 78% at level 99, interpolated. */
function stealChance(level) {
  return Math.min(0.78, 0.5 + (0.28 * (level - 1)) / 98);
}

function wearsCowbell(player) {
  const amulet = player.getEquipment().get(pluginApi.core.Equipment.AMULET_SLOT)?.getId();
  return amulet === ItemIdentifiers.COWBELL_AMULET || amulet === ItemIdentifiers.COWBELL_AMULET_2;
}

const hasBucket = (player) => player.getInventory().containsNumber(ItemIdentifiers.BUCKET);

function milkCow({ player, objectId }) {
  if (!hasBucket(player)) {
    milkIntoBottomless(player, objectId);
    return;
  }
  milkBuckets(player);
}

/** Teleporting, dying, moved off the tile, or with a dialogue or another blocking interface open. */
const interrupted = (player, from) => !player.isRegistered() || player.busy() || player.hasBlockingInterface() ||
  !player.getLocation().equals(from);

/** Runs `fill` two ticks after the op, then again after the ticks it returns, until it returns 0 or the player does something else. */
function milkRepeatedly(player, fill) {
  const from = player.getLocation().clone();
  const token = {};
  milking.set(player, token);
  const fillAfter = (ticks) => {
    // Keyed on the index, so a walk click or another interaction ends it.
    token.task = new pluginApi.core.CountdownTask(player.getIndex(), ticks, () => {
      if (milking.get(player) !== token) return;
      const next = interrupted(player, from) ? 0 : fill();
      if (milking.get(player) !== token) return;
      if (next > 0) {
        fillAfter(next);
        return;
      }
      milking.delete(player);
    });
    // Every tick, so a dialogue closed again before the next bucket still ends it.
    token.task.onTick = () => {
      if (milking.get(player) !== token || !interrupted(player, from)) return;
      milking.delete(player);
      token.task.stop();
    };
    TaskManager.submit(token.task);
  };
  fillAfter(FIRST_MILK_TICKS);
}

/** What the player sees and hears on every fill, of a bucket or of the bottomless one. */
function showMilking(player) {
  // Live animates on the fill tick, not on the click (rsprox 3179 t11866, 1718 t2211).
  player.performAnimation(MILKING_ANIMATION);
  Sounds.sendSoundEffect(player, MILK_SOUND, 1, 0, 0);
  // rsprox: a spam line (10 recordings).
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, "You milk the cow.");
}

/** The bottomless milk bucket the cow can fill, if one is carried; `full` when the only one is full. */
function fillableBottomless(player) {
  const request = { player, bucket: null, full: false };
  pluginApi.emitCustomEvent("bottomless-milk:fillable", request);
  return request;
}

const bottomlessTicks = (player) => wearsCowbell(player) ? NEXT_BOTTOMLESS_COWBELL_TICKS : NEXT_BOTTOMLESS_TICKS;

/** Fills one empty bucket after another until none is left, then goes on into a bottomless milk bucket. */
function milkBuckets(player) {
  let bottomless = null;
  milkRepeatedly(player, () => {
    if (bottomless) return addToBottomless(player, bottomless);
    if (!hasBucket(player)) return 0;
    player.getInventory().deleteNumber(ItemIdentifiers.BUCKET, 1);
    player.getInventory().adds(ItemIdentifiers.BUCKET_OF_MILK, 1);
    showMilking(player);
    // `dairy-cow:milked` { player }: a bucket filled (a league's "Milk a Cow").
    pluginApi.emitCustomEvent("dairy-cow:milked", { player });
    if (hasBucket(player)) return NEXT_MILK_TICKS;
    bottomless = fillableBottomless(player).bucket;
    return bottomless ? bottomlessTicks(player) : 0;
  });
}

/** One use into the bottomless bucket: the ticks to the next, 0 when it is full or gone. */
function addToBottomless(player, bucket) {
  const added = { player, bucket, added: false, full: false };
  pluginApi.emitCustomEvent("bottomless-milk:add-milk", added);
  if (!added.added) return 0;
  showMilking(player);
  if (!added.full) return bottomlessTicks(player);
  player.sendMessage(BOTTOMLESS_FULL_MESSAGE);
  return 0;
}

/** With no empty bucket, a bottomless milk bucket fills from the cow a use at a time until it is full. */
function milkIntoBottomless(player, objectId) {
  const { bucket, full } = fillableBottomless(player);
  if (bucket) {
    milkRepeatedly(player, () => addToBottomless(player, bucket));
    return;
  }
  if (full) player.sendMessage(BOTTOMLESS_FULL_MESSAGE);
  else if (objectId === pluginApi.core.ObjectIdentifiers.DAIRY_COW_3) gillieTalk(player);
  else player.sendMessage(NO_BUCKET_MESSAGE);
}

function gillieTalk(player) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, NpcIdentifiers } = pluginApi.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(...GILLIE_TALK.map(([speaker, animation, text], index) =>
    speaker === "player"
      ? new PlayerDialogue(index, text, animation)
      : new NpcDialogue(index, NpcIdentifiers.GILLIE_GROATS, text, GILLIE_NAME, animation))));
}

function talkToCow({ player, objectId }) {
  if (objectId !== FAIRY_COW_LOC) return false;
  const { DialogueChainBuilder, NpcDialogue } = pluginApi.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, COW_HEAD, FAIRY_COW_BUSY, COW_NAME, 615)));
}

function askForBell(player) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, ActionDialogue } = pluginApi.core;
  const pages = FAIRY_COW_TALK.map(([speaker, animation, text], index) => speaker === "player"
    ? new PlayerDialogue(index, text, animation)
    : new NpcDialogue(index, COW_HEAD, text, COW_NAME, animation));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(...pages, new ActionDialogue(pages.length, { execute: () => {
    if (player.getInventory().isFull()) {
      player.getInventory().full();
      return;
    }
    player.getInventory().adds(ItemIdentifiers.COWBELLS, 1);
    player.sendMessage(FAIRY_COW_BELL_MESSAGE);
  } })));
}

/**
 * An inventory item action clears the player's interaction (Player.clearPendingAction), which
 * ends a milking under way, as it ends a chop or a mining action (Woodcutting, Mining).
 */
function stopMilking({ player }) {
  const token = milking.get(player);
  if (!token) return;
  milking.delete(player);
  if (token.task?.isStopped()) return; // another click ended it already
  token.task?.stop();
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
}

/** Using the bottomless bucket itself on the cow fills it even with an empty bucket carried. */
function bottomlessOnCow(event) {
  milkIntoBottomless(event.player, event.objectId);
}

function coldWarStarted(player) {
  const request = { player, key: COLD_WAR_QUEST_KEY, started: false };
  pluginApi.emitCustomEvent("quest:is-started", request);
  return request.started === true;
}

function stealCowbell(event) {
  const { player } = event;
  if (!coldWarStarted(player)) {
    const { DialogueChainBuilder, StatementDialogue } = pluginApi.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, COLD_WAR_REQUIRED_MESSAGE)));
    return;
  }
  const level = player.getSkillManager().getCurrentLevel(Skill.THIEVING);
  if (level < STEAL_LEVEL) {
    player.sendMessage(`You need a Thieving level of at least ${STEAL_LEVEL} to do this.`);
    return;
  }
  if (!player.getClickDelay().elapsedTime(1000)) return;
  if (player.getTimers().has(TimerKey.STUN)) return;
  if (player.getInventory().isFull()) {
    player.getInventory().full();
    return;
  }
  if (event.objectId === FAIRY_COW_LOC) {
    askForBell(player);
    return;
  }

  player.getMovementQueue().reset();
  player.setPositionToFace(new Location(event.location.x, event.location.y, event.location.z));
  player.getClickDelay().reset();

  const rolled = { player, success: Math.random() < stealChance(level) };
  pluginApi.emitCustomEvent("thieving:roll", rolled);
  if (!rolled.success) {
    kicked(player, event.object);
    return;
  }
  player.performAnimation(STEAL_ANIMATION);
  Sounds.sendSound(player, Sound.PICK);
  // Keyed on the player, not the index: the bell is already in hand, so walking off does not lose it.
  TaskManager.submit(new pluginApi.core.CountdownTask(player, STEAL_TICKS, () => {
    if (!player.isRegistered()) return;
    player.getInventory().adds(ItemIdentifiers.COWBELLS, 1);
    player.getSkillManager().addExperiences(Skill.THIEVING, STEAL_XP);
    player.sendMessage("You steal a cowbell.");
    pluginApi.emitCustomEvent("dairy-cow:cowbell-stolen", { player });
  }));
}

/** A failed steal: the cow's kick, and its last word two ticks later. */
function kicked(player, cow) {
  const { core } = pluginApi;
  player.sendMessage("You fail to steal a cowbell.");
  player.sendMessage("The cow kicks you and stuns you!");
  Sounds.sendSound(player, Sound.THIEVING_STUNNED);
  slideAside(player, cow);
  // As recorded: stunned_thieving (245) at height 124, and no "You've been stunned!" line.
  CombatFactory.stunTicks(player, STEAL_STUN_TICKS, true, { graphic: new core.Graphic(STUNNED_THIEVING_GRAPHIC, 0, 124), message: false });
  player.getMovementQueue().reset();
  TaskManager.submit(new core.CountdownTask(player, KICK_DAMAGE_TICKS, () => {
    player.setForceMovement(null);
    if (!player.isRegistered() || player.getHitpoints() <= 0) return;
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(KICK_DAMAGE, core.HitMask.RED)]);
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
      new core.NpcDialogue(0, COW_HEAD, "MOO", COW_NAME, COW_EXPRESSION)));
  }));
}

/**
 * One tile to the player's left or right as they face the cow: on the end tile at once, drawn sliding there. Which
 * side is ours, an even chance: three recorded kicks do not settle it. With no room on either side they stay put.
 */
function slideAside(player, cow) {
  const { ForceMovement, RegionManager } = pluginApi.core;
  player.performAnimation(new Animation(FLYBACK_ANIMATION));
  const from = player.getLocation().clone();
  const [x, y, z] = [from.getX(), from.getY(), from.getZ()];
  const facing = DIRECTIONS.findIndex(([dx, dy]) => cow.footprintDistance(new Location(x + dx, y + dy, z)) === 0);
  if (facing < 0) return;
  const first = Math.random() < 0.5 ? 1 : 3;
  const side = [first, 4 - first].map((turn) => DIRECTIONS[(facing + turn) % 4])
    .find(([dx, dy]) => RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, player.getPrivateArea()));
  if (!side) return;
  player.moveTo(new Location(x + side[0], y + side[1], z));
  player.setForceMovement(new ForceMovement(from, new Location(...side), 0, FLYBACK_CYCLES, facing, FLYBACK_ANIMATION));
}

module.exports = {
  name: "DairyCow",
  description: "Dairy cows: Milk fills an empty bucket, and Steal-cowbell is a 15 Thieving action unlocked once Cold War is started.",
  register(api) {
    pluginApi = api;
    TaskManager = api.getTaskManager();
    const actions = { "Talk-to": talkToCow, Milk: milkCow, "Steal-cowbell": stealCowbell };
    api.onObjectInteraction("Dairy cow", actions);
    api.onObjectInteraction("Dairy Cow", actions);
    api.onItemOnObject("Bucket", "Dairy cow", milkCow, { noted: false });
    api.onItemOnObject("Bucket", "Dairy Cow", milkCow, { noted: false });
    api.onItemOnObject("Bottomless milk bucket", "Dairy cow", bottomlessOnCow);
    api.onItemOnObject("Bottomless milk bucket", "Dairy Cow", bottomlessOnCow);
    api.onItemOnObject("Bottomless milk bucket (empty)", "Dairy cow", bottomlessOnCow);
    api.onItemOnObject("Bottomless milk bucket (empty)", "Dairy Cow", bottomlessOnCow);
    api.onCustomEvent("player:interaction-cleared", stopMilking);
  },
};
