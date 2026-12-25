/**
 * Creature of Fenkenstrain's graves: the body parts dug up, the inscriptions, the memorials and the
 * way down to the Experiment cave, the cavern key and the mausoleum's door, the chest, and the pub's
 * pickled brain. Facts with capture ticks are in docs/quests/creature-of-fenkenstrain.
 */

module.exports = function registerGraves(api, { state, common, guide }) {
  const { STAGE, FIELD } = state;
  const { PAGE, NPC, ITEM, LOC, SEQ, SOUND, held, box, later, holdFor, at } = common;
  const { Animation, Location } = api.core;
  const { startTranscript } = require("../QuestRuntime");

  /**
   * The four graves with a part: where Quest Helper and the capture dig (the tile beside each grave),
   * the grave itself, and its varbit 197 value (ticks 928, 1140, 1153, 1165).
   */
  const PARTS = [
    { dig: [3608, 3490], grave: [3608, 3491], itemId: ITEM.HEAD, field: FIELD.HEAD, result: 1, text: "... and you unearth a decapitated head." },
    { dig: [3503, 3576], grave: [3502, 3576], itemId: ITEM.TORSO, field: FIELD.TORSO, result: 2, text: "... and you unearth a torso." },
    { dig: [3504, 3576], grave: [3504, 3577], itemId: ITEM.ARMS, field: FIELD.ARMS, result: 3, text: "... and you unearth a pair of arms." },
    { dig: [3505, 3576], grave: [3506, 3576], itemId: ITEM.LEGS, field: FIELD.LEGS, result: 4, text: "... and you unearth a pair of legs." },
  ];
  /** Digging takes 6 ticks from "You start digging..." (ticks 928-934; rsprox.net 366, 370). */
  const DIG_TICKS = 6;
  /** Dig is the graves' second option (oploc2). */
  const GRAVE_DIG_CLICK = 2;

  /**
   * Inscriptions. From the capture (the mausoleum, ticks 1137-1163), rsprox.net 366 (3541,3471) and the
   * Wiki (the east graveyard's two and the four round the fairy ring at 3597,3495). The rest are the
   * previous implementation's names, which the Wiki lists for the Haunted Woods without saying which
   * grave carries which: not verified.
   */
  const GRAVE_NAMES = new Map(Object.entries({
    "3502,3576": "Rolomere, 14th Lord of the North Coast",
    "3504,3577": "Rolovanne, 13th Lord of the North Coast",
    "3506,3576": "Rologray, 12th Lord of the North Coast",
    "3541,3471": "Unknown",
    "3572,3527": "Unknown",
    "3576,3526": "Unknown",
    "3608,3491": "Ed Lestwit",
    "3593,3509": "Elena Frey",
    "3585,3497": "Isla Skye",
    "3594,3491": "Marabella Kludge",
    // Unverified (see above).
    "3542,3486": "Unknown",
    "3596,3479": "Kandik Kludge",
    "3588,3472": "Jayna Harrow",
    "3604,3466": "Korvic Frey",
    "3608,3466": "Marcus Harrow",
    "3619,3469": "Anton Hayes",
    "3616,3478": "Serra Alcanthric",
    "3631,3476": "Petrik Corbo",
    "3639,3470": "Jayna Corbo",
    "3629,3483": "Eryn Treforest",
    "3634,3503": "Domin O'Raleigh",
    "3626,3495": "Callum Elding",
  }));

  /** The memorials: the one the star opens, the one on the mausoleum's island, and where each leads. */
  const STAR_MEMORIAL = [3578, 3527];
  const ISLAND_MEMORIAL = [3505, 3571];
  const BELOW_STAR = [3577, 9927, 0];
  const BELOW_ISLAND = [3504, 9969, 0];
  const MAUSOLEUM_DOOR_TILE = { x: 3510, y: 9957, z: 0 };
  const MAUSOLEUM_DOOR_EAST_X = 3511; // Doors.plugin's gate crosses between 3510 and 3511
  /** Key uses whose gate crossing has not landed yet, by player: { startedEast }. */
  const pendingDoorCrossings = new WeakMap();
  /** The lid moves as the player gets there, and they are down 3 ticks later (ticks 985-988, 1109-1112, 1180-1183). */
  const PUSH_TICKS = 3;
  const BUDGE = "The coffin is incredibly heavy, and does not budge. ";

  const key = (x, y) => `${x},${y}`;
  const tileOf = (location) => [location.getX?.() ?? location.x, location.getY?.() ?? location.y];
  const hasSpade = (player) => common.heldAny(player, ITEM.SPADES);
  const partHeld = (player, part) => part.field === FIELD.HEAD
    ? held(player, ITEM.HEAD) || held(player, ITEM.HEAD_WITH_BRAIN)
    : held(player, part.itemId);

  // ------------------------------------------------------------------------------------------
  // Digging
  // ------------------------------------------------------------------------------------------

  function dig(player, part) {
    if (common.busy(player) || common.inChat(player)) return; // a chat opened on the way here (ours)
    if (!hasSpade(player)) {
      player.sendMessage("You don't have anything to dig with.");
      return;
    }
    const finds = part && state.stage(player) === STAGE.PARTS && !partHeld(player, part) && !state.get(player, part.field);
    // An empty grave clears the last part's value as the dig starts (f7b90a48 tick 1290).
    state.set(player, FIELD.DIG_RESULT, finds ? part.result : 0);
    player.sendMessage("You start digging...");
    player.performAnimation(new Animation(SEQ.DIG));
    // The spade's own Dig sounds once before this (Spade.plugin); a grave's Dig has the looped sound alone.
    player.getPacketSender().sendSoundEffect(SOUND.DIG, 3, 25);
    holdFor(player, DIG_TICKS, () => {
      player.performAnimation(new Animation(-1));
      if (!hasSpade(player)) return; // gone during the dig (ours)
      if (!finds) {
        player.sendMessage("... but the grave is empty.");
        return;
      }
      if (player.getInventory().getFreeSlots() < 1) {
        // Ours: no capture digs with a full pack; the part stays in the grave until there is room.
        player.sendMessage("You don't have enough inventory space for what you've found.");
        return;
      }
      player.getInventory().adds(part.itemId, 1);
      const gone = part.field === FIELD.HEAD ? guide.atGrave(player) : null;
      // The box first, the same words in the chat as it is continued (ticks 934-937); none when something else
      // closes the box, such as the next dig (f7b90a48 ticks 1289-1290).
      box(player, part.text, part.itemId, (continued) => {
        if (!continued) return;
        player.sendMessage(part.text);
        gone?.();
      });
    });
  }

  function partByDigTile(location) {
    const [x, y] = tileOf(location);
    return PARTS.find(({ dig: [dx, dy] }) => dx === x && dy === y) ?? null;
  }

  function partByGrave(location) {
    const [x, y] = tileOf(location);
    return PARTS.find(({ grave: [gx, gy] }) => gx === x && gy === y) ?? null;
  }

  /** Dig again during a dig does nothing at all (f7b90a48 tick 1022). */
  function refuseSecondDig(event) {
    if (common.busy(event.player)) event.refused = true;
  }

  /** The spade's Dig, standing on a part's tile; anywhere else is someone else's dig (return false). */
  function digWithSpade(event) {
    const { player } = event;
    const location = player.getLocation();
    if (location.getZ() !== 0) return false;
    const part = partByDigTile(location);
    if (!part) return false;
    dig(player, part);
    return true;
  }

  function isQuestGrave(objectId) {
    return objectId === LOC.GRAVE || objectId === LOC.GRAVE_POOR;
  }

  /**
   * A part's grave is dug from its tile, wherever the player clicks it from: they walk there first (6358fd9e ticks
   * 10030-10039, 062f9a69 7100-7109, 7339-7350 and 7717-7739, 4a4ce68a 10622-10632).
   */
  function routeToDigTile(event) {
    const digging = event.itemId === undefined ? event.clickType === GRAVE_DIG_CLICK : ITEM.SPADES.includes(event.itemId);
    const part = digging && isQuestGrave(event.objectId) ? partByGrave(event.object.getLocation()) : null;
    if (part) event.destination = { x: part.dig[0], y: part.dig[1], z: 0 };
  }

  function digGrave(event) {
    const { player, objectId, location } = event;
    if (!isQuestGrave(objectId)) return false;
    dig(player, partByGrave(location));
    return true;
  }

  function spadeOnGrave(event) {
    if (!ITEM.SPADES.includes(event.itemId) || !isQuestGrave(event.objectId)) return false;
    event.handled = true;
    dig(event.player, partByGrave(event.location)); // ours: no recording uses the spade on a grave
    return true;
  }

  /** "The grave says:" and the inscription, as live words them (three spaces, two after "lies"). */
  function readGrave(event) {
    const { player, objectId, location } = event;
    if (!isQuestGrave(objectId)) return false;
    const name = GRAVE_NAMES.get(key(...tileOf(location))) ?? "Unknown";
    player.sendMessage("The grave says:");
    player.sendMessage(`   'Here lies  ${name} - REST IN PEACE'`);
    return true;
  }

  // ------------------------------------------------------------------------------------------
  // The memorials
  // ------------------------------------------------------------------------------------------

  function openMemorial(player, object, destination) {
    if (common.busy(player) || common.inChat(player)) return; // a chat opened on the way here (ours)
    if (object) player.getPacketSender().sendObjectAnimation(object, new Animation(SEQ.CAPSTONE));
    player.getPacketSender().sendSoundEffect(SOUND.SCRAPE, 1, 0);
    holdFor(player, PUSH_TICKS, () => player.moveTo(new Location(...destination)));
  }

  function pushMemorial(event) {
    const { player, objectId, location, object } = event;
    if (objectId !== LOC.MEMORIAL) return false;
    if (at(location, ...ISLAND_MEMORIAL)) {
      openMemorial(player, object, BELOW_ISLAND);
      return true;
    }
    // Completion clears the star's varbit, and the memorial opens all the same (rsprox.net 370 ticks 2130-2135, 2597-2602).
    if (at(location, ...STAR_MEMORIAL) && (state.get(player, FIELD.COFFIN) || state.stage(player) >= STAGE.COMPLETE)) {
      openMemorial(player, object, BELOW_STAR);
      return true;
    }
    player.sendMessage(BUDGE);
    return true;
  }

  function searchMemorial(event) {
    const { player, objectId, location } = event;
    if (objectId !== LOC.MEMORIAL) return false;
    player.sendMessage(at(location, ...STAR_MEMORIAL)
      ? "You find a depression in the memorial stone in the shape of a six-pointed star."
      : "You find nothing remarkable about the memorial stone. "); // the space is live's (rsprox.net 370 ticks 1922, 4313)
    return true;
  }

  /** The star goes into the lid (tick 982): varbit 192, and the amulet in a box. */
  function starOnMemorial(event) {
    const { player, itemId, objectId, location } = event;
    if (itemId !== ITEM.STAR_AMULET || objectId !== LOC.MEMORIAL || !at(location, ...STAR_MEMORIAL)) return false;
    if (state.get(player, FIELD.COFFIN)) return false;
    event.handled = true;
    player.getInventory().deleteNumber(ITEM.STAR_AMULET, 1);
    state.set(player, FIELD.COFFIN, 1);
    box(player, "The star amulet fits exactly into the depression on the coffin lid.", ITEM.STAR_AMULET);
    return true;
  }

  // ------------------------------------------------------------------------------------------
  // The cave: the key, the mausoleum's door, the chest
  // ------------------------------------------------------------------------------------------

  /**
   * The level 51 Experiment drops the cavern key while the quest is under way (Wiki; tick 1042,
   * "Untradeable drop: Cavern key"); no other Experiment, and nobody before or after the quest.
   */
  function cavernKeyDrop(request) {
    if (request.itemId !== ITEM.CAVERN_KEY) return;
    const stage = request.player ? state.stage(request.player) : STAGE.NOT_STARTED;
    request.allowed = request.npcId === NPC.KEY_EXPERIMENT && stage >= STAGE.PARTS && stage < STAGE.COMPLETE
      && !state.get(request.player, FIELD.UNLOCKED_CAVERN) && !common.keeps(request.player, ITEM.CAVERN_KEY);
  }

  /** Where it falls it is the killer's alone, for 200 ticks (all five rsprox.com runs, f7b90a48 tick 1183). */
  function cavernKeyLies({ npcId, drops }) {
    if (npcId !== NPC.KEY_EXPERIMENT) return;
    for (const drop of drops) if (drop.itemId === ITEM.CAVERN_KEY) drop.ground = common.OWN_DROP;
  }

  const SPARE_MESSAGE = "You don't have the heart to kill the poor creature again.";

  /** Spared once a key is carried, has been used on the gate, or the quest is done (Wiki, Experiment and Cavern key); one kept elsewhere counts too (ours). */
  function experimentSpared(player) {
    return !!state.get(player, FIELD.UNLOCKED_CAVERN) || state.stage(player) >= STAGE.COMPLETE || common.keeps(player, ITEM.CAVERN_KEY);
  }

  /** The Attack option: refused with the Wiki's line. */
  function spareExperiment(event) {
    const { player, npcId } = event;
    if (npcId !== NPC.KEY_EXPERIMENT || !player || !experimentSpared(player)) return;
    player.sendMessage(SPARE_MESSAGE);
    event.handled = true;
  }

  /** Any other way to start the fight (a combat spell, a cannon, a pending attack) is refused the same way. */
  function spareExperimentFromAnyAttack(event) {
    const { attacker, target } = event;
    if (!attacker?.isPlayer?.() || !target?.isNpc?.() || target.getId() !== NPC.KEY_EXPERIMENT) return;
    const player = attacker.getAsPlayer?.() ?? attacker;
    if (!experimentSpared(player)) return;
    event.allow = false;
    event.message = SPARE_MESSAGE;
  }

  /**
   * The key goes into the lock each time, from either side (ticks 1081, 1254); the first time also
   * marks the cavern unlocked and both bridges buildable (varbits 199, 4441, 5023). Take them when
   * the crossing lands rather than when the click starts, so a cancelled or spam-click crossing
   * that leaves the player on the same side keeps the key for another try.
   */
  function mausoleumDoor(event) {
    const { player, objectId, object } = event;
    if (objectId !== LOC.MAUSOLEUM_DOOR) return false;
    // After the quest the key is no longer needed to open it (Wiki, Cavern key).
    if (state.stage(player) >= STAGE.COMPLETE) {
      player.getPacketSender().sendSoundEffect(SOUND.LOCKED, 1, 0);
      api.emitCustomEvent("door:open", { player, object, handled: false });
      return true;
    }
    if (!held(player, ITEM.CAVERN_KEY)) {
      // Ours: the shed's locked message (Wiki); no capture tries this door without the key.
      player.sendMessage("The door is locked.");
      return true;
    }
    const pending = {
      startedEast: player.getLocation().getX() >= MAUSOLEUM_DOOR_EAST_X,
    };
    pendingDoorCrossings.set(player, pending);
    later(player, 4, () => {
      if (pendingDoorCrossings.get(player) === pending) pendingDoorCrossings.delete(player);
    });
    player.getPacketSender().sendSoundEffect(SOUND.LOCKED, 1, 0);
    // Doors.plugin opens it as a pass-through gate; handlePlayerMoved takes the key on the step across.
    api.emitCustomEvent("door:open", { player, object, handled: false });
    return true;
  }

  /** The crossing step landed at the doorway: consume the key and unlock the cavern and bridges. */
  function handlePlayerMoved({ player, previous, location }) {
    const pending = pendingDoorCrossings.get(player);
    if (!pending) return;
    const [px, py] = tileOf(previous);
    const [lx, ly] = tileOf(location);
    const pz = previous.getZ?.() ?? previous.z;
    const lz = location.getZ?.() ?? location.z;
    if (pz !== MAUSOLEUM_DOOR_TILE.z || lz !== MAUSOLEUM_DOOR_TILE.z) return;
    if (py !== MAUSOLEUM_DOOR_TILE.y || ly !== MAUSOLEUM_DOOR_TILE.y) return;
    const expected = pending.startedEast
      ? px === MAUSOLEUM_DOOR_EAST_X && lx === MAUSOLEUM_DOOR_TILE.x
      : px === MAUSOLEUM_DOOR_TILE.x && lx === MAUSOLEUM_DOOR_EAST_X;
    if (!expected) return;
    pendingDoorCrossings.delete(player);
    if (held(player, ITEM.CAVERN_KEY)) player.getInventory().deleteNumber(ITEM.CAVERN_KEY, 1);
    if (!state.get(player, FIELD.UNLOCKED_CAVERN)) {
      state.set(player, FIELD.UNLOCKED_CAVERN, 1);
      if (!state.get(player, FIELD.BRIDGE_NORTH)) state.set(player, FIELD.BRIDGE_NORTH, 1);
      if (!state.get(player, FIELD.BRIDGE_SOUTH)) state.set(player, FIELD.BRIDGE_SOUTH, 1);
    }
  }

  function handlePlayerLogout({ player }) {
    if (player) pendingDoorCrossings.delete(player);
  }

  /** The chest by the mausoleum's ladder holds another key (tick 1117), and is empty while one is carried (Wiki) or kept elsewhere (ours). */
  function searchChest(event) {
    const { player, objectId } = event;
    if (objectId !== LOC.CHEST_OPEN) return false;
    if (common.keeps(player, ITEM.CAVERN_KEY)) {
      player.sendMessage("The chest is empty.");
      return true;
    }
    if (!common.room(player)) return true;
    player.getInventory().adds(ITEM.CAVERN_KEY, 1);
    box(player, "You take a key out of the chest.", ITEM.CAVERN_KEY);
    return true;
  }

  // ------------------------------------------------------------------------------------------
  // The brain and the head
  // ------------------------------------------------------------------------------------------

  /** Taking the jar on the bar is Roavar's sale (ticks 215-246); the jar stays on the bar. */
  function takeBrain(event) {
    // Wiki (Pickled brain): Telekinetic Grab takes one unpaid.
    if (event.groundItemId !== ITEM.BRAIN || event.source === "telegrab") return;
    event.handled = true;
    startTranscript(api, event.player, NPC.ROAVAR, PAGE, "decapitated-head-finding-the-brains");
  }

  /** "I'll buy one, please.": 50 coins for the brain, as the player's line shows (tick 240). */
  function buyBrain(event) {
    if (event.end || String(event.text ?? "").toLowerCase() !== "pickled brain" || event.kind === "message") return;
    if (!(event.pages ?? []).some((page) => page.page === PAGE)) return;
    const { player } = event;
    event.handled = true;
    const inventory = player.getInventory();
    if (inventory.getAmount(ITEM.COINS) < 50 || held(player, ITEM.BRAIN) || held(player, ITEM.HEAD_WITH_BRAIN)) {
      event.end = true;
      return;
    }
    const plan = new api.core.Inventory(player).setItems(inventory.getCopiedItems());
    plan.deleted(ITEM.COINS, 50, false);
    if (plan.getAddableAmount(new api.core.Item(ITEM.BRAIN, 1)) < 1) {
      // Ours: no capture buys with a full pack.
      player.sendMessage("You don't have enough inventory space.");
      event.end = true;
      return;
    }
    inventory.deleteNumber(ITEM.COINS, 50);
    inventory.adds(ITEM.BRAIN, 1);
  }

  /** The brain into the head (tick 943). */
  function brainIntoHead(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const ids = new Set([usedItemId, usedWithItemId]);
    if (!ids.has(ITEM.HEAD) || !ids.has(ITEM.BRAIN)) return false;
    event.handled = true;
    player.getInventory().deleteNumber(ITEM.HEAD, 1);
    player.getInventory().deleteNumber(ITEM.BRAIN, 1);
    player.getInventory().adds(ITEM.HEAD_WITH_BRAIN, 1);
    box(player, "You squeeze the pickled brain into the decapitated head.", ITEM.HEAD_WITH_BRAIN);
    return true;
  }

  api.onCustomEvent("spade:before-dig", refuseSecondDig);
  api.onItemAction("Spade", { Dig: digWithSpade });
  api.onObjectRoute(routeToDigTile);
  api.onObjectInteraction("Grave", { Dig: digGrave, Read: readGrave });
  api.onItemOnObject(spadeOnGrave, { noted: false });
  api.onObjectInteraction("Memorial", { Push: pushMemorial, Search: searchMemorial });
  api.onItemOnObject(starOnMemorial, { noted: false });
  api.onCustomEvent("npc-drops:quest-item", cavernKeyDrop);
  api.onCustomEvent("npc-drops:roll", cavernKeyLies);
  api.onNpcAttackOption(spareExperiment);
  api.onCanAttack(spareExperimentFromAnyAttack);
  api.onObjectInteraction("Entrance", { Open: mausoleumDoor });
  api.onPlayerLocationChange(handlePlayerMoved);
  api.onPlayerLogout(handlePlayerLogout);
  api.onObjectInteraction("Chest", { Search: searchChest });
  api.onGroundItemPickup(takeBrain);
  api.onCustomEvent("npc-dialogue:action", buyBrain);
  api.onItemOnItem(brainIntoHead);
};
