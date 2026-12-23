/**
 * The Grand Tree's scripted moments outside the demon's cave, as rsprox capture local 1002189 (revision 242.1) plays
 * them. Ticks count from the continue that ends the line before each one; the capture ticks are in the comments and
 * in docs/quests/grand-tree/README.md.
 *
 * Each handler takes the transcript's stage direction (an `npc-dialogue:action` event) and holds the conversation
 * with `wait(resume)` while the scene plays, so the transcript's next line shows on the captured tick.
 */
const { createQuestScenes } = require("../QuestScenes");
const { startTranscript } = require("../QuestRuntime");
const { died } = require("../../world/Landing");

const PAGE = "The Grand Tree";

const REACH_FLOOR = 827;
const REACH_LADDER = 828;
const TRAPDOOR_OPEN_SOUND = 91;
const PRISON_DOOR_SOUND = 1631; // lockeddoor

/** Under the Grand Tree with the King (t10204-10222 down, t10346-10356 up). */
const FOUNDATIONS = {
  trapdoor: { closed: 2446, open: 2445, x: 2463, y: 3497, z: 0, type: 22, face: 0 },
  above: [2464, 3497, 0],
  below: [2463, 9896, 0],
  ladder: [2464, 9897, 0],
};

/** Glough's arrest and the cell (t11147-11190). */
const ARREST = {
  guard: 1433, // grandtree_spawnedguard
  guardFrom: [2477, 3462, 1],
  guardTo: [2479, 3463, 1],
  ladder: [2477, 3463, 1],
  cell: [2464, 3496, 3],
  kingFrom: [2467, 3495, 3],
  kingAtDoor: [2465, 3496, 3],
  kingAside: [2465, 3495, 3],
  door: { closed: 3367, open: 1548, x: 2465, y: 3496, z: 3, type: 0, face: 0, openFace: 1 },
  outside: [2465, 3496, 3],
};

/** The glider out of the stronghold (t11252-11256): the cache's map draws journey 7, Ta Quir Priw to the crash. */
const ESCAPE = {
  journey: 7,
  landing: [2918, 3058, 0],
  pilot: 6091,
};

/** The foreman takes the player to his office (t11400-11421). */
const OFFICE = {
  walk: [3001, 3047, 0],
  arrival: [2955, 3033, 0],
  foremanFrom: [2954, 3031, 0],
  seat: [2954, 3025, 0],
};

/** Femi's cart into the stronghold (t11606-11614). */
const CART = {
  boarding: [2461, 3379, 0],
  inside: [2459, 3409, 0],
  femi: [2458, 3409, 0],
  cart: { id: 308, x: 2458, y: 3410, z: 0, type: 10, face: 0 }, // cart_boxes
  /** Ours: no capture shows them go; they stay this long after the drop. */
  ticks: 100,
};

/**
 * Femi's boxes outside the gate: the player walks to the pile, lifts it off and loads her cart (rsprox local 105527,
 * 105728, 105974, 105978, 105981 and 106205, revisions 241-242; ticks from the continue after "Thanks traveller!").
 * Both locs change for everyone.
 */
const BOXES = {
  stand: [2461, 3380, 0],
  pile: { id: 361, x: 2460, y: 3380, z: 0, type: 10 }, // boxes
  cart: { empty: 307, loaded: 308, x: 2458, y: 3378, z: 0, type: 10, face: 3 },
  /** The tile faced to put the load down: the cart's near end. */
  load: [2460, 3379, 0],
  /** Ours: no capture shows them reset; still changed after 54 ticks (105981), reset by 1,168 (105728). */
  ticks: 100,
};
const BOXES_WALK = "grand-tree:femi-boxes";
/** The screen lightens this long after the King's guard is sent off (rsprox.com 6f2576e1 ticks 12517-12521). */
const GUARD_SEARCH_TICKS = 4;

const GLIDER_MAP = 138;
const PILOT_JOURNEY_VARP = 153;
const FADE_UID = (161 << 16) | 1;
const FADE_INTERFACE = 174;
const FADE_SCRIPT = 948;
const GLIDER_FADE = [1512708, 20];

module.exports = function createGrandTreeScenes(api, { onPrisonKing, onReleased, onLanded, onOffice } = {}) {
  const { Animation, GameObject, Location, ObjectManager, MapObjects, NpcIdentifiers, PathFinder } = api.core;
  const scenes = createQuestScenes(api);
  const kings = new WeakMap();
  const leftovers = new WeakMap();
  const cartFemis = new WeakMap();
  /** The world tick until which Glough's arrest holds the player (the guard's climb, then the escort). */
  const arrests = new WeakMap();
  /** Players with Femi's boxes in hand. */
  const lifting = new WeakSet();

  const loc = ([x, y, z]) => new Location(x, y, z);
  const later = (player, ticks, callback) => scenes.later(player, ticks, callback);
  const walk = (player, tile) => {
    player.getMovementQueue().setBlockMovement(false);
    scenes.walk(player, tile);
  };

  /**
   * Swaps a map loc for another at its tile, for everyone (live's loc_add_change). Null when `from` is not there
   * (another player's scene has it swapped already), so two scenes never stack a second loc on the tile.
   */
  function swap({ x, y, z, type }, from, to, face) {
    const here = new Location(x, y, z);
    const current = MapObjects.get(from, here, null);
    if (!current) return null;
    ObjectManager.deregister(current, true);
    const replacement = new GameObject(to, here, type, face ?? current.getFace?.() ?? 0, null);
    ObjectManager.register(replacement, true);
    return replacement;
  }

  /** Puts a swapped loc back after `ticks`, whatever happens to the player (a logout cancels their own tasks). */
  function restoreLater(spec, opened, from, to, face, ticks) {
    if (!opened) return;
    api.core.TaskManager.submit(new api.core.CountdownTask({}, ticks, () => {
      if (MapObjects.get(from, opened.getLocation(), null)) swap(spec, from, to, face);
    }));
  }

  /** Down: the King says "Down here." as the trapdoor opens, the player climbs in and the talk goes on below. */
  function foundationsDown(event, king, npcId) {
    const { player } = event;
    event.handled = event.end = true;
    player.getMovementQueue().reset().setBlockMovement(true);
    later(player, 5, () => {
      king?.forceChat("Down here.");
      const { trapdoor } = FOUNDATIONS;
      // Ours: the capture leaves before it shuts; it closes once the player is below.
      restoreLater(trapdoor, swap(trapdoor, trapdoor.closed, trapdoor.open, trapdoor.face),
        trapdoor.open, trapdoor.closed, trapdoor.face, 9);
      player.getPacketSender().sendSoundEffect(TRAPDOOR_OPEN_SOUND, 1, 0);
      walk(player, FOUNDATIONS.above);
    });
    later(player, 11, () => {
      player.getMovementQueue().setBlockMovement(true);
      player.setPositionToFace(new Location(FOUNDATIONS.trapdoor.x, FOUNDATIONS.trapdoor.y, 0));
      player.performAnimation(new Animation(REACH_FLOOR));
    });
    later(player, 12, () => player.moveTo(loc(FOUNDATIONS.below)));
    later(player, 18, () => {
      player.getMovementQueue().setBlockMovement(false);
      const below = nearby(player, npcId);
      startTranscript(api, player, npcId, PAGE, "the-dying-tree-foundations-cutscene", null, below);
    });
  }

  /** Up: "Up here.", the player walks to the ladder, reaches and is back beside the trapdoor. */
  function foundationsUp(event, npcId) {
    const { player } = event;
    event.handled = event.end = true;
    player.getMovementQueue().reset().setBlockMovement(true);
    later(player, 4, () => {
      nearby(player, npcId)?.forceChat("Up here.");
      walk(player, FOUNDATIONS.ladder);
    });
    later(player, 9, () => {
      player.getMovementQueue().setBlockMovement(true);
      player.performAnimation(new Animation(REACH_LADDER));
    });
    later(player, 10, () => {
      player.getMovementQueue().setBlockMovement(false);
      player.moveTo(loc(FOUNDATIONS.above));
    });
  }

  function nearby(player, npcId) {
    return api.getWorld()?.getNpcsNear?.(player.getLocation(), 6, player.getPrivateArea?.() ?? null)
      ?.find((npc) => npc.getContentId?.(player) === npcId || npc.getId() === npcId) ?? null;
  }

  /** "A gnome guard appears.": he comes up the ladder to the player before "Come with me!". */
  function guardAppears(event) {
    const { player } = event;
    // A talk restarted while "Come with me!" is open (any NPC's talk restarts on a click) keeps the guard
    // already standing there rather than calling a second one.
    let guard = (leftovers.get(player) ?? []).find((npc) => npc?.getId?.() === ARREST.guard && npc.isRegistered?.());
    if (!guard) {
      guard = api.spawnNpc({ id: ARREST.guard, x: ARREST.guardFrom[0], y: ARREST.guardFrom[1], z: ARREST.guardFrom[2],
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (!guard) return;
      guard.__skipDefaultRespawn = true;
      leftovers.set(player, [...(leftovers.get(player) ?? []), guard]);
      guard.getMovementQueue().addCheckpoint(loc(ARREST.guardTo));
    }
    holdForArrest(player, 5);
    event.wait = (resume) => later(player, 5, () => {
      guard.setPositionToFace(player.getLocation());
      resume();
    });
  }

  /**
   * Ours: no capture clicks during these waits (the chat is closed); a click on Glough would start his talk
   * again, so the arrest holds the player until "Come with me!" and again until the cell.
   */
  function holdForArrest(player, ticks) {
    arrests.set(player, api.core.World.getProcessCycle() + ticks);
  }

  function arresting(player) {
    return (arrests.get(player) ?? -1) > api.core.World.getProcessCycle();
  }

  /** "You are escorted...": the player walks to the ladder, climbs and is in the cell; the King comes. */
  function escort(event) {
    const { player } = event;
    event.handled = event.end = true;
    player.getMovementQueue().reset().setBlockMovement(true);
    holdForArrest(player, 13);
    // Held steps, a tile a tick, so a click on the way can't pull the player off the guard's route.
    for (let tick = 6; tick < 12; tick++) later(player, tick, () => stepTowards(player, ARREST.ladder));
    later(player, 12, () => {
      player.performAnimation(new Animation(REACH_LADDER));
    });
    later(player, 13, () => {
      clearLeftovers(player);
      player.moveTo(loc(ARREST.cell));
      player.getMovementQueue().setBlockMovement(false);
    });
    later(player, 16, () => kingComes(player, () => onPrisonKing?.(player, kings.get(player))));
  }

  function stepTowards(player, [x, y]) {
    const here = player.getLocation();
    const dx = Math.sign(x - here.getX()), dy = Math.sign(y - here.getY());
    if (dx || dy) player.getMovementQueue().stepWhileHeld(dx, dy);
  }

  /** The King appears east of the cell and walks to its door (t11170-11173), then speaks. */
  function kingComes(player, then) {
    if (!kings.get(player)?.isRegistered()) {
      const king = api.spawnNpc({ id: NpcIdentifiers.KING_NARNODE_SHAREEN, x: ARREST.kingFrom[0], y: ARREST.kingFrom[1],
        z: ARREST.kingFrom[2], wanderRadius: 0, owner: player, ownerOnly: true });
      if (!king) return;
      king.__skipDefaultRespawn = true;
      kings.set(player, king);
      king.getMovementQueue().addCheckpoint(new Location(ARREST.kingFrom[0], ARREST.kingAtDoor[1], ARREST.kingFrom[2]));
      king.getMovementQueue().addCheckpoint(loc(ARREST.kingAtDoor));
    }
    later(player, 4, () => {
      kings.get(player)?.setPositionToFace(player.getLocation());
      then();
    });
  }

  /** "King Narnode appears." when Charlie's own talk reaches it (a player who came back to the cell). */
  function kingAppears(event) {
    const { player } = event;
    event.wait = (resume) => kingComes(player, resume);
  }

  /** "The player is let out of the cell.": the door opens, the King steps aside and the player walks out. */
  function release(event) {
    const { player } = event;
    const { door } = ARREST;
    restoreLater(door, swap(door, door.closed, door.open, door.openFace), door.open, door.closed, door.face, 6);
    player.getPacketSender().sendSoundEffect(PRISON_DOOR_SOUND, 1, 0);
    event.wait = (resume) => {
      later(player, 1, () => kings.get(player)?.moveTo(loc(ARREST.kingAside)));
      later(player, 2, () => walk(player, ARREST.outside));
      later(player, 3, () => {
        onReleased?.(player);
        resume();
      });
    };
  }

  function prisonKing(player) {
    return kings.get(player) ?? null;
  }

  function removePrisonKing(player) {
    const king = kings.get(player);
    kings.delete(player);
    if (king?.isRegistered()) api.removeNpc(king);
  }

  function gliderFade(player, out) {
    const [colour, cycles] = GLIDER_FADE;
    player.getPacketSender().sendSubInterface(FADE_UID, FADE_INTERFACE, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [colour, 255, colour, 0, cycles] : [colour, 0, colour, 255, cycles] }],
    });
  }

  /** "You fly on the glider.": the glider map draws the crash flight, the player lands, Errdo says sorry. */
  function flyToKaramja(event) {
    const { player } = event;
    event.handled = true;
    event.end = true;
    const sender = player.getPacketSender();
    player.getMovementQueue().reset().setBlockMovement(true);
    sender.sendConfig(PILOT_JOURNEY_VARP, ESCAPE.journey);
    sender.sendInterface(GLIDER_MAP);
    gliderFade(player, true);
    let landed = false;
    later(player, 1, () => {
      landed = !died(player);
      if (landed) player.moveTo(loc(ESCAPE.landing));
    });
    later(player, 3, () => gliderFade(player, false));
    later(player, 4, () => {
      sender.sendConfig(PILOT_JOURNEY_VARP, -1);
      sender.closeSubInterface(FADE_UID);
      sender.sendInterfaceRemoval();
      player.getMovementQueue().setBlockMovement(false);
      if (landed) onLanded?.(player, nearby(player, ESCAPE.pilot));
    });
  }

  /** The King's guard is away checking the passage: the screen goes dark, and comes back before he reports. */
  function guardSearches(player) {
    scenes.fade(player, true);
    later(player, GUARD_SEARCH_TICKS, () => scenes.fade(player, false));
  }

  /** "You follow the Foreman to his office": a walk, the fade, the office, and his questions. */
  function followForeman(event) {
    const { player } = event;
    event.wait = (resume) => {
      later(player, 3, () => {
        scenes.fade(player, true);
        walk(player, OFFICE.walk);
      });
      later(player, 6, () => {
        player.getMovementQueue().reset();
        player.moveTo(loc(OFFICE.arrival));
        onOffice?.(player, OFFICE.foremanFrom);
      });
      // The walks start a tick after the move, as the capture's do (t11407, the foreman t11409).
      later(player, 7, () => walk(player, OFFICE.seat));
      later(player, 9, () => onOffice?.(player, OFFICE.foremanFrom)?.getMovementQueue().addCheckpoint(loc(OFFICE.seat)));
      later(player, 8, () => scenes.fade(player, false));
      later(player, 21, () => {
        player.getMovementQueue().reset();
        resume();
      });
    };
  }

  /** Runs `callback` after `ticks` whoever is still online: a world loc goes back even if its lifter logged out. */
  function worldLater(ticks, callback) {
    api.core.TaskManager.submit(new api.core.CountdownTask({}, ticks, callback));
  }

  /** Takes the pile of boxes away; nothing to do when someone else has just lifted it. */
  function liftPile() {
    const { id, x, y, z } = BOXES.pile;
    const pile = MapObjects.get(id, new Location(x, y, z), null);
    if (!pile) return;
    ObjectManager.deregister(pile, true);
    worldLater(BOXES.ticks, () => ObjectManager.register(pile, true));
  }

  function loadCart() {
    const { empty, loaded, x, y, z, type, face } = BOXES.cart;
    const here = new Location(x, y, z);
    const cart = MapObjects.get(empty, here, null);
    if (!cart) return;
    const full = new GameObject(loaded, here, type, face, null);
    ObjectManager.replaceInPlace(cart, full);
    worldLater(BOXES.ticks, () => ObjectManager.replaceInPlace(full, cart));
  }

  /** The player walks to Femi's boxes and moves them to her cart; her thanks follow. */
  function femiBoxes(event) {
    const { player } = event;
    const [pileX, pileY] = [BOXES.pile.x, BOXES.pile.y];
    event.wait = (resume) => {
      lifting.add(player);
      player.setWalkOnly(BOXES_WALK, true);
      PathFinder.calculateWalkRoute(player, BOXES.stand[0], BOXES.stand[1]);
      later(player, 4, () => {
        player.setWalkOnly(BOXES_WALK, false);
        player.setPositionToFace(new Location(pileX, pileY, 0));
      });
      later(player, 5, () => player.performAnimation(new Animation(REACH_FLOOR)));
      later(player, 6, () => {
        player.setPositionToFace(loc(BOXES.load));
        liftPile();
      });
      later(player, 7, () => player.performAnimation(new Animation(REACH_FLOOR)));
      later(player, 8, loadCart);
      later(player, 9, () => {
        lifting.delete(player);
        resume();
      });
    };
  }

  /** `player:world-input`: clicks made while carrying Femi's boxes are dropped (local 105527 t7030). */
  function holdBoxes(input) {
    if (lifting.has(input.player)) input.handled = true;
  }

  /** Femi's cart: the player walks to it, climbs in and is dropped inside the gate, Femi and the cart beside them. */
  function femiCart(event) {
    const { player } = event;
    event.wait = (resume) => {
      player.getMovementQueue().reset().setBlockMovement(true);
      later(player, 1, () => walk(player, CART.boarding));
      later(player, 7, () => {
        player.getMovementQueue().setBlockMovement(true);
        player.performAnimation(new Animation(REACH_LADDER));
      });
      later(player, 8, () => {
        player.moveTo(loc(CART.inside));
        player.getMovementQueue().setBlockMovement(false);
        const femi = api.spawnNpc({ id: NpcIdentifiers.FEMI, x: CART.femi[0], y: CART.femi[1], z: CART.femi[2],
          wanderRadius: 0, owner: player, ownerOnly: true });
        if (femi) {
          femi.__skipDefaultRespawn = true;
          femi.setPositionToFace(player.getLocation());
          cartFemis.set(player, femi);
        }
        const cart = new GameObject(CART.cart.id, new Location(CART.cart.x, CART.cart.y, CART.cart.z),
          CART.cart.type, CART.cart.face, null);
        player.getPacketSender().sendObject(cart);
        leftovers.set(player, [...(leftovers.get(player) ?? []), ...(femi ? [femi] : [])]);
        later(player, CART.ticks, () => {
          player.getPacketSender().sendObjectRemoval(cart);
          clearLeftovers(player);
        });
        resume();
      });
    };
  }

  function isCartFemi(player, npc) {
    return !!npc && cartFemis.get(player) === npc;
  }

  function clearLeftovers(player) {
    for (const npc of leftovers.get(player) ?? []) if (npc?.isRegistered?.()) api.removeNpc(npc);
    leftovers.delete(player);
  }

  function logout(player) {
    arrests.delete(player);
    lifting.delete(player);
    scenes.cancel(player);
    clearLeftovers(player);
    removePrisonKing(player);
  }

  return {
    ARREST, BOXES, CART, ESCAPE, FOUNDATIONS, OFFICE,
    foundationsDown, foundationsUp, guardAppears, escort, arresting, kingAppears, kingComes, release, prisonKing, removePrisonKing,
    flyToKaramja, guardSearches, followForeman, femiBoxes, holdBoxes, femiCart, isCartFemi, logout,
  };
};
