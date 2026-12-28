/** H.A.M. entrance: its own Wiki success chart, cache multiloc and live capture 3199. */
let core;
let pluginApi;
const HAM_TRAPDOOR_ID = 5492; // ham_multi_trapdoor is nameless in the cache
const OPEN_VARBIT = 235;
const PICK_ANIMATION = 537;
const OPEN_ANIMATION = 536;
const PICK_SOUND = 2402;
const FAILURE_SOUND = 2581;
const SUCCESS_SOUND = 52;
const ATTEMPT_MESSAGE = "You attempt to pick the lock on the trap door.";
// rsprox 227/01723.txt:186365 (spam), Thieving 16 -> 15 at :186387.
const NUMB_MESSAGE = "You fail to pick the lock - your fingers get numb from fumbling with the lock.";
// The rolls come seven ticks apart, with no click in between: on normal worlds in Bandit-HaxUnit's local rsprox
// recordings 1000108 (revision 225, ticks 618, 625, 632), 1002284 (revision 242, 1134, 1141, 1148) and 1002634
// (revision 243, 1265, 1272), and on Leagues in rsprox 1723 (8598 to 8626). The Wiki's Tick manipulation page
// conflicts: it "usually takes 9 ticks".
const ATTEMPT_TICKS = 7;
const attempts = new WeakMap();

function isEntrance(objectId, location) {
  return objectId === HAM_TRAPDOOR_ID && location.x === 3166 && location.y === 3252 && location.z === 0;
}

/** Entrance chart 10/250 bare-handed, 60/254 with a pick; no repeated-failure scaling. */
function successChance(level, lockpick) {
  const [low, high] = lockpick ? [60, 254] : [10, 250];
  const value = Math.floor(low * (99 - level) / 98 + high * (level - 1) / 98 + 0.5);
  return Math.max(0, Math.min(1, (value + 1) / 256));
}

/** A failed pick's experience (the Wiki's occasional 1, averaged). */
const FAIL_XP = 0.5;

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

/**
 * Wiki (Trapdoor (H.A.M. Hideout)): "Failing to pick the lock on the trapdoor will numb the player's
 * fingers, decreasing their Thieving level by 1 every time." The recorded failure line comes with it.
 * The one recording drains only some failures; the Wiki's every time is followed.
 */
function fumbled(player, drain = 1) {
  const skills = player.getSkillManager();
  spam(player, NUMB_MESSAGE);
  // Not below 1: the attempt needs Thieving 1 to go on, and no drain below it is recorded.
  // The drain is not sent on its own: the failure XP below sends the stat once, drain included,
  // as the recording's one update_stat_v2 a failed tick (227/01723.txt tick 8605).
  skills.setCurrentLevels(core.Skill.THIEVING, Math.max(1, skills.getCurrentLevel(core.Skill.THIEVING) - drain), false);
  failureXp(player);
}

/** A failed pick's half an XP, sent with whatever it drained. */
function failureXp(player) {
  const skills = player.getSkillManager();
  // Wiki: failures "will occasionally grant the player 1 experience", kept as half an XP a failure.
  // The stored experience keeps its tenths (getExperience shows whole XP, and half an XP may not
  // change it): addExperiences sends the stat exactly when it adds to this.
  const stored = () => skills.getSkills().experience[core.Skill.THIEVING.getIndex()];
  const experience = stored();
  skills.addExperiences(core.Skill.THIEVING, FAIL_XP);
  // No gain (XP locked, a gate refusing it, the 200M cap) sends no stat: send the drain itself.
  if (stored() === experience) skills.updateSkill(core.Skill.THIEVING);
}

/**
 * Sound 52 and the XP come the tick after the pick (rsprox 1723, 3199, 3275). The task has no player key,
 * so a walk or click on the success tick (which cancels the player's keyed tasks) keeps the reward.
 */
function rewardNextTick(player) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1); }
    execute() {
      this.stop();
      if (!player.isRegistered()) return;
      player.getPacketSender().sendSound(SUCCESS_SOUND, 1, 0);
      player.getSkillManager().addExperiences(core.Skill.THIEVING, 3.8);
    }
  })());
}

function pickLock(player) {
  if (attempts.has(player) || player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) < 1) return;
  const origin = player.getLocation().clone();
  const area = player.getPrivateArea();
  const task = new (class extends core.Task {
    constructor() { super(1, player.getIndex()); this.elapsed = 0; }
    execute() {
      if (!player.isRegistered() || player.getHitpoints() <= 0 || !player.getLocation().equals(origin) ||
          player.getPrivateArea() !== area || player.getMovementQueue().isMovementBlocked() ||
          player.getPacketSender().getVarbit(OPEN_VARBIT) === 1 ||
          player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) < 1) {
        this.stop();
        return;
      }
      if (++this.elapsed === 1) {
        player.performAnimation(new core.Animation(PICK_ANIMATION));
        player.getPacketSender().sendSound(PICK_SOUND, 1, 0);
      }
      if (this.elapsed < ATTEMPT_TICKS) return;
      const inventory = player.getInventory();
      const lockpick = inventory.contains(core.ItemIdentifiers.LOCKPICK) || inventory.contains(core.ItemIdentifiers.HAIR_CLIP);
      const chance = successChance(player.getSkillManager().getCurrentLevel(core.Skill.THIEVING), lockpick);
      // Every roll tick starts with the attempt line and plays human_openchest (rsprox 1723, 3199, 3275).
      spam(player, ATTEMPT_MESSAGE);
      player.performAnimation(new core.Animation(OPEN_ANIMATION));
      const picked = { player, success: Math.random() < chance };
      pluginApi.emitCustomEvent("thieving:roll", picked);
      if (picked.success) {
        spam(player, "You pick the lock on the trapdoor.");
        player.getPacketSender().sendVarbit(OPEN_VARBIT, 1);
        player.getPacketSender().sendSound(PICK_SOUND, 1, 0);
        rewardNextTick(player);
        this.stop();
      } else {
        player.getPacketSender().sendSound(FAILURE_SOUND, 1, 0);
        fumbled(player);
        this.elapsed = 0;
      }
    }
    stop() {
      if (attempts.get(player) === this) attempts.delete(player);
      super.stop();
    }
  })();
  attempts.set(player, task);
  spam(player, ATTEMPT_MESSAGE);
  player.getPacketSender().sendSound(PICK_SOUND, 1, 0);
  core.TaskManager.submit(task);
}

function useTrapdoor(event) {
  const { player, objectId, location, clickType } = event;
  if (!isEntrance(objectId, location) || player.getPrivateArea() !== null || ![1, 2, 5].includes(clickType)) return;
  const opened = player.getPacketSender().getVarbit(OPEN_VARBIT) === 1;
  // The open variant's option 1 is Climb-down; the existing captured transport owns it.
  if (opened && clickType === 1 && !player.getMovementQueue().isMovementBlocked()) return;
  event.handled = true;
  if (player.getMovementQueue().isMovementBlocked()) return;
  if (clickType === 1) {
    // YouTube, 2021, 5:18: https://www.youtube.com/watch?v=HTsAXRUkAhU. Both as spam, as in Bandit-HaxUnit's local
    // rsprox recordings 1000108 (revision 225), 1000150 and 1000363 (revision 227), 1002377 (revision 241) and 1002284
    // (revision 242).
    spam(player, "You try to open the trap door.");
    spam(player, "This trapdoor seems totally locked.");
  }
  else if (clickType === 2 && opened) player.getPacketSender().sendVarbit(OPEN_VARBIT, 0);
  else if (clickType === 5 && !opened) pickLock(player);
}

function arrived({ player, objectId, location }) {
  if (isEntrance(objectId, location)) player.getPacketSender().sendVarbit(OPEN_VARBIT, 0);
}

function cancel({ player }) {
  attempts.get(player)?.stop();
}

module.exports = function attach(api) {
  pluginApi = api;
  core = api.core;
  api.onBeforeObjectInteraction(useTrapdoor);
  api.onCustomEvent("loc-teleports:arrived", arrived);
  api.onCustomEvent("player:world-input", cancel);
};
/** A failed pick's numb fingers, shared with the hideout's jail door (HamHideout.Thieving.js) and the Ogre coffins (OgreCoffins.Thieving.js). */
module.exports.fumbled = fumbled;
module.exports.failureXp = failureXp;
module.exports._test = { successChance, fumbled, pickLock, NUMB_MESSAGE };
