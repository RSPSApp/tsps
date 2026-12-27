/** Ernest the Chicken: revision240 Discord capture20260811T152500; cache241 IDs. */
module.exports = function registerErnestTheChickenQuest(api) {
  const { giveReward } = require("../QuestRuntime");
  const {
    Location,
    HitDamage,
    HitMask,
    ItemIdentifiers,
    MapObjects,
    NpcIdentifiers,
    ObjectIdentifiers,
    RegionManager,
    Animation, Graphic, GraphicHeight, PrivateArea, Boundary, CountdownTask, TaskManager,
    DialogueChainBuilder, PlayerDialogue, ActionDialogue,
  } = api.core;
  const { holdSceneClicks } = require("../QuestScenes");
  const { registerQuest, startTranscript, questStartMessage } = require("../QuestRuntime");
  // The manor's haunted doors, bookcases, panelled doors and the secret-room lever, as the live
  // capture captures/draynor_manor.bin (rev 243.1) shows them: see objects/PassThroughLoc.js.
  const PassThroughLoc = require("../../objects/PassThroughLoc");

  const VERONICA_NPC_ID = NpcIdentifiers.VERONICA;
  const ODDENSTEIN_NPC_ID = NpcIdentifiers.PROFESSOR_ODDENSTEIN;
  const ERNEST_NPC_ID = NpcIdentifiers.ERNEST;
  /** The machine room's actors (rsprox 106205): the chicken is ernest_multichicken, Ernest ernest_multiernest. */
  const MACHINE_CHICKEN_NPC_ID = 2831;
  const MACHINE_ERNEST_NPC_ID = 6142;

  const VARP_ERNEST = 32;
  /** varp "ernestlever": levers A-F are bits 1-6 (varbits 1788-1793). */
  const VARP_LEVERS = 33;
  /** varp "ernestdoors": doors 1-9 are bits 0-8 (varbits 1794-1802). */
  const VARP_DOORS = 668;
  const STAGE_STARTED = 1;
  const STAGE_ODDENSTEIN = 2;
  const STAGE_COMPLETE = 3;

  const GAUGE = ItemIdentifiers.PRESSURE_GAUGE;
  const FISH_FOOD = ItemIdentifiers.FISH_FOOD;
  const POISON = ItemIdentifiers.POISON;
  const POISONED_FOOD = ItemIdentifiers.POISONED_FISH_FOOD;
  const KEY = ItemIdentifiers.KEY;
  const TUBE = ItemIdentifiers.RUBBER_TUBE;
  const OIL_CAN = ItemIdentifiers.OIL_CAN;
  const SPADE = ItemIdentifiers.SPADE;
  const COINS = ItemIdentifiers.COINS;

  const COMPOST = ObjectIdentifiers.COMPOST_HEAP;
  const FOUNTAIN = ObjectIdentifiers.FOUNTAIN;
  const CLOSET_DOOR = ObjectIdentifiers.DOOR_14;
  const MANOR_ENTRANCE_DOORS = [ObjectIdentifiers.LARGE_DOOR_5, ObjectIdentifiers.LARGE_DOOR_6];
  const MANOR_EXIT_DOOR = ObjectIdentifiers.DOOR_15;
  /** A loc id from the cache's gamevals, resolved lazily because the cache loads before us. */
  const locId = (name) => api.core.CacheDefinitions.getLocId(name) ?? null;

  const LADDER_UP = ObjectIdentifiers.LADDER_5;
  const LADDER_DOWN = ObjectIdentifiers.LADDER_6;
  const BOOKCASES = [ObjectIdentifiers.BOOKCASE, ObjectIdentifiers.BOOKCASE_2];
  /** The two closed bookcase panels and where their open forms slide to (capture t39, t117). */
  const BOOKCASE_PANELS = [
    [ObjectIdentifiers.BOOKCASE, 3097, 3358, 0],
    [ObjectIdentifiers.BOOKCASE_2, 3097, 3359, 0],
  ];
  const BOOKCASE_OPEN_PANELS = [
    [ObjectIdentifiers.BOOKCASE_3, 3097, 3357, 0, 10, 0],
    [ObjectIdentifiers.BOOKCASE_3, 3097, 3360, 0, 10, 0],
  ];
  /**
   * Captured sounds (capture draynor_manor.bin): bigdoor_open 46 / bigdoor_close 45 on the front
   * doors, creakydoor_open 56 on the backdoor, door_open 62 on a panelled door, coffin_open 54 on
   * the bookcases, bookcase_open_and_close 42 on the lever's exit, lever 2400, and the ladder's
   * ernest_clunk 1565 with delay 5.
   */
  const SOUND_BIGDOOR_OPEN = 46;
  const SOUND_BIGDOOR_CLOSE = 45;
  const SOUND_CREAKYDOOR_OPEN = 56;
  const SOUND_BOOKCASE_OPEN = 54;
  const SOUND_BOOKCASE_LEVER = 42;
  const SOUND_LADDER_CLUNK = 1565;
  const LADDER_CLUNK_DELAY = 5;
  /** The client's BUSY varbit while the lever and wardrobe sequences play (capture t113-t117). */
  const BUSY_VARBIT = 12393;

  /**
   * The basement lever/pulley puzzle. Base lever objects 146-151 are named "null"
   * in the cache (the identifier generator skips nameless entries), so they stay
   * literals; their named "Lever A".."Lever F" variants have generated members.
   * Array index is the puzzle bit (0 = A).
   */
  const PUZZLE_LEVER_IDS = [
    [146, ObjectIdentifiers.LEVER_A, ObjectIdentifiers.LEVER_A_2],
    [147, ObjectIdentifiers.LEVER_B, ObjectIdentifiers.LEVER_B_2],
    [148, ObjectIdentifiers.LEVER_C, ObjectIdentifiers.LEVER_C_2],
    [149, ObjectIdentifiers.LEVER_D, ObjectIdentifiers.LEVER_D_2],
    [150, ObjectIdentifiers.LEVER_E, ObjectIdentifiers.LEVER_E_2],
    [151, ObjectIdentifiers.LEVER_F, ObjectIdentifiers.LEVER_F_2],
  ];

  /** The 9 puzzle door base ids (137-145 are nameless in the cache), in DOOR_TILES order. */
  const PUZZLE_DOOR_IDS = [137, 138, 139, 140, 141, 142, 143, 144, 145];
  /** iron_door_open; rsprox 106205 sends it on every crossing with delay 15. */
  const PUZZLE_DOOR_SOUND = 71;
  const DOORS = [...PUZZLE_DOOR_IDS, ObjectIdentifiers.DOOR_274];

  /** Door tiles, in the reference's door order, used to map a click to a state. */
  const DOOR_TILES = [
    [3105, 9765],
    [3100, 9765],
    [3105, 9760],
    [3100, 9760],
    [3100, 9755],
    [3102, 9763],
    [3097, 9763],
    [3108, 9758],
    [3102, 9758],
  ];

  const LEVER_IDS = new Map();
  for (let index = 0; index < PUZZLE_LEVER_IDS.length; index++) {
    for (const leverId of PUZZLE_LEVER_IDS[index]) LEVER_IDS.set(leverId, index);
  }

  const FOUNTAIN_ATTRIBUTE = "ernest-the-chicken.fountain";
  const LEVERS_ATTRIBUTE = "ernest-the-chicken.levers";
  const HANDIN_ATTRIBUTE = "ernest-the-chicken:parts-handed-in";
  const TRANSFORMED_ATTRIBUTE = "ernest-the-chicken:transformed";
  const HANDIN_VARBIT = 19655;
  const MACHINE_ACTION_ID = "7lApN_", COMPLETE_ACTION_ID = "2wle32";
  const scenes = new WeakMap();
  const actions = new WeakMap();
  /** The current secret-room lever pull, so a later walk or teleport cancels its delayed steps. */
  const secretRoomExits = new WeakMap();
  const START_HOOK = "quest:ernest-the-chicken:start";
  class ErnestScene extends PrivateArea {
    constructor(player) { super([new Boundary(3106, 3115, 3362, 3370, 2)]); this.player = player; }
    canTeleport() { return false; }
    canAttack() { return false; }
    postLeave(mobile, logout) {
      if (mobile === this.player) {
        TaskManager.cancelTasks(this);
        scenes.delete(mobile);
        mobile.getMovementQueue().setBlockMovement(false);
        mobile.setUntargetable(false);
      }
      super.postLeave(mobile, logout);
    }
  }

  function leaveScene(player) {
    const scene = scenes.get(player);
    if (!scene) return;
    if (player.getArea() === scene) scene.leave(player, false);
    else { TaskManager.cancelTasks(scene); scene.destroy(); scenes.delete(player); }
  }

  function transformErnest(player) {
    if (scenes.has(player) || quest.isComplete(player)) return;
    const scene = new ErnestScene(player);
    scenes.set(player, scene); scene.enter(player);
    const actor = (id, x, y) => {
      const npc = api.spawnNpc({ id, x, y, z: 2, wanderRadius: 0, owner: player, ownerOnly: true });
      if (npc) scene.enter(npc);
      return npc;
    };
    // rsprox 106205: the professor stands at 3111,3367 throughout. In 105337 he walks there first;
    // standing still is one of the recorded cases.
    const professor = actor(ODDENSTEIN_NPC_ID, 3111, 3367);
    const chicken = actor(MACHINE_CHICKEN_NPC_ID, 3110, 3365);
    player.getMovementQueue().reset().setBlockMovement(true); player.setUntargetable(true);
    later(scene, 2, () => { player.sendMessage("Oddenstein starts up the machine."); professor?.performAnimation(new Animation(832)); });
    later(scene, 4, () => { player.sendMessage("The machine hums and shakes."); player.getPacketSender().sendSoundEffect(1790, 1, 0); });
    later(scene, 7, () => {
      const at = new Location(3111, 3366, 2);
      // rsprox 106205 [12445]: MapAnim 173 height 50; projectile 174 heights 50->0, cycles 15-45,
      // progress 0, locked on the chicken (2831); the chicken's spot anim 80 lands with it
      // (delay 45, height 0).
      player.getPacketSender().sendGraphic(new Graphic(173, GraphicHeight.MIDDLE), at);
      if (chicken) {
        chicken.performGraphic(Graphic.delayed(80, 45, GraphicHeight.LOW));
        player.getPacketSender().sendProjectile(at, chicken.getLocation(), 0, 45, 174, 12.5, 0, chicken, 15, 0, 0);
      }
      player.getPacketSender().sendSoundEffect(187, 2, 0);
    });
    later(scene, 9, () => {
      if (chicken) api.removeNpc(chicken);
      actor(MACHINE_ERNEST_NPC_ID, 3110, 3365);
      player.setAttribute(TRANSFORMED_ATTRIBUTE, 1);
      player.getPacketSender().sendConfig(VARP_ERNEST, 3).sendSoundEffect(1564, 1, 0);
      player.getMovementQueue().setBlockMovement(false); player.setUntargetable(false);
      startTranscript(api, player, ODDENSTEIN_NPC_ID, PAGE_ERNEST, FINISHING_UP_VARIANT, steps => steps.slice(9));
    });
  }

  /** The secret room's eastern-wall lever (160); pulling it opens the bookcase and shoves you out. */
  const SECRET_ROOM_LEVER = ObjectIdentifiers.LEVER_7;
  const SECRET_ROOM_EXIT_X = 3098;

  const PAGE_VERONICA = "Veronica";
  const PAGE_ODDENSTEIN = "Professor Oddenstein";
  const PAGE_ERNEST = "Ernest the Chicken";

  /** "Veronica" page variants. */
  const VERONICA_PRE_QUEST_VARIANT = "standard-dialogue-pre-quest";
  const VERONICA_POST_QUEST_VARIANT = "standard-dialogue-post-quest";
  /** Veronica gives another lamp for one lost before it was used. */
  const VERONICA_LAMP = { page: PAGE_VERONICA, variant: "standard-dialogue-claiming-the-lamp-from-the-quest" };
  const VERONICA_STARTING_VARIANT = "starting-off-veronica-during-quest";
  const VERONICA_FINDING_OUT_VARIANT =
    "the-mad-scientist-veronica-during-quest-after-finding-out-about-ernest";

  /** "Ernest the Chicken" page variants (the quest page mixes the three speakers). */
  const ODDENSTEIN_START_VARIANT = "the-mad-scientist";
  const ODDENSTEIN_BEFORE_PARTS_VARIANT = "the-mad-scientist-before-returning-any-parts";
  const ODDENSTEIN_RETURN_GAUGE_VARIANT = "returning-the-parts-the-pressure-gauge";
  const ODDENSTEIN_RETURN_TUBE_VARIANT = "returning-the-parts-the-rubber-tube";
  const ODDENSTEIN_RETURN_OIL_VARIANT = "returning-the-parts-the-oil-can";
  const ODDENSTEIN_RETURN_TUBE_GAUGE_VARIANT =
    "returning-the-parts-the-rubber-tube-and-pressure-gauge";
  const ODDENSTEIN_RETURN_TUBE_OIL_VARIANT = "returning-the-parts-the-rubber-tube-and-oil-can";
  const ODDENSTEIN_RETURN_GAUGE_OIL_VARIANT =
    "returning-the-parts-the-pressure-gauge-and-oil-can";
  const FINISHING_UP_VARIANT = "finishing-up";

  /** "Professor Oddenstein" page variants. */
  const ODDENSTEIN_STANDARD_VARIANT = "standard-dialogue";
  const ODDENSTEIN_AFTER_VARIANT = "after-ernest-the-chicken";


  let quest;

  const hasItem = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const hasAllParts = (player) => hasItem(player, GAUGE) && hasItem(player, TUBE) && hasItem(player, OIL_CAN);

  const attr = (player, key) => Number(player.getAttribute(key)) || 0;
  const setAttr = (player, key, value) => player.setAttribute(key, value);

  /** Door varbits1794–1802; capture includes repeated toggles and the complete oil-can route. */
  function getErnestPuzzleDoorStates(bits) {
    const [a, b, c, d, e, f] = [0, 1, 2, 3, 4, 5].map((index) => (bits & (1 << index)) !== 0);
    return [
      !a && !b && d && e && f,
      !b && d && f,
      a && !c && !e && !f,
      d && !e && !f,
      !a && !b && c && d && f,
      !a && !b && d && !e && f,
      !b && d && !f,
      a && b && !c && !e && !f,
      d && !e && (!c || (!a && !b && f)),
    ];
  }

  function buildJournal(player, quest) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return ["<str>I have spoken to Veronica", "", "<str>I have collected all the parts for the machine", "",
        "<str>Dr Oddenstein thanked me for helping fix his machine", "<str>We turned Ernest back to normal and he rewarded me", "<col=ff0000>QUEST COMPLETE!"];
    }
    if (stage >= STAGE_ODDENSTEIN) {
      return ["<str>I have spoken to Veronica", "", "<str>I've spoken to Dr Oddenstein, and discovered Ernest is a", "<str>chicken", "",
        "<col=000080>I need to bring <col=800000>Dr Oddenstein<col=000080> parts for his machine",
        "<col=800000>1 Oil Can", "<col=800000>1 Pressure Gauge", "<col=800000>1 Rubber Tube",
        "<col=800000>Dr Oddenstein<col=000080> said to search the manor grounds for the",
        "<col=000080>items. Maybe there are some items laying around that could", "<col=000080>help me."];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "I should search Draynor Manor for Ernest",
        "and speak to <col=800000>Professor Oddenstein</col> upstairs.",
      ];
    }
    return [
      "I can start this quest by speaking to",
      "<col=800000>Veronica</col> outside Draynor Manor.",
    ];
  }

  /** The clicked door's loc, or the map's copy when a caller only has its tile. */
  function doorObject(object, objectId, location) {
    if (object?.getLocation) return object;
    const at = location ?? {};
    return MapObjects.get(objectId, new Location(at.x, at.y, at.z ?? 0), null);
  }

  function playSound(player, id, delay = 0) {
    player.getPacketSender().sendSoundEffect(id, 1, delay);
  }

  /** The captured open state of the front doors: both leaves, both blockers, both open leaves. */
  function frontDoorOpenLocs() {
    const wall = locId("inviswall");
    const left = locId("haunteddoorl_inactive");
    const right = locId("haunteddoorr_inactive");
    return [
      [wall, 3108, 3353, 0, 0, 1],
      [wall, 3109, 3353, 0, 0, 1],
      [left, 3108, 3354, 0, 0, 0],
      [right, 3109, 3354, 0, 0, 2],
    ];
  }
  const FRONT_DOOR_CLOSED = [
    [ObjectIdentifiers.LARGE_DOOR_5, 3108, 3353, 0],
    [ObjectIdentifiers.LARGE_DOOR_6, 3109, 3353, 0],
  ];

  /**
   * The front doors (capture ticks 13-15): both leaves open together, bigdoor_open 46, the player
   * steps inside; the next tick "The doors slam shut behind you." with bigdoor_close 45, and both
   * leaves are back two ticks after the click.
   */
  function openFrontDoors(player, object) {
    const opened = frontDoorOpenLocs();
    if (opened.some(([id]) => id == null)) return false;
    const restore = PassThroughLoc.swapLocs(api.core, FRONT_DOOR_CLOSED, opened);
    playSound(player, SOUND_BIGDOOR_OPEN);
    PassThroughLoc.walk(api, player, [PassThroughLoc.wallDoorDestination(object, player.getLocation())], {
      // A league's "Enter Draynor Manor (through the front door)": the crossing, not the click.
      // A walk click or teleport that replaces the route never awards it.
      onArrive: () => api.emitCustomEvent("draynor-manor:front-door", { player }),
    });
    later(null, 1, () => {
      player.sendMessage("The doors slam shut behind you.");
      playSound(player, SOUND_BIGDOOR_CLOSE);
    });
    later(null, 2, restore);
    return true;
  }

  /**
   * The backdoor (capture ticks 161-163): inviswall on its tile and the inactive leaf one tile
   * past (rotation 0), creakydoor_open 56, no message, restored two ticks later.
   */
  function openBackDoor(player, object) {
    const wall = locId("inviswall");
    const leaf = locId("hauntedbackdoor_inactive");
    if (wall == null || leaf == null) return false;
    const at = object.getLocation();
    const face = object.getFace() & 3;
    const [dx, dy] = PassThroughLoc.PAST_EDGE[face];
    const restore = PassThroughLoc.swapLocs(api.core,
      [[object.getId(), at.getX(), at.getY(), at.getZ()]],
      [
        [wall, at.getX(), at.getY(), at.getZ(), 0, face],
        [leaf, at.getX() + dx, at.getY() + dy, at.getZ(), 0, (face + 1) & 3],
      ]);
    playSound(player, SOUND_CREAKYDOOR_OPEN);
    PassThroughLoc.walk(api, player, [PassThroughLoc.wallDoorDestination(object, player.getLocation())]);
    later(null, 2, restore);
    return true;
  }

  /**
   * The closet door (earlier capture, rsprox 106205 [12159]): unlock message and sound, then the
   * inviswall 38848 on the doorway and the open leaf 11445 one tile east for two ticks.
   */
  function openClosetDoorCrossing(player, object) {
    const wall = locId("inviswall");
    const leaf = locId("draynorpanelleddoor_inactive");
    if (wall == null || leaf == null) return false;
    const at = object.getLocation();
    const face = object.getFace() & 3;
    const [dx, dy] = PassThroughLoc.PAST_EDGE[face];
    player.sendMessage("You unlock the door.");
    playSound(player, SOUND_DOOR_UNLOCK);
    playSound(player, SOUND_DOOR_OPEN);
    const restore = PassThroughLoc.swapLocs(api.core,
      [[object.getId(), at.getX(), at.getY(), at.getZ()]],
      [
        [wall, at.getX(), at.getY(), at.getZ(), 0, face],
        [leaf, at.getX() + dx, at.getY() + dy, at.getZ(), 0, (face + 1) & 3],
      ]);
    PassThroughLoc.walk(api, player, [PassThroughLoc.pastDoorwayDestination(object, player.getLocation())]);
    later(null, 2, restore);
    return true;
  }

  /**
   * Door 131's click routes onto the door tile (it has no clipping), where the crossing cannot
   * tell which way the player came from. Route to the tile on the clicked side first, so the
   * crossing mirrors through to the other side.
   */
  function routeClosetDoor(event) {
    if (event.objectId !== CLOSET_DOOR || !event.object?.getLocation) return;
    const tile = event.object.getLocation();
    const from = event.sourceLocation ?? event.player.getLocation();
    const side = from.x > tile.getX() ? 1 : -1;
    event.destination = { x: tile.getX() + side, y: tile.getY(), z: tile.getZ() };
  }

  function useManorDoor({ player, object, objectId, location }) {
    if (!MANOR_ENTRANCE_DOORS.includes(objectId) && objectId !== MANOR_EXIT_DOOR) return false;
    if (MANOR_ENTRANCE_DOORS.includes(objectId) && player.getLocation().getY() >= location.y) {
      player.sendMessage("The doors won't open.");
      return true;
    }
    return MANOR_ENTRANCE_DOORS.includes(objectId)
      ? openFrontDoors(player, object)
      : openBackDoor(player, object);
  }

  /** The front doors route to the tile in front of them; the backdoor is used from either side
   *  as the player stands there, with no forced step north first (capture t159-163, item 5). */
  function routeManorDoor(event) {
    if (!MANOR_ENTRANCE_DOORS.includes(event.objectId)) return;
    const tile = event.object.getLocation();
    const north = event.sourceLocation.y >= tile.getY() + 1;
    event.destination = { x: tile.getX(), y: tile.getY() + (north ? 1 : -1), z: tile.getZ() };
  }

  function handleManorDoorToggle(request) {
    if (request.handled) return;
    if (!MANOR_ENTRANCE_DOORS.includes(request.objectId) && request.objectId !== MANOR_EXIT_DOOR) return;
    request.handled = useManorDoor(request);
  }

  /**
   * The levers and doors are client multi-locs resolved from varp 33 (lever bits 1-6) and varp
   * 668 (door bits 0-8): the capture (t75) sends those configs and no loc change at all. Sending
   * a per-player 11449/11450 variant on top of the map's multi-loc left a second loc on the gate
   * tile, so the first crossing showed the map door and the opened 1553 together.
   */
  function syncLevers(player, bits) {
    const value = bits & 0x3f;
    setAttr(player, LEVERS_ATTRIBUTE, value);
    const sender = player.getPacketSender();
    // Levers A-F are varp 33 bits 1-6 (bit 0 is unused).
    sender.sendConfig(VARP_LEVERS, value << 1);
    // Doors 1-9 are varp 668 bits 0-8, in the same order as getErnestPuzzleDoorStates.
    let doorBits = 0;
    const states = getErnestPuzzleDoorStates(value);
    for (let index = 0; index < states.length; index++) {
      if (states[index]) doorBits |= 1 << index;
    }
    sender.sendConfig(VARP_DOORS, doorBits);
  }

  function bite(player, message) {
    if (message) player.sendMessage(message);
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(1, HitMask.RED)]);
  }

  /** Sounds and locs from rsprox 106205 / 105337. */
  const SOUND_COMPOST_DIG = 1470;
  const SOUND_FOOD_POUR = 1566;
  const SOUND_FOUNTAIN = 2601;
  const SOUND_DOOR_LOCKED = 2402;
  const SOUND_DOOR_UNLOCK = 2419;
  const SOUND_DOOR_OPEN = 58;
  const SOUND_LEVER = 2400;
  const SECRET_ROOM_LEVER_DOWN = 161;
  const PULL_LEVER_ANIMATION = 834;

  function searchCompost(player) {
    player.sendMessage("You find nothing but rotting vegetables. Perhaps a spade would help.");
  }

  function later(key, ticks, run) { TaskManager.submit(new CountdownTask(key, ticks, run)); }

  function digCompost(player) {
    if (!hasItem(player, SPADE)) { searchCompost(player); return; }
    if (actions.has(player)) return;
    const token = {}; actions.set(player, token);
    player.performAnimation(new Animation(830));
    player.getPacketSender().sendSoundEffect(SOUND_COMPOST_DIG, 1, 0);
    player.sendMessage("You dig through the compost...");
    later(player, 3, () => {
      if (actions.get(player) !== token) return;
      actions.delete(player);
      if (hasItem(player, KEY)) { player.sendMessage("... but you find nothing of interest."); return; }
      if (player.getInventory().isFull()) { player.sendMessage("You need a free inventory slot."); return; }
      player.getInventory().adds(KEY, 1);
      player.sendMessage("... and find a small key.");
    });
  }

  function searchFountain(player) {
    if (actions.has(player)) return;
    if (hasItem(player, GAUGE)) { player.sendMessage("There is nothing else in the fountain."); return; }
    const token = {}; actions.set(player, token);
    player.performAnimation(new Animation(881));
    player.getPacketSender().sendSoundEffect(SOUND_FOUNTAIN, 1, 0);
    later(player, 1, () => {
      if (actions.get(player) !== token) return;
      actions.delete(player);
      const chain = new DialogueChainBuilder().add(new PlayerDialogue(0, "There seems to be a pressure gauge in here..."));
      chain.add(new ActionDialogue(1, { execute: () => {
        if (attr(player, FOUNTAIN_ATTRIBUTE) !== 1) {
          bite(player, "Something in the water bites you.");
          player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, "... and a lot of piranhas! I can't get the gauge out.")));
        } else {
          // rsprox 106205 [12357]: "... and a lot of dead fish." comes before the gauge.
          player.getDialogueManager().startDialogues(new DialogueChainBuilder()
            .add(new PlayerDialogue(0, "... and a lot of dead fish."))
            .add(new ActionDialogue(1, { execute: () => {
              if (!hasItem(player, GAUGE) && !player.getInventory().isFull()) {
                player.getInventory().adds(GAUGE, 1);
                player.sendMessage("You get the pressure gauge from the fountain.");
              } else if (player.getInventory().isFull()) player.sendMessage("You need a free inventory slot.");
              player.getDialogueManager().reset();
              player.getPacketSender().sendInterfaceRemoval();
            } })));
        }
      } }));
      player.getDialogueManager().startDialogues(chain);
    });
  }

  function feedFountain(player, poisoned) {
    const item = poisoned ? POISONED_FOOD : FISH_FOOD;
    if (!hasItem(player, item) || actions.has(player)) return;
    const token = {}; actions.set(player, token);
    player.getInventory().deleteNumber(item, 1);
    player.performAnimation(new Animation(881));
    player.getPacketSender().sendSoundEffect(SOUND_FOOD_POUR, 1, 0);
    player.sendMessage(`You pour the ${poisoned ? "poisoned " : ""}fish food into the fountain.`);
    if (poisoned) setAttr(player, FOUNTAIN_ATTRIBUTE, 1);
    later(player, 2, () => {
      if (actions.get(player) !== token) return;
      player.getPacketSender().sendSoundEffect(SOUND_FOUNTAIN, 1, 0);
      player.sendMessage("The piranhas start eating the food...");
    });
    later(player, 5, () => {
      if (actions.get(player) !== token) return;
      actions.delete(player);
      player.sendMessage(poisoned ? "... then die and float to the surface." : "Now they seem hungrier than ever!");
    });
  }

  function useFishFoodOnFountain(player) { feedFountain(player, false); }
  function usePoisonedFoodOnFountain(player) { feedFountain(player, true); }

  function poisonFishFood(player) {
    if (!hasItem(player, POISON) || !hasItem(player, FISH_FOOD)) return;
    player.getInventory().deleteNumber(FISH_FOOD, 1);
    player.getInventory().deleteNumber(POISON, 1);
    player.getInventory().adds(POISONED_FOOD, 1);
    player.sendMessage("You poison the fish food.");
  }

  /**
   * The bookcases' passage is the middle column (3097,3358/3359); the panels slide outward to
   * 3357/3360. Entering from the east walks to (3096, nearest middle row) and leaving to
   * (3098, nearest middle row), stepping diagonally into the middle first so the route never
   * crosses the panel tiles (bug report item 4).
   */
  function bookcasePath(here, targetX) {
    const targetY = Math.abs(here.getY() - 3358) <= Math.abs(here.getY() - 3359) ? 3358 : 3359;
    if (here.getX() === 3097) return [[targetX, targetY]];
    return [[3097, targetY], [targetX, targetY]];
  }

  /**
   * The bookcases (capture ticks 39-41): "You've found a secret door!" and coffin_open 54 as the
   * two panels slide OUTWARD to 157 at (3097,3357) and (3097,3360), clearing the middle tiles;
   * the player walks in; the panels are back two ticks later.
   */
  function searchBookcase(player, tile) {
    const here = player.getLocation();
    player.sendMessage("You've found a secret door!");
    playSound(player, SOUND_BOOKCASE_OPEN);
    const restore = PassThroughLoc.swapLocs(api.core, BOOKCASE_PANELS, BOOKCASE_OPEN_PANELS);
    const insideX = here.getX() < 3097 ? 3098 : 3096;
    PassThroughLoc.walk(api, player, bookcasePath(here, insideX));
    later(null, 2, restore);
  }

  function openClosetDoor(player, tile, object) {
    if (!hasItem(player, KEY)) {
      player.sendMessage("The door is locked.");
      playSound(player, SOUND_DOOR_LOCKED);
      return;
    }
    openClosetDoorCrossing(player, doorObject(object, CLOSET_DOOR, tile));
  }

  /** Using the small key on the door is the same crossing as its Open. */
  function unlockClosetDoor(player, tile, object) {
    openClosetDoorCrossing(player, doorObject(object, CLOSET_DOOR, tile));
  }

  /**
   * As recorded (rsprox 3209, rev 232; four pulls of levers A and B): the message names the lever and
   * where it went, then "You hear a clunk."; down is sequence 2140, up 2139; synth_sound 2400, then
   * 1565 with delay 5 whether or not a door changes. Inspecting reports the position (cycles 10887, 10903).
   */
  function useLever(player, index) {
    const bits = attr(player, LEVERS_ATTRIBUTE) ^ (1 << index);
    const down = (bits & (1 << index)) !== 0;
    syncLevers(player, bits);
    player.sendMessage(`You pull lever ${"ABCDEF"[index]} ${down ? "down" : "up"}.`);
    player.sendMessage("You hear a clunk.");
    player.performAnimation(new Animation(down ? 2140 : 2139));
    const sender = player.getPacketSender();
    sender.sendSoundEffect(2400, 1, 0);
    sender.sendSoundEffect(1565, 1, 5);
  }

  /** The second option reports the lever's position (recorded: "The lever is down." / "The lever is up."); it never pulls. */
  function inspectLever(player, index) {
    player.sendMessage((attr(player, LEVERS_ATTRIBUTE) & (1 << index)) !== 0 ? "The lever is down." : "The lever is up.");
  }

  /**
   * The puzzle doors are shape-10 scenery with the wall on one edge of their tile. The cache
   * map has face 0 (doors 1-5, wall on the west edge) and face 3 (doors 6-9, south edge). A door
   * is crossed through that edge, so the crossing axis is the wall's, not the direction the
   * player happens to be standing in. Other faces do not occur and are left alone.
   */
  const WALL_STEPS = new Map([[0, { x: -1, y: 0 }], [3, { x: 0, y: -1 }]]);

  const puzzleDoorStep = (object) => WALL_STEPS.get(object?.getFace?.());

  /** inactiveprisondoor_l: the gate's two-tick open form (capture t82, t92). */
  const GATE_OPEN = locId("inactiveprisondoor_l") ?? 1553;

  /**
   * A basement prison gate (capture t76-t94): the click plays iron_door_open 71 delay 15; the
   * tick the player actually stands on the gate, 1553 replaces it with the BUSY varbit; they walk
   * off it on the next tick, BUSY clears, and the gate reverts two ticks after opening (t82 ->
   * t84, t92 -> t94). The swap follows the step, not a fixed offset from the click, so an
   * adjacent click opens on the next tick and a longer approach opens when it arrives. The
   * player walks through instead of being moved.
   */
  function usePuzzleDoor(player, tile, object) {
    const index = DOOR_TILES.findIndex(([x, y]) => x === tile.x && y === tile.y);
    const states = getErnestPuzzleDoorStates(attr(player, LEVERS_ATTRIBUTE));
    if (index < 0 || !states[index]) {
      player.sendMessage("The door is locked firmly in place.");
      return;
    }
    const step = puzzleDoorStep(object);
    if (!step) return;
    const position = player.getLocation();
    const wallSide = (position.getX() - tile.x) * step.x + (position.getY() - tile.y) * step.y > 0;
    const direction = wallSide ? -1 : 1;
    const gateZ = tile.z ?? position.getZ();
    let opened = false;
    player.getPacketSender().sendSoundEffect(PUZZLE_DOOR_SOUND, 1, 15);
    PassThroughLoc.walk(
      api,
      player,
      [[tile.x + direction * step.x, tile.y + direction * step.y, gateZ]],
      {
        onStep: (at) => {
          if (opened || at.getX() !== tile.x || at.getY() !== tile.y || at.getZ() !== gateZ) return;
          opened = true;
          const restore = PassThroughLoc.swapLocs(api.core,
            [[object.getId(), tile.x, tile.y, gateZ]],
            [[GATE_OPEN, tile.x, tile.y, gateZ, 0, ((object.getFace?.() ?? 0) + 1) & 3]]);
          player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
          later(null, 1, () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 0));
          later(null, 2, restore);
        },
      },
    );
  }

  /**
   * Route the click to the walkable tile directly in front of the door on either side of its
   * wall, the nearer to the player, so the interaction always runs from a tile that crosses the
   * wall. The ordinary reach check refuses some sides, and a tile beside the door along its wall
   * would otherwise be used as the starting side.
   */
  function routePuzzleDoor(event) {
    if (!DOORS.includes(event.objectId)) return;
    const tile = event.object?.getLocation?.();
    if (!tile) return;
    const step = puzzleDoorStep(event.object);
    if (!step) return;
    const position = event.player.getLocation();
    let best = null;
    // The side away from the wall comes first, so from the door tile itself (a tie) the player
    // is sent through the wall.
    for (const direction of [-1, 1]) {
      const x = tile.getX() + direction * step.x;
      const y = tile.getY() + direction * step.y;
      const stand = new Location(x, y, tile.getZ());
      if (RegionManager.blocked(stand, event.player.getPrivateArea?.() ?? null)) continue;
      const distance = Math.max(Math.abs(x - position.getX()), Math.abs(y - position.getY()));
      if (!best || distance < best.distance) best = { x, y, distance };
    }
    if (!best) return;
    event.destination = { x: best.x, y: best.y, z: tile.getZ() };
  }

  /**
   * The secret room's eastern-wall lever (capture ticks 113-119): human_leverdown 834, 160 -> 161
   * on its own tile (shape 4, rotation 2), lever 2400 and the BUSY varbit at +0; the lever is up
   * again at +3; the player steps south at +2 and through the bookcases at +4, whose panels move
   * outward with bookcase_open_and_close 42 and slide back at +6.
   */
  function exitSecretRoom(player, tile) {
    if (player.getLocation().getX() >= SECRET_ROOM_EXIT_X) return;
    const here = player.getLocation();
    const attempt = {};
    secretRoomExits.set(player, attempt);
    /** Still the player who pulled the lever, on the tile the next delayed step expects. */
    const stillThere = (x, y) => secretRoomExits.get(player) === attempt
      && player.isRegistered() && player.getHitpoints() > 0
      && player.getLocation().getZ() === here.getZ()
      && player.getLocation().getX() === x && player.getLocation().getY() === y;
    /** The client BUSY varbit is ours from the pull; every way out of the sequence clears it once. */
    let busy = true;
    const clearBusy = () => {
      if (!busy) return;
      busy = false;
      player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    };
    const cancel = () => {
      if (secretRoomExits.get(player) === attempt) secretRoomExits.delete(player);
      clearBusy();
    };
    player.sendMessage("The lever opens the secret door!");
    player.performAnimation(new Animation(PULL_LEVER_ANIMATION));
    playSound(player, SOUND_LEVER);
    const leverUp = PassThroughLoc.swapLocs(api.core,
      [[SECRET_ROOM_LEVER, 3096, 3357, 0]],
      [[SECRET_ROOM_LEVER_DOWN, 3096, 3357, 0, 4, 2]]);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    later(null, 2, () => {
      // A walk click or teleport in the delay cancels the exit; the lever and bookcases still restore.
      if (!stillThere(here.getX(), here.getY())) {
        cancel();
        return;
      }
      PassThroughLoc.walk(api, player, [[here.getX(), 3358]]);
    });
    later(null, 3, leverUp);
    later(null, 4, () => {
      if (!stillThere(here.getX(), 3358)) {
        cancel();
        return;
      }
      secretRoomExits.delete(player);
      playSound(player, SOUND_BOOKCASE_LEVER);
      const restore = PassThroughLoc.swapLocs(api.core, BOOKCASE_PANELS, BOOKCASE_OPEN_PANELS);
      PassThroughLoc.walk(api, player, [[SECRET_ROOM_EXIT_X, 3358]]);
      clearBusy();
      later(null, 2, restore);
    });
  }

  /**
   * The basement ladder and the secret room's ladder: both ends are on plane 0
   * (the basement lies at y~9750, not on a plane below), so ClimbLinks cannot
   * pair them and the generic resolver sent the basement ladder up into the
   * manor's stairs. Claim the click through the ladders module's content hook.
   */
  function claimPuzzleLadder(request) {
    if (request.handled) return;
    const { player, objectId } = request;
    if (objectId !== LADDER_UP && objectId !== LADDER_DOWN) return;
    syncLevers(player, 0);
    // Live puts the player on the walkable tile south of the destination ladder, never on its
    // own (blocked) tile (bug report 2026-12-05: the basement ladder landed on top of the
    // secret room's ladder and the way back on top of the basement one).
    const destination = objectId === LADDER_UP
      ? new Location(3092, 3361, 0) // secret room, south of ladder 133 at 3092,3362
      : new Location(3117, 9753, 0); // basement, south of ladder 132 at 3117,9754
    api.emitCustomEvent(objectId === LADDER_UP ? "ladders:climbUp" : "ladders:climbDown", {
      player,
      destination,
      // Capture ticks 61-62 / 106-107: pickup-floor/reach-for-ladder, "You climb up the ladder."
      // on the up climb only, and ernest_clunk 1565 with client delay 5 on the down teleport only
      // (the ascent at 107 sends the message and teleport with no sound).
      message: objectId === LADDER_UP ? "You climb up the ladder." : null,
      sound: objectId === LADDER_DOWN ? SOUND_LADDER_CLUNK : null,
      soundDelay: LADDER_CLUNK_DELAY,
    });
    request.handled = true;
  }

  function handleOddensteinTalk(event) {
    const { player, npcId } = event;
    if (npcId !== ODDENSTEIN_NPC_ID || quest.isComplete(player) || quest.getStage(player) < STAGE_ODDENSTEIN) return;
    if (!attr(player, HANDIN_ATTRIBUTE)) return;
    event.handled = true;
    startTranscript(api, player, ODDENSTEIN_NPC_ID, PAGE_ERNEST, FINISHING_UP_VARIANT,
      steps => steps.slice(attr(player, TRANSFORMED_ATTRIBUTE) ? 9 : 5));
  }

  function reward(player) {
    giveReward(player, COINS, 500);
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);

    if (npcId === VERONICA_NPC_ID) {
      if (stage >= STAGE_COMPLETE) {
        return lamps.missing(player) > 0 ? VERONICA_LAMP : { page: PAGE_VERONICA, variant: VERONICA_POST_QUEST_VARIANT };
      }
      if (stage >= STAGE_ODDENSTEIN) {
        return { page: PAGE_ERNEST, variant: VERONICA_FINDING_OUT_VARIANT };
      }
      if (stage >= STAGE_STARTED) {
        return { page: PAGE_ERNEST, variant: VERONICA_STARTING_VARIANT };
      }
      return { page: PAGE_VERONICA, variant: VERONICA_PRE_QUEST_VARIANT };
    }

    if (npcId === ODDENSTEIN_NPC_ID) {
      if (stage >= STAGE_COMPLETE) return { page: PAGE_ODDENSTEIN, variant: ODDENSTEIN_AFTER_VARIANT };
      if (stage === STAGE_STARTED) return { page: PAGE_ERNEST, variant: ODDENSTEIN_START_VARIANT };
      if (stage >= STAGE_ODDENSTEIN) {
        const gauge = hasItem(player, GAUGE);
        const tube = hasItem(player, TUBE);
        const oil = hasItem(player, OIL_CAN);
        if (gauge && tube && oil) return { page: PAGE_ERNEST, variant: FINISHING_UP_VARIANT };
        if (tube && gauge) return { page: PAGE_ERNEST, variant: ODDENSTEIN_RETURN_TUBE_GAUGE_VARIANT };
        if (tube && oil) return { page: PAGE_ERNEST, variant: ODDENSTEIN_RETURN_TUBE_OIL_VARIANT };
        if (gauge && oil) return { page: PAGE_ERNEST, variant: ODDENSTEIN_RETURN_GAUGE_OIL_VARIANT };
        if (gauge) return { page: PAGE_ERNEST, variant: ODDENSTEIN_RETURN_GAUGE_VARIANT };
        if (tube) return { page: PAGE_ERNEST, variant: ODDENSTEIN_RETURN_TUBE_VARIANT };
        if (oil) return { page: PAGE_ERNEST, variant: ODDENSTEIN_RETURN_OIL_VARIANT };
        return { page: PAGE_ERNEST, variant: ODDENSTEIN_BEFORE_PARTS_VARIANT };
      }
      return { page: PAGE_ODDENSTEIN, variant: ODDENSTEIN_STANDARD_VARIANT };
    }

    if (npcId === ERNEST_NPC_ID) {
      // No chicken-specific transcript in the dump; the wiki infobox lists
      // Ernest on the shared finishing-up conversation.
      return { page: PAGE_ERNEST, variant: FINISHING_UP_VARIANT };
    }

    return null;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== VERONICA_NPC_ID || hook !== START_HOOK) return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, "Ernest the Chicken"));
  }

  function handleLine(request) {
    if (request.npcId !== ODDENSTEIN_NPC_ID && request.npcId !== ERNEST_NPC_ID) return;
    if (String(request.text).startsWith("I'm missing the pressure gauge")) {
      request.before = () => { if (quest.getStage(request.player) < STAGE_ODDENSTEIN) quest.setStage(request.player, STAGE_ODDENSTEIN); };
    }
    if (String(request.text).startsWith("[Thank you")) {
      request.text = String(request.text).replace("[Thank you sir/Thank you m'lady/Thank you]", request.player.getAppearance?.().isMale?.() === false ? "Thank you, m'lady" : "Thank you, sir");
    }
  }

  function handleAction(event) {
    const { player } = event;
    if (event.npcId !== ODDENSTEIN_NPC_ID && event.npcId !== ERNEST_NPC_ID) return;
    if (event.stepId === "Y6CLr9") {
      event.handled = true;
      if (!attr(player, HANDIN_ATTRIBUTE)) {
        if (!hasAllParts(player) || quest.getStage(player) !== STAGE_ODDENSTEIN) { event.end = true; return; }
        for (const id of [GAUGE, TUBE, OIL_CAN]) player.getInventory().deleteNumber(id, 1);
        player.setAttribute(HANDIN_ATTRIBUTE, 1);
        player.getPacketSender().sendVarbit(HANDIN_VARBIT, 1);
        player.sendMessage("You give a rubber tube, a pressure gauge, ");
        player.sendMessage("and a can of oil to the professor.");
      }
      return;
    }
    if (event.stepId === "ig6Dot") {
      event.handled = true; event.end = true;
      if (attr(player, HANDIN_ATTRIBUTE)) transformErnest(player);
      return;
    }
    if (event.stepId === MACHINE_ACTION_ID) { event.handled = true; return; }
    if (event.stepId !== COMPLETE_ACTION_ID) return;
    event.handled = true; event.end = true;
    if (attr(player, HANDIN_ATTRIBUTE) && attr(player, TRANSFORMED_ATTRIBUTE)) {
      quest.complete(player); leaveScene(player);
    }
  }

  /** The lever/door state lives in a persisted attribute; restore its visuals on login. */
  function handleLogout({ player }) {
    // A crossing's borrowed clipping must not survive the logout save.
    PassThroughLoc.endWalk(player);
    leaveScene(player);
    actions.delete(player);
  }

  function handleLogin({ player }) {
    syncLevers(player, attr(player, LEVERS_ATTRIBUTE));
    player.getPacketSender().sendVarbit(HANDIN_VARBIT, attr(player, HANDIN_ATTRIBUTE));
  }

  function handleItemOnItem(event) {
    const ids = [event.usedItemId, event.usedWithItemId];
    if (!ids.includes(POISON) || !ids.includes(FISH_FOOD)) return;
    poisonFishFood(event.player);
    event.handled = true;
  }

  function handleItemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (objectId === COMPOST && itemId === SPADE) {
      digCompost(player);
      event.handled = true;
      return;
    }
    if (objectId === CLOSET_DOOR && itemId === KEY) {
      unlockClosetDoor(player, event.location, event.object);
      event.handled = true;
      return;
    }
    if (objectId === FOUNTAIN) {
      if (itemId === FISH_FOOD) {
        useFishFoodOnFountain(player);
        event.handled = true;
      } else if (itemId === POISONED_FOOD) {
        usePoisonedFoodOnFountain(player);
        event.handled = true;
      } else {
        player.sendMessage("Something in the water bites you.");
        player.sendMessage("Ow!");
        event.handled = true;
      }
    }
  }

  function handleObjectInteraction(event) {
    const option = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    const { player, objectId, location } = event;

    if (option.includes("open") && useManorDoor(event)) {
      event.handled = true;
      return;
    }

    if (LEVER_IDS.has(objectId)) {
      if (event.clickType === 2) inspectLever(player, LEVER_IDS.get(objectId));
      else useLever(player, LEVER_IDS.get(objectId));
      event.handled = true;
      return;
    }
    if (DOORS.includes(objectId)) {
      usePuzzleDoor(player, location, event.object ?? MapObjects.get(objectId, new Location(location.x, location.y, location.z ?? 0), player.getPrivateArea?.() ?? null));
      event.handled = true;
      return;
    }
    if (objectId === SECRET_ROOM_LEVER && option.includes("pull")) {
      exitSecretRoom(player, location);
      event.handled = true;
      return;
    }
    if (objectId === COMPOST && option.includes("search")) {
      if (hasItem(player, SPADE)) digCompost(player); else searchCompost(player);
      event.handled = true;
      return;
    }
    if (objectId === FOUNTAIN && option.includes("search")) {
      searchFountain(player);
      event.handled = true;
      return;
    }
    if (objectId === CLOSET_DOOR && option.includes("open")) {
      openClosetDoor(player, location, event.object);
      event.handled = true;
      return;
    }
    if (BOOKCASES.includes(objectId) && option.includes("search")) {
      searchBookcase(player, location);
      event.handled = true;
    }
  }

  // The 3 November 2026 update's quest XP: lamps (plugins/items/QuestRewardLamps.plugin.js) (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion.
  const lamps = require("../../items/Replacements.QuestRewardLamps")(api, {
    lamp: "ERNEST_THE_CHICKEN", count: 1, attribute: "ernest-the-chicken:unused-lamps", ...VERONICA_LAMP,
    isComplete: (player) => quest.isComplete(player),
  });

  function rewardOnCompletion(player, completed, options) {
    reward(player, completed, options);
    lamps.pay(player, options);
  }

  quest = registerQuest(api, {
    key: "ernest_the_chicken",
    name: "Ernest the Chicken",
    varpId: VARP_ERNEST,
    varpValue: (stage, player) => stage === STAGE_ODDENSTEIN && attr(player, TRANSFORMED_ATTRIBUTE) ? 3 : stage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 4,
    otherRewards: ["An Antique Lamp"],
    scrollItemId: ItemIdentifiers.FEATHER,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardItemLabel: "500 Coins",
    // rsprox 106205 [12458]: the scroll lists the lamp, then the coins.
    rewardOrder: ["xp", "other", "item"],
    buildJournal,
    onReward: rewardOnCompletion,
  });

  api.persistAttribute(FOUNTAIN_ATTRIBUTE, 0);
  api.persistAttribute(HANDIN_ATTRIBUTE, 0);
  api.persistAttribute(TRANSFORMED_ATTRIBUTE, 0);
  api.persistAttribute(LEVERS_ATTRIBUTE, 0);

  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("ladders:climb", claimPuzzleLadder);
  api.onCustomEvent("door:toggle", handleManorDoorToggle);
  api.onNpcInteraction(handleOddensteinTalk);
  api.onObjectRoute(routePuzzleDoor);
  api.onObjectRoute(routeClosetDoor);
  api.onObjectRoute(routeManorDoor);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  // Live keeps the side tabs open here. What is dropped while the machine holds the player would go with the scene.
  holdSceneClicks(api, (player) => scenes.has(player) && player.getMovementQueue().isMovementBlocked());
  api.onPlayerDisconnect(handleLogout);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject(handleItemOnObject);
  api.onObjectInteraction(handleObjectInteraction);
};
