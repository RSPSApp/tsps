/**
 * Dairy cow (a scenery loc, not a killable NPC), as per OSRS:
 *
 *   Dairy cow > Milk            empty bucket -> bucket of milk (milking animation), then the next
 *                               one until they run out; with no empty bucket, a bottomless milk
 *                               bucket fills a use every 7 ticks (6 with the cowbell amulet)
 *   Dairy cow > Steal-cowbell   15 Thieving, 16 XP; success 50%@1 -> 78%@99,
 *                               stuns you on failure
 *
 * The wiki's Cowbells page requires the Cold War quest to have been started;
 * completed players may keep stealing more. The option is in the cache before
 * the quest, so the handler refuses it until stage >= 1.
 */
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { TimerKey } = require("../../src/main/typescript/elvarg/util/timers/TimerKey");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
const { CombatFactory } = require("../../src/main/typescript/elvarg/game/content/combat/CombatFactory");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");

const MILKING_ANIMATION = new Animation(2305);
const THIEVING_ANIMATION = new Animation(881);

const MILK_SOUND = 372;
/**
 * The first bucket comes two ticks after the Milk op (rsprox 1718 ticks 2209-2211; 3179 ticks
 * 11864-11866 and 11870-11872) and each one after it eight ticks later without a click (3179 ticks
 * 11611 and 11619; 90 ticks 8593 and 8601). Wiki (Bucket of milk): "Left-clicking a dairy cow [...]
 * is 3 ticks, using a bucket is 4 ticks. Auto-milking after either of those two methods is 8 ticks."
 * The cowbell amulet changes none of these: its 6 ticks instead of 7 are the bottomless bucket's.
 */
const FIRST_MILK_TICKS = 2;
const FIRST_MILK_WITH_BUCKET_TICKS = 3;
const NEXT_MILK_TICKS = 8;

const STEAL_LEVEL = 15;
const STEAL_XP = 16;
const STEAL_STUN_TICKS = 8;
const STUNNED_THIEVING_GRAPHIC = 245;
const COLD_WAR_QUEST_KEY = "cold_war";
// rsprox 227/00090.txt:200368, 232/00424.txt:88405.
const NO_BUCKET_MESSAGE = "You'll need an empty bucket to collect the milk.";
const BOTTOMLESS_FULL_MESSAGE = "Your bottomless milk bucket, surprisingly, is full.";
const COLD_WAR_REQUIRED_MESSAGE = "You need to have started Cold War to steal a cowbell.";

let TaskManager;
let pluginApi;
const milking = new WeakMap();
/** The cycle each player's last bucket filled on. */
const filledOn = new WeakMap();

/** Mod Ash: 50% at level 1, 78% at level 99, interpolated. */
function stealChance(level) {
  return Math.min(0.78, 0.5 + (0.28 * (level - 1)) / 98);
}

function wearsCowbell(player) {
  const amulet = player.getEquipment().get(pluginApi.core.Equipment.AMULET_SLOT)?.getId();
  return amulet === ItemIdentifiers.COWBELL_AMULET || amulet === ItemIdentifiers.COWBELL_AMULET_2;
}

const hasBucket = (player) => player.getInventory().containsNumber(ItemIdentifiers.BUCKET);

function milkCow({ player }) {
  if (!hasBucket(player)) {
    milkIntoBottomless(player);
    return;
  }
  milkBuckets(player, FIRST_MILK_TICKS);
}

function useBucketOnCow({ player }) {
  if (hasBucket(player)) milkBuckets(player, FIRST_MILK_WITH_BUCKET_TICKS);
}

/** Teleporting, dying, moved off the tile, or with a dialogue or another blocking interface open. */
const interrupted = (player, from) => !player.isRegistered() || player.busy() || player.hasBlockingInterface() ||
  !player.getLocation().equals(from);

/** Fills one empty bucket after another until none is left or the player does something else. */
function milkBuckets(player, firstTicks) {
  const from = player.getLocation().clone();
  const token = {};
  milking.set(player, token);
  const fillAfter = (ticks) => {
    // Keyed on the index, so a walk click or another interaction ends it.
    token.task = new pluginApi.core.CountdownTask(player.getIndex(), ticks, () => {
      if (milking.get(player) !== token) return;
      if (interrupted(player, from) || !hasBucket(player)) {
        milking.delete(player);
        return;
      }
      fillBucket(player);
      if (milking.get(player) !== token) return;
      if (hasBucket(player)) {
        fillAfter(NEXT_MILK_TICKS);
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
  // Clicks run after the tick's tasks: one on the tick a bucket filled still waits its three.
  fillAfter(filledOn.get(player) === pluginApi.core.World.getProcessCycle() ? firstTicks + 1 : firstTicks);
}

function fillBucket(player) {
  filledOn.set(player, pluginApi.core.World.getProcessCycle());
  player.getInventory().deleteNumber(ItemIdentifiers.BUCKET, 1);
  player.getInventory().adds(ItemIdentifiers.BUCKET_OF_MILK, 1);
  // Live animates on the fill tick, not on the click (rsprox 3179 t11866, 1718 t2211).
  player.performAnimation(MILKING_ANIMATION);
  Sounds.sendSoundEffect(player, MILK_SOUND, 1, 0, 0);
  // rsprox: a spam line (10 recordings).
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, "You milk the cow.");
  // `dairy-cow:milked` { player }: a bucket filled (a league's "Milk a Cow").
  pluginApi.emitCustomEvent("dairy-cow:milked", { player });
}

/**
 * Wiki (Bottomless milk bucket): with no empty bucket, a bottomless milk bucket fills from the
 * cow a use every 7 ticks (6 with the cowbell amulet) until it is full or the player stops.
 */
function milkIntoBottomless(player) {
  const request = { player, bucket: null, full: false };
  pluginApi.emitCustomEvent("bottomless-milk:fillable", request);
  if (!request.bucket) {
    player.sendMessage(request.full ? BOTTOMLESS_FULL_MESSAGE : NO_BUCKET_MESSAGE);
    return;
  }
  const from = player.getLocation().clone();
  const token = {};
  milking.set(player, token);
  player.performAnimation(MILKING_ANIMATION);
  TaskManager.submit(new (class extends Task {
    constructor() { super(wearsCowbell(player) ? 6 : 7, player); }
    execute() {
      if (milking.get(player) !== token || !player.isRegistered() || !player.getLocation().equals(from)) {
        this.stop();
        return;
      }
      const added = { player, bucket: request.bucket, added: false, full: false };
      pluginApi.emitCustomEvent("bottomless-milk:add-milk", added);
      if (!added.added || added.full) {
        milking.delete(player);
        player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        if (added.full) player.sendMessage(BOTTOMLESS_FULL_MESSAGE);
        this.stop();
        return;
      }
      player.performAnimation(MILKING_ANIMATION);
    }
  })());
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
  milkIntoBottomless(event.player);
}

function coldWarStarted(player) {
  const request = { player, key: COLD_WAR_QUEST_KEY, started: false };
  pluginApi.emitCustomEvent("quest:is-started", request);
  return request.started === true;
}

function stealCowbell(event) {
  const { player } = event;
  if (!coldWarStarted(player)) {
    player.sendMessage(COLD_WAR_REQUIRED_MESSAGE);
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

  player.getMovementQueue().reset();
  player.setPositionToFace(new Location(event.location.x, event.location.y, event.location.z));
  player.performAnimation(THIEVING_ANIMATION);
  player.getClickDelay().reset();

  TaskManager.submit(new (class extends Task {
    constructor() { super(2, player); }
    execute() {
      if (player.isRegistered()) {
        if (Math.random() < stealChance(level)) {
          player.getInventory().adds(ItemIdentifiers.COWBELLS, 1);
          player.getSkillManager().addExperiences(Skill.THIEVING, STEAL_XP);
          player.sendMessage("You steal a cowbell.");
          pluginApi.emitCustomEvent("dairy-cow:cowbell-stolen", { player });
        } else {
          // rsprox 227/00075.txt:338001-338002, :338122-338123 (Leagues V): both lines, then the cow's
          // "MOO" as a chathead line two ticks later (not modelled: the cow is a loc, not an NPC).
          player.sendMessage("You fail to steal a cowbell.");
          player.sendMessage("The cow kicks you and stuns you!");
          Sounds.sendSound(player, Sound.THIEVING_STUNNED);
          // As recorded: stunned_thieving (245) at height 124, and no "You've been stunned!" line.
          CombatFactory.stunTicks(player, STEAL_STUN_TICKS, true, { graphic: new pluginApi.core.Graphic(STUNNED_THIEVING_GRAPHIC, 0, 124), message: false });
          player.getMovementQueue().reset();
        }
      }
      this.stop();
    }
  })());
}

module.exports = {
  name: "DairyCow",
  description: "Dairy cows: Milk fills an empty bucket, and Steal-cowbell is a 15 Thieving action unlocked once Cold War is started.",
  register(api) {
    pluginApi = api;
    TaskManager = api.getTaskManager();
    const actions = { Milk: milkCow, "Steal-cowbell": stealCowbell };
    api.onObjectInteraction("Dairy cow", actions);
    api.onObjectInteraction("Dairy Cow", actions);
    api.onItemOnObject("Bucket", "Dairy cow", useBucketOnCow, { noted: false });
    api.onItemOnObject("Bucket", "Dairy Cow", useBucketOnCow, { noted: false });
    api.onItemOnObject("Bottomless milk bucket", "Dairy cow", bottomlessOnCow);
    api.onItemOnObject("Bottomless milk bucket", "Dairy Cow", bottomlessOnCow);
    api.onItemOnObject("Bottomless milk bucket (empty)", "Dairy cow", bottomlessOnCow);
    api.onItemOnObject("Bottomless milk bucket (empty)", "Dairy Cow", bottomlessOnCow);
    api.onCustomEvent("player:interaction-cleared", stopMilking);
  },
};
