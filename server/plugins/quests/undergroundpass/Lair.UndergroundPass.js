/**
 * Underground Pass: Iban's lair (stages 6-10), as the user's capture "Underground Pass" (rev 243.1)
 * plays it from t3858 to t5761. What the capture has not got is from the OSRS Wiki (the quest's
 * transcript, "Bridge (Iban's Lair)", "Doll of Iban", "Kalrag", "Witch's cat"); anything else is
 * marked "Ours".
 *
 * - The dwarves' tunnels (3222 down, 3223 up): t4025-4044, t4221-4234, t5455-5458.
 * - The broken bridges (3254/3255): t4265-4271 (crossed), t5118-5123 (fallen). The chance is Mod Ash's
 *   (Wiki): 39% at level 1 Agility to 117% at 99, linear; a fall hits 20% of current Hitpoints plus 5 (recorded).
 * - The witch's cat (9215), the witch's door (3270) and chest (3272), Kardia busy: t4309-4424.
 * - Kardia's old journal (1494, "The Tale of Iban"): t4459-4772, indexed book 680.
 * - The demons' amulets (npc-drops:quest-item), the shadow chest (3274): t5065-5078.
 * - The brew barrel (3344) and Iban's tomb (3353/3354): t5170-5290.
 * - Kalrag's death: t5401. The dove's cage (3351): t5529-5530.
 * - The temple seen from the bridge: t5617-5641. The temple doors (3333/3334), Iban's line and his
 *   fire: t5708-5743. The doll thrown into the well (3359): t5743-5761.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const { taken } = require("../../world/Landing");
const path = require("path");

const TALE = require(path.join(__dirname, "..", "data", "underground-pass-tale-of-iban.json"));

const LOC = Object.freeze({
  TUNNEL_DOWN: 3222, // cavewalltunnel_upass_down
  TUNNEL_UP: 3223, // cavewalltunnel_upass_up
  BRIDGES: [3254, 3255], // bridgecollapsed1/2, 1x3
  WITCH_DOOR: 3270, // cavewitch_door
  WITCH_DOOR_OPEN: 3271, // witchdoor
  WITCH_CHEST: 3272, // cavewitchchest
  WITCH_CHEST_OPEN: 3368, // chestopen_inactive
  SHADOW_CHEST: 3274, // upassshutchest1
  SHADOW_CHEST_OPEN: 378, // chestopen
  BREW_BARREL: 3344, // upassdwarfbrewbarrel
  CAGE_DOVE: 3351, // upass_cage_dummy
  CAGE_EMPTY: 3352, // upass_cage_dummy_dummy
  TOMBS: [3353, 3354], // ibantomb_left/right
  FIREWALL: 3357, // iban_firewall_straight
  TEMPLE_DOORS: [3333, 3334], // upass_templedoor_closed_right/left; open = +2
  ALTAR: 3359, // cave_temple_altar (the Well of Voyage)
  WITCH_WINDOW: 3362, // Kardia's window
});

/** Content ids the lair's NPCs show while varp 161 <= 9 (their multinpc's visible variant). */
const SHOWN = Object.freeze({ CAT: 8992, WITCH: 8991, KALRAG: 8993, IBAN: 8998, SOULMAN: 8990 });

const SEQ = Object.freeze({
  IBAN_SPEECH: 617,
  LONGJUMP: 807, JUMP_DOWN: 2586, GETUP: 534, PICKUP_TABLE: 832, PICKUP_FLOOR: 827, OPEN_CHEST: 536,
  READ_BOOK: 1350, POUR: 2283, CREATE_FIRE: 733, THRONE_ATTACK: 347, STUNNED: 848,
});
const SPOT = Object.freeze({ STUNNED: 80, IBANS_BOLT: 83 });
const CATSPEAK = [4677, 6544]; // catspeak amulet, (e)

/** Tunnel ends: the loc's tile -> where the player lands (capture t4043, t4234, t5457). */
const TUNNELS = Object.freeze([
  { id: LOC.TUNNEL_DOWN, at: [2150, 4545, 1], to: [2336, 9794, 0], text: "You climb down through the tunnel." },
  { id: LOC.TUNNEL_UP, at: [2336, 9793, 0], to: [2150, 4546, 1], text: "You climb up through the tunnel." },
  { id: LOC.TUNNEL_UP, at: [2304, 9915, 0], to: [2113, 4729, 1], text: "You climb up through the tunnel." },
]);

/**
 * Where a fall from a bridge lands: from the lair's north (rsprox.com 8085242c t5093, c8df92f4 t5362 at y 4724, bc569379 t7549 at
 * y 4721) or its south (t5120; 0854cee5 t6678 and 8085242c t5187, t5300 at y 4582-4604). Ours: the line between them, at y 4700.
 */
const FALL_LANDINGS = Object.freeze({ NORTH: [2333, 9866, 0], SOUTH: [2335, 9821, 0] });
const FALL_NORTH_Y = 4700;
/** The bridge that shows the temple: its landing tile (t5617-5621). */
const TEMPLE_VIEW_LANDING = [2162, 4662, 1];
const TEMPLE_ENTRY_X = 2143; // the doors' column; the temple is west of it
const IBAN_THROWN_TO = [2482, 9607, 0]; // t5753

/** The tomb's fire (t5277), [x, y, shape, rotation] on plane 0; gone 9 ticks later (t5286). */
const FIREWALLS = Object.freeze([
  [2356, 9800, 2, 3], [2357, 9800, 0, 3], [2358, 9800, 0, 3], [2359, 9800, 2, 2],
  [2356, 9801, 0, 0], [2359, 9801, 0, 2], [2356, 9802, 0, 0], [2359, 9802, 0, 2],
  [2356, 9803, 2, 0], [2357, 9803, 0, 1], [2358, 9803, 0, 1], [2359, 9803, 2, 1],
]);

function createHandlers(api, common) {
  const { STAGE, BIT, NPC, ITEM, SOUND, FADE } = common;
  const {
    Location, Animation, Graphic, GameObject, ForceMovement, HitDamage, HitMask, Item, World,
    TaskManager, CountdownTask,
  } = api.core;
  const { openIndexedBook, getRegisteredQuests } = require("../QuestRuntime");

  const stage = common.stage;
  const at = ([x, y, z = 0]) => new Location(x, y, z);
  const sameTile = (location, [x, y, z]) =>
    location.getX() === x && location.getY() === y && location.getZ() === z;
  const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
  const wearing = (player, id) => player.getEquipment().contains(id);
  const readBook = (player) => common.hasBit(player, BIT.READ_IBAN_BOOK);
  const dollDone = (player) => common.dollElements(player) === 4;

  // ---- holds -------------------------------------------------------------------------------
  /** A messagebox the player cannot continue yet: live's held moments. */
  const { hold, release, held, cutShort, heldBox, closeFade, HELD } = common;
  /** A scene that plays under a held box. */
  const UNDER_BOX = Object.freeze({ chat: HELD });
  /** The box a scene ends with: the player is free, and busy (and its fade) stay until it closes. */
  function endingBox(player, token, text, closed = null) {
    release(player, token, true);
    common.mesbox(player, text, undefined, { busyUp: true, closed });
  }

  /** The nearest visible NPC of these ids within `range` tiles of `location`. */
  function nearestNpc(ids, location, range = 12) {
    let best = null;
    let bestDistance = Infinity;
    for (const npc of World.getNpcs()) {
      if (!npc || !ids.includes(npc.getId())) continue;
      const loc = npc.getLocation();
      if (loc.getZ() !== location.getZ()) continue;
      const distance = Math.max(Math.abs(loc.getX() - location.getX()), Math.abs(loc.getY() - location.getY()));
      if (distance <= range && distance < bestDistance) { best = npc; bestDistance = distance; }
    }
    return best;
  }

  /** A loc only this player sees, as live's loc_add_change (and back after `ticks`, if given). */
  function swapLoc(player, object, id, ticks) {
    const location = object.getLocation();
    const sender = player.getPacketSender();
    sender.sendObject(new GameObject(id, location, object.getType?.() ?? 10, object.getFace?.() ?? 0, null));
    if (ticks) common.takeBack(player, ticks, () => sender.sendObject(object));
  }

  // ---- the dwarves' tunnels ----------------------------------------------------------------
  /** t4041-4046: the box (no continue) and fade, the move two ticks on, the box again to continue. */
  function climbTunnel(player, tunnel) {
    const token = hold(player);
    heldBox(player, tunnel.text);
    common.fade(player, FADE.TO_BLACK);
    common.scene(player, [
      [2, () => common.moveTo(player, tunnel.to)],
      [3, () => {
        common.fade(player, FADE.FROM_BLACK);
        endingBox(player, token, tunnel.text, closeFade);
      }],
    ], cutShort(token), UNDER_BOX);
  }

  // ---- the broken bridges ------------------------------------------------------------------
  /**
   * The far end: 4 tiles on from the player's end along the bridge's length. South is ForceMovement's
   * direction 2: a raw client angle 0 reads as index 0 (north) when the packet is built.
   */
  function bridgeLanding(player, object) {
    const location = object.getLocation();
    const face = object.getFace?.() ?? 0;
    const p = player.getLocation();
    const alongY = face % 2 === 0; // 1x3: rotations 0/2 run north-south
    if (alongY) {
      const dir = p.getY() <= location.getY() ? 1 : -1;
      return [p.getX(), p.getY() + 4 * dir, p.getZ(), dir > 0 ? 1024 : 2];
    }
    const dir = p.getX() <= location.getX() ? 1 : -1;
    return [p.getX() + 4 * dir, p.getY(), p.getZ(), dir > 0 ? 1536 : 512];
  }

  /** Mod Ash (Wiki, Bridge (Iban's Lair)): 39% at level 1, 117% at 99, linear between. */
  function crossChance(player) {
    const level = player.getSkillManager().getCurrentLevel(api.core.Skill.AGILITY);
    return 0.39 + (0.78 * (Math.max(1, level) - 1)) / 98;
  }

  function jumpBridge(player, object) {
    if (held(player)) return;
    const [x, y, z, angle] = bridgeLanding(player, object);
    common.message(player, "You attempt to jump over the gap...");
    if (Math.random() < crossChance(player)) crossBridge(player, [x, y, z], angle);
    else fallFromBridge(player);
  }

  /** t5617: on the far tile at once, the glide over 38/67 client cycles, the jump 20 cycles in. */
  function crossBridge(player, to, angle) {
    const token = hold(player);
    const from = player.getLocation().clone();
    const glide = new ForceMovement(from, new Location(to[0] - from.getX(), to[1] - from.getY()), 38, 67, angle, SEQ.LONGJUMP);
    player.moveTo(at(to));
    player.performAnimation(new Animation(SEQ.LONGJUMP, 20));
    player.setForceMovement(glide);
    common.sound(player, SOUND.jump_no_land, 35);
    const land = () => { if (player.getForceMovement() === glide) player.setForceMovement(null); };
    const steps = [[1, land], [2, () => common.message(player, "...you manage to cross safely.")], [3, () => release(player, token)]];
    if (sameTile(at(to), TEMPLE_VIEW_LANDING) && !common.hasBit(player, BIT.SEEN_TEMPLE)) steps.push([4, () => showTemple(player)]);
    common.scene(player, steps, () => { land(); cutShort(token)(player); });
  }

  /** t5118-5123: the drop, the fade, the cavern below; the fall's damage is 20% of
   *  current Hitpoints + 5 (71 to 52, 72 to 53, 60 to 43, 58 to 42, 53 to 38 in the recordings above). */
  function fallFromBridge(player) {
    const landing = player.getLocation().getY() >= FALL_NORTH_Y ? FALL_LANDINGS.NORTH : FALL_LANDINGS.SOUTH;
    const token = hold(player);
    player.performAnimation(new Animation(SEQ.JUMP_DOWN, 15));
    common.fade(player, FADE.TO_BLACK);
    common.sound(player, SOUND.jump_no_land, 15);
    common.scene(player, [[2, () => {
      common.message(player, "...but you tumble into the darkness.");
      common.moveTo(player, landing);
    }], [3, () => {
      player.forceChat("Ouch!");
      common.hurt(player, Math.floor(player.getHitpoints() * 0.2) + 5);
      common.anim(player, SEQ.GETUP);
      common.sound(player, SOUND.fall_land);
      common.fade(player, FADE.FROM_BLACK, { close: 2 });
      release(player, token);
    }]], cutShort(token));
  }

  /** t5621-5641: the camera over the temple, the box to continue after 11 ticks. */
  function showTemple(player) {
    // Ours: with a window or another box up it waits for the next crossing.
    if (common.hasBit(player, BIT.SEEN_TEMPLE) || common.chats.covered(player) || common.chats.foreign(player, HELD)) return;
    common.setBit(player, BIT.SEEN_TEMPLE);
    const token = hold(player);
    const text = "You see a large temple in the middle of the cavern.";
    heldBox(player, text);
    const rates = { rate: 25, rate2: 15 };
    const sender = player.getPacketSender();
    sender.sendCameraMoveTo(2160, 4647, 1100, rates).sendCameraLookAt(2138, 4647, 750, rates);
    const ownsCamera = sender.watchCamera();
    common.later(player, 11, () => {
      if (ownsCamera()) sender.sendCameraReset();
      endingBox(player, token, text);
    }, () => {
      if (ownsCamera()) sender.sendCameraReset();
      cutShort(token)(player);
    }, UNDER_BOX);
  }

  // ---- the witch's cat ---------------------------------------------------------------------
  const isCat = (npcId) => npcId === NPC.CAT || npcId === SHOWN.CAT;
  const isWitch = (npcId) => npcId === NPC.WITCH || npcId === SHOWN.WITCH;

  function pickUpCat(player, npc) {
    if (stage(player) < STAGE.NILOOF) return common.mesbox(player, "You don't have any need to pick the cat up.");
    if (common.has(player, ITEM.CAT)) {
      return common.mesbox(player, "You already have a cat in your inventory. Trying to squeeze another in would just be plain cruel!");
    }
    if (common.freeSlots(player) < 1) return common.mesbox(player, "You don't have enough inventory space to hold the cat.");
    // t4309: the pick-up, the cat in the pack, the NPC gone. Ours: it is back after 50 ticks.
    common.anim(player, SEQ.PICKUP_TABLE);
    player.getInventory().add(new Item(ITEM.CAT, 1));
    common.sound(player, SOUND.pick2);
    if (npc && npc.isVisible?.() !== false) {
      npc.setVisible(false);
      TaskManager.submit(new CountdownTask({ npc, unit: "underground-pass-cat" }, 50, () => npc.setVisible(true)));
    }
  }

  /** Talk-to without a catspeak amulet (t4313); with one, the Wiki's lines are the Talk unit's. */
  function talkToCat(player, npc) {
    if (CATSPEAK.some((id) => wearing(player, id))) return false;
    npc?.forceChat("Miaoww");
    return true;
  }

  function dropCat(event) {
    if (event.itemId !== ITEM.CAT) return;
    event.handled = true;
    event.dropToGround = false;
    const { player } = event;
    player.getInventory().delete(ITEM.CAT, 1);
    common.message(player, "The cat runs off and hides.");
  }

  /** A find that ends with a box: a chatbox, a prompt or a window still up by then ends it, before anything is given. */
  const SEARCH = Object.freeze({ search: true });

  // ---- the witch's door, chest and Kardia --------------------------------------------------
  const kardiaNear = (player) => nearestNpc([NPC.WITCH], player.getLocation(), 8);
  /** Wiki transcript, "Opening the witch's door or searching window" (after Niloof). */
  function lookingForSomething(player) {
    common.chain(player, [
      { text: "Inside you hear a witch. It sounds like she's looking for something." },
      { run: () => kardiaNear(player)?.forceChat("Here kitty, kitty!") },
      { player: "That witch probably won't take kindly to me going in there. Maybe I can distract her..." },
    ]);
  }

  /**
   * Search on her window (3362): the Wiki's door-or-window lines, without the knock (the cat goes on the door).
   * Once she has her cat, the transcript's "Distracted witch", "Searching the window".
   */
  function witchWindow(player) {
    if (stage(player) < STAGE.NILOOF) {
      common.mesbox(player, "Inside you hear a witch. She sounds angry.");
      kardiaNear(player)?.forceChat("Blast them dwarves! We need to deal with them!");
    } else if (common.hasBit(player, BIT.GAVECAT)) {
      common.message(player, "The witch is busy with her cat...");
    } else {
      lookingForSomething(player);
    }
  }

  /** Doors asks first (door:toggle): the knock with the cat, and the refusals; once she has her cat, its gate lets the player by. */
  function witchDoor(player, clicked) {
    const kardia = () => nearestNpc([NPC.WITCH], player.getLocation(), 8);
    if (stage(player) < STAGE.NILOOF) {
      common.mesbox(player, "Inside you hear a witch. She sounds angry.");
      kardia()?.forceChat("Blast them dwarves! We need to deal with them!");
      return true;
    }
    if (common.hasBit(player, BIT.GAVECAT)) {
      // t4405 (going in) and t4450 (coming out); the door itself is Doors.plugin.js's pass-through gate.
      const inside = player.getLocation().getX() < 2158;
      common.message(player, "You open the door...");
      if (inside) common.message(player, "...the witch is busy talking to her cat.");
      else common.later(player, 1, () => common.message(player, "...the witch is busy talking to her cat."));
      return false;
    }
    if (!common.has(player, ITEM.CAT)) {
      lookingForSomething(player);
      return true;
    }
    // t4374-4380: the cat put down and the knock; she takes it five ticks on.
    const token = hold(player), slot = common.slotOf(player, ITEM.CAT, clicked);
    heldBox(player, "You place the cat on the floor and then knock on the door...");
    common.anim(player, SEQ.PICKUP_FLOOR);
    common.scene(player, [[5, () => {
      if (!common.takeFrom(player, slot, ITEM.CAT)) return cutShort(token)(player);
      common.setBit(player, BIT.GAVECAT);
    }], [6, () => {
      if (common.hasBit(player, BIT.GAVECAT)) endingBox(player, token, "...the witch takes the cat inside while you hide around the corner.");
    }]], cutShort(token), UNDER_BOX);
    return true;
  }

  /** t4413-4417 (the first search, 4 free slots); the Wiki's variants for a dropped doll or book. */
  function witchChest(player, object) {
    const now = stage(player);
    if (now >= STAGE.DOLL) return false;
    if (now < STAGE.CHEST) {
      if (common.freeSlots(player) < 4) {
        common.doubleBox(player, [ITEM.OLD_JOURNAL, ITEM.DOLL],
          "You search the chest and find a doll, a book and some potions. However, you don't have enough room to take them.");
        return true;
      }
      openChest(player, object, () => {
        common.advance(player, STAGE.CHEST);
        for (const id of [ITEM.DOLL, ITEM.OLD_JOURNAL, ITEM.SUPER_ATTACK_3, ITEM.RESTORE_3]) player.getInventory().add(new Item(id, 1));
        common.doubleBox(player, [ITEM.OLD_JOURNAL, ITEM.DOLL], "You search the chest and find a doll, a book and some potions.");
      });
      return true;
    }
    const doll = !common.has(player, ITEM.DOLL);
    const book = !common.has(player, ITEM.OLD_JOURNAL);
    // Ours: with both still held the Wiki has no line; the chest opens as any other.
    if (!doll && !book) return false;
    const free = common.freeSlots(player);
    if (free < 1) {
      common.doubleBox(player, [ITEM.OLD_JOURNAL, ITEM.DOLL],
        "You search the chest and find a doll and a book. However, you don't have enough room to take them.");
      return true;
    }
    openChest(player, object, () => {
      const give = (id) => player.getInventory().add(new Item(id, 1));
      if (doll && book && free < 2) {
        give(ITEM.DOLL);
        common.itemBox(player, ITEM.DOLL, "You search the chest and find a doll. The chest also contains a book but you don't have enough room to take it.");
      } else if (doll && book) {
        give(ITEM.DOLL);
        give(ITEM.OLD_JOURNAL);
        common.doubleBox(player, [ITEM.OLD_JOURNAL, ITEM.DOLL], "You search the chest and find a doll and a book.");
      } else if (doll) {
        give(ITEM.DOLL);
        common.itemBox(player, ITEM.DOLL, "You search the chest and find a doll.");
      } else {
        give(ITEM.OLD_JOURNAL);
        common.itemBox(player, ITEM.OLD_JOURNAL, "You search the chest and find a book.");
      }
    });
    return true;
  }

  /** The lid up (t4416), the find a tick later, the chest shut again 19 ticks on (t4436). */
  function openChest(player, object, find) {
    common.anim(player, SEQ.OPEN_CHEST);
    common.sound(player, SOUND.chest_open);
    common.later(player, 1, () => {
      if (object) swapLoc(player, object, LOC.WITCH_CHEST_OPEN, 19);
      find();
    }, undefined, SEARCH);
  }

  // ---- the old journal and the doll --------------------------------------------------------
  function spreadOf(title) {
    const heading = `<u>${title}</u>`;
    return TALE.spreads.findIndex(([left, right]) => left[0] === heading || right[0] === heading);
  }

  /** t4459: the read bit, the reading pose and the indexed book. */
  function readJournal(player) {
    common.setBit(player, BIT.READ_IBAN_BOOK);
    common.anim(player, SEQ.READ_BOOK);
    openIndexedBook(player, { title: TALE.title, spreads: TALE.spreads, spreadOf }, () => common.anim(player, -1));
  }

  /** In the pack or the bank (a found element the player hasn't put on the doll yet). */
  const owns = (player, id) => common.has(player, id)
    || (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(id) ?? 0) > 0);

  /**
   * An element found without the doll, used on it (Wiki transcript, "Smearing the doll"; Wiki: Iban's shadow, the
   * quest page's Changes). Main's plugin did the same.
   */
  const SMEARS = new Map([
    [ITEM.ASHES, [BIT.ASHES, "You smear the ashes onto the doll."]],
    [ITEM.DOVE, [BIT.DOVE, "You smear the remains of the dove onto the doll."]],
    [ITEM.SHADOW, [BIT.SHADOW, "You pour the strange liquid over the doll."]],
  ]);
  function smearOnDoll(event) {
    const pair = [event.usedItemId, event.usedWithItemId], slots = [event.usedItemSlot, event.usedWithItemSlot];
    if (!pair.includes(ITEM.DOLL)) return;
    const element = pair.find((id) => SMEARS.has(id));
    if (element === undefined) return;
    event.handled = true;
    const { player } = event;
    const [bit, line] = SMEARS.get(element);
    if (common.hasBit(player, bit)) return player.sendMessage("Nothing interesting happens.");
    if (!common.takeFrom(player, common.slotOf(player, element, slots[pair.indexOf(element)]), element)) return;
    common.setBit(player, bit);
    common.message(player, line);
  }

  /** Wiki (Doll of Iban): what has been put on the doll. */
  function searchDoll(player) {
    common.message(player, "You carefully search the doll...");
    if (common.hasBit(player, BIT.VENOM)) common.message(player, "Blood has been smeared onto the doll.");
    if (common.hasBit(player, BIT.DOVE)) common.message(player, "Crushed bones have been spread onto the doll.");
    if (common.hasBit(player, BIT.ASHES)) common.message(player, "Burnt ash has been smeared onto the doll.");
    if (common.hasBit(player, BIT.SHADOW)) common.message(player, "A dark liquid has been smeared onto the doll.");
  }

  // ---- the shadow chest --------------------------------------------------------------------
  /** t5068-5078: the amulets go, the chest opens, the shadow goes on the doll. */
  function shadowChest(player, object) {
    const amulets = ITEM.AMULETS.every((id) => common.has(player, id));
    if (common.hasBit(player, BIT.SHADOW) || owns(player, ITEM.SHADOW)) {
      common.message(player, "The three amulets glow red so you place them on the chest.");
      common.message(player, "The chest opens but it contains nothing.");
      return;
    }
    if (!amulets) return common.message(player, "You attempt to open the chest but it's magically sealed.");
    if (!common.has(player, ITEM.DOLL)) {
      // Wiki (Iban's shadow): "Dropping the doll before opening the chest will yield the item." The amulets'
      // three slots hold it. Transcript: the line and the box.
      common.message(player, "The three amulets glow red so you place them on the chest.");
      for (const id of ITEM.AMULETS) player.getInventory().delete(id, 1);
      player.getInventory().add(new Item(ITEM.SHADOW, 1));
      common.later(player, 1, () => {
        if (object) swapLoc(player, object, LOC.SHADOW_CHEST_OPEN, 9);
        common.sound(player, SOUND.chest_open);
      });
      common.later(player, 2, () => common.itemBox(player, ITEM.SHADOW, "The chest opens and inside you find a strange dark liquid."));
      return;
    }
    common.message(player, "The three amulets glow red so you place them on the chest.");
    for (const id of ITEM.AMULETS) player.getInventory().delete(id, 1);
    // The shadow is the amulets' price: set with them, so a logout before the box keeps it (sweep: split commit).
    common.setBit(player, BIT.SHADOW);
    common.later(player, 1, () => {
      if (object) swapLoc(player, object, LOC.SHADOW_CHEST_OPEN, 9);
      common.sound(player, SOUND.chest_open);
    });
    common.later(player, 2, () => {
      common.itemBox(player, ITEM.SHADOW, "The chest opens and inside you find a strange dark liquid. You pour it over the doll.");
    });
  }

  /** The demons' amulets drop while the quest is under way (Wiki: quest items). */
  function amuletDrop(request) {
    if (!ITEM.AMULETS.includes(request.itemId)) return;
    const now = stage(request.player);
    request.allowed = now >= STAGE.STARTED && now < STAGE.COMPLETE;
  }

  // ---- the brew barrel and Iban's tomb -----------------------------------------------------
  /** t5170-5171. */
  function brewBarrel(player, clicked) {
    if (!common.has(player, ITEM.BUCKET)) {
      return common.message(player, "The barrel is filled with dwarf brew. You don't have anything suitable to hold any in.");
    }
    const slot = common.slotOf(player, ITEM.BUCKET, clicked);
    common.later(player, 1, () => {
      if (!common.replaceInSlot(player, ITEM.BUCKET, ITEM.DWARF_BREW, 1, slot)) return;
      common.sound(player, SOUND.liquid);
      common.itemBox(player, ITEM.DWARF_BREW, "You fill a bucket with dwarf brew.");
    }, undefined, SEARCH);
  }

  /**
   * Search (Wiki: "Attempting to open Iban's Tomb"; after the ashes, the lid alone). Before the fire a claw hits
   * for 10 (Wiki: Tomb (Iban); Underground Pass, "a yellow claw will hit you for 10 damage"). Ours: the hit lands
   * with the lines, with no claw graphic.
   */
  function searchTomb(player) {
    // Wiki: light it "either by using it on the tomb or via the search option" once the brew is poured.
    if (!common.hasBit(player, BIT.ASHES) && common.hasBit(player, BIT.BREW_TOMB) && common.has(player, ITEM.TINDERBOX)
      && lightTomb(player)) return;
    // Transcript, "Searching the tomb while already having Iban's ashes".
    // Wiki (Tomb (Iban)): ashes in the inventory count, banked ones don't.
    if (!common.hasBit(player, BIT.ASHES) && common.has(player, ITEM.ASHES)) return common.message(player, "You have already obtained the flesh of Iban.");
    common.message(player, "You try to open the lid of the tomb but it refuses to open.");
    if (common.hasBit(player, BIT.ASHES)) return;
    common.message(player, "You hear a strange noise from below.");
    player.forceChat("Aaarrgghhh"); // the transcript's overhead (its spelling, marked {{sic}})
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(10, HitMask.RED)]);
  }

  /** t5263-5265. */
  function brewOnTomb(player, clicked) {
    if (!readBook(player)) return common.message(player, "You have no reason to do that."); // {{mes}}
    if (common.hasBit(player, BIT.BREW_TOMB)) return common.message(player, "You have already poured brew over the tomb.");
    if (!common.replaceInSlot(player, ITEM.DWARF_BREW, ITEM.BUCKET, 1, common.slotOf(player, ITEM.DWARF_BREW, clicked))) return;
    common.message(player, "You pour the brew over the tomb.");
    common.setBit(player, BIT.BREW_TOMB);
    common.anim(player, SEQ.POUR);
    common.sound(player, SOUND.castlewars_putout);
  }

  /** t5274-5286: the fire, the ring of flames, the ashes on the doll. False leaves it to the default. */
  function lightTomb(player) {
    if (common.hasBit(player, BIT.ASHES) || common.has(player, ITEM.ASHES)) {
      common.message(player, "You have already obtained the flesh of Iban.");
      return true;
    }
    // Ours: unpoured, the tinderbox does nothing.
    if (!common.hasBit(player, BIT.BREW_TOMB)) return false;
    // Without the doll the ashes are taken instead (Wiki: the quest page, "unless the doll had been dropped").
    const doll = common.has(player, ITEM.DOLL);
    const token = hold(player);
    common.anim(player, SEQ.CREATE_FIRE);
    const sender = player.getPacketSender();
    const walls = FIREWALLS.map(([x, y, shape, face]) => new GameObject(LOC.FIREWALL, new Location(x, y, 0), shape, face, null));
    common.scene(player, [[3, () => {
      common.message(player, "You light the tomb and it bursts into flames.");
      common.anim(player, -1);
      common.sound(player, SOUND.bigfire);
      for (const wall of walls) sender.sendObject(wall);
    }], [7, () => {
      release(player, token);
      if (doll && common.has(player, ITEM.DOLL)) {
        common.setBit(player, BIT.ASHES);
        common.itemBox(player, ITEM.ASHES, "You search the remains of the tomb and find the ashes of Iban's corpse. You smear them over the doll.");
      } else if (common.freeSlots(player) > 0) {
        player.getInventory().add(new Item(ITEM.ASHES, 1));
        common.itemBox(player, ITEM.ASHES, "You search the remains of the tomb and find the ashes of Iban's corpse.");
      } else {
        common.itemBox(player, ITEM.ASHES, "You search the remains of the tomb and find the ashes of Iban's corpse but you don't have enough room to take them.");
      }
    }]], cutShort(token));
    common.takeBack(player, 12, () => { for (const wall of walls) sender.sendObjectRemoval(wall); });
    return true;
  }

  // ---- Kalrag ------------------------------------------------------------------------------
  /** t5401, and the Wiki's lines before the book and without the doll. */
  function kalragDied(event) {
    if (event.npcId !== NPC.KALRAG && event.npcId !== SHOWN.KALRAG) return;
    const player = event.killer ?? event.lastDamager;
    if (!player || typeof player.sendMessage !== "function") return;
    common.message(player, "Kalrag slumps to the floor...");
    if (!readBook(player) || common.hasBit(player, BIT.VENOM)) return;
    common.message(player, "...poisonous blood flows from the corpse over the soil.");
    if (!common.has(player, ITEM.DOLL)) {
      common.message(player, "But it seeps away into the earth. You can't collect it without the doll.");
      return;
    }
    common.message(player, "You smear the doll of Iban in the poisoned blood.");
    common.setBit(player, BIT.VENOM);
    common.sound(player, SOUND.kilrag_death);
  }

  // ---- the soulless cages ------------------------------------------------------------------
  /**
   * t5530 (the dove, gauntlets worn); the Wiki's empty cages and the bite without the gauntlets, 10 Hitpoints (Wiki:
   * Iban's dove, "Searching the cages without wearing the gloves will result in losing 10 hitpoints"). Once Iban is
   * dead the cages are empty (cache: the half-soulless 9213 shows nothing from varp 161 = 10): the transcript's
   * "Searching empty cages" line alone. A full pack finds the dove and can't take it, gauntlets or not (transcript).
   */
  function searchCage(player, object) {
    if (stage(player) >= STAGE.DOLL) {
      common.later(player, 1, () => common.message(player, "You search through the bottom of the cage but find nothing."));
      return;
    }
    const dove = object.getId() === LOC.CAGE_DOVE && !common.hasBit(player, BIT.DOVE) && !owns(player, ITEM.DOVE)
      && readBook(player);
    const doll = common.has(player, ITEM.DOLL);
    const protectedArm = wearing(player, ITEM.GAUNTLETS);
    const soulless = nearestNpc([NPC.SOULMAN], object.getLocation(), 2);
    common.later(player, 1, () => {
      if (dove && !doll && common.freeSlots(player) <= 0) {
        common.message(player, "You search the cage and find Iban's dove but you don't have enough room to take it.");
      } else if (dove && protectedArm && doll) {
        common.setBit(player, BIT.DOVE);
        common.message(player, "You search the cage and find Iban's dove. You smear the remains over the doll.");
      } else if (dove && protectedArm && common.freeSlots(player) > 0) {
        // Without the doll the dove is taken (Wiki transcript, "Searching the cage with the dove").
        player.getInventory().add(new Item(ITEM.DOVE, 1));
        common.message(player, "You search through the bottom of the cage and find Iban's dove.");
      } else {
        common.message(player, "You search through the bottom of the cage but find nothing.");
      }
      if (protectedArm) {
        common.message(player, "The soulless being bites into your arm but Klank's gauntlets protect you.");
      } else {
        common.message(player, "The soulless being bites into your arm.");
        player.forceChat("Aaarrgghh!");
        player.getCombat().getHitQueue().addPendingDamage([new HitDamage(10, HitMask.RED).markAttack()]);
      }
      soulless?.forceChat("Kuluf Ali Monopiate!");
    });
  }

  // ---- the temple --------------------------------------------------------------------------
  const robed = (player) => wearing(player, ITEM.ZAMORAK_TOP) && wearing(player, ITEM.ZAMORAK_BOTTOM);

  /** Players stepping through the doorway: whether they had the (saved) clipping flag before. */
  const IGNORE_CLIPPING = "movement:ignore-clipping"; // MovementQueue.IGNORE_CLIPPING_FLAG
  const steppingThrough = new WeakMap();
  function endStep(player) {
    if (!steppingThrough.has(player)) return;
    if (!steppingThrough.get(player)) player.removeFlag?.(IGNORE_CLIPPING);
    steppingThrough.delete(player);
  }

  /**
   * Moves the player a tile or two through the doorway, clipping aside, as live's walk does. The flag is a
   * saved one, so it is taken back on logout too (as Darkness of Hallowvale's stepAcross does).
   */
  function stepThrough(player, to) {
    const queue = player.getMovementQueue();
    endStep(player);
    steppingThrough.set(player, player.hasFlag?.(IGNORE_CLIPPING) === true);
    player.setFlag?.(IGNORE_CLIPPING, true);
    queue.reset();
    queue.addSteps(at(to));
    common.takeBack(player, 3, () => endStep(player));
  }

  const regicideStage = (player) => getRegisteredQuests().find((entry) => entry.key === "regicide")?.getStage(player) ?? 0;

  /**
   * t5708-5743, and the Wiki's refusals. Leaving always works: the Well of Voyage (4005) lands inside. Once Iban is
   * dead the doors stay shut until Regicide has begun, and from then on open without the robes or the doll (Wiki:
   * Iban's Temple); Iban speaks only on the first entry (Wiki: Underground Pass, Changes, 25 July 2019).
   */
  /**
   * Once Regicide is under way the doors lead to the temple's Well of Voyage copy: a fade, the entry line, the player
   * at (2014,4712,1) beside Koftik and the well, then the second line and the fade back (Regicide capture t974-t979).
   * That copy's own doors (x 2015) lead back out the same way (Ours: unrecorded, mirrored).
   */
  const WELL_TEMPLE_DOOR_X = 2015;
  const WELL_TEMPLE_OFFSET = [-129, 64];
  function wellTempleDoor(player, object, leaving) {
    const location = object.getLocation();
    const [dx, dy] = WELL_TEMPLE_OFFSET;
    const to = leaving ? [TEMPLE_ENTRY_X + 1, location.getY() - dy, 1] : [TEMPLE_ENTRY_X + dx, location.getY() + dy, 1];
    // Regicide t976-t978: the sound with the fade, the open door with the message, the move a tick on.
    const token = hold(player, { quiet: true });
    common.sound(player, SOUND.bigdoor_open);
    common.fade(player, [0, 255, 0, 0, 50]);
    common.scene(player, [[1, () => {
      common.busy(player, true); // rsprox.com 8085242c t2100-2105
      common.message(player, "You pull open the large doors...");
      swapLoc(player, object, object.getId() + 2, 3);
    }], [2, () => common.moveTo(player, to)], [3, () => {
      common.message(player, leaving ? "...and walk out of the temple" : "...and enter the temple.");
      common.fade(player, [0, 0, 0, 255, 50], { close: 2 });
      release(player, token);
    }]], cutShort(token));
  }

  function templeDoor(player, object) {
    const location = object.getLocation();
    if (location.getX() === WELL_TEMPLE_DOOR_X) return wellTempleDoor(player, object, true);
    const inside = player.getLocation().getX() < TEMPLE_ENTRY_X;
    const open = () => {
      swapLoc(player, object, object.getId() + 2, 3);
      common.sound(player, SOUND.bigdoor_open);
    };
    const indoors = [TEMPLE_ENTRY_X - 1, location.getY(), location.getZ()];
    const walkIn = () => {
      common.message(player, "You pull open the large doors...");
      open();
      stepThrough(player, indoors);
      common.later(player, 1, () => common.message(player, "...and enter the temple."));
    };
    if (inside) {
      common.message(player, "You pull open the large doors...");
      open();
      stepThrough(player, [TEMPLE_ENTRY_X + 1, location.getY(), location.getZ()]);
      common.later(player, 1, () => common.message(player, "...and walk out of the temple"));
      return;
    }
    if (stage(player) >= STAGE.DOLL) {
      if (stage(player) < STAGE.COMPLETE || regicideStage(player) <= 0) return common.message(player, "The door refuses to open.");
      if (regicideStage(player) >= 2) return wellTempleDoor(player, object, false);
      return walkIn(); // Ours: the entry's two lines, as before the quest's end
    }
    if (!readBook(player)) return common.message(player, "You have no reason to go in there.");
    if (!dollDone(player) || !common.has(player, ITEM.DOLL)) {
      return common.message(player, "You should wait until you have the finished doll before going in there.");
    }
    if (!robed(player)) return common.message(player, "The door refuses to open. Only followers of Zamorak may enter.");
    if (stage(player) >= STAGE.TEMPLE) return walkIn();
    common.message(player, "You pull open the large doors...");
    open();
    stepThrough(player, indoors);
    common.later(player, 1, () => {
      common.message(player, "...and enter the temple.");
      common.advance(player, STAGE.TEMPLE);
      ibanSpeaks(player, indoors);
    });
  }

  /**
   * t5709-5733: Iban's line (no continue) for 24 ticks while the player is held, on the first entry only; his
   * rounds of bolts (templeTick) start as the hold ends, the first with the recording's shout (t5735).
   */
  function ibanSpeaks(player, inside) {
    // Held once the step through the doorway is taken (a held player's queued steps wait). A click in
    // the step's first ticks cancels it; the player is then put on the tile it was taking them to
    // (t5709: inside the doors), so stage 9 never leaves them outside or on the doors' tile, unblasted.
    let token = null, mount;
    let over = false;
    // The speech's end: by its timer (t5733), or early by the doll used on the well (Wiki: "You can use the doll on
    // the well while in dialogue. It's possible to reach the well before being attacked"; Ours: the timing).
    const finish = () => {
      if (over) return;
      over = true;
      speaking.delete(player);
      common.chats.close(player, HELD, mount);
      if (token) release(player, token);
      rounds.set(player, { wait: ROUND.AFTER_SPEECH, t: -1, shout: "I'll swallow your soul!", doorY: inside?.[1] });
    };
    speaking.set(player, finish);
    common.scene(player, [[2, () => {
      if (over) return;
      token = hold(player, { clicks: false }); // an item's option closes the line, as live
      if (inside && player.getLocation().getX() >= TEMPLE_ENTRY_X) common.moveTo(player, inside);
    }], [24, finish]], finish);
    player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(new api.core.ActionDialogue(0, {
      execute: () => {
        player.getPacketSender().withChatboxOwner(HELD, () => new api.core.NpcDialogue(0, NPC.IBAN,
          "The doll? You mean to destroy Iban? No! I am the son of Zamorak! I can't die! And you... You are his slave now! Even if you kill me you will hear his calls forever! You have already fallen!",
          "Iban", SEQ.IBAN_SPEECH).sendHeld(player));
        mount = common.chats.mount(player);
      },
    }, true)), HELD);
    // No round until the speech's hold ends (t5733); its shout is then the recording's (t5735), and later
    // rounds take the transcript's random six.
    rounds.set(player, { wait: Infinity, t: -1, doorY: inside?.[1] });
  }
  /** Players in Iban's speech: the function that ends it. */
  const speaking = new WeakMap();
  // The doll used on the well (the route event carries the used item) ends the speech as the walk starts; the use
  // itself then reaches dollIntoWell. Any other item, or a click, leaves the player held.
  function objectRoute(event) {
    if (event.objectId !== LOC.ALTAR || event.itemId !== ITEM.DOLL) return;
    speaking.get(event.player)?.();
  }
  // Live holds the player from the tick the line opens (busy, t5709); here the step through the doors finishes first.
  // A click on the world in between is dropped, so it can't close the line. The doll on the well still ends the speech
  // once the player is inside the doors, and an inventory click still closes the line, as during the hold.
  function worldInput(event) {
    const { player, packet } = event;
    if (!speaking.has(player) || held(player)) return;
    if (packet.type === "inventory_action" || packet.type === "widget_target" || packet.target?.kind === "inventory") return;
    const usedOn = packet.type === "item_on_object" ? packet.objectId : packet.target?.kind === "loc" ? packet.target.id : null;
    if (packet.itemId === ITEM.DOLL && usedOn === LOC.ALTAR && player.getLocation().getX() < TEMPLE_ENTRY_X) return;
    event.handled = true;
  }

  // ---- Iban's attack ----------------------------------------------------------------------------------
  /**
   * While a stage 9 player is in the temple Iban attacks in rounds (Wiki: Underground Pass, Changes, 25 July 2019:
   * "now only attacks when there is someone inside"; the walkthrough's "before he launches his next volley").
   * A round, as the one recorded (t5733-5743): two ticks after the player is free, a shout and throne_attack; then
   * seven ticks of bolts, five or six a tick on random tiles of x 2137-2142, y 4643-4653, plus one on the player's
   * own tile on the first and third (t5737, t5739). A bolt on the player's tile hits 5-8 (Wiki: "around 5 to 8
   * damage each"; the recording has 8 twice) and puts them on the tile inside the doors (Wiki: the spikes "stun
   * you and teleport you back to the entrance"; the recording moves the player a tile north, then two west).
   * Ours: the round's length past the throw (the one recorded ends with it) and the gap between rounds.
   */
  // AFTER_SPEECH: the speech ends in a task and templeTick runs later that tick, counting it, so 3 puts the shout two
  // ticks after the release (t5733 -> t5735) and the first bolts at four (t5737).
  const ROUND = Object.freeze({ FIRST_WAIT: 2, AFTER_SPEECH: 3, SHOUT_TO_BOLTS: 2, BOLT_TICKS: 7, GAP: 10, AIMED: [0, 2] });
  const BOLT_AREA = Object.freeze({ x: [2137, 2142], y: [4643, 4653] });
  const TEMPLE_Z = 1;
  const SHOUTS = Object.freeze(["I am the great Iban, I cannot die!", "You will die, frail mortal!", "Fool!",
    "I'll swallow your soul!", "You belong in the slave pits!", "Begone from my temple!"]);
  const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const rounds = new WeakMap();

  /** Ours: the temple floor west of the doors (the well at 2136, the doors' column 2143). */
  function inTemple(player) {
    const p = player.getLocation();
    return p.getZ() === TEMPLE_Z && p.getX() >= 2125 && p.getX() < TEMPLE_ENTRY_X && p.getY() >= 4635 && p.getY() <= 4660;
  }

  function boltHits(player, doorY) {
    common.gfx(player, SPOT.STUNNED, 124);
    common.anim(player, SEQ.STUNNED);
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(randomInt(5, 8), HitMask.RED).markAttack()]);
    common.sound(player, SOUND.human_hit_4, 20);
    common.sound(player, SOUND.firewave_hit);
    common.moveTo(player, [TEMPLE_ENTRY_X - 1, doorY ?? 4648, TEMPLE_Z]);
  }

  function templeTick(player) {
    if (stage(player) !== STAGE.TEMPLE || !inTemple(player)) { rounds.delete(player); return; }
    // No bolt on a dying player: a second hit's stun would replace the death animation.
    if (throwing.has(player) || held(player) || (player.getHitpointsAfterPendingDamage?.() ?? player.getHitpoints()) <= 0) return;
    let round = rounds.get(player);
    if (!round) rounds.set(player, round = { wait: ROUND.FIRST_WAIT, t: -1 });
    if (round.t < 0) {
      if (--round.wait > 0) return;
      round.t = 0;
    }
    const t = round.t++;
    if (t === 0) {
      const iban = nearestNpc([NPC.IBAN], player.getLocation(), 20);
      iban?.forceChat(round.shout ?? SHOUTS[randomInt(0, SHOUTS.length - 1)]);
      if (iban) common.anim(iban, SEQ.THRONE_ATTACK);
      round.shout = null;
      return;
    }
    const bolt = t - ROUND.SHOUT_TO_BOLTS;
    if (bolt < 0) return;
    if (bolt >= ROUND.BOLT_TICKS) { round.t = -1; round.wait = ROUND.GAP; return; }
    const p = player.getLocation();
    const tiles = Array.from({ length: randomInt(5, 6) }, () => [randomInt(...BOLT_AREA.x), randomInt(...BOLT_AREA.y)]);
    if (ROUND.AIMED.includes(bolt)) tiles.push([p.getX(), p.getY()]);
    const sender = player.getPacketSender();
    for (const [x, y] of tiles) sender.sendGraphic(new Graphic(SPOT.IBANS_BOLT), new Location(x, y, TEMPLE_Z));
    if (tiles.some(([x, y]) => x === p.getX() && y === p.getY())) boltHits(player, round.doorY);
  }

  /** Players mid-throw, with what settles the ending if they log out before the landing. */
  const throwing = new WeakMap();

  /** t5743-5761: the doll into the well, the temple falls, the player thrown below with the staff. */
  function dollIntoWell(player, clicked) {
    if (stage(player) >= STAGE.DOLL) return common.message(player, "Iban is already dead...");
    if (!dollDone(player)) return common.message(player, "The doll is still incomplete.");
    if (held(player)) return;
    if (!common.takeFrom(player, common.slotOf(player, ITEM.DOLL, clicked), ITEM.DOLL)) return;
    const token = hold(player);
    const iban = nearestNpc([NPC.IBAN], player.getLocation(), 15);
    heldBox(player, "You throw the doll of Iban into the pit.");
    // The reward precedes the move by a tick. Wait for the final tile before dropping overflow.
    let overflow;
    const dropStaff = () => {
      if (!overflow) return;
      api.getItemOnGroundManager().registerLocation(player, overflow, player.getLocation().clone());
      overflow = null;
    };
    const ending = () => {
      if (stage(player) >= STAGE.DOLL) return;
      common.advance(player, STAGE.DOLL);
      common.koftik(player, { end: 0, temple: 1, outside: 0 });
      const staff = new Item(ITEM.STAFF, 1);
      if (common.freeSlots(player) > 0) player.getInventory().add(staff);
      else overflow = staff;
    };
    const sender = player.getPacketSender();
    let ownsCamera;
    const releaseCamera = () => {
      if (ownsCamera?.()) sender.sendCameraReset();
      ownsCamera = null;
    };
    // The doll is gone at the throw, so a logout before the landing finishes the ending where it saves.
    const settle = common.scene(player, [
      [1, () => iban?.forceChat("What's happening? It's dark here... so dark!")],
      [4, () => {
        if (!CameraShake.allowed(sender, "atmospheric")) return;
        CameraShake.send(sender, "atmospheric", 0, 8, 0, 0);
        ownsCamera = sender.watchCamera();
      }],
      [5, () => heldBox(player, "A huge roar comes from the well as the temple starts to collapse.")],
      [6, () => {
        iban?.forceChat("Noooooooo!");
        common.fade(player, FADE.TO_BLACK);
      }],
      [8, () => common.minimap(player, true)],
      [9, ending],
      [10, () => {
        heldBox(player, "You're thrown from the temple platform and down into the depths...");
        common.moveTo(player, IBAN_THROWN_TO);
        dropStaff();
        releaseCamera();
      }],
      [15, () => {
        throwing.delete(player);
        common.minimap(player, false);
        common.anim(player, SEQ.GETUP);
        common.sound(player, SOUND.fall_land);
        common.fade(player, FADE.FROM_BLACK);
        endingBox(player, token, "You land in a cave. Iban's staff lands next to you. You pick it up.", closeFade);
      }],
    ], () => {
      // The doll is in the pit: Iban's end stands wherever the player is now, and nothing moves them.
      ending();
      // A teleport's cast or a death has yet to move them: the staff waits for where that leaves them, or for a logout.
      if (overflow && taken(player) && throwing.has(player)) {
        throwing.set(player, () => { throwing.delete(player); dropStaff(); });
        const landed = () => (taken(player) ? common.takeBack(player, 1, landed) : throwing.get(player)?.());
        common.takeBack(player, 1, landed);
      } else if (throwing.delete(player)) dropStaff();
      common.minimap(player, false);
      releaseCamera();
      cutShort(token)(player);
    }, UNDER_BOX);
    throwing.set(player, () => {
      // On logout or shutdown, settle runs the cancellation callback before the possible move.
      throwing.delete(player);
      if (settle() && !player.getLocation().equals(at(IBAN_THROWN_TO))) common.moveTo(player, IBAN_THROWN_TO);
      dropStaff();
    });
  }

  // ---- routing -----------------------------------------------------------------------------
  function objectClicked(event) {
    const { player, object, objectId, clickType } = event;
    if (!player || !object || clickType !== 1) return;
    const location = object.getLocation();
    const claim = () => { event.handled = true; };
    if (objectId === LOC.TUNNEL_DOWN || objectId === LOC.TUNNEL_UP) {
      const tunnel = TUNNELS.find((t) => t.id === objectId && sameTile(location, t.at));
      if (tunnel) { claim(); climbTunnel(player, tunnel); }
      return;
    }
    if (LOC.BRIDGES.includes(objectId)) { claim(); jumpBridge(player, object); return; }
    if (objectId === LOC.WITCH_CHEST) { if (witchChest(player, object)) claim(); return; }
    if (objectId === LOC.SHADOW_CHEST) { claim(); shadowChest(player, object); return; }
    if (objectId === LOC.BREW_BARREL) { claim(); brewBarrel(player); return; }
    if (LOC.TOMBS.includes(objectId)) { claim(); searchTomb(player); return; }
    if (objectId === LOC.CAGE_DOVE || objectId === LOC.CAGE_EMPTY) { claim(); searchCage(player, object); return; }
    if (LOC.TEMPLE_DOORS.includes(objectId)) { claim(); templeDoor(player, object); return; }
    if (objectId === LOC.WITCH_WINDOW) { claim(); witchWindow(player); return; }
    if (objectId === LOC.ALTAR && !common.has(player, ITEM.DOLL) && stage(player) < STAGE.DOLL) {
      // Wiki transcript, "The Well of Voyage": without the doll of Iban ({{tbox}}); not once Iban is dead.
      claim();
      common.mesbox(player, "The Well of Voyage has been corrupted by Iban.");
    }
  }

  function itemOnObject(event) {
    const { player, objectId, itemId, itemSlot } = event;
    if (LOC.TOMBS.includes(objectId) && itemId === ITEM.DWARF_BREW) {
      event.handled = true;
      brewOnTomb(player, itemSlot);
    } else if (LOC.TOMBS.includes(objectId) && itemId === ITEM.TINDERBOX) {
      if (lightTomb(player)) event.handled = true;
    } else if (objectId === LOC.BREW_BARREL && itemId === ITEM.BUCKET) {
      // Quest Helper's step uses the bucket on the barrel; it fills as Search does (t5170-5171).
      event.handled = true;
      brewBarrel(player, itemSlot);
    } else if (objectId === LOC.WITCH_DOOR && itemId === ITEM.CAT) {
      // The Wiki's quick guide and Quest Helper use the cat on the door; it plays Open's knock with the cat.
      event.handled = true;
      // Wiki (Witch's cat): another cat used on the door once she has hers.
      if (common.hasBit(player, BIT.GAVECAT)) common.message(player, "The witch is busy playing with her other cat...");
      else witchDoor(player, itemSlot);
    } else if (objectId === LOC.ALTAR && itemId === ITEM.DOLL) {
      event.handled = true;
      dollIntoWell(player, itemSlot);
    }
  }

  function npcClicked(event) {
    const { player, npc, npcId, clickType } = event;
    if (isCat(npcId) && clickType === 1) { event.handled = true; pickUpCat(player, npc); return; }
    if (isCat(npcId) && clickType === 3) { if (talkToCat(player, npc)) event.handled = true; return; }
    if (isWitch(npcId) && clickType === 1 && common.hasBit(player, BIT.GAVECAT) && stage(player) < STAGE.DOLL) {
      event.handled = true;
      common.mesbox(player, "Kardia is busy talking to her cat.");
    }
  }

  function itemAction(event) {
    const option = String(event.option ?? "").toLowerCase();
    // Held in Iban's speech (or a fall), an item's option closes the box and does nothing else, as live
    // (server/docs/dialogue-click-close.md, "Held boxes").
    if ([ITEM.OLD_JOURNAL, ITEM.DOLL].includes(event.itemId) && ["read", "search"].includes(option)
      && (held(event.player) || speaking.has(event.player))) { event.handled = true; return true; }
    if (event.itemId === ITEM.OLD_JOURNAL && option === "read") { event.handled = true; readJournal(event.player); return true; }
    if (event.itemId === ITEM.DOLL && option === "search") { event.handled = true; searchDoll(event.player); return true; }
    return undefined;
  }

  // ---- the demons -----------------------------------------------------------------------------
  /**
   * Wiki (Underground Pass, "3. Iban's shadow"): "After obtaining the demon's respective amulet, that same demon will
   * no longer be aggressive towards you nor is it attackable." Held means in the inventory. Ours: an attack is
   * refused without a line (no source has one).
   */
  const DEMONS = [[NPC.OTHAINIAN, 8994], [NPC.DOOMION, 8995], [NPC.HOLTHION, 8996]];
  function demonAmulet(npc) {
    const id = npc?.getId?.();
    const index = DEMONS.findIndex((ids) => ids.includes(id));
    return index < 0 ? -1 : ITEM.AMULETS[index];
  }
  const spared = (player, npc) => {
    const amulet = demonAmulet(npc);
    return amulet > 0 && common.has(player, amulet);
  };
  function passAggression(player, npc) { return spared(player, npc) ? false : null; }
  // The pass area's canAttack: a spared demon can't be attacked, except by a manual cast, and can't hit back
  // (Wiki, the next sentence: "using manual magic cast still allows you to attack the demon without it being
  // able to retaliate").
  function passCanAttack(attacker, target) {
    if (attacker?.isPlayer?.() && target?.isNpc?.()) {
      const player = attacker.getAsPlayer?.() ?? attacker;
      if (!spared(player, target)) return null;
      return player.getCombat?.()?.getCastSpell?.() ? null : false;
    }
    if (attacker?.isNpc?.() && target?.isPlayer?.()) return spared(target.getAsPlayer?.() ?? target, attacker) ? false : null;
    return null;
  }

  // Kardia's door is Doors.plugin.js's pass-through gate; the quest says no (or knocks) on door:toggle.
  function toggle(request) {
    if (request.objectId === LOC.WITCH_DOOR && request.player && witchDoor(request.player)) request.handled = true;
  }
  function settleThrows() {
    for (const player of api.core.World.getPlayers()) throwing.get(player)?.();
  }
  function playerLogout({ player }) {
    endStep(player);
    const settle = throwing.get(player);
    throwing.delete(player);
    settle?.();
  }
  return {
    objectRoute, worldInput, templeTick, passAggression, passCanAttack,
    objectClicked, toggle, itemOnObject, smearOnDoll, playerLogout, settleThrows,
    npcClicked, itemAction, dropCat, kalragDied, amuletDrop,
  };
}

function register(api, common) {
  const handlers = createHandlers(api, common);
  api.onObjectRoute(handlers.objectRoute);
  api.onCustomEvent("player:world-input", handlers.worldInput);
  common.onPassTick(handlers.templeTick);
  common.onPassAggression(handlers.passAggression);
  common.onPassCanAttack(handlers.passCanAttack);
  api.onBeforeObjectInteraction(handlers.objectClicked);
  api.onCustomEvent("door:toggle", handlers.toggle);
  api.onItemOnObject(handlers.itemOnObject);
  api.onItemOnItem(handlers.smearOnDoll);
  api.onPlayerLogout(handlers.playerLogout);
  api.onServerShutdown(handlers.settleThrows);
  api.onBeforeNpcInteraction(handlers.npcClicked);
  api.onItemAction(handlers.itemAction);
  api.onItemDropPolicy(handlers.dropCat);
  api.onNpcDeath(handlers.kalragDied);
  api.onCustomEvent("npc-drops:quest-item", handlers.amuletDrop);
}

module.exports = { register, LOC, TUNNELS, FIREWALLS };
