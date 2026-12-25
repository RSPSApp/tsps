"use strict";

/**
 * Olaf's Quest inside the Brine Rat Cavern: the picture wall, the broken walkway, the rusty gate and
 * the shipwreck's chest.
 *
 * Main recordings (https://rsprox.com/recordings/<id>):
 *   OA 5c233a3a07df4e2fa5e7d38ec2bddf4c, OB 262fc23ac5d74db8bb3016c683aefb16,
 *   OL 9834b296c050474f88565f5f718f2e42, OE e8d95320d9fb458fa9a45d11a81be8ae and
 *   OG b2614bb21a4d4a9c917e44aaf5e3671b (the gate fall).
 * "Ours" marks what none of them shows.
 */
const PassThroughLoc = require("../../objects/PassThroughLoc");
const { taken } = require("../../world/Landing");

module.exports = function createCavern(api, { quest, scenes, chats, bits, stages }) {
  const {
    BonusManager,
    CacheDefinitions,
    CountdownTask,
    Direction,
    EquipPacketListener,
    Equipment,
    Flag,
    ForceMovement,
    GameObject,
    Item,
    ItemIdentifiers,
    Location,
    MapObjects,
    NpcIdentifiers,
    ObjectIdentifiers,
    PluginManager,
    Skill,
    Task,
    TaskManager,
    TimedObjectReplacementTask,
  } = api.core;
  const groundItems = api.getItemOnGroundManager();

  const varbit = (player, id, value) => player.getPacketSender().sendVarbit(id, value | 0);
  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  /** Whether the item that was clicked is still in its slot: another of its kind is not taken for it. */
  const inSlot = (player, { itemId, slot }) => player.getInventory().getItems()[slot]?.getId() === itemId;

  /** Runs `then` in `ticks`; dropped if the player logs out. */
  const later = (player, ticks, then) => TaskManager.submit(new CountdownTask(player, ticks, then));

  // ---------------------------------------------------------------------------------- walls that open

  /** inviswall: the blank wall left on the tile while the leaf stands open. */
  const BLANK_WALL_ID = 38848;
  const OPEN_SOUND = 62;
  const OPEN_TICKS = 2;

  /**
   * Swings a wall open, walks the player to the other side and shuts it two ticks later: the picture
   * wall (OA t2535, OB t11292) and the rusty gate (OB t11795) both do exactly this, without a message.
   */
  function walkThrough(player, wall, openId) {
    const at = wall.getLocation();
    const here = player.getLocation();
    const face = wall.getFace() & 3;
    const [dx, dy] = PassThroughLoc.PAST_EDGE[face];
    const [x, y, z] = [at.getX(), at.getY(), at.getZ()];
    const destination = PassThroughLoc.wallDoorDestination(wall, here);
    const restore = PassThroughLoc.swapLocs(api.core, [[wall.getId(), x, y, z]], [
      [BLANK_WALL_ID, x, y, z, 0, face],
      [openId, x + dx, y + dy, z, 0, (face + 1) & 3],
    ]);
    scenes.sound(player, OPEN_SOUND);
    const inLine = (here.getX() - x) * dy === 0 && (here.getY() - y) * dx === 0;
    PassThroughLoc.walk(api, player, inLine ? [destination] : [[x, y], destination]);
    // No key: the wall shuts even if the player has logged out.
    TaskManager.submit(new CountdownTask(null, OPEN_TICKS, restore));
  }

  // ---------------------------------------------------------------------------------- picture wall

  const PICTURE_WALL_ID = ObjectIdentifiers.PICTURE_WALL; // 23156
  const PICTURE_WALL_OPEN_ID = 14198;
  const WALL_INTERFACE_ID = 253;
  const WALL_ATTRIBUTE = "olafs-quest:wall";
  const WALL_SOLVED_VARBIT = 3545;
  const WALL_TEXT =
    "This 'wall' has some disks set into it showing a picture and some levers. I should try pulling the levers to see what happens.";
  const WALL_OPENS_TEXT = "Something in the wall goes 'clunk'.";
  const LEVER_ANIMATION_ID = 6125;
  const LEVER_SOUND = 2400;
  /** Script 2524 runs as either puzzle opens, with the window's own number and 0 (OB t11241, t11791). */
  const OPEN_SCRIPT_ID = 2524;
  const WALL_OPEN_SCRIPT_ARGS = [1447435, 0];

  /** The four disks in the order live sends their varbits; 4 is upright, and a lever adds one (4 -> 1). */
  const DISKS = [
    { key: "right", component: 4, varbit: 3541, initial: 3 },
    { key: "bottom", component: 7, varbit: 3542, initial: 2 },
    { key: "left", component: 6, varbit: 3543, initial: 1 },
    { key: "top", component: 5, varbit: 3544, initial: 2 },
  ];
  /** The order live sends their angles. */
  const DISK_ANGLE_COMPONENTS = [4, 7, 6, 5];
  const LEVERS = {
    8: ["left", "right"],
    9: ["top", "left"],
    10: ["left", "bottom"],
    11: ["top", "bottom"],
  };
  const CONFIRM_COMPONENT = 12;
  const WALL_BUTTONS = [8, 9, 10, 11, 12].map((component) => (WALL_INTERFACE_ID << 16) | component);

  const packDisks = (state) => DISKS.reduce((packed, disk, index) => packed | (state[disk.key] << (index * 3)), 0);
  const WALL_INITIAL = packDisks(Object.fromEntries(DISKS.map((disk) => [disk.key, disk.initial])));
  /** Players whose lever is still moving. */
  const pulling = new WeakSet();
  /** Player -> the puzzle, wall or gate, they have in front of them: its window, its mount, where they opened it, the prompts then. */
  const puzzles = new WeakMap();

  /** Ends the puzzle and closes its own window, nothing that has come in its place or over it. */
  function leavePuzzle(player) {
    const puzzle = puzzles.get(player);
    if (!puzzle) return;
    puzzles.delete(player);
    if (puzzle.mount) player.getPacketSender().closeSubInterfaceMount(puzzle.mount);
    if (player.getInterfaceId() === puzzle.groupId) player.setInterfaceId(-1);
  }

  /**
   * Whether the player still has the puzzle up and is still where they opened it. It ends for one taken away from it, and
   * when a chatbox, window, creation menu or prompt has come over it (ours).
   */
  function atPuzzle(player, groupId) {
    const puzzle = puzzles.get(player);
    if (puzzle?.groupId !== groupId) return false;
    const sender = player.getPacketSender();
    const up = player.getInterfaceId() === groupId && sender.getSubInterfaceAt(chats.MAIN_MODAL) === puzzle.mount
      && sender.getChatboxGroupId() < 0;
    if (up && !chats.gone(player, puzzle.place) && !chats.prompted(player, puzzle.prompts) && !chats.creationMenuUp(player)) return true;
    leavePuzzle(player);
    return false;
  }

  /** Opens a puzzle's window and looks at it on every tick until it is gone. */
  function openPuzzle(player, groupId) {
    player.getPacketSender().sendInterface(groupId);
    puzzles.set(player, {
      groupId, mount: player.getPacketSender().getSubInterfaceAt(chats.MAIN_MODAL), place: chats.placeOf(player), prompts: chats.promptsOf(player),
    });
    const puzzle = puzzles.get(player);
    const watch = new Task(1, puzzle, false);
    watch.execute = () => { if (puzzles.get(player) !== puzzle || !atPuzzle(player, groupId)) watch.stop(); };
    TaskManager.submit(watch);
  }

  /**
   * The player is busy from the box before a puzzle to the end of it: from the tick after a click beside it (OE t8331-8356),
   * at once for one who walked up (t8853-8860).
   */
  const busyAtPuzzle = (player, delayed) => scenes.busyWhile(player, () => chats.textBoxUp(player) || puzzles.has(player), !delayed);

  /** "interface:opened": a window over the puzzle ends it on the spot. */
  function coverPuzzle(event) {
    if (puzzles.has(event.player) && chats.isWindow(event)) leavePuzzle(event.player);
  }

  function diskState(player) {
    const packed = Number(player.getAttribute(WALL_ATTRIBUTE)) || WALL_INITIAL;
    return Object.fromEntries(DISKS.map((disk, index) => [disk.key, (packed >> (index * 3)) & 7]));
  }

  function showDisks(player, state) {
    const sender = player.getPacketSender();
    for (const disk of DISKS) varbit(player, disk.varbit, state[disk.key]);
    for (const component of DISK_ANGLE_COMPONENTS) {
      const value = state[DISKS.find((disk) => disk.component === component).key];
      sender.sendInterfaceAngle((WALL_INTERFACE_ID << 16) | component, 512, ((4 - value) & 3) * 512, 420);
    }
  }

  function openWallPuzzle(player) {
    showDisks(player, diskState(player));
    player.getPacketSender()
      .sendInterfaceScript(OPEN_SCRIPT_ID, WALL_OPEN_SCRIPT_ARGS);
    openPuzzle(player, WALL_INTERFACE_ID);
  }

  function searchPictureWall(event) {
    const { player, object } = event;
    if (event.objectId !== PICTURE_WALL_ID || quest().getStage(player) < stages.IN_CAVE) return false;
    // The text box shows at once, or two ticks after the last step, but the solved wall takes a tick more to swing even
    // for a player already there (OA t2533-2535, OB t11290-11292, OL t736-738).
    if (bits.has(player, bits.WALL_OPEN)) {
      scenes.play(player, { 1: () => walkThrough(player, object, PICTURE_WALL_OPEN_ID) });
    } else chats.arrive(player, (delayed) => {
      if (chats.textBox(player, WALL_TEXT, () => openWallPuzzle(player))) busyAtPuzzle(player, delayed);
    });
    return true;
  }

  /** A lever moves for a tick, then the disks turn (OB t11243-11262). */
  function wallButton(event) {
    const { player, buttonId } = event;
    if (event.action !== 1) return;
    event.handled = true;
    if (quest().getStage(player) < stages.IN_CAVE || bits.has(player, bits.WALL_OPEN) || pulling.has(player)) return;
    if (!atPuzzle(player, WALL_INTERFACE_ID)) return;
    const sender = player.getPacketSender();
    const component = buttonId & 0xffff;
    pulling.add(player);
    sender.sendInterfaceAnimation(buttonId, LEVER_ANIMATION_ID);
    scenes.sound(player, LEVER_SOUND);
    later(player, 1, () => {
      pulling.delete(player);
      if (!atPuzzle(player, WALL_INTERFACE_ID)) return;
      const state = diskState(player);
      if (component !== CONFIRM_COMPONENT) {
        for (const key of LEVERS[component]) state[key] = (state[key] % 4) + 1;
        player.setAttribute(WALL_ATTRIBUTE, packDisks(state));
        showDisks(player, state);
      } else if (DISKS.every((disk) => state[disk.key] === 4)) {
        bits.set(player, bits.WALL_OPEN);
        varbit(player, WALL_SOLVED_VARBIT, 1);
        player.sendMessage(WALL_OPENS_TEXT);
        later(player, 1, () => {
          for (const disk of DISKS) varbit(player, disk.varbit, 0);
          player.setAttribute(WALL_ATTRIBUTE, WALL_INITIAL);
          if (atPuzzle(player, WALL_INTERFACE_ID)) leavePuzzle(player);
          scenes.freeBusy(player);
        });
      }
      sender.sendInterfaceAnimation(buttonId, -1);
    });
  }

  // ---------------------------------------------------------------------------------- walkway

  const WALKWAY_Y = 10168;
  /** Its twelve tiles (OA t2645-2683 walks them all), the number the Wiki says are rolled for. */
  const WALKWAY_FROM_X = 2720;
  const WALKWAY_TO_X = 2731;
  /** The two broken sections: barrel hotspot, the bit that keeps it mended and its varbit. */
  const SECTIONS = new Map([
    [ObjectIdentifiers.WALKWAY, { bit: bits.WALKWAY_1, varbit: 3547 }], // 23213, at 2722
    [ObjectIdentifiers.WALKWAY_2, { bit: bits.WALKWAY_2, varbit: 3548 }], // 23214, at 2724
  ]);
  const WALK_ONLY_SOURCE = "olafs-quest:walkway";
  const NO_RUNNING_TEXT = "You can't run on this walkway - it is far, far too slippery.";
  const BARREL_GROUND_ID = ItemIdentifiers.ROTTEN_BARREL; // 11044
  const BARREL_ID = ItemIdentifiers.ROTTEN_BARREL_2; // 11045
  const ROPE_GROUND_ID = ItemIdentifiers.ROPE_6; // 11046
  const ROPE_ID = ItemIdentifiers.ROPE; // 954
  const ROPES_NEEDED = 3;
  const REPAIR_ANIMATION_ID = 827;
  const REPAIR_SOUND = 3555;

  const FALLS_ATTRIBUTE = "quest.olafs_quest.falls";
  const FALLS_VARBIT = 3549;
  const MOST_FALLS = 127; // the varbit's seven bits
  /** Mod Ash, 28 December 2020, on the Wiki's "Olaf's Quest": the chance in 100 to keep one's feet on a tile. */
  const FOOTING_PER_LEVEL = 0.86;
  const FOOTING_BASE = 32.47;
  const FOOTING_PER_FALL = 2.4;
  const FALL_ANIMATION_ID = 6124;
  /** ForceMovement's own direction number; live sends the angle, 1024 (OB t11355, t11581). */
  const FACING_NORTH = 2;
  const SPLASH_SOUND = 1436;
  const WASHED_UP = { x: 2729, y: 3749 };
  /** Stand, turn, walk, back, left, right and run while in the water (OB t11356, t11582, OE t8437, t8670, OG t21946). */
  const SWIMMING = [773, 772, 772, 772, 772, 772, -1];

  const falls = (player) => Number(player.getAttribute(FALLS_ATTRIBUTE)) || 0;

  /** The water is blocked. Leave the body there, but put the grave and loose items on the dry west shore (ours). */
  function shoreDrops(bones) {
    const { location } = bones;
    if (location.getZ() === 0 && location.getY() === WALKWAY_Y + 2
      && location.getX() >= WALKWAY_FROM_X && location.getX() <= WALKWAY_TO_X) {
      bones.location = new Location(WALKWAY_FROM_X, WALKWAY_Y - 1, 0);
    }
  }

  function keepsFooting(player) {
    const agility = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
    return Math.random() * 100 >= 100 - (agility * FOOTING_PER_LEVEL + FOOTING_BASE + falls(player) * FOOTING_PER_FALL);
  }

  const onWalkway = (location) => location.getY() === WALKWAY_Y && location.getZ() === 0
    && location.getX() >= WALKWAY_FROM_X && location.getX() <= WALKWAY_TO_X;

  /**
   * The tick after each step onto the walkway, before the next: a runner is slowed to a walk (OL t767-768, OE t8840-8841,
   * OG t21921-21922), and anyone may slip, wherever they were going (OB t11353-11354, t11579-11580, OE t8434-8435,
   * t8667-8668, OG t21943-21944: on 2720, 2721, 2722 and 2725).
   */
  function stepOnWalkway({ player, previous, location }) {
    if (!onWalkway(location)) {
      if (onWalkway(previous)) player.setWalkOnly(WALK_ONLY_SOURCE, false);
      return;
    }
    if (Math.abs(previous.getX() - location.getX()) > 2 || Math.abs(previous.getY() - location.getY()) > 2) return;
    const place = chats.placeOf(player);
    later(player, 1, () => {
      if (chats.gone(player, place) || !player.getLocation().equals(location) || scenes.isPlaying(player)) return;
      player.setWalkOnly(WALK_ONLY_SOURCE, true); // whatever the click itself chose
      if (player.isRunningReturn()) {
        player.setRunning(false);
        player.getPacketSender().sendRunStatus();
        player.sendMessage(NO_RUNNING_TEXT);
      }
      if (!keepsFooting(player)) fallOff(player);
    });
  }

  /**
   * The water washes what the player wields into the pack, first the weapon and then the shield (OE t8437, OG t21946);
   * without room for it they keep it (OB t11356).
   */
  function emptyHands(player) {
    const equipment = player.getEquipment();
    const inventory = player.getInventory();
    let moved = false;
    for (const slot of [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT]) {
      const item = equipment.getItems()[slot];
      if (!equipment.isSlotOccupied(slot) || inventory.getAddableAmount(item) < item.getAmount()) continue;
      if (PluginManager.emitCanUnequip(player, slot, item) === false) continue;
      equipment.setItem(slot, new Item(-1, 0));
      inventory.add(item, false);
      moved = true;
    }
    if (!moved) return;
    EquipPacketListener.resetWeapon(player, true);
    BonusManager.update(player);
    equipment.refreshItems();
    inventory.refreshItems();
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  function setStance(player, stance) {
    player.setRenderAnimations(stance);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  /**
   * Off the walkway and out to sea, washing up north of Olaf's camp (OB t11354-11364, t11580-11590, OE t8435-8445,
   * t8668-8678, OG t21944-21954). What the player had clicked on is out of reach by then, as all five were told.
   */
  function fallOff(player) {
    let clicked = TaskManager.hasWalkToTask(player.getIndex());
    TaskManager.cancelWalkToTasks(player.getIndex());
    const wash = () => player.moveTo(new Location(WASHED_UP.x, WASHED_UP.y, 0));
    player.setAttribute(FALLS_ATTRIBUTE, Math.min(MOST_FALLS, falls(player) + 1));
    varbit(player, FALLS_VARBIT, falls(player));
    let waterTile = null, slide = null, swims = false;
    scenes.play(player, {
      1: () => {
        clicked ||= scenes.clicked(player);
        player.sendMessage("You slip and fall off the slippery, rotten walkway!");
        const from = player.getLocation().clone();
        waterTile = new Location(from.getX(), from.getY() + 2, 0);
        player.moveTo(waterTile);
        slide = new ForceMovement(from, new Location(0, 2), 0, 20, FACING_NORTH, FALL_ANIMATION_ID);
        player.setForceMovement(slide);
      },
      2: () => {
        player.setForceMovement(null);
        emptyHands(player);
        swims = true;
        setStance(player, SWIMMING);
        scenes.sound(player, SPLASH_SOUND);
        scenes.fade(player, true);
      },
      5: () => {
        waterTile = null;
        swims = false;
        setStance(player, null); // OB t11359, t11585, OE t8440, t8673, OG t21949
        wash();
      },
      7: () => scenes.fade(player, false),
      10: () => {
        player.sendMessage("You end up washed up on the coast a little north of Olaf Hradson's camp.");
        if (clicked) player.sendMessage("I can't reach that!");
        scenes.closeFade(player);
      },
    }, {
      busy: [1, 10], // OE t8436-8445
      music: true, // the coast's song waits for the end of it (all five)
      cancel: (logout) => {
        if (slide && player.getForceMovement() === slide) player.setForceMovement(null);
        if (swims) setStance(player, null);
        scenes.closeFade(player);
        // Logging out mid-fall must not leave them in the water. A death leaves the body there.
        if (logout && waterTile?.equals(player.getLocation())) wash();
      },
    });
  }

  /** The ropes lying about turn into ordinary rope when taken; an older save may hold the ground kind. */
  const heldRopes = (player) =>
    player.getInventory().getAmount(ROPE_ID) + player.getInventory().getAmount(ROPE_GROUND_ID);

  function takeRopes(player) {
    const old = Math.min(ROPES_NEEDED, player.getInventory().getAmount(ROPE_GROUND_ID));
    if (old > 0) player.getInventory().deleteNumber(ROPE_GROUND_ID, old);
    if (old < ROPES_NEEDED) player.getInventory().deleteNumber(ROPE_ID, ROPES_NEEDED - old);
  }

  /** Whether the section can be mended now, saying why not. */
  function canRepair(player, section) {
    let refusal = null;
    if (bits.has(player, section.bit)) refusal = "This section of the walkway is already repaired."; // ours
    else if (heldRopes(player) < ROPES_NEEDED) refusal = "You need three ropes to secure the barrel in place."; // ours
    if (refusal) player.sendMessage(refusal);
    return !refusal;
  }

  /** A barrel and three ropes on a broken section; nothing is said when it works (OB t11622, OL). */
  function repairWalkway(player, section, barrel) {
    if (!inSlot(player, barrel) || !canRepair(player, section)) return;
    scenes.play(player, {
      0: () => {
        scenes.animate(player, REPAIR_ANIMATION_ID);
        scenes.sound(player, REPAIR_SOUND);
      },
      1: () => {
        if (!inSlot(player, barrel) || heldRopes(player) < ROPES_NEEDED) return;
        player.getInventory().deleteAtSlot(barrel.slot, 1);
        takeRopes(player);
        bits.set(player, section.bit);
        varbit(player, section.varbit, 1);
      },
    }, { busy: [0, 3] }); // OE t8424-8427, t8844-8847
  }

  const PICKUPS = new Map([
    [BARREL_GROUND_ID, { itemId: BARREL_ID, text: "You pick up a barrel." }],
    [ROPE_GROUND_ID, { itemId: ROPE_ID, text: "You pick up some rope." }],
  ]);
  const PICKUP_ANIMATION_ID = 827;
  const PICKUP_SOUND = 2581;
  const PICKUP_TICKS = 2;

  /** The wreckage's barrels and ropes never run out: each take gives the item and leaves the pile (OB t11329-11335). */
  function takeWreckage(event) {
    const { player, groundItem } = event;
    const pickup = PICKUPS.get(event.groundItemId);
    if (!pickup || event.handled || groundItem.isStaticSpawn?.() !== true) return;
    event.handled = true;
    if (scenes.isPlaying(player)) return;
    if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage("You do not have enough free space for that.");
      return;
    }
    scenes.play(player, {
      0: () => {
        scenes.animate(player, PICKUP_ANIMATION_ID);
        scenes.sound(player, PICKUP_SOUND);
      },
      [PICKUP_TICKS]: () => {
        player.getInventory().adds(pickup.itemId, 1);
        player.sendMessage(pickup.text);
      },
    }, { busy: [1, PICKUP_TICKS] }); // OE t8397-8398
  }

  /** The Wiki's "Rope (Olaf's Quest)" page has the line for the rope; the barrel saying it too is ours. */
  const TELEGRAB_REFUSAL = "Oh dear, it looks like the salt air is interfering with the spell.";

  /** A pile taken by Telekinetic Grab would be gone for everyone. */
  function refuseWreckageTelegrab(request) {
    const { player, groundItem } = request;
    if (request.allow === false || !PICKUPS.has(groundItem?.getItem().getId()) || groundItem.isStaticSpawn?.() !== true) return;
    request.allow = false;
    player.sendMessage(TELEGRAB_REFUSAL);
  }

  // ---------------------------------------------------------------------------------- rusty gate

  const GATE_ID = ObjectIdentifiers.GATE_163; // 23216
  const GATE_OPEN_ID = 23217;
  const GATE_INTERFACE_ID = 252;
  const GATE_KEY_COMPONENT = 14;
  const GATE_TEXT = "This gate has several locks, which seem to match with the rusty key's handle.";
  const GATE_OPEN_SCRIPT_ARGS = [2762262, 0];
  const FIRST_KEY_ID = ItemIdentifiers.KEY_12;
  const KEY_IDS = [0, 1, 2, 3, 4].map((offset) => FIRST_KEY_ID + offset);
  /** Lock component to the key it takes: square, cross, triangle, circle, star. */
  const LOCKS = new Map([[9, 11040], [10, 11039], [11, 11041], [12, 11042], [13, 11043]]);
  const GATE_BUTTONS = [...LOCKS.keys()].map((component) => (GATE_INTERFACE_ID << 16) | component);
  const KEY_DESPAWN_TICKS = 500;
  /** The gate each player is trying to unlock, and with which key. */
  const gateByPlayer = new WeakMap();

  const heldKey = (player) => KEY_IDS.find((itemId) => held(player, itemId)) ?? null;
  const keyInPack = (player) => {
    const itemId = heldKey(player);
    return itemId === null ? null : { itemId, slot: player.getInventory().getSlotForItemId(itemId) };
  };

  /**
   * It locks again behind everyone. Opening it sets no varbit (OA t2674, OB t11794: varp 996 stays), and the Wiki ("Brine
   * Rat Cavern") has it need a key every time from the west, also after the quest, and none from the east.
   */
  function openGate(player, gate, usedKey = null) {
    if (scenes.isPlaying(player)) return; // has just slipped
    if (player.getLocation().getX() > gate.getLocation().getX()) {
      chats.arrive(player, () => walkThrough(player, gate, GATE_OPEN_ID));
      return;
    }
    const key = usedKey ?? keyInPack(player);
    if (key === null) player.sendMessage("The gate is locked. One of the skeletons here must carry a key."); // ours
    else chats.arrive(player, (delayed) => showLocks(player, gate, key, delayed)); // OB t11784-11786, OL t772-774, OE t8851-8853
  }

  function showLocks(player, gate, key, delayed) {
    if (!inSlot(player, key)) return;
    const opened = chats.textBox(player, GATE_TEXT, () => {
      if (!inSlot(player, key)) return;
      const uid = (GATE_INTERFACE_ID << 16) | GATE_KEY_COMPONENT;
      gateByPlayer.set(player, { gate, key });
      player.getPacketSender()
        .sendInterfaceRawModel(uid, CacheDefinitions.getItem(key.itemId).model)
        .sendInterfaceAngle(uid, 500, 510, 247)
        .sendInterfaceScript(OPEN_SCRIPT_ID, GATE_OPEN_SCRIPT_ARGS);
      openPuzzle(player, GATE_INTERFACE_ID);
    });
    if (opened) busyAtPuzzle(player, delayed);
  }

  /** The matching lock takes the key and the gate swings open at once, without a word (OB t11794-11797). */
  function gateButton(event) {
    const { player, buttonId } = event;
    if (event.action !== 1) return;
    event.handled = true;
    const attempt = gateByPlayer.get(player);
    if (!attempt || quest().getStage(player) < stages.IN_CAVE || !atPuzzle(player, GATE_INTERFACE_ID)) return;
    // Ours: a wrong lock does nothing.
    if (LOCKS.get(buttonId & 0xffff) !== attempt.key.itemId || !inSlot(player, attempt.key)) return;
    gateByPlayer.delete(player);
    player.getInventory().deleteAtSlot(attempt.key.slot, 1);
    leavePuzzle(player);
    scenes.freeBusy(player);
    walkThrough(player, attempt.gate, GATE_OPEN_ID);
  }

  function clickGate(event) {
    if (event.objectId !== GATE_ID || quest().getStage(event.player) < stages.IN_CAVE) return false;
    const gate = event.object ?? MapObjects.get(GATE_ID, new Location(2725, WALKWAY_Y, 0), null);
    if (gate) openGate(event.player, gate);
    return true;
  }

  /** The nine Fremennik skeletons, 4491-4499. */
  const isSkeleton = (npcId) => npcId >= NpcIdentifiers.SKELETON_FREMENNIK && npcId <= NpcIdentifiers.SKELETON_FREMENNIK_9;
  /** What the drop export has for their key: another quest item of that name, 275. */
  const EXPORTED_KEY_ID = ItemIdentifiers.KEY;

  /** They leave one key, the quest's own (OA t2474, OB t11199, OE t8294): `dropKey`. */
  function withoutExportedKey({ npcId, drops }) {
    if (!isSkeleton(npcId)) return;
    for (let index = drops.length - 1; index >= 0; index--) if (drops[index].itemId === EXPORTED_KEY_ID) drops.splice(index, 1);
  }

  /** The key only its finder can see, gone after five minutes (OB t11740). */
  function dropKey(player, npc) {
    if (quest().getStage(player) < stages.IN_CAVE) return;
    // rsprox.net 1858 (Leagues V) t29737-29797: keys still drop at stage 80 unless one is held.
    if (heldKey(player) !== null) return;
    const itemId = KEY_IDS[Math.floor(Math.random() * KEY_IDS.length)];
    groundItems.registerLocation(player, new Item(itemId, 1), npc.getLocation(), player.getPrivateArea(), {
      goesGlobal: false,
      despawnDelay: KEY_DESPAWN_TICKS,
    });
    api.emitCustomEvent("drops:received", { player, npc, drops: [{ itemId, amount: 1 }] });
  }

  // ---------------------------------------------------------------------------------- the chest

  const CHEST_ID = ObjectIdentifiers.CHEST_54; // 14197
  const CHEST_OPEN_ID = ObjectIdentifiers.CHEST_53; // 14196
  const CHEST_OPEN_TICKS = 9;
  const CHEST_SOUND = 52;
  const ULFRIC_ID = NpcIdentifiers.ULFRIC; // 4500
  const ULFRIC_RISING_ID = NpcIdentifiers.ULFRIC_2; // 4505
  const ULFRIC_TILE = { x: 2744, y: 10161, z: 0 };
  const ULFRIC_SOUND = 3556;
  const PARCHMENT_ID = ItemIdentifiers.PARCHMENT_2; // 11036
  const ULFRIC_KILLED_VARBIT = 3539;
  const TREASURE_VARBIT = 3540;
  const COMPLETION_SCROLL_ID = 153;
  const ulfricByPlayer = new Map();
  /** Ours: how far from his grave his player may go before he returns to it. */
  const ULFRIC_LETS_GO = 20;

  /** The rising spirit faces south (OL t829, OB t11842), the captain north-west (OL t834). */
  function spawnUlfric(player, id, face) {
    return api.spawnNpc({ id, ...ULFRIC_TILE, face: face.getId(), wanderRadius: 0, owner: player, ownerOnly: true });
  }

  function removeUlfric(player) {
    const npc = ulfricByPlayer.get(player);
    ulfricByPlayer.delete(player);
    if (npc) api.removeNpc(npc);
  }

  /**
   * Ulfric goes with the player he rose for: one who dies, teleports or leaves the coast finds the chest shut again (ours).
   * A dying one is left to die.
   */
  function watchUlfric(player, npc) {
    const place = chats.placeOf(player);
    const watch = new Task(1, npc, false);
    watch.execute = () => {
      if (ulfricByPlayer.get(player) !== npc || npc.getHitpoints() <= 0) return watch.stop();
      const at = player.getLocation();
      if (player.isRegistered() && !taken(player) && (player.getPrivateArea() ?? null) === place.area && at.getZ() === ULFRIC_TILE.z
        && Math.abs(at.getX() - ULFRIC_TILE.x) <= ULFRIC_LETS_GO && Math.abs(at.getY() - ULFRIC_TILE.y) <= ULFRIC_LETS_GO) return undefined;
      removeUlfric(player);
      player.getPacketSender().clearHintArrow();
      return watch.stop();
    };
    TaskManager.submit(watch);
  }

  /** The captain rises beside the chest, speaks and attacks (OA t2713-2722, OB t11842, OL t829). */
  function wakeUlfric(player) {
    const sender = player.getPacketSender();
    scenes.play(player, {
      2: () => {
        player.sendMessage("You open the chest and the vengeful spirit of a fremennik captain appears!");
        sender.sendCameraMoveTo(2740, 10163, 300, { rate: 232, rate2: 0 });
        sender.sendCameraLookAt(2744, 10161, 10, { rate: 232, rate2: 0 });
        scenes.sound(player, ULFRIC_SOUND);
        const rising = spawnUlfric(player, ULFRIC_RISING_ID, Direction.SOUTH);
        rising?.setUntargetable?.(true);
        ulfricByPlayer.set(player, rising);
      },
      7: () => {
        removeUlfric(player);
        const ulfric = spawnUlfric(player, ULFRIC_ID, Direction.NORTH_WEST);
        if (ulfric) {
          ulfricByPlayer.set(player, ulfric);
          ulfric.forceChat("Slay... Outlander... Intruder!");
          sender.clearHintArrow().sendEntityHint(ulfric);
          watchUlfric(player, ulfric);
        }
        sender.sendCameraReset();
      },
      8: () => ulfricByPlayer.get(player)?.getCombat().attack(player),
    }, {
      busy: [0, 8], // OE t8907-8915
      cancel: () => {
        removeUlfric(player);
        sender.sendCameraReset();
        sender.clearHintArrow();
      },
    });
  }

  /** The player is busy from the note until the scroll is closed (OE t8976-9007). */
  function claimTreasure(player) {
    player.sendMessage("You find a note in the chest...");
    if (!bits.owns(player, PARCHMENT_ID)) player.getInventory().forceAdd(player, new Item(PARCHMENT_ID, 1));
    scenes.play(player, {
      2: () => {
        player.sendMessage("...and a huge heap of treasure!");
        varbit(player, TREASURE_VARBIT, 1);
        quest().complete(player);
      },
    });
    scenes.busyWhile(player, () => scenes.isPlaying(player) || (player.getInterfaceId() === COMPLETION_SCROLL_ID
      && player.getPacketSender().getSubInterfaceAt(chats.MAIN_MODAL)?.groupId === COMPLETION_SCROLL_ID));
  }

  /** After the quest a lost parchment is in the chest again (Wiki, "Parchment (Olaf's Quest)"). */
  function findParchment(player) {
    player.sendMessage("You find a note in the chest...");
    player.getInventory().forceAdd(player, new Item(PARCHMENT_ID, 1));
  }

  /** What keeps the chest shut, if anything (ours). */
  function chestRefusal(player) {
    if (quest().isComplete(player)) return bits.owns(player, PARCHMENT_ID) ? "The chest is empty." : null;
    const guarded = !bits.has(player, bits.ULFRIC_KILLED) && ulfricByPlayer.get(player)?.isRegistered?.() === true;
    return guarded ? "Ulfric guards the chest!" : null;
  }

  function openChestNow(player, object) {
    if (chestRefusal(player) || !MapObjects.get(CHEST_ID, object.getLocation(), object.getPrivateArea())) return;
    const open = new GameObject(CHEST_OPEN_ID, object.getLocation(), object.getType(), object.getFace(), object.getPrivateArea());
    TaskManager.submit(new TimedObjectReplacementTask(object, open, CHEST_OPEN_TICKS, true));
    scenes.sound(player, CHEST_SOUND);
    if (quest().isComplete(player)) findParchment(player);
    else if (bits.has(player, bits.ULFRIC_KILLED)) claimTreasure(player);
    else wakeUlfric(player);
  }

  function openChest(event) {
    const { player, object } = event;
    if (event.objectId !== CHEST_ID || !object || quest().getStage(player) < stages.IN_CAVE) return false;
    event.handled = true;
    const refusal = chestRefusal(player);
    if (refusal) player.sendMessage(refusal);
    else chats.arrive(player, () => openChestNow(player, object)); // OB t11838-11840, OL t825-827, OE t8905-8907
    return true;
  }

  /**
   * His death counts for the player he rose for, whoever is credited with it: counted from his death animation, which every
   * death has, to the tick he falls apart (OA t2766-2768, OB t11861-11863, OL t870-872, OE t8959-8961).
   */
  function ulfricFalls({ npc, npcId }) {
    if (npcId === ULFRIC_ID) TaskManager.submit(new CountdownTask(null, npc.getCurrentDefinition().getDeathTicks(), () => ulfricDied(npc)));
  }

  function ulfricDied(npc) {
    const owner = npc.getOwner?.();
    if (!owner || owner.isRegistered() === false) return;
    if (ulfricByPlayer.get(owner) === npc) ulfricByPlayer.delete(owner);
    bits.set(owner, bits.ULFRIC_KILLED);
    varbit(owner, ULFRIC_KILLED_VARBIT, 1);
    owner.getPacketSender().clearHintArrow();
  }

  // ---------------------------------------------------------------------------------- wiring

  function itemOnObject(event, objectId) {
    const { player, itemId } = event;
    if (quest().getStage(player) < stages.IN_CAVE) return;
    if (objectId === GATE_ID && KEY_IDS.includes(itemId)) {
      event.handled = true;
      const gate = event.object ?? MapObjects.get(GATE_ID, new Location(2725, WALKWAY_Y, 0), null);
      if (gate) openGate(player, gate, { itemId, slot: event.itemSlot });
    } else if (SECTIONS.has(objectId) && (itemId === BARREL_ID || itemId === BARREL_GROUND_ID)) {
      event.handled = true;
      const section = SECTIONS.get(objectId);
      if (!scenes.isPlaying(player) && canRepair(player, section)) chats.arrive(player, () => repairWalkway(player, section, { itemId, slot: event.itemSlot }));
    }
  }

  function syncVarbits(player) {
    if (quest().isComplete(player)) varbit(player, TREASURE_VARBIT, 1);
    if (bits.has(player, bits.ULFRIC_KILLED)) varbit(player, ULFRIC_KILLED_VARBIT, 1);
    if (bits.has(player, bits.WALL_OPEN)) varbit(player, WALL_SOLVED_VARBIT, 1);
    else if ((Number(player.getAttribute(WALL_ATTRIBUTE)) || WALL_INITIAL) !== WALL_INITIAL) {
      const state = diskState(player);
      for (const disk of DISKS) varbit(player, disk.varbit, state[disk.key]);
    }
    for (const section of SECTIONS.values()) {
      if (bits.has(player, section.bit)) varbit(player, section.varbit, 1);
    }
    if (falls(player) > 0) varbit(player, FALLS_VARBIT, falls(player));
  }

  /** The quest was set back to its start. */
  function reset(player) {
    player.setAttribute(WALL_ATTRIBUTE, WALL_INITIAL);
    if (falls(player) > 0) player.setAttribute(FALLS_ATTRIBUTE, 0);
  }

  api.persistAttribute(WALL_ATTRIBUTE, WALL_INITIAL);
  api.persistAttribute(FALLS_ATTRIBUTE, 0);
  api.onObjectInteraction("Picture wall", { Search: searchPictureWall });
  api.onObjectInteraction("Gate", { Open: clickGate });
  api.onObjectInteraction("Chest", { Open: openChest });
  api.onCustomEvent("door:toggle", (request) => {
    if (!request.handled && clickGate(request)) request.handled = true;
  });
  api.onCustomEvent("interface:opened", coverPuzzle);
  api.onInterfaceActionButton(WALL_BUTTONS, wallButton);
  api.onInterfaceActionButton(GATE_BUTTONS, gateButton);
  api.onPlayerLocationChange(stepOnWalkway);
  api.onCustomEvent("player:death-bones", shoreDrops);
  api.onGroundItemPickup(takeWreckage);
  api.onCustomEvent("magic:can-telekinetic-grab", refuseWreckageTelegrab);
  api.onNpcDeathAnimation(ulfricFalls);
  api.onCustomEvent("npc-drops:roll", withoutExportedKey);
  api.onNpcDeath(({ npc, npcId, killer }) => {
    if (isSkeleton(npcId) && killer?.isPlayer?.() === true) dropKey(killer, npc);
  });

  return { ULFRIC_ID, itemOnObject, syncVarbits, reset, logout: removeUlfric };
};
