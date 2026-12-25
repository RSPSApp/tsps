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

/**
 * How long a scripted walk is given: the distance to its tile (the longer of the two sides) and two ticks more, or
 * nothing for someone already there. Five public recordings agree for the King, the player and the guard
 * (docs/quests/grand-tree/README.md, "Scripted walks").
 */
function walkTicks(from, [x, y]) {
  const distance = Math.max(Math.abs(from.getX() - x), Math.abs(from.getY() - y));
  return distance ? distance + 2 : 0;
}

/** Under the Grand Tree with the King (t10204-10222 down, t10346-10356 up). */
const FOUNDATIONS = {
  trapdoor: { closed: 2446, open: 2445, x: 2463, y: 3497, z: 0, type: 22, face: 0 },
  kingAbove: [2464, 3498, 0],
  kingBelow: [2464, 9898, 0],
  above: [2464, 3497, 0],
  below: [2463, 9896, 0],
  ladder: [2464, 9897, 0],
  ladderLoc: [2463, 9897, 0],
  /** From the landing below to the player's first line there. */
  talkTicks: 6,
};

/** Glough's arrest and the cell (t11147-11190). */
const ARREST = {
  guard: 1433, // grandtree_spawnedguard
  guardFrom: [2477, 3462, 1],
  guardTo: [2479, 3463, 1],
  /** Where he comes up for a player west of the ladder; one recording shows it (9fc75a7e tick 3313). */
  guardWest: [2475, 3462, 1],
  ladder: [2477, 3463, 1],
  ladderLoc: [2475, 3463, 1],
  cell: [2464, 3496, 3],
  /** How far one let out can have run before the next line. */
  cellRange: 8,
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

/**
 * The foreman takes the player to his office (t11401-11421; 84756ca9 ticks 3618-3638): ticks from the continue of
 * "Follow me.".
 */
const OFFICE = {
  walk: [3001, 3047, 0],
  fadesOut: 2, // and the player sets off
  arrives: 5,
  arrival: [2955, 3033, 0],
  /** The corners of the player's walk through the office, a tile a tick from the tick after they arrive. */
  route: [[2957, 3034], [2955, 3032], [2954, 3031], [2954, 3025]],
  foremanFrom: [2954, 3031, 0],
  foremanSeat: [2954, 3024, 0],
  fadesIn: 7,
  foremanWalks: 8,
  turns: 19,
  speaks: 20,
};

/** Femi's cart into the stronghold (t11607-11614; 3c2b27ed ticks 7055-7062). */
const CART = {
  boarding: [2461, 3379, 0],
  faces: [2460, 3379, 0],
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
  /** Players Glough's arrest is holding (the guard's climb, then the escort). */
  const arrests = new WeakSet();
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

  /**
   * A scene the player is held through: `step(tick)` runs once a tick, at once for tick 0, until it returns true; then
   * they are let go and `done` runs. No click or teleport of theirs gets through, so every step is a held one. If
   * anything else moves, kills or logs them out the scene stops, they are let go and `gone` runs. Its task is keyed by
   * no one: whatever cancels a player's own tasks would leave them held.
   */
  function heldScene(player, step, { done, gone } = {}) {
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const generation = movement.getBlockMovementGeneration();
    const area = player.getPrivateArea();
    let tick = 0;
    let last;
    const finish = (then) => {
      movement.clearHeldStep();
      if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
      then?.();
    };
    const play = () => {
      const over = step(tick++) === true;
      last = player.getLocation().clone();
      return over;
    };
    if (play()) return finish(done);
    api.core.TaskManager.submit(new (class extends api.core.Task {
      execute() {
        const at = player.getLocation();
        const here = player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
          && player.getPrivateArea() === area && at.getZ() === last.getZ() && at.getDistance(last) <= 1;
        if (here && !play()) return;
        this.stop();
        finish(here ? done : gone);
      }
    })(1));
  }

  /** Sends an NPC to a tile a scene waits for, and returns the ticks the scene gives him. */
  function sendNpc(npc, tile) {
    const ticks = npc ? walkTicks(npc.getLocation(), tile) : 0;
    if (ticks) {
      npc.setScriptedMovement(true); // or his wandering takes him off again
      npc.getMovementQueue().reset().addCheckpoint(loc(tile));
    }
    return ticks;
  }

  /**
   * The same for a scene that starts from a continue. NPCs move before a player's packets are read, so his first step
   * is taken here: live's is on that tick (e8be9229 ticks 1062 and 1955). A scene's own task runs before the NPCs
   * move, so one sent from there steps in his own turn.
   */
  function sendNpcOnContinue(npc, tile) {
    const ticks = sendNpc(npc, tile);
    const queue = npc?.getMovementQueue();
    if (ticks && !queue.steppedThisWorldCycle()) queue.process();
    return ticks;
  }

  /** Down: the King walks to the trapdoor and says "Down here." as it opens, and the player follows him in. */
  function foundationsDown(event, king, npcId) {
    const { player } = event;
    event.handled = event.end = true;
    const { trapdoor } = FOUNDATIONS;
    const speaks = sendNpcOnContinue(king, FOUNDATIONS.kingAbove);
    let reaches;
    heldScene(player, (tick) => {
      if (tick < speaks) return false;
      if (tick === speaks) {
        king?.setScriptedMovement(false);
        king?.setPositionToFace(new Location(trapdoor.x, trapdoor.y, 0));
        king?.forceChat("Down here.");
        reaches = tick + walkTicks(player.getLocation(), FOUNDATIONS.above);
        // Ours: no recording stays to see it shut; it closes once the player is below.
        restoreLater(trapdoor, swap(trapdoor, trapdoor.closed, trapdoor.open, trapdoor.face),
          trapdoor.open, trapdoor.closed, trapdoor.face, reaches - tick + 4);
        player.getPacketSender().sendSoundEffect(TRAPDOOR_OPEN_SOUND, 1, 0);
      }
      if (tick < reaches) stepTowards(player, FOUNDATIONS.above);
      if (tick === reaches) player.setPositionToFace(new Location(trapdoor.x, trapdoor.y, 0));
      if (tick === reaches + 1) player.performAnimation(new Animation(REACH_FLOOR));
      if (tick === reaches + 2) player.moveTo(loc(FOUNDATIONS.below));
      return tick === reaches + 2 + FOUNDATIONS.talkTicks;
    }, {
      done: () => startTranscript(api, player, npcId, PAGE, "the-dying-tree-foundations-cutscene", null, nearby(player, npcId)),
      gone: () => king?.setScriptedMovement(false),
    });
  }

  /** Up: the King walks to the ladder and says "Up here."; the player follows him up, back beside the trapdoor. */
  function foundationsUp(event, npcId) {
    const { player } = event;
    event.handled = event.end = true;
    const king = nearby(player, npcId);
    const speaks = sendNpcOnContinue(king, FOUNDATIONS.kingBelow);
    let reaches;
    heldScene(player, (tick) => {
      if (tick === speaks) {
        king?.setScriptedMovement(false);
        king?.setPositionToFace(loc(FOUNDATIONS.ladderLoc));
        king?.forceChat("Up here.");
        reaches = tick + 1 + walkTicks(player.getLocation(), FOUNDATIONS.ladder);
      }
      if (tick > speaks && tick < reaches) stepTowards(player, FOUNDATIONS.ladder);
      if (tick === reaches) player.setPositionToFace(loc(FOUNDATIONS.ladderLoc));
      if (tick === reaches + 1) player.performAnimation(new Animation(REACH_LADDER));
      if (tick === reaches + 2) player.moveTo(loc(FOUNDATIONS.above));
      return tick === reaches + 2;
    }, { gone: () => king?.setScriptedMovement(false) });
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
      const playerX = player.getLocation().getX();
      const from = playerX < ARREST.guardFrom[0] ? ARREST.guardWest : ARREST.guardFrom;
      guard = api.spawnNpc({ id: ARREST.guard, x: from[0], y: from[1], z: from[2],
        wanderRadius: 0, owner: player, ownerOnly: true });
      if (!guard) return;
      guard.__skipDefaultRespawn = true;
      leftovers.set(player, [...(leftovers.get(player) ?? []), guard]);
      // He stops short of a player in his way; one already beside the ladder has him where he came up.
      const [guardX, guardY, guardZ] = ARREST.guardTo;
      const stopX = Math.min(guardX, playerX - 1);
      if (stopX > from[0]) {
        guard.setScriptedMovement(true);
        guard.getMovementQueue().addCheckpoint(loc([stopX, guardY, guardZ])); // the tick after he appears
      }
    }
    const comes = walkTicks(player.getLocation(), ARREST.guardFrom);
    event.wait = (resume) => arrest(player, (tick) => tick === comes, () => {
      guard.setPositionToFace(player.getLocation());
      resume();
    });
  }

  /** A part of the arrest: the player is held, and a click on Glough or his guard starts nothing. */
  function arrest(player, step, done) {
    arrests.add(player);
    heldScene(player, step, {
      done: () => {
        arrests.delete(player);
        done();
      },
      gone: () => {
        arrests.delete(player);
        clearLeftovers(player);
        player.getDialogueManager().reset(); // the talk holding for "Come with me!"
      },
    });
  }

  function arresting(player) {
    return arrests.has(player);
  }

  /**
   * "You are escorted...": the player goes to the ladder and up to the cell; the King comes. The guard goes to the
   * ladder first, unless the player is right next to him: then he stands, though the wait for his walk is the same.
   * Inferred from five recordings (docs/quests/grand-tree/README.md, "The arrest"): he stands in the four with the
   * player a tile away and walks in the one with them four tiles away.
   */
  function escort(event) {
    const { player } = event;
    event.handled = event.end = true;
    const guard = (leftovers.get(player) ?? []).find((npc) => npc?.getId?.() === ARREST.guard && npc.isRegistered?.());
    const starts = (guard ? walkTicks(guard.getLocation(), ARREST.ladder) : 0) + 1;
    const reaches = starts + walkTicks(player.getLocation(), ARREST.ladder);
    if (guard && player.getLocation().getDistance(guard.getLocation()) > 1) sendNpcOnContinue(guard, ARREST.ladder);
    arrest(player, (tick) => {
      if (tick >= starts && tick < reaches) stepTowards(player, ARREST.ladder);
      if (tick === reaches) player.setPositionToFace(loc(ARREST.ladderLoc));
      if (tick === reaches + 1) player.performAnimation(new Animation(REACH_LADDER));
      if (tick < reaches + 2) return false;
      clearLeftovers(player);
      player.moveTo(loc(ARREST.cell));
      return true;
    }, () => later(player, 3, () => {
      if (byCell(player)) kingComes(player, () => onPrisonKing?.(player, kings.get(player)));
    }));
  }

  /** Whether the player is still up by the cell: a teleport out of it leaves the King's talk behind. */
  function byCell(player) {
    return player.getHitpoints() > 0 && player.getLocation().getDistance(loc(ARREST.cell)) <= ARREST.cellRange;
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
      if (!byCell(player)) return removePrisonKing(player);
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
      later(player, 2, () => {
        // One who has already walked out keeps walking (9fc75a7e ticks 3342-3345).
        if (player.getLocation().equals(loc(ARREST.cell))) walk(player, ARREST.outside);
      });
      later(player, 3, () => {
        if (!byCell(player)) return removePrisonKing(player);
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
    const corners = [...OFFICE.route];
    let dark = false;
    let foreman = null;
    const fade = (out) => {
      dark = out;
      scenes.fade(player, out);
    };
    event.wait = (resume) => heldScene(player, (tick) => {
      if (tick === OFFICE.fadesOut) fade(true);
      if (tick >= OFFICE.fadesOut && tick < OFFICE.arrives) stepTowards(player, OFFICE.walk);
      if (tick === OFFICE.arrives) {
        player.moveTo(loc(OFFICE.arrival));
        foreman = onOffice?.(player, OFFICE.foremanFrom);
      }
      if (tick > OFFICE.arrives && corners.length) {
        const [x, y] = corners[0];
        if (player.getLocation().getX() === x && player.getLocation().getY() === y) corners.shift();
        if (corners.length) stepTowards(player, corners[0]);
      }
      if (tick === OFFICE.fadesIn) fade(false);
      if (tick === OFFICE.foremanWalks) sendNpc(foreman, OFFICE.foremanSeat);
      if (tick === OFFICE.turns) player.setPositionToFace(loc(OFFICE.foremanSeat));
      return tick === OFFICE.speaks;
    }, {
      done: () => {
        foreman?.setScriptedMovement(false); // a wrong answer has him attack
        resume();
      },
      gone: () => {
        foreman?.setScriptedMovement(false);
        if (dark) fade(false);
        player.getDialogueManager().reset();
      },
    });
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
    const reaches = walkTicks(player.getLocation(), CART.boarding);
    event.wait = (resume) => heldScene(player, (tick) => {
      if (tick < reaches) stepTowards(player, CART.boarding);
      if (tick === reaches) player.setPositionToFace(loc(CART.faces));
      if (tick === reaches + 1) player.performAnimation(new Animation(REACH_LADDER));
      if (tick === reaches + 2) player.moveTo(loc(CART.inside));
      return tick === reaches + 2;
    }, {
      gone: () => player.getDialogueManager().reset(),
      done: () => {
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
      },
    });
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
