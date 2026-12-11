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
 *   and gt_statue; human_pickupfloor; then the message, the trolley gone and the trolley item back.
 * - The Wiki: more than five minutes from loading to placing and the guards recapture the statue (the transcript
 *   says two); the transcript has the Saradomin message and the trolley taken.
 */
const { createQuestScenes } = require("../QuestScenes");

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
    returnTrolley(player);
  }

  /** player -> true between a Place's statue going up (+2) and the trolley coming back (+4). */
  const placing = new WeakMap();

  /** The trolley item back after a Place: to the ground with a full pack, as the ring is. */
  function returnTrolley(player) {
    if (!placing.get(player)) return;
    placing.delete(player);
    if (!g.held(player, g.TROLLEY)) player.getInventory().forceAdd(player, new core.Item(g.TROLLEY, 1));
  }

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
    busy.set(player, true);
    player.setPositionToFace(location);
    animate(player, PUSH_SEQ);
    later(player, PLACE_VARBIT_DELAY, () => {
      // From here the statue is placed; a logout before +4 still gets the trolley back (stop).
      placing.set(player, true);
      recaptures.get(player)?.stop?.();
      recaptures.delete(player);
      g.vset(player, g.VARBIT_TROLLEY, 0);
      g.vset(player, site.varbit, 2);
      g.refreshPatchObjects(player, site.plinthObject, [[site.plinth.x, site.plinth.y]]);
      sound(player, STATUE_SOUND);
    });
    later(player, PLACE_PICKUP_DELAY, () => animate(player, PICKUP_SEQ));
    later(player, PLACE_DONE_DELAY, () => {
      busy.delete(player);
      player.sendMessage(site === g.sites.saradomin
        ? "You place the statue of Saradomin on the plinth."
        : "You place the statue of a king on the plinth.");
      g.removeTrolley(player);
      returnTrolley(player);
    });
  }

  return { load, loaded, move, place, reset, stop, startRecapture, RECAPTURE_TICKS };
};
