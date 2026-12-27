// The Lost Tribe tunnel maze's two traps (docs/quests/the-lost-tribe/README.md). The tunnel and mine's
// darkness is the Darkness plugin's "Lost Tribe tunnel" row, with its evidence.
//
// The traps are the invisible locs the cache places in the tunnels: lost_tribe_trap_ceiling (6951)
// and lost_tribe_trap_floor (6952), each pair of placements a corridor the wrong way turns into.
// rsprox.net rec 3199 (rev 232) is a deliberate trap-testing run and records both, with shapes:
// - Ceiling (5 hits, ticks 5393, 6526, 6587, 7015, 7097): the tick after stepping on the tile,
//   "The ceiling suddenly collapses!" and "You manage to evade the falling rocks.", knocked back
//   to the tile entered from with human_stumble_back (846), goblincaves_roofcollapse (405) then
//   (406) at the tile, a camera shake and synth 1384; at +4 boulder lost_tribe_collapsing_roof_location
//   (6950, shape 10) lands there, gone at +28. No hit case is recorded anywhere (all five evade),
//   so none is simulated here (ours: the evade every time; the Wiki's "taking damage" has no
//   recorded instance).
// - Floor (6 hits, ticks 5952, 6635, 6903, 7206, 7300, 7498): the tick after stepping on,
//   "The floor collapses beneath you!", desert_comedy_fall (1950), lost_tribe_collapsing_floor
//   (6949, shape 22) opening with collapsing_floor (2131) and synth 2475; at +5 the comedy smoke
//   (354) and fade out (script 948 [0,255,0,0,50]); at +7 "You are swept into an underground
//   river." and the player is at 3231,9579 in the Lumbridge Swamp Caves,
//   splash (68) and synth 1308 at +8, washed up to 3230,9582 at +10. Every floor in
//   the maze lands at the same tiles. The fall does no damage in the recording. Its open flames go
//   out (Quest Helper: "dropped into a hole and your light source extinguished"; Wiki, Light sources,
//   falling into water), done with LightSources' extinguishAll as the river takes the player. rec
//   3199 sends no darkness level in the maze (a full-brightness light), so no light going out shows.
// Ours: the wash-up is a plain move (live exactmove), the camera shake rides the "combat" effect
// (no settings row for this shake is identified), one ceiling trap a player at a time, and a run that
// crosses a ceiling tile on its first step fires it too (every recorded trigger is a walking step).
const LightSources = require("../../items/LightSources.plugin");
const CameraShake = require("../../interface/CameraShake.plugin");

// Cache placements of lost_tribe_trap_ceiling (6951) and lost_tribe_trap_floor (6952).
const CEILING_TILES = new Set([
  "3249,9646", "3250,9646", "3255,9616", "3260,9636", "3260,9637",
  "3269,9617", "3269,9618", "3273,9641", "3273,9642",
]);
const FLOOR_TILES = new Set([
  "3238,9622", "3239,9622", "3244,9635", "3244,9636", "3275,9630",
  "3275,9631", "3287,9631", "3288,9631", "3301,9618", "3302,9618",
]);

const CEILING_MESSAGE = "The ceiling suddenly collapses!";
const EVADE_MESSAGE = "You manage to evade the falling rocks.";
const STUMBLE = 846; // human_stumble_back
const ROOF_COLLAPSE = 405; // goblincaves_roofcollapse, height 128
const ROOF_COLLAPSE_2 = 406; // goblincaves_roofcollapse2
const ROOF_SOUND = 1384;
const BOULDER_LOC = 6950; // lost_tribe_collapsing_roof_location, shape 10 in the recording
const BOULDER_TICKS = 28; // landed at +4, gone at +28 from the step (rec 3199)

const FLOOR_MESSAGE = "The floor collapses beneath you!";
const SWEPT_MESSAGE = "You are swept into an underground river.";
const FALL_SEQUENCE = 1950; // desert_comedy_fall
const COLLAPSING_FLOOR_LOC = 6949; // lost_tribe_collapsing_floor, shape 22 in the recording
const COLLAPSING_FLOOR_ANIM = 2131; // collapsing_floor
const FLOOR_SOUND = 2475;
const SMOKE = 354; // comedy_smoke_fall
const SMOKE_DELAY = 10;
const SPLASH = 68; // watersplash
const SPLASH_DELAY = 1;
const SPLASH_SOUND = 1308;
// fade_overlay (174) in the atmosphere slot, script 948 (Hazards.Contact's fade).
const FADE = { uid: (161 << 16) | 1, group: 174, script: 948, out: [0, 255, 0, 0, 50] };
/** Where every floor trap puts the player, and where the river washes them up (rec 3199). */
const LANDING = { x: 3231, y: 9579 };
const WASHUP = { x: 3230, y: 9582 };

module.exports = function createMaze(api) {
  const { Animation, GameObject, Graphic, Location, ObjectManager, Task, TaskManager, World } = api.core;

  const now = () => World.getProcessCycle();
  const alive = (player) => player.isRegistered() && player.getHitpoints() > 0;
  const keyOf = (location) => `${location.getX()},${location.getY()}`;

  /** Players mid-trap, and the cycle each player's ceiling trap can next fire at. */
  const busy = new WeakSet();
  const ceilingReady = new WeakMap();

  /** Runs `step(n)` on each tick from the next one (n = 1) until it answers false. */
  function eachTick(step) {
    let ticks = 0;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, undefined, false); }
      execute() { if (step(++ticks) === false) this.stop(); }
    })());
  }

  const viewersOf = (player) => [player, ...player.getLocalPlayers()];

  // -------------------------------------------------------------------------
  // The ceiling trap: rocks fall where the player stands; they stumble back.
  // -------------------------------------------------------------------------

  /** Tile key -> the boulder standing there now, so a trigger's removal only takes its own. */
  const boulders = new Map();

  function ceilingTrap(player, from, tile) {
    if (now() < (ceilingReady.get(player) ?? 0)) return;
    busy.add(player);
    const sender = player.getPacketSender();
    const key = keyOf(tile);
    const boulder = new GameObject(BOULDER_LOC, tile, 10, 0, null);
    eachTick((tick) => {
      if (tick === 1) {
        // The recorded triggers are walking steps; the tick after, the player is on the tile. Ours: a run whose first
        // step was the trap tile fires too, with the player one tile past it.
        const at = player.getLocation();
        const near = Math.max(Math.abs(at.getX() - tile.getX()), Math.abs(at.getY() - tile.getY())) <= 1;
        busy.delete(player);
        if (!alive(player) || !near) return false;
        ceilingReady.set(player, now() + BOULDER_TICKS);
        player.getMovementQueue().reset();
        if (!at.equals(tile)) player.moveTo(tile);
        player.sendMessage(CEILING_MESSAGE);
        player.sendMessage(EVADE_MESSAGE);
        player.moveTo(from);
        player.performAnimation(new Animation(STUMBLE));
        for (const viewer of viewersOf(player)) viewer.getPacketSender().sendGraphic(Graphic.atHeight(ROOF_COLLAPSE, 128), tile);
        CameraShake.send(sender, "combat", 0, 5, 0, 0);
        sender.sendSound(ROOF_SOUND, 255, 0);
        return true;
      }
      // The boulder comes away whatever became of the player: a logout or death must not leave it on the tile.
      if (tick === BOULDER_TICKS) {
        if (boulders.get(key) === boulder) {
          boulders.delete(key);
          ObjectManager.deregister(boulder, true);
        }
        return false;
      }
      if (!alive(player)) {
        // Dead or gone by the tick the boulder lands (4, whose reset below is skipped): stop the shake (if they are
        // still online) and drop nothing.
        if (tick <= 4) {
          if (player.isRegistered()) sender.sendCameraReset();
          return false;
        }
        // Once the boulder is down only its removal matters; the player is free to move on and hit a floor.
        return true;
      }
      if (tick === 2) {
        for (const viewer of viewersOf(player)) viewer.getPacketSender().sendGraphic(Graphic.atHeight(ROOF_COLLAPSE_2, 128), tile);
      } else if (tick === 4) {
        ObjectManager.register(boulder, true);
        boulders.set(key, boulder);
        sender.sendCameraReset();
      }
      return true;
    });
  }

  // -------------------------------------------------------------------------
  // The floor trap: the floor goes, and the river takes the player to the caves.
  // -------------------------------------------------------------------------

  function floorFall(player, tile) {
    busy.add(player);
    const movement = player.getMovementQueue();
    const sender = player.getPacketSender();
    const landing = new Location(LANDING.x, LANDING.y, 0);
    const washup = new Location(WASHUP.x, WASHUP.y, 0);
    let hold = null;
    let overlay = null;
    let viewers = [];
    const floor = new GameObject(COLLAPSING_FLOOR_LOC, tile, 22, 0, null);

    const removeFloor = () => {
      for (const viewer of viewers) if (viewer.isRegistered()) viewer.getPacketSender().sendObjectRemoval(floor);
      viewers = [];
    };
    const end = () => {
      busy.delete(player);
      removeFloor();
      if (overlay) sender.closeSubInterfaceMount(overlay);
      overlay = null;
      if (hold !== null && movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
      return false;
    };

    eachTick((tick) => {
      // A death, a logout or a teleport out of the fall ends it where it is.
      // Where the player stands at this tick's start: the trap tile, then the landing (moved at 7), then the bank (10).
      const expected = tick <= 7 ? tile : tick <= 10 ? landing : washup;
      if (!alive(player) || !player.getLocation().equals(expected)) return end();
      if (tick === 1) {
        player.getCombat().reset();
        movement.reset();
        movement.setBlockMovement(true);
        hold = movement.getBlockMovementGeneration();
        player.sendMessage(FLOOR_MESSAGE);
        player.performAnimation(new Animation(FALL_SEQUENCE));
        viewers = viewersOf(player);
        for (const viewer of viewers) {
          viewer.getPacketSender().sendObject(floor);
          viewer.getPacketSender().sendObjectAnimation(floor, new Animation(COLLAPSING_FLOOR_ANIM));
        }
        sender.sendSound(FLOOR_SOUND, 255, 0);
      } else if (tick === 5) {
        const smoke = Graphic.atHeight(SMOKE, 0, SMOKE_DELAY);
        for (const viewer of viewers) if (viewer.isRegistered()) viewer.getPacketSender().sendGraphic(smoke, tile);
        overlay = sender.mountSubInterface(FADE.uid, FADE.group, 1, { postScripts: [{ scriptId: FADE.script, args: FADE.out }] });
      } else if (tick === 7) {
        player.sendMessage(SWEPT_MESSAGE);
        player.moveTo(landing);
        LightSources.extinguishAll(player);
        if (overlay) sender.closeSubInterfaceMount(overlay);
        overlay = null;
        removeFloor();
      } else if (tick === 8) {
        const splash = Graphic.atHeight(SPLASH, 0, SPLASH_DELAY);
        for (const viewer of viewersOf(player)) viewer.getPacketSender().sendGraphic(splash, landing);
        sender.sendSound(SPLASH_SOUND, 255, 0);
      } else if (tick === 10) {
        player.performAnimation(new Animation(-1));
        player.moveTo(washup);
      } else if (tick === 11) {
        return end();
      }
      return true;
    });
  }

  /** Stepping onto a trap tile; the recorded outcomes, for the tile entered and the one before it. */
  function moved({ player, previous, location }) {
    if (!alive(player) || !previous || !location || location.getZ() !== 0) return;
    if (player.getPrivateArea()) return;
    const key = keyOf(location);
    const isFloor = FLOOR_TILES.has(key);
    if (!isFloor && !CEILING_TILES.has(key)) return;
    if (busy.has(player)) return;
    const tile = new Location(location.getX(), location.getY(), 0);
    if (isFloor) floorFall(player, tile);
    else ceilingTrap(player, new Location(previous.getX(), previous.getY(), 0), tile);
  }

  return { moved };
};

module.exports._test = { CEILING_TILES, FLOOR_TILES, LANDING, WASHUP };
