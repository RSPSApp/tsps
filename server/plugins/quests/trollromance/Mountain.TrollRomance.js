/**
 * Troll Romance: the way up Trollweiss Mountain, the rare flowers and the sled.
 *
 * Tiles, ticks, lines, camera shots and sounds are the ones in the recorded playthrough
 * (rsprox local capture 106000, ticks 25976-26214).
 */

const { settleAtShutdown } = require("../QuestShutdown");
const OBJECTS = {
  rareFlowers: 5006,
  caveEntrance: 5007,
  tunnelBottom: 5014,
  slope: 5015,
  crevasse: 5025,
};

const SLED_WAXED = 4084;
const TROLLWEISS = 4086;

/** Where each way in or out lands. The slide's own exit tunnel (5012) is in loc-teleports.json. */
const PASSAGES = new Map([
  [OBJECTS.caveEntrance, [2803, 10187, 0]],
  [OBJECTS.crevasse, [2778, 3869, 0]],
  [OBJECTS.tunnelBottom, [2730, 3713, 0]],
]);

/** The mountain's surface: from the crevasse down to the exit tunnel. */
const MOUNTAIN = { minX: 2752, maxX: 2815, minY: 3712, maxY: 3903 };

// [stand, turn, walk, walk back, walk left, walk right, run]
const SITTING = [1461, 1468, 1468, 1468, 1468, 1468, 1468];
const SLIDING = [1461, 1462, 1462, 1462, 1462, 1462, 1462];
const JUMPING = [1467, 1467, 1467, 1467, 1467, 1467, 1467];

const BUSY_VARBIT = 12393;
/** The step speed Player.setTemporaryMovementType takes for a walk. */
const WALKING = 1;
const SLED_XP = 25;
const AGILITY_REQUIREMENT = 28;

const SOUND = { start: 1868, startLonger: 1863, loop: 1866, jump: 1865, stop: 1869, remove: 2238 };

const moveTo = (x, y, height) => ["moveTo", x, y, height, 20, 50];
const lookAt = (x, y, height) => ["lookAt", x, y, height, 50, 50];

/**
 * Both slides, tick by tick: `path[t]` is where the player is on tick t, `events[t]` what
 * happens on it. The ticks in `walkTicks` cover their two tiles at walking speed, the others at a
 * run. `faceTick` turns the player back to the slope they clicked
 * (rsprox 243/923733 t2018, 243/923509 t5921 and t5974) and `endTick` gets them up.
 */
const RIDES = [
  {
    slopeY: 3835,
    path: [
      [2772, 3834], [2770, 3832], [2770, 3830], [2770, 3828], [2769, 3826], [2769, 3824], [2769, 3822],
      [2769, 3820], [2769, 3818], [2771, 3816], [2773, 3814], [2775, 3812], [2777, 3810], [2779, 3808],
      [2781, 3806], [2783, 3804], [2785, 3802], [2786, 3800], [2790, 3794],
    ],
    events: {
      0: { stance: SLIDING, say: "Here we go!", sound: [SOUND.start, 1, 0] },
      4: { sound: [SOUND.loop, 5, 0] },
      8: { camera: [moveTo(2770, 3822, 300), lookAt(2773, 3809, 300)] },
      11: { camera: [moveTo(2787, 3812, 300), lookAt(2780, 3807, 250)] },
      13: { stance: JUMPING, say: "I'm really getting the hang of this.", sound: [SOUND.jump, 1, 0] },
      16: { stance: SLIDING, cameraReset: true, sound: [SOUND.stop, 1, 0] },
      18: { say: "That was quite a ride!" },
    },
    walkTicks: [0],
    faceTick: 19,
    endTick: 18,
  },
  {
    slopeY: 3771,
    path: [
      [2785, 3770], [2783, 3768], [2781, 3766], [2781, 3764], [2781, 3762], [2781, 3760], [2779, 3758],
      [2777, 3756], [2775, 3754], [2774, 3752], [2772, 3750], [2770, 3748], [2770, 3746], [2770, 3744],
      [2772, 3742], [2774, 3740], [2776, 3738], [2778, 3736], [2778, 3734], [2780, 3732], [2782, 3730],
      [2784, 3728], [2786, 3727], [2788, 3725], [2790, 3723], [2792, 3721], [2794, 3719],
    ],
    events: {
      0: { stance: SLIDING, sound: [SOUND.startLonger, 1, 0] },
      6: { sound: [SOUND.loop, 10, 0] },
      19: { camera: [moveTo(2790, 3723, 300), lookAt(2782, 3729, 250)] },
      23: { camera: [moveTo(2783, 3729, 1000), lookAt(2792, 3721, 150)], sound: [SOUND.jump, 1, 0] },
      26: { sound: [SOUND.stop, 1, 30] },
      28: { cameraReset: true },
    },
    walkTicks: [0, 26],
    faceTick: 27,
    endTick: 28,
  },
];

module.exports = function attachMountain(api, { quest, slopeStage, flowerStage }) {
  const { Area, Boundary, EquipPacketListener, Equipment, Flag, Inventory, Item, Location, Skill, Task, TaskManager } = api.core;
  const ITEM_NONE = -1;
  /** Players on their way down. */
  const riding = new Map();

  const wornWeapon = (player) => player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.() ?? ITEM_NONE;
  const sitting = (player) => wornWeapon(player) === SLED_WAXED;

  function refreshLook(player) {
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  function setStance(player, stance) {
    player.setRenderAnimations(stance);
    refreshLook(player);
  }

  /** The sled's stance comes with wearing it, and goes with it. */
  function syncStance({ player }) {
    if (!player || riding.has(player)) return;
    if (sitting(player)) {
      if (player.getRenderAnimations() !== SITTING) setStance(player, SITTING);
      return;
    }
    const current = player.getRenderAnimations();
    if (current === SITTING || current === SLIDING || current === JUMPING) setStance(player, null);
  }

  /** The waxed sled's "Ride" is how it is put on; the server only knows Wield and Wear by name. */
  function ride({ player, itemId, slot }) {
    if (itemId !== SLED_WAXED) return false;
    EquipPacketListener.equip(player, itemId, slot, Inventory.INTERFACE_ID);
    return true;
  }

  /** Off the mountain the sled goes back to the pack; with no room for it, it is lost (Wiki). */
  function getOffSled(player) {
    const equipment = player.getEquipment();
    equipment.setItem(Equipment.WEAPON_SLOT, new Item(ITEM_NONE, 0));
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() > 0) inventory.adds(SLED_WAXED, 1);
    equipment.refreshItems();
    refreshLook(player);
  }

  /** Leaving the mountain gets the player off the sled; logging out there does not. */
  function leftMountain(player, logout) {
    if (logout || !player.isPlayer?.() || riding.has(player) || !sitting(player)) return;
    getOffSled(player);
  }

  const onMountain = (at) => at.getZ() === 0 && at.getX() >= MOUNTAIN.minX && at.getX() <= MOUNTAIN.maxX
    && at.getY() >= MOUNTAIN.minY && at.getY() <= MOUNTAIN.maxY;

  /**
   * A teleport away takes the sled off with a line and a sound, on landing and before the teleport's
   * own message. Recorded for the games necklace (rsprox.com 6a2e12566b9e46298af1fce846130f3c tick 3969,
   * 8fa6a7185b82467daaa48024ce01b99b tick 2037); by inference shown on every spell, jewellery, tablet,
   * scroll, home and minigame teleport. Silent on forced moves, death, logout, a sled that is only
   * carried, and the tunnel (b42dff9d4d424090bf7645134461ba64 tick 2279,
   * 78796958eaa94c7f876c99f2734fd7cf tick 6030, 0fa27169aa2042b38b4e7adc9fb0ff7b tick 26168).
   */
  function teleportedAway({ player, from, to }) {
    if (!from || !to || !onMountain(from) || onMountain(to) || riding.has(player) || !sitting(player)) return;
    if (player.getInventory().getFreeSlots() > 0) {
      player.sendMessage("You remove the sled.");
      player.getPacketSender().sendSoundEffect(SOUND.remove, 1, 0, 0);
    }
    getOffSled(player);
  }

  class TrollweissMountain extends Area {
    postLeave(mobile, logout) {
      leftMountain(mobile, logout);
    }

    canTeleport(player) {
      return riding.has(player) ? false : null;
    }
  }

  /** One tile of the ride; the second tile of a tick is the run step the client draws. */
  function step(player, x, y, running) {
    const at = player.getLocation();
    const dx = Math.sign(x - at.getX());
    const dy = Math.sign(y - at.getY());
    if (dx === 0 && dy === 0) return;
    const { Direction } = api.core;
    player.setLocation(new Location(at.getX() + dx, at.getY() + dy, at.getZ()));
    if (running) player.setRunningDirection(Direction.fromDeltas(dx, dy));
    else player.setWalkingDirection(Direction.fromDeltas(dx, dy));
    player.getMovementQueue().handleRegionChange();
  }

  function advance(player, [x, y]) {
    const at = player.getLocation();
    if (Math.max(Math.abs(x - at.getX()), Math.abs(y - at.getY())) > 2) {
      player.moveTo(new Location(x, y, at.getZ()));
      return;
    }
    step(player, x, y, false);
    step(player, x, y, true);
  }

  function apply(player, event) {
    const sender = player.getPacketSender();
    if (event.stance) setStance(player, event.stance);
    if (event.say) player.forceChat(event.say);
    if (event.sound) sender.sendSoundEffect(event.sound[0], event.sound[1], event.sound[2], 0);
    for (const [kind, x, y, height, rate, rate2] of event.camera ?? []) {
      if (kind === "moveTo") sender.sendCameraMoveTo(x, y, height, { rate, rate2 });
      else sender.sendCameraLookAt(x, y, height, { rate, rate2 });
    }
    if (event.cameraReset) sender.sendCameraReset();
  }

  function finishRide(player) {
    const ride = riding.get(player);
    if (!ride) return;
    riding.delete(player);
    ride.task?.stop();
    player.getMovementQueue().setBlockMovement(false);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    player.getSkillManager().addExperiences(Skill.AGILITY, SLED_XP);
    setStance(player, sitting(player) ? SITTING : null);
  }

  /** A ride cut short (logout, server stop, death): the player ends where it would have put them. */
  function abandonRide(player) {
    const ride = riding.get(player);
    if (!ride) return;
    const [x, y] = ride.route.path[ride.route.path.length - 1];
    player.getPacketSender().sendCameraReset();
    player.moveTo(new Location(x, y, 0));
    finishRide(player);
  }

  function rideTick(player, ride) {
    const { route } = ride;
    const tick = ride.tick++;
    if (tick === 1) player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    if (route.path[tick]) advance(player, route.path[tick]);
    if (route.walkTicks.includes(tick)) player.setTemporaryMovementType(WALKING);
    if (route.events[tick]) apply(player, route.events[tick]);
    if (tick === route.faceTick) player.setPositionToFace(ride.slope);
    if (tick === route.endTick) finishRide(player);
  }

  /**
   * The sled sets off in the tick the click acts on, which is the one after walking up to the slope,
   * and without the turn to the slope a click brings (rsprox.com 8fa6a7185b82467daaa48024ce01b99b
   * tick 1999, 78796958eaa94c7f876c99f2734fd7cf ticks 5902 and 5947).
   */
  function startRide(player, route, clicked) {
    const ride = { route, slope: new Location(clicked.x, clicked.y, 0), tick: 0, task: null };
    riding.set(player, ride);
    player.getMovementQueue().reset();
    player.getMovementQueue().setBlockMovement(true);
    class SledTask extends Task {
      constructor() {
        super(1);
      }

      execute() {
        if (!riding.has(player) || player.isRegistered?.() === false) {
          this.stop();
          return;
        }
        rideTick(player, ride);
        // The first slide turns the player round a tick after it has let them up.
        if (!riding.has(player) && route.faceTick > route.endTick) {
          this.stop();
          TaskManager.submit(new api.core.CountdownTask({}, route.faceTick - route.endTick, () => {
            if (player.isRegistered?.() === false || riding.has(player)) return;
            player.setPositionToFace(ride.slope);
          }));
        }
      }
    }
    ride.task = new SledTask();
    TaskManager.submit(ride.task);
    player.setPositionToFace(null);
    rideTick(player, ride);
  }

  function slide(event) {
    const { player, location } = event;
    const route = RIDES.find((entry) => entry.slopeY === location.y);
    if (!route) return false;
    event.handled = true;
    if (riding.has(player)) return true;
    if (!quest.isComplete(player) && quest.getStage(player) < slopeStage) return true;
    if (!sitting(player)) {
      player.sendMessage("You need to be riding a waxed sled to slide down here.");
      return true;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < AGILITY_REQUIREMENT) {
      player.sendMessage(`You need an Agility level of ${AGILITY_REQUIREMENT} to slide down the slope.`);
      return true;
    }
    startRide(player, route, location);
    return true;
  }

  /** Any number can be picked; the first one on the quest moves it on. */
  function pickFlower(event) {
    const { player } = event;
    event.handled = true;
    if (player.getInventory().isFull()) {
      player.sendMessage("I know it's only a flower, but I haven't got enough space...");
      return true;
    }
    TaskManager.submit(new api.core.CountdownTask({}, 1, () => {
      if (player.isRegistered?.() === false || player.getInventory().isFull()) return;
      player.getInventory().adds(TROLLWEISS, 1);
      const stage = quest.getStage(player);
      if (stage >= slopeStage && stage < flowerStage) quest.setStage(player, flowerStage);
    }));
    return true;
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (objectId === OBJECTS.slope) return slide(event);
    if (objectId === OBJECTS.rareFlowers) return pickFlower(event);
    const landing = PASSAGES.get(objectId);
    if (!landing) return false;
    event.handled = true;
    player.moveTo(new Location(landing[0], landing[1], landing[2]));
    return true;
  }

  function blockWhileRiding(event) {
    if (riding.has(event.player)) event.allow = false;
  }

  api.registerArea(new TrollweissMountain([new Boundary(MOUNTAIN.minX, MOUNTAIN.maxX, MOUNTAIN.minY, MOUNTAIN.maxY, 0)]));
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemAction("Sled", { Ride: ride });
  api.onCustomEvent("teleport:landed", teleportedAway);
  api.onCustomEvent("equipment:changed", syncStance);
  api.onPlayerLogin(syncStance);
  api.onPlayerLogout(({ player }) => player && abandonRide(player));
  settleAtShutdown(api, abandonRide);
  api.onCustomEvent("player:died", ({ player }) => player && abandonRide(player));
  api.onCanUnequip(blockWhileRiding);
};

module.exports._test = { RIDES, PASSAGES, OBJECTS, SITTING, SLIDING, JUMPING, MOUNTAIN };
