/**
 * The two statue hauls of Garden of Tranquillity, as the revision 243 recording GardenOfTraquility has them:
 *
 * - The trolley on the statue (king: ticks 6243-6256): the player steps aside, human_pickupfloor, the empty trolley
 *   stands where the player stood (gt_statue), the player walks round behind the statue, garden_statue_push, and the
 *   statue is on the trolley: the cargo and statue varbits, current_hint_arrow 7 and a hint arrow on the trolley.
 * - Push (op1), Pull (op3), Big-push (op4): garden_statue_push with gt_cart_push, then the trolley one tile a tick,
 *   away from the player or (Pull) towards them; Big-push goes four. A blocked trolley doesn't move (the Wiki's
 *   "The statue doesn't move").
 * - Across the Lum (x 3243, tick 6328) or out of Falador's north gate (y 3392, tick 6697): "Much puffing and panting
 *   later..." over a fade, then the player and trolley behind Varrock Palace (3213,3500 / 3214,3500, tick 6333).
 * - Place (op5) beside the right plinth (ticks 6471-6475): garden_statue_push; 2 ticks later the statue on the plinth
 *   and gt_statue; human_pickupfloor; then the message, the trolley gone and the trolley item back if the other statue still needs it.
 * - The Wiki: more than five minutes from loading to placing and the guards recapture the statue (the transcript
 *   says two); the transcript has the Saradomin message and the trolley taken.
 */
const { createQuestScenes } = require("../QuestScenes");

const { taken } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const BUSY = 12393;
const PUSH_SEQ = 2572; // garden_statue_push
const PICKUP_SEQ = 827; // human_pickupfloor
const PUSH_SOUND = 1125; // gt_cart_push
const PUSH_SOUND_DELAY = 10;
const STATUE_SOUND = 1130; // gt_statue
const HINT_ARROW_VARBIT = 14192; // current_hint_arrow
const HINT_ARROW_TROLLEY = 7;
const FADE_TEXT = (174 << 16) | 4; // fade_overlay:message
const FADE_TICKS = 5;
const PLACE_VARBIT_DELAY = 2;
const PLACE_PICKUP_DELAY = 3;
const PLACE_DONE_DELAY = 4;
const BIG_PUSH = 4;
const RECAPTURE_TICKS = 500; // five minutes
const BACKYARD = { player: [3213, 3500, 0], trolley: [3214, 3500, 0] };
const PUFFING = "Much puffing and panting later...";
const RECAPTURED = "The guards have recaptured the statue of Saradomin, and placed it back in Falador.";

module.exports = function createStatues(api, g) {
  const { core } = api;
  const { Animation, CountdownTask, Location, RegionManager, TaskManager } = core;
  const Scenes = createQuestScenes(api);
  /** player -> true while the trolley is moving or a scripted step plays. */
  const busy = new WeakMap();
  const moving = new WeakMap();
  /** player -> the recapture countdown. */
  const recaptures = new WeakMap();

  const later = (player, ticks, run) => TaskManager.submit(new CountdownTask(player, ticks, () => {
    if (player.isRegistered?.() !== false) run();
  }));
  const tile = ([x, y, z = 0]) => new Location(x, y, z);
  const animate = (player, id) => player.performAnimation(new Animation(id));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 1, delay);
  const cargoOf = (site) => (site === g.sites.saradomin ? 1 : 2);

  // --------------------------------------------------------------------------
  // Loading
  // --------------------------------------------------------------------------

  /**
   * The trolley on its statue. The trolley stands on the player's tile (beside the statue); the player goes round
   * the side to the far side and pushes the statue on.
   */
  function load(player, site) {
    if (busy.get(player) || moving.has(player)) return;
    const statue = site.objectTile;
    const at = player.getLocation();
    const n = [Math.sign(at.getX() - statue.x), Math.sign(at.getY() - statue.y)];
    if (Math.abs(n[0]) + Math.abs(n[1]) !== 1) return;
    const side = n[0] === 0 ? [1, 0] : [0, 1];
    const near = (dx, dy) => tile([statue.x + dx, statue.y + dy, 0]);
    const path = [
      near(n[0] + side[0], n[1] + side[1]),
      near(side[0], side[1]),
      near(-n[0] + side[0], -n[1] + side[1]),
      near(-n[0], -n[1]),
    ];
    const trolleyAt = at.clone();
    const token = {};
    busy.set(player, token);
    // Each step runs only while this load is still the player's (a trolley gone at +5 abandons it).
    const step = (ticks, run) => later(player, ticks, () => { if (busy.get(player) === token) run(); });
    player.getMovementQueue().reset();
    player.getMovementQueue().addCheckpoint(path[0]);
    step(3, () => {
      player.setPositionToFace(trolleyAt);
      animate(player, PICKUP_SEQ);
    });
    step(5, () => {
      if (!g.held(player, g.TROLLEY)) return busy.delete(player);
      const npc = g.spawnTrolley(player, trolleyAt.getX(), trolleyAt.getY());
      if (!npc) return busy.delete(player);
      player.getInventory().deleteNumber(g.TROLLEY, 1);
      sound(player, STATUE_SOUND);
      for (const next of path.slice(1)) player.getMovementQueue().addCheckpoint(next);
    });
    step(10, () => player.setPositionToFace(tile([statue.x, statue.y, 0])));
    step(11, () => animate(player, PUSH_SEQ));
    step(12, () => {
      busy.delete(player);
      if (!g.trolleyOf(player)) return;
      loaded(player, site);
    });
  }

  /** The statue is on the trolley: its varbits, the hint arrow, and the five minutes start. */
  function loaded(player, site) {
    if (!g.trolleyOf(player)) return;
    g.vset(player, g.VARBIT_TROLLEY, cargoOf(site));
    g.vset(player, site.varbit, 1);
    g.refreshPatchObjects(player, site.sourceObject, [[site.objectTile.x, site.objectTile.y]]);
    player.getPacketSender().sendVarbit(HINT_ARROW_VARBIT, HINT_ARROW_TROLLEY);
    const trolley = g.trolleyOf(player);
    if (trolley) player.getPacketSender().sendEntityHintRemoval().sendEntityHint(trolley);
    startRecapture(player, site);
  }

  function startRecapture(player, site) {
    recaptures.get(player)?.stop?.();
    const task = new CountdownTask(player, RECAPTURE_TICKS, () => {
      if (recaptures.get(player) !== task) return;
      recaptures.delete(player);
      if (g.vget(player, g.VARBIT_TROLLEY) !== cargoOf(site)) return;
      reset(player, site);
      // The Wiki's words exist for the statue of Saradomin only.
      if (site === g.sites.saradomin) player.sendMessage(RECAPTURED);
    });
    recaptures.set(player, task);
    TaskManager.submit(task);
  }

  /** The statue goes back and the trolley with it (the transcript: "The guards also take the player's trolley"). */
  function reset(player, site) {
    placements.get(player)?.finish();
    g.vset(player, site.varbit, 0);
    g.vset(player, g.VARBIT_TROLLEY, 0);
    g.refreshPatchObjects(player, site.sourceObject, [[site.objectTile.x, site.objectTile.y]]);
    g.removeTrolley(player);
    busy.delete(player);
    moving.delete(player);
  }

  function stop(player) {
    recaptures.get(player)?.stop?.();
    recaptures.delete(player);
    busy.delete(player);
    moving.delete(player);
    placements.get(player)?.settle();
    placements.get(player)?.finish();
  }

  // A player who leaves as the statue goes up still gets it placed, and the first placement's trolley back. A server stop
  // saves everyone right after its hooks, with no logout, so it is settled there; one called off then goes on to its end.
  const placements = new Map();

  api.onServerShutdown?.(() => {
    for (const { settle } of placements.values()) settle();
  });

  // Place is busy for its four ticks, and live holds a level-up while the player is busy. Its pop-up would also
  // reset the push animation, and with it the pickup at +3.
  api.onCustomEvent?.("skill-level-up:hold", (request) => { if (placements.has(request.player)) request.hold = true; });

  // --------------------------------------------------------------------------
  // Moving
  // --------------------------------------------------------------------------

  /** Push/Pull/Big-push: the tiles the trolley would take, or null if anything blocks the first of them. */
  function route(player, npc, action) {
    const from = npc.getLocation();
    const at = player.getLocation();
    const dX = from.getX() - at.getX();
    const dY = from.getY() - at.getY();
    let dx = Math.abs(dX) >= Math.abs(dY) ? Math.sign(dX) : 0;
    let dy = dx === 0 ? Math.sign(dY) : 0;
    if (action === "pull") { dx = -dx; dy = -dy; }
    if (dx === 0 && dy === 0) return null;
    const size = npc.getSize?.() ?? 1;
    const area = npc.getPrivateArea?.() ?? player.getPrivateArea?.() ?? null;
    const tiles = [];
    let here = from;
    for (let i = 0; i < (action === "big-push" ? BIG_PUSH : 1); i++) {
      const next = new Location(here.getX() + dx, here.getY() + dy, here.getZ());
      if (!RegionManager.canMovestart(here, next, size, size, area)) return null;
      tiles.push(next);
      here = next;
    }
    return tiles;
  }

  function move(player, npc, action) {
    if (busy.get(player) || moving.has(player)) return;
    player.setPositionToFace(npc.getLocation());
    animate(player, PUSH_SEQ);
    sound(player, PUSH_SOUND, PUSH_SOUND_DELAY);
    const tiles = route(player, npc, action);
    if (!tiles) return;
    const token = {};
    moving.set(player, token);
    const site = g.sites.byCargo(g.vget(player, g.VARBIT_TROLLEY));
    // Ordinary NPC steps preserve client interpolation and visibility. moveTo
    // marks an entity for placement and must be reserved for the travel scene.
    npc.getMovementQueue().reset().addSteps(tiles[tiles.length - 1]);
    let checks = 0;
    const observe = () => {
      if (moving.get(player) !== token || g.trolleyOf(player) !== npc) return;
      const at = npc.getLocation();
      npc.setSpawnPosition?.(at);
      if (site && crossed(site, at)) return puff(player, npc);
      // Tasks run before NPC movement. Start the fade on the queued crossing
      // step's tick, leaving that step for the ordinary NPC turn below.
      const queue = npc.getMovementQueue();
      const next = queue.pointsReturn?.().find(point => !point.position.equals(at))?.position;
      if (site && next && crossed(site, next) && queue.getMobility().canMove()
          && !queue.isStepHeld() && RegionManager.canMovestart(at, next,
            npc.getSize(), npc.getSize(), npc.getPrivateArea())) {
        return puff(player, npc, true);
      }
      const end = tiles[tiles.length - 1];
      if ((at.getX() === end.getX() && at.getY() === end.getY()) || ++checks >= tiles.length + 5) {
        moving.delete(player);
        return;
      }
      later(player, 1, observe);
    };
    later(player, 1, observe);
  }

  /** Over the bridge from Lumbridge, or out of Falador's north gate. */
  function crossed(site, at) {
    if (site === g.sites.king) return at.getX() >= 3243 && at.getY() >= 3222 && at.getY() <= 3230;
    return at.getY() >= 3392 && at.getX() >= 2960 && at.getX() <= 2970;
  }

  function puff(player, npc, crossingStep = false) {
    moving.delete(player);
    const token = {};
    busy.set(player, token);
    if (crossingStep) {
      // After the crossing step, discard the remainder of a Big-push.
      later(player, 1, () => {
        if (busy.get(player) === token && g.trolleyOf(player) === npc) npc.getMovementQueue().reset();
      });
    } else npc.getMovementQueue().reset();
    player.getMovementQueue().reset().setBlockMovement(true);
    player.getPacketSender().sendString(PUFFING, FADE_TEXT);
    Scenes.fade(player, true);
    later(player, FADE_TICKS, () => {
      if (busy.get(player) !== token || g.trolleyOf(player) !== npc) return;
      player.moveTo(tile(BACKYARD.player));
      if (g.trolleyOf(player) === npc) {
        npc.moveTo(tile(BACKYARD.trolley));
        npc.setSpawnPosition?.(tile(BACKYARD.trolley));
      }
      player.getPacketSender().sendString("", FADE_TEXT);
      Scenes.fade(player, false);
      player.getMovementQueue().setBlockMovement(false);
      busy.delete(player);
    });
  }

  // --------------------------------------------------------------------------
  // Placing
  // --------------------------------------------------------------------------

  /** Place beside the plinth it belongs on; else the transcript's refusals. */
  function place(player, npc) {
    if (busy.get(player) || moving.has(player)) return;
    const site = g.sites.byCargo(g.vget(player, g.VARBIT_TROLLEY));
    if (!site) return;
    const location = npc.getLocation();
    // To the plinth's nearest tile: the Saradomin plinth is 2x1, and live placed from beside its east tile (6848).
    const gap = (at, from, size) => Math.max(0, from - at, at - (from + size - 1));
    const distance = (target) => Math.max(gap(location.getX(), target.x, target.width ?? 1), gap(location.getY(), target.y, target.height ?? 1));
    if (distance(site.plinth) > 1) {
      const other = site === g.sites.saradomin ? g.sites.king : g.sites.saradomin;
      player.sendMessage(distance(other.plinth) <= 1
        ? "This statue needs to go on the other plinth."
        : "You need to move the trolley next to a plinth before you can place the statue - it's too heavy to carry very far.");
      return;
    }
    const sender = player.getPacketSender(), queue = player.getMovementQueue();
    const cargo = cargoOf(site), statue = g.vget(player, site.varbit);
    const cart = location.clone(), ownScene = Scenes.watchCinematic(player);
    const serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
    const forced = player.getForceMovementGeneration?.(), stage = g.stage(player);
    let placed = false, returnCart = false;
    // A window, a prompt or an item that holds the player for a few ticks leaves the statue going up.
    function unchanged() {
      return player.getTeleportSerial() === serial && player.getTeleportStarts() === starts
        && player.getForceMovementGeneration?.() === forced && ownScene()
        && g.trolleyOf(player) === npc && npc.isRegistered() && cart.equals(npc.getLocation())
        && g.stage(player) === stage
        && g.vget(player, g.VARBIT_TROLLEY) === (placed ? 0 : cargo)
        && g.vget(player, site.varbit) === (placed ? 2 : statue);
    }
    const leaving = () => player.isLeavingWorld?.() || core.Server?.isShuttingDown();
    const present = () => !gone(player) && !leaving() && unchanged();
    if (!present() || sender.getVarbit(BUSY) || queue.isMovementBlocked()) return;
    queue.reset().setBlockMovement(true);
    const blocks = queue.getBlockMovementGeneration();
    sender.sendVarbit(BUSY, 1);
    const writes = sender.getBusyWrites();
    placements.set(player, { finish, settle });
    busy.set(player, finish);
    player.setPositionToFace(location);
    animate(player, PUSH_SEQ);
    const push = player.getAnimationGeneration();

    function raise() {
      placed = true;
      recaptures.get(player)?.stop?.();
      recaptures.delete(player);
      g.vset(player, g.VARBIT_TROLLEY, 0);
      g.vset(player, site.varbit, 2);
      returnCart = !g.statuesPlaced(player);
      g.refreshPatchObjects(player, site.plinthObject, [[site.plinth.x, site.plinth.y]]);
      sound(player, STATUE_SOUND);
    }

    function giveCart() {
      if (!placed || !returnCart) return;
      returnCart = false;
      if (!g.held(player, g.TROLLEY)) player.getInventory().forceAdd(player, new core.Item(g.TROLLEY, 1));
    }

    /** All that Place leaves behind, at once. */
    function settle() {
      if (!placed && !taken(player) && player.getForceMovement?.() == null && unchanged()) raise();
      giveCart();
    }

    function finish() {
      if (placements.get(player)?.finish !== finish) return;
      if (leaving()) settle();
      placements.delete(player);
      busy.delete(player);
      if (queue.getBlockMovementGeneration() === blocks) queue.setBlockMovement(false);
      if (sender.getBusyWrites() === writes) sender.sendVarbit(BUSY, 0);
      if (!placed) return;
      if (g.trolleyOf(player) === npc) g.removeTrolley(player);
      giveCart();
    }

    let elapsed = 0;
    TaskManager.submit(new (class extends core.Task {
      constructor() { super(1, finish, false); }
      execute() {
        if (placements.get(player)?.finish !== finish) return this.stop();
        if (!present()) {
          finish();
          return this.stop();
        }
        elapsed++;
        if (elapsed === PLACE_VARBIT_DELAY && !placed) raise();
        if (elapsed === PLACE_PICKUP_DELAY && player.getAnimationGeneration() === push) animate(player, PICKUP_SEQ);
        if (elapsed === PLACE_DONE_DELAY) {
          player.sendMessage(site === g.sites.saradomin
            ? "You place the statue of Saradomin on the plinth."
            : "You place the statue of a king on the plinth.");
          finish();
          this.stop();
        }
      }
    })());
  }

  return { load, loaded, move, place, reset, stop, startRecapture, RECAPTURE_TICKS };
};
