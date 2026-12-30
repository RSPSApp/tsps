/**
 * Sled Racing in Scrubfoot's cave, below Goblin Village (free; permanent since 6 January 2021).
 * docs/sled-racing.md lists every source and what is left.
 *
 * Recorded (rsprox 911355, rev 240, world 435, flags 0): the sled loc's Take (pick-up animation,
 * sound 2581 and the spam line with the sled, a tick after arriving), Ride in the cave (worn in
 * both hands as an unarmed weapon), Ride outside it ("You cannot use that here!" a tick after the
 * click), the refused bank deposit, the Destroy note, and the cave exit taking a worn sled off
 * ("You remove the sled." on the move's tick).
 * Wiki (Transcript:2020 Christmas event, the post-event versions; Sled Racing; Sled (scenery)):
 * the other Take answers, the slope's lines and Yes/No, the timer varbit counting every tick
 * from the start until the slope end's Jump, the finish lines and "Woohoo!", leaving early to
 * 1964,6226,3, logging out on the course leaving the player in the lobby, the full-inventory exit
 * line, and Scrubfoot's cave dialogue.
 * Recorded at login (rsprox 223/01411 and 810 more, revs 223-238; 911270 rev 231): varbit 11731 holds the
 * last run's time (123 with no personal best on the event-era account, 132 beside a best of 132).
 * Chosen (no source gives them; see the doc): the start, landing and crevice tiles (the course's
 * foot, the snow chute's foot and the tile in front of the lobby's crevice, all read from the
 * cache map), the HUD (sledding_hud, by name) with both of its options leaving early, walking
 * speed on the course, the time as minutes and seconds of 0.6 s ticks, the time an unfinished run
 * leaves, dying on the course ending the run as the death animation starts, and where a follower is
 * refused (Wiki: Pet has the line, not the action): Enter with a sled worn, and dropping one on the course.
 * Not done: the ice and rock patches (no source places them), idling off the course.
 */

const PERSONAL_BEST_ATTRIBUTE = "sled-racing:personal-best";
/** The last run's time in ticks: varbit 11731 keeps it, and live sends it again at login. */
const LAST_TIME_ATTRIBUTE = "sled-racing:last-time";

const Obj = Object.freeze({
  SLED: 25282, // xmas20_sled
  WAXED_SLED: 4084, // Troll Romance's sled, which the Wiki says races too
});

const Loc = Object.freeze({
  CAVE_EXIT: 40888, // xmas20_goblin_cave_exit (Exit, LocTeleports' loc-teleports.json row)
  CREVICE: 40889, // xmas20_crevice (finish area, Squeeze-through)
  SLED: 40892, // xmas20_sled_loc (Take)
  SLOPE_START: 40893, // xmas20_slope_start (Enter)
  SLOPE_END: 40894, // xmas20_slope_end (Jump)
});

const Varbit = Object.freeze({
  TIME: 11731, // xmas20_time, varp xmas20_sledding bits 0-12
  PERSONAL_BEST: 11732, // xmas20_time_pb, bits 13-25
});
const TIME_MAX = (1 << 13) - 1;

/** sledding_hud (438) on the resizable toplevel's overlay_hud; its button (438:2) offers Exit and Quick-exit. */
const HUD = 438;
const HUD_EXIT_UID = (HUD << 16) | 2;
const OVERLAY_HUD_UID = (161 << 16) | 8;

const PICKUP_ANIMATION = 827; // human_pickupfloor
const PICKUP_SOUND = 2581; // pick
const RUN_VARP = 173;

/** Scrubfoot's cave is map square 7777: the lobby (level 3), the course (2) and the finish area (0). */
const CAVE = { minX: 1920, maxX: 1983, minY: 6208, maxY: 6271 };
const COURSE_LEVEL = 2;
const LOBBY = [1964, 6226, 3]; // "next to the top of the slope" (Wiki transcript)
const START = [1959, 6227, 2]; // the course's foot, west of the slope (chosen from the map)
const LANDING = [1943, 6226, 0]; // the foot of the snow chute under the slope end (chosen from the map)
const CREVICE_TOP = [1963, 6221, 3]; // in front of xmas20_crevice_upstairs (chosen from the map)

const SCRUBFOOT = 10559;
const SCRUBFOOT_PAGE = "Scrubfoot";
const SCRUBFOOT_VARIANT = "inside-the-sled-racing-cave";

const Text = Object.freeze({
  PICKED_UP: "You pick up a sled. There seems to be more available, should you ever lose it.",
  ALREADY_HAVE: "You already have a sled. There's really no need to get another.",
  NO_SPACE: "You don't have enough inventory space to do that.",
  NOT_HERE: "You cannot use that here!",
  TOO_STEEP: "It looks too steep to go down by foot. Maybe I could find something to slide down with.",
  FOLLOWER: "It wouldn't be safe to bring a follower with you.",
  LEFT_EARLY: "You make it back to the top of the slope.",
  WOOHOO: "Woohoo!",
  LANDED: "You land softly in a pile of snow at the bottom of the slope.",
  REMOVED: "You remove the sled.",
  REMOVED_DESTROYED: "You remove the sled. It's destroyed in the process.",
  BANK_REFUSED: "A magical force prevents you from banking this item!",
});

let core;
let api;
/** Players on the course: player -> { ticks }. */
const racing = new Map();

const location = ([x, y, z]) => new core.Location(x, y, z);
const wornWeapon = (player) => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId?.() ?? -1;
const ridingSled = (player) => [Obj.SLED, Obj.WAXED_SLED].includes(wornWeapon(player));
const hasSled = (player) => player.getInventory().contains(Obj.SLED) || wornWeapon(player) === Obj.SLED;
const personalBest = (player) => Number(player.getAttribute(PERSONAL_BEST_ATTRIBUTE) ?? 0) || 0;
const lastTime = (player) => Number(player.getAttribute(LAST_TIME_ATTRIBUTE) ?? 0) || 0;

function inCave(at) {
  const x = at.getX();
  const y = at.getY();
  return x >= CAVE.minX && x <= CAVE.maxX && y >= CAVE.minY && y <= CAVE.maxY;
}

function statement(player, text) {
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, text)));
}

/** "m:ss" for a count of 0.6-second ticks. */
function formatTime(ticks) {
  const seconds = Math.floor((ticks * 3) / 5);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function take({ player }) {
  if (hasSled(player)) {
    statement(player, Text.ALREADY_HAVE);
    return true;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    statement(player, Text.NO_SPACE);
    return true;
  }
  player.performAnimation(new core.Animation(PICKUP_ANIMATION));
  player.getPacketSender().sendSound(PICKUP_SOUND, 1, 0);
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, Text.PICKED_UP);
  player.getInventory().adds(Obj.SLED, 1);
  return true;
}

function ride({ player, itemId, slot }) {
  if (itemId !== Obj.SLED) return false;
  if (inCave(player.getLocation())) {
    core.EquipPacketListener.equip(player, itemId, slot, core.Inventory.INTERFACE_ID);
    return true;
  }
  core.TaskManager.submit(new core.CountdownTask({}, 1, () => {
    if (player.isRegistered?.() !== false) player.sendMessage(Text.NOT_HERE);
  }));
  return true;
}

function refuseBanking(event) {
  if (event.item?.getId?.() !== Obj.SLED) return;
  event.allow = false;
  if (!event.quiet) event.player.sendMessage(Text.BANK_REFUSED);
}

function sendTime(player, ticks) {
  player.getPacketSender().sendVarbit(Varbit.TIME, Math.min(ticks, TIME_MAX));
}

/** The race's own clock (an area's process is downsampled for idle bots): every tick counts, at walking speed. */
let RaceClock;
function raceClock() {
  RaceClock ??= class extends core.Task {
    constructor(player, race) {
      super(1);
      this.player = player;
      this.race = race;
    }

    execute() {
      const { player, race } = this;
      if (racing.get(player) !== race || player.isRegistered?.() === false) {
        this.stop();
        return;
      }
      race.ticks += 1;
      sendTime(player, race.ticks);
      if (player.isRunningReturn?.()) {
        player.setRunning(false);
        player.getPacketSender().sendConfig(RUN_VARP, 0);
      }
    }
  };
  return RaceClock;
}

function startRace(player) {
  if (racing.has(player) || !ridingSled(player)) return;
  player.getMovementQueue().reset();
  player.moveTo(location(START));
  const race = { ticks: 0, task: null };
  racing.set(player, race);
  sendTime(player, 0);
  race.task = new (raceClock())(player, race);
  core.TaskManager.submit(race.task);
  player.getPacketSender().sendSubInterface(OVERLAY_HUD_UID, HUD, 1);
}

/** Every way off the course ends here: the timer stops where it stands, which is the time the varbit keeps. */
function stopRace(player) {
  const race = racing.get(player);
  if (!race) return;
  racing.delete(player);
  race.task?.stop();
  player.setAttribute(LAST_TIME_ATTRIBUTE, Math.min(race.ticks, TIME_MAX));
  player.getPacketSender().closeSubInterface(OVERLAY_HUD_UID);
}

function hasFollower(player) {
  const request = { player, pet: null };
  api.emitCustomEvent("pets:current", request);
  return Boolean(request.pet);
}

function enterSlope({ player }) {
  if (racing.has(player)) return true;
  const { DialogueChainBuilder, OptionDialogue, PlayerDialogue } = core;
  if (!ridingSled(player)) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, Text.TOO_STEEP)));
    return true;
  }
  if (hasFollower(player)) {
    statement(player, Text.FOLLOWER);
    return true;
  }
  const choice = new OptionDialogue(0, {
    executeOption: (option) => {
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) === 1) startRace(player);
    },
  }, "Yes.", "No.");
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(choice));
  return true;
}

function jumpSlopeEnd({ player }) {
  const race = racing.get(player);
  if (!race) return true;
  const ticks = Math.min(race.ticks, TIME_MAX);
  stopRace(player);
  const best = personalBest(player);
  if (best <= 0 || ticks < best) {
    player.setAttribute(PERSONAL_BEST_ATTRIBUTE, ticks);
    player.getPacketSender().sendVarbit(Varbit.PERSONAL_BEST, ticks);
    player.sendMessage(`New personal best: <col=ef1020>${formatTime(ticks)}</col>`);
  } else {
    player.sendMessage(`You completed the race in: <col=ef1020>${formatTime(ticks)}</col>. Personal best: ${formatTime(best)}`);
  }
  player.forceChat(Text.WOOHOO);
  player.getMovementQueue().reset();
  player.moveTo(location(LANDING));
  statement(player, Text.LANDED);
  return true;
}

function leaveEarly({ player }) {
  if (!racing.has(player)) return true;
  stopRace(player);
  player.getMovementQueue().reset();
  player.moveTo(location(LOBBY));
  statement(player, Text.LEFT_EARLY);
  return true;
}

function squeezeThrough({ player }) {
  player.getMovementQueue().reset();
  player.moveTo(location(CREVICE_TOP));
  return true;
}

/** Taken off on the way out: back into the pack, or destroyed when it is full (Wiki; recorded with room). */
function removeSled(player) {
  if (wornWeapon(player) !== Obj.SLED) return;
  const equipment = player.getEquipment();
  equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  equipment.refreshItems();
  const room = player.getInventory().getFreeSlots() > 0;
  if (room) player.getInventory().adds(Obj.SLED, 1);
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
  core.WeaponInterfaceManager.assign(player);
  player.sendMessage(room ? Text.REMOVED : Text.REMOVED_DESTROYED);
}

function exitedCave({ player, objectId }) {
  if (objectId === Loc.CAVE_EXIT) removeSled(player);
}

function scrubfootVariant({ npcId }) {
  return npcId === SCRUBFOOT ? { page: SCRUBFOOT_PAGE, variant: SCRUBFOOT_VARIANT } : null;
}

/** "Logging out on the sled racing course will leave the player back in the sled racing lobby." */
function loggedOut({ player }) {
  if (!player || !racing.has(player)) return;
  stopRace(player);
  player.moveTo(location(LOBBY));
}

/** Chosen (no source has a death here): the run ends as the death animation starts, as a logout ends it. */
function dying({ player }) {
  if (player) stopRace(player);
}

function loggedIn({ player }) {
  if (!player) return;
  sendTime(player, lastTime(player));
  player.getPacketSender().sendVarbit(Varbit.PERSONAL_BEST, Math.min(personalBest(player), TIME_MAX));
  const at = player.getLocation();
  if (inCave(at) && at.getZ() === COURSE_LEVEL && !racing.has(player)) player.moveTo(location(LOBBY));
}

function createCave() {
  class ScrubfootsCave extends core.Area {
    followerRefusal = Text.FOLLOWER;
    followerRefusalBox = true;

    /** The course only: a pet may be out in the lobby and the finish area. */
    hidesFollowers(player) {
      return racing.has(player);
    }

    postLeave(mobile, logout) {
      if (logout || !mobile.isPlayer?.()) return;
      stopRace(mobile);
      removeSled(mobile);
    }
  }
  const boundaries = [0, 1, 2, 3].map((z) => new core.Boundary(CAVE.minX, CAVE.maxX, CAVE.minY, CAVE.maxY, z));
  return new ScrubfootsCave(boundaries);
}

module.exports = {
  name: "SledRacing",
  description: "Sled Racing in Scrubfoot's cave: the sled, the timed slope, the finish and the crevice back up.",
  members: false,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.persistAttribute(PERSONAL_BEST_ATTRIBUTE, 0);
    api.persistAttribute(LAST_TIME_ATTRIBUTE, 0);
    api.registerArea(createCave());
    api.onObjectFirstClick(Loc.SLED, take);
    api.onObjectFirstClick(Loc.SLOPE_START, enterSlope);
    api.onObjectFirstClick(Loc.SLOPE_END, jumpSlopeEnd);
    api.onObjectFirstClick(Loc.CREVICE, squeezeThrough);
    api.onItemAction("Sled", { Ride: ride });
    api.onCanBankItem(refuseBanking);
    api.onInterfaceActionButton(HUD_EXIT_UID, leaveEarly);
    api.onCustomEvent("loc-teleports:arrived", exitedCave);
    api.onNpcDialogueVariant(scrubfootVariant);
    api.onPlayerLogout(loggedOut);
    api.onCustomEvent("player:bootstrap-complete", loggedIn);
    api.onCustomEvent("player:dying", dying);
  },
};

module.exports._test = { CAVE, LOBBY, START, LANDING, CREVICE_TOP, Varbit, HUD_EXIT_UID, PERSONAL_BEST_ATTRIBUTE, LAST_TIME_ATTRIBUTE, formatTime, racing };
